from __future__ import annotations

import hashlib
import http.client
import json
import os
import subprocess
import tempfile
import threading
import unittest
import zipfile
import zlib
from pathlib import Path
from unittest import mock

import worldmedia_updates as updates
from tests_python.test_updates import _FakeConnector, _FakeUpstream, _make_zip_bytes, _release_payload, _wait_until


class ReleaseTests(unittest.TestCase):
    def test_prerelease_order_reaches_payload_and_zip_name_stays_numeric(self):
        versions = ["0.3.1-beta.1", "0.3.1-rc", "0.3.1-rc.1", "0.3.1-rc.2", "0.3.1-rc.10", "v0.3.1"]
        for older, newer in zip(versions, versions[1:]):
            self.assertTrue(updates.is_newer_version(newer, older))
            self.assertFalse(updates.is_newer_version(older, newer))
        self.assertFalse(updates.is_newer_version("0.3.1+build.2", "0.3.1+build.1"))
        payload = _release_payload("0.3.1")
        result = updates.parse_latest_release_payload(payload, "0.3.1-rc.1")
        self.assertTrue(result["update_available"])
        self.assertEqual(result["current_version"], "0.3.1-rc.1")
        payload["tag_name"] = "v0.3.1-rc.2+portable"
        result = updates.parse_latest_release_payload(payload, "0.3.1-rc.1")
        self.assertTrue(result["update_available"])
        self.assertTrue(result["zip_url"].endswith("WorldMediaWindows-0.3.1-portable.zip"))


class WorkerTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.exe = self.root / updates.SINGLE_EXE_ASSET_NAME
        self.exe.write_bytes(b"MZold")
        self.asset = _make_zip_bytes({"app/WorldMediaWindows.exe": b"MZnew"})
        payload = _release_payload(zip_size=len(self.asset))
        self.api = _FakeConnector(_FakeUpstream(200, json.dumps(payload).encode()))
        self.name = updates.portable_zip_asset_name("0.2.23")
        self.base = updates.RELEASE_DOWNLOAD_PREFIX + "v0.2.23/"
        digest = hashlib.sha256(self.asset).hexdigest()
        self.downloads = _FakeConnector(responses={
            self.base + self.name: lambda: _FakeUpstream(200, self.asset),
            self.base + updates.CHECKSUMS_ASSET_NAME: lambda: _FakeUpstream(200, f"{digest}  {self.name}\n".encode()),
        })
        self.updater = updates.SelfUpdater(
            current_version="0.2.22", api_connector=self.api, download_connector=self.downloads,
            install_detector=lambda: dict(install_mode="portable-zip", install_dir=self.root,
                                          executable=self.exe, can_self_update=True),
        )
        self.addCleanup(self.updater.close)

    def terminal(self, phase):
        self.assertTrue(_wait_until(lambda: not self.updater.status()["running"]))
        self.assertEqual(self.updater.status()["phase"], phase, self.updater.status())
        self.assertIsNone(self.updater._thread)

    def test_restart_cannot_overlap_cancelled_worker_with_blocked_read(self):
        entered, resume = threading.Event(), threading.Event()
        self.addCleanup(resume.set)

        def block():
            entered.set()
            resume.wait(5)

        url = self.base + self.name
        self.downloads.responses[url] = _FakeUpstream(200, [b"one", b"two"], on_chunk=block)
        self.updater.start_download()
        self.assertTrue(entered.wait(2))
        worker = self.updater._thread
        token = self.updater._cancel
        with mock.patch.object(worker, "join"):
            self.updater.cancel()
            self.updater.start_download()
        self.assertIs(self.updater._thread, worker)
        self.assertEqual(len(self.api.calls), 1)
        resume.set()
        self.terminal("cancelled")
        self.assertEqual(list(self.root.iterdir()), [self.exe])
        self.downloads.responses[url] = _FakeUpstream(200, self.asset)
        self.updater.start_download()
        self.assertIsNot(self.updater._cancel, token)
        self.terminal("ready")
        self.assertTrue((self.updater._staged["staged_path"] / self.exe.name).is_file())

    def test_late_cancel_join_cannot_cancel_the_next_run(self):
        entered, resume = threading.Event(), threading.Event()
        self.addCleanup(resume.set)

        def block():
            entered.set()
            resume.wait(5)

        self.api.upstream._on_chunk = block
        self.updater.start_download()
        self.assertTrue(entered.wait(2))
        worker = self.updater._thread
        join = worker.join

        def restart(timeout):
            resume.set()
            join(timeout)
            self.terminal("cancelled")
            self.updater.start_download()
            self.terminal("ready")

        with mock.patch.object(worker, "join", restart):
            self.assertTrue(self.updater.cancel()["ready"])
        self.assertTrue(self.updater._staged["staged_path"].exists())

    def test_truncated_metadata_checksum_and_asset_streams_allow_retry(self):
        for stage in ("metadata", updates.CHECKSUMS_ASSET_NAME, self.name):
            with self.subTest(stage=stage), mock.patch.dict(self.downloads.responses), \
                    mock.patch.object(self.api, "upstream", self.api.upstream):
                failure = http.client.IncompleteRead(b"incomplete")
                bad = _FakeUpstream(200, b"partial", on_chunk=mock.Mock(side_effect=failure))
                if stage == "metadata":
                    self.api.upstream = bad
                else:
                    self.downloads.responses[self.base + stage] = bad
                self.updater.start_download()
                self.terminal("error")
                self.assertTrue(bad.closed)
                self.assertEqual(list(self.root.iterdir()), [self.exe])
        self.updater.start_download()
        self.terminal("ready")

    def test_zip_read_and_unexpected_errors_remove_partial_staging(self):
        for error in (zipfile.BadZipFile("CRC"), zlib.error(), EOFError(), OSError(), RuntimeError()):
            with self.subTest(error=error), mock.patch.object(zipfile.ZipExtFile, "read", side_effect=error):
                self.updater.start_download()
                self.terminal("error")
                self.assertTrue(self.updater.status()["error"])
                self.assertEqual(list(self.root.iterdir()), [self.exe])

    def test_start_failure_does_not_leave_a_phantom_worker(self):
        with mock.patch.object(threading.Thread, "start", side_effect=RuntimeError("no thread")):
            with self.assertRaises(updates.SelfUpdateError):
                self.updater.start_download()
        self.terminal("error")
        self.updater.start_download()
        self.terminal("ready")


class SingleExeRollbackTests(unittest.TestCase):
    def test_startup_keeps_the_only_executable(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        backup = root / (updates.SINGLE_EXE_ASSET_NAME + ".bak")
        backup.write_bytes(b"old")
        self.assertEqual(updates.cleanup_old_update_artifacts(root), 0)
        self.assertEqual(backup.read_bytes(), b"old")

    @unittest.skipUnless(os.name == "nt", "Windows single-executable update helper")
    def test_failed_activation_and_restore_preserve_original_across_retries(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        target = root / updates.SINGLE_EXE_ASSET_NAME
        target.write_bytes(b"old")
        backup = target.with_suffix(".exe.bak")
        helper = root / "helper.ps1"
        # A missing staged payload fails activation after moving the old executable.
        script = updates.build_swap_script(install_mode="single-exe", install_dir=root,
                                           target_exe=target, staged_path=root / "missing", old_pid=2147483647)
        script = script.replace("Move-Item -LiteralPath $bakExe -Destination $targetExe -ErrorAction Stop",
                                "throw 'locked during recovery'")
        for reason in ("rollback incomplete", "Previous update backup exists"):
            helper.write_text(script, encoding="utf-8-sig", newline="")
            subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
                            "-File", str(helper)], check=True, timeout=15, creationflags=subprocess.CREATE_NO_WINDOW)
            error = (root / ".update-error.log").read_text(encoding="utf-8-sig")
            self.assertIn(reason, error)
            self.assertIn(str(backup), error)
            self.assertFalse(target.exists())
            self.assertEqual(backup.read_bytes(), b"old")


class PortableRollbackTests(unittest.TestCase):
    def test_startup_keeps_nonempty_recovery_folder(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        backup = root / ".update-backup-4242"
        backup.mkdir()
        (backup / "original").write_bytes(b"old")
        self.assertEqual(updates.cleanup_old_update_artifacts(root), 0)
        self.assertEqual((backup / "original").read_bytes(), b"old")
        script = updates.build_swap_script(install_mode="portable-zip", install_dir=root,
                                           target_exe=root / "app", staged_path=root / "stage", old_pid=4242)
        self.assertIn("Update rollback incomplete", script)
        self.assertIn("Previous update backup exists", script)
        self.assertGreater(script.index("Remove-Item -LiteralPath $backupDir"), script.index("if (-not $swapped)"))

    @unittest.skipUnless(os.name == "nt", "Windows portable update helper")
    def test_helper_stops_on_failed_restore_and_protects_backup_on_retry(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        stage = root / "stage"
        stage.mkdir()
        target = root / "app"
        target.write_bytes(b"old")
        (stage / "app").write_bytes(b"new")
        helper = root / "helper.ps1"
        script = updates.build_swap_script(install_mode="portable-zip", install_dir=root,
                                           target_exe=target, staged_path=stage, old_pid=2147483647)
        # Inject errors after the original moved to backup and during its restoration.
        script = script.replace("Move-Item -LiteralPath $item.FullName -Destination $dest -Force", "throw 'locked'")
        script = script.replace("Move-Item -LiteralPath $bakDest -Destination $dest -Force -ErrorAction Stop",
                                "throw 'locked again'")
        for reason in ("rollback incomplete", "Previous update backup exists"):
            helper.write_text(script, encoding="utf-8-sig", newline="")
            subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
                            "-File", str(helper)], check=True, timeout=15, creationflags=subprocess.CREATE_NO_WINDOW)
            self.assertIn(reason, (root / ".update-error.log").read_text(encoding="utf-8-sig"))
            self.assertEqual((root / ".update-backup-2147483647" / "app").read_bytes(), b"old")
