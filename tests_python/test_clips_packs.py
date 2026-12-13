"""Clip pack install and playback through a fake release and the real HTTP handler."""

import hashlib
import http.client
import io
import json
import os
import re
import stat
import threading
import zipfile
from types import SimpleNamespace
from unittest.mock import Mock

import pytest

import worldmedia_clips as clips
import worldmedia_clips_packs as packs
import worldmedia_server as server
from worldmedia_media import MediaError
from worldmedia_security import ApiError

MP4 = b"\x00\x00\x00\x14ftypisom\x00\x00\x00\x00isom"
WEBM = b"\x1a\x45\xdf\xa3\x87\x42\x82\x84webm0123456789"
MANIFEST = json.dumps({
    "version": 1, "category": "dance", "count": 2, "clips": [
        {"file": "a.webm", "title": "Dancer", "tags": ["Dance"], "duration": 3, "alpha": True},
    ],
}).encode()


def archive(entries):
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as bundle:
        for name, data in entries.items():
            bundle.writestr(name, data)
    return output.getvalue()


class Release:
    def __init__(self):
        self.calls = []
        self.gate = None
        self.offline = False
        self.redirect = None
        self.publish({"a.webm": WEBM, "b.mp4": MP4, "manifest.json": MANIFEST})

    def publish(self, files, version="1"):
        self.body = archive(files)
        self.pack = {
            "id": "dance", "folder": "dance", "title": "Dance", "version": version, "description": "Dancers",
            "count": len(files) - int("manifest.json" in files), "bytes": len(self.body),
            "unpackedBytes": sum(map(len, files.values())), "sha256": hashlib.sha256(self.body).hexdigest(),
            "asset": "dance.zip", "url": packs.PACK_DOWNLOAD_PREFIX + "dance.zip", "preview": ["Dancer"],
        }

    def open(self, url, *, headers, cancel):
        self.calls.append(url)
        if self.offline:
            raise MediaError(503, "MEDIA_CONNECT_FAILED", "offline")
        catalog = url == packs.CLIPS_PACKS_CATALOG_URL
        assert catalog or url == self.pack["url"]
        body = json.dumps({"packs": [self.pack]}).encode() if catalog else self.body

        def chunks(*, cancel):
            yield body[:10]
            if not catalog and self.gate:
                self.gate.set()
                assert cancel.wait(3)
            yield body[10:]

        return SimpleNamespace(url=self.redirect or url, iter_chunks=chunks, close=lambda: None,
                               response=SimpleNamespace(status=200, getheader=lambda key: str(len(body))))


@pytest.fixture
def manager(tmp_path):
    instance = packs.ClipPackManager(packs.clips_packs_dir(tmp_path), connector=Release())
    yield instance
    assert instance.close()


def finish(manager, expected="done"):
    manager._thread.join(3)
    job = manager.job_snapshot()
    assert job["state"] == expected, job
    assert not list(manager.packs_dir().glob(".pack-*"))
    return job


def test_catalog_and_release_policy(manager):
    release = manager.connector
    good = release.pack
    invalid = [
        {"id": "../bad"}, {"folder": "aux"}, {"count": True}, {"sha256": "xyz"}, {"preview": "bad"},
        {"bytes": packs.MAX_PACK_ZIP_BYTES + 1}, {"unpackedBytes": packs.MAX_PACK_UNPACKED_BYTES + 1},
        {"url": good["url"].replace("clips-packs", "models3d-packs")}, {"url": good["url"] + "?a=b"},
        {"url": good["url"].replace("https:", "http:")}, {"asset": "../dance.zip"},
    ]
    for fields in invalid:
        assert not packs.parse_pack_catalog({"packs": [dict(good, **fields)]})
    assert packs.parse_pack_catalog({"packs": [good, good, dict(good, id="other")]}) == [good]
    assert manager.get_catalog()["packs"][0]["installed"] is False
    assert manager.get_catalog()["packs"][0]["preview"] == ["Dancer"]
    assert release.calls == [packs.CLIPS_PACKS_CATALOG_URL]
    release.offline = True
    cached = manager.get_catalog(refresh=True)
    assert cached["offline"] and cached["packs"]
    assert not manager.packs_dir().exists()
    connector = packs.packs_connector()
    for address in ("127.0.0.1", "192.168.1.1", "::1"):
        assert not connector.address_policy(address)
    for host in ("github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com",
                 "github-releases.githubusercontent.com", "example.org"):
        target = SimpleNamespace(scheme="https", host=host, url=f"https://{host}/a")
        assert connector.target_policy(target) == (host != "example.org")


def test_install_update_remove_and_failed_update(manager, tmp_path):
    mine = clips.clips_dir(tmp_path) / "dance"
    mine.mkdir(parents=True)
    (mine / "a.webm").write_bytes(WEBM)
    assert manager.start_install("dance")["state"] == "running"
    assert finish(manager)["percent"] == 100
    folder = manager.packs_dir() / "dance"
    assert packs.read_pack_marker(folder, "dance")["count"] == 2
    assert manager.get_catalog()["packs"][0]["installed"]
    manager.connector.publish({"new.m4v": b"not video"}, "2")
    assert manager.get_catalog(refresh=True)["packs"][0]["updateAvailable"]
    manager.start_install("dance")
    assert finish(manager, "error")["errorCode"] == "PACK_ARCHIVE_REJECTED"
    assert (folder / "a.webm").read_bytes() == WEBM
    manager.connector.publish({"new.m4v": MP4}, "2")
    manager.get_catalog(refresh=True)
    manager.start_install("dance")
    finish(manager)
    assert manager.installed()[0]["version"] == "2"
    assert sorted(p.name for p in folder.iterdir()) == [packs.PACK_MARKER_FILENAME, "new.m4v"]
    assert manager.remove_pack("dance") == {"removed": "dance", "installed": []}
    assert not folder.exists() and (mine / "a.webm").read_bytes() == WEBM


def test_unmarked_folders_are_private(manager):
    folder = manager.packs_dir() / "dance"
    folder.mkdir(parents=True)
    (folder / "mine.mp4").write_bytes(MP4)
    assert manager.manifest()["clips"] == []
    with pytest.raises(ApiError):
        manager.media.register(manager.packs_dir(), "dance/mine.mp4")
    with pytest.raises(ApiError, match="already exists"):
        manager.start_install("dance")
    with pytest.raises(ApiError):
        manager.remove_pack("dance")
    assert (folder / "mine.mp4").read_bytes() == MP4


def test_recover_interrupted_update_and_preserve_unmarked_work_folders(manager):
    manager.start_install("dance")
    finish(manager)
    root = manager.packs_dir()
    folder = root / "dance"
    backup = root / ".pack-old-dance-123456789abc"
    folder.rename(backup)
    orphan = root / ".pack-stage-dance-123456789abc"
    orphan.mkdir()
    (orphan / "my-clip.mp4").write_bytes(MP4)
    manager.connector.publish({"new.m4v": b"not video"}, "2")
    manager.get_catalog(refresh=True)
    manager.start_install("dance")
    manager._thread.join(3)
    assert manager.job_snapshot()["state"] == "error"
    assert manager.installed()[0]["version"] == "1"
    assert not backup.exists()
    assert (orphan / "my-clip.mp4").read_bytes() == MP4


def test_update_rejects_a_changed_pack_folder(manager):
    manager.start_install("dance")
    finish(manager)
    manager.connector.publish({"new.m4v": MP4}, "2")
    manager.connector.pack["folder"] = "dance-new"
    manager.get_catalog(refresh=True)
    with pytest.raises(ApiError, match="previous version"):
        manager.start_install("dance")
    assert manager.installed()[0]["folder"] == "dance"


def test_update_and_remove_close_active_pack_streams(manager):
    root = manager.packs_dir()

    def token():
        return manager.media.register(root, "dance/b.mp4")["url"].rsplit("/", 1)[1]

    manager.start_install("dance")
    finish(manager)
    old_token = token()
    with manager.open_media(old_token) as (handle, _, _):
        manager.connector.publish({"b.mp4": MP4}, "2")
        manager.get_catalog(refresh=True)
        manager.start_install("dance")
        finish(manager)
        assert handle.closed
    with pytest.raises(ApiError), manager.open_media(old_token):
        pytest.fail("An updated pack accepted the old file token.")
    with manager.open_media(token()) as (handle, _, _):
        manager.remove_pack("dance")
        assert handle.closed


def test_junctions_never_count_as_installed(manager, tmp_path):
    outside = tmp_path / "other"
    outside.mkdir()
    (outside / "mine.mp4").write_bytes(MP4)
    (outside / packs.PACK_MARKER_FILENAME).write_text(json.dumps(manager.connector.pack))
    manager.packs_dir().mkdir()
    link = manager.packs_dir() / "dance"
    if os.name == "nt":
        import _winapi
        _winapi.CreateJunction(str(outside), str(link))
    else:
        link.symlink_to(outside, target_is_directory=True)
    assert not manager.installed() and not manager.manifest()["clips"]
    with pytest.raises(ApiError):
        manager.start_install("dance")
    with pytest.raises(ApiError):
        manager.remove_pack("dance")
    assert (outside / "mine.mp4").exists()


def test_checksum_before_zip_and_redirects(manager):
    manager.connector.body = b"not a ZIP"
    manager.start_install("dance")
    assert finish(manager, "error")["errorCode"] == "PACK_CHECKSUM_MISMATCH"
    manager.connector.redirect = "https://example.org/dance.zip"
    manager.start_install("dance")
    assert finish(manager, "error")["errorCode"] == "PACK_URL_REJECTED"
    assert not manager.installed()


@pytest.mark.parametrize("name,body", [
    ("../escape.mp4", MP4), ("sub/movie.mp4", MP4), ("C:bad.mp4", MP4), ("bad\\path.mp4", MP4),
    ("nul.mp4", MP4), ("a.exe", MP4), ("bad.mp4", WEBM), ("bad.webm", MP4),
    ("bad.webm", b"\x1a\x45\xdf\xa3not webm"), ("manifest.json", b"[]"), (".worldmedia-pack.json", b"{}"),
    ("OK.MP4", MP4), ("short.mp4", b"\x00\x00\x00\x10ftyp"),
])
def test_reject_bad_archive(manager, name, body):
    manager.connector.publish({"ok.mp4": MP4, name: body})
    manager.start_install("dance")
    assert finish(manager, "error")["errorCode"] == "PACK_ARCHIVE_REJECTED"
    assert not manager.installed()


def test_reject_links_and_size_limits(monkeypatch):
    info = zipfile.ZipInfo("movie.webm")
    info.file_size = len(WEBM)
    info.external_attr = stat.S_IFLNK << 16
    with pytest.raises(packs.PackInstallError):
        packs.check_pack_entries([info])
    info.external_attr = 0
    info.file_size = clips.MAX_CLIP_FILE_BYTES + 1
    with pytest.raises(packs.PackInstallError):
        packs.check_pack_entries([info])
    info.file_size = 20
    monkeypatch.setattr(packs, "MAX_PACK_UNPACKED_BYTES", 19)
    with pytest.raises(packs.PackInstallError):
        packs.check_pack_entries([info])


def test_central_directory_limits_apply_before_zip_indexing(tmp_path, monkeypatch):
    data = io.BytesIO(archive({"a.mp4": MP4, "b.mp4": MP4}))
    monkeypatch.setattr(packs, "MAX_PACK_FILES", 1)
    with pytest.raises(packs.PackInstallError, match="ZIP directory"):
        packs.extract_pack_zip(data, tmp_path)
    monkeypatch.setattr(packs, "MAX_CENTRAL_DIRECTORY_BYTES", 1)
    monkeypatch.setattr(packs, "MAX_PACK_FILES", 10)
    with pytest.raises(packs.PackInstallError, match="ZIP directory"):
        packs.extract_pack_zip(data, tmp_path)
    assert not list(tmp_path.iterdir())


@pytest.fixture
def call(manager, monkeypatch, tmp_path):
    monkeypatch.setattr(server, "CLIPS_PACKS", manager)
    monkeypatch.setattr(server, "CLIPS_DIR", clips.clips_dir(tmp_path))
    httpd = server.ThreadingServer(("127.0.0.1", 0), server.WorldMediaHandler)
    port = httpd.server_port
    thread = threading.Thread(target=httpd.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True)
    thread.start()
    with server._rate_lock:
        server._rate_log.clear()

    def request(method, path, body=None, auth=True, **extra):
        headers = {"Content-Type": "application/json"}
        if auth:
            headers.update({"Origin": f"http://127.0.0.1:{port}", "X-WorldMedia-Token": server.SESSION_TOKEN})
        headers.update(extra)
        connection = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
        try:
            connection.request(method, path if path.startswith("/") else packs.CLIPS_PACKS_PREFIX + path,
                               json.dumps(body) if body is not None else None, headers)
            response = connection.getresponse()
            return response.status, response.headers, response.read()
        finally:
            connection.close()

    try:
        yield request
    finally:
        httpd.shutdown()
        httpd.server_close()
        thread.join(timeout=2)


def test_control_auth_and_limits(call, manager):
    for method, names in [("GET", ("manifest", "catalog", "status")), ("HEAD", ("manifest",)),
                          ("POST", ("play", "release", "install", "remove", "cancel"))]:
        for name in names:
            assert call(method, name, auth=False)[0] == 403
            assert call(method, name, Origin="http://example.org")[0] == 403
            assert call(method, name, **{"X-WorldMedia-Token": "bad"})[0] == 403
            assert call(method, name + "?x=1")[0] == 400
            if method == "POST":
                assert call(method, name, **{"Content-Length": "1025"})[0] == 413
                assert call(method, name, {"extra": True})[0] == 400
    assert call("GET", "install")[0] == 405
    assert call("GET", "status")[0] == 200
    status, headers, _ = call("GET", "status", {})
    assert status == 400 and headers["Connection"] == "close"
    assert not manager.connector.calls


def test_install_manifest_and_token_ranges(call, manager, capsys):
    assert call("GET", "catalog?refresh=1")[0] == 200
    assert call("POST", "install", {"id": "dance"})[0] == 200
    finish(manager)
    root = manager.packs_dir()
    (root / "loose.mp4").write_bytes(MP4)
    (root / "dance" / "deep").mkdir()
    (root / "dance" / "deep" / "x.mp4").write_bytes(MP4)
    assert call("HEAD", "manifest")[::2] == (200, b"")
    manifest = json.loads(call("GET", "manifest")[2])["data"]
    assert manifest["folders"] == ["dance"] and len(manifest["clips"]) == 2
    item = manifest["clips"][0]
    assert item["alpha"] and item["title"] == "Dancer" and item["tags"] == ["dance"]
    assert not json.loads(call("GET", "/api/v1/clips/manifest")[2])["data"]["clips"]
    for bad in ("../x.mp4", "loose.mp4", "dance/deep/x.mp4"):
        assert call("POST", "play", {"id": bad})[0] == 404
    url = json.loads(call("POST", "play", {"id": item["id"]})[2])["data"]["url"]
    assert re.fullmatch("/api/v1/clips-packs/media/[a-f0-9]{64}", url)
    token = url.split("/")[-1]
    assert call("GET", clips.CLIPS_MEDIA_ROUTE + token, auth=False)[0] == 404
    assert call("GET", url, auth=False, Origin="http://example.org")[0] == 403
    assert call("GET", url + "?x=1", auth=False)[0] == 400
    status, headers, body = call("HEAD", url, auth=False)
    assert status == 200 and not body and int(headers["Content-Length"]) == len(WEBM)
    status, headers, body = call("GET", url, auth=False, Range="bytes=1-7")
    assert status == 206 and body == WEBM[1:8]
    assert headers["Content-Range"] == f"bytes 1-7/{len(WEBM)}"
    assert headers["Content-Type"] == "video/webm"
    assert headers["X-Content-Type-Options"] == "nosniff" and headers["Cache-Control"] == "no-store"
    assert headers["Cross-Origin-Resource-Policy"] == "same-origin"
    assert call("HEAD", url, auth=False, Range="bytes=1-7")[::2] == (200, b"")
    assert call("GET", url, auth=False, Range="bytes=999-")[0] == 416
    assert call("POST", "release", {"token": token})[0] == 200
    assert call("GET", url, auth=False)[0] == 404
    assert token not in capsys.readouterr().err
    other = json.loads(call("POST", "play", {"id": "dance/b.mp4"})[2])["data"]["url"]
    assert call("GET", other, auth=False)[2] == MP4
    assert call("POST", "remove", {"id": "dance"})[0] == 200
    assert call("GET", other, auth=False)[0] == 404


def test_cancel_and_shutdown(call, manager, monkeypatch):
    manager.start_install("dance")
    finish(manager)
    manager.media.register(manager.packs_dir(), "dance/a.webm")
    for shutdown in (False, True):
        manager.connector.gate = threading.Event()
        assert call("POST", "install", {"id": "dance"})[0] == 200
        assert manager.connector.gate.wait(2)
        assert 0 < manager.job_snapshot()["percent"] < 100
        assert call("POST", "install", {"id": "dance"})[0] == 409
        if shutdown:
            for name in ("CLIP_MEDIA COMPUTER_PRECACHE COMPUTER_MEDIA COMPUTER_ART COMPUTER_WAVEFORM COMPUTER_FOLDERS "
                         "MPV_HOST BROWSER_HOST CATALOG_SERVICE PROXY_CATALOG_CACHE ASSET_REGISTRY RECORDING_SERVICE "
                         "JOB_REGISTRY DOWNLOAD_SERVICE FFMPEG_SERVICE MPV_MANAGER SELF_UPDATER MODELS3D_PACKS "
                         "MEDIA_REGISTRY").split():
                monkeypatch.setattr(server, name, Mock())
            monkeypatch.setattr(server, "load_cache_policy", lambda root: {})
            assert server.shutdown_services(timeout=2)
        else:
            assert call("POST", "cancel", {})[0] == 200
        finish(manager, "cancelled")
        assert len(manager.installed()) == 1
    assert not manager.media._tokens
    assert call("POST", "install", {"id": "dance"})[0] == 503
