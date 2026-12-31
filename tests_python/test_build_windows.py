from __future__ import annotations

import json
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest import mock

import build_windows
import build_single_exe


class PortableBuildTests(unittest.TestCase):
    def test_portable_folder_and_zip_include_runtime_modules(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            runtime = root / "python.zip"
            with zipfile.ZipFile(runtime, "w") as bundle:
                bundle.writestr("pythonw.exe", b"launcher")
            module_names = (
                "worldmedia_shaders.py", "worldmedia_shaders_packs.py", "worldmedia_window_state.py",
                "worldmedia_catalog.py", "worldmedia_catalog_cache.py",
                "worldmedia_catalog_parsers.py", "worldmedia_catalog_assets.py",
                "worldmedia_browser_store.py", "worldmedia_browser_filters.py", "worldmedia_psl.py",
            )
            for name in module_names:
                (root / name).write_bytes((build_windows.ROOT / name).read_bytes())
            frontend, scripts, assets = [root / name for name in ("frontend", "scripts", "assets")]
            for folder in (frontend, scripts, assets):
                folder.mkdir()
            (assets / "embedded").mkdir()
            (assets / "embedded" / "sitecustomize.py").write_text("# fixture\n", encoding="ascii")
            stage = root / "portable"
            with mock.patch.multiple(build_windows, ROOT=root, FRONTEND_DIR=frontend, BROWSER_SCRIPTS_DIR=scripts,
                                     ASSET_DIR=assets), mock.patch.object(build_windows, "acquire_embedded_python",
                                     return_value=runtime), mock.patch.object(build_windows, "install_runtime_dependencies"):
                build_windows.populate_portable_folder(stage)
            self.assertTrue((stage / "WorldMediaWindows.exe").is_file())
            archive = root / "portable.zip"
            build_windows.write_release_archive(stage, archive)
            with zipfile.ZipFile(archive) as bundle:
                for name in module_names:
                    expected = (root / name).read_bytes()
                    self.assertEqual((stage / name).read_bytes(), expected)
                    self.assertEqual(bundle.read(f"{build_windows.OUTPUT_DIR.name}/{name}"), expected)

    def test_build_caches_stay_in_workspace(self) -> None:
        for module in (build_windows, build_single_exe):
            with mock.patch.object(Path, "mkdir", autospec=True) as mkdir:
                environment = module.local_build_environment({})
            expected_dirs = {Path(value) for value in environment.values()}
            self.assertCountEqual(
                mkdir.call_args_list,
                [mock.call(path, parents=True, exist_ok=True) for path in expected_dirs],
            )
            for name in (
                "TEMP",
                "TMP",
                "PIP_CACHE_DIR",
                "PYINSTALLER_CONFIG_DIR",
                "PYTHONPYCACHEPREFIX",
                "npm_config_cache",
            ):
                Path(environment[name]).resolve().relative_to(build_windows.ROOT)

    def test_onefile_extraction_is_relocatable(self) -> None:
        spec = build_single_exe.render_spec()
        self.assertIn("runtime_tmpdir=None", spec)
        self.assertNotIn(str(build_single_exe.ROOT), spec.split("runtime_tmpdir=", 1)[1])

    def test_embedded_runtime_source_is_https_and_checksum_pinned(self) -> None:
        self.assertEqual(build_windows.PYTHON_VERSION, "3.13.14")
        self.assertTrue(build_windows.PYTHON_URL.startswith("https://www.python.org/"))
        self.assertRegex(build_windows.PYTHON_SHA256, r"^[A-F0-9]{64}$")
        self.assertIn("python-3.13.14-embed-amd64.zip", build_windows.PYTHON_URL)

    def test_every_runtime_dependency_is_exactly_pinned(self) -> None:
        requirements = [
            *build_windows.RUNTIME_WHEELS,
            *build_windows.RUNTIME_SOURCE_PACKAGES,
        ]
        self.assertTrue(requirements)
        self.assertTrue(all(requirement.count("==") == 1 for requirement in requirements))
        self.assertEqual(build_windows.RUNTIME_SOURCE_PACKAGES, ("proxy_tools==0.1.0",))
        self.assertIn("defusedxml==0.7.1", build_windows.RUNTIME_WHEELS)

    def test_pruning_keeps_every_webview2_runtime_platform(self) -> None:
        # pywebview's EdgeChromium backend looks up win-arm64, win-x64 and
        # win-x86 at import time and refuses to start if any is missing
        # (issue #3: "Cannot find win-arm64" on x64 Windows).
        with tempfile.TemporaryDirectory() as directory:
            site_packages = Path(directory)
            library = site_packages / "webview" / "lib"
            required = tuple(
                library / "runtimes" / platform / "native" / "WebView2Loader.dll"
                for platform in ("win-arm64", "win-x64", "win-x86")
            )
            unwanted = (
                library / "pywebview-android.jar",
                library / "WebBrowserInterop.x86.dll",
            )
            for path in (*required, *unwanted):
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(b"test")

            build_windows.prune_unused_payloads(site_packages)

            self.assertTrue(all(path.is_file() for path in required))
            self.assertTrue(all(not path.exists() for path in unwanted))

    def test_embedded_launcher_exits_instead_of_opening_a_prompt(self) -> None:
        launcher = (Path(build_windows.__file__).resolve().parent / "assets" / "embedded" / "sitecustomize.py").read_text(
            encoding="utf-8"
        )
        self.assertIn("_code = main()", launcher)
        self.assertIn("os._exit(", launcher)

    def test_runtime_configuration_is_isolated_and_records_provenance(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "output"
            assets = root / "assets"
            (output / "Lib" / "site-packages").mkdir(parents=True)
            (assets / "embedded").mkdir(parents=True)
            (assets / "embedded" / "sitecustomize.py").write_text("# launcher\n", encoding="utf-8")

            with mock.patch.object(build_windows, "OUTPUT_DIR", output), mock.patch.object(
                build_windows, "ASSET_DIR", assets
            ):
                build_windows.write_runtime_configuration()

            self.assertEqual(
                (output / "python313._pth").read_text(encoding="utf-8"),
                "python313.zip\n.\nLib\\site-packages\nimport site\n",
            )
            self.assertTrue((output / "Lib" / "site-packages" / "sitecustomize.py").is_file())
            manifest = json.loads((output / "BUILD_MANIFEST.json").read_text(encoding="utf-8"))
            version = json.loads((build_windows.ROOT / "package.json").read_text(encoding="utf-8"))["version"]
            self.assertEqual(manifest["version"], version)
            self.assertEqual(build_windows.ARCHIVE_PATH.name, f"WorldMediaWindows-{version}-portable.zip")
            self.assertEqual(manifest["python_archive_sha256"], build_windows.PYTHON_SHA256)
            self.assertEqual(
                manifest["runtime_requirements"],
                [*build_windows.RUNTIME_WHEELS, *build_windows.RUNTIME_SOURCE_PACKAGES],
            )
            self.assertIn("defusedxml==0.7.1", manifest["runtime_requirements"])


if __name__ == "__main__":
    unittest.main()
