import './styles/instrument.css';

import { mechAudio } from './audio/mechAudio.js';
import { MechanismEngine } from './core/mechanism.js';
import { InstrumentCanvas } from './render/instrumentCanvas.js';
import { addSeismoEntry, getPref, initVault, setPref } from './storage/vaultDB.js';
import { AnchorModeUI } from './ui/anchorMode.js';
import { PunchCardsUI } from './ui/punchCards.js';
import { SeismographUI } from './ui/seismograph.js';

const TEXTURE_MODES = [
  { key: 'brown', label: 'MARRÓN' },
  { key: 'rain', label: 'LLUVIA' },
  { key: 'machinery', label: 'MAQUIN.' }
];

function createBrushedMetalOverlay() {
  const el = document.getElementById('brushed-metal-overlay');
  if (!el) return;
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 160;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 160, 160);
  for (let y = 0; y < 160; y += 2) {
    ctx.fillStyle = y % 4 === 0 ? 'rgba(255,255,255,0.65)' : 'rgba(0,0,0,0.65)';
    ctx.fillRect(0, y, 160, 1);
  }
  el.style.backgroundImage = `url(${c.toDataURL('image/png')})`;
}

async function bootstrap() {
  createBrushedMetalOverlay();
  mechAudio.initListeners();
  await initVault();

  const chassisEl = document.getElementById('instrument-chassis');
  const modeSwitchEl = document.getElementById('mode-switch');
  const soundBtn = document.getElementById('btn-sound');
  const gyroBtn = document.getElementById('btn-gyro');
  const tickBtn = document.getElementById('btn-tick-toggle');
  const statusTextEl = document.getElementById('status-readout-text');
  const dialHintEl = document.getElementById('dial-hint-text');
  const brakeIndicatorEl = document.getElementById('brake-indicator');
  const brakeFillEl = document.getElementById('brake-fill');

  // Noise shutter elements
  const noiseTextureBtn = document.getElementById('btn-noise-texture');
  const noiseTextureLabel = document.getElementById('noise-texture-label');
  const noiseTrackEl = document.getElementById('noise-track');
  const noiseBladeEl = document.getElementById('noise-shutter-blade');
  const noiseKnobEl = document.getElementById('noise-shutter-knob');

  let escapementSoundEnabled = await getPref('escapementTick', true);
  let noiseLevel = await getPref('noiseLevel', 0);
  let noiseTexIdx = await getPref('noiseTexIdx', 0);
  let gyroEnabled = false;
  let tiltFactor = 1.0;

  const punchUI = new PunchCardsUI();
  const seismoUI = new SeismographUI();

  const updateTickButtonUI = () => {
    tickBtn.classList.toggle('is-active', escapementSoundEnabled);
    tickBtn.setAttribute('aria-pressed', String(escapementSoundEnabled));
  };
  updateTickButtonUI();

  const updateSoundButtonUI = () => {
    const active = !mechAudio.isMuted();
    soundBtn.classList.toggle('is-active', active);
    soundBtn.setAttribute('aria-pressed', String(active));
  };
  updateSoundButtonUI();

  const updateNoiseShutterUI = () => {
    const trackH = Math.max(80, noiseTrackEl.clientHeight || 160);
    const knobH = noiseKnobEl.clientHeight || 22;
    const bottomPx = Math.round(noiseLevel * (trackH - knobH - 2));
    noiseKnobEl.style.bottom = `${bottomPx}px`;
    // Brass blade stays above the knob, retracting upward as level rises from 0 to 10
    noiseBladeEl.style.top = '0px';
    noiseBladeEl.style.bottom = `${bottomPx + Math.round(knobH * 0.5)}px`;
    noiseTrackEl.setAttribute('aria-valuenow', String(Math.round(noiseLevel * 10)));
    noiseTextureLabel.textContent = TEXTURE_MODES[noiseTexIdx % TEXTURE_MODES.length].label;
    mechAudio.setNoiseShutter(
      noiseLevel,
      TEXTURE_MODES[noiseTexIdx % TEXTURE_MODES.length].key,
      tiltFactor
    );
  };

  const engine = new MechanismEngine({
    onModeChange: (mode) => {
      chassisEl.dataset.mode = mode;
      modeSwitchEl.setAttribute('aria-checked', String(mode === 'spring'));
      if (mode === 'flywheel') {
        dialHintEl.textContent = 'ARRASTRE: GIRAR · 2–3 DEDOS / SHIFT: CUERDAS';
      } else {
        dialHintEl.textContent = 'GIRO HORARIO: DAR CUERDA · CENTRO: ALFILER';
      }
    },
    onToothClick: (absOmega, brakeLevel) => {
      mechAudio.playRatchetClick(absOmega, brakeLevel);
      mechAudio.vibrate(8);
    },
    onWindTick: (tension01) => {
      mechAudio.playSpringWindTick(tension01);
      mechAudio.vibrate(10);
    },
    onEscapementBeat: (parity) => {
      if (escapementSoundEnabled) {
        mechAudio.playEscapementBeat(parity);
      }
    },
    onPinPlanted: () => {
      mechAudio.playPinDrop();
      mechAudio.vibrate([10, 15, 10]);
    },
    onSpringComplete: async (summary) => {
      mechAudio.playBrassBell();
      mechAudio.vibrate([30, 50, 40]);
      await addSeismoEntry({
        type: 'spring',
        durationSec: summary.durationSec,
        pins: summary.pins
      });
      await seismoUI.refresh();
      if (punchUI.getCount() > 0) {
        setTimeout(() => punchUI.openVault(), 1100);
      }
    },
    onFlywheelSession: async (summary) => {
      await addSeismoEntry({
        type: 'flywheel',
        durationSec: summary.durationSec,
        peakOmega: summary.peakOmega,
        brakeMax: summary.brakeMax
      });
      await seismoUI.refresh();
    },
    onTensionUpdate: (active, strain, fingerCount) => {
      if (active) {
        mechAudio.updateTensionStrings(strain, fingerCount);
        if (strain > 0.4) {
          mechAudio.vibrate(Math.round(5 + strain * 8));
        }
      } else {
        mechAudio.stopTensionStrings();
      }
    },
    onStringsSnap: async (fingerCount) => {
      mechAudio.playStringSnap();
      mechAudio.vibrate([45, 20, 25]);
      await addSeismoEntry({
        type: 'strings',
        durationSec: fingerCount
      });
      await seismoUI.refresh();
    }
  });

  const canvasEl = document.getElementById('instrument-canvas');
  const renderer = new InstrumentCanvas(canvasEl, engine, {
    onUserInteract: () => mechAudio.unlock()
  });

  new AnchorModeUI({
    onAnchorComplete: () => seismoUI.refresh(),
    onEngageSpring: (minutes) => {
      engine.startQuickSpring(minutes);
    }
  });

  await punchUI.refresh();
  await seismoUI.refresh();
  updateNoiseShutterUI();
  window.addEventListener('resize', () => updateNoiseShutterUI());

  // Mode toggle switch (VOLANTE / MUELLE)
  modeSwitchEl.addEventListener('click', () => {
    mechAudio.unlock();
    const next = engine.mode === 'flywheel' ? 'spring' : 'flywheel';
    mechAudio.playHeavySwitch(next === 'spring');
    mechAudio.vibrate(14);
    engine.setMode(next);
  });

  // Sound mute toggle (SON / MUTE)
  soundBtn.addEventListener('click', () => {
    mechAudio.unlock();
    const nextMuted = !mechAudio.isMuted();
    mechAudio.setMuted(nextMuted);
    if (!nextMuted) mechAudio.playHeavySwitch(true);
    updateSoundButtonUI();
  });

  // Escapement tick toggle (LATIDO)
  tickBtn.addEventListener('click', async () => {
    mechAudio.unlock();
    escapementSoundEnabled = !escapementSoundEnabled;
    mechAudio.playHeavySwitch(escapementSoundEnabled);
    updateTickButtonUI();
    await setPref('escapementTick', escapementSoundEnabled);
  });

  // Noise texture cycling button
  noiseTextureBtn.addEventListener('click', async () => {
    mechAudio.unlock();
    noiseTexIdx = (noiseTexIdx + 1) % TEXTURE_MODES.length;
    mechAudio.playHeavySwitch(true);
    updateNoiseShutterUI();
    await setPref('noiseTexIdx', noiseTexIdx);
  });

  // Vertical noise shutter interaction (drag + tap)
  let draggingNoise = false;
  const applyNoiseFromPointer = (clientY) => {
    const rect = noiseTrackEl.getBoundingClientRect();
    const rel = 1 - (clientY - rect.top) / Math.max(1, rect.height);
    noiseLevel = Math.max(0, Math.min(1, rel));
    if (noiseLevel < 0.04) noiseLevel = 0;
    updateNoiseShutterUI();
  };

  noiseTrackEl.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    mechAudio.unlock();
    draggingNoise = true;
    if (noiseTrackEl.setPointerCapture) {
      try {
        noiseTrackEl.setPointerCapture(ev.pointerId);
      } catch {
        // ignore
      }
    }
    applyNoiseFromPointer(ev.clientY);
  });

  noiseTrackEl.addEventListener('pointermove', (ev) => {
    if (!draggingNoise) return;
    applyNoiseFromPointer(ev.clientY);
  });

  const endNoiseDrag = async () => {
    if (!draggingNoise) return;
    draggingNoise = false;
    await setPref('noiseLevel', Number(noiseLevel.toFixed(2)));
  };
  noiseTrackEl.addEventListener('pointerup', endNoiseDrag);
  noiseTrackEl.addEventListener('pointercancel', endNoiseDrag);

  noiseTrackEl.addEventListener('keydown', async (ev) => {
    if (ev.key === 'ArrowUp' || ev.key === 'ArrowRight') {
      ev.preventDefault();
      noiseLevel = Math.min(1, noiseLevel + 0.1);
      updateNoiseShutterUI();
      await setPref('noiseLevel', Number(noiseLevel.toFixed(2)));
    } else if (ev.key === 'ArrowDown' || ev.key === 'ArrowLeft') {
      ev.preventDefault();
      noiseLevel = Math.max(0, noiseLevel - 0.1);
      if (noiseLevel < 0.05) noiseLevel = 0;
      updateNoiseShutterUI();
      await setPref('noiseLevel', Number(noiseLevel.toFixed(2)));
    }
  });

  // Gyroscope tilt filter modulation (GIRO)
  const handleOrientation = (ev) => {
    if (!gyroEnabled) return;
    const beta = typeof ev.beta === 'number' ? ev.beta : 45;
    const gamma = typeof ev.gamma === 'number' ? ev.gamma : 0;
    const norm = Math.max(-1, Math.min(1, (beta - 45) / 45 + gamma / 70));
    tiltFactor = 1.0 + norm * 0.55;
    mechAudio.setNoiseShutter(
      noiseLevel,
      TEXTURE_MODES[noiseTexIdx % TEXTURE_MODES.length].key,
      tiltFactor
    );
  };

  gyroBtn.addEventListener('click', async () => {
    mechAudio.unlock();
    if (gyroEnabled) {
      gyroEnabled = false;
      tiltFactor = 1.0;
      window.removeEventListener('deviceorientation', handleOrientation);
      gyroBtn.classList.remove('is-active');
      gyroBtn.setAttribute('aria-pressed', 'false');
      mechAudio.playHeavySwitch(false);
      updateNoiseShutterUI();
      return;
    }

    if (
      typeof DeviceOrientationEvent !== 'undefined' &&
      typeof DeviceOrientationEvent.requestPermission === 'function'
    ) {
      try {
        const res = await DeviceOrientationEvent.requestPermission();
        if (res !== 'granted') return;
      } catch {
        return;
      }
    }

    gyroEnabled = true;
    window.addEventListener('deviceorientation', handleOrientation);
    gyroBtn.classList.add('is-active');
    gyroBtn.setAttribute('aria-pressed', 'true');
    mechAudio.playHeavySwitch(true);
  });

  // Status readout updater + 60fps simulation & canvas render loop
  let lastTs = performance.now();
  const loop = (now) => {
    const dt = (now - lastTs) / 1000;
    lastTs = now;

    engine.step(dt);
    renderer.render();

    // Update subtle telemetry aperture without stressful numeric countdowns
    if (engine.tensionActive) {
      statusTextEl.textContent =
        engine.tensionStrain >= 0.72 ? 'CUERDAS · PUNTO CRÍTICO' : 'CUERDAS · TENSIÓN ACTIVA';
    } else if (engine.mode === 'flywheel') {
      if (engine.brakeActive) {
        statusTextEl.textContent = 'VOLANTE · ACOPLAMIENTO';
      } else if (Math.abs(engine.omega) > 0.2) {
        statusTextEl.textContent = 'VOLANTE · EN MARCHA';
      } else {
        statusTextEl.textContent = 'VOLANTE · LIBRE';
      }
    } else {
      if (engine.isWinding) {
        statusTextEl.textContent = 'MUELLE · DANDO CUERDA';
      } else if (engine.springRunning) {
        const pins = engine.springPins.length;
        statusTextEl.textContent =
          pins > 0 ? `MUELLE · ESCAPE (${pins} ALF)` : 'MUELLE · EN ESCAPE';
      } else {
        statusTextEl.textContent = 'MUELLE · DESCARGADO';
      }
    }

    brakeIndicatorEl.classList.toggle('is-engaged', engine.brakeActive);
    brakeFillEl.style.width = `${Math.round(engine.brakeLevel * 100)}%`;

    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);

  // Offline PWA Service Worker registration in production
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
}

bootstrap();
