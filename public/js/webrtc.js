export class Peer {
  constructor(signaling, onChannel, onState) { this.signaling = signaling; this.onChannel = onChannel; this.onState = onState; this.pending = []; }
  async start({ initiator, iceServers }) {
    this.close(); this.pending = [];
    const pc = this.pc = new RTCPeerConnection({ iceServers });
    pc.onicecandidate = e => { if (e.candidate) this.signaling.request('signal', { type: 'candidate', candidate: e.candidate.toJSON() }).catch(e => this.onState(e.message)); };
    pc.onconnectionstatechange = () => {
      this.onState(pc.connectionState);
      if (pc.connectionState === 'connected') { clearInterval(this.routeTimer); this.routeTimer = setInterval(() => this.route().catch(() => {}), 3000); }
    };
    pc.ondatachannel = e => this.onChannel(e.channel);
    this.onState('connecting');
    if (initiator) {
      this.onChannel(pc.createDataChannel('peerdrop', { ordered: true }));
      await pc.setLocalDescription(await pc.createOffer());
      await this.signaling.request('signal', { type: 'offer', sdp: pc.localDescription.sdp });
    }
  }
  async signal(data) {
    const pc = this.pc; if (!pc) return;
    if (data.type === 'candidate') {
      if (!pc.remoteDescription) this.pending.push(data.candidate); else await pc.addIceCandidate(data.candidate);
    } else {
      await pc.setRemoteDescription(data);
      for (const candidate of this.pending.splice(0)) await pc.addIceCandidate(candidate);
      if (data.type === 'offer') {
        await pc.setLocalDescription(await pc.createAnswer());
        await this.signaling.request('signal', { type: 'answer', sdp: pc.localDescription.sdp });
      }
    }
  }
  async route() {
    if (!this.pc || this.pc.connectionState !== 'connected') return;
    const stats = await this.pc.getStats();
    for (const s of stats.values()) if (s.type === 'transport' && s.selectedCandidatePairId) {
      const pair = stats.get(s.selectedCandidatePairId), local = stats.get(pair?.localCandidateId), remote = stats.get(pair?.remoteCandidateId);
      if (local && remote) this.onState(local.candidateType === 'relay' || remote.candidateType === 'relay' ? 'TURN relay · encrypted' : 'Direct P2P · encrypted');
    }
  }
  close() { clearInterval(this.routeTimer); if (this.pc) { this.pc.onconnectionstatechange = null; this.pc.close(); this.pc = null; } }
}
