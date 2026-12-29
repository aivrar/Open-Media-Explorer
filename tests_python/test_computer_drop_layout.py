"""Render opaque cover art and check the actual edge pixels in headless Edge."""
import io
import os
import re
import shutil
import unittest
from pathlib import Path
from urllib.parse import urlsplit

try:
    from PIL import Image
    from playwright.sync_api import Error as PlaywrightError, sync_playwright
except ImportError:
    sync_playwright = None

SRC = Path(__file__).resolve().parents[1] / 'src'
CSS_IMPORT_RE = re.compile(r"""^\s*@import\s+(?:url\()?\s*['"]([^'"]+)['"]\s*\)?\s*;\s*$""", re.MULTILINE)


def inline_css(path: Path, seen: set[Path] | None = None) -> str:
    resolved = path.resolve()
    visited = set() if seen is None else seen
    if resolved in visited:
        return ''
    visited.add(resolved)
    text = resolved.read_text(encoding='utf-8')
    return CSS_IMPORT_RE.sub(lambda m: inline_css(resolved.parent / m.group(1), visited), text)


def browser_path():
    for command in ('msedge', 'microsoft-edge', 'chrome', 'google-chrome', 'chromium'):
        if path := shutil.which(command):
            return path
    for key in ('PROGRAMFILES(X86)', 'PROGRAMFILES', 'LOCALAPPDATA'):
        if root := os.environ.get(key):
            for relative in ('Microsoft/Edge/Application/msedge.exe', 'Google/Chrome/Application/chrome.exe'):
                path = Path(root) / relative
                if path.is_file():
                    return str(path)
    for name in ('Microsoft Edge', 'Google Chrome'):
        path = Path('/Applications') / (name + '.app') / 'Contents' / 'MacOS' / name
        if path.is_file():
            return str(path)
    return None


BROWSER = browser_path()


@unittest.skipUnless(BROWSER and sync_playwright, 'requires Edge or Chrome, Playwright and Pillow')
class DropLayoutTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        try:
            driver = sync_playwright().start()
            cls.addClassCleanup(driver.stop)
            cls.browser = driver.chromium.launch(executable_path=BROWSER, headless=True, timeout=10000)
            cls.addClassCleanup(cls.browser.close)
        except PlaywrightError as error:
            raise unittest.SkipTest(str(error).splitlines()[0]) from error

    def new_page(self, **options):
        context = self.browser.new_context(**options)
        self.addCleanup(context.close)
        page = context.new_page()
        page.set_default_timeout(7000)
        return page

    def test_eq_borders_cover_artwork(self):
        page = self.new_page(viewport={'width': 1100, 'height': 800})
        page.set_content('<!doctype html><main></main>')
        for sheet in ('base', 'library', 'computer'):
            page.add_style_tag(content=inline_css(SRC / 'styles' / (sheet + '.css')))
        page.evaluate("""() => {
            document.documentElement.classList.add('is-eq-preset-dragging');
            const main = document.querySelector('main');
            main.style.cssText = 'display:grid;grid-template-columns:repeat(5,180px);gap:12px';
            for (const kind of ['Album','Audiobook','Author','Genre','Folder','Movie','Show','IPTV','Radio']) {
                const local = !['IPTV','Radio'].includes(kind);
                const wrapper = document.createElement('div');
                wrapper.className = (local ? 'computer-file-card' : 'card') + ' is-eq-drop-target';
                wrapper.dataset.kind = kind;
                const card = local ? document.createElement('button') : wrapper;
                if (local) {
                    card.className = 'card computer-album-card';
                    wrapper.append(card);
                }
                const cover = document.createElement('div');
                cover.className = 'card-thumb' + (local ? ' computer-cover' : '');
                if (['Movie','Show'].includes(kind)) cover.classList.add('computer-poster');
                const image = document.createElement('img');
                image.className = 'loaded';
                image.style.cssText = 'background:#f00;transform:translateZ(0)';
                image.src = "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>";
                cover.append(image);
                card.append(cover, document.createTextNode(kind));
                const border = document.createElement('span');
                border.className = 'eq-drop-border';
                wrapper.append(border);
                main.append(wrapper);
            }
            const table = document.createElement('table');
            table.className = 'computer-table';
            const row = table.createTBody().insertRow();
            row.dataset.eqDropZone = 'true';
            row.dataset.kind = 'Table row';
            row.className = 'is-eq-drop-target';
            row.insertCell().textContent = 'Title';
            row.insertCell().textContent = 'Album';
            main.append(table);
        }""")
        for theme, forced in (('dark', 'none'), ('light', 'none'), ('light', 'active')):
            page.emulate_media(forced_colors=forced)
            page.evaluate('t => document.documentElement.dataset.theme = t', theme)
            regions = page.locator('[data-kind]').evaluate_all("""nodes => nodes.map(node => {
                const box = node.getBoundingClientRect();
                const border = node.querySelector('.eq-drop-border');
                const color = (border ? getComputedStyle(border) : getComputedStyle(node, '::after')).borderTopColor;
                return [node.dataset.kind, box.left, box.top, box.width, box.height, color];
            })""")
            self.assertEqual(len(regions), 10)
            pixels = Image.open(io.BytesIO(page.screenshot())).convert('RGB')
            for kind, x, y, w, h, color in regions:
                expected = tuple(map(int, color[4:-1].split(',')))
                with self.subTest(theme=theme, forced=forced, kind=kind):
                    for dx in range(16, w - 16):
                        for dy in (2, h - 3):
                            self.assertEqual(pixels.getpixel((x + dx, y + dy)), expected)
                    for dy in range(16, h - 16):
                        for dx in (2, w - 3):
                            self.assertEqual(pixels.getpixel((x + dx, y + dy)), expected)


    def route_app(self, page, *, existing_profile=True):
        def serve(route):
            path = urlsplit(route.request.url).path.lstrip('/') or 'index.html'
            if path.startswith('api/'):
                data = {'token': 'test', 'values': {}, 'folders': [], 'items': [], 'playlists': [], 'jobs': []}
                route.fulfill(json={'ok': True, 'data': data})
                return
            asset = (SRC / path).resolve()
            if SRC in asset.parents and 'vendor' not in asset.parts and asset.suffix in ('.js', '.css', '.html') and asset.is_file():
                mime = {'.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html'}[asset.suffix]
                route.fulfill(path=asset, content_type=mime)
            else:
                route.abort()

        if existing_profile:
            page.add_init_script("if (!localStorage.getItem('worldmedia.settings.v1')) localStorage.setItem('worldmedia.settings.v1', '{}')")
        page.route('**/*', serve)
        page.goto('http://local-drop.test/', timeout=10000)
        page.wait_for_selector('.drop-hint', state='attached')

    def test_guided_tour_is_skippable_and_repeatable_in_chromium(self):
        page = self.new_page()
        page.emulate_media(reduced_motion='reduce', forced_colors='active')
        self.route_app(page, existing_profile=False)
        tour = page.get_by_role('dialog', name='Welcome to Open Media Explorer')
        tour.wait_for()
        self.assertTrue(tour.get_by_role('button', name='Next').evaluate('node => node === document.activeElement'))
        duration = page.locator('.tour-spot').evaluate("node => getComputedStyle(node).transitionDuration")
        self.assertLessEqual(float(duration.removesuffix('s')), 0.001)
        page.keyboard.press('Tab')
        self.assertTrue(tour.get_by_role('button', name='Skip tour').evaluate('node => node === document.activeElement'))
        page.keyboard.press('ArrowRight')
        page.get_by_role('heading', name='Top navigation tabs').wait_for()
        page.keyboard.press('ArrowLeft')
        tour.get_by_role('button', name='Skip tour').click()
        page.wait_for_function("JSON.parse(localStorage.getItem('worldmedia.settings.v1')).guidedTourSeen === true")
        page.reload()
        about = page.get_by_role('button', name='About', exact=True)
        about.click()
        replay = page.get_by_role('button', name='Replay guided tour')
        for _ in range(2):
            replay.click()
            tour.wait_for()
            page.keyboard.press('Escape')
            tour.wait_for(state='detached')
            self.assertTrue(replay.evaluate('node => node === document.activeElement'))
        page.get_by_role('button', name='Settings', exact=True).click()
        page.locator('[data-settings-modal]').get_by_role('tab', name='About', exact=True).click()
        page.get_by_role('button', name='Guided tour', exact=True).click()
        tour.wait_for()
        self.assertEqual(page.locator('[data-settings-modal]').count(), 0)
        page.keyboard.press('Escape')
        self.assertTrue(page.locator('#settings-btn').evaluate('node => node === document.activeElement'))

    def test_window_drop_opens_computer_and_plays_a_local_file(self):
        page = self.new_page()
        self.route_app(page)
        page.evaluate("""() => {
            const wav = new Uint8Array(160044);
            const header = new DataView(wav.buffer);
            wav.set(new TextEncoder().encode('RIFF    WAVEfmt '));
            header.setUint32(4, wav.length - 8, true);
            header.setUint32(16, 16, true);
            header.setUint16(20, 1, true);
            header.setUint16(22, 1, true);
            header.setUint32(24, 8000, true);
            header.setUint32(28, 16000, true);
            header.setUint16(32, 2, true);
            header.setUint16(34, 16, true);
            wav.set(new TextEncoder().encode('data'), 36);
            header.setUint32(40, wav.length - 44, true);
            const dataTransfer = new DataTransfer();
            dataTransfer.items.add(new File([wav], 'Test tone.wav', {type: 'audio/wav'}));
            document.body.dispatchEvent(new DragEvent('drop', {dataTransfer, bubbles: true, cancelable: true}));
        }""")
        view = page.locator('#view-host[data-mode="computer"] .computer-playlist-view')
        view.get_by_text('Test tone', exact=True).wait_for()
        self.assertTrue(page.get_by_text('+ Playlist', exact=True).is_visible())
        view.get_by_role('button', name='Play', exact=True).click()
        page.wait_for_function("""() => {
            const audio = document.querySelector('#audio-el');
            return audio.src.startsWith('blob:') && audio.duration === 10 && !audio.paused;
        }""")
        handle = view.get_by_role('separator', name='Resize Title')
        box = handle.bounding_box()
        x, y = box['x'] + 4, box['y'] + 10
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + 40, y, steps=4)
        page.mouse.up()
        self.assertAlmostEqual(handle.bounding_box()['x'], box['x'] + 40, delta=1)

        self.assertFalse(self.drop(page, '.computer-playlist-pill', 'Next.mp3', 'Notes.txt'))
        self.assertEqual(page.locator('.computer-playlist-pill').count(), 1)
        self.assertIn('Skipped 1 unsupported file.', page.locator('.computer-playlist-status').inner_text())
        self.assertFalse(self.drop(page, '.computer-playlist-view', 'Clip.mp4'))
        self.assertEqual(view.locator('tbody tr[tabindex]').count(), 3)
        view.get_by_role('button', name='Lock', exact=True).click()
        self.assertIn('session-only', view.inner_text())
        page.evaluate("window.testDropUrl = document.querySelector('#audio-el').src")
        page.once('dialog', lambda dialog: dialog.accept())
        view.get_by_role('button', name='Remove playlist').click()
        self.assertTrue(page.evaluate('async () => (await fetch(window.testDropUrl)).ok'))
        page.evaluate("() => import('/lib/player.js').then(player => player.stop())")
        self.assertTrue(page.evaluate('async () => !(await fetch(window.testDropUrl).catch(() => false))'))
        self.assertFalse(self.drop(page, '.computer-playlist-add', 'Another.wav'))
        self.assertEqual(page.locator('.computer-playlist-pill').count(), 1)
        self.assertTrue(view.get_by_text('Another', exact=True).is_visible())
        self.assertFalse(self.drop(page, '.computer-personal-strip > button', 'Unindexed.wav'))
        self.assertEqual(page.locator('.computer-playlist-pill').count(), 2)
        self.assertTrue(view.get_by_text('Unindexed', exact=True).is_visible())
        page.evaluate("""async () => {
            const canvas = document.createElement('canvas');
            canvas.width = 64;
            canvas.height = 48;
            const ctx = canvas.getContext('2d');
            const stream = canvas.captureStream(20);
            try {
                const recorder = new MediaRecorder(stream, {mimeType: 'video/webm;codecs=vp8'});
                const sample = new Promise(resolve => recorder.ondataavailable = event => resolve(event.data));
                recorder.start();
                for (let i = 0; i < 12; ++i) {
                    ctx.fillStyle = i % 2 ? 'blue' : 'red';
                    ctx.fillRect(0, 0, 64, 48);
                    await new Promise(resolve => setTimeout(resolve, 55));
                }
                recorder.stop();
                const transfer = new DataTransfer();
                transfer.items.add(new File([await sample], 'Recorded clip.webm', {type: 'video/webm'}));
                document.body.dispatchEvent(new DragEvent('drop', {
                    dataTransfer: transfer, bubbles: true, cancelable: true,
                }));
            } finally {
                stream.getTracks().forEach(track => track.stop());
            }
        }""")
        view.get_by_text('Recorded clip', exact=True).wait_for()
        view.get_by_role('button', name='Play', exact=True).click()
        page.wait_for_function("""() => {
            const video = document.querySelector('#video-el');
            return video?.src.startsWith('blob:') && video.videoWidth === 64 && video.readyState >= 2;
        }""")

    def drop(self, page, selector, *names):
        return page.evaluate("""([selector, names]) => {
            const dataTransfer = new DataTransfer();
            for (const name of names) dataTransfer.items.add(new File(['sample'], name));
            return document.querySelector(selector).dispatchEvent(new DragEvent('drop', {
                dataTransfer, bubbles: true, cancelable: true,
            }));
        }""", [selector, names])

    def test_personal_strip_contrast_and_reflow(self):
        page = self.new_page()
        self.route_app(page)
        page.locator('.mode-btn[data-mode="computer"]').click()
        strip = page.locator('.computer-personal-strip')
        strip.get_by_text('+ New playlist', exact=True).wait_for()
        page.locator('.computer-playlist-add').click()
        self.assertTrue(strip.get_by_text('+ Playlist', exact=True).is_visible())
        for width in (720, 1024, 1440):
            page.set_viewport_size({'width': width, 'height': 800})
            for theme, forced in (('dark', 'none'), ('light', 'none'), ('light', 'active')):
                page.emulate_media(forced_colors=forced)
                page.evaluate('theme => document.documentElement.dataset.theme = theme', theme)
                results = strip.evaluate("""strip => {
                    const ctx = document.createElement('canvas').getContext('2d', {willReadFrequently: true});
                    const luminance = color => {
                        ctx.clearRect(0, 0, 1, 1);
                        ctx.fillStyle = color;
                        ctx.fillRect(0, 0, 1, 1);
                        return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3).map(v => v / 255)
                            .map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
                            .reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
                    };
                    return [...strip.querySelectorAll('button, .computer-playlist-label')].map(node => {
                        const style = getComputedStyle(node);
                        let background = style.backgroundColor;
                        for (let parent = node.parentElement; background === 'rgba(0, 0, 0, 0)' && parent; parent = parent.parentElement) {
                            background = getComputedStyle(parent).backgroundColor;
                        }
                        const lightness = [luminance(style.color), luminance(background)].sort((a, b) => b - a);
                        const box = node.getBoundingClientRect();
                        return [node.textContent, (lightness[0] + .05) / (lightness[1] + .05),
                            box.left >= 0 && box.right <= innerWidth];
                    });
                }""")
                for label, contrast, in_view in results:
                    with self.subTest(width=width, theme=theme, forced=forced, label=label):
                        self.assertGreaterEqual(contrast, 4.5)
                        self.assertTrue(in_view)

    def test_folder_back_focus_and_eq_menu_in_chromium(self):
        page = self.new_page(viewport={'width': 1100, 'height': 800})
        self.route_app(page)
        page.evaluate(r"""async () => {
            const { renderComputer } = await import('/modes/computer.js');
            const host = document.getElementById('view-host');
            host.replaceChildren();
            host.dataset.mode = 'computer';
            const items = ['Band/Album/Track.flac', 'Band/Album/Disc/Bonus.flac'].map((rel, id) => ({
                id: String(id), kind: 'audio', folder: 'music', title: rel.split('/').pop(),
                rel, ext: 'flac', duration: 180, probed: true,
            }));
            const snapshot = {
                items, folders: [{ id: 'music', path: 'D:\\Music', available: true }],
                status: { scanning: false, phase: 'idle', ffprobe: true, revision: 1 }, loaded: true,
            };
            renderComputer(host, {
                library: {
                    getComputerLibrary: () => snapshot, subscribeComputerLibrary: () => () => {},
                    openComputerLibrary() {},
                },
                appState: () => ({ currentItem: null, settings: {} }), onState: () => () => {},
            });
        }""")
        page.get_by_role('button', name='Music 2', exact=True).click()
        page.get_by_label('Music view').select_option('folders')
        tile = page.locator('.computer-album-card').filter(has_text='Band')
        tile.click()
        panel = page.locator('.computer-music-panel')
        album = panel.get_by_role('button', name='Open Album', exact=True)
        disc = panel.get_by_role('button', name='Open Disc', exact=True)
        album_row = panel.get_by_role('row').filter(has_text='Album')
        disc_row = panel.get_by_role('row').filter(has_text='Disc')
        back_to_band = panel.get_by_role('button', name='Back to Band')
        back_to_album = panel.get_by_role('button', name='Back to Album')
        eq_menu = page.locator('.eq-quick-menu')

        album_row.hover()
        row_eq = album_row.get_by_role('button', name='Pin EQ to Album')
        row_eq.click()
        eq_menu.wait_for()
        self.assertEqual(panel.get_attribute('aria-label'), 'Songs in Band')
        album.evaluate('button => button.click()')
        self.assertEqual(eq_menu.count(), 0)
        hero_eq = panel.locator('.computer-album-hero').get_by_role('button', name='Pin EQ to Album')
        hero_eq.click()
        eq_menu.wait_for()
        back_to_band.evaluate('button => button.dispatchEvent(new MouseEvent("click", { detail: 1 }))')
        self.assertEqual(eq_menu.count(), 0)
        self.assertTrue(panel.evaluate('node => node === document.activeElement'))

        album.click()
        disc.click()
        back_to_album.click()
        self.assertTrue(back_to_band.evaluate('node => node === document.activeElement'))
        page.mouse.move(0, 0)
        self.assertFalse(disc_row.evaluate('node => node.matches(":focus-within")'))
        back_to_band.click()
        page.mouse.move(0, 0)
        self.assertTrue(panel.evaluate('node => node === document.activeElement'))
        self.assertFalse(album_row.evaluate('node => node.matches(":focus-within")'))
        page.wait_for_function('getComputedStyle(document.querySelector(".computer-eq-row")).opacity === "0"')
        album.click()
        panel.locator('.computer-folder-sort').dispatch_event('dblclick')
        self.assertEqual(panel.get_attribute('aria-label'), 'Songs in Album')
        panel.dispatch_event('dblclick', {'button': 0})
        self.assertTrue(panel.evaluate('node => node === document.activeElement'))
        self.assertFalse(album_row.evaluate('node => node.matches(":focus-within")'))

        cdp = page.context.new_cdp_session(page)
        for pointer in ('touch', 'pen'):
            with self.subTest(pointer=pointer):
                album.click()
                box = back_to_band.bounding_box()
                x, y = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
                if pointer == 'touch':
                    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]})
                    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
                else:
                    for event_type in ('mousePressed', 'mouseReleased'):
                        cdp.send('Input.dispatchMouseEvent', {
                            'type': event_type, 'pointerType': pointer, 'x': x, 'y': y,
                            'button': 'left', 'clickCount': 1,
                        })
                page.wait_for_function('document.activeElement.getAttribute("aria-label") === "Songs in Band"')

        album.click()
        disc.click()
        back_to_album.press('Enter')
        self.assertTrue(disc_row.evaluate('node => node === document.activeElement'))
        back_to_band.press('Space')
        self.assertTrue(album_row.evaluate('node => node === document.activeElement'))
        album.click()
        page.keyboard.press('Escape')
        self.assertTrue(tile.evaluate('node => node === document.activeElement'))

    def test_sort_resize_and_clipping_in_real_tables(self):
        page = self.new_page()
        self.route_app(page)
        page.evaluate("""async () => {
            const tables = await import('/modes/computer-table.js');
            const host = document.getElementById('view-host');
            host.replaceChildren();
            const panel = document.createElement('main');
            panel.className = 'computer-root computer-music-panel';
            host.append(panel);
            panel.style.width = '1050px';
            const layouts = {
                songs: tables.SONG_COLUMNS,
                tracks: tables.AUDIO_COLUMNS,
                'panel-songs': tables.AUDIO_COLUMNS,
                videos: tables.VIDEO_COLUMNS,
                episodes: tables.VIDEO_COLUMNS,
                chapters: [{name:'Chapter',key:e=>e.track}, ...tables.SONG_COLUMNS.slice(0, 2)],
                genres: [{name:'Genre',key:e=>e.title,wrap:true},{name:'Songs',key:e=>e.track}],
                playlist: tables.AUDIO_COLUMNS,
                favorites: tables.SONG_COLUMNS,
                folders: tables.AUDIO_COLUMNS.filter(c => ['Track','Title','Length','Format'].includes(c.name)),
            };
            window.mountTestTable = (layout, long) => {
                window.testTable?.destroy();
                panel.replaceChildren();
                const tree = layout === 'folders';
                const entry = {
                    id: 'sample', title: long ? 'The longest title '.repeat(35) : 'A short title',
                    kind: ['videos', 'episodes'].includes(layout) ? 'video' : 'audio',
                    artist: 'Artist', album: 'Album', year: 2026, track: 97, ext: 'mp3', duration: 1583,
                    height: 1080, size: 18392933,
                };
                window.testSorts = 0;
                window.testTable = tables.mountComputerTable(panel, {
                    columns: layouts[layout], label: layout, layout, tree, inlineHeader: tree,
                    structured: tree || layout === 'tracks', onSort: () => ++window.testSorts,
                    currentId: () => '', technical: () => false,
                });
                window.testTable.update(tree || layout === 'tracks' ? [{entry, depth: tree ? 3 : 0}] : [entry]);
            };
        }""")
        for layout in ('songs', 'tracks', 'panel-songs', 'videos', 'episodes',
                       'chapters', 'genres', 'playlist', 'favorites', 'folders'):
            with self.subTest(layout=layout):
                page.evaluate('layout => window.mountTestTable(layout, true)', layout)
                label = page.locator('tbody tr[tabindex] .computer-cell-wrap').first
                self.assertTrue(label.evaluate('node => node.scrollWidth > node.clientWidth'))
                self.assertTrue(page.locator('tbody tr[tabindex] td').evaluate_all("""cells => cells.every(cell => {
                    return getComputedStyle(cell).overflowX === 'hidden'
                        && cell.getBoundingClientRect().width > 0;
                })"""))
                page.evaluate('layout => window.mountTestTable(layout, false)', layout)
                self.assertTrue(label.evaluate('node => node.scrollWidth === node.clientWidth'))
        page.evaluate("window.mountTestTable('songs', false)")
        handle = page.get_by_role('separator', name='Resize Title')
        width = lambda: int(handle.get_attribute('aria-valuenow'))
        initial = width()
        handle.focus()
        handle.press('ArrowLeft')
        self.assertEqual(width(), initial - 10)
        handle.press('ArrowRight')
        self.assertEqual(width(), initial)
        box = handle.bounding_box()
        x, y = box['x'] + 4, box['y'] + 10
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + 50, y, steps=4)
        self.assertEqual(width(), initial + 50)
        page.evaluate("window.dispatchEvent(new Event('blur'))")
        page.mouse.move(x + 95, y, steps=3)
        page.mouse.up()
        self.assertEqual(width(), initial + 50)
        handle.dblclick()
        manual = width()
        self.assertLess(manual, initial)
        self.assertEqual(page.evaluate('window.testSorts'), 0)
        page.locator('.computer-music-panel').evaluate("panel => panel.style.width = '685px'")
        page.wait_for_function("""() => {
            const table = window.testTable.viewport.querySelector('table');
            return table.getBoundingClientRect().width < 1040;
        }""")
        self.assertEqual(width(), manual)
        page.get_by_role('button', name='Title', exact=True).click()
        self.assertEqual(page.evaluate('window.testSorts'), 1)
