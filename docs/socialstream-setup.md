# SocialStream Ninja Setup

StreamPulse pairs with **SocialStream Ninja** instead of duplicating multi-platform chat scraping. Keep SSN for unified chat overlays and featured messages; send its feed into StreamPulse to power Chat Bot commands, Polls, Trivia, Tier Lists, Credits, and Analytics.

## How to connect
1. Open **SocialStream Ninja** and enable its local WebSocket / HTTP relay (pointing to StreamPulse's local server, default `http://localhost:3000`).
2. In StreamPulse, check the **Dashboard → Health** bar to verify SocialStream Ninja is connected.
3. Optionally connect **Twitch EventSub** in **Settings** so new/resub events flow into Alerts and Credits even when no chat message is posted.

[Download & Quick Start](quickstart.md) · [Troubleshooting](troubleshooting.md)
