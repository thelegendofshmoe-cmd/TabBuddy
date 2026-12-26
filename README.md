# Tab Buddy

A phone-friendly guitar tab player. Pick a song or open a Guitar Pro, MusicXML or text tab file; the tab scrolls with the music, slows down, loops a section, and Listen mode waits for you to play each note through the microphone. Includes a tuner.

- **On GitHub Pages:** https://thelegendofshmoe-cmd.github.io/TabBuddy/ — songs you add stay in that browser (Save backup / Open backup move them between devices).
- **On the tower (shared library):** every device on your Tailscale network sees the same songs. See below.

Uses [alphaTab](https://www.alphatab.net/) 1.9.0 from jsDelivr and the Sonivox soundfont (Apache 2.0, see `soundfont/LICENSE`). Starter songs are public domain or original exercises.

## Shared song library on the tower (Windows)

1. Python 3.9 or newer must be installed (it is if RepairBench runs there). Tailscale must be installed and signed in.
2. Download this repo (green **Code** button, **Download ZIP**) and unzip it somewhere like `C:\TabBuddy`.
3. Double-click **setup_tower.bat**. It:
   - makes the `songs` folder,
   - makes Tab Buddy start (minimized) every time you sign in to Windows,
   - starts it now,
   - asks Tailscale for a secure address like `https://tower.tail1234.ts.net:8444/` and opens it. The address is also saved in `tower-address.txt`.
4. Open that address in Chrome on every phone and computer (Tailscale on). Tap **⋮ > Install app** or **Add to Home screen**.

Songs live as plain files in `songs\`. Anything added from a phone lands there, and any tab file you drop in there shows up for everyone. **Remove** moves a song into `songs\removed\` instead of deleting it. The `songs` folder is never uploaded anywhere: it's in `.gitignore` and the updater never touches it.

The server listens only on the tower itself (`http://localhost:8770`); other devices reach it only through Tailscale. Every few hours it checks this repo for a newer version and updates itself, keeping a backup of the files it replaces. If a new version won't start, `start_tabbuddy.bat` puts the old one back.

If setup says HTTPS isn't enabled, turn on **HTTPS Certificates** on the DNS page of the Tailscale admin console and run it again.
