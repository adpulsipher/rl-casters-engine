'use strict';
// Plays rendered WAV lines. On Windows a single hidden PowerShell process keeps one audio
// stream open for the whole session (so Bluetooth and TV audio stay awake and no line loses
// its first word), mixing each line into it. A line can be faded out (a goal cutting in),
// then the next line starts. "--record file.wav" also writes everything said to one WAV file.

const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

// The audio engine (compiled once at start by PowerShell's Add-Type): one output stream that
// stays open while the casters run, so Bluetooth headphones and TV/monitor audio never fall
// asleep between lines and swallow the first word of the next one.
const CS_SOURCE = String.raw`using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;

namespace Casters {
  // One output stream that stays open while the casters run. Between lines it plays an
  // inaudible hiss (+-1 sample, about -90 dB) so Bluetooth headphones and HDMI/TV audio never
  // go to sleep: a sleeping device swallows the start of the next line.
  public static class Audio {
    const int RATE = 24000, BUF = 480, NBUF = 6; // 20 ms buffers, 120 ms queued
    [StructLayout(LayoutKind.Sequential)]
    struct Fmt { public ushort tag, ch; public uint rate, bps; public ushort align, bits, extra; }
    [StructLayout(LayoutKind.Sequential)]
    struct Hdr { public IntPtr data; public uint len, rec; public IntPtr user; public uint flags, loops; public IntPtr next, res; }
    [DllImport("winmm.dll")] static extern int waveOutOpen(out IntPtr h, uint dev, ref Fmt f, IntPtr cb, IntPtr inst, uint flags);
    [DllImport("winmm.dll")] static extern int waveOutPrepareHeader(IntPtr h, IntPtr hdr, int size);
    [DllImport("winmm.dll")] static extern int waveOutUnprepareHeader(IntPtr h, IntPtr hdr, int size);
    [DllImport("winmm.dll")] static extern int waveOutWrite(IntPtr h, IntPtr hdr, int size);
    [DllImport("winmm.dll")] static extern int waveOutReset(IntPtr h);
    [DllImport("winmm.dll")] static extern int waveOutClose(IntPtr h);

    static readonly object lk = new object();
    static short[] clip; static int pos; static float vol = 1f; static int fadeLeft, fadeLen;
    // 2.5: each line's own gain (its level, and its mood), on top of the volume; GAIN sets the next one
    static float clipGain = 1f, nextGain = 1f;
    public static void Gain(float g) { lock (lk) { nextGain = g; } }
    // 2.5: a line being talked over: it carries on under the other caster, quieter, and trails off
    static short[] tail; static int tailPos, tailLen, tailLeft; static float tailVol;
    const float TAIL_GAIN = 0.6f;
    // 2.5: the crowd, a second sound under the casters (its own level; it dips while they talk)
    static short[] bed; static int bedPos; static float bedGain, duck = 1f; static int bedFadeLeft, bedFadeLen;
    // 2.5: reverb on the casters at a LAN: their mics go through the arena's PA and ring round
    // the room (0 = off). A convolution reverb, the way studio reverbs work: the casters' voice
    // through an arena's impulse response (room\arena.wav), by FFT in 512-sample blocks. The
    // room starts with 40 ms of pre-delay, so the blocks' own 21 ms delay is taken off the front
    // of the impulse response and the result is exact. Only the casters, never the crowd.
    const int RB = 512, RN = 1024, RH = RN / 2 + 1;
    static float reverb = 0f; static string reverbFile = null;
    static float[][] hRe, hIm, xRe, xIm; static int parts, xHead, rPos;
    static readonly float[] rIn = new float[RN], rOut = new float[RB], fRe = new float[RN], fIm = new float[RN],
      accRe = new float[RH], accIm = new float[RH];
    static int[] rev; static float[] cosT, sinT;
    static void InitFft() {
      if (rev != null) return;
      rev = new int[RN]; int bits = 0; while ((1 << bits) < RN) bits++;
      for (int i = 0; i < RN; i++) { int r = 0; for (int b = 0; b < bits; b++) if (((i >> b) & 1) != 0) r |= 1 << (bits - 1 - b); rev[i] = r; }
      cosT = new float[RN / 2]; sinT = new float[RN / 2];
      for (int i = 0; i < RN / 2; i++) { cosT[i] = (float)Math.Cos(2 * Math.PI * i / RN); sinT[i] = (float)Math.Sin(2 * Math.PI * i / RN); }
    }
    static void Fft(float[] re, float[] im, bool inverse) {
      for (int i = 0; i < RN; i++) { int j = rev[i]; if (j > i) { float q = re[i]; re[i] = re[j]; re[j] = q; q = im[i]; im[i] = im[j]; im[j] = q; } }
      for (int size = 2; size <= RN; size <<= 1) {
        int half = size >> 1, step = RN / size;
        for (int i = 0; i < RN; i += size)
          for (int k = 0; k < half; k++) {
            float wr = cosT[k * step], wi = inverse ? sinT[k * step] : -sinT[k * step];
            int a = i + k, b = a + half;
            float tr = re[b] * wr - im[b] * wi, ti = re[b] * wi + im[b] * wr;
            re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
          }
      }
    }
    // the room's impulse response, cut into 512-sample pieces, each as a spectrum
    public static void SetReverb(string file, float wet) {
      if (wet > 0f && file != null && file.Length > 0 && file != reverbFile) {
        float[][] hr = null, hi = null; int p = 0;
        try {
          short[] ir = Load(file);
          double e = 0; for (int i = 0; i < ir.Length; i++) e += (double)ir[i] * ir[i];
          if (ir.Length > RB && e > 0) {
            float g = (float)(1.0 / Math.Sqrt(e));
            InitFft();
            p = (ir.Length - RB + RB - 1) / RB;
            hr = new float[p][]; hi = new float[p][];
            float[] re = new float[RN], im = new float[RN];
            for (int q = 0; q < p; q++) {
              Array.Clear(re, 0, RN); Array.Clear(im, 0, RN);
              for (int i = 0; i < RB; i++) { int k = RB + q * RB + i; if (k < ir.Length) re[i] = ir[k] * g; }
              Fft(re, im, false);
              hr[q] = new float[RH]; hi[q] = new float[RH];
              Array.Copy(re, hr[q], RH); Array.Copy(im, hi[q], RH);
            }
          }
        } catch (Exception ex) { Error = "reverb: " + ex.Message; p = 0; }
        lock (lk) {
          if (p > 0) {
            hRe = hr; hIm = hi; parts = p; reverbFile = file;
            xRe = new float[p][]; xIm = new float[p][];
            for (int q = 0; q < p; q++) { xRe[q] = new float[RH]; xIm[q] = new float[RH]; }
            xHead = 0; rPos = 0; Array.Clear(rIn, 0, RN); Array.Clear(rOut, 0, RB);
          }
        }
      }
      lock (lk) { reverb = parts > 0 ? wet : 0f; }
    }
    static void ReverbBlock() {
      // overlap-save: the last two blocks of the casters' voice, as a spectrum, newest first
      for (int i = 0; i < RN; i++) { fRe[i] = rIn[i]; fIm[i] = 0f; }
      Fft(fRe, fIm, false);
      xHead = (xHead + parts - 1) % parts;
      Array.Copy(fRe, xRe[xHead], RH); Array.Copy(fIm, xIm[xHead], RH);
      Array.Clear(accRe, 0, RH); Array.Clear(accIm, 0, RH);
      for (int q = 0; q < parts; q++) {
        float[] ar = xRe[(xHead + q) % parts], ai = xIm[(xHead + q) % parts], br = hRe[q], bi = hIm[q];
        for (int k = 0; k < RH; k++) { accRe[k] += ar[k] * br[k] - ai[k] * bi[k]; accIm[k] += ar[k] * bi[k] + ai[k] * br[k]; }
      }
      for (int k = 0; k < RH; k++) { fRe[k] = accRe[k]; fIm[k] = accIm[k]; }
      for (int k = RH; k < RN; k++) { fRe[k] = accRe[RN - k]; fIm[k] = -accIm[RN - k]; }
      Fft(fRe, fIm, true);
      for (int i = 0; i < RB; i++) rOut[i] = fRe[RB + i] / RN;
      Array.Copy(rIn, RB, rIn, 0, RB);
    }
    static uint seed = 22222;
    static IntPtr dev = IntPtr.Zero;
    static readonly IntPtr[] hdrs = new IntPtr[NBUF];
    static int nextBuf;
    static readonly AutoResetEvent ev = new AutoResetEvent(false);
    static readonly int hsize = Marshal.SizeOf(typeof(Hdr));
    static readonly int flagsAt = (int)Marshal.OffsetOf(typeof(Hdr), "flags");
    static readonly short[] tmp = new short[BUF];
    public static string Error = "";

    public static bool Start() {
      if (!Open()) { Close(); return false; }
      Thread t = new Thread(Run);
      t.IsBackground = true;
      t.Priority = ThreadPriority.AboveNormal;
      t.Start();
      return true;
    }
    public static void Play(string file) {
      short[] x = Load(file);
      lock (lk) { clip = x.Length > 0 ? x : null; pos = 0; fadeLen = 0; clipGain = nextGain; }
    }
    public static void Stop() { lock (lk) { clip = null; fadeLen = 0; tail = null; } }
    // the other caster talks over this one: what's playing trails off over ms under the new line
    public static void PlayOver(string file, int ms) {
      short[] x = Load(file);
      lock (lk) {
        if (clip != null && pos < clip.Length && fadeLen == 0) {
          tail = clip; tailPos = pos; tailVol = vol * clipGain; tailLen = tailLeft = Math.Max(1, ms * RATE / 1000);
        }
        clip = x.Length > 0 ? x : null; pos = 0; fadeLen = 0; clipGain = nextGain;
      }
    }
    public static void Fade(int ms) {
      lock (lk) { if (clip != null && fadeLen == 0) { fadeLen = fadeLeft = Math.Max(1, ms * RATE / 1000); } }
    }
    public static void Volume(uint v) { lock (lk) { vol = (v & 0xFFFF) / 65535f; } }
    public static void Bed(string file, float gain) {
      short[] x = Load(file);
      lock (lk) { bed = x.Length > 0 ? x : null; bedPos = 0; bedGain = gain; bedFadeLen = 0; }
    }
    public static void BedFade(int ms) {
      lock (lk) { if (bed != null && bedFadeLen == 0) { bedFadeLen = bedFadeLeft = Math.Max(1, ms * RATE / 1000); } }
    }
    public static bool Busy { get { lock (lk) { return clip != null; } } }

    static bool Open() {
      Fmt f = new Fmt();
      f.tag = 1; f.ch = 1; f.rate = RATE; f.bps = RATE * 2; f.align = 2; f.bits = 16; f.extra = 0;
      IntPtr h;
      int r = waveOutOpen(out h, 0xFFFFFFFF, ref f, ev.SafeWaitHandle.DangerousGetHandle(), IntPtr.Zero, 0x50000);
      if (r != 0) { Error = "waveOutOpen error " + r; return false; }
      dev = h;
      nextBuf = 0;
      for (int i = 0; i < NBUF; i++) {
        if (hdrs[i] == IntPtr.Zero) {
          Hdr w = new Hdr();
          w.data = Marshal.AllocHGlobal(BUF * 2); w.len = BUF * 2;
          hdrs[i] = Marshal.AllocHGlobal(hsize);
          Marshal.StructureToPtr(w, hdrs[i], false);
        }
        Marshal.WriteInt32(hdrs[i], flagsAt, 0);
        r = waveOutPrepareHeader(dev, hdrs[i], hsize);
        if (r != 0) { Error = "waveOutPrepareHeader error " + r; return false; }
      }
      for (int i = 0; i < NBUF; i++) if (!Queue(i)) return false;
      return true;
    }

    static bool Queue(int i) {
      Fill(tmp);
      Marshal.Copy(tmp, 0, Marshal.ReadIntPtr(hdrs[i]), BUF);
      int fl = Marshal.ReadInt32(hdrs[i], flagsAt);
      Marshal.WriteInt32(hdrs[i], flagsAt, fl & ~1); // clear WHDR_DONE
      int r = waveOutWrite(dev, hdrs[i], hsize);
      if (r != 0) { Error = "waveOutWrite error " + r; return false; }
      return true;
    }

    static void Close() {
      lock (lk) { clip = null; fadeLen = 0; } // a line meant for a device that went away is dropped, not played late
      if (dev == IntPtr.Zero) return;
      waveOutReset(dev);
      for (int i = 0; i < NBUF; i++) if (hdrs[i] != IntPtr.Zero) waveOutUnprepareHeader(dev, hdrs[i], hsize);
      waveOutClose(dev);
      dev = IntPtr.Zero;
    }

    static void Run() {
      while (true) {
        try {
          if (dev == IntPtr.Zero) {
            // the device went away (headphones off, output changed): try again every second
            Thread.Sleep(1000);
            if (!Open()) { Close(); }
            continue;
          }
          ev.WaitOne(40);
          // refill finished buffers in the order they were queued
          for (int n = 0; n < NBUF; n++) {
            if ((Marshal.ReadInt32(hdrs[nextBuf], flagsAt) & 1) == 0) break;
            if (!Queue(nextBuf)) { Close(); break; }
            nextBuf = (nextBuf + 1) % NBUF;
          }
        } catch (Exception e) { Error = e.Message; Close(); }
      }
    }

    internal static void Fill(short[] b) {
      lock (lk) {
        for (int i = 0; i < b.Length; i++) {
          int s = 0;
          float v = 0f;
          if (clip != null) {
            float g = vol * clipGain;
            if (fadeLen > 0) {
              g *= (float)fadeLeft / fadeLen;
              if (--fadeLeft <= 0) { clip = null; fadeLen = 0; }
            }
            if (clip != null) {
              v = clip[pos] * g;
              s = (int)v;
              if (++pos >= clip.Length) clip = null;
            }
          }
          if (tail != null) {
            float tv = tail[tailPos] * tailVol * TAIL_GAIN * tailLeft / tailLen;
            v += tv; s += (int)tv;
            if (++tailPos >= tail.Length || --tailLeft <= 0) tail = null;
          }
          // the reverb: runs on between lines too, so a line rings out in the room
          if (reverb > 0f) {
            s += (int)(rOut[rPos] * reverb);
            rIn[RB + rPos] = v;
            if (++rPos >= RB) { rPos = 0; ReverbBlock(); }
          }
          // the crowd: down to 60% while a caster talks, back up in about a twentieth of a second
          duck += ((clip != null ? 0.6f : 1f) - duck) * 0.0008f;
          if (bed != null) {
            float bg = bedGain * duck;
            if (bedFadeLen > 0) {
              bg *= (float)bedFadeLeft / bedFadeLen;
              if (--bedFadeLeft <= 0) { bed = null; bedFadeLen = 0; }
            }
            if (bed != null) {
              s += (int)(bed[bedPos] * bg);
              if (++bedPos >= bed.Length) bed = null;
            }
          }
          seed = seed * 1664525u + 1013904223u;
          s += (int)(seed >> 31) * 2 - 1;
          b[i] = (short)(s > 32767 ? 32767 : (s < -32768 ? -32768 : s));
        }
      }
    }

    // 16-bit PCM WAV, any rate or channel count, to 24 kHz mono
    internal static short[] Load(string file) {
      byte[] d = File.ReadAllBytes(file);
      if (d.Length < 12 || System.Text.Encoding.ASCII.GetString(d, 0, 4) != "RIFF") throw new Exception("not a WAV file: " + file);
      int ch = 1, rate = RATE, bits = 16, at = 12, dataAt = -1, dataLen = 0;
      while (at + 8 <= d.Length) {
        string id = System.Text.Encoding.ASCII.GetString(d, at, 4);
        int len = BitConverter.ToInt32(d, at + 4);
        if (id == "fmt ") { ch = BitConverter.ToInt16(d, at + 10); rate = BitConverter.ToInt32(d, at + 12); bits = BitConverter.ToInt16(d, at + 22); }
        else if (id == "data") { dataAt = at + 8; dataLen = (len <= 0 || len > d.Length - dataAt) ? d.Length - dataAt : len; break; }
        if (len < 0) break;
        at += 8 + len + (len & 1);
      }
      if (dataAt < 0 || bits != 16 || ch < 1 || rate < 1000) throw new Exception("unsupported WAV: " + file);
      int n = dataLen / 2 / ch;
      float[] mono = new float[n];
      for (int i = 0; i < n; i++) {
        int sum = 0;
        for (int c = 0; c < ch; c++) sum += BitConverter.ToInt16(d, dataAt + (i * ch + c) * 2);
        mono[i] = sum / (float)ch;
      }
      if (rate == RATE) { short[] o = new short[n]; for (int i = 0; i < n; i++) o[i] = (short)mono[i]; return o; }
      int m = (int)((long)n * RATE / rate);
      short[] r = new short[m];
      for (int i = 0; i < m; i++) {
        double p = (double)i * rate / RATE; int k = (int)p; double fr = p - k;
        float a = mono[Math.Min(k, n - 1)], b = mono[Math.Min(k + 1, n - 1)];
        r[i] = (short)(a + (b - a) * fr);
      }
      return r;
    }
  }
}`;

// Reads the C# above from stdin (up to a "#END-CS" line), then plays what Node sends:
// PLAY <base64 path> | STOP | FADE <ms> <vol> | VOL <packed vol>. If the stream can't start
// (or config.json says audio: basic) it falls back to the old one-SoundPlayer-per-line path.
const PS_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$src = New-Object System.Text.StringBuilder
while ($true) { $l = [Console]::In.ReadLine(); if ($l -eq $null -or $l -eq '#END-CS') { break }; [void]$src.AppendLine($l) }
$stream = $false; $why = 'audio is set to basic in config.json'
if ($src.Length -gt 0) {
  try {
    Add-Type -TypeDefinition $src.ToString() -Language CSharp -ErrorAction Stop
    $stream = [Casters.Audio]::Start()
    if (-not $stream) { $why = [Casters.Audio]::Error }
  } catch { $why = $_.Exception.Message }
}
if (-not $stream) {
  try { Add-Type -Name WinMM -Namespace Casters -MemberDefinition '[DllImport("winmm.dll")] public static extern int waveOutSetVolume(System.IntPtr h, uint v);' } catch {}
  $p = New-Object System.Media.SoundPlayer
}
if ($stream) { [Console]::Out.WriteLine('READY stream') } else { [Console]::Out.WriteLine('READY basic ' + ($why -replace '[\r\n]+', ' ')) }
[Console]::Out.Flush()
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($line -eq $null) { break }
  try {
    if ($line -eq 'STOP') {
      if ($stream) { [Casters.Audio]::Stop() } else { $p.Stop() }
    } elseif ($line.StartsWith('FADE ')) {
      # FADE <ms> <volume 0-65535>: fade the line out, then stop
      $a = $line.Substring(5).Split(' '); $ms = [int]$a[0]
      if ($stream) { [Casters.Audio]::Fade($ms) } else {
        $v = [double]$a[1]; $n = 10
        for ($i = $n - 1; $i -ge 0; $i--) {
          $c = [double][math]::Round($v * $i / $n)
          [void][Casters.WinMM]::waveOutSetVolume([IntPtr]::Zero, [uint32]($c * 65536 + $c))
          Start-Sleep -Milliseconds ([int]($ms / $n))
        }
        $p.Stop()
      }
    } elseif ($line.StartsWith('VOL ')) {
      if ($stream) { [Casters.Audio]::Volume([uint32]$line.Substring(4)) } else { [void][Casters.WinMM]::waveOutSetVolume([IntPtr]::Zero, [uint32]$line.Substring(4)) }
    } elseif ($line.StartsWith('BED ')) {
      # BED <gain 0-1000> <base64 path>: the crowd, under the casters (the steady stream only)
      $a = $line.Substring(4).Split(' ')
      $f = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($a[1]))
      if ($stream) { [Casters.Audio]::Bed($f, [float]([int]$a[0] / 1000.0)) }
    } elseif ($line.StartsWith('REVERB ')) {
      # REVERB <level 0-1000> <base64 path of the room's impulse response>: the casters' reverb (0 = off)
      $a = $line.Substring(7).Split(' ')
      $f = $(if ($a.Length -gt 1) { [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($a[1])) } else { '' })
      if ($stream) { [Casters.Audio]::SetReverb($f, [float]([int]$a[0] / 1000.0)) }
    } elseif ($line.StartsWith('BEDFADE ')) {
      if ($stream) { [Casters.Audio]::BedFade([int]$line.Substring(8)) }
    } elseif ($line.StartsWith('GAIN ')) {
      # GAIN <x1000>: the next line's own gain (its level and mood)
      if ($stream) { [Casters.Audio]::Gain([float]([int]$line.Substring(5) / 1000.0)) }
    } elseif ($line.StartsWith('OVER ')) {
      # OVER <ms> <base64 path>: the other caster talks over this one (what's playing trails off)
      $a = $line.Substring(5).Split(' ')
      $f = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($a[1]))
      if ($stream) { [Casters.Audio]::PlayOver($f, [int]$a[0]) } else { $p.SoundLocation = $f; $p.Load(); $p.Play() }
    } elseif ($line.StartsWith('PLAY ')) {
      $f = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($line.Substring(5)))
      if ($stream) { [Casters.Audio]::Play($f) } else { $p.SoundLocation = $f; $p.Load(); $p.Play() }
    }
  } catch { [Console]::Out.WriteLine('ERR ' + $_.Exception.Message); [Console]::Out.Flush() }
}
`;

class WindowsPlayer {
  constructor(log, basic) { this.log = log; this.basic = !!basic; this.latencyMs = 0; }
  start(volume) {
    return new Promise((resolve) => {
      const enc = Buffer.from(PS_SCRIPT, 'utf16le').toString('base64');
      this.ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', enc],
        { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
      let ok = false, pending = '';
      const done = (v) => { if (!ok) { ok = true; resolve(v); } };
      this.ps.stdout.setEncoding('utf8');
      this.ps.stdout.on('data', (d) => {
        pending += d;
        const lines = pending.split(/\r?\n/);
        pending = lines.pop();
        for (const l of lines) {
          if (l.startsWith('READY')) {
            this.mode = l.startsWith('READY stream') ? 'stream' : 'basic';
            // the stream keeps about 120 ms queued: a line ends that much after it was sent
            this.latencyMs = this.mode === 'stream' ? 120 : 0;
            if (this.mode === 'basic' && !this.basic) this.log(`Audio: using the basic player (${l.slice(12).trim() || 'the audio stream could not start'}). The first word of a line can get cut on Bluetooth headphones.`);
            done(true);
          } else if (l.startsWith('ERR ')) this.log(`Audio: ${l.slice(4)}`);
        }
      });
      this.ps.on('error', (e) => { this.log(`Audio player could not start: ${e.message}`); done(false); });
      this.ps.on('exit', () => { this.ps = null; done(false); });
      this.ps.stdin.on('error', () => {});
      this.ps.stdin.write((this.basic ? '' : CS_SOURCE.replace(/\r?\n/g, '\r\n') + '\r\n') + '#END-CS\r\n');
      setTimeout(() => done(!!this.ps), 20000);
    }).then((ok) => { if (ok) this.setVolume(volume); return ok; });
  }
  send(line) { if (this.ps && this.ps.stdin.writable) this.ps.stdin.write(line + '\r\n'); }
  level(pct) { return Math.max(0, Math.min(0xffff, Math.round((Math.max(0, Math.min(100, pct)) / 100) * 0xffff))); }
  setVolume(pct) {
    const v = this.level(pct);
    this.send(`VOL ${(v * 0x10000 + v) >>> 0}`);
  }
  fade(ms, pct) { this.send(`FADE ${Math.round(ms)} ${this.level(pct)}`); }
  play(file) { this.send('PLAY ' + Buffer.from(file, 'utf8').toString('base64')); }
  gain(g) { this.send(`GAIN ${Math.round(Math.max(0, Math.min(8, g)) * 1000)}`); }
  over(file, ms) { this.send(`OVER ${Math.round(ms)} ` + Buffer.from(file, 'utf8').toString('base64')); }
  stop() { this.send('STOP'); }
  // the crowd (2.5): only the steady stream can play it under the casters
  get canBed() { return this.mode === 'stream'; }
  bed(file, gain) { this.send(`BED ${Math.round(Math.max(0, Math.min(1, gain)) * 1000)} ` + Buffer.from(file, 'utf8').toString('base64')); }
  bedFade(ms) { this.send(`BEDFADE ${Math.round(ms)}`); }
  reverb(file, wet) { this.send(`REVERB ${Math.round(Math.max(0, Math.min(1, wet)) * 1000)} ` + Buffer.from(file, 'utf8').toString('base64')); }
  close() { try { this.ps && this.ps.kill(); } catch (e) {} }
}

class CommandPlayer { // Linux/macOS dev builds: aplay / afplay if present
  constructor(cmd, log) { this.cmd = cmd; this.log = log; }
  async start() { return true; }
  play(file) { this.stop(); this.proc = spawn(this.cmd, [file], { stdio: 'ignore' }); this.proc.on('error', () => {}); }
  stop() { try { this.proc && this.proc.kill(); } catch (e) {} this.proc = null; }
  setVolume() {}
  close() { this.stop(); }
}

class NullPlayer { async start() { return true; } play() {} stop() {} setVolume() {} close() {} }

// 2.5: the room the casters' reverb is in (made by tools/make_reverb.py), and how loud the
// reverb is at 100%: the room's answer then carries about as much as the voice itself
const ROOM_IR = path.join(__dirname, 'room', 'arena.wav');
const REVERB_GAIN = 0.75;
// a line talked over carries on this loud under the other caster, then trails off (2.5)
const TAIL_GAIN = 0.6;

function readMonoWav(file) {
  try {
    const b = fs.readFileSync(file);
    let o = 12, data = null;
    while (o + 8 <= b.length) { const id = b.toString('ascii', o, o + 4), n = b.readUInt32LE(o + 4); if (id === 'data') { data = b.subarray(o + 8, o + 8 + n); break; } o += 8 + n + (n & 1); }
    if (!data) return null;
    const x = new Float32Array(data.length >> 1);
    for (let i = 0; i < x.length; i++) x[i] = data.readInt16LE(i * 2);
    return x;
  } catch (e) { return null; }
}

// the casters' voice through the room, for recordings: the stream's convolution (above, in C#)
// done in one go. The impulse response is scaled to unit energy, as the stream does.
function convolve(x, ir) {
  let e = 0; for (const v of ir) e += v * v;
  const g = 1 / Math.sqrt(e || 1);
  let N = 1; while (N < ir.length * 2) N <<= 1;
  const B = N - ir.length + 1;
  const fft = (re, im, inv) => {
    for (let i = 1, j = 0; i < N; i++) { let bit = N >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
    for (let size = 2; size <= N; size <<= 1) {
      const ang = ((inv ? 2 : -2) * Math.PI) / size, wr = Math.cos(ang), wi = Math.sin(ang);
      for (let i = 0; i < N; i += size) {
        let cr = 1, ci = 0;
        for (let k = 0; k < size / 2; k++) {
          const a = i + k, b = a + size / 2, tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
          re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
          const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
        }
      }
    }
  };
  const hr = new Float64Array(N), hi = new Float64Array(N);
  for (let i = 0; i < ir.length; i++) hr[i] = ir[i] * g;
  fft(hr, hi, false);
  const out = new Float32Array(x.length);
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let s = 0; s < x.length; s += B) {
    re.fill(0); im.fill(0);
    for (let i = 0; i < B && s + i < x.length; i++) re[i] = x[s + i];
    fft(re, im, false);
    for (let k = 0; k < N; k++) { const r = re[k] * hr[k] - im[k] * hi[k]; im[k] = re[k] * hi[k] + im[k] * hr[k]; re[k] = r; }
    fft(re, im, true);
    for (let i = 0; i < N && s + i < x.length; i++) out[s + i] += re[i] / N;
  }
  return out;
}

// Wraps a device player; tracks timing; optionally records a mix of the session.
class Player {
  constructor({ log, recordFile, silent, basicAudio }) {
    this.log = log;
    this.recordFile = recordFile;
    this.clips = [];
    this.t0 = Date.now();
    if (silent) this.dev = new NullPlayer();
    else if (process.platform === 'win32') this.dev = new WindowsPlayer(log, basicAudio);
    else {
      const cmd = process.platform === 'darwin' ? 'afplay' : 'aplay';
      const has = spawnSync('which', [cmd]).status === 0;
      this.dev = has ? new CommandPlayer(cmd, log) : new NullPlayer();
    }
    this.current = null;
  }

  // how long after play() a line is heard (the steady stream keeps a little queued)
  get latencyMs() { return (this.dev && this.dev.latencyMs) || 0; }

  async start(volume) {
    this.volume = volume;
    const ok = await this.dev.start(volume);
    if (!ok) { this.log('Could not start audio playback. Lines will be logged only.'); this.dev = new NullPlayer(); }
    return ok;
  }
  setVolume(v) { this.volume = v; this.dev.setVolume(v); }

  // 2.5: the crowd, under the casters. gain: 0-1 of the casters' own volume
  get canCrowd() { return !!(this.dev && this.dev.canBed) || !!this.recordFile; }
  crowd(file, gain) {
    const g = Math.max(0, Math.min(1, gain)) * (this.volume / 100);
    if (this.dev && this.dev.canBed) this.dev.bed(file, g);
    this.beds = this.beds || [];
    this.beds.push({ file, at: Date.now() - this.t0, gain: Math.max(0, Math.min(1, gain)) });
  }
  // 2.5: the casters' reverb, 0-1 (0 = off): their mics through the arena's PA, in the room
  reverb(level) {
    this.reverbLevel = Math.max(0, Math.min(1, level || 0));
    const wet = this.reverbLevel * REVERB_GAIN;
    if (this.dev && this.dev.canBed) this.dev.reverb(ROOM_IR, wet);
    this.reverbs = this.reverbs || [];
    this.reverbs.push({ at: Date.now() - this.t0, wet });
  }
  crowdFade(ms) {
    if (this.dev && this.dev.canBed) this.dev.bedFade(ms);
    const b = this.beds && this.beds[this.beds.length - 1];
    if (b && !b.fadeAt) { b.fadeAt = Date.now() - this.t0; b.fadeMs = ms; }
  }

  // resolves when the clip has finished (or was stopped). Waits for a fade-out to finish first.
  play(clip) {
    this.stop();
    const wait = Math.max(0, (this.fadeUntil || 0) - Date.now());
    if (!wait) return this.begin(clip);
    const token = (this.pending = {});
    return new Promise((r) => setTimeout(r, wait)).then(() => (this.pending === token ? this.begin(clip) : false));
  }
  // 2.5: the other caster talks over the line that's playing: it trails off under this one over
  // ms (on the steady stream; anywhere else it's simply stopped)
  playOver(clip, ms = 600) {
    const c = this.current;
    if (!c || !this.dev.canBed || !this.dev.over) return this.play(clip);
    this.pending = null; this.current = null;
    clearTimeout(c.timer);
    const played = Date.now() - this.t0 - c.rec.at;
    if (played + ms < c.rec.ms) { c.rec.ms = played + ms; c.rec.fade = ms; c.rec.tail = TAIL_GAIN; }
    c.resolve(false);
    return this.begin(clip, ms);
  }
  begin(clip, overMs = 0) {
    this.pending = null;
    const gain = clip.gain || 1;
    if (this.dev.canBed && this.dev.gain) {
      // the steady stream: the line's gain goes with the line (a line trailing off keeps its own)
      if (this.devVolume !== this.volume) { this.dev.setVolume(this.volume); this.devVolume = this.volume; }
      if (gain !== this.lastGain) { this.dev.gain(gain); this.lastGain = gain; }
      if (overMs) this.dev.over(clip.file, overMs); else this.dev.play(clip.file);
    } else {
      // (talking over: the new line starts first, so the one trailing off keeps its own volume)
      if (overMs) this.dev.over(clip.file, overMs);
      if (gain !== this.lastGain) { this.dev.setVolume(this.volume * Math.min(1, gain)); this.lastGain = gain; }
      if (!overMs) this.dev.play(clip.file);
    }
    const rec = { file: clip.file, at: Date.now() - this.t0, ms: clip.ms, gain };
    this.clips.push(rec);
    return new Promise((resolve) => {
      const timer = setTimeout(() => { this.current = null; resolve(true); }, clip.ms + 40 + (this.dev.latencyMs || 0));
      this.current = { rec, timer, resolve };
    });
  }
  stop() {
    this.pending = null;
    if (!this.current) return;
    const c = this.current; this.current = null;
    clearTimeout(c.timer);
    c.rec.ms = Math.min(c.rec.ms, Date.now() - this.t0 - c.rec.at);
    this.dev.stop();
    c.resolve(false);
  }
  // fade the playing line out over ms, then stop it; the next play() starts after the fade
  fadeOut(ms) {
    this.pending = null;
    if (!this.current) return;
    const c = this.current; this.current = null;
    clearTimeout(c.timer);
    const played = Date.now() - this.t0 - c.rec.at;
    if (played + ms < c.rec.ms) { c.rec.ms = played + ms; c.rec.fade = ms; }
    if (this.dev.fade) {
      this.dev.fade(ms, this.volume * (this.lastGain || 1));
      this.lastGain = undefined; // the fade leaves the volume at zero: set it again for the next line
      this.fadeUntil = Date.now() + ms + 30;
    } else this.dev.stop();
    c.resolve(false);
  }
  get playing() { return !!this.current; }

  close() {
    this.stop();
    this.dev.close();
    if (this.recordFile && this.clips.length) this.writeRecording();
  }
  writeRecording() {
    const sr = 24000;
    const end = Math.max(...this.clips.map((c) => c.at + c.ms)) + 500;
    const mix = new Float32Array(Math.ceil((end / 1000) * sr));
    for (const c of this.clips) {
      const buf = fs.readFileSync(c.file);
      const n = Math.min((buf.length - 44) / 2, Math.round((c.ms / 1000) * sr));
      const off = Math.round((c.at / 1000) * sr);
      const g = c.gain || 1;
      const fadeN = c.fade ? Math.round((c.fade / 1000) * sr) : 0;
      for (let i = 0; i < n && off + i < mix.length; i++) {
        const f = fadeN && i > n - fadeN ? ((n - i) / fadeN) * (c.tail || 1) : 1;
        mix[off + i] += (buf.readInt16LE(44 + i * 2) / 32768) * g * f;
      }
    }
    // the casters' reverb, the way the live stream does it (2.5)
    if (this.reverbs && this.reverbs.some((r) => r.wet > 0)) {
      const at = new Float32Array(mix.length);
      let k = 0, cur = 0;
      for (let i = 0; i < mix.length; i++) {
        while (k < this.reverbs.length && (this.reverbs[k].at / 1000) * sr <= i) cur = this.reverbs[k++].wet;
        at[i] = cur;
      }
      const ir = readMonoWav(ROOM_IR);
      if (ir) { const r = convolve(mix, ir); for (let i = 0; i < mix.length; i++) mix[i] += r[i] * at[i]; }
    }
    // the crowd, ducked under the casters the way the live stream does it (2.5)
    if (this.beds && this.beds.length) {
      const talking = new Uint8Array(mix.length);
      for (const c of this.clips) {
        const a = Math.round((c.at / 1000) * sr), b = Math.min(mix.length, a + Math.round((c.ms / 1000) * sr));
        for (let i = a; i < b; i++) talking[i] = 1;
      }
      for (const [k, bd] of this.beds.entries()) {
        let x;
        try { x = fs.readFileSync(bd.file); } catch (e) { continue; }
        const off = Math.round((bd.at / 1000) * sr);
        const next = this.beds[k + 1];
        const stopAt = next ? Math.round((next.at / 1000) * sr) : Infinity; // a new crowd sound replaces this one
        const fadeA = bd.fadeAt ? Math.round((bd.fadeAt / 1000) * sr) : Infinity, fadeN = bd.fadeMs ? Math.round((bd.fadeMs / 1000) * sr) : 1;
        const n = (x.length - 44) / 2;
        let duck = 1;
        for (let i = 0; i < n && off + i < mix.length && off + i < stopAt; i++) {
          const t = off + i;
          duck += ((talking[t] ? 0.6 : 1) - duck) * 0.0008;
          const f = t >= fadeA ? Math.max(0, 1 - (t - fadeA) / fadeN) : 1;
          if (!f) break;
          mix[t] += (x.readInt16LE(44 + i * 2) / 32768) * bd.gain * duck * f;
        }
      }
    }
    const { wavBuffer } = require('./tts');
    fs.writeFileSync(this.recordFile, wavBuffer(mix, sr));
    this.log(`Recording saved: ${this.recordFile}`);
  }
}

module.exports = { Player };
