// STUN only, no TURN (specs/peer-call.md). One-to-one and group calls share it.
export const ICE_SERVERS: RTCIceServer[] = [{ urls: "stun:stun.cloudflare.com:3478" }];
