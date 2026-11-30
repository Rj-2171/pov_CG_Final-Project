// input.js — keyboard + pointer-lock mouse state, shared by all players.
(function () {
  'use strict';
  const POV = (window.POV = window.POV || {});

  const BLOCK_DEFAULT = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);

  const Input = {
    keys: new Set(),
    pressed: new Set(),
    mouseDX: 0,
    mouseDY: 0,
    wheel: 0,
    clicks: 0, // left clicks while the mouse is captured (used as the snap button)
    locked: false,

    init(canvas) {
      window.addEventListener('keydown', (e) => {
        if (BLOCK_DEFAULT.has(e.code)) e.preventDefault();
        if (!e.repeat) this.pressed.add(e.code);
        this.keys.add(e.code);
      });
      window.addEventListener('keyup', (e) => this.keys.delete(e.code));
      window.addEventListener('blur', () => this.keys.clear());
      canvas.addEventListener('click', () => {
        if (!this.locked && canvas.requestPointerLock) canvas.requestPointerLock();
      });
      document.addEventListener('pointerlockchange', () => {
        this.locked = document.pointerLockElement === canvas;
        POV.events.emit('pointerLock', { locked: this.locked });
      });
      document.addEventListener('mousedown', (e) => {
        if (this.locked && e.button === 0) this.clicks++;
      });
      document.addEventListener('mousemove', (e) => {
        if (!this.locked) return;
        this.mouseDX += e.movementX;
        this.mouseDY += e.movementY;
      });
      canvas.addEventListener('wheel', (e) => {
        this.wheel += Math.sign(e.deltaY);
        e.preventDefault();
      }, { passive: false });
    },

    down(codes) {
      if (!codes) return false;
      if (typeof codes === 'string') return this.keys.has(codes);
      return codes.some((c) => this.keys.has(c));
    },

    wasPressed(codes) {
      if (!codes) return false;
      if (typeof codes === 'string') return this.pressed.has(codes);
      return codes.some((c) => this.pressed.has(c));
    },

    consumeMouse() {
      const d = [this.mouseDX, this.mouseDY];
      this.mouseDX = this.mouseDY = 0;
      return d;
    },

    endFrame() {
      this.pressed.clear();
      this.wheel = 0;
      this.clicks = 0;
    },
  };

  POV.Input = Input;
})();
