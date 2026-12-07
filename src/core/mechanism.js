export const TEETH = 36;
export const TOOTH_ANGLE = (Math.PI * 2) / TEETH;
export const MINUTES_PER_REV = 5;
export const MAX_SPRING_MIN = 60;
export const MAX_SPRING_SEC = MAX_SPRING_MIN * 60;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export class MechanismEngine {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;

    this.mode = 'flywheel'; // 'flywheel' | 'spring'
    this.angle = 0;
    this.omega = 0;
    this.isDraggingDial = false;

    // Ratchet pawl kick (0..1)
    this.pawlKick = 0;
    this.lastToothIdx = 0;

    // Magnetic brake (auto-entrainment)
    this.fastSpinTimer = 0;
    this.fastGraceTimer = 0;
    this.idleCoolTimer = 0;
    this.brakeActive = false;
    this.brakeLevel = 0; // 0..1 ramped over 45s

    // Flywheel discharge burst tracking
    this.burstActive = false;
    this.burstTeeth = 0;
    this.burstPeakOmega = 0;
    this.burstDuration = 0;
    this.burstBrakeMax = 0;

    // Mainspring state
    this.springRemainingSec = 0;
    this.springTotalSec = 0;
    this.springRunning = false;
    this.isWinding = false;
    this.windFadeTimer = 0;
    this.windAccumAngle = 0;
    this.springPins = [];
    this.escapementTimer = 0;
    this.escapementParity = 0;
    this.balancePhase = 0;

    // Multi-touch copper strings
    this.tensionActive = false;
    this.tensionLockedUntilRelease = false;
    this.tensionPoints = [];
    this.tensionStrain = 0;
    this.tensionPhase = 0;
    this.snapEffect = null;
  }

  setMode(nextMode) {
    if (nextMode !== 'flywheel' && nextMode !== 'spring') return;
    if (this.mode === nextMode) return;
    this.mode = nextMode;
    this.omega = 0;
    this.isDraggingDial = false;
    this.isWinding = false;
    this.windFadeTimer = 0;
    this.fastSpinTimer = 0;
    this.fastGraceTimer = 0;
    this.brakeActive = false;
    this.brakeLevel = 0;
    this.burstActive = false;
    this.burstTeeth = 0;
    this.lastToothIdx = Math.floor(this.angle / TOOTH_ANGLE);
    if (this.callbacks.onModeChange) {
      this.callbacks.onModeChange(this.mode);
    }
  }

  beginDialDrag() {
    this.isDraggingDial = true;
    if (this.mode === 'spring') {
      if (!this.springRunning && this.springRemainingSec <= 5) {
        this.springPins = [];
      }
      this.springRunning = false;
      this.isWinding = true;
      this.windFadeTimer = 0.6;
      this.windAccumAngle = 0;
    }
  }

  applyDialDrag(deltaAngle, dt) {
    if (dt <= 0) return;
    if (this.mode === 'flywheel') {
      // Softly limit instantaneous speed when eddy brake is engaged
      const maxOmega = this.brakeActive
        ? 0.17 + 27.8 * Math.pow(1 - this.brakeLevel, 2.6)
        : 32;
      const rawOmega = deltaAngle / Math.max(0.008, dt);
      const dampedOmega =
        Math.abs(rawOmega) > maxOmega
          ? Math.sign(rawOmega) * (maxOmega + (Math.abs(rawOmega) - maxOmega) * 0.18)
          : rawOmega;

      const appliedDelta = dampedOmega * dt;
      this.angle += appliedDelta;
      this.omega = this.omega * 0.45 + dampedOmega * 0.55;
      this.checkToothCrossing();
      this.registerBurstActivity(Math.abs(this.omega));
    } else {
      // Mainspring winding: clockwise (+) winds, counter-clockwise (-) unwinds
      this.angle += deltaAngle;
      const deltaSec = (deltaAngle / (Math.PI * 2)) * (MINUTES_PER_REV * 60);
      this.springRemainingSec = clamp(this.springRemainingSec + deltaSec, 0, MAX_SPRING_SEC);
      this.springTotalSec = Math.max(this.springRemainingSec, this.springTotalSec);
      this.isWinding = true;
      this.windFadeTimer = 0.6;

      this.windAccumAngle += deltaAngle;
      const tickStep = Math.PI / 6; // every 30 deg
      if (Math.abs(this.windAccumAngle) >= tickStep) {
        this.windAccumAngle %= tickStep;
        if (this.callbacks.onWindTick) {
          this.callbacks.onWindTick(this.springRemainingSec / MAX_SPRING_SEC);
        }
      }
    }
  }

  endDialDrag() {
    this.isDraggingDial = false;
    if (this.mode === 'spring') {
      this.isWinding = false;
      this.windFadeTimer = 0.6;
      if (this.springRemainingSec > 5) {
        if (!this.springRunning && this.springTotalSec < this.springRemainingSec) {
          this.springTotalSec = this.springRemainingSec;
        } else if (this.springTotalSec === 0) {
          this.springTotalSec = this.springRemainingSec;
        }
        this.springTotalSec = Math.max(this.springRemainingSec, this.springTotalSec);
        this.springRunning = true;
      } else {
        this.springRemainingSec = 0;
        this.springTotalSec = 0;
        this.springRunning = false;
      }
    }
  }

  startQuickSpring(minutes = 15) {
    const sec = clamp(minutes * 60, 60, MAX_SPRING_SEC);
    this.mode = 'spring';
    this.omega = 0;
    this.springTotalSec = sec;
    this.springRemainingSec = sec;
    this.springPins = [];
    this.springRunning = true;
    this.isWinding = false;
    this.windFadeTimer = 0;
    this.angle = (sec / (MINUTES_PER_REV * 60)) * Math.PI * 2;
    this.lastToothIdx = Math.floor(this.angle / TOOTH_ANGLE);
    if (this.callbacks.onModeChange) {
      this.callbacks.onModeChange(this.mode);
    }
  }

  plantDistractionPin() {
    if (this.mode !== 'spring' || !this.springRunning || this.springTotalSec <= 0) {
      return false;
    }
    const progress = clamp(1 - this.springRemainingSec / this.springTotalSec, 0.01, 0.99);
    const pin = {
      id: Date.now() + Math.random(),
      progress,
      angleAtPlant: this.angle
    };
    this.springPins.push(pin);
    if (this.callbacks.onPinPlanted) {
      this.callbacks.onPinPlanted(pin, this.springPins.length);
    }
    return true;
  }

  updateTensionPoints(points, dialRadius) {
    if (!points || points.length < 2) {
      if (points && points.length === 0) {
        this.tensionLockedUntilRelease = false;
      }
      if (this.tensionActive) {
        this.tensionActive = false;
        this.tensionPoints = [];
        this.tensionStrain = 0;
        if (this.callbacks.onTensionUpdate) {
          this.callbacks.onTensionUpdate(false, 0, 0);
        }
      }
      return;
    }

    if (this.tensionLockedUntilRelease) {
      return;
    }

    this.tensionActive = true;
    this.tensionPoints = points.slice(0, 3);

    // Max pairwise span
    let maxDist = 0;
    for (let i = 0; i < this.tensionPoints.length; i++) {
      for (let j = i + 1; j < this.tensionPoints.length; j++) {
        const dx = this.tensionPoints[i].x - this.tensionPoints[j].x;
        const dy = this.tensionPoints[i].y - this.tensionPoints[j].y;
        const d = Math.hypot(dx, dy);
        if (d > maxDist) maxDist = d;
      }
    }

    const ruptureDist = clamp(dialRadius * 1.42, 155, 235);
    const strain = clamp((maxDist - 28) / (ruptureDist - 28), 0, 1.15);
    this.tensionStrain = strain;

    if (strain >= 1.0) {
      this.triggerSnap();
      return;
    }

    if (this.callbacks.onTensionUpdate) {
      this.callbacks.onTensionUpdate(true, strain, this.tensionPoints.length);
    }
  }

  triggerSnap() {
    const pts = this.tensionPoints.map((p) => ({ x: p.x, y: p.y }));
    let cx = 0;
    let cy = 0;
    for (const p of pts) {
      cx += p.x;
      cy += p.y;
    }
    cx /= Math.max(1, pts.length);
    cy /= Math.max(1, pts.length);

    this.snapEffect = {
      time: 0,
      duration: 0.58,
      center: { x: cx, y: cy },
      points: pts
    };

    this.tensionActive = false;
    this.tensionLockedUntilRelease = true;
    this.tensionPoints = [];
    this.tensionStrain = 0;

    if (this.callbacks.onStringsSnap) {
      this.callbacks.onStringsSnap(pts.length);
    }
  }

  registerBurstActivity(absOmega) {
    if (absOmega > 0.6) {
      if (!this.burstActive) {
        this.burstActive = true;
        this.burstTeeth = 0;
        this.burstPeakOmega = absOmega;
        this.burstDuration = 0;
        this.burstBrakeMax = this.brakeLevel;
      }
      if (absOmega > this.burstPeakOmega) {
        this.burstPeakOmega = absOmega;
      }
      if (this.brakeLevel > this.burstBrakeMax) {
        this.burstBrakeMax = this.brakeLevel;
      }
    }
  }

  checkToothCrossing() {
    const currentIdx = Math.floor(this.angle / TOOTH_ANGLE);
    const diff = Math.abs(currentIdx - this.lastToothIdx);
    if (diff > 0) {
      this.lastToothIdx = currentIdx;
      const hits = Math.min(3, diff);
      this.pawlKick = 1;
      this.burstTeeth += diff;
      if (this.callbacks.onToothClick) {
        for (let i = 0; i < hits; i++) {
          this.callbacks.onToothClick(Math.abs(this.omega), this.brakeLevel);
        }
      }
    }
  }

  step(dt) {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));

    // Decay pawl kick
    if (this.pawlKick > 0) {
      this.pawlKick = Math.max(0, this.pawlKick - safeDt * 9.5);
    }

    // Tension strings oscillation & snap shockwave decay
    if (this.tensionActive) {
      this.tensionPhase += safeDt * (18 + this.tensionStrain * 42);
    }
    if (this.snapEffect) {
      this.snapEffect.time += safeDt;
      if (this.snapEffect.time >= this.snapEffect.duration) {
        this.snapEffect = null;
      }
    }

    if (this.mode === 'flywheel') {
      const absOmega = Math.abs(this.omega);

      // Track sustained nervous spinning (> 3s) for magnetic eddy-current brake
      if (absOmega > 1.4) {
        this.fastSpinTimer += safeDt;
        this.fastGraceTimer = 0.65;
        this.idleCoolTimer = 0;
      } else if (this.fastGraceTimer > 0) {
        this.fastGraceTimer -= safeDt;
      } else {
        this.fastSpinTimer = Math.max(0, this.fastSpinTimer - safeDt * 0.5);
      }

      if (this.fastSpinTimer >= 3.0) {
        this.brakeActive = true;
      }

      if (this.brakeActive) {
        if (absOmega > 0.35 || this.isDraggingDial) {
          this.brakeLevel = clamp(this.brakeLevel + safeDt / 45, 0, 1);
          this.idleCoolTimer = 0;
        } else {
          this.idleCoolTimer += safeDt;
          if (this.idleCoolTimer > 5.0) {
            this.brakeLevel = Math.max(0, this.brakeLevel - safeDt * 0.14);
            if (this.brakeLevel <= 0.01) {
              this.brakeLevel = 0;
              this.brakeActive = false;
              this.fastSpinTimer = 0;
            }
          }
        }
      }

      if (this.burstActive) {
        this.burstDuration += safeDt;
        if (this.brakeLevel > this.burstBrakeMax) {
          this.burstBrakeMax = this.brakeLevel;
        }
      }

      if (!this.isDraggingDial) {
        // Free-spin rotational physics with eddy-current drag
        const maxOmega = this.brakeActive
          ? 0.17 + 27.8 * Math.pow(1 - this.brakeLevel, 2.6)
          : 40;

        if (this.brakeActive && absOmega > maxOmega) {
          const excess = absOmega - maxOmega;
          const brakeDrag = Math.exp(-(2.4 + this.brakeLevel * 5.2) * safeDt);
          this.omega = Math.sign(this.omega) * (maxOmega + excess * brakeDrag);
        }

        const frictionRate = 0.72 + (this.brakeActive ? this.brakeLevel * 1.15 : 0);
        this.omega *= Math.exp(-frictionRate * safeDt);

        if (Math.abs(this.omega) < 0.04) {
          this.omega = 0;
          if (this.burstActive) {
            if (this.burstTeeth >= 10 && this.callbacks.onFlywheelSession) {
              this.callbacks.onFlywheelSession({
                durationSec: Math.max(1, Math.round(this.burstDuration)),
                peakOmega: Number(this.burstPeakOmega.toFixed(2)),
                brakeMax: Number(this.burstBrakeMax.toFixed(2))
              });
            }
            this.burstActive = false;
            this.burstTeeth = 0;
            this.burstPeakOmega = 0;
            this.burstDuration = 0;
            this.burstBrakeMax = 0;
          }
        } else {
          this.angle += this.omega * safeDt;
          this.checkToothCrossing();
        }
      }
    } else {
      // Mainspring mode
      if (!this.isWinding && this.windFadeTimer > 0) {
        this.windFadeTimer = Math.max(0, this.windFadeTimer - safeDt);
      }

      if (this.springRunning && this.springRemainingSec > 0) {
        this.springRemainingSec -= safeDt;
        // Visually unwind dial proportional to 5 min / rev
        this.angle -= (safeDt / (MINUTES_PER_REV * 60)) * Math.PI * 2;
        this.balancePhase += safeDt * Math.PI * 2;

        this.escapementTimer += safeDt;
        if (this.escapementTimer >= 1.0) {
          this.escapementTimer -= 1.0;
          this.escapementParity = (this.escapementParity + 1) % 2;
          if (this.callbacks.onEscapementBeat) {
            this.callbacks.onEscapementBeat(this.escapementParity);
          }
        }

        if (this.springRemainingSec <= 0) {
          this.springRemainingSec = 0;
          this.springRunning = false;
          const completed = {
            durationSec: Math.max(10, Math.round(this.springTotalSec)),
            pins: this.springPins.map((p) => Number(p.progress.toFixed(3)))
          };
          if (this.callbacks.onSpringComplete) {
            this.callbacks.onSpringComplete(completed);
          }
        }
      }
    }
  }

  getWindingMinutes() {
    return Math.max(1, Math.round(this.springRemainingSec / 60));
  }

  getWindingLabelOpacity() {
    if (this.mode !== 'spring') return 0;
    if (this.isWinding && this.springRemainingSec > 5) return 1;
    if (this.windFadeTimer > 0 && this.springRemainingSec > 5) {
      return clamp(this.windFadeTimer / 0.6, 0, 1);
    }
    return 0;
  }

  getSpringTension01() {
    return clamp(this.springRemainingSec / MAX_SPRING_SEC, 0, 1);
  }
}
