# وذَكِّر — iOS build (unsigned .ipa)

Same web app wrapped with Capacitor, built on a free GitHub Actions macOS runner,
published as an **unsigned** `.ipa`. It is signed on a Windows PC with Sideloadly
using the user's normal (free) Apple ID, and expires 7 days later.

## What the native wrapper adds over the web app
- Local notifications that fire with the phone locked and the app closed.
- Native Arabic speech recognition (SFSpeechRecognizer) instead of Web Speech.
- `UIBackgroundModes: audio` + `playAndRecord` session, so microphone capture may
  continue with the screen locked (unverified on device).

## Files
- `www/` — the web app (same source as wadhakkir.surge.sh).
- `capacitor.config.json` — appId `com.wadhakkir.app`, webDir `www`.
- `.github/workflows/ios.yml` — the build, packaging and release steps.

## Install on the phone (for the user)
1. On the Windows PC: install iTunes (or Apple's "Apple Devices" app) and Sideloadly.
2. Download the ipa from the release link.
3. Plug the iPhone in with a cable, tap "Trust" on the phone.
4. In Sideloadly: drag the ipa in, enter the Apple ID, enter the 2FA code Apple emails.
5. Start — Sideloadly signs and installs.
6. On the iPhone: Settings → Privacy & Security → Developer Mode → on → restart.
7. Settings → General → VPN & Device Management → trust the developer.
8. Re-sign every 7 days (same steps; Sideloadly can auto-refresh over Wi-Fi).
