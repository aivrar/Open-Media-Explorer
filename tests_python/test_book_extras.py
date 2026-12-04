"""Focused tests for worldmedia_book_extras (auto-discovery, CBZ reading, and portable uploads)."""
from __future__ import annotations

import base64
import tempfile
import unittest
import zipfile
from pathlib import Path

from worldmedia_book_extras import BookExtrasService
from worldmedia_security import ApiError


TINY_PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc`\x00\x00\x00\x02\x00\x01H\xaf\xa4q"
    b"\x00\x00\x00\x00IEND\xaeB`\x82"
)
TINY_JPG = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00\xff\xd9"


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

    def allowed_path(self, folder: dict | None, rel: str) -> Path | None:
        if not folder:
            return None
        base = Path(folder["path"]).resolve()
        candidate = (base / rel).resolve()
        try:
            candidate.relative_to(base)
        except ValueError:
            return None
        return candidate if candidate.exists() else None


class BookExtrasTests(unittest.TestCase):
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


if __name__ == "__main__":
    unittest.main()
