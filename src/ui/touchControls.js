// Mobile touch controls: virtual joystick, touch-drag camera look, and action buttons

export function isForcedTouchMode() {
  return new URLSearchParams(window.location.search).get('touch') === '1';
}

export function detectTouchDevice() {
  if (isForcedTouchMode()) return true;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const anyFine = window.matchMedia?.('(any-pointer: fine)').matches ?? false;
  return coarse && !anyFine;
}

export class TouchControls {
  constructor(canvas, callbacks) {
    this.canvas = canvas;
    this.callbacks = callbacks;
    this.isTouch = detectTouchDevice();
    this.active = false;

    this.joystickId = null;
    this.lookId = null;
    this.lastLookX = 0;
    this.lastLookY = 0;
    this._holdResetters = [];

    this.elJoystick = document.getElementById('touch-joystick');
    this.elKnob = document.getElementById('touch-joystick-knob');
    this.elBtnMenu = document.getElementById('btn-touch-menu');
    this.elBtnInv = document.getElementById('btn-touch-inv');
    this.elBtnFly = document.getElementById('btn-touch-fly');
    this.elBtnMap = document.getElementById('btn-touch-map');
    this.elBtnZoom = document.getElementById('btn-touch-zoom');
    this.elBtnVillage = document.getElementById('btn-touch-village');
    this.elBtnLandmark = document.getElementById('btn-touch-landmark');

    this.elBtnBreak = document.getElementById('btn-touch-break');
    this.elBtnPlace = document.getElementById('btn-touch-place');
    this.elBtnJump = document.getElementById('btn-touch-jump');
    this.elBtnDescend = document.getElementById('btn-touch-descend');

    this.forcedTouch = isForcedTouchMode();
    if (this.isTouch) {
      document.body.classList.add('touch-device');
    }

    // Dynamic input mode switching: touch enables touch UI, real mouse switches back to mouse/PointerLock
    window.addEventListener('touchstart', () => {
      if (!this.isTouch) {
        this.isTouch = true;
        document.body.classList.add('touch-device');
      }
    }, { passive: true });

    const onMousePointer = (e) => {
      if (e.pointerType === 'mouse' && this.isTouch && !this.forcedTouch) {
        this.isTouch = false;
        document.body.classList.remove('touch-device');
        this.resetAll();
      }
    };
    window.addEventListener('pointerdown', onMousePointer, { passive: true });
    window.addEventListener('pointermove', onMousePointer, { passive: true });

    this.bindJoystick();
    this.bindLook();
    this.bindButtons();
  }

  setPlaying(playing) {
    this.active = playing;
    document.body.classList.toggle('playing', playing);
    if (!playing) {
      this.resetAll();
    }
  }

  setGameMode(mode) {
    if (this.elBtnFly) {
      this.elBtnFly.classList.toggle('hidden', mode !== 'creative');
    }
  }

  setFlyActive(flying) {
    this.elBtnFly?.classList.toggle('active', !!flying);
    if (this.elBtnDescend) {
      this.elBtnDescend.textContent = flying ? '⬇ 下降' : '⚡ 衝刺';
    }
  }

  setMapActive(shown) {
    this.elBtnMap?.classList.toggle('active', !!shown);
  }

  setZoomActive(zooming) {
    this.elBtnZoom?.classList.toggle('active', !!zooming);
  }

  resetAll() {
    this.joystickId = null;
    this.lookId = null;
    for (const reset of this._holdResetters) reset();
    if (this.elKnob) {
      this.elKnob.style.transform = 'translate(0px, 0px)';
    }
    this.callbacks.onMove?.(0, 0);
    this.callbacks.onBreakEnd?.();
    this.callbacks.onJumpEnd?.();
    this.callbacks.onDescendEnd?.();
    this.elBtnBreak?.classList.remove('pressed');
    this.elBtnPlace?.classList.remove('pressed');
    this.elBtnJump?.classList.remove('pressed');
    this.elBtnDescend?.classList.remove('pressed');
  }

  bindJoystick() {
    if (!this.elJoystick) return;

    const updateFromTouch = (touch) => {
      const rect = this.elJoystick.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const maxRadius = rect.width * 0.36;

      let dx = touch.clientX - cx;
      let dy = touch.clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxRadius) {
        dx = (dx / dist) * maxRadius;
        dy = (dy / dist) * maxRadius;
      }

      if (this.elKnob) {
        this.elKnob.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
      }

      const normX = dx / maxRadius;
      const normY = -dy / maxRadius; // up on screen = forward (+1)
      const mag = Math.hypot(normX, normY);
      if (mag < 0.12) {
        this.callbacks.onMove?.(0, 0);
      } else {
        this.callbacks.onMove?.(normX, normY);
      }
    };

    this.elJoystick.addEventListener('touchstart', (e) => {
      if (!this.active || this.joystickId !== null) return;
      e.preventDefault();
      const touch = e.changedTouches[0];
      this.joystickId = touch.identifier;
      updateFromTouch(touch);
    }, { passive: false });

    this.elJoystick.addEventListener('touchmove', (e) => {
      if (!this.active || this.joystickId === null) return;
      e.preventDefault();
      for (const touch of e.changedTouches) {
        if (touch.identifier === this.joystickId) {
          updateFromTouch(touch);
          break;
        }
      }
    }, { passive: false });

    const endJoystick = (e) => {
      if (this.joystickId === null) return;
      for (const touch of e.changedTouches) {
        if (touch.identifier === this.joystickId) {
          this.joystickId = null;
          if (this.elKnob) {
            this.elKnob.style.transform = 'translate(0px, 0px)';
          }
          this.callbacks.onMove?.(0, 0);
          break;
        }
      }
    };

    this.elJoystick.addEventListener('touchend', endJoystick, { passive: true });
    this.elJoystick.addEventListener('touchcancel', endJoystick, { passive: true });
  }

  bindLook() {
    if (!this.canvas) return;

    this.canvas.addEventListener('touchstart', (e) => {
      if (!this.active || this.lookId !== null) return;
      e.preventDefault();
      const touch = e.changedTouches[0];
      this.lookId = touch.identifier;
      this.lastLookX = touch.clientX;
      this.lastLookY = touch.clientY;
    }, { passive: false });

    this.canvas.addEventListener('touchmove', (e) => {
      if (!this.active || this.lookId === null) return;
      e.preventDefault();
      for (const touch of e.changedTouches) {
        if (touch.identifier === this.lookId) {
          const dx = touch.clientX - this.lastLookX;
          const dy = touch.clientY - this.lastLookY;
          this.lastLookX = touch.clientX;
          this.lastLookY = touch.clientY;
          this.callbacks.onLook?.(dx, dy);
          break;
        }
      }
    }, { passive: false });

    const endLook = (e) => {
      if (this.lookId === null) return;
      for (const touch of e.changedTouches) {
        if (touch.identifier === this.lookId) {
          this.lookId = null;
          break;
        }
      }
    };

    this.canvas.addEventListener('touchend', endLook, { passive: true });
    this.canvas.addEventListener('touchcancel', endLook, { passive: true });
  }

  bindHoldButton(el, onStart, onEnd) {
    if (!el) return;
    let activeId = null;
    this._holdResetters.push(() => {
      activeId = null;
      el.classList.remove('pressed');
    });

    el.addEventListener('touchstart', (e) => {
      if (!this.active) return;
      e.preventDefault();
      e.stopPropagation();
      if (activeId !== null) return;
      activeId = e.changedTouches[0].identifier;
      el.classList.add('pressed');
      onStart?.();
    }, { passive: false });

    const end = (e) => {
      if (activeId === null) return;
      for (const touch of e.changedTouches) {
        if (touch.identifier === activeId) {
          activeId = null;
          el.classList.remove('pressed');
          onEnd?.();
          break;
        }
      }
    };

    el.addEventListener('touchend', end, { passive: true });
    el.addEventListener('touchcancel', end, { passive: true });
  }

  bindTapButton(el, onTap) {
    if (!el) return;
    el.addEventListener('touchstart', (e) => {
      if (!this.active) return;
      e.preventDefault();
      e.stopPropagation();
      el.classList.add('pressed');
      onTap?.();
    }, { passive: false });

    const release = () => el.classList.remove('pressed');
    el.addEventListener('touchend', release, { passive: true });
    el.addEventListener('touchcancel', release, { passive: true });
  }

  bindButtons() {
    this.bindHoldButton(this.elBtnBreak, () => this.callbacks.onBreakStart?.(), () => this.callbacks.onBreakEnd?.());
    this.bindTapButton(this.elBtnPlace, () => this.callbacks.onPlace?.());
    this.bindHoldButton(this.elBtnJump, () => this.callbacks.onJumpStart?.(), () => this.callbacks.onJumpEnd?.());
    this.bindHoldButton(this.elBtnDescend, () => this.callbacks.onDescendStart?.(), () => this.callbacks.onDescendEnd?.());

    this.elBtnMenu?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onOpenMenu?.();
    });
    this.elBtnInv?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onOpenInventory?.();
    });
    this.elBtnFly?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onToggleFly?.();
    });
    this.elBtnMap?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onToggleMap?.();
    });
    this.elBtnZoom?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onToggleZoom?.();
    });
    this.elBtnVillage?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onTeleportVillage?.();
    });
    this.elBtnLandmark?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onTeleportLandmark?.();
    });
  }
}
