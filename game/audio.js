// audio.js — all sound is synthesised with WebAudio, no audio files: an engine
// hum that follows speed, a skid hiss, countdown beeps and a finish fanfare.
// Everything is guarded: if the browser has no audio, the game stays silent
// and keeps playing.

export function createAudio() {
  const audio = {
    ctx: null,
    engineOsc: null,
    engineOsc2: null,
    engineGain: null,
    skidGain: null,
    muted: false,
    // Created lazily on the first key press, so autoplay rules never block it.
    ensure() {
      if (audio.ctx) return true;
      try {
        const Ctor = window.AudioContext || window.webkitAudioContext;
        if (!Ctor) return false;
        audio.ctx = new Ctor();
        audio.engineGain = audio.ctx.createGain();
        audio.engineGain.gain.value = 0;
        audio.engineGain.connect(audio.ctx.destination);
        audio.engineOsc = audio.ctx.createOscillator();
        audio.engineOsc.type = "sawtooth";
        audio.engineOsc.frequency.value = 60;
        audio.engineOsc.connect(audio.engineGain);
        audio.engineOsc.start();
        audio.engineOsc2 = audio.ctx.createOscillator();
        audio.engineOsc2.type = "square";
        audio.engineOsc2.frequency.value = 30;
        const g2 = audio.ctx.createGain();
        g2.gain.value = 0.4;
        audio.engineOsc2.connect(g2);
        g2.connect(audio.engineGain);
        audio.engineOsc2.start();
        // Skid: looped noise through a band-pass, gain driven by drifting.
        const len = audio.ctx.sampleRate * 1;
        const buffer = audio.ctx.createBuffer(1, len, audio.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
        const noise = audio.ctx.createBufferSource();
        noise.buffer = buffer;
        noise.loop = true;
        const filter = audio.ctx.createBiquadFilter();
        filter.type = "bandpass";
        filter.frequency.value = 900;
        audio.skidGain = audio.ctx.createGain();
        audio.skidGain.gain.value = 0;
        noise.connect(filter);
        filter.connect(audio.skidGain);
        audio.skidGain.connect(audio.ctx.destination);
        noise.start();
      } catch {
        audio.ctx = null;
        return false;
      }
      return true;
    },
    setEngine(speedFrac, racing) {
      if (!audio.ctx || audio.muted) return;
      try {
        if (audio.ctx.state === "suspended") void audio.ctx.resume();
        const target = racing ? 0.05 + speedFrac * 0.11 : 0.0;
        audio.engineGain.gain.setTargetAtTime(target, audio.ctx.currentTime, 0.08);
        const freq = 55 + speedFrac * 165;
        audio.engineOsc.frequency.setTargetAtTime(freq, audio.ctx.currentTime, 0.06);
        audio.engineOsc2.frequency.setTargetAtTime(freq * 0.5 + 3, audio.ctx.currentTime, 0.06);
      } catch {
        // Silence is always an acceptable fallback.
      }
    },
    setSkid(amount) {
      if (!audio.ctx || audio.muted || !audio.skidGain) return;
      try {
        audio.skidGain.gain.setTargetAtTime(amount * 0.12, audio.ctx.currentTime, 0.05);
      } catch {
        // Ignore.
      }
    },
    beep(freq, when, duration = 0.12, volume = 0.2) {
      if (!audio.ctx || audio.muted) return;
      try {
        const t = audio.ctx.currentTime + when;
        const osc = audio.ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.value = freq;
        const gain = audio.ctx.createGain();
        gain.gain.setValueAtTime(0, t);
        gain.gain.linearRampToValueAtTime(volume, t + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
        osc.connect(gain);
        gain.connect(audio.ctx.destination);
        osc.start(t);
        osc.stop(t + duration + 0.05);
      } catch {
        // Ignore.
      }
    },
    countdown() {
      audio.beep(440, 0);
      audio.beep(440, 1);
      audio.beep(440, 2);
      audio.beep(880, 3, 0.4, 0.3);
    },
    fanfare() {
      const notes = [523, 659, 784, 1047];
      notes.forEach((n, i) => audio.beep(n, i * 0.14, 0.22, 0.22));
    },
    toggleMute() {
      audio.muted = !audio.muted;
      if (audio.ctx && audio.engineGain) {
        audio.engineGain.gain.value = 0;
      }
      return audio.muted;
    },
  };
  return audio;
}
