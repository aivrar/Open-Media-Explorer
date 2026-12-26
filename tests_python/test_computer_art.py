import base64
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
from worldmedia_computer_art import (
    ART_TIMEOUT, FAILURE_TTL, MAX_WAITING, ComputerArt, _file_sources, _run_ffmpeg, extract_embedded_cover,
    extract_embedded_images, has_embedded_picture,
)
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


def picture(number, size=64):
    """A small JPEG-looking picture; each number gives different bytes of the same length."""
    return b"\xff\xd8\xff\xe0" + bytes([number]) * (size - 4)


def synchsafe(size):
    return bytes([(size >> 21) & 0x7F, (size >> 14) & 0x7F, (size >> 7) & 0x7F, size & 0x7F])


def id3_tag(pictures, types=None):
    """An ID3v2.3 tag holding one APIC frame per picture, in order."""
    types = types or [0] * len(pictures)
    frames = b""
    for number, (data, kind) in enumerate(zip(pictures, types)):
        body = b"\x00image/jpeg\x00" + bytes([kind]) + f"picture {number}".encode("ascii") + b"\x00" + data
        frames += b"APIC" + struct.pack(">IH", len(body), 0) + body
    return b"ID3\x03\x00\x00" + synchsafe(len(frames)) + frames


def mp4_file(pictures):
    """An M4B/M4A file whose covr item holds one data atom per picture, in order."""
    def atom(tag, payload):
        return struct.pack(">I4s", 8 + len(payload), tag) + payload
    covr = atom(b"covr", b"".join(atom(b"data", struct.pack(">II", 13, 0) + data) for data in pictures))
    moov = atom(b"moov", atom(b"udta", atom(b"meta", b"\x00\x00\x00\x00" + atom(b"ilst", covr))))
    return atom(b"ftyp", b"M4B \x00\x00\x00\x00") + moov


def flac_picture(data, kind=3):
    mime = b"image/jpeg"
    return (struct.pack(">II", kind, len(mime)) + mime
            + struct.pack(">IIIIII", 0, 1, 1, 24, 0, len(data)) + data)


def flac_file(pictures, types):
    blocks = b""
    for number, (data, kind) in enumerate(zip(pictures, types)):
        body = flac_picture(data, kind)
        last = 0x80 if number == len(pictures) - 1 else 0
        blocks += bytes([last | 6]) + len(body).to_bytes(3, "big") + body
    return b"fLaC" + blocks + b"\x00" * 32


def opus_file(pictures):
    """An Ogg Opus file whose comment header holds one METADATA_BLOCK_PICTURE per picture."""
    def page(packet):
        # One Ogg page holds at most 255 segments. A bigger picture is split across
        # pages; a short packet stays one page, with the same bytes as before.
        out = bytearray()
        pos = 0
        while True:
            chunk = packet[pos:pos + 255 * 255]
            pos += len(chunk)
            done = pos >= len(packet)
            parts = [255] * (len(chunk) // 255)
            remain = len(chunk) % 255
            if done:
                parts.append(remain)
            elif remain:
                parts.append(remain)
            if not parts:
                parts = [0]
            out += b"OggS\x00" + b"\x00" * 21 + bytes([len(parts)]) + bytes(parts) + chunk
            if done:
                break
        return bytes(out)
    comments = [b"METADATA_BLOCK_PICTURE=" + base64.b64encode(flac_picture(data)) for data in pictures]
    tags = (b"OpusTags" + struct.pack("<I", 4) + b"test" + struct.pack("<I", len(comments))
            + b"".join(struct.pack("<I", len(comment)) + comment for comment in comments))
    return page(b"OpusHead\x01\x02" + b"\x00" * 9) + page(tags) + b"\x00" * 32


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
            self.assertEqual(len(list(self.cache.glob("*.json"))), 2, "sidecar pointer plus the embedded picture count")
            # The next visit comes from the cache without reading the picture again.
            with (mock.patch("worldmedia_computer_art._image_bytes", side_effect=AssertionError),
                  mock.patch("worldmedia_computer_art.embedded_picture", side_effect=AssertionError)):
                self.assertEqual(self.read(sidecar_id)[0], JPEG + b"poster")
                self.assertEqual(self.read(cover_id)[0], sample)
            allowed, connected = self.disconnect()
            with allowed, connected:
                self.assertEqual(self.read(sidecar_id)[:2], (JPEG + b"poster", "image/jpeg"))
                self.assertEqual(self.read(cover_id)[:2], (sample, "image/jpeg"))
                self.assert_missing(uncached_id)
                large_side = self.read(sidecar_id, large=True)
                self.assertEqual(large_side[:2], (JPEG + b"poster", "image/jpeg"))
                self.assertEqual(large_side.count, 1, "a sidecar is one picture")
            popen.assert_not_called()
        # A picture removed from a connected drive is not brought back from the cache.
        poster.unlink()
        self.assert_missing(sidecar_id)
        self.assertEqual(self.art.purge(remove_files=True), 4)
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
            large_side = self.read(first_id, large=True)
            self.assertEqual(large_side[:2], (JPEG + b"boxset-art", "image/jpeg"))
            self.assertEqual(large_side.count, 1, "a sidecar is one picture")
            folder_side = self.read(first_id, folder_depth=0)
            self.assertEqual(folder_side[:2], (JPEG + b"boxset-art", "image/jpeg"))
            self.assertIsNone(folder_side.count, "a folder picture does not advertise embedded pictures")
            self.assertEqual(self.read(first_id, folder_depth=1)[:2], (JPEG + b"boxset-art", "image/jpeg"))
            # Another track sharing the same sidecar (different art_ver) also resolves offline.
            self.assertEqual(self.read(second_id, large=True)[:2], (JPEG + b"boxset-art", "image/jpeg"))
            self.assertEqual(self.read(second_id, folder_depth=1)[:2], (JPEG + b"boxset-art", "image/jpeg"))
        self.runner.assert_not_called()
        self.assertEqual(len(list(self.cache.glob("*.json"))), 1)

    # -- Embedded pictures: one list in file order for every view (issue #6) --

    def multi_picture_books(self):
        """One audiobook per format, each in its own folder, holding several pictures."""
        pics = [picture(1), picture(2), picture(3)]
        books = {
            # The second picture says "front cover"; file order still wins.
            "mp3": (id3_tag(pics, types=[0, 3, 4]) + b"\x00" * 64, pics),
            "m4b": (mp4_file(pics), pics),
            "flac": (flac_file(pics[:2], [0, 3]), pics[:2]),
            "opus": (opus_file(pics[:2]), pics[:2]),
        }
        found = {}
        for ext, (content, expected) in books.items():
            folder = self.media / ext
            folder.mkdir()
            path = folder / f"Narrated.{ext}"
            path.write_bytes(content)
            found[ext] = (path, self.item(path, has_cover=True, ext=ext, genre="Audiobook"), expected)
        return found

    def test_every_view_shows_the_first_embedded_picture_in_file_order(self):
        for ext, (path, identity, expected) in self.multi_picture_books().items():
            with self.subTest(ext=ext):
                first = expected[0]
                self.assertEqual(extract_embedded_images(str(path)), [(data, "image/jpeg") for data in expected])
                self.assertEqual(extract_embedded_cover(str(path), ext), (first, "image/jpeg"))
                small = self.read(identity)
                self.assertEqual(small[:2], (first, "image/jpeg"))
                self.assertIsNone(small.count, "grid tiles do not pay for counting")
                large = self.read(identity, large=True)
                self.assertEqual(large[0], first)
                self.assertEqual(large.count, len(expected))
                folder = self.read(identity, folder_depth=1)
                self.assertEqual(folder[0], first, "the book's folder cover")
                self.assertIsNone(folder.count, "a folder picture does not advertise embedded pictures")
                for number, data in enumerate(expected):
                    answer = self.read(identity, large=True, index=number)
                    self.assertEqual((answer[0], answer.count), (data, len(expected)))
                    self.assertEqual(self.read(identity, index=number)[0], data)
                with self.assertRaises(ApiError) as error:
                    self.read(identity, large=True, index=len(expected))
                self.assertEqual((error.exception.status, error.exception.code), (404, "COMPUTER_ART_NOT_FOUND"))
        self.runner.assert_not_called()

    def test_a_first_picture_too_big_for_small_views_is_shrunk_not_skipped(self):
        big = picture(7, size=1024 * 1024 + 100)
        mp3 = self.media / "Big.mp3"
        mp3.write_bytes(id3_tag([big, picture(8)], types=[0, 3]) + b"\x00" * 64)
        identity = self.item(mp3, has_cover=True, ext="mp3")
        # Before the fix a small view skipped the 1 MB first picture and showed the second.
        self.assertEqual(self.read(identity)[0], JPEG + big, "FFmpeg shrank the first picture")
        self.runner.assert_called_once()
        command = self.runner.call_args.args[0]
        self.assertEqual(command[command.index("-f") + 1], "jpeg_pipe")
        self.assertEqual(self.read(identity)[0], JPEG + big)
        self.runner.assert_called_once()
        large = self.read(identity, large=True)
        self.assertEqual((large[0], large.count), (big, 2))
        # Without FFmpeg a small view gets the first picture whole, never the second.
        bare = ComputerArt(self.root / "bare-cache", ffmpeg=lambda: None, runner=self.runner, clock=lambda: self.now)
        self.addCleanup(bare.shutdown)
        self.assertEqual(bare.read(self.folders, identity)[0], big)
        self.runner.assert_called_once()

    def test_exact_copies_are_dropped_and_equal_sized_pictures_kept(self):
        first, second = picture(1), picture(2)
        mp3 = self.media / "Copies.mp3"
        mp3.write_bytes(id3_tag([first, second, first]) + b"\x00" * 64)
        m4b = self.media / "Copies.m4b"
        m4b.write_bytes(mp4_file([first, first]))
        self.assertEqual(extract_embedded_images(str(mp3)), [(first, "image/jpeg"), (second, "image/jpeg")])
        self.assertEqual(extract_embedded_images(str(m4b)), [(first, "image/jpeg")])
        mp3_id = self.item(mp3, has_cover=True, ext="mp3")
        self.assertEqual(self.read(mp3_id, large=True).count, 2)
        self.assertEqual(self.read(mp3_id, large=True, index=1)[0], second)
        with self.assertRaises(ApiError):
            self.read(mp3_id, large=True, index=2)
        self.assertEqual(self.read(self.item(m4b, has_cover=True, ext="m4b"), large=True).count, 1)

    def test_cache_keys_are_per_picture_and_old_cover_keys_are_retired(self):
        pics = [picture(1), picture(2), picture(3)]
        mp3 = self.media / "Cached.mp3"
        mp3.write_bytes(id3_tag(pics) + b"\x00" * 64)
        identity = self.item(mp3, has_cover=True, ext="mp3")
        for number, data in enumerate(pics):
            self.assertEqual(self.read(identity, large=True, index=number)[0], data)
        self.assertEqual(len(list(self.cache.glob("*.jpg"))), 3, "one cache file per picture")
        with mock.patch("worldmedia_computer_art.embedded_picture", side_effect=AssertionError):
            for number, data in enumerate(pics):
                answer = self.read(identity, large=True, index=number)
                self.assertEqual((answer[0], answer.count), (data, 3))
        # A cover cached under the old key (possibly the second picture) is not used while
        # the drive is connected, and is the last resort while it is not.
        stale = self.media / "Stale.mp3"
        stale.write_bytes(id3_tag(pics) + b"\x00" * 64)
        stale_id = self.item(stale, has_cover=True, ext="mp3")
        entry = self.folders.library.entry_with_folder(stale_id)[0]
        stamp = (entry["size"], entry["mtime"])
        legacy = ComputerArt._fingerprint(entry, "cover", entry["rel"], None, False, stamp=stamp, legacy=True)[0]
        current = ComputerArt._fingerprint(entry, "cover", entry["rel"], None, False, stamp=stamp)[0]
        self.assertNotEqual(legacy, current)
        (self.cache / (legacy + ".jpg")).write_bytes(pics[1])
        allowed, connected = self.disconnect()
        with allowed, connected:
            self.assertEqual(self.read(stale_id)[0], pics[1], "offline: the old cover beats no cover")
        self.assertEqual(self.read(stale_id)[0], pics[0])
        self.assertTrue((self.cache / (current + ".jpg")).is_file())
        with allowed, connected:
            self.assertEqual(self.read(stale_id)[0], pics[0])
        self.runner.assert_not_called()

    def test_bad_picture_numbers_are_refused(self):
        mp3 = self.media / "Numbers.mp3"
        mp3.write_bytes(id3_tag([picture(1), picture(2)]) + b"\x00" * 64)
        identity = self.item(mp3, has_cover=True, ext="mp3")
        wav = self.item(has_cover=True)
        for kwargs in ({"index": -1}, {"index": 32}, {"index": "1"}, {"index": True}, {"index": 1.0},
                       {"index": 1, "folder_depth": 0}):
            with self.subTest(kwargs=kwargs), self.assertRaises(ApiError) as error:
                self.read(identity, **kwargs)
            self.assertEqual(error.exception.status, 404)
        with self.assertRaises(ApiError):
            self.read(wav, index=1)
        self.runner.assert_not_called()

    def test_a_long_apic_description_does_not_hide_the_first_picture(self):
        first, second = picture(1), picture(2)

        def frame(data, description):
            body = b"\x00image/jpeg\x00\x03" + description + b"\x00" + data
            return b"APIC" + struct.pack(">IH", len(body), 0) + body

        frames = frame(first, b"d" * 5000) + frame(second, b"short")
        path = self.media / "Long.mp3"
        path.write_bytes(b"ID3\x03\x00\x00" + synchsafe(len(frames)) + frames + b"\x00" * 32)
        self.assertEqual(extract_embedded_images(str(path)), [(first, "image/jpeg"), (second, "image/jpeg")])
        identity = self.item(path, has_cover=True, ext="mp3")
        self.assertEqual(self.read(identity, large=True, index=0)[0], first)
        self.assertEqual(self.read(identity, large=True, index=1)[0], second)

    def test_a_large_first_ogg_picture_stays_first(self):
        big = picture(4, size=6 * 1024 * 1024 + 64)
        small = picture(5)
        path = self.media / "Large.opus"
        path.write_bytes(opus_file([big, small]))
        images = extract_embedded_images(str(path))
        self.assertEqual([len(item) for item, _mime in images], [len(big), len(small)])
        self.assertEqual(images[0][0], big)
        self.assertEqual(images[1][0], small)

    def test_an_unusable_first_picture_is_not_replaced_by_the_next(self):
        fake = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
        second = picture(9)
        path = self.media / "Unusable.mp3"
        path.write_bytes(id3_tag([fake, second]) + b"\x00" * 32)
        identity = self.item(path, has_cover=True, ext="mp3")
        answer = self.read(identity, large=True)
        self.assertNotEqual(answer[0], second)
        self.assertTrue(answer[0].startswith(JPEG))
        self.assertEqual(answer.count, 2)
        command = self.runner.call_args.args[0]
        self.assertEqual(command[command.index("-f") + 1], "png_pipe")
        self.assertEqual(self.read(identity, large=True, index=1)[0], second)
        self.runner.assert_called_once()
        calls = self.runner.call_count
        bare = ComputerArt(self.root / "bare-cache", ffmpeg=lambda: None, runner=self.runner, clock=lambda: self.now)
        self.addCleanup(bare.shutdown)
        with self.assertRaises(ApiError) as error:
            bare.read(self.folders, identity)
        self.assertEqual(error.exception.status, 404)
        self.assertEqual(self.runner.call_count, calls)

    def test_offline_keeps_the_embedded_picture_count(self):
        pics = [picture(1), picture(2), picture(3)]
        path = self.media / "Offline.mp3"
        path.write_bytes(id3_tag(pics) + b"\x00" * 64)
        identity = self.item(path, has_cover=True, ext="mp3")
        small = self.read(identity)
        self.assertEqual(small[0], pics[0])
        self.assertIsNone(small.count)
        allowed, connected = self.disconnect()
        with allowed, connected:
            large = self.read(identity, large=True)
            self.assertEqual((large[0], large.count), (pics[0], 3))
            self.assertIsNone(self.read(identity, folder_depth=0).count)
        for number, data in enumerate(pics):
            self.assertEqual(self.read(identity, large=True, index=number)[0], data)
        allowed, connected = self.disconnect()
        with allowed, connected:
            later = self.read(identity, large=True, index=1)
            self.assertEqual((later[0], later.count), (pics[1], 3))
            self.assertIsNone(self.read(identity).count)

    def test_picture_indexes_do_not_share_a_cache_key_and_a_rescan_retires_them(self):
        pics = [picture(1), picture(2)]
        path = self.media / "Keys.mp3"
        path.write_bytes(id3_tag(pics) + b"\x00" * 64)
        identity = self.item(path, has_cover=True, ext="mp3")
        entry = self.folders.library.entry_with_folder(identity)[0]
        stamp = (entry["size"], entry["mtime"])
        keys = []
        for index in (0, 1):
            keys.append(ComputerArt._fingerprint(
                entry, "cover", entry["rel"], None, True, stamp=stamp, index=index)[0])
        bumped = {**entry, "art_ver": "rescan-1"}
        for index in (0, 1):
            keys.append(ComputerArt._fingerprint(
                bumped, "cover", entry["rel"], None, True, stamp=stamp, index=index)[0])
        self.assertEqual(len(set(keys)), 4)
        self.assertEqual(self.read(identity)[0], pics[0])
        self.assertEqual(len(list(self.cache.glob("*.jpg"))), 1)
        self.assertEqual(self.read(identity, index=0)[0], pics[0])
        self.assertEqual(len(list(self.cache.glob("*.jpg"))), 1, "index 0 is the omitted index")
        self.assertEqual(self.read(identity, index=1)[0], pics[1])
        self.assertEqual(len(list(self.cache.glob("*.jpg"))), 2)
        poisoned = []
        for index in (0, 1):
            key = ComputerArt._fingerprint(
                entry, "cover", entry["rel"], None, False, stamp=stamp, index=index)[0]
            target = self.cache / (key + ".jpg")
            target.write_bytes(picture(9))
            poisoned.append(target)
        entry["art_ver"] = "rescan-1"
        self.assertEqual(self.read(identity)[0], pics[0])
        self.assertEqual(self.read(identity, index=1)[0], pics[1])
        for target in poisoned:
            self.assertEqual(target.read_bytes(), picture(9))

    def test_embedded_webp_in_mkv_direct_and_seekhead_extracts_without_ffmpeg(self):
        def ebml_vint_size(length):
            if length < 0x7F:
                return bytes([0x80 | length])
            if length < 0x3FFF:
                return struct.pack(">H", 0x4000 | length)
            return struct.pack(">I", 0x10000000 | length)

        def ebml(elem_id, payload):
            if elem_id <= 0xFF:
                head = bytes([elem_id])
            elif elem_id <= 0xFFFF:
                head = struct.pack(">H", elem_id)
            else:
                head = struct.pack(">I", elem_id)
            return head + ebml_vint_size(len(payload)) + payload

        def attached(name, mime, payload):
            return ebml(0x61A7, (
                ebml(0x466E, name.encode("utf-8"))
                + ebml(0x4660, mime.encode("ascii"))
                + ebml(0x465C, payload)
            ))

        header = ebml(0x1A45DFA3, ebml(0x4282, b"matroska"))
        attachments = ebml(0x1941A469, (
            attached("subtitle-font.ttf", "application/x-truetype-font", b"\x00\x01\x00\x00fontdata123456")
            + attached("small_cover.webp", "image/webp", WEBP)
            + attached("cover.webp", "image/webp", WEBP_LOSSLESS)
        ))
        cluster = ebml(0x1F43B675, b"\x00" * 32)

        # Layout 1: Attachments directly before the first Cluster.
        direct_mkv = self.media / "DirectWebp.mkv"
        direct_mkv.write_bytes(header + ebml(0x18538067, attachments + cluster))
        self.assertTrue(has_embedded_picture(str(direct_mkv), "mkv"))
        self.assertEqual(
            extract_embedded_images(str(direct_mkv)),
            [(WEBP_LOSSLESS, "image/webp"), (WEBP, "image/webp")],
        )
        direct_id = self.item(direct_mkv, kind="video", has_cover=True, ext="mkv")
        self.assertEqual(self.read(direct_id)[:2], (WEBP_LOSSLESS, "image/webp"))
        self.runner.assert_not_called()

        # Layout 2: Primary SeekHead -> Cluster -> Secondary SeekHead -> trailing Attachments.
        def seek_entry(target_id_bytes, pos):
            pos_bytes = pos.to_bytes(max(1, (pos.bit_length() + 7) // 8), "big") if pos else b""
            return ebml(0x4DBB, ebml(0x53AB, target_id_bytes) + ebml(0x53AC, pos_bytes))

        placeholder_head = ebml(0x114D9B74, seek_entry(b"\x11\x4d\x9b\x74", 0xFFFF))
        sec_pos = len(placeholder_head) + len(cluster)
        # Build secondary SeekHead pointing to Attachments right after it.
        sec_dummy = ebml(0x114D9B74, seek_entry(b"\x19\x41\xa4\x69", 0xFFFF))
        att_pos = sec_pos + len(sec_dummy)
        sec_head = ebml(0x114D9B74, seek_entry(b"\x19\x41\xa4\x69", att_pos))
        # Pad secondary SeekHead if shorter so att_pos stays exact.
        if len(sec_head) < len(sec_dummy):
            att_pos = sec_pos + len(sec_head)
            sec_head = ebml(0x114D9B74, seek_entry(b"\x19\x41\xa4\x69", att_pos))
        prim_head = ebml(0x114D9B74, seek_entry(b"\x11\x4d\x9b\x74", sec_pos))
        if len(prim_head) < len(placeholder_head):
            sec_pos = len(prim_head) + len(cluster)
            att_pos = sec_pos + len(sec_head)
            sec_head = ebml(0x114D9B74, seek_entry(b"\x19\x41\xa4\x69", att_pos))
            prim_head = ebml(0x114D9B74, seek_entry(b"\x11\x4d\x9b\x74", sec_pos))
        seek_mkv = self.media / "SeekWebp.mkv"
        seek_mkv.write_bytes(header + ebml(0x18538067, prim_head + cluster + sec_head + attachments))
        self.assertEqual(extract_embedded_images(str(seek_mkv))[0], (WEBP_LOSSLESS, "image/webp"))

        # Legacy index row (has_cover missing) that ALREADY had a cached frame from an older build
        # still discovers its embedded WebP covers on first read (superseding the stale frame) and
        # stays consistent on initial, cached, index=1, and offline reads without calling FFmpeg.
        legacy_id = self.item(seek_mkv, kind="video", has_cover=False, ext="mkv")
        legacy_entry = self.folders.library.entry_with_folder(legacy_id)[0]
        stale_frame_key = ComputerArt._fingerprint(
            legacy_entry, "frame", legacy_entry["rel"], str(seek_mkv), True
        )[0]
        (self.cache / (stale_frame_key + ".jpg")).write_bytes(JPEG + PNG)
        first_ans = self.read(legacy_id, large=True)
        self.assertEqual((first_ans[0], first_ans[1], first_ans.count), (WEBP_LOSSLESS, "image/webp", 2))
        cached_ans = self.read(legacy_id, large=True)
        self.assertEqual((cached_ans[0], cached_ans[1], cached_ans.count), (WEBP_LOSSLESS, "image/webp", 2))
        second_ans = self.read(legacy_id, large=True, index=1)
        self.assertEqual((second_ans[0], second_ans[1], second_ans.count), (WEBP, "image/webp", 2))
        allowed, connected = self.disconnect()
        with allowed, connected:
            offline_ans = self.read(legacy_id, large=True)
            self.assertEqual((offline_ans[0], offline_ans[1], offline_ans.count), (WEBP_LOSSLESS, "image/webp", 2))
        self.runner.assert_not_called()

        # Legacy MKV with NO embedded cover records a no-embedded marker once and serves the cached
        # frame on subsequent reads without reopening the media file.
        plain_mkv = self.media / "PlainNoCover.mkv"
        plain_mkv.write_bytes(header + ebml(0x18538067, cluster))
        plain_id = self.item(plain_mkv, kind="video", has_cover=False, ext="mkv")
        plain_entry = self.folders.library.entry_with_folder(plain_id)[0]
        plain_frame_key = ComputerArt._fingerprint(
            plain_entry, "frame", plain_entry["rel"], str(plain_mkv), False
        )[0]
        (self.cache / (plain_frame_key + ".jpg")).write_bytes(JPEG + PNG)
        self.assertEqual(self.read(plain_id)[:2], (JPEG + PNG, "image/jpeg"))
        with mock.patch("worldmedia_computer_art.embedded_picture", side_effect=AssertionError("should not recheck")):
            self.assertEqual(self.read(plain_id)[:2], (JPEG + PNG, "image/jpeg"))

        # Hitting nested attachment or cluster scan caps is inconclusive (returns None, not _EMBEDDED_ABSENT).
        import io
        import worldmedia_computer_art as art_mod
        many_clusters = cluster * 5 + attachments
        capped_mkv = self.media / "CappedClusters.mkv"
        capped_mkv.write_bytes(header + ebml(0x18538067, many_clusters))
        with mock.patch.object(art_mod, "_EBML_MAX_UNINDEXED_SCAN", 2):
            self.assertIsNone(art_mod.embedded_picture(str(capped_mkv), "mkv", 0, confirm_empty=True))

        font_att = attached("font.ttf", "application/x-truetype-font", b"\x00\x01\x00\x00fontdata123456")
        capped_att_mkv = self.media / "CappedAttachments.mkv"
        capped_att_mkv.write_bytes(header + ebml(0x18538067, ebml(0x1941A469, font_att * 256 + attached("cover.webp", "image/webp", WEBP))))
        self.assertIsNone(art_mod.embedded_picture(str(capped_att_mkv), "mkv", 0, confirm_empty=True))

        # Valid indexed MKV with only a font attachment before a Cluster confirms empty (_EMBEDDED_ABSENT).
        idx_head_size = len(ebml(0x114D9B74, seek_entry(b"\x19\x41\xa4\x69", 19)))
        idx_head = ebml(0x114D9B74, seek_entry(b"\x19\x41\xa4\x69", idx_head_size))
        indexed_font_mkv = self.media / "IndexedFontOnly.mkv"
        indexed_font_mkv.write_bytes(header + ebml(0x18538067, idx_head + ebml(0x1941A469, font_att) + cluster))
        self.assertIs(art_mod.embedded_picture(str(indexed_font_mkv), "mkv", 0, confirm_empty=True), art_mod._EMBEDDED_ABSENT)

        # Ogg segment reading stops mid-page as soon as deadline expires (verifying segment read count).
        opus_bytes = opus_file([picture(1, size=8192)])
        read_calls = 0

        class CountingReader(io.BytesIO):
            def read(self, size=-1):
                nonlocal read_calls
                read_calls += 1
                return super().read(size)

        ticks = iter([0.0, 0.0, 0.0, 0.0, 2.0])
        with mock.patch.object(art_mod.time, "monotonic", side_effect=lambda: next(ticks, 2.0)):
            spans = art_mod._ogg_spans(CountingReader(opus_bytes), len(opus_bytes), deadline=1.0)
        self.assertEqual(spans, [])
        self.assertLess(read_calls, 10)

        # Transient OSError during embedded cover discovery must NOT suppress future discovery after recovery.
        flaky_mkv = self.media / "FlakyWebp.mkv"
        flaky_mkv.write_bytes(header + ebml(0x18538067, attachments + cluster))
        flaky_id = self.item(flaky_mkv, kind="video", has_cover=False, ext="mkv")
        flaky_entry = self.folders.library.entry_with_folder(flaky_id)[0]
        flaky_frame_key = ComputerArt._fingerprint(
            flaky_entry, "frame", flaky_entry["rel"], str(flaky_mkv), False
        )[0]
        (self.cache / (flaky_frame_key + ".jpg")).write_bytes(JPEG + PNG)
        real_open = open
        def fail_mkv_open(file, *args, **kwargs):
            if str(file).endswith("FlakyWebp.mkv"):
                raise OSError("transient read error")
            return real_open(file, *args, **kwargs)
        with mock.patch("builtins.open", side_effect=fail_mkv_open):
            self.assertEqual(self.read(flaky_id)[:2], (JPEG + PNG, "image/jpeg"))
        self.assertEqual(self.read(flaky_id)[:2], (WEBP_LOSSLESS, "image/webp"))

        # Layout 3: Unindexed MKV whose Attachments follow sized Clusters without any SeekHead.
        unindexed_mkv = self.media / "UnindexedWebp.mkv"
        unindexed_mkv.write_bytes(header + ebml(0x18538067, cluster + cluster + attachments))
        self.assertEqual(extract_embedded_images(str(unindexed_mkv))[0], (WEBP_LOSSLESS, "image/webp"))

        # Malformed EBML edge cases: cyclic SeekHead, unknown-size FileData leaf, and bad VINT fail safely.
        cyclic_head = ebml(0x114D9B74, seek_entry(b"\x11\x4d\x9b\x74", 0))
        cyclic_mkv = self.media / "Cyclic.mkv"
        cyclic_mkv.write_bytes(header + ebml(0x18538067, cyclic_head + cluster))
        self.assertEqual(extract_embedded_images(str(cyclic_mkv)), [])

        unknown_leaf = ebml(0x1941A469, ebml(0x61A7, b"\x46\x5c\xff" + WEBP))
        bad_leaf_mkv = self.media / "UnknownLeaf.mkv"
        bad_leaf_mkv.write_bytes(header + ebml(0x18538067, unknown_leaf))
        self.assertEqual(extract_embedded_images(str(bad_leaf_mkv)), [])

        bad_vint_mkv = self.media / "BadVint.mkv"
        bad_vint_mkv.write_bytes(header + b"\x18\x53\x80\x67\x00\x00\x00")
        self.assertEqual(extract_embedded_images(str(bad_vint_mkv)), [])

        # Failed shrink on an invalid embedded WebP must NOT poison the video frame cache key.
        bad_webp = b"RIFF\x10\x00\x00\x00WEBP" + b"\x00" * 12
        bad_att = ebml(0x1941A469, attached("cover.webp", "image/webp", bad_webp))
        fallback_mkv = self.media / "FallbackFrame.mkv"
        fallback_mkv.write_bytes(header + ebml(0x18538067, bad_att + cluster))
        fallback_id = self.item(fallback_mkv, kind="video", has_cover=False, ext="mkv")
        calls = []

        def fail_webp_pass_frame(command, *, timeout, cancelled):
            calls.append(command)
            if "-f" in command and command[command.index("-f") + 1] == "webp_pipe":
                return False
            Path(command[-1]).write_bytes(JPEG + PNG)
            return True

        self.art = self.service(runner=fail_webp_pass_frame)
        frame_ans = self.read(fallback_id)
        self.assertEqual(frame_ans[:2], (JPEG + PNG, "image/jpeg"))
        self.assertEqual(len(calls), 2)

        # Fast existence check stops at first verified header without deduping, skips secondary SeekHeads
        # once max_spans is satisfied, and respects both cancel and deadline budgets.
        two_same_size = ebml(0x1941A469, (
            attached("a.jpg", "image/jpeg", picture(1)) + attached("b.jpg", "image/jpeg", picture(2))
        ))
        fast_mkv = self.media / "FastCheck.mkv"
        fast_mkv.write_bytes(header + ebml(0x18538067, prim_head + two_same_size + cluster))
        with mock.patch("worldmedia_computer_art._distinct", side_effect=AssertionError("must not dedup")):
            self.assertTrue(has_embedded_picture(str(fast_mkv), "mkv"))
        with mock.patch("worldmedia_computer_art._mkv_parse_seekhead", wraps=None) as parse_sh:
            # Attachments appear before SeekHead -> secondary SeekHead traversal must not run.
            first_att_mkv = self.media / "FirstAttThenHead.mkv"
            first_att_mkv.write_bytes(header + ebml(0x18538067, two_same_size + prim_head + cluster))
            self.assertTrue(has_embedded_picture(str(first_att_mkv), "mkv"))
            parse_sh.assert_not_called()
        cancelled = threading.Event()
        cancelled.set()
        self.assertFalse(has_embedded_picture(str(fast_mkv), "mkv", cancel=cancelled))
        self.assertFalse(has_embedded_picture(str(fast_mkv), "mkv", deadline=time.monotonic() - 1.0))

    def test_embedded_webp_in_mp4_mov_and_m4v_extracts_without_ffmpeg(self):
        def atom(tag, payload):
            return struct.pack(">I4s", 8 + len(payload), tag) + payload

        mp4_covr = atom(b"covr", atom(b"data", struct.pack(">II", 0, 0) + WEBP))
        mp4_bytes = (
            atom(b"ftyp", b"isom\x00\x00\x02\x00")
            + atom(b"moov", atom(b"udta", atom(b"meta", b"\x00\x00\x00\x00" + atom(b"ilst", mp4_covr))))
        )
        mp4_path = self.media / "Movie.mp4"
        mp4_path.write_bytes(mp4_bytes)
        self.assertTrue(has_embedded_picture(str(mp4_path), "mp4"))
        mp4_id = self.item(mp4_path, kind="video", has_cover=True, ext="mp4")
        self.assertEqual(self.read(mp4_id)[:2], (WEBP, "image/webp"))

        m4v_path = self.media / "Movie.m4v"
        m4v_path.write_bytes(mp4_bytes)
        self.assertTrue(has_embedded_picture(str(m4v_path), "m4v"))
        m4v_id = self.item(m4v_path, kind="video", has_cover=True, ext="m4v")
        self.assertEqual(self.read(m4v_id)[:2], (WEBP, "image/webp"))

        # Legacy QuickTime MOV meta beginning with a `free` atom before `ilst` (no 4-byte FullBox header).
        mov_covr = atom(b"covr", atom(b"data", struct.pack(">II", 28, 0) + WEBP_LOSSLESS))
        mov_bytes = (
            atom(b"ftyp", b"qt  \x00\x00\x02\x00")
            + atom(b"moov", atom(b"meta", atom(b"free", b"\x00" * 16) + atom(b"ilst", mov_covr)))
        )
        mov_path = self.media / "Clip.mov"
        mov_path.write_bytes(mov_bytes)
        self.assertTrue(has_embedded_picture(str(mov_path), "mov"))
        mov_id = self.item(mov_path, kind="video", has_cover=True, ext="mov")
        self.assertEqual(self.read(mov_id)[:2], (WEBP_LOSSLESS, "image/webp"))
        self.runner.assert_not_called()
