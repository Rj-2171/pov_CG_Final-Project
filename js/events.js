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
