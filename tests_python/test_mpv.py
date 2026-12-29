from __future__ import annotations

import ctypes
import hashlib
import io
import json
import math
import os
import queue
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import threading
import time
import zipfile
from concurrent.futures import ThreadPoolExecutor
from ctypes import wintypes
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import unittest

from worldmedia_loopback import ProcessAudioLoopback
from worldmedia_media import MediaError, ResolvedTarget
from worldmedia_mpv import (
    ASSET_MAX_BYTES,
    ASSET_MIN_BYTES,
    ASSET_NAME_RE,
    DOWNLOAD_MAX_BYTES,
    GITHUB_RELEASE_API,
    GITHUB_REPOSITORY,
    MAX_ARCHIVE_EXPANDED_BYTES,
    MAX_ARCHIVE_FILES,
    PROBE_OUTPUT_LIMIT,
    SEVEN_ZIP_MAX_BYTES,
    SEVEN_ZIP_MIN_BYTES,
    SEVEN_ZIP_RELEASE_API,
    USER_AGENT,
    InstallCancelled,
    MpvError,
    MpvManager,
    ReleaseAsset,
    _invoke_tar,
    _extract_with_7zip,
    _find_local_7zip,
    _activate_payload,
    _probe_env,
    _run_captured,
    _safe_remove_tree,
    _version_from_output,
    audit_tar_listing,
    discover_mpv,
    discovery_candidates,
    download_asset,
    find_tar,
    github_connector,
    inspect_archive,
    install_managed,
    parse_7zr_asset,
    parse_release_asset,
    probe_mpv,
    query_release_asset,
    remove_managed,
    _github_target_allowed,
)
from worldmedia_mpv_host import MpvVideoHost
from worldmedia_mpv_player import (
    OBSERVED_PROPERTIES,
    SUBTITLE_SUFFIXES,
    MpvPipeClient,
    MpvPlayer,
    MpvPlayerError,
    build_mpv_command,
    spawn_mpv_process,
    validate_local_file,
)
from worldmedia_runtime import get_runtime_paths


ASSET_NAME = "mpv-x86_64-20261210-git-afd386480c.7z"
RELEASE_TAG = "20261210"
PIPE_ACCESS_DUPLEX = 0x00000003
ERROR_PIPE_CONNECTED = 535


def capable_runner(command, **_kwargs):
    if command[-1] != "--version":
        raise AssertionError(command)
    return SimpleNamespace(returncode=0, stdout="mpv v0.40.0-test Copyright mpv\n", stderr="")


def listing_line(mode: str, size: int, name: str, when: str = "Dec 11 15:03") -> str:
    return f"{mode}  0 0      0 {size} {when} {name}"


def make_package(entries: dict[str, bytes] | None = None) -> bytes:
    values = entries or {
        "pkg/mpv.exe": b"mpv-binary",
        "pkg/doc/readme.txt": b"docs",
        "extra.txt": b"extra",
    }
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_STORED) as package:
        for name, data in values.items():
            package.writestr(name, data)
    return output.getvalue()


def release_document(content: bytes | None = None, **asset_overrides) -> dict:
    size = len(content) if content is not None else 32_000_000
    digest = "sha256:" + (hashlib.sha256(content).hexdigest() if content is not None else "ab" * 32)
    name = asset_overrides.get("name", ASSET_NAME)
    tag = RELEASE_TAG
    asset = {
        "id": 99,
        "name": name,
        "state": "uploaded",
        "size": size,
        "digest": digest,
        "content_type": "application/x-7z-compressed",
        "browser_download_url": (
            f"https://github.com/{GITHUB_REPOSITORY}/releases/download/{tag}/{name}"
        ),
    }
    asset.update(asset_overrides)
    if "browser_download_url" not in asset_overrides and asset.get("name") != name:
        asset["browser_download_url"] = (
            f"https://github.com/{GITHUB_REPOSITORY}/releases/download/{tag}/{asset['name']}"
        )
    return {
        "url": f"https://api.github.com/repos/{GITHUB_REPOSITORY}/releases/476021562",
        "id": 476021562,
        "tag_name": tag,
        "name": "mpv-winbuild",
        "published_at": "2026-12-10T00:00:00Z",
        "draft": False,
        "prerelease": False,
        "assets": [asset],
    }


def sibling_assets() -> list[dict]:
    names = [
        "mpv-x86_64-v3-20261210-git-afd386480c.7z",
        "mpv-dev-x86_64-20261210-git-afd386480c.7z",
        "mpv-aarch64-20261210-git-afd386480c.7z",
        "mpv-i686-20261210-git-afd386480c.7z",
        "ffmpeg-x86_64-20261210-git-afd386480c.7z",
        ASSET_NAME,
    ]
    assets = []
    for index, name in enumerate(names, start=1):
        assets.append({
            "id": index,
            "name": name,
            "state": "uploaded",
            "size": 32_000_000,
            "digest": "sha256:" + "ab" * 32,
            "content_type": "application/octet-stream",
            "browser_download_url": (
                f"https://github.com/{GITHUB_REPOSITORY}/releases/download/{RELEASE_TAG}/{name}"
            ),
        })
    return assets


def seven_zip_release(content: bytes = b"") -> dict:
    tag = "26.06"
    return {
        "id": 123,
        "url": "https://api.github.com/repos/ip7z/7zip/releases/123",
        "tag_name": tag,
        "assets": [{
            "id": 456, "name": "7zr.exe", "state": "uploaded",
            "content_type": "application/x-msdownload",
            "size": len(content) if content else 600064,
            "digest": "sha256:" + hashlib.sha256(content).hexdigest(),
            "browser_download_url": f"https://github.com/ip7z/7zip/releases/download/{tag}/7zr.exe",
        }],
    }


class FakeResponse:
    def __init__(self, body: bytes, status: int = 200, headers: dict[str, str] | None = None) -> None:
        self.body = io.BytesIO(body)
        self.status = status
        self.headers = headers or {}
        self.closed = False

    def read(self, size: int) -> bytes:
        return self.body.read(size)

    def getheader(self, name: str):
        return self.headers.get(name)

    def close(self) -> None:
        self.closed = True


class FakeUpstream:
    def __init__(self, body: bytes, *, status: int = 200, headers: dict[str, str] | None = None) -> None:
        self.response = FakeResponse(body, status, headers)
        self.closed = False

    def iter_chunks(self, *, cancel=None, chunk_size=64 * 1024):
        while True:
            if cancel and cancel.is_set():
                raise MediaError(408, "MEDIA_CANCELLED", "cancelled")
            chunk = self.response.read(min(chunk_size, 64 * 1024))
            if not chunk:
                return
            yield chunk

    def close(self) -> None:
        self.closed = True
        self.response.close()


class FakeConnector:
    def __init__(self, replies) -> None:
        self.replies = list(replies)
        self.calls: list[str] = []
        self.headers: list[dict | None] = []

    def open(self, url: str, **kwargs):
        self.calls.append(url)
        self.headers.append(kwargs.get("headers"))
        if not self.replies:
            raise AssertionError("unexpected connector call")
        value = self.replies.pop(0)
        if isinstance(value, Exception):
            raise value
        return value


class FakeProcess:
    def __init__(self) -> None:
        self.pid = 4242
        self.returncode = None
        self.command: list[str] | None = None
        self.terminated = False
        self.killed = False

    def poll(self):
        return self.returncode

    def wait(self, timeout=None):
        if self.returncode is None:
            raise subprocess.TimeoutExpired(self.command or "mpv", timeout or 0)
        return self.returncode

    def terminate(self) -> None:
        self.terminated = True
        if self.returncode is None:
            self.returncode = 1

    def kill(self) -> None:
        self.killed = True
        self.returncode = 9

    def exit(self, code: int = 0) -> None:
        self.returncode = code


class ScriptedIpc:
    def __init__(self, process_getter) -> None:
        self._process_getter = process_getter
        self._out: queue.Queue[bytes] = queue.Queue()
        self._lock = threading.Lock()
        self.commands: list[dict] = []
        self.writes: list[bytes] = []
        self.connected = False
        self.closed = False
        self.fail: set[str] = set()
        self.ignore: set[str] = set()
        self.pipe_name = ""

    def connect(self, *, timeout, aborted) -> None:
        if aborted():
            raise MpvPlayerError("mpv exited before the IPC pipe was ready.", code="MPV_EXITED")
        self.connected = True

    def write(self, data: bytes, timeout: float = 5) -> None:
        messages = []
        with self._lock:
            self.writes.append(data)
            for raw in data.splitlines():
                if not raw:
                    continue
                message = json.loads(raw.decode("utf-8"))
                self.commands.append(message)
                messages.append(message)
        lines: list[str] = []
        for message in messages:
            command = message.get("command") or []
            name = command[0] if command else ""
            if name == "quit":
                self._process_getter().exit(0)
                continue
            if name in self.ignore:
                continue
            if name in self.fail:
                lines.append(json.dumps({
                    "request_id": message["request_id"],
                    "error": "invalid parameter",
                }))
                continue
            lines.append(json.dumps({
                "request_id": message["request_id"],
                "error": "success",
                "data": None,
            }))
            if name == "set_property" and len(command) >= 3:
                lines.append(json.dumps({
                    "event": "property-change",
                    "name": command[1],
                    "data": command[2],
                }))
            elif name == "loadfile" and len(command) >= 2:
                lines.append(json.dumps({"event": "start-file"}))
                options = command[4] if len(command) > 4 and command[3] == -1 else {}
                lines.append(json.dumps({"event": "file-loaded"}))
                paused = options.get("pause") == "yes"
                lines.append(json.dumps({"event": "property-change", "name": "path", "data": command[1]}))
                lines.append(json.dumps({"event": "property-change", "name": "pause", "data": paused}))
                lines.append(json.dumps({"event": "property-change", "name": "time-pos", "data": 1.5}))
                lines.append(json.dumps({"event": "property-change", "name": "duration", "data": 12.5}))
                lines.append(json.dumps({"event": "property-change", "name": "track-list", "data": sample_tracks()}))
        if lines:
            self._out.put(("\n".join(lines) + "\n").encode("ascii"))

    def read(self, timeout: float):
        if self.closed:
            return b""
        try:
            return self._out.get(timeout=timeout)
        except queue.Empty:
            return None

    def interrupt(self) -> None:
        self._out.put(b"")

    def close(self) -> None:
        self.closed = True
        self._out.put(b"")

    def inject(self, blob: bytes) -> None:
        self._out.put(blob)


def sample_tracks() -> list[dict]:
    return [
        {"id": 1, "type": "video", "selected": True, "codec": "h264"},
        {
            "id": 1, "type": "audio", "title": "Main", "lang": "eng", "codec": "aac",
            "demux-channel-count": 2, "selected": True,
        },
        {
            "id": 2, "type": "audio", "title": "Commentary", "lang": "jpn", "codec": "ac3",
            "audio-channels": 6, "selected": False,
        },
        {
            "id": 1, "type": "sub", "title": "English", "lang": "eng", "codec": "subrip",
            "external": False, "selected": True,
        },
        {
            "id": 2, "type": "subtitle", "title": "Signs", "lang": "eng", "codec": "ass",
            "external": True, "selected": False,
        },
    ]


def wait_state(player: MpvPlayer, predicate, timeout: float = 2.0) -> dict:
    deadline = time.monotonic() + timeout
    last = None
    while time.monotonic() < deadline:
        last = player.state()
        if predicate(last):
            return last
        time.sleep(0.01)
    raise AssertionError(last)


def mark_managed(executable):
    digest = "sha256:" + "a" * 64
    (executable.parent / "manifest.json").write_text(json.dumps({
        "schema_version": 1, "repository": GITHUB_REPOSITORY,
        "asset_digest": digest, "verified_digest": digest,
    }), encoding="utf-8")


class TempRuntimeTest(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory()
        base = Path(self.temporary.name)
        self.base = base
        self.paths = get_runtime_paths(portable=base / "portable", state=base / "state")
        self.user_root = base / "user"
        self._patches = [
            mock.patch("worldmedia_mpv.legacy_state_root", return_value=self.user_root),
            mock.patch.dict(os.environ, {"WORLDMEDIA_MPV_PATH": ""}),
            mock.patch("worldmedia_mpv.shutil.which", return_value=None),
            mock.patch("worldmedia_mpv._registry_path_entries", return_value=[]),
            mock.patch("worldmedia_mpv._standard_windows_mpv_dirs", return_value=[]),
        ]
        for item in self._patches:
            item.start()

    def tearDown(self) -> None:
        for item in reversed(self._patches):
            item.stop()
        self.temporary.cleanup()

    def connector_for(self, content: bytes, *, digest: str | None = None, headers: dict | None = None):
        document = release_document(content)
        if digest is not None:
            document["assets"][0]["digest"] = digest
        metadata = json.dumps(document).encode("utf-8")
        download_headers = {"Content-Length": str(len(content))}
        if headers:
            download_headers.update(headers)
        return FakeConnector([
            FakeUpstream(metadata),
            FakeUpstream(content, headers=download_headers),
        ])


class AssetAndReleaseTests(unittest.TestCase):
    def test_7zr_selects_exact_asset_and_accepts_size_boundaries(self):
        for size in (SEVEN_ZIP_MIN_BYTES, SEVEN_ZIP_MAX_BYTES):
            release = seven_zip_release()
            asset = release["assets"][0]
            asset["size"] = size
            release["assets"].extend(dict(asset, name=name) for name in ("7ZR.exe", "7zr.exe.sig", "7z.exe"))
            parsed = parse_7zr_asset(release)
            self.assertEqual((parsed.name, parsed.size, parsed.digest), ("7zr.exe", size, asset["digest"]))
            self.assertEqual(parsed.download_url, asset["browser_download_url"])

    def test_7zr_rejects_untrusted_identity_names_sizes_and_digests(self):
        for key, value in (
            ("url", "https://api.github.com/repos/ip7z/7zip-fork/releases/123"),
            ("name", "7ZR.exe"), ("name", "bin/7zr.exe"), ("name", "7zr.exe.old"),
            ("size", SEVEN_ZIP_MIN_BYTES - 1), ("size", SEVEN_ZIP_MAX_BYTES + 1),
            ("digest", None), ("digest", "ab" * 32), ("digest", "sha256:" + "AB" * 32),
            ("digest", "SHA256:" + "ab" * 32), ("digest", "sha256:" + "ab" * 31),
            ("browser_download_url", "https://github.com/other/7zip/releases/download/26.06/7zr.exe"),
            ("browser_download_url", "https://github.com/ip7z/7zip/releases/download/26.05/7zr.exe"),
        ):
            with self.subTest(key=key, value=value):
                release = seven_zip_release()
                target = release if key == "url" else release["assets"][0]
                if value is None:
                    del target[key]
                else:
                    target[key] = value
                with self.assertRaises(MpvError) as error:
                    parse_7zr_asset(release)
                self.assertEqual(error.exception.code, "INVALID_RELEASE" if key == "url" else "INVALID_ASSET")
        release = seven_zip_release()
        release["assets"] *= 2
        with self.assertRaises(MpvError) as error:
            parse_7zr_asset(release)
        self.assertEqual(error.exception.code, "INVALID_ASSET")

    def test_asset_pattern_accepts_only_the_generic_x86_64_build(self) -> None:
        self.assertTrue(ASSET_NAME_RE.fullmatch(ASSET_NAME))
        self.assertEqual(GITHUB_REPOSITORY, "shinchiro/mpv-winbuild-cmake")
        self.assertEqual(
            GITHUB_RELEASE_API,
            "https://api.github.com/repos/shinchiro/mpv-winbuild-cmake/releases/latest",
        )
        self.assertEqual(ASSET_MIN_BYTES, 10 * 1024 * 1024)
        self.assertEqual(ASSET_MAX_BYTES, 150 * 1024 * 1024)
        self.assertEqual(DOWNLOAD_MAX_BYTES, 160 * 1024 * 1024)
        rejected = [
            "mpv-x86_64-v3-20261210-git-afd386480c.7z",
            "mpv-dev-x86_64-20261210-git-afd386480c.7z",
            "mpv-aarch64-20261210-git-afd386480c.7z",
            "mpv-i686-20261210-git-afd386480c.7z",
            "ffmpeg-x86_64-20261210-git-afd386480c.7z",
            "mpv-x86_64-20261210-git-AFD386480c.7z",
            "mpv-x86_64-2026121-git-afd386480c.7z",
            "mpv-x86_64-20261210-git-.7z",
            "mpv-x86_64-20261210-git-afd386480c.zip",
        ]
        for name in rejected:
            with self.subTest(name=name):
                self.assertIsNone(ASSET_NAME_RE.fullmatch(name))

    def test_release_parser_pins_repository_asset_digest_and_url(self) -> None:
        document = release_document()
        document["assets"] = sibling_assets()
        asset = parse_release_asset(document)
        self.assertEqual(asset.name, ASSET_NAME)
        self.assertEqual(asset.tag_name, RELEASE_TAG)
        self.assertEqual(asset.release_id, 476021562)
        self.assertTrue(asset.digest.startswith("sha256:"))
        self.assertIn("/shinchiro/mpv-winbuild-cmake/releases/download/20261210/", asset.download_url)

    def test_release_parser_rejects_unapproved_metadata(self) -> None:
        mutations = {
            "wrong repo": {"url": "https://api.github.com/repos/other/mpv/releases/1"},
            "draft": {"draft": True},
            "prerelease": {"prerelease": True},
            "bad tag": {"tag_name": "../latest"},
            "missing assets": {"assets": []},
            "not an object": None,
        }
        for label, change in mutations.items():
            with self.subTest(label=label):
                if change is None:
                    value = []
                else:
                    value = release_document()
                    value.update(change)
                with self.assertRaises(MpvError) as error:
                    parse_release_asset(value)
                self.assertIn(error.exception.code, {"INVALID_RELEASE", "INVALID_ASSET"})

        value = release_document()
        value["assets"].append(dict(value["assets"][0], id=100))
        with self.assertRaises(MpvError) as error:
            parse_release_asset(value)
        self.assertEqual(error.exception.code, "INVALID_ASSET")

        for label, overrides in {
            "missing digest": {"digest": None},
            "short digest": {"digest": "sha256:abcd"},
            "uppercase digest": {"digest": "sha256:" + "AB" * 32},
            "bad type": {"content_type": "application/zip"},
            "bad host": {"browser_download_url": "https://evil.example/mpv.7z"},
            "not uploaded": {"state": "starter"},
            "bool size": {"size": True},
            "too small": {"size": ASSET_MIN_BYTES - 1},
            "too large": {"size": ASSET_MAX_BYTES + 1},
        }.items():
            with self.subTest(label=label):
                with self.assertRaises(MpvError) as error:
                    parse_release_asset(release_document(**overrides))
                self.assertEqual(error.exception.code, "INVALID_ASSET")

        low = parse_release_asset(release_document(size=ASSET_MIN_BYTES))
        high = parse_release_asset(release_document(size=ASSET_MAX_BYTES))
        self.assertEqual(low.size, ASSET_MIN_BYTES)
        self.assertEqual(high.size, ASSET_MAX_BYTES)
        octet = parse_release_asset(release_document(content_type="application/octet-stream"))
        self.assertEqual(octet.name, ASSET_NAME)

    def test_release_query_retries_then_honors_cancel(self) -> None:
        content = b"{}"
        document = release_document(size=64, digest="sha256:" + "ab" * 32)
        # Size 64 is below the default floor, so the success path overrides it.
        document["assets"][0]["size"] = 64
        good = FakeUpstream(json.dumps(document).encode("utf-8"))
        connector = FakeConnector([
            MediaError(503, "RELEASE_HTTP_ERROR", "unavailable", True),
            good,
        ])
        started = time.monotonic()
        asset = query_release_asset(connector, minimum_size=1, maximum_size=1000, retries=2)
        self.assertGreaterEqual(time.monotonic() - started, 0.5)
        self.assertEqual(asset.name, ASSET_NAME)
        self.assertEqual(connector.calls[0], GITHUB_RELEASE_API)
        self.assertEqual(connector.headers[0]["User-Agent"], USER_AGENT)

        malformed = FakeConnector([FakeUpstream(b"not-json")])
        with self.assertRaises(MpvError) as error:
            query_release_asset(malformed, minimum_size=1, maximum_size=1000, retries=3)
        self.assertEqual(error.exception.code, "INVALID_RELEASE")
        self.assertEqual(len(malformed.calls), 1)

        cancel = threading.Event()

        def fire() -> None:
            time.sleep(0.05)
            cancel.set()

        threading.Thread(target=fire, daemon=True).start()
        blocked = FakeConnector([MediaError(503, "RELEASE_HTTP_ERROR", "down", True)])
        started = time.monotonic()
        with self.assertRaises(InstallCancelled):
            query_release_asset(blocked, minimum_size=1, maximum_size=1000, retries=3, cancel=cancel)
        self.assertLess(time.monotonic() - started, 2.0)

    def test_github_target_policy_matches_the_release_hosts(self) -> None:
        def target(host: str, scheme: str = "https") -> ResolvedTarget:
            return ResolvedTarget(
                url=f"{scheme}://{host}/",
                scheme=scheme,
                host=host,
                port=443,
                request_target="/",
                ip="1.1.1.1",
            )

        for host in (
            "api.github.com",
            "github.com",
            "release-assets.githubusercontent.com",
            "objects.githubusercontent.com",
        ):
            self.assertTrue(_github_target_allowed(target(host)))
        self.assertFalse(_github_target_allowed(target("evil.example")))
        self.assertFalse(_github_target_allowed(target("github.com", "http")))
        self.assertIsNotNone(github_connector())


class DownloadTests(unittest.TestCase):
    def asset(self, body: bytes, *, digest: str | None = None, size: int | None = None) -> ReleaseAsset:
        return ReleaseAsset(
            release_id=476021562,
            release_name="mpv-winbuild",
            tag_name=RELEASE_TAG,
            published_at="2026-12-10T00:00:00Z",
            asset_id=99,
            name=ASSET_NAME,
            size=len(body) if size is None else size,
            digest=digest or "sha256:" + hashlib.sha256(body).hexdigest(),
            download_url=(
                f"https://github.com/{GITHUB_REPOSITORY}/releases/download/{RELEASE_TAG}/{ASSET_NAME}"
            ),
        )

    def test_download_rejects_bad_digest_truncation_and_cancel(self) -> None:
        body = b"mpv-archive-bytes"
        with tempfile.TemporaryDirectory() as temporary:
            destination = Path(temporary) / "asset.7z"
            destination.write_bytes(b"stale")
            bad = self.asset(body, digest="sha256:" + "00" * 32)
            connector = FakeConnector([
                FakeUpstream(body, headers={"Content-Length": str(len(body))}),
            ])
            with self.assertRaises(MpvError) as error:
                download_asset(bad, destination, connector=connector, retries=1)
            self.assertEqual(error.exception.code, "BAD_ASSET_DIGEST")
            self.assertFalse(destination.exists())

            short = self.asset(body, size=len(body) + 10)
            truncated = FakeConnector([
                FakeUpstream(body, headers={"Content-Length": str(len(body) + 10)}),
            ])
            with self.assertRaises(MpvError) as error:
                download_asset(short, destination, connector=truncated, retries=1)
            self.assertEqual(error.exception.code, "ASSET_LENGTH_MISMATCH")
            self.assertFalse(destination.exists())

            mismatched = FakeConnector([
                FakeUpstream(body, headers={"Content-Length": "3"}),
            ])
            with self.assertRaises(MpvError) as error:
                download_asset(self.asset(body), destination, connector=mismatched, retries=3)
            self.assertEqual(error.exception.code, "ASSET_LENGTH_MISMATCH")
            self.assertEqual(len(mismatched.calls), 1)

            cancel = threading.Event()

            class CancelUpstream:
                def __init__(self) -> None:
                    self.response = FakeResponse(body, headers={"Content-Length": str(len(body))})
                    self.closed = False

                def iter_chunks(self, *, cancel=None, chunk_size=64 * 1024):
                    yield body[:4]
                    if cancel is not None:
                        cancel.set()
                    raise MediaError(408, "MEDIA_CANCELLED", "cancelled")

                def close(self) -> None:
                    self.closed = True

            destination.write_bytes(b"partial")
            with self.assertRaises(InstallCancelled):
                download_asset(
                    self.asset(body),
                    destination,
                    connector=FakeConnector([CancelUpstream()]),
                    cancel=cancel,
                    retries=1,
                )
            self.assertFalse(destination.exists())


class ArchiveSafetyTests(unittest.TestCase):
    def test_listing_accepts_a_regular_tree_and_rejects_unsafe_members(self) -> None:
        safe = "\n".join([
            listing_line("-rw-rw-r--", 10, "pkg/mpv.exe", "Jan 01  1980"),
            listing_line("-rw-rw-r--", 4, "pkg/doc/My File.txt"),
            listing_line("drw-r--r--", 0, "pkg/doc"),
        ])
        members = audit_tar_listing(safe)
        self.assertEqual(sum(1 for member in members if member.is_regular_file), 2)
        for localized_when in (
            "dic. 11 15:03",
            "11 dic 15:03",
            "11 dic.  2026",
            "d\u00e9c. 11 15:03",
            "11. Dez 15:03",
            "12\u6708 11 15:03",
            "12\uc6d4 11  2026",
            "2026-12-11 15:03",
            "2026-12-11 15:03:45",
            "12/11/2026 03:03 PM",
        ):
            with self.subTest(localized_when=localized_when):
                parsed = audit_tar_listing(listing_line("-rw-rw-r--", 10, "pkg/mpv.exe", localized_when))
                self.assertEqual(len(parsed), 1)
                self.assertEqual(parsed[0].name, "pkg/mpv.exe")
        audit_tar_listing(listing_line("-rw-rw-r--", MAX_ARCHIVE_EXPANDED_BYTES, "mpv.exe"))
        half = MAX_ARCHIVE_EXPANDED_BYTES // 2
        audit_tar_listing("\n".join([
            listing_line("-rw-rw-r--", half, "mpv.exe"),
            listing_line("-rw-rw-r--", half, "COM10.txt"),
        ]))
        counted = [listing_line("-rw-rw-r--", 1, f"f{index}.txt") for index in range(MAX_ARCHIVE_FILES - 1)]
        counted.append(listing_line("-rw-rw-r--", 1, "mpv.exe"))
        audit_tar_listing("\n".join(counted))

        rejected = {
            "traversal": listing_line("-rw-rw-r--", 1, "../escape.txt"),
            "nested traversal": listing_line("-rw-rw-r--", 1, "foo/../../mpv.exe"),
            "absolute": listing_line("-rw-rw-r--", 1, "/abs.txt"),
            "drive": listing_line("-rw-rw-r--", 1, "C:/abs.txt"),
            "backslash": listing_line("-rw-rw-r--", 1, "sub\\mpv.exe"),
            "symlink": listing_line("lrwxrwxrwx", 0, "link -> mpv.exe"),
            "arrow": listing_line("-rw-rw-r--", 1, "weird -> mpv.exe"),
            "hardlink": listing_line("hrw-r--r--", 0, "hard link to mpv.exe"),
            "device mode": listing_line("crw-rw-rw-", 0, "dev.txt"),
            "trailing space": listing_line("-rw-rw-r--", 1, "foo "),
            "reserved superscript": listing_line("-rw-rw-r--", 1, "COM\u00b9.log"),
            "trailing dot": listing_line("-rw-rw-r--", 1, "foo."),
            "ads": listing_line("-rw-rw-r--", 1, "file:stream"),
            "tilde": listing_line("-rw-rw-r--", 1, "~secret.txt"),
        }
        for label, member in rejected.items():
            with self.subTest(label=label):
                text = member + "\n" + listing_line("-rw-rw-r--", 1, "mpv.exe")
                if label in {"nested traversal", "drive"}:
                    text = member
                with self.assertRaises(MpvError) as error:
                    audit_tar_listing(text)
                self.assertEqual(error.exception.code, "UNSAFE_ARCHIVE")

        for device in ("NUL", "CON", "PRN", "AUX", "COM1", "COM9", "LPT1", "LPT9", "CONIN$", "CONOUT$"):
            with self.subTest(device=device):
                text = "\n".join([
                    listing_line("-rw-rw-r--", 1, "mpv.exe"),
                    listing_line("-rw-rw-r--", 1, f"sub/{device}.txt"),
                ])
                with self.assertRaises(MpvError) as error:
                    audit_tar_listing(text)
                self.assertEqual(error.exception.code, "UNSAFE_ARCHIVE")

        overflow = counted + [listing_line("-rw-rw-r--", 1, "overflow.txt")]
        with self.assertRaises(MpvError) as error:
            audit_tar_listing("\n".join(overflow))
        self.assertEqual(error.exception.code, "UNSAFE_ARCHIVE")

        huge = "\n".join([
            listing_line("-rw-rw-r--", MAX_ARCHIVE_EXPANDED_BYTES, "big.bin"),
            listing_line("-rw-rw-r--", 1, "mpv.exe"),
        ])
        with self.assertRaises(MpvError) as error:
            audit_tar_listing(huge)
        self.assertEqual(error.exception.code, "UNSAFE_ARCHIVE")

        with self.assertRaises(MpvError) as error:
            audit_tar_listing("total 1\n" + listing_line("-rw-rw-r--", 1, "mpv.exe"))
        self.assertEqual(error.exception.code, "INVALID_ARCHIVE")

        with self.assertRaises(MpvError) as error:
            audit_tar_listing(listing_line("-rw-rw-r--", 1, "readme.txt"))
        self.assertEqual(error.exception.code, "MISSING_TOOL")

        with self.assertRaises(MpvError) as error:
            audit_tar_listing("\n".join([
                listing_line("-rw-rw-r--", 1, "a/mpv.exe"),
                listing_line("-rw-rw-r--", 1, "b/mpv.exe"),
            ]))
        self.assertEqual(error.exception.code, "MISSING_TOOL")

        with self.assertRaises(MpvError) as error:
            audit_tar_listing("\n".join([
                listing_line("-rw-rw-r--", 1, "pkg/mpv.exe"),
                listing_line("-rw-rw-r--", 1, "pkg/MPV.EXE"),
            ]))
        self.assertEqual(error.exception.code, "UNSAFE_ARCHIVE")

    def test_real_tar_listing_is_audited_before_extract(self) -> None:
        tar = find_tar()
        self.assertTrue(tar.is_file())
        self.assertEqual(tar.name.lower(), "tar.exe")
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            safe_path = root / "good.zip"
            safe_path.write_bytes(make_package())
            members = inspect_archive(safe_path)
            executable = [member for member in members if member.name.endswith("mpv.exe")]
            self.assertEqual(len(executable), 1)
            self.assertTrue(executable[0].is_regular_file)
            self.assertEqual(executable[0].size, len(b"mpv-binary"))

            unsafe_path = root / "bad.zip"
            unsafe_path.write_bytes(make_package({
                "../escape.txt": b"bad",
                "mpv.exe": b"x",
                "sub/NUL.txt": b"x",
            }))
            with self.assertRaises(MpvError) as error:
                inspect_archive(unsafe_path)
            self.assertEqual(error.exception.code, "UNSAFE_ARCHIVE")

            link_path = root / "link.zip"
            output = io.BytesIO()
            with zipfile.ZipFile(output, "w") as package:
                info = zipfile.ZipInfo("link")
                info.create_system = 3
                info.external_attr = (0o120777 << 16)
                package.writestr(info, b"mpv.exe")
                package.writestr("mpv.exe", b"abc")
            link_path.write_bytes(output.getvalue())
            with self.assertRaises(MpvError) as error:
                inspect_archive(link_path)
            self.assertEqual(error.exception.code, "UNSAFE_ARCHIVE")

            text_path = root / "notes.txt"
            text_path.write_bytes(b"nope")
            with self.assertRaises(MpvError) as error:
                inspect_archive(text_path)
            self.assertEqual(error.exception.code, "INVALID_ARCHIVE")

    def test_real_7z_store_and_lzma_with_spaces(self):
        tool = Path(os.environ.get("ProgramFiles", "")) / "7-Zip" / "7z.exe"
        if not tool.is_file():
            self.skipTest("7-Zip is needed to create the two archive variants")
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            for name in ("mpv.exe", "My File.txt"):
                (root / name).write_bytes(b"fixture")
            for level in (0, 5):
                archive = root / f"build{level}.7z"
                subprocess.run([str(tool), "a", f"-mx={level}", "-mhc=off", str(archive),
                                "My File.txt", "mpv.exe"], cwd=root, check=True, capture_output=True)
                if level == 0:
                    self.assertEqual({m.name for m in inspect_archive(archive)}, {"mpv.exe", "My File.txt"})
                stage = root / f"stage{level}"
                _extract_with_7zip(tool, archive, stage, threading.Event())
                self.assertEqual((stage / "My File.txt").read_bytes(), b"fixture")
                self.assertEqual((stage / "mpv.exe").read_bytes(), b"fixture")

    def test_archive_tool_cancel_and_timeout(self) -> None:
        if shutil.which("ping") is None:
            self.skipTest("ping is not available")
        cancel = threading.Event()

        def fire() -> None:
            time.sleep(0.2)
            cancel.set()

        threading.Thread(target=fire, daemon=True).start()
        started = time.monotonic()
        with self.assertRaises(InstallCancelled):
            _run_captured(
                ["ping", "127.0.0.1", "-n", "30"],
                timeout=20,
                cancel=cancel,
                output_limit=1024 * 1024,
            )
        self.assertLess(time.monotonic() - started, 5)
        started = time.monotonic()
        with self.assertRaises(MpvError) as error:
            _run_captured(
                ["ping", "127.0.0.1", "-n", "30"],
                timeout=0.4,
                cancel=threading.Event(),
                output_limit=1024 * 1024,
            )
        self.assertEqual(error.exception.code, "ARCHIVE_TIMEOUT")
        self.assertLess(time.monotonic() - started, 5)


class SevenZipFallbackTests(TempRuntimeTest):
    def setUp(self):
        super().setUp()
        self.programs = self.base / "programs"
        self.enterContext(mock.patch.dict(os.environ, {
            key: str(self.programs) for key in ("ProgramFiles", "ProgramW6432", "ProgramFiles(x86)")
        }))
        self.tools = self.paths.state_root / "tools"
        self.helper = b"z" * SEVEN_ZIP_MIN_BYTES
        self.release = seven_zip_release(self.helper)
        self.connector = self.connector_for(b"archive")
        self.cancel = threading.Event()

    def install(self, tar_runner=None):
        def unsupported(command, **kwargs):
            self.assertEqual(command[1], "-tvf")
            return SimpleNamespace(returncode=1, stderr="tar.exe: LZMA codec is unsupported")

        return install_managed(self.paths, "portable", connector=self.connector, runner=capable_runner,
                               archive_runner=tar_runner or unsupported, minimum_asset_size=1,
                               cancel=self.cancel)

    def queue_helper(self):
        self.connector.replies.extend([FakeUpstream(json.dumps(self.release).encode()), FakeUpstream(self.helper)])

    def test_fallback_verifies_audits_streams_and_cleans_workspace(self):
        self.queue_helper()
        entries = {"mpv.exe": b"mpv", "doc/My File.txt": b"docs"}
        listing = "\r\n\r\n".join(
            f"Path = {name}\r\nSize = {len(data)}\r\nAttributes = A\r\nEncrypted = -"
            for name, data in entries.items()
        )
        def capture(command, **kwargs):
            tool = Path(command[0])
            self.assertEqual(tool.name, "7zr.exe")
            self.assertEqual(tool.parent, Path(command[command.index("--") + 1]).parent)
            self.assertEqual(tool.read_bytes(), self.helper)
            self.assertIs(kwargs["cancel"], self.cancel)
            if command[1] == "l":
                self.assertIn("-slt", command)
                return 0, listing, ""
            self.assertIn("-so", command)
            data = entries[command[-1]]
            self.assertEqual(kwargs["output_limit"], len(data))
            kwargs["stdout_file"].write(data)
            return 0, "", ""

        with mock.patch("worldmedia_mpv._run_captured", side_effect=capture) as calls:
            status, candidate, _ = self.install()
        self.assertEqual([call.args[0][1] for call in calls.call_args_list], ["l", "x", "x"])
        self.assertEqual(self.connector.calls, [
            GITHUB_RELEASE_API, release_document()["assets"][0]["browser_download_url"],
            "https://api.github.com/repos/ip7z/7zip/releases/latest", self.release["assets"][0]["browser_download_url"],
        ])
        self.assertEqual(status.state, "ready")
        self.assertEqual(candidate.mpv_path.read_bytes(), b"mpv")
        self.assertEqual((candidate.mpv_path.parent / "doc/My File.txt").read_bytes(), b"docs")
        self.assertEqual(list(self.tools.iterdir()), [candidate.mpv_path.parent])
        self.assertFalse(list(self.base.rglob("7zr.exe")))

    def test_bad_helper_hash_prevents_execution_and_removes_downloads(self):
        self.release["assets"][0]["digest"] = "sha256:" + "00" * 32
        self.queue_helper()
        with mock.patch("worldmedia_mpv._run_captured") as run, self.assertRaises(MpvError) as error:
            self.install()
        self.assertEqual(error.exception.code, "BAD_ASSET_DIGEST")
        run.assert_not_called()
        self.assertEqual(list(self.tools.iterdir()), [])

    def test_cancel_during_helper_metadata_or_binary_removes_downloads(self):
        class CancelAfterChunk(FakeUpstream):
            def iter_chunks(self, *, cancel):
                yield self.response.read(10)
                cancel.set()
                yield from super().iter_chunks(cancel=cancel)

        for metadata in (True, False):
            with self.subTest(metadata=metadata):
                self.cancel.clear()
                self.connector = self.connector_for(b"archive")
                if not metadata:
                    self.connector.replies.append(FakeUpstream(json.dumps(self.release).encode()))
                stream = CancelAfterChunk(b"partial download")
                self.connector.replies.append(stream)
                with mock.patch("worldmedia_mpv._run_captured") as run, self.assertRaises(InstallCancelled):
                    self.install()
                self.assertTrue(stream.closed)
                self.assertIn(SEVEN_ZIP_RELEASE_API, self.connector.calls)
                self.assertEqual(len(self.connector.calls), 3 if metadata else 4)
                run.assert_not_called()
                self.assertEqual(list(self.tools.iterdir()), [])

    def test_partial_tar_extraction_is_discarded_and_7zr_audit_precedes_writes(self):
        def tar(command, **kwargs):
            if command[1] == "-tvf":
                return SimpleNamespace(returncode=0, stdout=listing_line("-rw-r--r--", 3, "mpv.exe"))
            (Path(command[-1]) / "partial.txt").write_bytes(b"part")
            return SimpleNamespace(returncode=1, stderr="tar.exe: LZMA2 codec is unsupported")

        for unsafe in ("Path = ../escape", "Path = NUL.txt", "Path = file\nSymbolic Link = mpv.exe",
                       f"Path = huge\nSize = {MAX_ARCHIVE_EXPANDED_BYTES + 1}"):
            with self.subTest(unsafe=unsafe):
                self.connector = self.connector_for(b"archive")
                self.queue_helper()
                listing = "Path = mpv.exe\nSize = 3\nAttributes = A\nEncrypted = -\n\n" + unsafe
                if "Size = " not in unsafe:
                    listing += "\nSize = 1"
                listing += "\nAttributes = A\nEncrypted = -"
                with mock.patch("worldmedia_mpv._run_captured", return_value=(0, listing, "")) as run:
                    with self.assertRaises(MpvError) as error:
                        self.install(tar)
                self.assertEqual(error.exception.code, "UNSAFE_ARCHIVE")
                run.assert_called_once()
                self.assertEqual(run.call_args.args[0][1], "l")
                self.assertEqual(list(self.tools.iterdir()), [])

    def test_local_tools_take_precedence_over_downloading(self):
        for name in ("7z.exe", "7zr.exe"):
            with self.subTest(name=name):
                local = self.programs / "7-Zip" / name
                local.parent.mkdir(parents=True, exist_ok=True)
                local.touch()
                self.assertEqual(_find_local_7zip(), local)
                local.unlink()
                local = self.base / name
                local.touch()
                with mock.patch("worldmedia_mpv.shutil.which", side_effect=lambda n: str(local) if n == name else None):
                    self.connector = self.connector_for(b"archive")
                    with mock.patch("worldmedia_mpv._run_captured", return_value=(1, "", "")) as run:
                        with self.assertRaises(MpvError) as error:
                            self.install()
                    self.assertEqual(error.exception.code, "INVALID_ARCHIVE")
                    self.assertEqual(Path(run.call_args.args[0][0]), local)
                    self.assertEqual(len(self.connector.calls), 2)


class ManagedInstallTests(TempRuntimeTest):
    def test_staged_probe_retries_lock_then_uses_console_banner_for_exe(self) -> None:
        content = make_package({"pkg/mpv.exe": b"gui", "pkg/mpv.com": b"console"})
        runner = mock.Mock(side_effect=[
            PermissionError("scanner lock"),
            SimpleNamespace(returncode=0, stdout="", stderr=""),
            SimpleNamespace(returncode=0, stdout="", stderr="[cplayer] mpv v0.42.0-test\n"),
        ])
        status, candidate, manifest = install_managed(
            self.paths, "portable", connector=self.connector_for(content), runner=runner,
            minimum_asset_size=1, maximum_asset_size=len(content) + 1,
        )
        self.assertEqual([Path(call.args[0][0]).name for call in runner.call_args_list],
                         ["mpv.exe", "mpv.exe", "mpv.com"])
        self.assertEqual(status.state, "ready")
        self.assertEqual(status.version, "v0.42.0-test")
        self.assertEqual(manifest["version"], status.version)
        self.assertEqual(candidate.mpv_path.name, "mpv.exe")
        self.assertEqual(candidate.mpv_path.read_bytes(), b"gui")

    def test_install_verifies_digest_extracts_with_tar_and_activates(self) -> None:
        content = make_package()
        progress = []
        status, candidate, manifest = install_managed(
            self.paths,
            "portable",
            connector=self.connector_for(content),
            runner=capable_runner,
            progress=progress.append,
            minimum_asset_size=1,
            maximum_asset_size=len(content) + 1,
        )
        managed = self.paths.state_root / "tools" / "mpv"
        self.assertEqual(status.state, "ready")
        self.assertEqual(status.source, "portable")
        self.assertTrue(status.managed)
        self.assertEqual(candidate.mpv_path.resolve(), (managed / "mpv.exe").resolve())
        self.assertEqual((managed / "mpv.exe").read_bytes(), b"mpv-binary")
        self.assertEqual((managed / "doc" / "readme.txt").read_text(encoding="utf-8"), "docs")
        self.assertFalse((managed / "extra.txt").exists())
        self.assertFalse((managed / "pkg").exists())
        source = (managed / "SOURCE.txt").read_text(encoding="utf-8")
        self.assertIn("Provider: https://github.com/shinchiro/mpv-winbuild-cmake", source)
        self.assertIn("License information: https://github.com/mpv-player/mpv/blob/master/Copyright", source)
        self.assertEqual(manifest["verified_digest"], "sha256:" + hashlib.sha256(content).hexdigest())
        self.assertEqual(manifest["schema_version"], 1)
        self.assertEqual(manifest["repository"], GITHUB_REPOSITORY)
        self.assertEqual(manifest["version"], "v0.40.0-test")
        stored = json.loads((managed / "manifest.json").read_text(encoding="utf-8"))
        self.assertEqual(stored["verified_digest"], manifest["verified_digest"])
        self.assertFalse((self.paths.state_root / "tools" / "current.json").exists())
        self.assertFalse(list((self.paths.state_root / "tools").glob(".download-mpv-*")))
        self.assertFalse(list((self.paths.state_root / "tools").glob(".staging-mpv-*")))
        self.assertFalse(list((self.paths.state_root / "tools").glob(".previous-mpv-*")))
        self.assertEqual(progress[0], 0.01)
        self.assertEqual(progress[-1], 1.0)
        self.assertFalse(str(candidate.mpv_path.resolve()).casefold().startswith(
            str(self.paths.tools_root.resolve()).casefold()
        ))

    def test_bad_digest_never_reaches_the_archive_tool(self) -> None:
        content = make_package()
        calls = []

        def archive_runner(command, timeout, cancel):
            calls.append(command)
            raise AssertionError(command)

        with self.assertRaises(MpvError) as error:
            install_managed(
                self.paths,
                "portable",
                connector=self.connector_for(content, digest="sha256:" + "11" * 32),
                runner=capable_runner,
                archive_runner=archive_runner,
                minimum_asset_size=1,
                maximum_asset_size=len(content) + 1,
            )
        self.assertEqual(error.exception.code, "BAD_ASSET_DIGEST")
        self.assertEqual(calls, [])
        tools = self.paths.state_root / "tools"
        self.assertFalse((tools / "mpv").exists())
        self.assertFalse(list(tools.glob(".download-mpv-*")))

    def test_unsafe_archive_is_rejected_before_extract(self) -> None:
        content = make_package({
            "../escape.txt": b"bad",
            "mpv.exe": b"x",
            "sub/NUL.txt": b"x",
        })
        seen = []
        original = _invoke_tar

        def spy(command, **kwargs):
            seen.append(list(command))
            return original(command, **kwargs)

        with mock.patch("worldmedia_mpv._invoke_tar", spy):
            with self.assertRaises(MpvError) as error:
                install_managed(
                    self.paths,
                    "portable",
                    connector=self.connector_for(content),
                    runner=capable_runner,
                    minimum_asset_size=1,
                    maximum_asset_size=len(content) + 1,
                )
        self.assertEqual(error.exception.code, "UNSAFE_ARCHIVE")
        self.assertTrue(any(command[1] == "-tvf" for command in seen))
        self.assertFalse(any(command[1] == "-xf" for command in seen))
        tools = self.paths.state_root / "tools"
        self.assertFalse((tools / "escape.txt").exists())
        self.assertFalse((tools / "mpv" / "mpv.exe").exists())
        self.assertFalse((tools / "sub" / "NUL.txt").exists())
        self.assertFalse(list(tools.glob(".staging-mpv-*")))

    def test_failed_probe_preserves_the_existing_install(self) -> None:
        managed = self.paths.state_root / "tools" / "mpv"
        managed.mkdir(parents=True)
        (managed / "mpv.exe").write_bytes(b"old-mpv")
        (managed / "marker.txt").write_text("keep", encoding="utf-8")
        content = make_package()

        def incapable(command, **_kwargs):
            return SimpleNamespace(returncode=1, stdout="mpv v1", stderr=f"{managed} token=private")

        with self.assertRaises(MpvError) as error:
            install_managed(
                self.paths,
                "portable",
                connector=self.connector_for(content),
                runner=incapable,
                minimum_asset_size=1,
                maximum_asset_size=len(content) + 1,
            )
        self.assertEqual(error.exception.code, "PROBE_FAILED")
        self.assertEqual(str(error.exception), "mpv version probe returned an error (exit 1).")
        self.assertEqual((managed / "mpv.exe").read_bytes(), b"old-mpv")
        self.assertEqual((managed / "marker.txt").read_text(encoding="utf-8"), "keep")
        tools = managed.parent
        self.assertFalse(list(tools.glob(".staging-mpv-*")))
        self.assertFalse(list(tools.glob(".download-mpv-*")))

    def test_read_only_portable_can_still_install_for_the_user(self) -> None:
        content = make_package()
        real_probe = __import__("worldmedia_mpv").probe_writable
        portable_tools = (self.paths.state_root / "tools").resolve()

        def destination_probe(path):
            if Path(path).resolve() == portable_tools:
                return False, "Selected managed mpv destination is not writable."
            return real_probe(path)

        connector = self.connector_for(content)
        with mock.patch("worldmedia_mpv.probe_writable", side_effect=destination_probe):
            with self.assertRaises(MpvError) as blocked:
                install_managed(
                    self.paths,
                    "portable",
                    connector=connector,
                    runner=capable_runner,
                    minimum_asset_size=1,
                    maximum_asset_size=len(content) + 1,
                )
            self.assertEqual(blocked.exception.code, "DESTINATION_NOT_WRITABLE")
            self.assertEqual(connector.calls, [])
            status, candidate, _manifest = install_managed(
                self.paths,
                "user",
                connector=self.connector_for(content),
                runner=capable_runner,
                minimum_asset_size=1,
                maximum_asset_size=len(content) + 1,
            )
        self.assertEqual(status.source, "user")
        self.assertEqual(
            candidate.mpv_path.resolve(),
            (self.user_root / "tools" / "mpv" / "mpv.exe").resolve(),
        )
        self.assertFalse((self.paths.state_root / "tools" / "mpv" / "mpv.exe").exists())

    def test_remove_is_limited_to_the_managed_directory(self) -> None:
        portable = self.paths.state_root / "tools" / "mpv" / "mpv.exe"
        user = self.user_root / "tools" / "mpv" / "mpv.exe"
        outside = self.base / "outside" / "mpv.exe"
        for path in (portable, user, outside):
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b"keep")
        with self.assertRaises(MpvError) as rejected:
            remove_managed(self.paths, "portable")
        self.assertEqual(rejected.exception.code, "NOT_MANAGED")
        self.assertTrue(portable.is_file())
        mark_managed(portable)
        remove_managed(self.paths, "portable")
        self.assertFalse(portable.exists())
        self.assertTrue(user.is_file())
        self.assertTrue(outside.is_file())
        with self.assertRaises(MpvError) as error:
            remove_managed(self.paths, "..")
        self.assertEqual(error.exception.code, "INVALID_DESTINATION")
        tools = self.paths.state_root / "tools"
        notes = tools / "notes"
        notes.mkdir(parents=True)
        (notes / "a.txt").write_text("x", encoding="utf-8")
        with self.assertRaises(MpvError) as error:
            _safe_remove_tree(notes, tools)
        self.assertEqual(error.exception.code, "UNSAFE_PATH")
        self.assertTrue((notes / "a.txt").is_file())
        with self.assertRaises(MpvError) as error:
            _safe_remove_tree(tools, tools)
        self.assertEqual(error.exception.code, "UNSAFE_PATH")

        real = self.base / "real-mpv"
        real.mkdir()
        (real / "secret.txt").write_text("keep", encoding="utf-8")
        link = self.paths.state_root / "tools" / "mpv"
        if link.exists():
            shutil.rmtree(link)
        completed = subprocess.run(
            ["cmd", "/c", "mklink", "/J", str(link), str(real)],
            capture_output=True,
            text=True,
        )
        self.assertEqual(completed.returncode, 0, completed.stderr)
        with self.assertRaises(MpvError) as error:
            remove_managed(self.paths, "portable")
        self.assertEqual(error.exception.code, "UNSAFE_PATH")
        self.assertTrue((real / "secret.txt").is_file())

    def test_cancel_between_activation_renames_restores_previous_install(self):
        root = self.paths.state_root / "tools"
        old = root / "mpv"
        old.mkdir(parents=True)
        exe = old / "mpv.exe"
        exe.write_bytes(b"previous")
        mark_managed(exe)
        new = root / ".staging-mpv-test"
        new.mkdir()
        cancel = threading.Event()
        replace = os.replace

        def interrupt(source, destination):
            replace(source, destination)
            if source == old:
                cancel.set()

        with mock.patch("worldmedia_mpv.os.replace", side_effect=interrupt):
            with self.assertRaises(InstallCancelled):
                _activate_payload(new, old, root, cancel=cancel)
        self.assertEqual(exe.read_bytes(), b"previous")
        self.assertFalse(list(root.glob(".previous-mpv-*")))

    def test_cancel_before_start_leaves_no_managed_copy(self) -> None:
        content = make_package()
        cancel = threading.Event()
        cancel.set()
        with self.assertRaises(InstallCancelled):
            install_managed(
                self.paths,
                "portable",
                connector=self.connector_for(content),
                runner=capable_runner,
                cancel=cancel,
                minimum_asset_size=1,
                maximum_asset_size=len(content) + 1,
            )
        self.assertFalse((self.paths.state_root / "tools" / "mpv").exists())


class DiscoveryTests(TempRuntimeTest):
    def write_exe(self, path: Path) -> Path:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(b"exe")
        return path

    def test_version_banner_handles_verbose_warnings_bom_and_stderr(self) -> None:
        verbose = ("[cplayer] Command line options: '--version'\r\n"
                   "[cplayer] mpv v0.42.0-269-gafd386480 Copyright\n")
        for stdout, stderr, expected in (
            ("mpv v0.42.0-269-gafd386480 Copyright mpv", "", "v0.42.0-269-gafd386480"),
            (verbose, "", "v0.42.0-269-gafd386480"),
            ("\ufeff\r\n  DLL warning\n \t\ufeff  mpv 0.39.0 Copyright\n", "", "0.39.0"),
            ("\n  [cplayer]\tmpv unknown  \n", "", "unknown"),
            ("mpv git-2026-12-10-abcdef\r\n", "", "git-2026-12-10-abcdef"),
            ("driver warning", verbose, "v0.42.0-269-gafd386480"),
            ("", "\ufeffmpv v1.0+build", "v1.0+build"),
            ("mpv (custom) token=private", "mpv v2", "v2"),
            ("mpv v1", "mpv v2", "v1"),
        ):
            with self.subTest(stdout=stdout, stderr=stderr):
                self.assertEqual(_version_from_output(stdout, stderr), expected)
        for invalid in (
            "ffmpeg version 7.1", "Error: mpv not found", "something mpv 1.0", "mpv.exe v1",
            "[cplayer] not mpv v1", "mpv not found", "mpv", "mpv   ", "[tag] mpv\t",
            "[tag]mpv v1", "[[tag] mpv v1", "[Error: not mpv] mpv v1", "\x1bmpv v1",
            "warning\x0bmpv v1", "mpv (custom) C:\\private token=private", "mpv v1<script>",
            "mpv v1\0trailing", "mpv 1fake", "mpv v1" + "a" * 129,
        ):
            with self.subTest(invalid=invalid):
                self.assertIsNone(_version_from_output(invalid, invalid))

    def test_version_banner_rejects_oversized_and_malformed_output(self) -> None:
        huge = "[" * 2_000_000 + "] mpv v1"
        self.assertIsNone(_version_from_output(huge, huge))
        self.assertEqual(_version_from_output(huge, "mpv v2"), "v2")
        for line in (" " * (PROBE_OUTPUT_LIMIT - 1) + "x", "[" * PROBE_OUTPUT_LIMIT):
            self.assertIsNone(_version_from_output(line))

    def test_probe_environment_filters_keys_case_insensitively(self) -> None:
        essential = {"SystemRoot": "root", "Path": "bin", "TEMP": "temp", "WINDIR": "windows"}
        ambient = {**essential, "mpv_verbose": "1", "mPv_LeAk_RePoRt": "1", "Mpv_Home": "private"}
        with mock.patch("worldmedia_mpv.os.environ", ambient):
            self.assertEqual(_probe_env(), essential)
        self.assertIn("Mpv_Home", ambient)

    def test_probe_ignores_user_config_and_environment_and_does_not_use_a_shell(self) -> None:
        executable = self.write_exe(self.base / "bin" / "mpv.exe")
        self.write_exe(executable.with_suffix(".com"))
        runner = mock.Mock(wraps=capable_runner)
        overrides = {"MPV_VERBOSE": "1", "MPV_LEAK_REPORT": "1", "MPV_HOME": str(self.base)}
        with mock.patch.dict(os.environ, overrides):
            probe = probe_mpv(executable, runner)
            for name, value in overrides.items():
                self.assertEqual(os.environ[name], value)
                self.assertNotIn(name, runner.call_args.kwargs["env"])
            for name in ("SYSTEMROOT", "PATH", "TEMP", "WINDIR"):
                if name in os.environ:
                    self.assertEqual(runner.call_args.kwargs["env"][name], os.environ[name])
        self.assertTrue(probe.ready)
        self.assertEqual(probe.version, "v0.40.0-test")
        runner.assert_called_once()
        self.assertEqual(runner.call_args.args[0], [str(executable), "--no-config", "--version"])
        kwargs = runner.call_args.kwargs
        self.assertEqual(kwargs["timeout"], 15)
        self.assertIs(kwargs["stdin"], subprocess.DEVNULL)
        self.assertFalse(kwargs["shell"])
        self.assertEqual(kwargs["creationflags"], subprocess.CREATE_NO_WINDOW)

    def test_default_probe_captures_both_streams_with_a_byte_limit(self) -> None:
        executable = self.write_exe(self.base / "mpv.exe")
        popen = subprocess.Popen
        for script, expected, reason in (
            ("import sys; print('driver warning'); print('mpv v1', file=sys.stderr)", "v1", None),
            (f"print('mpv v1'); print('x' * {PROBE_OUTPUT_LIMIT})", None, "mpv version output is too large."),
            (f"import sys; print('x' * {PROBE_OUTPUT_LIMIT}, file=sys.stderr)", None,
             "mpv version output is too large."),
        ):
            with self.subTest(script=script), mock.patch("worldmedia_mpv.subprocess.Popen") as launch:
                launch.side_effect = lambda _command, **kwargs: popen([sys.executable, "-I", "-c", script], **kwargs)
                probe = probe_mpv(executable)
                self.assertEqual((probe.version, probe.reason), (expected, reason))
                launch.assert_called_once()

    def test_default_probe_timeout_stops_the_child_without_console_fallback(self) -> None:
        executable = self.write_exe(self.base / "mpv.exe")
        self.write_exe(executable.with_suffix(".com"))
        popen = subprocess.Popen
        processes = []

        def slow_process(_command, **kwargs):
            process = popen([sys.executable, "-I", "-c", "import time; time.sleep(60)"], **kwargs)
            processes.append(process)
            return process

        with mock.patch("worldmedia_mpv.PROBE_TIMEOUT", 0.2), mock.patch(
            "worldmedia_mpv.subprocess.Popen", side_effect=slow_process,
        ) as launch:
            probe = probe_mpv(executable, managed=True, staged=True)
            launch.assert_called_once()
        self.assertEqual(probe.reason, "mpv version probe could not run.")
        self.assertIsNotNone(processes[0].poll())

    def test_probe_console_fallback_uses_identical_options_and_requires_success(self) -> None:
        executable = self.write_exe(self.base / "mpv.EXE")
        console = self.write_exe(executable.with_suffix(".com"))
        for output, code, banner, expected in (
            ("", 0, "[cplayer] mpv v1", "v1"),
            ("warning", 0, "mpv v2", "v2"),
            ("", 1, "mpv v3", None),
            ("", 0, "ffmpeg version 7", None),
        ):
            with self.subTest(output=output, code=code, banner=banner):
                runner = mock.Mock(side_effect=[
                    SimpleNamespace(returncode=0, stdout=output, stderr=""),
                    SimpleNamespace(returncode=code, stdout=banner, stderr=""),
                ])
                probe = probe_mpv(executable, runner, managed=True)
                self.assertEqual(probe.version, expected)
                self.assertEqual(probe.ready, expected is not None)
                first, second = runner.call_args_list
                self.assertEqual(first.args[0], [str(executable), "--no-config", "--version"])
                self.assertEqual(second.args[0], [str(console), "--no-config", "--version"])
                self.assertEqual(first.kwargs, second.kwargs)

    def test_probe_never_uses_linked_console_or_bypasses_managed_exe_checks(self) -> None:
        executable = self.base / "mpv.exe"
        console = self.write_exe(executable.with_suffix(".com"))
        runner = mock.Mock(return_value=SimpleNamespace(returncode=0, stdout="", stderr=""))
        self.assertFalse(probe_mpv(executable, runner, managed=True).ready)
        executable.mkdir()
        self.assertFalse(probe_mpv(executable, runner, managed=True).ready)
        executable.rmdir()
        self.write_exe(executable)
        with mock.patch("worldmedia_mpv._is_reparse", side_effect=lambda path: path == executable):
            self.assertFalse(probe_mpv(executable, runner, managed=True).ready)
        runner.assert_not_called()
        for managed in (False, True):
            runner.reset_mock()
            with mock.patch("worldmedia_mpv._is_reparse", side_effect=lambda path: path == console):
                self.assertFalse(probe_mpv(executable, runner, managed=managed).ready)
            runner.assert_called_once()

    def test_probe_stops_after_primary_failure_even_with_console_sibling(self) -> None:
        executable = self.write_exe(self.base / "mpv.exe")
        self.write_exe(executable.with_suffix(".com"))
        for code in (1, 0xC0000135):
            for output in ("", "mpv v1"):
                with self.subTest(code=code, output=output):
                    runner = mock.Mock(return_value=SimpleNamespace(returncode=code, stdout=output, stderr=""))
                    probe = probe_mpv(executable, runner)
                    self.assertEqual(probe.reason, f"mpv version probe returned an error (exit {code}).")
                    runner.assert_called_once()

    def test_probe_does_not_use_a_console_for_an_exe_alias_or_directory(self) -> None:
        alias = self.write_exe(self.base / "alias.exe")
        self.write_exe(alias.with_suffix(".com"))
        executable = self.write_exe(self.base / "mpv.exe")
        executable.with_suffix(".com").mkdir()
        for path in (alias, executable):
            with self.subTest(path=path):
                runner = mock.Mock(return_value=SimpleNamespace(returncode=0, stdout="", stderr=""))
                self.assertFalse(probe_mpv(path, runner).ready)
                runner.assert_called_once()

    def test_probe_retries_only_transient_staging_locks_and_stops_after_three_attempts(self) -> None:
        executable = self.write_exe(self.base / "mpv.exe")
        denied, busy, other = OSError(), OSError(), PermissionError()
        denied.winerror, busy.winerror = 5, 32
        other.winerror = 1314
        for error, staged, attempts in (
            (denied, True, 3), (busy, True, 3), (PermissionError(), True, 3),
            (PermissionError(), False, 1), (FileNotFoundError(), True, 1), (other, True, 1),
            (subprocess.TimeoutExpired(str(executable), 15), True, 1),
        ):
            with self.subTest(error=error, staged=staged), mock.patch("worldmedia_mpv.time.sleep") as sleep:
                runner = mock.Mock(side_effect=error)
                probe = probe_mpv(executable, runner, managed=True, staged=staged)
                self.assertEqual(probe.reason, "mpv version probe could not run.")
                self.assertEqual(runner.call_count, attempts)
                self.assertEqual(sleep.call_args_list, [mock.call(0.2)] * (attempts - 1))

    def test_probe_diagnostics_never_echo_paths_or_output(self) -> None:
        executable = self.write_exe(self.base / "mpv.exe")
        private = f"{executable} token=private"
        for code, stdout, stderr, reason in (
            (0, "", "", "mpv version probe returned empty output."),
            (0, "ffmpeg version 7", private, "mpv version output is invalid."),
            (0, "", private, "mpv version output is invalid."),
            (7, "mpv v1", private, "mpv version probe returned an error (exit 7)."),
            (private, "", "", "mpv version probe returned an error."),
        ):
            with self.subTest(reason=reason):
                runner = mock.Mock(return_value=SimpleNamespace(returncode=code, stdout=stdout, stderr=stderr))
                probe = probe_mpv(executable, runner, managed=True, staged=True)
                self.assertFalse(probe.ready)
                self.assertEqual(probe.reason, reason)
                runner.assert_called_once()

    def test_path_prefers_exe_over_console_only_for_safe_sibling(self) -> None:
        console = self.write_exe(self.base / "bin" / "mpv.COM")
        with mock.patch("worldmedia_mpv.shutil.which", return_value=str(console)):
            self.assertEqual(discovery_candidates(self.paths)[0].mpv_path, console)
            console.with_suffix(".exe").mkdir()
            self.assertEqual(discovery_candidates(self.paths)[0].mpv_path, console)
            console.with_suffix(".exe").rmdir()
            executable = self.write_exe(console.with_suffix(".exe"))
            status, candidate = discover_mpv(self.paths, runner=capable_runner)
            self.assertEqual(candidate.source, "PATH")
            self.assertEqual(candidate.mpv_path, executable)
            self.assertEqual(status.mpv_path, str(executable.resolve()))
            with mock.patch("worldmedia_mpv._is_reparse", side_effect=lambda path: path == executable):
                self.assertEqual(discovery_candidates(self.paths)[0].mpv_path, console)

    def test_siblings_must_resolve_to_the_same_directory(self) -> None:
        executable = self.write_exe(self.base / "bin" / "mpv.exe")
        console = self.write_exe(executable.with_suffix(".com"))
        resolve = Path.resolve

        def resolve_elsewhere(path, **kwargs):
            if path == console:
                return self.base / "other" / console.name
            return resolve(path, **kwargs)

        with mock.patch.object(Path, "resolve", resolve_elsewhere):
            runner = mock.Mock(return_value=SimpleNamespace(returncode=0, stdout="", stderr=""))
            self.assertFalse(probe_mpv(executable, runner).ready)
            runner.assert_called_once()
            with mock.patch("worldmedia_mpv.shutil.which", return_value=str(console)):
                self.assertEqual(discovery_candidates(self.paths)[0].mpv_path, console)

    def test_override_accepts_a_direct_console_path(self) -> None:
        executable = self.write_exe(self.base / "mpv.exe")
        console = self.write_exe(executable.with_suffix(".com"))
        runner = mock.Mock(wraps=capable_runner)
        with mock.patch.dict(os.environ, {"WORLDMEDIA_MPV_PATH": str(console)}):
            status, candidate = discover_mpv(self.paths, runner=runner)
        self.assertEqual((status.state, status.source, status.mpv_path), ("ready", "override", str(console.resolve())))
        self.assertEqual(candidate.mpv_path, console)
        self.assertEqual(runner.call_args.args[0][0], str(console))
        runner.assert_called_once()
        runner.reset_mock()
        with mock.patch("worldmedia_mpv._is_reparse", return_value=True):
            self.assertFalse(probe_mpv(console, runner).ready)
        runner.assert_not_called()

    def test_symlinked_system_mpv_falls_back_to_resolved_console_sibling(self) -> None:
        real_dir = self.base / "winget-pkg"
        real_exe = self.write_exe(real_dir / "mpv.exe")
        real_com = self.write_exe(real_dir / "mpv.com")
        link_exe = self.write_exe(self.base / "links" / "mpv.exe")
        calls = []

        def runner(command, **kwargs):
            calls.append(Path(command[0]))
            if Path(command[0]).suffix.casefold() == ".exe":
                return SimpleNamespace(returncode=0, stdout="", stderr="")
            return capable_runner(command, **kwargs)

        orig_resolve = Path.resolve

        def fake_resolve(path, strict=False):
            if path == link_exe:
                return real_exe
            return orig_resolve(path, strict=strict)

        with mock.patch("worldmedia_mpv._is_reparse", side_effect=lambda p: p == link_exe), \
                mock.patch.object(Path, "resolve", fake_resolve):
            probe = probe_mpv(link_exe, runner, managed=False)
            self.assertTrue(probe.ready)
            self.assertEqual(probe.version, "v0.40.0-test")
            self.assertEqual(calls, [link_exe, real_com])
            self.assertFalse(probe_mpv(link_exe, runner, managed=True).ready)

    def test_system_mpv_candidates_finds_registry_path_and_standard_windows_dirs(self) -> None:
        from worldmedia_mpv import _system_mpv_candidates
        reg_dir = self.base / "ps-mpv"
        reg_exe = self.write_exe(reg_dir / "mpv.exe")
        winget_dir = self.base / "winget-links"
        winget_exe = self.write_exe(winget_dir / "mpv.exe")
        with mock.patch("worldmedia_mpv._registry_path_entries", return_value=[str(reg_dir)]), \
                mock.patch("worldmedia_mpv._standard_windows_mpv_dirs", return_value=[winget_dir]):
            found = _system_mpv_candidates()
        self.assertEqual([c.mpv_path for c in found], [reg_exe, winget_exe])
        self.assertTrue(all(c.source == "PATH" and not c.managed for c in found))

    def test_discovery_order_and_fallthrough(self) -> None:
        override = self.write_exe(self.base / "override" / "mpv.exe")
        portable = self.write_exe(self.paths.state_root / "tools" / "mpv" / "mpv.exe")
        user = self.write_exe(self.user_root / "tools" / "mpv" / "mpv.exe")
        system = self.write_exe(self.base / "system" / "mpv.exe")

        def runner_for(rejected: set[Path]):
            calls = []

            def runner(command, **kwargs):
                calls.append(Path(command[0]).resolve())
                if Path(command[0]).resolve() in rejected:
                    return SimpleNamespace(returncode=1, stdout="", stderr="")
                return capable_runner(command, **kwargs)

            return runner, calls

        with mock.patch.dict(os.environ, {"WORLDMEDIA_MPV_PATH": str(override)}):
            with mock.patch("worldmedia_mpv.shutil.which", return_value=str(system)):
                runner, calls = runner_for(set())
                status, candidate = discover_mpv(self.paths, runner=runner)
                self.assertEqual(status.source, "override")
                self.assertEqual(candidate.mpv_path.resolve(), override.resolve())
                self.assertEqual(calls, [override.resolve()])

                runner, calls = runner_for({override.resolve(), portable.resolve(), user.resolve()})
                status, candidate = discover_mpv(self.paths, runner=runner)
                self.assertEqual(status.source, "PATH")
                self.assertFalse(status.managed)
                self.assertEqual(calls, [override.resolve(), portable.resolve(), user.resolve(), system.resolve()])

        with mock.patch.dict(os.environ, {"WORLDMEDIA_MPV_PATH": str(self.base / "missing.exe")}):
            runner, calls = runner_for(set())
            status, _candidate = discover_mpv(self.paths, runner=runner)
            self.assertEqual(status.source, "portable")
            self.assertEqual(calls, [portable.resolve()])

        with mock.patch.dict(os.environ, {"WORLDMEDIA_MPV_PATH": "C:\\mpv.exe\n"}):
            status, _candidate = discover_mpv(self.paths, runner=capable_runner)
        self.assertEqual(status.source, "portable")

        folder = self.base / "folder"
        self.write_exe(folder / "mpv.exe")
        with mock.patch.dict(os.environ, {"WORLDMEDIA_MPV_PATH": str(folder)}):
            status, candidate = discover_mpv(self.paths, runner=capable_runner)
        self.assertEqual(candidate.mpv_path.resolve(), (folder / "mpv.exe").resolve())

        user.unlink()
        with mock.patch("worldmedia_mpv.shutil.which", return_value=str(portable)):
            os.environ["WORLDMEDIA_MPV_PATH"] = ""
            found = discovery_candidates(self.paths)
        self.assertEqual([item.source for item in found], ["portable"])

        missing = discover_mpv(self.paths, runner=lambda command, **kwargs: SimpleNamespace(
            returncode=1, stdout="", stderr="",
        ))
        self.assertEqual(missing[0].state, "missing")
        self.assertIn("No usable mpv", missing[0].actionable_reason or "")


class ManagerTests(TempRuntimeTest):
    def test_ready_guard_and_failed_replacements_keep_executable(self):
        manager = MpvManager(self.paths, runner=capable_runner)
        self.assertEqual(manager.status()["state"], "missing")
        exe = self.paths.state_root / "tools" / "mpv" / "mpv.exe"
        exe.parent.mkdir(parents=True, exist_ok=True)
        exe.write_bytes(b"existing")
        mark_managed(exe)
        with mock.patch("worldmedia_mpv.install_managed") as install:
            ready = manager.start_install("user")
            self.assertEqual((ready["state"], ready["source"]), ("ready", "portable"))
            self.assertEqual(manager.start_install(if_missing=True), ready)
            self.assertIsNone(manager._thread)
            install.assert_not_called()

        def download(*args, cancel, **kwargs):
            cancel.wait(2)
            raise InstallCancelled("Cancelled")

        with mock.patch("worldmedia_mpv.install_managed", download):
            manager.start_install(force=True)
            pending = manager.start_install(if_missing=True)
            self.assertEqual(pending["state"], "ready")
            self.assertTrue(pending["installing"])
            self.assertEqual(manager.mpv_executable(), exe.resolve())
            manager.cancel_install()
            self.assertEqual(manager.wait(2), ready)
            self.assertEqual(manager.mpv_executable(), exe.resolve())
        for error in (MpvError("Offline"), RuntimeError("Unexpected")):
            with self.subTest(error=error), mock.patch("worldmedia_mpv.install_managed", side_effect=error):
                manager.start_install(force=True)
                self.assertEqual(manager.wait(2), ready)
                self.assertEqual(manager.mpv_executable(), exe.resolve())

    def test_status_shape_cancel_and_uninstall_never_touch_path_or_user_copies(self) -> None:
        manager = MpvManager(self.paths, connector=FakeConnector([]), runner=capable_runner)
        status = manager.status()
        self.assertEqual(set(status), {
            "state", "source", "mpv_path", "version", "progress", "error", "managed", "actionable_reason",
        })
        json.dumps(status)
        self.assertEqual(status["state"], "missing")
        self.assertIsNone(manager.mpv_executable())
        with self.assertRaises(MpvError) as error:
            manager.cancel_install()
        self.assertEqual(error.exception.code, "NO_ACTIVE_INSTALL")
        with self.assertRaises(MpvError) as error:
            manager.start_install("elsewhere")
        self.assertEqual(error.exception.code, "INVALID_DESTINATION")

        invalid = FakeConnector([FakeUpstream(b'{"not":"a release"}')])
        manager = MpvManager(self.paths, connector=invalid, runner=capable_runner)
        started = manager.start_install("portable")
        self.assertEqual(started["state"], "installing")
        finished = manager.wait(2)
        self.assertEqual(finished["state"], "error")
        self.assertEqual(finished["error"]["code"], "INVALID_RELEASE")
        self.assertEqual(manager.status()["state"], "error")
        self.assertEqual(manager.status()["error"]["code"], "INVALID_RELEASE")
        self.assertTrue(manager.shutdown(timeout=1))

        portable = self.paths.state_root / "tools" / "mpv" / "mpv.exe"
        user = self.user_root / "tools" / "mpv" / "mpv.exe"
        outside = self.base / "outside" / "mpv.exe"
        for path in (portable, user, outside):
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b"keep")
        manager = MpvManager(self.paths, runner=capable_runner)
        mark_managed(portable)
        mark_managed(user)
        removed = manager.uninstall()
        self.assertFalse(portable.exists())
        self.assertTrue(user.is_file())
        self.assertTrue(outside.is_file())
        self.assertNotEqual(removed["source"], "portable")
        manager.uninstall("user")
        self.assertTrue(outside.is_file())
        self.assertFalse(user.exists())

        with mock.patch("worldmedia_mpv.shutil.which", return_value=str(outside)):
            manager = MpvManager(self.paths, runner=capable_runner)
            found = manager.status(refresh=True)
            self.assertEqual(found["source"], "PATH")
            self.assertFalse(found["managed"])
            self.assertEqual(manager.mpv_executable(), outside.resolve())
            with self.assertRaises(MpvError) as error:
                manager.uninstall()
            self.assertEqual(error.exception.code, "NOT_MANAGED")
        self.assertTrue(outside.is_file())

    def test_cancel_install_and_shutdown_reap_the_worker(self) -> None:
        content = make_package()
        document = release_document(content)
        metadata = json.dumps(document).encode("utf-8")
        started = threading.Event()

        class BlockingUpstream:
            def __init__(self) -> None:
                self.response = FakeResponse(content, headers={"Content-Length": str(len(content))})
                self.closed = False

            def iter_chunks(self, *, cancel=None, chunk_size=64 * 1024):
                started.set()
                while not (cancel and cancel.is_set()):
                    time.sleep(0.01)
                raise MediaError(408, "MEDIA_CANCELLED", "cancelled")

            def close(self) -> None:
                self.closed = True

        connector = FakeConnector([
            FakeUpstream(metadata),
            BlockingUpstream(),
        ])
        manager = MpvManager(self.paths, connector=connector, runner=capable_runner)
        # The worker uses the production size floor. Override the downloaded
        # asset check by patching the parser bounds through install_managed's
        # explicit arguments inside a thin wrapper.
        original = __import__("worldmedia_mpv").install_managed

        def small_install(*args, **kwargs):
            kwargs["minimum_asset_size"] = 1
            kwargs["maximum_asset_size"] = len(content) + 1
            return original(*args, **kwargs)

        with mock.patch("worldmedia_mpv.install_managed", side_effect=small_install):
            manager.start_install("portable")
            self.assertTrue(started.wait(2))
            with self.assertRaises(MpvError) as error:
                manager.start_install("portable")
            self.assertEqual(error.exception.code, "INSTALL_ACTIVE")
            with self.assertRaises(MpvError) as error:
                manager.uninstall()
            self.assertEqual(error.exception.code, "INSTALL_ACTIVE")
            manager.cancel_install()
            status = manager.wait(3)
        self.assertEqual(status["state"], "cancelled")
        self.assertEqual(status["error"]["code"], "INSTALL_CANCELLED")
        self.assertEqual(manager.status()["state"], "cancelled")
        self.assertFalse((self.paths.state_root / "tools" / "mpv" / "mpv.exe").exists())
        with self.assertRaises(MpvError) as error:
            manager.cancel_install()
        self.assertEqual(error.exception.code, "NO_ACTIVE_INSTALL")

        release = threading.Event()
        hung = threading.Thread(target=release.wait, daemon=True)
        manager._thread = hung
        hung.start()
        self.assertFalse(manager.shutdown(timeout=0))
        release.set()
        hung.join(1)
        self.assertTrue(manager.shutdown(timeout=1))


class LoopbackSessionTests(unittest.TestCase):
    def test_same_pid_restart_after_natural_exit_clears_pcm(self):
        capture = ProcessAudioLoopback()
        capture._supported = True
        self.addCleanup(capture.stop)
        old = struct.pack("<f", 0.5)
        fresh = struct.pack("<f", 0.25)
        capture._capture_loop = lambda pid, stop_event: capture._write_samples(old, silent=False)
        self.assertTrue(capture.ensure_running(pid=42))
        capture._thread.join(2)
        self.assertFalse(capture._thread.is_alive())
        old_seq, samples, ready = capture._ring.snapshot()
        self.assertTrue(ready)
        self.assertEqual(samples[-4:], old)

        send_audio = threading.Event()
        written = threading.Event()

        def restart(pid, stop_event):
            if send_audio.wait(5):
                capture._write_samples(fresh, silent=False)
                written.set()
                stop_event.wait(5)

        self.addCleanup(send_audio.set)
        capture._capture_loop = restart
        packet = capture.encode_binary_packet(pid=42)
        self.assertIsNotNone(packet)
        self.assertEqual(packet[8:], bytes(len(samples)))
        seq = struct.unpack_from("<I", packet)[0]
        self.assertGreater(seq, old_seq)
        self.assertFalse(capture._ring.snapshot()[2])
        send_audio.set()
        self.assertTrue(written.wait(2))
        packet = capture.encode_binary_packet(pid=42, since_seq=seq)
        self.assertGreater(struct.unpack_from("<I", packet)[0], seq)
        self.assertEqual(packet[8:], bytes(len(samples) - 4) + fresh)

    def test_replaced_workers_cannot_write_and_remain_joinable_until_shutdown(self):
        capture = ProcessAudioLoopback()
        capture._supported = True
        ready = threading.Event()
        retry = threading.Event()
        release = threading.Event()
        results = queue.Queue()

        def capture_loop(pid, stop_event):
            raw = struct.pack("<f", pid / 10)
            capture._write_samples(raw, silent=False)
            ready.set()
            if stop_event.wait(5) and retry.wait(5):
                results.put(capture._write_samples(raw, silent=False))
                release.wait(5)

        capture._capture_loop = capture_loop
        workers = []
        try:
            for pid in (1, 2, 2):
                ready.clear()
                if pid == capture._target_pid:
                    capture.request_stop()
                else:
                    capture.set_target_pid(pid, wait=False)
                self.assertTrue(capture.ensure_running())
                self.assertTrue(ready.wait(2))
                workers.append(capture._thread)

            snapshot = capture._ring.snapshot()
            self.assertTrue(snapshot[2])
            retry.set()
            for _ in workers[:-1]:
                self.assertFalse(results.get(timeout=2))
            self.assertEqual(capture._ring.snapshot(), snapshot)
            self.assertFalse(capture.stop(timeout=0))
            self.assertEqual(capture._retired_workers, set(workers))
            release.set()
            self.assertTrue(capture.stop(timeout=2, permanent=True))
            self.assertFalse(any(worker.is_alive() for worker in workers))
            self.assertFalse(capture._retired_workers)
            self.assertFalse(capture.ensure_running())
        finally:
            retry.set()
            release.set()
            capture.stop(permanent=True)


class PlayerTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory()
        self.base = Path(self.temporary.name)
        self.processes: list[FakeProcess] = []
        self.ipcs: list[ScriptedIpc] = []

    def tearDown(self) -> None:
        self.temporary.cleanup()

    def player(self, **kwargs) -> MpvPlayer:
        def process_factory(command):
            proc = FakeProcess()
            proc.command = list(command)
            proc.pid = 5000 + len(self.processes)
            self.processes.append(proc)
            return proc

        def ipc_factory(name):
            index = len(self.processes) - 1
            ipc = ScriptedIpc(lambda index=index: self.processes[index])
            ipc.pipe_name = name
            self.ipcs.append(ipc)
            return ipc

        values = {
            "process_factory": process_factory,
            "ipc_factory": ipc_factory,
            "quit_wait": 0,
        }
        values.update(kwargs)
        return MpvPlayer(self.base / "mpv.exe", **values)

    def test_stale_webview_commands_never_reach_player_ipc(self):
        media = self.base / "movie.mkv"
        media.touch()
        player = self.player()
        self.addCleanup(player.shutdown)
        host = MpvVideoHost(mock.Mock(), player=player)
        host._wid = 42
        host.ensure_panel = mock.Mock(return_value=True)
        host._require_executable = mock.Mock()
        host._resolve_video = mock.Mock(return_value=("movie", media, []))
        with mock.patch.object(MpvVideoHost, "embedded_supported", True):
            host.load_computer_file(None, "movie", client_id="2000-bbb", seq=3)
            generation = player.current_load_gen()
            for client, seq in (("2000-bbb", 2), ("1000-aaa", 100)):
                self.assertIsNone(host.cancel_load(client_id=client, seq=seq))
                result = host.load_computer_file(None, "movie", client_id=client, seq=seq)
                self.assertTrue(result["cancelled"])
                self.assertFalse(result["active"])
                self.assertFalse(result["playing"])
                self.assertEqual(host.status()["item_id"], "movie")
            self.assertEqual(player.current_load_gen(), generation)
        commands = [msg["command"][0] for msg in self.ipcs[0].commands]
        self.assertEqual(commands.count("loadfile"), 1)
        self.assertNotIn("stop", commands)

    def test_cancel_before_loadfile_write_suppresses_ipc(self):
        media = self.base / "movie.mkv"
        media.touch()
        player = self.player()
        self.addCleanup(player.shutdown)
        encode = player._encode_command

        def cancel_before_write(command, request_id):
            if command[0] == "loadfile":
                player.cancel_load()
            return encode(command, request_id)

        with mock.patch.object(player, "_encode_command", cancel_before_write):
            player.load(media)
        self.assertFalse(any(msg["command"][0] == "loadfile" for msg in self.ipcs[0].commands))
        self.assertIn(["stop"], [msg["command"] for msg in self.ipcs[0].commands])

    def test_cancel_during_startup_never_dispatches_loadfile(self):
        media = self.base / "movie.mkv"
        media.touch()
        player = self.player()
        self.addCleanup(player.shutdown)
        start = player.ensure_started

        def cancel_during_startup(wid, **kwargs):
            start(wid, **kwargs)
            player.cancel_load()

        with mock.patch.object(player, "ensure_started", cancel_during_startup):
            player.load(media)
        self.assertFalse(any(msg["command"][0] == "loadfile" for msg in self.ipcs[0].commands))
        self.assertFalse(player._loading)

    def test_cancel_load_wakes_file_wait_and_stops_without_unpausing(self):
        media = self.base / "movie.mkv"
        subtitle = self.base / "movie.srt"
        media.touch()
        subtitle.touch()
        player = self.player()
        self.addCleanup(player.shutdown)
        player.ensure_started()
        waiting = threading.Event()
        wait = player._file_ready.wait

        def wait_for_file(timeout):
            waiting.set()
            return wait(timeout)

        # Acknowledge loadfile but withhold file-loaded until cancellation.
        handle = player._handle_line
        def handle_line(line):
            if json.loads(line).get("event") != "file-loaded":
                handle(line)

        with mock.patch.object(player, "_handle_line", handle_line), \
                mock.patch.object(player._file_ready, "wait", wait_for_file), ThreadPoolExecutor(1) as pool:
            loading = pool.submit(player.load, media, external_subtitles=[str(subtitle)])
            self.assertTrue(waiting.wait(2))
            player.cancel_load()
            loading.result(timeout=1)
        commands = [msg["command"] for msg in self.ipcs[0].commands]
        load = next(cmd for cmd in commands if cmd[0] == "loadfile")
        self.assertEqual(load[4]["pause"], "yes")
        self.assertEqual(commands[commands.index(load) + 1:], [["stop"]])
        self.assertFalse(player._loading)
        self.assertFalse(player.state()["active"])
        player.load(media)
        self.assertTrue(player.state()["playing"])

    def test_rejected_flip_preserves_confirmed_state_and_seekability_resets(self):
        player = self.player()
        self.addCleanup(player.shutdown)
        self.assertIs(player.state()["seekable"], False)
        player._handle_line(b'{"event":"property-change","name":"seekable","data":true}')
        self.assertIs(player.state()["seekable"], True)
        player._handle_line(b'{"event":"start-file"}')
        self.assertIs(player.state()["seekable"], False)
        with mock.patch.object(player, "send_command") as send:
            for previous in (False, True):
                send.side_effect = None
                player.set_flip_h(previous)
                send.side_effect = MpvPlayerError("Filter rejected.", code="COMMAND_FAILED")
                with self.assertRaises(MpvPlayerError):
                    player.set_flip_h(not previous)
                self.assertIs(player._flip_h, previous)
                self.assertIs(player.state()["flip_h"], previous)

    def test_gpu_flip_reuses_one_shader_without_changing_decoder(self):
        media = self.base / "video.mp4"
        media.touch()
        for vo in ("gpu", "gpu-next"):
            with self.subTest(vo=vo), self.player() as player:
                player.ensure_started()
                send = player.send_command

                def output(command, **kwargs):
                    if command == ["get_property", "current-vo"]:
                        self.assertTrue(player.state()["active"])
                        return {"data": vo}
                    if command == ["get_property", "gpu-dumb-mode"]:
                        return {"data": False}
                    if command == ["get_property", "vo-passes"]:
                        desc = "user shader: worldmedia-hflip (rgb)" if vo == "gpu" else "worldmedia-hflip"
                        return {"data": {"fresh": [{"desc": desc}]}}
                    return send(command, **kwargs)

                with mock.patch.object(player, "send_command", side_effect=output):
                    player.load(media, flip_h=True)
                    for i in range(1, 41):
                        player.set_flip_h(i % 2 == 0)
                        self.assertEqual(player.state()["flip_h"], i % 2 == 0)
                    player.stop()
                writes = [m["command"][1:] for m in self.ipcs[-1].commands
                          if m["command"][0] == "set_property" and m["command"][1] in ("hwdec", "vf", "glsl-shaders")]
                path = Path(writes[0][1][0])
                self.assertEqual(writes, [["glsl-shaders", [str(path)]], ["glsl-shaders", []]] * 21)
                source = path.read_text("ascii")
                self.assertTrue(source.startswith("//!HOOK MAIN\n//!BIND HOOKED\n"))
                self.assertIn("//!DESC worldmedia-hflip\n", source)
                self.assertIn("HOOKED_tex(vec2(1.0 - HOOKED_pos.x, HOOKED_pos.y))", source)
            self.assertFalse(path.exists())

    def test_hardware_forced_dumb_mode_clears_accepted_shader_before_filter(self):
        restricted = {"fresh": [{"desc": "map frame (hwdec)"}, {"desc": "color conversion + output to screen"}],
                      "redraw": [{"desc": "color conversion + output to screen"}, {"desc": "drawing osd"}]}
        stale = {**restricted, "fresh": [{"desc": "user shader: worldmedia-hflip (rgb)"}]}
        for vo, passes in (("gpu", restricted), ("gpu", stale), ("gpu-next", {"fresh": [{"desc": "color decoding"}]})):
            with self.subTest(vo=vo, passes=passes), self.player() as player:
                def reply(command, **kwargs):
                    if command == ["get_property", "current-vo"]:
                        return {"data": vo}
                    if command == ["get_property", "gpu-dumb-mode"]:
                        return {"data": False}  # Configured option, despite a failed GPU framebuffer.
                    if command == ["get_property", "vo-passes"]:
                        self.assertIsNone(player.state()["flip_h"])
                        return {"data": passes}

                player._handle_line(b'{"event":"property-change","name":"pause","data":true}')
                with mock.patch("worldmedia_mpv_player.FLIP_RENDER_TIMEOUT", 0), \
                        mock.patch.object(player, "send_command", side_effect=reply) as send:
                    player.set_flip_h(True)
                    self.assertTrue(player.state()["flip_h"])
                    player.set_flip_h(False)
                    player.set_flip_h(True)
                    self.assertEqual([call.args[0] for call in send.call_args_list], [
                        ["get_property", "current-vo"], ["get_property", "gpu-dumb-mode"],
                        ["set_property", "glsl-shaders", [str(player._shader_path)]],
                        ["get_property", "vo-passes"], ["set_property", "glsl-shaders", []],
                        ["set_property", "hwdec", "auto-copy"], ["set_property", "vf", "hflip"],
                        ["set_property", "vf", ""], ["set_property", "vf", "hflip"],
                    ])

    def test_unverified_shader_must_be_cleared_before_filter_fallback(self):
        timeout = MpvPlayerError("Late reply.", code="IPC_TIMEOUT")
        with self.player() as player, mock.patch.object(player, "send_command") as send:
            path = player._flip_shader()
            send.side_effect = [
                {"data": "gpu"}, {"data": False}, None, timeout,
                timeout, {"data": [path]}, {"data": []}, {"data": "auto-safe"},
            ]
            with self.assertRaises(MpvPlayerError):
                player.set_flip_h(True)
            self.assertIsNone(player.state()["flip_h"])
            self.assertEqual([c.args[0] for c in send.call_args_list if c.args[0][0] == "set_property"], [
                ["set_property", "glsl-shaders", [path]], ["set_property", "glsl-shaders", []],
            ])
            send.reset_mock(side_effect=True)
            player.set_flip_h(False)
            send.assert_called_once_with(["set_property", "glsl-shaders", []])
            self.assertIs(player.state()["flip_h"], False)

    def test_paused_gpu_cache_and_delayed_gpu_next_pass_keep_zero_copy(self):
        cached = {"redraw": [{"desc": "redraw cached frame"}, {"desc": "drawing osd"}]}
        for vo in ("gpu", "gpu-next"):
            with self.subTest(vo=vo), self.player() as player:
                player._handle_line(b'{"event":"property-change","name":"pause","data":true}')
                replies = [{"data": vo}, {"data": False}, None, {"data": cached}]
                if vo == "gpu-next":
                    replies.append({"data": {"fresh": [{"desc": "worldmedia-hflip"}]}})
                with mock.patch.object(player, "send_command", side_effect=replies) as send:
                    player.set_flip_h(True)
                    self.assertTrue(player.state()["flip_h"])
                    self.assertEqual(player._hwdec, "auto-safe")
                    self.assertEqual(send.call_count, len(replies))
                    self.assertEqual([c.args[0] for c in send.call_args_list if c.args[0][0] != "get_property"],
                                     [["set_property", "glsl-shaders", [str(player._shader_path)]]])

    def test_playing_gpu_does_not_trust_a_previous_paused_redraw(self):
        with self.player() as player, mock.patch.object(player, "send_command") as send:
            send.side_effect = [
                {"data": "gpu"}, {"data": False}, None,
                {"data": {"redraw": [{"desc": "redraw cached frame"}]}},
                {"data": {"fresh": [{"desc": "user shader: worldmedia-hflip (rgb)"}]}},
            ]
            player.set_flip_h(True)
            self.assertEqual(send.call_count, 5)
            self.assertIs(player.state()["flip_h"], True)

    def test_shader_timeout_reads_back_before_deciding_whether_to_retry(self):
        timeout = MpvPlayerError("Late reply.", code="IPC_TIMEOUT")
        with self.player() as player, mock.patch.object(player, "send_command") as send:
            path = player._flip_shader()
            send.side_effect = [
                {"data": "gpu-next"}, {"data": False},
                timeout, {"data": [path]}, {"data": []}, {"data": ["auto-safe"]},
                {"data": {"fresh": [{"desc": "worldmedia-hflip"}]}},
                timeout, {"data": []}, {"data": []}, {"data": "auto-safe"},
                {"data": "gpu-next"}, {"data": False},
                timeout, {"data": []}, {"data": []}, {"data": "auto-safe"},
                {"data": "gpu-next"}, {"data": False},
                timeout, timeout, None,
            ]
            player.set_flip_h(True)
            self.assertTrue(player.state()["flip_h"])
            player.set_flip_h(False)
            self.assertFalse(player.state()["flip_h"])
            with self.assertRaises(MpvPlayerError):
                player.set_flip_h(True)
            self.assertIs(player.state()["flip_h"], False)
            with self.assertRaises(MpvPlayerError):
                player.set_flip_h(True)
            self.assertIsNone(player.state()["flip_h"])
            player.set_flip_h(False)
            self.assertIs(player.state()["flip_h"], False)
            send.assert_called_with(["set_property", "glsl-shaders", []])
            writes = [args[0][1] for args, _ in send.call_args_list if args[0][0] == "set_property"]
            self.assertEqual(writes, ["glsl-shaders"] * 5)

    def test_fallback_keeps_copy_or_software_decoder_until_stop(self):
        for vo in ("gpu", "direct3d"):
            for reject in ("", "hwdec", "vf"):
                with self.subTest(vo=vo, reject=reject), self.player() as player:
                    rejected = False

                    def reply(command):
                        nonlocal rejected
                        if command == ["get_property", "current-vo"]:
                            return {"data": vo}
                        if command == ["get_property", "gpu-dumb-mode"]:
                            return {"data": False}
                        if command[:2] == ["set_property", "glsl-shaders"]:
                            raise MpvPlayerError("No shaders.", code="IPC_ERROR")
                        if not rejected and command[:2] == ["set_property", reject]:
                            rejected = True
                            raise MpvPlayerError("Rejected.", code="IPC_ERROR")

                    with mock.patch.object(player, "send_command", side_effect=reply) as send:
                        for _ in range(20):
                            player.set_flip_h(True)
                            self.assertTrue(player.state()["flip_h"])
                            player.set_flip_h(False)
                            self.assertFalse(player.state()["flip_h"])
                        self.assertEqual(player._hwdec, "no" if reject else "auto-copy")
                        player.stop()
                        commands = [args[0] for args, _ in send.call_args_list]
                        self.assertEqual(sum(c[:2] == ["set_property", "glsl-shaders"] for c in commands),
                                         1 + int(vo == "gpu"))
                        self.assertLess(commands.index(["set_property", "glsl-shaders", []]),
                                        commands.index(["set_property", "vf", "hflip"]))
                        modes = [c[2] for c in commands if c[:2] == ["set_property", "hwdec"]]
                        self.assertEqual(modes, ["auto-copy"] + (["no"] if reject else []) + ["auto-safe"])
                        self.assertEqual(commands[-2:], [["stop"], ["set_property", "hwdec", "auto-safe"]])
                        self.assertEqual(commands.count(["set_property", "vf", ""]), 20)
                        self.assertEqual(commands.count(["set_property", "vf", "hflip"]), 20 + (reject == "vf"))

    def test_dumb_or_unconfirmed_render_mode_clears_shaders_before_filter(self):
        for mode in (True, "yes", "auto", None):
            with self.subTest(mode=mode), self.player() as player:
                def output(command):
                    if command[0] == "get_property":
                        return {"data": {"current-vo": "gpu", "gpu-dumb-mode": mode}[command[1]]}

                with mock.patch.object(player, "send_command", side_effect=output) as send:
                    player.set_flip_h(True)
                    self.assertTrue(player.state()["flip_h"])
                    self.assertIsNone(player._shader_path)
                    self.assertEqual([call.args[0] for call in send.call_args_list], [
                        ["get_property", "current-vo"], ["get_property", "gpu-dumb-mode"],
                        ["set_property", "glsl-shaders", []], ["set_property", "hwdec", "auto-copy"],
                        ["set_property", "vf", "hflip"],
                    ])

    def test_uncertain_shader_clear_must_be_confirmed_before_fallback(self):
        timeout = MpvPlayerError("Late reply.", code="IPC_TIMEOUT")
        with self.player() as player, mock.patch.object(player, "send_command") as send:
            send.side_effect = [{"data": "gpu"}, {"data": True}, timeout, timeout]
            with self.assertRaises(MpvPlayerError):
                player.set_flip_h(True)
            self.assertIsNone(player.state()["flip_h"])
            send.assert_called_with(["get_property", "glsl-shaders"])
            send.side_effect = [None, {"data": "gpu"}, {"data": True}, timeout,
                                {"data": []}, {"data": []}, {"data": "auto-safe"}, None, None]
            player.set_flip_h(True)
            self.assertTrue(player.state()["flip_h"])
            send.assert_called_with(["set_property", "vf", "hflip"])

    def test_flipped_replacement_retries_shader_after_copy_or_software_fallback(self):
        first = self.base / "a.mp4"
        second = self.base / "b.mp4"
        first.touch()
        second.touch()
        for software in (False, True):
            with self.subTest(software=software), self.player() as player:
                player.ensure_started()
                send = player.send_command
                commands = []
                reject = True

                def output(command, **kwargs):
                    commands.append(command)
                    if command == ["get_property", "current-vo"]:
                        return {"data": "gpu-next"}
                    if command == ["get_property", "gpu-dumb-mode"]:
                        return {"data": False}
                    if command == ["get_property", "vo-passes"]:
                        return {"data": {"fresh": [{"desc": "worldmedia-hflip"}]}}
                    if reject and command[:2] == ["set_property", "glsl-shaders"] and command[2]:
                        raise MpvPlayerError("Rejected shader.", code="COMMAND_FAILED")
                    if software and player._hwdec == "auto-copy" and command == ["set_property", "vf", "hflip"]:
                        raise MpvPlayerError("Rejected filter.", code="COMMAND_FAILED")
                    return send(command, **kwargs)

                with mock.patch.object(player, "send_command", side_effect=output):
                    player.load(first, flip_h=True)
                    self.assertTrue(player.state()["flip_h"])
                    self.assertEqual(player._hwdec, "no" if software else "auto-copy")
                    self.assertLess(commands.index(["set_property", "glsl-shaders", []]),
                                    commands.index(["set_property", "vf", "hflip"]))
                    reject = False
                    commands.clear()
                    player.load(second, flip_h=True)
                    self.assertEqual(player._hwdec, "auto-safe")
                    self.assertTrue(player.state()["flip_h"])
                    commands = [cmd for cmd in commands if cmd[0] != "set_property"
                                or cmd[1] in ("vf", "hwdec", "glsl-shaders")]
                    self.assertEqual(commands[:2], [
                        ["set_property", "vf", ""], ["set_property", "hwdec", "auto-safe"],
                    ])
                    self.assertEqual(commands[2][0], "loadfile")
                    self.assertEqual(commands[3:6], [
                        ["get_property", "current-vo"], ["get_property", "gpu-dumb-mode"],
                        ["set_property", "glsl-shaders", [str(player._shader_path)]],
                    ])
                    self.assertNotIn(["set_property", "vf", "hflip"], commands)

    def test_unavailable_shader_file_uses_filter_until_next_unflipped_load(self):
        media = self.base / "movie.mp4"
        media.touch()
        with self.player() as player:
            player.ensure_started()
            send = player.send_command

            def output(command, **kwargs):
                if command == ["get_property", "current-vo"]:
                    return {"data": "gpu"}
                if command == ["get_property", "gpu-dumb-mode"]:
                    return {"data": False}
                if command == ["get_property", "vo-passes"]:
                    return {"data": {"redraw": [{"desc": "user shader: worldmedia-hflip (rgb)"}]}}
                return send(command, **kwargs)

            with mock.patch.object(player, "send_command", side_effect=output):
                with mock.patch.object(player, "_flip_shader", side_effect=OSError):
                    player.load(media, flip_h=True)
                player.set_flip_h(False)
                player.set_flip_h(True)
                self.assertEqual(player._hwdec, "auto-copy")
                self.assertIsNone(player._shader_path)
                player.load(media, flip_h=False)
                self.assertEqual(player._hwdec, "auto-safe")
                player.set_flip_h(True)
                self.assertTrue(player._shader_path.is_file())
                self.assertEqual(player._hwdec, "auto-safe")

    def test_timed_out_flip_and_clear_are_confirmed_by_readback(self):
        player = self.player()
        self.addCleanup(player.shutdown)
        timeout = MpvPlayerError("Late reply.", code="IPC_TIMEOUT")
        readback = [mock.call(["get_property", name]) for name in ("vf", "hwdec")]
        with mock.patch.object(player, "send_command", side_effect=[
            {"data": "null"}, None, None, timeout, {"data": [{"name": "hflip", "enabled": True}]}, {"data": ["auto-copy"]},
            timeout, {"data": []}, {"data": "auto-copy"},
        ]) as send:
            player.set_flip_h(True)
            self.assertIs(player.state()["flip_h"], True)
            self.assertEqual(player._hwdec, "auto-copy")
            player.set_flip_h(False)
            self.assertIs(player.state()["flip_h"], False)
            self.assertEqual(player._hwdec, "auto-copy")
            self.assertEqual(send.call_args_list, [
                mock.call(["get_property", "current-vo"]),
                mock.call(["set_property", "glsl-shaders", []]),
                mock.call(["set_property", "hwdec", "auto-copy"]),
                mock.call(["set_property", "vf", "hflip"]), *readback,
                mock.call(["set_property", "vf", ""]), *readback,
            ])

    def test_unconfirmed_filter_write_does_not_blindly_retry_or_change_decoder(self):
        player = self.player()
        self.addCleanup(player.shutdown)
        timeout = MpvPlayerError("Late reply.", code="IPC_TIMEOUT")
        with mock.patch.object(player, "send_command", side_effect=[
            {"data": "null"}, None, None, timeout, {"data": []}, {"data": "auto-copy"},
        ]) as send:
            with self.assertRaises(MpvPlayerError) as error:
                player.set_flip_h(True)
            self.assertEqual(error.exception.code, "IPC_TIMEOUT")
            self.assertEqual((player._flip_h, player._hwdec), (False, "auto-copy"))
            send.assert_called_with(["get_property", "hwdec"])

    def test_unreadable_decoder_ack_recovers_without_switching_to_software(self):
        player = self.player()
        self.addCleanup(player.shutdown)
        player.ensure_started()
        commands = []

        def reply(data, timeout):
            request = json.loads(data)
            command = request["command"]
            commands.append(command)
            message = {"request_id": request["request_id"]}
            # A reply with no status cannot prove the decoder was rejected.
            if command != ["set_property", "hwdec", "auto-copy"]:
                message["error"] = "success"
                if command[0] == "get_property":
                    message["data"] = {"current-vo": "null", "hwdec": "auto-copy", "vf": []}[command[1]]
            player._handle_line(json.dumps(message).encode("ascii"))

        with mock.patch.object(self.ipcs[0], "write", side_effect=reply):
            player.set_flip_h(True)
        self.assertEqual((player._flip_h, player._hwdec), (True, "auto-copy"))
        self.assertEqual(commands, [
            ["get_property", "current-vo"], ["set_property", "glsl-shaders", []],
            ["set_property", "hwdec", "auto-copy"], ["get_property", "vf"],
            ["get_property", "hwdec"], ["set_property", "vf", "hflip"],
        ])

    def test_unknown_filter_state_forces_cleanup_before_either_toggle(self):
        for requested in (False, True):
            player = self.player()
            self.addCleanup(player.shutdown)
            timeout = MpvPlayerError("Late reply.", code="IPC_TIMEOUT")
            failed_read = [timeout] if requested else [{"data": "hflip"}, {}]
            with self.subTest(requested=requested), mock.patch.object(player, "send_command") as send:
                send.side_effect = [{"data": "null"}, None, None, timeout, *failed_read]
                with self.assertRaises(MpvPlayerError) as error:
                    player.set_flip_h(True)
                self.assertEqual(error.exception.code, "IPC_TIMEOUT")
                self.assertIsNone(player.state()["flip_h"])
                self.assertEqual(player._hwdec, "auto-copy")
                send.reset_mock(side_effect=True)
                player.set_flip_h(requested)
                expected = [mock.call(["set_property", "vf", ""])]
                if requested:
                    expected.append(mock.call(["set_property", "vf", "hflip"]))
                self.assertEqual(send.call_args_list, expected)
                self.assertEqual((player._flip_h, player._hwdec), (requested, "auto-copy"))

    def test_flip_restore_failure_can_be_retried_without_clearing_the_filter_twice(self):
        player = self.player()
        self.addCleanup(player.shutdown)
        rejected = MpvPlayerError("Decoder busy.", code="IPC_ERROR")
        with mock.patch.object(player, "send_command", side_effect=[
            {"data": "null"}, None, None, None, None, None, rejected, None, None,
        ]) as send:
            player.set_flip_h(True)
            with self.assertRaises(MpvPlayerError):
                player.stop()
            self.assertFalse(player.state()["flip_h"])
            player.stop()
            self.assertEqual(send.call_args_list[-4:], [
                mock.call(["set_property", "vf", ""]),
                mock.call(["set_property", "hwdec", "auto-safe"]),
                mock.call(["stop"]),
                mock.call(["set_property", "hwdec", "auto-safe"]),
            ])

    def test_flip_filter_is_opt_in_and_cleared_on_stop_or_replacement(self):
        media = self.base / "movie.mkv"
        media.touch()
        player = self.player()
        self.addCleanup(player.shutdown)
        player.load(media)

        def filters():
            return [cmd[1:] for message in self.ipcs[0].commands
                    if (cmd := message["command"])[0] == "set_property" and cmd[1] in ("vf", "hwdec")]

        enable = [["hwdec", "auto-copy"], ["vf", "hflip"]]
        cycle = [*enable, ["vf", ""], ["hwdec", "auto-safe"]]
        player.load(media, flip_h=False)
        player.stop()
        self.assertEqual(filters(), [])
        before = len(self.ipcs[0].commands)
        for invalid in (1, 0, "yes", [], {}):
            with self.assertRaises(MpvPlayerError) as error:
                player.set_flip_h(invalid)
            self.assertEqual(error.exception.code, "INVALID_ARGUMENT")
            with self.assertRaises(MpvPlayerError) as error:
                player.load(media, flip_h=invalid)
            self.assertEqual(error.exception.code, "INVALID_ARGUMENT")
        self.assertEqual(len(self.ipcs[0].commands), before)
        player.load(media, flip_h=True)
        self.assertEqual(filters(), enable)
        player.load(media)
        self.assertEqual(filters(), cycle)
        player.set_flip_h(True)
        player.set_flip_h(False)
        self.assertEqual(filters(), cycle + enable + [["vf", ""]])
        player.set_flip_h(True)
        player.load(media, flip_h=False)
        expected = cycle + enable + [["vf", ""]] + cycle[1:]
        self.assertEqual(filters(), expected)
        player.load(media, flip_h=True)
        player.stop()
        player.load(media)
        self.assertEqual(filters(), expected + cycle)

    def test_picture_load_live_fit_changes_and_stop(self):
        media = self.base / "movie.mkv"
        media.touch()
        player = self.player()
        self.addCleanup(player.shutdown)
        picture = dict(brightness=150, contrast=0, saturation=200, hue=-90, fit="fill")
        player.load(media, picture=picture)

        def properties():
            return {cmd[1]: cmd[2] for message in self.ipcs[0].commands
                    if (cmd := message["command"])[0] == "set_property"}

        expected = dict(brightness=50, contrast=-100, saturation=100, hue=-50, panscan=1.0)
        expected["video-zoom"] = 0.0
        for key, value in expected.items():
            self.assertEqual(properties()[key], value)
        for percent in (110, 125, 133):
            player.set_picture(dict(fit=f"zoom-{percent}", hue=47))
            self.assertEqual(properties()["video-zoom"], math.log2(percent / 100))
            self.assertEqual(properties()["panscan"], 0.0)
            self.assertAlmostEqual(properties()["hue"], 47 / 1.8)
        for invalid in ({"fit": "unsafe"}, {"hue": 181}, {"brightness": True}, {"path": "x"}):
            with self.assertRaises(MpvPlayerError):
                player.set_picture(invalid)
        before = len(self.ipcs[0].commands)
        with self.assertRaises(MpvPlayerError):
            player.load(media, picture={"hue": math.nan})
        self.assertEqual(len(self.ipcs[0].commands), before)
        player.load(media)
        for key in expected:
            self.assertEqual(properties()[key], 0)
        player.set_picture(picture)
        player.stop()
        for key in expected:
            self.assertEqual(properties()[key], 0)

    def test_embedded_wheel_binding_is_installed_once_per_player_process(self):
        received = []
        with self.player(on_video_wheel=received.append) as player:
            player.ensure_started()
            self.assertFalse(any(m["command"][0] == "define-section" for m in self.ipcs[0].commands))
            for wid in (123, 456):
                player.ensure_started(wid)
                player.ensure_started(wid)
                commands = [m["command"] for m in self.ipcs[-1].commands if m["command"][0].endswith("-section")]
                self.assertEqual(commands, [
                    ["define-section", "worldmedia-wheel",
                     "WHEEL_UP script-binding worldmedia-wheel\nWHEEL_DOWN script-binding worldmedia-wheel", "force"],
                    ["enable-section", "worldmedia-wheel"],
                ])
                player._handle_line(b'{"event":"client-message","args":["key-binding","worldmedia-wheel",'
                                    b'"pm-","WHEEL_DOWN","","0.500000",""]}')
        self.assertEqual(received, [-60, -60])

    def test_command_flags_wid_and_spawn_never_use_a_shell(self) -> None:
        headless = build_mpv_command(self.base / "mpv.exe", r"\\.\pipe\worldmedia-mpv-abc", None)
        self.assertIn("--idle=yes", headless)
        self.assertIn("--no-config", headless)
        self.assertIn("--no-terminal", headless)
        self.assertIn("--no-osc", headless)
        self.assertIn("--no-osd-bar", headless)
        self.assertIn("--osd-level=0", headless)
        self.assertIn("--keep-open=yes", headless)
        self.assertIn("--hwdec=auto-safe", headless)
        self.assertIn("--audio-display=no", headless)
        self.assertIn("--ytdl=no", headless)
        self.assertIn("--force-window=no", headless)
        self.assertFalse(any(item.startswith("--wid=") for item in headless))
        embedded = build_mpv_command("mpv.exe", r"\\.\pipe\worldmedia-mpv-abc", 12345)
        self.assertIn("--input-cursor=no", headless)
        self.assertIn("--input-cursor=yes", embedded)
        self.assertNotIn("--input-cursor=no", embedded)
        self.assertIn("--input-default-bindings=no", embedded)
        self.assertIn("--gpu-dumb-mode=no", embedded)
        self.assertIn("--wid=12345", embedded)
        self.assertIn("--force-window=yes", embedded)
        for value in (False, True, 0, -1, "12345"):
            with self.subTest(value=value):
                with self.assertRaises(MpvPlayerError) as error:
                    build_mpv_command("mpv.exe", r"\\.\pipe\x", value) if False else None
                    from worldmedia_mpv_player import normalize_wid
                    normalize_wid(value)
                self.assertEqual(error.exception.code, "INVALID_ARGUMENT")

        with mock.patch("worldmedia_mpv_player.subprocess.Popen") as popen:
            popen.return_value = FakeProcess()
            spawn_mpv_process(["mpv.exe", "--idle=yes"])
            self.assertFalse(popen.call_args.kwargs["shell"])
            self.assertIs(popen.call_args.kwargs["stdin"], subprocess.DEVNULL)
            self.assertIs(popen.call_args.kwargs["stdout"], subprocess.DEVNULL)
            self.assertIs(popen.call_args.kwargs["stderr"], subprocess.DEVNULL)
            self.assertEqual(popen.call_args.kwargs["creationflags"], subprocess.CREATE_NO_WINDOW)

        player = self.player()
        with mock.patch("worldmedia_mpv_player.subprocess.Popen") as popen:
            with self.assertRaises(MpvPlayerError) as error:
                player.ensure_started(False)
            self.assertEqual(error.exception.code, "INVALID_ARGUMENT")
            popen.assert_not_called()
        self.assertEqual(self.processes, [])
        player.ensure_started(None)
        player.ensure_started(None)
        self.assertEqual(len(self.processes), 1)
        command = self.processes[0].command or []
        self.assertIn("--force-window=no", command)
        self.assertTrue(any(
            re.fullmatch(r"--input-ipc-server=\\\\\.\\pipe\\worldmedia-mpv-[0-9a-f]{32}", item)
            for item in command
        ))
        player.ensure_started(12345)
        self.assertEqual(len(self.processes), 2)
        self.assertIsNotNone(self.processes[0].poll())
        self.assertIsNone(self.processes[1].poll())
        self.assertIn("--wid=12345", self.processes[1].command or [])
        self.assertIn("--force-window=yes", self.processes[1].command or [])
        self.assertNotEqual(
            [item for item in (self.processes[0].command or []) if item.startswith("--input-ipc-server=")],
            [item for item in (self.processes[1].command or []) if item.startswith("--input-ipc-server=")],
        )
        player.shutdown()

        def explode(_command):
            raise OSError("nope")

        broken = self.player(process_factory=explode)
        with self.assertRaises(MpvPlayerError) as error:
            broken.ensure_started()
        self.assertEqual(error.exception.code, "MPV_SPAWN_FAILED")

    def test_load_rejects_unsafe_paths_and_sends_json_not_shell_flags(self) -> None:
        player = self.player()
        for value in ("", "   spaced.mp4", "has\nline.mp4", "video\x00.mp4", "https://example.com/a.mp4",
                      "file:///C:/a.mp4", r"\\.\pipe\video.mp4", r"C:\movie:stream.mp4", None, 12):
            with self.subTest(value=value):
                with self.assertRaises(MpvPlayerError) as error:
                    player.load(value)
                self.assertEqual(error.exception.code, "INVALID_PATH")
        self.assertEqual(self.processes, [])
        folder = self.base / "folder"
        folder.mkdir()
        with self.assertRaises(MpvPlayerError) as error:
            player.load(folder)
        self.assertEqual(error.exception.code, "INVALID_PATH")
        missing = self.base / "missing.mp4"
        with self.assertRaises(MpvPlayerError) as error:
            player.load(missing)
        self.assertEqual(error.exception.code, "INVALID_PATH")

        media = self.base / "--seek=0.mp4"
        media.write_bytes(b"media")
        subtitle = self.base / "captions.srt"
        subtitle.write_bytes(b"subs")
        vtt = self.base / "captions.vtt"
        vtt.write_bytes(b"vtt")
        ass = self.base / "captions.ass"
        ass.write_bytes(b"ass")
        notes = self.base / "notes.txt"
        notes.write_bytes(b"no")
        with self.assertRaises(MpvPlayerError) as error:
            player.load(media, external_subtitles=[str(subtitle), str(notes)])
        self.assertEqual(error.exception.code, "INVALID_SUBTITLE")
        self.assertEqual(self.processes, [])
        with self.assertRaises(MpvPlayerError) as error:
            player.load(media, external_subtitles=[str(subtitle)] * 33)
        self.assertEqual(error.exception.code, "INVALID_SUBTITLE")
        with self.assertRaises(MpvPlayerError) as error:
            player.load(media, paused="yes")
        self.assertEqual(error.exception.code, "INVALID_ARGUMENT")
        with self.assertRaises(MpvPlayerError) as error:
            player.load(media, start_seconds=-1)
        self.assertEqual(error.exception.code, "INVALID_ARGUMENT")

        player.load(
            media,
            start_seconds=1.5,
            paused=True,
            volume=150,
            muted=True,
            external_subtitles=[subtitle, vtt, ass],
        )
        command = self.processes[0].command or []
        self.assertNotIn(str(media.resolve()), command)
        self.assertFalse(any("--seek=0.mp4" in item for item in command))
        ipc = self.ipcs[0]
        load_commands = [item["command"] for item in ipc.commands if item["command"][0] == "loadfile"]
        self.assertEqual(load_commands[0][1], str(media.resolve()))
        self.assertEqual(load_commands[0][2], "replace")
        self.assertEqual(load_commands[0][4]["start"], "+1.5")
        self.assertEqual(load_commands[0][4]["pause"], "yes")
        sub_adds = [item["command"] for item in ipc.commands if item["command"][0] == "sub-add"]
        self.assertEqual([item[2] for item in sub_adds], ["auto", "auto", "auto"])
        self.assertEqual(
            {Path(item[1]).suffix.lower() for item in sub_adds},
            SUBTITLE_SUFFIXES,
        )
        volume = [item["command"] for item in ipc.commands if item["command"][:2] == ["set_property", "volume"]]
        mute = [item["command"] for item in ipc.commands if item["command"][:2] == ["set_property", "mute"]]
        self.assertEqual(volume[-1][2], 100.0)
        self.assertIs(mute[-1][2], True)
        state = wait_state(
            player,
            lambda item: item["path"] == str(media.resolve()) and item["paused"] and len(item["audio_tracks"]) == 2,
        )
        json.dumps(state)
        self.assertEqual(len(state["audio_tracks"]), 2)
        self.assertEqual(state["audio_tracks"][0]["channels"], 2)
        self.assertEqual(state["audio_tracks"][1]["channels"], 6)
        self.assertTrue(state["audio_tracks"][0]["selected"])
        self.assertEqual(len(state["subtitle_tracks"]), 2)
        self.assertFalse(state["subtitle_tracks"][0]["external"])
        self.assertTrue(state["subtitle_tracks"][1]["external"])
        self.assertEqual(state["subtitle_tracks"][1]["codec"], "ass")
        self.assertTrue(state["running"])
        self.assertEqual(state["pid"], self.processes[0].pid)
        self.assertEqual(state["duration"], 12.5)
        observed = [item["command"][2] for item in ipc.commands if item["command"][0] == "observe_property"]
        self.assertEqual(observed, list(OBSERVED_PROPERTIES))
        player.shutdown()

    def test_seek_volume_speed_tracks_stop_and_shutdown(self) -> None:
        callbacks = []

        def on_change(snapshot) -> None:
            callbacks.append(snapshot["volume"])
            if snapshot.get("path") and snapshot.get("volume") is None and not getattr(on_change, "called", False):
                on_change.called = True
                player.set_volume(33)

        player = self.player(on_state_change=on_change)
        media = self.base / "clip.mkv"
        media.write_bytes(b"clip")
        idle = player.state()
        self.assertFalse(idle["running"])
        json.dumps(idle)
        player.load(media)
        state = wait_state(player, lambda item: item["playing"] and item["volume"] == 33.0 and 33 in callbacks)
        self.assertTrue(any(value == 33 for value in callbacks))
        ipc = self.ipcs[0]
        player.seek(-5)
        seek = [item["command"] for item in ipc.commands if item["command"][0] == "seek"][-1]
        self.assertEqual(seek, ["seek", 0.0, "absolute", "exact"])
        with self.assertRaises(MpvPlayerError) as error:
            player.seek(math.nan)
        self.assertEqual(error.exception.code, "INVALID_ARGUMENT")
        player.set_volume(-3)
        player.set_volume(150)
        with self.assertRaises(MpvPlayerError):
            player.set_volume(True)
        volumes = [item["command"][2] for item in ipc.commands if item["command"][:2] == ["set_property", "volume"]]
        self.assertIn(0.0, volumes)
        self.assertIn(100.0, volumes)
        player.set_speed(0.1)
        player.set_speed(9)
        speeds = [item["command"][2] for item in ipc.commands if item["command"][:2] == ["set_property", "speed"]]
        self.assertEqual(speeds[0], 0.25)
        self.assertEqual(speeds[-1], 4.0)
        player.set_audio_track(2)
        player.set_subtitle_track(False)
        player.set_subtitle_track("3")
        with self.assertRaises(MpvPlayerError) as error:
            player.set_subtitle_track(0)
        self.assertEqual(error.exception.code, "INVALID_ARGUMENT")
        with self.assertRaises(MpvPlayerError):
            player.set_audio_track(True)
        audio = [item["command"] for item in ipc.commands if item["command"][:2] == ["set_property", "aid"]][-1]
        subtitles = [item["command"] for item in ipc.commands if item["command"][:2] == ["set_property", "sid"]]
        self.assertEqual(audio[2], 2)
        self.assertEqual(subtitles[0][2], "no")
        self.assertEqual(subtitles[-1][2], 3)
        wait_state(player, lambda item: item["current_subtitle"] == 3 and item["current_audio"] == 2)
        player.set_subtitle_track("no")
        disabled = wait_state(player, lambda item: item["current_subtitle"] is None)
        self.assertEqual(disabled["current_audio"], 2)
        player.pause()
        paused = wait_state(player, lambda item: item["paused"] and not item["playing"])
        self.assertTrue(paused["active"])
        player.play()
        wait_state(player, lambda item: item["playing"])
        ipc.inject(b'{"event":"property-change","name":"paused-for-cache","data":true}\n')
        wait_state(player, lambda item: item["buffering"] and not item["playing"])
        ipc.inject(b'{"event":"property-change","name":"paused-for-cache","data":false}\n')
        ipc.inject(b'{"event":"end-file","reason":"error"}\n')
        errored = wait_state(player, lambda item: item["error"] and "ended" in item["error"])
        self.assertTrue(errored["running"])
        ipc.inject(b"NOT JSON\n")
        wait_state(player, lambda item: item["error"] and "malformed" in item["error"])
        self.assertIsNone(self.processes[0].poll())
        ipc.fail.add("seek")
        with self.assertRaises(MpvPlayerError) as error:
            player.seek(4)
        self.assertEqual(error.exception.code, "IPC_ERROR")
        self.assertIn("failed", player.state()["error"] or "")
        ipc.ignore.add("get_property")
        started = time.monotonic()
        with self.assertRaises(MpvPlayerError) as error:
            player.send_command(["get_property", "time-pos"], timeout=0.2)
        self.assertEqual(error.exception.code, "IPC_TIMEOUT")
        self.assertLess(time.monotonic() - started, 1.5)
        self.assertIsNone(self.processes[0].poll())
        player.stop()
        self.assertIsNone(self.processes[0].poll())
        self.assertFalse(player.state()["active"])
        self.assertIsNone(player.state()["path"])
        self.assertTrue(any(item["command"] == ["stop"] for item in ipc.commands))
        errors = []

        def set_one(value: int) -> None:
            try:
                player.set_volume(value)
            except Exception as exc:
                errors.append(exc)

        workers = [threading.Thread(target=set_one, args=(index,)) for index in range(8)]
        started = time.monotonic()
        for worker in workers:
            worker.start()
        for worker in workers:
            worker.join(2)
        self.assertLess(time.monotonic() - started, 2)
        self.assertFalse(any(worker.is_alive() for worker in workers))
        self.assertEqual(errors, [])
        player.shutdown()
        self.assertTrue(any(item["command"] == ["quit"] for item in ipc.commands))
        self.assertTrue(ipc.closed)
        self.assertIsNotNone(self.processes[0].poll())
        player.shutdown()
        self.assertFalse(player.state()["running"])

        dead_processes = []

        def dead_factory(command):
            proc = FakeProcess()
            proc.command = list(command)
            proc.exit(1)
            dead_processes.append(proc)
            return proc

        def dead_ipc(_name):
            ipc = ScriptedIpc(lambda: dead_processes[-1])
            return ipc

        dead = MpvPlayer(self.base / "mpv.exe", process_factory=dead_factory, ipc_factory=dead_ipc, quit_wait=0)
        started = time.monotonic()
        with self.assertRaises(MpvPlayerError) as error:
            dead.ensure_started()
        self.assertEqual(error.exception.code, "MPV_EXITED")
        self.assertLess(time.monotonic() - started, 1.0)

        restarted = []

        def again(snapshot) -> None:
            if snapshot.get("path"):
                restarted.append(snapshot["path"])

        player = self.player(on_state_change=again)
        player.ensure_started()
        self.assertTrue(player.shutdown_until(time.monotonic() + 2, restarting=True))
        player.load(media)
        wait_state(player, lambda item: item["path"] == str(media.resolve()))
        wait_state(player, lambda _: bool(restarted))
        player.shutdown()
        with self.assertRaises(MpvPlayerError):
            player.load(media)

    def test_callback_can_shut_down_its_own_worker(self):
        finished = threading.Event()
        def close_from_callback(_snapshot):
            player.shutdown()
            finished.set()

        player = self.player(on_state_change=close_from_callback)
        player._ensure_callback_thread()
        worker = player._callback_thread
        player._queue_callback({})
        self.assertTrue(finished.wait(2))
        worker.join(2)
        self.assertFalse(worker.is_alive())
        self.assertIsNone(player._callback_thread)

    def test_hidden_hevc_output_accepts_presenting_source_after_clock_starts(self):
        player = self.player()
        self.addCleanup(player.shutdown)
        media = self.base / "hevc-1080p.mkv"
        media.write_bytes(b"video")
        player.load(media)

        def update(name, data):
            player._handle_line(json.dumps({"event": "property-change", "name": name, "data": data}).encode())

        update("core-idle", False)
        update("time-pos", 1.0)
        self.assertFalse(player.state()["video_ready"], "a presenting audio-only stream has no geometry")
        update("video-params", {"w": 1920, "h": 1080, "aspect": 16 / 9})
        update("time-pos", 0.0)
        update("core-idle", False)
        self.assertFalse(player.state()["video_ready"])
        update("core-idle", True)
        update("time-pos", 0.5)
        self.assertFalse(player.state()["video_ready"])
        update("core-idle", False)
        self.assertTrue(player.state()["video_ready"])
        self.assertEqual(player.state()["display_aspect"], 16 / 9)
        with player._lock:
            player._loading = True
        self.assertFalse(player.state()["video_ready"])
        with player._lock:
            player._loading = False
        update("paused-for-cache", True)
        self.assertFalse(player.state()["video_ready"])
        update("paused-for-cache", False)
        update("video-out-params", {"aspect": 2.39})
        self.assertEqual(player.state()["display_aspect"], 2.39)

    def test_video_ready_waits_for_output_and_playback_for_each_file(self):
        player = self.player()
        self.addCleanup(player.shutdown)
        media = self.base / "picture.mkv"
        media.write_bytes(b"video")

        def update(name, data):
            player._handle_line(json.dumps({"event": "property-change", "name": name, "data": data}).encode())

        player.load(media)
        update("video-params", {"w": 720, "h": 576, "aspect": 4 / 3})
        self.assertFalse(player.state()["video_ready"])
        update("video-out-params", {"dw": 1024, "dh": 576})
        self.assertFalse(player.state()["video_ready"])
        update("time-pos", None)
        update("core-idle", False)
        self.assertFalse(player.state()["video_ready"])
        update("time-pos", 0.0)
        self.assertTrue(player.state()["video_ready"])
        self.assertEqual(player.state()["display_aspect"], 16 / 9)
        update("paused-for-cache", True)
        self.assertFalse(player.state()["video_ready"])

        player.load(media, paused=True)
        update("path", str(media))
        update("video-out-params", {"dw": 1920, "dh": 1080, "rotate": 90})
        self.assertFalse(player.state()["video_ready"])
        player._handle_line(b'{"event":"playback-restart"}')
        self.assertTrue(player.state()["video_ready"])
        self.assertEqual(player.state()["display_aspect"], 9 / 16)
        player.load(media, paused=True)
        update("video-out-params", {"aspect": 2.39})
        self.assertFalse(player.state()["video_ready"])
        player._handle_line(b'{"event":"start-file"}')
        update("path", str(media))
        player._handle_line(b'{"event":"playback-restart"}')
        self.assertFalse(player.state()["video_ready"])
        update("video-out-params", {"aspect": 2.39})
        self.assertTrue(player.state()["video_ready"])

        player._handle_line(b'{"event":"end-file","reason":"eof"}')
        update("eof-reached", False)
        update("path", None)
        self.assertTrue(player.state()["eof"])
        self.assertFalse(player.state()["video_ready"])
        player.stop()
        self.assertFalse(player.state()["eof"])
        update("path", str(media))
        update("pause", True)
        update("video-out-params", {"aspect": 4 / 3})
        self.assertFalse(player.state()["video_ready"])

    def test_display_aspect_tracks_output_correction_rotation_and_file_changes(self):
        player = self.player()
        self.addCleanup(player.shutdown)
        media = self.base / "picture.mkv"
        media.write_bytes(b"video")
        player.load(media)
        self.assertIn("video-out-params", OBSERVED_PROPERTIES)

        def update(name, data):
            player._handle_line(json.dumps({"event": "property-change", "name": name, "data": data}).encode())

        update("video-params", {"w": 720, "h": 576, "aspect": 4 / 3})
        self.assertEqual(player.state()["display_aspect"], 4 / 3)
        update("video-out-params", {"aspect": 1.777778, "dw": 1024, "dh": 576})
        self.assertEqual(player.state()["display_aspect"], 16 / 9)
        self.assertEqual(player.state()["width"], 720)
        update("video-out-params", {"rotate": 90, "dw": 1920, "dh": 1080})
        self.assertAlmostEqual(player.state()["display_aspect"], 9 / 16)
        for invalid in (None, {"aspect": -1}, {"aspect": float("nan")}, {"dw": 720, "dh": 0}):
            update("video-out-params", invalid)
            self.assertEqual(player.state()["display_aspect"], 4 / 3)
        for reset in (lambda: player.load(media), player.stop):
            update("video-out-params", {"aspect": 2.39})
            self.assertEqual(player.state()["display_aspect"], 2.39)
            reset()
            self.assertIsNone(player.state()["display_aspect"])
            self.assertIsNone(player.state()["width"])
        update("video-params", {"aspect": 16 / 9, "rotate": 270})
        self.assertEqual(player.state()["display_aspect"], 9 / 16)
        player._handle_line(b'{"event":"start-file"}')
        self.assertIsNone(player.state()["display_aspect"])

    def test_chapters_are_observed_filtered_and_reset_on_load_and_stop(self):
        player = self.player()
        self.addCleanup(player.shutdown)
        media = self.base / "chapters.mkv"
        media.write_bytes(b"video")
        player.load(media)
        self.assertIn("chapter-list", OBSERVED_PROPERTIES)
        event = {"event": "property-change", "name": "chapter-list", "data": [
            {"time": 3.25, "title": []}, {"time": 2, "title": "x" * 300},
            {"time": 0, "title": " Opening\x00\nScene\ud800 "}, {"time": 0, "title": "Duplicate"},
            {"time": -1}, {"time": True}, {"time": "4"}, {"time": float("nan")}, {"time": float("inf")},
            {"time": 10 ** 400}, {"time": 1e100}, {"time": 90},
        ] + [None] * 500 + [{"time": 1, "title": "Ignored after the input cap"}]}
        for reset in (lambda: player.load(media), player.stop):
            self.ipcs[-1].inject(b'{"event":"property-change","name":"duration","data":60}\n')
            self.ipcs[-1].inject(json.dumps(event).encode() + b"\n")
            snapshot = wait_state(player, lambda state: state["chapters"])
            self.assertEqual(snapshot["chapters"], [
                {"start": 0, "title": "Opening  Scene"},
                {"start": 2, "title": "x" * 256},
                {"start": 3.25, "title": ""},
            ])
            reset()
            self.assertEqual(player.state()["chapters"], [])

    def test_loopback_stops_on_native_pause_eof_and_disconnect_without_http_polls(self):
        media = self.base / "movie.mp4"
        media.touch()
        stopped = threading.Event()
        capture = mock.Mock(available=True)
        capture.request_stop.side_effect = stopped.set
        capture.encode_binary_packet.return_value = b"pcm"
        with mock.patch("worldmedia_mpv_host.MpvPlayer", side_effect=self.player):
            host = MpvVideoHost(mock.Mock(), loopback=capture)
        self.addCleanup(host.shutdown)
        player = host._player
        for event in (b'{"event":"property-change","name":"pause","data":true}\n',
                      b'{"event":"end-file","reason":"eof"}\n', b""):
            with self.subTest(event=event):
                player.load(media, volume=40)
                wait_state(player, lambda s: s["playing"] and s["volume"] == 40)
                stopped.clear()
                self.assertEqual(host.audio_pcm_packet(7), b"pcm")
                capture.encode_binary_packet.assert_called_with(pid=self.processes[-1].pid, since_seq=7)
                self.ipcs[-1].inject(event)
                self.assertTrue(stopped.wait(2))
                self.assertIsNone(host.audio_pcm_packet())

    def test_eof_replacement_utf8_chunks_and_crash_recovery(self):
        player = self.player()
        self.addCleanup(player.shutdown)
        media = self.base / "movie.mp4"
        media.write_bytes(b"media")
        player.load(media)
        pipe = self.ipcs[-1]
        title = "caf\u00e9"
        message = json.dumps({"event": "property-change", "name": "track-list",
                              "data": [{"id": 1, "type": "audio", "title": title}]},
                             ensure_ascii=False).encode() + b"\n"
        split = message.index(b"\xc3") + 1
        pipe.inject(message[:split])
        pipe.inject(message[split:])
        wait_state(player, lambda state: state["audio_tracks"][0]["title"] == title)
        pipe.inject(b'{"event":"property-change","name":"eof-reached","data":true}\n')
        wait_state(player, lambda state: state["eof"])
        player.load(media)
        self.assertFalse(player.state()["eof"])
        self.processes[-1].exit(1)
        pipe.inject(b"")
        wait_state(player, lambda state: not state["running"] and state["error"] and pipe.closed)
        player.load(media)
        self.assertTrue(player.state()["running"])
        self.assertFalse(player.state()["eof"])
        self.assertEqual(len(self.processes), 2)

    def test_missing_executable_does_not_spawn(self) -> None:
        player = MpvPlayer(self.base / "missing.exe", quit_wait=0)
        with mock.patch("worldmedia_mpv_player.subprocess.Popen") as popen:
            with self.assertRaises(MpvPlayerError) as error:
                player.ensure_started()
            self.assertEqual(error.exception.code, "MPV_MISSING")
            popen.assert_not_called()
        media = self.base / "clip.mkv"
        media.write_bytes(b"clip")
        checked = validate_local_file(media)
        self.assertEqual(checked, media.resolve())


class PipeTests(unittest.TestCase):
    def test_overlapped_read_and_write_do_not_deadlock(self) -> None:
        if os.name != "nt":
            self.skipTest("named pipes are Windows-only")
        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel32.CreateNamedPipeW.argtypes = [
            wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, wintypes.DWORD,
            wintypes.DWORD, wintypes.DWORD, wintypes.DWORD, ctypes.c_void_p,
        ]
        kernel32.CreateNamedPipeW.restype = wintypes.HANDLE
        kernel32.ConnectNamedPipe.argtypes = [wintypes.HANDLE, ctypes.c_void_p]
        kernel32.ConnectNamedPipe.restype = wintypes.BOOL
        kernel32.ReadFile.argtypes = [
            wintypes.HANDLE, ctypes.c_void_p, wintypes.DWORD,
            ctypes.POINTER(wintypes.DWORD), ctypes.c_void_p,
        ]
        kernel32.ReadFile.restype = wintypes.BOOL
        kernel32.WriteFile.argtypes = [
            wintypes.HANDLE, ctypes.c_void_p, wintypes.DWORD,
            ctypes.POINTER(wintypes.DWORD), ctypes.c_void_p,
        ]
        kernel32.WriteFile.restype = wintypes.BOOL
        kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
        kernel32.CloseHandle.restype = wintypes.BOOL
        name = rf"\\.\pipe\worldmedia-mpv-test-{hashlib.sha256(os.urandom(16)).hexdigest()[:16]}"
        handle = kernel32.CreateNamedPipeW(name, PIPE_ACCESS_DUPLEX, 0, 1, 65536, 65536, 0, None)
        value = int(ctypes.cast(handle, ctypes.c_void_p).value or 0)
        self.assertNotIn(value, {0, -1, 0xFFFFFFFF, 0xFFFFFFFFFFFFFFFF})
        received: list[bytes] = []
        errors: list[tuple] = []

        def serve() -> None:
            ok = kernel32.ConnectNamedPipe(handle, None)
            if not ok and ctypes.get_last_error() not in {0, ERROR_PIPE_CONNECTED}:
                errors.append(("connect", ctypes.get_last_error()))
                return
            buffer = ctypes.create_string_buffer(4096)
            count = wintypes.DWORD(0)
            ok = kernel32.ReadFile(handle, buffer, 4096, ctypes.byref(count), None)
            if not ok:
                errors.append(("read", ctypes.get_last_error()))
                return
            received.append(buffer.raw[:count.value])
            reply = b'{"ok":true}\n'
            written = wintypes.DWORD(0)
            ok = kernel32.WriteFile(handle, reply, len(reply), ctypes.byref(written), None)
            if not ok:
                errors.append(("write", ctypes.get_last_error()))

        server = threading.Thread(target=serve, daemon=True)
        client = MpvPipeClient(name)
        result: dict[str, bytes | None] = {}
        try:
            server.start()
            client.connect(timeout=2, aborted=lambda: False)
            self.assertIsNone(client.read(0.2))
            def read_reply() -> None:
                result["data"] = client.read(3)
            reader = threading.Thread(target=read_reply, daemon=True)
            started = time.monotonic()
            reader.start()
            time.sleep(0.05)
            client.write(b"ping\n")
            reader.join(3)
            self.assertFalse(reader.is_alive())
            self.assertLess(time.monotonic() - started, 3)
            self.assertEqual(result.get("data"), b'{"ok":true}\n')
            self.assertEqual(received, [b"ping\n"])
            self.assertEqual(errors, [])
            # Closing the client must wake an outstanding read and retire both events.
            waiting = threading.Thread(target=read_reply, daemon=True)
            waiting.start()
            time.sleep(0.05)
            closing = time.monotonic()
            client.close()
            waiting.join(1)
            self.assertFalse(waiting.is_alive())
            self.assertLess(time.monotonic() - closing, 1.5)
            self.assertIsNone(client._read_event)
            self.assertIsNone(client._write_event)
        finally:
            client.close()
            kernel32.CloseHandle(handle)
            server.join(2)


class SourceEncodingTests(unittest.TestCase):
    def test_new_modules_are_ascii_crlf(self) -> None:
        root = Path(__file__).resolve().parents[1]
        for name in (
            "worldmedia_mpv.py",
            "worldmedia_mpv_player.py",
            "worldmedia_mpv_host.py",
            "worldmedia_routes_mpv.py",
            "tests_python/test_mpv.py",
            "tests_python/test_mpv_routes.py",
        ):
            data = (root / name).read_bytes()
            data.decode("ascii")
            self.assertTrue(data.endswith(b"\r\n"), name)
            self.assertNotIn(b"\n", data.replace(b"\r\n", b""), name)
