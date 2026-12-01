// Sound, made with the browser's WebAudio. No audio files to download, so the
// game stays small and works offline. Browsers only allow sound after the
// player has touched the page, so the AudioContext is created on first use.

export function createAudio() {
  let ctx = null;
  let master = null;
  let motor = null;
  let enabled = true;

  const ensure = () => {
    if (!ctx) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return false;
      ctx = new Ctor();
      master = ctx.createGain();
      master.gain.value = enabled ? 0.5 : 0;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return true;
  };

  const tone = (freq, start, length, type = 'sine', volume = 0.25, slideTo = null) => {
    const t = ctx.currentTime + start;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + length);
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + length);
    osc.connect(gain).connect(master);
    osc.start(t);
    osc.stop(t + length + 0.02);
  };

  const SOUNDS = {
    click: () => tone(520, 0, 0.06, 'square', 0.12),
    pickup: () => { tone(440, 0, 0.1, 'triangle'); tone(660, 0.1, 0.15, 'triangle'); },
    drop: () => { tone(660, 0, 0.1, 'triangle'); tone(440, 0.1, 0.18, 'triangle'); },
    coin: () => { tone(988, 0, 0.08, 'square', 0.15); tone(1319, 0.08, 0.22, 'square', 0.15); },
    deny: () => tone(180, 0, 0.18, 'sawtooth', 0.18),
    warn: () => { tone(740, 0, 0.1, 'square', 0.12); tone(740, 0.18, 0.1, 'square', 0.12); },
    crash: () => tone(160, 0, 0.6, 'sawtooth', 0.35, 40),
    win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.1, 0.25, 'triangle', 0.2)),
  };

  return {
    play(name) {
      if (!enabled || !ensure()) return;
      SOUNDS[name]?.();
    },
    // Motor hum: pitch follows how hard the drone is working.
    motor(on, load = 0) {
      if (!enabled || !ensure()) return;
      if (on && !motor) {
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        filter.type = 'lowpass';
        filter.frequency.value = 600;
        gain.gain.value = 0.04;
        osc.connect(filter).connect(gain).connect(master);
        osc.start();
        motor = { osc, gain };
      }
      if (motor) {
        motor.osc.frequency.setTargetAtTime(70 + load * 60, ctx.currentTime, 0.1);
        motor.gain.gain.setTargetAtTime(on ? 0.035 + load * 0.02 : 0, ctx.currentTime, 0.1);
        if (!on) { const m = motor; motor = null; setTimeout(() => m.osc.stop(), 400); }
      }
    },
    setEnabled(value) {
      enabled = value;
      if (master) master.gain.value = value ? 0.5 : 0;
      if (!value && motor) { motor.osc.stop(); motor = null; }
    },
    get enabled() { return enabled; },
  };
}
