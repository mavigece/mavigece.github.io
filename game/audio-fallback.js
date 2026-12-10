/* Keep game controls usable when the browser blocks or lacks Web Audio. */
(() => {
  const NativeAudioContext = window.AudioContext || window.webkitAudioContext;

  class SilentAudioContext {
    constructor() {
      this.currentTime = 0;
      this.sampleRate = 44100;
      this.destination = {};
    }
    createOscillator() {
      return {
        type: 'sine',
        frequency: { setValueAtTime() {} },
        connect() {}, start() {}, stop() {}
      };
    }
    createGain() {
      return {
        gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect() {}
      };
    }
    createBuffer(_channels, length) {
      const data = new Float32Array(length);
      return { getChannelData: () => data };
    }
    createBufferSource() {
      return { buffer: null, connect() {}, start() {} };
    }
    createBiquadFilter() {
      return { type: 'lowpass', frequency: { value: 0 }, connect() {} };
    }
  }

  // Preserve real audio when available; fall back to silent audio if the
  // browser throws while constructing AudioContext (common in restricted browsers).
  window.AudioContext = function SafeAudioContext() {
    if (NativeAudioContext) {
      try {
        return new NativeAudioContext();
      } catch (_) {
        // Continue without sound rather than preventing the game from starting.
      }
    }
    return new SilentAudioContext();
  };
  window.AudioContext.prototype = NativeAudioContext
    ? NativeAudioContext.prototype
    : SilentAudioContext.prototype;
})();
