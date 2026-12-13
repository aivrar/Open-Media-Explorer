"""Read-only folder discovery, authorization and local video playback."""

import http.client
import json
import os
import re
import threading
from pathlib import Path

import pytest

import worldmedia_clips as clips
import worldmedia_server as server
from worldmedia_security import ApiError

MP4 = b"\x00\x00\x00\x18ftypisom0123456789"
WEBM = b"\x1a\x45\xdf\xa3\x87\x42\x82\x84webm0123456789"
BASE = "/api/v1/clips/"


def put(root, name, data=MP4):
    path = root / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return path


def manifest(root, *entries):
    put(root, "manifest.json", json.dumps({"clips": entries}).encode("utf-8"))


def test_read_only_missing_and_empty(tmp_path):
    root = clips.clips_dir(tmp_path)
    assert root == tmp_path / "clips"
    empty = {"version": 1, "folders": [], "clips": []}
    assert clips.build_clips_manifest(root) == empty
    assert not root.exists()
    root.mkdir()
    assert clips.build_clips_manifest(root) == empty
    assert not list(root.iterdir())


def test_nested_metadata_and_discovery(tmp_path):
    root = tmp_path / "clips"
    put(root, "loose clip.M4V")
    put(root, "dance/neon_rave.mp4")
    put(root, "dance/swing.m4v")
    put(root, "cutouts/dancer_alpha.webm", WEBM)
    put(root, "club/duos/set_1/blue/my_movie.MP4")
    put(root, "club/duos/set_1/blue/too/deep.mp4")
    manifest(root, {"file": "loose clip.M4V", "category": "retro", "duration": -1},
             {"file": "dance/neon_rave.mp4", "title": " Neon\n Rave ", "tags": ["Beat", "beat", 4, "<x>"],
              "duration": 8.5, "size_bytes": 999, "url": "https://example.org", "folder": "../wrong"},
             {"file": "missing.mp4"}, {"file": "../outside.mp4"})
    manifest(root / "cutouts", {"file": "dancer_alpha.webm", "transparent": True, "title": "Dancer"},
             {"file": "../loose clip.M4V", "title": "Wrong"})
    manifest(root / "dance", {"file": "dance/swing.m4v", "title": "After Hours", "tags": ["Swing"]},
             {"file": "other/neon_rave.mp4", "alpha": True},
             {"file": "dance/neon_rave.mp4", "title": "Local Title", "alpha": True})
    manifest(root / "club", {"file": "duos/set_1/blue/my_movie.MP4", "title": "Wrong"})
    before = {p: p.read_bytes() for p in root.rglob("*") if p.is_file()}
    result = clips.build_clips_manifest(root)
    assert result["folders"] == ["club/duos/set_1/blue", "cutouts", "dance", "retro"]
    assert len(result["clips"]) == 5
    loose, deep, alpha, dance, swing = result["clips"]
    assert loose["folder"] == "retro" and loose["ext"] == "m4v" and "duration" not in loose
    assert deep["title"] == "My Movie"
    assert alpha["alpha"] and alpha["title"] == "Dancer" and alpha["size_bytes"] == len(WEBM)
    assert dance == {"id": "folder:dance/neon_rave.mp4", "file": "dance/neon_rave.mp4", "title": "Neon Rave",
                     "tags": ["beat"], "duration": 8.5, "alpha": True, "folder": "dance", "ext": "mp4",
                     "size_bytes": len(MP4)}
    assert swing["title"] == "After Hours" and swing["tags"] == ["swing"]
    assert {p: p.read_bytes() for p in root.rglob("*") if p.is_file()} == before


def test_untrusted_metadata_and_limits(tmp_path, monkeypatch):
    put(tmp_path, "a.webm", WEBM)
    manifest(tmp_path, {"file": "a.webm", "alpha": True, "folder": "trippy", "duration": True,
                        "tags": ["a" + str(i) for i in range(40)], "title": "x" * 500})
    [clip] = clips.build_clips_manifest(tmp_path)["clips"]
    assert clip["alpha"] and clip["folder"] == "trippy" and "duration" not in clip
    assert len(clip["title"]) == 120 and len(clip["tags"]) == 16
    monkeypatch.setattr(clips, "MAX_MANIFEST_BYTES", 20)
    for data in (None, b"{broken", b"\xff", b"null"):
        if data:
            put(tmp_path, "manifest.json", data)
        [clip] = clips.build_clips_manifest(tmp_path)["clips"]
        assert clip["title"] == "A" and clip["tags"] == [] and not clip["alpha"]


@pytest.mark.parametrize("bad", [
    None, 3, "", "../outside.mp4", "x/../cut.mp4", "/x.mp4", "a//x.mp4", "a\\x.mp4", "x.mp4:stream",
    "a%2fx.mp4", "f..mp4", "a/./x.mp4", ".hidden.mp4", "a./x.mp4", "NUL.mp4", "aux .mp4",
    "con/x.mp4", "LPT1/a.mp4", "COM7.n/x.mp4", "PRN.webm", "a/b/c/d/e/x.mp4", "a" * 121 + ".mp4",
])
def test_reject_bad_names(bad):
    assert not clips.valid_clip_name(bad)


def test_wrong_type_size_and_signature(tmp_path, monkeypatch):
    assert clips.MAX_CLIP_FILE_BYTES == 100 * 1024 * 1024
    monkeypatch.setattr(clips, "MAX_CLIP_FILE_BYTES", len(MP4))
    for name, data in [("a.webm", MP4), ("b.mp4", WEBM), ("c.m4v", b"ftyp"), ("bad.mp4", b""),
                       ("large.mp4", MP4 + b"x"), ("other.avi", MP4), ("ok.MP4", MP4)]:
        put(tmp_path, name, data)
    (tmp_path / "directory.mp4").mkdir()
    [clip] = clips.build_clips_manifest(tmp_path)["clips"]
    assert clip["file"] == "ok.MP4"
    for name in ("a.webm", "large.mp4", "directory.mp4", "../other.mp4", "c.m4v"):
        with pytest.raises(ApiError):
            clips.ClipMedia().register(tmp_path, "folder:" + name)


@pytest.mark.parametrize("header", [
    b"\x87\x42\x82\x84web",  # truncated document type
    b"\x87\x42\x83\x84webm",  # webm text in a different EBML element
    b"\x87\x42\x82\x84test",  # wrong document type
    b"\xff\x42\x82\x84webm",  # unknown header size
    b"\x8e\x42\x82\x84webm\x42\x82\x84webm",  # duplicate document type
])
def test_ebml_requires_a_bounded_webm_or_matroska_doc_type(tmp_path, header):
    magic = b"\x1a\x45\xdf\xa3"
    put(tmp_path, "bad.webm", magic + header)
    put(tmp_path, "matroska.webm", magic + b"\x8b\x42\x82\x88matroska")
    assert [clip["file"] for clip in clips.build_clips_manifest(tmp_path)["clips"]] == ["matroska.webm"]
    with pytest.raises(ApiError):
        clips.ClipMedia().register(tmp_path, "folder:bad.webm")


def link_directory(link, target):
    if os.name == "nt":
        import _winapi
        _winapi.CreateJunction(str(target), str(link))
    else:
        link.symlink_to(target, target_is_directory=True)


def test_link_at_root_or_intermediate_component(tmp_path):
    root = tmp_path / "clips"
    outside = tmp_path / "outside"
    root.mkdir()
    put(outside, "dance/x.mp4")
    link_directory(root / "jump", outside)
    link_directory(tmp_path / "alias", outside)
    for folder, name in [(root, "jump/dance/x.mp4"), (tmp_path / "alias", "dance/x.mp4"),
                         (tmp_path / "alias/dance", "x.mp4")]:
        assert clips.build_clips_manifest(folder)["clips"] == []
        with pytest.raises(ApiError):
            clips.ClipMedia().register(folder, "folder:" + name)


def test_symlink_file_and_manifest(tmp_path, monkeypatch):
    root = tmp_path / "clips"
    put(root, "real.mp4")
    outside = put(tmp_path, "outside.mp4")
    manifest(tmp_path, {"file": "real.mp4", "title": "Outside"})
    try:
        (root / "link.mp4").symlink_to(outside)
        (root / "manifest.json").symlink_to(tmp_path / "manifest.json")
    except OSError:
        # Windows without symlink privileges: exercise the file check with
        # the lstat mode a symbolic link returns, alongside real junctions above.
        import stat
        from types import SimpleNamespace
        original = Path.lstat
        def lstat(path):
            if path.name in {"link.mp4", "manifest.json"}:
                return SimpleNamespace(st_mode=stat.S_IFLNK)
            return original(path)
        if not (root / "link.mp4").exists():
            put(root, "link.mp4")
        monkeypatch.setattr(Path, "lstat", lstat)
    [clip] = clips.build_clips_manifest(root)["clips"]
    assert clip["title"] == "Real"
    with pytest.raises(ApiError):
        clips.ClipMedia().register(root, "folder:link.mp4")


def test_expiry_eviction_and_shutdown(tmp_path, monkeypatch):
    monkeypatch.setattr(clips, "MAX_TOKENS", 2)
    put(tmp_path, "a.mp4")
    now = [0]
    registry = clips.ClipMedia(clock=lambda: now[0])
    def issue():
        return registry.register(tmp_path, "folder:a.mp4")["url"].split("/")[-1]
    def check(token):
        with registry.open(tmp_path, token) as (handle, size, mime):
            assert handle.read() == MP4 and size == len(MP4) and mime == "video/mp4"
    first, second = issue(), issue()
    now[0] = clips.TOKEN_TTL - 1
    check(first)
    third = issue()
    assert len({first, second, third}) == 3
    with pytest.raises(ApiError):
        check(second)
    now[0] += 2
    check(first)
    now[0] += clips.TOKEN_TTL
    with pytest.raises(ApiError):
        check(third)
    last = issue()
    registry.shutdown()
    with pytest.raises(ApiError):
        check(last)
    with pytest.raises(ApiError):
        issue()


def test_disconnected_play_response_releases_token(tmp_path):
    from types import SimpleNamespace

    put(tmp_path, "a.mp4")
    registry = clips.ClipMedia()
    aborted = []

    def disconnect(_data):
        raise BrokenPipeError()

    handler = SimpleNamespace(_send_api_success=disconnect, _abort_relay_response=lambda: aborted.append(True))
    clip_server = SimpleNamespace(CLIP_MEDIA=registry, CLIPS_DIR=tmp_path)
    clips.handle_post(handler, clip_server, BASE + "play", {"id": "folder:a.mp4"})
    assert aborted == [True] and not registry._tokens


@pytest.fixture(scope="module")
def port():
    httpd = server.ThreadingServer(("127.0.0.1", 0), server.WorldMediaHandler)
    thread = threading.Thread(target=httpd.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True)
    thread.start()
    try:
        yield httpd.server_port
    finally:
        httpd.shutdown()
        httpd.server_close()
        thread.join(timeout=2)


@pytest.fixture
def request_clip(tmp_path, port, monkeypatch):
    put(tmp_path, "dance/a.mp4")
    put(tmp_path, "b.webm", WEBM)
    monkeypatch.setattr(server, "CLIPS_DIR", tmp_path)
    monkeypatch.setattr(server, "CLIP_MEDIA", clips.ClipMedia())
    with server._rate_lock:
        server._rate_log.clear()

    def request(method, path, body=None, auth=True, **extra):
        headers = {"Content-Type": "application/json"}
        if auth:
            headers.update({"Origin": f"http://127.0.0.1:{port}", "X-WorldMedia-Token": server.SESSION_TOKEN})
        headers.update(extra)
        connection = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
        try:
            connection.request(method, path if path.startswith("/") else BASE + path,
                               json.dumps(body) if body is not None else None, headers)
            response = connection.getresponse()
            return response.status, response.headers, response.read()
        finally:
            connection.close()
    return request


def test_controls(request_clip):
    call = request_clip
    status, _, data = call("GET", "manifest")
    assert status == 200 and len(json.loads(data)["data"]["clips"]) == 2
    assert call("GET", "manifest?x=1")[0] == 400
    for method, route in [("GET", "manifest"), ("POST", "play"), ("POST", "release")]:
        assert call(method, route, auth=False)[0] == 403
        assert call(method, route, Origin="http://example.org")[0] == 403
        assert call(method, route, **{"X-WorldMedia-Token": "invalid"})[0] == 403
    for route in ["play", "release"]:
        assert call("GET", route)[0] == 405
        assert call("POST", route, {}, Origin="")[0] == 403
        # The limit is enforced from the headers before the client sends a body.
        assert call("POST", route, **{"Content-Length": "1025"})[0] == 413
        assert call("POST", route, {"extra": True})[0] == 400
    assert call("POST", "play", {"id": "folder:../bad.mp4"})[0] == 404
    assert call("POST", "play", {"id": "folder:dance/a.mp4", "url": "other"})[0] == 400


@pytest.mark.parametrize("name,content,mime", [("dance/a.mp4", MP4, "video/mp4"), ("b.webm", WEBM, "video/webm")])
def test_stream_ranges_release_and_headers(request_clip, name, content, mime, capsys):
    call = request_clip
    status, _, data = call("POST", "play", {"id": "folder:" + name})
    assert status == 200
    url = json.loads(data)["data"]["url"]
    assert re.fullmatch(r"/api/v1/clips/media/[a-f0-9]{64}", url)
    token = url.split("/")[-1]
    assert call("GET", url, auth=False, Host="example.org")[0] == 403
    assert call("GET", url, auth=False, Origin="http://example.org")[0] == 403
    assert call("GET", url + "?x=1", auth=False)[0] == 400
    assert call("POST", url + "/release", {})[0] == 405
    assert call("GET", "media/" + "0" * 64, auth=False)[0] == 404
    status, headers, data = call("HEAD", url, auth=False, Range="bytes=1-2")
    assert status == 200 and not data and int(headers["Content-Length"]) == len(content)
    assert call("GET", url, auth=False)[2] == content
    status, headers, data = call("GET", url, auth=False, Range="bytes=2-7")
    assert status == 206 and data == content[2:8]
    assert headers["Content-Range"] == f"bytes 2-7/{len(content)}"
    assert headers["Content-Type"] == mime and headers["Content-Length"] == "6"
    assert headers["Accept-Ranges"] == "bytes" and headers["Cache-Control"] == "no-store"
    assert headers["X-Content-Type-Options"] == "nosniff" and headers["X-Frame-Options"] == "DENY"
    assert headers["Content-Security-Policy"] == "sandbox; default-src 'none'" and headers["X-Request-ID"]
    assert call("GET", url, auth=False, Range="bytes=-3")[2] == content[-3:]
    status, headers, data = call("GET", url, auth=False, Range="bytes=9999-")
    assert status == 416 and not data and headers["Content-Range"] == f"bytes */{len(content)}"
    for invalid in ("octets=0-1", "bytes=", "bytes=-", "bytes=0-1,3-4", "bytes=3-1", "bytes=-0", "bytes=\xa01-2"):
        status, headers, data = call("GET", url, auth=False, Range=invalid)
        assert status == 416 and not data and headers["Content-Range"] == f"bytes */{len(content)}"
        assert headers["Content-Length"] == "0" and headers["Cache-Control"] == "no-store"
    assert call("POST", "release", {"token": token}, auth=False)[0] == 403
    assert call("GET", url, auth=False)[0] == 200
    assert call("POST", "release", {"token": token})[0] == 200
    assert call("GET", url, auth=False)[0] == 404
    assert token not in capsys.readouterr().err


def test_rechecks_original_on_range(request_clip, tmp_path):
    _, _, data = request_clip("POST", "play", {"id": "folder:dance/a.mp4"})
    url = json.loads(data)["data"]["url"]
    put(tmp_path, "dance/a.mp4", MP4 + b"changed")
    assert request_clip("GET", url, auth=False, Range="bytes=0-")[0] == 404
    assert url.split("/")[-1] not in server.CLIP_MEDIA._tokens
