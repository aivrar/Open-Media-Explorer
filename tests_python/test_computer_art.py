from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile
import threading
import time
import unittest
from unittest import mock
import wave
import zlib

from worldmedia_computer import ComputerFolders
from worldmedia_computer_art import ART_TIMEOUT, FAILURE_TTL, MAX_WAITING, ComputerArt, _file_sources, _run_ffmpeg
from worldmedia_computer_library import _file_id
from worldmedia_computer_probe import probe_fields
from worldmedia_security import ApiError


JPEG = b"\xff\xd8\xff\xd9"
PNG = b"\x89PNG\r\n\x1a\n"
WEBP = bytes.fromhex(
    "524946463c0000005745425056503820300000001002009d012a0200020002003425a00274ba01f801f80003c800"
    "fee669dffb5a038355fe67fffbef8511dbaff3140000"
)
WEBP_LOSSLESS = bytes.fromhex("524946461c000000574542505650384c0f0000002f0140000007d0ffc8fe0722a2ff0100")
FFMPEG = shutil.which("ffmpeg")


def png_chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))


def write_png(path, width, height, *, size=None):
    pixels = (b"\0" + b"\x00\x80\xff" * width) * height
    header = png_chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
    image = png_chunk(b"IDAT", zlib.compress(pixels)) + png_chunk(b"IEND", b"")
    padding = b""
    if size is not None:
        keyword = b"Comment\0"
        padding = png_chunk(b"tEXt", keyword + b"x" * (size - len(PNG + header + image + keyword) - 12))
    path.write_bytes(PNG + header + padding + image)


def jpeg_dimensions(data):
    if not data.startswith(b"\xff\xd8"):
        raise ValueError("Missing JPEG signature.")
    offset = 2
    while data[offset:offset + 1] == b"\xff":
        marker = data[offset + 1]
        if marker in (0xc0, 0xc1, 0xc2):
            height, width = struct.unpack_from(">HH", data, offset + 5)
            return width, height
        offset += 2 + struct.unpack_from(">H", data, offset + 2)[0]
    raise ValueError("Missing JPEG dimensions.")


class ComputerArtTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.media = self.root / "media"
        self.media.mkdir()
        self.cache = self.root / "cache" / "computer-art"
        self.folders = ComputerFolders(self.root / "state" / "computer-folders.json")
        self.folder = self.folders.add(str(self.media))
        self.song = self.media / "Song.wav"
        self.song.write_bytes(b"audio")
        self.cover = self.media / "Cover.png"
        self.cover.write_bytes(PNG)
        self.now = 0.0
        self.runner = mock.Mock(side_effect=self.render)
        self.art = self.service()

    def service(self, *, ffmpeg="ffmpeg", runner=None):
        art = ComputerArt(self.cache, ffmpeg=lambda: ffmpeg, runner=runner or self.runner, clock=lambda: self.now)
        self.addCleanup(art.shutdown)
        return art

    def item(self, path=None, **fields):
        path = path or self.song
        identity = _file_id(str(path))
        info = path.stat()
        entry = {"id": identity, "folder": self.folder["id"], "rel": path.relative_to(self.media).as_posix(),
                 "size": info.st_size, "mtime": info.st_mtime_ns, "kind": "audio", **fields}
        self.folders.library.load()
        with self.folders.library._lock:
            self.folders.library._items[identity] = entry
        return identity

    @staticmethod
    def render(command, *, timeout, cancelled):
        data = Path(command[command.index("-i") + 1]).read_bytes()
        Path(command[-1]).write_bytes(JPEG + data)
        return True

    def read(self, identity, **kwargs):
        return self.art.read(self.folders, identity, **kwargs)

    def assert_missing(self, identity):
        with self.assertRaises(ApiError) as error:
            self.read(identity)
        self.assertEqual((error.exception.status, error.exception.code), (404, "COMPUTER_ART_NOT_FOUND"))

    def test_file_cover_priority_keeps_both_candidates(self):
        for ext, genre, image, embedded_first in [
            ("M4B", "", "cover.jpg", True),
            ("m4b", "", "Map of Narnia.jpg", True),
            ("m4b", "", "Book.jpg", False),
            ("mp3", "Spoken Audiobook", "folder.jpg", True),
            ("mp3", "", "Map.jpg", True),
            ("mp3", "", "cover.jpg", False),
            ("mp3", "", "AlbumArtLarge.jpg", False),
        ]:
            with self.subTest(ext=ext, genre=genre, image=image):
                rel = f"Library/Book.{ext}"
                artwork = f"Library/{image}"
                entry = {"kind": "audio", "rel": rel, "ext": ext, "genre": genre,
                         "has_cover": True, "art": {"file": artwork}}
                cover = ("cover", rel)
                sidecar = ("sidecar", artwork)
                self.assertEqual(list(_file_sources(entry)), [cover, sidecar] if embedded_first else [sidecar, cover])

    def test_folder_picture_is_scoped_to_ancestors_and_shares_the_sidecar_cache(self):
        sub = self.media / "Sub"
        sub.mkdir()
        movie = sub / "Movie.mkv"
        movie.write_bytes(b"video")
        (sub / "Movie.png").write_bytes(PNG + b"movie")
        film = self.item(movie, kind="video", art={"file": "Sub/Movie.png"}, folder_art=["Cover.png"])
        song = self.item(art={"file": "Cover.png"})
        self.assertEqual(self.read(film, folder_depth=0), self.read(song))
        self.assertEqual(self.runner.call_count, 1)
        self.assertNotEqual(self.read(film), self.read(song))
        self.assertEqual(self.read(film, folder_depth=1), self.read(film))
        with self.assertRaises(ApiError) as error:
            self.read(film, folder_depth=2)
        self.assertEqual(error.exception.status, 404)

    def test_file_thumbnails_keep_format_3_and_folder_covers_use_format_4(self):
        identity = self.item(has_cover=True)
        info = self.song.stat()

        def key(version):
            fields = (identity, "cover", "Song.wav", info.st_size, info.st_mtime_ns, None, None, "small", "", version)
            return hashlib.sha256(json.dumps(fields).encode("ascii")).hexdigest() + ".jpg"

        self.read(identity)
        self.assertEqual({path.name for path in self.cache.glob("*.jpg")}, {key(3)})
        self.read(identity, folder_depth=0)
        self.assertEqual({path.name for path in self.cache.glob("*.jpg")}, {key(3), key(4)})
        self.assertEqual(self.runner.call_count, 2)

    def test_small_jpeg_png_and_webp_sidecars_skip_ffmpeg(self):
        self.art = self.service(runner=_run_ffmpeg)
        write_png(self.cover, 32, 32, size=512 * 1024)
        fixtures = (
            ("Poster.jpg", JPEG, "image/jpeg"),
            (self.cover.name, self.cover.read_bytes(), "image/png"),
            ("Poster.webp", WEBP, "image/webp"),
            ("Lossless.webp", WEBP_LOSSLESS, "image/webp"),
        )
        with mock.patch("worldmedia_computer_art.subprocess.Popen", side_effect=OSError("no ffmpeg")) as popen:
            for name, data, mime in fixtures:
                with self.subTest(name=name):
                    (self.media / name).write_bytes(data)
                    identity = self.item(art={"file": name})
                    self.assertEqual(self.read(identity)[:2], (data, mime))
                    self.assertEqual(self.read(identity, large=True)[:2], (data, mime))
            write_png(self.cover, 32, 32, size=6 * 1024 * 1024)
            identity = self.item(art={"file": self.cover.name})
            self.assertEqual(self.read(identity, large=True)[:2], (self.cover.read_bytes(), "image/png"))
            popen.assert_not_called()
            write_png(self.cover, 32, 32, size=512 * 1024 + 1)
            self.assert_missing(identity)
            write_png(self.cover, 32, 32, size=6 * 1024 * 1024 + 1)
            with self.assertRaises(ApiError) as error:
                self.read(identity, large=True)
            self.assertEqual(error.exception.status, 404)
            self.assertEqual(popen.call_count, 2)

    def test_animated_truncated_corrupt_and_oversized_rasters_skip_direct_serving(self):
        self.art = self.service(runner=_run_ffmpeg)
        write_png(self.cover, 32, 32)
        png = self.cover.read_bytes()
        apng = png[:33] + png_chunk(b"acTL", struct.pack(">II", 1, 0)) + png[33:]
        huge_png = PNG + png_chunk(b"IHDR", struct.pack(">IIBBBBB", 65536, 65536, 8, 2, 0, 0, 0)) + png[33:]

        def webp_chunk(kind, data):
            return struct.pack("<4sI", kind, len(data)) + data + b"\0" * (len(data) % 2)

        frame = webp_chunk(b"ANMF", b"\0" * 6 + b"\1\0\0" * 2 + b"\x64\0\0\0" + WEBP[12:])
        animated = (b"WEBP" + webp_chunk(b"VP8X", b"\x02\0\0\0" + b"\1\0\0" * 2)
                    + webp_chunk(b"ANIM", b"\0" * 6) + frame * 2)
        animated_webp = b"RIFF" + struct.pack("<I", len(animated)) + animated
        bad_chunk_size = WEBP[:16] + struct.pack("<I", 2 ** 32 - 1) + WEBP[20:]
        huge_webp = WEBP_LOSSLESS[:21] + struct.pack("<I", (1 << 28) - 1) + WEBP_LOSSLESS[25:]
        rejected = (
            PNG, png[:-1], png[:-1] + bytes([png[-1] ^ 1]), apng, huge_png,
            WEBP[:12], WEBP[:-1], bad_chunk_size, animated_webp, huge_webp,
        )
        identity = self.item(art={"file": self.cover.name})
        with mock.patch("worldmedia_computer_art.subprocess.Popen", side_effect=OSError("no ffmpeg")) as popen:
            for data in rejected:
                with self.subTest(header=data[:32]):
                    popen.reset_mock()
                    self.cover.write_bytes(data)
                    self.assert_missing(identity)
                    popen.assert_called_once()

    def test_folder_falls_back_to_readable_direct_tracks_then_child_folders_across_media_types(self):
        generated = self.media / "Generated"
        music = generated / "Music"
        music.mkdir(parents=True)
        own = generated / "Folder.png"
        own.write_bytes(PNG + b"own")
        child_cover = music / "Folder.png"
        child_cover.write_bytes(PNG + b"child")
        broken = generated / "A.mkv"
        broken.write_bytes(b"broken")
        anchor = self.item(broken, kind="video", error="Unreadable", folder_art=["Generated/Folder.png"])
        bare = generated / "B.wav"
        bare.write_bytes(b"bare")
        self.item(bare)
        direct = generated / "C.wav"
        direct.write_bytes(b"embedded")
        self.item(direct, has_cover=True)
        child = music / "Song.wav"
        child.write_bytes(b"child audio")
        self.item(child, folder_art=["Generated/Music/Folder.png"])

        def read():
            return self.read(anchor, folder_depth=1)[0]

        self.assertEqual(read(), JPEG + PNG + b"own")
        own.unlink()
        self.assertEqual(read(), JPEG + b"embedded")
        direct.unlink()
        broken.unlink()
        self.assertEqual(read(), JPEG + PNG + b"child")
        child_cover.unlink()
        with self.assertRaises(ApiError) as error:
            read()
        self.assertEqual(error.exception.code, "COMPUTER_ART_NOT_FOUND")
        inputs = [call.args[0][call.args[0].index("-i") + 1] for call in self.runner.call_args_list]
        self.assertEqual([Path(path).name for path in inputs], ["Folder.png", "C.wav", "Folder.png"])

    def test_folder_fallback_skips_snippet_covers_and_keeps_two_second_and_unknown_tracks(self):
        for name, seconds in (("00", 0.4), ("01", 2.0), ("02", None)):
            track = self.media / f"{name}.wav"
            with wave.open(str(track), "wb") as audio:
                audio.setparams((1, 2, 8000, 0, "NONE", "not compressed"))
                audio.writeframes(b"\0\0" * int(8000 * (seconds or 2)))
            cover = self.media / f"{name}.png"
            cover.write_bytes(PNG + name.encode())
            fields = {"duration": seconds} if seconds is not None else {}
            identity = self.item(track, art={"file": cover.name}, **fields)
            if name == "00":
                snippet = identity

        self.assertEqual(self.read(snippet, folder_depth=0)[0], JPEG + PNG + b"01")
        (self.media / "01.png").unlink()
        self.assertEqual(self.read(snippet, folder_depth=0)[0], JPEG + PNG + b"02")
        self.assertEqual(self.read(snippet)[0], JPEG + PNG + b"00")

    def test_sidecar_cover_then_video_frame_and_ffmpeg_arguments(self):
        identity = self.item(art={"file": self.cover.name}, has_cover=True, cover_stream=2, kind="video", duration=90)
        self.assertEqual(self.read(identity)[0], JPEG + PNG)
        self.cover.unlink()
        self.assertEqual(self.read(identity)[0], JPEG + b"audio")

        def read_frame(command, **kwargs):
            return False if "[cover]" in command else self.render(command, **kwargs)

        self.item(has_cover=True, kind="video", duration=90)
        self.runner.side_effect = read_frame
        self.assertEqual(self.read(identity, large=True)[0], JPEG + b"audio")
        sidecar, cover, bad_cover, frame = [call.args[0] for call in self.runner.call_args_list]
        self.assertIn("0:v:0", sidecar)
        self.assertEqual(cover[cover.index("-map") + 1], "0:2")
        self.assertEqual(bad_cover[bad_cover.index("-map") + 1], "[cover]")
        self.assertLess(bad_cover.index("-discard:V"), bad_cover.index("-i"))
        self.assertEqual(frame[frame.index("-map") + 1], "0:V:0")
        self.assertLess(frame.index("-ss"), frame.index("-i"))
        self.assertEqual(float(frame[frame.index("-ss") + 1]), 9)
        for command in (sidecar, cover, frame):
            self.assertEqual(command[command.index("-protocol_whitelist") + 1], "file")
            inputs = command[:command.index("-i")]
            if command is sidecar:
                self.assertEqual(inputs[inputs.index("-f") + 1], "png_pipe")
            else:
                self.assertNotIn("-f", inputs)
            self.assertEqual(command[command.index("-frames:v") + 1], "1")
            self.assertEqual(command[command.index("-q:v") + 1], "3")
            self.assertIn("-an", command)
            self.assertIn("-sn", command)
            self.assertEqual(Path(command[-1]).parent, self.cache)
        self.assertIn("min(iw,480)", sidecar[sidecar.index("-vf") + 1])
        self.assertIn("min(iw,1200)", frame[frame.index("-vf") + 1])
        self.assertEqual([call.kwargs["timeout"] for call in self.runner.call_args_list], [ART_TIMEOUT] * 4)
        self.assertEqual(list(self.cache.glob("thumb-*")), [])

    def test_probe_records_the_first_attached_picture_stream(self):
        streams = [{"index": 0, "codec_type": "video"}, {"index": 1, "codec_type": "audio"}]
        streams.extend({"index": number, "codec_type": "video", "disposition": {"attached_pic": 1}}
                       for number in (2, 3))
        entry = probe_fields({"streams": streams}, "Movie.mp4", "Media")
        self.assertTrue(entry["has_cover"])
        self.assertEqual(entry["cover_stream"], 2)
        self.assertEqual(entry["kind"], "video")

    def test_changed_media_does_not_reuse_the_indexed_cover_stream_number(self):
        identity = self.item(has_cover=True, cover_stream=2)
        self.song.write_bytes(b"different file")
        self.read(identity)
        command = self.runner.call_args.args[0]
        self.assertEqual(command[command.index("-map") + 1], "[cover]")

    def test_short_unknown_and_minimum_seek_times(self):
        for duration, expected in ((None, 0), (2, 1.96), (5.01, 5), (20, 5)):
            with self.subTest(duration=duration):
                self.song.write_bytes(str(duration).encode())
                self.read(self.item(kind="video", duration=duration))
                command = self.runner.call_args.args[0]
                self.assertAlmostEqual(float(command[command.index("-ss") + 1]), expected)

    def test_no_picture_or_allowed_media(self):
        self.assert_missing("f" * 24)
        self.assert_missing("not-an-id")
        self.assert_missing(self.item())
        self.assert_missing(self.item(art={"file": "../Cover.png"}))
        self.assert_missing(self.item(art={"file": "missing.png"}))
        directory = self.media / "Directory.png"
        directory.mkdir()
        self.assert_missing(self.item(art={"file": directory.name}))
        identity = self.item(art={"file": self.cover.name})
        self.song.unlink()
        self.assert_missing(identity)
        self.song.mkdir()
        self.assert_missing(identity)
        self.song.rmdir()
        self.song.write_bytes(b"audio")
        self.folders.remove(self.folder["id"])
        self.assert_missing(identity)
        self.runner.assert_not_called()

    def test_ffmpeg_sidecar_format_comes_from_magic_bytes(self):
        identity = self.item(art={"file": self.cover.name})
        for data, demuxer in ((JPEG, "jpeg_pipe"), (PNG, "png_pipe"),
                              (b"RIFF\x00\x00\x00\x00WEBP", "webp_pipe")):
            with self.subTest(demuxer=demuxer):
                self.cover.write_bytes(data)
                self.assertEqual(self.read(identity)[0], JPEG + data)
                command = self.runner.call_args.args[0]
                self.assertEqual(command[command.index("-f") + 1], demuxer)
                self.assertEqual(command[command.index("-format_whitelist") + 1], demuxer)
        self.cover.write_bytes(b"<svg/>")
        self.assert_missing(identity)
        self.assertEqual(self.runner.call_count, 3)

    def test_passthrough_checks_magic_and_size_when_ffmpeg_is_unavailable(self):
        self.art = self.service(ffmpeg=None)
        identity = self.item(art={"file": self.cover.name}, has_cover=True, kind="video")
        write_png(self.cover, 32, 32)
        png = self.cover.read_bytes()
        for data, mime in ((JPEG, "image/jpeg"), (png, "image/png"), (WEBP, "image/webp")):
            with self.subTest(mime=mime):
                self.cover.write_bytes(data)
                self.assertEqual(self.read(identity, large=True)[:2], (data, mime))
        for data in (b"<svg/>", PNG, WEBP[:-1]):
            self.cover.write_bytes(data)
            self.assert_missing(identity)
        with self.cover.open("wb") as handle:
            handle.write(PNG)
            handle.truncate(6 * 1024 * 1024 + 1)
        self.assert_missing(identity)
        self.assert_missing(self.item(has_cover=True))
        self.assert_missing(self.item(kind="video"))
        self.runner.assert_not_called()

    def test_cache_key_uses_source_size_mtime_and_output_size(self):
        identity = self.item(art={"file": self.cover.name})
        first = self.read(identity)
        self.assertEqual(self.read(identity), first)
        self.runner.assert_called_once()
        self.read(identity, large=True)
        original = self.cover.stat()
        self.cover.write_bytes(PNG + b"!")
        os.utime(self.cover, ns=(original.st_atime_ns, original.st_mtime_ns))
        self.assertNotEqual(self.read(identity)[2], first[2])
        os.utime(self.cover, ns=(original.st_atime_ns, original.st_mtime_ns + 1_000_000_000))
        self.read(identity)
        second_cover = self.media / "Another.png"
        second_cover.write_bytes(self.cover.read_bytes())
        os.utime(second_cover, ns=(original.st_atime_ns, self.cover.stat().st_mtime_ns))
        self.item(art={"file": second_cover.name})
        self.read(identity)
        self.assertEqual(self.runner.call_count, 5)
        self.assertEqual(len(list(self.cache.glob("*.jpg"))), 5)

    def test_cache_key_uses_the_current_cover_stream_and_frame_time(self):
        for fields, option, expected in (
            ({"has_cover": True, "cover_stream": 1}, "-map", "0:1"),
            ({"has_cover": True, "cover_stream": 2}, "-map", "0:2"),
            ({"kind": "video", "duration": 50}, "-ss", "5.000000"),
            ({"kind": "video", "duration": 90}, "-ss", "9.000000"),
            ({"kind": "video", "duration": 2, "fps": 25}, "-ss", "1.960000"),
            ({"kind": "video", "duration": 2, "fps": 50}, "-ss", "1.980000"),
        ):
            with self.subTest(fields=fields):
                self.runner.reset_mock()
                self.read(self.item(**fields))
                self.runner.assert_called_once()
                command = self.runner.call_args.args[0]
                self.assertEqual(command[command.index(option) + 1], expected)

    def test_rendered_picture_is_returned_when_cache_replace_fails(self):
        identity = self.item(art={"file": self.cover.name})
        with mock.patch("worldmedia_computer_art.os.replace", side_effect=PermissionError) as replace:
            self.assertEqual(self.read(identity)[0], JPEG + PNG)
            replace.assert_called_once()
        self.assertEqual(list(self.cache.iterdir()), [])
        self.assertEqual(self.read(identity)[0], JPEG + PNG)
        self.assertEqual(self.runner.call_count, 2)
        self.assertEqual(len(list(self.cache.glob("*.jpg"))), 1)

    def test_picture_is_rendered_uncached_when_cache_cannot_be_written(self):
        identity = self.item(art={"file": self.cover.name})
        self.cache.parent.mkdir()
        self.cache.touch()
        self.assertEqual(self.read(identity)[0], JPEG + PNG)
        self.cache.unlink()
        self.cache.mkdir()
        mkstemp = tempfile.mkstemp

        def read_only_cache(**kwargs):
            if kwargs.get("dir") == self.cache:
                raise PermissionError
            return mkstemp(**kwargs)

        with mock.patch("worldmedia_computer_art.tempfile.mkstemp", side_effect=read_only_cache):
            self.assertEqual(self.read(identity)[0], JPEG + PNG)
        self.assertEqual(self.runner.call_count, 2)
        for call in self.runner.call_args_list:
            temporary = Path(call.args[0][-1])
            self.assertEqual(temporary.parent, Path(tempfile.gettempdir()))
            self.assertFalse(temporary.exists())
        self.assertEqual(list(self.cache.iterdir()), [])

    def test_failed_ffmpeg_is_remembered_for_ten_minutes(self):
        identity = self.item(has_cover=True)
        self.runner.return_value = False
        self.runner.side_effect = None
        self.assert_missing(identity)
        self.now += FAILURE_TTL - 1
        self.assert_missing(identity)
        self.runner.assert_called_once()
        self.now += 1
        self.assert_missing(identity)
        self.assertEqual(self.runner.call_count, 2)
        self.song.write_bytes(b"changed")
        self.assert_missing(identity)
        self.assertEqual(self.runner.call_count, 3)

    def test_cache_is_trimmed_off_thread_in_least_recently_used_order(self):
        self.cache.mkdir(parents=True)
        paths = [self.cache / (character * 64 + ".jpg") for character in "abc"]
        for index, path in enumerate(paths):
            path.write_bytes((JPEG * 4)[:15])
            os.utime(path, (index + 1, index + 1))
        unrelated = self.cache / "untouched.jpg"
        unrelated.write_bytes(b"untouched")
        with mock.patch("worldmedia_computer_art.CACHE_LIMIT", 40), mock.patch("worldmedia_computer_art.CACHE_TARGET", 32):
            trimmed = threading.Event()
            caller = threading.current_thread()
            trim = self.art._trim_cache

            def observe_trim():
                self.assertIsNot(threading.current_thread(), caller)
                trim()
                trimmed.set()

            with mock.patch.object(self.art, "_trim_cache", side_effect=observe_trim) as observed:
                self.art._cached(paths[0])  # Reading changes the oldest entry to the newest.
                self.assertTrue(trimmed.wait(3))
                self.assertTrue(paths[0].exists())
                self.assertFalse(paths[1].exists())
                self.assertTrue(paths[2].exists())
                self.assertTrue(unrelated.exists())
                self.art._schedule_trim()
                observed.assert_called_once()
                self.now += 60
                trimmed.clear()
                self.art._schedule_trim()
                self.assertTrue(trimmed.wait(3))
                self.assertEqual(observed.call_count, 2)

    def test_two_jobs_bounded_queue_and_disconnected_waiter(self):
        self.assertEqual(MAX_WAITING, 200)
        identity = self.item(art={"file": self.cover.name}, has_cover=True)
        other = self.media / "Other.wav"
        other.write_bytes(b"other")
        second_identity = self.item(other, has_cover=True)
        started = threading.Barrier(3)
        release = threading.Event()
        gone = threading.Event()

        def blocked_render(command, **kwargs):
            if "0:v:0" in command:
                started.wait(4)
                self.assertTrue(release.wait(4))
            return self.render(command, **kwargs)

        self.runner.side_effect = blocked_render
        # A smaller limit exercises the same overflow branch without creating 200 threads.
        # Two running jobs here too (the app runs four): the test fills exactly two slots.
        with (mock.patch("worldmedia_computer_art.MAX_WAITING", 2),
              mock.patch("worldmedia_computer_art.MAX_RUNNING", 2),
              ThreadPoolExecutor(max_workers=4) as pool):
            first = pool.submit(self.read, identity)
            second = pool.submit(self.read, identity, large=True)
            try:
                started.wait(4)
                disconnected = pool.submit(self.read, second_identity, client_gone=gone.is_set)
                duplicate = pool.submit(self.read, identity)
                deadline = time.monotonic() + 3
                while time.monotonic() < deadline:
                    with self.art._condition:
                        if len(self.art._waiting) == 2:
                            break
                    time.sleep(0.01)
                else:
                    self.fail("Both requests should be waiting for a job slot.")
                with self.assertRaises(ApiError) as error:
                    self.read(second_identity, large=True)
                self.assertEqual(error.exception.status, 503)
                self.assertTrue(error.exception.retryable)
                self.assertEqual(self.runner.call_count, 2)
                gone.set()
                with self.assertRaises(ConnectionAbortedError):
                    disconnected.result(timeout=3)
            finally:
                release.set()
            self.assertEqual(first.result(timeout=3), duplicate.result(timeout=3))
            self.assertEqual(second.result(timeout=3)[1], "image/jpeg")
            self.assertEqual(self.runner.call_count, 2)

    def test_shutdown_kills_and_reaps_an_active_ffmpeg_child(self):
        self.art = self.service(runner=_run_ffmpeg)
        identity = self.item(has_cover=True)
        launched = threading.Event()
        child = mock.MagicMock()
        child.__enter__.return_value = child
        child.poll.return_value = None
        child.stderr.read1.return_value = b""

        def wait_for_child(timeout=None):
            if timeout is None:
                return 1
            launched.set()
            self.art._cancel.wait(timeout)
            raise subprocess.TimeoutExpired("ffmpeg", timeout)

        child.wait.side_effect = wait_for_child
        with mock.patch("worldmedia_computer_art.subprocess.Popen", return_value=child) as popen:
            with ThreadPoolExecutor(max_workers=1) as pool:
                future = pool.submit(self.read, identity)
                self.assertTrue(launched.wait(3))
                self.assertTrue(self.art.shutdown(timeout=3))
                with self.assertRaises(ApiError) as error:
                    future.result(timeout=3)
                self.assertEqual(error.exception.status, 503)
            self.assertFalse(popen.call_args.kwargs["shell"])
        child.kill.assert_called_once_with()
        child.__exit__.assert_called_once()
        self.assertEqual(list(self.cache.iterdir()), [])

    @unittest.skipUnless(FFMPEG, "ffmpeg is not on PATH")
    def test_real_ffmpeg_generates_a_jpeg_without_enlarging(self):
        self.art = ComputerArt(self.cache, ffmpeg=lambda: FFMPEG)
        self.addCleanup(self.art.shutdown)
        self.song = self.media / "Canción ♫.wav"
        with wave.open(str(self.song), "wb") as track:
            track.setparams((1, 2, 8000, 0, "NONE", "not compressed"))
            track.writeframes(b"\0\0" * 400)
        self.cover = self.media / "Canción ♫.png"
        write_png(self.media / "cover0.png", 32, 32)
        write_png(self.media / "cover1.png", 32, 32)
        for path in (self.cover, self.media / "cover%d.png"):
            with self.subTest(name=path.name):
                # A valid oversized PNG exercises the real renderer at both output sizes.
                write_png(path, 640, 32, size=6 * 1024 * 1024 + 1)
                identity = self.item(art={"file": path.name})
                data, mime, _ = self.read(identity)
                self.assertEqual(mime, "image/jpeg")
                self.assertEqual(jpeg_dimensions(data), (480, 24))
                self.assertEqual(jpeg_dimensions(self.read(identity, large=True)[0]), (640, 32))

    def test_purge_clears_failures_disk_cache_and_blocks_in_flight_repopulation(self):
        identity = self.item(has_cover=True)
        # 1. Cached failure is forgotten immediately after purge().
        self.runner.return_value = False
        self.runner.side_effect = None
        self.assert_missing(identity)
        self.runner.assert_called_once()
        self.art.purge()
        self.runner.side_effect = self.render
        data, mime, _ = self.read(identity)
        self.assertEqual(mime, "image/jpeg")
        self.assertTrue(data.startswith(b"\xff\xd8\xff"))
        self.assertGreaterEqual(len(list(self.cache.glob("*.jpg"))), 1)

        # 2. purge(remove_files=True) deletes cached disk JPEGs and invalidates in-flight renders.
        removed = self.art.purge(remove_files=True)
        self.assertGreaterEqual(removed, 1)
        self.assertEqual(list(self.cache.glob("*.jpg")), [])

        started = threading.Event()
        release = threading.Event()

        def slow_render(command, **kwargs):
            started.set()
            self.assertTrue(release.wait(3))
            return self.render(command, **kwargs)

        self.runner.side_effect = slow_render
        with ThreadPoolExecutor(max_workers=1) as pool:
            future = pool.submit(self.read, identity)
            self.assertTrue(started.wait(3))
            self.art.purge(remove_files=True)
            release.set()
            data2, mime2, _ = future.result(timeout=3)
            self.assertEqual(mime2, "image/jpeg")
            self.assertTrue(data2.startswith(b"\xff\xd8\xff"))
        # Because purge happened mid-render, the stale output must NOT have been committed to disk cache.
        self.assertEqual(list(self.cache.glob("*.jpg")), [])

    def test_embedded_mp3_flac_and_m4a_covers_extract_in_process_without_ffmpeg(self):
        import struct
        sample_jpeg = b"\xff\xd8\xff\xe0" + b"JFIF" + (b"\x42" * 64)

        # 1. MP3 with ID3v2.3 APIC front cover
        apic = b"\x00image/jpeg\x00\x03\x00" + sample_jpeg
        frame = b"APIC" + struct.pack(">IH", len(apic), 0) + apic
        sz = len(frame)
        sync = bytes([(sz >> 21) & 0x7F, (sz >> 14) & 0x7F, (sz >> 7) & 0x7F, sz & 0x7F])
        mp3 = self.media / "embedded.mp3"
        mp3.write_bytes(b"ID3\x03\x00\x00" + sync + frame + (b"\x00" * 64))
        mp3_id = self.item(mp3, has_cover=True, ext="mp3")

        # 2. FLAC with PICTURE block (type 6)
        mime_b = b"image/jpeg"
        pic = (struct.pack(">II", 3, len(mime_b)) + mime_b
               + struct.pack(">IIIIII", 0, 100, 100, 24, 0, len(sample_jpeg)) + sample_jpeg)
        flac = self.media / "embedded.flac"
        flac.write_bytes(b"fLaC" + struct.pack(">I", (0x86 << 24) | len(pic)) + pic + (b"\x00" * 32))
        flac_id = self.item(flac, has_cover=True, ext="flac")

        # 3. M4A with moov -> udta -> meta -> ilst -> covr -> data
        def atom(tag, payload):
            return struct.pack(">I4s", 8 + len(payload), tag) + payload
        data_atom = atom(b"data", struct.pack(">II", 13, 0) + sample_jpeg)
        moov = atom(b"moov", atom(b"udta", atom(b"meta", b"\x00\x00\x00\x00" + atom(b"ilst", atom(b"covr", data_atom)))))
        m4a = self.media / "embedded.m4a"
        m4a.write_bytes(atom(b"ftyp", b"M4A \x00\x00\x00\x00") + moov)
        m4a_id = self.item(m4a, has_cover=True, ext="m4a")

        for identity in (mp3_id, flac_id, m4a_id):
            data, mime, _ = self.read(identity)
            self.assertEqual(data, sample_jpeg)
            self.assertEqual(mime, "image/jpeg")
        self.runner.assert_not_called()

    def test_audiobook_folder_prefers_embedded_m4b_cover_over_loose_map_jpg(self):
        book_dir = self.media / "Narnia"
        book_dir.mkdir()
        (book_dir / "Map of Narnia.jpg").write_bytes(JPEG + b"map")
        book = book_dir / "The Chronicles of Narnia.m4b"
        book.write_bytes(b"embedded-m4b-cover")
        book_id = self.item(
            book, ext="m4b", has_cover=True,
            art={"file": "Narnia/Map of Narnia.jpg"},
            folder_art=["Narnia/Map of Narnia.jpg"],
        )
        self.assertEqual(self.read(book_id, folder_depth=1)[0], JPEG + b"embedded-m4b-cover")

    def test_video_frame_timeout_returns_503_without_poisoning_failure_cache(self):
        from worldmedia_computer_art import FfmpegResult
        movie = self.media / "Anime.mkv"
        movie.write_bytes(b"video-data")
        vid_id = self.item(movie, kind="video", duration=1400)
        calls = []

        def flaky(command, **kwargs):
            calls.append(command)
            if len(calls) == 1:
                return FfmpegResult.TIMEOUT
            return self.render(command, **kwargs)

        self.runner.side_effect = flaky
        with self.assertRaises(ApiError) as error:
            self.read(vid_id)
        self.assertEqual((error.exception.status, error.exception.code), (503, "COMPUTER_ART_TIMEOUT"))
        self.assertEqual(self.read(vid_id)[0], JPEG + b"video-data")
        cmd = calls[0]
        self.assertIn("-noaccurate_seek", cmd)
        self.assertLess(cmd.index("-noaccurate_seek"), cmd.index("-i"))

    def disconnect(self):
        """The saved folder's drive is not connected: no file is reachable and the root is gone."""
        return (mock.patch.object(self.folders, "allowed_path", return_value=None),
                mock.patch.object(self.folders, "connected_root", return_value=None))

    def tagged_mp3(self, name="Tagged.mp3"):
        sample = b"\xff\xd8\xff\xe0JFIF" + b"\x42" * 64
        apic = b"\x00image/jpeg\x00\x03\x00" + sample
        frame = b"APIC" + struct.pack(">IH", len(apic), 0) + apic
        size = len(frame)
        sync = bytes([(size >> 21) & 0x7F, (size >> 14) & 0x7F, (size >> 7) & 0x7F, size & 0x7F])
        path = self.media / name
        path.write_bytes(b"ID3\x03\x00\x00" + sync + frame + b"\x00" * 64)
        return path, sample

    def test_direct_pictures_are_cached_and_shown_while_the_drive_is_not_connected(self):
        self.art = self.service(runner=_run_ffmpeg)
        poster = self.media / "Poster.jpg"
        poster.write_bytes(JPEG + b"poster")
        sidecar_id = self.item(art={"file": poster.name})
        mp3, sample = self.tagged_mp3()
        cover_id = self.item(mp3, has_cover=True, ext="mp3")
        other = self.media / "Other.wav"
        other.write_bytes(b"other")
        uncached_id = self.item(other, has_cover=True)
        with mock.patch("worldmedia_computer_art.subprocess.Popen", side_effect=OSError("no ffmpeg")) as popen:
            self.assertEqual(self.read(sidecar_id)[:2], (JPEG + b"poster", "image/jpeg"))
            self.assertEqual(self.read(cover_id)[:2], (sample, "image/jpeg"))
            self.assertEqual(len(list(self.cache.glob("*.jpg"))), 2)
            self.assertEqual(len(list(self.cache.glob("*.json"))), 1, "one offline pointer for the sidecar")
            # The next visit comes from the cache without reading the picture again.
            with (mock.patch("worldmedia_computer_art._image_bytes", side_effect=AssertionError),
                  mock.patch("worldmedia_computer_art.extract_embedded_cover", side_effect=AssertionError)):
                self.assertEqual(self.read(sidecar_id)[0], JPEG + b"poster")
                self.assertEqual(self.read(cover_id)[0], sample)
            allowed, connected = self.disconnect()
            with allowed, connected:
                self.assertEqual(self.read(sidecar_id)[:2], (JPEG + b"poster", "image/jpeg"))
                self.assertEqual(self.read(cover_id)[:2], (sample, "image/jpeg"))
                self.assert_missing(uncached_id)
                self.assertEqual(self.read(sidecar_id, large=True)[:2], (JPEG + b"poster", "image/jpeg"))
            popen.assert_not_called()
        # A picture removed from a connected drive is not brought back from the cache.
        poster.unlink()
        self.assert_missing(sidecar_id)
        self.assertEqual(self.art.purge(remove_files=True), 3)
        self.assertEqual(list(self.cache.iterdir()), [])

    def test_ffmpeg_thumbnails_are_shown_while_the_drive_is_not_connected(self):
        movie = self.media / "Film.mkv"
        movie.write_bytes(b"video")
        film = self.item(movie, kind="video", duration=90)
        song = self.item(art={"file": self.cover.name})
        frame = self.read(film)[0]
        cover = self.read(song)[0]
        self.assertEqual(self.runner.call_count, 2)
        allowed, connected = self.disconnect()
        with allowed, connected:
            self.assertEqual(self.read(film), (frame, "image/jpeg", '"' + hashlib.sha256(frame).hexdigest() + '"'))
            self.assertEqual(self.read(song)[0], cover)
            # The folder cover falls back to the film's cached file thumbnail, the same order as when connected.
            self.assertEqual(self.read(film, folder_depth=0)[0], frame)
        self.assertEqual(self.runner.call_count, 2)
        # Upgrades: an old cached thumbnail without the pointer gains one on its next visit.
        [pointer] = self.cache.glob("*.json")
        pointer.unlink()
        self.read(song)
        self.assertEqual(len(list(self.cache.glob("*.json"))), 1)
        self.assertEqual(self.runner.call_count, 2)
        movie.unlink()
        self.assert_missing(film)

    def test_nothing_is_written_while_caches_are_turned_off(self):
        saving = [False]
        art = ComputerArt(self.cache, ffmpeg=lambda: "ffmpeg", runner=self.runner, clock=lambda: self.now,
                          cache_enabled=lambda: saving[0])
        self.addCleanup(art.shutdown)
        identity = self.item(art={"file": self.cover.name})
        for _ in range(2):
            self.assertEqual(art.read(self.folders, identity)[0], JPEG + PNG)
        self.assertEqual(self.runner.call_count, 2)
        mp3, sample = self.tagged_mp3()
        self.assertEqual(art.read(self.folders, self.item(mp3, has_cover=True, ext="mp3"))[0], sample)
        self.assertFalse(self.cache.exists() and any(self.cache.iterdir()))
        saving[0] = True
        art.read(self.folders, identity)
        self.assertEqual(len(list(self.cache.glob("*.jpg"))), 1)

    def test_offline_fallbacks_serve_prepared_small_thumbnails_for_folders_and_large_views(self):
        album_dir = self.media / "Album"
        video_dir = self.media / "Videos"
        album_dir.mkdir()
        video_dir.mkdir()
        mp3, sample = self.tagged_mp3("Album/01.mp3")
        cover_id = self.item(mp3, has_cover=True, ext="mp3", art_ver="ver-cover-1")
        movie = video_dir / "Movie.mkv"
        movie.write_bytes(b"video-bytes")
        film_id = self.item(movie, kind="video", duration=120, art_ver="ver-film-1")

        # Prepare library caches only large=False, folder_depth=None.
        self.assertEqual(self.read(cover_id)[:2], (sample, "image/jpeg"))
        frame = self.read(film_id)[0]
        self.assertEqual(frame, JPEG + b"video-bytes")
        calls_online = self.runner.call_count

        allowed, connected = self.disconnect()
        with allowed, connected:
            # Folder tiles (folder_depth=0 and 1) fall back from format 4 to cached format 3.
            self.assertEqual(self.read(cover_id, folder_depth=0)[:2], (sample, "image/jpeg"))
            self.assertEqual(self.read(cover_id, folder_depth=1)[:2], (sample, "image/jpeg"))
            self.assertEqual(self.read(film_id, folder_depth=1)[0], frame)
            # Large detail views fall back from large to cached small.
            self.assertEqual(self.read(cover_id, large=True)[:2], (sample, "image/jpeg"))
            self.assertEqual(self.read(film_id, large=True)[0], frame)
        self.assertEqual(self.runner.call_count, calls_online)

    def test_sidecar_cached_without_ffmpeg_serves_offline_for_large_and_folder_views(self):
        self.art = self.service(ffmpeg=None)
        sub = self.media / "BoxSet"
        sub.mkdir()
        poster = sub / "Cover.jpg"
        poster.write_bytes(JPEG + b"boxset-art")
        track1 = sub / "01.wav"
        track2 = sub / "02.wav"
        track1.write_bytes(b"track-one")
        track2.write_bytes(b"track-two")
        first_id = self.item(
            track1, art={"file": "BoxSet/Cover.jpg"}, folder_art=["BoxSet/Cover.jpg"], art_ver="track-1-ver",
        )
        second_id = self.item(
            track2, art={"file": "BoxSet/Cover.jpg"}, folder_art=["BoxSet/Cover.jpg"], art_ver="track-2-ver",
        )

        # Online small fetch with no FFmpeg must cache the image and write the offline pointer.
        self.assertEqual(self.read(first_id)[:2], (JPEG + b"boxset-art", "image/jpeg"))
        self.assertEqual(len(list(self.cache.glob("*.jpg"))), 1)
        self.assertEqual(len(list(self.cache.glob("*.json"))), 1)

        allowed, connected = self.disconnect()
        with allowed, connected:
            self.assertEqual(self.read(first_id)[:2], (JPEG + b"boxset-art", "image/jpeg"))
            self.assertEqual(self.read(first_id, large=True)[:2], (JPEG + b"boxset-art", "image/jpeg"))
            self.assertEqual(self.read(first_id, folder_depth=0)[:2], (JPEG + b"boxset-art", "image/jpeg"))
            self.assertEqual(self.read(first_id, folder_depth=1)[:2], (JPEG + b"boxset-art", "image/jpeg"))
            # Another track sharing the same sidecar (different art_ver) also resolves offline.
            self.assertEqual(self.read(second_id, large=True)[:2], (JPEG + b"boxset-art", "image/jpeg"))
            self.assertEqual(self.read(second_id, folder_depth=1)[:2], (JPEG + b"boxset-art", "image/jpeg"))
        self.runner.assert_not_called()
        self.assertEqual(len(list(self.cache.glob("*.json"))), 1)
