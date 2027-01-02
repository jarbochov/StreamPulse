/**
 * Subathon Automation, Subathon Poll, & Rules Overlay Appearance Studio Orchestrator.
 */

import {
    state,
    $,
    esc,
    toast,
    api,
    jsonBody,
    formatMs,
    getLiveTimer,
    displayMs,
    formatDuration
} from './timers-state.js';

import {
    getActiveTimerSlot,
    renderTimerSlotEditor,
    collectSlotProfilePatch,
    renderEffectiveMathPreview,
    initSubathonMathUI
} from './timers-subathon-math-ui.js';

import {
    renderSubathonPollStudio,
    savePollSettings,
    initSubathonPollUI
} from './timers-subathon-poll.js';

let currentSubathonView = 'automation';
let subathonDirty = false;

export function setSubathonDirty(flag) {
    subathonDirty = Boolean(flag);
    const pill = $('sb-dirty-pill');
    if (pill) pill.hidden = !subathonDirty;
}

export const SUBATHON_THEME_PRESETS = {
    dark: {
        preset: 'dark',
        cardBackground: 'rgba(18, 24, 38, 0.88)',
        cardBorder: 'rgba(255, 255, 255, 0.12)',
        cardRadius: 10,
        textColor: '#ffffff',
        textMuted: 'rgba(255, 255, 255, 0.7)',
        accentColor: '#3b82f6',
        boostBannerColor: '#f59e0b',
        fontFamily: ''
    },
    glass: {
        preset: 'glass',
        cardBackground: 'rgba(255, 255, 255, 0.08)',
        cardBorder: 'rgba(255, 255, 255, 0.22)',
        cardRadius: 14,
        textColor: '#ffffff',
        textMuted: 'rgba(255, 255, 255, 0.75)',
        accentColor: '#38bdf8',
        boostBannerColor: '#38bdf8',
        fontFamily: ''
    },
    arcade: {
        preset: 'arcade',
        cardBackground: 'rgba(15, 12, 41, 0.94)',
        cardBorder: 'rgba(236, 72, 153, 0.45)',
        cardRadius: 4,
        textColor: '#fdf2f8',
        textMuted: '#fbcfe8',
        accentColor: '#ec4899',
        boostBannerColor: '#ec4899',
        fontFamily: "'Courier New', Courier, monospace"
    },
    light: {
        preset: 'light',
        cardBackground: 'rgba(255, 255, 255, 0.94)',
        cardBorder: 'rgba(0, 0, 0, 0.12)',
        cardRadius: 10,
        textColor: '#0f172a',
        textMuted: '#475569',
        accentColor: '#2563eb',
        boostBannerColor: '#ea580c',
        fontFamily: ''
    },
    minimal: {
        preset: 'minimal',
        cardBackground: 'rgba(0, 0, 0, 0.45)',
        cardBorder: 'rgba(255, 255, 255, 0.08)',
        cardRadius: 8,
        textColor: '#ffffff',
        textMuted: 'rgba(255, 255, 255, 0.65)',
        accentColor: '#60a5fa',
        boostBannerColor: '#f59e0b',
        fontFamily: ''
    },
    transparent: {
        preset: 'transparent',
        cardBackground: 'transparent',
        cardBorder: 'transparent',
        cardRadius: 0,
        textColor: '#ffffff',
        textMuted: 'rgba(255, 255, 255, 0.85)',
        accentColor: '#60a5fa',
        boostBannerColor: '#f59e0b',
        fontFamily: ''
    }
};

export function switchTimersTab(tabName) {
    const isSub = tabName === 'subathon';
    $('tab-btn-timers')?.classList.toggle('active', !isSub);
    $('tab-btn-timers')?.setAttribute('aria-selected', !isSub ? 'true' : 'false');
    $('tab-btn-subathon')?.classList.toggle('active', isSub);
    $('tab-btn-subathon')?.setAttribute('aria-selected', isSub ? 'true' : 'false');
    if ($('pane-timers')) $('pane-timers').hidden = isSub;
    if ($('pane-subathon')) $('pane-subathon').hidden = !isSub;
    try { localStorage.setItem('streampulse:timers:tab', tabName); } catch {}
    if (location.hash !== `#${tabName}`) {
        history.replaceState(null, '', `#${tabName}`);
    }
    if (isSub) renderSubathon();
}

export async function loadSubathon() {
    try {
        const res = await fetch('/api/subathon', { cache: 'no-store' });
        if (res.status === 404) {
            if ($('tab-btn-subathon')) $('tab-btn-subathon').hidden = true;
            if (location.hash.includes('subathon')) switchTimersTab('timers');
            return;
        }
        const data = await res.json();
        if (!data.ok) {
            if ($('tab-btn-subathon')) $('tab-btn-subathon').hidden = true;
            return;
        }
        state.subathonData = data;
        if ($('tab-btn-subathon')) $('tab-btn-subathon').hidden = false;
        renderSubathon();

        const hash = location.hash.replace('#', '') || localStorage.getItem('streampulse:timers:tab');
        if (hash === 'subathon') {
            switchTimersTab('subathon');
        }
    } catch (err) {
        console.error('[Subathon] Load error:', err);
        if ($('tab-btn-subathon')) $('tab-btn-subathon').hidden = true;
    }
}

export function renderSubathon() {
    if (!state.subathonData || !state.subathonData.config) return;
    const cfg = state.subathonData.config;
    const subState = state.subathonData.state || {};
    const mult = cfg.multiplier || {};

    if ($('subathon-active')) $('subathon-active').checked = cfg.enabled === true;
    $('sb-power-pill')?.classList.toggle('is-on', cfg.enabled === true);

    // Mode toggle buttons (Timer Mode vs Poll Mode)
    const isPollMode = cfg.mode === 'poll';
    $('sb-mode-timer')?.classList.toggle('primary', !isPollMode);
    $('sb-mode-timer')?.classList.toggle('active', !isPollMode);
    $('sb-mode-poll')?.classList.toggle('primary', isPollMode);
    $('sb-mode-poll')?.classList.toggle('active', isPollMode);
    if ($('sb-mode-caption')) {
        $('sb-mode-caption').textContent = isPollMode
            ? 'Donations & bits vote in Poll · Subs, Follows & Raids still add timer time'
            : 'Donations & bits adjust your countdown timer';
    }

    // Simultaneous non-poll event checkboxes during Poll Mode
    const pte = cfg.pollTimerEvents || { subs: true, follows: true, raids: true, channelPoints: true };
    if ($('sb-pte-subs')) $('sb-pte-subs').checked = pte.subs !== false;
    if ($('sb-pte-follows')) $('sb-pte-follows').checked = pte.follows !== false;
    if ($('sb-pte-raids')) $('sb-pte-raids').checked = pte.raids !== false;
    if ($('sb-pte-cp')) $('sb-pte-cp').checked = pte.channelPoints !== false;

    const pill = $('subathon-subnav-status');
    if (pill) {
        if (!cfg.enabled) {
            pill.textContent = 'Disabled';
            pill.className = 'pill';
        } else {
            pill.textContent = isPollMode ? 'Active · Poll Mode' : 'Active · Timer Mode';
            pill.className = 'pill running';
        }
    }

    // Boost controls
    if ($('hh-factor')) $('hh-factor').value = mult.factor || 2.0;
    if ($('hh-minutes')) $('hh-minutes').value = mult.minutes || 60;
    const boostPill = $('boost-period-pill');
    if (boostPill) {
        boostPill.hidden = !mult.active;
        boostPill.textContent = `Boost Active (${mult.factor || 2}x)`;
        boostPill.className = 'pill dirty';
    }
    if ($('hh-end')) $('hh-end').hidden = !mult.active;
    if ($('hh-start')) $('hh-start').textContent = mult.active ? 'Update Boost' : 'Start Boost';
    $('sb-boost-card')?.classList.toggle('is-live', Boolean(mult.active));

    setSubathonDirty(false);
    renderTimerSlotEditor();
    renderSubathonPollStudio();
    renderTargetMonitor();
    renderSubathonHistory(subState.history || []);
    renderStudioTheme(cfg.theme || {});
}

export function renderTargetMonitor() {
    if (!state.subathonData) return;
    const cfg = state.subathonData.config || {};
    const subState = state.subathonData.state || {};
    const targetId = cfg.targetTimerId || $('subathon-target-timer')?.value;
    const target = state.timersData[targetId];

    if (target) {
        if ($('sb-monitor-label')) $('sb-monitor-label').textContent = `${target.label || target.id} (${target.id})`;
        const live = getLiveTimer(target);
        if ($('sb-monitor-time')) $('sb-monitor-time').textContent = formatMs(displayMs(live));
        if ($('sb-monitor-state')) {
            $('sb-monitor-state').textContent = (target.state || 'READY').toUpperCase();
            $('sb-monitor-state').className = `pill ${target.state === 'running' ? 'running' : target.state === 'paused' ? 'paused' : ''}`;
        }
    } else {
        if ($('sb-monitor-label')) $('sb-monitor-label').textContent = 'No target countdown selected';
        if ($('sb-monitor-time')) $('sb-monitor-time').textContent = '00:00:00';
        if ($('sb-monitor-state')) {
            $('sb-monitor-state').textContent = 'OFFLINE';
            $('sb-monitor-state').className = 'pill';
        }
    }

    if ($('sb-total-added-pill')) {
        const added = subState.totalTimeAddedSeconds || 0;
        const formatted = window.SubathonMath
            ? window.SubathonMath.formatDurationSeconds(added, { signed: true })
            : `+${formatDuration(added)}`;
        $('sb-total-added-pill').textContent = `${formatted} Added`;
    }
    if ($('sb-events-count-pill')) {
        $('sb-events-count-pill').textContent = `${(subState.history || []).length} Events`;
    }
    if ($('sb-active-rules-summary')) {
        $('sb-active-rules-summary').textContent = state.subathonData.rulesSummary?.summary || 'No active rates configured';
    }
}

export function switchSubathonView(view) {
    const valid = ['automation', 'poll', 'appearance'].includes(view) ? view : 'automation';
    currentSubathonView = valid;
    const map = {
        automation: ['sb-subnav-automation', 'sb-view-automation'],
        poll: ['sb-subnav-poll', 'sb-view-poll'],
        appearance: ['sb-subnav-appearance', 'sb-view-appearance']
    };
    for (const [key, [btnId, paneId]] of Object.entries(map)) {
        const active = key === valid;
        $(btnId)?.classList.toggle('active', active);
        $(btnId)?.setAttribute('aria-selected', active ? 'true' : 'false');
        if ($(paneId)) $(paneId).hidden = !active;
    }

    const cmdSave = $('sb-cmd-save-btn');
    if (cmdSave) {
        cmdSave.textContent = valid === 'poll'
            ? 'Save Poll'
            : (valid === 'appearance' ? 'Save Appearance' : 'Save Timer Math');
    }

    if (valid === 'appearance') {
        populateSubathonFontDropdowns();
        setTimeout(() => {
            applySubathonViewportScale();
            syncStudioToPreview();
        }, 30);
    } else if (valid === 'poll') {
        renderSubathonPollStudio();
    }
    try { localStorage.setItem('subathon-subview', valid); } catch (_) {}
}

export function applySubathonViewportScale() {
    const wrapper = $('sb-viewport-wrapper');
    const scaler = $('sb-viewport-scaler');
    const box = $('subathon-preview-box');
    if (!wrapper || !scaler || !box) return;

    const availW = Math.max(260, wrapper.clientWidth - 24);
    const maxAvailH = 480;

    const scale = Math.min(availW / state.sbPreviewWidth, maxAvailH / state.sbPreviewHeight, 1.0);
    const scaledW = Math.round(state.sbPreviewWidth * scale);
    const scaledH = Math.round(state.sbPreviewHeight * scale);

    scaler.style.width = `${scaledW}px`;
    scaler.style.height = `${scaledH}px`;

    box.style.width = `${state.sbPreviewWidth}px`;
    box.style.height = `${state.sbPreviewHeight}px`;
    box.style.transform = `scale(${scale})`;
    box.style.transformOrigin = 'top left';

    const label = $('sb-preview-res-label');
    if (label) label.textContent = `${state.sbPreviewWidth}×${state.sbPreviewHeight} (${Math.round(scale * 100)}%)`;
}

export function toggleSubathonBackdrop() {
    state.sbPreviewBackdrop = state.sbPreviewBackdrop === 'dark' ? 'checkerboard' : 'dark';
    const box = $('subathon-preview-box');
    const btn = $('sb-prev-btn-bg');
    if (box) {
        box.classList.toggle('solid-dark', state.sbPreviewBackdrop === 'dark');
        box.classList.toggle('checkerboard', state.sbPreviewBackdrop === 'checkerboard');
    }
    if (btn) btn.textContent = state.sbPreviewBackdrop === 'dark' ? 'Canvas: Dark' : 'Canvas: Checkerboard';
}

export function toggleSubathonSample() {
    state.sbPreviewSample = !state.sbPreviewSample;
    const btn = $('sb-prev-btn-sample');
    if (btn) {
        btn.textContent = state.sbPreviewSample ? 'Sample Data: ON' : 'Sample Data: OFF';
        btn.classList.toggle('active', state.sbPreviewSample);
    }
    syncStudioToPreview();
}

export async function populateSubathonFontDropdowns() {
    if (state.sbFontsPopulated) return;
    const fontSelect = $('sb-cfg-font');
    const headerFontSelect = $('sb-cfg-header-font');
    if (!fontSelect || !headerFontSelect) return;

    let fontList = [];
    try {
        if (window.OverlayFonts && typeof window.OverlayFonts.getDeduplicatedFontFamilies === 'function') {
            fontList = await window.OverlayFonts.getDeduplicatedFontFamilies();
        } else if (window.OverlayFonts) {
            const assets = await window.OverlayFonts.getAssetFonts?.() || [];
            fontList = [
                ...assets.map(a => ({ name: a.family || a.name, source: 'asset' })),
                ...(window.OverlayFonts.google || []).map(g => ({ name: g, source: 'google' })),
                ...(window.OverlayFonts.system || []).map(s => ({ name: s, source: 'system' }))
            ];
        }
    } catch { fontList = []; }

    if (!fontList || fontList.length === 0) {
        fontList = [
            'Inter', 'Montserrat', 'Oswald', 'Roboto', 'Bebas Neue', 'Jersey 15', 'Jersey 20',
            'Press Start 2P', 'Rajdhani', 'Orbitron', 'Righteous', 'Russo One', 'Impact', 'Arial', 'Courier New'
        ].map(name => ({ name, source: 'google' }));
    }

    [fontSelect, headerFontSelect].forEach(select => {
        const cur = select.value;
        select.innerHTML = select === fontSelect
            ? '<option value="">(Default System / Theme)</option>'
            : '<option value="">(Inherit Body Font)</option>';
        fontList.forEach(f => {
            const opt = document.createElement('option');
            opt.value = f.name;
            opt.textContent = f.name + (f.source === 'asset' ? ' (Custom Asset)' : '');
            select.appendChild(opt);
        });
        if (cur) select.value = cur;
    });

    state.sbFontsPopulated = true;
}

function bindColorPair(pickerId, textId) {
    const picker = $(pickerId);
    const text = $(textId);
    if (!picker || !text) return;
    picker.addEventListener('input', () => { text.value = picker.value; syncStudioToPreview(); });
    text.addEventListener('input', () => {
        const val = text.value.trim();
        if (/^#[0-9a-f]{6}$/i.test(val)) picker.value = val;
        syncStudioToPreview();
    });
}

function setupSizeSelect(selectId, customInputId) {
    const sel = $(selectId);
    const custom = $(customInputId);
    if (!sel || !custom) return;
    sel.addEventListener('change', () => {
        if (sel.value === 'custom') { custom.style.display = 'inline-block'; custom.focus(); }
        else custom.style.display = 'none';
        syncStudioToPreview();
    });
    custom.addEventListener('input', syncStudioToPreview);
}

export function collectStudioTheme() {
    const vb = window.WizardVariableBinder;
    const readVal = (id, fallback = '') => vb ? vb.readValue(id, $(id)?.value ?? fallback) : ($(id)?.value ?? fallback);
    const preset = $('sb-cfg-preset')?.value || 'dark';
    const layout = $('sb-cfg-layout')?.value || 'grid';
    const columnsRaw = readVal('sb-cfg-columns', '0');
    const columns = vb?.hasToken(columnsRaw) ? columnsRaw : (parseInt(columnsRaw, 10) || 0);
    const scaleRaw = readVal('sb-cfg-scale', '1');
    const scale = vb?.hasToken(scaleRaw) ? scaleRaw : (parseFloat(scaleRaw) || 1.0);
    const showHeader = $('sb-cfg-show-header')?.checked !== false;
    const titleText = String(readVal('sb-cfg-title-text', 'Subathon Rules')).trim() || 'Subathon Rules';

    let headerSize = $('sb-cfg-header-size')?.value || '1.15rem';
    if (vb?.getBoundToken('sb-cfg-header-size-custom')) headerSize = vb.getBoundToken('sb-cfg-header-size-custom');
    else if (headerSize === 'custom') headerSize = String(readVal('sb-cfg-header-size-custom', '1.15rem')).trim() || '1.15rem';

    const headerFontFamily = String(readVal('sb-cfg-header-font', ''));
    const showTotalBadge = $('sb-cfg-show-total')?.checked !== false;
    const showBoostBanner = $('sb-cfg-show-boost-banner')?.checked !== false;
    const showDecayBadge = $('sb-cfg-show-decay')?.checked !== false;
    const showCapsFooter = $('sb-cfg-show-caps')?.checked !== false;

    const cardBackground = String(readVal('sb-cfg-card-bg', 'rgba(18, 24, 38, 0.88)')).trim() || 'rgba(18, 24, 38, 0.88)';
    const cardBorder = String(readVal('sb-cfg-card-border', 'rgba(255, 255, 255, 0.12)')).trim() || 'rgba(255, 255, 255, 0.12)';
    const radiusRaw = readVal('sb-cfg-card-radius', '10');
    const cardRadius = vb?.hasToken(radiusRaw) ? radiusRaw : (parseInt(radiusRaw, 10) || 10);
    const accentColor = String(readVal('sb-cfg-accent', '#3b82f6')).trim() || '#3b82f6';

    const fontFamily = String(readVal('sb-cfg-font', ''));
    let valueSize = $('sb-cfg-value-size')?.value || '1.35rem';
    if (vb?.getBoundToken('sb-cfg-value-size-custom')) valueSize = vb.getBoundToken('sb-cfg-value-size-custom');
    else if (valueSize === 'custom') valueSize = String(readVal('sb-cfg-value-size-custom', '1.35rem')).trim() || '1.35rem';

    const valueWeight = String(readVal('sb-cfg-value-weight', '800')) || '800';
    const textColor = String(readVal('sb-cfg-text-color', '#ffffff')).trim() || '#ffffff';
    const textMuted = String(readVal('sb-cfg-text-muted', 'rgba(255, 255, 255, 0.7)')).trim() || 'rgba(255, 255, 255, 0.7)';
    const showCardIcons = $('sb-cfg-show-icons')?.checked !== false;
    const showNotes = $('sb-cfg-show-notes')?.checked !== false;

    const showSubs = $('sb-cfg-show-subs')?.checked !== false;
    const showDonations = $('sb-cfg-show-donations')?.checked !== false;
    const showBits = $('sb-cfg-show-bits')?.checked !== false;
    const showFollows = $('sb-cfg-show-follows')?.checked !== false;
    const showRaids = $('sb-cfg-show-raids')?.checked !== false;
    const showSubtract = $('sb-cfg-show-subtract')?.checked !== false;

    return {
        preset, layout, columns, scale, showHeader, titleText, headerSize, headerFontFamily,
        showTotalBadge, showBoostBanner, showDecayBadge, showCapsFooter,
        cardBackground, cardBorder, cardRadius, accentColor,
        fontFamily, valueSize, valueWeight, textColor, textMuted, showCardIcons, showNotes,
        showSubs, showDonations, showBits, showFollows, showRaids, showSubtract
    };
}

export function renderStudioTheme(theme = {}) {
    const vb = window.WizardVariableBinder;
    if ($('sb-cfg-preset')) $('sb-cfg-preset').value = theme.preset || 'dark';
    if ($('sb-cfg-layout')) $('sb-cfg-layout').value = theme.layout || 'grid';
    if ($('sb-cfg-columns')) $('sb-cfg-columns').value = String(theme.columns || 0);
    if ($('sb-cfg-scale')) {
        const resScale = vb?.hasToken(theme.scale) ? (parseFloat(vb.resolveToken(theme.scale)) || 1.0) : (Number(theme.scale) || 1.0);
        $('sb-cfg-scale').value = resScale;
        if ($('sb-cfg-scale-val')) $('sb-cfg-scale-val').textContent = `${resScale.toFixed(2)}×`;
    }
    if ($('sb-cfg-show-header')) $('sb-cfg-show-header').checked = theme.showHeader !== false;
    if ($('sb-cfg-title-text')) $('sb-cfg-title-text').value = theme.titleText || 'Subathon Rules';

    const hSize = theme.headerSize || '1.15rem';
    const hSizeSel = $('sb-cfg-header-size');
    const hSizeCustom = $('sb-cfg-header-size-custom');
    if (hSizeSel && hSizeCustom) {
        if (Array.from(hSizeSel.options).some(o => o.value === hSize)) {
            hSizeSel.value = hSize;
            hSizeCustom.style.display = 'none';
        } else {
            hSizeSel.value = 'custom';
            hSizeCustom.value = hSize;
            hSizeCustom.style.display = 'inline-block';
        }
    }

    if ($('sb-cfg-header-font')) $('sb-cfg-header-font').value = theme.headerFontFamily || '';
    if ($('sb-cfg-show-total')) $('sb-cfg-show-total').checked = theme.showTotalBadge !== false;
    if ($('sb-cfg-show-boost-banner')) $('sb-cfg-show-boost-banner').checked = theme.showBoostBanner !== false;
    if ($('sb-cfg-show-decay')) $('sb-cfg-show-decay').checked = theme.showDecayBadge !== false;
    if ($('sb-cfg-show-caps')) $('sb-cfg-show-caps').checked = theme.showCapsFooter !== false;

    if ($('sb-cfg-card-bg')) $('sb-cfg-card-bg').value = theme.cardBackground || 'rgba(18, 24, 38, 0.88)';
    if ($('sb-cfg-card-border')) $('sb-cfg-card-border').value = theme.cardBorder || 'rgba(255, 255, 255, 0.12)';
    if ($('sb-cfg-card-radius')) {
        const rawRad = theme.cardRadius !== undefined ? theme.cardRadius : 10;
        const resRad = vb?.hasToken(rawRad) ? (parseInt(vb.resolveToken(rawRad), 10) || 10) : (Number(rawRad) || 10);
        $('sb-cfg-card-radius').value = resRad;
        if ($('sb-cfg-card-radius-val')) $('sb-cfg-card-radius-val').textContent = `${resRad}px`;
    }
    if ($('sb-cfg-accent')) $('sb-cfg-accent').value = theme.accentColor || '#3b82f6';
    if ($('sb-cfg-font')) $('sb-cfg-font').value = theme.fontFamily || '';

    const vSize = theme.valueSize || '1.35rem';
    const vSizeSel = $('sb-cfg-value-size');
    const vSizeCustom = $('sb-cfg-value-size-custom');
    if (vSizeSel && vSizeCustom) {
        if (Array.from(vSizeSel.options).some(o => o.value === vSize)) {
            vSizeSel.value = vSize;
            vSizeCustom.style.display = 'none';
        } else {
            vSizeSel.value = 'custom';
            vSizeCustom.value = vSize;
            vSizeCustom.style.display = 'inline-block';
        }
    }

    if ($('sb-cfg-value-weight')) $('sb-cfg-value-weight').value = theme.valueWeight || '800';
    if ($('sb-cfg-text-color')) $('sb-cfg-text-color').value = theme.textColor || '#ffffff';
    if ($('sb-cfg-text-muted')) $('sb-cfg-text-muted').value = theme.textMuted || 'rgba(255, 255, 255, 0.7)';
    if ($('sb-cfg-show-icons')) $('sb-cfg-show-icons').checked = theme.showCardIcons !== false;
    if ($('sb-cfg-show-notes')) $('sb-cfg-show-notes').checked = theme.showNotes !== false;

    if ($('sb-cfg-show-subs')) $('sb-cfg-show-subs').checked = theme.showSubs !== false;
    if ($('sb-cfg-show-donations')) $('sb-cfg-show-donations').checked = theme.showDonations !== false;
    if ($('sb-cfg-show-bits')) $('sb-cfg-show-bits').checked = theme.showBits !== false;
    if ($('sb-cfg-show-follows')) $('sb-cfg-show-follows').checked = theme.showFollows !== false;
    if ($('sb-cfg-show-raids')) $('sb-cfg-show-raids').checked = theme.showRaids !== false;
    if ($('sb-cfg-show-subtract')) $('sb-cfg-show-subtract').checked = theme.showSubtract !== false;

    syncStudioToPreview();
}

export function syncStudioToPreview() {
    const vb = window.WizardVariableBinder;
    const theme = collectStudioTheme();
    if ($('sb-cfg-columns-row')) {
        $('sb-cfg-columns-row').style.display = theme.layout === 'grid' ? '' : 'none';
    }

    const previewMode = $('sb-prev-mode')?.value || 'auto';
    const previewTimer = $('sb-prev-timer')?.value || 'primary';

    const params = new URLSearchParams();
    if (previewMode !== 'auto') params.set('mode', previewMode);
    if (previewTimer !== 'primary') params.set('timer', previewTimer);
    if (theme.layout !== 'grid') params.set('layout', theme.layout);
    if (theme.preset !== 'dark') params.set('theme', theme.preset);
    if (theme.layout === 'grid' && (vb?.hasToken(theme.columns) || theme.columns > 0)) params.set('columns', theme.columns);
    if (vb?.hasToken(theme.scale) || theme.scale !== 1.0) params.set('scale', theme.scale);
    if (!theme.showHeader) params.set('header', '0');
    if (theme.titleText && (vb?.hasToken(theme.titleText) || theme.titleText !== 'Subathon Rules')) params.set('title', theme.titleText);
    if (vb && typeof vb.applyToParams === 'function') {
        vb.applyToParams(params, 'subathon');
    }

    const qs = params.toString();
    const obsUrl = `${location.origin}/overlays/subathon-rules.html${qs ? `?${qs}` : ''}`;
    const previewUrl = `${location.origin}/overlays/subathon-rules.html?preview=1${qs ? `&${qs}` : ''}${state.sbPreviewSample ? '&sample=1' : ''}`;

    if ($('sb-studio-obs-url')) $('sb-studio-obs-url').textContent = obsUrl;
    if ($('sb-studio-open-url')) $('sb-studio-open-url').href = previewUrl;

    const iframe = $('subathon-preview-iframe');
    if (iframe?.contentWindow) {
        iframe.contentWindow.postMessage({
            type: 'subathon:preview-config',
            theme,
            sample: state.sbPreviewSample,
            mode: previewMode,
            timer: previewTimer
        }, '*');
    }
}

export function renderSubathonHistory(history) {
    const el = $('sb-history-list');
    if (!el) return;
    if (!history || !history.length) {
        el.innerHTML = '<div style="color:var(--text-muted);">No subathon events recorded yet.</div>';
        return;
    }
    el.innerHTML = history.slice(0, 25).map(item => {
        const timeStr = item.timestamp ? new Date(item.timestamp).toLocaleTimeString() : '';
        const deltaStr = window.SubathonMath
            ? window.SubathonMath.formatDurationSeconds(item.deltaSeconds, { signed: true })
            : (item.deltaSeconds >= 0 ? `+${formatDuration(item.deltaSeconds)}` : `-${formatDuration(Math.abs(item.deltaSeconds))}`);
        const statusStyle = item.undone ? 'text-decoration:line-through; opacity:0.5;' : '';
        const slotTag = item.timerSlot === 'secondary' ? ' <span class="pill">Timer B</span>' : '';
        return `
            <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; border-bottom:1px solid var(--bg-raised); padding:0.25rem 0; ${statusStyle}">
                <span><span style="color:var(--text-muted); font-family:monospace;">${timeStr}</span> <b>${esc(item.user)}</b> · ${esc(item.label || item.type)}${slotTag}</span>
                <span style="font-weight:700; white-space:nowrap; color:${item.deltaSeconds >= 0 ? 'var(--success)' : 'var(--danger, #f87171)'}">${esc(deltaStr)}${item.multiplier > 1 ? ` (${item.multiplier}x)` : ''}</span>
            </div>`;
    }).join('');
}

export async function saveSubathonSettings() {
    if (!state.subathonData) return;
    const slot = getActiveTimerSlot();
    const slotPatch = collectSlotProfilePatch();
    const payload = {
        enabled: $('subathon-active')?.checked === true,
        pollTimerEvents: {
            subs: $('sb-pte-subs')?.checked !== false,
            follows: $('sb-pte-follows')?.checked !== false,
            raids: $('sb-pte-raids')?.checked !== false,
            channelPoints: $('sb-pte-cp')?.checked !== false
        },
        timers: {
            [slot]: slotPatch
        }
    };

    try {
        const data = await api('/api/subathon', jsonBody('PUT', payload));
        state.subathonData.config = data.config;
        if (data.rulesSummary) state.subathonData.rulesSummary = data.rulesSummary;
        renderSubathon();
        toast(`Saved ${slot === 'secondary' ? 'Timer B' : 'Subathon Timer'} settings`);
    } catch (err) {
        toast(err.message, 'error');
    }
}

export function initSubathon() {
    $('tab-btn-timers')?.addEventListener('click', () => switchTimersTab('timers'));
    $('tab-btn-subathon')?.addEventListener('click', () => switchTimersTab('subathon'));

    window.addEventListener('hashchange', () => {
        const hash = location.hash.replace('#', '');
        if (hash === 'subathon') switchTimersTab('subathon');
        else if (hash === 'timers') switchTimersTab('timers');
    });

    $('sb-subnav-automation')?.addEventListener('click', () => switchSubathonView('automation'));
    $('sb-subnav-poll')?.addEventListener('click', () => switchSubathonView('poll'));
    $('sb-subnav-appearance')?.addEventListener('click', () => switchSubathonView('appearance'));

    // Mode switcher buttons
    $('sb-mode-timer')?.addEventListener('click', async () => {
        try {
            await api('/api/subathon/mode', jsonBody('POST', { mode: 'timer' }));
            toast('Switched to Timer Mode');
            loadSubathon();
        } catch (err) { toast(err.message, 'error'); }
    });
    $('sb-mode-poll')?.addEventListener('click', async () => {
        try {
            await api('/api/subathon/mode', jsonBody('POST', { mode: 'poll' }));
            toast('Switched to Poll Mode (donations/bits route to Subathon Poll)');
            loadSubathon();
        } catch (err) { toast(err.message, 'error'); }
    });

    window.addEventListener('resize', () => {
        if ($('sb-view-appearance') && !$('sb-view-appearance').hidden) {
            applySubathonViewportScale();
        }
    });

    $('sb-prev-btn-bg')?.addEventListener('click', toggleSubathonBackdrop);
    $('sb-prev-btn-sample')?.addEventListener('click', toggleSubathonSample);
    $('sb-prev-mode')?.addEventListener('change', syncStudioToPreview);
    $('sb-prev-timer')?.addEventListener('change', syncStudioToPreview);

    document.querySelectorAll('#sb-view-appearance .preset-chip-btn[data-w]').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('#sb-view-appearance .preset-chip-btn[data-w]').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            state.sbPreviewWidth = parseInt(btn.dataset.w, 10);
            state.sbPreviewHeight = parseInt(btn.dataset.h, 10);
            if (btn.dataset.layout && $('sb-cfg-layout')) {
                $('sb-cfg-layout').value = btn.dataset.layout;
            }
            applySubathonViewportScale();
            syncStudioToPreview();
        });
    });

    bindColorPair('sb-cfg-card-bg-picker', 'sb-cfg-card-bg');
    bindColorPair('sb-cfg-card-border-picker', 'sb-cfg-card-border');
    bindColorPair('sb-cfg-accent-picker', 'sb-cfg-accent');
    bindColorPair('sb-cfg-text-color-picker', 'sb-cfg-text-color');
    bindColorPair('sb-cfg-text-muted-picker', 'sb-cfg-text-muted');

    $('sb-cfg-card-radius')?.addEventListener('input', e => {
        if ($('sb-cfg-card-radius-val')) $('sb-cfg-card-radius-val').textContent = `${e.target.value}px`;
        syncStudioToPreview();
    });

    $('sb-cfg-scale')?.addEventListener('input', e => {
        if ($('sb-cfg-scale-val')) $('sb-cfg-scale-val').textContent = `${parseFloat(e.target.value).toFixed(2)}×`;
        syncStudioToPreview();
    });

    setupSizeSelect('sb-cfg-header-size', 'sb-cfg-header-size-custom');
    setupSizeSelect('sb-cfg-value-size', 'sb-cfg-value-size-custom');

    $('sb-cfg-preset')?.addEventListener('change', e => {
        const def = SUBATHON_THEME_PRESETS[e.target.value];
        if (def) {
            if ($('sb-cfg-card-bg')) $('sb-cfg-card-bg').value = def.cardBackground;
            if (/^#[0-9a-f]{6}$/i.test(def.cardBackground) && $('sb-cfg-card-bg-picker')) $('sb-cfg-card-bg-picker').value = def.cardBackground;
            if ($('sb-cfg-card-border')) $('sb-cfg-card-border').value = def.cardBorder;
            if (/^#[0-9a-f]{6}$/i.test(def.cardBorder) && $('sb-cfg-card-border-picker')) $('sb-cfg-card-border-picker').value = def.cardBorder;
            if ($('sb-cfg-card-radius')) $('sb-cfg-card-radius').value = def.cardRadius;
            if ($('sb-cfg-card-radius-val')) $('sb-cfg-card-radius-val').textContent = `${def.cardRadius}px`;
            if ($('sb-cfg-accent')) $('sb-cfg-accent').value = def.accentColor;
            if ($('sb-cfg-accent-picker')) $('sb-cfg-accent-picker').value = def.accentColor;
            if ($('sb-cfg-text-color')) $('sb-cfg-text-color').value = def.textColor;
            if ($('sb-cfg-text-color-picker')) $('sb-cfg-text-color-picker').value = def.textColor;
            if ($('sb-cfg-text-muted')) $('sb-cfg-text-muted').value = def.textMuted;
            if (def.fontFamily !== undefined && $('sb-cfg-font')) $('sb-cfg-font').value = def.fontFamily;
        }
        syncStudioToPreview();
    });

    [
        'sb-cfg-preset', 'sb-cfg-layout', 'sb-cfg-columns', 'sb-cfg-show-header',
        'sb-cfg-show-total', 'sb-cfg-show-boost-banner', 'sb-cfg-show-decay', 'sb-cfg-show-caps',
        'sb-cfg-header-font', 'sb-cfg-font', 'sb-cfg-value-weight', 'sb-cfg-show-icons', 'sb-cfg-show-notes',
        'sb-cfg-show-subs', 'sb-cfg-show-donations', 'sb-cfg-show-bits', 'sb-cfg-show-follows', 'sb-cfg-show-raids', 'sb-cfg-show-subtract'
    ].forEach(id => {
        $(id)?.addEventListener('change', syncStudioToPreview);
    });
    $('sb-cfg-title-text')?.addEventListener('input', syncStudioToPreview);

    $('sb-studio-copy-url')?.addEventListener('click', () => {
        const url = $('sb-studio-obs-url')?.textContent;
        if (url) navigator.clipboard.writeText(url).then(() => toast('OBS overlay URL copied!'));
    });

    $('sb-save-theme-btn')?.addEventListener('click', async () => {
        const theme = collectStudioTheme();
        try {
            await api('/api/subathon', jsonBody('PUT', { theme }));
            if (state.subathonData?.config) state.subathonData.config.theme = theme;
            toast('Subathon appearance settings saved');
            syncStudioToPreview();
        } catch (err) { toast(err.message, 'error'); }
    });

    $('sb-reset-theme-btn')?.addEventListener('click', async () => {
        if (!await StreamPulse.confirm('Reset Theme', 'Reset subathon rules appearance to default StreamPulse Navy theme?', { danger: false })) return;
        window.WizardVariableBinder?.resetAll?.();
        renderStudioTheme(SUBATHON_THEME_PRESETS.dark);
        try {
            await api('/api/subathon', jsonBody('PUT', { theme: SUBATHON_THEME_PRESETS.dark }));
            if (state.subathonData?.config) state.subathonData.config.theme = SUBATHON_THEME_PRESETS.dark;
            toast('Subathon appearance reset to defaults');
        } catch (err) { toast(err.message, 'error'); }
    });

    $('sb-save-btn')?.addEventListener('click', saveSubathonSettings);

    // Sticky Command Bar: Automation quick-toggle + Contextual Save Changes
    $('subathon-active')?.addEventListener('change', () => {
        $('sb-power-pill')?.classList.toggle('is-on', $('subathon-active').checked);
        setSubathonDirty(true);
    });

    const handleCmdSave = async () => {
        if (currentSubathonView === 'poll') {
            await savePollSettings();
            setSubathonDirty(false);
        } else if (currentSubathonView === 'appearance') {
            $('sb-save-theme-btn')?.click();
            setSubathonDirty(false);
        } else {
            await saveSubathonSettings();
        }
    };
    $('sb-cmd-save-btn')?.addEventListener('click', handleCmdSave);

    // Mark dirty on edits in Timer Math or Poll views (excluding simulator inputs)
    const markDirtyIfEditable = e => {
        const id = e.target?.id || '';
        if (id.startsWith('sb-sim-') || id === 'sb-poll-preset-select' || id.startsWith('hh-')) return;
        setSubathonDirty(true);
    };
    $('sb-view-automation')?.addEventListener('input', markDirtyIfEditable);
    $('sb-view-automation')?.addEventListener('change', markDirtyIfEditable);
    $('sb-view-poll')?.addEventListener('input', markDirtyIfEditable);
    $('sb-view-poll')?.addEventListener('change', markDirtyIfEditable);

    $('hh-start')?.addEventListener('click', async () => {
        const factor = parseFloat($('hh-factor').value) || 2.0;
        const minutes = parseInt($('hh-minutes').value, 10) || 60;
        try {
            await api('/api/subathon/multiplier', jsonBody('POST', { factor, minutes }));
            toast(`Started ${factor}x Boost Period for ${minutes} min`);
            loadSubathon();
        } catch (err) { toast(err.message, 'error'); }
    });

    $('hh-end')?.addEventListener('click', async () => {
        try {
            await api('/api/subathon/clear_multiplier', { method: 'POST' });
            toast('Boost Period ended');
            loadSubathon();
        } catch (err) { toast(err.message, 'error'); }
    });

    $('sb-undo-btn')?.addEventListener('click', async () => {
        try {
            const data = await api('/api/subathon/undo', { method: 'POST' });
            toast(`Undone: ${data.undone?.label || 'last event'}`);
            loadSubathon();
        } catch (err) { toast(err.message, 'error'); }
    });

    $('sb-reset-stats-btn')?.addEventListener('click', async () => {
        if (!await StreamPulse.confirm('Reset Stats', 'Reset total subathon statistics and event history to zero?', { danger: true, confirmText: 'Reset' })) return;
        try {
            await api('/api/subathon/reset_stats', { method: 'POST' });
            toast('Subathon stats reset');
            loadSubathon();
        } catch (err) { toast(err.message, 'error'); }
    });

    initSubathonMathUI({ onSaved: loadSubathon });
    initSubathonPollUI({ onReload: loadSubathon });

    // Live-recompute simulator on any form edit inside Timer Math pane
    $('sb-view-automation')?.addEventListener('input', renderEffectiveMathPreview);

    try {
        const savedSubview = localStorage.getItem('subathon-subview');
        if (savedSubview === 'appearance' || savedSubview === 'poll') {
            switchSubathonView(savedSubview);
        }
    } catch (_) {}

    if (window.WizardVariableBinder) {
        window.WizardVariableBinder.mount({
            storageKey: 'streampulse_subathon_overlay_vars_v1',
            onChange: () => syncStudioToPreview(),
            bindings: [
                { id: 'sb-cfg-scale', param: 'scale', kind: 'number', label: 'Subathon Font Scale', overlays: ['subathon'] },
                { id: 'sb-cfg-title-text', param: 'title', kind: 'text', label: 'Subathon Header Title', overlays: ['subathon'] },
                { id: 'sb-cfg-header-size-custom', param: 'headerSize', kind: 'number', label: 'Subathon Header Font Size', overlays: ['subathon'] },
                { id: 'sb-cfg-header-font', param: 'headerFont', kind: 'font', label: 'Subathon Header Font', overlays: ['subathon'] },
                { id: 'sb-cfg-card-bg', param: 'cardBg', kind: 'color', label: 'Subathon Card Background', overlays: ['subathon'] },
                { id: 'sb-cfg-card-border', param: 'cardBorder', kind: 'color', label: 'Subathon Card Border', overlays: ['subathon'] },
                { id: 'sb-cfg-card-radius', param: 'radius', kind: 'number', label: 'Subathon Card Radius (px)', overlays: ['subathon'] },
                { id: 'sb-cfg-accent', param: 'accent', kind: 'color', label: 'Subathon Accent Color', overlays: ['subathon'] },
                { id: 'sb-cfg-font', param: 'font', kind: 'font', label: 'Subathon Body Font', overlays: ['subathon'] },
                { id: 'sb-cfg-value-size-custom', param: 'valueSize', kind: 'number', label: 'Subathon Rate Value Font Size', overlays: ['subathon'] },
                { id: 'sb-cfg-value-weight', param: 'valueWeight', kind: 'number', label: 'Subathon Rate Value Weight', overlays: ['subathon'] },
                { id: 'sb-cfg-text-color', param: 'text', kind: 'color', label: 'Subathon Primary Text Color', overlays: ['subathon'] },
                { id: 'sb-cfg-text-muted', param: 'muted', kind: 'color', label: 'Subathon Muted Text Color', overlays: ['subathon'] }
            ]
        });
    }
}
