"""On-demand GitHub release check and verified staged self-updater."""
from __future__ import annotations

import hashlib
import hmac
import http.client
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import threading
import urllib.parse
import zipfile
import zlib
from pathlib import Path, PurePosixPath
from typing import Any, Callable, Mapping

from worldmedia_media import MediaError, ResolvedTarget, SafeConnector
from worldmedia_runtime import probe_writable
from worldmedia_security import safe_message


APP_REPOSITORY = "aivrar/Open-Media-Explorer"
LATEST_RELEASE_API = f"https://api.github.com/repos/{APP_REPOSITORY}/releases/latest"
RELEASE_PAGE_PREFIX = f"https://github.com/{APP_REPOSITORY}/releases/"
RELEASE_DOWNLOAD_PREFIX = f"https://github.com/{APP_REPOSITORY}/releases/download/"
LATEST_RELEASE_PAGE = f"{RELEASE_PAGE_PREFIX}latest"

MAX_RELEASE_JSON_BYTES = 512 * 1024
MAX_UPDATE_ASSET_BYTES = 150 * 1024 * 1024
MAX_CHECKSUMS_BYTES = 64 * 1024

MAX_ZIP_FILES = 10_000
MAX_ZIP_EXPANDED_BYTES = 400 * 1024 * 1024
MAX_ZIP_MEMBER_BYTES = 150 * 1024 * 1024
MAX_ZIP_COMPRESSION_RATIO = 250

SINGLE_EXE_ASSET_NAME = "WorldMediaWindows.exe"
CHECKSUMS_ASSET_NAME = "SHA256SUMS.txt"
PRESERVED_PORTABLE_NAMES = frozenset({
    "WorldMediaWindows-data",
    "profile",
    "downloads",
    "tools",
})
_PRESERVED_PORTABLE_LOWER = frozenset(name.lower() for name in PRESERVED_PORTABLE_NAMES)
_WINDOWS_DEVICE_NAMES = frozenset({
    "CON", "PRN", "AUX", "NUL",
    *(f"COM{number}" for number in range(1, 10)),
    *(f"LPT{number}" for number in range(1, 10)),
})

DOWNLOAD_ALLOWED_HOSTS = frozenset({
    "api.github.com",
    "github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
    "github-releases.githubusercontent.com",
})

_VERSION_RE = re.compile(r"^[vV]?(\d+(?:\.\d+){1,3})(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$")
_SHA256_LINE_RE = re.compile(r"^\s*([0-9a-fA-F]{64})\s+\*?(.+?)\s*$")
_SOURCE_DISABLED_REASON = "Automatic in-app updates are only available for packaged Windows builds."
_READONLY_DISABLED_REASON = (
    "The application folder is read-only. Download the update manually or move World Media to a writable folder."
)
_MISSING_ASSET_REASON = "This release does not include a verified automatic update package for this installation."


class UpdateCheckError(RuntimeError):
    code = "UPDATE_CHECK_FAILED"

    def __init__(self, message: str, *, code: str | None = None) -> None:
        super().__init__(safe_message(message))
        if code:
            self.code = code


class SelfUpdateError(RuntimeError):
    code = "SELF_UPDATE_FAILED"
    status = 400
    retryable = False

    def __init__(
        self,
        message: str,
        *,
        code: str | None = None,
        status: int | None = None,
        retryable: bool | None = None,
    ) -> None:
        super().__init__(safe_message(message))
        if code:
            self.code = code
        if status is not None:
            self.status = int(status)
        if retryable is not None:
            self.retryable = bool(retryable)


class UpdateCancelled(SelfUpdateError):
    code = "UPDATE_CANCELLED"
    status = 409


def parse_version(value: str) -> tuple[int, ...] | None:
    if not isinstance(value, str):
        return None
    match = _VERSION_RE.match(value.strip())
    if not match:
        return None
    return tuple(int(part) for part in match.group(1).split("."))


def clean_version(value: str) -> str:
    parsed = parse_version(value)
    return ".".join(str(part) for part in parsed) if parsed else ""


def _prerelease(value: str) -> str:
    match = _VERSION_RE.match(value.strip())
    return (match.group(2) or "") if match else ""


def _release_version(value: str) -> str:
    suffix = _prerelease(value)
    return clean_version(value) + (f"-{suffix}" if suffix else "")


def is_newer_version(latest: str, current: str) -> bool:
    latest_parts = parse_version(latest)
    current_parts = parse_version(current)
    if not latest_parts or not current_parts:
        return False
    width = max(len(latest_parts), len(current_parts))
    a = latest_parts + (0,) * (width - len(latest_parts))
    b = current_parts + (0,) * (width - len(current_parts))
    if a != b:
        return a > b

    def precedence(value: str) -> tuple:
        suffix = _prerelease(value)
        # Stable outranks every prerelease. Numeric identifiers sort first.
        return (not suffix, tuple(
            (0, int(part)) if part.isdecimal() else (1, part)
            for part in suffix.split(".")
        ))

    return precedence(latest) > precedence(current)


def portable_zip_asset_name(version: str) -> str:
    cleaned = clean_version(version) or str(version).strip()
    return f"WorldMediaWindows-{cleaned}-portable.zip"


def _updates_target_allowed(target: ResolvedTarget) -> bool:
    return target.scheme == "https" and target.host == "api.github.com"


def _download_target_allowed(target: ResolvedTarget) -> bool:
    return target.scheme == "https" and target.host in DOWNLOAD_ALLOWED_HOSTS


def updates_connector() -> SafeConnector:
    return SafeConnector(target_policy=_updates_target_allowed, idle_timeout=10)


def update_download_connector() -> SafeConnector:
    return SafeConnector(target_policy=_download_target_allowed, idle_timeout=30)


def _safe_release_download_url(value: Any) -> str | None:
    if not isinstance(value, str):
        return None
    url = value.strip()
    if not url or len(url) > 2048 or not url.startswith(RELEASE_DOWNLOAD_PREFIX):
        return None
    if any(ch.isspace() or ord(ch) < 32 for ch in url):
        return None
    try:
        parsed = urllib.parse.urlsplit(url)
    except ValueError:
        return None
    if parsed.scheme != "https" or (parsed.hostname or "").lower() != "github.com":
        return None
    if parsed.username is not None or parsed.password is not None:
        return None
    return url


def _is_link_or_junction(path: Path) -> bool:
    try:
        info = path.lstat()
    except OSError:
        return False
    return bool(
        stat.S_ISLNK(info.st_mode)
        or getattr(info, "st_reparse_tag", 0) == getattr(stat, "IO_REPARSE_TAG_MOUNT_POINT", -1)
    )


def detect_install_mode(
    *,
    platform_name: str | None = None,
    frozen: bool | None = None,
    executable: str | Path | None = None,
    environ: Mapping[str, str] | None = None,
    writable_probe=probe_writable,
) -> dict[str, Any]:
    """Detect whether the running process is a single-exe, portable-zip, or source checkout."""
    plat = os.name if platform_name is None else platform_name
    is_frozen = bool(getattr(sys, "frozen", False)) if frozen is None else bool(frozen)
    env = os.environ if environ is None else environ
    raw_exe = sys.executable if executable is None else executable

    if plat != "nt":
        return {
            "install_mode": "source",
            "install_dir": None,
            "executable": None,
            "can_self_update": False,
            "update_disabled_reason": _SOURCE_DISABLED_REASON,
        }

    try:
        exe_path = Path(raw_exe).resolve()
    except OSError:
        return {
            "install_mode": "source",
            "install_dir": None,
            "executable": None,
            "can_self_update": False,
            "update_disabled_reason": _SOURCE_DISABLED_REASON,
        }

    install_mode = "source"
    install_dir: Path | None = None
    target_exe: Path | None = None

    if is_frozen and exe_path.suffix.lower() == ".exe":
        candidate_dir = exe_path.parent
        if not (candidate_dir / "_internal").is_dir() and not (candidate_dir / "app").is_dir():
            install_mode = "single-exe"
            install_dir = candidate_dir
            target_exe = exe_path
    else:
        launcher_env = str(env.get("WORLDMEDIA_PORTABLE_LAUNCHER") or "").strip()
        if launcher_env:
            try:
                launcher_path = Path(launcher_env).resolve()
            except OSError:
                launcher_path = None
            if (
                launcher_path is not None
                and launcher_path.suffix.lower() == ".exe"
                and launcher_path.is_file()
                and (
                    (launcher_path.parent / "BUILD_MANIFEST.json").is_file()
                    or (launcher_path.parent / "app").is_dir()
                    or (launcher_path.parent / "worldmedia_native.py").is_file()
                )
            ):
                install_mode = "portable-zip"
                install_dir = launcher_path.parent
                target_exe = launcher_path

        if install_mode == "source" and exe_path.parent.name.lower() == "runtime":
            candidate_dir = exe_path.parent.parent
            candidate_exe = candidate_dir / SINGLE_EXE_ASSET_NAME
            if candidate_exe.is_file() and (candidate_dir / "app").is_dir():
                install_mode = "portable-zip"
                install_dir = candidate_dir
                target_exe = candidate_exe

        if install_mode == "source" and exe_path.name.lower() == SINGLE_EXE_ASSET_NAME.lower():
            candidate_dir = exe_path.parent
            has_manifest = (candidate_dir / "BUILD_MANIFEST.json").is_file()
            has_embedded_pth = (
                any(candidate_dir.glob("python*._pth"))
                and (candidate_dir / "worldmedia_native.py").is_file()
            )
            if has_manifest or has_embedded_pth:
                install_mode = "portable-zip"
                install_dir = candidate_dir
                target_exe = exe_path

    if install_mode == "source" or install_dir is None or target_exe is None:
        return {
            "install_mode": "source",
            "install_dir": None,
            "executable": None,
            "can_self_update": False,
            "update_disabled_reason": _SOURCE_DISABLED_REASON,
        }

    if _is_link_or_junction(install_dir):
        return {
            "install_mode": install_mode,
            "install_dir": install_dir,
            "executable": target_exe,
            "can_self_update": False,
            "update_disabled_reason": _READONLY_DISABLED_REASON,
        }

    writable, _reason = writable_probe(install_dir)
    if not writable:
        return {
            "install_mode": install_mode,
            "install_dir": install_dir,
            "executable": target_exe,
            "can_self_update": False,
            "update_disabled_reason": _READONLY_DISABLED_REASON,
        }

    return {
        "install_mode": install_mode,
        "install_dir": install_dir,
        "executable": target_exe,
        "can_self_update": True,
        "update_disabled_reason": None,
    }


def parse_latest_release_payload(payload: Any, current_version: str) -> dict[str, Any]:
    if not isinstance(payload, dict):
        raise UpdateCheckError("GitHub returned an invalid release record.")
    tag = str(payload.get("tag_name") or "").strip()
    latest = _release_version(tag)
    current = _release_version(current_version)
    if not latest:
        raise UpdateCheckError("GitHub did not include a recognizable release version.")
    raw_url = str(payload.get("html_url") or "").strip()
    release_url = raw_url if raw_url.startswith(RELEASE_PAGE_PREFIX) else LATEST_RELEASE_PAGE
    release_name = str(payload.get("name") or f"v{latest}").strip()[:120]
    published_at = str(payload.get("published_at") or "").strip()[:40]

    exe_url: str | None = None
    exe_size: int | None = None
    zip_url: str | None = None
    zip_size: int | None = None
    checksums_url: str | None = None
    expected_zip_name = portable_zip_asset_name(latest)

    raw_assets = payload.get("assets")
    if isinstance(raw_assets, list):
        for asset in raw_assets:
            if not isinstance(asset, dict):
                continue
            name = str(asset.get("name") or "").strip()
            download_url = _safe_release_download_url(asset.get("browser_download_url"))
            if not download_url:
                continue
            raw_size = asset.get("size")
            size = (
                raw_size
                if isinstance(raw_size, int) and not isinstance(raw_size, bool) and raw_size >= 0
                else None
            )
            if name == SINGLE_EXE_ASSET_NAME and exe_url is None:
                exe_url, exe_size = download_url, size
            elif name == expected_zip_name and zip_url is None:
                zip_url, zip_size = download_url, size
            elif name == CHECKSUMS_ASSET_NAME and checksums_url is None:
                checksums_url = download_url

    return {
        "current_version": current or str(current_version).strip(),
        "latest_version": latest,
        "update_available": is_newer_version(latest, current or current_version),
        "release_url": release_url,
        "release_name": release_name,
        "published_at": published_at,
        "exe_url": exe_url,
        "exe_size": exe_size,
        "zip_url": zip_url,
        "zip_size": zip_size,
        "checksums_url": checksums_url,
    }


def _attach_install_capabilities(parsed: dict[str, Any], install_info: dict[str, Any]) -> dict[str, Any]:
    mode = str(install_info.get("install_mode") or "source")
    can_update = bool(install_info.get("can_self_update"))
    reason = install_info.get("update_disabled_reason")
    asset_name: str | None = None
    asset_size: int | None = None
    asset_url: str | None = None

    if mode == "single-exe":
        asset_name = SINGLE_EXE_ASSET_NAME
        asset_size = parsed.get("exe_size")
        asset_url = parsed.get("exe_url")
    elif mode == "portable-zip":
        asset_name = portable_zip_asset_name(parsed["latest_version"])
        asset_size = parsed.get("zip_size")
        asset_url = parsed.get("zip_url")

    if can_update and parsed.get("update_available"):
        if not asset_url or not parsed.get("checksums_url"):
            can_update = False
            reason = _MISSING_ASSET_REASON
        elif isinstance(asset_size, int) and asset_size > MAX_UPDATE_ASSET_BYTES:
            can_update = False
            reason = "The update package exceeds the safety size limit."

    enriched = dict(parsed)
    enriched.update({
        "install_mode": mode,
        "can_self_update": can_update,
        "asset_name": asset_name,
        "asset_size": asset_size,
        "update_disabled_reason": reason,
    })
    return enriched


def _open_with_optional_cancel(
    connector: SafeConnector,
    url: str,
    *,
    headers: Mapping[str, str],
    cancel: threading.Event | None = None,
):
    if cancel is not None:
        try:
            return connector.open(url, headers=headers, cancel=cancel)
        except TypeError:
            pass
    return connector.open(url, headers=headers)


def check_latest_release(
    current_version: str,
    *,
    user_agent: str = "WorldMediaWindows",
    connector: SafeConnector | None = None,
    install_info: dict[str, Any] | None = None,
    cancel: threading.Event | None = None,
) -> dict[str, Any]:
    selected = connector or updates_connector()
    try:
        upstream = _open_with_optional_cancel(
            selected,
            LATEST_RELEASE_API,
            headers={
                "User-Agent": user_agent,
                "Accept": "application/vnd.github+json",
            },
            cancel=cancel,
        )
    except (MediaError, http.client.HTTPException, OSError) as error:
        if getattr(error, "code", "") == "MEDIA_CANCELLED":
            raise UpdateCancelled("Update check cancelled.") from error
        raise UpdateCheckError("Could not reach GitHub to check for updates.") from error

    chunks: list[bytes] = []
    try:
        if upstream.response.status != 200:
            raise UpdateCheckError(f"GitHub answered HTTP {upstream.response.status}.")
        total = 0
        for chunk in upstream.iter_chunks():
            if cancel is not None and cancel.is_set():
                raise UpdateCancelled("Update check cancelled.")
            total += len(chunk)
            if total > MAX_RELEASE_JSON_BYTES:
                raise UpdateCheckError("GitHub release response was too large.")
            chunks.append(chunk)
    except UpdateCancelled:
        raise
    except (MediaError, http.client.HTTPException, OSError) as error:
        raise UpdateCheckError("Could not read the GitHub release response.") from error
    finally:
        upstream.close()

    try:
        payload = json.loads(b"".join(chunks).decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise UpdateCheckError("GitHub release response was not valid JSON.") from error
    parsed = parse_latest_release_payload(payload, current_version)
    info = detect_install_mode() if install_info is None else install_info
    return _attach_install_capabilities(parsed, info)


def parse_sha256sums(text: str, target_filename: str) -> str:
    """Extract the expected lowercase 64-hex SHA-256 digest for target_filename."""
    if not isinstance(text, str) or not target_filename:
        raise SelfUpdateError("SHA256SUMS.txt is invalid.", code="CHECKSUM_INVALID")
    found: str | None = None
    cleaned = text.lstrip("\ufeff")
    for raw_line in cleaned.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        match = _SHA256_LINE_RE.match(line)
        if not match:
            continue
        digest = match.group(1).lower()
        name = match.group(2).strip()
        if name.startswith("./"):
            name = name[2:]
        if name == target_filename:
            if found is not None and found != digest:
                raise SelfUpdateError("SHA256SUMS.txt contains conflicting checksums.", code="CHECKSUM_INVALID")
            found = digest
    if not found:
        raise SelfUpdateError(
            f"SHA256SUMS.txt does not contain a valid SHA-256 digest for {target_filename}.",
            code="CHECKSUM_MISSING",
        )
    return found


def _file_sha256(path: Path, *, cancel: threading.Event | None = None) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        while True:
            if cancel is not None and cancel.is_set():
                raise UpdateCancelled("Update download cancelled.")
            chunk = handle.read(256 * 1024)
            if not chunk:
                break
            digest.update(chunk)
    return digest.hexdigest().lower()


def _has_pe_header(path: Path) -> bool:
    try:
        with path.open("rb") as handle:
            return handle.read(2) == b"MZ"
    except OSError:
        return False


def _response_content_length(response: Any) -> int | None:
    raw = None
    getheader = getattr(response, "getheader", None)
    if callable(getheader):
        raw = getheader("Content-Length")
    else:
        headers = getattr(response, "headers", None)
        if isinstance(headers, Mapping):
            raw = headers.get("Content-Length") or headers.get("content-length")
    if isinstance(raw, str):
        stripped = raw.strip()
        if stripped.isascii() and stripped.isdigit():
            return int(stripped)
    elif isinstance(raw, int) and not isinstance(raw, bool) and raw >= 0:
        return raw
    return None


def _inspect_and_extract_portable_zip(
    archive: Path,
    staging_dir: Path,
    *,
    cancel: threading.Event,
) -> Path:
    try:
        package = zipfile.ZipFile(archive)
    except (OSError, zipfile.BadZipFile) as error:
        raise SelfUpdateError("Downloaded update archive is not a valid ZIP.", code="INVALID_ZIP") from error

    with package:
        members = package.infolist()
        files = [member for member in members if not member.is_dir()]
        if not files or len(members) > MAX_ZIP_FILES:
            raise SelfUpdateError("Update archive file count is unsafe.", code="UNSAFE_ZIP")

        expanded = 0
        first_parts: set[str] = set()
        seen_names: set[str] = set()
        for member in members:
            if cancel.is_set():
                raise UpdateCancelled("Update download cancelled.")
            name = member.filename
            if not name or "\\" in name or "\0" in name or len(name) > 1024:
                raise SelfUpdateError("Update archive contains an unsafe path.", code="UNSAFE_ZIP")
            if member.flag_bits & 0x1:
                raise SelfUpdateError("Update archive contains an encrypted entry.", code="UNSAFE_ZIP")
            posix_path = PurePosixPath(name)
            if posix_path.is_absolute() or any(part in {"", ".", ".."} for part in posix_path.parts):
                raise SelfUpdateError("Update archive contains path traversal.", code="UNSAFE_ZIP")
            for part in posix_path.parts:
                stem = part.split(".", 1)[0].upper()
                if (
                    len(part) > 255
                    or ":" in part
                    or part.endswith((" ", "."))
                    or any(ord(ch) < 32 for ch in part)
                    or stem in _WINDOWS_DEVICE_NAMES
                ):
                    raise SelfUpdateError("Update archive contains a Windows-unsafe path.", code="UNSAFE_ZIP")
            mode = member.external_attr >> 16
            if stat.S_ISLNK(mode):
                raise SelfUpdateError("Update archive contains a symbolic link.", code="UNSAFE_ZIP")
            if member.file_size < 0 or member.file_size > MAX_ZIP_MEMBER_BYTES:
                raise SelfUpdateError("Update archive member exceeds the safety limit.", code="UNSAFE_ZIP")
            expanded += member.file_size
            if expanded > MAX_ZIP_EXPANDED_BYTES:
                raise SelfUpdateError("Update archive expands beyond the safety limit.", code="UNSAFE_ZIP")
            if member.file_size and (
                member.compress_size <= 0
                or member.file_size / member.compress_size > MAX_ZIP_COMPRESSION_RATIO
            ):
                raise SelfUpdateError("Update archive compression ratio is unsafe.", code="UNSAFE_ZIP")
            if posix_path.parts:
                first_parts.add(posix_path.parts[0])
            folded = "/".join(part.casefold() for part in posix_path.parts)
            if folded in seen_names:
                raise SelfUpdateError("Update archive contains duplicate paths.", code="UNSAFE_ZIP")
            seen_names.add(folded)

        strip_root: str | None = None
        if len(first_parts) == 1:
            candidate_root = next(iter(first_parts))
            # Strip the single wrapper folder (e.g. WorldMediaWindows/) when all files sit beneath it.
            if all(len(PurePosixPath(m.filename).parts) > 1 or m.is_dir() for m in members):
                strip_root = candidate_root

        if staging_dir.exists():
            shutil.rmtree(staging_dir, ignore_errors=True)
        staging_dir.mkdir(parents=True, exist_ok=False)
        resolved_root = staging_dir.resolve()

        for member in members:
            if cancel.is_set():
                raise UpdateCancelled("Update download cancelled.")
            parts = PurePosixPath(member.filename).parts
            rel_parts = parts[1:] if strip_root and parts and parts[0] == strip_root else parts
            if not rel_parts:
                continue
            if rel_parts[0].lower() in _PRESERVED_PORTABLE_LOWER:
                raise SelfUpdateError("Update archive attempted to overwrite user data.", code="UNSAFE_ZIP")
            target = resolved_root.joinpath(*rel_parts).resolve()
            try:
                target.relative_to(resolved_root)
            except ValueError:
                raise SelfUpdateError("Update archive extraction escaped staging.", code="UNSAFE_ZIP") from None
            if member.is_dir():
                target.mkdir(parents=True, exist_ok=True)
                continue
            target.parent.mkdir(parents=True, exist_ok=True)
            with package.open(member) as source, target.open("xb") as output:
                while True:
                    if cancel.is_set():
                        raise UpdateCancelled("Update download cancelled.")
                    chunk = source.read(256 * 1024)
                    if not chunk:
                        break
                    output.write(chunk)
                output.flush()
                os.fsync(output.fileno())

    staged_exe = staging_dir / SINGLE_EXE_ASSET_NAME
    if not staged_exe.is_file() or not _has_pe_header(staged_exe):
        raise SelfUpdateError(
            "Extracted update archive does not contain a valid WorldMediaWindows.exe.",
            code="INVALID_UPDATE_PACKAGE",
        )
    return staging_dir


_UPDATER_STRIPPED_ENV_PREFIXES = ("_mei", "_pyi_", "pyinstaller_")


def _clean_updater_env(environ: Mapping[str, str] | None = None) -> dict[str, str]:
    """Return a copy of the environment without PyInstaller onefile bootstrap variables."""
    source = os.environ if environ is None else environ
    return {
        str(key): str(value)
        for key, value in source.items()
        if not str(key).lower().startswith(_UPDATER_STRIPPED_ENV_PREFIXES)
    }


def _ps_single_quote(value: str) -> str:
    if "\r" in value or "\n" in value or "\0" in value:
        raise SelfUpdateError("Update path contains invalid control characters.", code="UNSAFE_PATH")
    return "'" + value.replace("'", "''") + "'"


def build_swap_script(
    *,
    install_mode: str,
    install_dir: Path,
    target_exe: Path,
    staged_path: Path,
    old_pid: int,
    parent_pid: int | None = None,
) -> str:
    """Build a self-deleting PowerShell swap script with strict single-quoted literal paths."""
    if install_mode not in {"single-exe", "portable-zip"}:
        raise SelfUpdateError("Unsupported installation mode for self-update.", code="UNSUPPORTED_MODE")
    if isinstance(old_pid, bool) or not isinstance(old_pid, int) or old_pid <= 0:
        raise SelfUpdateError("Invalid process identifier for self-update.", code="INVALID_PID")
    if parent_pid is not None:
        if isinstance(parent_pid, bool) or not isinstance(parent_pid, int) or parent_pid < 0:
            raise SelfUpdateError("Invalid parent process identifier for self-update.", code="INVALID_PID")
        resolved_parent_pid = 0 if parent_pid == old_pid else parent_pid
    else:
        resolved_parent_pid = 0

    q_install = _ps_single_quote(str(install_dir))
    q_target = _ps_single_quote(str(target_exe))
    q_staged = _ps_single_quote(str(staged_path))

    header = [
        "$ErrorActionPreference = 'Stop'",
        f"$oldPid = {old_pid}",
        f"$parentPid = {resolved_parent_pid}",
        f"$installDir = {q_install}",
        f"$targetExe = {q_target}",
        f"$stagedPath = {q_staged}",
        "$errorLog = Join-Path $installDir '.update-error.log'",
        "try {",
        "    $deadline = (Get-Date).AddSeconds(25)",
        "    while ((Get-Date) -lt $deadline) {",
        "        $alive = $false",
        "        if (Get-Process -Id $oldPid -ErrorAction SilentlyContinue) {",
        "            $alive = $true",
        "        }",
        "        if (-not $alive -and $parentPid -gt 0 -and (Get-Process -Id $parentPid -ErrorAction SilentlyContinue)) {",
        "            $alive = $true",
        "        }",
        "        if (-not $alive) {",
        "            foreach ($proc in (Get-Process -ErrorAction SilentlyContinue)) {",
        "                if ($proc.Id -eq $PID) { continue }",
        "                try {",
        "                    $procPath = $proc.Path",
        "                    if ($procPath -and ($procPath -ieq $targetExe)) {",
        "                        $alive = $true",
        "                        break",
        "                    }",
        "                } catch {}",
        "            }",
        "        }",
        "        if (-not $alive) { break }",
        "        Start-Sleep -Milliseconds 250",
        "    }",
    ]

    if install_mode == "single-exe":
        body = [
            "    Start-Sleep -Milliseconds 150",
            "    $bakExe = $targetExe + '.bak'",
            "    if (Test-Path -LiteralPath $bakExe) {",
            "        throw \"Previous update backup exists. Recover $bakExe before retrying.\"",
            "    }",
            "    $swapped = $false",
            "    for ($attempt = 0; $attempt -lt 15; $attempt++) {",
            "        try {",
            "            if (Test-Path -LiteralPath $targetExe) {",
            "                Move-Item -LiteralPath $targetExe -Destination $bakExe",
            "            }",
            "            Move-Item -LiteralPath $stagedPath -Destination $targetExe -Force",
            "            $swapped = $true",
            "            break",
            "        } catch {",
            "            if (Test-Path -LiteralPath $bakExe) {",
            "                try {",
            "                    Move-Item -LiteralPath $bakExe -Destination $targetExe -ErrorAction Stop",
            "                } catch {",
            "                    throw \"Update rollback incomplete. Restore the executable from $bakExe before retrying.\"",
            "                }",
            "            }",
            "            if ($attempt -eq 14) { throw }",
            "            Start-Sleep -Milliseconds 400",
            "        }",
            "    }",
            "    if (-not $swapped) { throw 'Executable swap did not complete.' }",
            "    Unblock-File -LiteralPath $targetExe -ErrorAction SilentlyContinue",
        ]
    else:
        body = [
            "    $preserved = @('worldmediawindows-data', 'profile', 'downloads', 'tools')",
            "    $backupDir = Join-Path $installDir ('.update-backup-' + $oldPid)",
            "    if (Test-Path -LiteralPath $backupDir) {",
            "        throw \"Previous update backup exists. Recover files from $backupDir before retrying.\"",
            "    }",
            "    New-Item -ItemType Directory -Path $backupDir | Out-Null",
            "    $swapped = $false",
            "    for ($attempt = 0; $attempt -lt 15; $attempt++) {",
            "        $backedUp = New-Object System.Collections.ArrayList",
            "        $placed = New-Object System.Collections.ArrayList",
            "        try {",
            "            $items = Get-ChildItem -LiteralPath $stagedPath -Force",
            "            foreach ($item in $items) {",
            "                $name = $item.Name",
            "                if ($preserved -contains $name.ToLowerInvariant()) { continue }",
            "                $dest = Join-Path $installDir $name",
            "                if (Test-Path -LiteralPath $dest) {",
            "                    $bakDest = Join-Path $backupDir $name",
            "                    Move-Item -LiteralPath $dest -Destination $bakDest -Force",
            "                    [void]$backedUp.Add($name)",
            "                }",
            "                Move-Item -LiteralPath $item.FullName -Destination $dest -Force",
            "                [void]$placed.Add($name)",
            "            }",
            "            $swapped = $true",
            "            break",
            "        } catch {",
            "            $rollbackFailed = $false",
            "            for ($i = $placed.Count - 1; $i -ge 0; $i--) {",
            "                $name = $placed[$i]",
            "                $dest = Join-Path $installDir $name",
            "                $stageDest = Join-Path $stagedPath $name",
            "                try {",
            "                    Move-Item -LiteralPath $dest -Destination $stageDest -Force -ErrorAction Stop",
            "                } catch { $rollbackFailed = $true }",
            "            }",
            "            for ($i = $backedUp.Count - 1; $i -ge 0; $i--) {",
            "                $name = $backedUp[$i]",
            "                $bakDest = Join-Path $backupDir $name",
            "                $dest = Join-Path $installDir $name",
            "                try {",
            "                    if (Test-Path -LiteralPath $dest) { throw 'Destination still occupied.' }",
            "                    Move-Item -LiteralPath $bakDest -Destination $dest -Force -ErrorAction Stop",
            "                } catch { $rollbackFailed = $true }",
            "            }",
            "            if ($rollbackFailed -or (Get-ChildItem -LiteralPath $backupDir -Force)) {",
            "                throw \"Update rollback incomplete. Restore remaining files from $backupDir before retrying.\"",
            "            }",
            "            if ($attempt -eq 14) { throw }",
            "            Start-Sleep -Milliseconds 400",
            "        }",
            "    }",
            "    if (-not $swapped) { throw 'Portable folder swap did not complete.' }",
            "    Unblock-File -LiteralPath $targetExe -ErrorAction SilentlyContinue",
            "    foreach ($sub in @('Lib', 'runtime', 'app')) {",
            "        $subPath = Join-Path $installDir $sub",
            "        if (Test-Path -LiteralPath $subPath) {",
            "            Get-ChildItem -LiteralPath $subPath -Filter '*.dll' -Recurse -ErrorAction SilentlyContinue |",
            "                ForEach-Object { Unblock-File -LiteralPath $_.FullName -ErrorAction SilentlyContinue }",
            "        }",
            "    }",
            "    Remove-Item -LiteralPath $stagedPath -Recurse -Force -ErrorAction SilentlyContinue",
            "    Remove-Item -LiteralPath $backupDir -Recurse -Force -ErrorAction SilentlyContinue",
        ]

    footer = [
        "    Get-ChildItem Env: -ErrorAction SilentlyContinue | Where-Object { $_.Name -like '_PYI*' -or $_.Name -like '_MEI*' -or $_.Name -like 'PYINSTALLER_*' } | ForEach-Object { Remove-Item -LiteralPath ('Env:' + $_.Name) -ErrorAction SilentlyContinue }",
        "    Start-Process -FilePath $targetExe -WorkingDirectory $installDir",
        "    Remove-Item -LiteralPath $errorLog -Force -ErrorAction SilentlyContinue",
        "} catch {",
        "    $errMsg = '[' + (Get-Date -Format 'o') + '] ' + $_.Exception.Message",
        "    try {",
        "        [System.IO.File]::WriteAllText($errorLog, $errMsg + [Environment]::NewLine, [System.Text.Encoding]::UTF8)",
        "    } catch {",
        "        try {",
        "            $fallbackLog = Join-Path $env:TEMP 'WorldMediaWindows-update-error.log'",
        "            [System.IO.File]::WriteAllText($fallbackLog, $errMsg + [Environment]::NewLine, [System.Text.Encoding]::UTF8)",
        "        } catch {}",
        "    }",
        "} finally {",
        "    Remove-Item -LiteralPath $PSCommandPath -Force -ErrorAction SilentlyContinue",
        "}",
        "",
    ]
    return "\r\n".join(header + body + footer)


def cleanup_old_update_artifacts(install_dir: Path | None = None) -> int:
    """Gently remove leftover backup/staging artifacts after a successful relaunch."""
    target_dir = install_dir
    if target_dir is None:
        info = detect_install_mode()
        target_dir = info.get("install_dir")
    if target_dir is None:
        return 0
    root = Path(target_dir)
    if not root.is_dir():
        return 0

    removed = 0
    try:
        entries = list(root.iterdir())
    except OSError:
        return 0

    for entry in entries:
        name = entry.name
        lower = name.lower()
        try:
            if lower in {
                f"{SINGLE_EXE_ASSET_NAME.lower()}.bak",
                f"{SINGLE_EXE_ASSET_NAME.lower()}.new",
            } and entry.is_file():
                if lower.endswith(".bak") and not entry.with_suffix("").is_file():
                    continue  # The original executable still needs recovery.
                entry.unlink(missing_ok=True)
                removed += 1
            elif lower.endswith(".part") and (
                lower.startswith("worldmediawindows") or lower.startswith(".update-")
            ) and entry.is_file():
                entry.unlink(missing_ok=True)
                removed += 1
            elif lower.startswith(".update-backup-") and entry.is_dir():
                # A nonempty backup may hold the last copy after failed rollback.
                entry.rmdir()
                removed += 1
            elif lower.startswith(".update-staging-") and entry.is_dir():
                shutil.rmtree(entry, ignore_errors=True)
                if not entry.exists():
                    removed += 1
        except OSError:
            pass
    return removed


class SelfUpdater:
    """Staged, SHA-256-verified self-updater for single-exe and portable-zip installs."""

    def __init__(
        self,
        *,
        current_version: str,
        user_agent: str = "WorldMediaWindows",
        api_connector: SafeConnector | None = None,
        download_connector: SafeConnector | None = None,
        install_detector: Callable[[], dict[str, Any]] = detect_install_mode,
        process_spawner: Callable[..., Any] | None = None,
        temp_dir: Path | None = None,
        shutdown_delay: float = 0.25,
    ) -> None:
        self._current_version = str(current_version).strip()
        self._user_agent = user_agent
        self._api_connector = api_connector
        self._download_connector = download_connector
        self._install_detector = install_detector
        self._process_spawner = process_spawner
        self._temp_dir = Path(temp_dir) if temp_dir is not None else None
        self._shutdown_delay = max(0.0, float(shutdown_delay))

        self._lock = threading.Lock()
        self._cancel = threading.Event()
        self._thread: threading.Thread | None = None
        self._shutdown_timer: threading.Timer | None = None
        self._closing = False
        self._staged: dict[str, Any] | None = None
        self._state = self._initial_state()

    @staticmethod
    def _initial_state() -> dict[str, Any]:
        return {
            "running": False,
            "phase": "idle",
            "ready": False,
            "version": None,
            "asset_name": None,
            "downloaded_bytes": 0,
            "total_bytes": 0,
            "progress": 0.0,
            "message": "",
            "error": None,
        }

    def status(self) -> dict[str, Any]:
        with self._lock:
            return dict(self._state)

    def start_download(self) -> dict[str, Any]:
        with self._lock:
            if self._closing:
                raise SelfUpdateError("The app is closing.", code="UPDATER_STOPPED", status=503, retryable=True)
            # The worker owns the shared download and staging names until its
            # finally block finishes, even after a timed-out cancellation.
            if self._thread is not None or self._state["phase"] == "applying":
                return dict(self._state)
            info = self._install_detector()
            if not info.get("can_self_update"):
                raise SelfUpdateError(
                    info.get("update_disabled_reason") or _SOURCE_DISABLED_REASON,
                    code="SELF_UPDATE_UNAVAILABLE",
                    status=409,
                )
            self._cleanup_staged_locked(keep_if_applying=False)
            cancel = threading.Event()
            self._cancel = cancel
            self._state = {
                **self._initial_state(),
                "running": True,
                "phase": "checking",
                "message": "Checking release metadata...",
            }
            thread = threading.Thread(
                target=self._run_download,
                args=(cancel, info),
                name="worldmedia-self-update",
                daemon=True,
            )
            self._thread = thread
            try:
                thread.start()
            except RuntimeError as error:
                self._thread = None
                message = "Could not start the update worker."
                self._state.update(running=False, phase="error", message=message, error=message)
                raise SelfUpdateError(message, code="UPDATE_START_FAILED") from error
            return dict(self._state)

    def cancel(self) -> dict[str, Any]:
        with self._lock:
            if self._state["phase"] == "applying":
                return dict(self._state)
            # Each run's event also serves as its unique generation token.
            cancel = self._cancel
            cancel.set()
            thread = self._thread
        if thread is not None and thread.is_alive() and thread is not threading.current_thread():
            thread.join(timeout=2.0)
        with self._lock:
            if self._cancel is not cancel or self._state["phase"] == "applying":
                return dict(self._state)
            if self._thread is not None:
                self._state["message"] = "Cancelling update download..."
            else:
                self._cleanup_staged_locked(keep_if_applying=False)
                self._state.update({
                    "running": False,
                    "phase": "cancelled",
                    "ready": False,
                    "progress": 0.0,
                    "message": "Update download cancelled.",
                    "error": None,
                })
            return dict(self._state)

    def apply(self, on_shutdown: Callable[[], None]) -> dict[str, Any]:
        with self._lock:
            if self._closing:
                raise SelfUpdateError("The app is closing.", code="UPDATER_STOPPED", status=503, retryable=True)
            if self._state["phase"] == "applying":
                return dict(self._state)
            if not self._state["ready"] or self._staged is None:
                raise SelfUpdateError("No verified update is ready to install.", code="UPDATE_NOT_READY", status=409)

            staged = dict(self._staged)
            install_mode = staged["install_mode"]
            staged_path: Path = staged["staged_path"]
            target_exe: Path = staged["target_exe"]
            install_dir: Path = staged["install_dir"]
            version: str = staged["version"]
            expected_sha256: str = staged["expected_sha256"]

            if install_mode == "single-exe":
                if not staged_path.is_file() or not _has_pe_header(staged_path):
                    self._invalidate_staged_locked()
                    raise SelfUpdateError("Staged update file is missing or invalid.", code="STAGED_UPDATE_INVALID", status=409)
                actual_sha256 = _file_sha256(staged_path)
                if not hmac.compare_digest(actual_sha256, expected_sha256):
                    self._invalidate_staged_locked()
                    raise SelfUpdateError("Staged update file failed SHA-256 verification.", code="CHECKSUM_MISMATCH", status=409)
            else:
                staged_exe = staged_path / SINGLE_EXE_ASSET_NAME
                if not staged_path.is_dir() or not staged_exe.is_file() or not _has_pe_header(staged_exe):
                    self._invalidate_staged_locked()
                    raise SelfUpdateError("Staged update folder is missing or incomplete.", code="STAGED_UPDATE_INVALID", status=409)

            parent_pid: int | None = None
            if getattr(sys, "frozen", False):
                ppid = os.getppid()
                if ppid > 0 and ppid != os.getpid():
                    parent_pid = ppid
            script_body = build_swap_script(
                install_mode=install_mode,
                install_dir=install_dir,
                target_exe=target_exe,
                staged_path=staged_path,
                old_pid=os.getpid(),
                parent_pid=parent_pid,
            )
            script_dir = self._temp_dir or Path(tempfile.gettempdir())
            script_dir.mkdir(parents=True, exist_ok=True)
            script_path = script_dir / f"WorldMediaWindows-update-{os.getpid()}.ps1"
            try:
                script_path.write_text(script_body, encoding="utf-8-sig", newline="")
            except OSError as error:
                raise SelfUpdateError("Could not write the update helper script.", code="APPLY_PREP_FAILED", status=500) from error

            cmd = [
                "powershell.exe",
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-WindowStyle",
                "Hidden",
                "-File",
                str(script_path),
            ]
            flags = getattr(subprocess, "CREATE_NO_WINDOW", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
            child_env = _clean_updater_env()
            try:
                if self._process_spawner is not None:
                    self._process_spawner(cmd, creationflags=flags, env=child_env)
                else:
                    subprocess.Popen(
                        cmd,
                        stdin=subprocess.DEVNULL,
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                        close_fds=True,
                        creationflags=flags,
                        env=child_env,
                    )
            except OSError as error:
                try:
                    script_path.unlink(missing_ok=True)
                except OSError:
                    pass
                raise SelfUpdateError("Could not launch the update installer.", code="APPLY_LAUNCH_FAILED", status=500) from error

            self._state.update({
                "running": False,
                "phase": "applying",
                "ready": False,
                "message": f"Restarting to install v{version}...",
                "error": None,
            })
            snapshot = dict(self._state)

        if self._shutdown_delay <= 0:
            on_shutdown()
        else:
            timer = threading.Timer(self._shutdown_delay, on_shutdown)
            timer.daemon = True
            with self._lock:
                self._shutdown_timer = timer
            timer.start()
        return snapshot

    def close(self, timeout: float = 5.0) -> bool:
        with self._lock:
            self._closing = True
            self._cancel.set()
            thread = self._thread
        joined = True
        if thread is not None and thread.is_alive() and thread is not threading.current_thread():
            thread.join(timeout=max(0.0, float(timeout)))
            joined = not thread.is_alive()
        with self._lock:
            self._cleanup_staged_locked(keep_if_applying=True)
        return joined

    shutdown = close

    def _invalidate_staged_locked(self) -> None:
        self._cleanup_staged_locked(keep_if_applying=False)
        self._state.update({
            "running": False,
            "phase": "error",
            "ready": False,
            "error": "Staged update could not be verified.",
            "message": "Staged update could not be verified.",
        })

    def _cleanup_staged_locked(self, *, keep_if_applying: bool) -> None:
        if keep_if_applying and self._state.get("phase") == "applying":
            return
        staged = self._staged
        self._staged = None
        if staged is None:
            return
        path = staged.get("staged_path")
        if isinstance(path, Path):
            try:
                if path.is_dir():
                    shutil.rmtree(path, ignore_errors=True)
                else:
                    path.unlink(missing_ok=True)
            except OSError:
                pass

    def _update_state(self, **fields: Any) -> None:
        with self._lock:
            self._state.update(fields)

    def _download_bytes_bounded(
        self,
        connector: SafeConnector,
        url: str,
        *,
        max_bytes: int,
        cancel: threading.Event,
    ) -> bytes:
        try:
            upstream = _open_with_optional_cancel(
                connector,
                url,
                headers={"User-Agent": self._user_agent, "Accept": "*/*"},
                cancel=cancel,
            )
        except (MediaError, http.client.HTTPException, OSError) as error:
            if getattr(error, "code", "") == "MEDIA_CANCELLED" or cancel.is_set():
                raise UpdateCancelled("Update download cancelled.") from error
            raise SelfUpdateError("Could not download release checksums.", code="CHECKSUM_DOWNLOAD_FAILED") from error

        chunks: list[bytes] = []
        try:
            if upstream.response.status != 200:
                raise SelfUpdateError(
                    f"GitHub answered HTTP {upstream.response.status} for SHA256SUMS.txt.",
                    code="CHECKSUM_DOWNLOAD_FAILED",
                )
            total = 0
            for chunk in upstream.iter_chunks():
                if cancel.is_set():
                    raise UpdateCancelled("Update download cancelled.")
                total += len(chunk)
                if total > max_bytes:
                    raise SelfUpdateError("SHA256SUMS.txt exceeded the safety size limit.", code="CHECKSUM_TOO_LARGE")
                chunks.append(chunk)
        except UpdateCancelled:
            raise
        except (MediaError, http.client.HTTPException, OSError) as error:
            if cancel.is_set():
                raise UpdateCancelled("Update download cancelled.") from error
            raise SelfUpdateError("Could not read SHA256SUMS.txt.", code="CHECKSUM_DOWNLOAD_FAILED") from error
        finally:
            upstream.close()
        return b"".join(chunks)

    def _run_download(self, cancel: threading.Event, info: dict[str, Any]) -> None:
        part_path: Path | None = None
        staging_dir: Path | None = None
        staged = None
        message = "Automatic update failed."

        try:
            install_mode = info["install_mode"]
            install_dir: Path = info["install_dir"]
            target_exe: Path = info["executable"]
            release = check_latest_release(
                self._current_version,
                user_agent=self._user_agent,
                connector=self._api_connector or updates_connector(),
                install_info=info,
                cancel=cancel,
            )
            if cancel.is_set():
                raise UpdateCancelled("Update download cancelled.")
            if not release.get("update_available"):
                raise SelfUpdateError("You are already on the latest version.", code="ALREADY_UP_TO_DATE")

            version = str(release["latest_version"])
            asset_name = (
                SINGLE_EXE_ASSET_NAME if install_mode == "single-exe" else portable_zip_asset_name(version)
            )
            asset_url = release.get("exe_url") if install_mode == "single-exe" else release.get("zip_url")
            declared_size = release.get("exe_size") if install_mode == "single-exe" else release.get("zip_size")
            checksums_url = release.get("checksums_url")
            if not asset_url or not checksums_url:
                raise SelfUpdateError(_MISSING_ASSET_REASON, code="MISSING_RELEASE_ASSET")

            dl_connector = self._download_connector or update_download_connector()
            checksums_raw = self._download_bytes_bounded(
                dl_connector,
                checksums_url,
                max_bytes=MAX_CHECKSUMS_BYTES,
                cancel=cancel,
            )
            try:
                checksums_text = checksums_raw.decode("utf-8")
            except UnicodeDecodeError as error:
                raise SelfUpdateError("SHA256SUMS.txt is not valid UTF-8.", code="CHECKSUM_INVALID") from error
            expected_sha256 = parse_sha256sums(checksums_text, asset_name)

            if cancel.is_set():
                raise UpdateCancelled("Update download cancelled.")

            part_path = install_dir / f"{asset_name}.part"
            part_path.unlink(missing_ok=True)

            total_bytes = int(declared_size) if isinstance(declared_size, int) and declared_size > 0 else 0
            if total_bytes > MAX_UPDATE_ASSET_BYTES:
                raise SelfUpdateError("Update package exceeds the safety size limit.", code="ASSET_TOO_LARGE")

            self._update_state(
                running=True,
                phase="downloading",
                ready=False,
                version=version,
                asset_name=asset_name,
                downloaded_bytes=0,
                total_bytes=total_bytes,
                progress=0.0,
                message=f"Downloading v{version}...",
                error=None,
            )

            try:
                upstream = _open_with_optional_cancel(
                    dl_connector,
                    asset_url,
                    headers={"User-Agent": self._user_agent, "Accept": "application/octet-stream"},
                    cancel=cancel,
                )
            except (MediaError, http.client.HTTPException, OSError) as error:
                if getattr(error, "code", "") == "MEDIA_CANCELLED" or cancel.is_set():
                    raise UpdateCancelled("Update download cancelled.") from error
                raise SelfUpdateError("Could not start the update download.", code="DOWNLOAD_FAILED") from error

            downloaded = 0
            try:
                if upstream.response.status != 200:
                    raise SelfUpdateError(
                        f"GitHub answered HTTP {upstream.response.status} while downloading {asset_name}.",
                        code="DOWNLOAD_FAILED",
                    )
                header_length = _response_content_length(upstream.response)
                if header_length is not None:
                    if header_length > MAX_UPDATE_ASSET_BYTES:
                        raise SelfUpdateError("Update package exceeds the safety size limit.", code="ASSET_TOO_LARGE")
                    if header_length > 0:
                        total_bytes = header_length
                        self._update_state(total_bytes=total_bytes)

                with part_path.open("wb") as output:
                    for chunk in upstream.iter_chunks():
                        if cancel.is_set():
                            raise UpdateCancelled("Update download cancelled.")
                        downloaded += len(chunk)
                        if downloaded > MAX_UPDATE_ASSET_BYTES:
                            raise SelfUpdateError("Update package exceeded the safety size limit.", code="ASSET_TOO_LARGE")
                        output.write(chunk)
                        progress = min(1.0, downloaded / total_bytes) if total_bytes > 0 else 0.0
                        self._update_state(
                            downloaded_bytes=downloaded,
                            total_bytes=total_bytes,
                            progress=progress,
                        )
                    output.flush()
                    os.fsync(output.fileno())
            except UpdateCancelled:
                raise
            except (MediaError, http.client.HTTPException, OSError) as error:
                if cancel.is_set():
                    raise UpdateCancelled("Update download cancelled.") from error
                raise SelfUpdateError("Update download failed before completing.", code="DOWNLOAD_FAILED") from error
            finally:
                upstream.close()

            if cancel.is_set():
                raise UpdateCancelled("Update download cancelled.")

            self._update_state(
                phase="verifying",
                downloaded_bytes=downloaded,
                total_bytes=max(total_bytes, downloaded),
                progress=1.0,
                message="Verifying SHA-256 checksum...",
            )
            actual_sha256 = _file_sha256(part_path, cancel=cancel)
            if not hmac.compare_digest(actual_sha256, expected_sha256):
                raise SelfUpdateError(
                    "Downloaded file failed SHA-256 verification.",
                    code="CHECKSUM_MISMATCH",
                )

            if install_mode == "single-exe":
                if not _has_pe_header(part_path):
                    raise SelfUpdateError(
                        "Downloaded file is not a valid Windows executable.",
                        code="INVALID_PE",
                    )
                staged_path = install_dir / f"{SINGLE_EXE_ASSET_NAME}.new"
                os.replace(part_path, staged_path)
                part_path = None
                staging_dir = staged_path
            else:
                self._update_state(phase="extracting", message=f"Extracting v{version}...")
                staging_dir = install_dir / f".update-staging-{version}"
                try:
                    staged_path = _inspect_and_extract_portable_zip(part_path, staging_dir, cancel=cancel)
                except (zipfile.BadZipFile, zlib.error, EOFError, OSError) as error:
                    raise SelfUpdateError("Could not extract the update ZIP.", code="INVALID_ZIP") from error
                part_path.unlink(missing_ok=True)
                part_path = None

            staged = {
                "install_mode": install_mode,
                "install_dir": install_dir,
                "target_exe": target_exe,
                "staged_path": staged_path,
                "expected_sha256": expected_sha256,
                "version": version,
                "asset_name": asset_name,
            }
        except UpdateCancelled:
            cancel.set()
        except (SelfUpdateError, UpdateCheckError, MediaError, http.client.HTTPException, OSError) as error:
            message = safe_message(str(error)) or "Automatic update failed."
        except Exception:
            # Don't expose arbitrary library exception text to the UI.
            message = "Automatic update failed unexpectedly."
        finally:
            if staged is None:
                self._cleanup_local_paths(part_path, staging_dir)
            with self._lock:
                self._thread = None
                self._state["running"] = False
                if cancel.is_set():
                    if staged is not None:
                        self._cleanup_local_paths(None, staging_dir)
                    self._state.update(phase="cancelled", ready=False, progress=0.0,
                                       message="Update download cancelled.", error=None)
                elif staged is None:
                    self._state.update(phase="error", ready=False, message=message, error=message)
                else:
                    self._staged = staged
                    self._state.update(
                        phase="ready", ready=True, error=None,
                        message=f"v{version} is verified and ready. Your favorites and data folder stay untouched.",
                    )

    @staticmethod
    def _cleanup_local_paths(part_path: Path | None, staging_dir: Path | None) -> None:
        if part_path is not None:
            try:
                part_path.unlink(missing_ok=True)
            except OSError:
                pass
        if staging_dir is not None:
            try:
                if staging_dir.is_file():
                    staging_dir.unlink(missing_ok=True)
                elif staging_dir.exists():
                    shutil.rmtree(staging_dir, ignore_errors=True)
            except OSError:
                pass
