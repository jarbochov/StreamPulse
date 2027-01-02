# Overlay Wizards & Subathon Timers

Need a countdown, stream goal, schedule, credits roll, or Now Playing bar without building a full scene from scratch? Overlay Wizards give you a live preview and a ready-to-paste OBS Browser Source URL in seconds.

<div class="doc-gallery doc-gallery--2">
  <figure>
    <img src="images/wizard-game-plan.png" alt="Game Plan overlay wizard">
    <figcaption><strong>Game Plan Wizard</strong>Schedule cards, lower-third tickers, and lineup checklists.</figcaption>
  </figure>
  <figure>
    <img src="images/wizard-credits-overlay.png" alt="Closing Credits overlay wizard">
    <figcaption><strong>Closing Credits Wizard</strong>Tune scroll speed, fonts, and supporter sections.</figcaption>
  </figure>
  <figure>
    <img src="images/wizard-timer.png" alt="Timers and Subathon overlay wizard">
    <figcaption><strong>Timers &amp; Subathon Wizard</strong>Countdowns, stopwatches, Boost Periods, and Subathon Rules.</figcaption>
  </figure>
  <figure>
    <img src="images/wizard-music.png" alt="Music Now Playing overlay wizard">
    <figcaption><strong>Now Playing Wizard</strong>Apple Music / VLC track display with album art.</figcaption>
  </figure>
</div>

<div class="doc-gallery">
  <figure>
    <img src="images/wizard-milestone.png" alt="Stream Milestone overlay wizard">
    <figcaption><strong>Milestones Wizard</strong>Channel goals, stream streaks, and anniversary counters.</figcaption>
  </figure>
</div>

## How to use it
1. Open **Overlays → URL Wizards** and pick **Credits, Goals & Stats**, **Timers**, **Music**, **Game Plan** or **Milestones**.
2. Customize theme, colors, fonts, and visible elements in the live preview.
3. Click **Copy Overlay URL** and paste it into an OBS **Browser Source**.
4. For **Subathon Automation**, configure time-added rates (subs, bits, follows, raids, donations) and optional Boost Period multipliers—every event is logged with one-click undo.
5. For **Remote or Embedded StreamPulse Music**, open **Music Settings**, set **Source** to **Remote Bridge / Push API**, optionally generate a **Push Token** and save, then download **`streampulse-music-bridge.mjs`** and run `node streampulse-music-bridge.mjs` on the Mac/PC playing Apple Music or VLC (zero npm dependencies, Node.js 18+). Embedded hosts can also call `streamPulse.updateMusic(...)` directly in-process.

[All Features](features.md) · [Download StreamPulse](quickstart.md)
