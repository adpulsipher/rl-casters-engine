"""Makes app/room/arena.wav: the impulse response of a big arena, for the casters' reverb (2.5).

The casters' mics go through the arena's PA and ring round the room. This builds that room from
scratch (no recording in it, so no licence): a 40 ms pre-delay to the nearest walls, a few early
reflections that blend into a smooth tail, and the tail itself as noise that dies away faster in
the highs than the mids, the way a real hall does (about 2 s in the mids, half a second up top).
The PA has no real low end, so neither does the room's answer. Mono, 24 kHz, 16-bit, the
format the player runs at. Deterministic: run it again and you get the same file.

  python tools/make_reverb.py [out.wav]
"""
import sys, wave, numpy as np

SR = 24000
LENGTH = 2.3          # seconds
PREDELAY = 0.040      # to the first reflection (must be more than 512 samples: see player.js)
# bands (Hz) with how long each takes to die away by 60 dB, and how much of it the room gives back
BANDS = [(120, 250, 1.6, 0.35), (250, 500, 1.9, 0.8), (500, 1000, 2.0, 1.0), (1000, 2000, 1.8, 1.0),
         (2000, 4000, 1.35, 0.8), (4000, 7000, 0.85, 0.5), (7000, 11500, 0.45, 0.25)]

def band_mask(f, lo, hi):
    """smooth (raised-cosine, half an octave wide) band edges, so the bands add up flat"""
    lf = np.log2(np.maximum(f, 1.0))
    def edge(x, c, w=0.5):
        return np.clip(0.5 + 0.5 * np.sin(np.pi * np.clip((x - c) / w, -0.5, 0.5)), 0, 1)
    return edge(lf, np.log2(lo)) * (1 - edge(lf, np.log2(hi)))

def main(out):
    rng = np.random.default_rng(250)
    n = int(LENGTH * SR)
    t = np.arange(n) / SR
    f = np.fft.rfftfreq(n, 1 / SR)
    tail = np.zeros(n)
    for lo, hi, rt60, g in BANDS:
        noise = np.fft.irfft(np.fft.rfft(rng.standard_normal(n)) * band_mask(f, lo, hi), n)
        tail += g * noise * np.exp(-6.9078 * np.maximum(t - PREDELAY, 0) / rt60)
    # the tail builds up over the first 80 ms after the pre-delay, as the reflections multiply
    onset = np.clip((t - PREDELAY) / 0.080, 0, 1)
    tail *= np.sin(0.5 * np.pi * onset) ** 2
    # early reflections: a handful of soft, band-limited arrivals in the first 120 ms
    early = np.zeros(n)
    times = np.sort(rng.uniform(PREDELAY, PREDELAY + 0.12, 10))
    for i, at in enumerate(times):
        k = int(at * SR)
        early[k] += (0.9 - 0.06 * i) * (1 if rng.random() < 0.5 else -1)
    spec = np.fft.rfft(early) * band_mask(f, 250, 6000)
    early = np.fft.irfft(spec, n)
    ir = tail / np.sqrt(np.sum(tail ** 2)) + 0.35 * early / np.sqrt(np.sum(early ** 2))
    ir[: int(PREDELAY * SR) - 8] = 0
    fade = int(0.15 * SR)
    ir[-fade:] *= np.linspace(1, 0, fade) ** 2
    ir /= np.max(np.abs(ir)) / 0.95
    pcm = np.round(ir * 32767).astype('<i2')
    with wave.open(out, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
    print(f'{out}: {n / SR:.2f} s, pre-delay {PREDELAY * 1000:.0f} ms')

if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'app/room/arena.wav')
