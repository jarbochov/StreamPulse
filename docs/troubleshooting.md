# Troubleshooting

Quick checks for the most common setup issues:

- **OBS Browser Source is blank**: Confirm StreamPulse is still running in your macOS menu bar or Windows system tray, verify the port (`http://localhost:3000`), and click **Refresh cache of current page** on the OBS Browser Source.
- **Chat commands, polls, or trivia aren't seeing chat**: Verify **SocialStream Ninja** is open and connected on the StreamPulse **Dashboard → Health** bar.
- **OBS Borders, Patterns, or Layouts aren't responding**: Open **System → Config → Connection & Security → OBS Connection**, verify OBS WebSocket is enabled and connected, and confirm the Lua script is loaded under **OBS → Tools → Scripts**.
- **Twitch subs/alerts not firing**: Reconnect your Twitch account in **Settings** if permissions recently changed or tokens expired.
- **macOS "App can't be opened" warning**: Builds are currently unsigned; right-click the app in Applications and choose **Open** (or allow it in *System Settings → Privacy & Security*).

Still stuck? Check [Support](support.md) or open an issue on [GitHub](https://github.com/jarbochov/StreamPulse/issues).
