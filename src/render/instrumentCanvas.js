import { TEETH } from '../core/mechanism.js';

const COLORS = {
  chassis: '#171E1B',
  chassisDeep: '#0F1512',
  chassisEdge: '#26322C',
  bakelite: '#EFECE1',
  bakeliteShadow: '#DFDAC8',
  ink: '#141615',
  sage: '#5C7066',
  signal: '#E64818',
  brass: '#C59D47',
  brassDark: '#876621',
  brassHi: '#E2C278',
  copper: '#C86D44',
  copperHot: '#FF6A2B'
};

export class InstrumentCanvas {
  constructor(canvas, engine, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.engine = engine;
    this.callbacks = callbacks;

    this.width = 300;
    this.height = 300;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.cx = 150;
    this.cy = 150;
    this.dialRadius = 120;

    this.metalPattern = null;
    this.paperPattern = null;
    this.createTextures();

    // Pointer tracking
    this.activePointers = new Map();
    this.dragPointerId = null;
    this.dragPrevAngle = 0;
    this.dragPrevTime = 0;
    this.dragDownPos = null;
    this.dragMovedDist = 0;

    // Desktop Shift+drag simulation for Tension Strings
    this.shiftAnchor = null;
    this.altThirdAnchor = null;

    this.bindEvents();
    this.observeResize();
  }

  createTextures() {
    // 256x256 brushed aluminum micro-texture
    const mCanvas = document.createElement('canvas');
    mCanvas.width = 256;
    mCanvas.height = 256;
    const mCtx = mCanvas.getContext('2d');
    mCtx.fillStyle = COLORS.chassis;
    mCtx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 2) {
      const alpha = (Math.random() * 0.035).toFixed(4);
      mCtx.fillStyle = Math.random() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
      mCtx.fillRect(0, y, 256, 1);
    }
    this.metalPattern = this.ctx.createPattern(mCanvas, 'repeat');

    // Subtle ivory bakelite grain
    const pCanvas = document.createElement('canvas');
    pCanvas.width = 128;
    pCanvas.height = 128;
    const pCtx = pCanvas.getContext('2d');
    pCtx.fillStyle = COLORS.bakelite;
    pCtx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 650; i++) {
      pCtx.fillStyle = i % 2 === 0 ? 'rgba(20,22,21,0.025)' : 'rgba(197,157,71,0.025)';
      pCtx.fillRect(Math.random() * 128, Math.random() * 128, 1.5, 1.5);
    }
    this.paperPattern = this.ctx.createPattern(pCanvas, 'repeat');
  }

  observeResize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const resize = () => {
      const rect = parent.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      this.width = rect.width;
      this.height = rect.height;
      this.canvas.width = Math.round(rect.width * this.dpr);
      this.canvas.height = Math.round(rect.height * this.dpr);

      this.cx = this.width / 2;
      this.cy = this.height / 2 + 4;
      this.dialRadius = Math.max(88, Math.min(this.width, this.height) * 0.44);
    };

    resize();
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(resize);
      this.ro.observe(parent);
    } else {
      window.addEventListener('resize', resize);
    }
  }

  getLocalCoords(ev) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: ev.clientX - rect.left,
      y: ev.clientY - rect.top
    };
  }

  bindEvents() {
    this.canvas.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      if (this.canvas.setPointerCapture) {
        try {
          this.canvas.setPointerCapture(ev.pointerId);
        } catch {
          // ignore
        }
      }

      if (this.callbacks.onUserInteract) {
        this.callbacks.onUserInteract();
      }

      const pos = this.getLocalCoords(ev);
      this.activePointers.set(ev.pointerId, { id: ev.pointerId, x: pos.x, y: pos.y });

      // Multi-touch copper strings (2 or 3 fingers)
      if (this.activePointers.size >= 2) {
        this.shiftAnchor = null;
        this.altThirdAnchor = null;
        if (this.dragPointerId !== null) {
          this.engine.endDialDrag();
          this.dragPointerId = null;
        }
        this.engine.updateTensionPoints(Array.from(this.activePointers.values()), this.dialRadius);
        return;
      }

      // Desktop Shift+drag fallback for Tension Strings
      if (ev.shiftKey) {
        this.shiftAnchor = { id: 'shift_anchor', x: pos.x - 16, y: pos.y - 12 };
        this.altThirdAnchor = ev.altKey
          ? { id: 'alt_anchor', x: pos.x + 18, y: pos.y + 18 }
          : null;
        const pts = [this.shiftAnchor, { id: ev.pointerId, x: pos.x, y: pos.y }];
        if (this.altThirdAnchor) pts.push(this.altThirdAnchor);
        this.engine.updateTensionPoints(pts, this.dialRadius);
        return;
      }

      // Single-pointer dial rotation
      this.dragPointerId = ev.pointerId;
      this.dragDownPos = pos;
      this.dragMovedDist = 0;
      this.dragPrevAngle = Math.atan2(pos.y - this.cy, pos.x - this.cx);
      this.dragPrevTime = performance.now();
      this.engine.beginDialDrag();
    });

    this.canvas.addEventListener('pointermove', (ev) => {
      if (!this.activePointers.has(ev.pointerId)) return;
      const pos = this.getLocalCoords(ev);
      this.activePointers.set(ev.pointerId, { id: ev.pointerId, x: pos.x, y: pos.y });

      if (this.activePointers.size >= 2) {
        this.engine.updateTensionPoints(Array.from(this.activePointers.values()), this.dialRadius);
        return;
      }

      if (this.shiftAnchor) {
        const pts = [this.shiftAnchor, { id: ev.pointerId, x: pos.x, y: pos.y }];
        if (this.altThirdAnchor) pts.push(this.altThirdAnchor);
        this.engine.updateTensionPoints(pts, this.dialRadius);
        return;
      }

      if (this.dragPointerId === ev.pointerId) {
        const now = performance.now();
        const dt = (now - this.dragPrevTime) / 1000;
        this.dragPrevTime = now;

        if (this.dragDownPos) {
          this.dragMovedDist += Math.hypot(pos.x - this.dragDownPos.x, pos.y - this.dragDownPos.y);
          this.dragDownPos = pos;
        }

        const distFromCenter = Math.hypot(pos.x - this.cx, pos.y - this.cy);
        if (distFromCenter < 12) return;

        const currAngle = Math.atan2(pos.y - this.cy, pos.x - this.cx);
        let delta = currAngle - this.dragPrevAngle;
        if (delta > Math.PI) delta -= Math.PI * 2;
        if (delta < -Math.PI) delta += Math.PI * 2;
        this.dragPrevAngle = currAngle;

        this.engine.applyDialDrag(delta, dt);
      }
    });

    const handleRelease = (ev) => {
      const pos = this.getLocalCoords(ev);
      const wasSingleDrag = this.dragPointerId === ev.pointerId && !this.shiftAnchor && this.activePointers.size <= 1;

      this.activePointers.delete(ev.pointerId);

      if (this.activePointers.size >= 2) {
        this.engine.updateTensionPoints(Array.from(this.activePointers.values()), this.dialRadius);
      } else if (this.activePointers.size === 0) {
        this.shiftAnchor = null;
        this.altThirdAnchor = null;
        this.engine.updateTensionPoints([], this.dialRadius);
      } else if (this.shiftAnchor) {
        this.shiftAnchor = null;
        this.altThirdAnchor = null;
        this.engine.updateTensionPoints([], this.dialRadius);
      }

      if (this.dragPointerId === ev.pointerId) {
        this.dragPointerId = null;
        this.engine.endDialDrag();

        // Short tap inside central dial while MUELLE runs -> plant copper distraction pin
        if (wasSingleDrag && this.dragMovedDist < 12) {
          const distFromCenter = Math.hypot(pos.x - this.cx, pos.y - this.cy);
          if (distFromCenter <= this.dialRadius * 0.72) {
            this.engine.plantDistractionPin();
          }
        }
      }
    };

    this.canvas.addEventListener('pointerup', handleRelease);
    this.canvas.addEventListener('pointercancel', handleRelease);
    this.canvas.addEventListener('pointerleave', (ev) => {
      if (!this.canvas.hasPointerCapture || !this.canvas.hasPointerCapture(ev.pointerId)) {
        if (this.activePointers.has(ev.pointerId)) {
          handleRelease(ev);
        }
      }
    });
  }

  render() {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // 1. Matte graphite chassis background
    ctx.fillStyle = this.metalPattern || COLORS.chassis;
    ctx.fillRect(0, 0, this.width, this.height);

    const cx = this.cx;
    const cy = this.cy;
    const R = this.dialRadius;

    // 2. Machined recessed dial well + Eddy-current magnetic brake coils
    this.drawDialWell(ctx, cx, cy, R);

    // 3. Outer 36-tooth Flywheel Ring
    this.drawFlywheelRing(ctx, cx, cy, R);

    // 4. Top Ratchet Pawl (Trinquete) at 12 o'clock
    this.drawRatchetPawl(ctx, cx, cy, R);

    // 5. Bakelite Ivory Dial Face
    this.drawBakeliteDial(ctx, cx, cy, R);

    // 6. Dynamic Brass Mainspring Spiral
    this.drawMainspringSpiral(ctx, cx, cy, R);

    // 7. Copper Distraction Pins (MUELLE)
    this.drawDistractionPins(ctx, cx, cy, R);

    // 8. Center Steel & Brass Arbor
    this.drawCenterArbor(ctx, cx, cy, R);

    // 9. Temporary Winding Stamp (ONLY while winding MUELLE)
    this.drawTemporaryWindingStamp(ctx, cx, cy, R);

    // 10. Multi-touch Tension Copper Strings & Snap Shockwave
    this.drawTensionStrings(ctx);

    ctx.restore();
  }

  drawDialWell(ctx, cx, cy, R) {
    const wellR = R * 1.08;
    ctx.beginPath();
    ctx.arc(cx, cy, wellR, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.chassisDeep;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = COLORS.chassisEdge;
    ctx.stroke();

    // 12 recessed eddy-current brake inductor segments around rim
    const brake = this.engine.brakeActive ? this.engine.brakeLevel : 0;
    for (let i = 0; i < 12; i++) {
      const a0 = (i / 12) * Math.PI * 2 - Math.PI / 2 - 0.14;
      const a1 = a0 + 0.28;
      ctx.beginPath();
      ctx.arc(cx, cy, wellR - 3, a0, a1);
      ctx.lineWidth = 3;
      if (brake > 0.01) {
        const alpha = 0.25 + brake * 0.75;
        ctx.strokeStyle = `rgba(197, 157, 71, ${alpha.toFixed(2)})`;
      } else {
        ctx.strokeStyle = '#1E2723';
      }
      ctx.stroke();
    }
  }

  drawFlywheelRing(ctx, cx, cy, R) {
    const angle = this.engine.angle;
    const outerR = R * 1.01;
    const rootR = R * 0.935;
    const innerBrassR = R * 0.87;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);

    // 36 milled gear teeth
    ctx.beginPath();
    const step = (Math.PI * 2) / TEETH;
    for (let i = 0; i < TEETH; i++) {
      const a = i * step;
      const a1 = a - step * 0.24;
      const a2 = a + step * 0.24;
      const a3 = a + step * 0.42;
      const a4 = a + step * 0.58;

      if (i === 0) {
        ctx.moveTo(Math.cos(a1) * rootR, Math.sin(a1) * rootR);
      } else {
        ctx.lineTo(Math.cos(a1) * rootR, Math.sin(a1) * rootR);
      }
      ctx.lineTo(Math.cos(a1 + step * 0.05) * outerR, Math.sin(a1 + step * 0.05) * outerR);
      ctx.lineTo(Math.cos(a2 - step * 0.05) * outerR, Math.sin(a2 - step * 0.05) * outerR);
      ctx.lineTo(Math.cos(a2) * rootR, Math.sin(a2) * rootR);
      ctx.lineTo(Math.cos(a3) * rootR, Math.sin(a3) * rootR);
      ctx.lineTo(Math.cos(a4) * rootR, Math.sin(a4) * rootR);
    }
    ctx.closePath();
    ctx.fillStyle = '#25302B';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#0D1210';
    ctx.stroke();

    // Brushed brass inner flywheel flange
    ctx.beginPath();
    ctx.arc(0, 0, rootR - 2, 0, Math.PI * 2);
    ctx.arc(0, 0, innerBrassR, 0, Math.PI * 2, true);
    ctx.fillStyle = COLORS.brass;
    ctx.fill();

    // 36 radial calibration ticks + 3 cardinal orange/iron motion markers
    for (let i = 0; i < TEETH; i++) {
      const a = i * step;
      const isMajor = i % 12 === 0;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (innerBrassR + 1.5), Math.sin(a) * (innerBrassR + 1.5));
      ctx.lineTo(Math.cos(a) * (rootR - 3), Math.sin(a) * (rootR - 3));
      ctx.lineWidth = isMajor ? 2.2 : 1;
      ctx.strokeStyle = isMajor ? COLORS.signal : COLORS.ink;
      ctx.stroke();
    }

    ctx.restore();
  }

  drawRatchetPawl(ctx, cx, cy, R) {
    const kick = this.engine.pawlKick;
    const pivotX = cx + 22;
    const pivotY = cy - R * 1.07;

    ctx.save();
    ctx.translate(pivotX, pivotY);
    ctx.rotate(-kick * 0.24);

    // Steel pawl arm pointing toward 12 o'clock tooth
    ctx.beginPath();
    ctx.moveTo(0, -4);
    ctx.lineTo(-22, 2);
    ctx.lineTo(-24, 9);
    ctx.lineTo(-3, 5);
    ctx.closePath();
    ctx.fillStyle = COLORS.bakelite;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = COLORS.ink;
    ctx.stroke();

    // Signal Orange pawl tip
    ctx.beginPath();
    ctx.arc(-22, 6, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.signal;
    ctx.fill();

    // Pivot screw
    ctx.beginPath();
    ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.brassDark;
    ctx.fill();
    ctx.restore();
  }

  drawBakeliteDial(ctx, cx, cy, R) {
    const faceR = R * 0.855;

    ctx.beginPath();
    ctx.arc(cx, cy, faceR, 0, Math.PI * 2);
    ctx.fillStyle = this.paperPattern || COLORS.bakelite;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = COLORS.ink;
    ctx.stroke();

    // Secondary oxidized sage rings (1px technical calibration)
    ctx.beginPath();
    ctx.arc(cx, cy, faceR * 0.89, 0, Math.PI * 2);
    ctx.lineWidth = 1;
    ctx.strokeStyle = COLORS.sage;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, faceR * 0.62, 0, Math.PI * 2);
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = 'rgba(92, 112, 102, 0.45)';
    ctx.stroke();

    // 60 fine outer hairlines + 12 iron-black radial hour marks
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
      const isMajor = i % 5 === 0;
      const rOut = faceR * 0.96;
      const rIn = isMajor ? faceR * 0.84 : faceR * 0.91;

      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * rIn, cy + Math.sin(a) * rIn);
      ctx.lineTo(cx + Math.cos(a) * rOut, cy + Math.sin(a) * rOut);
      ctx.lineWidth = isMajor ? 1.8 : 0.8;
      ctx.strokeStyle = isMajor ? COLORS.ink : COLORS.sage;
      ctx.stroke();
    }

    // Top 12 o'clock Signal Orange calibration wedge
    ctx.beginPath();
    ctx.moveTo(cx, cy - faceR * 0.80);
    ctx.lineTo(cx - 4, cy - faceR * 0.93);
    ctx.lineTo(cx + 4, cy - faceR * 0.93);
    ctx.closePath();
    ctx.fillStyle = COLORS.signal;
    ctx.fill();

    // Tiny exposed escapement balance cutout at 6 o'clock (rocks when MUELLE runs)
    const escY = cy + faceR * 0.72;
    const escR = Math.max(10, R * 0.095);
    ctx.beginPath();
    ctx.arc(cx, escY, escR, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.chassisDeep;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = COLORS.ink;
    ctx.stroke();

    const oscAngle =
      this.engine.mode === 'spring' && this.engine.springRunning
        ? Math.sin(this.engine.balancePhase * 2) * 0.55
        : 0.25;
    ctx.save();
    ctx.translate(cx, escY);
    ctx.rotate(oscAngle);
    ctx.beginPath();
    ctx.arc(0, 0, escR * 0.68, 0, Math.PI * 2);
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = COLORS.brass;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-escR * 0.68, 0);
    ctx.lineTo(escR * 0.68, 0);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = COLORS.copper;
    ctx.stroke();
    ctx.restore();
  }

  drawMainspringSpiral(ctx, cx, cy, R) {
    const mode = this.engine.mode;
    const tension =
      mode === 'spring'
        ? this.engine.getSpringTension01()
        : Math.min(0.45, Math.abs(this.engine.omega) / 28);

    const turns = 3.5 + tension * 8.0; // contracts from 3.5 to 11.5 coils
    const rMin = R * 0.13;
    const rMax = R * (0.64 - tension * 0.22); // physically pulls inward as spring tightens
    const steps = 260;

    // In flywheel mode, spiral breathes slightly with speed; in spring mode, tracks angle
    const baseRot = this.engine.angle * 0.35;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(baseRot);

    const drawRibbon = (strokeStyle, lineWidth, offsetY = 0) => {
      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const theta = t * turns * Math.PI * 2;
        const rad = rMin + (rMax - rMin) * t;
        const x = Math.cos(theta) * rad;
        const y = Math.sin(theta) * rad + offsetY;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = lineWidth;
      ctx.lineCap = 'round';
      ctx.stroke();
    };

    const ribbonW = Math.max(2.2, 4.4 - tension * 1.4);
    drawRibbon('rgba(20, 22, 21, 0.45)', ribbonW + 1.8, 1.2);
    drawRibbon(COLORS.brassDark, ribbonW + 0.6, 0.3);
    drawRibbon(COLORS.brass, ribbonW, 0);
    drawRibbon(COLORS.brassHi, Math.max(0.8, ribbonW * 0.32), -0.35);

    ctx.restore();
  }

  drawDistractionPins(ctx, cx, cy, R) {
    if (this.engine.mode !== 'spring' || this.engine.springPins.length === 0) return;

    const ringR = R * 0.64;
    for (const pin of this.engine.springPins) {
      const a = pin.progress * Math.PI * 2 - Math.PI / 2;
      const px = cx + Math.cos(a) * ringR;
      const py = cy + Math.sin(a) * ringR;

      // Tiny cast shadow
      ctx.beginPath();
      ctx.arc(px + 1.2, py + 1.4, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(20, 22, 21, 0.32)';
      ctx.fill();

      // Copper pinhead
      ctx.beginPath();
      ctx.arc(px, py, 4.0, 0, Math.PI * 2);
      ctx.fillStyle = COLORS.copper;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = COLORS.ink;
      ctx.stroke();

      // Specular center dot
      ctx.beginPath();
      ctx.arc(px - 1, py - 1, 1.1, 0, Math.PI * 2);
      ctx.fillStyle = COLORS.bakelite;
      ctx.fill();
    }
  }

  drawCenterArbor(ctx, cx, cy, R) {
    const arborR = Math.max(12, R * 0.115);

    ctx.beginPath();
    ctx.arc(cx, cy, arborR, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.ink;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, arborR * 0.68, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.brass;
    ctx.fill();

    // Slotted center screw rotates with wheel
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this.engine.angle);
    ctx.beginPath();
    ctx.moveTo(-arborR * 0.45, 0);
    ctx.lineTo(arborR * 0.45, 0);
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = COLORS.ink;
    ctx.stroke();
    ctx.restore();
  }

  drawTemporaryWindingStamp(ctx, cx, cy, R) {
    const opacity = this.engine.getWindingLabelOpacity();
    if (opacity <= 0.01) return;

    const mins = this.engine.getWindingMinutes();
    const label = `${mins}m`;
    const boxW = 48;
    const boxH = 22;
    const bx = cx - boxW / 2;
    const by = cy - R * 0.38 - boxH / 2;

    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.fillStyle = COLORS.ink;
    ctx.fillRect(bx, by, boxW, boxH);
    ctx.strokeStyle = COLORS.brass;
    ctx.lineWidth = 1;
    ctx.strokeRect(bx + 0.5, by + 0.5, boxW - 1, boxH - 1);

    ctx.fillStyle = COLORS.bakelite;
    ctx.font = '600 12px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, by + boxH / 2 + 0.5);
    ctx.restore();
  }

  drawTensionStrings(ctx) {
    // Active multi-touch copper strings
    if (this.engine.tensionActive && this.engine.tensionPoints.length >= 2) {
      const pts = this.engine.tensionPoints;
      const strain = this.engine.tensionStrain;
      const phase = this.engine.tensionPhase;

      // Subtle tactile contrast veil over dial
      ctx.fillStyle = `rgba(15, 21, 18, ${(0.22 + strain * 0.35).toFixed(2)})`;
      ctx.fillRect(0, 0, this.width, this.height);

      const pairs = [];
      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
          pairs.push([pts[i], pts[j]]);
        }
      }

      const hot = strain >= 0.72;
      const mainColor = hot ? COLORS.copperHot : COLORS.copper;

      for (const [a, b] of pairs) {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.max(1, Math.hypot(dx, dy));
        const nx = -dy / len;
        const ny = dx / len;

        // 3 braided vibrating strings per span
        for (let s = -1; s <= 1; s++) {
          ctx.beginPath();
          const segs = 28;
          const amp = (4.5 + strain * 10) * (s === 0 ? 1 : 0.65);
          for (let k = 0; k <= segs; k++) {
            const u = k / segs;
            const envelope = Math.sin(u * Math.PI);
            const wave = Math.sin(phase + u * Math.PI * (2 + Math.abs(s)) + s * 1.4);
            const offset = s * 3.5 + envelope * wave * amp;
            const px = a.x + dx * u + nx * offset;
            const py = a.y + dy * u + ny * offset;
            if (k === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.strokeStyle = s === 0 ? mainColor : COLORS.brass;
          ctx.lineWidth = s === 0 ? 2.4 : 1.1;
          ctx.stroke();
        }
      }

      // Machined copper contact rings under fingertips
      for (const p of pts) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 16, 0, Math.PI * 2);
        ctx.strokeStyle = hot ? COLORS.signal : COLORS.brass;
        ctx.lineWidth = 1.8;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
        ctx.fillStyle = COLORS.bakelite;
        ctx.fill();
      }
    }

    // Rupture recoil + silent expanding calibration shockwave
    if (this.engine.snapEffect) {
      const eff = this.engine.snapEffect;
      const p = eff.time / eff.duration;
      const alpha = Math.max(0, 1 - p);

      // Expanding crisp shockwave ring
      ctx.save();
      ctx.globalAlpha = alpha * 0.85;
      ctx.beginPath();
      ctx.arc(eff.center.x, eff.center.y, 24 + p * this.dialRadius * 1.5, 0, Math.PI * 2);
      ctx.strokeStyle = COLORS.signal;
      ctx.lineWidth = 1.8 * (1 - p * 0.6);
      ctx.stroke();

      // Recoiling broken string stubs
      for (const pt of eff.points) {
        const vx = pt.x - eff.center.x;
        const vy = pt.y - eff.center.y;
        const d = Math.max(1, Math.hypot(vx, vy));
        const ux = vx / d;
        const uy = vy / d;
        const stubLen = (1 - p) * d * 0.45;
        ctx.beginPath();
        ctx.moveTo(pt.x, pt.y);
        ctx.lineTo(pt.x - ux * stubLen, pt.y - uy * stubLen);
        ctx.strokeStyle = COLORS.copper;
        ctx.lineWidth = 2.2;
        ctx.stroke();
      }
      ctx.restore();
    }
  }
}
