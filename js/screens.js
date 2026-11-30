// screens.js — Component 4: start menu, online connect screen, pause, level-complete
// and win screens. These are plain HTML overlays on top of the canvas.
(function () {
  'use strict';
  const POV = (window.POV = window.POV || {});
  const $ = (id) => document.getElementById(id);
  const rgb = (c) => `rgb(${c.map((v) => Math.round(v * 255)).join(',')})`;

  const Screens = {
    current: null,

    init(game) {
      this.game = game;
      const lv = $('menu-level');
      POV.LEVELS.forEach((l, i) => lv.add(new Option(`${l.name} (${l.rooms.length} room${l.rooms.length > 1 ? 's' : ''})`, String(i))));
      const start = parseInt(new URLSearchParams(location.search).get('level') || '1', 10) - 1;
      lv.value = String(Math.max(0, Math.min(POV.LEVELS.length - 1, start)));
      const chosenLevel = () => parseInt(lv.value, 10) || 0;

      document.querySelectorAll('[data-start]').forEach((b) =>
        b.addEventListener('click', () => {
          POV.Audio.init();
          POV.Audio.play('ui');
          const mode = b.dataset.start;
          if (mode === 'online') this.show('online');
          else game.start({ mode, level: chosenLevel() });
        }));

      this.initOnline(game, chosenLevel);

      $('pause-resume').addEventListener('click', () => game.resume());
      $('pause-restart').addEventListener('click', () => game.restartLevel());
      $('pause-skip').addEventListener('click', () => { game.resume(); game.skipRoom(false); });
      $('pause-quit').addEventListener('click', () => game.quitToMenu());
      $('level-next').addEventListener('click', () => game.nextLevelNow());
      $('win-again').addEventListener('click', () => game.quitToMenu());

      this.show('menu');
    },

    show(name, passive) {
      document.querySelectorAll('.screen').forEach((s) => s.classList.add('hidden'));
      this.current = name;
      if (!name) return;
      const el = $('scr-' + name);
      el.classList.remove('hidden');
      el.classList.toggle('passive', !!passive);
    },

    hide(name) {
      if (!name || this.current === name) this.show(null);
    },

    showError(text) {
      $('error-text').textContent = text;
      this.show('error');
    },

    // ---- online connect -----------------------------------------------------------

    initOnline(game, chosenLevel) {
      const status = (t) => { $('net-status').textContent = t; };
      const fail = (e) => { status(e.message || String(e)); console.warn(e); };
      let tab = 'host';

      const setTab = (t) => {
        tab = t;
        $('tab-host').classList.toggle('on', t === 'host');
        $('tab-join').classList.toggle('on', t === 'join');
        $('pane-host').classList.toggle('hidden', t !== 'host');
        $('pane-join').classList.toggle('hidden', t !== 'join');
      };
      $('tab-host').addEventListener('click', () => setTab('host'));
      $('tab-join').addEventListener('click', () => setTab('join'));

      $('net-stun').addEventListener('change', (e) => {
        POV.Net.useStun = e.target.checked;
        status('Setting changed: create a new code for it to take effect.');
      });

      const copy = (id) => {
        const ta = $(id);
        ta.select();
        const done = () => status('Code copied. Paste it into your chat.');
        if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(ta.value).then(done, () => { document.execCommand('copy'); done(); });
        else { document.execCommand('copy'); done(); }
      };
      $('host-copy').addEventListener('click', () => copy('host-offer'));
      $('join-copy').addEventListener('click', () => copy('join-answer'));
      for (const id of ['host-offer', 'join-answer']) $(id).addEventListener('focus', (e) => e.target.select());

      // ---- short 6-digit code ----
      $('host-quick').addEventListener('click', async () => {
        const b = $('host-quick');
        b.disabled = true;
        $('host-code').classList.add('hidden');
        $('host-hint').classList.add('hidden');
        try {
          POV.Net.useStun = $('net-stun').checked;
          const code = await POV.Net.hostQuick();
          $('host-code').textContent = code;
          $('host-code').classList.remove('hidden');
          $('host-hint').classList.remove('hidden');
          b.innerHTML = '<b>Get a new code</b>';
        } catch (e) { fail(e); }
        b.disabled = false;
      });
      const joinQuick = async () => {
        const b = $('join-quick');
        b.disabled = true;
        try {
          POV.Net.useStun = $('net-stun').checked;
          await POV.Net.joinQuick($('join-quick-code').value);
        } catch (e) { fail(e); }
        b.disabled = false;
      };
      $('join-quick').addEventListener('click', joinQuick);
      $('join-quick-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') joinQuick(); });
      $('join-quick-code').addEventListener('input', (e) => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6); });

      $('host-create').addEventListener('click', async () => {
        const b = $('host-create');
        b.disabled = true;
        $('host-offer').value = '';
        try {
          POV.Net.useStun = $('net-stun').checked;
          $('host-offer').value = await POV.Net.host();
          $('host-copy').disabled = false;
          $('host-connect').disabled = false;
          b.textContent = 'Create a new invite code';
        } catch (e) { fail(e); }
        b.disabled = false;
      });

      $('host-connect').addEventListener('click', async () => {
        try { await POV.Net.finishHost($('host-answer').value); } catch (e) { fail(e); }
      });

      $('join-create').addEventListener('click', async () => {
        const b = $('join-create');
        b.disabled = true;
        $('join-answer').value = '';
        try {
          POV.Net.useStun = $('net-stun').checked;
          $('join-answer').value = await POV.Net.join($('join-offer').value);
          $('join-copy').disabled = false;
        } catch (e) { fail(e); }
        b.disabled = false;
      });

      $('online-back').addEventListener('click', () => {
        POV.Net.close();
        $('net-ready').classList.add('hidden');
        this.show('menu');
      });

      POV.events.on('netStatus', ({ text }) => { if (this.current === 'online') status(text === 'idle' ? 'Not connected.' : text); });
      POV.events.on('netOpen', ({ role }) => {
        if (this.current !== 'online') return;
        $('net-ready').classList.remove('hidden');
        $('online-start').classList.toggle('hidden', role !== 'host');
        $('online-wait').classList.toggle('hidden', role === 'host');
      });
      $('online-start').addEventListener('click', () => {
        const level = chosenLevel();
        POV.Net.send({ t: 'hello', level });
        game.start({ mode: 'online', slot: 0, level });
      });
      // The guest starts when the host does.
      POV.events.on('net:hello', (m) => {
        if (POV.Net.role !== 'guest') return;
        game.start({ mode: 'online', slot: 1, level: m.level || 0 });
      });
      POV.events.on('netClosed', () => {
        if (this.current === 'online') { $('net-ready').classList.add('hidden'); status('Disconnected. Create new codes to reconnect.'); }
      });
      void tab;
    },

    // ---- in-game screens --------------------------------------------------------------

    table(rows, cols) {
      const head = `<tr><th></th>${cols.map((c) => `<th>${c.label}</th>`).join('')}</tr>`;
      const body = rows.map((r) =>
        `<tr><td class="who"><i class="dot" style="background:${rgb(r.color)}"></i>${r.name}</td>${cols.map((c) => `<td>${c.get(r)}</td>`).join('')}</tr>`).join('');
      return `<table class="results">${head}${body}</table>`;
    },

    showLevelComplete(game, hasNext, seconds) {
      const rows = POV.Scoring.levelSummary(game);
      $('level-title').textContent = `${game.level.name} complete!`;
      $('level-table').innerHTML = this.table(rows, [
        { label: 'Found', get: (r) => r.found },
        { label: 'Points', get: (r) => '+' + r.gained },
        { label: 'Hints', get: (r) => r.hints },
        { label: 'Total', get: (r) => r.total },
      ]) + `<p class="note">Time: ${Math.floor(game.levelTime / 60)}:${String(Math.floor(game.levelTime % 60)).padStart(2, '0')}</p>`;
      $('level-next').classList.toggle('hidden', !hasNext);
      $('level-note').textContent = hasNext ? `Next level starts in ${seconds} s… (Enter to skip)` : '';
      this.show('level', true);
    },

    updateLevelCountdown(secs) {
      $('level-note').textContent = `Next level starts in ${Math.ceil(secs)} s… (Enter to skip)`;
    },

    showWin(game) {
      const SC = POV.Scoring;
      const rows = game.players.map((p, i) => ({ name: p.name, color: p.color, found: SC.stats[i].found, score: SC.stats[i].score, hints: SC.stats[i].hints }));
      const w = SC.winner(game);
      const all = POV.Trophy.count() === POV.Trophy.allItems().length;
      let title = all ? 'All objects found! You win!' : 'Game complete!';
      if (game.players.length > 1) title = w < 0 ? 'It\'s a draw!' : `${game.players[w].name} wins!`;
      $('win-title').textContent = title;
      $('win-table').innerHTML = this.table(rows, [
        { label: 'Objects', get: (r) => r.found },
        { label: 'Score', get: (r) => r.score },
        { label: 'Hints used', get: (r) => r.hints },
      ]) + `<p class="note">\uD83C\uDFC6 Trophy Room: ${POV.Trophy.count()} / ${POV.Trophy.allItems().length} objects collected</p><p class="note">Total time: ${Math.floor(game.totalTime / 60)}:${String(Math.floor(game.totalTime % 60)).padStart(2, '0')}</p>`;
      this.show('win');
    },
  };

  POV.Screens = Screens;
})();
