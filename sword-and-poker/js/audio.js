/**
 * 소드 앤 포커 — Web Audio 합성 효과음 엔진
 */
(function (root) {
  'use strict';

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.muted = false;
    }

    ensureContext() {
      if (this.muted) return null;
      if (!this.ctx && typeof window !== 'undefined') {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          try {
            this.ctx = new AudioCtx();
          } catch (_) {
            this.ctx = null;
          }
        }
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    toggleMute() {
      this.muted = !this.muted;
      return this.muted;
    }

    tone(freq, duration, type, volume, delaySec, endFreq) {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime + (delaySec || 0);
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type || 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(volume || 0.12, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    select() {
      this.tone(520, 0.06, 'sine', 0.08, 0, 640);
    }

    place() {
      this.tone(240, 0.08, 'triangle', 0.14, 0, 140);
      this.tone(680, 0.05, 'sine', 0.06, 0.01, 520);
    }

    undo() {
      this.tone(420, 0.08, 'sine', 0.09, 0, 280);
    }

    attack(rankLevel) {
      const base = 260 + Math.min(rankLevel || 1, 9) * 45;
      this.tone(base, 0.14, 'sawtooth', 0.11, 0, base * 1.45);
      this.tone(base * 1.5, 0.18, 'triangle', 0.12, 0.06, base * 2);
    }

    combo() {
      this.tone(523.25, 0.12, 'triangle', 0.12, 0);
      this.tone(659.25, 0.12, 'triangle', 0.12, 0.08);
      this.tone(783.99, 0.18, 'triangle', 0.14, 0.16);
      this.tone(1046.5, 0.25, 'sine', 0.12, 0.24);
    }

    enemyHit() {
      this.tone(180, 0.18, 'sawtooth', 0.14, 0, 75);
      this.tone(110, 0.22, 'square', 0.08, 0.04, 55);
    }

    fireball() {
      this.tone(460, 0.16, 'sawtooth', 0.12, 0, 150);
      this.tone(220, 0.24, 'square', 0.1, 0.08, 90);
    }

    heal() {
      this.tone(440, 0.12, 'sine', 0.1, 0);
      this.tone(554.37, 0.14, 'sine', 0.1, 0.08);
      this.tone(659.25, 0.22, 'sine', 0.11, 0.16);
    }

    redraw() {
      this.tone(320, 0.06, 'triangle', 0.08, 0, 480);
      this.tone(380, 0.06, 'triangle', 0.08, 0.06, 560);
      this.tone(460, 0.08, 'triangle', 0.09, 0.12, 660);
    }

    coin() {
      this.tone(987.77, 0.08, 'sine', 0.1, 0);
      this.tone(1318.5, 0.16, 'sine', 0.11, 0.07);
    }

    boardReset() {
      this.tone(300, 0.1, 'sine', 0.09, 0, 450);
      this.tone(450, 0.14, 'sine', 0.09, 0.1, 600);
    }

    victory() {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((n, i) => this.tone(n, 0.24, 'triangle', 0.12, i * 0.11));
    }

    gameOver() {
      const notes = [330, 293.66, 246.94, 196];
      notes.forEach((n, i) => this.tone(n, 0.26, 'sawtooth', 0.09, i * 0.14));
    }
  }

  root.SNP = root.SNP || {};
  root.SNP.Audio = new SoundEngine();
})(typeof window !== 'undefined' ? window : globalThis);
