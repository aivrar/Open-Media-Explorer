"""Draw renderer-prepared shaders on Windows ANGLE. Used by the visualizer expansion tests.
Uses the D3D11 libraries shipped with Playwright Chromium and Python's standard
library. Exit 77 means there is no usable ANGLE installation or D3D11 display.
"""

import ctypes as ct
import json
import os
from pathlib import Path
import sys

WIDTH, HEIGHT = 97, 55
I, U, F = ct.c_int, ct.c_uint, ct.c_float
P, S = ct.c_void_p, ct.c_char_p
END = 0x3038  # EGL_NONE


def unavailable(reason):
    print(reason)
    sys.exit(77)


def attrs(*values):
    return (I * (len(values) + 1))(*values, END)


def bind(lib, name, result, *args):
    function = getattr(lib, name)
    function.restype = result
    function.argtypes = args
    return function


def load_angle():
    base = os.environ.get('PLAYWRIGHT_BROWSERS_PATH')
    if not base:
        local = os.environ.get('LOCALAPPDATA')
        if not local:
            print('Playwright Chromium ANGLE libraries are unavailable')
            sys.exit(77)
        base = Path(local) / 'ms-playwright'
    cache = Path(base)
    candidates = sorted(cache.glob('chromium*/*/libEGL.dll'), reverse=True)
    reason = 'Playwright Chromium ANGLE libraries are unavailable'
    for candidate in candidates:
        directory = candidate.parent
        try:
            with os.add_dll_directory(str(directory)):
                egl = ct.WinDLL(str(candidate))
                gl = ct.WinDLL(str(directory / 'libGLESv2.dll'))
            break
        except OSError as error:
            reason = f'Cannot load Playwright ANGLE libraries: {error}'
    else:
        unavailable(reason)
    for name, result, args in [
        ('eglGetProcAddress', P, [S]), ('eglInitialize', U, [P, P, P]),
        ('eglChooseConfig', U, [P, P, P, I, P]), ('eglCreateContext', P, [P, P, P, P]),
        ('eglCreatePbufferSurface', P, [P, P, P]), ('eglMakeCurrent', U, [P, P, P, P]),
        ('eglDestroyContext', U, [P, P]), ('eglDestroySurface', U, [P, P]), ('eglTerminate', U, [P]),
    ]:
        bind(egl, name, result, *args)
    for name, result, args in [
        ('glGetString', S, [U]), ('glCreateShader', U, [U]), ('glShaderSource', None, [U, I, P, P]),
        ('glCompileShader', None, [U]), ('glGetShaderiv', None, [U, U, P]),
        ('glGetShaderInfoLog', None, [U, I, P, P]), ('glCreateProgram', U, []),
        ('glAttachShader', None, [U, U]), ('glLinkProgram', None, [U]),
        ('glGetProgramiv', None, [U, U, P]), ('glGetProgramInfoLog', None, [U, I, P, P]),
        ('glUseProgram', None, [U]), ('glDeleteProgram', None, [U]), ('glDeleteShader', None, [U]),
        ('glGetUniformLocation', I, [U, S]), ('glUniform1f', None, [I, F]),
        ('glUniform2f', None, [I, F, F]), ('glUniform4f', None, [I, F, F, F, F]),
        ('glGetAttribLocation', I, [U, S]), ('glGenBuffers', None, [I, P]),
        ('glBindBuffer', None, [U, U]), ('glBufferData', None, [U, ct.c_ssize_t, P, U]),
        ('glVertexAttribPointer', None, [U, I, U, ct.c_ubyte, I, P]), ('glEnableVertexAttribArray', None, [U]),
        ('glGenTextures', None, [I, P]), ('glBindTexture', None, [U, U]),
        ('glTexImage2D', None, [U, I, I, I, I, I, U, U, P]), ('glTexParameteri', None, [U, U, I]),
        ('glDrawArrays', None, [U, I, I]), ('glReadPixels', None, [I, I, I, I, U, U, P]),
        ('glViewport', None, [I, I, I, I]), ('glDisable', None, [U]), ('glGetError', U, []),
    ]:
        bind(gl, name, result, *args)
    address = egl.eglGetProcAddress(b'eglGetPlatformDisplayEXT')
    if not address:
        unavailable('ANGLE platform display extension is unavailable')
    get_display = ct.WINFUNCTYPE(P, U, P, P)(address)
    display = get_display(0x3202, None, attrs(0x3203, 0x3208))  # ANGLE, D3D11
    if not egl.eglInitialize(display, None, None):
        unavailable('D3D11 EGL display is unavailable')
    return egl, gl, display


def linked_program(gl, row, strict=False):
    program = gl.glCreateProgram()
    status = I()
    log = ct.create_string_buffer(8192)
    for key, kind in [('vert', 0x8B31), ('frag', 0x8B30)]:
        shader = gl.glCreateShader(kind)
        source = S(row[key].encode('ascii'))
        gl.glShaderSource(shader, 1, ct.byref(source), None)
        gl.glCompileShader(shader)
        gl.glGetShaderiv(shader, 0x8B81, ct.byref(status))
        if strict or not status.value:
            gl.glGetShaderInfoLog(shader, len(log), None, log)
            assert status.value and not log.value.strip(), (row['id'], key, log.value)
        gl.glAttachShader(program, shader)
        gl.glDeleteShader(shader)
    gl.glLinkProgram(program)
    gl.glGetProgramiv(program, 0x8B82, ct.byref(status))
    if strict or not status.value:
        gl.glGetProgramInfoLog(program, len(log), None, log)
        assert status.value and not log.value.strip(), (row['id'], log.value)
    return program


def setup_quad(gl):
    gl.glDisable(0x0BD0)  # Disable dithering for byte comparisons.
    buffer = U()
    gl.glGenBuffers(1, ct.byref(buffer))
    gl.glBindBuffer(0x8892, buffer)
    quad = (F * 6)(-1, -1, 3, -1, -1, 3)
    gl.glBufferData(0x8892, ct.sizeof(quad), quad, 0x88E4)
    texture = U()
    gl.glGenTextures(1, ct.byref(texture))
    gl.glBindTexture(0x0DE1, texture)
    for param in (0x2801, 0x2800):
        gl.glTexParameteri(0x0DE1, param, 0x2601)  # GL_LINEAR, as in the post chain.
    for param in (0x2802, 0x2803):
        gl.glTexParameteri(0x0DE1, param, 0x812F)  # CLAMP_TO_EDGE
    data = bytearray()
    for y in range(HEIGHT):
        for x in range(WIDTH):
            rgb = ((9*x + 3*y) % 256, (11*y + 5*x) % 256, (3*x + 7*y) % 256)
            if y < 8 and x < 24:
                rgb = [(0, 0, 0), (255, 255, 255), (255, 0, 0)][x // 8]
            if 30 <= x <= 31 and 2 <= y <= 3:
                rgb = (255, 255, 255) if (x, y) == (31, 3) else (0, 0, 0)
            data.extend((*rgb, 255))
    gl.glTexImage2D(0x0DE1, 0, 0x1908, WIDTH, HEIGHT, 0, 0x1908, 0x1401, bytes(data))
    return bytes(data)


def draw(gl, width=WIDTH, height=HEIGHT):
    gl.glDrawArrays(4, 0, 3)
    pixels = ct.create_string_buffer(width * height * 4)
    gl.glReadPixels(0, 0, width, height, 0x1908, 0x1401, pixels)
    assert gl.glGetError() == 0
    frame = pixels.raw
    assert min(frame[3::4]) == 255
    return frame


LINEAR = [(c / 255 / 12.92 if c / 255 <= 0.04045 else ((c / 255 + 0.055) / 1.055)**2.4) for c in range(256)]


def luminances(frame):
    return [0.2126*LINEAR[r] + 0.7152*LINEAR[g] + 0.0722*LINEAR[b]
            for r, g, b in zip(frame[::4], frame[1::4], frame[2::4])]


def check_fractional_taps(gl, location):
    # Read raw linear RGB in RGBA8. The second tap needs both bilinear weights.
    readings = []
    for x, y, expected in [(8, 4.5, 0.5), (30.75, 3.25, 0.1875)]:
        gl.glUniform2f(location('tapPixel'), x, y)
        rgb = draw(gl)[:3]
        assert all(abs(c / 255 - expected) <= 0.5 / 255 for c in rgb), (x, y, rgb, expected)
        readings.append(rgb[0])
    print('GL_LINEAR fractional taps (linear RGBA8):', *readings)


def temporal_step(gl, row, location, width, height):
    time, scale, audio = (location(name) for name in ('time', 'scale', 'audio'))
    worst = 0
    measure = row.get('measureBrightness', False)
    min_linear = 1.0
    displayed_sum = 0.0
    count = 0
    for index, burst in enumerate(row['bursts']):
        previous = None
        # Silence to full scale, then opposing combinations of the three bands.
        mask = index % 8
        for frame, bits in zip(burst, (0, 7, mask, 7-mask)):
            gl.glUniform1f(time, frame['time'])
            gl.glUniform1f(scale, frame['scale'])
            gl.glUniform4f(audio, bits & 1, (bits >> 1) & 1, bits >> 2, float(bits != 0))
            pixels = draw(gl, width, height)
            # fxCalm measures the mean Rec.709 luma of the displayed bytes.
            red, green, blue = pixels[::4], pixels[1::4], pixels[2::4]
            current = (0.2126*sum(red) + 0.7152*sum(green) + 0.0722*sum(blue)) / (255 * width * height)
            if measure:
                # Check even the dimmest sampled frame in decoded linear light.
                linear = (0.2126*sum(map(LINEAR.__getitem__, red)) +
                          0.7152*sum(map(LINEAR.__getitem__, green)) +
                          0.0722*sum(map(LINEAR.__getitem__, blue))) / (width * height)
                min_linear = min(min_linear, linear)
                displayed_sum += current
                count += 1
            if previous is not None:
                worst = max(worst, abs(current - previous))
            previous = current
    if measure:
        print('LOOK', json.dumps(dict(id=row['id'], look=row['look'], mode=row['mode'],
                                      minLinearMean=min_linear, meanDisplayed=displayed_sum/count,
                                      maxStep=worst)))
    return worst


def check_row(gl, row, texture, looks, temporal):
    program = linked_program(gl, row)
    gl.glUseProgram(program)

    def location(name):
        return gl.glGetUniformLocation(program, ('u_' + name).encode('ascii'))

    pos = gl.glGetAttribLocation(program, b'a_position')
    gl.glEnableVertexAttribArray(pos)
    gl.glVertexAttribPointer(pos, 2, 0x1406, 0, 0, None)
    width, height = row.get('viewport', (WIDTH, HEIGHT))
    gl.glViewport(0, 0, width, height)
    gl.glUniform2f(location('resolution'), width, height)
    if row['id'] == 'fractional_tap':
        check_fractional_taps(gl, location)
        gl.glDeleteProgram(program)
        return 0
    for name, value in dict(row['values'], view_zoom=1, react=1).items():
        gl.glUniform1f(location(name), value)
    worst = 0
    for step, time in enumerate([0, 4.3, 17, 31.5]):
        gl.glUniform1f(location('time'), time)
        if 'look' in row:
            gl.glUniform4f(location('audio'), 0, 0, 0, 0)
            base = draw(gl, width, height)
            if step == 0:
                seen = looks.setdefault(row['id'], set())
                assert base not in seen, (row['id'], 'duplicate palette', row['look'])
                seen.add(base)
            reference = luminances(base)
            assert max(reference)-min(reference) > 0.025, (row['id'], 'flat relief')
            for bands in [(1, 0.4, 0.8, 1), (0, 1, 0, 1)]:
                gl.glUniform4f(location('audio'), *bands)
                out = draw(gl, width, height)
                assert out != base, (row['id'], 'no pigment response')
                worst = max(worst, max(abs(a-b) for a, b in zip(reference, luminances(out))))
        else:
            if row['id'] == 'starburst_glint':
                gl.glUniform1f(location('mode'), step % 3)
            if row['id'] == 'velvet_duotone':
                gl.glUniform1f(location('amount'), 0.75 if step > 1 else 0.3)
                gl.glUniform1f(location('shift'), 0.95 if step > 1 else 0.05)
            reference = luminances(texture)
            for mix in [0, 0.4, 1]:
                gl.glUniform1f(location('mix'), mix)
                out = draw(gl)
                assert (out == texture) == (mix == 0), (row['id'], mix)
                worst = max(worst, max(abs(a-b) for a, b in zip(reference, luminances(out))))
    # Two independently quantized scene renders vs. one quantized FX result.
    assert worst < (0.008 if 'look' in row else 0.005), (row['id'], worst)
    if 'look' in row:
        temporal.setdefault(row['id'], []).append(temporal_step(gl, row, location, width, height))
    gl.glDeleteProgram(program)
    return worst


def main():
    rows = json.loads(Path(sys.argv[1]).read_text(encoding='ascii'))
    egl, gl, display = load_angle()
    for version, mode in [(2, 'webgl1'), (3, 'webgl2')]:
        config, count = P(), I()
        # RGBA8 pbuffer. Disable backwards-compatible contexts to enforce ES2 on the ES2 run.
        config_attrs = attrs(0x3033, 1, 0x3040, 4 if version == 2 else 64, 0x3024, 8, 0x3023, 8, 0x3022, 8, 0x3021, 8)
        assert egl.eglChooseConfig(display, config_attrs, ct.byref(config), 1, ct.byref(count)) and count.value == 1
        cases = [row for row in rows if row['mode'] == mode]
        viewports = [row.get('viewport', (WIDTH, HEIGHT)) for row in cases]
        width, height = map(max, zip(*viewports))
        surface = egl.eglCreatePbufferSurface(display, config, attrs(0x3057, width, 0x3056, height))
        context = egl.eglCreateContext(display, config, None, attrs(0x3098, version, 0x3483, 0, 0x33AC, 1))
        assert context and surface and egl.eglMakeCurrent(display, surface, surface, context), mode
        texture = setup_quad(gl)
        looks = {}
        temporal = {}
        worst = max(check_row(gl, row, texture, looks, temporal) for row in cases)
        print(mode, gl.glGetString(0x1F01).decode(), len(cases), 'programs, max linear luminance delta', round(worst, 6))
        for scene, steps in temporal.items():
            print(scene, 'displayed luma steps by look:', *(f'{s:.8f}' for s in steps))
        for scene, steps in temporal.items():
            assert max(steps) < (0.04 if scene == 'kaleidosphere' else 0.06), (scene, steps)
        egl.eglMakeCurrent(display, None, None, None)
        egl.eglDestroyContext(display, context)
        egl.eglDestroySurface(display, surface)
    egl.eglTerminate(display)


if __name__ == '__main__':
    main()
