import { getSeismoEntries, purgeSeismo } from '../storage/vaultDB.js';
import { mechAudio } from '../audio/mechAudio.js';

const COLORS = {
  chassis: '#171E1B',
  chassisDeep: '#0F1512',
  bakelite: '#EFECE1',
  bakeliteGrid: '#DFDACE',
  ink: '#141615',
  sage: '#5C7066',
  signal: '#E64818',
  brass: '#C59D47',
  copper: '#C86D44'
};

export class SeismographUI {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.entries = [];
    this.purgeArmed = false;
    this.purgeResetTimer = null;

    this.tabBtn = document.getElementById('btn-seismo-tab');
    this.drawerEl = document.getElementById('seismo-drawer');
    this.closeBtn = document.getElementById('btn-close-seismo');
    this.viewportEl = document.getElementById('seismo-paper-viewport');
    this.canvas = document.getElementById('seismo-canvas');
    this.ctx = this.canvas.getContext('2d');

    this.statCyclesEl = document.getElementById('seismo-stat-cycles');
    this.statSpringEl = document.getElementById('seismo-stat-spring');
    this.statAnchorsEl = document.getElementById('seismo-stat-anchors');
    this.statSnapsEl = document.getElementById('seismo-stat-snaps');
    this.miniCounterEl = document.getElementById('mini-cycle-counter');

    this.purgeBtn = document.getElementById('btn-purge-seismo');
    this.printBtn = document.getElementById('btn-print-ficha');
    this.exportStatusEl = document.getElementById('seismo-export-status');

    this.bindEvents();
  }

  async refresh() {
    this.entries = await getSeismoEntries();
    this.updateStats();
    if (this.drawerEl.classList.contains('is-open')) {
      this.renderRoll();
    }
  }

  computeTotals() {
    let flywheelCount = 0;
    let springSec = 0;
    let springCount = 0;
    let anchorCount = 0;
    let snapCount = 0;
    let totalPins = 0;

    for (const e of this.entries) {
      if (e.type === 'flywheel') flywheelCount++;
      else if (e.type === 'spring') {
        springCount++;
        springSec += e.durationSec || 0;
        totalPins += (e.pins || []).length;
      } else if (e.type === 'anchor') {
        anchorCount++;
      } else if (e.type === 'strings') {
        snapCount++;
      }
    }

    return {
      totalCycles: this.entries.length,
      flywheelCount,
      springCount,
      springMinutes: Math.round(springSec / 60),
      anchorCount,
      snapCount,
      totalPins
    };
  }

  updateStats() {
    const t = this.computeTotals();
    this.statCyclesEl.textContent = String(t.totalCycles).padStart(2, '0');
    this.statSpringEl.textContent = `${String(t.springMinutes).padStart(2, '0')}m`;
    this.statAnchorsEl.textContent = String(t.anchorCount).padStart(2, '0');
    this.statSnapsEl.textContent = String(t.snapCount).padStart(2, '0');
    if (this.miniCounterEl) {
      this.miniCounterEl.textContent = `${String(t.totalCycles).padStart(2, '0')} CICLOS`;
    }
  }

  async open() {
    mechAudio.unlock();
    mechAudio.playHeavySwitch(true);
    this.exportStatusEl.textContent = '';
    this.disarmPurge();
    await this.refresh();
    this.drawerEl.classList.add('is-open');
    this.drawerEl.setAttribute('aria-hidden', 'false');

    requestAnimationFrame(() => {
      this.renderRoll();
      this.viewportEl.scrollLeft = this.viewportEl.scrollWidth;
    });
  }

  close() {
    this.disarmPurge();
    this.drawerEl.classList.remove('is-open');
    this.drawerEl.setAttribute('aria-hidden', 'true');
  }

  disarmPurge() {
    this.purgeArmed = false;
    this.purgeBtn.textContent = 'PURGAR REGISTRO';
    if (this.purgeResetTimer) {
      clearTimeout(this.purgeResetTimer);
      this.purgeResetTimer = null;
    }
  }

  renderRoll() {
    const vpWidth = Math.max(320, this.viewportEl.clientWidth || 340);
    const vpHeight = Math.max(170, this.viewportEl.clientHeight || 206);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const slotWidth = 96;
    const minPaperWidth = vpWidth;
    const neededWidth = Math.max(minPaperWidth, 110 + this.entries.length * slotWidth);

    this.canvas.style.width = `${neededWidth}px`;
    this.canvas.style.height = `${vpHeight}px`;
    this.canvas.width = Math.round(neededWidth * dpr);
    this.canvas.height = Math.round(vpHeight * dpr);

    const ctx = this.ctx;
    ctx.save();
    ctx.scale(dpr, dpr);

    this.drawPaperTrack(ctx, neededWidth, vpHeight, this.entries, {
      leftMargin: 38,
      slotWidth,
      drawNeedle: true
    });

    ctx.restore();
  }

  drawPaperTrack(ctx, width, height, entries, opts = {}) {
    const leftMargin = opts.leftMargin ?? 38;
    const slotWidth = opts.slotWidth ?? 96;
    const drawNeedle = opts.drawNeedle ?? false;
    const baselineY = Math.round(height * 0.56);

    // Ivory chart paper background
    ctx.fillStyle = COLORS.bakelite;
    ctx.fillRect(0, 0, width, height);

    // 1px oxidized sage millimeter grid
    ctx.lineWidth = 0.6;
    for (let x = 0; x < width; x += 12) {
      ctx.strokeStyle = x % 60 === 0 ? 'rgba(92, 112, 102, 0.42)' : 'rgba(92, 112, 102, 0.16)';
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, height);
      ctx.stroke();
    }
    for (let y = 0; y < height; y += 12) {
      ctx.strokeStyle = y % 48 === 0 ? 'rgba(92, 112, 102, 0.42)' : 'rgba(92, 112, 102, 0.16)';
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(width, y + 0.5);
      ctx.stroke();
    }

    // Continuous baseline iron-black ink line
    ctx.beginPath();
    ctx.moveTo(0, baselineY + 0.5);
    ctx.lineTo(width, baselineY + 0.5);
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    if (entries.length === 0) {
      ctx.fillStyle = COLORS.sage;
      ctx.font = '500 11px "IBM Plex Mono", monospace';
      ctx.fillText('LINEA BASE LIMPIA · SIN TRAZOS REGISTRADOS', leftMargin, baselineY - 14);
    }

    let cursorX = leftMargin;
    for (const entry of entries) {
      const timeStr = new Date(entry.timestamp).toLocaleTimeString('es-ES', {
        hour: '2-digit',
        minute: '2-digit'
      });

      // Timestamp hairline tag at bottom
      ctx.fillStyle = COLORS.sage;
      ctx.font = '500 9px "IBM Plex Mono", monospace';
      ctx.fillText(timeStr, cursorX, height - 10);

      if (entry.type === 'flywheel') {
        const peak = Math.min(1, (entry.peakOmega || 8) / 22);
        const amp = Math.max(18, peak * (height * 0.36));
        const span = slotWidth - 18;

        // Rhythmic Signal Orange seismic waveform
        ctx.beginPath();
        ctx.moveTo(cursorX, baselineY);
        const steps = 26;
        for (let i = 0; i <= steps; i++) {
          const u = i / steps;
          const env = Math.sin(u * Math.PI);
          const wave = Math.sin(u * Math.PI * 9) * env * amp;
          ctx.lineTo(cursorX + u * span, baselineY - wave);
        }
        ctx.strokeStyle = COLORS.signal;
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Brass brake bar if eddy brake engaged
        if ((entry.brakeMax || 0) > 0.08) {
          ctx.fillStyle = COLORS.brass;
          ctx.fillRect(cursorX, 14, span * Math.min(1, entry.brakeMax), 4);
          ctx.fillStyle = COLORS.ink;
          ctx.font = '600 8px "IBM Plex Mono", monospace';
          ctx.fillText('FRENO', cursorX, 27);
        } else {
          ctx.fillStyle = COLORS.ink;
          ctx.font = '600 8px "IBM Plex Mono", monospace';
          ctx.fillText('VOL', cursorX, 20);
        }
      } else if (entry.type === 'spring') {
        const mins = Math.max(1, Math.round((entry.durationSec || 300) / 60));
        const blockW = Math.min(slotWidth - 12, Math.max(28, 24 + mins * 1.1));
        const blockH = 28;
        const by = baselineY - blockH;

        ctx.fillStyle = 'rgba(197, 157, 71, 0.32)';
        ctx.fillRect(cursorX, by, blockW, blockH);
        ctx.strokeStyle = COLORS.brass;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(cursorX, by, blockW, blockH);

        // Diagonal technical hatching
        ctx.beginPath();
        for (let hx = 4; hx < blockW; hx += 6) {
          ctx.moveTo(cursorX + hx, by);
          ctx.lineTo(cursorX + Math.max(0, hx - 10), by + blockH);
        }
        ctx.strokeStyle = 'rgba(135, 102, 33, 0.45)';
        ctx.lineWidth = 0.8;
        ctx.stroke();

        // Copper distraction pins planted during this spring
        const pins = entry.pins || [];
        for (const p of pins) {
          const px = cursorX + Math.max(4, Math.min(blockW - 4, p * blockW));
          ctx.beginPath();
          ctx.moveTo(px, by - 12);
          ctx.lineTo(px, by + 2);
          ctx.strokeStyle = COLORS.copper;
          ctx.lineWidth = 1.2;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(px, by - 13, 3.2, 0, Math.PI * 2);
          ctx.fillStyle = COLORS.copper;
          ctx.fill();
        }

        ctx.fillStyle = COLORS.ink;
        ctx.font = '600 8.5px "IBM Plex Mono", monospace';
        ctx.fillText(`${mins}m`, cursorX + 3, baselineY + 13);
      } else if (entry.type === 'strings') {
        // Copper twin-chevron rupture impulse
        const cx = cursorX + 26;
        const h = height * 0.32;
        ctx.beginPath();
        ctx.moveTo(cx - 14, baselineY);
        ctx.lineTo(cx - 4, baselineY - h);
        ctx.lineTo(cx, baselineY + h * 0.45);
        ctx.lineTo(cx + 6, baselineY - h * 0.72);
        ctx.lineTo(cx + 16, baselineY);
        ctx.strokeStyle = COLORS.copper;
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = COLORS.ink;
        ctx.font = '600 8px "IBM Plex Mono", monospace';
        ctx.fillText('RUPTURA', cursorX, 20);
      } else if (entry.type === 'anchor') {
        // Signal Orange 90s thermal bar stamp
        const barW = slotWidth - 22;
        ctx.fillStyle = COLORS.signal;
        ctx.fillRect(cursorX, baselineY - 12, barW, 8);
        ctx.fillStyle = COLORS.ink;
        ctx.font = '600 8px "IBM Plex Mono", monospace';
        ctx.fillText('ANCLA 90s', cursorX, baselineY - 18);
        if (entry.label) {
          ctx.fillStyle = COLORS.sage;
          ctx.fillText(entry.label.slice(0, 16), cursorX, baselineY + 13);
        }
      }

      cursorX += slotWidth;
    }

    // Live brass stylus needle at right end of paper roll
    if (drawNeedle) {
      const needleX = Math.max(leftMargin + 24, cursorX + 6);
      ctx.beginPath();
      ctx.moveTo(needleX + 28, 12);
      ctx.lineTo(needleX, baselineY);
      ctx.strokeStyle = COLORS.brass;
      ctx.lineWidth = 2.4;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(needleX, baselineY, 3.6, 0, Math.PI * 2);
      ctx.fillStyle = COLORS.signal;
      ctx.fill();
    }
  }

  async exportTechnicalSheetPNG() {
    mechAudio.unlock();
    mechAudio.playHeavySwitch(true);

    try {
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }
    } catch {
      // proceed with loaded fonts
    }

    const W = 1080;
    const H = 1920;
    const out = document.createElement('canvas');
    out.width = W;
    out.height = H;
    const ctx = out.getContext('2d');

    // Outer industrial matte graphite frame
    ctx.fillStyle = COLORS.chassis;
    ctx.fillRect(0, 0, W, H);

    // Header plate
    ctx.fillStyle = COLORS.chassisDeep;
    ctx.fillRect(48, 48, W - 96, 220);
    ctx.strokeStyle = '#2A3731';
    ctx.lineWidth = 3;
    ctx.strokeRect(48, 48, W - 96, 220);

    ctx.fillStyle = COLORS.bakelite;
    ctx.font = '700 54px "Syne", "Archivo Narrow", sans-serif';
    ctx.fillText('CUERDA · M-74', 86, 132);

    ctx.fillStyle = COLORS.brass;
    ctx.font = '600 24px "Archivo Narrow", sans-serif';
    ctx.fillText('FICHA TÉCNICA DE SISMÓGRAFO MECÁNICO', 86, 180);

    const dateStr = new Date().toLocaleDateString('es-ES', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    });
    ctx.fillStyle = '#8EA498';
    ctx.font = '500 22px "IBM Plex Mono", monospace';
    ctx.fillText(`EMISIÓN LOCAL · ${dateStr} · SIN PUNTUACIONES`, 86, 226);

    // Signal Orange registration accent block
    ctx.fillStyle = COLORS.signal;
    ctx.fillRect(W - 144, 86, 54, 144);

    // Technical Bakelite Paper Body
    const paperX = 48;
    const paperY = 300;
    const paperW = W - 96;
    const paperH = 1280;

    ctx.fillStyle = COLORS.bakelite;
    ctx.fillRect(paperX, paperY, paperW, paperH);
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = 3;
    ctx.strokeRect(paperX, paperY, paperW, paperH);

    // Render up to 3 stacked seismograph paper bands (max 8 entries per band)
    const bandH = 340;
    const chunkSize = 8;
    const bands = [];
    for (let i = 0; i < Math.max(1, Math.min(3, Math.ceil(this.entries.length / chunkSize))); i++) {
      bands.push(this.entries.slice(i * chunkSize, (i + 1) * chunkSize));
    }

    bands.forEach((bandEntries, idx) => {
      const bx = paperX + 24;
      const by = paperY + 34 + idx * (bandH + 26);
      const bw = paperW - 48;

      ctx.save();
      ctx.translate(bx, by);
      ctx.beginPath();
      ctx.rect(0, 0, bw, bandH);
      ctx.clip();

      this.drawPaperTrack(ctx, bw, bandH, bandEntries, {
        leftMargin: 36,
        slotWidth: 108,
        drawNeedle: idx === bands.length - 1
      });

      ctx.restore();
      ctx.strokeStyle = COLORS.sage;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(bx, by, bw, bandH);
    });

    // Tabular observational summary inside paper footer
    const totals = this.computeTotals();
    const tableY = paperY + paperH - 150;
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(paperX + 24, tableY);
    ctx.lineTo(paperX + paperW - 24, tableY);
    ctx.stroke();

    const cols = [
      { k: 'CICLOS DE DESCARGA', v: String(totals.totalCycles).padStart(2, '0') },
      { k: 'TIEMPO BAJO CUERDA', v: `${totals.springMinutes} MIN` },
      { k: 'ANCLAS 90s', v: String(totals.anchorCount).padStart(2, '0') },
      { k: 'ALFILERES COBRE', v: String(totals.totalPins).padStart(2, '0') }
    ];

    cols.forEach((c, idx) => {
      const cx = paperX + 32 + idx * 232;
      ctx.fillStyle = COLORS.sage;
      ctx.font = '700 18px "Archivo Narrow", sans-serif';
      ctx.fillText(c.k, cx, tableY + 42);
      ctx.fillStyle = COLORS.ink;
      ctx.font = '600 42px "IBM Plex Mono", monospace';
      ctx.fillText(c.v, cx, tableY + 98);
    });

    // Bottom Seal Plate
    ctx.fillStyle = COLORS.chassisDeep;
    ctx.fillRect(48, 1620, W - 96, 252);
    ctx.strokeStyle = COLORS.brass;
    ctx.lineWidth = 2;
    ctx.strokeRect(48, 1620, W - 96, 252);

    // Geometric precision seal emblem
    const sx = 164;
    const sy = 1746;
    ctx.beginPath();
    ctx.arc(sx, sy, 68, 0, Math.PI * 2);
    ctx.strokeStyle = COLORS.brass;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(sx, sy, 48, 0, Math.PI * 2);
    ctx.strokeStyle = COLORS.bakelite;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(sx, sy, 12, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.signal;
    ctx.fill();

    ctx.fillStyle = COLORS.bakelite;
    ctx.font = '700 32px "Archivo Narrow", sans-serif';
    ctx.fillText('CUERDA · REGISTRO MECÁNICO', 274, 1732);

    ctx.fillStyle = '#8EA498';
    ctx.font = '400 21px "IBM Plex Mono", monospace';
    ctx.fillText('INSTRUMENTO TÁCTIL OFFLINE · CALIBRACIÓN SUIZA 1974', 274, 1780);
    ctx.fillText(`DESCARGAS VOLANTE: ${totals.flywheelCount} · RUPTURAS CUERDA: ${totals.snapCount}`, 274, 1818);

    const blob = await new Promise((resolve) => out.toBlob(resolve, 'image/png'));
    if (!blob) return;

    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const fileName = `cuerda-ficha-${stamp}.png`;
    const file = new File([blob], fileName, { type: 'image/png' });

    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.canShare === 'function' &&
      navigator.canShare({ files: [file] })
    ) {
      try {
        await navigator.share({
          files: [file],
          title: 'CUERDA · Ficha del Sismógrafo'
        });
        this.exportStatusEl.textContent = 'FICHA COMPARTIDA';
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') {
          this.exportStatusEl.textContent = 'ENVÍO CANCELADO';
          return;
        }
      }
    }

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);

    this.exportStatusEl.textContent = `FICHA EXPORTADA (${fileName})`;
  }

  bindEvents() {
    // Upward drag OR click on bottom pull-tab
    let pullStartY = null;
    let pullTriggered = false;

    this.tabBtn.addEventListener('pointerdown', (ev) => {
      pullStartY = ev.clientY;
      pullTriggered = false;
    });

    this.tabBtn.addEventListener('pointermove', (ev) => {
      if (pullStartY === null || pullTriggered) return;
      if (pullStartY - ev.clientY > 18) {
        pullTriggered = true;
        this.open();
      }
    });

    this.tabBtn.addEventListener('pointerup', () => {
      pullStartY = null;
    });

    this.tabBtn.addEventListener('click', () => {
      if (!pullTriggered) {
        this.open();
      }
      pullTriggered = false;
    });

    this.closeBtn.addEventListener('click', () => {
      mechAudio.playHeavySwitch(false);
      this.close();
    });

    this.drawerEl.addEventListener('click', (ev) => {
      if (ev.target === this.drawerEl) this.close();
    });

    this.printBtn.addEventListener('click', () => {
      this.exportTechnicalSheetPNG();
    });

    this.purgeBtn.addEventListener('click', async () => {
      mechAudio.unlock();
      if (!this.purgeArmed) {
        this.purgeArmed = true;
        this.purgeBtn.textContent = 'CONFIRMAR PURGA';
        mechAudio.playHeavySwitch(false);
        this.purgeResetTimer = setTimeout(() => this.disarmPurge(), 3500);
        return;
      }

      this.disarmPurge();
      mechAudio.playPaperTear();
      mechAudio.vibrate(25);
      await purgeSeismo();
      await this.refresh();
      this.renderRoll();
      this.exportStatusEl.textContent = 'REGISTRO PURGADO';
    });
  }
}
