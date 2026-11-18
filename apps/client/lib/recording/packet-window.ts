// Encoded packets only: raw frames are released immediately after encoding.
export interface TimedPacket { timestamp: number; duration: number; type: string; data: Uint8Array }
export const BUFFER_SECONDS = 60;
export const MAX_BUFFER_BYTES = 12 * 1024 * 1024;

export class PacketWindow<T extends TimedPacket> {
  private packets: T[] = [];
  private bytes = 0;
  add(packet: T) {
    this.packets.push(packet);
    this.bytes += packet.data.byteLength;
    this.prune(packet.timestamp + packet.duration);
  }
  prune(now: number) {
    while (this.packets.length && (this.packets[0].timestamp < now - BUFFER_SECONDS || this.bytes > MAX_BUFFER_BYTES)) {
      this.bytes -= this.packets.shift()!.data.byteLength;
    }
  }
  between(start: number, end: number) {
    return this.packets.filter(packet => packet.timestamp >= start && packet.timestamp + packet.duration <= end + 0.000001);
  }
  get byteLength() { return this.bytes; }
  clear() { this.packets = []; this.bytes = 0; }
}
