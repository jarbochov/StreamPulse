# StreamPulse Architecture & Agent Guidelines

This document provides project architecture context, mandatory UI/UX design rules, and coding standards for all AI coding assistant sessions working on the StreamPulse repository. Keep `GEMINI.md` and `AGENTS.md` strictly synchronized.

---

## 1. Core Principles & Engineering Philosophy

### First-Class Modularization (No "Tacked-On" Code)
- Every feature must be an integrated, first-class citizen of the architecture, never tacked on as ad-hoc spaghetti code.
- Maintain strict domain boundaries:
  - Backend business logic belongs in dedicated services under `server/services/<domain>.js` with comprehensive state management (`getState()`, `reset()`, validation, events).
  - API and Companion endpoints belong in dedicated route modules under `server/routes/<domain>.js`.
  - Frontend scripts must be organized into modular ES components under `public/js/<domain>/`.
- **Proactive Refactoring**: If a file or controller grows monolithic or mixes multiple concerns (such as canvas manipulation, inspector forms, state tracking, and networking in a single file), proactively suggest and execute clean modular decomposition (following the pattern established in `public/js/editor/`: `editor-state.js`, `editor-canvas.js`, `editor-inspector.js`, `editor-layers.js`).

### Optimized for Low Overhead & High Efficiency
- StreamPulse runs locally on live broadcasting computers alongside OBS Studio, real-time hardware encoders, and demanding games. System overhead (CPU, GPU, RAM) must be minimal.
- **Mandatory Performance Standard**: Treat maximum practical performance and minimum CPU/GPU usage as acceptance criteria for every feature and change, not optional follow-up work. Proactively identify and mitigate expensive rendering, repainting, compositing, polling, and background processing.
- **Do Less Work**: Cull off-screen drawing, reuse bounded caches and rendering surfaces, update only changed data/DOM, and avoid redundant animation loops, allocations, layout reads, and full-surface repaints. Prefer compositor-friendly transforms where appropriate, while bounding texture memory; moving work from CPU to GPU is not automatically an optimization.
- **Idle Means Idle**: Pause unnecessary work in hidden tabs, inactive views, and unused previews. Resume cleanly without overriding explicit user pause settings, and fully dispose of timers, listeners, observers, and rendering resources.
- **Measure and Preserve Quality**: Profile representative dense overlays and effect combinations before and after performance-sensitive changes. Verify CPU/GPU cost, frame pacing, memory bounds, and cleanup in the relevant browser/OBS environment; distinguish measured results from assumptions or shared-process usage. Preserve intended visuals, animation speed, and saved settings rather than silently reducing quality or disabling features.
- **Zero Redundant Dependencies**: Favor modern Web standards and native Node.js / browser APIs over bloated third-party libraries.
- **Flicker-Free, Zero-Lag Live Previews**: Never perform full iframe reloads on user input. Use direct `postMessage` synchronization and targeted DOM / CSS variable updates for instantaneous 60fps real-time live previewing.
- **Resource Management**:
  - Coalesce visual updates to `requestAnimationFrame`.
  - Always cancel inactive animation frames, disconnect WebSocket listeners, and disconnect `ResizeObserver` / `MutationObserver` instances upon unmount to eliminate memory leaks and runaway background execution.
  - Cache expensive computations and font lookups; debounce non-urgent file persistence.

### Zero Assumptions & Certainty Rule
- Never make assumptions regarding ambiguous requirements, UX behavior, or breaking architectural changes.
- If requirements are unclear, design options diverge, or trade-offs arise, stop and ask the user targeted, clarifying questions before implementing.

### Cross-Project Architectural Consistency
- When developing new features, always look to established patterns in other parts of the codebase first (e.g., Alert Studio, Custom Overlay Editor, Versus/Tournaments, Tier List, Trivia Studio).
- Mirror existing conventions for:
  - Structured storage schemas (`data/*.json`) and backup fixtures.
  - Live preview tabs with responsive sticky floating preview columns and resolution scaler chips.
  - Service lifecycle methods and event emission.
  - Companion HTTP GET/POST triggers and WebSocket event broadcasting.
  - Test suites (`scripts/test-<domain>.cjs`).

### Display Library & Shared Themes Standard
- Every new Display Library kind added to `DISPLAY_KINDS` (`shared/variable-displays.cjs`) **must** be a first-class participant in the Shared Display Theme Library (`shared/display-themes.cjs`):
  - Wire `applyDisplayTheme()` in `shared/display-themes.cjs` for the new kind's exact schema (colors, surfaces, typography, gradients where supported, `borderStyle`, `borderGlow`, `borderAnimation`, radius, blur, and shadow), respecting `themeOverrides`.
  - Support `themeId`, `themeOverrides`, live-linked updates, one-click **Apply & Detach**, and automatic inheritance of `defaultThemeId` when creating a new display in `public/js/displays/display-library.js`.
  - Render all standard border styles, border glow, and border animations via `applyDisplayBorderEffects()` / `applyBorderEffects()` in `public/js/overlay/styles.js` so themes render identically in preview and live OBS overlays. Never append border-effect overlay `<div>`s directly inside `<table>` elements — wrap tables in a `.sp-table-frame` container, and keep internal row dividers as crisp `1px` hairlines.
  - Use StreamPulse's standard shared pickers in every designer (uploaded custom fonts + full Google Fonts + system fonts + `Var` font/color bindings, `BORDER_STYLE_GROUPS`, `BORDER_ANIMATION_GROUPS`, and transparent/solid/gradient background options) rather than ad-hoc stripped-down inputs.
  - **Transparent, Borderless & Pure Text-Only Support**: Support `bgMode: 'transparent'`, `'transparent'` color tokens, `borderWidth: 0` (removing outer borders, inner dividers, backdrop blur, and card shadows cleanly), configurable `textShadow` for readability over video, and a 1-click **Pure White Text (Transparent)** preset.
  - **Normal Font Weight by Default**: Never hardcode bold/semi-bold weights (`600`–`900`) on text that has no weight control. Defaults start at `400`; child elements use `font-weight: inherit`, and any heavier weight must come from a user-configurable Font Weight setting (many fonts look poor when forced bolder).
  - **No Dead / No-Op Controls**: Every layout, transition, animation, or style option shown in a designer must map to a visibly distinct, tested rendering branch — never ship placeholder options that do nothing.
  - **Full Operator Mode & Companion Parity**: Every Display Library kind must have a dedicated live control card registered in `KIND_TO_CARD` (`public/js/operator/operator-displays.js`), work via `#display=<id>` dock deep links, and expose Companion-friendly `GET`/`POST` live control endpoints.
  - Verify the new kind passes the automated `DISPLAY_KINDS` Shared Theme coverage test in `scripts/test-variable-displays.cjs`.

---

## 2. UI/UX Design System & Centralized Styling

### Centralized CSS & Design Consistency
- Maintain strict visual harmony across all studios, docks, wizards, and inspectors.
- Do not duplicate massive inline CSS blocks across pages. Centralize styles into `public/css/` and use shared design tokens, CSS custom properties, and standardized utility classes.
- Group inspector controls inside structured sections (`F.section(...)` or styled panels) with clear, muted micro-headings (`font-size: 11px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--text-muted)`).

### Strict No-Emoji Policy
- **Never use raw unicode emojis** in UI controls, wizard options, buttons, tabs, headers, status badges, or overlay previews (e.g. avoid 🎮, 📅, 🚀, 🧪, 👤, ⭐, 💎, 🔗).
- Always use **crisp inline SVG icons** (viewBox `0 0 24 24`, 12–16px, `currentColor`) or approved icon font classes (`fa-solid`, `fa-brands`).
- For status indicators, use clean pill badges with low-opacity tinted backgrounds and subtle borders (e.g., `badge-shown`, `badge-test`, `badge-now`).

### Density & Clutter Control
- Keep controls visually calm and spacious. Avoid overwhelming walls of buttons or unorganized option lists.
- When options expand (such as 7+ custom game collections or extensive display types), separate Saved vs Create views into `.sub-nav-bar` tabs or collapse choices gracefully into overflow menus, chips, or searchable pickers rather than cluttering the primary toolbar.
- **Drag-and-Drop Reordering Only (Never Up/Down Arrows)**: Always use drag-and-drop with a crisp grip handle SVG for reordering lists, cues, cards, rows, or layers — **never** render up/down arrow buttons (`↑`/`↓`) for item reordering.
- **Strict No-Ellipsis Policy**: Never use `text-overflow: ellipsis` to cut off broadcast text, titles, hashtags, or overlay values. Use fluid auto-scaling (`clamp()`, container queries, or fit-to-box) and clean wrapping so content remains 100% readable.
- **Native Links for New-Tab Navigation**: When opening another StreamPulse page or Operator dock in a new tab (especially inside `<details>` dropdown menus or over LAN HTTP), use native `<a href="..." target="_blank" rel="noopener">` links rather than `<button>` + `window.open(...)` so browsers never popup-block or drop the navigation.
- **Visible Error Feedback & Styled Dialogs**: Never fail silently on API errors — render clear inline error banners or toasts, and always use StreamPulse's styled dialogs rather than native `window.alert` / `window.confirm`.

### Primary & Secondary Navigation Patterns
- **Primary Segmented Navigation (`.tabs-nav`, `.tab-btn`)**:
  - Segmented pill bar (`background: var(--bg-inset); border: 1px solid var(--border); border-radius: 9px; padding: 3px`) used for top-level view switching across major domain modes.
  - Active tabs elevate with `background: var(--bg-card); color: var(--accent); box-shadow: 0 1px 3px rgba(0,0,0,0.12)`.
- **Secondary Sub-Navigation Tabs (`.sub-nav-bar`, `.sub-nav-btn`)**:
  - Full-width underline accent navigation bar used when a primary view contains nested functional views (such as Automation vs Appearance Studio, Configuration vs Live Preview, or Library vs Editor).
  - Standardized in `public/css/admin.css` and `public/css/studio-common.css`. Uses clean underline accent styling (`border-bottom: 2px solid transparent; color: var(--text-muted); .active { color: var(--accent); border-bottom-color: var(--accent); }`) and crisp inline SVG icons.
  - Component structure:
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
  - Avoid redundant status badges: when secondary navigation provides contextual status or actions, do not duplicate the status badge in the parent header toolbar.


### Comprehensive Settings & Power-User Controls
- Options are good: empower streamers with granular, comprehensive settings for visual presentation (colors with 8-digit `#RRGGBBAA` opacity, typography font family, font weight, font size scales with custom CSS size inputs, drop shadows, borders, radiuses, transitions, layout modes, and element visibility toggles).
- Supply polished, production-ready defaults so overlays look stunning out-of-the-box without requiring initial setup, while allowing power users to customize every aspect.

### Responsive Design
- Studio interfaces, controllers, and docks must be fully responsive across desktop, tablet, and mobile screens (no horizontal scrollbar leaks, responsive grids, and clean mobile overflow navigation).
- Overlays and Display Library items (including Tables) must fill their placement/OBS Browser Source container width responsively rather than locking to narrow fixed widths, and stay resolution-independent from 720p to 1080p, 1440p, 4K, and 9:16 vertical displays using container queries (`@container`), fluid clamping (`clamp(...)`), and scalable preview viewports.

### State Persistence & Navigation Memory
- Always persist user view preferences (active tab, calendar vs list view, filter states like `hideUnmatched`, active period, preview sample data, canvas backdrop) in `localStorage` or URL query params so page reloads do not reset the streamer's context.

---

## 3. Overlay Architecture & URL Parameterization

### Parameterized, Multi-Context Overlays
- Overlays must support multiple broadcast contexts from a single HTML file by prioritizing URL query parameters over saved server/theme defaults.
- Streamers frequently reuse the same overlay across different OBS scenes (e.g., full broadcast intermission card, lower-third gameplay strip, corner HUD, or vertical 9:16 mobile stream) simply by setting URL parameters:
  - `?layout=full|compact|hud`
  - `?theme=modern|arcade|esports|minimal|broadcast-text`
  - `?style=cards|text`
  - `?scale=1.2`
  - Granular visibility overrides: `?category=0|1`, `?timer=0|1`, `?counter=0|1`, `?votes=0|1`, `?hint=0|1`
  - Header & label overrides: `?qlabel=Round 1`, `?alabel=Reveal`, `?cformat=compact`, `?hsize=1.5rem`
- Explicit parameter passing (`&elem=1` or `&elem=0`) guarantees deterministic preview and production rendering without reliance on mutable server state.

### Cross-Browser Punchouts & Masking
- Punchouts (cutout layers) must work seamlessly across both Chromium and WebKit (Safari).
- Use self-contained SVG image data URIs in CSS mask properties (`-webkit-mask-image`, `mask-image`) on underlayer containers.
- Never call `removeProperty` on mask styles during active drags or transforms. Cache previous mask signatures to avoid redundant string allocations, and coalesce mask rendering to `requestAnimationFrame` (`scheduleEditorCutoutMask`) to eliminate visual flashes and stutter.
- Media filters (blur, brightness, contrast, grayscale, duotone SVGs, tints) must apply uniformly across images, HTML5 videos, slideshows, and iframes/embeds.

### Unified Video & YouTube Playback
- YouTube embeds and standard HTML5 videos must share identical playback capabilities, controls, and schema:
  - Autoplay on load: `video.autoplay` (defaults to `true`, passes `autoplay=1` or `autoplay=0` on YouTube, and sets `media.autoplay` / `media.preload` on HTML5 `<video>`).
  - WebKit/Safari Autoplay Resilience: Always set `frame.allow`, `frame.referrerPolicy`, and `frame.style` *before* assigning `frame.src`. Embed parameters must include `playsinline=1` and `mute=1` to prevent browser autoplay policy blocks.
  - Looping: `video.loop` (passes `loop=1` and `playlist=<id>` for YouTube player repeat, with state-change replay fallback).
  - Sound & Volume: `video.sound` toggle and `video.volume` percentage scaling (0–100), applied via YouTube player API (`setVolume`, `unMute`, `mute`).
  - Production vs Preview Audio UI: The interactive audio unlock prompt ("Click to enable audio") is strictly restricted to preview mode (`preview=true`). Live production overlay URLs must remain 100% clean and free of on-screen floating UI buttons or prompts for broadcast capture.
  - Unified Remote Control: All video commands (`play`, `pause`, `toggle`, `restart`, `stop`, `mute`, `unmute`, `toggle-mute`) must operate uniformly across both HTML5 `<video>` and YouTube `<iframe>` elements via postMessage.
  - Companion & Controller Discovery: The `/api/videos` endpoint must list all controllable `<video>` and YouTube embed elements so Bitfocus Companion and the overlay controller can dynamically control playback.
- YouTube embeds must use `referrerPolicy = "strict-origin-when-cross-origin"` without iframe sandboxing (to prevent YouTube Error 153 domain authorization blocks and player SecurityErrors).
- Untrusted third-party web pages must remain sandboxed with `referrerPolicy = "no-referrer"`.

---

## 4. Ecosystem Integration (Bitfocus Companion & Social Stream)

### Non-Duplication of Companion & Social Stream
- StreamPulse is designed to complement and integrate tightly with Bitfocus Companion and Social Stream Ninja, not duplicate or replace them:
  - Do not build custom macro hotkey systems or stream deck emulators that replicate Companion's core strengths.
  - Do not build standalone multi-platform chat scrapers that replicate Social Stream's ingestion engine.
  - Instead, expose clean HTTP endpoints, WebSocket feeds, and state variables for Companion, and ingest chat and events from Social Stream / Twitch EventSub reliably.

### Keep Bitfocus Companion Module Synchronized
- Whenever adding, changing, or refactoring features, endpoints, or data models, update the Companion integration:
  - All actionable endpoints must support standard REST methods (`POST`, `PUT`, `DELETE`) as well as Companion-friendly `GET` triggers with query parameters (e.g. `/api/trivia/question/start?index=0`, `/api/trivia/question/reveal`, `/api/trivia/reset`).
  - Expose human-readable status summaries for polling endpoints (e.g. `/api/trivia/status`).
  - Maintain dynamic variable names (`$(streampulse:...)`) and documented action definitions in `docs/` and companion modules.

---

## 5. Git & Workflow Rules

- **Always commit and push all changes** (`git commit` and `git push`) automatically after completing and verifying a task.
- **Never create git tags** during commits or pushes.
- Keep commits focused, descriptive, and atomic.
- Verify changes with existing test suites (`npm test`) and headless browser smoke checks (0 `pageerror`s, verified live rendering of every new display/layout/effect) before pushing.
- **Documentation & GitHub Pages Sync**:
  - Always update the documentation in `docs/`, `public/docs.html`, and the in-app API reference (`public/api.html`) whenever adding, modifying, or refactoring features, studio controllers, overlays, APIs, or configurations.
  - Keep all API docs and feature guides **comprehensive and human-readable**: document every endpoint, HTTP method (`GET` and `POST`/`PUT`/`DELETE`), query parameter, request body, response shape, generated variable/token naming, and clear step-by-step usage examples showing how to use the feature in practice (OBS, Companion, and UI workflows).
  - Maintain the live documentation site at `https://jarbochov.github.io/StreamPulse/` up to date on every change.
  - Keep all screenshots in `docs/images/` sanitized with purely fictional dummy data (never use real names or live streamer notes). Run `node scripts/capture-screenshots.mjs` when updating visuals.
- **Changelog**: Unreleased features get one short entry describing what exists (under Added). Only describe changes or fixes (Changed/Fixed) for features already shipped in a release. Keep entries terse while a feature is in development.
