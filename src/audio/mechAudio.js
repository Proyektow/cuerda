class MechAudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.muted = false;
    this.unlocked = false;

    this.whiteBuffer = null;
    this.brownBuffer = null;
    this.rainBuffer = null;

    // Noise shutter nodes
    this.noiseSource = null;
    this.noiseFilter = null;
    this.noiseGain = null;
    this.machineryOsc1 = null;
    this.machineryOsc2 = null;
    this.machineryGain = null;
    this.currentNoiseLevel = 0;
    this.currentNoiseTexture = 'brown';
    this.currentTiltFactor = 1.0;

    // Tension strings nodes
    this.stringNodes = null;
  }

  initListeners() {
    const handleUnlock = () => {
      this.unlock();
    };
    window.addEventListener('pointerdown', handleUnlock, { passive: true });
    window.addEventListener('touchstart', handleUnlock, { passive: true });
    window.addEventListener('keydown', handleUnlock, { passive: true });
  }

  ensureContext() {
    if (this.ctx) return this.ctx;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;

    this.ctx = new AudioCtx({ latencyHint: 'interactive' });
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.9;
    this.masterGain.connect(this.ctx.destination);

    this.buildBuffers();
    return this.ctx;
  }

  unlock() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    if (!this.unlocked) {
      try {
        const silentBuf = ctx.createBuffer(1, 1, ctx.sampleRate);
        const src = ctx.createBufferSource();
        src.buffer = silentBuf;
        src.connect(this.masterGain);
        src.start(0);
        this.unlocked = true;
      } catch {
        // ignore unlock edge errors
      }
    }
    if (this.currentNoiseLevel > 0.01 && !this.noiseSource) {
      this.applyNoiseShutter();
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.9, now, 0.02);
    }
  }

  isMuted() {
    return this.muted;
  }

  vibrate(pattern) {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(pattern);
      } catch {
        // ignore desktop/unsupported vibration errors
      }
    }
  }

  crossfadeLoop(data, sr, fadeSamples = Math.floor(sr * 0.08)) {
    const len = data.length;
    for (let i = 0; i < fadeSamples; i++) {
      const alpha = i / fadeSamples;
      const head = data[i];
      const tail = data[len - fadeSamples + i];
      const blended = tail * (1 - alpha) + head * alpha;
      data[i] = blended;
    }
  }

  buildBuffers() {
    if (!this.ctx) return;
    const sr = this.ctx.sampleRate;

    // 2s white noise buffer
    const whiteLen = sr * 2;
    this.whiteBuffer = this.ctx.createBuffer(1, whiteLen, sr);
    const whiteData = this.whiteBuffer.getChannelData(0);
    for (let i = 0; i < whiteLen; i++) {
      whiteData[i] = Math.random() * 2 - 1;
    }

    // 6s authentic Brownian noise (-6 dB/octave integration)
    const brownLen = sr * 6;
    this.brownBuffer = this.ctx.createBuffer(1, brownLen, sr);
    const brownData = this.brownBuffer.getChannelData(0);
    let lastOut = 0;
    let maxAbs = 0.001;
    for (let i = 0; i < brownLen; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.02 * white) / 1.02;
      brownData[i] = lastOut;
      if (Math.abs(lastOut) > maxAbs) maxAbs = Math.abs(lastOut);
    }
    const norm = 0.55 / maxAbs;
    for (let i = 0; i < brownLen; i++) {
      brownData[i] *= norm;
    }
    this.crossfadeLoop(brownData, sr);

    // 6s Fine Rain buffer (7-stage Paul Kellet pink filter + fine droplet texture)
    const rainLen = sr * 6;
    this.rainBuffer = this.ctx.createBuffer(1, rainLen, sr);
    const rainData = this.rainBuffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < rainLen; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.04;
      b6 = white * 0.115926;
      const droplet = Math.random() > 0.996 ? (Math.random() * 2 - 1) * 0.18 : 0;
      rainData[i] = Math.max(-0.9, Math.min(0.9, pink + droplet));
    }
    this.crossfadeLoop(rainData, sr);
  }

  playRatchetClick(absOmega = 4, brakeLevel = 0) {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running' || !this.whiteBuffer) return;

    const now = ctx.currentTime;
    const speed01 = Math.min(1, absOmega / 20);

    // 12ms bandpass noise click (2200Hz - 3600Hz, damped down by magnetic brake)
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = this.whiteBuffer;
    const offset = Math.random() * 1.5;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    const baseFreq = 2350 + speed01 * 1150 - brakeLevel * 700;
    filter.frequency.setValueAtTime(Math.max(1100, baseFreq), now);
    filter.Q.setValueAtTime(3.6 + brakeLevel * 1.4, now);

    const env = ctx.createGain();
    const peak = (0.14 + speed01 * 0.11) * (1 - brakeLevel * 0.32);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.0015);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.013);

    noiseSrc.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);
    noiseSrc.start(now, offset, 0.016);

    // 8ms metallic transient
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1650 + speed01 * 450 - brakeLevel * 420, now);
    osc.frequency.exponentialRampToValueAtTime(580, now + 0.008);

    const oscEnv = ctx.createGain();
    oscEnv.gain.setValueAtTime(0.06, now);
    oscEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.009);

    osc.connect(oscEnv);
    oscEnv.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.01);
  }

  playSpringWindTick(tension01 = 0) {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const t = Math.max(0, Math.min(1, tension01));
    const freq = 1400 + t * 2200;

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.62, now + 0.016);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freq * 1.1, now);
    filter.Q.setValueAtTime(4.5, now);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.095 + t * 0.06, now + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.018);

    osc.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.02);
  }

  playEscapementBeat(parity = 0) {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running' || !this.whiteBuffer) return;

    const now = ctx.currentTime;

    // Muffled pocket-watch tick-tock (620Hz / 510Hz)
    const src = ctx.createBufferSource();
    src.buffer = this.whiteBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(parity % 2 === 0 ? 620 : 510, now);
    filter.Q.setValueAtTime(3.2, now);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.055, now + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.022);

    src.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);
    src.start(now, Math.random(), 0.025);

    // Subtle 135Hz damped thump
    const thump = ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(parity % 2 === 0 ? 142 : 128, now);
    thump.frequency.exponentialRampToValueAtTime(58, now + 0.024);

    const thumpEnv = ctx.createGain();
    thumpEnv.gain.setValueAtTime(0.042, now);
    thumpEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.025);

    thump.connect(thumpEnv);
    thumpEnv.connect(this.masterGain);
    thump.start(now);
    thump.stop(now + 0.028);
  }

  playPinDrop() {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(4100, now);
    osc.frequency.exponentialRampToValueAtTime(2400, now + 0.03);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.11, now + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);

    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  playBrassBell() {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;

    // Warm FM brass gong/bell: carrier 528Hz + inharmonic mod 1457Hz + sub 264Hz
    const carrier = ctx.createOscillator();
    carrier.type = 'sine';
    carrier.frequency.setValueAtTime(528, now);

    const mod = ctx.createOscillator();
    mod.type = 'sine';
    mod.frequency.setValueAtTime(1457, now);

    const modGain = ctx.createGain();
    modGain.gain.setValueAtTime(290, now);
    modGain.gain.exponentialRampToValueAtTime(4, now + 1.4);

    const carrierEnv = ctx.createGain();
    carrierEnv.gain.setValueAtTime(0.0001, now);
    carrierEnv.gain.linearRampToValueAtTime(0.24, now + 0.015);
    carrierEnv.gain.exponentialRampToValueAtTime(0.0001, now + 3.2);

    mod.connect(modGain);
    modGain.connect(carrier.frequency);
    carrier.connect(carrierEnv);
    carrierEnv.connect(this.masterGain);

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(264, now);
    const subEnv = ctx.createGain();
    subEnv.gain.setValueAtTime(0.0001, now);
    subEnv.gain.linearRampToValueAtTime(0.13, now + 0.02);
    subEnv.gain.exponentialRampToValueAtTime(0.0001, now + 2.6);

    sub.connect(subEnv);
    subEnv.connect(this.masterGain);

    mod.start(now);
    carrier.start(now);
    sub.start(now);
    mod.stop(now + 3.25);
    carrier.stop(now + 3.25);
    sub.stop(now + 2.7);
  }

  setNoiseShutter(level01, texture = 'brown', tiltFactor = 1.0) {
    this.currentNoiseLevel = Math.max(0, Math.min(1, level01));
    this.currentNoiseTexture = texture;
    this.currentTiltFactor = Math.max(0.45, Math.min(2.1, tiltFactor));

    if (!this.ctx || this.ctx.state !== 'running') return;
    this.applyNoiseShutter();
  }

  applyNoiseShutter() {
    const ctx = this.ctx;
    if (!ctx || !this.brownBuffer || !this.rainBuffer) return;
    const now = ctx.currentTime;

    if (this.currentNoiseLevel <= 0.01) {
      if (this.noiseGain) {
        this.noiseGain.gain.setTargetAtTime(0.0001, now, 0.04);
      }
      if (this.machineryGain) {
        this.machineryGain.gain.setTargetAtTime(0.0001, now, 0.04);
      }
      return;
    }

    const desiredBuf =
      this.currentNoiseTexture === 'rain' ? this.rainBuffer : this.brownBuffer;

    if (!this.noiseSource || this.noiseSource.buffer !== desiredBuf) {
      if (this.noiseSource) {
        try {
          this.noiseSource.stop();
          this.noiseSource.disconnect();
        } catch {
          // ignore
        }
      }
      this.noiseFilter = this.noiseFilter || ctx.createBiquadFilter();
      this.noiseFilter.type = 'lowpass';
      this.noiseFilter.Q.value = 0.7;

      this.noiseGain = this.noiseGain || ctx.createGain();
      this.noiseGain.gain.value = 0.0001;

      this.noiseFilter.connect(this.noiseGain);
      this.noiseGain.connect(this.masterGain);

      this.noiseSource = ctx.createBufferSource();
      this.noiseSource.buffer = desiredBuf;
      this.noiseSource.loop = true;
      this.noiseSource.connect(this.noiseFilter);
      this.noiseSource.start(now);
    }

    if (!this.machineryGain) {
      this.machineryGain = ctx.createGain();
      this.machineryGain.gain.value = 0.0001;
      const machFilter = ctx.createBiquadFilter();
      machFilter.type = 'lowpass';
      machFilter.frequency.value = 220;

      this.machineryOsc1 = ctx.createOscillator();
      this.machineryOsc1.type = 'triangle';
      this.machineryOsc1.frequency.value = 58;

      this.machineryOsc2 = ctx.createOscillator();
      this.machineryOsc2.type = 'sine';
      this.machineryOsc2.frequency.value = 116;

      const osc2Gain = ctx.createGain();
      osc2Gain.gain.value = 0.45;

      this.machineryOsc1.connect(machFilter);
      this.machineryOsc2.connect(osc2Gain);
      osc2Gain.connect(machFilter);
      machFilter.connect(this.machineryGain);
      this.machineryGain.connect(this.masterGain);

      this.machineryOsc1.start(now);
      this.machineryOsc2.start(now);
    }

    const baseCutoff = 160 + Math.pow(this.currentNoiseLevel, 1.35) * 2440;
    const textureMult = this.currentNoiseTexture === 'rain' ? 1.55 : 1.0;
    const cutoff = Math.max(120, Math.min(8200, baseCutoff * textureMult * this.currentTiltFactor));

    this.noiseFilter.frequency.setTargetAtTime(cutoff, now, 0.05);
    const targetVol = this.currentNoiseLevel * (this.currentNoiseTexture === 'rain' ? 0.34 : 0.48);
    this.noiseGain.gain.setTargetAtTime(targetVol, now, 0.05);

    const machTarget =
      this.currentNoiseTexture === 'machinery' ? this.currentNoiseLevel * 0.095 : 0.0001;
    this.machineryGain.gain.setTargetAtTime(machTarget, now, 0.06);
  }

  updateTensionStrings(strain01, fingerCount = 2) {
    if (this.muted) {
      this.stopTensionStrings();
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const s = Math.max(0, Math.min(1.15, strain01));

    if (!this.stringNodes) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 2.6;

      const gain = ctx.createGain();
      gain.gain.value = 0.0001;

      const oscA = ctx.createOscillator();
      const oscB = ctx.createOscillator();
      const oscC = ctx.createOscillator();
      oscA.type = 'sawtooth';
      oscB.type = 'triangle';
      oscC.type = 'sine';

      oscA.connect(filter);
      oscB.connect(filter);
      oscC.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);

      oscA.start(now);
      oscB.start(now);
      oscC.start(now);

      this.stringNodes = { oscA, oscB, oscC, filter, gain };
    }

    const baseFreq = 78 + s * 155 + (fingerCount > 2 ? 22 : 0);
    this.stringNodes.oscA.frequency.setTargetAtTime(baseFreq, now, 0.03);
    this.stringNodes.oscB.frequency.setTargetAtTime(baseFreq * 1.503, now, 0.03);
    this.stringNodes.oscC.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.03);
    this.stringNodes.filter.frequency.setTargetAtTime(240 + s * 1150, now, 0.03);
    this.stringNodes.gain.gain.setTargetAtTime(0.05 + s * 0.12, now, 0.03);
  }

  stopTensionStrings() {
    if (!this.stringNodes || !this.ctx) return;
    const now = this.ctx.currentTime;
    const nodes = this.stringNodes;
    this.stringNodes = null;
    try {
      nodes.gain.gain.setTargetAtTime(0.0001, now, 0.03);
      setTimeout(() => {
        try {
          nodes.oscA.stop();
          nodes.oscB.stop();
          nodes.oscC.stop();
          nodes.oscA.disconnect();
          nodes.oscB.disconnect();
          nodes.oscC.disconnect();
          nodes.filter.disconnect();
          nodes.gain.disconnect();
        } catch {
          // ignore cleanup
        }
      }, 120);
    } catch {
      // ignore
    }
  }

  playStringSnap() {
    this.stopTensionStrings();
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running' || !this.whiteBuffer) return;
    const now = ctx.currentTime;

    // Sharp dry break transient
    const src = ctx.createBufferSource();
    src.buffer = this.whiteBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(1400, now);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.42, now + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);

    src.connect(hp);
    hp.connect(env);
    env.connect(this.masterGain);
    src.start(now, 0.1, 0.1);

    // Metallic spring recoil tail
    const recoil = ctx.createOscillator();
    recoil.type = 'sawtooth';
    recoil.frequency.setValueAtTime(520, now);
    recoil.frequency.exponentialRampToValueAtTime(92, now + 0.24);

    const recoilEnv = ctx.createGain();
    recoilEnv.gain.setValueAtTime(0.18, now);
    recoilEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);

    recoil.connect(recoilEnv);
    recoilEnv.connect(this.masterGain);
    recoil.start(now);
    recoil.stop(now + 0.28);
  }

  playPunchPress() {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running' || !this.whiteBuffer) return;
    const now = ctx.currentTime;

    [0, 0.06, 0.13].forEach((offset, idx) => {
      const t = now + offset;
      const src = ctx.createBufferSource();
      src.buffer = this.whiteBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1500 + idx * 240, t);
      bp.Q.setValueAtTime(2.5, t);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.001, t);
      env.gain.linearRampToValueAtTime(0.22, t + 0.002);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.032);

      src.connect(bp);
      bp.connect(env);
      env.connect(this.masterGain);
      src.start(t, idx * 0.25, 0.04);

      const thump = ctx.createOscillator();
      thump.type = 'triangle';
      thump.frequency.setValueAtTime(240, t);
      thump.frequency.exponentialRampToValueAtTime(65, t + 0.03);
      const tEnv = ctx.createGain();
      tEnv.gain.setValueAtTime(0.16, t);
      tEnv.gain.exponentialRampToValueAtTime(0.0001, t + 0.035);
      thump.connect(tEnv);
      tEnv.connect(this.masterGain);
      thump.start(t);
      thump.stop(t + 0.04);
    });
  }

  playPaperTear() {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running' || !this.whiteBuffer) return;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.whiteBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1100, now);
    bp.frequency.linearRampToValueAtTime(3400, now + 0.26);
    bp.Q.setValueAtTime(1.6, now);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.24, now + 0.04);
    env.gain.setValueAtTime(0.16, now + 0.12);
    env.gain.linearRampToValueAtTime(0.26, now + 0.18);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.29);

    src.connect(bp);
    bp.connect(env);
    env.connect(this.masterGain);
    src.start(now, 0.3, 0.3);
  }

  playHeavySwitch(on = true) {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running' || !this.whiteBuffer) return;
    const now = ctx.currentTime;

    [0, 0.022].forEach((offset, i) => {
      const t = now + offset;
      const src = ctx.createBufferSource();
      src.buffer = this.whiteBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(on ? 1900 - i * 400 : 1400 - i * 300, t);
      bp.Q.setValueAtTime(2.2, t);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.24 - i * 0.07, t);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.024);

      src.connect(bp);
      bp.connect(env);
      env.connect(this.masterGain);
      src.start(t, 0.4 + i * 0.2, 0.03);
    });

    const body = ctx.createOscillator();
    body.type = 'sine';
    body.frequency.setValueAtTime(on ? 190 : 145, now);
    body.frequency.exponentialRampToValueAtTime(52, now + 0.045);

    const bEnv = ctx.createGain();
    bEnv.gain.setValueAtTime(0.2, now);
    bEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);

    body.connect(bEnv);
    bEnv.connect(this.masterGain);
    body.start(now);
    body.stop(now + 0.055);
  }

  playAnchorPulse() {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(118, now);
    osc.frequency.exponentialRampToValueAtTime(64, now + 0.14);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.07, now + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  playAnchorComplete() {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;

    [396, 528].forEach((freq, idx) => {
      const t = now + idx * 0.095;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(0.16, t + 0.01);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.65);

      osc.connect(env);
      env.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.7);
    });
  }
}

export const mechAudio = new MechAudioEngine();
