(function () {
    const body = document.body;
    const kind = body.dataset.kind === 'stopwatch' ? 'stopwatch' : 'countdown';
    const params = overlayParams();
    const namedTimerId = (params.get('timer') || '').trim().toLowerCase();
    const LAYOUTS = ['standard', 'compact', 'stacked', 'ring', 'flip', 'banner'];
    const layoutParam = params.get('layout') || params.get('display');
    const mode = LAYOUTS.includes(layoutParam) ? layoutParam : 'standard';
    const altMode = !['standard', 'compact'].includes(mode);
    const overlay = document.getElementById('overlay-root');
    const timerBox = document.getElementById('timer-box');
    const progressWrap = document.getElementById('progress-wrap');
    const progressBar = document.getElementById('progress-bar');
    const titleEl = document.getElementById('timer-title');
    const messageEl = document.getElementById('complete-message');
    const placeholder = document.getElementById('placeholder');
    const compactNode = document.getElementById('compact-timer');
    const standardNode = document.getElementById('standard-timer');
    const segmentsWrap = document.getElementById('segments-standard');
    const units = ['days', 'hours', 'minutes', 'seconds'];
    const valueEls = Object.fromEntries(units.map(unit => [unit, document.getElementById(unit)]));
    const compactEls = Object.fromEntries(units.map(unit => [unit, document.getElementById(`compact-${unit}`)]));
    const segmentEls = Object.fromEntries(units.map(unit => [unit, document.getElementById(`${unit}-segment`)]));
    const compactSegEls = Object.fromEntries(units.map(unit => [unit, document.getElementById(`compact-${unit}-segment`)]));
    const fullUnits = params.get('units') === 'full';
    const showTitle = params.get('showtitle') !== 'false';
    const showMilliseconds = params.get('milliseconds') === 'true';
    const DIGIT_ANIMS = ['none', 'slide-down', 'slide-up', 'flip', 'pop', 'fade'];
    const rawDigitAnim = (params.get('digitanim') || 'none').trim().toLowerCase();
    const digitAnim = DIGIT_ANIMS.includes(rawDigitAnim) ? rawDigitAnim : 'none';
    const digitAnimMs = Math.max(100, Math.min(900, Number(params.get('digitanimms')) || 340));
    const COLON_STYLES = ['solid', 'blink', 'pulse'];
    const rawColon = (params.get('colon') || 'solid').trim().toLowerCase();
    const colonStyle = COLON_STYLES.includes(rawColon) ? rawColon : 'solid';
    if (colonStyle === 'blink') body.classList.add('tm-colon-blink');
    else if (colonStyle === 'pulse') body.classList.add('tm-colon-pulse');
    let timerState = null;
    let timerSettings = { sound_enabled: false, sound_volume: 0.35 };
    let prevCompletionState = false;
    let animationStarted = false;
    let tickRaf = 0;
    let tickTimer = 0;
    const UNIT_LABELS = { days: 'day', hours: 'hour', minutes: 'minute', seconds: 'second' };
    let altSignature = '';
    let flipPrev = {};

    applyTheme();
    // URL parameters win over the saved theme, so reapply them once the theme has loaded.
    loadSharedTheme().then(applyTheme);
    standardNode.style.display = mode === 'standard' ? 'flex' : 'none';
    compactNode.style.display = mode === 'compact' ? 'flex' : 'none';
    const altNode = document.createElement('div');
    altNode.id = 'alt-timer';
    altNode.className = `timer-box alt alt-${mode}`;
    altNode.style.display = altMode ? 'flex' : 'none';
    timerBox.appendChild(altNode);
    body.classList.add(`layout-${mode}`);
    applyGradient();
    placeholder.classList.toggle('visible', !namedTimerId && kind === 'stopwatch');

    if (namedTimerId) {
        loadNamedTimer().then(() => {
            startAnimation();
            connectWebSocket();
        }).catch(showPlaceholder);
    } else if (kind === 'countdown') {
        timerState = buildStandaloneCountdown();
        startAnimation();
    } else {
        showPlaceholder('Add ?timer=your-stopwatch-id to the URL');
    }

    function cancelScheduledTick() {
        if (tickRaf) { cancelAnimationFrame(tickRaf); tickRaf = 0; }
        if (tickTimer) { clearTimeout(tickTimer); tickTimer = 0; }
    }

    function isTimerActivelyTicking() {
        if (document.hidden || !timerState || timerState.visible === false) return false;
        if (!namedTimerId && timerState.direction !== 'up'
            && Date.now() - timerState.startedAt >= timerState.startingRemainingMs) return false;
        return timerState.state === 'running';
    }

    function scheduleNextTick() {
        cancelScheduledTick();
        if (!isTimerActivelyTicking()) return;
        if (showMilliseconds) {
            tickRaf = requestAnimationFrame(tick);
        } else {
            tickTimer = setTimeout(tick, 200);
        }
    }

    function startAnimation() {
        animationStarted = true;
        tick();
    }

    function tick() {
        cancelScheduledTick();
        render();
        scheduleNextTick();
    }

    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            cancelScheduledTick();
        } else if (animationStarted) {
            tick();
        }
    });
    window.addEventListener('pagehide', cancelScheduledTick);

    function showPlaceholder(text) {
        overlay.classList.remove('hidden');
        placeholder.classList.add('visible');
        placeholder.textContent = text || 'Timer not found';
        titleEl.classList.remove('visible');
        messageEl.classList.remove('visible');
        if (progressWrap) progressWrap.classList.remove('visible');
        timerBox.style.display = 'none';
    }

    async function loadNamedTimer() {
        const res = await fetch('/api/timers');
        const data = await res.json();
        timerSettings = data.settings || timerSettings;
        timerState = data.timers?.[namedTimerId] || null;
        if (!timerState) throw new Error('Timer not found');
        await maybeAutoStartNamedTimer();
    }

    async function maybeAutoStartNamedTimer() {
        if (params.get('autostart') !== 'true' || !timerState) return;
        if (timerState.state === 'running') return;

        const action = timerState.state === 'paused'
            ? 'resume'
            : 'start';

        try {
            const res = await fetch(`/api/timers/${encodeURIComponent(namedTimerId)}/control`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || `Failed to ${action} timer on load`);
            timerState = data.timer || timerState;
        } catch (err) {
            console.error('[Timers] Auto-start on load failed:', err);
        }
    }

    function connectWebSocket() {
        const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(`${protocol}//${location.host}`);
        ws.onmessage = (event) => {
            let msg;
            try { msg = JSON.parse(event.data); } catch { return; }
            if (msg.type === 'timers-snapshot') {
                timerSettings = msg.data?.settings || timerSettings;
                const next = msg.data?.timers?.[namedTimerId];
                if (next) timerState = next;
                if (animationStarted) tick();
            } else if (msg.type === 'timer-settings') {
                timerSettings = msg.data || timerSettings;
            } else if (msg.type === 'timer-update') {
                const next = msg.data?.timer;
                if (next?.id === namedTimerId) {
                    timerState = next;
                    if (animationStarted) tick();
                }
            } else if (msg.type === 'timer-delete' && msg.data?.id === namedTimerId) {
                timerState = null;
                cancelScheduledTick();
                showPlaceholder(`Timer "${namedTimerId}" was deleted`);
                return;
            }
        };
        ws.onclose = () => setTimeout(connectWebSocket, 5000);
    }

    function buildStandaloneCountdown() {
        const direction = params.get('direction') === 'up' ? 'up' : 'down';
        const showOnEnd = ['message', 'zero', 'none'].includes(params.get('showonend')) ? params.get('showonend') : 'message';
        const endMessage = params.get('endmessage') || "Time's Up!";
        const timezone = params.get('timezone') || '';
        const targetAt = params.get('date') ? buildTargetDate(params.get('date'), timezone) : null;
        const durationMs = parseDurationMs({
            days: params.get('days'),
            hours: params.get('hours'),
            minutes: params.get('minutes'),
            seconds: params.get('seconds')
        });
        const now = Date.now();
        return {
            id: '',
            label: params.get('title') || '',
            kind: 'countdown',
            state: 'running',
            visible: true,
            startedAt: now,
            mode: targetAt ? 'date' : 'duration',
            targetAt,
            timezone,
            durationMs,
            startingRemainingMs: targetAt ? Math.max(0, targetAt - now) : durationMs,
            progress: params.get('progress') === 'true',
            showOnEnd,
            endMessage,
            direction
        };
    }

    function parseDurationMs(parts) {
        const days = Math.max(0, Number(parts.days) || 0);
        const hours = Math.max(0, Number(parts.hours) || 0);
        const minutes = Math.max(0, Number(parts.minutes) || 0);
        const seconds = Math.max(0, Number(parts.seconds) || 0);
        return Math.round((((days * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000);
    }

    function buildTargetDate(dateString, timezone) {
        if (!dateString) return null;
        if (!timezone) return Date.parse(dateString);
        try {
            const date = new Date(dateString);
            const formatter = new Intl.DateTimeFormat('en-US', {
                timeZone: timezone,
                year: 'numeric',
                month: 'numeric',
                day: 'numeric',
                hour: 'numeric',
                minute: 'numeric',
                second: 'numeric',
                hour12: false
            });
            const parts = formatter.formatToParts(date);
            let year, month, day, hour, minute, second;
            for (const part of parts) {
                if (part.type === 'year') year = Number(part.value);
                if (part.type === 'month') month = Number(part.value) - 1;
                if (part.type === 'day') day = Number(part.value);
                if (part.type === 'hour') hour = Number(part.value);
                if (part.type === 'minute') minute = Number(part.value);
                if (part.type === 'second') second = Number(part.value);
            }
            return Date.UTC(year, month, day, hour, minute, second);
        } catch {
            return Date.parse(dateString);
        }
    }

    function normalizeTimerColor(raw) {
        const val = String(raw || '').trim();
        if (!val) return '';
        if (/^[0-9a-f]{3,8}$/i.test(val)) return `#${val}`;
        return val;
    }

    function applyTheme() {
        body.classList.toggle('theme-light', params.get('theme') === 'light');
        if (params.has('bgcolor')) {
            const bgCol = normalizeTimerColor(params.get('bgcolor'));
            if (bgCol) {
                document.documentElement.style.setProperty('--background-color', bgCol);
                document.documentElement.style.background = bgCol;
                body.style.background = 'transparent';
            }
        }
        if (params.has('font')) {
            const font = params.get('font');
            if (font) {
                document.documentElement.style.setProperty('--font-family', font);
                if (window.OverlayShared) { OverlayShared.loadGoogleFont(font); OverlayShared.loadAssetFonts(); }
            }
        }
        if (params.has('titlefont')) {
            const tf = params.get('titlefont');
            if (tf) {
                document.documentElement.style.setProperty('--title-font-family', tf);
                if (window.OverlayShared) { OverlayShared.loadGoogleFont(tf); OverlayShared.loadAssetFonts(); }
            }
        }
        const weight = value => ['400', '500', '600', '700', '900'].includes(String(value).trim()) ? String(value).trim() : '';
        if (weight(params.get('timerweight'))) document.documentElement.style.setProperty('--timer-weight', weight(params.get('timerweight')));
        if (weight(params.get('titleweight'))) document.documentElement.style.setProperty('--title-weight', weight(params.get('titleweight')));
        if (params.has('timercolor')) document.documentElement.style.setProperty('--timer-background', normalizeTimerColor(params.get('timercolor')));
        if (params.has('textcolor')) document.documentElement.style.setProperty('--text-color', normalizeTimerColor(params.get('textcolor')));
        if (params.has('labelcolor')) document.documentElement.style.setProperty('--label-color', normalizeTimerColor(params.get('labelcolor')));
        if (params.has('progresscolor')) document.documentElement.style.setProperty('--progress-color', normalizeTimerColor(params.get('progresscolor')));
        if (params.has('titlecolor')) document.documentElement.style.setProperty('--title-color', normalizeTimerColor(params.get('titlecolor')));
        if (params.has('scale') || params.has('fontscale')) {
            const raw = Number(params.get('scale') || params.get('fontscale')) || 1;
            const scale = Math.min(3, Math.max(0.5, raw));
            document.documentElement.style.setProperty('--font-scale', scale);
        }
        if (params.has('titlescale')) {
            const scale = Math.min(3, Math.max(0.3, Number(params.get('titlescale')) || 1));
            document.documentElement.style.setProperty('--title-scale', scale);
        }

    }

    async function loadSharedTheme() {
        try {
            const res = await fetch('/api/config');
            if (!res.ok) return;
            const theme = (await res.json()).theme || {};
            const root = document.documentElement.style;
            if (theme.font_family) root.setProperty('--font-family', theme.font_family.includes(' ') ? `"${theme.font_family}", ui-monospace, monospace` : `${theme.font_family}, ui-monospace, monospace`);
            if (theme.text_color) {
                root.setProperty('--text-color', theme.text_color);
                root.setProperty('--title-color', theme.text_color);
            }
            if (theme.accent_color) root.setProperty('--progress-color', theme.accent_color);
            if (theme.font_scale) root.setProperty('--font-scale', theme.font_scale);
            if (theme.font_weight) {
                root.setProperty('--timer-weight', theme.font_weight);
                root.setProperty('--title-weight', theme.font_weight);
            }
        } catch (error) { console.warn('[Timers] Shared theme load failed:', error.message); }
    }

    function formatParts(ms, forceAllUnits) {
        const safeMs = Math.max(0, Number(ms) || 0);
        let total = Math.floor(safeMs / 1000);
        const days = Math.floor(total / 86400);
        total %= 86400;
        const hours = Math.floor(total / 3600);
        total %= 3600;
        const minutes = Math.floor(total / 60);
        const seconds = total % 60;
        const hundredths = Math.floor((safeMs % 1000) / 10);
        const values = { days, hours, minutes, seconds };
        const visible = forceAllUnits ? ['days', 'hours', 'minutes', 'seconds'] : [];
        if (!forceAllUnits) {
            if (days > 0) visible.push('days', 'hours', 'minutes', 'seconds');
            else if (hours > 0) visible.push('hours', 'minutes', 'seconds');
            else visible.push('minutes', 'seconds');
        }
        return { values, visible, hundredths: String(hundredths).padStart(2, '0') };
    }

    // render() runs every animation frame; only touch the DOM when a value actually changed or Safari churns memory.
    function setText(el, text) {
        const value = String(text);
        if (el.textContent !== value) el.textContent = value;
    }

    function setHtml(el, html) {
        if (el._html !== html) { el._html = html; el.innerHTML = html; }
    }

    function renderAnimatedDigits(el, text) {
        const nextChars = String(text ?? '');
        if (digitAnim === 'none' && !(colonStyle !== 'solid' && nextChars.includes(':'))) {
            el._prevDigits = undefined;
            setText(el, nextChars);
            return;
        }
        const oldChars = el._prevDigits ?? '';
        if (oldChars === nextChars && el.children.length === nextChars.length) return;
        const dur = `${digitAnimMs}ms`;
        const animateDigits = digitAnim !== 'none';
        const inAnim = !animateDigits ? ''
            : digitAnim === 'slide-down' ? `tm-slide-down-in ${dur} cubic-bezier(0.22,1,0.36,1) both`
            : digitAnim === 'slide-up' ? `tm-slide-up-in ${dur} cubic-bezier(0.22,1,0.36,1) both`
            : digitAnim === 'flip' ? `tm-flip-in ${dur} cubic-bezier(0.22,1,0.36,1) both`
            : digitAnim === 'pop' ? `tm-pop-in ${dur} cubic-bezier(0.22,1,0.36,1) both`
            : `tm-fade-in ${dur} ease both`;
        const outAnim = !animateDigits ? ''
            : digitAnim === 'slide-down' ? `tm-slide-down-out ${dur} cubic-bezier(0.22,1,0.36,1) both`
            : digitAnim === 'slide-up' ? `tm-slide-up-out ${dur} cubic-bezier(0.22,1,0.36,1) both`
            : digitAnim === 'flip' ? `tm-flip-out ${dur} cubic-bezier(0.22,1,0.36,1) both`
            : digitAnim === 'pop' ? ''
            : `tm-fade-out ${dur} ease both`;

        const rebuild = oldChars.length !== nextChars.length || el.children.length !== nextChars.length;
        if (rebuild) {
            const animateRebuild = Boolean(oldChars) && animateDigits;
            el.innerHTML = '';
            for (let i = 0; i < nextChars.length; i++) {
                const ch = nextChars[i];
                const isDigit = ch >= '0' && ch <= '9';
                const isColon = ch === ':';
                const slot = document.createElement('span');
                slot.className = `tm-digit-slot${isDigit ? '' : ' is-static'}${isColon ? ' is-colon' : ''}`;
                slot.innerHTML = `<span class="tm-digit-cur"${animateRebuild && isDigit ? ` style="animation:${inAnim};"` : ''}>${ch}</span>`;
                el.appendChild(slot);
            }
            el._prevDigits = nextChars;
            return;
        }

        const slots = el.children;
        for (let i = 0; i < nextChars.length; i++) {
            const ch = nextChars[i];
            const prevCh = oldChars[i];
            if (ch === prevCh) continue;
            const slot = slots[i];
            if (!slot) continue;
            const isDigit = ch >= '0' && ch <= '9';
            if (!isDigit || !animateDigits) {
                slot.innerHTML = `<span class="tm-digit-cur">${ch}</span>`;
                continue;
            }
            slot.innerHTML = (outAnim ? `<span class="tm-digit-prev" style="animation:${outAnim};">${prevCh}</span>` : '')
                + `<span class="tm-digit-cur" style="animation:${inAnim};">${ch}</span>`;
        }
        el._prevDigits = nextChars;
    }

    function renderValue(el, value, fraction = '') {
        const main = String(value).padStart(2, '0');
        if (fraction) {
            if (digitAnim === 'none') {
                setHtml(el, `<span class="value-main">${main}</span><span class="value-fraction">${fraction}</span>`);
                return;
            }
            let mainEl = el.querySelector(':scope > .value-main');
            let fracEl = el.querySelector(':scope > .value-fraction');
            if (!mainEl || !fracEl) {
                el.innerHTML = '<span class="value-main"></span><span class="value-fraction"></span>';
                mainEl = el.querySelector(':scope > .value-main');
                fracEl = el.querySelector(':scope > .value-fraction');
            }
            renderAnimatedDigits(mainEl, main);
            setText(fracEl, fraction);
            return;
        }
        el._html = undefined;
        renderAnimatedDigits(el, main);
    }

    function render() {
        if (!timerState) return;
        const now = Date.now();
        const live = getLiveState(timerState, now);
        const title = params.get('title') || live.displayTitle || live.label || '';
        setText(titleEl, title);
        const hasVisibleContent = !!live.showMainDisplay || !!live.showMessage;
        const overlayVisible = live.visible !== false && hasVisibleContent;
        titleEl.classList.toggle('visible', overlayVisible && showTitle && !!title);
        overlay.classList.toggle('hidden', !overlayVisible);
        if (placeholder.classList.contains('visible')) placeholder.classList.remove('visible');
        timerBox.style.display = live.showMainDisplay ? '' : 'none';

        const progressEnabled = kind === 'countdown'
            && (params.get('progress') ? params.get('progress') === 'true' : !!live.progress);
        if (progressWrap) progressWrap.classList.toggle('visible', progressEnabled && live.showMainDisplay);
        if (progressEnabled && progressBar) { const width = `${Math.max(0, Math.min(100, Math.round((live.percentComplete || 0) * 1000) / 10))}%`; if (progressBar.style.width !== width) progressBar.style.width = width; }

        messageEl.classList.toggle('visible', overlayVisible && !!live.showMessage);
        setText(messageEl, live.completeMessage || '');

        if (live.showMainDisplay) {
            body.classList.toggle('timer-paused', live.state !== 'running');
            const parts = formatParts(live.displayMs, fullUnits);
            if (altMode) renderAlt(parts, live);
            else { renderStandard(parts); renderCompact(parts); }
        }

        maybePlayCompletionTone(live);
    }

    function getLiveState(state, now) {
        if (state.kind === 'countdown') {
            let remainingMs = state.remainingMs || 0;
            if (state.state === 'running' && state.startedAt) {
                remainingMs = Math.max(0, (state.startingRemainingMs || remainingMs) - (now - state.startedAt));
            } else if (!namedTimerId && state.mode === 'date' && state.targetAt) {
                remainingMs = Math.max(0, state.targetAt - now);
            } else if (!namedTimerId && state.state === 'running' && state.mode === 'duration') {
                remainingMs = Math.max(0, (state.startingRemainingMs || 0) - (now - state.startedAt));
            }

            let displayMs = remainingMs;
            let stateLabel = state.state;
            if (!namedTimerId && state.direction === 'up' && remainingMs === 0) {
                displayMs = Math.max(0, now - (state.startedAt + (state.startingRemainingMs || 0)));
                stateLabel = 'elapsed';
            }
            const totalMs = Math.max(0, state.totalMs || state.startingRemainingMs || state.durationMs || displayMs);
            const completed = state.state === 'completed' || (!namedTimerId && state.direction !== 'up' && remainingMs === 0);
            const showOnEnd = state.showOnEnd || 'message';
            return {
                ...state,
                state: stateLabel,
                remainingMs,
                displayMs,
                percentComplete: totalMs > 0 ? Math.min(1, Math.max(0, (totalMs - Math.min(totalMs, remainingMs)) / totalMs)) : 0,
                showMessage: completed && showOnEnd === 'message',
                completeMessage: completed ? (state.endMessage || "Time's Up!") : '',
                showMainDisplay: !(completed && showOnEnd === 'none') && !(completed && showOnEnd === 'message'),
                visible: state.visible !== false
            };
        }

        let elapsedMs = state.elapsedMs || state.initialMs || 0;
        if (state.state === 'running' && state.startedAt) {
            elapsedMs = Math.max(0, (state.accumulatedMs || 0) + (now - state.startedAt));
        }
        return {
            ...state,
            elapsedMs,
            displayMs: elapsedMs,
            percentComplete: 0,
            showMessage: false,
            completeMessage: '',
            showMainDisplay: true,
            visible: state.visible !== false
        };
    }

    // Animated gradient: ?gradient=ff0080,7928ca,2afadf&gradientspeed=8&gradientangle=135
    function applyGradient() {
        const colors = (params.get('gradient') || '').split(',').map(c => c.trim().replace(/^#/, '')).filter(c => /^[0-9a-f]{3,8}$/i.test(c));
        if (colors.length < 2) return;
        const speed = Math.min(120, Math.max(1, Number(params.get('gradientspeed')) || 8));
        const angle = Number(params.get('gradientangle'));
        const root = document.documentElement.style;
        root.setProperty('--timer-gradient', `linear-gradient(${Number.isFinite(angle) ? angle : 135}deg, ${colors.map(c => `#${c}`).join(', ')})`);
        root.setProperty('--gradient-speed', `${speed}s`);
        body.classList.add('animated-gradient');
    }

    function altFraction(live) {
        if (kind === 'countdown') {
            const left = Math.max(0, Math.min(1, 1 - (live.percentComplete || 0)));
            return params.get('ringfill') === 'fill' ? 1 - left : left;
        }
        return ((live.elapsedMs || 0) % 60000) / 60000;
    }

    function renderAlt(parts, live) {
        const visible = parts.visible;
        const pad2 = n => String(n).padStart(2, '0');
        const signature = `${mode}:${visible.join(',')}`;
        const rebuild = signature !== altSignature;
        altSignature = signature;
        const frac = showMilliseconds ? parts.hundredths : '';

        if (mode === 'stacked') {
            if (rebuild) altNode.innerHTML = visible.map(u => `<div class="stack-row" data-unit="${u}"><span class="stack-num"></span><span class="stack-label"></span></div>`).join('');
            for (const unit of visible) {
                const row = altNode.querySelector(`[data-unit="${unit}"]`);
                const n = parts.values[unit];
                const numEl = row.querySelector('.stack-num');
                if (unit === 'seconds' && frac) {
                    if (digitAnim === 'none') setText(numEl, `${pad2(n)}.${frac}`);
                    else {
                        let mainEl = numEl.querySelector(':scope > .value-main');
                        let fracEl = numEl.querySelector(':scope > .value-fraction');
                        if (!mainEl || !fracEl) {
                            numEl.innerHTML = '<span class="value-main"></span><span class="value-fraction"></span>';
                            mainEl = numEl.querySelector(':scope > .value-main');
                            fracEl = numEl.querySelector(':scope > .value-fraction');
                        }
                        renderAnimatedDigits(mainEl, pad2(n));
                        setText(fracEl, `.${frac}`);
                    }
                } else {
                    renderAnimatedDigits(numEl, unit === 'days' ? n : pad2(n));
                }
                setText(row.querySelector('.stack-label'), UNIT_LABELS[unit] + (n === 1 && !(unit === 'seconds' && frac) ? '' : 's'));
            }
        } else if (mode === 'ring') {
            if (rebuild) {
                altNode.innerHTML = `<svg class="ring-svg" viewBox="0 0 100 100"><circle class="ring-track" cx="50" cy="50" r="44"/><circle class="ring-fill" cx="50" cy="50" r="44" pathLength="100"/></svg><div class="ring-center"><div class="ring-time"></div><div class="ring-caption"></div></div>`;
                altNode._ringChars = '';
                altNode._ringOffset = '';
            }
            const text = visible.map((u, i) => (i === 0 && u === 'days' ? parts.values[u] : pad2(parts.values[u]))).join(':');
            const ringTimeEl = altNode.querySelector('.ring-time');
            if (frac) {
                if (digitAnim === 'none') setText(ringTimeEl, `${text}.${frac}`);
                else {
                    let mainEl = ringTimeEl.querySelector(':scope > .value-main');
                    let fracEl = ringTimeEl.querySelector(':scope > .value-fraction');
                    if (!mainEl || !fracEl) {
                        ringTimeEl.innerHTML = '<span class="value-main"></span><span class="value-fraction"></span>';
                        mainEl = ringTimeEl.querySelector(':scope > .value-main');
                        fracEl = ringTimeEl.querySelector(':scope > .value-fraction');
                    }
                    renderAnimatedDigits(mainEl, text);
                    setText(fracEl, `.${frac}`);
                }
            } else {
                renderAnimatedDigits(ringTimeEl, text);
            }
            const nextChars = String((frac ? text.length + 3 : text.length));
            if (altNode._ringChars !== nextChars) {
                altNode._ringChars = nextChars;
                altNode.style.setProperty('--ring-chars', nextChars);
            }
            setText(altNode.querySelector('.ring-caption'), visible.map(u => u[0]).join(' : ').toUpperCase());
            const fill = altNode.querySelector('.ring-fill');
            if (fill.style.strokeDasharray !== '100 100') fill.style.strokeDasharray = '100 100';
            const nextOffset = String(100 - altFraction(live) * 100);
            if (altNode._ringOffset !== nextOffset) {
                altNode._ringOffset = nextOffset;
                fill.style.strokeDashoffset = nextOffset;
            }
        } else if (mode === 'flip') {
            if (rebuild) {
                flipPrev = {};
                altNode.innerHTML = visible.map(u => `<div class="flip-unit" data-unit="${u}"><div class="flip-digits"></div><div class="flip-label">${u}</div></div>`).join('');
            }
            for (const unit of visible) {
                const wrap = altNode.querySelector(`[data-unit="${unit}"] .flip-digits`);
                const text = unit === 'days' ? String(parts.values[unit]).padStart(2, '0') : pad2(parts.values[unit]);
                const digits = unit === 'seconds' && frac ? text + frac : text;
                if (wrap.children.length !== digits.length) wrap.innerHTML = [...digits].map(() => '<span class="flip-card"><span class="flip-face"></span></span>').join('');
                [...digits].forEach((ch, i) => {
                    const card = wrap.children[i];
                    const face = card.firstChild;
                    if (face.textContent !== ch) {
                        const had = face.textContent !== '';
                        face.textContent = ch;
                        if (had) { card.classList.remove('flipping'); void card.offsetWidth; card.classList.add('flipping'); }
                    }
                });
            }
        } else if (mode === 'banner') {
            const text = visible.map((u, i) => `${i === 0 && u === 'days' ? parts.values[u] : pad2(parts.values[u])}${u[0]}`).join(' ');
            if (rebuild) altNode.innerHTML = '<span class="banner-time"></span>';
            const bannerEl = altNode.firstChild;
            if (frac) {
                if (digitAnim === 'none') setText(bannerEl, `${text}.${frac}`);
                else {
                    let mainEl = bannerEl.querySelector(':scope > .value-main');
                    let fracEl = bannerEl.querySelector(':scope > .value-fraction');
                    if (!mainEl || !fracEl) {
                        bannerEl.innerHTML = '<span class="value-main"></span><span class="value-fraction"></span>';
                        mainEl = bannerEl.querySelector(':scope > .value-main');
                        fracEl = bannerEl.querySelector(':scope > .value-fraction');
                    }
                    renderAnimatedDigits(mainEl, text);
                    setText(fracEl, `.${frac}`);
                }
            } else {
                renderAnimatedDigits(bannerEl, text);
            }
        }
    }

    function renderStandard(parts) {
        const visible = new Set(parts.visible);
        for (const unit of units) {
            const el = segmentEls[unit];
            const value = valueEls[unit];
            const show = visible.has(unit);
            el.style.display = show ? 'flex' : 'none';
            renderValue(value, parts.values[unit], showMilliseconds && unit === 'seconds' ? parts.hundredths : '');
        }
    }

    function renderCompact(parts) {
        const visible = parts.visible;
        for (const unit of units) {
            const show = visible.includes(unit);
            compactSegEls[unit].style.display = show ? 'inline-flex' : 'none';
            renderValue(compactEls[unit], parts.values[unit], showMilliseconds && unit === 'seconds' ? parts.hundredths : '');
        }
        const visibleNodes = units.filter(unit => visible.includes(unit));
        visibleNodes.forEach((unit, index) => {
            compactSegEls[unit].querySelector('.delimiter').style.display = index < visibleNodes.length - 1 ? 'inline-block' : 'none';
        });
    }

    function maybePlayCompletionTone(live) {
        if (kind !== 'countdown' || !namedTimerId) return;
        if (params.get('sound') === 'false') return;
        const enabled = timerSettings.sound_enabled;
        const isComplete = live.state === 'completed' || live.remainingMs === 0;
        if (!enabled) {
            prevCompletionState = isComplete;
            return;
        }
        if (!isComplete || prevCompletionState) {
            prevCompletionState = isComplete;
            return;
        }
        prevCompletionState = true;
        playCompletionSound(timerState?.soundUrl || timerSettings.sound_url, timerSettings.sound_volume || 0.35);
    }

    function playCompletionSound(url, volume) {
        if (!url) return playTone(volume);
        const audio = new Audio(url);
        audio.volume = Math.max(0, Math.min(1, Number(volume) || 0.35));
        audio.play().catch(() => playTone(volume));
    }

    function playTone(volume) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = 880;
        gain.gain.value = Math.max(0, Math.min(1, Number(volume) || 0.35)) * 0.08;
        osc.connect(gain);
        gain.connect(ctx.destination);
        const now = ctx.currentTime;
        osc.start(now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.7);
        osc.stop(now + 0.7);
        osc.onended = () => ctx.close().catch(() => {});
    }
})();
