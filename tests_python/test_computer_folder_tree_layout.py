"""Check the rendered folder table in Edge when Edge and Playwright are installed."""
import os
from pathlib import Path
import unittest
from urllib.parse import urlsplit

try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sync_playwright = None


SRC = Path(__file__).resolve().parents[1] / 'src'
EDGE_LOCATIONS = (Path(os.environ[key]) / 'Microsoft/Edge/Application/msedge.exe'
                  for key in ('ProgramFiles(x86)', 'ProgramFiles', 'LOCALAPPDATA') if key in os.environ)
EDGE = next((path for path in EDGE_LOCATIONS if path.is_file()), None)


@unittest.skipUnless(EDGE and sync_playwright, 'requires Microsoft Edge and Playwright')
class FolderTreeLayoutTest(unittest.TestCase):
    def test_child_gutters_duration_and_expanded_focus(self):
        def serve(route):
            path = urlsplit(route.request.url).path.lstrip('/')
            if not path:
                route.fulfill(content_type='text/html', body="""
                    <!doctype html><link rel="stylesheet" href="/styles/base.css">
                    <link rel="stylesheet" href="/styles/computer.css">
                    <main class="computer-root"><div class="computer-music-panel"
                      style="inset:0 auto auto 0;width:350px;height:500px"></div></main>
                """)
                return
            asset = (SRC / path).resolve()
            if SRC in asset.parents and asset.suffix in ('.js', '.css') and asset.is_file():
                mime = 'text/javascript' if asset.suffix == '.js' else 'text/css'
                route.fulfill(path=asset, content_type=mime)
            else:
                route.abort()

        with sync_playwright() as driver:
            browser = driver.chromium.launch(executable_path=str(EDGE), headless=True)
            page = browser.new_page()
            page.route('**/*', serve)
            page.goto('http://folder-tree.test/')
            page.evaluate("""async () => {
                const {mountComputerTable, trackColumns} = await import('/modes/computer-table.js');
                const host = document.querySelector('.computer-music-panel');
                const list = mountComputerTable(host, {columns: trackColumns({}), layout: 'panel-songs',
                    label: 'Folder songs', inlineHeader: true, tree: true, technical: () => false,
                    currentId: () => null});
                const file = {id: 'root', title: 'Long title '.repeat(32), kind: 'audio',
                    track: 1, duration: 45296, duration_estimated: true};
                list.update([file], null, 0, null, [
                    {folder: {key: 'f', title: 'Folder'}, expanded: true, facts: '3 songs'},
                    ...[1, 2, 4].map(depth => ({depth, entry: {...file, id: String(depth)}})),
                ]);
            }""")
            rows = page.locator('tr:has(td[data-column="length"])')
            self.assertEqual(rows.count(), 4)
            header_x = page.locator('th[data-column="length"]').bounding_box()['x']
            metrics = rows.evaluate_all("""rows => rows.map(row => {
                const x = sel => row.querySelector(sel).getBoundingClientRect().left;
                const length = row.querySelector('[data-column=length]');
                const range = document.createRange();
                range.selectNodeContents(length);
                return {left: [x('.computer-star'), x('[data-column=track]'), x('.computer-cell-wrap')],
                    length: x('[data-column=length]'), end: range.getBoundingClientRect().right,
                    right: length.getBoundingClientRect().right, height: row.getBoundingClientRect().height};
            })""")
            for row, indent in zip(metrics, (32, 64, 96, 0)):
                self.assertEqual(row['left'], [x + indent for x in metrics[-1]['left']])
                self.assertEqual(row['height'], 36)
                self.assertEqual(row['length'], header_x)
                self.assertLessEqual(row['end'], row['right'])

            page.locator('.computer-music-panel').evaluate("e => e.style.width = '250px'")
            header_x = page.locator('th[data-column="length"]').bounding_box()['x']
            stars = []
            for track in rows.all():
                self.assertEqual(track.locator('[data-column=length]').bounding_box()['x'], header_x)
                self.assertGreater(track.locator('.computer-cell-wrap').bounding_box()['width'], 24)
                stars.append(track.locator('.computer-star').bounding_box()['x'])
            child, grandchild, deep, root = stars
            self.assertTrue(root < child < grandchild < deep)

            toggle = page.locator('.computer-folder-toggle')
            page.keyboard.press('Tab')
            toggle.focus()
            for theme in ('studio', 'dark', 'light'):
                page.evaluate('t => document.documentElement.dataset.theme = t', theme)
                ring, ink, fill = toggle.evaluate("""e => [getComputedStyle(e).outlineColor,
                    getComputedStyle(e).color, getComputedStyle(e.closest('tr')).backgroundColor]""")
                self.assertTrue(toggle.evaluate("e => e.matches(':focus-visible')"))
                self.assertEqual(ring, ink)
                self.assertNotEqual(ring, fill)
            # Multi-selected rows in plain (non-tree) Computer tables must keep
            # their full selection fill immediately while hovered (Issue #10).
            page.evaluate("""() => {
                const table = document.querySelector('.computer-table');
                table.classList.remove('computer-folder-tree');
                const row = Array.from(table.querySelectorAll('tbody tr[tabindex]')).at(-1);
                row.classList.add('is-multi-selected');
            }""")
            selected = page.locator('.computer-table tbody tr[tabindex].is-multi-selected')
            for theme in ('studio', 'dark', 'light'):
                page.evaluate('t => document.documentElement.dataset.theme = t', theme)
                page.mouse.move(0, 0)
                rest_bg = selected.evaluate('e => getComputedStyle(e).backgroundColor')
                selected.hover()
                hover_bg = selected.evaluate('e => getComputedStyle(e).backgroundColor')
                self.assertEqual(hover_bg, rest_bg)
                self.assertNotEqual(hover_bg, 'rgba(0, 0, 0, 0)')
            page.evaluate("() => document.querySelector('.computer-table').classList.add('computer-folder-tree')")

            page.emulate_media(forced_colors='active')
            folder = page.locator('tr.is-expanded')
            page.mouse.move(0, 0)
            fill = folder.evaluate('e => getComputedStyle(e).backgroundColor')
            folder.hover()
            self.assertEqual(folder.evaluate('e => getComputedStyle(e).backgroundColor'), fill)
            browser.close()
