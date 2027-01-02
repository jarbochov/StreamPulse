// Shared navigation component — edit here to update all pages
(function() {
    // Inject nav active styles once
    const style = document.createElement('style');
    style.textContent = `
        /* Normalized global header + single-row responsive nav */
        .header { position: relative; z-index: 400; display: flex; align-items: center; justify-content: space-between; gap: 0.75rem 1rem; flex-wrap: nowrap !important; }
        .header h1 { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex-shrink: 1; }
        .nav { display: flex; gap: 0.35rem; align-items: center; flex-wrap: nowrap !important; flex: 1 1 auto; justify-content: flex-end; min-width: 0; }
        .nav-primary-items { display: flex; align-items: center; gap: 0.35rem; flex-wrap: nowrap; min-width: 0; }
        .nav-utility-items { display: inline-flex; align-items: center; gap: 0.4rem; flex-shrink: 0; }
        .nav a { color: var(--text-muted); text-decoration: none; font-size: 0.85rem; padding: 0.4rem 0.65rem; border-radius: 6px; transition: background 0.18s, color 0.18s; white-space: nowrap; }
        .nav a:hover { color: var(--text); background: var(--bg-raised); }
        .nav a:focus-visible, .nav button:focus-visible, .nav .dropdown-toggle:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
        .nav .dropdown { position: relative; display: flex; align-items: center; flex-shrink: 0; }
        .nav .dropdown-toggle { color: var(--text-muted); text-decoration: none; font-size: 0.85rem; padding: 0.4rem 0.65rem; border-radius: 6px; transition: background 0.18s, color 0.18s; cursor: pointer; display: inline-flex; align-items: center; user-select: none; white-space: nowrap; }
        .nav .dropdown-toggle:hover { color: var(--text); background: var(--bg-raised); }
        .nav .dropdown-menu { display: none; position: absolute; top: 100%; right: 0; left: auto; background: var(--bg-card); border: 1px solid var(--border); border-radius: 8px; padding: 0.4rem 0; min-width: 215px; max-width: calc(100vw - 16px); z-index: 450; box-shadow: 0 10px 28px rgba(0,0,0,0.4); }
        .nav .dropdown-menu.align-left { left: 0; right: auto; }
        @media (max-height: 540px) { .nav .dropdown-menu { max-height: 80vh; overflow-y: auto; } }
        .nav .dropdown::after { content: ''; position: absolute; top: 100%; left: 0; right: 0; height: 8px; }
        .nav .dropdown:hover > .dropdown-menu, .nav .dropdown.open > .dropdown-menu { display: block; }
        .nav .dropdown-menu a { display: flex; align-items: center; justify-content: space-between; padding: 0.5rem 1rem; color: var(--text-muted); text-decoration: none; font-size: 0.85rem; transition: background 0.15s, color 0.15s; white-space: nowrap; }
        .nav .dropdown-menu a:hover { color: var(--text); background: var(--bg-raised); }
        .nav .ext-icon { font-size: 0.75em; opacity: 0.5; margin-left: 0.4rem; display: inline-block; vertical-align: 1px; }
        .nav .menu-heading { padding: 0.55rem 1rem 0.2rem; margin-top: 0.25rem; border-top: 1px solid var(--bg-raised); color: var(--text-faint); font-size: 0.68rem; text-transform: uppercase; letter-spacing: 0.06em; font-weight: 700; }
        .nav .menu-heading:first-child { margin-top: 0; border-top: none; }
        .nav a.active, .nav .dropdown-toggle.active { color: var(--text) !important; background: var(--bg-raised); }
        .nav .dropdown-menu a.active { color: var(--accent) !important; background: color-mix(in srgb, var(--accent) 10%, var(--bg-card)); }
        .nav [data-nav-overflowed="1"] { display: none !important; }
        #nav-more-dropdown[hidden] { display: none !important; }
        #nav-more-dropdown .dropdown-menu { max-height: 78vh; overflow-y: auto; }

        /* Nested submenus (auto-flips left when near right viewport edge) */
        .nav .dropdown-submenu { position: relative; }
        .nav .dropdown-submenu-toggle { display: flex; align-items: center; justify-content: space-between; padding: 0.5rem 1rem; color: var(--text-muted); text-decoration: none; font-size: 0.85rem; transition: background 0.15s, color 0.15s; cursor: pointer; white-space: nowrap; }
        .nav .dropdown-submenu-toggle:hover, .nav .dropdown-submenu.open > .dropdown-submenu-toggle { color: var(--text); background: var(--bg-raised); }
        .nav .dropdown-submenu-toggle.active { color: var(--accent) !important; background: color-mix(in srgb, var(--accent) 10%, var(--bg-card)); }
        .nav .dropdown-submenu-menu { display: none; position: absolute; top: -0.35rem; left: 100%; right: auto; margin-left: 2px; background: var(--bg-card); border: 1px solid var(--border); border-radius: 8px; padding: 0.4rem 0; min-width: 205px; box-shadow: 0 10px 28px rgba(0,0,0,0.4); z-index: 460; }
        .nav .dropdown-submenu-menu.flip-left { left: auto; right: 100%; margin-left: 0; margin-right: 2px; }
        .nav .dropdown-submenu:hover > .dropdown-submenu-menu, .nav .dropdown-submenu.open > .dropdown-submenu-menu { display: block; }
        .nav .dropdown-submenu::after { content: ''; position: absolute; top: 0; left: 100%; width: 8px; height: 100%; }
        .nav .dropdown-submenu.flip-left::after { left: auto; right: 100%; }
        .nav .dropdown-submenu-menu a { display: flex; align-items: center; justify-content: space-between; padding: 0.5rem 1rem; color: var(--text-muted); text-decoration: none; font-size: 0.85rem; transition: background 0.15s, color 0.15s; }
        .nav .dropdown-submenu-menu a:hover { color: var(--text); background: var(--bg-raised); }
        .nav .dropdown-submenu-menu a.active { color: var(--accent) !important; background: color-mix(in srgb, var(--accent) 10%, var(--bg-card)); }

        /* Status pills (theme-safe contrast in both dark and light modes) */
        .nav-status-pill { display: inline-flex; align-items: center; gap: 0.38rem; font-size: 0.72rem; font-weight: 600; padding: 0.22rem 0.55rem; border-radius: 999px; text-decoration: none; color: var(--text-muted); background: var(--bg-card); border: 1px solid var(--border); transition: all 0.2s; white-space: nowrap; flex-shrink: 0; }
        .nav-status-pill:hover { border-color: var(--accent); color: var(--text); }
        .nav-status-pill .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--text-muted); flex-shrink: 0; }
        .nav-status-pill.live { color: var(--danger, #f85149); background: color-mix(in srgb, var(--danger, #f85149) 15%, var(--bg-card)); border-color: var(--danger, #f85149); }
        .nav-status-pill.live .dot { background: var(--danger, #f85149); box-shadow: 0 0 6px var(--danger, #f85149); animation: nav-pulse 2s infinite; }
        .nav-status-pill.connected { color: var(--text); border-color: color-mix(in srgb, #3fb950 40%, var(--border)); }
        .nav-status-pill.connected .dot { background: #3fb950; box-shadow: 0 0 5px rgba(63,185,80,0.6); }
        .nav-status-pill.warn { color: var(--text); border-color: color-mix(in srgb, #d29922 40%, var(--border)); }
        .nav-status-pill.warn .dot { background: #d29922; box-shadow: 0 0 4px rgba(210,153,34,0.5); }
        .nav-status-pill.twitch.connected { border-color: color-mix(in srgb, #9146ff 50%, var(--border)); }
        .nav-status-pill.twitch.connected .dot { background: #9146ff; box-shadow: 0 0 5px rgba(145,70,255,0.7); }
        .nav.is-compact-pills .nav-status-pill { padding: 0.3rem 0.38rem; }
        .nav.is-compact-pills .nav-status-pill .label { display: none; }
        @keyframes nav-pulse { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: 0.35; transform: scale(0.85); } }

        /* Command palette trigger */
        .nav-cmd-btn { display: inline-flex; align-items: center; gap: 0.35rem; background: var(--bg-card); border: 1px solid var(--border); border-radius: 6px; padding: 0.3rem 0.55rem; color: var(--text-muted); font-size: 0.8rem; cursor: pointer; transition: all 0.2s; flex-shrink: 0; }
        .nav-cmd-btn:hover { border-color: var(--accent); color: var(--text); background: var(--bg-raised); }
        .nav-cmd-btn kbd { font: 10px ui-monospace, Menlo, monospace; background: var(--bg-inset); border: 1px solid var(--border); border-radius: 4px; padding: 0.05rem 0.3rem; color: var(--text-muted); }

        /* Mobile hamburger toggle & slide-down drawer */
        .nav-mobile-toggle { display: none; align-items: center; justify-content: center; width: 34px; height: 32px; background: var(--bg-card); border: 1px solid var(--border); border-radius: 6px; color: var(--text); cursor: pointer; flex-shrink: 0; transition: background 0.15s, border-color 0.15s; }
        .nav-mobile-toggle:hover { border-color: var(--accent); background: var(--bg-raised); }
        #nav-mobile-drawer { display: none; position: fixed; left: 0; right: 0; top: 56px; max-height: calc(100vh - 56px); overflow-y: auto; background: var(--bg-card); border-bottom: 1px solid var(--border); box-shadow: 0 16px 40px rgba(0,0,0,0.45); z-index: 440; padding: 0.65rem 1rem 1rem; box-sizing: border-box; }
        #nav-mobile-drawer.open { display: block; }
        .nav-drawer-link { display: flex; align-items: center; justify-content: space-between; padding: 0.55rem 0.75rem; border-radius: 7px; color: var(--text-muted); text-decoration: none; font-size: 0.9rem; font-weight: 500; }
        .nav-drawer-link:hover, .nav-drawer-link.active { color: var(--text); background: var(--bg-raised); }
        .nav-drawer-link.active { color: var(--accent); }
        .nav-drawer-group { border-top: 1px solid var(--border); margin-top: 0.35rem; padding-top: 0.35rem; }
        .nav-drawer-group:first-child { border-top: none; margin-top: 0; padding-top: 0; }
        .nav-drawer-group-btn { width: 100%; display: flex; align-items: center; justify-content: space-between; padding: 0.55rem 0.75rem; border: none; background: transparent; color: var(--text); font: 650 0.9rem inherit; border-radius: 7px; cursor: pointer; text-align: left; }
        .nav-drawer-group-btn:hover { background: var(--bg-raised); }
        .nav-drawer-group-btn .nav-chevron { transition: transform 0.18s ease; }
        .nav-drawer-group.open > .nav-drawer-group-btn .nav-chevron { transform: rotate(180deg); }
        .nav-drawer-group-items { display: none; padding: 0.15rem 0 0.35rem 0.65rem; }
        .nav-drawer-group.open > .nav-drawer-group-items { display: block; }
        .nav-drawer-heading { padding: 0.45rem 0.75rem 0.15rem; font-size: 0.68rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-faint); }
        .nav-drawer-sub { padding-left: 0.75rem; border-left: 2px solid var(--border); margin: 0.15rem 0 0.3rem 0.75rem; }

        @media (max-width: 768px) {
            .header { padding-left: 1rem !important; padding-right: 1rem !important; flex-direction: row !important; align-items: center !important; }
            .nav { flex: 0 0 auto; }
            .header h1 { flex: 1 1 0; white-space: normal; overflow: visible; line-height: 1.15; }
            .header h1:has(> span) { font-size: 0; }
            .header h1 > span { font-size: 1.05rem; }
            .nav-primary-items { display: none !important; }
            .nav-mobile-toggle { display: inline-flex; }
            .nav-cmd-btn kbd { display: none; }
            .nav-status-pill { padding: 0.3rem 0.38rem; }
            .nav-status-pill .label { display: none; }
        }

        /* Command Palette modal */
        #nav-palette-backdrop { display: none; position: fixed; inset: 0; background: rgba(0,0,0,0.65); z-index: 99999; backdrop-filter: blur(3px); place-items: start center; padding-top: 12vh; box-sizing: border-box; }
        #nav-palette-backdrop.open { display: grid; }
        .nav-palette { background: var(--bg-card); border: 1px solid var(--border); border-radius: 12px; width: min(540px, 92vw); box-shadow: 0 16px 48px rgba(0,0,0,0.5); overflow: hidden; display: flex; flex-direction: column; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
        .nav-palette-input-wrap { display: flex; align-items: center; gap: 0.6rem; padding: 0.8rem 1rem; border-bottom: 1px solid var(--border); background: var(--bg-inset); }
        .nav-palette-input-wrap input { width: 100%; border: 0; background: transparent; font-size: 1rem; color: var(--text); outline: none; }
        .nav-palette-results { max-height: 52vh; overflow-y: auto; padding: 0.4rem; display: flex; flex-direction: column; gap: 2px; }
        .nav-palette-group { font-size: 0.68rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-faint); padding: 0.5rem 0.6rem 0.2rem; font-weight: 700; }
        .nav-palette-item { display: flex; align-items: center; justify-content: space-between; padding: 0.5rem 0.75rem; border-radius: 6px; color: var(--text); text-decoration: none; font-size: 0.88rem; cursor: pointer; transition: all 0.1s; }
        .nav-palette-item:hover, .nav-palette-item.selected { background: var(--accent-strong, #1f6feb); color: #fff; }
        .nav-palette-item:hover .palette-hint, .nav-palette-item.selected .palette-hint { color: rgba(255,255,255,0.8); }
        .nav-palette-item .palette-hint { font-size: 0.75rem; color: var(--text-muted); }
        .nav-palette-empty { padding: 1.5rem; text-align: center; color: var(--text-muted); font-size: 0.88rem; }
        .nav-palette-footer { padding: 0.5rem 0.9rem; border-top: 1px solid var(--border); font-size: 0.75rem; color: var(--text-faint); display: flex; justify-content: space-between; background: var(--bg-inset); }

        /* Konami Dev Mode Nav & Toast */
        .nav-dev-group { display: inline-flex; align-items: center; gap: 3px; flex-shrink: 0; }
        .nav-dev-btn { display: inline-flex; align-items: center; justify-content: center; gap: 0.25rem; background: color-mix(in srgb, var(--purple, #a371f7) 14%, var(--bg-card)); border: 1px solid color-mix(in srgb, var(--purple, #a371f7) 45%, var(--border)); border-radius: 6px; padding: 0.28rem 0.42rem; color: var(--purple, #a371f7); font-size: 0.74rem; font-weight: 650; cursor: pointer; transition: all 0.2s; line-height: 1; }
        .nav.has-dev { gap: 0.3rem; }
        .nav-dev-btn:hover { background: var(--purple, #a371f7); border-color: var(--purple, #a371f7); color: #fff; }
        .nav-dev-btn.is-spinning svg { animation: nav-spin 0.8s linear infinite; }
        @keyframes nav-spin { to { transform: rotate(360deg); } }
        .nav-dev-toast { position: fixed; right: 18px; bottom: 18px; z-index: 99998; display: inline-flex; align-items: center; gap: 8px; padding: 0.6rem 0.95rem; border-radius: 10px; background: var(--bg-card, #111827); border: 1px solid color-mix(in srgb, var(--purple, #a371f7) 55%, var(--border, #334155)); color: var(--text, #f8fafc); font-size: 0.82rem; font-weight: 600; box-shadow: 0 12px 32px rgba(0,0,0,0.45); opacity: 0; transform: translateY(8px); transition: opacity 0.2s ease, transform 0.2s ease; pointer-events: none; }
        .nav-dev-toast.show { opacity: 1; transform: translateY(0); }
    `;
    document.head.appendChild(style);

    const MODULE_STORAGE_KEY = 'streampulse:modules';
    const DEV_MODE_STORAGE_KEY = 'streampulse:dev_mode';
    const KONAMI_SEQ = ['arrowup', 'arrowup', 'arrowdown', 'arrowdown', 'arrowleft', 'arrowright', 'arrowleft', 'arrowright', 'b', 'a'];
    let devModeEnabled = (() => { try { return localStorage.getItem(DEV_MODE_STORAGE_KEY) === '1'; } catch { return false; } })();
    let konamiIdx = 0;
    let konamiTimer = null;
    let devRestarting = false;

    function showDevToast(message, durationMs = 2800) {
        let el = document.getElementById('nav-dev-toast');
        if (!el) {
            el = document.createElement('div');
            el.id = 'nav-dev-toast';
            el.className = 'nav-dev-toast';
            document.body.appendChild(el);
        }
        el.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#c4b5fd" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"></polyline><polyline points="8 6 2 12 8 18"></polyline></svg><span>${message}</span>`;
        requestAnimationFrame(() => el.classList.add('show'));
        clearTimeout(el._hideTimer);
        if (durationMs > 0) {
            el._hideTimer = setTimeout(() => el.classList.remove('show'), durationMs);
        }
    }

    async function triggerServerRestart() {
        if (devRestarting) return;
        devRestarting = true;
        document.getElementById('nav-dev-restart-quick')?.classList.add('is-spinning');
        showDevToast('Restarting StreamPulse server…', 0);
        try {
            await fetch('/api/restart', { method: 'POST' });
        } catch {
            // Expected if connection drops immediately on restart
        }
        // Poll until server is back online, then auto-reload
        const started = Date.now();
        const poll = async () => {
            if (Date.now() - started > 30000) {
                devRestarting = false;
                document.getElementById('nav-dev-restart-quick')?.classList.remove('is-spinning');
                showDevToast('Restart timed out — reload manually when ready.', 4000);
                return;
            }
            try {
                const res = await fetch('/api/status?_=' + Date.now(), { cache: 'no-store' });
                if (res.ok) {
                    showDevToast('StreamPulse is back online — reloading…', 1200);
                    setTimeout(() => window.location.reload(), 250);
                    return;
                }
            } catch { /* still restarting */ }
            setTimeout(poll, 550);
        };
        setTimeout(poll, 900);
    }

    let devToolsModPromise = null;
    function loadDevTools() {
        if (!devToolsModPromise) {
            devToolsModPromise = import('/js/dev-tools.js').then(mod => {
                mod.initDevTools?.();
                return mod;
            });
        }
        return devToolsModPromise;
    }
    window.__spDevToast = showDevToast;
    if (devModeEnabled) {
        loadDevTools().catch(() => {});
    }

    function setDevMode(enabled, announce = true) {
        devModeEnabled = Boolean(enabled);
        try { localStorage.setItem(DEV_MODE_STORAGE_KEY, devModeEnabled ? '1' : '0'); } catch { /* ignore */ }
        if (devModeEnabled) {
            loadDevTools().catch(() => {});
        } else if (devToolsModPromise) {
            devToolsModPromise.then(mod => mod.cleanupDevTools?.()).catch(() => {});
        }
        buildNav();
        if (announce) {
            showDevToast(devModeEnabled ? 'Dev Mode unlocked — Restart & Dev tools added to nav' : 'Dev Mode hidden');
        }
    }

    // Konami Code listener (ignored inside inputs, editors, and focused canvases)
    window.addEventListener('keydown', e => {
        const el = e.target;
        const tag = (el?.tagName || '').toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tag === 'select' || tag === 'canvas' || el?.isContentEditable) return;
        if (el?.closest && el.closest('#ol-stage-wrap, .editor-canvas, .canvas-viewport, [data-canvas]')) return;
        const key = String(e.key || '').toLowerCase();
        if (key === KONAMI_SEQ[konamiIdx]) {
            konamiIdx++;
            clearTimeout(konamiTimer);
            konamiTimer = setTimeout(() => { konamiIdx = 0; }, 3000);
            if (konamiIdx === KONAMI_SEQ.length) {
                konamiIdx = 0;
                clearTimeout(konamiTimer);
                setDevMode(!devModeEnabled, true);
            }
        } else {
            konamiIdx = key === KONAMI_SEQ[0] ? 1 : 0;
        }
    });
    let moduleState = { chatbot: true, clips: true, weather: true, music: true, hashtags: true, polls: true, versus: true, trivia: false, subathon: false, obsBorders: true, obsPatterns: true, obsLayout: false, multiplayerBingo: false, promoCreator: false, creditSuite: false, ontime: false };
    try {
        const cached = localStorage.getItem(MODULE_STORAGE_KEY);
        if (cached) {
            const parsed = JSON.parse(cached);
            if (parsed && typeof parsed === 'object') {
                moduleState = Object.assign(moduleState, parsed);
            }
        }
    } catch (e) {}

    function isModuleActive(mod) {
        if (!mod) return true;
        return moduleState[mod] !== false;
    }

    const nav = [
        { label: 'Dashboard', href: '/dashboard.html' },
        { label: 'Overlays', children: [
            { heading: 'Hub & Gallery' },
            { label: 'All Overlays', href: '/overlays.html' },
            { label: 'Custom Overlays', href: '/custom-overlays.html' },
            { label: 'Display Library', href: '/variable-displays.html' },
            { heading: 'Editors & Studios' },
            { label: 'Credits Editor', href: '/credits-editor.html' },
            { label: 'Theme Editor', href: '/theme-editor.html' },
            { label: 'Choice Randomizer Studio', href: '/randomizer-editor.html' },
            { label: 'Timers Studio', href: '/timers-editor.html', children: [
                { label: 'Timers Studio', href: '/timers-editor.html' },
                { label: 'Subathon Automation', href: '/timers-editor.html#subathon', module: 'subathon' }
            ]},
            { label: 'Goals Manager', href: '/goals-editor.html' },
            { label: 'Game Plan Manager', href: '/game-plan-editor.html' },
            { label: 'Music Settings', href: '/music-editor.html', module: 'music' },
            { heading: 'URL Wizards' },
            { label: 'Credits, Goals & Stats', href: '/overlay-url-wizard.html' },
            { label: 'Timers', href: '/timer-url-wizard.html' },
            { label: 'Music', href: '/music-url-wizard.html', module: 'music' },
            { label: 'Game Plan', href: '/game-plan-url-wizard.html' },
            { label: 'Milestones', href: '/milestone-url-wizard.html' }
        ]},
        { label: 'Tools', children: [
            { heading: 'Broadcast & Media' },
            { label: 'Alerts & SFX', href: '/alerts.html' },
            { label: 'Chat Bot', href: '/chatbot.html', module: 'chatbot' },
            { label: 'Clips', href: '/clips.html', module: 'clips' },
            { heading: 'Audience & Interactive' },
            { label: 'Trivia Studio', href: '/tools/trivia.html', module: 'trivia' },
            { label: 'Tier List Maker', href: '/tools/tier-list.html' },
            { label: 'Poll Manager', href: '/polls.html', module: 'polls' },
            { label: 'Versus', href: '/versus.html', module: 'versus', children: [
                { label: 'Versus', href: '/versus.html' },
                { label: 'Tournament Manager', href: '/tournament-admin.html' }
            ]},
            { label: 'Multiplayer Bingo (LAN)', href: '/tools/bingo.html', module: 'multiplayerBingo' },
            { heading: 'Data & Social' },
            { label: 'Placeholders & Variables', href: '/placeholders.html' },
            { label: 'Operator Mode', href: '/operator.html' },
            { label: 'Ontime & Schedule Sync', href: '/tools/ontime.html', module: 'ontime' },
            { label: 'Hashtag Tools', href: '/manage-hashtags.html', module: 'hashtags' },
            { heading: 'Production & Exports' },
            { label: 'Promo Creator', href: '/promo-creator.html', module: 'promoCreator' },
            { label: 'Credits Studio', href: '/tools/credit-suite.html', module: 'creditSuite' },
            { label: 'Presentation Studio', href: '/tools/presentation-studio.html', module: 'creditSuite' },
            { heading: 'OBS Studios' },
            { label: 'OBS Border Studio', href: '/tools/obs-borders.html', module: 'obsBorders' },
            { label: 'OBS Pattern Studio', href: '/tools/obs-patterns.html', module: 'obsPatterns' },
            { label: 'OBS Layout & Aspect Studio', href: '/tools/obs-layout.html', module: 'obsLayout' }
        ]},
        { label: 'Library', children: [
            { label: 'Asset Library', href: '/assets.html' },
            { label: 'Highlights', href: '/highlights.html' },
            { label: 'Sessions', href: '/sessions.html' },
            { label: 'Categories', href: '/categories.html' },
            { label: 'Analytics & Community', href: '/analytics.html' },
            { label: 'Hashtag Stats', href: '/hashtag-stats.html', module: 'hashtags' }
        ]},
        { label: 'System', children: [
            { label: 'Config', href: '/config-editor.html' },
            { label: 'Appearance', href: '/config-editor.html#appearance' },
            { label: 'Backup & Restore', href: '/backup.html' },
            { label: 'System Update', href: '/update.html' }
        ]},
        { label: 'API', href: '/api.html' },
        { label: 'Docs', href: '/docs.html' }
    ];

    const currentPath = window.location.pathname;

    const pageParentMap = {
        '/tournaments.html': '/versus.html', '/competitions.html': '/versus.html', '/tournament-admin.html': '/versus.html',
        '/tier-list.html': '/tools/tier-list.html',
        '/trivia.html': '/tools/trivia.html',
        '/tools/trivia.html': '/tools/trivia.html',
        '/custom-overlay-editor.html': '/custom-overlays.html',
        '/alert-queue.html': '/alerts.html',
        '/commands.html': '/chatbot.html',
        '/overlay-url-wizard.html': '/overlays.html',
        '/timer-url-wizard.html': '/timers-editor.html',
        '/music-url-wizard.html': '/music-editor.html',
        '/game-plan-url-wizard.html': '/game-plan-editor.html',
        '/milestone-url-wizard.html': '/analytics.html'
    };

    const explicitHashTargets = new Set();
    (function collectHashTargets(items) {
        for (const item of items) {
            if (item.href && item.href.includes('#')) {
                const [p, h] = item.href.split('#');
                explicitHashTargets.add(`${p.split('?')[0]}#${h}`);
            }
            if (Array.isArray(item.children)) collectHashTargets(item.children);
        }
    })(nav);

    function isActive(href) {
        if (!href) return false;
        const hashIdx = href.indexOf('#');
        const hrefHash = hashIdx >= 0 ? href.slice(hashIdx) : '';
        const cleanHref = href.split('?')[0].split('#')[0];
        const cleanCurrent = currentPath.split('?')[0].split('#')[0];
        const currentHash = window.location.hash || '';
        const rootCurrent = cleanCurrent.replace(/^\/(?:system|tools|editors|wizards|library|overlays)\//, '/');
        const pathMatches = cleanCurrent === cleanHref || rootCurrent === cleanHref;
        if (pathMatches) {
            if (hrefHash) return currentHash === hrefHash;
            if (currentHash && explicitHashTargets.has(`${cleanHref}${currentHash}`)) return false;
            return true;
        }
        if (pageParentMap[cleanCurrent] === cleanHref) return true;
        if (pageParentMap[rootCurrent] === cleanHref) return true;
        return false;
    }

    // Curated order of groups for Command Palette default view and search relevance
    const groupOrder = [
        'Navigation',
        'Editors & Studios',
        'Stream Tools',
        'Data & Social',
        'Production & Exports',
        'OBS Studios',
        'URL Wizards (OBS)',
        'System & Settings',
        'Overlays Hub',
        'Library & Analytics',
        'Reference'
    ];

    // Flatten all navigable items for Command Palette search
    function flattenItems() {
        const list = [];

        // 1. Navigation / Core
        list.push({ label: 'Dashboard', href: '/dashboard.html', group: 'Navigation', keywords: 'home status live stats' });

        // 2. Editors & Studios (interactive configuration & live controllers)
        list.push({ label: 'Credits Editor', href: '/credits-editor.html', group: 'Editors & Studios', keywords: 'end credits roll ending' });
        list.push({ label: 'Theme Editor', href: '/theme-editor.html', group: 'Editors & Studios', keywords: 'colors fonts style' });
        list.push({ label: 'Choice Randomizer Studio', href: '/randomizer-editor.html', group: 'Editors & Studios', keywords: 'wheel spin random picker' });
        list.push({ label: 'Timers Studio', href: '/timers-editor.html', group: 'Editors & Studios', keywords: 'countdown stopwatch clock' });
        list.push({ label: 'Subathon Automation', href: '/timers-editor.html#subathon', group: 'Editors & Studios', module: 'subathon', keywords: 'subathon marathon timer add time rules' });
        list.push({ label: 'Goals Manager', href: '/goals-editor.html', group: 'Editors & Studios', keywords: 'followers subs bits donations progress' });
        list.push({ label: 'Game Plan Manager', href: '/game-plan-editor.html', group: 'Editors & Studios', keywords: 'games schedule backlog lineup igdb' });
        list.push({ label: 'Music Settings', href: '/music-editor.html', group: 'Editors & Studios', module: 'music', keywords: 'now playing apple music spotify song' });

        // 3. Stream Tools & Automation
        list.push({ label: 'Alerts & SFX', href: '/alerts.html', group: 'Stream Tools', keywords: 'sound effects follow sub raid bits redeem' });
        list.push({ label: 'Chat Bot', href: '/chatbot.html', group: 'Stream Tools', module: 'chatbot', keywords: 'commands timed messages quotes' });
        list.push({ label: 'Clips', href: '/clips.html', group: 'Stream Tools', module: 'clips', keywords: 'clips twitch video vod highlights markers' });
        list.push({ label: 'Trivia Studio', href: '/tools/trivia.html', group: 'Stream Tools', module: 'trivia', keywords: 'trivia quiz audience voting question bank true false questions game' });
        list.push({ label: 'Tier List Maker', href: '/tools/tier-list.html', group: 'Stream Tools', keywords: 'tier list maker ranking rank chat voting tiers' });
        list.push({ label: 'Poll Manager', href: '/polls.html', group: 'Stream Tools', module: 'polls', keywords: 'vote voting survey' });
        list.push({ label: 'Versus', href: '/versus.html', group: 'Stream Tools', module: 'versus', keywords: 'versus studio matchup scoreboard fight card fightcard' });
        list.push({ label: 'Tournament Manager', href: '/tournament-admin.html', group: 'Stream Tools', module: 'versus', keywords: 'tournament bracket scorekeeper elimination round robin' });
        list.push({ label: 'Placeholders & Variables', href: '/placeholders.html', group: 'Stream Tools', keywords: 'variable sets tokens' });
        list.push({ label: 'Operator Mode', href: '/operator.html', group: 'Stream Tools', keywords: 'operator live deck control board runbook cues' });
        list.push({ label: 'Hashtag Tools', href: '/manage-hashtags.html', group: 'Stream Tools', module: 'hashtags', keywords: 'ban hashtags moderation' });
        list.push({ label: 'Chat Commands Cheat Sheet', href: '/commands.html', group: 'Stream Tools', module: 'chatbot' });
        list.push({ label: 'Variable Set Operator', href: '/tools/variable-set-operator.html', group: 'Stream Tools', keywords: 'variable sets table cards tracker flags dock' });
        list.push({ label: 'Announcements Dock', href: '/tools/announcements-dock.html', group: 'Stream Tools', keywords: 'announcement fire trigger dock' });
        list.push({ label: 'Alert Queue Monitor', href: '/alert-queue.html', group: 'Stream Tools' });

        // 4. Production & Exports
        list.push({ label: 'Promo Creator', href: '/promo-creator.html', group: 'Production & Exports', module: 'promoCreator', keywords: 'promo creator announcement graphic export png mp4 social' });
        list.push({ label: 'Graphics & Credits Studio', href: '/tools/credit-suite.html', group: 'Production & Exports', module: 'creditSuite', keywords: 'credit suite graphics presentation cinema film credits crawl timeline scroll mp4 webm prores alpha overlay' });
        list.push({ label: 'Presentation Studio', href: '/tools/presentation-studio.html', group: 'Production & Exports', module: 'creditSuite', keywords: 'presentation studio slides deck layers reveals display library cutouts live cues' });
        list.push({ label: 'Ontime & Schedule Sync', href: '/tools/ontime.html', group: 'Data & Social', module: 'ontime', keywords: 'ontime schedule marathon rundown relative twitch category sync lineup' });

        // 5. OBS Studios
        list.push({ label: 'OBS Border Studio', href: '/tools/obs-borders.html', group: 'OBS Studios', module: 'obsBorders', keywords: 'obs border studio shader filter metal lua outset bevel rounded corners' });
        list.push({ label: 'OBS Pattern Studio', href: '/tools/obs-patterns.html', group: 'OBS Studios', module: 'obsPatterns', keywords: 'obs pattern studio tile background procedural shader lua gpu kaleidoscope' });
        list.push({ label: 'OBS Layout & Aspect Studio', href: '/tools/obs-layout.html', group: 'OBS Studios', module: 'obsLayout', keywords: 'obs layout aspect ratio studio bounding box scene crop morph' });

        // 6. URL Wizards (OBS Parameterized Source Generators)
        list.push({ label: 'Credits, Goals & Stats Wizard', href: '/overlay-url-wizard.html', group: 'URL Wizards (OBS)' });
        list.push({ label: 'Timers Wizard', href: '/timer-url-wizard.html', group: 'URL Wizards (OBS)' });
        list.push({ label: 'Music Wizard', href: '/music-url-wizard.html', group: 'URL Wizards (OBS)', module: 'music' });
        list.push({ label: 'Game Plan Wizard', href: '/game-plan-url-wizard.html', group: 'URL Wizards (OBS)' });
        list.push({ label: 'Milestones Wizard', href: '/milestone-url-wizard.html', group: 'URL Wizards (OBS)' });

        // 7. System & Settings
        list.push({ label: 'System Config', href: '/config-editor.html', group: 'System & Settings', keywords: 'settings modules social stream obs' });
        list.push({ label: 'Appearance & Accent Color', href: '/config-editor.html#appearance', group: 'System & Settings' });
        list.push({ label: 'Twitch Connection & Auth', href: '/config-editor.html#connection', group: 'System & Settings', keywords: 'twitch connect oauth auth device code login broadcaster' });
        list.push({ label: 'Backup & Restore', href: '/backup.html', group: 'System & Settings', keywords: 'export import zip' });
        list.push({ label: 'System Update', href: '/update.html', group: 'System & Settings', keywords: 'upgrade version release' });

        // 6. Overlays Hub
        list.push({ label: 'All Overlays (Gallery)', href: '/overlays.html', group: 'Overlays Hub' });
        list.push({ label: 'Custom Overlays', href: '/custom-overlays.html', group: 'Overlays Hub' });
        list.push({ label: 'New Custom Overlay Builder', href: '/custom-overlay-editor.html?new=1', group: 'Overlays Hub' });
        list.push({ label: 'Display Library', href: '/variable-displays.html', group: 'Overlays Hub', keywords: 'inventory reusable display layouts overlay item catalog counter pips meter ticker bingo' });
        list.push({ label: 'Multiplayer Bingo (LAN)', href: '/tools/bingo.html', group: 'Stream Tools', module: 'multiplayerBingo', keywords: 'bingo multiplayer lockout lan player cards prompt packs' });
        list.push({ label: 'Asset Library', href: '/assets.html', group: 'Library & Analytics', keywords: 'overlay assets media library images videos audio fonts upload crop' });
        list.push({ label: 'Analytics & Community', href: '/analytics.html', group: 'Library & Analytics', keywords: 'stats charts viewers' });
        list.push({ label: 'Milestones & Streaks', href: '/analytics.html#milestones', group: 'Library & Analytics' });
        list.push({ label: 'Chatters & Notes (Community CRM)', href: '/analytics.html#crm', group: 'Library & Analytics' });
        list.push({ label: 'Subscribers & Growth', href: '/analytics.html#growth', group: 'Library & Analytics' });
        list.push({ label: 'Sessions', href: '/sessions.html?session=__current__', group: 'Library & Analytics', keywords: 'history chat log timeline archive' });
        list.push({ label: 'Highlights', href: '/highlights.html', group: 'Library & Analytics', keywords: 'pins stars' });
        list.push({ label: 'Categories', href: '/categories.html', group: 'Library & Analytics' });
        list.push({ label: 'Hashtag Stats', href: '/hashtag-stats.html', group: 'Library & Analytics', module: 'hashtags' });

        // 8. Documentation & API
        list.push({ label: 'Documentation', href: '/docs.html', group: 'Reference', keywords: 'help guide setup' });
        list.push({ label: 'API Reference', href: '/api.html', group: 'Reference', keywords: 'endpoints http companion' });

        return list;
    }

    // Command Palette Modal & Controller
    let paletteBackdrop = null;
    let paletteInput = null;
    let paletteResults = null;
    let activePaletteIndex = 0;
    const allSearchItems = flattenItems();

    function initCommandPalette() {
        if (document.getElementById('nav-palette-backdrop')) return;

        paletteBackdrop = document.createElement('div');
        paletteBackdrop.id = 'nav-palette-backdrop';
        paletteBackdrop.innerHTML = `
            <div class="nav-palette" role="dialog" aria-modal="true" aria-label="Quick Jump">
                <div class="nav-palette-input-wrap">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                    <input type="text" id="nav-palette-input" placeholder="Type a page, overlay, or tool…" autocomplete="off" spellcheck="false">
                </div>
                <div class="nav-palette-results" id="nav-palette-results"></div>
                <div class="nav-palette-footer">
                    <span><kbd>↑</kbd><kbd>↓</kbd> to navigate · <kbd>↵</kbd> to select</span>
                    <span><kbd>Esc</kbd> to close</span>
                </div>
            </div>
        `;
        document.body.appendChild(paletteBackdrop);

        paletteInput = document.getElementById('nav-palette-input');
        paletteResults = document.getElementById('nav-palette-results');

        paletteBackdrop.addEventListener('click', (e) => {
            if (e.target === paletteBackdrop) closeCommandPalette();
        });

        paletteInput.addEventListener('input', () => {
            activePaletteIndex = 0;
            renderPaletteResults(paletteInput.value.trim().toLowerCase());
        });

        paletteInput.addEventListener('keydown', (e) => {
            const items = paletteResults.querySelectorAll('.nav-palette-item');
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (items.length) {
                    activePaletteIndex = (activePaletteIndex + 1) % items.length;
                    highlightPaletteItem(items);
                }
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                if (items.length) {
                    activePaletteIndex = (activePaletteIndex - 1 + items.length) % items.length;
                    highlightPaletteItem(items);
                }
            } else if (e.key === 'Enter') {
                e.preventDefault();
                if (items[activePaletteIndex]) {
                    items[activePaletteIndex].click();
                }
            } else if (e.key === 'Escape') {
                e.preventDefault();
                closeCommandPalette();
            }
        });

        window.addEventListener('keydown', (e) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
                e.preventDefault();
                toggleCommandPalette();
            } else if (e.key === 'Escape' && paletteBackdrop?.classList.contains('open')) {
                e.preventDefault();
                closeCommandPalette();
            }
        });
    }

    function highlightPaletteItem(items) {
        items.forEach((item, idx) => {
            const isSel = idx === activePaletteIndex;
            item.classList.toggle('selected', isSel);
            if (isSel) item.scrollIntoView({ block: 'nearest' });
        });
    }

    function scoreItem(item, q) {
        const label = item.label.toLowerCase();
        const group = item.group.toLowerCase();
        const href = item.href.toLowerCase();
        const keywords = (item.keywords || '').toLowerCase();

        // Exact match
        if (label === q) return 100;
        // Word begins with query
        if (label.startsWith(q)) return 90;
        // Query as distinct word
        if (label.includes(' ' + q)) return 85;
        // Substring inside label
        if (label.includes(q)) return 70;
        // Keywords match
        if (keywords && (keywords === q || keywords.startsWith(q) || keywords.includes(' ' + q) || keywords.includes(q))) return 65;
        // Group match
        if (group.startsWith(q)) return 50;
        if (group.includes(q)) return 40;
        // Href match
        if (href.includes(q)) return 30;
        return 0;
    }

    function renderPaletteResults(query) {
        if (!paletteResults) return;

        const activeSearchItems = allSearchItems.filter(item => isModuleActive(item.module));

        let filtered = [];
        if (!query) {
            filtered = activeSearchItems;
        } else {
            const scored = [];
            for (const item of activeSearchItems) {
                const s = scoreItem(item, query);
                if (s > 0) {
                    scored.push({ item, score: s });
                }
            }

            // Group matched items by category
            const groupsMap = new Map();
            for (const { item, score } of scored) {
                if (!groupsMap.has(item.group)) {
                    groupsMap.set(item.group, { maxScore: score, items: [] });
                }
                const g = groupsMap.get(item.group);
                if (score > g.maxScore) g.maxScore = score;
                g.items.push({ item, score });
            }

            // Sort categories by highest match score, breaking ties with groupOrder
            const sortedGroups = [...groupsMap.entries()].sort((a, b) => {
                if (b[1].maxScore !== a[1].maxScore) return b[1].maxScore - a[1].maxScore;
                const ga = groupOrder.indexOf(a[0]);
                const gb = groupOrder.indexOf(b[0]);
                return (ga === -1 ? 99 : ga) - (gb === -1 ? 99 : gb);
            });

            // Within each category, sort items by score descending
            for (const [, g] of sortedGroups) {
                g.items.sort((a, b) => b.score - a.score);
                for (const it of g.items) {
                    filtered.push(it.item);
                }
            }
        }

        if (!filtered.length) {
            paletteResults.innerHTML = '<div class="nav-palette-empty">No matching pages found</div>';
            return;
        }

        let html = '';
        let lastGroup = null;
        let itemIndex = 0;

        for (const item of filtered) {
            if (item.group !== lastGroup) {
                html += `<div class="nav-palette-group">${item.group}</div>`;
                lastGroup = item.group;
            }
            const isSelected = itemIndex === activePaletteIndex;
            const ext = item.target === '_blank' ? `<span class="ext-icon" aria-hidden="true" style="margin-left:0.35rem;opacity:0.6;display:inline-flex;align-items:center;"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg></span>` : '';
            html += `<a class="nav-palette-item${isSelected ? ' selected' : ''}" href="${item.href}"${item.target ? ` target="${item.target}" rel="noopener"` : ''} data-idx="${itemIndex}">
                <span>${item.label}${ext}</span>
                <span class="palette-hint">${item.href}</span>
            </a>`;
            itemIndex++;
        }
        paletteResults.innerHTML = html;

        paletteResults.querySelectorAll('.nav-palette-item').forEach(el => {
            el.addEventListener('mouseenter', () => {
                activePaletteIndex = Number(el.dataset.idx);
                highlightPaletteItem(paletteResults.querySelectorAll('.nav-palette-item'));
            });
        });
    }

    function openCommandPalette() {
        initCommandPalette();
        paletteBackdrop.classList.add('open');
        paletteInput.value = '';
        activePaletteIndex = 0;
        renderPaletteResults('');
        setTimeout(() => paletteInput.focus(), 50);
    }

    function closeCommandPalette() {
        if (paletteBackdrop) paletteBackdrop.classList.remove('open');
    }

    function toggleCommandPalette() {
        if (paletteBackdrop?.classList.contains('open')) {
            closeCommandPalette();
        } else {
            openCommandPalette();
        }
    }

    window.openCommandPalette = openCommandPalette;
    window.toggleCommandPalette = toggleCommandPalette;

    let lastStatusData = null;

    function renderNavStatusPills() {
        if (!lastStatusData) return;
        const data = lastStatusData;
        const isLive = !!data.viewers?.live;
        const viewers = data.viewers?.current || 0;
        const hasTwitch = !!data.twitch?.hasToken;
        const ssnConnected = !!data.ssn?.connected;
        const ssnHasSession = !!data.ssn?.session;

        const healthParts = [
            isLive ? `Stream: LIVE (${viewers.toLocaleString()} viewers)` : 'Stream: Offline',
            hasTwitch ? 'Twitch: Connected' : 'Twitch: Not connected',
            ssnConnected ? `SocialStream: Connected (${(data.ssn?.messages || 0).toLocaleString()} msgs)` : (ssnHasSession ? 'SocialStream: Disconnected' : 'SocialStream: Not configured')
        ];
        const healthSummary = healthParts.join(' · ') + ' — Click for Dashboard';

        const livePill = document.getElementById('nav-live-indicator');
        if (livePill) {
            livePill.style.display = 'inline-flex';
            if (isLive) {
                livePill.className = 'nav-status-pill live';
                livePill.querySelector('.label').textContent = `LIVE · ${viewers.toLocaleString()}`;
            } else {
                livePill.className = 'nav-status-pill';
                livePill.querySelector('.label').textContent = 'Offline';
            }
            livePill.title = healthSummary;
        }

        const twitchPill = document.getElementById('nav-twitch-indicator');
        if (twitchPill) {
            if (hasTwitch) {
                twitchPill.style.display = 'none';
            } else {
                twitchPill.style.display = 'inline-flex';
                twitchPill.className = 'nav-status-pill warn';
                twitchPill.querySelector('.label').textContent = 'Twitch Offline';
                twitchPill.title = 'Twitch is not connected — Click to connect';
            }
        }

        const ssnPill = document.getElementById('nav-ssn-indicator');
        if (ssnPill) {
            if (ssnConnected) {
                ssnPill.style.display = 'none';
            } else {
                ssnPill.style.display = 'inline-flex';
                ssnPill.className = 'nav-status-pill warn';
                ssnPill.querySelector('.label').textContent = ssnHasSession ? 'SocialStream Offline' : 'SocialStream Setup';
                ssnPill.title = ssnHasSession ? 'SocialStream disconnected — Click to configure' : 'SocialStream not configured — Click to configure';
            }
        }
        scheduleNavOverflowLayout();
    }

    let navResizeObserver = null;
    let navLayoutRaf = 0;

    function closeAllNavMenus() {
        document.querySelectorAll('.nav .dropdown.open').forEach(d => {
            d.classList.remove('open');
            d.querySelector('.dropdown-toggle')?.setAttribute('aria-expanded', 'false');
        });
        document.querySelectorAll('.nav .dropdown-submenu.open').forEach(s => s.classList.remove('open'));
        const drawer = document.getElementById('nav-mobile-drawer');
        const mobileBtn = document.getElementById('nav-mobile-toggle');
        if (drawer) drawer.classList.remove('open');
        if (mobileBtn) mobileBtn.setAttribute('aria-expanded', 'false');
    }

    function clampDropdownMenu(dropdown) {
        const menu = dropdown?.querySelector(':scope > .dropdown-menu');
        if (!menu) return;
        menu.classList.remove('align-left');
        const rect = menu.getBoundingClientRect();
        if (rect.width === 0) return;
        if (rect.left < 8) {
            menu.classList.add('align-left');
        }
    }

    function clampSubmenu(submenu) {
        const menu = submenu?.querySelector(':scope > .dropdown-submenu-menu');
        if (!menu) return;
        submenu.classList.remove('flip-left');
        menu.classList.remove('flip-left');
        const rect = menu.getBoundingClientRect();
        if (rect.width === 0) return;
        if (rect.right > window.innerWidth - 8) {
            submenu.classList.add('flip-left');
            menu.classList.add('flip-left');
        }
    }

    function syncHashActive() {
        const container = document.getElementById('main-nav');
        if (!container) return;
        container.querySelectorAll('.dropdown-menu a[href], .nav-primary-items > a[href]').forEach(link => {
            const href = link.getAttribute('href');
            if (href && href !== '#') link.classList.toggle('active', isActive(href));
        });
        document.querySelectorAll('#nav-mobile-drawer a[href]').forEach(link => {
            const href = link.getAttribute('href');
            if (href && href !== '#') link.classList.toggle('active', isActive(href));
        });
    }

    function layoutNavOverflow() {
        const container = document.getElementById('main-nav');
        if (!container) return;
        const primaryWrap = container.querySelector('.nav-primary-items');
        const utilWrap = container.querySelector('.nav-utility-items');
        const moreDropdown = document.getElementById('nav-more-dropdown');
        const moreMenu = document.getElementById('nav-more-menu');
        if (!primaryWrap || !utilWrap || !moreDropdown || !moreMenu) return;

        // Close mobile drawer if resized back to desktop
        if (window.innerWidth > 768) {
            const drawer = document.getElementById('nav-mobile-drawer');
            const mobileBtn = document.getElementById('nav-mobile-toggle');
            if (drawer?.classList.contains('open')) {
                drawer.classList.remove('open');
                mobileBtn?.setAttribute('aria-expanded', 'false');
            }
        }

        const items = Array.from(primaryWrap.querySelectorAll(':scope > [data-nav-item="1"]'));
        // Reset overflow & pill compaction before measuring
        for (const el of items) el.removeAttribute('data-nav-overflowed');
        moreDropdown.hidden = true;
        moreMenu.innerHTML = '';
        container.classList.remove('is-compact-pills');

        if (window.innerWidth <= 768) return;

        const gap = 6;
        const availForPrimary = () => {
            const totalW = container.clientWidth;
            const utilW = utilWrap.offsetWidth;
            return Math.max(0, totalW - utilW - gap);
        };

        const measureItemsWidth = () => {
            let sum = 0;
            let visibleCount = 0;
            for (const el of items) {
                if (el.getAttribute('data-nav-overflowed') === '1') continue;
                sum += el.offsetWidth;
                visibleCount++;
            }
            if (visibleCount > 1) sum += (visibleCount - 1) * gap;
            return sum;
        };

        // First compact status pill labels if tight
        if (measureItemsWidth() > availForPrimary()) {
            container.classList.add('is-compact-pills');
        }

        if (measureItemsWidth() <= availForPrimary()) return;

        // Overflow rightmost primary items into "More" dropdown until remaining items + "More" fit
        moreDropdown.hidden = false;
        const moreWidth = moreDropdown.offsetWidth + gap;
        const overflowed = [];
        for (let i = items.length - 1; i >= 0; i--) {
            if (measureItemsWidth() + moreWidth <= availForPrimary()) break;
            items[i].setAttribute('data-nav-overflowed', '1');
            overflowed.unshift(items[i]);
        }

        if (!overflowed.length) {
            moreDropdown.hidden = true;
            return;
        }

        let anyOverflowActive = false;
        for (const el of overflowed) {
            if (el.tagName === 'A') {
                const clone = el.cloneNode(true);
                clone.removeAttribute('data-nav-overflowed');
                clone.removeAttribute('data-nav-item');
                if (clone.classList.contains('active')) anyOverflowActive = true;
                moreMenu.appendChild(clone);
            } else if (el.classList.contains('dropdown')) {
                const label = el.querySelector(':scope > .dropdown-toggle span')?.textContent || 'Menu';
                const heading = document.createElement('div');
                heading.className = 'menu-heading';
                heading.textContent = label;
                moreMenu.appendChild(heading);
                const origMenu = el.querySelector(':scope > .dropdown-menu');
                if (origMenu) {
                    for (const child of Array.from(origMenu.children)) {
                        if (child.classList.contains('menu-heading')) continue;
                        if (child.classList.contains('dropdown-submenu')) {
                            const subToggle = child.querySelector(':scope > .dropdown-submenu-toggle');
                            if (subToggle) {
                                const a = document.createElement('a');
                                a.href = subToggle.getAttribute('href') || '#';
                                a.innerHTML = `<span>${subToggle.querySelector('span')?.textContent || ''}</span>`;
                                if (subToggle.classList.contains('active')) {
                                    a.classList.add('active');
                                    anyOverflowActive = true;
                                }
                                moreMenu.appendChild(a);
                            }
                            child.querySelectorAll(':scope > .dropdown-submenu-menu > a').forEach(subLink => {
                                const subClone = subLink.cloneNode(true);
                                subClone.style.paddingLeft = '1.6rem';
                                if (subClone.classList.contains('active')) anyOverflowActive = true;
                                moreMenu.appendChild(subClone);
                            });
                        } else {
                            const childClone = child.cloneNode(true);
                            if (childClone.classList?.contains('active')) anyOverflowActive = true;
                            moreMenu.appendChild(childClone);
                        }
                    }
                }
            }
        }
        moreDropdown.querySelector(':scope > .dropdown-toggle')?.classList.toggle('active', anyOverflowActive);
    }

    function scheduleNavOverflowLayout() {
        if (navLayoutRaf) cancelAnimationFrame(navLayoutRaf);
        navLayoutRaf = requestAnimationFrame(() => {
            navLayoutRaf = 0;
            layoutNavOverflow();
        });
    }

    function buildMobileDrawer(itemsSpec) {
        let drawer = document.getElementById('nav-mobile-drawer');
        if (!drawer) {
            drawer = document.createElement('div');
            drawer.id = 'nav-mobile-drawer';
            drawer.setAttribute('role', 'navigation');
            drawer.setAttribute('aria-label', 'Mobile navigation');
            document.body.appendChild(drawer);
        }
        let html = '';
        for (const item of itemsSpec) {
            if (item.cleaned) {
                const anyActive = item.cleaned.some(c => !c.heading && (isActive(c.href) || (c.children && c.children.some(sc => isActive(sc.href)))));
                html += `<div class="nav-drawer-group${anyActive ? ' open' : ''}">`;
                html += `<button type="button" class="nav-drawer-group-btn" aria-expanded="${anyActive ? 'true' : 'false'}"><span>${item.label}</span><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="nav-chevron"><polyline points="6 9 12 15 18 9"/></svg></button>`;
                html += `<div class="nav-drawer-group-items">`;
                for (const child of item.cleaned) {
                    if (child.heading) {
                        html += `<div class="nav-drawer-heading">${child.heading}</div>`;
                        continue;
                    }
                    const active = isActive(child.href) ? ' active' : '';
                    const target = child.target ? ` target="${child.target}" rel="noopener"` : '';
                    html += `<a href="${child.href}"${target} class="nav-drawer-link${active}"><span>${child.label}</span></a>`;
                    if (child.children && child.children.length > 0) {
                        const subVisible = child.children.filter(sc => isModuleActive(sc.module));
                        if (subVisible.length > 1) {
                            html += `<div class="nav-drawer-sub">`;
                            for (const sub of subVisible) {
                                const subActive = isActive(sub.href) ? ' active' : '';
                                html += `<a href="${sub.href}" class="nav-drawer-link${subActive}"><span>${sub.label}</span></a>`;
                            }
                            html += `</div>`;
                        }
                    }
                }
                html += `</div></div>`;
            } else {
                const active = isActive(item.href) ? ' active' : '';
                html += `<a href="${item.href}" class="nav-drawer-link${active}"><span>${item.label}</span></a>`;
            }
        }
        drawer.innerHTML = html;
        drawer.querySelectorAll('.nav-drawer-group-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const group = btn.closest('.nav-drawer-group');
                const open = group.classList.toggle('open');
                btn.setAttribute('aria-expanded', String(open));
            });
        });
        drawer.querySelectorAll('a[href]').forEach(a => {
            a.addEventListener('click', () => closeAllNavMenus());
        });
    }

    function buildNav() {
        const container = document.getElementById('main-nav');
        if (!container) return;

        let primaryHtml = '';
        const drawerSpec = [];
        for (const item of nav) {
            if (item.children) {
                const visible = item.children.filter(c => c.heading || isModuleActive(c.module));
                const cleaned = [];
                for (let i = 0; i < visible.length; i++) {
                    const child = visible[i];
                    if (child.heading) {
                        let hasItem = false;
                        for (let j = i + 1; j < visible.length; j++) {
                            if (visible[j].heading) break;
                            hasItem = true;
                            break;
                        }
                        if (hasItem) cleaned.push(child);
                    } else {
                        cleaned.push(child);
                    }
                }
                if (!cleaned.some(c => !c.heading)) continue;
                drawerSpec.push({ label: item.label, cleaned });

                const anyActive = cleaned.some(c => !c.heading && (isActive(c.href) || (c.children && c.children.some(sc => isActive(sc.href)))));
                primaryHtml += `<div class="dropdown" data-nav-item="1">`;
                primaryHtml += `<a href="#" class="dropdown-toggle${anyActive ? ' active' : ''}" role="button" aria-haspopup="true" aria-expanded="false"><span>${item.label}</span><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="nav-chevron" style="margin-left:0.3rem;opacity:0.6;"><polyline points="6 9 12 15 18 9"/></svg></a>`;
                primaryHtml += `<div class="dropdown-menu">`;
                for (const child of cleaned) {
                    if (child.heading) { primaryHtml += `<div class="menu-heading">${child.heading}</div>`; continue; }
                    if (child.children && child.children.length > 0) {
                        const subVisible = child.children.filter(sc => isModuleActive(sc.module));
                        if (subVisible.length > 1) {
                            const subAnyActive = isActive(child.href) || subVisible.some(sc => isActive(sc.href));
                            primaryHtml += `<div class="dropdown-submenu">`;
                            primaryHtml += `<a href="${child.href}" class="dropdown-submenu-toggle${subAnyActive ? ' active' : ''}"><span>${child.label}</span><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="submenu-arrow" style="margin-left: 0.5rem; opacity: 0.6;"><polyline points="9 18 15 12 9 6"></polyline></svg></a>`;
                            primaryHtml += `<div class="dropdown-submenu-menu">`;
                            for (const sub of subVisible) {
                                const subActive = isActive(sub.href) ? ' class="active"' : '';
                                primaryHtml += `<a href="${sub.href}"${subActive}><span>${sub.label}</span></a>`;
                            }
                            primaryHtml += `</div></div>`;
                            continue;
                        }
                    }
                    const active = isActive(child.href) ? ' class="active"' : '';
                    const target = child.target ? ` target="${child.target}" rel="noopener"` : '';
                    const ext = child.target === '_blank' ? `<span class="ext-icon" aria-hidden="true" style="margin-left:0.35rem;opacity:0.6;display:inline-flex;align-items:center;"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg></span>` : '';
                    primaryHtml += `<a href="${child.href}"${target}${active}><span>${child.label}</span>${ext}</a>`;
                }
                primaryHtml += `</div></div>`;
            } else {
                if (!isModuleActive(item.module)) continue;
                drawerSpec.push({ label: item.label, href: item.href });
                const active = isActive(item.href) ? ' class="active"' : '';
                primaryHtml += `<a href="${item.href}" data-nav-item="1"${active}>${item.label}</a>`;
            }
        }

        // Overflow "More" dropdown for narrow desktop widths
        primaryHtml += `<div class="dropdown" id="nav-more-dropdown" hidden><a href="#" class="dropdown-toggle" role="button" aria-haspopup="true" aria-expanded="false"><span>More</span><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="nav-chevron" style="margin-left:0.3rem;opacity:0.6;"><polyline points="6 9 12 15 18 9"/></svg></a><div class="dropdown-menu" id="nav-more-menu"></div></div>`;

        let utilHtml = '';
        // Live stream & integration status indicators
        utilHtml += `<a href="/dashboard.html" id="nav-live-indicator" class="nav-status-pill" title="Stream status" style="display:none;"><span class="dot"></span><span class="label"></span></a>`;
        utilHtml += `<a href="/config-editor.html#connection" id="nav-twitch-indicator" class="nav-status-pill twitch" title="Twitch connection status" style="display:none;"><span class="dot"></span><span class="label">Twitch</span></a>`;
        utilHtml += `<a href="/config-editor.html#connection" id="nav-ssn-indicator" class="nav-status-pill" title="SocialStream connection status" style="display:none;"><span class="dot"></span><span class="label">SocialStream</span></a>`;

        // Konami Dev Mode controls
        container.classList.toggle('has-dev', devModeEnabled);
        if (devModeEnabled) {
            let crtOn = false;
            try { crtOn = localStorage.getItem('streampulse:dev_crt') === '1'; } catch {}
            utilHtml += `<span class="nav-dev-group"><button type="button" id="nav-dev-restart-quick" class="nav-dev-btn${devRestarting ? ' is-spinning' : ''}" title="Restart StreamPulse Server" aria-label="Restart StreamPulse Server"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"></polyline><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path></svg></button><div class="dropdown" id="nav-dev-dropdown"><a href="#" class="dropdown-toggle nav-dev-btn" role="button" aria-haspopup="true" aria-expanded="false" title="Developer Tools" aria-label="Developer Tools"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"></polyline><polyline points="8 6 2 12 8 18"></polyline></svg></a><div class="dropdown-menu"><div class="menu-heading">Live Diagnostics</div><a href="#" id="nav-dev-hud-item"><span>Server Health &amp; FPS HUD</span></a><a href="#" id="nav-dev-ws-item"><span>WebSocket Event Inspector</span></a><a href="#" id="nav-dev-status-item"><span>Status &amp; Variables Peek</span></a><a href="#" id="nav-dev-events-item"><span>Event Simulator (Test Bench)</span></a><div class="menu-heading">Server &amp; Overlays</div><a href="#" id="nav-dev-reload-overlays-item"><span>Reload All OBS Overlays</span></a><a href="#" id="nav-dev-copy-diag-item"><span>Copy Diagnostics Bundle</span></a><a href="#" id="nav-dev-clear-cache-item"><span>Clear UI Prefs &amp; Reload</span></a><a href="#" id="nav-dev-restart-item"><span>Restart Server</span></a><a href="#" id="nav-dev-reload-item"><span>Reload Page</span></a><div class="menu-heading">Broadcast Lab</div><a href="/overlays/bars-tone.html" id="nav-dev-smpte-item" target="_blank" rel="noopener"><span>Bars &amp; Tone Overlay</span><span class="ext-icon" aria-hidden="true"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg></span></a><a href="#" id="nav-dev-crt-item"><span>CRT Retro Filter</span><span id="nav-dev-crt-state" style="font-size:0.7rem;opacity:0.75;">${crtOn ? 'ON' : 'OFF'}</span></a><div class="menu-heading">Session</div><a href="#" id="nav-dev-hide-item" style="color:var(--danger, #f87171);"><span>Hide Dev Mode</span></a></div></div></span>`;
        }

        // Command palette button
        utilHtml += `<button type="button" id="nav-cmd-k" class="nav-cmd-btn" title="Quick Jump (Ctrl/⌘+K)" aria-label="Search pages"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-1px"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg> <kbd>⌘K</kbd></button>`;

        // Theme toggle
        utilHtml += `<a href="#" id="nav-theme-toggle" title="Switch light / dark" aria-label="Switch light or dark theme" style="padding:0.4rem 0.55rem;"></a>`;

        // Mobile hamburger toggle
        utilHtml += `<button type="button" id="nav-mobile-toggle" class="nav-mobile-toggle" aria-label="Toggle navigation menu" aria-expanded="false"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg></button>`;

        container.innerHTML = `<div class="nav-primary-items">${primaryHtml}</div><div class="nav-utility-items">${utilHtml}</div>`;
        buildMobileDrawer(drawerSpec);

        // Command palette & dev controls
        document.getElementById('nav-cmd-k')?.addEventListener('click', openCommandPalette);
        const bindDevAction = (id, fn) => {
            document.getElementById(id)?.addEventListener('click', e => {
                e.preventDefault();
                closeAllNavMenus();
                loadDevTools().then(fn).catch(err => showDevToast(`Dev tool failed: ${err.message}`, 3000));
            });
        };
        document.getElementById('nav-dev-restart-quick')?.addEventListener('click', () => triggerServerRestart());
        document.getElementById('nav-dev-restart-item')?.addEventListener('click', e => { e.preventDefault(); closeAllNavMenus(); triggerServerRestart(); });
        document.getElementById('nav-dev-reload-item')?.addEventListener('click', e => { e.preventDefault(); window.location.reload(); });
        bindDevAction('nav-dev-hud-item', m => m.toggleHud());
        bindDevAction('nav-dev-ws-item', m => m.toggleWsInspector());
        bindDevAction('nav-dev-status-item', m => m.openStatusPeek());
        bindDevAction('nav-dev-events-item', m => m.openEventBlaster());
        bindDevAction('nav-dev-reload-overlays-item', m => m.reloadOverlays(''));
        bindDevAction('nav-dev-copy-diag-item', m => m.copyDiagnosticsBundle());
        bindDevAction('nav-dev-clear-cache-item', m => m.openClearCacheModal());
        bindDevAction('nav-dev-crt-item', m => {
            const on = m.toggleCrt();
            const badge = document.getElementById('nav-dev-crt-state');
            if (badge) badge.textContent = on ? 'ON' : 'OFF';
        });
        document.getElementById('nav-dev-hide-item')?.addEventListener('click', e => { e.preventDefault(); closeAllNavMenus(); setDevMode(false, true); });

        // Mobile drawer toggle
        document.getElementById('nav-mobile-toggle')?.addEventListener('click', event => {
            event.stopPropagation();
            const drawer = document.getElementById('nav-mobile-drawer');
            const header = container.closest('.header');
            if (!drawer) return;
            if (header) {
                const topPx = Math.max(44, Math.round(header.getBoundingClientRect().bottom));
                drawer.style.top = `${topPx}px`;
                drawer.style.maxHeight = `calc(100vh - ${topPx}px)`;
            }
            const nextOpen = !drawer.classList.contains('open');
            closeAllNavMenus();
            if (nextOpen) {
                drawer.classList.add('open');
                event.currentTarget.setAttribute('aria-expanded', 'true');
            }
        });

        // Dropdown click, hover clamp & tap toggle support
        container.querySelectorAll('.dropdown').forEach(dropdown => {
            dropdown.addEventListener('mouseenter', () => clampDropdownMenu(dropdown));
        });
        container.querySelectorAll('.dropdown-toggle').forEach(btn => {
            btn.addEventListener('click', event => {
                event.preventDefault();
                event.stopPropagation();
                const dropdown = btn.closest('.dropdown');
                const wasOpen = dropdown.classList.contains('open');
                closeAllNavMenus();
                if (!wasOpen) {
                    dropdown.classList.add('open');
                    btn.setAttribute('aria-expanded', 'true');
                    clampDropdownMenu(dropdown);
                }
            });
        });

        // Submenu hover clamp & tap toggle support
        container.querySelectorAll('.dropdown-submenu').forEach(submenu => {
            submenu.addEventListener('mouseenter', () => clampSubmenu(submenu));
        });
        container.querySelectorAll('.dropdown-submenu-toggle').forEach(btn => {
            btn.addEventListener('click', event => {
                const submenu = btn.closest('.dropdown-submenu');
                const isTouch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
                if (isTouch || event.target.closest('.submenu-arrow')) {
                    event.preventDefault();
                    event.stopPropagation();
                    const wasOpen = submenu.classList.contains('open');
                    container.querySelectorAll('.dropdown-submenu.open').forEach(s => s.classList.remove('open'));
                    if (!wasOpen) {
                        submenu.classList.add('open');
                        clampSubmenu(submenu);
                    }
                }
            });
        });

        // Theme toggle logic
        const toggle = document.getElementById('nav-theme-toggle');
        const ap = window.StreamPulseAppearance;
        const MOON_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="display:inline-block;vertical-align:-2px;"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
        const SUN_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="display:inline-block;vertical-align:-2px;"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>';
        if (toggle && ap) {
            const paint = () => { toggle.innerHTML = document.documentElement.dataset.theme === 'light' ? MOON_SVG : SUN_SVG; };
            toggle.addEventListener('click', event => { event.preventDefault(); ap.save({ mode: document.documentElement.dataset.theme === 'light' ? 'dark' : 'light' }); paint(); });
            paint();
        }

        renderNavStatusPills();

        // Observe header/nav width changes once (disconnects cleanly on pagehide)
        if (typeof ResizeObserver === 'function') {
            if (navResizeObserver) navResizeObserver.disconnect();
            navResizeObserver = new ResizeObserver(() => scheduleNavOverflowLayout());
            navResizeObserver.observe(container);
            const header = container.closest('.header');
            if (header) navResizeObserver.observe(header);
        }
        scheduleNavOverflowLayout();
    }

    // Registered once: hashchange active sync, outside click, Escape key, window resize
    window.addEventListener('hashchange', syncHashActive);
    window.addEventListener('resize', scheduleNavOverflowLayout);
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape') closeAllNavMenus();
    });
    document.addEventListener('click', event => {
        if (!event.target.closest('.nav .dropdown') && !event.target.closest('#nav-mobile-drawer') && !event.target.closest('#nav-mobile-toggle')) {
            closeAllNavMenus();
        }
    });

    // Theme appearance sync (registered once)
    window.addEventListener('streampulse:appearance', () => {
        const toggle = document.getElementById('nav-theme-toggle');
        const MOON_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="display:inline-block;vertical-align:-2px;"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
        const SUN_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="display:inline-block;vertical-align:-2px;"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>';
        if (toggle) toggle.innerHTML = document.documentElement.dataset.theme === 'light' ? MOON_SVG : SUN_SVG;
    });

    // Live stream & integration status indicators polling
    let statusRequest = null;
    let statusGeneration = 0;
    let statusInterval = null;
    let navReady = false;
    let pageActive = true;

    function invalidateNavStatus() {
        statusGeneration++;
        if (!statusRequest) return;
        clearTimeout(statusRequest.timeout);
        statusRequest.controller.abort();
        statusRequest = null;
    }

    async function updateNavStatus() {
        if (!navReady || !pageActive || document.hidden || statusRequest) return;
        const request = { controller: new AbortController(), generation: statusGeneration, timeout: null };
        statusRequest = request;
        request.timeout = setTimeout(() => {
            if (statusRequest === request) invalidateNavStatus();
        }, 8000);
        try {
            const response = await fetch('/api/status', { cache: 'no-store', signal: request.controller.signal });
            if (!response.ok) throw new Error('Status fetch failed');
            const data = await response.json();
            // Abort may race a completed response or its JSON parsing.
            if (request.generation !== statusGeneration || request.controller.signal.aborted || !pageActive || document.hidden) return;
            lastStatusData = data;
            renderNavStatusPills();

            if (data.modules && typeof data.modules === 'object') {
                let changed = false;
                for (const [k, v] of Object.entries(data.modules)) {
                    if (moduleState[k] !== v) {
                        moduleState[k] = v;
                        changed = true;
                    }
                }
                if (changed) {
                    try { localStorage.setItem(MODULE_STORAGE_KEY, JSON.stringify(moduleState)); } catch (e) {}
                    buildNav();
                    if (paletteBackdrop?.classList.contains('open')) {
                        renderPaletteResults(paletteInput ? paletteInput.value.trim().toLowerCase() : '');
                    }
                }
            }
        } catch { /* keep the last known status until the next poll */ }
        finally {
            clearTimeout(request.timeout);
            if (statusRequest === request) statusRequest = null;
        }
    }

    function stopNavStatus() {
        clearInterval(statusInterval);
        statusInterval = null;
        invalidateNavStatus();
    }

    function startNavStatus() {
        if (!navReady || !pageActive || document.hidden || statusInterval !== null) return;
        statusInterval = setInterval(updateNavStatus, 15000);
        updateNavStatus();
    }

    // Instant update when Config Editor saves without page reload
    window.addEventListener('streampulse:config-saved', event => {
        invalidateNavStatus();
        if (event.detail && typeof event.detail === 'object') {
            let changed = false;
            if (event.detail.chatbot_enabled !== undefined && moduleState.chatbot !== (event.detail.chatbot_enabled !== false)) {
                moduleState.chatbot = event.detail.chatbot_enabled !== false;
                changed = true;
            }
            if (event.detail.hashtags_enabled !== undefined && moduleState.hashtags !== (event.detail.hashtags_enabled !== false)) {
                moduleState.hashtags = event.detail.hashtags_enabled !== false;
                changed = true;
            }
            if (event.detail.clip_candidates?.enabled !== undefined && moduleState.clips !== (event.detail.clip_candidates.enabled !== false)) {
                moduleState.clips = event.detail.clip_candidates.enabled !== false;
                changed = true;
            }
            if (event.detail.weather?.enabled !== undefined && moduleState.weather !== (event.detail.weather.enabled === true)) {
                moduleState.weather = event.detail.weather.enabled === true;
                changed = true;
            }
            if (event.detail.music?.enabled !== undefined && moduleState.music !== (event.detail.music.enabled === true)) {
                moduleState.music = event.detail.music.enabled === true;
                changed = true;
            }
            if (event.detail.polls_enabled !== undefined && moduleState.polls !== (event.detail.polls_enabled !== false)) {
                moduleState.polls = event.detail.polls_enabled !== false;
                changed = true;
            }
            if (event.detail.versus_enabled !== undefined && moduleState.versus !== (event.detail.versus_enabled !== false)) {
                moduleState.versus = event.detail.versus_enabled !== false;
                changed = true;
            }
            if (event.detail.trivia_enabled !== undefined && moduleState.trivia !== (event.detail.trivia_enabled === true)) {
                moduleState.trivia = event.detail.trivia_enabled === true;
                changed = true;
            }
            if (event.detail.subathon_enabled !== undefined && moduleState.subathon !== (event.detail.subathon_enabled === true)) {
                moduleState.subathon = event.detail.subathon_enabled === true;
                changed = true;
            }
            if (event.detail.obs_borders_enabled !== undefined && moduleState.obsBorders !== (event.detail.obs_borders_enabled !== false)) {
                moduleState.obsBorders = event.detail.obs_borders_enabled !== false;
                changed = true;
            }
            if (event.detail.obs_patterns_enabled !== undefined && moduleState.obsPatterns !== (event.detail.obs_patterns_enabled !== false)) {
                moduleState.obsPatterns = event.detail.obs_patterns_enabled !== false;
                changed = true;
            }
            if (event.detail.obs_layout_enabled !== undefined && moduleState.obsLayout !== (event.detail.obs_layout_enabled === true)) {
                moduleState.obsLayout = event.detail.obs_layout_enabled === true;
                changed = true;
            }
            if (event.detail.multiplayer_bingo_enabled !== undefined && moduleState.multiplayerBingo !== (event.detail.multiplayer_bingo_enabled === true)) {
                moduleState.multiplayerBingo = event.detail.multiplayer_bingo_enabled === true;
                changed = true;
            }
            if (event.detail.promo_creator_enabled !== undefined && moduleState.promoCreator !== (event.detail.promo_creator_enabled === true)) {
                moduleState.promoCreator = event.detail.promo_creator_enabled === true;
                changed = true;
            }
            if (event.detail.credit_suite_enabled !== undefined && moduleState.creditSuite !== (event.detail.credit_suite_enabled === true)) {
                moduleState.creditSuite = event.detail.credit_suite_enabled === true;
                changed = true;
            }
            if (event.detail.ontime_enabled !== undefined && moduleState.ontime !== (event.detail.ontime_enabled === true)) {
                moduleState.ontime = event.detail.ontime_enabled === true;
                changed = true;
            }
            if (changed) {
                try { localStorage.setItem(MODULE_STORAGE_KEY, JSON.stringify(moduleState)); } catch (err) {}
                buildNav();
                if (paletteBackdrop?.classList.contains('open')) {
                    renderPaletteResults(paletteInput ? paletteInput.value.trim().toLowerCase() : '');
                }
            }
        }
        updateNavStatus();
    });

    // Multi-tab synchronization
    window.addEventListener('storage', event => {
        if (event.key === DEV_MODE_STORAGE_KEY) {
            devModeEnabled = event.newValue === '1';
            buildNav();
            return;
        }
        if (event.key === MODULE_STORAGE_KEY && event.newValue) {
            try {
                const parsed = JSON.parse(event.newValue);
                if (parsed && typeof parsed === 'object') {
                    invalidateNavStatus();
                    moduleState = Object.assign(moduleState, parsed);
                    buildNav();
                    if (paletteBackdrop?.classList.contains('open')) {
                        renderPaletteResults(paletteInput ? paletteInput.value.trim().toLowerCase() : '');
                    }
                }
            } catch (err) {}
        }
    });

    document.addEventListener('visibilitychange', () => {
        if (document.hidden) stopNavStatus();
        else startNavStatus();
    });
    window.addEventListener('pagehide', () => {
        pageActive = false;
        stopNavStatus();
        if (navResizeObserver) {
            navResizeObserver.disconnect();
            navResizeObserver = null;
        }
        if (navLayoutRaf) {
            cancelAnimationFrame(navLayoutRaf);
            navLayoutRaf = 0;
        }
    });
    window.addEventListener('pageshow', () => {
        pageActive = true;
        startNavStatus();
    });

    function initializeNav() {
        if (!window.StreamPulseAdminAuth && !document.querySelector('script[src="/js/admin-auth.js"]')) {
            const s = document.createElement('script');
            s.src = '/js/admin-auth.js';
            document.head.appendChild(s);
        }
        buildNav();
        initCommandPalette();
        document.getElementById('nav-palette-trigger')?.addEventListener('click', () => {
            if (typeof openCommandPalette === 'function') openCommandPalette();
        });
        navReady = true;
        startNavStatus();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initializeNav, { once: true });
    } else {
        initializeNav();
    }
})();
