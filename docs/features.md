# Features

StreamPulse is organized into modular studios. Enable only what you need—everything runs locally on your machine with low CPU/GPU overhead alongside OBS.

---

## Broadcast Design & Overlays

### [Custom Overlay Studio](custom-overlays.md)
Visual canvas editor for multi-page OBS overlays.
- **Layers & Media**: Text, images, HTML5 video, YouTube embeds, webcam/capture punchout cutouts, shapes, and voice-reactive speaker badges.
- **Visual FX**: 31 animated borders, 31 procedural patterns, retro CRT/LCD shaders, frosted blur, and reusable Element Style Presets.
- **Shared Color Palettes**: Save 2–8 stop custom palettes once and reuse them across overlays, carousels, OBS borders, and OBS patterns.

### [Display Library](variable-displays.md)
Design reusable data-driven widgets once, then drop them into any Custom Overlay or use them standalone via `/overlays/display.html?id=<id>`:
- **Showcase Carousel**: Auto-responsive cards, Image-Only slides, Multi-Card Strip/Grid conveyor queues, 10 transitions, per-slide duration/gradient overrides, Visual Field Zones, and Sequential / Random / Weighted rotation.
- **Escalating Countdown**: Bind to any StreamPulse timer and smoothly grow across configurable stages (e.g. 10:00 → 1:00 → 0:10 → full-screen 0:00) with per-digit Slide Down / Flip / Pop animations, single-number seconds auto-trim, per-stage colors/glow/vignette/tick sounds, custom completion text, and a live preview timeline scrubber.
- **Checklist / Objectives**: Challenge-run goals with progress bar, check styles, and one-click "Check Next".
- **Counters & Pips / Meters & Gauges**: Hearts, slashed 5-count tallies, HP bars with damage-drain trails, segmented bars, and radial rings.
- **Badges & Strips, Tables, Inventories, News Tickers, and Bingo Cards**: All live-bound to Variables or Variable Sets.

### [Variables & Variable Sets](variables-guide.md)
Structured live data powering your whole broadcast.
- **Standalone Variables**: Counters, numbers, text, selects, toggles, lists, tags, dates, colors, and fonts.
- **Variable Sets**: Multi-field rosters (players, guests, games, sponsors) with live slots, rotating spotlights, linked fields, and per-entry progress trackers.

### [Overlay Wizards & Subathon Timers](overlay-wizards.md)
Quick-start OBS overlays without building from scratch: countdown timers, community goals, schedules, and Now Playing (Apple Music / VLC). Includes **Subathon Automation** with Boost Periods, undo logs, and a live Rules overlay.

### [Promo Creator](promo-creator.md)
Generate matching stream announcements for social media (square, landscape, portrait) as PNGs or 6-second animated MP4s.

---

## Native OBS Studios

### [OBS Border, Pattern & Layout Studios](obs-studios.md)
Control OBS natively using GPU-accelerated Lua filters and WebSocket automation—no heavy browser-source compositing:
- **OBS Border Studio**: 31 GPU-rendered source borders with Icon Borders and Transform Auto-Align.
- **OBS Pattern Studio**: 31 GPU-rendered procedural backgrounds running directly on OBS.
- **OBS Layout Studio**: Source Pools (slots with standby & PiP audio rules), 9-point anchor Framing Presets, Auto-Crop, Saved Layouts, and animated scene transitions.

---

## Interactive Shows & Audience Games

- **[Polls & Tournaments](polls-guide.md)**: Live chat polls, voting brackets, single/double-elimination tournaments, and round-robin scoreboards.
- **[Live Chat Trivia](trivia-guide.md)**: 2–6 choice or True/False quizzes, chat voting (`!a`, `!b`, `!true`), countdown timers, reveal fanfares, and session/season leaderboards.
- **[Tier List Maker](tier-list-guide.md)**: Drag-and-drop ranking with live chat consensus voting (`!tier`), templates, and clean OBS overlays.
- **[Multiplayer Bingo (LAN)](multiplayer-bingo.md)**: Local-network co-op and Lockout bingo races with LAN join links, Host Caller, Results History, and printable PDF export.
- **[Choice Randomizer](randomizer-guide.md)**: Animated wheel, roller, or card-deck reveals for games, challenges, and giveaways.
- **[Alerts & SFX](alerts-guide.md)**: Custom alert looks, queue controls (pause, skip, mute, replay), and Twitch/SSN event triggers.
- **[Chat Bot](chatbot-guide.md)**: Custom commands, timed messages, and triggers for routine chat replies.

---

## Live Control, Planning & Community

- **[Operator Mode](operator-guide.md)**: Customizable multi-column Live Board and compact OBS Custom Browser Dock with Touch Density, named Presets, Show Mode lock, and Markdown Runbooks.
- **[Bitfocus Companion Integration](companion.md)**: Official Companion module with dynamic two-step pickers, live variables, and feedbacks for Stream Deck control.
- **[Game Plan](game-plan-guide.md)**: Plan tonight's lineup, upcoming streams, and backlog with schedule cards and lower-third overlays.
- **[Credits Studio](credits-guide.md)**: End-of-stream credits roll pulling live supporters, chatters, and custom thank-you blocks.
- **Credit Suite (opt-in)**: Separate scrolling-credit and presentation libraries with independently styled composite cards, resizable and zoomable item timelines, one-item-per-click reveals, laptop-friendly collapsible panels, editable motion paths, shared text/number effects, Music/SFX tracks and transparent video exports.
- **[Community Directory & Clips (Beta)](community-guide.md)**: Private local notes, tags, session logs, and clip candidates for post-stream review.

---

[See Screenshots](showcase.md) · [Download StreamPulse](quickstart.md) · [Back to Overview](README.md)
