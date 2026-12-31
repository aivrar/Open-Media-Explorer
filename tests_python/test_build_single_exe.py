from __future__ import annotations

import ast
import importlib
import unittest

import build_single_exe


class SingleExeBuildTests(unittest.TestCase):
    def test_spec_contains_current_frontend_icon_and_native_webview_loaders(self) -> None:
        spec = build_single_exe.render_spec()
        self.assertIn(repr(str(build_single_exe.FRONTEND_PATH)), spec)
        self.assertIn(repr(str(build_single_exe.ICON_PATH)), spec)
        self.assertIn("webview.platforms.winforms", spec)
        self.assertIn("webview.platforms.edgechromium", spec)
        for module in (
            "webview.platforms.android",
            "webview.platforms.cef",
            "webview.platforms.cocoa",
            "webview.platforms.gtk",
            "webview.platforms.mshtml",
            "webview.platforms.qt",
        ):
            self.assertIn(module, spec)
        self.assertIn("excludes=webview_excludes", spec)
        self.assertIn("collect_all('pythonnet')", spec)
        self.assertIn("collect_all('clr_loader')", spec)
        self.assertIn("copy_metadata('pywebview')", spec)
        self.assertIn("copy_metadata('defusedxml')", spec)
        self.assertNotIn("collect_all('defusedxml')", spec)
        self.assertNotIn("defusedxml.lxml", spec)
        self.assertIn("'defusedxml.ElementTree'", spec)

    def test_single_exe_is_windowed_and_does_not_use_upx(self) -> None:
        spec = build_single_exe.render_spec()
        self.assertIn("console=False", spec)
        self.assertIn("upx=False", spec)
        self.assertIn("name='WorldMediaWindows'", spec)
        self.assertEqual(
            build_single_exe.OUTPUT_PATH,
            build_single_exe.ROOT / "dist" / "WorldMediaWindows.exe",
        )

    def test_single_exe_entry_point_imports_runtime_modules(self) -> None:
        root = build_single_exe.ROOT
        self.assertIn(repr(str(root / "worldmedia_native.py")), build_single_exe.render_spec())
        imports = {}
        for name in ("worldmedia_native", "worldmedia_server", "worldmedia_catalog",
                     "worldmedia_browser_store", "worldmedia_browser_filters"):
            tree = ast.parse((root / f"{name}.py").read_bytes())
            imports[name] = {alias.name for node in ast.walk(tree) if isinstance(node, ast.Import) for alias in node.names}
            imports[name].update(node.module for node in ast.walk(tree) if isinstance(node, ast.ImportFrom))
        self.assertIn("worldmedia_server", imports["worldmedia_native"])
        self.assertIn("worldmedia_window_state", imports["worldmedia_native"])
        self.assertTrue({"worldmedia_shaders", "worldmedia_shaders_packs"} <= imports["worldmedia_server"])
        self.assertIn("worldmedia_catalog", imports["worldmedia_server"])
        self.assertTrue({"worldmedia_browser_store", "worldmedia_browser_filters"} <= imports["worldmedia_server"])
        self.assertIn("worldmedia_browser_store", imports["worldmedia_browser_filters"])
        self.assertIn("worldmedia_psl", imports["worldmedia_browser_store"])
        catalog = importlib.import_module("worldmedia_catalog")
        for name, symbol in (
            ("worldmedia_catalog_cache", "CatalogCache"),
            ("worldmedia_catalog_parsers", "parse_podcast_feed"),
            ("worldmedia_catalog_assets", "AssetRegistry"),
        ):
            with self.subTest(module=name):
                self.assertIn(name, imports["worldmedia_catalog"])
                self.assertIs(getattr(catalog, symbol), getattr(importlib.import_module(name), symbol))


if __name__ == "__main__":
    unittest.main()
