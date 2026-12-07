import hashlib
import http.client
import io
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import zipfile
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import worldmedia_runtime
import worldmedia_server
from worldmedia_media import MediaError, ResolvedTarget
from worldmedia_updates import (
    LATEST_RELEASE_API,
    LATEST_RELEASE_PAGE,
    RELEASE_DOWNLOAD_PREFIX,
    SelfUpdateError,
    SelfUpdater,
    UpdateCheckError,
    _clean_updater_env,
    _download_target_allowed,
    _updates_target_allowed,
    build_swap_script,
    check_latest_release,
    cleanup_old_update_artifacts,
    detect_install_mode,
    is_newer_version,
    parse_latest_release_payload,
    parse_sha256sums,
    parse_version,
)


class _FakeUpstream:
    def __init__(self, status: int, body: bytes | list[bytes], *, headers: dict | None = None, on_chunk=None):
        self.response = SimpleNamespace(status=status, headers=headers or {})
        self._chunks = [body] if isinstance(body, bytes) else list(body)
        self._on_chunk = on_chunk
        self.closed = False

    def iter_chunks(self):
        for chunk in self._chunks:
            if self._on_chunk is not None:
                self._on_chunk()
            yield chunk

    def close(self):
        self.closed = True


class _FakeConnector:
    def __init__(self, upstream=None, error=None, responses: dict[str, object] | None = None):
        self.upstream = upstream
        self.error = error
        self.responses = responses
        self.calls = []

    def open(self, url, headers=None, cancel=None):
        self.calls.append((url, headers))
        if self.error:
            raise self.error
        if self.responses is not None:
            entry = self.responses[url]
            if isinstance(entry, Exception):
                raise entry
            return entry() if callable(entry) else entry
        return self.upstream


def _wait_until(predicate, timeout: float = 5.0) -> bool:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if predicate():
            return True
        time.sleep(0.01)
    return predicate()


def _read_marker_when_ready(path: Path, expected_prefix: str, timeout: float = 10.0) -> list[str] | None:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            text = path.read_text(encoding="ascii")
        except OSError:
            time.sleep(0.02)
            continue
        lines = [line.strip() for line in text.splitlines() if line.strip()]
        if lines and lines[0].startswith(expected_prefix):
            return lines
        time.sleep(0.02)
    return None


def _release_payload(version: str = "0.2.23", *, exe_size: int = 1024, zip_size: int = 2048,
                     include_checksums: bool = True, bad_asset_host: bool = False) -> dict:
    base = f"{RELEASE_DOWNLOAD_PREFIX}v{version}"
    assets = [
        {
            "name": "WorldMediaWindows.exe",
            "size": exe_size,
            "browser_download_url": (
                "https://evil.example/WorldMediaWindows.exe" if bad_asset_host else f"{base}/WorldMediaWindows.exe"
            ),
        },
        {
            "name": f"WorldMediaWindows-{version}-portable.zip",
            "size": zip_size,
            "browser_download_url": f"{base}/WorldMediaWindows-{version}-portable.zip",
        },
    ]
    if include_checksums:
        assets.append({
            "name": "SHA256SUMS.txt",
            "size": 256,
            "browser_download_url": f"{base}/SHA256SUMS.txt",
        })
    return {
        "tag_name": f"v{version}",
        "name": f"Open Media Explorer v{version}",
        "html_url": f"https://github.com/aivrar/Open-Media-Explorer/releases/tag/v{version}",
        "published_at": "2026-12-06T00:00:00Z",
        "assets": assets,
    }


def _make_zip_bytes(entries: dict[str, bytes], *, symlinks: dict[str, str] | None = None) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for name, data in entries.items():
            zf.writestr(name, data)
        for name, target in (symlinks or {}).items():
            info = zipfile.ZipInfo(name)
            info.create_system = 3
            info.external_attr = (0o120777 << 16)
            zf.writestr(info, target)
    return buf.getvalue()


class UpdatesTests(unittest.TestCase):
    def test_version_parsing_and_comparison(self):
        self.assertEqual(parse_version("v0.1.20"), (0, 1, 20))
        self.assertEqual(parse_version("0.2.0-beta"), (0, 2, 0))
        self.assertIsNone(parse_version("latest"))
        self.assertTrue(is_newer_version("v0.1.21", "0.1.20"))
        self.assertTrue(is_newer_version("0.2.0", "0.1.99"))
        self.assertFalse(is_newer_version("0.1.20", "0.1.20"))
        self.assertFalse(is_newer_version("0.1.19", "0.1.20"))

    def test_target_policy_allows_only_https_github_api(self):
        self.assertTrue(_updates_target_allowed(
            ResolvedTarget(
                "https://api.github.com/repos/aivrar/Open-Media-Explorer/releases/latest",
                "https", "api.github.com", 443, "/repos/aivrar/Open-Media-Explorer/releases/latest",
                "140.82.112.6", ("140.82.112.6",),
            )
        ))
        self.assertFalse(_updates_target_allowed(
            ResolvedTarget("http://api.github.com/", "http", "api.github.com", 80, "/", "140.82.112.6", ("140.82.112.6",))
        ))
        self.assertFalse(_updates_target_allowed(
            ResolvedTarget("https://example.com/", "https", "example.com", 443, "/", "93.184.216.34", ("93.184.216.34",))
        ))

    def test_download_target_policy_allows_only_approved_github_https_hosts(self):
        for host in (
            "api.github.com",
            "github.com",
            "objects.githubusercontent.com",
            "release-assets.githubusercontent.com",
            "github-releases.githubusercontent.com",
        ):
            self.assertTrue(_download_target_allowed(
                ResolvedTarget(f"https://{host}/a", "https", host, 443, "/a", "140.82.112.6", ("140.82.112.6",))
            ))
            self.assertFalse(_download_target_allowed(
                ResolvedTarget(f"http://{host}/a", "http", host, 80, "/a", "140.82.112.6", ("140.82.112.6",))
            ))
        self.assertFalse(_download_target_allowed(
            ResolvedTarget("https://evil.example/WorldMediaWindows.exe", "https", "evil.example", 443, "/x", "93.184.216.34", ("93.184.216.34",))
        ))

    def test_parse_payload_sanitizes_release_url_and_filters_asset_urls(self):
        data = parse_latest_release_payload({
            "tag_name": "v0.1.21",
            "name": "Open Media Explorer v0.1.21",
            "html_url": "https://evil.example/download",
            "published_at": "2026-11-29T00:00:00Z",
            "assets": [
                {
                    "name": "WorldMediaWindows.exe",
                    "size": 12345,
                    "browser_download_url": "http://github.com/aivrar/Open-Media-Explorer/releases/download/v0.1.21/WorldMediaWindows.exe",
                },
                {
                    "name": "WorldMediaWindows-0.1.21-portable.zip",
                    "size": 54321,
                    "browser_download_url": "https://github.com/other/repo/releases/download/v0.1.21/WorldMediaWindows-0.1.21-portable.zip",
                },
                {
                    "name": "SHA256SUMS.txt",
                    "size": 200,
                    "browser_download_url": f"{RELEASE_DOWNLOAD_PREFIX}v0.1.21/SHA256SUMS.txt",
                },
            ],
        }, "0.1.20")
        self.assertTrue(data["update_available"])
        self.assertEqual(data["latest_version"], "0.1.21")
        self.assertEqual(data["release_url"], LATEST_RELEASE_PAGE)
        self.assertIsNone(data["exe_url"])
        self.assertIsNone(data["zip_url"])
        self.assertEqual(data["checksums_url"], f"{RELEASE_DOWNLOAD_PREFIX}v0.1.21/SHA256SUMS.txt")

    def test_check_latest_release_success_and_errors(self):
        body = json.dumps({
            "tag_name": "v0.1.20",
            "name": "Open Media Explorer v0.1.20",
            "html_url": "https://github.com/aivrar/Open-Media-Explorer/releases/tag/v0.1.20",
            "published_at": "2026-11-28T03:00:00Z",
        }).encode("utf-8")
        upstream = _FakeUpstream(200, body)
        connector = _FakeConnector(upstream=upstream)
        result = check_latest_release("0.1.20", user_agent="TestUA", connector=connector)
        self.assertFalse(result["update_available"])
        self.assertEqual(result["latest_version"], "0.1.20")
        self.assertIn("install_mode", result)
        self.assertIn("can_self_update", result)
        self.assertTrue(upstream.closed)

        with self.assertRaises(UpdateCheckError):
            check_latest_release("0.1.20", connector=_FakeConnector(upstream=_FakeUpstream(403, b"{}")))

        with self.assertRaises(UpdateCheckError):
            check_latest_release("0.1.20", connector=_FakeConnector(error=MediaError(502, "MEDIA_OFFLINE", "offline")))

    def test_detect_install_mode_variants_and_readonly_fallback(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            exe = root / "WorldMediaWindows.exe"
            exe.write_bytes(b"MZtest")

            single = detect_install_mode(
                platform_name="nt", frozen=True, executable=exe, environ={},
                writable_probe=lambda _: (True, None),
            )
            self.assertEqual(single["install_mode"], "single-exe")
            self.assertTrue(single["can_self_update"])
            self.assertIsNone(single["update_disabled_reason"])

            readonly = detect_install_mode(
                platform_name="nt", frozen=True, executable=exe, environ={},
                writable_probe=lambda _: (False, "denied"),
            )
            self.assertEqual(readonly["install_mode"], "single-exe")
            self.assertFalse(readonly["can_self_update"])
            self.assertIn("read-only", readonly["update_disabled_reason"].lower())

            non_win = detect_install_mode(platform_name="posix", frozen=True, executable=exe, environ={})
            self.assertEqual(non_win["install_mode"], "source")
            self.assertFalse(non_win["can_self_update"])

            # Embedded portable-zip layout (build_windows.py)
            portable_dir = root / "portable"
            portable_dir.mkdir()
            portable_exe = portable_dir / "WorldMediaWindows.exe"
            portable_exe.write_bytes(b"MZportable")
            (portable_dir / "BUILD_MANIFEST.json").write_text("{}", encoding="utf-8")
            portable = detect_install_mode(
                platform_name="nt", frozen=False, executable=portable_exe, environ={},
                writable_probe=lambda _: (True, None),
            )
            self.assertEqual(portable["install_mode"], "portable-zip")
            self.assertTrue(portable["can_self_update"])

            # Runtime/app portable-zip layout
            rt_root = root / "portable-rt"
            (rt_root / "runtime").mkdir(parents=True)
            (rt_root / "app").mkdir(parents=True)
            (rt_root / "WorldMediaWindows.exe").write_bytes(b"MZlauncher")
            rt_py = rt_root / "runtime" / "pythonw.exe"
            rt_py.write_bytes(b"MZpy")
            portable_rt = detect_install_mode(
                platform_name="nt", frozen=False, executable=rt_py, environ={},
                writable_probe=lambda _: (True, None),
            )
            self.assertEqual(portable_rt["install_mode"], "portable-zip")
            self.assertEqual(portable_rt["install_dir"], rt_root.resolve())
            self.assertTrue(portable_rt["can_self_update"])

    def test_parse_sha256sums_valid_missing_and_invalid(self):
        good = "a" * 64
        other = "b" * 64
        text = f"\ufeff{good.upper()}  WorldMediaWindows.exe\n{other} *WorldMediaWindows-0.2.23-portable.zip\n"
        self.assertEqual(parse_sha256sums(text, "WorldMediaWindows.exe"), good)
        self.assertEqual(parse_sha256sums(text, "WorldMediaWindows-0.2.23-portable.zip"), other)
        with self.assertRaises(SelfUpdateError):
            parse_sha256sums(text, "Missing.exe")
        with self.assertRaises(SelfUpdateError):
            parse_sha256sums("not-a-hex-digest  WorldMediaWindows.exe\n", "WorldMediaWindows.exe")

    def test_self_updater_single_exe_verified_and_apply(self):
        with tempfile.TemporaryDirectory() as tmp:
            install_dir = Path(tmp) / "install"
            install_dir.mkdir()
            target_exe = install_dir / "WorldMediaWindows.exe"
            target_exe.write_bytes(b"MZoldbinary")
            new_binary = b"MZnewbinary" + (b"\x00" * 512)
            digest = hashlib.sha256(new_binary).hexdigest()
            payload = _release_payload("0.2.23", exe_size=len(new_binary))
            checksums = f"{digest}  WorldMediaWindows.exe\n".encode("utf-8")

            api_conn = _FakeConnector(responses={
                LATEST_RELEASE_API: lambda: _FakeUpstream(200, json.dumps(payload).encode("utf-8")),
            })
            dl_conn = _FakeConnector(responses={
                f"{RELEASE_DOWNLOAD_PREFIX}v0.2.23/SHA256SUMS.txt": lambda: _FakeUpstream(200, checksums),
                f"{RELEASE_DOWNLOAD_PREFIX}v0.2.23/WorldMediaWindows.exe": lambda: _FakeUpstream(
                    200, [new_binary[:100], new_binary[100:]],
                    headers={"Content-Length": str(len(new_binary))},
                ),
            })
            spawned = []
            shutdown_called = threading.Event()
            script_dir = Path(tmp) / "scripts"
            updater = SelfUpdater(
                current_version="0.2.22",
                api_connector=api_conn,
                download_connector=dl_conn,
                install_detector=lambda: {
                    "install_mode": "single-exe",
                    "install_dir": install_dir,
                    "executable": target_exe,
                    "can_self_update": True,
                    "update_disabled_reason": None,
                },
                process_spawner=lambda cmd, **kw: spawned.append((cmd, kw)),
                temp_dir=script_dir,
                shutdown_delay=0.0,
            )
            updater.start_download()
            self.assertTrue(_wait_until(lambda: not updater.status()["running"]))
            status = updater.status()
            self.assertEqual(status["phase"], "ready")
            self.assertTrue(status["ready"])
            self.assertEqual(status["version"], "0.2.23")
            staged_new = install_dir / "WorldMediaWindows.exe.new"
            self.assertTrue(staged_new.is_file())
            self.assertEqual(staged_new.read_bytes(), new_binary)

            with mock.patch.dict(
                os.environ,
                {
                    "_MEIPASS2": r"C:\Temp\_MEI12345",
                    "_PYI_ARCHIVE_FILE": r"C:\App\WorldMediaWindows.exe",
                    "_PYI_APPLICATION_HOME_DIR": r"C:\Temp\_MEI12345",
                    "_PYI_PARENT_PROCESS_LEVEL": "1",
                    "PYINSTALLER_CONFIG_DIR": r"C:\Temp\pyi",
                },
                clear=False,
            ):
                applied = updater.apply(shutdown_called.set)
            self.assertEqual(applied["phase"], "applying")
            self.assertTrue(shutdown_called.is_set())
            self.assertEqual(len(spawned), 1)
            cmd, kw = spawned[0]
            self.assertEqual(cmd[0], "powershell.exe")
            self.assertIn("-File", cmd)
            flags = kw["creationflags"]
            if os.name == "nt":
                self.assertEqual(
                    flags,
                    subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP,
                )
                self.assertEqual(flags & subprocess.DETACHED_PROCESS, 0)
            child_env = kw["env"]
            self.assertIsInstance(child_env, dict)
            for forbidden in (
                "_MEIPASS2",
                "_PYI_ARCHIVE_FILE",
                "_PYI_APPLICATION_HOME_DIR",
                "_PYI_PARENT_PROCESS_LEVEL",
                "PYINSTALLER_CONFIG_DIR",
            ):
                self.assertNotIn(forbidden, child_env)
            script_path = Path(cmd[-1])
            self.assertTrue(script_path.is_file())
            self.assertTrue(script_path.read_bytes().startswith(b"\xef\xbb\xbf"))
            self.assertIn("WorldMediaWindows.exe.new", script_path.read_text(encoding="utf-8-sig"))
            # Closing while applying must NOT delete the staged .new binary needed by PowerShell.
            updater.close()
            self.assertTrue(staged_new.is_file())

    def test_self_updater_apply_forwards_parent_pid_when_frozen(self):
        with tempfile.TemporaryDirectory() as tmp:
            install_dir = Path(tmp) / "install"
            install_dir.mkdir()
            target_exe = install_dir / "WorldMediaWindows.exe"
            target_exe.write_bytes(b"MZoldbinary")
            new_binary = b"MZnewbinary" + (b"\x00" * 128)
            digest = hashlib.sha256(new_binary).hexdigest()
            payload = _release_payload("0.2.23", exe_size=len(new_binary))
            checksums = f"{digest}  WorldMediaWindows.exe\n".encode("utf-8")

            api_conn = _FakeConnector(responses={
                LATEST_RELEASE_API: lambda: _FakeUpstream(200, json.dumps(payload).encode("utf-8")),
            })
            dl_conn = _FakeConnector(responses={
                f"{RELEASE_DOWNLOAD_PREFIX}v0.2.23/SHA256SUMS.txt": lambda: _FakeUpstream(200, checksums),
                f"{RELEASE_DOWNLOAD_PREFIX}v0.2.23/WorldMediaWindows.exe": lambda: _FakeUpstream(200, new_binary),
            })
            spawned = []
            updater = SelfUpdater(
                current_version="0.2.22",
                api_connector=api_conn,
                download_connector=dl_conn,
                install_detector=lambda: {
                    "install_mode": "single-exe",
                    "install_dir": install_dir,
                    "executable": target_exe,
                    "can_self_update": True,
                    "update_disabled_reason": None,
                },
                process_spawner=lambda cmd, **kw: spawned.append((cmd, kw)),
                temp_dir=Path(tmp) / "scripts",
                shutdown_delay=0.0,
            )
            updater.start_download()
            self.assertTrue(_wait_until(lambda: not updater.status()["running"]))
            fake_ppid = os.getpid() + 1000
            with mock.patch.object(sys, "frozen", True, create=True), mock.patch("os.getppid", return_value=fake_ppid):
                updater.apply(lambda: None)
            script_text = Path(spawned[0][0][-1]).read_text(encoding="utf-8-sig")
            self.assertIn(f"$parentPid = {fake_ppid}", script_text)

    def test_self_updater_rejects_checksum_mismatch_and_deletes_part(self):
        with tempfile.TemporaryDirectory() as tmp:
            install_dir = Path(tmp)
            target_exe = install_dir / "WorldMediaWindows.exe"
            target_exe.write_bytes(b"MZold")
            new_binary = b"MZcorrupted"
            wrong_digest = "0" * 64
            payload = _release_payload("0.2.23", exe_size=len(new_binary))
            api_conn = _FakeConnector(responses={
                LATEST_RELEASE_API: lambda: _FakeUpstream(200, json.dumps(payload).encode("utf-8")),
            })
            dl_conn = _FakeConnector(responses={
                f"{RELEASE_DOWNLOAD_PREFIX}v0.2.23/SHA256SUMS.txt": lambda: _FakeUpstream(
                    200, f"{wrong_digest}  WorldMediaWindows.exe\n".encode("utf-8"),
                ),
                f"{RELEASE_DOWNLOAD_PREFIX}v0.2.23/WorldMediaWindows.exe": lambda: _FakeUpstream(200, new_binary),
            })
            updater = SelfUpdater(
                current_version="0.2.22",
                api_connector=api_conn,
                download_connector=dl_conn,
                install_detector=lambda: {
                    "install_mode": "single-exe",
                    "install_dir": install_dir,
                    "executable": target_exe,
                    "can_self_update": True,
                    "update_disabled_reason": None,
                },
            )
            updater.start_download()
            self.assertTrue(_wait_until(lambda: not updater.status()["running"]))
            status = updater.status()
            self.assertEqual(status["phase"], "error")
            self.assertFalse(status["ready"])
            self.assertIn("SHA-256", status["error"])
            self.assertFalse((install_dir / "WorldMediaWindows.exe.part").exists())
            self.assertFalse((install_dir / "WorldMediaWindows.exe.new").exists())

    def test_self_updater_rejects_non_pe_binary(self):
        with tempfile.TemporaryDirectory() as tmp:
            install_dir = Path(tmp)
            target_exe = install_dir / "WorldMediaWindows.exe"
            target_exe.write_bytes(b"MZold")
            not_pe = b"<html>not an exe</html>"
            digest = hashlib.sha256(not_pe).hexdigest()
            payload = _release_payload("0.2.23", exe_size=len(not_pe))
            api_conn = _FakeConnector(responses={
                LATEST_RELEASE_API: lambda: _FakeUpstream(200, json.dumps(payload).encode("utf-8")),
            })
            dl_conn = _FakeConnector(responses={
                f"{RELEASE_DOWNLOAD_PREFIX}v0.2.23/SHA256SUMS.txt": lambda: _FakeUpstream(
                    200, f"{digest}  WorldMediaWindows.exe\n".encode("utf-8"),
                ),
                f"{RELEASE_DOWNLOAD_PREFIX}v0.2.23/WorldMediaWindows.exe": lambda: _FakeUpstream(200, not_pe),
            })
            updater = SelfUpdater(
                current_version="0.2.22",
                api_connector=api_conn,
                download_connector=dl_conn,
                install_detector=lambda: {
                    "install_mode": "single-exe",
                    "install_dir": install_dir,
                    "executable": target_exe,
                    "can_self_update": True,
                    "update_disabled_reason": None,
                },
            )
            updater.start_download()
            self.assertTrue(_wait_until(lambda: not updater.status()["running"]))
            status = updater.status()
            self.assertEqual(status["phase"], "error")
            self.assertFalse((install_dir / "WorldMediaWindows.exe.part").exists())
            self.assertFalse((install_dir / "WorldMediaWindows.exe.new").exists())

    def test_portable_zip_rejects_path_traversal_and_accepts_valid_archive(self):
        with tempfile.TemporaryDirectory() as tmp:
            install_dir = Path(tmp) / "appdir"
            install_dir.mkdir()
            target_exe = install_dir / "WorldMediaWindows.exe"
            target_exe.write_bytes(b"MZold")

            evil_zip = _make_zip_bytes({
                "../evil.exe": b"MZbad",
                "WorldMediaWindows/WorldMediaWindows.exe": b"MZnew",
            })
            evil_digest = hashlib.sha256(evil_zip).hexdigest()
            payload = _release_payload("0.2.23", zip_size=len(evil_zip))
            api_conn = _FakeConnector(responses={
                LATEST_RELEASE_API: lambda: _FakeUpstream(200, json.dumps(payload).encode("utf-8")),
            })
            dl_conn = _FakeConnector(responses={
                f"{RELEASE_DOWNLOAD_PREFIX}v0.2.23/SHA256SUMS.txt": lambda: _FakeUpstream(
                    200, f"{evil_digest}  WorldMediaWindows-0.2.23-portable.zip\n".encode("utf-8"),
                ),
                f"{RELEASE_DOWNLOAD_PREFIX}v0.2.23/WorldMediaWindows-0.2.23-portable.zip": lambda: _FakeUpstream(
                    200, evil_zip,
                ),
            })
            detector = lambda: {
                "install_mode": "portable-zip",
                "install_dir": install_dir,
                "executable": target_exe,
                "can_self_update": True,
                "update_disabled_reason": None,
            }
            updater = SelfUpdater(
                current_version="0.2.22",
                api_connector=api_conn,
                download_connector=dl_conn,
                install_detector=detector,
            )
            updater.start_download()
            self.assertTrue(_wait_until(lambda: not updater.status()["running"]))
            self.assertEqual(updater.status()["phase"], "error")
            self.assertIn("traversal", updater.status()["error"].lower())
            self.assertFalse((Path(tmp) / "evil.exe").exists())
            self.assertFalse((install_dir / ".update-staging-0.2.23").exists())

            # Now verify a valid portable ZIP extracts cleanly.
            good_zip = _make_zip_bytes({
                "WorldMediaWindows/WorldMediaWindows.exe": b"MZnewportable",
                "WorldMediaWindows/BUILD_MANIFEST.json": b'{"version":"0.2.23"}',
                "WorldMediaWindows/frontend/index.html": b"<!doctype html>",
            })
            good_digest = hashlib.sha256(good_zip).hexdigest()
            dl_conn_good = _FakeConnector(responses={
                f"{RELEASE_DOWNLOAD_PREFIX}v0.2.23/SHA256SUMS.txt": lambda: _FakeUpstream(
                    200, f"{good_digest}  WorldMediaWindows-0.2.23-portable.zip\n".encode("utf-8"),
                ),
                f"{RELEASE_DOWNLOAD_PREFIX}v0.2.23/WorldMediaWindows-0.2.23-portable.zip": lambda: _FakeUpstream(
                    200, good_zip,
                ),
            })
            updater2 = SelfUpdater(
                current_version="0.2.22",
                api_connector=api_conn,
                download_connector=dl_conn_good,
                install_detector=detector,
            )
            updater2.start_download()
            self.assertTrue(_wait_until(lambda: not updater2.status()["running"]))
            self.assertEqual(updater2.status()["phase"], "ready")
            staged_dir = install_dir / ".update-staging-0.2.23"
            self.assertTrue((staged_dir / "WorldMediaWindows.exe").is_file())
            self.assertTrue((staged_dir / "frontend" / "index.html").is_file())
            self.assertFalse((install_dir / "WorldMediaWindows-0.2.23-portable.zip.part").exists())

    def test_cancel_mid_download_cleans_up_part_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            install_dir = Path(tmp)
            target_exe = install_dir / "WorldMediaWindows.exe"
            target_exe.write_bytes(b"MZold")
            chunk1 = b"MZ" + (b"a" * 1024)
            chunk2 = b"b" * 1024
            full = chunk1 + chunk2
            digest = hashlib.sha256(full).hexdigest()
            payload = _release_payload("0.2.23", exe_size=len(full))

            first_chunk_seen = threading.Event()
            release_second = threading.Event()
            chunk_index = 0

            def on_chunk():
                nonlocal chunk_index
                chunk_index += 1
                if chunk_index == 2:
                    first_chunk_seen.set()
                    release_second.wait(timeout=3.0)

            api_conn = _FakeConnector(responses={
                LATEST_RELEASE_API: lambda: _FakeUpstream(200, json.dumps(payload).encode("utf-8")),
            })
            dl_conn = _FakeConnector(responses={
                f"{RELEASE_DOWNLOAD_PREFIX}v0.2.23/SHA256SUMS.txt": lambda: _FakeUpstream(
                    200, f"{digest}  WorldMediaWindows.exe\n".encode("utf-8"),
                ),
                f"{RELEASE_DOWNLOAD_PREFIX}v0.2.23/WorldMediaWindows.exe": lambda: _FakeUpstream(
                    200, [chunk1, chunk2],
                    headers={"Content-Length": str(len(full))},
                    on_chunk=on_chunk,
                ),
            })
            updater = SelfUpdater(
                current_version="0.2.22",
                api_connector=api_conn,
                download_connector=dl_conn,
                install_detector=lambda: {
                    "install_mode": "single-exe",
                    "install_dir": install_dir,
                    "executable": target_exe,
                    "can_self_update": True,
                    "update_disabled_reason": None,
                },
            )
            updater.start_download()
            self.assertTrue(first_chunk_seen.wait(timeout=3.0))
            self.assertTrue((install_dir / "WorldMediaWindows.exe.part").is_file())
            release_second.set()
            cancelled = updater.cancel()
            self.assertEqual(cancelled["phase"], "cancelled")
            self.assertFalse(cancelled["running"])
            self.assertFalse((install_dir / "WorldMediaWindows.exe.part").exists())

    def test_clean_updater_env_strips_pyinstaller_vars_only(self):
        poisoned = {
            "PATH": r"C:\Windows\System32",
            "TEMP": r"C:\Temp",
            "USERPROFILE": r"C:\Users\Tester",
            "_MEIPASS2": r"C:\Temp\_MEI9999",
            "_mei_custom": "1",
            "_PYI_APPLICATION_HOME_DIR": r"C:\Temp\_MEI9999",
            "_PYI_ARCHIVE_FILE": r"C:\App\WorldMediaWindows.exe",
            "_PYI_PARENT_PROCESS_LEVEL": "1",
            "PYINSTALLER_CONFIG_DIR": r"C:\Temp\pyi",
            "pyinstaller_debug": "1",
        }
        cleaned = _clean_updater_env(poisoned)
        self.assertEqual(
            cleaned,
            {
                "PATH": r"C:\Windows\System32",
                "TEMP": r"C:\Temp",
                "USERPROFILE": r"C:\Users\Tester",
            },
        )
        # Input mapping is not mutated.
        self.assertIn("_MEIPASS2", poisoned)

    def test_build_swap_script_escaping_rollback_and_data_preservation(self):
        install_dir = Path(r"C:\Users\O'Connor & Sons\WorldMedia$(calc)")
        target_exe = install_dir / "WorldMediaWindows.exe"
        staged_new = install_dir / "WorldMediaWindows.exe.new"
        single_script = build_swap_script(
            install_mode="single-exe",
            install_dir=install_dir,
            target_exe=target_exe,
            staged_path=staged_new,
            old_pid=4242,
            parent_pid=3131,
        )
        # Single quotes are doubled and wrapped in single quotes so $(calc) cannot expand.
        self.assertIn("'C:\\Users\\O''Connor & Sons\\WorldMedia$(calc)'", single_script)
        self.assertIn("$oldPid = 4242", single_script)
        self.assertIn("$parentPid = 3131", single_script)
        self.assertIn("$procPath -ieq $targetExe", single_script)
        self.assertIn("Start-Sleep -Milliseconds 150", single_script)
        self.assertIn("$bakExe = $targetExe + '.bak'", single_script)
        self.assertIn("Move-Item -LiteralPath $bakExe -Destination $targetExe", single_script)
        self.assertIn("Unblock-File -LiteralPath $targetExe", single_script)
        self.assertIn("$_.Name -like '_PYI*' -or $_.Name -like '_MEI*' -or $_.Name -like 'PYINSTALLER_*'", single_script)
        self.assertIn("$errorLog = Join-Path $installDir '.update-error.log'", single_script)
        self.assertIn("WorldMediaWindows-update-error.log", single_script)
        self.assertIn("Remove-Item -LiteralPath $PSCommandPath", single_script)

        portable_script = build_swap_script(
            install_mode="portable-zip",
            install_dir=install_dir,
            target_exe=target_exe,
            staged_path=install_dir / ".update-staging-0.2.23",
            old_pid=4242,
        )
        self.assertIn("$parentPid = 0", portable_script)
        self.assertIn("worldmediawindows-data", portable_script)
        self.assertIn("if ($preserved -contains $name.ToLowerInvariant()) { continue }", portable_script)
        self.assertIn("$backupDir", portable_script)
        self.assertIn("$_.Name -like '_PYI*'", portable_script)
        self.assertIn("Remove-Item -LiteralPath $PSCommandPath", portable_script)

        with self.assertRaises(SelfUpdateError):
            build_swap_script(
                install_mode="single-exe",
                install_dir=Path("C:\\bad\npath"),
                target_exe=target_exe,
                staged_path=staged_new,
                old_pid=4242,
            )
        with self.assertRaises(SelfUpdateError):
            build_swap_script(
                install_mode="single-exe",
                install_dir=install_dir,
                target_exe=target_exe,
                staged_path=staged_new,
                old_pid=4242,
                parent_pid=-5,
            )

    def test_cleanup_old_update_artifacts_preserves_user_data(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "WorldMediaWindows.exe").write_bytes(b"MZlive")
            (root / "WorldMediaWindows.exe.bak").write_bytes(b"MZold")
            (root / "WorldMediaWindows.exe.new").write_bytes(b"MZstale")
            (root / "WorldMediaWindows.exe.part").write_bytes(b"partial")
            (root / ".update-error.log").write_text("prior error\n", encoding="utf-8")
            (root / ".update-staging-0.2.22").mkdir()
            (root / ".update-staging-0.2.22" / "file.txt").write_text("x", encoding="utf-8")
            (root / ".update-backup-123").mkdir()
            (root / "WorldMediaWindows-data").mkdir()
            (root / "WorldMediaWindows-data" / "keep.json").write_text("{}", encoding="utf-8")

            removed = cleanup_old_update_artifacts(root)
            self.assertEqual(removed, 5)
            self.assertTrue((root / "WorldMediaWindows.exe").is_file())
            self.assertTrue((root / "WorldMediaWindows-data" / "keep.json").is_file())
            self.assertTrue((root / ".update-error.log").is_file())
            self.assertFalse((root / "WorldMediaWindows.exe.bak").exists())
            self.assertFalse((root / "WorldMediaWindows.exe.new").exists())
            self.assertFalse((root / "WorldMediaWindows.exe.part").exists())
            self.assertFalse((root / ".update-staging-0.2.22").exists())
            self.assertFalse((root / ".update-backup-123").exists())

    @unittest.skipUnless(os.name == "nt", "Windows PowerShell test")
    def test_windows_e2e_single_exe_swap_and_relaunch(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            install_dir = Path(tmp) / "World Media App"
            install_dir.mkdir()
            target_exe = install_dir / "fake_app.cmd"
            staged_new = install_dir / "fake_app.cmd.new"
            marker = install_dir / "relaunch_marker.txt"
            error_log = install_dir / ".update-error.log"

            target_exe.write_text(
                "@echo off\r\necho OLD_VERSION> \"%~dp0relaunch_marker.txt\"\r\n",
                encoding="ascii",
            )
            staged_new.write_text(
                "@echo off\r\n"
                "echo NEW_VERSION> \"%~dp0relaunch_marker.tmp\"\r\n"
                "echo MEI=%_MEIPASS2%>> \"%~dp0relaunch_marker.tmp\"\r\n"
                "echo PYI=%_PYI_ARCHIVE_FILE%>> \"%~dp0relaunch_marker.tmp\"\r\n"
                "echo PYI_HOME=%_PYI_APPLICATION_HOME_DIR%>> \"%~dp0relaunch_marker.tmp\"\r\n"
                "echo PYINST=%PYINSTALLER_CONFIG_DIR%>> \"%~dp0relaunch_marker.tmp\"\r\n"
                "move /y \"%~dp0relaunch_marker.tmp\" \"%~dp0relaunch_marker.txt\" >nul\r\n",
                encoding="ascii",
            )
            error_log.write_text("stale failure\n", encoding="utf-8")

            blocker = subprocess.Popen(
                [sys.executable, "-c", "import sys; sys.stdin.readline()"],
                stdin=subprocess.PIPE,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                creationflags=subprocess.CREATE_NO_WINDOW,
            )
            script_path = Path(tmp) / f"swap-single-{blocker.pid}.ps1"
            ps_proc = None
            try:
                script_body = build_swap_script(
                    install_mode="single-exe",
                    install_dir=install_dir,
                    target_exe=target_exe,
                    staged_path=staged_new,
                    old_pid=blocker.pid,
                )
                script_path.write_text(script_body, encoding="utf-8-sig", newline="")

                # Deliberately leave PyInstaller vars in PowerShell's env to verify in-script scrubbing too.
                poisoned_env = dict(os.environ)
                poisoned_env.update({
                    "_MEIPASS2": r"C:\Temp\_MEI_STALE",
                    "_PYI_ARCHIVE_FILE": str(target_exe),
                    "_PYI_APPLICATION_HOME_DIR": r"C:\Temp\_MEI_STALE",
                    "PYINSTALLER_CONFIG_DIR": r"C:\Temp\pyi_stale",
                })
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
                flags = subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP
                ps_proc = subprocess.Popen(
                    cmd,
                    stdin=subprocess.DEVNULL,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    close_fds=True,
                    creationflags=flags,
                    env=poisoned_env,
                )
                assert blocker.stdin is not None
                blocker.stdin.write(b"go\n")
                blocker.stdin.flush()
                blocker.stdin.close()
                blocker.wait(timeout=5)

                ps_proc.wait(timeout=45)
                self.assertEqual(ps_proc.returncode, 0)
                marker_lines = _read_marker_when_ready(marker, "NEW_VERSION", timeout=10.0)
                self.assertIsNotNone(marker_lines, "Relaunched target did not run")
            finally:
                if ps_proc is not None and ps_proc.poll() is None:
                    ps_proc.kill()
                    ps_proc.wait(timeout=5)
                if blocker.poll() is None:
                    blocker.kill()
                    blocker.wait(timeout=5)

            self.assertIn("NEW_VERSION", target_exe.read_text(encoding="ascii"))
            bak_exe = install_dir / "fake_app.cmd.bak"
            self.assertTrue(bak_exe.is_file())
            self.assertIn("OLD_VERSION", bak_exe.read_text(encoding="ascii"))
            self.assertFalse(staged_new.exists())
            self.assertFalse(error_log.exists())
            self.assertFalse(script_path.exists())

            assert marker_lines is not None
            self.assertEqual(marker_lines[0], "NEW_VERSION")
            self.assertIn("MEI=", marker_lines)
            self.assertIn("PYI=", marker_lines)
            self.assertIn("PYI_HOME=", marker_lines)
            self.assertIn("PYINST=", marker_lines)
            time.sleep(0.05)

    @unittest.skipUnless(os.name == "nt", "Windows PowerShell test")
    def test_windows_e2e_portable_zip_swap_preserves_data_and_relaunches(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            install_dir = Path(tmp) / "World Media Portable"
            install_dir.mkdir()
            data_dir = install_dir / "WorldMediaWindows-data"
            data_dir.mkdir()
            user_favs = data_dir / "favorites.json"
            user_favs.write_text('{"keep": true}', encoding="utf-8")

            target_exe = install_dir / "fake_app.cmd"
            target_exe.write_text("@echo off\r\necho OLD_PORTABLE\r\n", encoding="ascii")
            app_file = install_dir / "version.txt"
            app_file.write_text("0.2.22", encoding="utf-8")

            staged_dir = install_dir / ".update-staging-0.2.23"
            staged_dir.mkdir()
            (staged_dir / "fake_app.cmd").write_text(
                "@echo off\r\n"
                "echo NEW_PORTABLE> \"%~dp0portable_marker.tmp\"\r\n"
                "echo MEI=%_MEIPASS2%>> \"%~dp0portable_marker.tmp\"\r\n"
                "echo PYI=%_PYI_ARCHIVE_FILE%>> \"%~dp0portable_marker.tmp\"\r\n"
                "move /y \"%~dp0portable_marker.tmp\" \"%~dp0portable_marker.txt\" >nul\r\n",
                encoding="ascii",
            )
            (staged_dir / "version.txt").write_text("0.2.23", encoding="utf-8")
            (staged_dir / "WorldMediaWindows-data").mkdir()
            (staged_dir / "WorldMediaWindows-data" / "favorites.json").write_text('{"wiped": true}', encoding="utf-8")

            marker = install_dir / "portable_marker.txt"
            blocker = subprocess.Popen(
                [sys.executable, "-c", "import sys; sys.stdin.readline()"],
                stdin=subprocess.PIPE,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                creationflags=subprocess.CREATE_NO_WINDOW,
            )
            script_path = Path(tmp) / f"swap-portable-{blocker.pid}.ps1"
            ps_proc = None
            try:
                script_body = build_swap_script(
                    install_mode="portable-zip",
                    install_dir=install_dir,
                    target_exe=target_exe,
                    staged_path=staged_dir,
                    old_pid=blocker.pid,
                )
                script_path.write_text(script_body, encoding="utf-8-sig", newline="")

                poisoned_env = dict(os.environ)
                poisoned_env["_MEIPASS2"] = r"C:\Temp\_MEI_STALE"
                poisoned_env["_PYI_ARCHIVE_FILE"] = str(target_exe)
                child_env = _clean_updater_env(poisoned_env)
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
                flags = subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP
                ps_proc = subprocess.Popen(
                    cmd,
                    stdin=subprocess.DEVNULL,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    close_fds=True,
                    creationflags=flags,
                    env=child_env,
                )
                assert blocker.stdin is not None
                blocker.stdin.write(b"go\n")
                blocker.stdin.flush()
                blocker.stdin.close()
                blocker.wait(timeout=5)

                ps_proc.wait(timeout=45)
                self.assertEqual(ps_proc.returncode, 0)
                marker_lines = _read_marker_when_ready(marker, "NEW_PORTABLE", timeout=10.0)
                self.assertIsNotNone(marker_lines, "Relaunched portable target did not run")
            finally:
                if ps_proc is not None and ps_proc.poll() is None:
                    ps_proc.kill()
                    ps_proc.wait(timeout=5)
                if blocker.poll() is None:
                    blocker.kill()
                    blocker.wait(timeout=5)

            self.assertEqual(user_favs.read_text(encoding="utf-8"), '{"keep": true}')
            self.assertEqual(app_file.read_text(encoding="utf-8"), "0.2.23")
            self.assertFalse(staged_dir.exists())
            self.assertFalse((install_dir / f".update-backup-{blocker.pid}").exists())
            self.assertFalse(script_path.exists())

            assert marker_lines is not None
            self.assertEqual(marker_lines[0], "NEW_PORTABLE")
            self.assertIn("MEI=", marker_lines)
            self.assertIn("PYI=", marker_lines)
            time.sleep(0.05)


class UpdateControlRoutesTests(unittest.TestCase):
    def setUp(self) -> None:
        self.server = worldmedia_server.ThreadingServer(("127.0.0.1", 0), worldmedia_server.WorldMediaHandler)
        self.port = self.server.server_port
        self.origin = f"http://127.0.0.1:{self.port}"
        self.token = worldmedia_server.SESSION_TOKEN
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=3.0)

    def _request(self, method: str, path: str, *, headers: dict[str, str] | None = None, body: bytes | None = None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        try:
            conn.request(method, path, body=body, headers=headers or {})
            response = conn.getresponse()
            raw = response.read()
            payload = json.loads(raw.decode("utf-8")) if raw else None
            return response, payload
        finally:
            conn.close()

    def _mutation_headers(self, **extra: str) -> dict[str, str]:
        return {
            "Origin": self.origin,
            "X-WorldMedia-Token": self.token,
            "Content-Type": "application/json",
            **extra,
        }

    def test_update_routes_auth_methods_and_bodies(self):
        fake_updater = mock.Mock()
        fake_updater.status.return_value = {"running": False, "phase": "idle", "ready": False}
        fake_updater.start_download.return_value = {"running": True, "phase": "checking", "ready": False}
        fake_updater.cancel.return_value = {"running": False, "phase": "cancelled", "ready": False}
        fake_updater.apply.return_value = {"running": False, "phase": "applying", "ready": False}

        auth = {"X-WorldMedia-Token": self.token}
        with mock.patch.object(worldmedia_server, "SELF_UPDATER", fake_updater):
            # Missing auth -> 403
            res, _ = self._request("GET", "/api/v1/updates/status")
            self.assertEqual(res.status, 403)
            for route in ("/api/v1/updates/download", "/api/v1/updates/cancel", "/api/v1/updates/apply"):
                res, _ = self._request("POST", route, headers={"Content-Type": "application/json"}, body=b"{}")
                self.assertEqual(res.status, 403)
                res, _ = self._request("POST", route, headers=self._mutation_headers(Origin="https://evil.example"), body=b"{}")
                self.assertEqual(res.status, 403)

            # Wrong HTTP method -> 405
            res, payload = self._request("POST", "/api/v1/updates/status", headers=self._mutation_headers(), body=b"{}")
            self.assertEqual((res.status, payload["error"]["code"]), (405, "METHOD_NOT_ALLOWED"))
            res, payload = self._request("POST", "/api/v1/updates/check", headers=self._mutation_headers(), body=b"{}")
            self.assertEqual((res.status, payload["error"]["code"]), (405, "METHOD_NOT_ALLOWED"))
            for route in ("/api/v1/updates/download", "/api/v1/updates/cancel", "/api/v1/updates/apply"):
                res, payload = self._request("GET", route, headers=auth)
                self.assertEqual((res.status, payload["error"]["code"]), (405, "METHOD_NOT_ALLOWED"))

            # Non-empty body -> 400
            for route in ("/api/v1/updates/download", "/api/v1/updates/cancel", "/api/v1/updates/apply"):
                res, payload = self._request("POST", route, headers=self._mutation_headers(), body=b'{"extra":1}')
                self.assertEqual((res.status, payload["error"]["code"]), (400, "UNEXPECTED_FIELDS"))

            # Valid calls
            res, payload = self._request("GET", "/api/v1/updates/status", headers=auth)
            self.assertEqual((res.status, payload["data"]["phase"]), (200, "idle"))

            res, payload = self._request("POST", "/api/v1/updates/download", headers=self._mutation_headers(), body=b"{}")
            self.assertEqual((res.status, payload["data"]["phase"]), (200, "checking"))
            fake_updater.start_download.assert_called_once_with()

            res, payload = self._request("POST", "/api/v1/updates/cancel", headers=self._mutation_headers(), body=b"{}")
            self.assertEqual((res.status, payload["data"]["phase"]), (200, "cancelled"))
            fake_updater.cancel.assert_called_once_with()

            res, payload = self._request("POST", "/api/v1/updates/apply", headers=self._mutation_headers(), body=b"{}")
            self.assertEqual((res.status, payload["data"]["phase"]), (200, "applying"))
            fake_updater.apply.assert_called_once_with(worldmedia_server.schedule_process_exit)

            # Domain error maps status/code cleanly
            fake_updater.apply.side_effect = SelfUpdateError("Not ready", code="UPDATE_NOT_READY", status=409)
            res, payload = self._request("POST", "/api/v1/updates/apply", headers=self._mutation_headers(), body=b"{}")
            self.assertEqual((res.status, payload["error"]["code"]), (409, "UPDATE_NOT_READY"))

    def test_finish_process_shutdown_calls_registered_closer_then_falls_back(self):
        events: list[tuple] = []
        try:
            worldmedia_server.register_main_window_closer(lambda: events.append(("close",)))
            with (
                mock.patch.object(worldmedia_server.time, "sleep", side_effect=lambda s: events.append(("sleep", s))),
                mock.patch.object(
                    worldmedia_server,
                    "shutdown_services",
                    side_effect=lambda timeout=3.0: (events.append(("cleanup", timeout)), True)[1],
                ),
                mock.patch.object(
                    worldmedia_server.BROWSER_HOST,
                    "destroy_host_window",
                    side_effect=lambda: events.append(("destroy_browser",)),
                ),
                mock.patch.object(worldmedia_server.os, "_exit", side_effect=lambda code: events.append(("exit", code))),
            ):
                worldmedia_server.finish_process_shutdown(0.25, graceful_close_timeout=3.5)
        finally:
            worldmedia_server.register_main_window_closer(None)

        self.assertEqual(
            events,
            [
                ("sleep", 0.25),
                ("close",),
                ("sleep", 3.5),
                ("cleanup", 3.0),
                ("destroy_browser",),
                ("exit", 0),
            ],
        )

    def test_finish_process_shutdown_falls_back_immediately_when_closer_raises(self):
        events: list[tuple] = []

        def broken_closer() -> None:
            events.append(("close_raise",))
            raise RuntimeError("window already disposed")

        try:
            worldmedia_server.register_main_window_closer(broken_closer)
            with (
                mock.patch.object(worldmedia_server.time, "sleep", side_effect=lambda s: events.append(("sleep", s))),
                mock.patch.object(
                    worldmedia_server,
                    "shutdown_services",
                    side_effect=lambda timeout=3.0: (events.append(("cleanup", timeout)), True)[1],
                ),
                mock.patch.object(
                    worldmedia_server.BROWSER_HOST,
                    "destroy_host_window",
                    side_effect=lambda: events.append(("destroy_browser",)),
                ),
                mock.patch.object(worldmedia_server.os, "_exit", side_effect=lambda code: events.append(("exit", code))),
            ):
                worldmedia_server.finish_process_shutdown(0.25, graceful_close_timeout=3.5)
        finally:
            worldmedia_server.register_main_window_closer(None)

        self.assertEqual(
            events,
            [
                ("sleep", 0.25),
                ("close_raise",),
                ("cleanup", 3.0),
                ("destroy_browser",),
                ("exit", 0),
            ],
        )

    def test_profile_transfer_preserves_eq_brickwall_pass_slope(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            paths = worldmedia_runtime.get_runtime_paths(portable=root, state=root / "WorldMediaWindows-data")
            eq_payload = json.dumps({
                "version": 1,
                "global": {
                    "preamp": 0,
                    "bands": [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
                    "passSlope": 48,
                    "presetId": "manual",
                    "bypassed": False,
                },
                "favorites": {},
                "customPresets": {
                    "brickwall-flat": {
                        "preamp": 0,
                        "bands": [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
                        "passSlope": 48,
                        "presetId": "custom:brickwall-flat",
                        "bypassed": False,
                        "name": "Brickwall Flat",
                    },
                },
            }, separators=(",", ":"))
            worldmedia_runtime.save_profile_transfer({"worldmedia.eq.v1": eq_payload}, paths=paths)
            loaded = worldmedia_runtime.load_profile_transfer(paths=paths)
            self.assertEqual(loaded.get("worldmedia.eq.v1"), eq_payload)
            parsed = json.loads(loaded["worldmedia.eq.v1"])
            self.assertEqual(parsed["global"]["passSlope"], 48)
            self.assertEqual(parsed["customPresets"]["brickwall-flat"]["passSlope"], 48)


if __name__ == "__main__":
    unittest.main()
