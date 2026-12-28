from __future__ import annotations

import os
import stat
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import worldmedia_cache_fs as cache_fs
import worldmedia_cache_policy as cache
import worldmedia_native as native


class CachePolicyTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.app = self.root / "cache"
        self.profile = self.root / "webview2_browser_data" / "EBWebView" / "Default"
        self.browser = self.profile / "Cache"
        self.now = time.time()

    def write(self, path, size=1, days=0):
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("wb") as stream:
            stream.seek(size - 1)
            stream.write(b"x")
        modified = self.now - days * 86400
        os.utime(path, (modified, modified))
        return path

    def test_cache_scans_never_resolve_paths(self):
        for i in range(30):
            self.write(self.app / "nested" / str(i))
        for name in ("Cache", "Code Cache", "GPUCache"):
            self.write(self.profile / name / "data")
        self.write(self.app / "computer-video" / "movie")
        with mock.patch.object(Path, "resolve", side_effect=AssertionError("Unexpected resolve")), \
                mock.patch.object(cache, "directory_entries", wraps=cache.directory_entries) as scan:
            self.assertEqual(cache.cache_stats(self.root)["file_count"], 34)
            self.assertEqual(scan.call_count, 6)
            scan.reset_mock()
            result = cache.prune_caches(
                self.root, force_all=True, protect_active_computer=True,
                include_browser_cache=False, compute_stats=False,
            )
            self.assertEqual(result, {"removed_files": 30, "freed_bytes": 30, "stats": None})
            self.assertEqual(scan.call_count, 2)
            self.assertEqual(cache.cache_stats(self.root)["file_count"], 4)
        self.assertFalse((self.app / "nested").exists())

    def test_policy_and_stats_with_partial_buckets(self):
        cases = (
            ({"max_age_days": 3}, {}, {0}),
            ({"save_caches": False}, {}, {0, 1, 2, 3}),
            ({}, dict(force_all=True), {0, 1, 2, 3}),
            ({}, dict(force_all=True, protect_active_computer=True), {0, 3}),
            ({}, dict(force_all=True, include_browser_cache=False), {0, 1, 2}),
            ({}, dict(force_all=True, include_app_cache=False), {3}),
            ({}, dict(force_all=True, include_app_cache=False, include_browser_cache=False), set()),
        )
        for policy, options, removed in cases:
            with self.subTest(policy=policy, options=options):
                paths = [
                    self.write(self.app / "image", 1, days=5),
                    self.write(self.app / "computer-convert" / "sub" / "track", 2),
                    self.write(self.app / "computer-video" / "clip", 3),
                    self.write(self.browser / "data", 4),
                ]
                saved = cache.save_cache_policy(self.root, {**cache.DEFAULT_CACHE_POLICY, **policy})
                result = cache.prune_caches(self.root, now=self.now, **options)
                self.assertEqual({i for i, p in enumerate(paths) if not p.exists()}, removed)
                freed = sum(i + 1 for i in removed)
                self.assertEqual(result, {
                    "removed_files": len(removed), "freed_bytes": freed,
                    "stats": {
                        "policy": saved, "file_count": 4 - len(removed), "total_bytes": 10 - freed,
                        "app_cache_bytes": sum(i + 1 for i in range(3) if i not in removed),
                        "browser_cache_bytes": 0 if 3 in removed else 4,
                    },
                })
                self.assertEqual(result["stats"], cache.cache_stats(self.root))

    def test_budget_evicts_oldest_across_buckets_and_counts_failed_deletions(self):
        cache.save_cache_policy(self.root, {"max_age_days": 0, "max_size_mb": 100})
        mb = 1024 * 1024
        locked = self.write(self.app / "locked", 1, days=60)
        oldest = self.write(self.browser / "old", 2, days=30)
        newest = self.write(self.app / "new", 100 * mb - 1)
        unlink = cache._safe_unlink

        def try_unlink(root, base, relative, stopped):
            if relative == (locked.name,):
                return False
            return unlink(root, base, relative, stopped)

        with mock.patch.object(cache, "_safe_unlink", try_unlink):
            result = cache.prune_caches(self.root)
        self.assertFalse(oldest.exists())
        self.assertTrue(locked.exists() and newest.exists())
        self.assertEqual(result["freed_bytes"], 2)
        self.assertEqual(result["stats"]["total_bytes"], 100 * mb)
        self.assertEqual(result["stats"], cache.cache_stats(self.root))

    def test_no_stats_skips_disabled_and_protected_trees(self):
        self.write(self.app / "computer-video" / "sub" / "video")
        self.write(self.browser / "cache")
        self.write(self.app / "art")
        with mock.patch.object(cache, "directory_entries", wraps=cache.directory_entries) as scan:
            result = cache.prune_caches(self.root, force_all=True, compute_stats=False,
                                        protect_active_computer=True, include_browser_cache=False)
            self.assertEqual(scan.call_count, 1)
            self.assertEqual(result, {"removed_files": 1, "freed_bytes": 1, "stats": None})
            scan.reset_mock()
            cache.prune_caches(self.root, include_app_cache=False, compute_stats=False)
            self.assertEqual(scan.call_count, 1)

    def test_unexpected_names_rejected_before_descent(self):
        self.app.mkdir()
        names = ("..", "a/b", "a\\b", "C:escape", "nul\0", ".")
        entries = [(name, stat.S_IFDIR, 0, 0.0) for name in names]
        entries += [("not-regular", 0, 0, 0.0), ("a..b", stat.S_IFREG, 1, 0.0)]
        with mock.patch.object(cache, "directory_entries", return_value=iter(entries)) as scan:
            with cache_fs.open_state_root(self.root) as root:
                self.assertEqual(list(cache._iter_files(root, ("cache",), stopped=lambda: False)),
                                 [(("a..b",), 1, 0.0)])
                for name in names:
                    self.assertFalse(cache._safe_unlink(root, ("cache",), (name,), lambda: False))
            scan.assert_called_once()

    def test_symlink_files_and_directories_are_left_in_place(self):
        target = self.write(self.root / "state" / "private")
        self.app.mkdir()
        self.browser.mkdir(parents=True)
        try:
            (self.app / "file").symlink_to(target)
            (self.browser / "dir").symlink_to(target.parent, target_is_directory=True)
        except OSError as exc:
            self.skipTest(str(exc))
        self.assertEqual(cache.cache_stats(self.root)["file_count"], 0)
        self.assertEqual(cache.prune_caches(self.root, force_all=True)["removed_files"], 0)
        self.assertTrue(target.exists())
        self.assertTrue((self.app / "file").is_symlink())
        self.assertTrue((self.browser / "dir").is_symlink())

    def link_directory(self, link, target):
        if os.name == "nt":
            import _winapi
            _winapi.CreateJunction(str(target), str(link))
            self.addCleanup(link.rmdir)
        else:
            link.symlink_to(target, target_is_directory=True)

    def test_junctions_in_both_trees_and_at_bucket_boundary(self):
        target = self.write(self.root / "state" / "private")
        self.app.mkdir()
        self.browser.mkdir(parents=True)
        links = [self.app / "child", self.browser / "child", self.profile / "GPUCache"]
        for link in links:
            self.link_directory(link, target.parent)
        with mock.patch.object(cache, "directory_entries", wraps=cache.directory_entries) as scan:
            self.assertEqual(cache.cache_stats(self.root)["file_count"], 0)
            self.assertEqual(cache.prune_caches(self.root, force_all=True)["removed_files"], 0)
            self.assertEqual(scan.call_count, 6)
        self.assertTrue(target.exists())
        self.assertTrue(all(link.is_dir() for link in links))

    def test_replaced_ancestor_rechecked_before_unlink_and_cleanup(self):
        source = self.write(self.browser / "nested" / "sub" / "data")
        target = self.write(self.root / "private" / "sub" / "data")
        (target.parent.parent / "empty").mkdir()
        (source.parent.parent / "empty").mkdir()
        unlink = cache._safe_unlink

        def swap_then_unlink(*args, **kwargs):
            nested = source.parent.parent
            nested.rename(self.root / "moved")
            self.link_directory(nested, target.parent.parent)
            return unlink(*args, **kwargs)

        with mock.patch.object(cache, "_safe_unlink", side_effect=swap_then_unlink):
            self.assertEqual(cache.prune_caches(self.root, force_all=True)["removed_files"], 0)
        self.assertTrue(target.exists())
        self.assertTrue((target.parent.parent / "empty").is_dir())

    def test_deadline_during_scan_and_already_cancelled(self):
        self.write(self.app / "keep")
        stop = threading.Event()
        original_entries = cache.directory_entries
        clock = time.monotonic()

        def expire_then_scan(*args):
            tick.return_value = clock + 60
            return original_entries(*args)

        stop.set()
        with mock.patch.object(cache, "directory_entries", side_effect=expire_then_scan) as scan:
            cache.prune_caches(self.root, force_all=True, stop_event=stop)
            cache.prune_caches(self.root, force_all=True, max_seconds=0)
            scan.assert_not_called()
            with mock.patch.object(cache.time, "monotonic", return_value=clock) as tick:
                result = cache.prune_caches(self.root, force_all=True, max_seconds=10)
            scan.assert_called_once()
        self.assertEqual(result, {"removed_files": 0, "freed_bytes": 0, "stats": None})
        self.assertEqual(cache.cache_stats(self.root)["file_count"], 1)

    @unittest.skipUnless(os.name == "nt", "Windows share modes")
    def test_verified_ancestors_and_leaf_cannot_be_renamed_during_delete(self):
        source = self.write(self.app / "Nested" / "sub" / "data")
        original = cache_fs._delete_child
        check = mock.Mock()

        def try_swap(*args, directory, **kwargs):
            targets = [self.app, source.parent.parent]
            if not directory:
                targets.append(source)
            for target in targets:
                with self.assertRaises(PermissionError):
                    target.rename(self.root / "outside")
            check(directory)
            return original(*args, directory=directory, **kwargs)

        mixed_root = Path(str(self.root).replace("\\", "/").swapcase())
        with mock.patch.object(cache_fs, "_delete_child", side_effect=try_swap):
            result = cache.prune_caches(mixed_root, force_all=True)
        self.assertEqual(result["removed_files"], 1)
        self.assertFalse(source.parent.exists())
        self.assertEqual(check.call_args_list, [mock.call(False), mock.call(True), mock.call(True)])

    def test_stop_after_one_eviction_preserves_counts_and_callback(self):
        for i in range(10):
            self.write(self.app / "computer-art" / str(i), 3)
        event = threading.Event()
        callback = mock.Mock()
        unlink = cache._safe_unlink

        def stop_after_unlink(*args, **kwargs):
            removed = unlink(*args, **kwargs)
            event.set()
            return removed

        with mock.patch.object(cache, "_safe_unlink", side_effect=stop_after_unlink):
            result = cache.prune_caches(self.root, force_all=True, stop_event=event,
                                        on_computer_eviction=callback)
        self.assertEqual(result["removed_files"], 1)
        self.assertEqual(result["freed_bytes"], 3)
        self.assertEqual(result["stats"], cache.cache_stats(self.root))
        callback.assert_called_once_with(artwork=True, waveforms=False)

    def test_deadline_applies_while_another_prune_holds_lock(self):
        self.write(self.app / "keep")
        for lock in (cache._PRUNE_LOCK, cache._POLICY_LOCK):
            with lock:
                start = time.monotonic()
                result = cache.prune_caches(self.root, force_all=True, max_seconds=0.02)
                self.assertLess(time.monotonic() - start, 0.5)
            self.assertEqual(result["removed_files"], 0)
        self.assertEqual(cache.prune_caches(self.root, force_all=True)["removed_files"], 1)

    def test_post_prune_stats_include_concurrent_cache_writes(self):
        self.write(self.app / "old", size=10)
        actual_unlink = cache._safe_unlink

        def unlink_and_write(*args):
            removed = actual_unlink(*args)
            self.write(self.browser / "new", size=30)
            return removed

        with mock.patch.object(cache, "_safe_unlink", side_effect=unlink_and_write):
            result = cache.prune_caches(self.root, force_all=True)
        self.assertEqual(result, {
            "removed_files": 1, "freed_bytes": 10, "stats": {
                "policy": cache.DEFAULT_CACHE_POLICY, "total_bytes": 30,
                "app_cache_bytes": 0, "browser_cache_bytes": 30, "file_count": 1,
            },
        })

    def test_shutdown_purge_skips_a_held_prune_lock(self):
        import worldmedia_server as server

        file = self.write(self.app / "keep")
        cache.save_cache_policy(self.root, {"save_caches": False})
        with mock.patch.object(server, "RUNTIME_PATHS", SimpleNamespace(state_root=self.root)), \
                mock.patch.object(server.BROWSER_HOST, "is_running", return_value=False), \
                mock.patch.object(server.COMPUTER_PRECACHE, "invalidate_caches") as invalidate:
            with cache._PRUNE_LOCK:
                start = time.monotonic()
                server._prune_shutdown_cache(start + 2)
                self.assertLess(time.monotonic() - start, 0.5)
            self.assertTrue(file.exists())
            invalidate.assert_not_called()
            server._prune_shutdown_cache(time.monotonic() + 2)
        self.assertFalse(file.exists())
        invalidate.assert_called_once_with(artwork=True, waveforms=True)

    def test_large_cache_scan_and_prune(self):
        self.app.mkdir()
        file_count = 320
        for i in range(file_count):
            (self.app / str(i)).touch()
        start = time.perf_counter()
        stats = cache.cache_stats(self.root)
        result = cache.prune_caches(self.root)
        elapsed = time.perf_counter() - start
        self.assertEqual(stats["file_count"], file_count)
        self.assertEqual(result["stats"], stats)
        self.assertLess(elapsed, 2.0)


class NativeCacheStartupTests(unittest.TestCase):
    def run_launcher(self, headless, *, browser_error=False, browser_stall=False):
        paths = SimpleNamespace(state_root=self.root)
        server = mock.MagicMock()
        httpd = server.ThreadingServer.return_value
        webview = mock.MagicMock()
        serving = threading.Event()
        working = threading.Event()
        finished = threading.Event()
        order = []
        workers = []
        browser_release = threading.Event()
        self.addCleanup(browser_release.set)

        def serve():
            serving.set()
            if headless:
                working.wait(3)

        event = None

        def prune(root, **options):
            nonlocal event
            if options.get("include_app_cache"):
                event = options["stop_event"]
                workers.append(threading.current_thread())
                order.append("worker")
                working.set()
                if options["stop_event"].wait(3):
                    finished.set()
            else:
                order.append("browser")
                if browser_error:
                    raise OSError("prune failure")
                if browser_stall:
                    browser_release.wait(5)

        def start(**options):
            if serving.wait(3) and working.wait(3) and not finished.is_set():
                order.append("window")

        httpd.serve_forever.side_effect = serve
        webview.start.side_effect = start
        server.shutdown_services.side_effect = lambda **kw: order.append("shutdown" if event.is_set() else "late")
        server.ThreadingServer.side_effect = lambda *args: order.append("bind") or httpd
        modules = {"worldmedia_server": server, "worldmedia_updates": mock.Mock(), "webview": webview}
        with mock.patch.dict(sys.modules, modules), mock.patch.multiple(
            native, migrate_legacy_state=mock.Mock(), ensure_state_directories=lambda paths: paths,
            configured_server_port=lambda paths: 9124, _forced_port=lambda: None,
            choose_port=mock.Mock(return_value=(9124, "")),
            configure_environment=mock.Mock(return_value=(self.root, self.root)),
            unblock_bundled_assemblies=mock.Mock(), NativeWindowBridge=mock.MagicMock(),
            # Loading clr inside patch.dict leaves its import hook behind when sys.modules is restored.
            _initial_window_bounds=mock.Mock(return_value=None),
            saved_theme=mock.Mock(),
        ), mock.patch.object(cache, "prune_caches", side_effect=prune) as prune_calls:
            self.assertEqual(native._run(paths, mock.Mock(), headless=headless), 0)
        self.assertEqual(len(workers), 1)
        self.assertTrue(workers[0].daemon)
        self.assertIsNot(workers[0], threading.current_thread())
        self.assertTrue(finished.wait(1))
        workers[0].join(timeout=1)
        event = prune_calls.call_args.kwargs["stop_event"]
        self.assertTrue(event.is_set())
        expected = [mock.call(
            self.root, include_app_cache=True, include_browser_cache=False, protect_active_computer=True,
            compute_stats=False, stop_event=event,
            on_computer_eviction=server.COMPUTER_PRECACHE.invalidate_caches,
        )]
        if headless:
            self.assertEqual(order, ["bind", "worker", "shutdown"])
            webview.start.assert_not_called()
        else:
            self.assertEqual(order, ["bind", "browser", "worker", "window", "shutdown"])
            browser_stop = prune_calls.call_args_list[0].kwargs["stop_event"]
            self.assertTrue(browser_stop.is_set())
            expected.insert(0, mock.call(self.root, include_app_cache=False, include_browser_cache=True,
                                         compute_stats=False, max_seconds=1.5, stop_event=browser_stop))
        self.assertEqual(prune_calls.call_args_list, expected)
        httpd.server_close.assert_called_once()

    def test_server_and_webview_start_while_app_pruning_waits_for_shutdown(self):
        with tempfile.TemporaryDirectory() as directory:
            self.root = Path(directory)
            self.run_launcher(headless=False)

    def test_browser_prune_failure_does_not_abort_launch(self):
        with tempfile.TemporaryDirectory() as directory:
            self.root = Path(directory)
            self.run_launcher(headless=False, browser_error=True)

    def test_stalled_browser_prune_does_not_delay_shutdown(self):
        with tempfile.TemporaryDirectory() as directory:
            self.root = Path(directory)
            start = time.monotonic()
            self.run_launcher(headless=False, browser_stall=True)
            self.assertLess(time.monotonic() - start, 3.0)

    def test_headless_skips_browser_prune_and_stops_worker(self):
        with tempfile.TemporaryDirectory() as directory:
            self.root = Path(directory)
            self.run_launcher(headless=True)


if __name__ == "__main__":
    unittest.main()
