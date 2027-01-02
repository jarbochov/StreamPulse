import { createNotesBrowser } from './presentation-notes-browser.js';

const PREFS_KEY = 'streampulse_presentation_notes_prefs';

const params = new URLSearchParams(window.location.search);
const projectFilter = params.get('project') || '';
const slideFilter = params.get('slide') || '';

const els = {
    app: document.getElementById('pn-app'),
    modeLive: document.getElementById('pn-mode-live'),
    modeBrowse: document.getElementById('pn-mode-browse'),
    connBadge: document.getElementById('pn-conn-badge'),
    connLabel: document.getElementById('pn-conn-label'),
    slidePos: document.getElementById('pn-slide-pos'),
    actionsBadge: document.getElementById('pn-actions-badge'),
    slideTimer: document.getElementById('pn-slide-timer'),
    deckTimer: document.getElementById('pn-deck-timer'),
    readEst: document.getElementById('pn-read-est'),
    flipH: document.getElementById('pn-flip-h'),
    flipV: document.getElementById('pn-flip-v'),
    sizeDown: document.getElementById('pn-size-down'),
    sizeUp: document.getElementById('pn-size-up'),
    sizeVal: document.getElementById('pn-size-val'),
    lhDown: document.getElementById('pn-lh-down'),
    lhUp: document.getElementById('pn-lh-up'),
    lhVal: document.getElementById('pn-lh-val'),
    widthDown: document.getElementById('pn-width-down'),
    widthUp: document.getElementById('pn-width-up'),
    widthVal: document.getElementById('pn-width-val'),
    guideBtn: document.getElementById('pn-guide-btn'),
    guideEl: document.getElementById('pn-eyeline-guide'),
    topBtn: document.getElementById('pn-top-btn'),
    autoScrollBtn: document.getElementById('pn-autoscroll-btn'),
    autoScrollLabel: document.getElementById('pn-autoscroll-label'),
    speedDown: document.getElementById('pn-speed-down'),
    speedUp: document.getElementById('pn-speed-up'),
    speedVal: document.getElementById('pn-speed-val'),
    autoStartBtn: document.getElementById('pn-autostart-btn'),
    fullscreenBtn: document.getElementById('pn-fullscreen-btn'),
    minimalBtn: document.getElementById('pn-minimal-btn'),
    exitMinimal: document.getElementById('pn-exit-minimal'),
    progressFill: document.getElementById('pn-progress-fill'),
    sectionsBar: document.getElementById('pn-sections-bar'),
    sidebar: document.getElementById('pn-sidebar'),
    deckSelect: document.getElementById('pn-deck-select'),
    slideSearch: document.getElementById('pn-slide-search'),
    deckSummary: document.getElementById('pn-deck-summary'),
    slideList: document.getElementById('pn-slide-list'),
    browseBar: document.getElementById('pn-browse-bar'),
    sidebarToggle: document.getElementById('pn-sidebar-toggle'),
    browsePrev: document.getElementById('pn-browse-prev'),
    browseNext: document.getElementById('pn-browse-next'),
    browseSteps: document.getElementById('pn-browse-steps'),
    editToggle: document.getElementById('pn-edit-toggle'),
    editToggleLabel: document.getElementById('pn-edit-toggle-label'),
    browseTake: document.getElementById('pn-browse-take'),
    openStudio: document.getElementById('pn-open-studio'),
    browseBanner: document.getElementById('pn-browse-banner'),
    editorPanel: document.getElementById('pn-editor-panel'),
    editTitle: document.getElementById('pn-edit-title'),
    editScopeTabs: document.getElementById('pn-edit-scope-tabs'),
    editPickVar: document.getElementById('pn-edit-pick-var'),
    editStats: document.getElementById('pn-edit-stats'),
    editSplitToggle: document.getElementById('pn-edit-split-toggle'),
    editorWorkspace: document.getElementById('pn-editor-workspace'),
    editTextarea: document.getElementById('pn-edit-textarea'),
    editPreviewPane: document.getElementById('pn-edit-preview-pane'),
    editPreview: document.getElementById('pn-edit-preview'),
    editStatus: document.getElementById('pn-edit-status'),
    editRevert: document.getElementById('pn-edit-revert'),
    editSave: document.getElementById('pn-edit-save'),
    editDone: document.getElementById('pn-edit-done'),
    stage: document.getElementById('pn-stage'),
    projectName: document.getElementById('pn-project-name'),
    stepPill: document.getElementById('pn-step-pill'),
    browseLivePill: document.getElementById('pn-browse-live-pill'),
    slideTitle: document.getElementById('pn-slide-title'),
    stepNotesCard: document.getElementById('pn-step-notes-card'),
    stepNotesBody: document.getElementById('pn-step-notes-body'),
    slideNotesBody: document.getElementById('pn-slide-notes-body'),
    nextTitle: document.getElementById('pn-next-title'),
    nextPreview: document.getElementById('pn-next-preview'),
    scrollPct: document.getElementById('pn-scroll-pct'),
    upcomingActions: document.getElementById('pn-upcoming-actions')
};

function loadPrefs() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') || {}; } catch {}
    const mirrorParam = (params.get('mirror') || '').toLowerCase();
    const mirrorH = params.has('mirror') ? mirrorParam.includes('h') : Boolean(saved.mirrorH);
    const mirrorV = params.has('mirror') ? mirrorParam.includes('v') : Boolean(saved.mirrorV);
    const fontSize = Math.max(18, Math.min(120, Number(params.get('size') ?? saved.fontSize) || 44));
    const lineHeight = Math.round(Math.max(1.15, Math.min(2.1, Number(params.get('lh') ?? saved.lineHeight) || 1.45)) * 100) / 100;
    const maxWidth = Math.max(520, Math.min(1520, Number(params.get('width') ?? saved.maxWidth) || 960));
    const scrollSpeed = Math.max(10, Math.min(200, Number(params.get('speed') ?? saved.scrollSpeed) || 40));
    const guide = params.has('guide') ? params.get('guide') !== '0' : (saved.guide !== false);
    const autoStart = params.has('autostart') ? params.get('autostart') === '1' : Boolean(saved.autoStart);
    const minimal = params.has('minimal') ? params.get('minimal') === '1' : Boolean(saved.minimal);
    const modeParam = (params.get('mode') || '').toLowerCase();
    const mode = (modeParam === 'browse' || modeParam === 'edit')
        ? 'browse'
        : modeParam === 'live'
            ? 'live'
            : (saved.mode === 'browse' ? 'browse' : 'live');
    return { mirrorH, mirrorV, fontSize, lineHeight, maxWidth, scrollSpeed, guide, autoStart, minimal, mode };
}

const prefs = loadPrefs();
let autoScroll = false;
let scrollRaf = 0;
let lastScrollFrame = 0;
let scrollPos = 0;
let programScrolling = false;
let autoStartTimer = 0;
let manualHoldUntil = 0;
let timerInterval = 0;
let statusRefreshTimer = 0;
let ws = null;
let wsRetry = 0;
let lastCueKey = '';
let lastBrowseKey = '';
let currentSnapshot = null;
let liveStatus = {};
let sectionNodes = [];

function savePrefs() {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch {}
}

function applyPrefs() {
    const px = `${prefs.fontSize}px`;
    const lh = String(prefs.lineHeight);
    const mw = `${prefs.maxWidth}px`;
    document.documentElement.style.setProperty('--pn-font-size', px);
    document.documentElement.style.setProperty('--pn-line-height', lh);
    document.documentElement.style.setProperty('--pn-max-width', mw);
    if (els.slideNotesBody) {
        els.slideNotesBody.style.fontSize = px;
        els.slideNotesBody.style.lineHeight = lh;
    }
    if (els.stepNotesBody) {
        els.stepNotesBody.style.fontSize = px;
        els.stepNotesBody.style.lineHeight = lh;
    }
    const col = els.stage?.querySelector('.pn-reading-column');
    if (col) col.style.maxWidth = mw;
    els.app?.classList.toggle('pn-mirror-h', prefs.mirrorH);
    els.app?.classList.toggle('pn-mirror-v', prefs.mirrorV);
    els.app?.classList.toggle('pn-minimal', prefs.minimal);
    els.app?.classList.toggle('pn-guide-on', prefs.guide);
    els.flipH?.classList.toggle('active', prefs.mirrorH);
    els.flipV?.classList.toggle('active', prefs.mirrorV);
    els.guideBtn?.classList.toggle('active', prefs.guide);
    if (els.guideEl) els.guideEl.hidden = !prefs.guide;
    els.autoStartBtn?.classList.toggle('active', prefs.autoStart);
    els.minimalBtn?.classList.toggle('active', prefs.minimal);
    if (els.exitMinimal) els.exitMinimal.hidden = !prefs.minimal;
    if (els.sizeVal) els.sizeVal.textContent = px;
    if (els.sizeDown) els.sizeDown.disabled = prefs.fontSize <= 18;
    if (els.sizeUp) els.sizeUp.disabled = prefs.fontSize >= 120;
    if (els.lhVal) els.lhVal.textContent = prefs.lineHeight.toFixed(2);
    if (els.lhDown) els.lhDown.disabled = prefs.lineHeight <= 1.15;
    if (els.lhUp) els.lhUp.disabled = prefs.lineHeight >= 2.1;
    if (els.widthVal) els.widthVal.textContent = mw;
    if (els.widthDown) els.widthDown.disabled = prefs.maxWidth <= 520;
    if (els.widthUp) els.widthUp.disabled = prefs.maxWidth >= 1520;
    if (els.speedVal) els.speedVal.textContent = String(prefs.scrollSpeed);
    if (els.speedDown) els.speedDown.disabled = prefs.scrollSpeed <= 10;
    if (els.speedUp) els.speedUp.disabled = prefs.scrollSpeed >= 200;
    if (els.modeLive) {
        els.modeLive.classList.toggle('active', prefs.mode === 'live');
        els.modeLive.setAttribute('aria-selected', String(prefs.mode === 'live'));
    }
    if (els.modeBrowse) {
        els.modeBrowse.classList.toggle('active', prefs.mode === 'browse');
        els.modeBrowse.setAttribute('aria-selected', String(prefs.mode === 'browse'));
    }
    savePrefs();
    updateScrollProgress();
}

function formatClock(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const mins = Math.floor(s / 60);
    const rem = s % 60;
    const hrs = Math.floor(mins / 60);
    if (hrs > 0) return `${hrs}:${String(mins % 60).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function resolvePlaceholders(raw) {
    const text = String(raw || '');
    if (!text.includes('{{')) return text;
    if (window.OverlayShared?.expandVariables) {
        try {
            return window.OverlayShared.expandVariables(text, liveStatus || {}, {}, true);
        } catch {}
    }
    return text;
}

function appendInlineFormatted(parent, text) {
    // Parse [CUE] tags and **bold** safely using DOM nodes
    const tokenRe = /(\[[^\]]{1,48}\]|\*\*[^*]+\*\*)/g;
    let last = 0;
    let match;
    while ((match = tokenRe.exec(text)) !== null) {
        if (match.index > last) {
            parent.appendChild(document.createTextNode(text.slice(last, match.index)));
        }
        const raw = match[0];
        if (raw.startsWith('[') && raw.endsWith(']')) {
            const tag = document.createElement('span');
            tag.className = 'pn-cue-tag';
            tag.textContent = raw;
            parent.appendChild(tag);
        } else if (raw.startsWith('**') && raw.endsWith('**')) {
            const strong = document.createElement('strong');
            strong.className = 'pn-emph';
            strong.textContent = raw.slice(2, -2);
            parent.appendChild(strong);
        }
        last = match.index + raw.length;
    }
    if (last < text.length) {
        parent.appendChild(document.createTextNode(text.slice(last)));
    }
}

function renderFormattedNotes(container, rawText, { collectSections = false } = {}) {
    container.replaceChildren();
    const resolved = resolvePlaceholders(rawText);
    const lines = resolved.split(/\r?\n/);
    const sections = [];
    const frag = document.createDocumentFragment();
    let idx = 0;
    for (let li = 0; li < lines.length; li++) {
        const line = lines[li];
        const trimmed = line.trim();
        if (/^-{3,}$/.test(trimmed)) {
            const hr = document.createElement('hr');
            hr.className = 'pn-script-divider';
            frag.appendChild(hr);
            if (collectSections) {
                const nextNonBlank = lines.slice(li + 1).find(l => l.trim().length > 0) || '';
                if (!/^#{1,3}\s+/.test(nextNonBlank.trim())) {
                    sections.push({ label: `Part ${sections.length + 1}`, node: hr });
                }
            }
            continue;
        }
        const headMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
        if (headMatch) {
            const heading = document.createElement('div');
            heading.className = 'pn-script-section';
            heading.dataset.sectionIndex = String(idx++);
            appendInlineFormatted(heading, headMatch[2]);
            frag.appendChild(heading);
            if (collectSections) sections.push({ label: headMatch[2].slice(0, 32), node: heading });
            continue;
        }
        if (!trimmed) {
            const gap = document.createElement('div');
            gap.className = 'pn-script-gap';
            frag.appendChild(gap);
            continue;
        }
        const p = document.createElement('p');
        p.className = 'pn-script-line';
        appendInlineFormatted(p, line);
        frag.appendChild(p);
    }
    container.appendChild(frag);
    return { resolved, sections };
}

function renderSectionsBar(sections) {
    sectionNodes = sections;
    if (!els.sectionsBar) return;
    if (!sections.length) {
        els.sectionsBar.hidden = true;
        els.sectionsBar.replaceChildren();
        return;
    }
    els.sectionsBar.hidden = false;
    els.sectionsBar.replaceChildren(...sections.map((sec, i) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'pn-section-chip';
        btn.textContent = sec.label;
        btn.title = `Jump to "${sec.label}"`;
        btn.addEventListener('click', () => jumpToSection(i));
        return btn;
    }));
}

function jumpToSection(index) {
    const sec = sectionNodes[index];
    if (!sec?.node) return;
    const stageRect = els.stage.getBoundingClientRect();
    const nodeRect = sec.node.getBoundingClientRect();
    const guideOffset = prefs.guide ? stageRect.height * 0.28 : 28;
    const targetTop = Math.max(0, els.stage.scrollTop + (nodeRect.top - stageRect.top) - guideOffset);
    els.stage.scrollTo({ top: targetTop, behavior: 'smooth' });
}

function jumpRelativeSection(delta) {
    if (!sectionNodes.length) return;
    const stageRect = els.stage.getBoundingClientRect();
    const guideY = stageRect.top + (prefs.guide ? stageRect.height * 0.32 : 40);
    let current = 0;
    for (let i = 0; i < sectionNodes.length; i++) {
        const top = sectionNodes[i].node.getBoundingClientRect().top;
        if (top <= guideY + 12) current = i;
    }
    const next = Math.max(0, Math.min(sectionNodes.length - 1, current + delta));
    jumpToSection(next);
}

function updateScrollProgress() {
    if (!els.stage) return;
    const maxScroll = Math.max(0, els.stage.scrollHeight - els.stage.clientHeight);
    const pct = maxScroll > 0 ? Math.max(0, Math.min(100, Math.round((els.stage.scrollTop / maxScroll) * 100))) : 0;
    if (els.progressFill) els.progressFill.style.width = `${pct}%`;
    if (els.scrollPct) els.scrollPct.textContent = maxScroll > 0 ? `${pct}%` : 'Fit';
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

function renderNotesContent(snap) {
    if (!snap?.cueId) return;
    const rawStepNotes = String(snap.stepNotes || '').trim();
    const rawSlideNotes = String(snap.cueNotes || '').trim();
    let totalResolved = '';

    if (rawStepNotes) {
        els.stepNotesCard.hidden = false;
        const { resolved } = renderFormattedNotes(els.stepNotesBody, rawStepNotes, { collectSections: false });
        totalResolved += `${resolved} `;
    } else {
        els.stepNotesCard.hidden = true;
        els.stepNotesBody.replaceChildren();
    }

    if (rawSlideNotes) {
        els.slideNotesBody.className = 'pn-notes-body pn-main-notes';
        const { resolved, sections } = renderFormattedNotes(els.slideNotesBody, rawSlideNotes, { collectSections: true });
        totalResolved += resolved;
        renderSectionsBar(sections);
    } else if (!rawStepNotes) {
        els.slideNotesBody.className = 'pn-notes-body pn-notes-empty';
        els.slideNotesBody.textContent = 'No speaker notes written for this slide.';
        renderSectionsBar([]);
    } else {
        els.slideNotesBody.className = 'pn-notes-body pn-main-notes';
        els.slideNotesBody.replaceChildren();
        renderSectionsBar([]);
    }

    const words = totalResolved.trim() ? totalResolved.trim().split(/\s+/).length : 0;
    const readSec = words ? Math.max(1, Math.round((words / 130) * 60)) : 0;
    if (els.readEst) els.readEst.textContent = formatClock(readSec);

    if (snap.nextStepIndex !== null && snap.nextStepIndex !== undefined) {
        els.nextTitle.textContent = `Next Step: ${snap.nextStepName || `Step ${snap.nextStepIndex}`}`;
        const nextPreviewText = resolvePlaceholders(snap.nextStepNotes || '').split(/\r?\n/)[0].slice(0, 120);
        els.nextPreview.textContent = nextPreviewText;
    } else if (snap.nextCueId) {
        els.nextTitle.textContent = `Next Slide: ${snap.nextCueName || snap.nextCueId}`;
        const nextPreviewText = resolvePlaceholders(snap.nextCueNotes || '').split(/\r?\n/)[0].slice(0, 120);
        els.nextPreview.textContent = nextPreviewText;
    } else {
        els.nextTitle.textContent = 'Final slide';
        els.nextPreview.textContent = '';
    }
    requestAnimationFrame(updateScrollProgress);
}

function renderBrowseView(ctx) {
    if (prefs.mode !== 'browse') return;
    if (!ctx?.deck || !ctx?.slide) {
        els.slidePos.textContent = 'Browse';
        els.projectName.textContent = ctx?.deck?.name || 'Presentation Studio';
        els.stepPill.hidden = true;
        if (els.browseLivePill) els.browseLivePill.hidden = true;
        els.slideTitle.textContent = ctx?.deck ? 'No slides in this presentation' : 'No presentations available';
        els.stepNotesCard.hidden = true;
        els.slideNotesBody.className = 'pn-notes-body pn-notes-empty';
        els.slideNotesBody.textContent = 'Create a presentation in Presentation Studio to browse and edit speaker scripts here.';
        els.nextTitle.textContent = '—';
        els.nextPreview.textContent = '';
        if (els.readEst) els.readEst.textContent = '00:00';
        renderSectionsBar([]);
        els.upcomingActions.replaceChildren();
        updateScrollProgress();
        return;
    }

    const num = ctx.slideIndex + 1;
    const stepSuffix = ctx.steps.length ? ` · ${ctx.activeStepName}` : '';
    els.slidePos.textContent = `Browse ${num} / ${ctx.slideCount}${stepSuffix}`;
    els.projectName.textContent = ctx.deck.name || ctx.deck.id;
    els.slideTitle.textContent = ctx.slide.title || `Slide ${num}`;
    if (els.browseLivePill) els.browseLivePill.hidden = !ctx.isLive;
    if (ctx.steps.length) {
        els.stepPill.hidden = false;
        els.stepPill.textContent = ctx.activeStepName;
    } else {
        els.stepPill.hidden = true;
    }

    const rawStepNotes = String(ctx.stepNotes || '').trim();
    const rawSlideNotes = String(ctx.slideNotes || '').trim();
    let totalResolved = '';

    if (rawStepNotes) {
        els.stepNotesCard.hidden = false;
        const { resolved } = renderFormattedNotes(els.stepNotesBody, rawStepNotes, { collectSections: false });
        totalResolved += `${resolved} `;
    } else {
        els.stepNotesCard.hidden = true;
        els.stepNotesBody.replaceChildren();
    }

    if (rawSlideNotes) {
        els.slideNotesBody.className = 'pn-notes-body pn-main-notes';
        const { resolved, sections } = renderFormattedNotes(els.slideNotesBody, rawSlideNotes, { collectSections: true });
        totalResolved += resolved;
        renderSectionsBar(sections);
    } else if (!rawStepNotes) {
        els.slideNotesBody.className = 'pn-notes-body pn-notes-empty';
        els.slideNotesBody.textContent = 'No speaker notes yet — click "Edit Script" (or press E) to write notes for this slide.';
        renderSectionsBar([]);
    } else {
        els.slideNotesBody.className = 'pn-notes-body pn-main-notes';
        els.slideNotesBody.replaceChildren();
        renderSectionsBar([]);
    }

    const words = totalResolved.trim() ? totalResolved.trim().split(/\s+/).length : 0;
    const readSec = words ? Math.max(1, Math.round((words / 130) * 60)) : 0;
    if (els.readEst) els.readEst.textContent = formatClock(readSec);

    if (ctx.nextStep) {
        els.nextTitle.textContent = `Next Step: ${ctx.nextStep.name}`;
        els.nextPreview.textContent = resolvePlaceholders(ctx.nextStep.notes || '').split(/\r?\n/)[0].slice(0, 120);
    } else if (ctx.nextSlide) {
        els.nextTitle.textContent = `Next Slide: ${ctx.nextSlide.title || ctx.nextSlide.id}`;
        els.nextPreview.textContent = resolvePlaceholders(ctx.nextSlide.cue?.notes || '').split(/\r?\n/)[0].slice(0, 120);
    } else {
        els.nextTitle.textContent = 'End of presentation';
        els.nextPreview.textContent = '';
    }
    els.upcomingActions.replaceChildren();

    const browseKey = `${ctx.deck.id}:${ctx.slide.id}:${ctx.activeStepIndex}`;
    if (browseKey !== lastBrowseKey) {
        lastBrowseKey = browseKey;
        scrollPos = 0;
        els.stage.scrollTop = 0;
    }
    requestAnimationFrame(updateScrollProgress);
}

function renderSnapshot(snap) {
    if (!snap || snap.mode !== 'presentation') return;
    if (projectFilter && snap.projectId && snap.projectId !== projectFilter) return;
    currentSnapshot = snap;

    const armed = snap.actionsArmed !== false;
    els.actionsBadge.className = `pn-pill ${armed ? 'pn-pill-ok' : 'pn-pill-warn'}`;
    els.actionsBadge.textContent = armed ? 'Actions Armed' : 'Actions Disarmed';
    updateTimers();

    if (prefs.mode === 'browse') {
        browser.refreshLiveIndicators();
        return;
    }

    if (els.browseLivePill) els.browseLivePill.hidden = true;

    if (!snap.cueId) {
        els.slidePos.textContent = 'Standby (Cleared)';
        els.projectName.textContent = snap.projectName || 'Presentation Studio';
        els.stepPill.hidden = true;
        els.slideTitle.textContent = 'Standby — No Live Slide';
        els.stepNotesCard.hidden = true;
        els.slideNotesBody.className = 'pn-notes-body pn-notes-empty';
        els.slideNotesBody.textContent = 'Take a slide in Presentation Studio Live Mode (or via Bitfocus Companion) to display speaker notes here, or switch to Browse & Edit to review all slides.';
        els.nextTitle.textContent = 'No slide queued';
        els.nextPreview.textContent = '';
        if (els.readEst) els.readEst.textContent = '00:00';
        renderSectionsBar([]);
        els.upcomingActions.replaceChildren();
        setAutoScroll(false);
        updateScrollProgress();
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

    renderNotesContent(snap);

    const cueKey = `${snap.projectId}:${snap.cueId}:${snap.activeStepIndex || 0}`;
    if (cueKey !== lastCueKey) {
        lastCueKey = cueKey;
        clearTimeout(autoStartTimer);
        scrollPos = 0;
        els.stage.scrollTop = 0;
        updateScrollProgress();
        if (prefs.autoStart) {
            setAutoScroll(false);
            autoStartTimer = setTimeout(() => {
                if (prefs.mode === 'live' && els.stage.scrollHeight > els.stage.clientHeight + 24) setAutoScroll(true);
            }, 1100);
        }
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
}

function pumpAutoScroll(ts) {
    scrollRaf = 0;
    if (!autoScroll || document.hidden || browser.isEditing()) return;
    if (lastScrollFrame) {
        if (ts < manualHoldUntil) {
            scrollPos = els.stage.scrollTop;
        } else {
            const dt = Math.min(0.1, Math.max(0, (ts - lastScrollFrame) / 1000));
            const maxScroll = Math.max(0, els.stage.scrollHeight - els.stage.clientHeight);
            if (maxScroll > 0 && scrollPos < maxScroll) {
                scrollPos = Math.min(maxScroll, scrollPos + prefs.scrollSpeed * dt);
                programScrolling = true;
                els.stage.scrollTop = scrollPos;
                programScrolling = false;
                updateScrollProgress();
                if (scrollPos >= maxScroll) {
                    setAutoScroll(false);
                    return;
                }
            } else if (maxScroll > 0 && scrollPos >= maxScroll) {
                setAutoScroll(false);
                return;
            }
        }
    } else {
        scrollPos = els.stage.scrollTop;
    }
    lastScrollFrame = ts;
    scrollRaf = requestAnimationFrame(pumpAutoScroll);
}

function setAutoScroll(next) {
    autoScroll = Boolean(next) && !browser.isEditing();
    els.autoScrollBtn.classList.toggle('active', autoScroll);
    if (els.autoScrollLabel) els.autoScrollLabel.textContent = autoScroll ? 'Scrolling' : 'Scroll';
    if (scrollRaf) { cancelAnimationFrame(scrollRaf); scrollRaf = 0; }
    lastScrollFrame = 0;
    scrollPos = els.stage.scrollTop;
    if (autoScroll && !document.hidden) scrollRaf = requestAnimationFrame(pumpAutoScroll);
}

const browser = createNotesBrowser({
    els,
    initialProjectId: projectFilter,
    initialSlideId: slideFilter,
    getLiveStatus: () => liveStatus,
    getLiveSnapshot: () => currentSnapshot,
    renderFormattedNotes,
    resolvePlaceholders,
    formatClock,
    onRenderBrowseSlide: renderBrowseView,
    onEditingChange: isEditing => {
        if (isEditing && autoScroll) setAutoScroll(false);
    }
});

async function setMode(nextMode) {
    const target = nextMode === 'browse' ? 'browse' : 'live';
    if (target === prefs.mode && (target === 'browse') === browser.isActive()) return;
    if (prefs.mode === 'browse' && target === 'live' && browser.isDirty()) {
        browser.confirmLeave('switching to Live Sync', () => { void setMode('live'); });
        return;
    }
    prefs.mode = target;
    clearTimeout(autoStartTimer);
    setAutoScroll(false);
    applyPrefs();
    if (target === 'browse') {
        await browser.setActive(true);
    } else {
        await browser.setActive(false);
        if (currentSnapshot) renderSnapshot(currentSnapshot);
        else void fetchCueStatus();
    }
}

async function fetchLiveStatus() {
    try {
        const res = await fetch('/api/status', { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        if (data && typeof data === 'object') {
            liveStatus = data;
            if (prefs.mode === 'browse') browser.refreshPlaceholders();
            else if (currentSnapshot?.cueId) renderNotesContent(currentSnapshot);
        }
    } catch {}
}

function scheduleStatusRefresh() {
    if (statusRefreshTimer || document.hidden) return;
    statusRefreshTimer = setTimeout(() => {
        statusRefreshTimer = 0;
        void fetchLiveStatus();
    }, 350);
}

async function fetchCueStatus() {
    try {
        const res = await fetch('/api/credit-suite/cues/status', { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        if (data?.transport) renderSnapshot(data.transport);
    } catch { /* retry via ws */ }
}

const LIVE_STATUS_EVENTS = new Set([
    'status', 'variables-update', 'custom-vars-update', 'variable-set-update',
    'donations-update', 'goals-update', 'twitch-update', 'game-plan-update',
    'timers-update', 'poll-update', 'ontime-update', 'weather-update'
]);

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
        void fetchCueStatus();
        void fetchLiveStatus();
    });
    ws.addEventListener('message', event => {
        let msg;
        try { msg = JSON.parse(event.data); } catch { return; }
        if (msg?.type === 'credit-suite-transport' && msg.data) {
            renderSnapshot(msg.data);
        } else if (msg?.type === 'credit-suite-update' && msg.data) {
            browser.handleProjectUpdate(msg.data);
        } else if (LIVE_STATUS_EVENTS.has(msg?.type)) {
            scheduleStatusRefresh();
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

// Smoothly yield auto-scroll when the presenter uses wheel or touch to adjust position
els.stage.addEventListener('wheel', () => {
    if (autoScroll) manualHoldUntil = performance.now() + 900;
}, { passive: true });
els.stage.addEventListener('touchstart', () => {
    if (autoScroll) manualHoldUntil = performance.now() + 1400;
}, { passive: true });
els.stage.addEventListener('scroll', () => {
    if (!programScrolling) scrollPos = els.stage.scrollTop;
    updateScrollProgress();
}, { passive: true });

els.modeLive?.addEventListener('click', () => { void setMode('live'); });
els.modeBrowse?.addEventListener('click', () => { void setMode('browse'); });
els.flipH?.addEventListener('click', () => { prefs.mirrorH = !prefs.mirrorH; applyPrefs(); });
els.flipV?.addEventListener('click', () => { prefs.mirrorV = !prefs.mirrorV; applyPrefs(); });
els.sizeDown?.addEventListener('click', () => { prefs.fontSize = Math.max(18, prefs.fontSize - 4); applyPrefs(); });
els.sizeUp?.addEventListener('click', () => { prefs.fontSize = Math.min(120, prefs.fontSize + 4); applyPrefs(); });
els.lhDown?.addEventListener('click', () => { prefs.lineHeight = Math.max(1.15, Math.round((prefs.lineHeight - 0.05) * 100) / 100); applyPrefs(); });
els.lhUp?.addEventListener('click', () => { prefs.lineHeight = Math.min(2.1, Math.round((prefs.lineHeight + 0.05) * 100) / 100); applyPrefs(); });
els.widthDown?.addEventListener('click', () => { prefs.maxWidth = Math.max(520, prefs.maxWidth - 40); applyPrefs(); });
els.widthUp?.addEventListener('click', () => { prefs.maxWidth = Math.min(1520, prefs.maxWidth + 40); applyPrefs(); });
els.guideBtn?.addEventListener('click', () => { prefs.guide = !prefs.guide; applyPrefs(); });
els.topBtn?.addEventListener('click', () => { els.stage?.scrollTo({ top: 0, behavior: 'smooth' }); });
els.speedDown?.addEventListener('click', () => { prefs.scrollSpeed = Math.max(10, prefs.scrollSpeed - 5); applyPrefs(); });
els.speedUp?.addEventListener('click', () => { prefs.scrollSpeed = Math.min(200, prefs.scrollSpeed + 5); applyPrefs(); });
els.autoScrollBtn?.addEventListener('click', () => setAutoScroll(!autoScroll));
els.autoStartBtn?.addEventListener('click', () => { prefs.autoStart = !prefs.autoStart; applyPrefs(); });
els.minimalBtn?.addEventListener('click', () => { prefs.minimal = !prefs.minimal; applyPrefs(); });
els.exitMinimal?.addEventListener('click', () => { prefs.minimal = false; applyPrefs(); });
els.fullscreenBtn?.addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else document.documentElement.requestFullscreen?.().catch(() => {});
});

document.addEventListener('keydown', event => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's' && browser.isEditing()) {
        event.preventDefault();
        void browser.save();
        return;
    }
    if (event.target?.matches('input, textarea, select')) return;
    if (prefs.mode === 'browse' && (event.key === 'e' || event.key === 'E')) {
        event.preventDefault();
        browser.toggleEditing();
        return;
    }
    if (prefs.mode === 'browse' && event.altKey && event.key === 'ArrowLeft') {
        event.preventDefault();
        browser.stepSlide(-1);
        return;
    }
    if (prefs.mode === 'browse' && event.altKey && event.key === 'ArrowRight') {
        event.preventDefault();
        browser.stepSlide(1);
        return;
    }
    if (event.code === 'Space') { event.preventDefault(); setAutoScroll(!autoScroll); }
    else if (event.key === 'h' || event.key === 'H') { prefs.minimal = !prefs.minimal; applyPrefs(); }
    else if (event.key === 'g' || event.key === 'G') { prefs.guide = !prefs.guide; applyPrefs(); }
    else if (event.key === 'f' || event.key === 'F') { els.fullscreenBtn.click(); }
    else if (event.key === 'Home' || event.key === 'r' || event.key === 'R') { els.stage.scrollTo({ top: 0, behavior: 'smooth' }); }
    else if (event.key === 'ArrowUp') {
        event.preventDefault();
        if (autoScroll && !event.shiftKey) {
            prefs.scrollSpeed = Math.min(200, prefs.scrollSpeed + 5);
            applyPrefs();
        } else {
            els.stage.scrollBy({ top: -Math.round(els.stage.clientHeight * 0.25), behavior: 'smooth' });
        }
    } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        if (autoScroll && !event.shiftKey) {
            prefs.scrollSpeed = Math.max(10, prefs.scrollSpeed - 5);
            applyPrefs();
        } else {
            els.stage.scrollBy({ top: Math.round(els.stage.clientHeight * 0.25), behavior: 'smooth' });
        }
    } else if (event.key === ']') { jumpRelativeSection(1); }
    else if (event.key === '[') { jumpRelativeSection(-1); }
    else if (event.key === '+' || event.key === '=') { prefs.fontSize = Math.min(120, prefs.fontSize + 4); applyPrefs(); }
    else if (event.key === '-') { prefs.fontSize = Math.max(18, prefs.fontSize - 4); applyPrefs(); }
});

window.addEventListener('beforeunload', event => {
    if (browser.isDirty()) {
        event.preventDefault();
        event.returnValue = '';
    }
});

document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
        if (scrollRaf) { cancelAnimationFrame(scrollRaf); scrollRaf = 0; }
        clearInterval(timerInterval);
        timerInterval = 0;
        clearTimeout(statusRefreshTimer);
        statusRefreshTimer = 0;
    } else {
        updateTimers();
        if (!timerInterval) timerInterval = setInterval(updateTimers, 500);
        if (autoScroll && !scrollRaf) { lastScrollFrame = 0; scrollRaf = requestAnimationFrame(pumpAutoScroll); }
        void fetchLiveStatus();
    }
});

window.addEventListener('pagehide', () => {
    clearTimeout(wsRetry);
    clearTimeout(autoStartTimer);
    clearTimeout(statusRefreshTimer);
    clearInterval(timerInterval);
    if (scrollRaf) cancelAnimationFrame(scrollRaf);
    browser.destroy();
    try { ws?.close(); } catch {}
});

applyPrefs();
timerInterval = setInterval(updateTimers, 500);
connectWs();
void fetchCueStatus();
void fetchLiveStatus();
if (prefs.mode === 'browse') {
    void browser.setActive(true);
}
