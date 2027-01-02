const PREFS_KEY = 'streampulse_presentation_notes_prefs';

const params = new URLSearchParams(window.location.search);
const projectFilter = params.get('project') || '';

const els = {
    app: document.getElementById('pn-app'),
    connBadge: document.getElementById('pn-conn-badge'),
    connLabel: document.getElementById('pn-conn-label'),
    slidePos: document.getElementById('pn-slide-pos'),
    actionsBadge: document.getElementById('pn-actions-badge'),
    slideTimer: document.getElementById('pn-slide-timer'),
    deckTimer: document.getElementById('pn-deck-timer'),
    flipH: document.getElementById('pn-flip-h'),
    flipV: document.getElementById('pn-flip-v'),
    sizeDown: document.getElementById('pn-size-down'),
    sizeUp: document.getElementById('pn-size-up'),
    sizeVal: document.getElementById('pn-size-val'),
    lh: document.getElementById('pn-lh'),
    width: document.getElementById('pn-width'),
    autoScrollBtn: document.getElementById('pn-autoscroll-btn'),
    scrollSpeed: document.getElementById('pn-scroll-speed'),
    minimalBtn: document.getElementById('pn-minimal-btn'),
    exitMinimal: document.getElementById('pn-exit-minimal'),
    stage: document.getElementById('pn-stage'),
    projectName: document.getElementById('pn-project-name'),
    stepPill: document.getElementById('pn-step-pill'),
    slideTitle: document.getElementById('pn-slide-title'),
    stepNotesCard: document.getElementById('pn-step-notes-card'),
    stepNotesBody: document.getElementById('pn-step-notes-body'),
    slideNotesBody: document.getElementById('pn-slide-notes-body'),
    nextTitle: document.getElementById('pn-next-title'),
    nextPreview: document.getElementById('pn-next-preview'),
    upcomingActions: document.getElementById('pn-upcoming-actions')
};

function loadPrefs() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') || {}; } catch {}
    const mirrorParam = (params.get('mirror') || '').toLowerCase();
    const mirrorH = params.has('mirror') ? mirrorParam.includes('h') : Boolean(saved.mirrorH);
    const mirrorV = params.has('mirror') ? mirrorParam.includes('v') : Boolean(saved.mirrorV);
    const fontSize = Math.max(18, Math.min(120, Number(params.get('size') ?? saved.fontSize) || 44));
    const lineHeight = Math.max(1.15, Math.min(2.1, Number(params.get('lh') ?? saved.lineHeight) || 1.45));
    const maxWidth = Math.max(520, Math.min(1500, Number(params.get('width') ?? saved.maxWidth) || 960));
    const scrollSpeed = Math.max(10, Math.min(160, Number(params.get('speed') ?? saved.scrollSpeed) || 36));
    const minimal = params.has('minimal') ? params.get('minimal') === '1' : Boolean(saved.minimal);
    return { mirrorH, mirrorV, fontSize, lineHeight, maxWidth, scrollSpeed, minimal };
}

const prefs = loadPrefs();
let autoScroll = false;
let scrollRaf = 0;
let lastScrollFrame = 0;
let timerInterval = 0;
let ws = null;
let wsRetry = 0;
let lastCueKey = '';
let currentSnapshot = null;

function savePrefs() {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch {}
}

function applyPrefs() {
    document.documentElement.style.setProperty('--pn-font-size', `${prefs.fontSize}px`);
    document.documentElement.style.setProperty('--pn-line-height', String(prefs.lineHeight));
    document.documentElement.style.setProperty('--pn-max-width', `${prefs.maxWidth}px`);
    els.app.classList.toggle('pn-mirror-h', prefs.mirrorH);
    els.app.classList.toggle('pn-mirror-v', prefs.mirrorV);
    els.app.classList.toggle('pn-minimal', prefs.minimal);
    els.flipH.classList.toggle('active', prefs.mirrorH);
    els.flipV.classList.toggle('active', prefs.mirrorV);
    els.minimalBtn.classList.toggle('active', prefs.minimal);
    els.exitMinimal.hidden = !prefs.minimal;
    els.sizeVal.textContent = `${prefs.fontSize}px`;
    els.lh.value = String(prefs.lineHeight);
    els.width.value = String(prefs.maxWidth);
    els.scrollSpeed.value = String(prefs.scrollSpeed);
    savePrefs();
}

function formatClock(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const mins = Math.floor(s / 60);
    const rem = s % 60;
    const hrs = Math.floor(mins / 60);
    if (hrs > 0) return `${hrs}:${String(mins % 60).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function updateTimers() {
    if (!currentSnapshot || !currentSnapshot.cueId) {
        els.slideTimer.textContent = '00:00';
        els.deckTimer.textContent = '00:00';
        return;
    }
    const extra = currentSnapshot.playing
        ? Math.max(0, (Date.now() - (currentSnapshot.serverTimeMs || Date.now())) / 1000) * (currentSnapshot.speedRate || 1)
        : 0;
    els.slideTimer.textContent = formatClock((currentSnapshot.cueElapsedSec || 0) + extra);
    els.deckTimer.textContent = formatClock((currentSnapshot.programTimeSec || 0) + extra);
}

function setConnState(state, label) {
    els.connBadge.className = `pn-pill ${state === 'ok' ? 'pn-pill-ok' : state === 'danger' ? 'pn-pill-danger' : 'pn-pill-warn'}`;
    els.connLabel.textContent = label;
}

function renderSnapshot(snap) {
    if (!snap || snap.mode !== 'presentation') return;
    if (projectFilter && snap.projectId && snap.projectId !== projectFilter) return;
    currentSnapshot = snap;

    const armed = snap.actionsArmed !== false;
    els.actionsBadge.className = `pn-pill ${armed ? 'pn-pill-ok' : 'pn-pill-warn'}`;
    els.actionsBadge.textContent = armed ? 'Actions Armed' : 'Actions Disarmed';

    if (!snap.cueId) {
        els.slidePos.textContent = 'Standby (Cleared)';
        els.projectName.textContent = snap.projectName || 'Presentation Studio';
        els.stepPill.hidden = true;
        els.slideTitle.textContent = 'Standby — No Live Slide';
        els.stepNotesCard.hidden = true;
        els.slideNotesBody.className = 'pn-notes-body pn-notes-empty';
        els.slideNotesBody.textContent = 'Take a slide in Presentation Studio Live Mode (or via Bitfocus Companion) to display speaker notes here.';
        els.nextTitle.textContent = 'No slide queued';
        els.nextPreview.textContent = '';
        els.upcomingActions.replaceChildren();
        updateTimers();
        return;
    }

    const slideNum = (snap.cueIndex >= 0 ? snap.cueIndex + 1 : 1);
    const totalSlides = Math.max(slideNum, snap.cueCount || 0);
    const stepText = snap.buildCount > 0
        ? ` · ${snap.activeStepName || (snap.activeStepIndex ? `Step ${snap.activeStepIndex}` : 'Base')} (${snap.activeStepIndex || 0}/${snap.buildCount})`
        : '';
    els.slidePos.textContent = `Slide ${slideNum} / ${totalSlides}${stepText}`;
    els.projectName.textContent = snap.projectName || 'Presentation';
    els.slideTitle.textContent = snap.cueName || snap.cueId;

    if (snap.buildCount > 0) {
        els.stepPill.hidden = false;
        els.stepPill.textContent = snap.activeStepName || (snap.activeStepIndex ? `Step ${snap.activeStepIndex}` : 'Base');
    } else {
        els.stepPill.hidden = true;
    }

    const stepNotes = String(snap.stepNotes || '').trim();
    if (stepNotes) {
        els.stepNotesCard.hidden = false;
        els.stepNotesBody.textContent = stepNotes;
    } else {
        els.stepNotesCard.hidden = true;
        els.stepNotesBody.textContent = '';
    }

    const slideNotes = String(snap.cueNotes || '').trim();
    if (slideNotes) {
        els.slideNotesBody.className = 'pn-notes-body pn-main-notes';
        els.slideNotesBody.textContent = slideNotes;
    } else if (!stepNotes) {
        els.slideNotesBody.className = 'pn-notes-body pn-notes-empty';
        els.slideNotesBody.textContent = 'No speaker notes written for this slide.';
    } else {
        els.slideNotesBody.className = 'pn-notes-body pn-main-notes';
        els.slideNotesBody.textContent = '';
    }

    const cueKey = `${snap.projectId}:${snap.cueId}:${snap.activeStepIndex || 0}`;
    if (cueKey !== lastCueKey) {
        lastCueKey = cueKey;
        els.stage.scrollTop = 0;
    }

    if (snap.nextStepIndex !== null && snap.nextStepIndex !== undefined) {
        els.nextTitle.textContent = `Next Step: ${snap.nextStepName || `Step ${snap.nextStepIndex}`}`;
        els.nextPreview.textContent = snap.nextStepNotes ? snap.nextStepNotes.split(/\r?\n/)[0].slice(0, 120) : '';
    } else if (snap.nextCueId) {
        els.nextTitle.textContent = `Next Slide: ${snap.nextCueName || snap.nextCueId}`;
        els.nextPreview.textContent = snap.nextCueNotes ? snap.nextCueNotes.split(/\r?\n/)[0].slice(0, 120) : '';
    } else {
        els.nextTitle.textContent = 'Final slide';
        els.nextPreview.textContent = '';
    }

    const upcoming = Array.isArray(snap.upcomingActions) ? snap.upcomingActions : [];
    els.upcomingActions.replaceChildren(...upcoming.map(act => {
        const chip = document.createElement('span');
        chip.className = `pn-action-chip${armed ? '' : ' disarmed'}`;
        chip.textContent = act.label || act.type;
        chip.title = armed
            ? `${act.scope}: fires on next press${act.delayMs ? ` (+${act.delayMs}ms)` : ''}`
            : 'Disarmed — will not fire';
        return chip;
    }));

    updateTimers();
}

function pumpAutoScroll(ts) {
    scrollRaf = 0;
    if (!autoScroll || document.hidden) return;
    if (lastScrollFrame) {
        const dt = Math.min(0.1, (ts - lastScrollFrame) / 1000);
        const maxScroll = els.stage.scrollHeight - els.stage.clientHeight;
        if (maxScroll > 0 && els.stage.scrollTop < maxScroll) {
            els.stage.scrollTop += prefs.scrollSpeed * dt;
        }
    }
    lastScrollFrame = ts;
    scrollRaf = requestAnimationFrame(pumpAutoScroll);
}

function setAutoScroll(next) {
    autoScroll = Boolean(next);
    els.autoScrollBtn.classList.toggle('active', autoScroll);
    if (scrollRaf) { cancelAnimationFrame(scrollRaf); scrollRaf = 0; }
    lastScrollFrame = 0;
    if (autoScroll && !document.hidden) scrollRaf = requestAnimationFrame(pumpAutoScroll);
}

async function fetchStatus() {
    try {
        const res = await fetch('/api/credit-suite/cues/status', { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        if (data?.transport) renderSnapshot(data.transport);
    } catch { /* retry via ws */ }
}

function connectWs() {
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
    clearTimeout(wsRetry);
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    try {
        ws = new WebSocket(`${proto}//${window.location.host}`);
    } catch {
        setConnState('danger', 'Offline');
        wsRetry = setTimeout(connectWs, 3000);
        return;
    }
    ws.addEventListener('open', () => {
        setConnState('ok', 'Synced');
        void fetchStatus();
    });
    ws.addEventListener('message', event => {
        let msg;
        try { msg = JSON.parse(event.data); } catch { return; }
        if (msg?.type === 'credit-suite-transport' && msg.data) {
            renderSnapshot(msg.data);
        }
    });
    ws.addEventListener('close', () => {
        setConnState('warn', 'Reconnecting');
        wsRetry = setTimeout(connectWs, 2500);
    });
    ws.addEventListener('error', () => {
        try { ws.close(); } catch {}
    });
}

els.flipH.addEventListener('click', () => { prefs.mirrorH = !prefs.mirrorH; applyPrefs(); });
els.flipV.addEventListener('click', () => { prefs.mirrorV = !prefs.mirrorV; applyPrefs(); });
els.sizeDown.addEventListener('click', () => { prefs.fontSize = Math.max(18, prefs.fontSize - 4); applyPrefs(); });
els.sizeUp.addEventListener('click', () => { prefs.fontSize = Math.min(120, prefs.fontSize + 4); applyPrefs(); });
els.lh.addEventListener('input', () => { prefs.lineHeight = Number(els.lh.value) || 1.45; applyPrefs(); });
els.width.addEventListener('input', () => { prefs.maxWidth = Number(els.width.value) || 960; applyPrefs(); });
els.scrollSpeed.addEventListener('input', () => { prefs.scrollSpeed = Number(els.scrollSpeed.value) || 36; applyPrefs(); });
els.autoScrollBtn.addEventListener('click', () => setAutoScroll(!autoScroll));
els.minimalBtn.addEventListener('click', () => { prefs.minimal = !prefs.minimal; applyPrefs(); });
els.exitMinimal.addEventListener('click', () => { prefs.minimal = false; applyPrefs(); });

document.addEventListener('keydown', event => {
    if (event.target?.matches('input, textarea, select')) return;
    if (event.code === 'Space') { event.preventDefault(); setAutoScroll(!autoScroll); }
    else if (event.key === 'h' || event.key === 'H') { prefs.minimal = !prefs.minimal; applyPrefs(); }
    else if (event.key === 'Home') { els.stage.scrollTop = 0; }
    else if (event.key === '+' || event.key === '=') { prefs.fontSize = Math.min(120, prefs.fontSize + 4); applyPrefs(); }
    else if (event.key === '-') { prefs.fontSize = Math.max(18, prefs.fontSize - 4); applyPrefs(); }
});

document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
        if (scrollRaf) { cancelAnimationFrame(scrollRaf); scrollRaf = 0; }
        clearInterval(timerInterval);
        timerInterval = 0;
    } else {
        updateTimers();
        if (!timerInterval) timerInterval = setInterval(updateTimers, 500);
        if (autoScroll && !scrollRaf) { lastScrollFrame = 0; scrollRaf = requestAnimationFrame(pumpAutoScroll); }
    }
});

window.addEventListener('pagehide', () => {
    clearTimeout(wsRetry);
    clearInterval(timerInterval);
    if (scrollRaf) cancelAnimationFrame(scrollRaf);
    try { ws?.close(); } catch {}
});

applyPrefs();
void fetchStatus();
connectWs();
timerInterval = setInterval(updateTimers, 500);
