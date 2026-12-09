"""Downloadable 3D model packs (worldmedia_models3d_packs.py): the catalog,
installs checked against SHA-256 and unpacked only when every entry is safe,
updates, removal of the app's own pack folders only, cancel, and the routes.

Every download goes to a local HTTPS server that stands in for GitHub (a
connector that sends every host name to 127.0.0.1); nothing reaches the
internet."""

from __future__ import annotations

import dataclasses
import datetime
import hashlib
import http.client
import http.server
import io
import json
import os
import random
import socket
import ssl
import stat
import struct
import tempfile
import threading
import time
import unittest
import urllib.parse
import zipfile
from http import HTTPStatus
from pathlib import Path
from unittest import mock

import worldmedia_models3d as models3d
import worldmedia_models3d_packs as packs
import worldmedia_server
from worldmedia_media import MediaError, SafeConnector, resolve_target
from worldmedia_security import ApiError

HOSTS = (
    "github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
    "github-releases.githubusercontent.com",
    "evil.example",
)
CATALOG_PATH = urllib.parse.urlsplit(packs.MODELS3D_PACKS_CATALOG_URL).path


def glb(description: dict | None = None, padding: int = 0, *, noise: bool = False) -> bytes:
    """A small binary glTF: the header, a JSON chunk and `padding` bytes
    (zeros, or with `noise` bytes that do not compress)."""
    text = json.dumps(description or {"asset": {"version": "2.0"}}).encode("utf-8")
    text += b" " * ((4 - len(text) % 4) % 4)
    body = struct.pack("<II", len(text), 0x4E4F534A) + text
    if padding:
        size = padding + (4 - padding % 4) % 4
        extra = random.Random(7).randbytes(size) if noise else b"\0" * size
        body += struct.pack("<II", len(extra), 0x004E4942) + extra
    return struct.pack("<4sII", b"glTF", 2, 12 + len(body)) + body


SKULL = glb({"asset": {"version": "2.0"}, "skins": [{"joints": [0]}]}, padding=400_000, noise=True)
ROBOT = glb()
SHOWCASE_MANIFEST = {"models": [{
    "file": "aaa_head_demon_skull.glb", "title": "Demon Skull", "tags": ["horror", "head"], "rig": "mixamo",
    "animated": True,
}]}


def make_zip(entries: dict[str, bytes], *, symlinks: tuple[str, ...] = ()) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as bundle:
        for name, data in entries.items():
            info = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            mode = (stat.S_IFLNK | 0o777) if name in symlinks else (stat.S_IFREG | 0o644)
            info.external_attr = mode << 16
            bundle.writestr(info, data)
    return buffer.getvalue()


def showcase_zip(**extra: bytes) -> bytes:
    entries = {
        "manifest.json": json.dumps(SHOWCASE_MANIFEST).encode("utf-8"),
        "aaa_head_demon_skull.glb": SKULL,
        "plain_robot.glb": ROBOT,
    }
    entries.update(extra)
    return make_zip(entries)


def make_certificate(directory: Path) -> tuple[Path, Path]:
    """A short-lived self-signed certificate for the stand-in hosts."""
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.x509.oid import NameOID

    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "worldmedia packs test")])
    now = datetime.datetime.now(datetime.timezone.utc)
    certificate = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - datetime.timedelta(days=1))
        .not_valid_after(now + datetime.timedelta(days=2))
        .add_extension(x509.SubjectAlternativeName([x509.DNSName(host) for host in HOSTS]), critical=False)
        .add_extension(x509.BasicConstraints(ca=True, path_length=None), critical=True)
        .sign(key, hashes.SHA256())
    )
    cert_path = directory / "cert.pem"
    key_path = directory / "key.pem"
    cert_path.write_bytes(certificate.public_bytes(serialization.Encoding.PEM))
    key_path.write_bytes(key.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption(),
    ))
    return cert_path, key_path


def serve_body(data: bytes, *, status: int = 200, gate: threading.Event | None = None, before_gate: int = 0):
    def respond(handler) -> None:
        handler.send_response(status)
        handler.send_header("Content-Type", "application/octet-stream")
        handler.send_header("Content-Length", str(len(data)))
        handler.end_headers()
        try:
            if gate is not None:
                handler.wfile.write(data[:before_gate])
                handler.wfile.flush()
                gate.wait(20)
                handler.wfile.write(data[before_gate:])
            else:
                handler.wfile.write(data)
            handler.wfile.flush()
        except OSError:
            handler.close_connection = True
    return respond


def serve_redirect(location: str, status: int = 302):
    def respond(handler) -> None:
        handler.send_response(status)
        handler.send_header("Location", location)
        handler.send_header("Content-Length", "0")
        handler.end_headers()
    return respond


class MockGithub:
    """An HTTPS server on 127.0.0.1 answering for every stand-in host by its
    Host header."""

    def __init__(self, context: ssl.SSLContext) -> None:
        self.routes: dict[str, object] = {}
        self.requests: list[str] = []
        outer = self

        class Handler(http.server.BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, *_args) -> None:
                return None

            def do_GET(self) -> None:
                host = (self.headers.get("Host") or "").rsplit(":", 1)[0]
                key = host + self.path
                outer.requests.append(key)
                route = outer.routes.get(key)
                if route is None:
                    self.send_response(404)
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
                route(self)

        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.daemon_threads = True
        self.server.socket = context.wrap_socket(self.server.socket, server_side=True)
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def close(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=5)


class LocalConnector(SafeConnector):
    """The real connector (TLS checked against the test certificate, the
    packs module's host policy on every hop, redirects), with every host
    name sent to the local stand-in server."""

    def __init__(self, port: int, context: ssl.SSLContext) -> None:
        super().__init__(
            ssl_context=context, target_policy=packs.pack_target_allowed,
            connect_timeout=3, header_timeout=10, idle_timeout=10,
        )
        self.port = port

    def resolve(self, url: str):
        target = resolve_target(
            url, lambda _host, port: [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("127.0.0.1", port))],
            lambda _address: True,
        )
        return dataclasses.replace(target, port=self.port, ip="127.0.0.1", addresses=("127.0.0.1",))


class OfflineConnector(SafeConnector):
    def resolve(self, url: str):
        raise MediaError(HTTPStatus.BAD_GATEWAY, "MEDIA_DNS_FAILED", "Media host could not be resolved.", True)


_FIXTURE: dict = {}


def setUpModule() -> None:
    try:
        import cryptography  # noqa: F401
    except ImportError:  # pragma: no cover - the dev setup has it
        raise unittest.SkipTest("the cryptography package is needed to make a test certificate")
    temporary = tempfile.TemporaryDirectory()
    cert, key = make_certificate(Path(temporary.name))
    server_context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    server_context.load_cert_chain(cert, key)
    client_context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    client_context.load_verify_locations(cafile=str(cert))
    _FIXTURE.update(temporary=temporary, github=MockGithub(server_context), client_context=client_context)


def tearDownModule() -> None:
    if _FIXTURE:
        _FIXTURE["github"].close()
        _FIXTURE["temporary"].cleanup()


class PackFixture:
    """Shared helpers: a fresh 3D folder, the stand-in GitHub and a manager."""

    def setUp(self) -> None:  # type: ignore[override]
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.base = Path(temporary.name).resolve()
        self.root = self.base / "WorldMediaWindows-data" / "models3d-packs"
        self.user_root = self.base / "WorldMediaWindows-data" / "models3d"
        self.github: MockGithub = _FIXTURE["github"]
        self.github.routes.clear()
        self.github.requests.clear()
        self.gates: list[threading.Event] = []
        self.addCleanup(lambda: [gate.set() for gate in self.gates])
        self.manager = self.new_manager()

    def connector(self) -> LocalConnector:
        return LocalConnector(self.github.port, _FIXTURE["client_context"])

    def new_manager(self, **kwargs) -> packs.Model3dPackManager:
        kwargs.setdefault("connector", self.connector())
        manager = packs.Model3dPackManager(lambda: self.root, **kwargs)
        self.addCleanup(manager.close, 10)
        return manager

    def gate(self) -> threading.Event:
        gate = threading.Event()
        self.gates.append(gate)
        return gate

    def pack_entry(self, data: bytes, *, pack_id: str = "aaa-showcase", folder: str = "aaa_showcase",
                   version: str = "1.0.0", sha: str | None = None, count: int = 2, redirect: str | None = None,
                   gate: threading.Event | None = None, before_gate: int = 0) -> dict:
        """Publishes a pack zip on the stand-in release (github.com redirects
        to objects.githubusercontent.com) and returns its catalog entry."""
        asset = f"{pack_id}-{version}.zip"
        download_path = urllib.parse.urlsplit(packs.PACK_DOWNLOAD_PREFIX + asset).path
        storage = f"/assets/{pack_id}/{version}"
        self.github.routes["github.com" + download_path] = serve_redirect(
            redirect or f"https://objects.githubusercontent.com{storage}")
        self.github.routes["objects.githubusercontent.com" + storage] = serve_body(
            data, gate=gate, before_gate=before_gate)
        return {
            "id": pack_id, "folder": folder, "title": f"{pack_id} title", "description": "Some models.",
            "version": version, "count": count, "bytes": len(data), "unpackedBytes": 1000,
            "sha256": sha or hashlib.sha256(data).hexdigest(), "asset": asset,
            "url": packs.PACK_DOWNLOAD_PREFIX + asset, "preview": ["Demon Skull"],
        }

    def publish(self, *entries: dict, raw: bytes | None = None) -> None:
        """The catalog: github.com redirects to release-assets.githubusercontent.com."""
        body = raw if raw is not None else json.dumps({"version": 1, "packs": list(entries)}).encode("utf-8")
        self.github.routes["github.com" + CATALOG_PATH] = serve_redirect(
            "https://release-assets.githubusercontent.com/assets/packs.json")
        self.github.routes["release-assets.githubusercontent.com/assets/packs.json"] = serve_body(body)

    def catalog_requests(self) -> int:
        return self.github.requests.count("github.com" + CATALOG_PATH)

    def wait_job(self, manager: packs.Model3dPackManager | None = None, timeout: float = 30.0) -> dict:
        manager = manager or self.manager
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            job = manager.job_snapshot()
            if job["state"] != "running":
                thread = manager._thread
                if thread is not None:
                    thread.join(5)
                return job
            time.sleep(0.02)
        self.fail(f"the pack job did not finish: {manager.job_snapshot()}")

    def wait_for(self, condition, timeout: float = 15.0) -> None:
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            if condition():
                return
            time.sleep(0.01)
        self.fail("timed out")

    def install(self, entry: dict, manager: packs.Model3dPackManager | None = None) -> dict:
        manager = manager or self.manager
        job = manager.start_install(entry["id"])
        self.assertEqual(job["state"], "running")
        return self.wait_job(manager)

    def hidden_leftovers(self) -> list[str]:
        return sorted(name for name in os.listdir(self.root) if name.startswith(".")) if self.root.exists() else []

    def make_managed(self, folder: str, pack_id: str, version: str = "1.0.0", marker_folder: str | None = None) -> Path:
        path = self.root / folder
        path.mkdir(parents=True)
        (path / "robot.glb").write_bytes(ROBOT)
        (path / packs.PACK_MARKER_FILENAME).write_text(json.dumps({
            "id": pack_id, "folder": marker_folder or folder, "version": version, "title": "Managed", "count": 1,
            "sha256": "0" * 64, "installedAt": "2026-12-01T00:00:00Z",
        }), encoding="utf-8")
        return path

    def expect_api_error(self, status: int, code: str, function, *args):
        with self.assertRaises(ApiError) as caught:
            function(*args)
        self.assertEqual((caught.exception.status, caught.exception.code), (status, code))


class CatalogTests(PackFixture, unittest.TestCase):
    def test_the_catalog_keeps_valid_packs_only(self) -> None:
        good = self.pack_entry(showcase_zip())
        good["preview"] = [f"Model {index}" for index in range(12)] + [7]
        bad = []
        for field, value in (
            ("id", "Bad ID"), ("id", "-lead"), ("id", "a" * 62), ("folder", "con"), ("folder", "Upper"),
            ("folder", "../up"), ("folder", "has space"), ("title", ""), ("title", 5), ("description", None),
            ("version", "1 0"), ("version", ""), ("count", -1), ("count", True), ("count", packs.MAX_PACK_FILES + 1),
            ("bytes", 0), ("bytes", packs.MAX_PACK_ZIP_BYTES + 1), ("unpackedBytes", "1"), ("sha256", "ab"),
            ("sha256", "G" * 64), ("asset", "../x.zip"), ("asset", "x.exe"), ("preview", "text"),
            ("url", "https://evil.example/aivrar/Open-Media-Explorer/releases/download/models3d-packs/x.zip"),
            ("url", "http://github.com/aivrar/Open-Media-Explorer/releases/download/models3d-packs/x.zip"),
            ("url", "https://github.com/someone/else/releases/download/models3d-packs/x.zip"),
            ("url", "https://github.com:8443/aivrar/Open-Media-Explorer/releases/download/models3d-packs/x.zip"),
            ("url", "https://github.com/aivrar/Open-Media-Explorer/releases/download/models3d-packs/x.zip?a=1"),
            ("url", "https://user@github.com/aivrar/Open-Media-Explorer/releases/download/models3d-packs/x.zip"),
            ("url", "https://github.com/aivrar/Open-Media-Explorer/releases/download/models3d-packs/other.zip"),
        ):
            entry = dict(good, id=f"bad-{len(bad)}", folder=f"bad_{len(bad)}", asset="x.zip",
                         url=packs.PACK_DOWNLOAD_PREFIX + "x.zip")
            entry[field] = value
            bad.append(entry)
        duplicate_id = dict(good, folder="other_folder")
        duplicate_folder = dict(good, id="other-id")
        self.publish(*bad, good, duplicate_id, duplicate_folder, "not a pack", None)
        result = self.manager.get_catalog()
        self.assertEqual([pack["id"] for pack in result["packs"]], ["aaa-showcase"])
        pack = result["packs"][0]
        self.assertEqual(pack["preview"], [f"Model {index}" for index in range(8)])
        self.assertEqual((pack["installed"], pack["installedVersion"], pack["updateAvailable"], pack["folderInUse"]),
                         (False, "", False, False))
        self.assertEqual((result["offline"], result["catalogError"], result["installed"]), (False, "", []))
        self.assertEqual(result["job"]["state"], "idle")
        self.assertEqual(packs.MODELS3D_PACKS_DIRNAME, "models3d-packs")
        self.assertEqual(packs.models3d_packs_dir(self.base / "data"), self.base / "data" / "models3d-packs")
        self.assertFalse(self.root.exists(), "reading the catalog never makes the packs folder")

    def test_the_catalog_is_cached_for_ten_minutes_unless_refreshed(self) -> None:
        now = [1000.0]
        manager = self.new_manager(clock=lambda: now[0])
        self.publish(self.pack_entry(showcase_zip()))
        self.assertEqual(len(manager.get_catalog()["packs"]), 1)
        self.assertEqual(self.catalog_requests(), 1)
        now[0] += packs.PACK_CATALOG_CACHE_SECONDS - 1
        manager.get_catalog()
        manager.status()
        self.assertEqual(self.catalog_requests(), 1, "cached")
        manager.get_catalog(refresh=True)
        self.assertEqual(self.catalog_requests(), 2, "refresh=1 asks again")
        now[0] += packs.PACK_CATALOG_CACHE_SECONDS + 1
        manager.get_catalog()
        self.assertEqual(self.catalog_requests(), 3, "an old copy is asked for again")

    def test_offline_still_shows_installed_packs(self) -> None:
        self.make_managed("old_pack", "old-pack", "2.0.0")
        (self.root / "my_models").mkdir()
        (self.root / "my_models" / "mine.glb").write_bytes(ROBOT)
        manager = self.new_manager(connector=OfflineConnector(target_policy=packs.pack_target_allowed))
        result = manager.get_catalog()
        self.assertTrue(result["offline"])
        self.assertTrue(result["catalogError"])
        self.assertEqual(result["packs"], [])
        self.assertEqual([(entry["id"], entry["folder"], entry["version"]) for entry in result["installed"]],
                         [("old-pack", "old_pack", "2.0.0")])
        self.assertEqual(manager.status()["installed"], result["installed"])
        self.expect_api_error(503, "PACK_CATALOG_UNAVAILABLE", manager.start_install, "old-pack")
        # A failed refresh keeps the last good copy.
        self.publish(self.pack_entry(showcase_zip()))
        self.assertEqual(len(self.manager.get_catalog()["packs"]), 1)
        self.github.routes.clear()
        result = self.manager.get_catalog(refresh=True)
        self.assertEqual(len(result["packs"]), 1)
        self.assertIn("404", result["catalogError"])
        self.assertFalse(result["offline"])

    def test_a_catalog_redirected_off_github_or_to_http_is_refused(self) -> None:
        for location in ("https://evil.example/packs.json", "http://objects.githubusercontent.com/packs.json",
                         "https://github.com:8443/packs.json"):
            with self.subTest(location=location):
                self.github.routes["github.com" + CATALOG_PATH] = serve_redirect(location)
                result = self.manager.get_catalog(refresh=True)
                self.assertEqual(result["packs"], [])
                self.assertTrue(result["catalogError"])
                self.assertNotIn("evil.example/packs.json", self.github.requests)
        self.publish(raw=b"{not json")
        self.assertIn("not valid", self.manager.get_catalog(refresh=True)["catalogError"])
        self.publish(self.pack_entry(showcase_zip()))
        with mock.patch.object(packs, "MAX_CATALOG_BYTES", 64):
            self.assertIn("too large", self.manager.get_catalog(refresh=True)["catalogError"])

    def test_download_addresses_are_strict(self) -> None:
        prefix = packs.PACK_DOWNLOAD_PREFIX
        self.assertEqual(packs.safe_pack_download_url(prefix + "a.zip", "a.zip"), prefix + "a.zip")
        for url, asset in (
            (prefix + "a.zip", "b.zip"), (prefix + "../a.zip", "../a.zip"), (prefix + "a%2e.zip", "a%2e.zip"),
            (prefix + "a.zip#x", "a.zip"), (prefix.replace("https", "http") + "a.zip", "a.zip"),
            (prefix + "sub/a.zip", "sub/a.zip"), (prefix + "a.exe", "a.exe"), (None, "a.zip"),
        ):
            self.assertIsNone(packs.safe_pack_download_url(url, asset), url)
        allowed = resolve_target("https://objects.githubusercontent.com/x", lambda h, p: [(0, 0, 0, "", ("1.1.1.1", p))])
        self.assertTrue(packs.pack_target_allowed(allowed))
        for url in ("http://github.com/x", "https://evil.example/x", "https://api.github.com/x",
                    "https://github.com:444/x"):
            target = resolve_target(url, lambda h, p: [(0, 0, 0, "", ("1.1.1.1", p))])
            self.assertFalse(packs.pack_target_allowed(target), url)


class InstallTests(PackFixture, unittest.TestCase):
    def test_a_pack_is_downloaded_verified_unpacked_and_listed_with_its_titles(self) -> None:
        data = showcase_zip()
        entry = self.pack_entry(data)
        self.publish(entry)
        self.assertFalse(self.root.exists())
        updates: list[dict] = []
        real_set_job = self.manager._set_job

        def spy(**fields) -> None:
            updates.append(dict(fields))
            real_set_job(**fields)

        self.manager._set_job = spy
        job = self.install(entry)
        self.assertEqual(job["state"], "done", job)
        self.assertEqual((job["packId"], job["phase"], job["downloaded"], job["total"], job["percent"], job["error"]),
                         ("aaa-showcase", "extracting", len(data), len(data), 100.0, ""))
        downloaded = [update["downloaded"] for update in updates if "downloaded" in update]
        self.assertGreater(len(downloaded), 2, "progress is reported while downloading")
        self.assertEqual(downloaded, sorted(downloaded))
        self.assertEqual(downloaded[-1], len(data))
        phases = [update["phase"] for update in updates if "phase" in update]
        self.assertEqual(phases, ["verifying", "extracting"])
        self.assertIn("objects.githubusercontent.com/assets/aaa-showcase/1.0.0", self.github.requests)
        folder = self.root / "aaa_showcase"
        self.assertEqual(sorted(os.listdir(folder)), sorted([
            packs.PACK_MARKER_FILENAME, "aaa_head_demon_skull.glb", "manifest.json", "plain_robot.glb"]))
        self.assertEqual((folder / "aaa_head_demon_skull.glb").read_bytes(), SKULL)
        marker = json.loads((folder / packs.PACK_MARKER_FILENAME).read_text(encoding="utf-8"))
        self.assertEqual({key: marker[key] for key in ("id", "folder", "version", "title", "count", "sha256")}, {
            "id": "aaa-showcase", "folder": "aaa_showcase", "version": "1.0.0", "title": "aaa-showcase title",
            "count": 2, "sha256": entry["sha256"]})
        self.assertRegex(marker["installedAt"], r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$")
        self.assertEqual(self.hidden_leftovers(), [], "no download or staging files are left")
        models = models3d.build_user_models3d_manifest(self.root)["models"]
        self.assertEqual(models, [
            {"id": "user3d:aaa_showcase/aaa_head_demon_skull.glb", "title": "Demon Skull",
             "file": "aaa_showcase/aaa_head_demon_skull.glb", "tags": ["horror", "head"], "animated": True,
             "folder": "aaa_showcase", "rig": "mixamo"},
            {"id": "user3d:aaa_showcase/plain_robot.glb", "title": "Plain Robot", "file": "aaa_showcase/plain_robot.glb",
             "tags": [], "animated": False, "folder": "aaa_showcase"},
        ])
        catalog = self.manager.get_catalog()
        self.assertEqual((catalog["packs"][0]["installed"], catalog["packs"][0]["installedVersion"],
                          catalog["packs"][0]["updateAvailable"]), (True, "1.0.0", False))
        self.assertEqual([item["id"] for item in catalog["installed"]], ["aaa-showcase"])

    def test_an_update_replaces_the_managed_folder(self) -> None:
        self.publish(self.pack_entry(showcase_zip()))
        self.assertEqual(self.install(self.manager.get_catalog()["packs"][0])["state"], "done")
        (self.root / "aaa_showcase" / "plain_robot.glb").write_bytes(ROBOT)
        newer = self.pack_entry(make_zip({"new_model.glb": ROBOT, "aaa_head_demon_skull.glb": ROBOT}), version="2.0.0")
        self.publish(newer)
        catalog = self.manager.get_catalog(refresh=True)
        self.assertEqual((catalog["packs"][0]["installedVersion"], catalog["packs"][0]["updateAvailable"]),
                         ("1.0.0", True))
        self.assertEqual(self.install(newer)["state"], "done")
        folder = self.root / "aaa_showcase"
        self.assertEqual(sorted(os.listdir(folder)),
                         sorted([packs.PACK_MARKER_FILENAME, "aaa_head_demon_skull.glb", "new_model.glb"]))
        self.assertEqual((folder / "aaa_head_demon_skull.glb").read_bytes(), ROBOT)
        self.assertEqual(packs.read_pack_marker(folder, "aaa_showcase")["version"], "2.0.0")
        self.assertEqual(self.hidden_leftovers(), [])
        catalog = self.manager.get_catalog()
        self.assertEqual((catalog["packs"][0]["installedVersion"], catalog["packs"][0]["updateAvailable"]),
                         ("2.0.0", False))

    def test_remove_deletes_only_the_managed_pack(self) -> None:
        entry = self.pack_entry(showcase_zip())
        self.publish(entry)
        self.root.mkdir(parents=True)
        (self.root / "my_robot.glb").write_bytes(ROBOT)
        (self.root / "my_stuff").mkdir()
        (self.root / "my_stuff" / "a.glb").write_bytes(ROBOT)
        (self.root / "manifest.json").write_text(json.dumps({"models": []}), encoding="utf-8")
        self.assertEqual(self.install(entry)["state"], "done")
        result = self.manager.remove_pack("aaa-showcase")
        self.assertEqual(result, {"removed": "aaa-showcase", "installed": []})
        self.assertEqual(sorted(os.listdir(self.root)), ["manifest.json", "my_robot.glb", "my_stuff"])
        self.assertEqual((self.root / "my_stuff" / "a.glb").read_bytes(), ROBOT)
        self.expect_api_error(404, "PACK_NOT_INSTALLED", self.manager.remove_pack, "aaa-showcase")
        self.expect_api_error(400, "INVALID_PACK_ID", self.manager.remove_pack, "../my_stuff")
        self.expect_api_error(400, "INVALID_PACK_ID", self.manager.remove_pack, None)

    def test_a_users_own_folder_is_never_replaced_or_removed(self) -> None:
        entry = self.pack_entry(showcase_zip())
        self.publish(entry)
        mine = self.root / "aaa_showcase"
        mine.mkdir(parents=True)
        (mine / "mine.glb").write_bytes(ROBOT)
        self.assertTrue(self.manager.get_catalog()["packs"][0]["folderInUse"])
        self.expect_api_error(409, "PACK_FOLDER_IN_USE", self.manager.start_install, "aaa-showcase")
        self.assertNotIn("objects.githubusercontent.com/assets/aaa-showcase/1.0.0", self.github.requests)
        self.expect_api_error(404, "PACK_NOT_INSTALLED", self.manager.remove_pack, "aaa-showcase")
        # A marker for another pack, or one copied from another folder, does not make it this pack's.
        (mine / packs.PACK_MARKER_FILENAME).write_text(json.dumps(
            {"id": "other-pack", "folder": "aaa_showcase", "version": "1"}), encoding="utf-8")
        self.expect_api_error(409, "PACK_FOLDER_IN_USE", self.manager.start_install, "aaa-showcase")
        self.expect_api_error(404, "PACK_NOT_INSTALLED", self.manager.remove_pack, "aaa-showcase")
        (mine / packs.PACK_MARKER_FILENAME).write_text(json.dumps(
            {"id": "aaa-showcase", "folder": "somewhere_else", "version": "1"}), encoding="utf-8")
        self.expect_api_error(409, "PACK_FOLDER_IN_USE", self.manager.start_install, "aaa-showcase")
        self.expect_api_error(404, "PACK_NOT_INSTALLED", self.manager.remove_pack, "aaa-showcase")
        self.assertEqual(sorted(os.listdir(mine)), [packs.PACK_MARKER_FILENAME, "mine.glb"])
        # A file where the folder would go is refused too.
        (mine / packs.PACK_MARKER_FILENAME).unlink()
        (mine / "mine.glb").unlink()
        mine.rmdir()
        mine.write_bytes(b"a file")
        self.expect_api_error(409, "PACK_UNSAFE_TARGET", self.manager.start_install, "aaa-showcase")
        self.assertEqual(mine.read_bytes(), b"a file")

    def test_a_folder_made_during_the_download_is_not_replaced(self) -> None:
        gate = self.gate()
        data = showcase_zip()
        entry = self.pack_entry(data, gate=gate, before_gate=200_000)
        self.publish(entry)
        self.manager.start_install("aaa-showcase")
        self.wait_for(lambda: self.manager.job_snapshot()["downloaded"] > 0)
        mine = self.root / "aaa_showcase"
        mine.mkdir()
        (mine / "mine.glb").write_bytes(ROBOT)
        gate.set()
        job = self.wait_job()
        self.assertEqual((job["state"], job["errorCode"]), ("error", "PACK_FOLDER_IN_USE"))
        self.assertEqual(os.listdir(mine), ["mine.glb"])
        self.assertEqual(self.hidden_leftovers(), [])

    def test_a_checksum_mismatch_is_refused_and_cleaned_up(self) -> None:
        entry = self.pack_entry(showcase_zip(), sha="0" * 64)
        self.publish(entry)
        job = self.install(entry)
        self.assertEqual((job["state"], job["errorCode"], job["phase"]), ("error", "PACK_CHECKSUM_MISMATCH", "verifying"))
        self.assertTrue(job["error"])
        self.assertEqual(os.listdir(self.root), [])

    def test_unsafe_archives_are_refused_before_anything_is_kept(self) -> None:
        big = glb(padding=4096)
        cases = [
            ("zip slip", make_zip({"../evil.glb": ROBOT, "a.glb": ROBOT}), {}, "PACK_ARCHIVE_REJECTED"),
            ("deep zip slip", make_zip({"a.glb": ROBOT, "x/../../evil.glb": ROBOT}), {}, "PACK_ARCHIVE_REJECTED"),
            ("absolute", make_zip({"/evil.glb": ROBOT}), {}, "PACK_ARCHIVE_REJECTED"),
            ("drive", make_zip({"C:evil.glb": ROBOT}), {}, "PACK_ARCHIVE_REJECTED"),
            ("executable", make_zip({"a.glb": ROBOT, "evil.exe": b"MZ" + b"\0" * 64}), {}, "PACK_ARCHIVE_REJECTED"),
            ("nested", make_zip({"sub/a.glb": ROBOT}), {}, "PACK_ARCHIVE_REJECTED"),
            ("folder entry", make_zip({"a.glb": ROBOT, "sub/": b""}), {}, "PACK_ARCHIVE_REJECTED"),
            ("symbolic link", make_zip({"a.glb": ROBOT, "link.glb": b"../../secret.glb"}, symlinks=("link.glb",)),
             {}, "PACK_ARCHIVE_REJECTED"),
            ("hidden", make_zip({"a.glb": ROBOT, ".worldmedia-pack.json": b"{}"}), {}, "PACK_ARCHIVE_REJECTED"),
            ("reserved", make_zip({"aux.glb": ROBOT}), {}, "PACK_ARCHIVE_REJECTED"),
            ("fake model", make_zip({"a.glb": ROBOT, "fake.glb": b"NOPE" + b"\0" * 64}), {}, "PACK_ARCHIVE_REJECTED"),
            ("too small", make_zip({"tiny.glb": b"glTF\x02\0\0\0"}), {}, "PACK_ARCHIVE_REJECTED"),
            ("oversized model", make_zip({"big.glb": big}), {"MAX_MODEL3D_FILE_BYTES": 1024}, "PACK_ARCHIVE_REJECTED"),
            ("zip bomb", make_zip({"a.glb": big, "b.glb": big}), {"MAX_PACK_UNPACKED_BYTES": 6000},
             "PACK_ARCHIVE_REJECTED"),
            ("too many files", make_zip({"a.glb": ROBOT, "b.glb": ROBOT, "c.glb": ROBOT}), {"MAX_PACK_FILES": 2},
             "PACK_ARCHIVE_REJECTED"),
            ("duplicate", make_zip({"a.glb": ROBOT, "A.glb": ROBOT}), {}, "PACK_ARCHIVE_REJECTED"),
            ("bad manifest", make_zip({"a.glb": ROBOT, "manifest.json": b"{oops"}), {}, "PACK_ARCHIVE_REJECTED"),
            ("manifest not an object", make_zip({"a.glb": ROBOT, "manifest.json": b"[]"}), {}, "PACK_ARCHIVE_REJECTED"),
            ("no models", make_zip({"manifest.json": b"{}"}), {}, "PACK_ARCHIVE_REJECTED"),
            ("not a zip", b"PK\x03\x04 this is not really a zip archive", {}, "PACK_ARCHIVE_INVALID"),
        ]
        for label, data, limits, code in cases:
            with self.subTest(label):
                self.github.routes.clear()
                entry = self.pack_entry(data, count=1)
                self.publish(entry)
                manager = self.new_manager()
                patches = []
                for name, value in limits.items():
                    module = models3d if name == "MAX_MODEL3D_FILE_BYTES" else packs
                    patches.append(mock.patch.object(module, name, value))
                for patch in patches:
                    patch.start()
                try:
                    job = self.install(entry, manager)
                finally:
                    for patch in patches:
                        patch.stop()
                self.assertEqual((job["state"], job["errorCode"]), ("error", code), job)
                self.assertEqual(os.listdir(self.root), [], "nothing is kept")
                self.assertFalse((self.base / "evil.glb").exists())
                self.assertFalse((self.base / "WorldMediaWindows-data" / "evil.glb").exists())

    def test_a_download_sent_off_github_is_refused(self) -> None:
        for location in ("https://evil.example/assets/pack.zip", "http://objects.githubusercontent.com/assets/x",
                         "https://api.github.com/assets/x"):
            with self.subTest(location=location):
                self.github.routes.clear()
                self.github.requests.clear()
                data = showcase_zip()
                entry = self.pack_entry(data, redirect=location)
                self.github.routes["evil.example/assets/pack.zip"] = serve_body(data)
                self.publish(entry)
                manager = self.new_manager()
                job = self.install(entry, manager)
                self.assertEqual((job["state"], job["errorCode"]), ("error", "PACK_URL_REJECTED"))
                self.assertNotIn("evil.example/assets/pack.zip", self.github.requests)
                self.assertEqual(os.listdir(self.root), [])
        # A catalog entry is used only through its checked address.
        entry = self.pack_entry(showcase_zip())
        manager = self.new_manager()
        tampered = dict(entry, url="https://evil.example/x.zip")
        manager._catalog_packs = [packs.parse_pack(entry)]
        manager._catalog_at = time.monotonic()
        manager._catalog_packs[0]["url"] = tampered["url"]
        job = self.install(entry, manager)
        self.assertEqual((job["state"], job["errorCode"]), ("error", "PACK_URL_REJECTED"))

    def test_cancel_mid_download_removes_the_partial_file(self) -> None:
        self.assertEqual(self.manager.cancel_install()["state"], "idle", "cancel while idle changes nothing")
        gate = self.gate()
        entry = self.pack_entry(showcase_zip(), gate=gate, before_gate=200_000)
        self.publish(entry)
        self.manager.start_install("aaa-showcase")
        self.wait_for(lambda: self.manager.job_snapshot()["downloaded"] > 0)
        parts = list((self.root / packs.PACK_DOWNLOADS_DIRNAME).iterdir())
        self.assertEqual(len(parts), 1, "the download goes to a temporary file")
        snapshot = self.manager.cancel_install()
        self.assertEqual((snapshot["state"], snapshot["cancelling"]), ("running", True))
        gate.set()
        job = self.wait_job()
        self.assertEqual((job["state"], job["cancelling"], job["error"]), ("cancelled", False, ""))
        self.assertEqual(os.listdir(self.root), [], "the partial download is deleted")
        self.assertEqual(self.manager.cancel_install()["state"], "cancelled")

    def test_one_install_at_a_time(self) -> None:
        gate = self.gate()
        entry = self.pack_entry(showcase_zip(), gate=gate, before_gate=200_000)
        other = self.pack_entry(make_zip({"a.glb": ROBOT}), pack_id="other-pack", folder="other_pack", count=1)
        self.publish(entry, other)
        self.expect_api_error(404, "PACK_NOT_FOUND", self.manager.start_install, "no-such-pack")
        self.expect_api_error(400, "INVALID_PACK_ID", self.manager.start_install, "Bad Id")
        self.expect_api_error(400, "INVALID_PACK_ID", self.manager.start_install, 5)
        self.assertFalse(self.root.exists(), "a refused install makes nothing")
        self.manager.start_install("aaa-showcase")
        self.expect_api_error(409, "PACK_BUSY", self.manager.start_install, "other-pack")
        self.expect_api_error(409, "PACK_BUSY", self.manager.remove_pack, "aaa-showcase")
        gate.set()
        self.assertEqual(self.wait_job()["state"], "done")
        self.assertEqual(self.install(other)["state"], "done")
        self.assertEqual([item["id"] for item in self.manager.status()["installed"]], ["aaa-showcase", "other-pack"])

    def test_installed_packs_ignore_links_junctions_and_hidden_folders(self) -> None:
        self.make_managed("real_pack", "real-pack")
        self.make_managed("copied_pack", "real-pack-copy", marker_folder="real_pack")
        self.make_managed(".hidden_pack", "hidden-pack")
        twin = self.make_managed("twin_pack", "real-pack")
        installed = packs.installed_packs(self.root)
        self.assertEqual([(item["id"], item["folder"]) for item in installed], [("real-pack", "real_pack")])
        for name in os.listdir(twin):
            (twin / name).unlink()
        twin.rmdir()
        real_lstat = os.lstat

        def faked(name: str, extra: dict):
            def fake_lstat(path, *args, **kwargs):
                info = real_lstat(path, *args, **kwargs)
                if Path(path).name == name:
                    return os.stat_result(list(info), extra)
                return info
            return fake_lstat

        with mock.patch.object(packs.os, "lstat", faked("real_pack", {"st_reparse_tag": 0xA0000003})):
            self.assertEqual(packs.installed_packs(self.root), [], "a junction folder is not a pack")
            self.expect_api_error(404, "PACK_NOT_INSTALLED", self.manager.remove_pack, "real-pack")
        with mock.patch.object(packs.os, "lstat", faked(packs.PACK_MARKER_FILENAME, {"st_reparse_tag": 0xA000000C})):
            self.assertEqual(packs.installed_packs(self.root), [], "a linked marker does not count")
        self.assertTrue((self.root / "real_pack" / "robot.glb").exists())
        self.assertEqual(packs.installed_packs(self.base / "missing"), [])
        self.assertFalse((self.base / "missing").exists())


class RouteTests(PackFixture, unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.server = worldmedia_server.ThreadingServer(("127.0.0.1", 0), worldmedia_server.WorldMediaHandler)
        cls.port = cls.server.server_port
        cls.origin = f"http://127.0.0.1:{cls.port}"
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=2)

    def setUp(self) -> None:
        super().setUp()
        with worldmedia_server._rate_lock:
            worldmedia_server._rate_log.clear()
        patcher = mock.patch.object(worldmedia_server, "MODELS3D_PACKS_DIR", self.root)
        patcher.start()
        self.addCleanup(patcher.stop)
        user_patcher = mock.patch.object(worldmedia_server, "MODELS3D_DIR", self.user_root)
        user_patcher.start()
        self.addCleanup(user_patcher.stop)
        self.token = worldmedia_server.SESSION_TOKEN

    def use_test_manager(self) -> None:
        patcher = mock.patch.object(worldmedia_server, "MODELS3D_PACKS", self.manager)
        patcher.start()
        self.addCleanup(patcher.stop)

    def request(self, method: str, path: str, headers: dict[str, str] | None = None, body: object = None):
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=30)
        connection.putrequest(method, path, skip_host=True, skip_accept_encoding=True)
        connection.putheader("Host", f"127.0.0.1:{self.port}")
        data = b""
        if body is not None:
            data = body if isinstance(body, bytes) else json.dumps(body).encode("utf-8")
            connection.putheader("Content-Type", "application/json")
            connection.putheader("Content-Length", str(len(data)))
        for name, value in (headers or {}).items():
            connection.putheader(name, value)
        connection.endheaders(data or None)
        response = connection.getresponse()
        payload = response.read()
        connection.close()
        if (response.getheader("Content-Type") or "").startswith("application/json") and payload:
            return response, json.loads(payload)
        return response, payload

    def headers(self, **overrides: str) -> dict[str, str]:
        headers = {"Origin": self.origin, "X-WorldMedia-Token": self.token}
        headers.update(overrides)
        return {name: value for name, value in headers.items() if value}

    def test_status_follows_the_servers_3d_folder_without_network(self) -> None:
        response, payload = self.request("GET", "/api/v1/models3d-packs/status", self.headers())
        self.assertEqual(response.status, 200)
        self.assertEqual(payload["data"]["installed"], [])
        self.assertIn(payload["data"]["job"]["state"], packs.JOB_STATES)
        self.assertFalse(self.root.exists(), "status never makes the 3D folder")
        self.make_managed("old_pack", "old-pack", "3.1")
        response, payload = self.request("GET", "/api/v1/models3d-packs/status", self.headers())
        self.assertEqual([(item["id"], item["version"]) for item in payload["data"]["installed"]], [("old-pack", "3.1")])
        self.assertEqual(self.github.requests, [])

    def test_routes_are_checked_like_other_control_routes(self) -> None:
        self.use_test_manager()
        routes = (
            ("GET", "/api/v1/models3d-packs/catalog", None),
            ("GET", "/api/v1/models3d-packs/status", None),
            ("POST", "/api/v1/models3d-packs/install", {"id": "aaa-showcase"}),
            ("POST", "/api/v1/models3d-packs/cancel", {}),
            ("POST", "/api/v1/models3d-packs/remove", {"id": "aaa-showcase"}),
        )
        for method, path, body in routes:
            for headers, code in (
                (self.headers(**{"X-WorldMedia-Token": ""}), "INVALID_TOKEN"),
                (self.headers(**{"X-WorldMedia-Token": "wrong"}), "INVALID_TOKEN"),
                (self.headers(Origin="http://evil.example"), "INVALID_ORIGIN"),
            ):
                response, payload = self.request(method, path, headers, body)
                self.assertEqual((response.status, payload["error"]["code"]), (403, code), (method, path))
            if method == "POST":
                response, payload = self.request(method, path, self.headers(Origin=""), body)
                self.assertEqual(response.status, 403, path)
            other = "POST" if method == "GET" else "GET"
            response, payload = self.request(other, path, self.headers(), {} if other == "POST" else None)
            self.assertEqual((response.status, payload["error"]["code"]), (405, "METHOD_NOT_ALLOWED"), path)
            for wrong in ("PUT", "DELETE"):
                response, _ = self.request(wrong, path, self.headers(), {})
                self.assertIn(response.status, {403, 405}, (wrong, path))
        self.assertEqual(self.github.requests, [], "refused requests never reach the network")
        for path in ("/api/v1/models3d-packs/status?x=1", "/api/v1/models3d-packs/catalog?x=1",
                     "/api/v1/models3d-packs/catalog?refresh=2", "/api/v1/models3d-packs/catalog?refresh=1&refresh=1"):
            response, payload = self.request("GET", path, self.headers())
            self.assertEqual((response.status, payload["error"]["code"]), (400, "QUERY_NOT_ALLOWED"), path)
        for path, body, status, code in (
            ("install", {"id": "aaa-showcase", "more": 1}, 400, "INVALID_PACK_REQUEST"),
            ("install", {"id": "../x"}, 400, "INVALID_PACK_REQUEST"),
            ("remove", {}, 400, "INVALID_PACK_REQUEST"),
            ("cancel", {"id": "x"}, 400, "INVALID_PACK_REQUEST"),
            ("install", {"id": "a" * 2000}, 413, "BODY_TOO_LARGE"),
            ("remove", b"[]", 400, "JSON_OBJECT_REQUIRED"),
        ):
            response, payload = self.request("POST", "/api/v1/models3d-packs/" + path, self.headers(), body)
            self.assertEqual((response.status, payload["error"]["code"]), (status, code), (path, body))
        response, payload = self.request("GET", "/api/v1/models3d-packs/other", self.headers())
        self.assertEqual(response.status, 404)
        self.assertFalse(self.root.exists())

    def test_install_list_and_remove_over_the_routes(self) -> None:
        self.use_test_manager()
        entry = self.pack_entry(showcase_zip())
        self.publish(entry)
        response, payload = self.request("GET", "/api/v1/models3d-packs/catalog?refresh=1", self.headers())
        self.assertEqual(response.status, 200)
        self.assertEqual([pack["id"] for pack in payload["data"]["packs"]], ["aaa-showcase"])
        self.assertEqual((payload["data"]["offline"], payload["data"]["catalogError"]), (False, ""))
        response, payload = self.request("POST", "/api/v1/models3d-packs/install", self.headers(), {"id": "aaa-showcase"})
        self.assertEqual(response.status, 200)
        self.assertEqual((payload["data"]["job"]["state"], payload["data"]["job"]["packId"]), ("running", "aaa-showcase"))
        self.assertEqual(self.wait_job()["state"], "done")
        response, payload = self.request("GET", "/api/v1/models3d-packs/status", self.headers())
        self.assertEqual(payload["data"]["job"]["state"], "done")
        self.assertEqual([item["id"] for item in payload["data"]["installed"]], ["aaa-showcase"])
        response, payload = self.request("GET", packs.MODELS3D_PACKS_MANIFEST_ROUTE, self.headers())
        self.assertEqual(response.status, 200)
        titles = {model["file"]: (model["title"], model.get("folder")) for model in payload["data"]["models"]}
        self.assertEqual(titles["aaa_showcase/aaa_head_demon_skull.glb"], ("Demon Skull", "aaa_showcase"))
        head_resp, head_body = self.request("HEAD", packs.MODELS3D_PACKS_MANIFEST_ROUTE, self.headers())
        self.assertEqual((head_resp.status, head_body), (200, b""))
        # User's own My 3D Folder stays completely separate and untouched.
        user_resp, user_payload = self.request("GET", models3d.MODELS3D_MANIFEST_ROUTE, self.headers())
        self.assertEqual((user_resp.status, user_payload["data"]), (200, {"version": 1, "models": []}))
        self.assertFalse(self.user_root.exists(), "installing packs never creates or writes models3d/")
        response, body = self.request(
            "GET", packs.MODELS3D_PACKS_FILES_PREFIX + "aaa_showcase/aaa_head_demon_skull.glb", self.headers(),
        )
        self.assertEqual((response.status, body), (200, SKULL))
        self.assertEqual(response.getheader("Content-Type"), "model/gltf-binary")
        self.assertEqual(response.getheader("X-Content-Type-Options"), "nosniff")
        self.assertEqual(response.getheader("Cache-Control"), "no-store")
        self.assertEqual(response.getheader("Content-Security-Policy"), "sandbox; default-src 'none'")
        head_file, head_file_body = self.request(
            "HEAD", packs.MODELS3D_PACKS_FILES_PREFIX + "aaa_showcase/aaa_head_demon_skull.glb", self.headers(),
        )
        self.assertEqual((head_file.status, head_file_body), (200, b""))
        self.assertEqual(head_file.getheader("Content-Length"), str(len(SKULL)))
        response, payload = self.request("POST", "/api/v1/models3d-packs/cancel", self.headers(), {})
        self.assertEqual((response.status, payload["data"]["job"]["state"]), (200, "done"))
        response, payload = self.request("POST", "/api/v1/models3d-packs/remove", self.headers(), {"id": "aaa-showcase"})
        self.assertEqual((response.status, payload["data"]), (200, {"removed": "aaa-showcase", "installed": []}))
        response, payload = self.request("POST", "/api/v1/models3d-packs/remove", self.headers(), {"id": "aaa-showcase"})
        self.assertEqual((response.status, payload["error"]["code"]), (404, "PACK_NOT_INSTALLED"))
        self.assertEqual(os.listdir(self.root), [])

    def test_pack_manifest_and_file_routes_enforce_auth_methods_queries_and_path_safety(self) -> None:
        self.use_test_manager()
        # Missing packs dir returns empty manifest without creating the folder.
        resp, payload = self.request("GET", packs.MODELS3D_PACKS_MANIFEST_ROUTE, self.headers())
        self.assertEqual((resp.status, payload["data"]), (200, {"version": 1, "models": []}))
        self.assertFalse(self.root.exists())
        self.make_managed("aaa_showcase", "aaa-showcase", "1.0.0")
        (self.root / "aaa_showcase" / "notes.txt").write_text("hi", encoding="utf-8")
        (self.root / "aaa_showcase" / "fake.glb").write_bytes(b"not a glb file")
        (self.base / "WorldMediaWindows-data" / "secret.glb").write_bytes(ROBOT)
        for path in (
            packs.MODELS3D_PACKS_MANIFEST_ROUTE,
            packs.MODELS3D_PACKS_FILES_PREFIX + "aaa_showcase/robot.glb",
        ):
            for headers, code in (
                (self.headers(**{"X-WorldMedia-Token": ""}), "INVALID_TOKEN"),
                (self.headers(**{"X-WorldMedia-Token": "wrong"}), "INVALID_TOKEN"),
                (self.headers(Origin="http://evil.example"), "INVALID_ORIGIN"),
            ):
                r, p = self.request("GET", path, headers)
                self.assertEqual((r.status, p["error"]["code"]), (403, code), path)
            r, p = self.request("GET", path + "?x=1", self.headers())
            self.assertEqual((r.status, p["error"]["code"]), (400, "QUERY_NOT_ALLOWED"), path)
            for method in ("POST", "PUT", "DELETE"):
                r, _ = self.request(method, path, self.headers(), {})
                self.assertIn(r.status, {403, 405}, (method, path))
        for bad_rel in (
            "", "../secret.glb", "%2e%2e/secret.glb", "aaa_showcase/../secret.glb",
            "aaa_showcase%2frobot.glb", "aaa_showcase%5crobot.glb", "aaa_showcase\\robot.glb",
            "aaa_showcase/manifest.json", "aaa_showcase/.worldmedia-pack.json",
            "aaa_showcase/notes.txt", "aaa_showcase/fake.glb", "aaa_showcase/CON.glb",
            "aaa_showcase/missing.glb",
        ):
            r, _ = self.request("GET", packs.MODELS3D_PACKS_FILES_PREFIX + bad_rel, self.headers())
            self.assertIn(r.status, {400, 403, 404}, bad_rel)
            self.assertNotEqual(r.getheader("Content-Type"), "model/gltf-binary", bad_rel)
        # Junction / symlink file inside packs dir is refused.
        real_lstat = os.lstat

        def fake_lstat(path, *args, **kwargs):
            info = real_lstat(path, *args, **kwargs)
            if Path(path).name == "robot.glb":
                return os.stat_result(list(info), {"st_reparse_tag": 0xA000000C})
            return info

        with mock.patch.object(models3d.os, "lstat", fake_lstat):
            r, _ = self.request("GET", packs.MODELS3D_PACKS_FILES_PREFIX + "aaa_showcase/robot.glb", self.headers())
            self.assertEqual(r.status, 404)


if __name__ == "__main__":
    unittest.main()
