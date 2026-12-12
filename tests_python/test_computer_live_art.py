"""Embedded artwork and HTTP validators after editing a file in place."""
import os
import tempfile
import unittest
from pathlib import Path

from tests_python.test_computer_art import id3_tag, picture
from tests_python.test_computer_library import wait_for_scan
from worldmedia_computer import ComputerFolders
from worldmedia_computer_art import ComputerArt


class LiveArtworkTests(unittest.TestCase):
    def test_embedded_replacement_changes_version_and_etag_once(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        media = root / "music"
        media.mkdir()
        track = media / "Track.mp3"
        folders = ComputerFolders(root / "state" / "computer-folders.json", ffprobe=lambda refresh: "fake")
        folders.add(str(media))
        library = folders.library
        library._runner = lambda *_: {"streams": [
            {"codec_type": "audio", "codec_name": "mp3", "duration": "20"},
            {"codec_type": "video", "index": 1, "disposition": {"attached_pic": 1}},
        ]}
        self.addCleanup(library.shutdown)
        art = ComputerArt(root / "art", ffmpeg=lambda: None)
        self.addCleanup(art.shutdown)

        def scan():
            library.start()
            self.assertEqual(wait_for_scan(library)["phase"], "idle")
            [entry] = library.snapshot()["items"]
            return entry

        def edit(number):
            track.write_bytes(id3_tag([picture(number)]) + bytes(1024))
            stamp = 1700000000 + number
            os.utime(track, (stamp, stamp))
            entry = scan()
            result = art.read(folders, entry["id"])
            self.assertEqual(result[0], picture(number))
            return entry, result[2]

        old, old_tag = edit(1)
        new, new_tag = edit(2)
        self.assertEqual(old["id"], new["id"])
        self.assertEqual(old["size"], new["size"])
        self.assertNotEqual(old["art_ver"], new["art_ver"])
        self.assertNotEqual(old_tag, new_tag)
        self.assertEqual(scan()["art_ver"], new["art_ver"])
        self.assertEqual(art.read(folders, new["id"])[2], new_tag)
