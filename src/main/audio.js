'use strict';

/**
 * Listens to the system audio output level (Windows Core Audio IAudioMeterInformation,
 * through koffi COM calls) so the panda can dance whenever music plays — from a
 * browser, Spotify, a local player, anything. Only the peak level is read; no audio
 * is recorded or stored.
 */

function guid(str) {
  const h = str.replace(/[{}-]/g, '');
  const b = [];
  for (let i = 16; i < 32; i += 2) b.push(parseInt(h.slice(i, i + 2), 16));
  return {
    Data1: parseInt(h.slice(0, 8), 16),
    Data2: parseInt(h.slice(8, 12), 16),
    Data3: parseInt(h.slice(12, 16), 16),
    Data4: b
  };
}

function createAudioMeter() {
  if (process.platform !== 'win32') return { available: false, peak: () => 0, dispose() {} };
  try {
    // eslint-disable-next-line global-require
    const koffi = require('koffi');
    const ole32 = koffi.load('ole32.dll');
    const GUID = koffi.struct('PANDA_GUID', { Data1: 'uint32_t', Data2: 'uint16_t', Data3: 'uint16_t', Data4: koffi.array('uint8_t', 8) });
    const CoInitializeEx = ole32.func('long __stdcall CoInitializeEx(void *reserved, uint32_t coinit)');
    const CoCreateInstance = ole32.func('long __stdcall CoCreateInstance(const PANDA_GUID *clsid, void *outer, uint32_t ctx, const PANDA_GUID *iid, _Out_ void **ppv)');

    const CLSID_MMDeviceEnumerator = guid('BCDE0395-E52F-467C-8E3D-C4579291692E');
    const IID_IMMDeviceEnumerator = guid('A95664D2-9614-4F35-A746-DE8DB63617E6');
    const IID_IAudioMeterInformation = guid('C02216F6-8C67-4B5B-9D00-D008E73E0064');
    const CLSCTX_ALL = 0x17;

    const GetDefaultAudioEndpoint = koffi.proto('long __stdcall PandaGetDefaultAudioEndpoint(void *self, int flow, int role, _Out_ void **device)');
    const Activate = koffi.proto('long __stdcall PandaActivate(void *self, const PANDA_GUID *iid, uint32_t ctx, void *params, _Out_ void **iface)');
    const GetPeakValue = koffi.proto('long __stdcall PandaGetPeakValue(void *self, _Out_ float *peak)');
    const Release = koffi.proto('uint32_t __stdcall PandaRelease(void *self)');

    const method = (obj, index) => {
      const vtbl = koffi.decode(obj, 'void *');
      return koffi.decode(vtbl, index * koffi.sizeof('void *'), 'void *');
    };

    CoInitializeEx(null, 0x2); // COINIT_APARTMENTTHREADED (already initialised by Electron is fine)
    let enumerator = null;
    let meter = null;
    let device = null;

    const open = () => {
      const out = [null];
      if (!enumerator) {
        if (CoCreateInstance(CLSID_MMDeviceEnumerator, null, CLSCTX_ALL, IID_IMMDeviceEnumerator, out) !== 0 || !out[0]) return false;
        enumerator = out[0];
      }
      const dev = [null];
      // eRender = 0, eMultimedia = 1
      if (koffi.call(method(enumerator, 4), GetDefaultAudioEndpoint, enumerator, 0, 1, dev) !== 0 || !dev[0]) return false;
      device = dev[0];
      const m = [null];
      if (koffi.call(method(device, 3), Activate, device, IID_IAudioMeterInformation, CLSCTX_ALL, null, m) !== 0 || !m[0]) return false;
      meter = m[0];
      return true;
    };

    const closeDevice = () => {
      try { if (meter) koffi.call(method(meter, 2), Release, meter); } catch { /* ignore */ }
      try { if (device) koffi.call(method(device, 2), Release, device); } catch { /* ignore */ }
      meter = null;
      device = null;
    };

    let failures = 0;
    let reopenAt = 0;
    return {
      available: true,
      /** Current output peak 0..1 (default playback device). */
      peak() {
        const now = Date.now();
        if (!meter) {
          if (now < reopenAt) return 0;
          if (!open()) { reopenAt = now + 5000; closeDevice(); return 0; }
        }
        const v = [0];
        const hr = koffi.call(method(meter, 3), GetPeakValue, meter, v);
        if (hr !== 0) {
          // Default device changed or was unplugged: reopen later.
          failures++;
          closeDevice();
          reopenAt = now + 1000;
          return 0;
        }
        failures = 0;
        // Re-resolve the default device every ~30 s in case the user switched outputs.
        if (now > (this.lastRefresh || 0) + 30000) {
          this.lastRefresh = now;
          closeDevice();
        }
        return Math.max(0, Math.min(1, v[0]));
      },
      dispose() {
        closeDevice();
        try { if (enumerator) koffi.call(method(enumerator, 2), Release, enumerator); } catch { /* ignore */ }
        enumerator = null;
      }
    };
  } catch (err) {
    return { available: false, error: String(err && err.message), peak: () => 0, dispose() {} };
  }
}

/**
 * Turns a stream of peak samples (~20 Hz) into "music playing" + tempo.
 * Music = sustained sound for a few seconds; tempo from onset intervals.
 */
class MusicDetector {
  constructor() {
    this.reset();
  }

  reset() {
    this.env = 0;
    this.fast = 0;
    this.slow = 0;
    this.soundFor = 0;
    this.silentFor = 0;
    this.playing = false;
    this.onsets = [];
    this.lastOnset = 0;
    this.bpm = 112;
  }

  /**
   * @param {number} peak 0..1
   * @param {number} dt seconds since last sample
   * @param {number} sensitivity 0..100
   * @param {number} t timestamp seconds
   */
  push(peak, dt, sensitivity, t) {
    const threshold = 0.06 - (sensitivity / 100) * 0.05; // 0.06 .. 0.01
    this.fast += (peak - this.fast) * Math.min(1, dt * 12);
    this.slow += (peak - this.slow) * Math.min(1, dt * 1.5);
    this.env = this.slow;
    if (this.slow > threshold) {
      this.soundFor += dt;
      this.silentFor = 0;
    } else {
      this.silentFor += dt;
      if (this.silentFor > 1.5) this.soundFor = 0;
    }
    // Onset: fast envelope jumps clearly above the slow one.
    if (this.fast > this.slow * 1.35 + 0.01 && t - this.lastOnset > 0.28) {
      if (this.lastOnset) {
        const iv = t - this.lastOnset;
        if (iv < 1.2) this.onsets.push(iv);
        if (this.onsets.length > 16) this.onsets.shift();
      }
      this.lastOnset = t;
    }
    if (this.onsets.length >= 4) {
      const sorted = this.onsets.slice().sort((a, b) => a - b);
      let iv = sorted[Math.floor(sorted.length / 2)];
      while (iv < 0.4) iv *= 2;
      while (iv > 0.8) iv /= 2;
      this.bpm = Math.round(60 / iv);
    }
    const was = this.playing;
    if (!this.playing && this.soundFor > 2.5) this.playing = true;
    if (this.playing && this.silentFor > 3) this.playing = false;
    return { playing: this.playing, changed: was !== this.playing, level: Math.min(1, this.slow * 4), bpm: this.bpm };
  }
}

module.exports = { createAudioMeter, MusicDetector };
