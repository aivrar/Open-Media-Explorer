"""Focused tests for worldmedia_book_extras (auto-discovery, CBZ reading, and portable uploads)."""
from __future__ import annotations

import base64
import dataclasses
import http.client
import json
import os
import struct
import tempfile
import threading
import unittest
import urllib.parse
import zipfile
import zlib
from pathlib import Path
from unittest import mock

import worldmedia_server as server
from worldmedia_book_extras import (
    _COMPANION_DIR_RE, BOOK_EXTRA_ROUTE, BookExtrasService, _find_cbr_tool, _resolve_dir,
)
from worldmedia_computer import ComputerFolders
from worldmedia_computer_probe import absolute_disk_path
from worldmedia_security import ApiError


TINY_PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc`\x00\x00\x00\x02\x00\x01H\xaf\xa4q"
    b"\x00\x00\x00\x00IEND\xaeB`\x82"
)
TINY_JPG = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00\xff\xd9"


TINY_WEBP = base64.b64decode("UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEAAUAmJaQAA3AA/v89WAAAAA==")


def _rar_with_image(name: bytes, image: bytes) -> bytes:
    def header(kind, flags, payload=b""):
        body = struct.pack("<BHH", kind, flags, 7 + len(payload)) + payload
        return struct.pack("<H", zlib.crc32(body) & 0xFFFF) + body

    # RAR4 with one stored (uncompressed) file, readable by Windows tar.
    file_info = struct.pack("<IIBIIBBHI", len(image), len(image), 2, zlib.crc32(image), 0,
                            20, 0x30, len(name), 0x20)
    return (b"Rar!\x1a\x07\x00" + header(0x73, 0, bytes(6))
            + header(0x74, 0x8000, file_info + name) + image + header(0x7B, 0))


class _FakeLibrary:
    def __init__(self, entries: dict, folders: dict):
        self._entries = entries
        self._folders = folders

    def entry_with_folder(self, entry_id: str):
        entry = self._entries.get(entry_id)
        if not entry:
            return None
        folder = self._folders.get(entry["folder"])
        return (entry, folder) if folder else None


class _FakeFolders:
    def __init__(self, root: Path, entries: dict):
        self._folder = {"id": "books", "path": str(root)}
        self._folders = {"books": self._folder}
        self.library = _FakeLibrary(entries, self._folders)

    def saved_folder(self, folder_id: str):
        return self._folders.get(folder_id)

    def allowed_path(self, folder: dict | None, rel: str) -> str | None:
        # Matches ComputerFolders.allowed_path: regular files only, returned as str.
        if not folder:
            return None
        base = Path(folder["path"]).resolve()
        candidate = (base / rel).resolve()
        try:
            candidate.relative_to(base)
        except ValueError:
            return None
        return str(candidate) if candidate.is_file() else None


class BookExtrasTests(unittest.TestCase):
    def directory_link(self, link: Path, target: Path):
        try:
            import _winapi
            _winapi.CreateJunction(str(target), str(link))
        except (ImportError, OSError):
            try:
                link.symlink_to(target, target_is_directory=True)
            except OSError:
                self.skipTest("cannot create a junction or symlink here")

    def test_discovers_loose_maps_and_sibling_artwork_cbz_with_natural_order(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "Audiobooks"
            state = Path(tmp) / "state"
            series = root / "China Mieville" / "Bas-Lag Series"
            art_dir = root / "China Mieville" / "Artwork & Maps"
            series.mkdir(parents=True)
            art_dir.mkdir(parents=True)

            (series / "Perdido Street Station.m4b").write_bytes(b"audio")
            (series / "cover.jpg").write_bytes(TINY_JPG)
            (series / "Perdido Street Station.jpg").write_bytes(TINY_JPG)
            (series / "Map of New Crobuzon.png").write_bytes(TINY_PNG)

            cbz_path = art_dir / "Bas-Lag Art.cbz"
            with zipfile.ZipFile(cbz_path, "w") as zf:
                zf.writestr("__MACOSX/._01.png", b"junk")
                zf.writestr("page10.png", TINY_PNG)
                zf.writestr("page2.jpg", TINY_JPG)
                zf.writestr("notes.txt", b"ignored")

            folders = _FakeFolders(root, {
                "e1": {"id": "e1", "folder": "books", "rel": "China Mieville/Bas-Lag Series/Perdido Street Station.m4b"},
            })
            svc = BookExtrasService(state)
            listing = svc.list_extras(folders, entry_id="e1", book_key="book:perdido")
            names = [item["name"] for item in listing["items"]]
            self.assertEqual(names, ["Map of New Crobuzon.png", "Bas-Lag Art"])

            cbz_item = listing["items"][1]
            self.assertEqual(cbz_item["kind"], "archive")
            self.assertEqual(cbz_item["page_count"], 2)
            self.assertEqual(cbz_item["folder"], "Artwork & Maps")

            # Page 0 is page2.jpg (natural order), page 1 is page10.png.
            p0, mime0, _ = svc.read_image(folders, cbz_item["token"], 0)
            p1, mime1, _ = svc.read_image(folders, cbz_item["token"], 1)
            self.assertEqual(p0, TINY_JPG)
            self.assertEqual(mime0, "image/jpeg")
            self.assertEqual(p1, TINY_PNG)
            self.assertEqual(mime1, "image/png")

    def test_add_read_and_remove_portable_extra_and_rejects_bad_input(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "Audiobooks"
            root.mkdir()
            state = Path(tmp) / "state"
            folders = _FakeFolders(root, {})
            svc = BookExtrasService(state)

            added = svc.add_extra(
                book_key="book:narnia",
                filename="Map of Narnia.png",
                data_b64=base64.b64encode(TINY_PNG).decode("ascii"),
            )["item"]
            self.assertEqual(added["source"], "added")
            self.assertEqual(added["page_count"], 1)

            listed = svc.list_extras(folders, book_key="book:narnia")["items"]
            self.assertEqual(len(listed), 1)
            data, mime, _ = svc.read_image(folders, added["token"], 0)
            self.assertEqual(data, TINY_PNG)
            self.assertEqual(mime, "image/png")

            with self.assertRaises(ApiError):
                svc.add_extra(book_key="book:narnia", filename="evil.exe", data_b64=base64.b64encode(b"MZ").decode("ascii"))
            with self.assertRaises(ApiError):
                svc.remove_extra(book_key="book:narnia", storage_name="../escape.png")

            removed = svc.remove_extra(book_key="book:narnia", storage_name=added["storage_name"])
            self.assertTrue(removed["removed"])
            self.assertEqual(svc.list_extras(folders, book_key="book:narnia")["items"], [])

    def test_real_computer_folders_find_loose_and_companion_maps_in_nested_book(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "Audiobooks"
            state = Path(tmp) / "state"
            state.mkdir()
            book_dir = root / "C. S. Lewis" / "The Chronicles of Narnia"
            maps_dir = book_dir / "Maps & Art"
            maps_dir.mkdir(parents=True)
            rel = "C. S. Lewis/The Chronicles of Narnia/C.S. Lewis - The Chronicles of Narnia.m4b"
            (root / rel).write_bytes(b"audio")
            (book_dir / "cover.jpg").write_bytes(TINY_JPG)
            (book_dir / "C.S. Lewis - The Chronicles of Narnia.jpg").write_bytes(TINY_JPG)
            formats = {"jpg": (TINY_JPG, "image/jpeg"), "png": (TINY_PNG, "image/png"),
                       "webp": (TINY_WEBP, "image/webp")}
            for ext, (data, _) in formats.items():
                (book_dir / f"Map of Narnia.{ext}").write_bytes(data)
                (maps_dir / f"Companion Map.{ext}").write_bytes(data)
            with zipfile.ZipFile(maps_dir / "Illustrations.cbz", "w") as zf:
                zf.writestr("chapter1/page1.png", TINY_PNG)

            folders = ComputerFolders(state / "computer-folders.json")
            folder = folders.add(str(root))
            self.assertIsNone(folders.allowed_path(folder, "C. S. Lewis/The Chronicles of Narnia"))
            self.assertIsInstance(folders.allowed_path(folder, rel), str)
            folders.library = _FakeLibrary(
                {"e1": {"id": "e1", "folder": folder["id"], "rel": rel}},
                {folder["id"]: folders.saved_folder(folder["id"])},
            )

            svc = BookExtrasService(state)
            items = svc.list_extras(folders, entry_id="e1", book_key="book:narnia")["items"]
            by_name = {item["name"]: item for item in items}
            self.assertEqual(len(by_name), 7)
            for ext, expected in formats.items():
                for name, label in [(f"Map of Narnia.{ext}", ""), (f"Companion Map.{ext}", "Maps & Art")]:
                    with self.subTest(name=name):
                        item = by_name[name]
                        self.assertEqual(item["folder"], label)
                        self.assertEqual(svc.read_image(folders, item["token"])[:2], expected)
            token = by_name["Illustrations"]["token"]
            self.assertEqual(svc.read_image(folders, token)[:2], (TINY_PNG, "image/png"))
            with zipfile.ZipFile(maps_dir / "Illustrations.cbz", "w") as zf:
                zf.writestr("different.png", TINY_PNG)
            with self.assertRaises(ApiError) as failed:
                svc.read_image(folders, token)
            self.assertEqual(failed.exception.code, "BOOK_EXTRA_NOT_FOUND")

    @unittest.skipUnless(os.name == "nt" and _find_cbr_tool(), "requires a Windows CBR reader")
    def test_windows_extended_paths_read_real_cbr_and_loose_image(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "Audiobooks"
            rel_dir = Path("C. S. Lewis") / ("The Chronicles of Narnia " + "A" * 110) / ("Volume " + "B" * 130)
            book_dir = Path(absolute_disk_path(str(root / rel_dir)))
            maps_dir = book_dir / "Maps & Art"
            maps_dir.mkdir(parents=True)
            self.assertGreater(len(str(maps_dir)), 260)
            (book_dir / "Book.m4b").write_bytes(b"audio")
            (maps_dir / "Maps.cbr").write_bytes(_rar_with_image(b"chapter1/page1.png", TINY_PNG))
            (maps_dir / "Loose.png").write_bytes(TINY_PNG)
            folders = ComputerFolders(Path(tmp) / "folders.json")
            folder = folders.add(str(root).swapcase())
            rel = (rel_dir / "Book.m4b").as_posix()
            folders.library = _FakeLibrary({"e1": {"folder": folder["id"], "rel": rel}},
                                           {folder["id"]: folders.saved_folder(folder["id"])})
            svc = BookExtrasService(Path(tmp))
            by_name = {item["name"]: item for item in svc.list_extras(folders, entry_id="e1")["items"]}
            self.assertEqual(set(by_name), {"Loose.png", "Maps"})
            self.assertIsNone(by_name["Maps"].get("error"))
            for item in by_name.values():
                self.assertEqual(svc.read_image(folders, item["token"])[:2], (TINY_PNG, "image/png"))

    def test_cached_token_rejects_junction_to_another_saved_root_and_missing_root(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "Audiobooks"
            outside = Path(tmp) / "Other Books"
            maps_dir = root / "Book" / "Maps & Art"
            maps_dir.mkdir(parents=True)
            outside.mkdir()
            (maps_dir / "Map.png").write_bytes(TINY_PNG)
            (outside / "Map.png").write_bytes(TINY_PNG)
            folders = ComputerFolders(Path(tmp) / "folders.json")
            folder = folders.add(str(root))
            folders.add(str(outside))
            saved = folders.saved_folder(folder["id"])
            folders.library = _FakeLibrary({"e1": {"folder": folder["id"], "rel": "Book/Book.m4b"}},
                                           {folder["id"]: saved})
            svc = BookExtrasService(Path(tmp))
            token = svc.list_extras(folders, entry_id="e1")["items"][0]["token"]
            maps_dir.rename(maps_dir.with_name("Former Folder"))
            self.directory_link(maps_dir, outside)
            self.assertIsNotNone(folders.allowed_path(saved, "Book/Maps & Art/Map.png"))
            self.assertEqual(svc.list_extras(folders, entry_id="e1")["items"], [])
            with self.assertRaises(ApiError):
                svc.read_image(folders, token)
            root.rename(root.with_name("Offline"))
            self.assertEqual(svc.list_extras(folders, entry_id="e1")["items"], [])
            with self.assertRaises(ApiError):
                svc.read_image(folders, token)
            self.directory_link(root, outside)
            self.assertIsNone(_resolve_dir(saved, ""))

    def test_resolve_dir_rejects_unsafe_paths_and_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "Audiobooks"
            (root / "Author" / "Book").mkdir(parents=True)
            (root / "Author" / "Book" / "a.m4b").write_bytes(b"audio")
            (Path(tmp) / "outside").mkdir()
            folder = {"id": "books", "path": str(root)}
            self.assertIsNotNone(_resolve_dir(folder, ""))
            self.assertIsNotNone(_resolve_dir(folder, "Author/Book"))
            for bad in ("../outside", "Author/../..", "/Author", "C:/Windows", "Author\\Book",
                        "Author//Book", "Author/./Book", "Author/Book\x01", "Author/Book:x",
                        "Author/Book/a.m4b", "Missing"):
                self.assertIsNone(_resolve_dir(folder, bad), bad)
            self.assertIsNone(_resolve_dir(None, ""))

            # A junction or symlink inside the root must not be followed out of it.
            link = root / "Author" / "Maps"
            self.directory_link(link, Path(tmp) / "outside")
            self.assertIsNone(_resolve_dir(folder, "Author/Maps"))

    def test_companion_folder_names_match_whole_words_only(self):
        for name in ("Maps & Art", "Artwork & Maps", "maps", "ARTWORK", "Art", "Extras", "Bonus",
                     "Illustrations", "Images", "Appendix", "Companion", "Bonus_Maps"):
            self.assertIsNotNone(_COMPANION_DIR_RE.search(name), name)
        for name in ("Part 1", "Martin", "Disc 2", "Chapters", "Smart Audio"):
            self.assertIsNone(_COMPANION_DIR_RE.search(name), name)


def _large_png(width: int = 200, height: int = 200) -> bytes:
    """A valid RGB PNG whose random pixels keep it above 100 KiB after compression."""
    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)

    rows = b"".join(b"\x00" + os.urandom(width * 3) for _ in range(height))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b""))


class BookExtrasRouteTests(unittest.TestCase):
    """Real HTTP round trips through ThreadingServer and the control-route query gate."""

    def setUp(self) -> None:
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        tmp = Path(temporary.name).resolve()
        root = tmp / "Audiobooks"
        state = tmp / "state"
        state.mkdir()
        book_dir = root / "C. S. Lewis" / "The Chronicles of Narnia"
        maps_dir = book_dir / "Maps & Art"
        maps_dir.mkdir(parents=True)
        rel = "C. S. Lewis/The Chronicles of Narnia/Narnia.m4b"
        (root / rel).write_bytes(b"audio")
        (book_dir / "Map of Narnia.png").write_bytes(TINY_PNG)
        (maps_dir / "Companion Map.png").write_bytes(TINY_PNG)

        folders = ComputerFolders(state / "computer-folders.json")
        folder = folders.add(str(root))
        folders.library = _FakeLibrary(
            {"e1": {"id": "e1", "folder": folder["id"], "rel": rel}},
            {folder["id"]: folders.saved_folder(folder["id"])},
        )
        runtime = dataclasses.replace(server.RUNTIME_PATHS, state_root=state, downloads_root=tmp / "downloads")
        self.enterContext(mock.patch.multiple(
            server, COMPUTER_FOLDERS=folders, BOOK_EXTRAS=BookExtrasService(state),
            RUNTIME_PATHS=runtime, SESSION_TOKEN=server.new_session_token(), _rate_log={},
        ))

        httpd = server.ThreadingServer(("127.0.0.1", 0), server.WorldMediaHandler)
        self.addCleanup(httpd.server_close)
        self.assertTrue(httpd.daemon_threads)
        thread = threading.Thread(target=httpd.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True)
        thread.start()
        self.addCleanup(self.stop_server, httpd, thread)
        self.port = httpd.server_port
        origin = f"http://127.0.0.1:{self.port}"

        status, payload = self.request_json("GET", "/api/v1/session")
        self.assertEqual(status, 200)
        self.token_header = {"X-WorldMedia-Token": payload["data"]["token"]}
        self.post_headers = {**self.token_header, "Origin": origin, "Content-Type": "application/json"}
        self.list_route = "/api/v1/computer/book-extras?" + urllib.parse.urlencode(
            {"entry_id": "e1", "book_key": "book:narnia"})

    def stop_server(self, httpd, thread) -> None:
        httpd.shutdown()
        thread.join(5)
        self.assertFalse(thread.is_alive())

    def request(self, method, route, headers=None, body=None):
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        try:
            connection.request(method, route, body, {"Connection": "close", **(headers or {})})
            response = connection.getresponse()
            return response.status, response.getheader("Content-Type") or "", response.read()
        finally:
            connection.close()

    def request_json(self, method, route, headers=None, body=None):
        status, _, data = self.request(method, route, headers, body)
        return status, json.loads(data)

    def test_list_with_query_returns_loose_and_companion_maps_and_serves_png(self):
        status, payload = self.request_json("GET", self.list_route, self.token_header)
        self.assertEqual(status, 200, payload)
        by_name = {item["name"]: item for item in payload["data"]["items"]}
        self.assertEqual(set(by_name), {"Map of Narnia.png", "Companion Map.png"})
        self.assertEqual(by_name["Companion Map.png"]["folder"], "Maps & Art")

        status, mime, data = self.request(
            "GET", BOOK_EXTRA_ROUTE + by_name["Companion Map.png"]["token"], self.token_header)
        self.assertEqual((status, mime), (200, "image/png"))
        self.assertEqual(data, TINY_PNG)

    def test_unknown_query_field_is_rejected_by_the_route_not_the_gate(self):
        status, payload = self.request_json("GET", "/api/v1/computer/book-extras?foo=bar", self.token_header)
        self.assertEqual(status, 400)
        self.assertEqual(payload["error"]["code"], "INVALID_BOOK_EXTRAS_QUERY")

    def test_list_without_session_token_is_forbidden(self):
        status, payload = self.request_json("GET", "/api/v1/computer/book-extras?entry_id=e1")
        self.assertEqual(status, 403)
        self.assertEqual(payload["error"]["code"], "INVALID_TOKEN")

    def test_list_with_query_still_uses_control_rate_limit(self):
        with mock.patch.object(server, "RATE_MAX_PER_WINDOW", 0):
            status, payload = self.request_json("GET", self.list_route, self.token_header)
        self.assertEqual(status, 429)
        self.assertEqual(payload["error"]["code"], "RATE_LIMITED")

    def test_other_control_routes_still_refuse_query_parameters(self):
        status, payload = self.request_json("GET", "/api/v1/computer/folders?x=1", self.token_header)
        self.assertEqual(status, 400)
        self.assertEqual(payload["error"]["code"], "QUERY_NOT_ALLOWED")

    def test_add_large_png_over_http_then_list_and_read_it(self):
        image = _large_png()
        self.assertGreater(len(image), 100 * 1024)
        body = json.dumps({"book_key": "book:narnia", "filename": "Big Map.png",
                           "data": base64.b64encode(image).decode("ascii")})
        status, payload = self.request_json(
            "POST", "/api/v1/computer/book-extras/add", self.post_headers, body)
        self.assertEqual(status, 200, payload)
        self.assertEqual(payload["data"]["item"]["source"], "added")

        status, payload = self.request_json("GET", self.list_route, self.token_header)
        self.assertEqual(status, 200, payload)
        added = [item for item in payload["data"]["items"] if item.get("source") == "added"]
        self.assertEqual(len(added), 1)
        status, mime, data = self.request("GET", BOOK_EXTRA_ROUTE + added[0]["token"], self.token_header)
        self.assertEqual((status, mime), (200, "image/png"))
        self.assertEqual(data, image)


if __name__ == "__main__":
    unittest.main()
