// events.js — tiny event bus so other parts of the game (scoring, sounds,
// power-ups) can react to puzzle events without editing puzzle code.
//
// Events emitted by components 1-3:
//   'levelStart'     { level, index }
//   'viewChanged'    { player, mode }            // 'first' | 'third'
//   'snap'           { puzzle, player }          // viewpoint found, pieces merging
//   'merged'         { puzzle }                  // pieces are one solid object
//   'bounce'         { puzzle, speed }           // object hit the floor
//   'collected'      { puzzle, player, count, total }
//   'levelComplete'  { level, index }
// Added by components 4-6:
//   'scored'         { player, points, total, time, hints }
//   'snapFailed'     { player, puzzle }          // close but not aligned: -1 focus
//   'snapMissed'     { player }                  // pressed snap with nothing nearby (free)
//   'focusLost'      { player }                  // focus hit 0: dazed for 5 s
//   'focusGained'    { player, reason, focus }   // reason: 'points' | 'refill'
//   'hint'           { player, puzzle }
//   'powerupPickup'  { player, type }            // type: silhouette | slow | xray | scramble | focus
//   'powerupUse'     { player, type }
//   'explode'        { pos }                     // scramble projectile landed
//   'scrambled'      { player }                  // this player's pieces were knocked out of line
//   'gameWon'        {}
//   'pointerLock'    { locked }
//   'net:<type>'     message from the other computer; 'netOpen' / 'netClosed' / 'netStatus'
(function () {
  'use strict';
  const POV = (window.POV = window.POV || {});
  const handlers = {};

  POV.events = {
    on(name, fn) {
      (handlers[name] = handlers[name] || []).push(fn);
    },
    off(name, fn) {
      handlers[name] = (handlers[name] || []).filter((f) => f !== fn);
    },
    emit(name, data) {
      (handlers[name] || []).forEach((fn) => {
        try {
          fn(data);
        } catch (e) {
          console.error('[events] handler for', name, 'failed:', e);
        }
      });
    },
  };
})();
