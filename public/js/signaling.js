export class Signaling {
  constructor() { this.socket = io({ autoConnect: false }); }
  on(event, handler) { this.socket.on(event, handler); }
  connect() { this.socket.connect(); }
  request(event, data = {}) {
    if (!this.socket.connected) return Promise.reject(new Error('Signaling is offline. Wait for reconnection before pairing.'));
    return new Promise((resolve, reject) => this.socket.timeout(10000).emit(event, data, (err, result) => {
      if (err || !result?.ok) reject(new Error(err ? 'Signaling timed out. Reconnect and try again.' : result.error)); else resolve(result);
    }));
  }
}
