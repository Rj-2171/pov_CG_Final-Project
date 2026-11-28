// hud.js — HUD for components 1-3: level / room, found count, a checklist with
// an icon of every object (grey until found), the alignment meter, view mode
// and messages. Part 4 (scoring, focus, screens) can extend this.
(function () {
  'use strict';
  const POV = (window.POV = window.POV || {});

  const HUD = {
    init() {
      const $ = (id) => document.getElementById(id);
      this.el = {
        level: $('hud-level'),
        room: $('hud-room'),
        count: $('hud-count'),
        list: $('hud-list'),
        meter: $('hud-meter-fill'),
        mode: $('hud-mode'),
        msg: $('hud-msg'),
        crosshair: $('crosshair'),
        prompt: $('prompt'),
      };
      this.msgTimer = 0;
      POV.events.on('pointerLock', ({ locked }) => {
        this.el.prompt.style.display = locked ? 'none' : 'flex';
      });
    },

    // One row per room, one tile (icon + name) per object.
    buildLevel(game) {
      this.el.level.textContent = game.level.name;
      this.el.list.innerHTML = '';
      game.level.rooms.forEach((rd, ri) => {
        const row = document.createElement('div');
        row.className = 'room-row';
        row.dataset.room = ri;
        row.innerHTML = `<div class="room-label">Room ${ri + 1}</div>`;
        rd.puzzles.forEach((pd, pi) => {
          const tile = document.createElement('div');
          tile.className = 'tile';
          tile.dataset.key = `${ri}-${pi}`;
          tile.dataset.shape = pd.shape;
          tile.innerHTML = `<div class="icon">${POV.shapeIcon(pd.shape, false)}</div><div class="name">${POV.SHAPES[pd.shape].name}</div>`;
          row.appendChild(tile);
        });
        this.el.list.appendChild(row);
      });
      this.updateCount(game);
    },

    setRoom(game) {
      this.el.room.textContent = `Room ${game.roomIndex + 1} of ${game.level.rooms.length}: ${game.roomDef.name}`;
      this.el.list.querySelectorAll('.room-row').forEach((row) => {
        row.classList.toggle('current', +row.dataset.room === game.roomIndex);
      });
      this.updateCount(game);
    },

    updateCount(game) {
      this.el.count.textContent = `${game.levelCollected} / ${game.levelTotal} found`;
    },

    markCollected(roomIndex, puzzleIndex) {
      const tile = this.el.list.querySelector(`.tile[data-key="${roomIndex}-${puzzleIndex}"]`);
      if (!tile) return;
      tile.classList.add('found');
      tile.querySelector('.icon').innerHTML = POV.shapeIcon(tile.dataset.shape, true);
    },

    message(text, seconds = 2.5) {
      this.el.msg.textContent = text;
      this.el.msg.classList.add('show');
      this.msgTimer = seconds;
    },

    update(dt, game) {
      // Alignment meter: how close player 1 is to any hidden viewpoint in this room.
      let best = 0;
      for (const p of game.puzzles) {
        if (p.state === POV.Puzzle.STATE.SCATTERED && p.closestPlayer === 0) best = Math.max(best, p.glow);
      }
      this.el.meter.style.width = `${Math.round(best * 100)}%`;
      this.el.meter.classList.toggle('hot', best > 0.75);
      const p0 = game.players[0];
      this.el.mode.textContent = p0.mode === 'first' ? 'First-person · V to switch' : 'Third-person · V to switch';
      this.el.crosshair.style.display = p0.mode === 'first' ? 'block' : 'none';
      if (this.msgTimer > 0) {
        this.msgTimer -= dt;
        if (this.msgTimer <= 0) this.el.msg.classList.remove('show');
      }
    },
  };

  POV.HUD = HUD;
})();
