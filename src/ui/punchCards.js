import { addCard, computePunchPattern, deleteCard, getCards } from '../storage/vaultDB.js';
import { mechAudio } from '../audio/mechAudio.js';

export class PunchCardsUI {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.cards = [];
    this.isSubmitting = false;

    this.tabBtn = document.getElementById('btn-park-loop');
    this.vaultBtn = document.getElementById('btn-vault-count');
    this.vaultCountEl = document.getElementById('vault-count-text');

    this.feederEl = document.getElementById('punch-feeder');
    this.sheetEl = this.feederEl.querySelector('.punch-card-sheet');
    this.closeFeederBtn = document.getElementById('btn-close-feeder');
    this.inputEl = document.getElementById('punch-input');
    this.holesPreviewEl = document.getElementById('punch-holes-preview');
    this.charCountEl = document.getElementById('punch-char-count');
    this.leverTrackEl = document.getElementById('punch-lever-track');
    this.leverKnobEl = document.getElementById('btn-punch-lever');

    this.vaultEl = document.getElementById('punch-vault');
    this.closeVaultBtn = document.getElementById('btn-close-vault');
    this.vaultListEl = document.getElementById('vault-cards-list');

    this.bindEvents();
  }

  async refresh() {
    this.cards = await getCards();
    const countStr = String(this.cards.length).padStart(2, '0');
    this.vaultCountEl.textContent = `[${countStr}]`;
    if (this.vaultEl.classList.contains('is-open')) {
      this.renderVaultList();
    }
  }

  getCount() {
    return this.cards.length;
  }

  openFeeder() {
    mechAudio.unlock();
    mechAudio.playHeavySwitch(true);
    this.closeVault();
    this.sheetEl.classList.remove('is-retracting');
    this.leverKnobEl.style.transform = 'translateX(0px)';
    this.feederEl.classList.add('is-open');
    this.feederEl.setAttribute('aria-hidden', 'false');
    this.updatePreview();
    setTimeout(() => this.inputEl.focus(), 80);
  }

  closeFeeder() {
    this.feederEl.classList.remove('is-open');
    this.feederEl.setAttribute('aria-hidden', 'true');
  }

  async openVault() {
    mechAudio.unlock();
    mechAudio.playHeavySwitch(true);
    this.closeFeeder();
    await this.refresh();
    this.renderVaultList();
    this.vaultEl.classList.add('is-open');
    this.vaultEl.setAttribute('aria-hidden', 'false');
  }

  closeVault() {
    this.vaultEl.classList.remove('is-open');
    this.vaultEl.setAttribute('aria-hidden', 'true');
  }

  updatePreview() {
    const val = this.inputEl.value;
    const len = String(val.length).padStart(3, '0');
    this.charCountEl.textContent = `${len}/100`;

    const pattern = computePunchPattern(val || 'CUERDA');
    this.holesPreviewEl.innerHTML = '';
    for (let i = 0; i < pattern.length; i++) {
      const hole = document.createElement('span');
      hole.className = 'punch-hole-dot';
      hole.style.transform = `translateY(${(pattern[i] % 3) * 2 - 2}px)`;
      hole.style.opacity = val.trim().length > 0 ? '1' : '0.28';
      this.holesPreviewEl.appendChild(hole);
    }
  }

  async submitPunchCard() {
    if (this.isSubmitting) return;
    const text = this.inputEl.value.trim();
    if (!text) {
      this.inputEl.focus();
      return;
    }

    this.isSubmitting = true;
    mechAudio.unlock();
    mechAudio.playPunchPress();
    mechAudio.vibrate([16, 25, 16]);

    // Visually reveal punched holes and retract up into slot
    this.sheetEl.classList.add('is-retracting');
    await addCard(text);
    await this.refresh();

    setTimeout(() => {
      this.inputEl.value = '';
      this.updatePreview();
      this.closeFeeder();
      this.sheetEl.classList.remove('is-retracting');
      this.leverKnobEl.style.transform = 'translateX(0px)';
      this.isSubmitting = false;
      if (this.callbacks.onCardParked) {
        this.callbacks.onCardParked(this.cards.length);
      }
    }, 320);
  }

  renderVaultList() {
    this.vaultListEl.innerHTML = '';
    if (this.cards.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'vault-empty';
      empty.textContent = 'RANURA VACÍA · SIN BUCLES APARCADOS';
      this.vaultListEl.appendChild(empty);
      return;
    }

    for (const card of this.cards) {
      const el = document.createElement('article');
      el.className = 'vault-card';
      el.dataset.id = card.id;

      const date = new Date(card.createdAt);
      const timeStr = date.toLocaleTimeString('es-ES', {
        hour: '2-digit',
        minute: '2-digit'
      });

      const meta = document.createElement('div');
      meta.className = 'vault-card-meta';
      const idSpan = document.createElement('span');
      idSpan.textContent = `TARJETA · ${timeStr}`;
      const dragHint = document.createElement('span');
      dragHint.textContent = 'DESLIZAR → RASGAR';
      meta.append(idSpan, dragHint);

      const body = document.createElement('p');
      body.className = 'vault-card-text';
      body.textContent = card.text;

      const footer = document.createElement('div');
      footer.className = 'vault-card-footer';

      const holes = document.createElement('div');
      holes.className = 'vault-card-holes';
      const pattern = card.punchedPattern || computePunchPattern(card.text);
      for (let i = 0; i < Math.min(12, pattern.length); i++) {
        const h = document.createElement('span');
        h.style.transform = `translateY(${(pattern[i] % 3) - 1}px)`;
        holes.appendChild(h);
      }

      const tearBtn = document.createElement('button');
      tearBtn.type = 'button';
      tearBtn.className = 'tear-card-btn';
      tearBtn.textContent = 'RASGAR';
      tearBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.tearCard(card.id, el);
      });

      footer.append(holes, tearBtn);
      el.append(meta, body, footer);

      this.attachSwipeToTear(el, card.id);
      this.vaultListEl.appendChild(el);
    }
  }

  attachSwipeToTear(cardEl, cardId) {
    let startX = null;
    let startY = null;
    let dx = 0;

    cardEl.addEventListener('pointerdown', (ev) => {
      if (ev.target.closest('.tear-card-btn')) return;
      startX = ev.clientX;
      startY = ev.clientY;
      dx = 0;
    });

    cardEl.addEventListener('pointermove', (ev) => {
      if (startX === null) return;
      const moveX = ev.clientX - startX;
      const moveY = Math.abs(ev.clientY - startY);
      if (moveY > 28 && Math.abs(moveX) < 16) {
        startX = null;
        cardEl.style.transform = '';
        return;
      }
      dx = moveX;
      if (Math.abs(dx) > 10) {
        cardEl.style.transition = 'none';
        cardEl.style.transform = `translateX(${dx}px) rotate(${dx * 0.03}deg)`;
        cardEl.style.opacity = String(Math.max(0.25, 1 - Math.abs(dx) / 190));
      }
    });

    const endSwipe = () => {
      if (startX === null) return;
      startX = null;
      cardEl.style.transition = '';
      if (Math.abs(dx) > 85) {
        this.tearCard(cardId, cardEl);
      } else {
        cardEl.style.transform = '';
        cardEl.style.opacity = '';
      }
    };

    cardEl.addEventListener('pointerup', endSwipe);
    cardEl.addEventListener('pointercancel', endSwipe);
  }

  async tearCard(cardId, cardEl) {
    mechAudio.unlock();
    mechAudio.playPaperTear();
    mechAudio.vibrate([12, 22, 10]);
    cardEl.classList.add('is-tearing');
    await deleteCard(cardId);
    setTimeout(async () => {
      await this.refresh();
    }, 180);
  }

  bindEvents() {
    // Support both downward drag AND click on top pull-tab
    let pullStartY = null;
    let pullTriggered = false;

    this.tabBtn.addEventListener('pointerdown', (ev) => {
      pullStartY = ev.clientY;
      pullTriggered = false;
    });

    this.tabBtn.addEventListener('pointermove', (ev) => {
      if (pullStartY === null || pullTriggered) return;
      if (ev.clientY - pullStartY > 20) {
        pullTriggered = true;
        this.openFeeder();
      }
    });

    this.tabBtn.addEventListener('pointerup', () => {
      pullStartY = null;
    });

    this.tabBtn.addEventListener('click', () => {
      if (!pullTriggered) {
        this.openFeeder();
      }
      pullTriggered = false;
    });

    this.vaultBtn.addEventListener('click', () => this.openVault());
    this.closeFeederBtn.addEventListener('click', () => this.closeFeeder());
    this.closeVaultBtn.addEventListener('click', () => this.closeVault());

    this.feederEl.addEventListener('click', (ev) => {
      if (ev.target === this.feederEl) this.closeFeeder();
    });
    this.vaultEl.addEventListener('click', (ev) => {
      if (ev.target === this.vaultEl) this.closeVault();
    });

    this.inputEl.addEventListener('input', () => this.updatePreview());
    this.inputEl.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' && !ev.shiftKey) {
        ev.preventDefault();
        this.submitPunchCard();
      }
    });

    // Horizontal slide-to-punch lever (also supports single click)
    let leverStartX = null;
    let leverMoved = 0;

    this.leverKnobEl.addEventListener('pointerdown', (ev) => {
      ev.stopPropagation();
      leverStartX = ev.clientX;
      leverMoved = 0;
      if (this.leverKnobEl.setPointerCapture) {
        try {
          this.leverKnobEl.setPointerCapture(ev.pointerId);
        } catch {
          // ignore
        }
      }
    });

    this.leverKnobEl.addEventListener('pointermove', (ev) => {
      if (leverStartX === null) return;
      const trackWidth = this.leverTrackEl.clientWidth - this.leverKnobEl.clientWidth - 6;
      const dx = Math.max(0, Math.min(trackWidth, ev.clientX - leverStartX));
      leverMoved = dx;
      this.leverKnobEl.style.transform = `translateX(${dx}px)`;
      if (dx >= trackWidth * 0.72) {
        leverStartX = null;
        this.submitPunchCard();
      }
    });

    const releaseLever = () => {
      if (leverStartX === null) return;
      leverStartX = null;
      if (leverMoved < 10) {
        this.submitPunchCard();
      } else {
        this.leverKnobEl.style.transform = 'translateX(0px)';
      }
    };

    this.leverKnobEl.addEventListener('pointerup', releaseLever);
    this.leverKnobEl.addEventListener('pointercancel', releaseLever);
  }
}
