"""Measure production WebGL shaders in Chromium ANGLE's WebGL-compatible contexts.

Read the unclamped fragment output into float32 before simulating RGBA8 display
quantization. A byte framebuffer alone would silently hide NaNs and infinities.
"""
import base64
import ctypes as ct
import json
import os
from pathlib import Path
import runpy
import sys
import zlib

try:
    import numpy as np
except ImportError as error:
    print('NumPy unavailable:', error)
    sys.exit(77)

angle = runpy.run_path(str(Path(__file__).with_name('visualizer-wave2-angle.py')))
attrs, bind = angle['attrs'], angle['bind']
I, U, P = ct.c_int, ct.c_uint, ct.c_void_p
WEIGHTS = np.array([0.2126, 0.7152, 0.0722])
LINEAR = np.asarray(angle['LINEAR'])
# Fraction of the frame allowed to make a large opposing step on both sides
# of a local extremum. Evaluate each triplet independently.
REVERSAL_LIMIT = 0.01
VIEWS = [(96, 54), (108, 45), (160, 45)]


def _skip(reason):
    print(reason, flush=True)
    sys.exit(77)


def float_target(egl, gl, version, width, height):
    proc = egl.eglGetProcAddress(b'glRequestExtensionANGLE')
    if not proc:
        _skip('ANGLE glRequestExtensionANGLE is unavailable')
    request = ct.WINFUNCTYPE(None, ct.c_char_p)(proc)
    extensions = (b'GL_OES_texture_float', b'GL_CHROMIUM_color_buffer_float_rgba') if version == 2 else (b'GL_EXT_color_buffer_float',)
    for extension in extensions:
        request(extension)
        if gl.glGetError() != 0:
            _skip(f'ANGLE float color buffer extension unavailable: {extension.decode()}')
    texture, framebuffer = U(), U()
    gl.glGenTextures(1, ct.byref(texture))
    gl.glBindTexture(0x0DE1, texture)
    for param in (0x2801, 0x2800):
        gl.glTexParameteri(0x0DE1, param, 0x2600)
    gl.glTexImage2D(0x0DE1, 0, 0x8814, width, height, 0, 0x1908, 0x1406, None)
    gl.glGenFramebuffers(1, ct.byref(framebuffer))
    gl.glBindFramebuffer(0x8D40, framebuffer)
    gl.glFramebufferTexture2D(0x8D40, 0x8CE0, 0x0DE1, texture, 0)
    if gl.glCheckFramebufferStatus(0x8D40) != 0x8CD5 or gl.glGetError() != 0:
        _skip(f'ANGLE float framebuffer unsupported for OpenGL ES {version}.0')


def frame(gl, pixels):
    height, width, _ = pixels.shape
    gl.glDrawArrays(4, 0, 3)
    gl.glReadPixels(0, 0, width, height, 0x1908, 0x1406, pixels.ctypes.data_as(P))
    assert gl.glGetError() == 0
    assert np.isfinite(pixels).all() and (pixels[:, :, 3] == 1).all(), 'invalid float fragment'
    assert pixels.min() >= -0.0001 and pixels.max() <= 1.0001, 'out of gamut'
    return np.rint(pixels[:, :, :3] * 255).astype(np.uint8)


def reversal_fraction(delta, previous_delta):
    falling = (delta <= -0.10) & (previous_delta >= 0.10)
    rising = (delta >= 0.10) & (previous_delta <= -0.10)
    return float(np.mean(falling | rising))


def quiet_reversals(gl, loc, width, height):
    # Fine engraving can be visible here even when minified out of the burst
    # viewports. Follow the same pixels continuously, including at 15 FPS.
    pixels = np.empty((height, width, 4), np.float32)
    peak = 0.0
    gl.glViewport(0, 0, width, height)
    gl.glUniform2f(loc('resolution'), width, height)
    gl.glUniform4f(loc('audio'), 0, 0, 0, 0)
    for start, scale, fps in [(0, 0.8, 30), (17.125, 1.3, 15), (83, 1.0, 30)]:
        gl.glUniform1f(loc('scale'), scale)
        previous = previous_delta = None
        for step in range(16):
            gl.glUniform1f(loc('time'), start + 1.5*step/fps)
            luma = LINEAR[frame(gl, pixels)] @ WEIGHTS
            if previous is not None:
                delta = luma - previous
                if previous_delta is not None:
                    peak = max(peak, reversal_fraction(delta, previous_delta))
                previous_delta = delta
            previous = luma
    return peak


def check_aspect(gl, loc):
    # Equal pixel height gives identical world-space samples in the central
    # 16:9 crop. Check it at both ends of the magnification control.
    peak_audio = 0.0
    for scale, time in [(0.8, 0), (1.3, 17.125)]:
        center = None
        for width in (320, 432, 640):
            height = 180
            gl.glViewport(0, 0, width, height)
            gl.glUniform2f(loc('resolution'), width, height)
            gl.glUniform1f(loc('time'), time)
            gl.glUniform1f(loc('scale'), scale)
            pixels = np.empty((height, width, 4), np.float32)
            gl.glUniform4f(loc('audio'), 0, 0, 0, 0)
            quiet = frame(gl, pixels)
            gl.glUniform4f(loc('audio'), 1, 1, 1, 1)
            loud = frame(gl, pixels)
            assert not np.array_equal(quiet, loud), 'missing pigment response'
            peak_audio = max(peak_audio, float(np.abs((LINEAR[loud] - LINEAR[quiet]) @ WEIGHTS).max()))
            offset = (width-320)//2
            crop = quiet[:, offset:offset+320].astype(np.float32)
            if center is None:
                assert np.ptp(LINEAR[quiet] @ WEIGHTS) > 0.025, 'flat relief'
                center = crop
            else:
                assert np.abs(center-crop).mean()/255 < 0.003, 'ultrawide distorts the central crop'
    return peak_audio


def measure_scene(gl, row, loc, looks):
    high_res_audio = check_aspect(gl, loc)
    result = []
    for width, height in VIEWS:
        quiet_peak = quiet_reversals(gl, loc, round(180*width/height), 180)
        gl.glViewport(0, 0, width, height)
        gl.glUniform2f(loc('resolution'), width, height)
        pixels = np.empty((height, width, 4), np.float32)
        displayed_sum = worst_displayed = worst_linear = 0.0
        worst_reversal = quiet_peak
        audio_error = high_res_audio
        frames = 0
        # The standard viewport uses the full two-cycle sweep. Sample every
        # third burst at ultrawide, preserving all eight combinations of bands.
        bursts = row['bursts'][::1 if (width, height) == VIEWS[0] else 3]
        for index, burst in enumerate(bursts):
            previous = previous_luma = previous_delta = None
            for step, (sample, mask) in enumerate(zip(burst, (0, 7, index % 8, 7 - index % 8))):
                gl.glUniform1f(loc('time'), sample['time'])
                gl.glUniform1f(loc('scale'), sample['scale'])
                gl.glUniform4f(loc('audio'), mask & 1, (mask >> 1) & 1, mask >> 2, float(mask != 0))
                rgb = frame(gl, pixels)
                if index == 0 and step == 0:
                    seen = looks.setdefault((row['id'], width), set())
                    assert rgb.tobytes() not in seen, 'duplicate palette'
                    seen.add(rgb.tobytes())
                # Hold geometry time and drift fixed to isolate audio luminance.
                if step == 0 and index % 8 == 0:
                    gl.glUniform4f(loc('audio'), 1, 1, 1, 1)
                    loud = frame(gl, pixels)
                    delta = (LINEAR[loud] - LINEAR[rgb]) @ WEIGHTS
                    audio_error = max(audio_error, float(np.abs(delta).max()))
                displayed = rgb.reshape(-1, 3).sum(0) @ WEIGHTS / (255 * width * height)
                luma = LINEAR[rgb] @ WEIGHTS
                linear = luma.mean()
                if previous_luma is not None:
                    delta = luma - previous_luma
                    if previous_delta is not None:
                        worst_reversal = max(worst_reversal, reversal_fraction(delta, previous_delta))
                    previous_delta = delta
                previous_luma = luma
                if previous:
                    worst_displayed = max(worst_displayed, abs(displayed - previous[0]))
                    worst_linear = max(worst_linear, abs(linear - previous[1]))
                previous = displayed, linear
                displayed_sum += displayed
                frames += 1
        assert worst_reversal < REVERSAL_LIMIT, (width, height, 'spatial reversal', worst_reversal)
        result.append(dict(reversalFraction=worst_reversal, width=width, height=height, displayed=displayed_sum/frames,
                           displayStep=worst_displayed, linearStep=worst_linear, audioDelta=audio_error))
    return result


def measure_fx(gl, row, loc, texture):
    height, width, _ = texture.shape
    gl.glViewport(0, 0, width, height)
    gl.glUniform2f(loc('resolution'), width, height)
    pixels = np.empty((height, width, 4), np.float32)
    reference = LINEAR[texture] @ WEIGHTS
    worst = step = 0.0
    for bounds in ('values', 'minimum', 'maximum'):
        for name, value in row[bounds].items():
            gl.glUniform1f(loc(name), value)
        for mix in (0, 0.4, 1):
            gl.glUniform1f(loc('mix'), mix)
            for start in (0, 4.3, 31.5, 507):
                previous = None
                for i in range(4):
                    gl.glUniform1f(loc('time'), start + i/30)
                    rgb = frame(gl, pixels)
                    if mix == 0:
                        assert np.array_equal(rgb, texture), 'mix zero changed the input'
                    elif bounds == 'values':
                        assert not np.array_equal(rgb, texture), 'invisible effect'
                    worst = max(worst, float(np.abs(LINEAR[rgb] @ WEIGHTS - reference).max()))
                    current = rgb.reshape(-1, 3).mean(0) @ WEIGHTS / 255
                    if previous is not None:
                        step = max(step, abs(current - previous))
                    previous = current
    # Scroll the patterned source by exactly one texel per frame. Its mean
    # stays constant, so any displayed flash here was introduced by the pass.
    rgba = np.empty((height, width, 4), np.uint8)
    rgba[:, :, 3] = 255
    previous = None
    for i in range(24):
        rgba[:, :, :3] = np.roll(texture, (i, i), axis=(0, 1))
        gl.glTexImage2D(0x0DE1, 0, 0x1908, width, height, 0, 0x1908, 0x1401, rgba.ctypes.data_as(P))
        for name, value in row['maximum' if i % 2 else 'minimum'].items():
            gl.glUniform1f(loc(name), value)
        gl.glUniform1f(loc('mix'), 1)
        gl.glUniform1f(loc('time'), i/30)
        rgb = frame(gl, pixels)
        source = LINEAR[rgba[:, :, :3]] @ WEIGHTS
        worst = max(worst, float(np.abs(LINEAR[rgb] @ WEIGHTS - source).max()))
        current = rgb.reshape(-1, 3).mean(0) @ WEIGHTS / 255
        if previous is not None:
            step = max(step, abs(current - previous))
        previous = current
    rgba[:, :, :3] = texture
    gl.glTexImage2D(0x0DE1, 0, 0x1908, width, height, 0, 0x1908, 0x1401, rgba.ctypes.data_as(P))
    return dict(linearDelta=worst, displayStep=step)


def check_overlay(gl, row, loc):
    # Mirror the WebGL canvas upload: Skia supplies straight RGBA from
    # getImageData, the chain uploads it premultiplied, then flips Y in GLSL.
    gl.glTexImage2D(0x0DE1, 0, 0x1908, 1, 1, 0, 0x1908, 0x1401, bytes([64, 64, 64, 255]))
    gl.glActiveTexture(0x84C1)
    sheet = U()
    gl.glGenTextures(1, ct.byref(sheet))
    gl.glBindTexture(0x0DE1, sheet)
    for param in (0x2801, 0x2800):
        gl.glTexParameteri(0x0DE1, param, 0x2601)
    for param in (0x2802, 0x2803):
        gl.glTexParameteri(0x0DE1, param, 0x812F)
    gl.glUniform1i(loc('ov'), 1)
    width, height = row['viewport']
    gl.glUniform2f(loc('ovsize'), width, height)
    gl.glViewport(0, 0, width, height)
    pixels = np.empty((height, width, 4), np.float32)
    try:
        for packed in row['sheets']:
            raw = zlib.decompress(base64.b64decode(packed))
            rgba = np.frombuffer(raw, np.uint8).reshape(height, width, 4).copy()
            alpha = rgba[:, :, 3:] / 255
            rgba[:, :, :3] = np.rint(rgba[:, :, :3] * alpha)
            gl.glTexImage2D(0x0DE1, 0, 0x1908, width, height, 0, 0x1908, 0x1401, rgba.ctypes.data_as(P))
            rgb = frame(gl, pixels)[::-1]
            expected = rgba[:, :, :3] + 64*(1-alpha)
            assert np.abs(rgb-expected).max() <= 1, 'miscomposited overlay'
            assert np.any(rgb != 64), 'invisible overlay'
        return len(row['sheets'])
    finally:
        gl.glDeleteTextures(1, ct.byref(sheet))
        gl.glActiveTexture(0x84C0)


def verify(egl, gl, display, version, rows):
    config, count = P(), I()
    flags = attrs(0x3033, 1, 0x3040, 4 if version == 2 else 64, 0x3021, 8)
    if not (egl.eglChooseConfig(display, flags, ct.byref(config), 1, ct.byref(count)) and count.value):
        _skip(f'ANGLE EGL config unavailable for OpenGL ES {version}.0')
    surface = egl.eglCreatePbufferSurface(display, config, attrs(0x3057, 1, 0x3056, 1))
    context = egl.eglCreateContext(display, config, None, attrs(0x3098, version, 0x3483, 0, 0x33AC, 1))
    if not (surface and context and egl.eglMakeCurrent(display, surface, surface, context)):
        if context:
            egl.eglDestroyContext(display, context)
        if surface:
            egl.eglDestroySurface(display, surface)
        _skip(f'ANGLE context unavailable for OpenGL ES {version}.0')
    try:
        raw_renderer = gl.glGetString(0x1F01)
        raw_version = gl.glGetString(0x1F02)
        renderer = raw_renderer.decode() if raw_renderer else ''
        if 'Direct3D11' not in renderer:
            _skip(f'ANGLE Direct3D11 renderer unavailable: {renderer}')
        expected = os.environ.get('WORLDMEDIA_ANGLE_GPU')
        if expected:
            assert expected.casefold() in renderer.casefold(), (expected, renderer)
        if not (raw_version and raw_version.startswith(f'OpenGL ES {version}.0'.encode())):
            _skip(f'ANGLE OpenGL ES {version}.0 unavailable: {raw_version}')
        print('DEVICE', rows[0]['mode'], renderer, flush=True)
        float_target(egl, gl, version, 640, 180)
        data = angle['setup_quad'](gl)
        texture = np.frombuffer(data, np.uint8).reshape(angle['HEIGHT'], angle['WIDTH'], 4)[:, :, :3]
        looks = {}
        for row in rows:
            program = angle['linked_program'](gl, row, strict=True)
            gl.glUseProgram(program)
            pos = gl.glGetAttribLocation(program, b'a_position')
            gl.glEnableVertexAttribArray(pos)
            gl.glVertexAttribPointer(pos, 2, 0x1406, 0, 0, None)
            locations = {}
            def loc(name):
                if name not in locations:
                    locations[name] = gl.glGetUniformLocation(program, ('u_' + name).encode())
                return locations[name]
            for name, value in dict(row['values'], view_zoom=1, react=1).items():
                gl.glUniform1f(loc(name), value)
            try:
                if 'look' in row:
                    metrics = measure_scene(gl, row, loc, looks)
                elif 'sheets' in row:
                    metrics = check_overlay(gl, row, loc)
                else:
                    metrics = measure_fx(gl, row, loc, texture)
            except AssertionError as error:
                raise AssertionError((row['mode'], row['id'], row.get('look'), str(error))) from error
            finally:
                gl.glDeleteProgram(program)
            print('RESULT', json.dumps(dict(id=row['id'], mode=row['mode'], look=row.get('look'), metrics=metrics)), flush=True)
    finally:
        egl.eglMakeCurrent(display, None, None, None)
        egl.eglDestroyContext(display, context)
        egl.eglDestroySurface(display, surface)


if __name__ == '__main__':
    rows = json.loads(Path(sys.argv[1]).read_text(encoding='ascii'))
    egl, gl, display = angle['load_angle']()
    for name, result, args in [
        ('glActiveTexture', None, [U]), ('glDeleteTextures', None, [I, P]), ('glUniform1i', None, [I, I]),
        ('glGenFramebuffers', None, [I, P]), ('glBindFramebuffer', None, [U, U]),
        ('glFramebufferTexture2D', None, [U, U, U, U, I]), ('glCheckFramebufferStatus', U, [U]),
    ]:
        bind(gl, name, result, *args)
    try:
        for version, mode in [(2, 'webgl1'), (3, 'webgl2')]:
            verify(egl, gl, display, version, [r for r in rows if r['mode'] == mode])
    finally:
        egl.eglTerminate(display)
