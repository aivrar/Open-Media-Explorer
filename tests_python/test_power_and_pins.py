from __future__ import annotations

import json
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from unittest import mock

import worldmedia_server
from worldmedia_browser_store import BrowserBookmarkStore
from worldmedia_power import (
    ES_CONTINUOUS,
    ES_DISPLAY_REQUIRED,
    ES_SYSTEM_REQUIRED,
    PowerController,
)


class PowerControllerTests(unittest.TestCase):
    def test_keep_awake_uses_single_persistent_thread_and_releases_on_shutdown(self) -> None:
        calls: list[tuple[int, int]] = []
        monitor_off_calls = 0

        def fake_exec(flags: int) -> bool:
            calls.append((threading.get_ident(), flags))
            return True

        def fake_monitor_off() -> bool:
            nonlocal monitor_off_calls
            monitor_off_calls += 1
            return True

        ctrl = PowerController(set_execution_state=fake_exec, turn_off_monitor=fake_monitor_off)
        try:
            self.assertEqual(ctrl.set_keep_awake(True), {"keep_awake": True})
            self.assertEqual(ctrl.set_keep_awake(False), {"keep_awake": False})
            self.assertEqual(ctrl.set_keep_awake(True), {"keep_awake": True})
            self.assertEqual(
                ctrl.turn_off_monitor(),
                {"keep_awake": False, "monitor_off_sent": True},
            )
            self.assertEqual(monitor_off_calls, 1)
            self.assertEqual(ctrl.set_keep_awake(True), {"keep_awake": True})
        finally:
            self.assertTrue(ctrl.shutdown())

        awake = ES_CONTINUOUS | ES_DISPLAY_REQUIRED | ES_SYSTEM_REQUIRED
        self.assertEqual([flags for _, flags in calls], [awake, ES_CONTINUOUS, awake, ES_CONTINUOUS, awake, ES_CONTINUOUS])
        self.assertEqual(len({tid for tid, _ in calls}), 1)

    def test_keep_awake_rejects_non_bool(self) -> None:
        ctrl = PowerController(set_execution_state=lambda _f: True, turn_off_monitor=lambda: True)
        try:
            with self.assertRaises(ValueError):
                ctrl.set_keep_awake("yes")  # type: ignore[arg-type]
        finally:
            ctrl.shutdown()


class BrowserPinReorderStoreTests(unittest.TestCase):
    def test_reorder_persists_new_order_and_preserves_unlisted_bookmarks(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            store = BrowserBookmarkStore(Path(tmp) / "bookmarks.json")
            initial = store.list()
            ids = [item["id"] for item in initial]
            self.assertGreaterEqual(len(ids), 3)

            reordered = store.reorder([ids[2], ids[0]])
            self.assertEqual([item["id"] for item in reordered[:2]], [ids[2], ids[0]])
            self.assertEqual(len(reordered), len(ids))
            self.assertEqual(set(item["id"] for item in reordered), set(ids))

            reloaded = BrowserBookmarkStore(Path(tmp) / "bookmarks.json").list()
            self.assertEqual([item["id"] for item in reloaded], [item["id"] for item in reordered])

            with self.assertRaises(ValueError):
                store.reorder([])
            with self.assertRaises(ValueError):
                store.reorder([123])


class SystemPowerAndPinRoutesTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.store = BrowserBookmarkStore(Path(self.tmp.name) / "bookmarks.json")
        self.power_calls: list[tuple[str, object]] = []
        self.power = PowerController(
            set_execution_state=lambda flags: (self.power_calls.append(("exec", flags)), True)[1],
            turn_off_monitor=lambda: (self.power_calls.append(("off", True)), True)[1],
        )
        self.patches = [
            mock.patch.object(worldmedia_server, "BROWSER_BOOKMARKS", self.store),
            mock.patch.object(worldmedia_server, "POWER_CONTROLLER", self.power),
        ]
        for p in self.patches:
            p.start()
        self.httpd = worldmedia_server.ThreadingServer(("127.0.0.1", 0), worldmedia_server.WorldMediaHandler)
        self.port = self.httpd.server_address[1]
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()
        self.base = f"http://127.0.0.1:{self.port}"
        with urllib.request.urlopen(f"{self.base}/api/v1/session") as resp:
            self.token = json.loads(resp.read())["data"]["token"]

    def tearDown(self) -> None:
        self.httpd.shutdown()
        self.httpd.server_close()
        self.power.shutdown()
        for p in reversed(self.patches):
            p.stop()
        self.tmp.cleanup()

    def api(self, method: str, path: str, body: dict | None = None) -> tuple[int, dict]:
        headers = {"Origin": self.base, "X-WorldMedia-Token": self.token}
        data = None
        if body is not None:
            headers["Content-Type"] = "application/json"
            data = json.dumps(body).encode("utf-8")
        req = urllib.request.Request(f"{self.base}{path}", data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req) as resp:
                return resp.status, json.loads(resp.read())
        except urllib.error.HTTPError as err:
            return err.code, json.loads(err.read())

    def test_power_route_enforces_method_and_actions(self) -> None:
        status, _ = self.api("GET", "/api/v1/system/power")
        self.assertEqual(status, 405)

        status, payload = self.api("POST", "/api/v1/system/power", {"action": "keep_awake", "active": True})
        self.assertEqual(status, 200)
        self.assertEqual(payload["data"], {"keep_awake": True})

        status, payload = self.api("POST", "/api/v1/system/power", {"action": "monitor_off"})
        self.assertEqual(status, 200)
        self.assertEqual(payload["data"], {"keep_awake": False, "monitor_off_sent": True})

        status, _ = self.api("POST", "/api/v1/system/power", {"action": "keep_awake", "active": "true"})
        self.assertEqual(status, 400)

        status, _ = self.api("POST", "/api/v1/system/power", {"action": "monitor_off", "extra": 1})
        self.assertEqual(status, 400)

    def test_browser_bookmark_reorder_route(self) -> None:
        status, _ = self.api("GET", "/api/v1/browser/bookmarks/reorder")
        self.assertEqual(status, 405)

        ids = [b["id"] for b in self.store.list()]
        status, payload = self.api("POST", "/api/v1/browser/bookmarks/reorder", {"ids": [ids[1], ids[0]]})
        self.assertEqual(status, 200)
        returned_ids = [b["id"] for b in payload["data"]["bookmarks"]]
        self.assertEqual(returned_ids[:2], [ids[1], ids[0]])

        status, _ = self.api("POST", "/api/v1/browser/bookmarks/reorder", {"ids": [], "extra": 1})
        self.assertEqual(status, 400)


if __name__ == "__main__":
    unittest.main()
