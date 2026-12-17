# Direct peer-to-peer call

Feature: [#88](https://github.com/GROUP4-F26-COMP313/COMP313-Capstone-Project/issues/88).
Branch: `peer-to-peer-call`, based on `matchmaking` for a future stacked PR.

## Flow

- Keep the matched partner card visible for six seconds. Microphone and camera choices made here carry into the call.
- Request each device independently. Denied or missing devices stay off; the user can receive the partner's available media.
- After both users are ready, open a call view covering the browser viewport with remote video, a local preview, microphone and camera toggles, hang-up, and duration.
- Start duration when the peer connection connects. Brief recovery does not reset it.
- Show a name/avatar and “Camera is off” when video is disabled or unavailable. Send media toggle state only to the matched partner.
- Offer camera flipping when more than one video input is detected. Release the old camera before opening the next one, preserve camera-off choices, and replace the outgoing video track without restarting the call.
- Fit the full camera picture in both remote views and local previews, preserving its aspect ratio across phone and desktop layouts without cropping.
- On desktop, a small arrow beside mute opens microphone and speaker settings. Replace the microphone track without restarting the call or changing the mute choice. Keep the old input when a switch fails. Route partner audio through one persistent player so the chosen speaker stays selected during screen sharing. Browsers without speaker selection use the system output. Mobile keeps its existing controls.
- Desktop users get a styled two-option menu: entire screen or application window. The browser's required source/permission picker opens next. Request the chosen source category and reject tab captures or a different category before sending any screen video. The browser/OS owns its picker appearance and may still show other source categories.
- Keep camera, microphone, and screen on separate tracks. Sharing does not change camera settings; mute and camera flipping remain available. Fit the shared picture without cropping or mirroring and keep both camera previews visible. Stopping via call controls or the browser indicator stops only the screen track. Cancelling either picker leaves the call unchanged.
- Mobile devices do not get a screen-sharing control, even if their browser exposes the capture API. They can still receive a desktop screen share alongside the camera previews.
- Use direct WebRTC with STUN discovery, with no TURN relay. Some networks cannot establish a direct connection. End unsuccessful setup after 15 seconds.
- Show “Reconnecting…” on connection loss. Try ICE restart twice within a 15-second recovery window, then end both users' call if recovery fails. A direct data-channel heartbeat detects silent loss even when media is off.
- Retain the match during temporary socket loss; Socket.IO recovery reauthenticates the user and restores the owning socket. Explicit hang-up, navigation away, or logout ends the match. A lost browser connection is released after the recovery timeout.
- Show “Call ended” with Back to dashboard and Queue again. Queue again reuses the selected target languages through the existing join action; joining is always an explicit choice. Keep the end screen open with an error if joining fails. A separate call-ended toast is not required.

## Boundaries

Existing authenticated Socket.IO connections carry SDP, ICE, media status, and lifecycle events. Audio/video and shared-screen video go directly between the two browsers. The server authorizes every call event against the match and its owning tab. Negotiate audio, camera video, and a dedicated screen-video transceiver when the call starts so sharing needs no new offer/answer exchange. This call path adds no tables of its own. Recording, the post-call review, and misconduct reports were added later; see `docs/recording-buffer.md`. Screen sharing is offered only on desktop browsers exposing `getDisplayMedia`.

These decisions replace the older draft's TURN fallback and immediate teardown on temporary socket loss for this feature.

## Verification

Backend tests cover matched-tab authorization, private signaling, invalid messages, media state, hang-up, logout, recovery deadlines, and a real Socket.IO transport reconnect. Browser tests use two signed-in contexts and simulated cameras to verify bidirectional RTP traffic with no relay candidates, mobile preparation controls, camera switching, denied-device cases, duration, reconnect, timeout, and returning to the dashboard. Audio checks cover device switching, preserved mute, failed input changes, speaker routing during sharing, and unsupported speaker selection. Portrait camera checks preserve the full picture across window sizes. Screen tests exercise native browser capture, simultaneous camera and screen RTP, source filtering, cancellation, browser-driven stop, and unsupported browsers. Mobile checks verify the desktop-only controls are absent and desktop shares remain viewable with both camera previews. Existing queue and mobile dashboard tests also run against the HTTPS LAN address.

## Local HTTPS

Camera and microphone require a secure browser context. `http://localhost:3001` works on the PC; phones need trusted HTTPS.

Run the backend normally and the built frontend on port 3001. Then run from the repository root:

```powershell
node scripts/local-https.mjs --key "<server.key>" --cert "<server.crt>" --ca "<CA.crt>" --profile "<iphone-profile.mobileconfig>"
```

The default HTTPS port is 8444, forwarding to the built frontend on port 3001. The optional CA/profile downloads are available at `/local-ca.crt` and `/iphone-profile.mobileconfig`. Reusing the separate LAN demo's existing certificate works while its IP addresses are current. Each test device must trust that CA. Keep private keys outside the repository. HTTPS on the local network does not expose the app to the public internet; testing different networks needs a reachable HTTPS deployment.
