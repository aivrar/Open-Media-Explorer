"""Check Library action geometry as status text changes in headless Edge."""
from contextlib import ExitStack
import os
from pathlib import Path
import unittest
from urllib.parse import urlsplit

try:
    from playwright.sync_api import Error as PlaywrightError, sync_playwright
except ImportError:
    sync_playwright = None


SRC = Path(__file__).resolve().parents[1] / 'src'
EDGE_LOCATIONS = (Path(os.environ[key]) / 'Microsoft/Edge/Application/msedge.exe'
                  for key in ('ProgramFiles(x86)', 'ProgramFiles', 'LOCALAPPDATA') if key in os.environ)
EDGE = next((path for path in EDGE_LOCATIONS if path.is_file()), None)


def serve(route):
    path = urlsplit(route.request.url).path.lstrip('/')
    if not path:
        route.fulfill(content_type='text/html', body="""
            <!doctype html><link rel="stylesheet" href="/styles/base.css">
            <link rel="stylesheet" href="/styles/library.css">
            <body><main id="view-host" class="view-host" data-mode="library"></main></body>""")
    elif path == 'api/v1/session':
        route.fulfill(json={'ok': True, 'data': {'token': 'layout-test'}})
    else:
        asset = (SRC / path).resolve()
        if SRC in asset.parents and asset.suffix in ('.js', '.css') and asset.is_file():
            mime = 'text/javascript' if asset.suffix == '.js' else 'text/css'
            route.fulfill(path=asset, content_type=mime)
        else:
            route.abort()


@unittest.skipUnless(EDGE and sync_playwright, 'requires Microsoft Edge and Playwright')
class ExportLayoutTest(unittest.TestCase):
    def test_removed_favorites_toolbar_and_keyboard(self):
        with sync_playwright() as driver:
            browser = driver.chromium.launch(executable_path=str(EDGE), headless=True)
            page = browser.new_page()
            page.set_default_timeout(5000)
            page.route('**/*', serve)
            page.goto('http://export.test/')
            page.evaluate("""async () => {
                const { buildShell } = await import('/modes/library/shell.js');
                const { selectSource } = await import('/modes/library/sidebar.js');
                const state = await import('/lib/state.js');
                const { syncFavoritesActions } = await import('/modes/library/personal-controls.js');
                state.subscribe('removed-favorites-change', syncFavoritesActions);
                state.addFavorites(Array.from({ length: 100 }, (_, i) => ({
                    id: 'radio:' + i, source: 'radio', type: 'radio',
                    title: i === 0 ? '<img data-test="literal-markup">' + 'W'.repeat(240) : 'Station ' + i
                })));
                const groups = await import('/lib/favorite-groups.js');
                groups.addFavoriteToGroup('radio:0', groups.createFavoriteGroup('News' + 'W'.repeat(30)).group.id);
                state.removeAllFavorites();
                document.querySelector('main').append(buildShell());
                selectSource('favorites');
            }""")
            trigger = page.locator('.favorites-removed')
            self.assertEqual(trigger.inner_text(), 'Removed (100)')
            dialog = page.get_by_role('dialog', name='Removed Favorites')
            for width, height in [(1920, 1080), (1440, 900), (1280, 860), (980, 660), (640, 480), (420, 640)]:
                page.set_viewport_size({'width': width, 'height': height})
                self.assertTrue(trigger.evaluate('el => el.parentNode.scrollWidth <= el.parentNode.clientWidth'))
                self.assertTrue(trigger.evaluate("""el => {
                    const width = el.offsetWidth;
                    const text = el.textContent;
                    el.textContent = 'Removed';
                    const stable = el.offsetWidth === width;
                    el.textContent = text;
                    return stable;
                }"""))
                trigger.press('Enter')
                search = dialog.get_by_role('searchbox')
                self.assertTrue(search.evaluate('el => el === document.activeElement'))
                self.assertTrue(dialog.evaluate('el => el.scrollWidth <= el.clientWidth'))
                row = dialog.get_by_role('listitem').first
                search.fill('literal-markup')
                self.assertEqual(dialog.get_by_role('listitem').count(), 1)
                self.assertEqual(row.locator('img').count(), 0)
                self.assertTrue(row.evaluate('el => el.scrollWidth <= el.clientWidth'))
                search.fill('News')
                self.assertEqual(dialog.get_by_role('listitem').count(), 1)
                search.fill('Station 91')
                self.assertEqual(dialog.get_by_role('listitem').count(), 1)
                page.keyboard.press('Escape')
                dialog.wait_for(state='detached')
                self.assertTrue(trigger.evaluate('el => el === document.activeElement'))
            trigger.press('Enter')
            for theme in ('dark', 'light'):
                page.evaluate('t => document.documentElement.dataset.theme = t', theme)
                ratios = dialog.evaluate(r"""panel => {
                    const lum = color => {
                        const rgb = color.match(/[\d.]+/g).slice(0, 3).map(x => x / 255);
                        const linear = rgb.map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4);
                        return .2126 * linear[0] + .7152 * linear[1] + .0722 * linear[2];
                    };
                    const surface = getComputedStyle(panel).backgroundColor;
                    return [...panel.querySelectorAll('h2, input, li:first-child strong, li:first-child time, li:first-child b')]
                        .map(el => {
                            const style = getComputedStyle(el);
                            const a = lum(style.color);
                            const b = lum(style.backgroundColor === 'rgba(0, 0, 0, 0)' ? surface : style.backgroundColor);
                            return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
                        });
                }""")
                self.assertGreaterEqual(min(ratios), 4.5, (theme, ratios))
            dialog.get_by_role('searchbox').fill('Station 91')
            page.keyboard.press('Tab')
            self.assertEqual(page.evaluate("document.activeElement.getAttribute('aria-label')"), 'Restore Station 91')
            page.keyboard.press('Enter')
            self.assertEqual(trigger.inner_text(), 'Removed (99)')
            dialog.get_by_role('searchbox').fill('')
            page.once('dialog', lambda prompt: prompt.dismiss())
            dialog.get_by_role('button', name='Clear log').click()
            self.assertEqual(trigger.inner_text(), 'Removed (99)')
            page.once('dialog', lambda prompt: prompt.accept())
            dialog.get_by_role('button', name='Clear log').click()
            self.assertEqual(trigger.inner_text(), 'Removed')
            dialog.get_by_role('button', name='Close').click()
            dialog.wait_for(state='detached')
            browser.close()

    def test_status_changes_leave_every_control_in_place(self):
        with ExitStack() as stack:
            try:
                driver = stack.enter_context(sync_playwright())
                browser = driver.chromium.launch(executable_path=str(EDGE), headless=True, timeout=10000)
                stack.callback(browser.close)
                page = browser.new_page()
            except (OSError, PlaywrightError) as error:
                self.skipTest(f"headless Edge could not start: {str(error).splitlines()[0]}")
            page.set_default_timeout(10000)
            page.route('**/*', serve)
            page.goto('http://export.test/')
            page.evaluate("""async () => {
                const { buildShell } = await import('/modes/library/shell.js');
                const { selectSource } = await import('/modes/library/sidebar.js');
                const { getState } = await import('/lib/state.js');
                const { loadPlaylists } = await import('/lib/playlists.js');
                const { importResultMessage } = await import('/modes/library/personal-controls.js');
                const { makeBrowserFavoriteItem } = await import('/lib/browser-client.js');
                const item = {id: 'radio:1', source: 'radio', type: 'radio', title: 'Radio',
                    stream_url: 'https://radio.example.org/live'};
                const bookmark = makeBrowserFavoriteItem({title: 'Bookmark', url: 'https://example.org/'});
                window.setBookmarksOnly = enabled => {
                    getState().favorites = enabled ? [bookmark] : [item];
                    selectSource('favorites');
                };
                window.importResult = importResultMessage({playlist: {
                    items: [item], skipped: 14, private: 2, duplicates: 11,
                    linked_playlists: 6, linked_failed: 2, linked_byte_limited: 2, truncated: 531,
                }});
                getState().favorites = [item];
                await loadPlaylists(async () => ({playlists: [{id: '1', name: 'Music', items: [item]}]}));
                document.querySelector('main').append(buildShell());
                window.selectSource = selectSource;
                const send = window.fetch;
                window.fetch = (path, options) => path === '/api/v1/playlists/export'
                    ? new Promise(resolve => {
                        window.finish = (body, status) => resolve(Response.json(body, {status}));
                    }) : send(path, options);
            }""")
            controls = page.locator('.personal-controls:visible')
            message = controls.locator('.playlist-message:visible')
            button = controls.get_by_role('button', name='Export...', exact=True)
            format_select = controls.get_by_role('combobox', name='Export format', exact=True)

            def geometry():
                return controls.locator('button:visible, select:visible').evaluate_all("""nodes =>
                    nodes.map(node => {
                        const {x, y, width, height} = node.getBoundingClientRect();
                        return [x, y, width, height];
                    })""")

            def assert_status(expected, before):
                page.get_by_text(expected, exact=True).wait_for()
                self.assertEqual(message.inner_text(), expected)
                page.evaluate("() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
                self.assertEqual(geometry(), before, expected)
                self.assertTrue(message.evaluate('(node) => node.scrollWidth <= node.clientWidth'), expected)

            def export(body, expected, before, status=200):
                button.click()
                assert_status('Saving playlist...', before)
                page.wait_for_function("!!window.finish")
                page.evaluate('([body, status]) => { finish(body, status); delete window.finish; }', [body, status])
                assert_status(expected, before)

            page.evaluate("selectSource('favorites')")
            add = controls.get_by_role('button', name='+ Add URL', exact=True)
            dialog = page.get_by_role('dialog')
            before = geometry()
            self.assertEqual(add.bounding_box()['height'], button.bounding_box()['height'])
            add.click()
            url = dialog.get_by_label('Stream URL')
            self.assertTrue(url.evaluate('el => el === document.activeElement'))
            page.keyboard.press('Shift+Tab')
            self.assertTrue(dialog.get_by_text('Add to Favorites', exact=True).evaluate('el => el === document.activeElement'))
            page.keyboard.press('Tab')
            self.assertTrue(url.evaluate('el => el === document.activeElement'))
            page.keyboard.press('Escape')
            dialog.wait_for(state='detached')
            self.assertTrue(add.evaluate('el => el === document.activeElement'))
            add.click()
            page.mouse.click(5, 5)
            dialog.wait_for(state='detached')
            self.assertTrue(add.evaluate('el => el === document.activeElement'))
            for expected in ('Added to Favorites.', 'This URL is already in Favorites.'):
                add.click()
                url.fill('https://tv.example.org/news.m3u8')
                dialog.get_by_role('button', name='Add to Favorites').click()
                assert_status(expected, before)

            long_name = f'{"x" * 180}.m3u8'
            error = f'Could not save the playlist. The export service reported {"x" * 300}.'
            for source, name in [('favorites', 'Favorites.m3u8'), ('playlists', 'Music.m3u8')]:
                page.evaluate('source => selectSource(source)', source)
                for width, height in [(1920, 1080), (1440, 900), (1280, 860), (980, 660), (640, 480), (420, 640)]:
                    with self.subTest(source=source, width=width):
                        page.set_viewport_size({'width': width, 'height': height})
                        controls.locator('.playlist-message').evaluate_all("nodes => nodes.forEach(n => n.textContent = '')")
                        button.scroll_into_view_if_needed()
                        before = geometry()
                        self.assertTrue(before)
                        select_box, button_box = format_select.bounding_box(), button.bounding_box()
                        self.assertAlmostEqual(select_box['y'] + select_box['height'] / 2,
                                               button_box['y'] + button_box['height'] / 2, delta=1)
                        self.assertEqual(message.inner_text(), '')
                        self.assertLessEqual(message.bounding_box()['height'], 18, 'empty status reserves one line')
                        export({'ok': True, 'data': {'name': name, 'skipped': 0}},
                               f'Saved {name} in Downloads.', before)
                        export({'ok': True, 'data': {'name': name, 'skipped': 1}},
                               f'Saved {name} in Downloads.'
                               ' 1 item was left out because it had no playable stream address.', before)
                        export({'ok': True, 'data': {'name': long_name, 'skipped': 27}},
                               f'Saved {long_name} in Downloads.'
                               ' 27 items were left out because they had no playable stream address.', before)
                        export({'ok': False, 'error': {'code': 'EXPORT_FAILED', 'message': error}}, error, before, 500)
                        if source == 'playlists':
                            for status in ('Importing playlist...', page.evaluate('window.importResult'),
                                           'Playlist import failed.'):
                                message.evaluate('(node, status) => node.textContent = status', status)
                                assert_status(status, before)
                        else:
                            page.evaluate('setBookmarksOnly(true)')
                            button.scroll_into_view_if_needed()
                            bookmark_controls = geometry()
                            button.click()
                            assert_status('Web bookmarks can only be exported as JSON. Choose JSON to export them.',
                                          bookmark_controls)
                            page.evaluate('setBookmarksOnly(false)')
                        message.evaluate("node => node.textContent = ''")
                        self.assertEqual(geometry(), before)

            page.evaluate("""async () => {
                const { getState } = await import('/lib/state.js');
                getState().favorites.push({id: 'pack:one', source: 'playlist', type: 'tv',
                    title: 'ONE Championship TV', stream_url: '', needsUrl: true});
                selectSource('favorites');
            }""")
            card = page.locator('.card.is-needs-url')
            opener = card.get_by_role('button', name='Open ONE Championship TV from My Playlists, needs URL')
            url = page.get_by_role('textbox', name='Stream URL', exact=True)
            detail = page.get_by_role('complementary', name='ONE Championship TV')
            for theme in ('dark', 'light'):
                page.evaluate('theme => document.documentElement.dataset.theme = theme', theme)
                ratios = card.evaluate("""card => {
                    const badge = getComputedStyle(card.querySelector('.card-needs-url'));
                    const border = getComputedStyle(card).borderTopColor;
                    const canvas = document.createElement('canvas').getContext('2d');
                    const light = color => {
                        canvas.fillStyle = color;
                        canvas.fillRect(0, 0, 1, 1);
                        return Array.from(canvas.getImageData(0, 0, 1, 1).data).slice(0, 3)
                            .map(x => x / 255).map(x => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
                            .reduce((sum, x, i) => sum + x * [0.2126, 0.7152, 0.0722][i], 0);
                    };
                    const contrast = (a, b) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
                    return [contrast(badge.color, badge.backgroundColor), contrast(border, getComputedStyle(card).backgroundColor)];
                }""")
                self.assertGreaterEqual(ratios[0], 4.5, theme)
                self.assertGreaterEqual(ratios[1], 3, theme)
            for action, activate in [('Enter', lambda: opener.press('Enter')), ('Space', lambda: opener.press('Space')),
                                     ('double click', opener.dblclick)]:
                activate()
                self.assertEqual(detail.get_by_role('button', name='Play', exact=True).count(), 0)
                self.assertTrue(url.evaluate('el => el === document.activeElement'),
                                (action, page.evaluate('document.activeElement.outerHTML.slice(0, 180)')))
                page.keyboard.press('Escape')
                detail.wait_for(state='detached')
                self.assertTrue(opener.evaluate('el => el === document.activeElement'))
            page.set_viewport_size({'width': 1280, 'height': 860})
            opener.dblclick()
            self.assertTrue(url.evaluate('el => el === document.activeElement'))
            url.fill('https://example.org/one.m3u8')
            url.press('Enter')
            play = detail.get_by_role('button', name='Play', exact=True)
            self.assertTrue(play.evaluate('el => el === document.activeElement'))
