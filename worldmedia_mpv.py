"""Verified mpv discovery, probing, and managed installation.

Search order:
1. ``WORLDMEDIA_MPV_PATH`` when it points at an executable.
2. Managed copy in the portable data directory: ``<state_root>/tools/mpv/mpv.exe``.
3. Managed copy in the user LocalAppData directory:
   ``%LOCALAPPDATA%\\WorldMediaWindows\\tools\\mpv\\mpv.exe``
   (or ``%APPDATA%\\WorldMediaWindows`` when LocalAppData is unset).
4. ``mpv`` / ``mpv.exe`` on ``PATH``.

The managed archive is the generic x86_64 7z from shinchiro/mpv-winbuild-cmake.
Release identity, asset name, size, content type, and SHA-256 digest are
checked before Windows ``tar.exe`` may list the archive. Extraction runs only
after the streamed digest matches and every member passes the path, link,
count, and size audit. If tar lacks the codec, a local 7-Zip or a temporary
digest-verified 7zr.exe from ip7z/7zip streams the audited members instead.
Removal deletes only that managed ``tools/mpv``
directory.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import math
import os
import queue
import re
import secrets
import shutil
import stat
import subprocess
import threading
import time
from dataclasses import dataclass, replace
from pathlib import Path, PurePosixPath
from typing import Callable

from worldmedia_media import MediaError, ResolvedTarget, SafeConnector
from worldmedia_runtime import RuntimePaths, get_runtime_paths, legacy_state_root, probe_writable
from worldmedia_security import safe_message


GITHUB_REPOSITORY = "shinchiro/mpv-winbuild-cmake"
GITHUB_RELEASE_API = f"https://api.github.com/repos/{GITHUB_REPOSITORY}/releases/latest"
SEVEN_ZIP_REPOSITORY = "ip7z/7zip"
SEVEN_ZIP_RELEASE_API = f"https://api.github.com/repos/{SEVEN_ZIP_REPOSITORY}/releases/latest"
SEVEN_ZIP_MIN_BYTES = 200 * 1024
SEVEN_ZIP_MAX_BYTES = 5 * 1024 * 1024
ASSET_NAME_RE = re.compile(r"^mpv-x86_64-\d{8}-git-[0-9a-f]+\.7z$")
ASSET_MIN_BYTES = 10 * 1024 * 1024
ASSET_MAX_BYTES = 150 * 1024 * 1024
DOWNLOAD_MAX_BYTES = 160 * 1024 * 1024
MAX_RELEASE_JSON_BYTES = 4 * 1024 * 1024
MAX_ARCHIVE_FILES = 5000
MAX_ARCHIVE_EXPANDED_BYTES = 1024 * 1024 * 1024
TAR_OUTPUT_LIMIT = 8 * 1024 * 1024
PROBE_TIMEOUT = 15
PROBE_OUTPUT_LIMIT = 64 * 1024
LISTING_TIMEOUT = 30
EXTRACT_TIMEOUT = 120
USER_AGENT = "WorldMediaWindows/0.2.106"
ALLOWED_CONTENT_TYPES = frozenset({
    "application/x-7z-compressed",
    "application/octet-stream",
})
WINDOWS_DEVICE_NAMES = frozenset({
    "CON", "PRN", "AUX", "NUL", "CONIN$", "CONOUT$",
    *(f"COM{number}" for number in range(1, 10)),
    *(f"LPT{number}" for number in range(1, 10)),
})
_TAR_DATE_RE = (
    r"(?:"
    r"[^\s/\\:]{1,12}\s+\d{1,2}\.?\s+(?:\d{1,2}:\d{2}(?::\d{2})?|\d{4}[^\s/\\:]{0,2})"
    r"|"
    r"\d{1,2}\.?\s+[^\s/\\:]{1,12}\s+(?:\d{1,2}:\d{2}(?::\d{2})?|\d{4}[^\s/\\:]{0,2})"
    r"|"
    r"\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\s+\d{1,2}:\d{2}(?::\d{2})?"
    r"|"
    r"\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?"
    r")"
)
_TAR_LISTING_RE = re.compile(
    r"^(?P<mode>[a-zA-Z-]{10})"
    r"\s+\d+"
    r"\s+\S+"
    r"\s+\S+"
    r"\s+(?P<size>[0-9]{1,20})"
    r"\s+" + _TAR_DATE_RE
    + r" (?P<name>.+)$"
)
_VERSION_BANNER_RE = re.compile(
    r"^[ \t]*(?:\ufeff[ \t]*)?(?:\[[A-Za-z0-9_./-]{1,64}\][ \t]+)?mpv[ \t]+"
    r"(?P<version>[A-Za-z0-9][A-Za-z0-9._+-]{0,127})"
    r"(?=[ \t]|\Z)"
)
_VERSION_TOKEN_RE = re.compile(
    r"(?:v?[0-9]+(?:[._+-][A-Za-z0-9._+-]+)?|git-[A-Za-z0-9][A-Za-z0-9._+-]*|unknown)"
)
_TAG_RE = re.compile(r"^[A-Za-z0-9._-]{1,64}$")
_TEMP_PREFIXES = (".staging-mpv-", ".download-mpv-", ".previous-mpv-")


def mpv_picture_properties(picture: dict | None = None) -> dict:
    """Translate only the five Picture controls into native mpv properties."""
    if picture is None:
        picture = {}
    if not isinstance(picture, dict) or picture.keys() - {"brightness", "contrast", "saturation", "hue", "fit"}:
        raise ValueError("Invalid picture settings")

    def slider(key, neutral=100, span=100):
        value = picture.get(key, neutral)
        if isinstance(value, bool) or not isinstance(value, (float, int)) or not neutral - span <= value <= neutral + span:
            raise ValueError("Invalid picture slider")
        return value - neutral

    fit = picture.get("fit", "whole")
    zoom = {"whole": 1, "fill": 1, "zoom-110": 1.10, "zoom-125": 1.25, "zoom-133": 1.33}
    if not isinstance(fit, str) or fit not in zoom:
        raise ValueError("Invalid picture fit")
    return {
        "brightness": slider("brightness"),
        "contrast": slider("contrast"),
        "saturation": slider("saturation"),
        "hue": slider("hue", 0, 180) / 1.8,
        "panscan": 1.0 if fit == "fill" else 0.0,
        "video-zoom": math.log2(zoom[fit]),
    }


class MpvError(RuntimeError):
    code = "MPV_ERROR"
    retryable = False

    def __init__(self, message: str, *, code: str | None = None, retryable: bool | None = None) -> None:
        super().__init__(safe_message(message))
        if code:
            self.code = code
        if retryable is not None:
            self.retryable = retryable


class InstallCancelled(MpvError):
    code = "INSTALL_CANCELLED"


@dataclass(frozen=True, slots=True)
class MpvCandidate:
    source: str
    mpv_path: Path
    managed: bool


@dataclass(slots=True)
class ProbeResult:
    ready: bool
    version: str | None
    reason: str | None = None

    @classmethod
    def failure(cls, reason: str) -> ProbeResult:
        return cls(False, None, safe_message(reason))


@dataclass(slots=True)
class MpvStatus:
    state: str = "missing"
    source: str | None = None
    mpv_path: str | None = None
    version: str | None = None
    progress: float | None = None
    error: dict | None = None
    managed: bool = False
    actionable_reason: str | None = None

    installing: bool = False
    cancel_requested: bool = False

    def as_data(self) -> dict:
        return {
            "state": self.state,
            "source": self.source,
            "mpv_path": self.mpv_path,
            "version": self.version,
            "progress": self.progress,
            "error": None if self.error is None else dict(self.error),
            "managed": self.managed,
            "actionable_reason": self.actionable_reason,
            **({"installing": True, "cancel_requested": self.cancel_requested} if self.installing else {}),
        }


@dataclass(frozen=True, slots=True)
class ReleaseAsset:
    release_id: int
    release_name: str
    tag_name: str
    published_at: str
    asset_id: int
    name: str
    size: int
    digest: str
    download_url: str


@dataclass(frozen=True, slots=True)
class ArchiveMember:
    mode: str
    size: int
    name: str

    @property
    def is_directory(self) -> bool:
        return self.mode[:1] in {"d", "D"}

    @property
    def is_regular_file(self) -> bool:
        return self.mode[:1] == "-"

    @property
    def is_link(self) -> bool:
        kind = self.mode[:1]
        return kind in {"l", "L", "h", "H"} or "->" in self.name or " link to " in self.name


def _windows_process_flags() -> int:
    return getattr(subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0


def _is_reparse(path: Path) -> bool:
    try:
        if path.is_symlink():
            return True
        if hasattr(os.path, "isjunction") and os.path.isjunction(path):
            return True
        info = path.lstat()
    except OSError:
        return False
    return bool(getattr(info, "st_reparse_tag", 0))


def _reject_reparse_between(path: Path, boundary: Path) -> None:
    current = path.absolute()
    limit = boundary.absolute()
    while True:
        if _is_reparse(current):
            raise MpvError("Managed mpv paths cannot use links or junctions.", code="UNSAFE_PATH")
        if current == limit:
            break
        if current.parent == current:
            raise MpvError("Managed mpv root is outside its runtime boundary.", code="UNSAFE_PATH")
        current = current.parent


def _assert_tree_has_no_reparse(root: Path) -> None:
    if _is_reparse(root):
        raise MpvError("Refusing to use a linked mpv directory.", code="UNSAFE_PATH")
    for current, dirs, files in os.walk(root, followlinks=False):
        for name in list(dirs) + list(files):
            member = Path(current) / name
            info = member.lstat()
            if _is_reparse(member) or (stat.S_ISREG(info.st_mode) and info.st_nlink > 1):
                raise MpvError("mpv tree contains a link or junction.", code="UNSAFE_ARCHIVE")


def managed_directory(paths: RuntimePaths, destination: str) -> tuple[Path, str, Path]:
    """Return ``(mpv_dir, source_label, boundary)`` for a managed destination."""

    if destination == "portable":
        root = paths.state_root / "tools" / "mpv"
        source = "portable"
        boundary = paths.state_root
    elif destination == "user":
        base = legacy_state_root()
        if base is None:
            raise MpvError(
                "The user LocalAppData location is not available.",
                code="INVALID_DESTINATION",
            )
        root = base / "tools" / "mpv"
        source = "user"
        boundary = base
    else:
        raise MpvError("Managed mpv destination is invalid.", code="INVALID_DESTINATION")
    _reject_reparse_between(root, boundary)
    try:
        root.absolute().relative_to(boundary.absolute())
    except ValueError:
        raise MpvError("Managed mpv root is outside its runtime boundary.", code="UNSAFE_PATH") from None
    if root.name.lower() != "mpv":
        raise MpvError("Managed mpv directory name is invalid.", code="UNSAFE_PATH")
    return root, source, boundary


def _version_from_output(stdout: str, stderr: str = "") -> str | None:
    for output in (stdout, stderr):
        if len(output) > PROBE_OUTPUT_LIMIT:
            continue
        for line in output.split("\n"):
            banner = _VERSION_BANNER_RE.match(line.rstrip("\r"))
            if banner:
                version = banner.group("version")
                if _VERSION_TOKEN_RE.fullmatch(version):
                    return version
    return None


def _mpv_sibling(path: Path, suffix: str) -> Path | None:
    sibling = path.with_suffix(suffix)
    try:
        if (path.is_file() and sibling.is_file() and not _is_reparse(sibling)
                and sibling.resolve(strict=True).parent == path.resolve(strict=True).parent):
            return sibling
    except (OSError, RuntimeError):
        pass
    return None


def _probe_env() -> dict[str, str]:
    blocked = {"mpv_verbose", "mpv_leak_report", "mpv_home"}
    return {name: value for name, value in os.environ.items() if name.casefold() not in blocked}


def _capture_version(command: list[str], env: dict[str, str]) -> subprocess.CompletedProcess:
    process = subprocess.Popen(
        command, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        shell=False, creationflags=_windows_process_flags(), env=env,
    )
    deadline = time.monotonic() + PROBE_TIMEOUT
    results: queue.SimpleQueue = queue.SimpleQueue()

    def read_stream(pipe, name: str) -> None:
        try:
            with pipe:
                output = pipe.read(PROBE_OUTPUT_LIMIT + 1)
        except OSError:
            results.put((name, None))
        else:
            results.put((name, output))

    # Read both pipes concurrently. Keep the deadline even if a child inherits a pipe.
    output = {}
    try:
        for name, pipe in (("stdout", process.stdout), ("stderr", process.stderr)):
            threading.Thread(target=read_stream, args=(pipe, name), daemon=True).start()
        for _ in range(2):
            try:
                name, data = results.get(timeout=max(0, deadline - time.monotonic()))
            except queue.Empty:
                raise subprocess.TimeoutExpired(command, PROBE_TIMEOUT) from None
            if data is None:
                raise subprocess.SubprocessError("mpv version output could not be read.")
            if len(data) > PROBE_OUTPUT_LIMIT:
                raise OverflowError
            output[name] = data.decode("utf-8", "replace")
        code = process.wait(timeout=max(0, deadline - time.monotonic()))
        return subprocess.CompletedProcess(command, code, output["stdout"], output["stderr"])
    finally:
        if process.poll() is None:
            try:
                process.kill()
                process.wait(timeout=2)
            except (OSError, subprocess.TimeoutExpired):
                pass


def _run_version_probe(
    path: Path, runner: Callable, env: dict[str, str], *, staged: bool,
) -> subprocess.CompletedProcess:
    # Windows scanners can briefly lock a freshly extracted executable.
    retries = 2 if staged else 0
    command = [str(path), "--no-config", "--version"]
    while True:
        try:
            if runner is subprocess.run:
                return _capture_version(command, env)
            return runner(
                command,
                check=False,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=PROBE_TIMEOUT,
                stdin=subprocess.DEVNULL,
                shell=False,
                creationflags=_windows_process_flags(),
                env=env,
            )
        except OSError as error:
            winerror = getattr(error, "winerror", None)
            locked = os.name == "nt" and (
                winerror in (5, 32) or (winerror is None and isinstance(error, PermissionError))
            )
            if not retries or not locked:
                raise
            retries -= 1
            time.sleep(0.2)
            if not path.is_file() or _is_reparse(path):
                raise


def probe_mpv(
    mpv_path: Path, runner: Callable = subprocess.run, *, managed: bool = False, staged: bool = False,
) -> ProbeResult:
    env = _probe_env()
    try:
        path = mpv_path.absolute()
    except OSError:
        return ProbeResult.failure("mpv version probe could not run.")
    while True:
        try:
            linked = _is_reparse(path)
            if linked and (managed or path.suffix.casefold() == ".com"):
                reason = "Managed mpv.exe cannot be a link." if managed else "mpv executable cannot be a link."
                return ProbeResult.failure(reason)
            if not path.is_file():
                return ProbeResult.failure("mpv.exe was not found.")
            completed = _run_version_probe(path, runner, env, staged=staged)
        except OverflowError:
            return ProbeResult.failure("mpv version output is too large.")
        except (OSError, subprocess.SubprocessError):
            return ProbeResult.failure("mpv version probe could not run.")
        code = getattr(completed, "returncode", 1)
        if type(code) is not int or not -(2**31) <= code < 2**32:
            return ProbeResult.failure("mpv version probe returned an error.")
        if code != 0:
            return ProbeResult.failure(f"mpv version probe returned an error (exit {code}).")
        stdout = getattr(completed, "stdout", "") or ""
        stderr = getattr(completed, "stderr", "") or ""
        if max(len(stdout), len(stderr)) > PROBE_OUTPUT_LIMIT:
            return ProbeResult.failure("mpv version output is too large.")
        version = _version_from_output(stdout, stderr)
        if version:
            return ProbeResult(True, version)
        # The GUI executable may only expose console output through mpv.com.
        sibling = None
        if not managed and path.name.casefold() == "mpv.exe":
            if not linked and not _is_reparse(path):
                sibling = _mpv_sibling(path, ".com")
            elif linked:
                try:
                    resolved = path.resolve(strict=True)
                except (OSError, RuntimeError):
                    resolved = None
                if (resolved is not None and resolved.name.casefold() == "mpv.exe"
                        and not _is_reparse(resolved)):
                    sibling = _mpv_sibling(resolved, ".com")
        elif not linked and path.name.casefold() == "mpv.exe" and not _is_reparse(path):
            sibling = _mpv_sibling(path, ".com")
        if sibling is not None:
            path = sibling
            continue
        if stdout.strip() or stderr.strip():
            return ProbeResult.failure("mpv version output is invalid.")
        return ProbeResult.failure("mpv version probe returned empty output.")


def _override_candidate() -> MpvCandidate | None:
    raw = os.environ.get("WORLDMEDIA_MPV_PATH", "")
    if not raw.strip():
        return None
    if any(ord(character) < 32 for character in raw):
        return MpvCandidate("override", Path("mpv.exe"), False)
    given = Path(raw).expanduser()
    target = given / "mpv.exe" if given.is_dir() else given
    return MpvCandidate("override", target, False)


def _owns_install(root: Path) -> bool:
    manifest = root / "manifest.json"
    try:
        if _is_reparse(manifest) or manifest.stat().st_size > 16384:
            return False
        data = json.loads(manifest.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return False
    return (isinstance(data, dict) and data.get("schema_version") == 1
            and data.get("repository") == GITHUB_REPOSITORY
            and isinstance(data.get("asset_digest"), str)
            and re.fullmatch(r"sha256:[0-9a-f]{64}", data["asset_digest"]) is not None
            and data.get("verified_digest") == data["asset_digest"])


def _managed_file_candidate(root: Path, source: str) -> MpvCandidate | None:
    executable = root / "mpv.exe"
    if not executable.is_file() or _is_reparse(executable):
        return None
    return MpvCandidate(source, executable, _owns_install(root))


def _registry_path_entries() -> list[str]:
    if os.name != "nt":
        return []
    try:
        import winreg
    except ImportError:
        return []
    entries: list[str] = []
    locations = (
        (winreg.HKEY_CURRENT_USER, r"Environment"),
        (winreg.HKEY_LOCAL_MACHINE, r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment"),
    )
    for hive, subkey in locations:
        try:
            with winreg.OpenKey(hive, subkey) as key:
                value, _kind = winreg.QueryValueEx(key, "Path")
        except OSError:
            continue
        if not isinstance(value, str):
            continue
        for raw in value.split(os.pathsep):
            cleaned = os.path.expandvars(raw.strip().strip('"'))
            if cleaned:
                entries.append(cleaned)
    return entries


def _standard_windows_mpv_dirs() -> list[Path]:
    if os.name != "nt":
        return []
    dirs: list[Path] = []
    local_app_data = os.environ.get("LOCALAPPDATA", "")
    user_profile = os.environ.get("USERPROFILE", "")
    program_data = os.environ.get("ProgramData", "")
    program_files = os.environ.get("ProgramFiles", "")
    program_files_x86 = os.environ.get("ProgramFiles(x86)", "")
    if local_app_data:
        dirs.extend([
            Path(local_app_data) / "Microsoft" / "WinGet" / "Links",
            Path(local_app_data) / "Programs" / "mpv",
            Path(local_app_data) / "mpv",
        ])
    if user_profile:
        dirs.extend([
            Path(user_profile) / "scoop" / "shims",
            Path(user_profile) / "scoop" / "apps" / "mpv" / "current",
            Path(user_profile) / "mpv",
        ])
    if program_data:
        dirs.append(Path(program_data) / "chocolatey" / "bin")
    if program_files:
        dirs.extend([
            Path(program_files) / "mpv",
            Path(program_files) / "mpv.net",
        ])
    if program_files_x86:
        dirs.append(Path(program_files_x86) / "mpv")
    dirs.append(Path(r"C:\mpv"))
    return dirs


def _system_mpv_candidates() -> list[MpvCandidate]:
    found: list[MpvCandidate] = []
    for raw_dir in _registry_path_entries():
        directory = Path(raw_dir)
        for name in ("mpv.exe", "mpv.com"):
            candidate = directory / name
            try:
                if candidate.is_file():
                    if candidate.name.casefold() == "mpv.com":
                        candidate = _mpv_sibling(candidate, ".exe") or candidate
                    found.append(MpvCandidate("PATH", candidate, False))
                    break
            except OSError:
                continue
    for directory in _standard_windows_mpv_dirs():
        for name in ("mpv.exe", "mpv.com"):
            candidate = directory / name
            try:
                if candidate.is_file():
                    if candidate.name.casefold() == "mpv.com":
                        candidate = _mpv_sibling(candidate, ".exe") or candidate
                    found.append(MpvCandidate("PATH", candidate, False))
                    break
            except OSError:
                continue
    return found


def discovery_candidates(paths: RuntimePaths | None = None) -> list[MpvCandidate]:
    selected = paths or get_runtime_paths()
    candidates: list[MpvCandidate] = []
    override = _override_candidate()
    if override is not None:
        candidates.append(override)
    try:
        portable_root, _source, _boundary = managed_directory(selected, "portable")
    except MpvError:
        portable_root = None
    if portable_root is not None:
        portable = _managed_file_candidate(portable_root, "portable")
        if portable is not None:
            candidates.append(portable)
    try:
        user_root, _source, _boundary = managed_directory(selected, "user")
    except MpvError:
        user_root = None
    if user_root is not None:
        user = _managed_file_candidate(user_root, "user")
        if user is not None:
            candidates.append(user)
    system = shutil.which("mpv") or shutil.which("mpv.exe")
    if system:
        executable = Path(system)
        if executable.suffix.casefold() not in {".exe", ".com"}:
            direct_exe = shutil.which("mpv.exe")
            if direct_exe:
                executable = Path(direct_exe)
        if executable.name.casefold() == "mpv.com":
            executable = _mpv_sibling(executable, ".exe") or executable
        candidates.append(MpvCandidate("PATH", executable, False))
    candidates.extend(_system_mpv_candidates())
    unique: list[MpvCandidate] = []
    seen: set[str] = set()
    for candidate in candidates:
        try:
            key = str(candidate.mpv_path.resolve()).casefold()
        except (OSError, RuntimeError):
            key = str(candidate.mpv_path).casefold()
        if key not in seen:
            seen.add(key)
            unique.append(candidate)
    return unique


def discover_mpv(
    paths: RuntimePaths | None = None,
    *,
    runner: Callable = subprocess.run,
) -> tuple[MpvStatus, MpvCandidate | None]:
    failures: list[str] = []
    for candidate in discovery_candidates(paths):
        probe = probe_mpv(candidate.mpv_path, runner, managed=candidate.managed)
        if probe.ready:
            try:
                located = str(candidate.mpv_path.resolve())
            except (OSError, RuntimeError):
                located = str(candidate.mpv_path)
            return MpvStatus(
                state="ready",
                source=candidate.source,
                mpv_path=located,
                version=probe.version,
                managed=candidate.managed,
            ), candidate
        failures.append(f"{candidate.source}: {probe.reason or 'not usable'}")
    reason = "No usable mpv executable was found."
    if failures:
        reason += " " + " ".join(failures)
    reason += " Install the verified managed build or choose a writable destination."
    return MpvStatus(state="missing", actionable_reason=safe_message(reason)), None


def _github_target_allowed(target: ResolvedTarget) -> bool:
    return target.scheme == "https" and target.host in {
        "api.github.com",
        "github.com",
        "release-assets.githubusercontent.com",
        "objects.githubusercontent.com",
    }


def github_connector() -> SafeConnector:
    return SafeConnector(target_policy=_github_target_allowed, idle_timeout=30)


def parse_release_asset(
    value: object,
    *,
    minimum_size: int = ASSET_MIN_BYTES,
    maximum_size: int = ASSET_MAX_BYTES,
) -> ReleaseAsset:
    return _parse_github_asset(value, GITHUB_REPOSITORY, ASSET_NAME_RE, ALLOWED_CONTENT_TYPES,
                               minimum_size, maximum_size)


def parse_7zr_asset(value: object) -> ReleaseAsset:
    return _parse_github_asset(value, SEVEN_ZIP_REPOSITORY, re.compile(r"7zr\.exe"),
                               {"application/x-msdownload", "application/octet-stream"},
                               SEVEN_ZIP_MIN_BYTES, SEVEN_ZIP_MAX_BYTES)


def _parse_github_asset(
    value: object, repository: str, name_pattern: re.Pattern[str],
    content_types: set[str] | frozenset[str], minimum_size: int, maximum_size: int,
) -> ReleaseAsset:
    if not isinstance(value, dict):
        raise MpvError("GitHub release response is invalid.", code="INVALID_RELEASE")
    api_url = value.get("url")
    if not isinstance(api_url, str) or not re.fullmatch(
        rf"https://api\.github\.com/repos/{re.escape(repository)}/releases/\d+",
        api_url,
    ):
        raise MpvError("GitHub release repository identity is invalid.", code="INVALID_RELEASE")
    tag_name = value.get("tag_name")
    if not isinstance(tag_name, str) or not _TAG_RE.fullmatch(tag_name):
        raise MpvError("GitHub release tag is invalid.", code="INVALID_RELEASE")
    if value.get("draft") is True or value.get("prerelease") is True:
        raise MpvError("GitHub release state is not approved.", code="INVALID_RELEASE")
    assets = value.get("assets")
    if not isinstance(assets, list):
        raise MpvError("GitHub release asset list is invalid.", code="INVALID_RELEASE")
    matches = []
    for asset in assets:
        if not isinstance(asset, dict):
            continue
        name = asset.get("name")
        if isinstance(name, str) and name_pattern.fullmatch(name):
            matches.append(asset)
    if len(matches) != 1:
        raise MpvError(f"Expected one matching release asset in {repository}.", code="INVALID_ASSET")
    asset = matches[0]
    name = asset["name"]
    size = asset.get("size")
    digest = asset.get("digest")
    download_url = asset.get("browser_download_url")
    if asset.get("state") != "uploaded" or not isinstance(size, int) or isinstance(size, bool):
        raise MpvError("Release asset state or size is invalid.", code="INVALID_ASSET")
    if not minimum_size <= size <= maximum_size:
        raise MpvError("Release asset size is outside the approved range.", code="INVALID_ASSET")
    content_type = asset.get("content_type")
    if not isinstance(content_type, str) or content_type not in content_types:
        raise MpvError("Release asset content type is invalid.", code="INVALID_ASSET")
    # GitHub publishes sha256 digests on current release assets. A missing or
    # malformed digest is rejected so extraction can never run unverified.
    if not isinstance(digest, str) or not re.fullmatch(r"sha256:[0-9a-f]{64}", digest):
        raise MpvError("Release asset has no valid GitHub SHA-256 digest.", code="INVALID_ASSET")
    if not isinstance(download_url, str) or not re.fullmatch(
        rf"https://github\.com/{re.escape(repository)}/releases/download/"
        rf"{re.escape(tag_name)}/{re.escape(name)}",
        download_url,
    ):
        raise MpvError("Release asset download URL is invalid.", code="INVALID_ASSET")
    if not isinstance(value.get("id"), int) or isinstance(value.get("id"), bool):
        raise MpvError("GitHub release identifiers are invalid.", code="INVALID_RELEASE")
    if not isinstance(asset.get("id"), int) or isinstance(asset.get("id"), bool):
        raise MpvError("GitHub release identifiers are invalid.", code="INVALID_RELEASE")
    return ReleaseAsset(
        release_id=value["id"],
        release_name=str(value.get("name") or tag_name)[:256],
        tag_name=tag_name,
        published_at=str(value.get("published_at") or "")[:64],
        asset_id=asset["id"],
        name=name,
        size=size,
        digest=digest,
        download_url=download_url,
    )


def query_release_asset(
    connector: SafeConnector | None = None,
    *,
    minimum_size: int = ASSET_MIN_BYTES,
    maximum_size: int = ASSET_MAX_BYTES,
    cancel: threading.Event | None = None,
    retries: int = 3,
    on_upstream: Callable[[object | None], None] | None = None,
) -> ReleaseAsset:
    value = _read_github_release(connector or github_connector(), GITHUB_RELEASE_API,
                                 cancel or threading.Event(), retries, on_upstream)
    return parse_release_asset(value, minimum_size=minimum_size, maximum_size=maximum_size)


def _read_github_release(connector: SafeConnector, url: str, cancellation: threading.Event,
                         retries: int = 3, on_upstream: Callable | None = None) -> object:
    last_error: MpvError | None = None
    chunks: list[bytes] = []
    attempts = max(1, retries)
    for attempt in range(attempts):
        if cancellation.is_set():
            raise InstallCancelled("mpv installation was cancelled.")
        chunks = []
        try:
            upstream = connector.open(
                url,
                headers={"User-Agent": USER_AGENT},
                cancel=cancellation,
            )
            try:
                if on_upstream:
                    on_upstream(upstream)
                if upstream.response.status != 200:
                    raise MpvError("GitHub release query failed.", code="RELEASE_HTTP_ERROR", retryable=True)
                total = 0
                for chunk in upstream.iter_chunks(cancel=cancellation):
                    total += len(chunk)
                    if total > MAX_RELEASE_JSON_BYTES:
                        raise MpvError("GitHub release response is too large.", code="INVALID_RELEASE")
                    chunks.append(chunk)
            finally:
                if on_upstream:
                    on_upstream(None)
                upstream.close()
            break
        except InstallCancelled:
            raise
        except MediaError as error:
            if cancellation.is_set():
                raise InstallCancelled("mpv installation was cancelled.") from error
            last_error = MpvError("GitHub release query failed.", code="RELEASE_HTTP_ERROR", retryable=True)
            last_error.__cause__ = error
        except MpvError as error:
            last_error = error
            if cancellation.is_set():
                raise InstallCancelled("mpv installation was cancelled.") from error
            if not error.retryable:
                raise
        if attempt + 1 < attempts and cancellation.wait(min(2 ** attempt, 4)):
            raise InstallCancelled("mpv installation was cancelled.")
    else:
        raise last_error or MpvError(
            "GitHub release query failed.", code="RELEASE_HTTP_ERROR", retryable=True
        )
    try:
        return json.loads(b"".join(chunks).decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        raise MpvError("GitHub release response is malformed.", code="INVALID_RELEASE") from None


def download_asset(
    asset: ReleaseAsset,
    destination: Path,
    *,
    connector: SafeConnector | None = None,
    cancel: threading.Event | None = None,
    progress: Callable[[float], None] | None = None,
    maximum_bytes: int = DOWNLOAD_MAX_BYTES,
    retries: int = 3,
    on_upstream: Callable[[object | None], None] | None = None,
) -> str:
    """Stream the asset and return its SHA-256 hex digest.

    The digest is compared with GitHub's value before this function returns.
    Callers must not extract the file when this raises.
    """

    selected = connector or github_connector()
    cancellation = cancel or threading.Event()
    if asset.size > maximum_bytes or asset.size <= 0:
        raise MpvError(f"{asset.name} exceeds the download cap.", code="ASSET_TOO_LARGE")
    if not re.fullmatch(r"sha256:[0-9a-f]{64}", asset.digest):
        raise MpvError(f"{asset.name} has no valid GitHub SHA-256 digest.", code="INVALID_ASSET")
    expected_digest = asset.digest.removeprefix("sha256:")
    last_error: Exception | None = None
    attempts = max(1, retries)
    for attempt in range(attempts):
        if cancellation.is_set():
            raise InstallCancelled("mpv installation was cancelled.")
        destination.unlink(missing_ok=True)
        digest = hashlib.sha256()
        total = 0
        try:
            upstream = selected.open(
                asset.download_url,
                headers={"User-Agent": USER_AGENT},
                cancel=cancellation,
            )
            if on_upstream:
                on_upstream(upstream)
            try:
                if upstream.response.status != 200:
                    raise MpvError("mpv asset download failed.", code="ASSET_HTTP_ERROR", retryable=True)
                declared = upstream.response.getheader("Content-Length")
                if declared and (not declared.isascii() or not declared.isdigit() or int(declared) != asset.size):
                    raise MpvError(
                        "mpv asset length does not match GitHub metadata.",
                        code="ASSET_LENGTH_MISMATCH",
                    )
                destination.parent.mkdir(parents=True, exist_ok=True)
                with destination.open("xb") as output:
                    for chunk in upstream.iter_chunks(cancel=cancellation):
                        total += len(chunk)
                        if total > maximum_bytes or total > asset.size:
                            raise MpvError("mpv asset exceeded its verified size.", code="ASSET_TOO_LARGE")
                        output.write(chunk)
                        digest.update(chunk)
                        if progress and asset.size:
                            progress(min(1.0, total / asset.size))
                    output.flush()
                    os.fsync(output.fileno())
            finally:
                if on_upstream:
                    on_upstream(None)
                upstream.close()
            if cancellation.is_set():
                raise InstallCancelled("mpv installation was cancelled.")
            if total != asset.size:
                raise MpvError("mpv asset was truncated.", code="ASSET_LENGTH_MISMATCH", retryable=True)
            actual = digest.hexdigest()
            try:
                matches = hmac.compare_digest(actual, expected_digest)
            except (TypeError, ValueError):
                matches = False
            if not matches:
                raise MpvError(f"{asset.name} SHA-256 verification failed.", code="BAD_ASSET_DIGEST")
            return actual
        except InstallCancelled:
            destination.unlink(missing_ok=True)
            raise
        except MediaError as error:
            destination.unlink(missing_ok=True)
            if cancellation.is_set():
                raise InstallCancelled("mpv installation was cancelled.") from error
            last_error = MpvError("mpv asset download failed.", code="ASSET_HTTP_ERROR", retryable=True)
        except MpvError as error:
            last_error = error
            destination.unlink(missing_ok=True)
            if cancellation.is_set():
                raise InstallCancelled("mpv installation was cancelled.") from error
            if not error.retryable:
                raise
        if attempt + 1 < attempts and cancellation.wait(min(2 ** attempt, 4)):
            raise InstallCancelled("mpv installation was cancelled.")
    if isinstance(last_error, MpvError):
        raise last_error
    raise MpvError("mpv asset download failed.", code="ASSET_HTTP_ERROR", retryable=True)


def _run_captured(
    command: list[str],
    *,
    timeout: float,
    cancel: threading.Event,
    output_limit: int,
    stdout_file=None,
) -> tuple[int, str, str]:
    if cancel.is_set():
        raise InstallCancelled("mpv installation was cancelled.")
    try:
        proc = subprocess.Popen(
            command,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            shell=False,
            creationflags=_windows_process_flags(),
        )
    except OSError as error:
        raise MpvError("mpv archive tool could not run.", code="ARCHIVE_TOOL_FAILED") from error
    state = {"stdout": [], "stderr": [], "overflow": False}

    def pump(pipe, key: str) -> None:
        total = 0
        try:
            while True:
                block = pipe.read(64 * 1024)
                if not block:
                    break
                total += len(block)
                limit = output_limit if key == "stdout" else TAR_OUTPUT_LIMIT
                if total > limit:
                    state["overflow"] = True
                    break
                if key == "stdout" and stdout_file is not None:
                    stdout_file.write(block)
                else:
                    state[key].append(block)
        except OSError:
            state["overflow"] = True
        finally:
            try:
                pipe.close()
            except OSError:
                pass

    threads = [
        threading.Thread(target=pump, args=(proc.stdout, "stdout"), name="worldmedia-mpv-tar-out", daemon=True),
        threading.Thread(target=pump, args=(proc.stderr, "stderr"), name="worldmedia-mpv-tar-err", daemon=True),
    ]
    for thread in threads:
        thread.start()
    timed_out = False
    cancelled = False
    deadline = time.monotonic() + max(0.1, timeout)
    while proc.poll() is None:
        if cancel.is_set():
            cancelled = True
            proc.kill()
            break
        if state["overflow"]:
            proc.kill()
            break
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            timed_out = True
            proc.kill()
            break
        time.sleep(min(0.05, remaining))
    for thread in threads:
        thread.join()
    try:
        proc.wait(timeout=2)
    except subprocess.TimeoutExpired:
        proc.kill()
        try:
            proc.wait(timeout=2)
        except subprocess.TimeoutExpired:
            pass
    if cancelled or cancel.is_set():
        raise InstallCancelled("mpv installation was cancelled.")
    if state["overflow"]:
        raise MpvError("mpv archive listing is too large.", code="UNSAFE_ARCHIVE")
    if timed_out:
        raise MpvError("mpv archive tool timed out.", code="ARCHIVE_TIMEOUT")
    code = proc.returncode if proc.returncode is not None else 1
    stdout = b"".join(state["stdout"]).decode("utf-8", "replace")
    stderr = b"".join(state["stderr"]).decode("utf-8", "replace")
    return code, stdout, stderr


def find_tar() -> Path:
    system_root = os.environ.get("SystemRoot", r"C:\Windows")
    candidate = Path(system_root) / "System32" / "tar.exe"
    if candidate.is_file() and not _is_reparse(candidate) and candidate.name.lower() == "tar.exe":
        return candidate
    raise MpvError("Windows tar.exe was not found.", code="TAR_MISSING")


def _invoke_tar(
    command: list[str],
    *,
    timeout: float,
    cancel: threading.Event,
    runner: Callable | None,
) -> tuple[int, str, str]:
    if cancel.is_set():
        raise InstallCancelled("mpv installation was cancelled.")
    if runner is not None:
        completed = runner(command, timeout=timeout, cancel=cancel)
        if cancel.is_set():
            raise InstallCancelled("mpv installation was cancelled.")
        stdout = getattr(completed, "stdout", "") or ""
        stderr = getattr(completed, "stderr", "") or ""
        if isinstance(stdout, bytes):
            stdout = stdout.decode("utf-8", "replace")
        if isinstance(stderr, bytes):
            stderr = stderr.decode("utf-8", "replace")
        return int(getattr(completed, "returncode", 1)), stdout, stderr
    return _run_captured(command, timeout=timeout, cancel=cancel, output_limit=TAR_OUTPUT_LIMIT)


def parse_tar_listing(text: str) -> list[ArchiveMember]:
    members: list[ArchiveMember] = []
    for raw in text.splitlines():
        line = raw
        if not line:
            continue
        match = _TAR_LISTING_RE.fullmatch(line)
        if match is None:
            raise MpvError("mpv archive listing could not be audited.", code="INVALID_ARCHIVE")
        size = int(match.group("size"))
        if size < 0:
            raise MpvError("mpv archive member size is invalid.", code="UNSAFE_ARCHIVE")
        members.append(ArchiveMember(match.group("mode"), size, match.group("name")))
    return members


def _audit_member_name(name: str) -> tuple[str, ...]:
    if not name or "\\" in name or "\0" in name or len(name) > 1024:
        raise MpvError("mpv archive contains an unsafe path.", code="UNSAFE_ARCHIVE")
    if name.startswith(("/", "\\")) or re.match(r"^[A-Za-z]:", name):
        raise MpvError("mpv archive contains an absolute path.", code="UNSAFE_ARCHIVE")
    pure = PurePosixPath(name)
    if pure.is_absolute() or pure.drive:
        raise MpvError("mpv archive contains an absolute path.", code="UNSAFE_ARCHIVE")
    parts = pure.parts
    if not parts:
        raise MpvError("mpv archive contains an unsafe path.", code="UNSAFE_ARCHIVE")
    for part in parts:
        if part in {"", ".", ".."}:
            raise MpvError("mpv archive contains traversal paths.", code="UNSAFE_ARCHIVE")
        stem = part.split(".", 1)[0].rstrip(" ").upper().translate(str.maketrans("\u00b9\u00b2\u00b3", "123"))
        if (
            len(part) > 255
            or any(character in '<>:"|?*' for character in part)
            or part.startswith("~")
            or part.endswith((" ", "."))
            or any(ord(character) < 32 for character in part)
            or stem in WINDOWS_DEVICE_NAMES
        ):
            raise MpvError("mpv archive contains a Windows-unsafe path.", code="UNSAFE_ARCHIVE")
    return parts


def audit_tar_listing(
    text: str,
    *,
    max_files: int = MAX_ARCHIVE_FILES,
    max_expanded_bytes: int = MAX_ARCHIVE_EXPANDED_BYTES,
) -> list[ArchiveMember]:
    return _audit_members(parse_tar_listing(text), max_files, max_expanded_bytes)


def _audit_members(members, max_files, max_expanded_bytes):
    if not members or len(members) > max_files:
        raise MpvError("mpv archive file count is unsafe.", code="UNSAFE_ARCHIVE")
    expanded = 0
    names: set[str] = set()
    executables = 0
    for member in members:
        if member.is_link or member.mode[:1] not in {"-", "d", "D"}:
            raise MpvError("mpv archive contains a link or special member.", code="UNSAFE_ARCHIVE")
        parts = _audit_member_name(member.name)
        normalized = "/".join(part.casefold() for part in parts)
        if normalized in names:
            raise MpvError("mpv archive contains duplicate paths.", code="UNSAFE_ARCHIVE")
        names.add(normalized)
        expanded += member.size
        if expanded > max_expanded_bytes:
            raise MpvError("mpv archive expands beyond the safety limit.", code="UNSAFE_ARCHIVE")
        if member.is_regular_file and parts[-1].casefold() == "mpv.exe":
            executables += 1
    if executables != 1:
        raise MpvError("mpv archive must contain exactly one mpv.exe.", code="MISSING_TOOL")
    return members


def inspect_archive(
    archive: Path,
    *,
    tar: Path | None = None,
    runner: Callable | None = None,
    cancel: threading.Event | None = None,
    max_files: int = MAX_ARCHIVE_FILES,
    max_expanded_bytes: int = MAX_ARCHIVE_EXPANDED_BYTES,
) -> list[ArchiveMember]:
    if archive.suffix.lower() not in {".7z", ".zip"}:
        raise MpvError("mpv archive type is not approved.", code="INVALID_ARCHIVE")
    cancellation = cancel or threading.Event()
    tar_path = tar or find_tar()
    code, stdout, stderr = _invoke_tar(
        [str(tar_path), "-tvf", str(archive)],
        timeout=LISTING_TIMEOUT,
        cancel=cancellation,
        runner=runner,
    )
    if code != 0:
        _check_tar_codec(archive, stderr)
        raise MpvError("mpv archive listing failed.", code="INVALID_ARCHIVE")
    return audit_tar_listing(stdout, max_files=max_files, max_expanded_bytes=max_expanded_bytes)


def _check_tar_codec(archive: Path, stderr: str) -> None:
    if archive.suffix.lower() == ".7z" and "codec is unsupported" in stderr.lower():
        raise MpvError("Windows tar lacks the codec for this mpv build.", code="ARCHIVE_CODEC")


def extract_archive(
    archive: Path,
    staging: Path,
    *,
    tar: Path | None = None,
    runner: Callable | None = None,
    cancel: threading.Event | None = None,
) -> None:
    if archive.suffix.lower() not in {".7z", ".zip"}:
        raise MpvError("mpv archive type is not approved.", code="INVALID_ARCHIVE")
    cancellation = cancel or threading.Event()
    if cancellation.is_set():
        raise InstallCancelled("mpv installation was cancelled.")
    tar_path = tar or find_tar()
    staging.mkdir(parents=True, exist_ok=False)
    code, _stdout, stderr = _invoke_tar(
        [str(tar_path), "-xf", str(archive), "-C", str(staging)],
        timeout=EXTRACT_TIMEOUT,
        cancel=cancellation,
        runner=runner,
    )
    if cancellation.is_set():
        raise InstallCancelled("mpv installation was cancelled.")
    if code != 0:
        _check_tar_codec(archive, stderr)
        raise MpvError("mpv archive extraction failed.", code="EXTRACT_FAILED")


def _find_local_7zip() -> Path | None:
    for name in ("7z.exe", "7zr.exe"):
        for variable in ("ProgramW6432", "ProgramFiles", "ProgramFiles(x86)"):
            candidate = Path(os.environ.get(variable, "")) / "7-Zip" / name
            if candidate.is_absolute() and candidate.is_file() and not _is_reparse(candidate):
                return candidate
        found = shutil.which(name)
        if found:
            candidate = Path(found)
            if candidate.is_absolute() and candidate.name.lower() == name and not _is_reparse(candidate):
                return candidate
    return None


def _extract_with_7zip(tool: Path, archive: Path, staging: Path, cancel: threading.Event) -> None:
    # Some System32 tar builds omit LZMA. Read each audited regular member
    # on stdout so the alternate tool never creates paths, links or devices.
    code, listing, _ = _run_captured(
        [str(tool), "l", "-t7z", "-slt", "-ba", "-sccUTF-8", "--", str(archive)],
        timeout=LISTING_TIMEOUT, cancel=cancel, output_limit=TAR_OUTPUT_LIMIT,
    )
    if code:
        raise MpvError("7-Zip could not list the mpv build.", code="INVALID_ARCHIVE")
    members = []
    for record in re.split(r"\r?\n\r?\n", listing.rstrip("\r\n")):
        fields = {}
        for line in record.splitlines():
            key, separator, value = line.partition(" = ")
            if not separator or key in fields:
                raise MpvError("Invalid 7-Zip listing.", code="INVALID_ARCHIVE")
            fields[key] = value
        name = fields.get("Path", "").replace("\\", "/")
        attributes = fields.get("Attributes", "").split()
        if (not attributes or "L" in attributes[0] or fields.get("Encrypted") != "-"
                or any("link" in key.lower() for key in fields)
                or not re.fullmatch(r"[0-9]{1,16}", fields.get("Size", ""))):
            raise MpvError("Unsafe 7-Zip member.", code="UNSAFE_ARCHIVE")
        mode = attributes[-1] if len(attributes) > 1 else ("d" if "D" in attributes[0] else "-")
        members.append(ArchiveMember(mode, int(fields["Size"]), name))
    _audit_members(members, MAX_ARCHIVE_FILES, MAX_ARCHIVE_EXPANDED_BYTES)
    staging.mkdir(exist_ok=False)
    deadline = time.monotonic() + EXTRACT_TIMEOUT
    for member in members:
        target = staging.joinpath(*_audit_member_name(member.name))
        if member.is_directory:
            target.mkdir(parents=True, exist_ok=True)
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        with target.open("xb") as output:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise MpvError("7-Zip extraction timed out.", code="ARCHIVE_TIMEOUT")
            code, _, _ = _run_captured(
                [str(tool), "x", "-t7z", "-so", "-spd", "--", str(archive), member.name],
                timeout=remaining, cancel=cancel, output_limit=member.size, stdout_file=output,
            )
            if code or output.tell() != member.size:
                raise MpvError("7-Zip member size mismatch.", code="EXTRACT_FAILED")


def _locate_staged_executable(staging: Path) -> tuple[Path, Path]:
    _assert_tree_has_no_reparse(staging)
    matches: list[Path] = []
    for current, dirs, files in os.walk(staging, followlinks=False):
        dirs[:] = [name for name in dirs if not _is_reparse(Path(current) / name)]
        for name in files:
            path = Path(current) / name
            if name.casefold() == "mpv.exe" and not _is_reparse(path):
                matches.append(path)
    if len(matches) != 1:
        raise MpvError("Staged archive must contain exactly one mpv.exe.", code="MISSING_TOOL")
    executable = matches[0]
    payload = executable.parent
    try:
        payload.resolve().relative_to(staging.resolve())
        executable.resolve().relative_to(staging.resolve())
    except ValueError:
        raise MpvError("Staged mpv.exe escaped the staging directory.", code="UNSAFE_ARCHIVE") from None
    return payload, executable


def _atomic_json(path: Path, value: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(f".{path.name}.{secrets.token_hex(8)}.tmp")
    data = json.dumps(value, indent=2, sort_keys=True).encode("utf-8")
    try:
        with temporary.open("xb") as handle:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)


def _remove_tree_once(target: Path) -> None:
    def make_writable(function, path, _error) -> None:
        if _is_reparse(Path(path)) or (os.path.isfile(path) and os.stat(path).st_nlink > 1):
            raise _error
        os.chmod(path, stat.S_IWRITE)
        function(path)

    shutil.rmtree(target, onexc=make_writable)


def _remove_tree_with_retry(target: Path) -> None:
    if _is_reparse(target):
        raise MpvError("Refusing to remove a linked managed directory.", code="UNSAFE_PATH")
    # Windows rmtree unlinks child symlinks and junctions without walking
    # their targets. This also cleans staging after a rejected extraction.
    last_error: OSError | None = None
    for attempt in range(8):
        try:
            _remove_tree_once(target)
            return
        except FileNotFoundError:
            return
        except MpvError:
            raise
        except OSError as error:
            last_error = error
            if attempt < 7:
                time.sleep(min(0.2 * (2 ** attempt), 2.0))
    raise MpvError(
        "Managed mpv staging cleanup is temporarily blocked by Windows.",
        code="STAGING_CLEANUP_FAILED",
        retryable=True,
    ) from last_error


def _safe_remove_tree(target: Path, tools_root: Path) -> None:
    if _is_reparse(target) or _is_reparse(tools_root):
        raise MpvError("Refusing to remove a linked managed directory.", code="UNSAFE_PATH")
    resolved_target = target.resolve()
    resolved_root = tools_root.resolve()
    try:
        resolved_target.relative_to(resolved_root)
    except ValueError:
        raise MpvError("Refusing to remove a path outside the managed tools directory.", code="UNSAFE_PATH") from None
    if resolved_target == resolved_root:
        raise MpvError("Refusing to remove the managed tools directory.", code="UNSAFE_PATH")
    allowed = target.name.lower() == "mpv" or target.name.startswith(_TEMP_PREFIXES)
    if not allowed:
        raise MpvError("Refusing to remove an unmanaged path.", code="UNSAFE_PATH")
    if target.exists() or resolved_target.exists():
        _remove_tree_with_retry(target)


def _replace_directory_with_retry(
    source: Path,
    destination: Path,
    *,
    cancel: threading.Event | None = None,
    timeout: float = 45.0,
) -> None:
    cancellation = cancel or threading.Event()
    last_error: OSError | None = None
    deadline = time.monotonic() + max(0.0, float(timeout))
    delay = 0.25
    while True:
        if cancellation.is_set():
            raise InstallCancelled("mpv installation was cancelled.")
        try:
            os.replace(source, destination)
            return
        except OSError as error:
            last_error = error
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                break
            if cancellation.wait(min(delay, 2.0, remaining)):
                raise InstallCancelled("mpv installation was cancelled.")
            delay = min(delay * 2, 2.0)
    raise MpvError(
        "Windows temporarily blocked activation of the verified mpv directory.",
        code="INSTALL_COMMIT_FAILED",
        retryable=True,
    ) from last_error


def _activate_payload(
    payload: Path,
    final: Path,
    tools_root: Path,
    *,
    cancel: threading.Event,
) -> None:
    previous: Path | None = None
    moved = False
    try:
        if final.exists() or final.is_symlink() or _is_reparse(final):
            if _is_reparse(final):
                raise MpvError("Refusing to replace a linked mpv directory.", code="UNSAFE_PATH")
            if not _owns_install(final):
                raise MpvError("The destination contains a separate mpv installation.", code="NOT_MANAGED")
            previous = tools_root / f".previous-mpv-{secrets.token_hex(8)}"
            _replace_directory_with_retry(final, previous, cancel=cancel)
        _replace_directory_with_retry(payload, final, cancel=cancel)
        moved = True
    except Exception:
        if previous is not None and previous.exists() and not final.exists():
            _replace_directory_with_retry(previous, final)
        raise
    if previous is not None and previous.exists():
        try:
            _safe_remove_tree(previous, tools_root)
        except MpvError:
            if not moved or not (final / "mpv.exe").is_file():
                raise


def install_managed(
    paths: RuntimePaths,
    destination: str,
    *,
    connector: SafeConnector | None = None,
    runner: Callable = subprocess.run,
    archive_runner: Callable | None = None,
    cancel: threading.Event | None = None,
    progress: Callable[[float], None] | None = None,
    minimum_asset_size: int = ASSET_MIN_BYTES,
    maximum_asset_size: int = ASSET_MAX_BYTES,
    on_upstream: Callable[[object | None], None] | None = None,
) -> tuple[MpvStatus, MpvCandidate, dict]:
    root, source, _boundary = managed_directory(paths, destination)
    tools_root = root.parent
    writable, _reason = probe_writable(tools_root)
    if not writable:
        raise MpvError(
            "Selected managed mpv destination is not writable.",
            code="DESTINATION_NOT_WRITABLE",
        )
    cancellation = cancel or threading.Event()
    selected_connector = connector or github_connector()
    if progress:
        progress(0.01)
    asset = query_release_asset(
        selected_connector,
        minimum_size=minimum_asset_size,
        maximum_size=maximum_asset_size,
        cancel=cancellation,
        on_upstream=on_upstream,
    )
    if cancellation.is_set():
        raise InstallCancelled("mpv installation was cancelled.")
    token = secrets.token_hex(8)
    workspace = tools_root / f".download-mpv-{token}"
    staging = tools_root / f".staging-mpv-{token}"
    archive = workspace / asset.name
    committed = False
    try:
        workspace.mkdir(parents=True, exist_ok=False)
        actual_digest = download_asset(
            asset,
            archive,
            connector=selected_connector,
            cancel=cancellation,
            progress=(lambda value: progress(0.02 + value * 0.68)) if progress else None,
            on_upstream=on_upstream,
        )
        if progress:
            progress(0.72)
        try:
            inspect_archive(archive, runner=archive_runner, cancel=cancellation)
            extract_archive(archive, staging, runner=archive_runner, cancel=cancellation)
        except MpvError as error:
            if error.code not in {"ARCHIVE_CODEC", "TAR_MISSING"}:
                raise
            # tar may discover the missing codec after writing part of the tree.
            _safe_remove_tree(staging, tools_root)
            tool = _find_local_7zip()
            if tool is None:
                release = _read_github_release(selected_connector, SEVEN_ZIP_RELEASE_API,
                                               cancellation, on_upstream=on_upstream)
                helper = parse_7zr_asset(release)
                tool = workspace / helper.name
                download_asset(helper, tool, connector=selected_connector, cancel=cancellation,
                               maximum_bytes=SEVEN_ZIP_MAX_BYTES, on_upstream=on_upstream)
            _extract_with_7zip(tool, archive, staging, cancellation)
            # Retire the archive and any downloaded executable before activation.
            _safe_remove_tree(workspace, tools_root)
        if progress:
            progress(0.84)
        payload, executable = _locate_staged_executable(staging)
        probe = probe_mpv(executable, runner, managed=True, staged=True)
        if not probe.ready:
            raise MpvError(probe.reason or "Staged mpv failed its version probe.", code="PROBE_FAILED")
        if cancellation.is_set():
            raise InstallCancelled("mpv installation was cancelled.")
        source_text = (
            "mpv managed by Open Media Explorer\n"
            f"Provider: https://github.com/{GITHUB_REPOSITORY}\n"
            f"Release API: {GITHUB_RELEASE_API}\n"
            f"Asset: {asset.download_url}\n"
            "License information: https://github.com/mpv-player/mpv/blob/master/Copyright\n"
        )
        (payload / "SOURCE.txt").write_text(source_text, encoding="utf-8")
        manifest = {
            "schema_version": 1,
            "repository": GITHUB_REPOSITORY,
            "release_id": asset.release_id,
            "release_name": asset.release_name,
            "tag_name": asset.tag_name,
            "published_at": asset.published_at,
            "asset_id": asset.asset_id,
            "asset_name": asset.name,
            "asset_size": asset.size,
            "asset_digest": asset.digest,
            "verified_digest": f"sha256:{actual_digest}",
            "download_url": asset.download_url,
            "version": probe.version,
            "installed_at": time.time(),
            "license_url": "https://github.com/mpv-player/mpv/blob/master/Copyright",
            "source_url": f"https://github.com/{GITHUB_REPOSITORY}",
        }
        _atomic_json(payload / "manifest.json", manifest)
        _activate_payload(payload, root, tools_root, cancel=cancellation)
        committed = True
        if progress:
            progress(1.0)
        installed = MpvCandidate(source, root / "mpv.exe", True)
        status = MpvStatus(
            state="ready",
            source=source,
            mpv_path=str(installed.mpv_path.resolve()),
            version=probe.version,
            progress=1.0,
            managed=True,
        )
        return status, installed, manifest
    finally:
        cleanup_error = None
        for leftover in (workspace, staging):
            if not leftover.exists():
                continue
            try:
                _safe_remove_tree(leftover, tools_root)
            except MpvError as error:
                cleanup_error = error
        if cleanup_error and not committed:
            raise cleanup_error


def remove_managed(paths: RuntimePaths, destination: str) -> None:
    root, _source, boundary = managed_directory(paths, destination)
    tools_root = root.parent
    approved_tools = {
        (paths.state_root / "tools").resolve(),
    }
    user_base = legacy_state_root()
    if user_base is not None:
        approved_tools.add((user_base / "tools").resolve())
    resolved_tools = tools_root.resolve()
    resolved_root = root.resolve() if root.exists() else root.absolute()
    if resolved_tools not in approved_tools:
        raise MpvError("Managed mpv root is not approved.", code="UNSAFE_PATH")
    try:
        resolved_root.relative_to(boundary.resolve())
    except ValueError:
        raise MpvError("Managed mpv root is not approved.", code="UNSAFE_PATH") from None
    if _is_reparse(root) or _is_reparse(tools_root):
        raise MpvError("Refusing to remove a linked managed directory.", code="UNSAFE_PATH")
    if not _owns_install(root):
        raise MpvError("This mpv directory was not installed by the app.", code="NOT_MANAGED")
    _safe_remove_tree(root, tools_root)


class MpvManager:
    def __init__(
        self,
        paths: RuntimePaths | None = None,
        *,
        connector: SafeConnector | None = None,
        runner: Callable = subprocess.run,
        archive_runner: Callable | None = None,
    ) -> None:
        self.paths = paths or get_runtime_paths()
        self.connector = connector or github_connector()
        self.runner = runner
        self.archive_runner = archive_runner
        self._lock = threading.RLock()
        self._operation_lock = threading.Lock()
        self._closing = False
        self._cancel = threading.Event()
        self._active_upstream: object | None = None
        self._thread: threading.Thread | None = None
        self._status = MpvStatus(state="checking")
        self._checked_at = 0.0

    def _get_status(self, *, refresh: bool = False) -> MpvStatus:
        with self._lock:
            current = self._status
            if self._thread and self._thread.is_alive():
                return current
            fresh = time.monotonic() - self._checked_at <= 30
            if not refresh and current.state != "checking" and fresh:
                return current
        discovered, _candidate = discover_mpv(self.paths, runner=self.runner)
        with self._lock:
            # A concurrent install, removal or status check may have published newer data.
            if self._status is current:
                self._status = discovered
                self._checked_at = time.monotonic()
            return self._status

    def status(self, *, refresh: bool = False) -> dict:
        return self._get_status(refresh=refresh).as_data()

    def mpv_executable(self) -> Path | None:
        data = self.status()
        raw = data.get("mpv_path")
        if data.get("state") == "ready" and isinstance(raw, str) and raw:
            return Path(raw)
        return None

    def start_install(self, destination: str = "portable", *, if_missing: bool = False, force: bool = False) -> dict:
        _root, source, _boundary = managed_directory(self.paths, destination)
        with self._operation_lock:
            with self._lock:
                if self._thread and self._thread.is_alive():
                    if if_missing:
                        return self._status.as_data()
                    raise MpvError("mpv installation is already active.", code="INSTALL_ACTIVE")
            current, _candidate = discover_mpv(self.paths, runner=self.runner)
            with self._lock:
                if self._closing:
                    raise MpvError("mpv installation is unavailable while the app is closing.", code="INSTALL_STOPPED")
                self._checked_at = time.monotonic()
                if current.state == "ready" and not force:
                    self._status = current
                    return current.as_data()
                self._cancel = threading.Event()
                self._status = (
                    replace(current, installing=True, progress=0.0)
                    if current.state == "ready" else MpvStatus(
                        state="installing",
                        source=source,
                        progress=0.0,
                        managed=True,
                        installing=True,
                        actionable_reason="Downloading and verifying the managed mpv build.",
                    )
                )
                self._thread = threading.Thread(
                    target=self._install_worker,
                    args=(destination, source),
                    name="worldmedia-mpv-install",
                    daemon=True,
                )
                try:
                    self._thread.start()
                except RuntimeError:
                    self._thread = None
                    self._status = current
                    raise
                return self._status.as_data()

    def _install_worker(self, destination: str, source: str) -> None:
        def update(value: float) -> None:
            with self._lock:
                self._status = replace(self._status, progress=max(0.0, min(1.0, value)))

        def set_upstream(handle: object | None) -> None:
            with self._lock:
                self._active_upstream = handle
                cancelled = self._cancel.is_set()
            if handle is not None and cancelled:
                getattr(handle, "interrupt", handle.close)()

        try:
            status, _candidate, _manifest = install_managed(
                self.paths,
                destination,
                connector=self.connector,
                runner=self.runner,
                archive_runner=self.archive_runner,
                cancel=self._cancel,
                progress=update,
                on_upstream=set_upstream,
            )
        except Exception as error:
            # The installer has cleaned up staging. Keep the operation active
            # until rediscovery completes, without holding the status lock.
            try:
                discovered, _candidate = discover_mpv(self.paths, runner=self.runner)
            except Exception:
                discovered = None
            with self._lock:
                if discovered is not None and discovered.state == "ready":
                    status = discovered
                else:
                    cancelled = isinstance(error, InstallCancelled) or self._cancel.is_set()
                    if cancelled:
                        error = InstallCancelled("Installation was cancelled.")
                    elif not isinstance(error, MpvError):
                        error = MpvError(
                            "The managed mpv installation failed safely before activation.",
                            code="INSTALL_FAILED", retryable=True,
                        )
                    status = MpvStatus(
                        state="cancelled" if cancelled else "error",
                        source=source,
                        error={"code": error.code, "message": str(error), "retryable": cancelled or error.retryable},
                        managed=True,
                        actionable_reason=("Installation was cancelled." if cancelled else
                                           "Retry the managed installation or select another writable destination."),
                    )
                self._finish_install(status)
        else:
            with self._lock:
                self._finish_install(status)

    def _finish_install(self, status: MpvStatus) -> None:
        self._active_upstream = None
        self._status = status
        self._checked_at = time.monotonic()
        self._thread = None

    def cancel_install(self) -> dict:
        with self._lock:
            thread = self._thread
            if not thread or not thread.is_alive():
                raise MpvError("No mpv installation is active.", code="NO_ACTIVE_INSTALL")
            self._cancel.set()
            self._status = replace(self._status, cancel_requested=True)
            upstream = self._active_upstream
        if upstream is not None:
            try:
                getattr(upstream, "interrupt", upstream.close)()
            except Exception:
                pass
        thread.join(timeout=0.25)
        with self._lock:
            return self._status.as_data()

    def uninstall(self, destination: str | None = None, *, before_remove=None) -> dict:
        with self._operation_lock:
            with self._lock:
                if self._thread and self._thread.is_alive():
                    raise MpvError("Cannot remove mpv during installation.", code="INSTALL_ACTIVE")
            if destination is None:
                current = self._get_status()
                if not current.managed or current.source not in {"portable", "user"}:
                    raise MpvError(
                        "Refusing to remove an mpv install that is not managed.",
                        code="NOT_MANAGED",
                    )
                destination = current.source
            root, _, _ = managed_directory(self.paths, destination)
            if not _owns_install(root):
                raise MpvError("This directory is not a managed install.", code="NOT_MANAGED")
            if before_remove:
                before_remove()
            remove_managed(self.paths, destination)
            with self._lock:
                self._status = MpvStatus(state="checking")
            return self.status(refresh=True)

    def wait(self, timeout: float | None = None) -> dict:
        thread = self._thread
        if thread:
            thread.join(timeout)
        return self.status()

    def shutdown(self, timeout: float = 10.0) -> bool:
        """Cancel an active managed install and give its worker time to clean staging."""

        with self._lock:
            self._closing = True
            thread = self._thread
            upstream = self._active_upstream
            if thread and thread.is_alive():
                self._cancel.set()
        if upstream is not None:
            try:
                getattr(upstream, "interrupt", upstream.close)()
            except Exception:
                pass
        if thread and thread.is_alive():
            thread.join(timeout)
        return not (thread and thread.is_alive())
