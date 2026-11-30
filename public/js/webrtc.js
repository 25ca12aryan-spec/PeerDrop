export class Peer {
  constructor(signaling, onChannel, onState) { this.signaling = signaling; this.onChannel = onChannel; this.onState = onState; }
  start({ initiator, sessionId, iceServers }) {
    this.close(); this.sessionId = sessionId; this.pending = [];
    const pc = this.pc = new RTCPeerConnection({ iceServers });
    const active = () => this.pc === pc;
    const fail = error => { if (active()) this.onState(`error: ${error.message || error}`); };
    const send = data => this.signaling.request('signal', { ...data, sessionId });
    this.timer = setTimeout(() => fail('Connection timed out. Check the network or configure a TURN relay, then pair again.'), 30000);
    pc.onicecandidate = e => { if (active() && e.candidate) send({ type: 'candidate', candidate: e.candidate.toJSON() }).catch(fail); };
    pc.onconnectionstatechange = () => {
      if (!active()) return;
      if (pc.connectionState === 'failed') fail('WebRTC could not connect. A TURN relay may be required on this network.');
      else if (pc.connectionState === 'disconnected') {
        clearTimeout(this.disconnectTimer); this.onState('reconnecting');
        this.disconnectTimer = setTimeout(() => fail('Device connection lost. Pair again to retry.'), 8000);
      } else if (pc.connectionState === 'connected') {
        clearTimeout(this.disconnectTimer);
        if (this.channel?.readyState === 'open') this.onState('connected');
      }
    };
    const attach = channel => {
      if (!active()) { channel.close(); return; }
      this.channel = channel; this.onChannel(channel);
      channel.addEventListener('open', () => {
        if (!active()) return;
        clearTimeout(this.timer);
        this.signaling.request('connection-ready', { sessionId }).catch(fail);
        this.routeTimer = setInterval(() => this.route().catch(() => {}), 3000);
      });
      channel.addEventListener('close', () => { if (active()) fail('File channel closed. Pair again to retry.'); });
      channel.addEventListener('error', () => fail('File channel error. Pair again to retry.'));
    };
    pc.ondatachannel = e => attach(e.channel);
    this.onState('connecting');
    this.queue = (async () => {
      if (!initiator) return;
      attach(pc.createDataChannel('peerdrop', { ordered: true }));
      const offer = await pc.createOffer(); if (!active()) return;
      await pc.setLocalDescription(offer); if (!active()) return;
      await send({ type: 'offer', sdp: pc.localDescription.sdp });
    })().catch(fail);
    return this.queue;
  }
  signal(data) {
    const pc = this.pc, sessionId = this.sessionId;
    if (!pc || data.sessionId !== sessionId) return Promise.resolve();
    // Serialize descriptions and ICE operations; candidates may precede SDP.
    this.queue = this.queue.then(async () => {
      if (this.pc !== pc) return;
      if (data.type === 'candidate') {
        if (!pc.remoteDescription) this.pending.push(data.candidate);
        else await pc.addIceCandidate(data.candidate);
        return;
      }
      await pc.setRemoteDescription({ type: data.type, sdp: data.sdp });
      if (this.pc !== pc) return;
      for (const candidate of this.pending.splice(0)) { if (this.pc !== pc) return; await pc.addIceCandidate(candidate); }
      if (data.type === 'offer') {
        const answer = await pc.createAnswer(); if (this.pc !== pc) return;
        await pc.setLocalDescription(answer); if (this.pc !== pc) return;
        await this.signaling.request('signal', { type: 'answer', sdp: pc.localDescription.sdp, sessionId });
      }
    }).catch(error => { if (this.pc === pc) this.onState(`error: ${error.message}`); });
    return this.queue;
  }
  async route() {
    const pc = this.pc; if (!pc || pc.connectionState !== 'connected') return;
    const stats = await pc.getStats(); if (this.pc !== pc) return;
    for (const s of stats.values()) if (s.type === 'transport' && s.selectedCandidatePairId) {
      const pair = stats.get(s.selectedCandidatePairId), local = stats.get(pair?.localCandidateId), remote = stats.get(pair?.remoteCandidateId);
      if (local && remote) this.onState(local.candidateType === 'relay' || remote.candidateType === 'relay' ? 'TURN relay · encrypted' : 'Direct P2P · encrypted');
    }
  }
  close() {
    clearTimeout(this.timer); clearTimeout(this.disconnectTimer); clearInterval(this.routeTimer);
    const pc = this.pc, channel = this.channel;
    this.pc = null; this.channel = null; this.sessionId = null; this.pending = [];
    if (channel) { channel.onopen = channel.onclose = channel.onmessage = null; channel.close(); }
    if (pc) { pc.onconnectionstatechange = pc.onicecandidate = pc.ondatachannel = null; pc.close(); }
  }
}
