# Download & Quick Start

Get StreamPulse running on your broadcast computer in under 3 minutes. No account, no subscription, and no Node.js or terminal setup required.

<div class="button-row">
  <a class="docs-button" href="https://github.com/jarbochov/StreamPulse/releases/latest">Download Latest Release</a>
  <a class="docs-button" href="#/showcase">See Screenshots First</a>
</div>

## 1. Pick your platform

- **macOS (Apple Silicon & Intel)**: Download the `.dmg` installer or `.zip` matching your Mac (`arm64` for M1–M4, `x64` for Intel).
- **Windows**: Download the standard `.exe` installer or the portable executable.
- **Linux**: Desktop builds are coming soon. Today you can run directly from source with Node.js (`git clone`, `npm install`, `npm start`).

*Note: Source-code ZIPs on GitHub Releases are not desktop installers. macOS and Windows builds are currently unsigned, so your OS may show a standard first-run warning—only download from the official repository.*

## 2. First-run setup (3 steps)

1. **Launch StreamPulse**: The desktop app starts its local server automatically (`http://localhost:3000`). Closing the window keeps the server running in your menu bar / system tray so OBS overlays stay live.
2. **Connect OBS & Chat (optional)**:
   - Open **System → Config → Connection & Security → OBS Connection** to link OBS WebSocket (unlocks OBS Studios, Scene Sync, and Layout controls).
   - Connect **SocialStream Ninja** ([setup guide](socialstream-setup.md)) for multi-platform chat and events, or link **Twitch** directly.
   - Install the **Bitfocus Companion** module ([Companion guide](companion.md)) if you use a Stream Deck.
3. **Add your first overlay in OBS**:
   - Create a display in **Display Library** or **Custom Overlay Studio**, click **Copy OBS URL**, and paste it into an OBS **Browser Source**.
   - Open **Operator Mode** (or dock it inside OBS via *Docks → Custom Browser Docks*) to control it live.

## Updating safely

1. Export a backup in **System → Backup & Restore**.
2. Quit StreamPulse completely from the menu bar / tray while off-air.
3. Install the new version—your local `data/` folder is preserved.

[Explore Features](features.md) · [Troubleshooting](troubleshooting.md) · [Support](support.md)
