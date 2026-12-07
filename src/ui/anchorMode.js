import { addSeismoEntry } from '../storage/vaultDB.js';
import { mechAudio } from '../audio/mechAudio.js';

const PLACEHOLDERS = [
  'Abrir el documento y escribir 1 línea',
  'Dejar el vaso en el fregadero',
  'Leer solo el primer párrafo'
];

const ANCHOR_DURATION_SEC = 90;

export class AnchorModeUI {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.placeholderIdx = 0;
    this.active = false;
    this.phase = 'input'; // 'input' | 'active' | 'complete'
    this.elapsedSec = 0;
    this.pulseTimer = 0;
    this.rafId = null;
    this.lastFrameTime = 0;
    this.taskLabel = '';

    this.toggleBtn = document.getElementById('btn-anchor-toggle');
    this.tunnelEl = document.getElementById('anchor-tunnel');
    this.cancelBtn = document.getElementById('btn-anchor-cancel');

    this.phaseInputEl = document.getElementById('anchor-phase-input');
    this.phaseActiveEl = document.getElementById('anchor-phase-active');
    this.phaseCompleteEl = document.getElementById('anchor-phase-complete');

    this.microInputEl = document.getElementById('anchor-micro-input');
    this.startBtn = document.getElementById('btn-anchor-start');
    this.activeTaskEl = document.getElementById('anchor-active-task');
    this.doneBtn = document.getElementById('btn-anchor-done');
    this.completeTaskEl = document.getElementById('anchor-complete-task');
    this.engageSpringBtn = document.getElementById('btn-anchor-engage-spring');
    this.returnBtn = document.getElementById('btn-anchor-return');

    this.filamentCanvas = document.getElementById('filament-canvas');
    this.filamentCtx = this.filamentCanvas.getContext('2d');

    this.bindEvents();
  }

  open() {
    mechAudio.unlock();
    mechAudio.playHeavySwitch(true);
    mechAudio.vibrate(20);

    this.active = true;
    this.setPhase('input');
    this.microInputEl.value = '';
    this.microInputEl.placeholder = PLACEHOLDERS[this.placeholderIdx];
    this.placeholderIdx = (this.placeholderIdx + 1) % PLACEHOLDERS.length;

    this.tunnelEl.classList.add('is-open');
    this.tunnelEl.setAttribute('aria-hidden', 'false');
    setTimeout(() => this.microInputEl.focus(), 80);
  }

  close() {
    this.stopFilamentLoop();
    this.active = false;
    this.tunnelEl.classList.remove('is-open');
    this.tunnelEl.setAttribute('aria-hidden', 'true');
  }

  setPhase(phase) {
    this.phase = phase;
    this.phaseInputEl.classList.toggle('is-hidden', phase !== 'input');
    this.phaseActiveEl.classList.toggle('is-hidden', phase !== 'active');
    this.phaseCompleteEl.classList.toggle('is-hidden', phase !== 'complete');
  }

  startFilament() {
    const raw = this.microInputEl.value.trim();
    this.taskLabel = (raw || this.microInputEl.placeholder || 'Empezar 90 segundos').slice(0, 40);

    mechAudio.unlock();
    mechAudio.playHeavySwitch(true);
    mechAudio.playAnchorPulse();
    mechAudio.vibrate(14);

    this.activeTaskEl.textContent = this.taskLabel;
    this.elapsedSec = 0;
    this.pulseTimer = 0;
    this.setPhase('active');

    this.resizeFilamentCanvas();
    this.lastFrameTime = performance.now();
    const tick = (now) => {
      if (!this.active || this.phase !== 'active') return;
      const dt = Math.min(0.08, (now - this.lastFrameTime) / 1000);
      this.lastFrameTime = now;

      this.elapsedSec += dt;
      this.pulseTimer += dt;
      if (this.pulseTimer >= 1.2) {
        this.pulseTimer -= 1.2;
        mechAudio.playAnchorPulse();
      }

      const progress = Math.min(1, this.elapsedSec / ANCHOR_DURATION_SEC);
      this.drawFilament(progress, now);

      if (progress >= 1) {
        this.completeAnchor(ANCHOR_DURATION_SEC);
        return;
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stopFilamentLoop() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  resizeFilamentCanvas() {
    const rect = this.filamentCanvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.filamentCanvas.width = Math.max(200, Math.round(rect.width * dpr));
    this.filamentCanvas.height = Math.max(32, Math.round(rect.height * dpr));
  }

  drawFilament(progress, nowMs) {
    const ctx = this.filamentCtx;
    const w = this.filamentCanvas.width;
    const h = this.filamentCanvas.height;
    const cy = h / 2;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#060807';
    ctx.fillRect(0, 0, w, h);

    const padX = 16;
    const span = w - padX * 2;
    const remainRatio = Math.max(0, 1 - progress);
    const burnX = padX + span * remainRatio;

    // Brass terminal caps
    ctx.fillStyle = '#C59D47';
    ctx.fillRect(4, cy - 8, 10, 16);
    ctx.fillRect(w - 14, cy - 8, 10, 16);

    // Consumed cooling ash track
    ctx.beginPath();
    ctx.moveTo(burnX, cy);
    ctx.lineTo(padX + span, cy);
    ctx.strokeStyle = '#242D28';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Active glowing incandescent filament (no numbers)
    if (remainRatio > 0.002) {
      const pulse = 0.85 + Math.sin(nowMs * 0.0052) * 0.15;

      // Subtle thermal bloom along wire
      ctx.beginPath();
      ctx.moveTo(padX, cy);
      ctx.lineTo(burnX, cy);
      ctx.strokeStyle = `rgba(230, 72, 24, ${(0.38 * pulse).toFixed(2)})`;
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Core tungsten filament
      ctx.beginPath();
      ctx.moveTo(padX, cy);
      ctx.lineTo(burnX, cy);
      ctx.strokeStyle = '#E64818';
      ctx.lineWidth = 3.6;
      ctx.stroke();

      // Hot filament tip bead
      ctx.beginPath();
      ctx.arc(burnX, cy, 4.5 * pulse, 0, Math.PI * 2);
      ctx.fillStyle = '#EFECE1';
      ctx.fill();
    }
  }

  async completeAnchor(durationUsed = Math.max(5, Math.round(this.elapsedSec))) {
    this.stopFilamentLoop();
    mechAudio.playAnchorComplete();
    mechAudio.vibrate([18, 35, 18]);

    this.completeTaskEl.textContent = this.taskLabel;
    this.setPhase('complete');

    await addSeismoEntry({
      type: 'anchor',
      durationSec: durationUsed,
      label: this.taskLabel
    });

    if (this.callbacks.onAnchorComplete) {
      this.callbacks.onAnchorComplete();
    }
  }

  bindEvents() {
    this.toggleBtn.addEventListener('click', () => this.open());
    this.cancelBtn.addEventListener('click', () => {
      mechAudio.playHeavySwitch(false);
      this.close();
    });

    this.startBtn.addEventListener('click', () => this.startFilament());
    this.microInputEl.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        this.startFilament();
      }
    });

    this.doneBtn.addEventListener('click', () => this.completeAnchor());

    this.engageSpringBtn.addEventListener('click', () => {
      mechAudio.playHeavySwitch(true);
      this.close();
      if (this.callbacks.onEngageSpring) {
        this.callbacks.onEngageSpring(15);
      }
    });

    this.returnBtn.addEventListener('click', () => {
      mechAudio.playHeavySwitch(false);
      this.close();
    });
  }
}
