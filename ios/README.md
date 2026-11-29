# Santa Tracker for iOS

A SwiftUI app with the terminal intro, menu, and Poppa Elf (text and Realtime voice) built natively. The globe is the website's `/map` page in a web view. Design notes live in the MergeTray stream "iOS native port plan for Poppa Elf voice".

## Run it

1. Open `SantaTracker.xcodeproj` in Xcode 26+. The WebRTC Swift package (`stasel/WebRTC`, pinned to 157.0.0) resolves on first open.
2. Pick your team under Signing & Capabilities (bundle id `com.levinmedia.santatracker`).
3. Debug and Release both talk to production, `https://santatracker.levinmedia.com` (the `SANTA_API_BASE_URL` build setting). To test unreleased server changes, run `npm run dev` and launch with `-SantaAPIBaseURL http://localhost:3000` (simulator) or your Mac's `.local` hostname (device). Until this branch is deployed, production has no `/api/app-config` (the app falls back to its bundled copy) and no `/api/poppa-elf/realtime-session` or `/api/poppa-elf/tool`, so voice calls only work against a local server.

Voice needs a real iPhone. In the simulator, starting voice-processing audio can abort inside Apple's audio server; use `-VoiceNoAudioDevice YES` (below) there.

## Debug launch arguments

Set these in the scheme's Run > Arguments, or pass them to `xcrun simctl launch`. They're compiled out of Release builds.

| Argument | What it does |
|---|---|
| `-ForceIntro YES` | Play the full boot intro even after the first launch |
| `-ForceLive YES` | Treat the flight as live (same as `?forceLive=true` on the web) |
| `-AutoCommand 5` | Run a menu command as soon as the menu appears |
| `-AutoMapBack YES` | Click the map's back link 4 s after it loads |
| `-PoppaVoiceTestPrompt "…"` | Open voice mode and ask this after the greeting |
| `-VoiceNoAudioDevice YES` | Run voice calls without touching the audio hardware |
| `-SantaAPIBaseURL http://…` | Point at a different server |

## Updating the bundled config

`SantaTracker/Resources/app-config.json` is the offline fallback for `/api/app-config`. Refresh it when the flight window or copy changes:

```sh
curl -s http://localhost:3000/api/app-config | python3 -m json.tool > ios/SantaTracker/Resources/app-config.json
```
