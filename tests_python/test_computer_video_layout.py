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
class ComputerVideoLayoutTest(unittest.TestCase):
    @staticmethod
    def serve(route):
        path = urlsplit(route.request.url).path.lstrip('/')
        if path in ('', 'index.html'):
            html = (SRC / 'index.html').read_text(encoding='ascii')
            route.fulfill(content_type='text/html', body=html.replace('<script type="module" src="./main.js"></script>', ''))
            return
        if path == 'test-fixtures/fake-computer-stars.js':
            fixture = SRC.parent / 'tests/helpers/fake-computer-stars.js'
            route.fulfill(path=fixture, content_type='text/javascript')
            return
        asset = (SRC / path).resolve()
        if SRC in asset.parents and 'vendor' not in asset.parts and asset.suffix in ('.js', '.css') and asset.is_file():
            mime = 'text/javascript' if asset.suffix == '.js' else 'text/css'
            route.fulfill(path=asset, content_type=mime)
        else:
            route.abort()

    def test_eq_header_and_undo_above_modal_layers(self):
        with sync_playwright() as driver:
            browser = driver.chromium.launch(executable_path=str(EDGE), headless=True)
            page = browser.new_page(viewport={'width': 1200, 'height': 800})
            page.route('**/*', self.serve)
            page.goto('http://computer-video.test/')
            page.evaluate("""async () => {
                const state = await import('/lib/state.js');
                const eq = await import('/lib/eq-store.js');
                const { openEqOverlay, initEqOverlay } = await import('/lib/eq-overlay.js');
                const { initFavoriteUndoToast } = await import('/lib/favorite-undo.js');
                const station = {id: 'radio:test', type: 'radio', title: 'Station'};
                const other = {id: 'radio:undo', type: 'radio', title: 'Undo station'};
                state.setCurrentItem(station);
                state.addFavorite(station);
                state.addFavorite(other);
                eq.saveEqState(eq.setStationEqPreset(eq.freshEqState(), [station.id], 'rock'));
                document.querySelector('#player-bar').hidden = false;
                initEqOverlay();
                initFavoriteUndoToast();
                openEqOverlay();
                window.removeOther = () => state.removeFavorite(other.id);
                window.otherRestored = () => state.isFavorite(other.id);
            }""")
            overlay = page.locator('.eq-modal')
            undo = page.locator('.favorite-undo-btn')
            page.evaluate('removeOther()')
            undo.click()
            self.assertTrue(page.evaluate('otherRestored()'))
            self.assertTrue(overlay.is_visible())

            page.evaluate("""() => {
                document.body.insertAdjacentHTML('beforeend',
                    '<dialog id="last-opened">Top</dialog><dialog id="first-opened">Bottom</dialog>');
                removeOther();
                document.querySelector('#first-opened').showModal();
                document.querySelector('#last-opened').showModal();
            }""")
            page.locator('#last-opened .favorite-undo-btn').click()
            self.assertTrue(page.evaluate('otherRestored()'))
            self.assertTrue(page.locator('#last-opened').is_visible())
            page.evaluate("document.querySelectorAll('dialog').forEach(dialog => dialog.close())")
            self.assertTrue(overlay.is_visible())

            for theme in ('dark', 'light'):
                page.evaluate('theme => document.documentElement.dataset.theme = theme', theme)
                for width in (1200, 800, 480, 320):
                    with self.subTest(theme=theme, width=width):
                        page.set_viewport_size({'width': width, 'height': 800})
                        self.assertTrue(overlay.locator('.eq-deck').evaluate("""deck =>
                            [...deck.querySelectorAll('.eq-toolbar, .eq-preset-row')]
                                .every(row => row.scrollWidth <= row.clientWidth + 1)"""))
                        self.assertTrue(overlay.get_by_role('button', name='This station', exact=True).is_visible())
                page.set_viewport_size({'width': 1200, 'height': 800})
                self.assertTrue(overlay.locator('[data-eq-preset]').evaluate("""select =>
                    select.selectedOptions[0].textContent === 'Rock'
                    && ![...select.options].some(option => option.textContent === 'Manual curve')"""))
            browser.close()

    def test_picture_clear_toast_and_folder_controls(self):
        with sync_playwright() as driver:
            browser = driver.chromium.launch(executable_path=str(EDGE), headless=True)
            page = browser.new_page(viewport={'width': 1200, 'height': 800})
            page.set_default_timeout(8000)
            page.route('**/*', self.serve)
            page.goto('http://computer-video.test/')
            page.evaluate("""async () => {
                const {bindPicturePanel} = await import('/lib/picture-panel.js');
                const {readMpvStageBounds} = await import('/lib/player.js');
                const {mountFolderBrowser} = await import('/modes/computer-browse.js');
                const {folderTree} = await import('/lib/computer-catalog.js');
                const {mountComputerTable, AUDIO_COLUMNS} = await import('/modes/computer-table.js');
                const {assignComputerPins} = await import('/lib/eq-computer-pins.js');
                const {loadComputerEqPins} = await import('/lib/eq-store.js');
                const {fakeComputerStars} = await import('/test-fixtures/fake-computer-stars.js');
                const state = await import('/lib/state.js');
                const browserFetch = window.fetch;
                const server = fakeComputerStars();
                window.fetch = (url, options) => url === '/api/v1/computer/stars' || url === '/api/v1/session'
                    ? server.fetch(url, options) : browserFetch(url, options);
                if (!await state.loadComputerStars()) throw Error('Could not initialize Computer stars');
                const get = id => document.getElementById(id);
                get('app').classList.add('has-player', 'has-video', 'is-mpv', 'video-large');
                get('view-host').dataset.mode = 'computer';
                get('player-bar').hidden = false;
                const video = get('video-el');
                video.hidden = false;
                bindPicturePanel(video, get)({id:'computer:local', source:'computer', type:'video'});
                window.nativeVisible = () => readMpvStageBounds(get('video-dock'), video, 'computer').visible;
                const tree = folderTree([{id:'root', path:'D:/Music'}],
                    [{id:'song', folder:'root', rel:'Band/Song.flac', kind:'audio', title:'Song'}]);
                const host = document.createElement('section');
                host.className = 'computer-root';
                host.style.cssText = 'width:500px;height:500px';
                get('view-host').append(host);
                const folders = mountFolderBrowser(host, tree, null, {kind:'music', query:'', onRenameFolder(){},
                    currentId:()=>null, technical:()=>false, empty:()=>''});
                state.subscribe('favorites-change', folders.markFavorites);
                const pin = 'computer:folder:d:/music/band';
                window.pin = () => assignComputerPins([pin], 'jazz');
                window.preset = () => loadComputerEqPins()[pin];
                const tableHost = document.createElement('section');
                host.append(tableHost);
                const table = mountComputerTable(tableHost, {
                    columns:AUDIO_COLUMNS, onSort(){ window.sortClicks++; },
                    currentId:()=>null, technical:()=>false,
                });
                window.sortClicks = 0;
                window.showTracks = track => table.update([{id:'song', title:'Song', track}], {column:0});
                window.contrast = (node, background = node) => {
                    const context = document.createElement('canvas').getContext('2d', {willReadFrequently:true});
                    function luminance(color) {
                        context.clearRect(0, 0, 1, 1);
                        context.fillStyle = color;
                        context.fillRect(0, 0, 1, 1);
                        const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
                        if (a !== 255) throw Error('Transparent contrast sample: ' + color);
                        const linear = channel => channel <= 10.31475 ? channel / 3294.6
                            : ((channel / 255 + 0.055) / 1.055) ** 2.4;
                        return .2126 * linear(r) + .7152 * linear(g) + .0722 * linear(b);
                    }
                    const fg = luminance(getComputedStyle(node).color);
                    const bg = luminance(getComputedStyle(background).backgroundColor);
                    return (Math.max(fg, bg) + .05) / (Math.min(fg, bg) + .05);
                };
            }""")
            panel = page.locator('#picture-panel')
            card = page.locator('.computer-folder-card').first
            toast = page.locator('#eq-pin-status')
            track = page.get_by_role('button', name='Track number')
            for theme, forced in (('dark', 'none'), ('light', 'none'), ('light', 'active')):
                with self.subTest(theme=theme, forced=forced):
                    page.emulate_media(forced_colors=forced, reduced_motion='reduce')
                    page.evaluate('theme => document.documentElement.dataset.theme = theme', theme)
                    for width in (1200, 760, 340, 1200):
                        page.set_viewport_size({'width': width, 'height': 800})
                        panel.evaluate("node => { if (!node.matches(':popover-open')) node.showPopover(); }")
                        if width > 340:
                            page.wait_for_function('nativeVisible()')
                            self.assertTrue(panel.evaluate("""node => {
                                const panel = node.getBoundingClientRect();
                                const dock = document.querySelector('#video-dock').getBoundingClientRect();
                                return panel.right <= dock.left || dock.right <= panel.left
                                    || panel.bottom <= dock.top || dock.bottom <= panel.top;
                            }"""))
                        else:
                            page.wait_for_function('!nativeVisible()')
                            self.assertTrue(panel.is_visible())
                        self.assertTrue(page.locator('#picture-quality-row').is_hidden())
                    page.wait_for_function("document.activeElement === document.querySelector('#picture-panel')")
                    panel.evaluate('node => node.hidePopover()')
                    page.evaluate('pin()')
                    card.hover()
                    controls = [card.locator(selector) for selector in
                                ('.computer-eq-card', '.computer-star', '.computer-folder-rename')]
                    boxes = [control.bounding_box() for control in controls]
                    for left, right in zip(boxes, boxes[1:]):
                        self.assertLess(left['x'] + left['width'], right['x'])
                    for control in controls:
                        self.assertGreaterEqual(control.evaluate('node => contrast(node)'), 4.5)
                    controls[1].click()
                    self.assertEqual(controls[1].get_attribute('aria-pressed'), 'true')
                    self.assertGreaterEqual(controls[1].evaluate('node => contrast(node)'), 4.5)
                    controls[1].click()
                    self.assertEqual(controls[1].get_attribute('aria-pressed'), 'false')
                    controls[0].click(button='right')
                    self.assertGreaterEqual(toast.evaluate('node => contrast(node)'), 4.5)
                    self.assertGreaterEqual(toast.get_by_role('button', name='Undo').evaluate('node => contrast(node)'), 4.5)
                    toast.evaluate("""node => {
                        const r = node.getBoundingClientRect();
                        const target = document.body.appendChild(document.createElement('button'));
                        target.id = 'behind-toast';
                        target.style.cssText = 'position:fixed;z-index:10000;left:' + r.left
                            + 'px;top:' + r.top + 'px;width:' + r.width + 'px;height:' + r.height + 'px';
                        window.clickThrough = 0;
                        target.onclick = () => window.clickThrough++;
                    }""")
                    toast.click(position={'x': 24, 'y': 16})
                    self.assertEqual(page.evaluate('clickThrough'), 0)
                    self.assertIsNone(page.evaluate('preset()'))
                    page.locator('#behind-toast').evaluate('node => node.remove()')
                    page.evaluate("document.body.appendChild(document.createElement('dialog')).showModal()")
                    page.locator('dialog:modal #eq-pin-status button').click()
                    self.assertEqual(page.evaluate('preset()'), 'jazz')
                    page.locator('dialog:modal').evaluate('node => node.remove()')
                    page.evaluate('showTracks(0)')
                    self.assertTrue(track.is_disabled())
                    self.assertIsNone(track.locator('..').get_attribute('aria-sort'))
                    self.assertEqual(track.evaluate('node => getComputedStyle(node).cursor'), 'default')
                    before = page.evaluate('sortClicks')
                    track.evaluate('node => node.click()')
                    self.assertEqual(page.evaluate('sortClicks'), before)
                    page.evaluate('showTracks(1)')
                    self.assertTrue(track.is_enabled())
                    track.click()
                    self.assertEqual(page.evaluate('sortClicks'), before + 1)
            browser.close()

    def test_native_dock_and_resume_controls(self):
        def serve(route):
            path = urlsplit(route.request.url).path.lstrip('/')
            if path == 'api/v1/session':
                route.fulfill(json={'ok': True, 'data': {'token': 'browser-test'}})
                return
            if path == 'api/v1/profile/preferences':
                route.fulfill(json={'ok': True, 'data': {'values': {}}})
                return
            if not path:
                route.fulfill(content_type='text/html', body="""
                    <!doctype html><link rel="stylesheet" href="/styles/base.css">
                    <link rel="stylesheet" href="/styles/computer.css">
                    <link rel="stylesheet" href="/styles/library.css">
                    <link rel="stylesheet" href="/styles/tuner.css">
                    <link rel="stylesheet" href="/styles/wide-waveform.css">
                    <link rel="stylesheet" href="/styles/eq.css">
                    <div id="app" class="has-video is-mpv has-player"
                      style="--player-h:80px;--video-gap:10px;--video-w:320px;--computer-rail-w:300px;
                      --tuner-picture-height:130px;--tuner-picture-width:240px;--tuner-picture-left:80px;
                      --tuner-picture-bottom:16px">
                      <button id="app-fullscreen-btn">App fullscreen</button>
                      <main id="view-host" class="view-host" style="height:calc(100vh - 120px)"></main>
                      <div class="video-dock" id="video-dock"><video id="video-el"></video>
                        <button class="video-size-btn"></button><button class="video-fullscreen-btn"></button>
                        <button class="video-dock-pos-btn"></button>
                        <button class="video-commercial-btn" hidden></button>
                        <div class="video-veil" data-veil="switching"></div>
                      </div>
                    </div>
                """)
                return
            asset = (SRC / path).resolve()
            if SRC in asset.parents and 'vendor' not in asset.parts and asset.suffix in ('.js', '.css') and asset.is_file():
                mime = 'text/javascript' if asset.suffix == '.js' else 'text/css'
                route.fulfill(path=asset, content_type=mime)
            else:
                route.abort()

        with sync_playwright() as driver:
            browser = driver.chromium.launch(executable_path=str(EDGE), headless=True)
            page = browser.new_page(viewport={"width": 1200, "height": 800}, device_scale_factor=1.25)
            page.set_default_timeout(8000)
            page.route('**/*', serve)
            page.goto('http://computer-video.test/')
            page.evaluate("""async () => {
                const { readMpvStageBounds } = await import('/lib/player.js');
                const dock = document.querySelector('#video-dock');
                const video = document.querySelector('video');
                const host = document.querySelector('#view-host');
                const { bindDockFullscreen } = await import('/lib/video-veil.js');
                const { bindVideoPosition } = await import('/lib/video-position.js');
                bindDockFullscreen({dock, video, button: dock.querySelector('.video-fullscreen-btn'),
                    appButton: document.querySelector('#app-fullscreen-btn')});
                bindVideoPosition(dock, dock.querySelector('.video-dock-pos-btn'), () => {});
                window.measure = mode => {
                    host.dataset.mode = mode;
                    const bounds = readMpvStageBounds(dock, video, mode);
                    const rect = dock.getBoundingClientRect();
                    const buttons = [...dock.querySelectorAll('button')].filter(b => b.offsetWidth);
                    return {...bounds, outerHeight: rect.height, outerTop: rect.top,
                        outerWidth: rect.width, outerRight: rect.right, border: getComputedStyle(video).borderTopWidth,
                        inset: parseFloat(getComputedStyle(dock).borderLeftWidth),
                        radius: getComputedStyle(dock).borderTopLeftRadius,
                        veil: getComputedStyle(dock.querySelector('.video-veil')).borderTopLeftRadius,
                        shadow: getComputedStyle(dock).boxShadow,
                        background: getComputedStyle(dock).backgroundColor,
                        buttons: buttons.map(b => {
                            const r = b.getBoundingClientRect();
                            return [r.left, r.top, r.width, r.height];
                        }), radii: buttons.map(b => getComputedStyle(b).borderRadius)};
                };
            }""")
            for mode in ['library', 'now-playing', 'computer', 'tuner']:
                box = page.evaluate('measure', mode)
                self.assertTrue(box['visible'], box)
                self.assertEqual(box['dpr'], 1.25)
                self.assertGreater(box['inset'], 0)
                self.assertEqual(box['radius'], '12px')
                self.assertEqual(box['veil'], '0px')  # The dock clips the veil at its inner border.
                self.assertEqual(box['shadow'], 'none')
                self.assertAlmostEqual(box['corner_radius'], 12 - box['inset'], delta=0.04)
                self.assertAlmostEqual(box['top'], box['outerTop'] + box['inset'], delta=0.04)
                self.assertAlmostEqual(box['height'], box['outerHeight'] - 2 * box['inset'], delta=0.04)
                self.assertAlmostEqual(box['width'], box['outerWidth'] - 2 * box['inset'], delta=0.04)
                self.assertAlmostEqual(box['width'], box['height'] * 16 / 9, delta=0.04)
                self.assertEqual(box['background'], 'rgba(0, 0, 0, 0)')
                self.assertEqual(box['border'], '0px')
                count = 2 if mode == 'tuner' else 3
                self.assertAlmostEqual(box['controls_w'], 32 * count, delta=0.04)
                self.assertAlmostEqual(box['controls_h'], 32, delta=0.04)
                self.assertEqual(box['radii'], ['0px'] * count)
                for i, (left, top, width, height) in enumerate(box['buttons'], 1):
                    self.assertAlmostEqual(left, box['left'] + box['width'] - 32 * i, delta=0.04)
                    self.assertEqual([top, width, height], [box['top'], 32, 32])
                self.assertLessEqual(box['outerHeight'], 130 if mode == 'tuner' else 182)
            self.assertAlmostEqual(box['left'] + box['width'] / 2, 200, delta=1)
            size = page.locator('.video-size-btn')
            fullscreen_button = page.locator('.video-fullscreen-btn')
            commercial = page.locator('.video-commercial-btn')
            self.assertRegex(size.evaluate('el => getComputedStyle(el).backgroundColor'), r'^rgb\(')
            size.focus()
            self.assertEqual(size.evaluate('el => getComputedStyle(el).outlineOffset'), '-3px')
            background = fullscreen_button.evaluate('el => getComputedStyle(el).backgroundColor')
            fullscreen_button.hover()
            self.assertNotEqual(fullscreen_button.evaluate('el => getComputedStyle(el).backgroundColor'), background)
            commercial.evaluate('el => el.hidden = false')
            box = page.evaluate('measure', 'library')
            self.assertEqual(box['controls_w'], 128)
            position = page.locator('.video-dock-pos-btn')
            self.assertEqual(box['buttons'][2], [box['left'] + box['width'] - 128, box['top'], 32, 32])
            self.assertEqual(box['buttons'][-1], [box['left'] + box['width'] - 96, box['top'], 32, 32])
            for button in (size, fullscreen_button, position):
                button.evaluate('el => el.hidden = true')
            self.assertEqual(page.evaluate('measure', 'library')['controls_w'], 32)
            commercial.evaluate('el => el.hidden = true')
            box = page.evaluate('measure', 'library')
            self.assertTrue(box['visible'], box)
            self.assertNotIn('controls_w', box)
            for button in (size, fullscreen_button, position):
                button.evaluate('el => el.hidden = false')
            app = page.locator('#app')
            for ratio in (4 / 3, 2.39, 1.85, 9 / 16):
                app.evaluate("(el, r) => el.style.setProperty('--picture-ratio', r)", ratio)
                for mode in ('tuner', 'library', 'now-playing'):
                    box = page.evaluate('measure', mode)
                    self.assertTrue(box['visible'], box)
                    self.assertAlmostEqual(box['width'], box['height'] * ratio, delta=0.06)
                    self.assertAlmostEqual(box['controls_w'], 64 if mode == 'tuner' else 96, delta=0.04)
                    if mode == 'tuner':
                        self.assertLessEqual(box['outerHeight'], 130.04)
                        self.assertLessEqual(box['outerWidth'], 240.04)
                        self.assertAlmostEqual(box['top'] + box['height'] / 2, 800 - 120 - 16 - 65, delta=1)
                        self.assertAlmostEqual(box['left'] + box['width'] / 2, 200, delta=1)
            app.evaluate("el => el.style.removeProperty('--picture-ratio')")
            page.evaluate("""document.querySelector('main').innerHTML =
                '<div role="menu" style="display:none">Menu</div><dialog>Dialog</dialog>'""")
            self.assertTrue(page.evaluate('measure', 'library')['visible'])
            page.locator('dialog').evaluate('el => el.showModal()')
            self.assertFalse(page.evaluate('measure', 'library')['visible'])
            page.locator('dialog').evaluate('el => el.close()')
            self.assertTrue(page.evaluate('measure', 'library')['visible'])
            page.evaluate("""document.querySelector('main').innerHTML = '<div class="tuner-picture-placeholder"></div>'""")
            self.assertFalse(page.evaluate('measure', 'tuner')['visible'])
            page.evaluate("""document.querySelector('main').innerHTML = '<div class="computer-results-layout has-docked-rail"></div>'""")
            self.assertAlmostEqual(page.evaluate('measure', 'computer')['width'], 296, delta=0.04)
            for native in (True, False):
                app.evaluate("(el, native) => el.classList.toggle('is-mpv', native)", native)
                page.mouse.move(0, 0)
                page.wait_for_function("""() =>
                    getComputedStyle(document.querySelector('.video-dock-pos-btn')).opacity === '1'""")
                for placement, expected_width in (('bottom-center', 320), ('bottom-left', 320), ('bottom-right', 300)):
                    position.click()
                    box = page.evaluate('measure', 'computer')
                    self.assertEqual(page.locator('#video-dock').get_attribute('data-dock-position'), placement)
                    self.assertAlmostEqual(box['outerWidth'], expected_width, delta=0.04)
                    self.assertTrue(position.is_visible())
                    if native:
                        self.assertTrue(box['visible'], box)
                        self.assertEqual(box['controls_w'], 96)
            app.evaluate("el => el.classList.add('is-mpv')")
            app.evaluate("el => el.style.setProperty('--picture-ratio', '0.4')")
            portrait = page.evaluate('measure', 'computer')
            self.assertTrue(portrait['visible'], portrait)
            self.assertLessEqual(portrait['outerWidth'], 300)
            self.assertAlmostEqual(portrait['width'], portrait['height'] * 0.4, delta=0.04)
            self.assertAlmostEqual(portrait['left'] + portrait['width'], portrait['outerRight'] - portrait['inset'], delta=0.04)
            app.evaluate("el => el.style.removeProperty('--picture-ratio')")
            app.evaluate("el => el.style.setProperty('--computer-rail-w', '260.5px')")
            self.assertAlmostEqual(page.evaluate('measure', 'computer')['width'], 256.5, delta=0.04)
            dock = page.locator('#video-dock')
            app.evaluate("el => Object.assign(el.style, {position:'relative', overflow:'hidden', height:'700px'})")
            dock.evaluate("el => el.style.bottom = '-10px'")
            self.assertFalse(page.evaluate('measure', 'computer')['visible'])
            app.evaluate("el => Object.assign(el.style, {position:'', overflow:'', height:''})")
            dock.evaluate("el => el.style.bottom = '-1px'")
            self.assertFalse(page.evaluate('measure', 'library')['visible'])
            self.assertEqual(dock.evaluate("el => getComputedStyle(el).opacity"), "0")
            dock.evaluate("el => el.style.bottom = ''")
            self.assertTrue(page.evaluate('measure', 'library')['visible'])
            self.assertEqual(dock.evaluate("el => getComputedStyle(el).opacity"), "1")
            page.evaluate("""document.querySelector('main').innerHTML =
                '<div class="library-root has-detail"><aside class="library-sidebar"></aside>' +
                '<div class="library-main"></div><aside class="detail-panel">' +
                ['Station name', 'Stream URL', 'Find in your playlists'].map(label =>
                    `<input aria-label="${label}">`).join('') + '</aside></div>'""")
            editor = page.locator('.detail-panel')

            def edit_station():
                for label in ('Station name', 'Stream URL', 'Find in your playlists'):
                    control = editor.get_by_role('textbox', name=label)
                    control.click()
                    control.fill(label)
                    self.assertEqual(control.input_value(), label)

            sidebar = page.locator('.library-sidebar')
            page.evaluate("""async () => {
                const canvas = document.createElement('canvas');
                canvas.width = 160;
                canvas.height = 90;
                const ctx = canvas.getContext('2d');
                const video = document.querySelector('video');
                video.muted = true;
                video.srcObject = canvas.captureStream(30);
                ctx.fillStyle = '#00ff00';
                const drawing = setInterval(() => ctx.fillRect(0, 0, 160, 90), 32);
                try {
                    await Promise.race([video.play(), new Promise((_, reject) =>
                        setTimeout(() => reject(new Error('HTML video did not start')), 4000))]);
                } finally {
                    clearInterval(drawing);
                }
                document.querySelector('.video-veil').removeAttribute('data-veil');
                const rows = Array.from({length: 40}, (_, i) =>
                    `<li class="source-item" style="min-width:60px">Source ${i}</li>`).join('');
                document.querySelector('.library-sidebar').innerHTML = '<ul class="source-list">' + rows + '</ul>';
                const detail = document.querySelector('.detail-panel');
                const filler = document.createElement('div');
                filler.style.flex = '0 0 900px';
                detail.append(filler, document.createElement('button'));
                detail.lastElementChild.textContent = 'Last detail action';
            }""")
            scroll_end = """el => {
                el.scrollTop = el.scrollHeight;
                el.scrollLeft = el.scrollWidth;
                const last = el.lastElementChild.getBoundingClientRect();
                const x = last.left + last.width / 2;
                const y = last.top + last.height / 2;
                return el.lastElementChild.contains(document.elementFromPoint(x, y));
            }"""
            for width, height in ((1920, 1080), (1280, 860), (981, 660), (980, 660), (720, 600)):
                page.set_viewport_size({'width': width, 'height': height})
                for theme in ('dark', 'light'):
                    page.evaluate('theme => document.documentElement.dataset.theme = theme', theme)
                    for native in (False, True):
                        for large in (False, True):
                            with self.subTest(width=width, theme=theme, native=native, large=large):
                                app.evaluate("""(el, flags) => {
                                    el.style.removeProperty('--video-w');
                                    el.classList.toggle('is-mpv', flags[0]);
                                    el.classList.toggle('video-large', flags[1]);
                                }""", [native, large])
                                panel = page.locator('.library-root')
                                panel.evaluate("el => el.classList.remove('has-detail')")
                                editor.evaluate('el => el.hidden = true')
                                dock.evaluate("el => el.hidden = true")
                                baseline = sidebar.bounding_box()
                                dock.evaluate("el => el.hidden = false")
                                sizes = set()
                                for placement in ('bottom-left', 'bottom-center', 'bottom-right'):
                                    dock.evaluate('(el, pos) => el.dataset.dockPosition = pos', placement)
                                    box = page.evaluate('measure', 'library')
                                    app.evaluate("(el, h) => el.style.setProperty('--video-height', h + 'px')",
                                                 box['outerHeight'])
                                    sizes.add((box['outerWidth'], box['outerHeight']))
                                    self.assertEqual(sidebar.bounding_box(), baseline)
                                    self.assertEqual(box['shadow'], 'none')
                                    self.assertEqual(box['background'], 'rgba(0, 0, 0, 0)')
                                    self.assertEqual(dock.locator('video').evaluate(
                                        'el => getComputedStyle(el).backgroundColor'), 'rgba(0, 0, 0, 0)')
                                    self.assertEqual(dock.locator('.video-veil').evaluate(
                                        'el => getComputedStyle(el).visibility'), 'hidden')
                                    if native:
                                        self.assertTrue(box['visible'], box)
                                        self.assertEqual(box['controls_w'], 96)
                                        self.assertAlmostEqual(box['corner_radius'], 12 - box['inset'])
                                        self.assertAlmostEqual(box['width'], box['height'] * 16 / 9, delta=0.04)
                                    self.assertTrue(sidebar.locator('.source-list').evaluate(scroll_end))
                                    panel.evaluate("el => el.classList.add('has-detail')")
                                    editor.evaluate('el => el.hidden = false')
                                    detailed = page.evaluate('measure', 'library')
                                    self.assertEqual((detailed['outerWidth'], detailed['outerHeight']),
                                                     (box['outerWidth'], box['outerHeight']))
                                    self.assertEqual(sidebar.bounding_box(), baseline)
                                    for pane in (sidebar, editor):
                                        self.assertEqual(pane.evaluate('el => getComputedStyle(el).marginBottom'), '0px')
                                    if width > 980 and placement != 'bottom-right':
                                        self.assertLessEqual(detailed['outerRight'], editor.bounding_box()['x'])
                                        self.assertEqual(editor.evaluate('el => getComputedStyle(el).paddingBottom'), '18px')
                                    if width <= 980 and native:
                                        self.assertFalse(detailed['visible'])
                                    self.assertTrue(editor.evaluate(scroll_end))
                                    panel.evaluate("el => el.classList.remove('has-detail')")
                                    editor.evaluate('el => el.hidden = true')
                                self.assertEqual(len(sizes), 1)
            page.set_viewport_size({'width': 1200, 'height': 800})
            app.evaluate("el => el.classList.add('is-mpv')")
            page.locator('.library-root').evaluate("el => el.classList.add('has-detail')")
            editor.evaluate('el => { el.hidden = false; el.scrollTop = 0; el.lastElementChild.remove(); el.lastElementChild.remove(); }')
            app.evaluate("""el => {
                el.classList.remove('video-large');
                el.style.removeProperty('--video-height');
                el.querySelector('video').srcObject.getTracks().forEach(track => track.stop());
                el.querySelector('video').srcObject = null;
            }""")
            self.assertTrue(page.evaluate('measure', 'library')['visible'])
            position.click()
            centered = page.evaluate('measure', 'library')
            self.assertTrue(centered['visible'])
            self.assertEqual(centered['left'] + centered['width'] / 2, 600)
            self.assertLessEqual(centered['outerRight'], editor.bounding_box()['x'])
            self.assertEqual(editor.evaluate('el => getComputedStyle(el).marginBottom'), '0px')
            edit_station()
            position.hover()
            page.mouse.down()
            page.mouse.move(100, 650, steps=6)
            page.mouse.up()
            left = page.evaluate('measure', 'library')
            self.assertTrue(left['visible'])
            self.assertEqual(left['left'], 16 + left['inset'])
            self.assertLessEqual(left['top'] + left['height'], 710)
            self.assertEqual(left['width'], centered['width'])
            self.assertEqual(left['height'], centered['height'])
            edit_station()
            self.assertTrue(page.evaluate('measure', 'tuner')['visible'])
            self.assertFalse(position.is_visible())
            self.assertTrue(page.evaluate('measure', 'now-playing')['visible'])
            self.assertTrue(position.is_visible())
            self.assertEqual(page.evaluate('measure', 'library'), left)

            page.set_viewport_size({'width': 900, 'height': 800})
            narrow = page.evaluate('measure', 'library')
            self.assertFalse(narrow['visible'], narrow)
            self.assertEqual(editor.bounding_box()['width'], 900)
            edit_station()
            app.evaluate("el => el.style.removeProperty('--video-height')")
            page.set_viewport_size({'width': 1200, 'height': 800})

            app_fullscreen = page.locator('#app-fullscreen-btn')
            app_fullscreen.click()
            page.wait_for_function('document.fullscreenElement === document.documentElement')
            self.assertTrue(page.evaluate('measure', 'library')['visible'])
            edit_station()
            fullscreen_button.click()
            page.wait_for_function('document.fullscreenElement === document.querySelector("#video-dock")')
            fullscreen = page.evaluate('measure', 'library')
            self.assertTrue(fullscreen['visible'], fullscreen)
            self.assertEqual(fullscreen['top'], 0)
            self.assertEqual(fullscreen['inset'], 0)
            self.assertEqual(fullscreen['corner_radius'], 0)
            self.assertEqual(fullscreen['veil'], '0px')
            self.assertEqual(fullscreen['shadow'], 'none')
            self.assertEqual(fullscreen['height'], fullscreen['outerHeight'])
            self.assertEqual(fullscreen['width'], fullscreen['outerWidth'])
            self.assertEqual((fullscreen['controls_w'], fullscreen['controls_h']), (32, 32))
            self.assertEqual(fullscreen['buttons'], [[fullscreen['width'] - 32, 0, 32, 32]])
            commercial.evaluate('el => el.hidden = false')
            fullscreen = page.evaluate('measure', 'library')
            self.assertEqual((fullscreen['controls_w'], fullscreen['controls_h']), (32, 32))
            self.assertEqual(fullscreen['buttons'], [[fullscreen['width'] - 32, 0, 32, 32]])
            commercial.evaluate('el => el.hidden = true')
            fullscreen_button.click()
            page.wait_for_function('document.fullscreenElement === document.documentElement')
            page.keyboard.press('F11')
            page.wait_for_function('!document.fullscreenElement')
            self.assertEqual(page.evaluate('measure', 'library'), left)

            page.locator('#app').evaluate("el => el.classList.remove('is-mpv')")
            fullscreen_button.click()
            page.wait_for_function('document.fullscreenElement?.id === "video-dock"')
            self.assertTrue(page.locator('video').is_visible())
            self.assertEqual(fullscreen_button.get_attribute('aria-label'), 'Exit full screen')
            page.keyboard.press('Escape')
            page.wait_for_function('!document.fullscreenElement')
            page.locator('#app').evaluate("el => el.classList.add('is-mpv')")
            position.click()
            self.assertEqual(page.evaluate('measure', 'library')['outerRight'], 1184)
            page.evaluate("document.querySelector('main').replaceChildren()")
            before = page.evaluate('measure', 'now-playing')
            page.evaluate("document.querySelector('#app').dataset.wideWaveform = 'true'")
            self.assertEqual(page.evaluate('measure', 'now-playing')['top'], before['top'] - 57)
            for mode in ['browser', 'settings']:
                self.assertFalse(page.evaluate('measure', mode)['visible'])
                self.assertEqual(dock.evaluate('el => getComputedStyle(el).display'), 'none')

            before = page.evaluate('measure', 'library')
            page.evaluate("""() => {
                const modal = document.createElement('div');
                modal.className = 'modal-backdrop';
                modal.style.cssText = 'position:fixed;inset:0;z-index:90';
                document.body.append(modal);
            }""")
            blocked = page.evaluate('measure', 'library')
            self.assertFalse(blocked['visible'])
            self.assertEqual(blocked['outerHeight'], before['outerHeight'])
            self.assertEqual(blocked['outerWidth'], before['outerWidth'])
            self.assertEqual(dock.evaluate('el => getComputedStyle(el).opacity'), '0')
            self.assertEqual(dock.evaluate('el => getComputedStyle(el).pointerEvents'), 'none')
            self.assertEqual(fullscreen_button.evaluate('el => getComputedStyle(el).visibility'), 'hidden')
            self.assertEqual(dock.locator('.video-veil').evaluate('el => getComputedStyle(el).visibility'), 'hidden')
            page.locator('.modal-backdrop').evaluate('el => el.remove()')
            self.assertEqual(page.evaluate('measure', 'library'), before)

            page.evaluate("""async () => {
                const { initEqQuickMenu } = await import('/lib/eq-quick-menu.js');
                const anchor = document.createElement('div');
                anchor.id = 'player-eq';
                anchor.style.cssText = 'position:fixed; left:clamp(120px,25vw,250px); bottom:40px';
                const trigger = document.createElement('button');
                trigger.id = 'player-eq-quick';
                trigger.textContent = 'EQ';
                anchor.append(trigger);
                document.body.append(anchor);
                window.appliedEq = 0;
                window.eqMenu = initEqQuickMenu({button: trigger, applyEq: () => window.appliedEq++});
            }""")
            trigger = page.locator('#player-eq-quick')
            menu = page.locator('.eq-quick-menu')
            trigger.click()
            wide_left = menu.bounding_box()['x']
            self.assertTrue(page.evaluate('measure', 'library')['visible'])
            for width in (720, 1200, 720):
                page.set_viewport_size({'width': width, 'height': 800})
                self.assertTrue(page.evaluate('measure', 'library')['visible'])
                self.assertEqual(menu.bounding_box()['x'] == wide_left, width == 1200)
            menu.get_by_role('menuitemradio').first.click()
            self.assertEqual(page.evaluate('window.appliedEq'), 1)
            self.assertEqual(menu.count(), 0)
            self.assertTrue(page.evaluate('measure', 'library')['visible'])
            page.evaluate("window.eqMenu.destroy(); document.querySelector('#player-eq').remove()")
            page.set_viewport_size({'width': 1200, 'height': 800})

            page.evaluate("""async () => {
                const { mountComputerTable, VIDEO_COLUMNS } = await import('/modes/computer-table.js');
                const { rememberPartResume, partResumeGeneration } = await import('/lib/part-resume.js');
                const host = document.querySelector('main');
                host.style.cssText = 'display:block; width:360px; height:350px';
                window.picks = [];
                const list = mountComputerTable(host, {columns: VIDEO_COLUMNS, layout: 'videos',
                    label: 'Videos', technical: () => false, currentId: () => null, favoritable: false,
                    onPlay: (index, entry, options) => picks.push(options.startAt)});
                list.update([{id: 'movie', kind: 'video', duration: 9000, title: 'Long title '.repeat(30)}]);
                rememberPartResume('computer:movie', 'file', 3723, partResumeGeneration());
            }""")
            resume = page.get_by_role('button', name='Resume 1:02:03', exact=False)
            self.assertTrue(resume.is_visible())
            row = page.locator('tr:has(.computer-video-resume)')
            self.assertEqual(row.bounding_box()['height'], 36)
            for theme in ('dark', 'light', 'studio'):
                page.evaluate('theme => document.documentElement.dataset.theme = theme', theme)
                self.assertGreaterEqual(resume.evaluate("""el => {
                    const lum = color => color.match(/[0-9.]+/g).slice(0, 3).reduce((total, v, i) => {
                        const c = Number(v) / 255;
                        return total + [0.2126, 0.7152, 0.0722][i]
                            * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
                    }, 0);
                    const css = getComputedStyle(el);
                    const values = [lum(css.color), lum(css.backgroundColor)];
                    return (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05);
                }"""), 4.5)
            page.emulate_media(forced_colors='active')
            row.focus()
            page.keyboard.press('Tab')
            self.assertTrue(resume.evaluate("el => document.activeElement === el"))
            page.keyboard.press('Enter')
            page.keyboard.press('Space')
            self.assertTrue(resume.evaluate("""el => {
                const button = el.getBoundingClientRect();
                const cell = el.parentElement.getBoundingClientRect();
                return button.left >= cell.left && button.right <= cell.right && el.scrollWidth <= el.clientWidth;
            }"""))
            row.press('Enter')
            self.assertEqual(page.evaluate('picks'), [3720, 3720, 0])
            page.evaluate('measure', 'library')
            position.click()
            self.assertEqual(dock.get_attribute('data-dock-position'), 'bottom-center')
            page.reload()
            page.evaluate("""async () => {
                const { initState } = await import('/lib/state.js');
                const { bindVideoPosition } = await import('/lib/video-position.js');
                await initState();
                bindVideoPosition(document.querySelector('#video-dock'),
                    document.querySelector('.video-dock-pos-btn'), () => {});
            }""")
            self.assertEqual(dock.get_attribute('data-dock-position'), 'bottom-center')
            browser.close()
