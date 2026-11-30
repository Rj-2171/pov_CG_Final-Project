// net.js — two computers, NO game server.
//
// Players connect directly (WebRTC data channels). A normal WebRTC app needs a
// "signaling server" to introduce the two browsers; we replace it with a manual
// exchange: the host makes an invite code, sends it to the friend through any chat
// app, the friend pastes it and makes a reply code, and the host pastes that back.
// Once connected, game data flows browser-to-browser.
//
// The only outside help is a public STUN server (optional checkbox), used by the
// browsers to discover their public address when the two players are on different
// networks. It never sees game data. On the same Wi-Fi/LAN it isn't needed.
//
// Two channels: 'ev' (reliable, ordered: snaps, pickups, ...) and
// 'st' (unreliable, unordered: player pose ~15x/second, so lag never queues up).
// Incoming messages are re-emitted on POV.events as 'net:<type>'.
(function () {
  'use strict';
  const POV = (window.POV = window.POV || {});

  const STUN = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ];

  const RELAY_PREFIX = 'vantage-point-cg561/v1/';

  // ---- codes: JSON -> (deflate) -> base64url, prefixed so typos are caught -----
  const b64 = (bytes) => {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  const unb64 = (str) => {
    const s = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  };
  async function through(stream, bytes) {
    const w = stream.writable.getWriter();
    w.write(bytes).catch(() => {}); // a bad input is reported through the read below
    w.close().catch(() => {});
    return new Uint8Array(await new Response(stream.readable).arrayBuffer());
  }
  async function pack(obj) {
    const bytes = new TextEncoder().encode(JSON.stringify(obj));
    if (window.CompressionStream) {
      try { return 'POV1z' + b64(await through(new CompressionStream('deflate-raw'), bytes)); } catch (e) { /* fall through */ }
    }
    return 'POV1p' + b64(bytes);
  }
  async function unpack(code) {
    const s = (code || '').replace(/\s+/g, '');
    if (!s.startsWith('POV1')) throw new Error('That is not a Vantage Point code. Copy the whole code, starting with POV1.');
    let bytes;
    try { bytes = unb64(s.slice(5)); } catch (e) { throw new Error('The code looks cut off or has extra characters. Copy it again.'); }
    if (s[4] === 'z') {
      if (!window.DecompressionStream) throw new Error('This browser cannot read compressed codes. Use a recent Chrome, Edge, Firefox or Safari.');
      try {
        bytes = await through(new DecompressionStream('deflate-raw'), bytes);
      } catch (e) {
        throw new Error('The code looks cut off or has a typo. Copy the whole code again.');
      }
    }
    try { return JSON.parse(new TextDecoder().decode(bytes)); } catch (e) { throw new Error('The code is damaged. Copy it again.'); }
  }

  const Net = {
    pc: null,
    ev: null,
    st: null,
    role: null,      // 'host' | 'guest'
    open: false,
    rtt: null,       // round-trip time in ms
    useStun: true,
    status: 'idle',
    pingTimer: 0,

    setStatus(text) {
      this.status = text;
      POV.events.emit('netStatus', { text });
    },

    _newPC() {
      this.close(true);
      const pc = new RTCPeerConnection({ iceServers: this.useStun ? STUN : [] });
      this.pc = pc;
      pc.onconnectionstatechange = () => {
        const s = pc.connectionState;
        if (s === 'connecting') this.setStatus('Connecting…');
        if (s === 'failed') {
          this.setStatus('Connection failed. If you are on different networks, keep "public STUN" ticked and try again (some strict networks block direct connections).');
          this._closed();
        }
        if (s === 'closed') this._closed();
      };
      return pc;
    },

    _wire(ch) {
      ch.onopen = () => this._maybeOpen();
      ch.onclose = () => this._closed();
      ch.onmessage = (e) => this._onMessage(e.data);
      if (ch.label === 'ev') this.ev = ch; else this.st = ch;
    },

    _maybeOpen() {
      if (this.open || !this.ev || !this.st) return;
      if (this.ev.readyState !== 'open' || this.st.readyState !== 'open') return;
      this.open = true;
      this._relayClose(); // the handshake relay is no longer needed
      this.setStatus('Connected!');
      clearInterval(this.pingTimer);
      this.lastRx = performance.now();
      this.pingTimer = setInterval(() => {
        this.send({ t: 'ping', ts: performance.now() });
        // The browser can take 30 s to notice a closed tab; if nothing has arrived for 15 s, give up.
        if (performance.now() - this.lastRx > 15000) this._closed();
      }, 2000);
      POV.events.emit('netOpen', { role: this.role });
    },

    _closed() {
      const was = this.open;
      this.open = false;
      clearInterval(this.pingTimer);
      if (was) {
        this.setStatus('Disconnected.');
        POV.events.emit('netClosed', {});
      }
    },

    _onMessage(data) {
      this.lastRx = performance.now();
      let msg;
      try { msg = JSON.parse(data); } catch (e) { return; }
      if (msg.t === 'ping') { this.send({ t: 'pong', ts: msg.ts }); return; }
      if (msg.t === 'pong') { this.rtt = Math.round(performance.now() - msg.ts); return; }
      POV.events.emit('net:' + msg.t, msg);
    },

    // Wait until the browser has collected its network addresses, so the code we
    // hand out contains everything the other side needs (no trickle / no server).
    _gather() {
      const pc = this.pc;
      return new Promise((resolve) => {
        if (pc.iceGatheringState === 'complete') return resolve();
        const done = () => { clearTimeout(timer); pc.removeEventListener('icegatheringstatechange', check); resolve(); };
        const check = () => { if (pc.iceGatheringState === 'complete') done(); };
        const timer = setTimeout(done, 6000);
        pc.addEventListener('icegatheringstatechange', check);
      });
    },

    // What kinds of routes does our code advertise? ('host' = this network, 'srflx' = public address via STUN)
    routeSummary(sdp) {
      const typ = (t) => (sdp.match(new RegExp('a=candidate:.* typ ' + t + '\\b', 'g')) || []).length;
      const lan = typ('host'), pub = typ('srflx');
      if (this.useStun && !pub) return ' Note: no internet route was found (STUN blocked?), so this will only work if you are both on the same network.';
      return pub ? ' (internet route found)' : ` (same-network only${lan ? '' : ': no routes found!'})`;
    },

    // Host step 1: make the invite code.
    async host() {
      if (!window.RTCPeerConnection) throw new Error('This browser has no WebRTC, so online play is not available.');
      const pc = this._newPC();
      this.role = 'host';
      this._wire(pc.createDataChannel('ev', { ordered: true }));
      this._wire(pc.createDataChannel('st', { ordered: false, maxRetransmits: 0 }));
      this.setStatus('Looking for network routes…');
      await pc.setLocalDescription(await pc.createOffer());
      await this._gather();
      this.setStatus('Invite code ready. Send it to your friend.' + this.routeSummary(pc.localDescription.sdp));
      return pack({ t: 'offer', sdp: pc.localDescription.sdp });
    },

    // Host step 2: paste the friend's reply code.
    async finishHost(code) {
      const d = await unpack(code);
      if (d.t !== 'answer') throw new Error('That is an invite code, not a reply code. The reply code comes from your friend.');
      if (!this.pc || this.role !== 'host') throw new Error('Create an invite code first.');
      this.setStatus('Connecting…');
      await this.pc.setRemoteDescription({ type: 'answer', sdp: d.sdp });
    },

    // Guest: paste the host's invite code, get a reply code.
    async join(code) {
      if (!window.RTCPeerConnection) throw new Error('This browser has no WebRTC, so online play is not available.');
      const d = await unpack(code);
      if (d.t !== 'offer') throw new Error('That is a reply code, not an invite code. The invite code comes from the host.');
      const pc = this._newPC();
      this.role = 'guest';
      pc.ondatachannel = (e) => this._wire(e.channel);
      this.setStatus('Looking for network routes…');
      await pc.setRemoteDescription({ type: 'offer', sdp: d.sdp });
      await pc.setLocalDescription(await pc.createAnswer());
      await this._gather();
      this.setStatus('Reply code ready. Send it back to the host.' + this.routeSummary(pc.localDescription.sdp));
      return pack({ t: 'answer', sdp: pc.localDescription.sdp });
    },

    // ---- short 6-digit codes (handshake parked on a public relay, see relay.js) ----------

    // Host: returns a 6-digit code. The friend's answer is picked up automatically.
    async hostQuick() {
      const offer = await this.host();
      this.setStatus('Reserving a code…');
      const relay = await POV.Relay.connect();
      this._relay = relay;
      let code = null;
      for (let n = 0; n < 8 && !code; n++) {
        const c = String(100000 + Math.floor(Math.random() * 900000));
        const topic = RELAY_PREFIX + c + '/offer';
        let taken = false;
        relay.sub(topic, (p) => {
          try { if (Date.now() - JSON.parse(p).ts < 20 * 60e3) taken = true; } catch (e) { taken = true; }
        });
        await new Promise((r) => setTimeout(r, 900));
        relay.unsub(topic);
        if (!taken) code = c;
      }
      if (!code) throw new Error('Could not reserve a code. Try again.');
      this._offerTopic = RELAY_PREFIX + code + '/offer';
      relay.pub(this._offerTopic, JSON.stringify({ ts: Date.now(), o: offer }), true);
      relay.sub(RELAY_PREFIX + code + '/answer', async (p) => {
        if (this._answered || this.open) return;
        this._answered = true;
        try { await this.finishHost(p); } catch (e) { this._answered = false; this.setStatus(e.message || String(e)); }
      });
      this.setStatus('Your code is ' + code + '. Tell your friend to choose "I\'m joining" and type it.' + this.routeSummary(this.pc.localDescription.sdp));
      return code;
    },

    // Guest: type the host's 6-digit code. Connects automatically.
    async joinQuick(code) {
      code = String(code || '').replace(/\D/g, '');
      if (code.length !== 6) throw new Error('Type the 6-digit code from the host.');
      this.setStatus('Looking for game ' + code + '…');
      let relay = null, offerMsg = null, reached = 0;
      for (const url of POV.Relay.urls) {
        let r;
        try { r = await POV.Relay.open(url); } catch (e) { continue; }
        reached++;
        r.sub(RELAY_PREFIX + code + '/offer', (p) => { offerMsg = p; });
        for (let i = 0; i < 18 && !offerMsg; i++) await new Promise((res) => setTimeout(res, 150));
        if (offerMsg) { relay = r; break; }
        r.close();
      }
      if (!relay) {
        throw new Error(reached
          ? 'No game found with code ' + code + '. Check the digits, and that the host is still on the Online screen.'
          : 'Could not reach the short-code service (blocked network, or it is down). Ask the host for the long codes instead.');
      }
      let offer;
      try { offer = JSON.parse(offerMsg).o; } catch (e) { relay.close(); throw new Error('That game is damaged. Ask the host for a new code.'); }
      let answer;
      try { answer = await this.join(offer); } catch (e) { relay.close(); throw e; }
      this._relay = relay;
      relay.pub(RELAY_PREFIX + code + '/answer', answer, false);
      this.setStatus('Joined game ' + code + '. Connecting…');
      clearTimeout(this._connTimer);
      this._connTimer = setTimeout(() => {
        if (!this.open && this.pc) this.setStatus('Still not connected. The host may have left, or the network blocks direct connections. Ask them for a fresh code.');
      }, 25000);
    },

    _relayClose() {
      clearTimeout(this._connTimer);
      const r = this._relay;
      if (r) {
        try { if (this._offerTopic) r.pub(this._offerTopic, '', true); } catch (e) { /* ignore */ }
        r.close();
      }
      this._relay = null;
      this._offerTopic = null;
      this._answered = false;
    },

    // reliable = default; pass true as 2nd arg for the unreliable pose channel.
    send(obj, unreliable) {
      const ch = unreliable ? this.st : this.ev;
      if (!ch || ch.readyState !== 'open') return false;
      ch.send(JSON.stringify(obj));
      return true;
    },

    close(silent) {
      clearInterval(this.pingTimer);
      this._relayClose();
      const wasOpen = this.open;
      this.open = false;
      for (const x of [this.ev, this.st]) if (x) { x.onclose = null; try { x.close(); } catch (e) { /* ignore */ } }
      if (this.pc) { this.pc.onconnectionstatechange = null; try { this.pc.close(); } catch (e) { /* ignore */ } }
      this.pc = this.ev = this.st = null;
      this.rtt = null;
      if (!silent) { this.role = null; this.setStatus(wasOpen ? 'Disconnected.' : 'idle'); }
    },
  };

  POV.Net = Net;
})();
