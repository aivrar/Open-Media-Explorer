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
    def test_native_dock_and_resume_controls(self):
        def serve(route):
            path = urlsplit(route.request.url).path.lstrip('/')
            if not path:
                route.fulfill(content_type='text/html', body="""
                    <!doctype html><link rel="stylesheet" href="/styles/base.css">
                    <link rel="stylesheet" href="/styles/computer.css">
                    <link rel="stylesheet" href="/styles/tuner.css">
                    <link rel="stylesheet" href="/styles/wide-waveform.css">
                    <link rel="stylesheet" href="/styles/eq.css">
                    <div id="app" class="has-video is-mpv has-player"
                      style="--player-h:80px;--video-gap:10px;--video-w:320px;--computer-rail-w:300px;
                      --tuner-picture-height:130px;--tuner-picture-width:240px;--tuner-picture-left:80px;
                      --tuner-picture-bottom:16px">
                      <main id="view-host"></main>
                      <div class="video-dock" id="video-dock"><video id="video-el"></video>
                        <button class="video-size-btn"></button><button class="video-fullscreen-btn"></button>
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
            page.route('**/*', serve)
            page.goto('http://computer-video.test/')
            page.evaluate("""async () => {
                const { readMpvStageBounds } = await import('/lib/player.js');
                const dock = document.querySelector('#video-dock');
                const video = document.querySelector('video');
                const host = document.querySelector('#view-host');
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
                self.assertNotEqual(box['shadow'], 'none')
                self.assertAlmostEqual(box['corner_radius'], 12 - box['inset'], delta=0.04)
                self.assertAlmostEqual(box['top'], box['outerTop'] + box['inset'], delta=0.04)
                self.assertAlmostEqual(box['height'], box['outerHeight'] - 2 * box['inset'], delta=0.04)
                self.assertAlmostEqual(box['width'], box['outerWidth'] - 2 * box['inset'], delta=0.04)
                self.assertAlmostEqual(box['width'], box['height'] * 16 / 9, delta=0.04)
                self.assertEqual(box['background'], 'rgba(0, 0, 0, 0)')
                self.assertEqual(box['border'], '0px')
                self.assertAlmostEqual(box['controls_w'], 64, delta=0.04)
                self.assertAlmostEqual(box['controls_h'], 32, delta=0.04)
                self.assertEqual(box['radii'], ['0px', '0px'])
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
            self.assertEqual(box['controls_w'], 96)
            self.assertEqual(box['buttons'][-1], [box['left'] + box['width'] - 96, box['top'], 32, 32])
            for button in (size, fullscreen_button):
                button.evaluate('el => el.hidden = true')
            self.assertEqual(page.evaluate('measure', 'library')['controls_w'], 32)
            commercial.evaluate('el => el.hidden = true')
            box = page.evaluate('measure', 'library')
            self.assertTrue(box['visible'], box)
            self.assertNotIn('controls_w', box)
            for button in (size, fullscreen_button):
                button.evaluate('el => el.hidden = false')
            app = page.locator('#app')
            for ratio in (4 / 3, 2.39, 1.85, 9 / 16):
                app.evaluate("(el, r) => el.style.setProperty('--picture-ratio', r)", ratio)
                for mode in ('tuner', 'library', 'now-playing'):
                    box = page.evaluate('measure', mode)
                    self.assertTrue(box['visible'], box)
                    self.assertAlmostEqual(box['width'], box['height'] * ratio, delta=0.06)
                    self.assertAlmostEqual(box['controls_w'], 64, delta=0.04)
                    if mode == 'tuner':
                        self.assertLessEqual(box['outerHeight'], 130.04)
                        self.assertLessEqual(box['outerWidth'], 240.04)
                        self.assertAlmostEqual(box['top'] + box['height'] / 2, 800 - 80 - 16 - 65, delta=1)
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
            dock.evaluate("el => el.requestFullscreen()")
            fullscreen = page.evaluate('measure', 'library')
            self.assertTrue(fullscreen['visible'], fullscreen)
            self.assertEqual(fullscreen['top'], 0)
            self.assertEqual(fullscreen['inset'], 0)
            self.assertEqual(fullscreen['corner_radius'], 0)
            self.assertEqual(fullscreen['veil'], '0px')
            self.assertEqual(fullscreen['shadow'], 'none')
            self.assertEqual(fullscreen['height'], fullscreen['outerHeight'])
            self.assertEqual(fullscreen['width'], fullscreen['outerWidth'])
            self.assertNotIn('controls_w', fullscreen)
            self.assertEqual(fullscreen['buttons'], [])
            commercial.evaluate('el => el.hidden = false')
            fullscreen = page.evaluate('measure', 'library')
            self.assertNotIn('controls_w', fullscreen)
            self.assertEqual(fullscreen['buttons'], [])
            commercial.evaluate('el => el.hidden = true')
            page.evaluate("document.exitFullscreen()")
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
            for width, visible in ((720, False), (1200, True), (720, False)):
                page.set_viewport_size({'width': width, 'height': 800})
                page.wait_for_function("""() => {
                    const anchor = document.querySelector('#player-eq').getBoundingClientRect();
                    return document.querySelector('.eq-quick-menu').getBoundingClientRect().left === anchor.left;
                }""")
                self.assertEqual(page.evaluate('measure', 'library')['visible'], visible)
                self.assertEqual(menu.bounding_box()['x'] == wide_left, visible)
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
            browser.close()
