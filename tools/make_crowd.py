#!/usr/bin/env python3
"""Cuts the casters' crowd sounds (24 kHz mono WAV) from one Pixabay recording:
"Crowd Cheering in Stadium" by vishiv (Pixabay Content License)."""
import sys, wave, numpy as np
SR = 24000
src, out = sys.argv[1], sys.argv[2]
w = wave.open(src); x = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768
assert w.getframerate() == SR
S = lambda a, b: x[int(a * SR):int(b * SR)].copy()

def fade(y, inn=0.02, out=0.0):
    y = y.copy(); n = len(y)
    a = int(inn * SR)
    if a: y[:a] *= np.linspace(0, 1, a) ** 0.5
    b = int(out * SR)
    if b: y[n - b:] *= np.linspace(1, 0, b) ** 1.6
    return y
def xfade(a, b, t=0.6):
    n = int(t * SR); r = np.linspace(0, 1, n)
    return np.concatenate([a[:-n], a[-n:] * np.cos(r * np.pi / 2) + b[:n] * np.sin(r * np.pi / 2), b[n:]])
def resample(y, k):  # k > 1: higher and shorter (a few more, different voices)
    idx = np.arange(0, len(y) - 1, k); i = idx.astype(int); f = idx - i
    return y[i] * (1 - f) + y[i + 1] * f
def mix(*layers):
    n = max(len(y) + off for y, off, g in layers); m = np.zeros(n, np.float32)
    for y, off, g in layers: m[off:off + len(y)] += y * g
    return m
def level(y, rms_db=-16.0):
    head = y[:int(3 * SR)]
    g = 10 ** (rms_db / 20) / (np.sqrt(np.mean(head ** 2)) + 1e-9)
    y = y * g
    # soft limit above -1 dBFS
    lim = 10 ** (-1 / 20)
    return np.where(np.abs(y) > lim * 0.8, np.sign(y) * (lim * 0.8 + (lim * 0.2) * np.tanh((np.abs(y) - lim * 0.8) / (lim * 0.2))), y)
def save(name, y):
    y = np.clip(y, -1, 1)
    with wave.open(f'{out}/{name}.wav', 'wb') as o:
        o.setnchannels(1); o.setsampwidth(2); o.setframerate(SR); o.writeframes((y * 32767).astype('<i2').tobytes())
    print(f'{name}: {len(y) / SR:.1f} s')

POP = 24.25
cheer, swell, decay, pop = S(0, 8.4), S(8.0, 12.6), S(12.4, 23.8), S(POP, 29.95)

# big: the cheer, easing into the crowd settling back down
save('goal-big-1', level(fade(xfade(cheer[:int(7 * SR)], S(13.0, 21.0), 0.8), 0.03, 3.0)))
# big: the sudden pop, then settling
save('goal-big-2', level(fade(xfade(pop[:int(5.3 * SR)], S(14.0, 21.5), 0.7), 0.015, 3.0)))
# huge: the pop on top of the cheer (more people), the swell, then the long settle
a = xfade(xfade(cheer, swell, 0.5), decay[:int(9.5 * SR)], 0.8)
thick = resample(cheer, 1.035)
save('goal-huge-1', level(fade(mix((a, 0, 1.0), (pop, 0, 0.75), (thick, int(0.04 * SR), 0.45)), 0.015, 4.0)))
b = xfade(xfade(mix((pop, 0, 1.0), (resample(S(2, 8.4), 0.97), int(0.03 * SR), 0.5)), swell, 0.6), decay[:int(8.5 * SR)], 0.8)
save('goal-huge-2', level(fade(b, 0.015, 4.0)))
# small: a short cheer that doesn't last
save('goal-small-1', level(fade(S(3.0, 7.2), 0.04, 2.6), -18))
save('goal-small-2', level(fade(S(14.5, 19.5), 0.05, 2.8), -18))
# a big save (2.5): the crowd lifts for a moment and settles, no roar
save('save-1', level(fade(S(4.0, 7.2), 0.12, 2.0), -19))
save('save-2', level(fade(S(15.0, 18.4), 0.12, 2.0), -19))
save('save-3', level(fade(S(25.6, 28.9), 0.10, 2.0), -19))
# the final whistle: a cheer that rings on
save('end-1', level(fade(xfade(S(1.0, 8.4), S(12.4, 22.0), 0.8), 0.25, 4.0)))
