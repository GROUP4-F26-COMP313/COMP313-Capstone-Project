# Direct peer-to-peer call

Feature: [#88](https://github.com/GROUP4-F26-COMP313/COMP313-Capstone-Project/issues/88).
Branch: `peer-to-peer-call`, based on `matchmaking` for a future stacked PR.

## Flow

- Keep the matched partner card visible for six seconds. Microphone and camera choices made here carry into the call.
- Request each device independently. Denied or missing devices stay off; the user can receive the partner's available media.
- After both users are ready, open a call view covering the browser viewport with remote video, a local preview, microphone and camera toggles, hang-up, and duration.
- Start duration when the peer connection connects. Brief recovery does not reset it.
- Show a name/avatar and “Camera is off” when video is disabled or unavailable. Send media toggle state only to the matched partner.
- Use direct WebRTC with STUN discovery, with no TURN relay. Some networks cannot establish a direct connection. End unsuccessful setup after 15 seconds.
- Show “Reconnecting…” on connection loss. Try ICE restart twice within a 15-second recovery window, then end both users' call if recovery fails. A direct data-channel heartbeat detects silent loss even when media is off.
- Retain the match during temporary socket loss; Socket.IO recovery reauthenticates the user and restores the owning socket. Explicit hang-up, navigation away, or logout ends the match. A lost browser connection is released after the recovery timeout.
- Show “Call ended” and a button back to the dashboard. Do not automatically rejoin the queue.

## Boundaries

Existing authenticated Socket.IO connections carry SDP, ICE, media status, and lifecycle events. Audio/video goes directly between the two browsers. The server authorizes every call event against the match and its owning tab. There are no new tables, dependencies, recording, screen sharing, or post-call review features.

These decisions replace the older draft's TURN fallback and immediate teardown on temporary socket loss for this feature.

## Verification

Backend tests cover matched-tab authorization, private signaling, invalid messages, media state, hang-up, logout, recovery deadlines, and a real Socket.IO transport reconnect. Browser tests use two signed-in contexts and simulated devices to verify bidirectional RTP traffic with no relay candidates, mobile preparation controls, denied-device cases, duration, reconnect, timeout, and returning to the dashboard. Existing queue and mobile dashboard tests also run against the HTTPS LAN address.

## Local HTTPS

Camera and microphone require a secure browser context. `http://localhost:3001` works on the PC; phones need trusted HTTPS.

Run the backend normally and the built frontend on port 3001. Then run from the repository root:

```powershell
node scripts/local-https.mjs --key "<server.key>" --cert "<server.crt>" --ca "<CA.crt>" --profile "<iphone-profile.mobileconfig>"
```

The default HTTPS port is 8444, forwarding to the built frontend on port 3001. The optional CA/profile downloads are available at `/local-ca.crt` and `/iphone-profile.mobileconfig`. Reusing the separate LAN demo's existing certificate works while its IP addresses are current. Each test device must trust that CA. Keep private keys outside the repository. HTTPS on the local network does not expose the app to the public internet; testing different networks needs a reachable HTTPS deployment.
