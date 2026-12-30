# Confab

Chat, file sharing and voice/video calls in the browser, sent directly
between devices. No accounts, and no server of your own to run.

## Run it

```sh
npm install
npm run dev        # web, with hot reload
npm run build      # web build in dist/
npm run test:e2e   # after a build; needs Google Chrome and internet
```

Calls and QR scanning need `https://` (or `localhost`).

## Put it on bibek-koirala.com.np

Copy the contents of `dist/` to `chat/` in the site repo. Keep that address: the QR codes
made by the separate phone apps point to it. `APP_ID` in `src/config.ts` must also stay
the same for the web and phone apps to reach each other.

## How it works

- **Finding each other:** public Nostr relays pass an encrypted introduction between
  devices, using [Trystero](https://github.com/dmotz/trystero). Google and Cloudflare
  STUN servers tell each device its public address. After that, data goes directly
  over encrypted WebRTC.
- **Invites:** the QR code is a link with the room key after `#`, which browsers do not
  send to the web host. Anyone holding the code can join.
- **Messages:** kept in the device's IndexedDB. Unsent ones wait there until the other
  person is online.
- **Files:** the receiver fetches them in 1 MB pieces, so transfers can continue after a
  dropped connection. Up to 20 MB downloads by itself. Received files are discarded when
  the app closes unless saved. Files you send stay on your device until you delete them.

## Limits of having no server

- Both people need the app open. A closed app cannot ring or get messages.
- About 10-15% of connections (some mobile carriers, offices) cannot be made directly.
  Set the TURN values in `.env` to cover them.
- People in a chat, the relays and the STUN servers can see your IP address.
- Each person in a group call sends their video to everyone else, so quality drops as
  groups grow. Around 4 to 6 on video is a sensible limit.

## Code

| File | Purpose |
| --- | --- |
| `src/net.ts` | Connections, messages, file transfer |
| `src/call.ts` | Ringing, voice, video, screen sharing |
| `src/invite.ts` | Invite links and keys |
| `src/platform.ts` | Saving, sharing and previews |
| `src/db.ts` | On-device storage |
| `src/ui/` | Screens |
| `tests/icons.mjs` | Regenerates app icons from `public/icon.svg` |
