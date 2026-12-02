// relay.js — tiny MQTT-over-WebSocket client (no library) used ONLY to introduce two players.
//
// A short 6-digit join code can't contain a whole WebRTC handshake, so the handshake is
// parked on a free public MQTT broker under a topic named after the code. The guest types
// the code, fetches the host's handshake from the same topic, and sends back its own.
// As soon as the two browsers are connected, the relay is closed: the game itself
// never goes through it. If every broker is unreachable, the long copy/paste codes
// (net.js) still work with no outside service at all.
//
// Only what we need of MQTT 3.1.1: CONNECT, SUBSCRIBE, PUBLISH (QoS 0, optional retain),
// PINGREQ, DISCONNECT.
(function () {
  'use strict';
  const POV = (window.POV = window.POV || {});

  const BROKERS = [
    'wss://broker.hivemq.com:8884/mqtt',
    'wss://broker.emqx.io:8084/mqtt',
    'wss://test.mosquitto.org:8081/mqtt',
  ];
  const enc = new TextEncoder();
  const dec = new TextDecoder();

  function cat(...parts) {
    let n = 0;
    for (const p of parts) n += p.length;
    const out = new Uint8Array(n);
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }
  function varlen(n) {
    const o = [];
    do { let b = n % 128; n = Math.floor(n / 128); if (n > 0) b |= 128; o.push(b); } while (n > 0);
    return Uint8Array.from(o);
  }
  const str = (s) => { const b = enc.encode(s); return cat(Uint8Array.of(b.length >> 8, b.length & 255), b); };
  const packet = (first, body) => cat(Uint8Array.of(first), varlen(body.length), body);

  // Pull complete packets out of the receive buffer.
  function drain(c, onConnack) {
    for (;;) {
      const b = c.buf;
      if (b.length < 2) return;
      let mult = 1, len = 0, i = 1, d;
      do {
        if (i >= b.length) return;
        d = b[i++]; len += (d & 127) * mult; mult *= 128;
      } while ((d & 128) && i < 5);
      if (b.length < i + len) return;
      const first = b[0];
      const body = b.subarray(i, i + len);
      c.buf = b.subarray(i + len);
      const type = first >> 4;
      if (type === 2) onConnack(body[1]);
      else if (type === 3) {
        const tl = (body[0] << 8) | body[1];
        const topic = dec.decode(body.subarray(2, 2 + tl));
        const p = 2 + tl + (((first >> 1) & 3) > 0 ? 2 : 0);
        const payload = dec.decode(body.subarray(p));
        const h = c.handlers[topic];
        if (h && payload) h(payload);
      }
    }
  }

  function connectOne(url, ms) {
    return new Promise((resolve, reject) => {
      let ws, settled = false;
      const fin = (err, val) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (err) { try { ws.close(); } catch (e) { /* ignore */ } reject(err); } else resolve(val);
      };
      const timer = setTimeout(() => fin(new Error('timeout')), ms);
      try { ws = new WebSocket(url, 'mqtt'); } catch (e) { fin(e); return; }
      ws.binaryType = 'arraybuffer';
      let nextId = 1;
      const c = {
        buf: new Uint8Array(0),
        handlers: {},
        closed: false,
        pinger: 0,
        sub(topic, cb) {
          c.handlers[topic] = cb;
          ws.send(packet(0x82, cat(Uint8Array.of(0, nextId++ & 255), str(topic), Uint8Array.of(0))));
        },
        unsub(topic) { delete c.handlers[topic]; },
        pub(topic, text, retain) {
          if (c.closed) return;
          ws.send(packet(0x30 | (retain ? 1 : 0), cat(str(topic), enc.encode(text))));
        },
        close() {
          if (c.closed) return;
          c.closed = true;
          clearInterval(c.pinger);
          try { ws.send(Uint8Array.of(0xe0, 0)); ws.close(); } catch (e) { /* ignore */ }
        },
      };
      ws.onopen = () => {
        const id = 'pov' + Math.random().toString(36).slice(2, 10);
        ws.send(packet(0x10, cat(Uint8Array.of(0, 4, 0x4d, 0x51, 0x54, 0x54, 4, 2, 0, 30), str(id))));
      };
      ws.onerror = () => fin(new Error('connection error'));
      ws.onclose = () => { c.closed = true; clearInterval(c.pinger); fin(new Error('closed')); };
      ws.onmessage = (e) => {
        c.buf = cat(c.buf, new Uint8Array(e.data));
        drain(c, (rc) => {
          if (rc === 0) { c.pinger = setInterval(() => { try { ws.send(Uint8Array.of(0xc0, 0)); } catch (x) { /* ignore */ } }, 20000); fin(null, c); }
          else fin(new Error('refused'));
        });
      };
    });
  }

  // Several brokers at once. The two players' networks may not reach the same brokers (a school
  // network can block one), so the host publishes to every broker it can reach and the guest
  // listens on every broker it can reach: they only need ONE in common.
  function multi(clients, names) {
    return {
      names,
      count: clients.length,
      sub: (t, cb) => clients.forEach((c) => c.sub(t, cb)),
      unsub: (t) => clients.forEach((c) => c.unsub(t)),
      pub: (t, text, retain) => clients.forEach((c) => c.pub(t, text, retain)),
      close: () => clients.forEach((c) => c.close()),
    };
  }

  POV.Relay = {
    urls: BROKERS,
    // Connect to every broker in parallel (up to ~4.5 s); resolves with the ones that answered.
    async connectAll() {
      const got = await Promise.all(this.urls.map((u) => connectOne(u, 4500).then((c) => ({ u, c }), () => null)));
      const ok = got.filter(Boolean);
      if (!ok.length) {
        throw new Error('Could not reach the short-code service (blocked network, or it is down). Open "Short code not working?" below and swap the long codes instead.');
      }
      return multi(ok.map((o) => o.c), ok.map((o) => o.u.replace(/^wss:\/\//, '').replace(/[:/].*$/, '')));
    },
  };
})();
