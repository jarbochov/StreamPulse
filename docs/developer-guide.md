# StreamPulse Developer & Contributor Guide

This guide covers setting up a local development environment, running tests, adhering to the project's design standards, and contributing code to StreamPulse.

---

## 1. Prerequisites & Environment Setup

- **Node.js**: Requires Node.js `>=22.12.0` (LTS recommended).
- **Git**: For version control.
- **Operating Systems**: macOS, Linux, and Windows 10/11 are fully supported.

### Clone and Install Dependencies

```bash
git clone https://github.com/jarbochov/StreamPulse.git
cd StreamPulse
npm run setup
# (Select profile 1 for lightweight server development, or profile 2 for full desktop app development)
```

### Running the Development Server

```bash
npm start
```
The server will boot and listen at `http://localhost:3000`.

### Running Desktop Development Mode

```bash
npm run desktop:dev
```

---

## 2. Code Quality & Test Pipeline

StreamPulse enforces strict code quality checks via ESLint (using ESLint Flat Config) and Node.js syntax verification.

### Shared Overlay Sources

Edit `public/js/overlay/`, not the generated `public/js/overlay-shared.js`. The source modules separate text/data, styles/widgets, media/audio/alerts, slideshows, patterns, speakers, and lifecycle management. Run `npm run build:overlays` after source changes and commit the generated browser bundle alongside them.

The bundle remains a synchronous classic script exposing `window.OverlayShared`. Both legacy and `/js/` URLs remain supported, and filter extensions still augment that same object. Production `npm start` serves the committed bundle without requiring esbuild or development dependencies.

`public/js/overlay-runtime.js` also exposes `StreamPulseOverlayRuntime.create({ root, managed: true })` for hosts that already own live state. Load `public/css/overlay-elements.css` and the usual overlay dependencies first. The host supplies a normalized overlay with `setOverlay()`, supplies live data with `setStatus()`, calls `tick()` when time-dependent content needs updating, and calls `destroy()` when the scene is removed. Managed scenes do not open sockets or start status polling; the host is responsible for data refresh, timing, media controls, and captured-design semantics. A root can have only one mounted runtime.

`npm test` first checks that the bundle matches its sources and runs `npm run test:overlay-rendering`. Those browser fixtures cover shared API compatibility, animation cleanup, dense tile coverage, cached seasonal stroke settings, seamless loop output, and bounded drawing work. Work-count assertions are not universal FPS, CPU, GPU, or Safari/OBS guarantees.

`StreamPulsePatterns.drawProceduralPattern(..., { detail: 'exact' })` bypasses dense procedural sampling for fidelity checks; the default samples selected motifs at zoom <=20% on canvases of at least 768×768 equivalent area. Browser loop exports use two scratch surfaces for a forward-motion seam crossfade. Canvas-less test contexts retain the vector fallback rather than that raster transition.

Starfields and sparkles cache deterministic particle seeds (at most 8,000 particles) and cull against the inverse-transformed canvas viewport, preserving visible pixels under zoom, pan and rotation. Film grain moves a cached texture using transforms rather than repainting its background. Radial borders move a gradient behind a fixed SVG mask; promoted gradient surfaces are limited to 4 MP, with the original background-position renderer retained above that bound. Hidden documents pause CSS effects and pattern frames without overriding a user's manual Effects pause. Unsupported starfield spin alone does not schedule animation frames.

### Run Full Test Suite

```bash
npm test
```
This runs:
1. `eslint server.js server/ scripts/ desktop/` (linting server, desktop wrapper, and tooling code).
2. `node --check` syntax validation across all server entrypoints, Electron desktop files, route controllers, and domain services.
3. `npm run test:regression`: isolated session/milestone, archive-cache, and save-failure checks; desktop lifecycle checks against temporary data; browser playback/alert, inactive-editor, and CRT/LCD control regressions; Game Plan refresh checks; and legacy/static URL smoke tests.

The browser regressions use Puppeteer's Chrome. If it is missing, run `npm run install:chrome` once. The regression suite starts isolated local fixtures; it does not require your production server or use your saved configuration/data. Browser exceptions and failed assertions return a nonzero exit status.

Embedded hosts (`STREAMPULSE_EMBEDDED=true`) own authorization UI as well as startup and shutdown. A missing Twitch token does not launch a system browser from embedded startup. The embedded contract test intercepts shell launches so a regression fails explicitly rather than leaving a Windows child process holding the test runner open.

`node scripts/test-retro-controls.mjs` drives the real inspector controls on a fictional image. It checks visible pixel changes for CRT scanline/mask strength and scale, LCD grid spacing and edge ghosting, and pixel parity with direct shader rendering, including legacy saved settings. These are Chromium rendering checks, not an OBS or Safari compatibility guarantee.

`node --test scripts/test-twitch-deadlines.cjs` redirects Twitch transports to an isolated local fixture with accelerated deadlines. It covers missing headers, stalled/truncated response bodies, successful responses, and refresh recovery without discarding reusable credentials. No real Twitch requests or saved tokens are used.

`node --test scripts/test-overlay-sources.cjs` uses a real local WebSocket server and isolated browser pages to distinguish registered overlay documents from ordinary live connections. It covers duplicate reports, disconnect cleanup, embedded previews, explicit previews, Music and Randomizer registration, and existing slideshow-state reporting.

`node --test scripts/test-backup-worker.cjs` verifies fictional full-backup/restore contents, retention, bounded concurrency, cancellation/failure cleanup, and session/shutdown ordering. Its sizeable local fixture measures timer and localhost-request responsiveness while ZIP work runs; timings vary with the machine and are not universal latency guarantees.

`node scripts/test-randomizer-rendering.mjs` exercises the shared rendering modules in both Randomizer hosts with fictional choices and a deterministic clock. It covers all three modes, weighted winner alignment, wheel-cache invalidation, resize/font refresh, and spin callback cleanup. It asserts zero sector/label redraws across 120 warmed rotation frames per host; this is a drawing-work measurement, not a CPU/FPS benchmark. It is included in `npm test`.

### Bounded Resource Checks

`npm run test:stability` covers dashboard recovery, bounded navigation polling, editor save races, competitive studio controls, goal baselines, overlay duplication, and paused countdown snapshots using fictional fixtures. It is included in `npm test`.

Run `node scripts/profile-overlay-resources.mjs` for a separate, one-minute synthetic Chromium workload (not part of `npm test`). It switches between fictional editor pages every two seconds, retaining common layers, and reports post-GC JavaScript heap, DOM nodes, browser task time, maximum mounted layers, and effect callback cleanup. `PROFILE_SECONDS=120` changes the duration (10–600 seconds).

The fixture contains 18 image/pattern/effect layers; only 12 should mount at once. Teardown must leave zero fixture RAF chains and timers. Reported heap is JavaScript heap, not total process/GPU memory; browser task time is not overall CPU utilization. This workload does not exercise video decoding, OBS, or a multi-hour broadcast.

For a manual Safari/OBS check, run `PROFILE_SECONDS=600 node scripts/profile-overlay-resources.mjs --serve` and open the printed **loopback** URL in a dedicated test tab/source. The server expires automatically; stop it when finished. In Safari's console, `window.fixture.switchPage()` changes pages, `window.fixture.sample()` reports callback/layer counts, and `window.fixture.stop()` removes every layer. Keep this separate from real OBS scenes/profiles. A full soak should also use fictional native-video sources and monitor total browser/OBS memory, CPU/GPU utilization, frame time and audio over several hours; the synthetic checks do not establish those results.

The October 19, 2026 bounded run completed 30 page switches over 60 seconds in both Chromium and Safari 27.0.1, with 12 mounted layers throughout and no runtime errors. Both stopped with zero tracked effect RAF chains/timers, with no later effect frames observed in Safari. Chromium's post-GC JS heap was approximately 1.60 MB before, 1.87 MB active, and 1.74 MB after removal; DOM nodes were 93 before/active and 35 after. These single-run fixture observations are not leak-free guarantees or production process-memory measurements. OBS and a multi-hour native-video soak remain unverified.

The October 31 stabilization run repeated the 60-second Chromium fixture: 30 switches, maximum 12 mounted layers, no errors, and zero RAF chains/timers after teardown. Post-GC heap was 1.63 MB before, 1.91 MB active, and 1.78 MB after removal; DOM nodes fell from 93 to 35. Navigation regressions verify one status request at a time, an eight-second deadline, and cleanup while hidden or leaving the page. These are bounded-work measurements, not production memory or Safari/OBS soak guarantees.

### Smoke Testing Editors

For release validation, `.github/workflows/desktop.yml` defaults to **diagnostics** mode. It runs every group from the existing `npm test` chain even when an earlier group fails, and uploads separate logs and `results.json` for macOS and Windows. Locally, run `node scripts/release-diagnostics.cjs /path/to/log-directory` for the same complete report. To stress the transition and activity fixtures, run them with `TEST_CPU_RATE=4`.

Use **build** mode only after diagnostics succeeds, supplying its `validated_run_id` and selecting the exact same commit. Packaging verifies both platform summaries against that commit instead of rerunning unchanged tests. A failed or mismatched diagnostics run cannot authorize installers or publication.

The activity fixture holds queued pattern frames to verify immediate cancellation when Effects is turned off. MP4 stress tests retain AVC packet and actual decoding checks: offline exports have exact frame counts and duration; the deliberately sparse native capture allows only its 250ms sampling interval at the recording boundary.

To verify browser editors and canvases in a headless browser environment:

```bash
npm run smoke:editors
```

This separate editor smoke check requires a running development server. Set `STREAMPULSE_URL` to use a non-default URL.

### Backend Lifecycle

`server.js` exports `startServer()`, `stopServer({ preserveSession })`, and `restartServer()`. Desktop startup awaits full backend initialization, not just a bound HTTP port. Stop cancels owned polling, countdown tickers, page rotation/takeovers, chatbot and alert timers, SSN reconnects, and WebSocket connections before releasing HTTP.

Restart preserves session data and restarts the desktop backend in-process without installing duplicate background timers. Explicit quit ends and archives the session. Saving errors are reported rather than followed by a success message or a session reset.

Milestone broadcast time uses observed live start/end bounds rather than the server's uptime. Lifetime message totals come from persistent statistics, which already include current-session messages.

The archive-cache regression uses 120 fictional sessions and asserts that warm category/milestone/dossier queries perform zero archive JSON reads, even after metadata and milestone refresh intervals expire. It also covers changed files, additions, deletions, restore invalidation, and repaired malformed archives. Its printed timing and compact-summary size are fixture measurements, not production CPU/RAM guarantees.

---

## 3. UI/UX Design System Standards

When contributing UI controls, views, or editors, all changes must strictly adhere to the following principles:

### Strict No-Emoji Policy
- **Never use raw unicode emojis** in UI controls, wizard options, buttons, tabs, headers, status badges, or overlay previews.
- Always use **crisp inline SVG icons** (viewBox `0 0 24 24`, 12–16px, `currentColor`) or approved icon font classes (`fa-solid`, `fa-brands`).
- For status indicators, use clean pill badges with low-opacity tinted backgrounds and subtle borders (e.g., `badge-shown`, `badge-test`, `badge-now`).

### Density & Clutter Control
- Group related controls inside structured sections (`F.section(...)` in editors) with clear, muted micro-headings (`font-size: 11px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--text-muted)`).
- Keep controls visually calm and spacious. Avoid wall-of-buttons or overwhelming lists of options on a single screen.

### Primary & Secondary Navigation Patterns
- **Primary Segmented Navigation (`.tabs-nav`, `.tab-btn`)**:
  - Segmented pill bar (`background: var(--bg-inset); border: 1px solid var(--border); border-radius: 9px; padding: 3px`) used for top-level view switching across major domain modes.
  - Active tabs elevate with `background: var(--bg-card); color: var(--accent); box-shadow: 0 1px 3px rgba(0,0,0,0.12)`.
- **Secondary Sub-Navigation Tabs (`.sub-nav-bar`, `.sub-nav-btn`)**:
  - Full-width underline accent navigation bar used when a primary view contains nested functional views (such as Automation vs Appearance Studio, Configuration vs Live Preview, or Library vs Editor).
  - Standardized in `public/css/admin.css` and `public/css/studio-common.css`. Uses clean underline accent styling (`border-bottom: 2px solid transparent; color: var(--text-muted); .active { color: var(--accent); border-bottom-color: var(--accent); }`) and crisp inline SVG icons.
  - Standard HTML structure:
    ```html
    <div class="sub-nav-bar">
        <div class="sub-nav-inner">
            <div class="sub-nav-group" role="tablist" aria-label="Section Views">
                <button type="button" class="sub-nav-btn active" role="tab" aria-selected="true">
                    <svg viewBox="0 0 24 24" width="14" height="14" ...>...</svg>
                    Automation &amp; Rates
                </button>
                <button type="button" class="sub-nav-btn" role="tab" aria-selected="false">
                    <svg viewBox="0 0 24 24" width="14" height="14" ...>...</svg>
                    Rules Overlay &amp; Appearance Studio
                </button>
            </div>
            <div class="sub-nav-actions">
                <span class="pill" id="section-status">Active</span>
            </div>
        </div>
    </div>
    ```
  - When secondary navigation provides contextual status or actions, avoid duplicate status badges in the parent header toolbar.


### State Persistence & Navigation Memory
- Always persist user view preferences (active tab, calendar vs list view, filter states like `hideUnmatched`, active period) in `localStorage` or URL search params so page reloads do not reset the streamer's context.

### Responsive Media & Cover Scaling
- Every widget and overlay displaying game artwork or alerts must provide responsive scaling controls:
  - `coverScale` (percentage or multiplier)
  - `coverFit` (`cover` [fill/crop], `contain` [letterboxed], `natural` [unconstrained])
  - Aspect ratio handling (`3/4`, `2/3`, `1/1`, `16/9`, etc.)

---

## 4. Documentation & GitHub Pages Workflow

StreamPulse maintains its official documentation at [jarbochov.github.io/StreamPulse](https://jarbochov.github.io/StreamPulse/). Keeping documentation in lockstep with the codebase is a mandatory development rule:

- **Document alongside code**: When adding, modifying, or refactoring features, overlays, APIs, or settings, always update the relevant guide in `docs/` in the same pull request or commit.
- **Changelog Maintenance**: Update both `CHANGELOG.md` and `docs/changelog.md` following [Keep a Changelog](https://keepachangelog.com/en/1.0.0/) standards when releasing new features, enhancements, or bug fixes. Unreleased features get a single short entry; describe changes only for features already shipped.
- **Sanitized Visuals**: Never commit screenshots containing real chatter names, broadcaster notes, or private channels. Always use the automated capture script to generate sanitized screenshots:
  ```bash
  node scripts/capture-screenshots.mjs
  ```
  To refresh only one image, use `--only=dashboard` (or another screenshot filename without `.png`). Capture starts a temporary static-only server, intercepts API responses with fictional fixtures, and disables WebSockets. It never starts the application backend or connects to a live production session.
- **Automated Deployment**: GitHub Pages deploys automatically on every push to `main` via `.github/workflows/pages.yml`.

---

## 5. Submitting Pull Requests

1. Create a feature branch from `main`:
   ```bash
   git checkout -b feature/my-new-feature
   ```
2. Commit your changes with descriptive, atomic commit messages following conventional commits (`feat: ...`, `fix: ...`, `refactor: ...`).
3. Ensure all tests pass (`npm test`).
4. Push to your fork and submit a Pull Request to `main`.
