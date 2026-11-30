// hud.js — HUD. Shared parts: the collection checklist (top left), the scoreboard
// (top center) and room messages. Per-player parts, one set per viewport: score,
// focus meter (3 pips = lives), held power-up, active effects, the "getting closer"
// meter, a snap prompt, toast messages, and screen effects (red flash when focus is
// lost, glitch when scrambled, purple lens for X-ray, silhouette hint panel...).
(function () {
  'use strict';
  const POV = (window.POV = window.POV || {});

  const keyLabel = (code) =>
    ({ Space: 'SPACE', Enter: 'ENTER', Semicolon: ';', Quote: "'", ShiftLeft: 'SHIFT' }[code] || code.replace('Key', ''));
  const rgb = (c) => `rgb(${c.map((v) => Math.round(v * 255)).join(',')})`;
  const fmtTime = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

  // Dark filled version of an object's outline (silhouette hint).
  function silhouetteSVG(key) {
    const s = POV.SHAPES[key];
    let body = '';
    for (const p of s.parts) {
      for (const prim of p.prims) {
        body += `<polygon points="${prim.map(([x, y]) => `${x.toFixed(3)},${(-y).toFixed(3)}`).join(' ')}" fill="#0b1230" stroke="#6fd2ff" stroke-width="0.05" stroke-linejoin="round"/>`;
      }
    }
    return `<svg viewBox="-1.15 -1.15 2.3 2.3" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
  }

  const HUD = {
    views: [],   // by player index (undefined for players on the other computer)
    cache: new WeakMap(),

    init() {
      const $ = (id) => document.getElementById(id);
      this.root = $('hud');
      this.el = {
        level: $('hud-level'), room: $('hud-room'), count: $('hud-count'), list: $('hud-list'),
        msg: $('hud-msg'), board: $('hud-board'), views: $('views'), lock: $('lockhint'), net: $('netbadge'),
      };
      this.msgTimer = 0;
      this.bindEvents();
    },

    // Only touch the DOM when something changed.
    setText(el, text) {
      if (el._t !== text) { el.textContent = text; el._t = text; }
    },
    setHTML(el, html) {
      if (el._h !== html) { el.innerHTML = html; el._h = html; }
    },
    setClass(el, cls, on) {
      if (el._c === undefined) el._c = {};
      if (el._c[cls] !== on) { el.classList.toggle(cls, on); el._c[cls] = on; }
    },
    setStyle(el, prop, val) {
      const k = '_s' + prop;
      if (el[k] !== val) { el.style[prop] = val; el[k] = val; }
    },

    show(on) { this.root.style.display = on ? 'block' : 'none'; },

    // One overlay per player with their own viewport.
    buildViews(game) {
      this.el.views.innerHTML = '';
      this.views = [];
      const locals = game.players.filter((p) => p.local);
      locals.forEach((p, i) => {
        const v = document.createElement('div');
        v.className = 'pview';
        v.style.left = locals.length === 1 ? '0' : i === 0 ? '0' : '50%';
        v.style.width = locals.length === 1 ? '100%' : '50%';
        const c = rgb(p.color);
        v.innerHTML = `
          <div class="fxl vignette"></div><div class="fxl flash"></div><div class="fxl glitch"></div><div class="fxl lens"></div>
          <div class="sil"><div class="silsvg"></div><div class="sillbl">Make the pieces line up like this</div></div>
          <div class="crosshair"></div>
          <div class="gemtip"><span class="gg"></span><div><b class="gn"></b><span class="gd"></span></div></div>
          <div class="snapmsg">In range! Press <kbd>${keyLabel(p.controls.snap[0])}</kbd>${p.useMouse ? ' or click' : ''} to snap</div>
          <div class="ptoast"></div>
          <div class="pbar" style="--pc:${c}">
            <div class="prow">
              <span class="pname"><i class="dot"></i>${p.name}</span>
              <span class="pscore"><b>0</b> pts</span>
              <span class="focus"><span class="lbl">Focus</span><span class="pips"><i><b></b></i><i><b></b></i><i><b></b></i></span></span>
              <span class="slot"><span class="glyph"></span><span class="slotname"></span><kbd>${keyLabel(p.controls.use[0])}</kbd></span>
            </div>
            <div class="prow">
              <span class="label">Getting closer?</span>
              <span class="meter"><span class="fill"></span></span>
              <span class="hintkey"><kbd>${keyLabel(p.controls.hint[0])}</kbd> hint</span>
              <span class="mode"></span>
            </div>
            <div class="effects"></div>
          </div>`;
        this.el.views.appendChild(v);
        const q = (s) => v.querySelector(s);
        this.views[p.id] = {
          p, root: v, vignette: q('.vignette'), flash: q('.flash'), glitch: q('.glitch'), lens: q('.lens'),
          sil: q('.sil'), silsvg: q('.silsvg'), crosshair: q('.crosshair'), snapmsg: q('.snapmsg'), toast: q('.ptoast'),
          score: q('.pscore b'), pips: [...v.querySelectorAll('.pips i b')], pipRoot: q('.pips'),
          gtip: q('.gemtip'), gg: q('.gg'), gn: q('.gn'), gd: q('.gd'),
          glyph: q('.glyph'), slotname: q('.slotname'), slot: q('.slot'), fill: q('.meter .fill'),
          mode: q('.mode'), effects: q('.effects'), toastT: 0, silKey: null,
        };
      });
      // scoreboard (all players, including the one on the other computer)
      this.el.board.innerHTML =
        `<span class="bt"><b id="b-level"></b> <span id="b-time"></span></span>` +
        game.players.map((p, i) =>
          `<span class="bp" data-i="${i}" style="--pc:${rgb(p.color)}"><i class="dot"></i><span class="bn">${p.name}</span> ` +
          `<span class="bs">0</span> <span class="bf"></span> <span class="pips sm"><i><b></b></i><i><b></b></i><i><b></b></i></span></span>`).join('');
      this.board = {
        level: document.getElementById('b-level'), time: document.getElementById('b-time'),
        players: [...this.el.board.querySelectorAll('.bp')].map((e) => ({
          root: e, score: e.querySelector('.bs'), found: e.querySelector('.bf'), pips: [...e.querySelectorAll('.pips i b')],
        })),
      };
      this.el.board.style.display = '';
    },

    // ---- shared panel (checklist) ---------------------------------------------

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

    markMissed(roomIndex, puzzleIndex) {
      const tile = this.el.list.querySelector(`.tile[data-key="${roomIndex}-${puzzleIndex}"]`);
      if (tile) tile.classList.add('missed');
    },

    // ---- messages -----------------------------------------------------------------

    message(text, seconds = 2.5) {
      this.el.msg.textContent = text;
      this.el.msg.classList.add('show');
      this.msgTimer = seconds;
    },

    // A short toast inside one player's viewport. kind: '' | 'bad' | 'good'
    playerMessage(pi, text, kind = '') {
      const v = this.views[pi];
      if (!v) return;
      v.toast.textContent = text;
      v.toast.className = 'ptoast show ' + kind;
      v.toastT = 2.6;
    },

    // Restart a one-shot CSS animation on a view's effect layer.
    fxPulse(pi, layer, cls) {
      const v = this.views[pi];
      if (!v) return;
      const el = v[layer];
      el.classList.remove(cls);
      void el.offsetWidth; // reflow so the animation restarts
      el.classList.add(cls);
    },

    bindEvents() {
      const on = POV.events.on;
      const pulse = (pi, layer, cls) => HUD.fxPulse(pi, layer, cls);
      on('snapFailed', ({ player }) => pulse(player.id, 'flash', 'bad'));
      on('focusLost', ({ player }) => {
        pulse(player.id, 'vignette', 'hit');
        HUD.playerMessage(player.id, 'OUT OF FOCUS! Dazed for 5 s', 'bad');
      });
      on('focusGained', ({ player, reason }) => {
        pulse(player.id, 'flash', 'gold');
        HUD.playerMessage(player.id, reason === 'points' ? '+1 focus (bonus)' : 'Focus restored', 'good');
      });
      on('scrambled', ({ player }) => pulse(player.id, 'glitch', 'go'));
      on('scored', ({ player, points, time, hints }) => {
        const extra = hints ? `, ${hints} hint${hints > 1 ? 's' : ''}` : '';
        HUD.playerMessage(player.id, `+${points} pts  (${Math.round(time)} s${extra})`, 'good');
      });
      on('snap', ({ player }) => { if (player) pulse(player.id, 'flash', 'white'); });
      on('powerupPickup', ({ player, type }) => {
        pulse(player.id, 'flash', 'pick');
        void type;
      });
      on('powerupUse', ({ player, type }) => {
        if (type === 'silhouette') pulse(player.id, 'flash', 'cyan');
        if (type === 'slow') pulse(player.id, 'flash', 'green');
        if (type === 'xray') pulse(player.id, 'flash', 'violet');
      });
      on('hint', ({ player }) => pulse(player.id, 'flash', 'gold'));
    },

    // ---- per frame ---------------------------------------------------------------------

    update(dt, game) {
      const PU = POV.Powerups, SC = POV.Scoring;
      const S = POV.Puzzle.STATE;
      for (const v of this.views) {
        if (!v) continue;
        const pi = v.p.id;
        const st = SC.stats[pi];
        const fx = PU.fx[pi];
        // closest alignment across the room
        let best = 0;
        for (const pz of game.puzzles) if (pz.state === S.SCATTERED) best = Math.max(best, pz.glowV[pi]);
        this.setStyle(v.fill, 'width', `${Math.round(best * 100)}%`);
        this.setClass(v.fill, 'hot', best > 0.75);
        this.setClass(v.snapmsg, 'show', best > 0.6 && st.stun <= 0);
        this.setText(v.mode, v.p.mode === 'first' ? 'First-person' : 'Third-person');
        this.setClass(v.crosshair, 'off', v.p.mode !== 'first');
        this.setText(v.score, String(st.score));
        v.pips.forEach((b, i) => this.setStyle(b, 'width', `${Math.round(Math.max(0, Math.min(1, st.focus - i)) * 100)}%`));
        this.setClass(v.pipRoot, 'low', st.focus < 1.05);
        // held power-up
        const held = PU.held[pi];
        const T = held ? PU.TYPES[held] : null;
        this.setText(v.glyph, T ? T.glyph : '–');
        const tip = T ? `${T.name}: ${T.desc}. Press ${keyLabel(v.p.controls.use[0])} to use it.` : 'No power-up. Walk into a floating gem to pick one up.';
        if (v.slot.title !== tip) v.slot.title = tip;
        // hover label: what is the gem under the crosshair?
        const aim = v.p.local ? PU.aimed(v.p, game) : null;
        if (aim) {
          const G = PU.TYPES[aim.type];
          this.setText(v.gg, G.glyph);
          this.setText(v.gn, G.name);
          this.setText(v.gd, G.desc + (T ? `. You already hold ${T.name}: use it first.` : '. Walk into it to pick it up.'));
          this.setStyle(v.gtip, 'borderColor', rgb(G.color));
        }
        this.setClass(v.gtip, 'show', !!aim);
        this.setText(v.slotname, T ? T.name : 'No power-up');
        this.setClass(v.slot, 'has', !!T);
        if (T) this.setStyle(v.slot, 'borderColor', rgb(T.color)); else this.setStyle(v.slot, 'borderColor', 'transparent');
        // active effects
        const badges = [];
        if (fx.silhouette > 0) badges.push(`<span class="b" style="--c:${rgb(PU.TYPES.silhouette.color)}">${PU.TYPES.silhouette.glyph} ${Math.ceil(fx.silhouette)}s</span>`);
        if (fx.slow > 0) badges.push(`<span class="b" style="--c:${rgb(PU.TYPES.slow.color)}">${PU.TYPES.slow.glyph} ${Math.ceil(fx.slow)}s</span>`);
        if (fx.xray > 0) badges.push(`<span class="b" style="--c:${rgb(PU.TYPES.xray.color)}">${PU.TYPES.xray.glyph} ${Math.ceil(fx.xray)}s</span>`);
        if (fx.scrambled > 0) badges.push(`<span class="b" style="--c:${rgb(PU.TYPES.scramble.color)}">💥 scrambled ${Math.ceil(fx.scrambled)}s</span>`);
        if (st.stun > 0) badges.push(`<span class="b" style="--c:#ff5d5d">✖ dazed ${Math.ceil(st.stun)}s</span>`);
        if (fx.beacon > 0) badges.push(`<span class="b" style="--c:#ffd15d">☼ hint ${Math.ceil(fx.beacon)}s</span>`);
        else if (st.hintCd > 0) badges.push(`<span class="b dim">hint ready in ${Math.ceil(st.hintCd)}s</span>`);
        this.setHTML(v.effects, badges.join(''));
        // screen effects
        this.setClass(v.root, 'xray', fx.xray > 0);
        this.setClass(v.root, 'dazed', st.stun > 0);
        this.setClass(v.root, 'scrambled', fx.scrambled > 0);
        this.setClass(v.root, 'slowfx', fx.slow > 0);
        // silhouette panel
        const showSil = fx.silhouette > 0;
        this.setClass(v.sil, 'show', showSil);
        if (showSil && fx.silKey && v.silKey !== fx.silKey) { v.silKey = fx.silKey; v.silsvg.innerHTML = silhouetteSVG(fx.silKey); }
        // toast
        if (v.toastT > 0) {
          v.toastT -= dt;
          if (v.toastT <= 0) v.toast.classList.remove('show');
        }
      }

      // scoreboard
      if (this.board) {
        this.setText(this.board.level, game.trophy ? 'Trophy Room' : game.level.name);
        this.setText(this.board.time, fmtTime(game.levelTime));
        this.board.players.forEach((b, i) => {
          const st = SC.stats[i];
          if (!st) return;
          this.setText(b.score, String(st.score));
          this.setText(b.found, `✔${st.found}`);
          b.pips.forEach((pip, k) => this.setStyle(pip, 'width', `${Math.round(Math.max(0, Math.min(1, st.focus - k)) * 100)}%`));
        });
      }
      if (game.mode === 'online') {
        const n = POV.Net;
        this.setText(this.el.net, n.open ? `Online · ${n.rtt == null ? '…' : n.rtt + ' ms'}` : 'Opponent disconnected');
        this.setClass(this.el.net, 'bad', !n.open);
        this.el.net.style.display = 'block';
      } else {
        this.el.net.style.display = 'none';
      }

      if (this.msgTimer > 0) {
        this.msgTimer -= dt;
        if (this.msgTimer <= 0) this.el.msg.classList.remove('show');
      }
    },
  };

  POV.HUD = HUD;
})();
