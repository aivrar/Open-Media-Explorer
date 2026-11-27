from __future__ import annotations

import gzip
import hashlib
import http.client
import json
import os
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

import worldmedia_computer_library as library
import worldmedia_server
from worldmedia_computer import ComputerFolders
from worldmedia_computer_probe import ProbeError, RetryableProbeError


AUDIO = {"streams": [{"codec_type": "audio", "codec_name": "mp3"}]}
VIDEO = {"streams": [{"codec_type": "video", "codec_name": "h264"}]}


def wait_for_scan(scanner):
    deadline = time.monotonic() + 5
    while (status := scanner.status())["scanning"]:
        if time.monotonic() >= deadline:
            raise AssertionError(f"Scan did not finish: {status}")
        threading.Event().wait(0.01)
    return status


class ComputerLibraryTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.state = self.root / "state"
        self.media = self.root / "Music"
        self.media.mkdir()
        self.folders = ComputerFolders(self.state / "computer-folders.json")
        self.folder = self.folders.add(str(self.media))
        self.index = self.state / "computer-library.json"

    def make_scanner(self, runner=None, ffprobe=None, **options):
        scanner = library.ComputerLibrary(self.index, self.folders, runner=runner or self.runner,
                                          ffprobe=ffprobe or (lambda refresh: "fake"), **options)
        self.addCleanup(scanner.shutdown)
        return scanner

    def runner(self, executable, path, cancel):
        return VIDEO if Path(path).suffix.lower().removeprefix(".") in library.VIDEO_EXTENSIONS else AUDIO

    def create(self, *names: str):
        for name in names:
            target = self.media / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(b"a")

    def scan(self, scanner):
        self.assertTrue(scanner.start()["scanning"])
        status = wait_for_scan(scanner)
        self.assertEqual(status["phase"], "idle")
        return status

    def test_walk_kinds_skips_links_unicode_and_sidecars(self):
        self.create("歌/03 - Tune.MP3", "歌/cover.PNG", "Film.MKV", "Film.en.srt", "Film.ssa",
                    "Film.fr.vtt", "film.Signs.ass", "Other.srt", "Film.txt", "Film.JPG",
                    "$RECYCLE.BIN/Trash.mp3", "System Volume Information/Trash.mp3", ".ignored/Trash.mp3",
                    "unreadable/Track.wav", "Picture.png", "Text.txt", "._Film.MKV",
                    "@EADir/Track.mp3", "Film 2.srt", "Film..srt", "Filming.srt")
        self.create(*(f"Film.{index:02d}.srt" for index in range(25)))
        real = os.scandir

        def scandir(path):
            if Path(path).name == "unreadable":
                raise PermissionError()
            return real(path)

        scanner = self.make_scanner(ffprobe=lambda refresh: None)
        with mock.patch.object(library.os, "scandir", side_effect=scandir):
            status = self.scan(scanner)
        self.assertEqual(status["counts"], {"audio": 1, "video": 1})
        self.assertEqual(status["skipped"], 6)
        self.assertEqual(status["files_found"], 2)
        self.assertEqual(status["files_to_read"], 2)
        self.assertEqual(status["files_read"], 0)
        self.assertFalse(status["ffprobe"])
        self.assertEqual(status["last_error"], "Tags are waiting for FFmpeg.")
        audio, video = sorted(scanner.snapshot()["items"], key=lambda item: item["kind"])
        self.assertEqual((audio["rel"], audio["title"], audio["track"], audio["album"]),
                         ("歌/03 - Tune.MP3", "Tune", 3, "歌"))
        self.assertEqual(audio["art"], {"file": "歌/cover.PNG"})
        self.assertEqual(video["subs"], ["Film.ssa", *(f"Film.{index:02d}.srt" for index in range(19))])
        self.assertEqual(video["art"], {"file": "Film.JPG"})
        self.assertTrue(all(not item["probed"] for item in (audio, video)))

    def test_directory_and_file_links_are_skipped_if_supported(self):
        outside = self.root / "Outside"
        outside.mkdir()
        (outside / "Secret.mp3").touch()
        try:
            (self.media / "Link").symlink_to(outside, target_is_directory=True)
            (self.media / "Secret.mp3").symlink_to(outside / "Secret.mp3")
        except (OSError, NotImplementedError):
            self.skipTest("The current account cannot create symlinks.")
        self.create("Track.mp3")
        scanner = self.make_scanner()
        self.scan(scanner)
        self.assertEqual([item["rel"] for item in scanner.snapshot()["items"]], ["Track.mp3"])

    @unittest.skipUnless(os.name == "nt", "Directory junctions are Windows-specific.")
    def test_junction_is_skipped_if_supported(self):
        import _winapi

        outside = self.root / "Outside"
        outside.mkdir()
        (outside / "Secret.mp3").touch()
        junction = self.media / "Junction"
        try:
            _winapi.CreateJunction(str(outside), str(junction))
        except OSError:
            self.skipTest("The current account cannot create junctions.")
        self.addCleanup(junction.rmdir)
        self.create("Track.mp3")
        scanner = self.make_scanner()
        self.scan(scanner)
        self.assertEqual([item["rel"] for item in scanner.snapshot()["items"]], ["Track.mp3"])

    def test_scan_migrates_legacy_root_and_uses_its_saved_location_after_alias_changes(self):
        self.create("Approved.mp3")
        alias = self.root / "Alias"
        try:
            if os.name == "nt":
                import _winapi

                _winapi.CreateJunction(str(self.media), str(alias))
            else:
                alias.symlink_to(self.media, target_is_directory=True)
        except (OSError, NotImplementedError):
            self.skipTest("The current account cannot create directory links.")
        self.folders.remove(self.folder["id"])
        folder = self.folders.add(str(alias))
        legacy = {key: value for key, value in folder.items() if key != "real"}
        self.folders.path.write_text(json.dumps({"version": 1, "folders": [legacy]}), encoding="utf-8")
        scanner = self.make_scanner()

        self.scan(scanner)
        [item] = scanner.snapshot()["items"]
        self.assertEqual(item["rel"], "Approved.mp3")
        self.assertEqual(json.loads(self.folders.path.read_bytes())["folders"], [folder])

        if os.name == "nt":
            alias.rmdir()
        else:
            alias.unlink()
        alias.mkdir()
        (alias / "Unapproved.mp3").touch()
        self.scan(scanner)
        snapshot = scanner.snapshot()
        self.assertEqual(snapshot["items"], [item])
        self.assertEqual(snapshot["folders"], [{"id": folder["id"], "path": str(alias), "available": True}])

        (self.media / "Approved.mp3").unlink()
        self.media.rmdir()
        if os.name == "nt":
            _winapi.CreateJunction(str(alias), str(self.media))
        else:
            self.media.symlink_to(alias, target_is_directory=True)
        self.assertEqual(self.scan(scanner)["skipped"], 1)
        self.assertEqual(scanner.snapshot()["items"], [item])

    def test_long_unicode_path(self):
        prefix = ("歌" * 44 + "/") * 6
        target = Path(library._absolute_disk_path(str(self.media))) / prefix / "01 - 🎵.mp3"
        target.parent.mkdir(parents=True)
        target.touch()
        # Remove this branch via its extended path during cleanup as well.
        for directory in reversed(list(target.parents)[:6]):
            self.addCleanup(directory.rmdir)
        self.addCleanup(target.unlink)
        scanner = self.make_scanner()
        self.scan(scanner)
        [item] = scanner.snapshot()["items"]
        self.assertEqual(item["rel"], prefix + "01 - 🎵.mp3")
        self.assertEqual(item["title"], "🎵")
        self.assertTrue(item["probed"])

    def test_art_order_and_subtitle_extensions(self):
        self.create("Video/Film.mkv", "Audio/Tune.mp3", "Video/Film.EN.SRT", "Video/Film.vtt",
                    "Video/Film.ass", "Video/film.ssa", "Video/Film.eng.forced.srt",
                    "Video/Film.notes.txt", "Video/Fun.srt")
        choices = {
            "Video": ["Film.jpg", "Film.jpeg", "Film.png", "Film.webp", "Film-poster.png",
                      "poster.webp", "folder.jpg", "cover.jpeg", "movie.png"],
            "Audio": ["cover.webp", "folder.jpg", "front.jpeg", "album.png", "ALBUMART-01.jpg", "One.webp"],
        }
        for directory, names in choices.items():
            self.create(*(f"{directory}/{name}" for name in names))
        scanner = self.make_scanner()
        while any(choices.values()):
            self.scan(scanner)
            for item in scanner.snapshot()["items"]:
                directory = item["rel"].split("/")[0]
                names = choices[directory]
                self.assertEqual(item.get("art"), {"file": f"{directory}/{names[0]}"} if names else None)
                if directory == "Video":
                    self.assertEqual(item["subs"], [
                        "Video/Film.ass", "Video/film.ssa", "Video/Film.vtt",
                        "Video/Film.EN.SRT", "Video/Film.eng.forced.srt",
                    ])
            for directory, names in choices.items():
                if names:
                    (self.media / directory / names.pop(0)).unlink()
        self.create("Audio/Two.jpg", "Audio/Three.png", "Video/Unrelated.png")
        self.scan(scanner)
        self.assertTrue(all("art" not in item for item in scanner.snapshot()["items"]))

    def test_change_detection_offline_removed_and_stable_ids(self):
        self.create("A.mp3", "B.mp3", "C.mp3")
        runner = mock.Mock(side_effect=self.runner)
        scanner = self.make_scanner(runner)
        first = self.scan(scanner)
        original = {item["rel"]: item for item in scanner.snapshot()["items"]}
        self.assertEqual(runner.call_count, 3)
        identity = hashlib.sha256(str((self.media / "A.mp3").resolve()).casefold().encode()).hexdigest()[:24]
        self.assertEqual(original["A.mp3"]["id"], identity)
        rebuilt = self.make_scanner()
        self.assertEqual(rebuilt.snapshot()["revision"], first["revision"])
        self.assertEqual(rebuilt.snapshot()["items"], list(original.values()))
        self.assertEqual(self.scan(scanner)["revision"], first["revision"])
        self.assertEqual(runner.call_count, 3)
        fresh = library.ComputerLibrary(self.state / "rebuilt.json", self.folders,
                                        ffprobe=lambda refresh: "fake", runner=self.runner)
        self.addCleanup(fresh.shutdown)
        self.scan(fresh)
        self.assertEqual({item["rel"]: item["id"] for item in fresh.snapshot()["items"]},
                         {rel: item["id"] for rel, item in original.items()})
        (self.media / "B.mp3").write_bytes(b"changed size")
        (self.media / "C.mp3").unlink()
        self.scan(scanner)
        self.assertEqual(runner.call_count, 4)
        self.assertEqual(Path(runner.call_args.args[1]).name, "B.mp3")
        items = scanner.snapshot()["items"]
        self.assertEqual({item["rel"] for item in items}, {"A.mp3", "B.mp3"})
        self.assertTrue(all(item["id"] == original[item["rel"]]["id"] for item in items))
        current = (self.media / "A.mp3").stat()
        os.utime(self.media / "A.mp3", ns=(current.st_atime_ns, current.st_mtime_ns + 2_000_000_000))
        self.scan(scanner)
        self.assertEqual(runner.call_count, 5)
        self.assertEqual(Path(runner.call_args.args[1]).name, "A.mp3")
        items = scanner.snapshot()["items"]
        self.media.rename(self.root / "Offline")
        scan = self.scan(scanner)
        self.assertEqual(scan["skipped"], 1)
        self.assertEqual(scanner.snapshot()["items"], items)
        self.assertFalse(scanner.snapshot()["folders"][0]["available"])
        self.assertEqual(runner.call_count, 5)
        self.folders.remove(self.folder["id"])
        self.scan(scanner)
        self.assertEqual(scanner.snapshot()["items"], [])
        self.assertEqual(runner.call_count, 5)

    def test_nested_folders_deduplicate_and_reassign_after_remove(self):
        self.create("Album/03 - Song.mp3", "Album/cover.jpg", "Parent song.mp3")
        nested = self.folders.add(str(self.media / "Album"))
        runner = mock.Mock(side_effect=self.runner)
        scanner = self.make_scanner(runner)
        self.scan(scanner)
        items = {item["rel"]: item for item in scanner.snapshot()["items"]}
        self.assertEqual(len(items), 2)
        item = items["Album/03 - Song.mp3"]
        self.assertEqual(item["folder"], self.folder["id"])
        self.assertEqual(runner.call_count, 2)
        (self.media / "Album" / "cover.jpg").unlink()
        self.create("Album/folder.png")
        scanner.remove_folder(self.folder["id"], self.folders.remove(self.folder["id"]))
        self.assertEqual(wait_for_scan(scanner)["folders_done"], 1)
        [moved] = scanner.snapshot()["items"]
        self.assertEqual(moved, {**item, "rel": "03 - Song.mp3", "folder": nested["id"],
                                 "art": {"file": "folder.png"}})
        self.assertEqual(runner.call_count, 2)

    def test_folder_list_read_failure_leaves_index_untouched(self):
        self.create("Old.mp3")
        scanner = self.make_scanner()
        self.scan(scanner)
        previous = scanner.snapshot()
        saved = self.index.read_bytes()
        (self.media / "Old.mp3").unlink()
        self.create("New.mp3")
        with mock.patch.object(self.folders, "_read", side_effect=PermissionError), \
                mock.patch.object(scanner, "_save", wraps=scanner._save) as save:
            status = self.scan(scanner)
            save.assert_not_called()
        self.assertEqual(status["last_error"], "The folder list could not be read.")
        self.assertEqual(scanner.snapshot(), previous)
        self.assertEqual(self.index.read_bytes(), saved)
        self.scan(scanner)
        self.assertEqual([item["rel"] for item in scanner.snapshot()["items"]], ["New.mp3"])

    def test_stat_failure_keeps_exact_prior_row(self):
        self.create("Old.mp3", "cover.png")
        scanner = self.make_scanner()
        self.scan(scanner)
        previous = scanner.snapshot()["items"]
        (self.media / "cover.png").unlink()
        self.create("New.mp3")
        real_scandir = os.scandir

        def scandir(path):
            with real_scandir(path) as entries:
                unreadable = []
                for entry in entries:
                    wrapped = mock.Mock(wraps=entry)
                    wrapped.name = entry.name
                    wrapped.stat.side_effect = PermissionError
                    unreadable.append(wrapped)
            result = mock.MagicMock()
            result.__enter__.return_value = iter(unreadable)
            return result

        with mock.patch.object(library.os, "scandir", side_effect=scandir):
            self.assertEqual(self.scan(scanner)["skipped"], 2)
        self.assertEqual(scanner.snapshot()["items"], previous)

    def test_live_nested_walk_wins_over_unavailable_or_unreadable_parent(self):
        self.create("Album/Track.mp3")
        nested = self.folders.add(str(self.media / "Album"))
        scanner = self.make_scanner()
        for operation in ("scandir", "_files_in_directory"):
            with self.subTest(operation=operation):
                self.scan(scanner)
                [old] = scanner.snapshot()["items"]
                self.assertEqual(old["folder"], self.folder["id"])
                (self.media / "Album" / "Track.mp3").write_bytes(bytes(old["size"] + 1))
                target = library.os if operation == "scandir" else library
                original = getattr(target, operation)

                def denied(path, *args):
                    if Path(path).name == self.media.name:
                        raise PermissionError()
                    return original(path, *args)

                with mock.patch.object(target, operation, side_effect=denied):
                    self.assertEqual(self.scan(scanner)["files_read"], 1)
                [item] = scanner.snapshot()["items"]
                self.assertEqual((item["id"], item["folder"], item["rel"]),
                                 (old["id"], nested["id"], "Track.mp3"))
                self.assertEqual(item["size"], old["size"] + 1)
                self.assertTrue(item["probed"])

    def test_remove_queues_reassignment_while_walking(self):
        self.create("Album/Track.mp3")
        nested = self.folders.add(str(self.media / "Album"))
        runner = mock.Mock(side_effect=self.runner)
        scanner = self.make_scanner(runner)
        self.scan(scanner)
        [item] = scanner.snapshot()["items"]
        entered, release = threading.Event(), threading.Event()
        walk = scanner._walk

        def pause(folders):
            entered.set()
            release.wait(5)
            return walk(folders)

        with mock.patch.object(scanner, "_walk", side_effect=pause) as scans:
            scanner.start()
            try:
                self.assertTrue(entered.wait(3))
                scanner.remove_folder(self.folder["id"], self.folders.remove(self.folder["id"]))
                self.assertEqual(scanner.snapshot()["items"], [])
            finally:
                release.set()
            self.assertEqual(wait_for_scan(scanner)["folders_done"], 1)
        self.assertEqual(scans.call_count, 2)
        self.assertEqual(scanner.snapshot()["items"], [{**item, "folder": nested["id"], "rel": "Track.mp3"}])
        self.assertEqual(runner.call_count, 1)

    def test_removed_parent_stays_hidden_when_reassignment_scan_is_cancelled(self):
        self.create("Album/Track.mp3", "Parent video.mkv")
        nested = self.folders.add(str(self.media / "Album"))
        scanner = self.make_scanner()
        self.scan(scanner)
        previous = scanner.snapshot()
        entered, release = threading.Event(), threading.Event()
        walk = scanner._walk

        def pause(folders):
            entered.set()
            release.wait(5)
            return walk(folders)

        with mock.patch.object(scanner, "_walk", side_effect=pause) as scans:
            scanner.start()
            try:
                self.assertTrue(entered.wait(3))
                scanner.remove_folder(self.folder["id"], self.folders.remove(self.folder["id"]))
                cancelling = scanner.cancel()
            finally:
                release.set()
            idle = wait_for_scan(scanner)
        self.assertEqual(scans.call_count, 1)
        for status in (cancelling, idle):
            self.assertEqual(status["counts"], {"audio": 0, "video": 0})
        for current in (scanner, self.make_scanner()):
            snapshot = current.snapshot(since=previous["revision"])
            self.assertEqual(snapshot["items"], [])
            self.assertEqual([folder["id"] for folder in snapshot["folders"]], [nested["id"]])
            for item in previous["items"]:
                self.assertIsNone(current.entry(item["id"]))
            self.assertEqual(current.status()["counts"], {"audio": 0, "video": 0})

    def test_space_only_tracks_use_all_audio_names_in_each_directory(self):
        self.create("Numbered/01 One.mp3", "Numbered/02 Two.flac", "Numbered/Cover.jpg", "Numbered/Movie.mkv",
                    "Mixed/99 Luftballons.mp3", "Mixed/Song.flac", "Solo/03 Untitled.mp3")
        tool = None
        scanner = self.make_scanner(ffprobe=lambda refresh: tool)
        for tool in (None, "fake"):
            self.scan(scanner)
            audio = {item["rel"]: (item["title"], item.get("track")) for item in scanner.snapshot()["items"]
                     if item["kind"] == "audio"}
            self.assertEqual(audio, {
                "Numbered/01 One.mp3": ("One", 1), "Numbered/02 Two.flac": ("Two", 2),
                "Mixed/99 Luftballons.mp3": ("99 Luftballons", None), "Mixed/Song.flac": ("Song", None),
                "Solo/03 Untitled.mp3": ("03 Untitled", None),
            })
        self.assertEqual(scanner.status()["files_read"], 6)

    def test_missing_tool_then_probe_and_keep_failures_until_changed(self):
        self.create("Success.mp3", "Failure.mp3", "Film.mka", "Film.jpg", "cover.png", "Audio.mp4")
        executable = None

        def runner(tool, path, cancel):
            match Path(path).name:
                case "Failure.mp3":
                    raise ProbeError(path)
                case "Film.mka":
                    return VIDEO
            return AUDIO

        track = mock.Mock(side_effect=runner)
        scanner = self.make_scanner(track, ffprobe=lambda refresh: executable)
        self.assertEqual(self.scan(scanner)["last_error"], "Tags are waiting for FFmpeg.")
        self.assertEqual(track.call_count, 0)
        executable = "fake"
        status = self.scan(scanner)
        self.assertIsNone(status["last_error"])
        self.assertTrue(status["ffprobe"])
        self.assertEqual(status["counts"], {"audio": 3, "video": 1})
        items = {item["rel"]: item for item in scanner.snapshot()["items"]}
        self.assertTrue(items["Failure.mp3"]["probed"])
        self.assertEqual(items["Failure.mp3"]["error"], "FFprobe could not read this file.")
        self.assertEqual(items["Film.mka"]["art"], {"file": "Film.jpg"})
        self.assertEqual(items["Audio.mp4"]["art"], {"file": "cover.png"})
        self.scan(scanner)
        self.assertEqual(track.call_count, 4)
        (self.media / "Failure.mp3").write_bytes(b"changed")
        self.scan(scanner)
        self.assertEqual(track.call_count, 5)

    def test_soft_probe_failure_retries_once_per_run_and_persists(self):
        self.create("Timeout.mp3", "Launch.mp3")

        def fail(tool, path, cancel):
            message = "FFprobe timed out." if Path(path).name == "Timeout.mp3" else "FFprobe could not run."
            raise RetryableProbeError(message)

        runner = mock.Mock(side_effect=fail)
        with mock.patch.object(library, "run_ffprobe", runner):
            scanner = self.make_scanner(runner)
            self.assertEqual(self.scan(scanner)["files_read"], 2)
            first = {item["rel"]: item for item in scanner.snapshot()["items"]}
            for name, error in [("Timeout.mp3", "FFprobe timed out."), ("Launch.mp3", "FFprobe could not run.")]:
                self.assertEqual((first[name]["retry"], first[name]["probed"], first[name]["error"]),
                                 (True, True, error))
            reloaded = self.make_scanner(runner)
            self.assertEqual(reloaded.snapshot()["items"], list(first.values()))
            self.assertEqual(reloaded.status()["skipped"], 0)

            def recover_launch(tool, path, cancel):
                if Path(path).name == "Launch.mp3":
                    return AUDIO
                return fail(tool, path, cancel)

            runner.side_effect = recover_launch
            for current in (scanner, reloaded):
                self.assertEqual(self.scan(current)["files_read"], 2)
                self.assertEqual(self.scan(current)["files_read"], 0)
                items = {item["rel"]: item for item in current.snapshot()["items"]}
                self.assertNotIn("retry", items["Launch.mp3"])
                self.assertNotIn("error", items["Launch.mp3"])
                self.assertTrue(items["Timeout.mp3"]["retry"])
        self.assertEqual(runner.call_count, 6)

    def test_thread_start_failure_leaves_idle_and_can_restart(self):
        scanner = self.make_scanner()
        with mock.patch.object(library.threading.Thread, "start", side_effect=RuntimeError):
            status = scanner.start()
        self.assertFalse(status["scanning"])
        self.assertEqual(status["phase"], "idle")
        self.assertEqual(status["last_error"], "The library scan could not start.")
        self.assertIsNone(self.scan(scanner)["last_error"])

    def test_unexpected_walk_and_save_errors_leave_idle(self):
        self.create("Track.mp3")
        scanner = self.make_scanner()
        for operation in ("_walk", "_save"):
            with self.subTest(operation=operation), mock.patch.object(scanner, operation, side_effect=ValueError):
                status = self.scan(scanner)
                self.assertFalse(status["scanning"])
                self.assertIsNotNone(status["finished"])
                self.assertEqual(status["last_error"], "The library scan failed.")
        self.assertEqual(self.scan(scanner)["counts"]["audio"], 1)

    def test_cancel_start_order_controls_the_queued_scan(self):
        scanner = self.make_scanner()
        for cancel_again in (False, True):
            with self.subTest(cancel_again=cancel_again):
                entered, release = threading.Event(), threading.Event()
                walk = scanner._walk

                def pause(folders):
                    entered.set()
                    release.wait(5)
                    return walk(folders)

                with mock.patch.object(scanner, "_walk", side_effect=pause) as scans:
                    scanner.start()
                    try:
                        self.assertTrue(entered.wait(3))
                        self.assertEqual(scanner.cancel()["phase"], "cancelling")
                        self.assertEqual(scanner.start()["phase"], "cancelling")
                        self.assertEqual(scanner.start()["phase"], "cancelling")
                        if cancel_again:
                            scanner.cancel()
                    finally:
                        release.set()
                    self.assertEqual(wait_for_scan(scanner)["phase"], "idle")
                self.assertEqual(scans.call_count, 1 if cancel_again else 2)

    def test_cancel_walk_keeps_new_and_unvisited_entries(self):
        self.create("z-last/Old.mp3")
        scanner = self.make_scanner(ffprobe=lambda refresh: None)
        self.scan(scanner)
        self.create("New.mp3")
        original = library._files_in_directory
        entered, release = threading.Event(), threading.Event()

        def pause(path, cancel):
            if Path(path).name == "z-last":
                entered.set()
                release.wait(5)
            return original(path, cancel)

        with mock.patch.object(library, "_files_in_directory", side_effect=pause):
            scanner.start()
            try:
                self.assertTrue(entered.wait(3))
                self.assertEqual(scanner.start()["phase"], "walking")
                self.assertEqual(scanner.cancel()["phase"], "cancelling")
            finally:
                release.set()
            status = wait_for_scan(scanner)
        self.assertEqual(status["files_found"], 1)
        self.assertEqual({item["rel"] for item in scanner.snapshot()["items"]}, {"New.mp3", "z-last/Old.mp3"})
        self.assertEqual(json.loads(self.index.read_text(encoding="utf-8"))["revision"], status["revision"])

    def test_cancel_reading_and_shutdown_save_completed_work(self):
        self.create(*(f"{index}.mp3" for index in range(8)))
        entered = threading.Event()
        release = threading.Event()
        calls = []

        def runner(executable, path, cancel):
            calls.append(Path(path).name)
            if len(calls) == 1:
                return AUDIO
            entered.set()
            cancel.wait(3)
            release.set()
            return None

        scanner = self.make_scanner(runner)
        with mock.patch.object(library, "_MAX_WORKERS", 1):
            scanner.start()
            self.assertTrue(entered.wait(3))
            self.assertEqual(scanner.status()["phase"], "reading")
            self.assertEqual(scanner.cancel()["phase"], "cancelling")
            self.assertTrue(scanner.shutdown(timeout=2))
        self.assertTrue(release.is_set())
        self.assertEqual(len(calls), 2)
        self.assertEqual(scanner.status()["files_read"], 1)
        self.assertEqual(sum(item["probed"] for item in json.loads(self.index.read_text())["items"]), 1)
        self.assertFalse(scanner.start()["scanning"])

    def test_removal_during_reading_cannot_restore_item(self):
        self.create("Track.mp3")
        entered, release = threading.Event(), threading.Event()

        def runner(executable, path, cancel):
            entered.set()
            release.wait(3)
            return AUDIO

        scanner = self.make_scanner(runner)
        scanner.start()
        try:
            self.assertTrue(entered.wait(3))
            self.folders.remove(self.folder["id"])
            scanner.remove_folder(self.folder["id"])
            self.assertEqual(scanner.snapshot()["items"], [])
        finally:
            release.set()
        self.assertEqual(wait_for_scan(scanner)["counts"], {"audio": 0, "video": 0})
        self.assertEqual(json.loads(self.index.read_text())["items"], [])

    def test_added_folder_queues_a_scan_during_reading(self):
        self.create("Track.mp3")
        entered, release = threading.Event(), threading.Event()

        def runner(executable, path, cancel):
            if Path(path).name == "Track.mp3":
                entered.set()
                release.wait(3)
            return AUDIO

        scanner = self.make_scanner(runner)
        scanner.start()
        try:
            self.assertTrue(entered.wait(3))
            second = self.root / "Second"
            second.mkdir()
            (second / "Added.mp3").touch()
            self.folders.add(str(second))
            self.assertEqual(scanner.start(folder_added=True)["phase"], "reading")
        finally:
            release.set()
        status = wait_for_scan(scanner)
        self.assertEqual(status["folders_done"], 2)
        self.assertEqual(status["counts"], {"audio": 2, "video": 0})
        self.assertEqual(status["files_read"], 1)

    def test_save_cadence_and_atomic_replace_outside_reader_lock(self):
        self.create(*(f"{index}.mp3" for index in range(5)))
        clock = 0
        times = iter((10, 30, 59, 60, 61))
        replaces = []
        replace = os.replace

        def runner(executable, path, cancel):
            nonlocal clock
            clock = next(times)
            return AUDIO

        def checked_replace(source, destination):
            if destination == self.index:
                self.assertEqual(source.parent, destination.parent)
                self.assertNotEqual(source, destination)
                self.assertTrue(scanner._lock.acquire(blocking=False))
                scanner._lock.release()
                data = json.loads(source.read_text())
                replaces.append((clock, sum(item["probed"] for item in data["items"])))
                if len(replaces) > 1:
                    self.assertTrue(destination.is_file())
            replace(source, destination)

        scanner = self.make_scanner(runner, clock=lambda: clock)
        with mock.patch.object(library, "_MAX_WORKERS", 1), \
                mock.patch.object(library.os, "replace", side_effect=checked_replace):
            status = self.scan(scanner)
        self.assertIsNone(status["last_error"])
        self.assertEqual(replaces, [(0, 0), (30, 2), (60, 4), (61, 5)])
        self.assertEqual(list(self.state.glob(".computer-library.json.*.tmp")), [])

    def test_index_loaded_lazily_and_damaged_file_set_aside(self):
        bad = b'{"version":1,"revision":5,"items":{}}'
        scanner = self.make_scanner()
        self.assertFalse(scanner._loaded)
        self.index.write_bytes(bad)
        self.assertEqual(scanner.snapshot()["items"], [])
        self.assertEqual(self.index.read_bytes(), bad)
        self.create("Tune.mp3")
        self.scan(scanner)
        [backup] = self.state.glob("computer-library-unreadable-*.json")
        self.assertEqual(backup.read_bytes(), bad)
        self.assertEqual(json.loads(self.index.read_text())["version"], 1)
        self.assertEqual(self.make_scanner().snapshot(), scanner.snapshot())

    def test_invalid_index_rows_are_skipped_and_counted(self):
        self.create("Good.mp3")
        scanner = self.make_scanner()
        self.scan(scanner)
        payload = json.loads(self.index.read_bytes())
        [item] = payload["items"]
        bad = {**item, "id": "a" * 24, "rel": "C:/absolute.mp3"}
        payload["items"] = [bad, item, None, item]
        self.index.write_text(json.dumps(payload), encoding="utf-8")
        reloaded = self.make_scanner()
        self.assertEqual(reloaded.snapshot()["items"], [item])
        status = reloaded.status()
        self.assertEqual((status["revision"], status["skipped"], status["counts"]),
                         (payload["revision"], 3, {"audio": 1, "video": 0}))
        self.create("Other.mp3")
        self.scan(reloaded)
        self.assertEqual(list(self.state.glob("computer-library-unreadable-*.json")), [])
        self.assertEqual(len(json.loads(self.index.read_bytes())["items"]), 2)

    def test_invalid_index_numbers_skip_rows(self):
        self.create("Good.mp3")
        scanner = self.make_scanner()
        self.scan(scanner)
        payload = json.loads(self.index.read_bytes())
        [item] = payload["items"]
        good = {**item, "duration": 10_000_000, "size": 2**53 - 1, "cover_stream": 0}
        bad = (
            {"duration": -1}, {"duration": 10_000_001}, {"duration": 10**400},
            {"fps": float("inf")}, {"rg_track_gain": float("nan")}, {"fps": 10**400},
            {"size": -1}, {"size": 2**53}, {"mtime": 10**400},
            {"width": -1}, {"track_total": 2**53},
            {"audio_tracks": [{"index": 10**400, "default": True}]},
            {"chapters": [{"start": 10**400}]},
        )
        payload["items"] = [good] + [{**item, "id": f"{index:024x}", **fields}
                                     for index, fields in enumerate(bad)]
        self.index.write_text(json.dumps(payload), encoding="utf-8")
        reloaded = self.make_scanner()
        self.assertEqual(reloaded.snapshot()["items"], [good])
        self.assertEqual(reloaded.status()["skipped"], len(bad))

    def test_probed_index_round_trips_long_and_odd_tags(self):
        self.create("Fixture.mkv")
        long_tag = "x" * 1022 + " / Live"
        sample = {
            "format": {"tags": {"title": long_tag, "artist": "  \x00AC/DC ▶ \x7f "}},
            "streams": [
                {"index": 0, "codec_type": "video", "codec_name": "h264"},
                {"index": 1, "codec_type": "subtitle", "codec_name": "ass",
                 "tags": {"title": r"\\server\Live", "language": long_tag}},
            ],
            "chapters": [{"start_time": "0", "tags": {"title": "https://example.org/Chapter"}}],
        }
        scanner = self.make_scanner(lambda *args: sample)
        self.assertEqual(self.scan(scanner)["files_read"], 1)
        [item] = scanner.snapshot()["items"]
        self.assertEqual(item["title"], "x" * 1022 + " /")
        self.assertEqual(item["artist"], "AC/DC ▶")
        self.assertEqual(item["subtitle_tracks"][0]["title"], r"\\server\Live")
        self.assertEqual(item["subtitle_tracks"][0]["language"], item["title"])
        self.assertEqual(item["chapters"][0]["title"], "https://example.org/Chapter")
        reloaded = self.make_scanner()
        self.assertEqual(reloaded.snapshot(), scanner.snapshot())
        self.assertEqual(reloaded.status()["skipped"], 0)


class ComputerLibraryRouteTests(unittest.TestCase):
    base = "/api/v1/computer"

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name).resolve()
        self.media = root / "Private Media"
        self.media.mkdir()
        (self.media / "Track.mp3").touch()
        self.store = ComputerFolders(root / "computer-folders.json")
        self.store.library = library.ComputerLibrary(
            root / "computer-library.json", self.store, ffprobe=lambda refresh: "fake",
            runner=lambda tool, path, cancel: {
                **AUDIO, "format": {"filename": path, "tags": {"artist": r"C:\Artist\Live"}}
            },
        )
        self.addCleanup(self.store.library.shutdown)
        self.enterContext(mock.patch.object(worldmedia_server, "COMPUTER_FOLDERS", self.store))
        server = worldmedia_server.ThreadingServer(("127.0.0.1", 0), worldmedia_server.WorldMediaHandler)
        self.port = server.server_port
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(server.server_close)
        self.addCleanup(thread.join, 5)
        self.addCleanup(server.shutdown)
        _, session, _ = self.request("GET", "/api/v1/session")
        self.token = {"X-WorldMedia-Token": session["data"]["token"]}
        self.mutation = {**self.token, "Origin": f"http://127.0.0.1:{self.port}",
                         "Content-Type": "application/json"}

    def request(self, method, path, headers=None, body=None):
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        try:
            connection.request(method, path, json.dumps(body) if body is not None else None, headers or {})
            response = connection.getresponse()
            raw = response.read()
            if response.getheader("Content-Encoding") == "gzip":
                raw = gzip.decompress(raw)
            return response.status, json.loads(raw), dict(response.getheaders())
        finally:
            connection.close()

    def test_auth_origin_methods_and_validation(self):
        for method, suffix, headers, body, status, code in [
            ("GET", "/status", {}, None, 403, "INVALID_TOKEN"),
            ("GET", "/library?since=0", {}, None, 403, "INVALID_TOKEN"),
            ("GET", "/library", {**self.token, "Origin": "https://evil.example"}, None, 403, "INVALID_ORIGIN"),
            ("POST", "/scan", {**self.mutation, "X-WorldMedia-Token": "wrong"}, {"action": "start"},
             403, "INVALID_TOKEN"),
            ("POST", "/scan", self.token, {"action": "start"}, 403, "ORIGIN_REQUIRED"),
            ("POST", "/scan", self.mutation, {"action": []}, 400, "INVALID_COMPUTER_SCAN"),
            ("POST", "/status", self.mutation, {}, 405, "METHOD_NOT_ALLOWED"),
            ("POST", "/library", self.mutation, {}, 405, "METHOD_NOT_ALLOWED"),
            ("GET", "/scan", self.token, None, 405, "METHOD_NOT_ALLOWED"),
            ("GET", "/library?since=1&since=0", self.token, None, 400, "INVALID_COMPUTER_REVISION"),
            ("GET", "/status?since=0", self.token, None, 400, "QUERY_NOT_ALLOWED"),
        ]:
            with self.subTest(method=method, suffix=suffix, code=code):
                actual, payload, _ = self.request(method, self.base + suffix, headers, body)
                self.assertEqual((actual, payload["error"]["code"]), (status, code))
        self.assertFalse(self.store.library._loaded)

    def test_folder_routes_work_when_index_cannot_open(self):
        self.store.library.path.mkdir()
        status, response, _ = self.request("GET", self.base + "/folders", self.token)
        self.assertEqual((status, response["data"]["folders"]), (200, []))
        status, response, _ = self.request("POST", self.base + "/folders/add", self.mutation, {"path": str(self.media)})
        self.assertEqual(status, 200)
        folder = response["data"]["folder"]
        status, response, _ = self.request("GET", self.base + "/folders", self.token)
        self.assertEqual((status, response["data"]["folders"]), (200, [folder]))
        status, response, _ = self.request("GET", self.base + "/status", self.token)
        self.assertEqual((status, response["data"]["last_error"]), (200, "The library index could not be opened."))
        status, response, _ = self.request("POST", self.base + "/folders/remove", self.mutation, {"id": folder["id"]})
        self.assertEqual((status, response["data"]["folders"]), (200, []))
        status, response, _ = self.request("GET", self.base + "/status", self.token)
        self.assertEqual((status, response["data"]["last_error"]), (200, "The library index could not be opened."))
        status, response, _ = self.request("GET", self.base + "/library", self.token)
        self.assertEqual((status, response["error"]["code"]), (503, "COMPUTER_LIBRARY_UNAVAILABLE"))

    def test_remove_reports_index_save_failure_through_status(self):
        status, response, _ = self.request("POST", self.base + "/folders/add", self.mutation, {"path": str(self.media)})
        self.assertEqual(status, 200)
        folder = response["data"]["folder"]
        wait_for_scan(self.store.library)
        with mock.patch.object(self.store.library, "_save", side_effect=PermissionError):
            status, response, _ = self.request("POST", self.base + "/folders/remove", self.mutation,
                                               {"id": folder["id"]})
        self.assertEqual((status, response["data"]["folders"]), (200, []))
        status, response, _ = self.request("GET", self.base + "/status", self.token)
        self.assertEqual((status, response["data"]["last_error"]), (200, "The library could not be saved."))

    def test_auto_scan_gzip_revision_path_privacy_and_immediate_remove(self):
        status, added, _ = self.request("POST", self.base + "/folders/add", self.mutation, {"path": str(self.media)})
        self.assertEqual(status, 200)
        folder = added["data"]["folder"]
        scan = wait_for_scan(self.store.library)
        self.assertEqual(scan["files_read"], 1)
        status, payload, headers = self.request("GET", self.base + "/library",
                                                {**self.token, "Accept-Encoding": "br, gzip"})
        self.assertEqual(status, 200)
        self.assertEqual(headers["Content-Encoding"], "gzip")
        self.assertEqual(headers["Vary"], "Accept-Encoding")
        data = payload["data"]
        revision = data["revision"]
        self.assertEqual(data.pop("folders"), [{"id": folder["id"], "path": str(self.media), "available": True}])
        [item] = data["items"]
        self.assertEqual(item["rel"], "Track.mp3")
        self.assertNotIn(json.dumps(str(self.media))[1:-1], json.dumps(data))
        self.assertNotIn("filename", item)
        self.assertEqual(item["artist"], r"C:\Artist\Live")
        status, response, headers = self.request("GET", f"{self.base}/library?since={revision}", self.token)
        self.assertEqual((status, response["data"]), (200, {"revision": revision, "unchanged": True}))
        self.assertNotIn("Content-Encoding", headers)
        _, _, headers = self.request("GET", self.base + "/library", {**self.token, "Accept-Encoding": "gzip;q=0"})
        self.assertNotIn("Content-Encoding", headers)
        status, response, _ = self.request("GET", self.base + "/status", self.token)
        self.assertEqual((status, response["data"]["counts"]), (200, {"audio": 1, "video": 0}))
        for action in ("start", "cancel"):
            status, response, _ = self.request("POST", self.base + "/scan", self.mutation, {"action": action})
            self.assertEqual(status, 200)
            self.assertIn("scanning", response["data"])
        status, _, _ = self.request("POST", self.base + "/folders/remove", self.mutation, {"id": folder["id"]})
        self.assertEqual(status, 200)
        _, response, _ = self.request("GET", f"{self.base}/library?since={revision}", self.token)
        self.assertEqual(response["data"]["items"], [])
        self.assertEqual(response["data"]["folders"], [])


if __name__ == "__main__":
    unittest.main()
