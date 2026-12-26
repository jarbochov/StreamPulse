import { displaySourceFields, displaySourceSummary, updateDisplaySource, MEMBER_FILTER_OP_OPTIONS, relatedFieldChoices, resolveMemberSourceParentSet } from './display-source.js';
import { createTableDesigner, defaultTable, tableFieldOptions } from './table-designer.js';
import { createBadgeDesigner } from './badge-designer.js';
import { createCounterDesigner, defaultCounter } from './counter-designer.js';
import { createMeterDesigner, defaultMeter } from './meter-designer.js';
import { createTickerDesigner, defaultTicker } from './ticker-designer.js';
import { createBingoDesigner, defaultBingo } from './bingo-designer.js';
import { createChecklistDesigner, defaultChecklist } from './checklist-designer.js';
import { createCarouselDesigner, defaultCarousel } from './carousel-designer.js';
import { createCountdownDesigner, defaultCountdown } from './countdown-designer.js';
import { createSpeakerBadgeDesigner, defaultSpeakerBadge } from './speaker-badge-designer.js';
import { broadcastPropForKind, createBroadcastDesigner, defaultBroadcastConfig, isBroadcastKind } from './broadcast-designers.js';
import { createThemeManager } from './theme-manager.js';
import { defaultImageGroupConfig } from './badge-model.js';
import { badgeVisualControls, bindBadgeControls, pickBadgeAsset, uploadBadgeAsset } from './badge-controls.js';
import { setDisplayFormContext, refreshBoundDisplayNumbers, rowScopeOptionsHtml } from './display-form.js';
import { createLegacySurfaceDesigner } from './legacy-surface-designer.js';

const $ = selector => document.querySelector(selector);
const libraryView = $('#display-library');
const builderView = $('#display-builder');
const alertBox = $('#display-alert');
const KIND_LABELS = {
    inventory: 'Inventory',
    table: 'Table',
    badge: 'Badge',
    'speaker-badge': 'Speaker Badge',
    counter: 'Counter & Pips',
    meter: 'Meter & Gauge',
    ticker: 'News Ticker',
    bingo: 'Bingo Card',
    checklist: 'Checklist',
    carousel: 'Showcase Carousel',
    countdown: 'Escalating Countdown',
    'lower-third': 'Lower-Third / Chyron',
    'quote-card': 'Featured Quote Card',
    'status-bug': 'Broadcast Status Bug',
    leaderboard: 'Leaderboard',
    'score-bug': 'Score Bug / Match HUD',
    'kpi-strip': 'Live Stat / KPI Strip',
    splits: 'Splits / Segments',
    timeline: 'Run-of-Show Timeline',
    comparison: 'Head-to-Head Compare',
    clock: 'Clock & Date'
};
const ALL_KINDS = Object.keys(KIND_LABELS);
const NO_CATALOG_KINDS = new Set([
    'counter', 'meter', 'ticker', 'bingo', 'checklist', 'carousel', 'countdown', 'speaker-badge',
    'lower-third', 'quote-card', 'status-bug', 'leaderboard', 'score-bug', 'kpi-strip', 'splits', 'timeline', 'comparison', 'clock'
]);
const BROADCAST_PREVIEW_DIMS = {
    'lower-third': [680, 140],
    'quote-card': [580, 260],
    'status-bug': [360, 76],
    leaderboard: [480, 380],
    'score-bug': [620, 110],
    'kpi-strip': [640, 120],
    splits: [380, 380],
    timeline: [760, 160],
    comparison: [580, 340],
    clock: [520, 180]
};
const BROADCAST_INTROS = {
    'lower-third': 'Design broadcast-grade animated lower-thirds and chyrons with cue queues, transitions, and 1-click Operator & Companion firing.',
    'quote-card': 'Showcase viewer Q&A, featured quotes, or editorial callouts with smooth transitions and Variable Set or cue-queue control.',
    'status-bug': 'Build multi-state corner status pills with live indicators, optional broadcast clocks, or bound select Variables.',
    leaderboard: 'Auto-sorted live standings driven by any numeric Variable Set field with podium highlights and proportional bars.',
    'score-bug': 'Compact TV-style match bar with Side A vs B, Best-Of series pips, round labels, and instant Operator / Companion controls.',
    'kpi-strip': 'Combine multiple live Variables, Timers, and templates into one unified broadcast telemetry strip.',
    splits: 'Track speedrun or segment splits against PB/best times with color-coded ahead, behind, and gold split deltas.',
    timeline: 'Display your live Run-of-Show with completed, active, and upcoming segments synced from Operator Mode or Companion.',
    comparison: 'Compare two Variable Set entries side-by-side with opposing numeric stat bars and automatic winner highlights.',
    clock: 'Build customizable digital, analog SVG watch, or hybrid broadcast clocks with timezone, locale, date verbosity, and colon animations.'
};
const PREVIEW_KEY = 'streampulse:display-library:preview';
const defaults = () => ({
    id: '', name: 'Inventory display', kind: 'inventory', catalogId: '', imageField: 'image', labelField: 'name',
    layout: { mode: 'flow', columns: 6, cellWidth: 80, cellHeight: 92, gap: 8, sectionGap: 16 },
    style: {
        background: '#10182700', cellBackground: '#182338cc', color: '#eef4ff', borderColor: '#ffffff22',
        borderWidth: 1, radius: 8, padding: 12, fontSize: 12, fontFamily: 'sans-serif', fontWeight: '400',
        inactiveOpacity: 0.3, showLabels: true, showLevels: false, showOwner: false, showSectionTitles: true
    },
    sections: [{ id: 'section_1', title: '', items: [] }]
});
const BACKDROP_PRESETS = { checker: '#111827', dark: '#0b101d', light: '#e2e8f0', chroma: '#00b140' };
const BROADCAST_FONTS = [
    ['sans-serif', 'System Sans-Serif'],
    ["'Inter', sans-serif", 'Inter'],
    ["'Montserrat', sans-serif", 'Montserrat'],
    ["'Oswald', sans-serif", 'Oswald'],
    ["'Roboto', sans-serif", 'Roboto'],
    ["'Poppins', sans-serif", 'Poppins'],
    ["'Bebas Neue', sans-serif", 'Bebas Neue'],
    ["'Rajdhani', sans-serif", 'Rajdhani'],
    ["'Orbitron', sans-serif", 'Orbitron'],
    ["'JetBrains Mono', monospace", 'JetBrains Mono'],
    ['Arial, sans-serif', 'Arial'],
    ['Georgia, serif', 'Georgia'],
    ['Impact, sans-serif', 'Impact'],
    ['monospace', 'Monospace']
];
const isColorVarToken = value => {
    const clean = String(value || '').trim();
    if (!clean) return false;
    if (window.OverlayShared?.isColorVarExpression) return window.OverlayShared.isColorVarExpression(clean);
    return /^\{\{?\s*var\.[a-z0-9_.-]+(?:\|[^}]*)?\s*\}?\}$/i.test(clean)
        || /^var:[a-z0-9_.-]+(?:\|[^\s]*)?$/i.test(clean);
};
const isHexColor = value => /^#[a-f\d]{6}(?:[a-f\d]{2})?$/i.test(String(value || '').trim());
const state = {
    displays: [], themes: [], defaultThemeId: '', audioInputs: [], usageCounts: {}, sets: [], variables: [], timers: {}, palettes: [], scheduleFeed: null, scheduleRundown: null, ontimeEnabled: false, csvTables: {}, csvAssets: [], csvStatus: '', csvWarning: false, draft: null, baseline: '', previewBinding: null,
    previewBackdrop: 'checker', previewResolution: 'native', dragged: null, previewFrame: 0, loaded: false, busy: false,
    libraryFilter: 'all', libraryUsage: 'all', librarySort: 'name', libraryLayout: 'cards', builderView: 'design', counterPreviewDelta: 0,
    carouselPreviewIndex: 0, carouselPreviewPaused: false, speakerSimulateSpeaking: false, broadcastPreviewState: {},
    countdownPreviewMode: 'simulate', countdownPreviewRemainingMs: 600000, countdownPreviewPlaying: false, countdownPreviewSpeed: 1, countdownPreviewTimer: 0,
    bingoPreviewStamped: new Set(), checklistPreviewChecked: new Set(), badgePreviewHidden: new Set(), badgePreviewOrder: null, pendingPreviewRedraw: false, pendingLibraryRefresh: false, pendingModuleRender: false
};
const tableSourceDrafts = new WeakMap();
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const clone = value => JSON.parse(JSON.stringify(value));
const catalogSet = () => state.sets.find(set => set.id === state.draft?.catalogId);
const allItems = () => catalogSet()?.roster || [];
const itemById = id => allItems().find(item => item.id === id);
const sectionById = id => state.draft.sections.find(section => section.id === id);
const itemName = item => String(item?.values?.[state.draft?.labelField] ?? item?.label ?? 'Unnamed item');
const itemImage = item => String(item?.values?.[state.draft?.imageField] ?? '');
const totalItems = () => state.draft?.sections.reduce((sum, section) => sum + section.items.length, 0) || 0;
const displayPreviewId = () => state.draft.id || 'display-preview-draft';
let csvPreviewTimer = 0, csvPreviewDebounce = 0, csvHeaderRemap = null;
const csvPreviewStatus = { variableDisplays: [], csvTables: {} };

async function refreshCsvAssets() {
    try {
        const response = await fetch('/api/custom-overlays/assets', { cache: 'no-store' });
        if (!response.ok) throw new Error('Could not load Asset Library');
        state.csvAssets = (await response.json()).filter(asset => /\.csv$/i.test(asset.name));
        if (state.draft?.table?.sourceMode === 'csv' && state.draft.table.csv?.mode === 'library') renderCatalogControls();
    } catch (error) { showAlert(error.message); }
}

async function refreshCsvPreview() {
    const draft = state.draft;
    if (!draft || builderView.hidden || draft.kind !== 'table' || draft.table?.sourceMode !== 'csv') return;
    const id = displayPreviewId();
    const source = { ...draft.table.csv };
    csvPreviewStatus.variableDisplays = [{ ...draft, id, table: { ...draft.table, csv: source } }];
    const changed = await window.OverlayShared.refreshCsvTables(csvPreviewStatus, [{ type: 'data-display', display: { displayId: id } }]);
    if (state.draft !== draft || draft.table?.sourceMode !== 'csv' || JSON.stringify(draft.table.csv) !== JSON.stringify(source)) return;
    const data = csvPreviewStatus.csvTables[id];
    state.csvTables = { ...csvPreviewStatus.csvTables };
    const error = window.OverlayShared.csvSourceError(source, csvPreviewStatus);
    state.csvWarning = Boolean(error || data?.truncated);
    state.csvStatus = !source.path ? 'Choose a CSV file to select columns.'
        : error ? `${error}${data ? ' Showing the last successfully loaded rows.' : ''}`
        : data ? `${data.rows.length} ${data.rows.length === 1 ? 'row' : 'rows'}, ${data.fields.length} ${data.fields.length === 1 ? 'column' : 'columns'} loaded.${data.truncated ? ' CSV exceeds the 2,000-row or 100-column limit; extra data is omitted.' : ''}`
        : 'No CSV data loaded.';
    const status = $('#csv-status');
    if (status) {
        status.textContent = state.csvStatus;
        status.classList.toggle('csv-source-warning', state.csvWarning);
    }
    if (data && csvHeaderRemap) {
        const mapping = new Map(csvHeaderRemap.map((field, index) => [field.key, data.fields[index]]));
        for (const column of draft.table.columns) {
            const replacement = mapping.get(column.key);
            if (replacement) {
                if (column.label === csvHeaderRemap.find(field => field.key === column.key)?.label) column.label = replacement.label;
                column.key = replacement.key;
            }
        }
        for (const filter of draft.table.memberFilters || []) if (mapping.get(filter.field)) filter.field = mapping.get(filter.field).key;
        if (mapping.get(draft.table.sortKey)) draft.table.sortKey = mapping.get(draft.table.sortKey).key;
        csvHeaderRemap = null;
        markDirty();
    }
    if (data && !draft.table.columns.length && data.fields.length) {
        draft.table.columns = data.fields.slice(0, 12).map(field => ({ key: field.key, label: field.label, width: 1, type: 'text', align: 'left' }));
        markDirty();
    }
    if (changed) {
        if (!$('#table-design-controls').contains(document.activeElement)) tableDesigner.render();
        schedulePreview();
    }
}

function syncCsvPreviewTimer() {
    const active = !document.hidden && !builderView.hidden && state.draft?.kind === 'table' && state.draft.table?.sourceMode === 'csv';
    if (!active && csvPreviewTimer) { clearInterval(csvPreviewTimer); csvPreviewTimer = 0; }
    if (active && !csvPreviewTimer) {
        void refreshCsvPreview();
        csvPreviewTimer = setInterval(() => { void refreshCsvPreview(); }, 3000);
    }
}
setDisplayFormContext(() => state.draft?.kind === 'badge' ? { badge: state.draft.badge, variables: state.variables, sets: state.sets, catalogId: state.draft.catalogId } : null);
const tableDesigner = createTableDesigner($('#table-design-controls'), {
    getDraft: () => state.draft, getSets: () => state.sets, getRundown: () => state.scheduleRundown,
    getCsv: () => state.csvTables[displayPreviewId()],
    onChange: () => { markDirty(); schedulePreview(); }
});
const openFontPicker = ({ onSelect }) => window.PlaceholderPicker?.open({
    filter: 'font',
    getStatus: () => ({ customVars: state.variables, variableSets: state.sets }),
    onPick: (token, meta) => onSelect(meta?.raw ? token : `{{${token}}}`)
});
const legacySurfaceDesigner = createLegacySurfaceDesigner($('#legacy-surface-controls'), {
    getDraft: () => state.draft,
    onChange: () => { markDirty(); schedulePreview(); },
    pickColor: openBadgeColorPicker,
    pickFont: openFontPicker
});
const counterDesigner = createCounterDesigner($('#counter-design-controls'), $('#counter-appearance-controls'), {
    getDraft: () => state.draft, getSets: () => state.sets, getVariables: () => state.variables,
    onChange: () => { markDirty(); renderPreviewControls(); renderVariableTextFormats(); schedulePreview(); },
    pickColor: openBadgeColorPicker,
    pickFont: openFontPicker
});
const meterDesigner = createMeterDesigner($('#meter-design-controls'), $('#meter-appearance-controls'), {
    getDraft: () => state.draft, getSets: () => state.sets, getVariables: () => state.variables,
    onChange: () => { markDirty(); renderPreviewControls(); renderVariableTextFormats(); schedulePreview(); },
    pickColor: openBadgeColorPicker,
    pickFont: openFontPicker
});
const tickerDesigner = createTickerDesigner($('#ticker-design-controls'), $('#ticker-appearance-controls'), {
    getDraft: () => state.draft, getSets: () => state.sets, getVariables: () => state.variables,
    getRundown: () => state.scheduleRundown, getOntimeEnabled: () => state.ontimeEnabled, onScheduleSource: () => { void refreshScheduleRundown(); },
    onChange: () => { markDirty(); renderPreviewControls(); renderVariableTextFormats(); schedulePreview(); },
    pickColor: openBadgeColorPicker,
    pickFont: openFontPicker
});
const bingoDesigner = createBingoDesigner($('#bingo-design-controls'), $('#bingo-appearance-controls'), {
    getDraft: () => state.draft, getSets: () => state.sets, getVariables: () => state.variables,
    onChange: () => { markDirty(); renderPreviewControls(); renderVariableTextFormats(); schedulePreview(); },
    pickColor: openBadgeColorPicker,
    pickFont: openFontPicker
});
const checklistDesigner = createChecklistDesigner($('#checklist-design-controls'), $('#checklist-appearance-controls'), {
    getDraft: () => state.draft, getSets: () => state.sets, getVariables: () => state.variables,
    onChange: () => { markDirty(); renderPreviewControls(); renderVariableTextFormats(); schedulePreview(); },
    pickColor: openBadgeColorPicker,
    pickFont: openFontPicker
});
const carouselDesigner = createCarouselDesigner($('#carousel-design-controls'), $('#carousel-appearance-controls'), {
    getDraft: () => state.draft, getSets: () => state.sets, getDisplays: () => state.displays,
    getRundown: () => state.scheduleRundown, getOntimeEnabled: () => state.ontimeEnabled, onScheduleSource: () => { void refreshScheduleRundown(); },
    onChange: () => { markDirty(); renderPreviewControls(); renderVariableTextFormats(); schedulePreview(); },
    onPreviewSlide: idx => {
        state.carouselPreviewIndex = Math.max(0, Number(idx) || 0);
        schedulePreview();
    },
    pickColor: openBadgeColorPicker,
    pickFont: openFontPicker,
    pickAsset: pickBadgeAsset
});
const countdownDesigner = createCountdownDesigner($('#countdown-design-controls'), $('#countdown-appearance-controls'), {
    getDraft: () => state.draft,
    getTimers: () => state.timers,
    getPalettes: () => state.palettes,
    onChange: () => {
        markDirty();
        syncCountdownScrubberRange();
        schedulePreview();
    },
    onPreviewTime: remainingMs => {
        stopCountdownPreviewSim();
        state.countdownPreviewMode = 'simulate';
        state.countdownPreviewRemainingMs = Math.max(0, Number(remainingMs) || 0);
        updateCountdownScrubberReadout();
        schedulePreview();
    },
    pickAsset: pickBadgeAsset,
    pickFont: openFontPicker,
    pickColor: openBadgeColorPicker
});
const badgeDesigner = createBadgeDesigner($('#badge-designer'), {
    getDraft: () => state.draft, getStatus: () => ({ variableSets: state.sets, customVars: state.variables }),
    onChange: () => { markDirty(); schedulePreview(); },
    visualControls: (element, helpers) => badgeVisualControls(element, helpers, state.sets, state.draft.catalogId),
    bindControls: (root, primary, render) => bindBadgeControls(root, primary, render, () => { markDirty(); schedulePreview(); }, async file => {
        try { await uploadBadgeAsset(file); } catch (error) { showAlert(error.message); }
    }, () => ({ customVars: state.variables, variableSets: state.sets }), openBadgeColorPicker),
    pickAsset: pickBadgeAsset,
    pickColor: openBadgeColorPicker
});
function openBadgeColorPicker({ onSelect, allowMember = true }) {
    const setObj = catalogSet();
    const roster = setObj?.roster || [];
    const fields = allowMember ? (setObj?.fields || []) : [];
    const memberColorFields = [];
    for (const field of fields) {
        if (field.type === 'color') {
            const sample = roster.map(r => String(r?.values?.[field.key] || '').trim()).find(Boolean) || '';
            memberColorFields.push({ key: field.key, label: field.label || field.key, sample });
        } else if (field.type === 'select' && Array.isArray(field.options) && field.options.some(o => o?.color)) {
            const sampleOpt = field.options.find(o => o?.color);
            memberColorFields.push({ key: `${field.key}.color`, label: `${field.label || field.key} (option color)`, sample: sampleOpt?.color || '' });
        }
    }
    window.PlaceholderPicker?.open({
        filter: 'color', memberColorFields,
        getStatus: () => ({ customVars: state.variables, variableSets: state.sets }),
        onPick: (token, meta) => onSelect(meta?.raw ? token : `{{${token}}}`)
    });
}

function showAlert(message, kind = 'error') {
    alertBox.textContent = message;
    alertBox.dataset.kind = kind;
    alertBox.hidden = !message;
    if (message) window.scrollTo({ top: 0, behavior: 'smooth' });
}

function clearAlert() {
    alertBox.hidden = true;
    alertBox.textContent = '';
}

async function request(url, options = {}) {
    const response = await fetch(url, {
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
        ...options
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
    return data;
}

const speakerBadgeDesigner = createSpeakerBadgeDesigner($('#speaker-badge-design-controls'), $('#speaker-badge-appearance-controls'), {
    getDraft: () => state.draft,
    getAudioInputs: () => state.audioInputs,
    getSimulateSpeaking: () => state.speakerSimulateSpeaking,
    setSimulateSpeaking: next => { state.speakerSimulateSpeaking = Boolean(next); },
    pickAsset: pickBadgeAsset,
    onChange: () => { markDirty(); schedulePreview(); }
});
const broadcastDesigner = createBroadcastDesigner($('#broadcast-design-controls'), $('#broadcast-appearance-controls'), {
    getDraft: () => state.draft,
    getSets: () => state.sets,
    getVariables: () => state.variables,
    getTimers: () => state.timers,
    getRundown: () => state.scheduleRundown,
    getOntimeEnabled: () => state.ontimeEnabled,
    onScheduleSource: () => { void refreshScheduleRundown(); },
    onChange: () => { markDirty(); renderVariableTextFormats(); schedulePreview(); },
    pickColor: openBadgeColorPicker,
    pickFont: openFontPicker
});
const themeManager = createThemeManager({
    getThemes: () => state.themes,
    getDefaultThemeId: () => state.defaultThemeId,
    getDisplays: () => state.displays,
    request,
    styledConfirm: (t, m, o) => styledConfirm(t, m, o),
    pickColor: openBadgeColorPicker,
    pickFont: openFontPicker,
    onThemesChanged: async res => {
        if (Array.isArray(res?.themes)) state.themes = res.themes;
        if (typeof res?.defaultThemeId === 'string') state.defaultThemeId = res.defaultThemeId;
        updateThemesCountPill();
        if (state.draft && !builderView.hidden) {
            renderBuilderThemeBar();
            schedulePreview();
        } else {
            renderLibrary();
        }
    }
});

function updateThemesCountPill() {
    const pill = $('#themes-count-pill');
    if (pill) pill.textContent = String(state.themes.length);
}

function renderBuilderThemeBar() {
    const bar = $('#builder-theme-bar');
    if (!bar || !state.draft) return;
    const themeId = state.draft.themeId || '';
    const linked = themeId ? state.themes.find(t => t.id === themeId) : null;
    const overrideCount = Array.isArray(state.draft.themeOverrides) ? state.draft.themeOverrides.length : 0;
    const borderKeys = ['borderColor', 'borderWidth', 'borderStyle', 'borderGlow', 'borderAnimation', 'radius'];
    const basicKeys = ['fontFamily', 'background', 'color', ...borderKeys];
    const gradientKeys = ['bgGradientTo', 'bgGradientType', 'bgGradientAngle', 'bgGradientAnimate'];
    const kind = state.draft.kind;
    const supported = kind === 'inventory' || kind === 'table' ? [...basicKeys, 'bgMode', ...gradientKeys, 'surface', 'fontWeight', 'accent', 'blur', 'shadow']
        : kind === 'badge' || kind === 'speaker-badge' ? [...basicKeys, 'bgMode', ...gradientKeys, 'fontWeight', 'blur', ...(kind === 'speaker-badge' ? ['shadow', 'accent', 'accentSecondary'] : [])]
            : kind === 'countdown' ? [...basicKeys, 'bgMode', ...gradientKeys, 'fontWeight', 'blur', 'shadow']
                : kind === 'carousel' ? [...basicKeys, 'bgMode', ...gradientKeys, 'fontWeight', 'mutedColor', 'accent', 'shadow', 'blur']
                    : ['counter', 'meter', 'bingo', 'checklist'].includes(kind) ? [...basicKeys, 'bgMode', ...gradientKeys, 'fontWeight', 'blur', 'shadow', 'surface', ...(kind === 'bingo' ? [] : ['mutedColor']), 'accent', 'accentSecondary']
                        : kind === 'ticker' ? [...basicKeys, 'bgMode', ...gradientKeys, 'fontWeight', 'blur', 'shadow', 'accent']
                            : (window.OverlayShared?.THEME_OVERRIDE_KEYS || []);
    const labels = {
        fontFamily: 'Font family', fontWeight: 'Font weight', bgMode: 'Background mode',
        background: 'Background color', bgGradientTo: 'Gradient end color', bgGradientType: 'Gradient type',
        bgGradientAngle: 'Gradient angle', bgGradientAnimate: 'Gradient animation', surface: 'Surface color',
        color: 'Text color', mutedColor: 'Muted text', accent: 'Accent', accentSecondary: 'Secondary accent',
        borderColor: 'Border color', borderWidth: 'Border width', borderStyle: 'Border style',
        borderGlow: 'Border glow', borderAnimation: 'Border animation', radius: 'Corner radius',
        shadow: 'Shadow', blur: 'Blur'
    };
    bar.innerHTML = `
        <div class="dl-builder-theme-left">
            <span class="dl-builder-theme-label">Shared Theme</span>
            <select id="builder-theme-select" class="input select" style="min-width:190px;max-width:260px;" aria-label="Shared Display Theme">
                <option value="">None (Custom styling)</option>
                ${state.themes.map(t => `<option value="${esc(t.id)}"${t.id === themeId ? ' selected' : ''}>${esc(t.name)}${t.id === state.defaultThemeId ? ' (Default)' : ''}</option>`).join('')}
            </select>
            ${linked ? `<span class="display-muted" style="font-size:.76rem;">Live-linked${overrideCount ? ` · ${overrideCount} override${overrideCount === 1 ? '' : 's'}` : ''}</span>` : ''}
        </div>
        <div class="dl-builder-theme-actions">
            ${linked ? '<button type="button" class="btn btn-sm" data-builder-theme-act="detach" title="Copy theme colors &amp; fonts into this display and unlink">Apply &amp; Detach</button>' : ''}
            ${linked && overrideCount ? '<button type="button" class="btn btn-sm" data-builder-theme-act="reset-overrides">Reset Overrides</button>' : ''}
            <button type="button" class="btn btn-sm" data-builder-theme-act="manage">${linked ? 'Edit Theme' : 'Manage Themes'}</button>
        </div>
        ${linked ? `<details class="dl-theme-overrides"><summary>Display-specific overrides</summary>
            <p class="display-muted">Selected properties use this display’s own settings instead of the shared theme.</p>
            <div class="dl-theme-override-grid">${supported.map(key => `<label><input type="checkbox" data-theme-override="${key}"${state.draft.themeOverrides?.includes(key) ? ' checked' : ''}> ${esc(labels[key] || key)}</label>`).join('')}</div>
        </details>` : ''}
    `;
}

async function loadLibrary() {
    const [library, variables, timersRes, palettesRes, obsAudioRes, schedRes, ontimeStatus] = await Promise.all([
        request('/api/variable-displays'),
        request('/api/variables'),
        request('/api/timers').catch(() => ({ timers: {} })),
        request('/api/palettes').catch(() => ({ palettes: [] })),
        request('/api/obs-layout/source-slots/obs-catalog').catch(() => ({ audioInputs: [] })),
        request('/api/schedule/feed').catch(() => ({ schedule: null })),
        request('/api/ontime/status').catch(() => ({ enabled: false }))
    ]);
    state.displays = Array.isArray(library.displays) ? library.displays : [];
    state.themes = Array.isArray(library.themes) ? library.themes : [];
    state.defaultThemeId = typeof library.defaultThemeId === 'string' ? library.defaultThemeId : '';
    state.audioInputs = Array.isArray(obsAudioRes?.audioInputs)
        ? obsAudioRes.audioInputs.map(a => (typeof a === 'string' ? a : a?.inputName)).filter(Boolean)
        : [];
    state.usageCounts = library.usageCounts && typeof library.usageCounts === 'object' ? library.usageCounts : {};
    state.sets = Array.isArray(variables.sets) ? variables.sets : [];
    state.variables = Array.isArray(variables.variables) ? variables.variables : [];
    state.timers = timersRes?.timers && typeof timersRes.timers === 'object' ? timersRes.timers : {};
    state.palettes = Array.isArray(palettesRes?.palettes) ? palettesRes.palettes : (Array.isArray(palettesRes) ? palettesRes : []);
    state.scheduleFeed = schedRes?.schedule || null;
    state.ontimeEnabled = ontimeStatus?.enabled === true;
    state.scheduleRundown = state.ontimeEnabled
        ? (await request('/api/ontime/rundown').catch(() => ({ rundown: null }))).rundown || null
        : null;
    state.loaded = true;
    updateThemesCountPill();
    await window.OverlayShared?.loadAssetFonts?.();
    renderLibrary();
}

async function refreshScheduleRundown() {
    if (!state.ontimeEnabled) {
        state.scheduleRundown = null;
        return;
    }
    try {
        const result = await request('/api/ontime/rundown');
        if (!state.ontimeEnabled) return;
        state.scheduleRundown = result.rundown || null;
        if (!builderView.hidden && (state.draft?.table?.sourceMode === 'schedule' || state.draft?.ticker?.sourceMode === 'schedule' || state.draft?.carousel?.sourceMode === 'schedule' || state.draft?.timeline?.sourceMode === 'ontime' || state.draft?.lowerThird?.sourceMode === 'schedule' || state.draft?.quoteCard?.sourceMode === 'schedule')) {
            if (state.draft.kind === 'table') { renderCatalogControls(); tableDesigner.render(); }
            if (state.draft.kind === 'ticker') tickerDesigner.render();
            if (state.draft.kind === 'carousel') carouselDesigner.render();
            if (['lower-third', 'quote-card'].includes(state.draft.kind)) broadcastDesigner.render();
            schedulePreview();
        }
    } catch {
        state.scheduleRundown = null;
        if (state.draft?.kind === 'table' && state.draft.table?.sourceMode === 'schedule') renderCatalogControls();
    }
}

function displaySummary(display) {
    const set = state.sets.find(candidate => candidate.id === display.catalogId);
    const items = (display.sections || []).reduce((count, section) => count + (section.items || []).length, 0);
    const columnCount = display.table?.columns?.length || 0, fieldCount = display.badge?.imageGroup?.fields?.length || 0;
    if (display.kind === 'table') return [display.table?.sourceMode === 'manual' ? 'Manual rows' : display.table?.sourceMode === 'schedule' ? 'Ontime schedule' : display.table?.sourceMode === 'csv' ? 'CSV file' : set?.name || 'Catalog unavailable', `${columnCount} ${columnCount === 1 ? 'column' : 'columns'}`, 'Table'];
    if (display.kind === 'badge') return [set?.name || 'Catalog unavailable', `${fieldCount} ${fieldCount === 1 ? 'field' : 'fields'}`, 'Badge / strip'];
    if (display.kind === 'counter') {
        const c = display.counter || {};
        const styleLabel = c.style === 'tally-chalk' ? 'Tally (Chalk)' : c.style ? c.style.charAt(0).toUpperCase() + c.style.slice(1) : 'Pips';
        if (c.sourceMode === 'set') return [set?.name || 'Set unavailable', c.valueField || 'Auto field', styleLabel];
        const varCount = (c.variables || []).length;
        return [`${varCount} ${varCount === 1 ? 'counter' : 'counters'}`, styleLabel, c.capMode === 'custom' ? `Cap ${c.customCap}` : c.capMode === 'none' ? 'Uncapped' : 'Auto cap'];
    }
    if (display.kind === 'meter') {
        const m = display.meter || {};
        const styleLabel = m.style === 'ring' ? 'Radial Ring' : m.style === 'segmented' ? 'Segmented' : m.style === 'vertical' ? 'Vertical' : 'HP Bar';
        if (m.sourceMode === 'set') return [set?.name || 'Set unavailable', m.valueField || 'Auto field', styleLabel];
        const varCount = (m.variables || []).length;
        return [`${varCount} ${varCount === 1 ? 'meter' : 'meters'}`, styleLabel];
    }
    if (display.kind === 'ticker') {
        const t = display.ticker || {};
        return [t.sourceMode === 'set' ? (set?.name || 'Set unavailable') : (t.listVariable || 'No list'), t.badgeText || 'News Ticker'];
    }
    if (display.kind === 'bingo') {
        const b = display.bingo || {};
        return [`${b.size || 5}×${b.size || 5} Bingo`, b.stampStyle || 'dauber'];
    }
    if (display.kind === 'checklist') {
        const cl = display.checklist || {};
        const count = cl.sourceMode === 'variables' ? (cl.variables || []).length : cl.sourceMode === 'set' ? (set?.roster?.length || 0) : (cl.items || []).length;
        return [cl.title || 'Checklist', `${count} ${count === 1 ? 'item' : 'items'}`];
    }
    if (display.kind === 'carousel') {
        const cr = display.carousel || {};
        const count = cr.sourceMode === 'set' ? (set?.roster?.length || 0) : (cr.slides || []).length;
        return [`${count} ${count === 1 ? 'slide' : 'slides'}`, cr.layout || 'horizontal'];
    }
    if (display.kind === 'countdown') {
        const cd = display.countdown || {};
        const boundTimer = cd.timerId ? state.timers?.[cd.timerId] : null;
        return [boundTimer?.name || cd.timerId || 'Any timer (?timer=)', `${(cd.stages || []).length || 3} stages`, cd.digitAnimation || 'slide-down'];
    }
    if (display.kind === 'speaker-badge') {
        const sb = display.speakerBadge || {};
        return [sb.profile?.name || 'Host', `OBS: ${sb.audio?.inputName || 'Mic/Aux'}`, 'Speaker Badge'];
    }
    if (display.kind === 'lower-third') {
        const cfg = display.lowerThird || {};
        const setName = cfg.sourceMode === 'set' ? (state.sets.find(s => s.id === cfg.setId)?.name || 'No Variable Set') : `${(cfg.cues || []).length} ${(cfg.cues || []).length === 1 ? 'cue' : 'cues'}`;
        return [setName, cfg.layout || 'classic', cfg.transition || 'slide-left'];
    }
    if (display.kind === 'quote-card') {
        const cfg = display.quoteCard || {};
        const src = cfg.sourceMode === 'set' ? (state.sets.find(s => s.id === cfg.setId)?.name || 'No Variable Set') : `${(cfg.cues || []).length} ${(cfg.cues || []).length === 1 ? 'quote' : 'quotes'}`;
        return [src, cfg.layout || 'editorial'];
    }
    if (display.kind === 'status-bug') {
        const cfg = display.statusBug || {};
        const src = cfg.sourceMode === 'variable' ? (cfg.variableName || 'No variable') : `${(cfg.states || []).length} ${(cfg.states || []).length === 1 ? 'state' : 'states'}`;
        return [src, cfg.layout || 'pill', ...(cfg.showClock ? ['Clock'] : [])];
    }
    if (display.kind === 'leaderboard') {
        const cfg = display.leaderboard || {};
        const setName = state.sets.find(s => s.id === cfg.setId)?.name || 'Sample standings';
        return [setName, cfg.layout || 'list', `Top ${cfg.maxRows || 8}`];
    }
    if (display.kind === 'score-bug') {
        const cfg = display.scoreBug || {};
        return [`${cfg.sideA?.name || 'Side A'} vs ${cfg.sideB?.name || 'Side B'}`, cfg.layout || 'bar'];
    }
    if (display.kind === 'kpi-strip') {
        const cfg = display.kpiStrip || {};
        const count = (cfg.metrics || []).length;
        return [`${count} ${count === 1 ? 'metric' : 'metrics'}`, cfg.layout || 'row'];
    }
    if (display.kind === 'splits') {
        const cfg = display.splits || {};
        const count = (cfg.segments || []).length;
        return [cfg.title || 'Splits', `${count} ${count === 1 ? 'split' : 'splits'}`];
    }
    if (display.kind === 'timeline') {
        const cfg = display.timeline || {};
        const src = cfg.sourceMode === 'set' ? (state.sets.find(s => s.id === cfg.setId)?.name || 'No Variable Set') : `${(cfg.segments || []).length} ${(cfg.segments || []).length === 1 ? 'segment' : 'segments'}`;
        return [src, cfg.layout || 'horizontal'];
    }
    if (display.kind === 'comparison') {
        const cfg = display.comparison || {};
        const setName = state.sets.find(s => s.id === cfg.setId)?.name || 'Sample comparison';
        return [setName, cfg.layout || 'bars'];
    }
    if (display.kind === 'clock') {
        const cfg = display.clock || {};
        const modeLabel = cfg.mode === 'analog' ? 'Analog' : cfg.mode === 'analog-digital' ? 'Hybrid' : 'Digital';
        const tzLabel = cfg.timeZone && cfg.timeZone !== 'local' ? cfg.timeZone : 'Local time';
        return [modeLabel, tzLabel, cfg.hour12 === false ? '24h' : '12h'];
    }
    return [
        set?.name || 'Catalog unavailable',
        `${items} ${items === 1 ? 'item' : 'items'}`,
        `${display.sections?.length || 0} ${display.sections?.length === 1 ? 'section' : 'sections'}`,
        display.layout?.mode === 'fixed' ? 'Fixed slots' : 'Auto grid'
    ];
}

function cardIllustration(kind) {
    switch (kind) {
        case 'table': return '<div class="mini-table"><i></i><i></i><i></i><i></i></div>';
        case 'badge': return '<div class="mini-badge"><i></i><span><b></b><b></b></span></div>';
        case 'speaker-badge': return '<div class="mini-speaker"><i></i><span><b></b><b></b></span></div>';
        case 'counter': return '<div class="mini-counter"><i></i><i></i><i></i><i class="is-empty"></i><i class="is-empty"></i></div>';
        case 'meter': return '<div class="mini-meter"><i></i><i></i></div>';
        case 'ticker': return '<div class="mini-ticker"><b></b><i></i></div>';
        case 'bingo': return '<div class="mini-bingo"><i class="is-stamped"></i><i></i><i></i><i></i><i class="is-stamped"></i><i></i><i></i><i></i><i class="is-stamped"></i></div>';
        case 'checklist': return '<div class="mini-checklist"><i class="is-done"></i><i class="is-done"></i><i></i></div>';
        case 'carousel': return '<div class="mini-carousel"><div class="mini-carousel-card"></div><div class="mini-carousel-dots"><i class="is-active"></i><i></i><i></i></div></div>';
        case 'countdown': return '<div class="mini-carousel"><div class="mini-carousel-card" style="display:flex;align-items:center;justify-content:center;font-size:13px;letter-spacing:0.04em;color:var(--accent);">0:10</div></div>';
        case 'lower-third': return '<div class="mini-lower-third"><b></b><span><i></i><i></i></span></div>';
        case 'quote-card': return '<div class="mini-quote"><i></i><i></i><i></i></div>';
        case 'status-bug': return '<div class="mini-status-bug"><b></b><i></i></div>';
        case 'leaderboard': return '<div class="mini-leaderboard"><i></i><i></i><i></i></div>';
        case 'score-bug': return '<div class="mini-score-bug"><i></i><b></b><i></i></div>';
        case 'kpi-strip': return '<div class="mini-kpi"><i></i><i></i><i></i></div>';
        case 'splits': return '<div class="mini-splits"><i></i><i class="is-active"></i><i></i></div>';
        case 'timeline': return '<div class="mini-timeline"><i class="is-done"></i><i class="is-active"></i><i></i></div>';
        case 'comparison': return '<div class="mini-compare"><span><i></i><i></i></span><span><i></i><i></i></span><span><i></i><i></i></span></div>';
        case 'clock': return '<div class="mini-clock"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg><span>12:00</span></div>';
        default: return '<div class="mini-inventory"><i></i><i></i><i></i><i></i><i></i><i></i></div>';
    }
}

function obsUrlFor(id, binding = null) {
    const params = new URLSearchParams();
    params.set('id', id);
    if (binding && typeof binding === 'object') {
        if (binding.setId) params.set('set', binding.setId);
        if (binding.selector && binding.selector !== 'active') params.set('selector', binding.selector);
        if (Array.isArray(binding.path) && binding.path.length) params.set('path', binding.path.join(','));
        if (Array.isArray(binding.fields) && binding.fields.length) params.set('fields', binding.fields.join(','));
        if (binding.tracker) params.set('tracker', binding.tracker);
        if (binding.rows) params.set('rows', binding.rows);
        if (binding.variableName) params.set('var', binding.variableName);
    }
    return `${location.origin}/overlays/display.html?${params.toString()}`;
}

function operatorUrlFor(id) {
    return `${location.origin}/operator.html?dock=1&bare=1#display=${encodeURIComponent(id)}`;
}

async function copyToClipboard(text, label) {
    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
        } else {
            const area = document.createElement('textarea');
            area.value = text;
            area.setAttribute('readonly', '');
            area.style.position = 'fixed';
            area.style.opacity = '0';
            document.body.append(area);
            area.select();
            document.execCommand('copy');
            area.remove();
        }
        showAlert(`${label} copied to clipboard.`, 'success');
    } catch {
        showAlert(`Could not copy ${label.toLowerCase()}.`, 'error');
    }
}

function applyLibraryLayout() {
    $('#display-list').classList.toggle('is-list', state.libraryLayout === 'list');
    document.querySelectorAll('[data-library-layout]').forEach(button => {
        button.setAttribute('aria-pressed', String(button.dataset.libraryLayout === state.libraryLayout));
    });
}

function renderLibrary() {
    const query = $('#display-library-search').value.trim().toLowerCase();
    const filtered = state.displays.filter(display => {
        if (state.libraryFilter !== 'all' && (display.kind || 'inventory') !== state.libraryFilter) return false;
        const usage = state.usageCounts[display.id] || 0;
        if (state.libraryUsage === 'used' && !usage) return false;
        if (state.libraryUsage === 'unused' && usage > 0) return false;
        return !query || `${display.name} ${displaySummary(display).join(' ')}`.toLowerCase().includes(query);
    }).sort((a, b) => {
        if (state.librarySort === 'usage') {
            return (state.usageCounts[b.id] || 0) - (state.usageCounts[a.id] || 0)
                || (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' });
        }
        if (state.librarySort === 'kind') {
            return (a.kind || 'inventory').localeCompare(b.kind || 'inventory')
                || (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' });
        }
        return (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' });
    });
    const kindSelect = $('#display-kind-filter');
    if (kindSelect) kindSelect.value = state.libraryFilter;
    const usageSelect = $('#display-usage-filter');
    if (usageSelect) usageSelect.value = state.libraryUsage;
    const sortSelect = $('#display-sort');
    if (sortSelect) sortSelect.value = state.librarySort;
    $('#display-count').textContent = `${state.displays.length}`;
    const typesCountEl = $('#display-types-count');
    if (typesCountEl) typesCountEl.textContent = String(document.querySelectorAll('[data-new-kind]').length);
    const atLimit = state.displays.length >= 100;
    document.querySelectorAll('[data-new-kind]').forEach(button => { button.disabled = atLimit; });
    const importBtn = $('#import-display-btn');
    if (importBtn) importBtn.disabled = atLimit;
    if (!state.displays.length) {
        $('#display-list').innerHTML = `
            <div class="display-empty">
                <h3>Create your first reusable display</h3>
                <p>Your library is ready. Start with one of the display types above, then reuse the design in as many overlays as you need.</p>
                <button class="btn btn-primary" type="button" data-action="create">Create display</button>
                <p style="margin-top:14px">Need a catalog first? <a href="/placeholders.html#sets">Create a Variable Set</a>.</p>
            </div>`;
        return;
    }
    if (!filtered.length) {
        $('#display-list').innerHTML = '<div class="display-empty"><h3>No matching displays</h3><p>Try a different search or clear the filter.</p></div>';
        return;
    }
    $('#display-list').innerHTML = filtered.map(display => {
        const usage = state.usageCounts[display.id] || 0;
        const illustration = cardIllustration(display.kind);
        const linkedTheme = display.themeId ? state.themes.find(t => t.id === display.themeId) : null;
        const metaTags = displaySummary(display).map(value => `<span class="display-tag">${esc(value)}</span>`);
        if (linkedTheme) {
            metaTags.push(`<span class="display-tag">Theme: ${esc(linkedTheme.name)}</span>`);
        }
        if (usage) {
            metaTags.push(`<button type="button" class="display-tag display-usage-btn" data-action="show-dependencies" data-id="${esc(display.id)}" title="View overlay placements">Used in ${usage} ${usage === 1 ? 'overlay' : 'overlays'}</button>`);
        }
        return `
        <article class="display-list-card" data-display-kind="${esc(display.kind || 'inventory')}">
            <div class="display-card-illustration" aria-hidden="true">${illustration}</div>
            <div class="display-list-head">
                <h3>${esc(display.name)}</h3>
                <span class="display-tag">${esc(KIND_LABELS[display.kind] || 'Inventory')}</span>
            </div>
            <div class="display-list-meta">${metaTags.join('')}</div>
            <div class="display-list-actions">
                <button class="btn btn-sm btn-primary" type="button" data-action="edit" data-id="${esc(display.id)}">Edit</button>
                <details class="display-card-menu"><summary aria-label="More actions for ${esc(display.name)}"><svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg></summary><div><button type="button" data-action="copy-obs-url" data-id="${esc(display.id)}">Copy OBS URL</button><a href="${esc(operatorUrlFor(display.id))}" target="_blank" rel="noopener">Open in Operator</a><button type="button" data-action="copy-operator-url" data-id="${esc(display.id)}">Copy Operator Dock Link</button><hr><button type="button" data-action="export-json" data-id="${esc(display.id)}">Export JSON</button><button type="button" data-action="duplicate" data-id="${esc(display.id)}">Duplicate design</button><button type="button" data-action="delete" data-id="${esc(display.id)}">Delete design</button></div></details>
            </div>
        </article>`;
    }).join('');
}

function loadPreviewPreferences() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(PREVIEW_KEY) || '{}'); } catch { saved = {}; }
    const perId = saved[displayPreviewId()] || {};
    state.previewBackdrop = perId.backdrop || 'checker';
    state.previewResolution = perId.resolution || 'native';
    state.previewBinding = {
        displayId: displayPreviewId(), setId: '', selector: 'active', path: [], tracker: '', showMode: 'dim', rows: '', fields: [],
        ...(perId.binding || {})
    };
    state.previewBinding.displayId = displayPreviewId();
}

function applyPreviewBackdrop() {
    const stage = $('#display-preview');
    if (!stage) return;
    stage.classList.remove('is-checker', 'is-dark', 'is-light', 'is-chroma');
    const mode = state.previewBackdrop || 'checker';
    if (Object.hasOwn(BACKDROP_PRESETS, mode)) {
        stage.classList.add(`is-${mode}`);
        stage.style.backgroundColor = '';
    } else if (isHexColor(mode)) {
        stage.classList.add('is-checker');
        stage.style.backgroundColor = mode;
    } else {
        stage.classList.add('is-checker');
        stage.style.backgroundColor = '';
    }
    document.querySelectorAll('[data-preview-backdrop]').forEach(button => {
        button.setAttribute('aria-pressed', String(button.dataset.previewBackdrop === mode));
    });
    const input = $('#preview-backdrop');
    if (input && document.activeElement !== input) {
        input.value = BACKDROP_PRESETS[mode] || mode;
    }
}

function savePreviewPreferences() {
    try {
        const saved = JSON.parse(localStorage.getItem(PREVIEW_KEY) || '{}');
        saved[displayPreviewId()] = { backdrop: state.previewBackdrop, binding: state.previewBinding, resolution: state.previewResolution };
        localStorage.setItem(PREVIEW_KEY, JSON.stringify(saved));
    } catch { /* Private browsing can disable localStorage; preview remains available in memory. */ }
}

function markDirty() {
    const hasChanges = Boolean(state.draft && state.baseline && JSON.stringify(state.draft) !== state.baseline);
    const dirty = Boolean(state.draft && (!state.draft.id || hasChanges));
    $('#dirty-state').textContent = dirty ? 'Unsaved changes' : 'Saved';
    $('#dirty-state').classList.toggle('is-dirty', dirty);
    $('#save-display').disabled = state.busy;
    const revertBtn = $('#revert-display');
    if (revertBtn) revertBtn.disabled = state.busy || !hasChanges;
    const hasSavedId = Boolean(state.draft?.id);
    const copyObsBtn = $('#copy-obs-url');
    if (copyObsBtn) copyObsBtn.disabled = !hasSavedId;
    const openOpBtn = $('#open-operator');
    if (openOpBtn) {
        openOpBtn.href = hasSavedId ? operatorUrlFor(state.draft.id) : '#';
        openOpBtn.setAttribute('aria-disabled', String(!hasSavedId));
        openOpBtn.classList.toggle('is-disabled', !hasSavedId);
    }
    const copyOpBtn = $('#copy-operator-url');
    if (copyOpBtn) copyOpBtn.disabled = !hasSavedId;
    return dirty;
}

function stopCountdownPreviewSim() {
    if (state.countdownPreviewTimer) {
        clearInterval(state.countdownPreviewTimer);
        state.countdownPreviewTimer = 0;
    }
    state.countdownPreviewPlaying = false;
}

function updateCountdownScrubberReadout() {
    const readout = $('#countdown-preview-readout');
    const slider = $('#countdown-preview-scrubber');
    if (slider) slider.value = String(Math.max(0, Math.round(state.countdownPreviewRemainingMs / 100) / 10));
    if (!readout) return;
    if (state.countdownPreviewMode === 'live') {
        readout.textContent = 'Preview: Live bound timer';
        return;
    }
    const totalSec = Math.ceil(Math.max(0, state.countdownPreviewRemainingMs) / 1000);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    const speedTag = state.countdownPreviewPlaying ? ` (${state.countdownPreviewSpeed}×)` : '';
    readout.textContent = `Simulate: ${m > 0 ? `${m}:${String(s).padStart(2, '0')}` : `${s}s`}${speedTag}`;
}

function syncCountdownScrubberRange() {
    const slider = $('#countdown-preview-scrubber');
    const maxSec = Math.max(10, Number(state.draft?.countdown?.previewDurationSec) || 600);
    if (slider) {
        slider.max = String(maxSec);
        if (state.countdownPreviewRemainingMs > maxSec * 1000) {
            state.countdownPreviewRemainingMs = maxSec * 1000;
        }
    }
    updateCountdownScrubberReadout();
}

function startCountdownPreviewSim(speed = 1) {
    stopCountdownPreviewSim();
    const maxMs = Math.max(10000, (Number(state.draft?.countdown?.previewDurationSec) || 600) * 1000);
    if (state.countdownPreviewRemainingMs <= 0) state.countdownPreviewRemainingMs = maxMs;
    state.countdownPreviewSpeed = speed;
    state.countdownPreviewPlaying = true;
    let lastTick = performance.now();
    state.countdownPreviewTimer = setInterval(() => {
        if (document.hidden || state.draft?.kind !== 'countdown' || builderView.hidden) {
            stopCountdownPreviewSim();
            return;
        }
        const now = performance.now();
        const dt = Math.min(250, Math.max(0, now - lastTick));
        lastTick = now;
        state.countdownPreviewRemainingMs = Math.max(0, state.countdownPreviewRemainingMs - dt * state.countdownPreviewSpeed);
        updateCountdownScrubberReadout();
        schedulePreview();
        if (state.countdownPreviewRemainingMs <= 0) {
            stopCountdownPreviewSim();
            updateCountdownScrubberReadout();
        }
    }, 50);
}

async function styledConfirm(title, message, options = {}) {
    if (window.StreamPulse?.confirm) {
        return await window.StreamPulse.confirm(title, message, options);
    }
    return window.confirm(message);
}

async function confirmDiscard() {
    if (!state.draft || !markDirty()) return true;
    return await styledConfirm('Discard Unsaved Changes', 'Discard unsaved display changes?', { danger: true, confirmText: 'Discard' });
}

function beginDraft(display = defaults()) {
    state.draft = { ...defaults(), ...clone(display) };
    state.csvTables = {};
    state.csvStatus = '';
    state.csvWarning = false;
    csvHeaderRemap = null;
    state.counterPreviewDelta = 0;
    state.carouselPreviewIndex = 0;
    state.carouselPreviewPaused = false;
    const pauseBtn = document.querySelector('[data-carousel-preview="pause"]');
    if (pauseBtn) pauseBtn.textContent = 'Pause';
    state.bingoPreviewStamped = new Set();
    state.checklistPreviewChecked = new Set([0]);
    state.badgePreviewHidden = new Set();
    state.badgePreviewOrder = null;
    state.broadcastPreviewState = {};
    if (state.draft.kind === 'table') state.draft.table = { ...defaultTable(), ...state.draft.table };
    if (state.draft.kind === 'counter') state.draft.counter = { ...defaultCounter(), ...state.draft.counter };
    if (state.draft.kind === 'meter') state.draft.meter = { ...defaultMeter(), ...state.draft.meter };
    if (state.draft.kind === 'ticker') state.draft.ticker = { ...defaultTicker(), ...state.draft.ticker };
    if (state.draft.kind === 'bingo') state.draft.bingo = { ...defaultBingo(), ...state.draft.bingo };
    if (state.draft.kind === 'checklist') state.draft.checklist = { ...defaultChecklist(), ...state.draft.checklist };
    if (state.draft.kind === 'carousel') state.draft.carousel = { ...defaultCarousel(), ...state.draft.carousel };
    if (state.draft.kind === 'countdown') {
        state.draft.countdown = { ...defaultCountdown(), ...state.draft.countdown };
        stopCountdownPreviewSim();
        state.countdownPreviewMode = 'simulate';
        state.countdownPreviewRemainingMs = (Number(state.draft.countdown.previewDurationSec) || 600) * 1000;
        syncCountdownScrubberRange();
    }
    if (state.draft.kind === 'speaker-badge') {
        state.draft.speakerBadge = { ...defaultSpeakerBadge(), ...(state.draft.speakerBadge || {}) };
        state.speakerSimulateSpeaking = false;
    }
    if (isBroadcastKind(state.draft.kind)) {
        const prop = broadcastPropForKind(state.draft.kind);
        state.draft[prop] = { ...defaultBroadcastConfig(state.draft.kind), ...(state.draft[prop] || {}) };
    }
    if (state.draft.kind === 'badge') {
        const set = state.sets.find(set => set.id === state.draft.catalogId);
        state.draft.badge ||= {
            width: 640, height: 360,
            imageGroup: { ...defaultImageGroupConfig(set), fallbackMode: 'initials', showLabels: true, layout: 'cards', cardFrame: true, labelPosition: 'right', cardWidthMode: 'fixed', cardWidth: 280, shape: 'rounded', cardPaddingX: 12, cardPaddingY: 10 },
            style: { fontFamily: 'sans-serif', fontSize: 20, color: '#ffffff', fontWeight: '400' }, mediaFilter: {}
        };
        if (state.draft.badge.imageGroup.showLabels == null) state.draft.badge.imageGroup.showLabels = Boolean(state.draft.badge.imageGroup.fields?.length);
        for (const key of ['setId', 'filterMode', 'linkedSource', 'onlySelected', 'showMode']) delete state.draft.badge.imageGroup[key];
    }
    if (!state.draft.sections?.length) state.draft.sections = [{ id: 'section_1', title: '', items: [] }];
    state.baseline = JSON.stringify(state.draft);
    loadPreviewPreferences();
    libraryView.hidden = true;
    builderView.hidden = false;
    clearAlert();
    renderBuilder();
    if (state.draft.kind === 'table' && state.draft.table?.sourceMode === 'csv') void refreshCsvAssets();
    syncCsvPreviewTimer();
    history.replaceState(null, '', display.id ? `/variable-displays.html?id=${encodeURIComponent(display.id)}` : `/variable-displays.html?kind=${state.draft.kind}`);
    window.scrollTo(0, 0);
}

function openLibrary() {
    window.OverlayShared?.cleanupNode?.($('#display-preview'));
    state.draft = null;
    syncCsvPreviewTimer();
    libraryView.hidden = false;
    builderView.hidden = true;
    history.replaceState(null, '', '/variable-displays.html');
    clearAlert();
    renderLibrary();
}

function controlsForFields(fields, className = '') {
    return fields.map(field => {
        if (field.multiple) return `<fieldset class="control-field ${className}"><legend>${esc(field.label)}</legend>${field.options.map(([value, label]) => `<label><input type="checkbox" data-source-field value="${esc(value)}"${field.value.includes(value) ? ' checked' : ''}> ${esc(label)}</label>`).join('')}</fieldset>`;
        const control = `<select class="select input" data-source-path="${esc(field.path)}" aria-label="${esc(field.label)}">${field.options.map(([value, label]) => `<option value="${esc(value)}"${String(field.value ?? '') === String(value) ? ' selected' : ''}>${esc(label)}</option>`).join('')}</select>`;
        return `<div class="control-field ${className}"><label>${esc(field.label)}</label>${control}</div>`;
    }).join('');
}

function availableFields(kind) {
    const set = catalogSet();
    const seen = new Map((set?.fields || []).map(field => [field.key, field.label || field.key]));
    for (const item of set?.roster || []) {
        for (const key of Object.keys(item.values || {})) if (!seen.has(key)) seen.set(key, key);
    }
    const preferred = kind === 'image' ? ['image', 'icon', 'avatar', 'artwork'] : ['name', 'label', 'title'];
    const keys = [...seen.keys()].sort((a, b) => {
        const ai = preferred.indexOf(a), bi = preferred.indexOf(b);
        return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi) || a.localeCompare(b);
    });
    if (!keys.includes(kind === 'image' ? 'image' : 'name')) keys.unshift(kind === 'image' ? 'image' : 'name');
    return keys.map(key => [key, seen.get(key) || key]);
}

function draftMemberContainer() {
    if (!state.draft) return null;
    if (state.draft.kind === 'badge') {
        state.draft.badge ||= {};
        state.draft.badge.imageGroup ||= {};
        return state.draft.badge.imageGroup;
    }
    if (state.draft.kind === 'table') {
        state.draft.table ||= defaultTable();
        return state.draft.table;
    }
    return null;
}

function ensureMemberSource() {
    const box = draftMemberContainer();
    if (!box) return null;
    if (!box.memberSource || typeof box.memberSource !== 'object') {
        box.memberSource = { mode: 'catalog', setId: '', selector: 'active', path: [], fields: [], dedupe: true };
    }
    if (!Array.isArray(box.memberSource.path)) box.memberSource.path = [];
    if (!Array.isArray(box.memberSource.fields)) box.memberSource.fields = [];
    if (box.memberSource.dedupe === undefined) box.memberSource.dedupe = true;
    return box.memberSource;
}

function ensureMemberFilters() {
    const box = draftMemberContainer();
    if (!box) return [];
    if (!Array.isArray(box.memberFilters)) box.memberFilters = [];
    return box.memberFilters;
}

function memberSelectorOptions(set, current = 'active') {
    const opts = [['active', 'Active entry']];
    const count = Math.max(0, Number(set?.slotsCount) || Number(set?.slots?.length) || 0);
    for (let i = 1; i <= count; i++) {
        opts.push([`slot:${i}`, set?.slotNames?.[i - 1] || `Slot ${i}`]);
    }
    for (const entry of (set?.roster || [])) {
        opts.push([`entry:${entry.id}`, entry.label || entry.id]);
    }
    if (current && !opts.some(([v]) => v === current)) {
        opts.push([current, current]);
    }
    return opts;
}

function renderMemberSourceControls(kind) {
    const catalogId = state.draft.catalogId;
    if (!catalogId || (kind !== 'badge' && kind !== 'table')) return '';
    const box = kind === 'badge' ? state.draft.badge?.imageGroup : state.draft.table;
    const rawMs = box?.memberSource && typeof box.memberSource === 'object' ? box.memberSource : null;
    const ms = {
        mode: rawMs?.mode === 'linked' ? 'linked' : 'catalog',
        setId: rawMs?.setId || '',
        selector: rawMs?.selector || 'active',
        path: Array.isArray(rawMs?.path) ? rawMs.path : [],
        fields: Array.isArray(rawMs?.fields) ? rawMs.fields : [],
        dedupe: rawMs?.dedupe !== false,
        roleLabels: rawMs?.roleLabels === 'short' ? 'short' : 'full'
    };
    const filters = Array.isArray(box?.memberFilters) ? box.memberFilters : [];
    const mode = ms.mode;

    let modeHtml = '';
    if (mode === 'catalog') {
        const scopeBind = kind === 'badge' ? 'badge.imageGroup.rowScope' : 'table.rowScope';
        const scopeVal = box?.rowScope || 'all';
        modeHtml = `<div class="control-field"><label for="member-row-scope">Default ${kind === 'table' ? 'rows' : 'members'}</label>
            <select id="member-row-scope" class="select input" data-bind="${scopeBind}">${rowScopeOptionsHtml(scopeVal, { includeOrdered: kind === 'table' })}</select>
        </div>`;
    } else {
        const directParents = state.sets.filter(s => s && (s.fields || []).some(f => ['ref', 'ref_list'].includes(f.type) && f.targetSet === catalogId));
        const directIds = new Set(directParents.map(s => s.id));
        const otherParents = state.sets.filter(s => s && !directIds.has(s.id) && (s.fields || []).some(f => f.type === 'ref'));
        const rootParent = state.sets.find(s => s.id === ms.setId) || null;
        const resolvedParent = resolveMemberSourceParentSet(state.sets, ms);
        const linkingFields = (resolvedParent?.fields || []).filter(f => ['ref', 'ref_list'].includes(f.type) && f.targetSet === catalogId);

        let chainHtml = '';
        if (rootParent) {
            let cur = rootParent;
            const path = ms.path || [];
            for (let idx = 0; idx < Math.min(path.length + 1, 4); idx++) {
                const chosen = path[idx] || '';
                const intermediateRefs = (cur?.fields || []).filter(f => f.type === 'ref' && f.targetSet && f.targetSet !== catalogId && state.sets.some(s => s.id === f.targetSet));
                if (!intermediateRefs.length && !chosen) break;
                chainHtml += `<div class="control-field"><label for="ms-path-${idx}">${idx === 0 ? 'Follow linked role (optional)' : `Linked role · hop ${idx + 1}`}</label>
                    <select id="ms-path-${idx}" class="select input" data-ms-path-idx="${idx}">
                        <option value="">Stay on ${esc(cur?.name || 'this set')}</option>
                        ${intermediateRefs.map(f => `<option value="${esc(f.key)}"${chosen === f.key ? ' selected' : ''}>${esc(f.label || f.key)} → ${esc(state.sets.find(s => s.id === f.targetSet)?.name || f.targetSet)}</option>`).join('')}
                    </select>
                </div>`;
                if (!chosen) break;
                const refField = cur?.fields?.find(f => f.key === chosen && f.type === 'ref');
                cur = refField ? state.sets.find(s => s.id === refField.targetSet) : null;
                if (!cur) break;
            }
        }

        modeHtml = `
            <div class="control-field"><label for="ms-parent-set">Parent Variable Set</label>
                <select id="ms-parent-set" class="select input" data-ms-prop="setId">
                    <option value="">Choose a parent set…</option>
                    ${directParents.length ? `<optgroup label="Sets linking directly to this catalog">${directParents.map(s => {
                        const cnt = (s.fields || []).filter(f => ['ref', 'ref_list'].includes(f.type) && f.targetSet === catalogId).length;
                        return `<option value="${esc(s.id)}"${ms.setId === s.id ? ' selected' : ''}>${esc(s.name || s.id)} (${cnt} linking ${cnt === 1 ? 'field' : 'fields'})</option>`;
                    }).join('')}</optgroup>` : ''}
                    ${otherParents.length ? `<optgroup label="Other sets (multi-hop)">${otherParents.map(s => `<option value="${esc(s.id)}"${ms.setId === s.id ? ' selected' : ''}>${esc(s.name || s.id)}</option>`).join('')}</optgroup>` : ''}
                </select>
            </div>
            ${rootParent ? `
            <div class="control-field"><label for="ms-parent-selector">Parent Entry / Slot</label>
                <select id="ms-parent-selector" class="select input" data-ms-prop="selector">
                    ${memberSelectorOptions(rootParent, ms.selector || 'active').map(([val, lbl]) => `<option value="${esc(val)}"${(ms.selector || 'active') === val ? ' selected' : ''}>${esc(lbl)}</option>`).join('')}
                </select>
            </div>
            ${chainHtml}
            <fieldset class="control-field" style="grid-column:1/-1;border:1px solid var(--border);border-radius:8px;padding:10px 12px;">
                <legend style="font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:var(--text-muted);padding:0 6px;">Linked fields to include</legend>
                ${linkingFields.length ? `
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
                        <span class="display-muted" style="font-size:.78rem;">Pick exact roles (e.g. Player 1 only, or Players 1 &amp; 2). Leave all unchecked to include every field below.</span>
                        <div style="display:inline-flex;gap:6px;">
                            <button type="button" class="btn btn-sm" data-ms-act="select-all">Select all</button>
                            <button type="button" class="btn btn-sm" data-ms-act="clear-fields">Clear</button>
                        </div>
                    </div>
                    <div style="display:flex;gap:10px 14px;flex-wrap:wrap;">
                        ${linkingFields.map(f => `
                            <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;font-size:.86rem;">
                                <input type="checkbox" data-ms-field="${esc(f.key)}"${ms.fields.includes(f.key) ? ' checked' : ''}>
                                <span>${esc(f.label || f.key)}</span>
                            </label>
                        `).join('')}
                    </div>
                ` : `<p class="display-muted" style="margin:0;font-size:.82rem;">No fields on “${esc(resolvedParent?.name || rootParent.name)}” target this catalog yet. Add a Reference or Reference List field in Variable Sets, or follow an intermediate linked role above.</p>`}
            </fieldset>
            <div class="control-field toggle-field" style="grid-column:1/-1;">
                <input id="ms-dedupe" type="checkbox" data-ms-prop="dedupe"${ms.dedupe !== false ? ' checked' : ''}>
                <label for="ms-dedupe">Combine duplicate entries (merges <code>$role</code> labels, e.g. Player 1 · Host 1)</label>
            </div>
            ${kind === 'table' ? `<div class="control-field"><label for="ms-role-labels">Linked role labels</label>
                <select id="ms-role-labels" class="select input" data-ms-prop="roleLabels">
                    <option value="full"${ms.roleLabels === 'full' ? ' selected' : ''}>Full labels</option>
                    <option value="short"${ms.roleLabels === 'short' ? ' selected' : ''}>Short labels</option>
                </select>
                <span class="display-muted">Set optional short labels on the parent Variable Set's linked fields. Missing short labels use the full label.</span>
            </div>` : ''}` : ''}
        `;
    }

    const filterFieldChoices = relatedFieldChoices(state.sets, catalogId, ms, { includeLabel: true });
    const filterHtml = `
        <details class="sect" style="grid-column:1/-1;margin-top:4px;"${filters.length ? ' open' : ''}>
            <summary style="cursor:pointer;font-size:.86rem;font-weight:600;">Filter rules ${filters.length ? `(${filters.length} active)` : '(optional)'}</summary>
            <div style="display:flex;flex-direction:column;gap:8px;padding-top:10px;">
                ${filters.length ? filters.map((rule, idx) => {
                    const needsVal = rule.op !== 'empty' && rule.op !== 'not_empty';
                    const hasField = filterFieldChoices.some(c => c.key === rule.field);
                    return `<div style="display:grid;grid-template-columns:minmax(140px,1.2fr) minmax(130px,1fr) minmax(110px,1fr) auto;gap:8px;align-items:center;">
                        <select class="select input input-sm" data-mf-idx="${idx}" data-mf-prop="field" aria-label="Filter field ${idx + 1}">
                            ${filterFieldChoices.map(c => `<option value="${esc(c.key)}"${rule.field === c.key ? ' selected' : ''}>${esc(c.label)} (${esc(c.key)})</option>`).join('')}
                            ${hasField ? '' : `<option value="${esc(rule.field)}" selected>${esc(rule.field)}</option>`}
                        </select>
                        <select class="select input input-sm" data-mf-idx="${idx}" data-mf-prop="op" aria-label="Filter operator ${idx + 1}">
                            ${MEMBER_FILTER_OP_OPTIONS.map(([opVal, opLbl]) => `<option value="${esc(opVal)}"${rule.op === opVal ? ' selected' : ''}>${esc(opLbl)}</option>`).join('')}
                        </select>
                        <input class="input input-sm" type="text" maxlength="160" data-mf-idx="${idx}" data-mf-prop="value" value="${esc(rule.value || '')}" placeholder="${needsVal ? 'Match value…' : 'No value needed'}"${needsVal ? '' : ' disabled'} aria-label="Filter value ${idx + 1}">
                        <button type="button" class="btn btn-sm btn-danger" data-mf-del="${idx}" aria-label="Remove filter rule ${idx + 1}">Remove</button>
                    </div>`;
                }).join('') : '<p class="display-muted" style="margin:0;font-size:.82rem;">No filter rules yet. Filter by any catalog field, <code>$role</code>, <code>$parent.*</code>, or related reference field.</p>'}
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                    <button type="button" class="btn btn-sm" data-mf-add${filters.length >= 12 ? ' disabled' : ''}>+ Add filter rule</button>
                    <span class="display-muted" style="font-size:.76rem;">All active rules must match (AND).</span>
                </div>
            </div>
        </details>
    `;

    return `
        <div class="control-field"><label for="member-source-mode">Member source</label>
            <select id="member-source-mode" class="select input" data-ms-prop="mode">
                <option value="catalog"${mode === 'catalog' ? ' selected' : ''}>Direct from catalog</option>
                <option value="linked"${mode === 'linked' ? ' selected' : ''}>From linked Variable Set</option>
            </select>
        </div>
        ${modeHtml}
        ${kind === 'badge' ? filterHtml : ''}
    `;
}

function renderCatalogControls() {
    const currentSet = catalogSet();
    const kind = state.draft.kind, inventory = kind === 'inventory';
    const scheduleTable = kind === 'table' && state.draft.table?.sourceMode === 'schedule';
    const manualTable = kind === 'table' && state.draft.table?.sourceMode === 'manual';
    const csvTable = kind === 'table' && state.draft.table?.sourceMode === 'csv';
    const csv = state.draft.table?.csv || { mode: 'library', path: '', headers: true };
    $('#catalog-heading').textContent = kind === 'table' ? '1. Choose table source' : `1. Choose ${kind === 'badge' ? 'a member' : 'an item'} catalog`;
    $('#catalog-intro').textContent = inventory ? 'Arrange saved catalog items and explicitly configured tiers.' : kind === 'table' ? 'Choose the catalog, optional linked Variable Set source, and filter rules used by your table columns.' : 'Choose the catalog, optional linked Variable Set source, and filter rules used by badge text, images, and icons.';
    $('#preview-binding-help').textContent = inventory ? 'Reuse this inventory with a separate checklist tracker for each player or placement.' : kind === 'table' ? 'Override rows or linked source per placement/URL, or leave blank to use Step 1’s saved source.' : 'Override members or linked source per placement/URL, or leave blank to use Step 1’s saved source.';
    $('#placement-source-step').textContent = inventory ? 'Choose the player or owner entry and its checklist tracker.' : kind === 'table' ? 'Choose the live row scope or linked entries for this table placement.' : 'Choose the live members or linked source for this badge placement.';
    $('#appearance-description').textContent = inventory ? 'Item cells, labels and unselected states' : 'Column cells, table rows and labels';
    const fields = state.draft.catalogId ? currentSet?.fields || [] : [];
    const catalogs = state.sets.filter(set => Array.isArray(set.roster));
    $('#catalog-controls').innerHTML = `
        ${kind === 'table' ? `<div class="control-field"><label for="table-source">Table source</label>
            <select id="table-source" class="select input" data-bind="table.sourceMode">
                <option value="set"${scheduleTable || manualTable || csvTable ? '' : ' selected'}>Variable Set / Lineup</option>
                ${state.ontimeEnabled ? `<option value="schedule"${scheduleTable ? ' selected' : ''}>Ontime schedule</option>` : scheduleTable ? '<option value="schedule" selected disabled>Ontime schedule (disabled)</option>' : ''}
                <option value="manual"${manualTable ? ' selected' : ''}>Manual table</option>
                <option value="csv"${csvTable ? ' selected' : ''}>CSV file</option>
            </select></div>` : ''}
        ${manualTable ? '<p class="display-muted">Create columns and enter rows below. This table does not require a Variable Set.</p>' : ''}
        ${csvTable ? `<div class="control-field"><label for="csv-mode">CSV location</label><select id="csv-mode" class="select input" data-bind="table.csv.mode">
            <option value="library"${csv.mode === 'library' ? ' selected' : ''}>Asset Library</option><option value="file"${csv.mode === 'file' ? ' selected' : ''}>File on computer</option></select></div>
            ${csv.mode === 'library' ? `<div class="control-field"><label for="csv-asset">CSV asset</label><select id="csv-asset" class="select input" data-bind="table.csv.path"><option value="">Choose a CSV asset</option>${state.csvAssets.map(asset => `<option value="${esc(asset.url)}"${csv.path === asset.url ? ' selected' : ''}>${esc(asset.label || asset.name)}</option>`).join('')}${csv.path && !state.csvAssets.some(asset => asset.url === csv.path) ? `<option value="${esc(csv.path)}" selected>Current asset (unavailable)</option>` : ''}</select></div>
            <label class="control-field">Upload CSV<input type="file" accept=".csv,text/csv" data-csv-upload><span class="display-muted">Uploads a copy; re-upload after editing the original.</span></label>`
            : `<label class="control-field">File path<span class="display-color-pair"><input class="input" type="text" data-bind="table.csv.path" value="${esc(csv.path)}" placeholder="/path/to/table.csv"><button class="btn btn-sm" type="button" data-csv-browse>Browse…</button></span><span class="display-muted">Reads the file on the StreamPulse computer and refreshes it automatically.</span></label>`}
            <label class="control-field"><span><input type="checkbox" data-bind="table.csv.headers"${csv.headers !== false ? ' checked' : ''}> First row contains headers</span></label>
            <p class="display-muted${state.csvWarning ? ' csv-source-warning' : ''}" id="csv-status" role="status">${esc(state.csvStatus || 'Choose a CSV file to select columns.')}</p>` : ''}
        ${!scheduleTable && !manualTable && !csvTable ? `
        <div class="control-field"><label for="catalog-set">Variable Set catalog</label>
            <select id="catalog-set" class="select input" data-bind="catalogId">
                <option value="">Choose a catalog</option>${catalogs.map(set => { const count = (set.roster || []).length; return `<option value="${esc(set.id)}"${state.draft.catalogId === set.id ? ' selected' : ''}>${esc(set.name || 'Unnamed set')} · ${count} ${count === 1 ? (inventory ? 'item' : 'entry') : (inventory ? 'items' : 'entries')}</option>`; }).join('')}
            </select>
        </div>
        ${renderMemberSourceControls(kind)}
        ` : ''}
        ${state.draft.catalogId && state.draft.kind === 'inventory' ? `
        <div class="control-field"><label for="image-field">Item image field</label>
            <select id="image-field" class="select input" data-bind="imageField">${availableFields('image').map(([key, label]) => `<option value="${esc(key)}"${state.draft.imageField === key ? ' selected' : ''}>${esc(label)}</option>`).join('')}</select>
        </div>
        <div class="control-field"><label for="label-field">Item label field</label>
            <select id="label-field" class="select input" data-bind="labelField">${availableFields('label').map(([key, label]) => `<option value="${esc(key)}"${state.draft.labelField === key ? ' selected' : ''}>${esc(label)}</option>`).join('')}</select>
        </div>` : ''}
    `;
    if (csvTable) {
        $('#catalog-help').textContent = 'Select CSV columns and optional filters below. If a read fails, the last loaded rows remain visible until the overlay restarts.';
    } else if (manualTable) {
        $('#catalog-help').textContent = 'Enter and reorder your own rows below; no Variable Set is needed.';
    } else if (scheduleTable) {
        $('#catalog-help').textContent = !state.ontimeEnabled ? 'Ontime is disabled. Your saved source is preserved; enable Ontime in Config Editor to use it.'
            : state.scheduleRundown?.available
            ? 'Connected to the full Ontime rundown. Choose fields and the row range below.'
            : 'Waiting for an Ontime rundown. Enable and connect Ontime to select its custom and linked fields.';
    } else if (!state.sets.length) {
        $('#catalog-help').innerHTML = `No Variable Sets are available. <a href="/placeholders.html#sets">Create a catalog in Placeholders &amp; Variables</a>, then return here.`;
    } else if (currentSet && !currentSet.roster?.length) {
        $('#catalog-help').textContent = 'This catalog has no entries yet. Add entries to its roster before building a display.';
    } else if (currentSet) {
        const count = currentSet.roster.length;
        $('#catalog-help').textContent = `${count} ${count === 1 ? 'entry' : 'entries'} available. ${inventory ? 'Only saved fields and explicit tier data are used; missing images or labels stay blank.' : kind === 'table' ? 'Configure columns below; choose live rows independently in each placement.' : 'Configure the badge below; choose live members independently in each placement.'}`;
    } else {
        $('#catalog-help').textContent = fields.length ? `${fields.length} ${fields.length === 1 ? 'field' : 'fields'} available.` : `Choose a Variable Set containing the ${inventory ? 'items' : kind === 'table' ? 'rows' : 'members'} to display.`;
    }
}

function renderCatalogItems() {
    const search = $('#display-search').value.trim().toLowerCase();
    const added = new Set(state.draft.sections.flatMap(section => section.items.map(item => item.itemId)));
    const items = allItems().filter(item => `${itemName(item)} ${item.label || ''}`.toLowerCase().includes(search));
    $('#catalog-item-count').textContent = `${items.length} shown · ${added.size} added`;
    if (!catalogSet()) {
        $('#catalog-items').innerHTML = '<div class="section-placeholder">Choose a catalog to browse its items.</div>';
        return;
    }
    if (!items.length) {
        $('#catalog-items').innerHTML = '<div class="section-placeholder">No catalog items match this search.</div>';
        return;
    }
    $('#catalog-items').innerHTML = items.map(item => {
        const image = itemImage(item), alreadyAdded = added.has(item.id);
        const detail = item.tiers?.length ? `${item.tiers.length} configured ${item.tiers.length === 1 ? 'tier' : 'tiers'}` : 'Catalog item';
        return `<div class="catalog-item${alreadyAdded ? ' is-added' : ''}" draggable="${!alreadyAdded}" data-catalog-item="${esc(item.id)}" tabindex="${alreadyAdded ? '-1' : '0'}">
            ${image ? `<img src="${esc(image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span class="catalog-item-placeholder">No image</span>'}
            <div><div class="catalog-item-name" title="${esc(itemName(item))}">${esc(itemName(item))}</div><div class="catalog-item-detail">${esc(detail)}</div></div>
            <button type="button" class="btn btn-sm" data-action="add-item" data-item-id="${esc(item.id)}" aria-label="Add ${esc(itemName(item))}" ${alreadyAdded || totalItems() >= 60 ? 'disabled' : ''}>Add</button>
        </div>`;
    }).join('');
}

function renderFixedSlots(section) {
    if (state.draft.layout.mode !== 'fixed') return '';
    const maxCell = Math.max(-1, ...section.items.map(item => Number(item.cell) || 0));
    const cells = Math.min(256, Math.max(state.draft.layout.columns * 2, maxCell + 1));
    const occupied = new Map(section.items.map(item => [Number(item.cell), item]));
    const placeholders = Array.from({ length: cells }, (_, cell) => {
        const placement = occupied.get(cell);
        const item = placement && itemById(placement.itemId);
        return `<div class="fixed-slot${placement ? ' filled' : ''}" title="${placement ? `${cell}: ${esc(itemName(item))}` : `Empty slot ${cell}`}">${itemImage(item) ? `<img src="${esc(itemImage(item))}" alt="">` : placement ? esc(cell) : esc(cell)}</div>`;
    }).join('');
    return `<div class="fixed-slots" style="--slot-columns:${state.draft.layout.columns}" aria-label="Fixed slot map">${placeholders}</div>`;
}

const GRIP_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="5" r="1.5"/><circle cx="15" cy="5" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="9" cy="19" r="1.5"/><circle cx="15" cy="19" r="1.5"/></svg>';

function renderSections() {
    const options = state.draft.sections.map(section => ({
        id: section.id,
        html: `<option value="${esc(section.id)}">${esc(section.title || 'Untitled section')}</option>`
    }));
    $('#section-editor').innerHTML = state.draft.sections.map((section, sectionIndex) => `
        <article class="display-section" draggable="true" data-section="${esc(section.id)}">
            <div class="section-head">
                <span class="section-grip" title="Drag to reorder section" style="cursor:grab;display:inline-flex;align-items:center;color:var(--text-muted);flex-shrink:0;">${GRIP_SVG}</span>
                <input class="input" type="text" maxlength="80" placeholder="Section title (optional)" aria-label="Section ${sectionIndex + 1} title" data-section-title="${esc(section.id)}" value="${esc(section.title)}">
                <div class="section-actions">
                    <button class="btn btn-sm btn-danger" type="button" data-action="remove-section" data-section-id="${esc(section.id)}" aria-label="Remove section">Remove</button>
                </div>
            </div>
            <div class="section-items" data-drop-section="${esc(section.id)}" aria-label="Items in ${esc(section.title || 'untitled section')}">
                ${section.items.length ? section.items.map((placement, itemIndex) => {
                    const item = itemById(placement.itemId);
                    return `<div class="placed-item" draggable="true" data-placed-item="${esc(item?.id || placement.itemId)}" data-section-id="${esc(section.id)}">
                        <span class="placed-grip" title="Drag to reorder" style="cursor:grab;display:inline-flex;align-items:center;" aria-hidden="true">${GRIP_SVG}</span>
                        ${itemImage(item) ? `<img class="placed-thumb" src="${esc(itemImage(item))}" alt="" referrerpolicy="no-referrer">` : '<span class="placed-thumb-placeholder">No image</span>'}
                        <span class="placed-name" title="${esc(itemName(item))}">${esc(itemName(item))}</span>
                        ${state.draft.layout.mode === 'fixed' ? `<label class="sr-only" for="cell-${esc(section.id)}-${itemIndex}">Slot number</label><input id="cell-${esc(section.id)}-${itemIndex}" class="input input-sm placed-cell" type="number" min="0" max="255" step="1" value="${Number(placement.cell) || 0}" data-cell-section="${esc(section.id)}" data-cell-item="${esc(item?.id || placement.itemId)}">` : '<span class="display-tag">Flow</span>'}
                        <div class="placed-actions">
                            ${state.draft.sections.length > 1 ? `<label class="sr-only" for="move-${esc(section.id)}-${itemIndex}">Move ${esc(itemName(item))} to section</label><select id="move-${esc(section.id)}-${itemIndex}" class="select input input-sm" data-move-item="${esc(item?.id || placement.itemId)}" data-from-section="${esc(section.id)}"><option value="">Move to…</option>${options.filter(target => target.id !== section.id).map(target => target.html).join('')}</select>` : ''}
                            <button type="button" class="btn btn-sm btn-danger" data-action="remove-item" data-section-id="${esc(section.id)}" data-item-id="${esc(item?.id || placement.itemId)}" aria-label="Remove ${esc(itemName(item))}">Remove</button>
                        </div>
                    </div>`;
                }).join('') : '<div class="section-placeholder">Drop catalog items here or add them from the catalog above.</div>'}
            </div>
            ${renderFixedSlots(section)}
        </article>`).join('');
}

const layoutFields = [
    ['columns', 'Columns', 1, 16, 1], ['cellWidth', 'Cell width', 24, 300, 1],
    ['cellHeight', 'Cell height', 24, 360, 1], ['gap', 'Cell gap', 0, 80, 1], ['sectionGap', 'Section gap', 0, 100, 1]
];
const appearanceNumeric = [
    ['borderWidth', 'Cell border width', 0, 12, .5], ['radius', 'Cell corner radius', 0, 100, 1],
    ['padding', 'Content padding', 0, 100, 1], ['fontSize', 'Label font size', 8, 60, 1],
    ['inactiveOpacity', 'Unselected item opacity', 0, 1, .05]
];
const appearanceColors = [
    ['background', 'Container background'], ['cellBackground', 'Cell background'], ['color', 'Label text color'], ['borderColor', 'Cell border color']
];

function appearanceFontOptions(current) {
    const value = String(current || 'sans-serif');
    const seen = new Set(BROADCAST_FONTS.map(([v]) => v));
    const google = (window.OverlayShared?.GOOGLE_FONTS || [])
        .map(name => [`'${name}', sans-serif`, name])
        .filter(([v]) => !seen.has(v));
    const all = [...BROADCAST_FONTS, ...google];
    const matched = all.some(([v]) => v === value);
    return [
        ...all.map(([v, label]) => `<option value="${esc(v)}"${v === value ? ' selected' : ''}>${esc(label)}</option>`),
        `<option value="__custom__"${matched ? '' : ' selected'}>Custom…</option>`
    ].join('');
}

function numericControl(name, label, value, min, max, step, group = 'layout') {
    return `<div class="control-field"><label for="control-${group}-${name}">${esc(label)}</label><input id="control-${group}-${name}" class="input" type="number" min="${min}" max="${max}" step="${step}" value="${esc(value)}" data-bind="${group}.${name}"></div>`;
}

function checkboxControl(name, label) {
    return `<div class="control-field toggle-field"><input id="style-${name}" type="checkbox" data-bind="style.${name}" ${state.draft.style[name] ? 'checked' : ''}><label for="style-${name}">${esc(label)}</label></div>`;
}

function renderLayoutControls() {
    $('#layout-controls').innerHTML = `
        <div class="control-field"><span class="control-label">Layout mode</span>
            <div class="tabs-nav" role="group" aria-label="Inventory layout">
                <button class="tab-btn${state.draft.layout.mode === 'flow' ? ' active' : ''}" type="button" data-action="layout-mode" data-mode="flow" aria-pressed="${state.draft.layout.mode === 'flow'}">Auto grid</button>
                <button class="tab-btn${state.draft.layout.mode === 'fixed' ? ' active' : ''}" type="button" data-action="layout-mode" data-mode="fixed" aria-pressed="${state.draft.layout.mode === 'fixed'}">Fixed slots</button>
            </div>
        </div>
        ${layoutFields.map(([name, label, min, max, step]) => numericControl(name, label, state.draft.layout[name], min, max, step)).join('')}
    `;
    const style = state.draft.style;
    const fontVal = style.fontFamily || 'sans-serif';
    const surfaceMode = style.bgMode || 'solid';
    const colorFields = appearanceColors.filter(([name]) => name !== 'background' || surfaceMode !== 'transparent');
    if (surfaceMode === 'gradient') colorFields.push(['bgGradientTo', 'Gradient end color']);
    if (style.shadow === 'glow') colorFields.push(['accent', 'Shadow glow color']);
    const selectStyle = (name, label, options, value) => `<div class="control-field"><label for="style-${name}">${esc(label)}</label><select id="style-${name}" class="select input" data-bind="style.${name}">${options.map(([key, text]) => `<option value="${esc(key)}"${key === value ? ' selected' : ''}>${esc(text)}</option>`).join('')}</select></div>`;
    $('#appearance-controls').innerHTML = `
        ${selectStyle('bgMode', 'Background mode', [['solid', 'Solid'], ['gradient', 'Gradient'], ['transparent', 'Transparent']], surfaceMode)}
        ${colorFields.map(([name, label]) => {
            const raw = String(style[name] || (name === 'bgGradientTo' ? '#1e1b4be6' : name === 'accent' ? '#38bdf8' : ''));
            const pickerHex = isHexColor(raw) ? raw.slice(0, 7) : '#101827';
            const isBound = isColorVarToken(raw);
            return `<div class="control-field"><label for="style-${name}">${label}</label><span class="display-color-pair"><input type="color" data-bind="style.${name}" value="${esc(pickerHex)}" aria-label="${label} picker"><input id="style-${name}" class="input" type="text" maxlength="80" placeholder="#RRGGBBAA, transparent or {var.NAME}" value="${esc(raw)}" data-bind="style.${name}"><button type="button" class="btn btn-sm counter-var-btn${isBound ? ' active' : ''}" data-action="pick-style-color" data-style-key="${esc(name)}" title="Bind color variable" aria-label="Bind color variable for ${esc(label)}">{}</button></span></div>`;
        }).join('')}
        ${surfaceMode === 'gradient' ? selectStyle('bgGradientType', 'Gradient type', [['linear', 'Linear'], ['radial', 'Radial'], ['conic', 'Conic']], style.bgGradientType || 'linear')
            + (style.bgGradientType === 'radial' ? '' : numericControl('bgGradientAngle', 'Gradient angle', style.bgGradientAngle ?? 135, 0, 360, 1, 'style'))
            + checkboxControl('bgGradientAnimate', 'Animate gradient') : ''}
        ${appearanceNumeric.filter(([name]) => state.draft.kind === 'inventory' || name !== 'inactiveOpacity').map(([name, label, min, max, step]) => numericControl(name, label, state.draft.style[name], min, max, step, 'style')).join('')}
        <div class="control-field"><label for="style-fontFamily-select">Font family</label><div class="display-font-combo"><select id="style-fontFamily-select" class="select input" aria-label="Font family preset">${appearanceFontOptions(fontVal)}</select><span class="display-font-custom-row"><input id="style-fontFamily" class="input" type="text" maxlength="120" value="${esc(fontVal)}" placeholder="Custom font or {{var.font}}" data-bind="style.fontFamily" aria-label="Custom font family"><button type="button" class="btn btn-sm counter-var-btn${fontVal.includes('{') ? ' active' : ''}" data-action="pick-style-font" title="Bind font variable" aria-label="Bind font variable">{}</button></span></div></div>
        ${selectStyle('fontWeight', 'Font weight', [['', 'Legacy default'], ['400', 'Normal'], ['500', 'Medium'], ['600', 'Semi-bold'], ['700', 'Bold'], ['800', 'Extra-bold'], ['900', 'Black']], style.fontWeight || '')}
        ${numericControl('blur', 'Background blur', style.blur ?? 0, 0, 32, 1, 'style')}
        ${selectStyle('shadow', 'Shadow', [['none', 'None'], ['soft', 'Soft'], ['crisp', 'Crisp'], ['glow', 'Glow']], style.shadow || 'none')}
        ${selectStyle('textShadow', 'Text shadow', [['none', 'None'], ['soft', 'Soft'], ['crisp', 'Crisp'], ['strong', 'Strong']], style.textShadow || 'none')}
        <div class="control-field toggle-field"><input id="style-showImages" type="checkbox" data-bind="style.showImages"${style.showImages !== false ? ' checked' : ''}><label for="style-showImages">Show images</label></div>
        <button type="button" class="btn btn-sm" data-action="pure-text-style">Pure White Text (Transparent)</button>
        ${state.draft.kind === 'inventory' ? checkboxControl('showLabels', 'Show labels') + checkboxControl('showLevels', 'Show tracker levels') + checkboxControl('showOwner', 'Show owner name') + checkboxControl('showSectionTitles', 'Show section titles') : ''}
    `;
}

function broadcastItemCount(draft) {
    if (!draft) return 0;
    if (draft.kind === 'lower-third') {
        const cfg = draft.lowerThird || {};
        if (cfg.sourceMode === 'set' && cfg.setId) {
            return (state.sets.find(s => s.id === cfg.setId)?.roster || []).filter(e => e.enabled !== false).length;
        }
        return (cfg.cues || []).length;
    }
    if (draft.kind === 'quote-card') {
        const cfg = draft.quoteCard || {};
        if (cfg.sourceMode === 'set' && cfg.setId) {
            return (state.sets.find(s => s.id === cfg.setId)?.roster || []).filter(e => e.enabled !== false).length;
        }
        return (cfg.cues || []).length;
    }
    if (draft.kind === 'status-bug') return (draft.statusBug?.states || []).length;
    if (draft.kind === 'splits') return (draft.splits?.segments || []).length;
    if (draft.kind === 'timeline') {
        const cfg = draft.timeline || {};
        if (cfg.sourceMode === 'set' && cfg.setId) {
            return (state.sets.find(s => s.id === cfg.setId)?.roster || []).filter(e => e.enabled !== false).length;
        }
        return (cfg.segments || []).length;
    }
    return 0;
}

function renderBroadcastPreviewTestBar() {
    const bar = $('#broadcast-preview-test');
    if (!bar || !state.draft) return;
    const kind = state.draft.kind;
    const live = state.broadcastPreviewState || {};
    const visible = live.visible !== false;
    const setBar = html => { if (bar.dataset.lastHtml !== html) { bar.dataset.lastHtml = html; bar.innerHTML = html; } };
    if (kind === 'lower-third' || kind === 'quote-card' || kind === 'status-bug') {
        const count = Math.max(1, broadcastItemCount(state.draft));
        const idx = Math.max(0, Math.min(count - 1, Number(live.index) || 0));
        const noun = kind === 'status-bug' ? 'State' : kind === 'quote-card' ? 'Quote' : 'Cue';
        setBar(`
            <span class="display-muted">Test live: ${visible ? `${noun} ${idx + 1} / ${count}` : 'Hidden'}</span>
            <div class="counter-preview-test-btns">
                <button type="button" class="btn btn-sm" data-broadcast-preview="prev">Prev</button>
                <button type="button" class="btn btn-sm" data-broadcast-preview="next">Next</button>
                <button type="button" class="btn btn-sm" data-broadcast-preview="toggle-visible">${visible ? 'Hide' : 'Show'}</button>
            </div>`);
        return;
    }
    if (kind === 'score-bug') {
        const cfg = state.draft.scoreBug || {};
        const a = live.scoreA != null ? live.scoreA : (cfg.sideA?.score ?? 0);
        const b = live.scoreB != null ? live.scoreB : (cfg.sideB?.score ?? 0);
        setBar(`
            <span class="display-muted">Test score: ${a} – ${b}${live.swapped ? ' (Swapped)' : ''}</span>
            <div class="counter-preview-test-btns">
                <button type="button" class="btn btn-sm" data-broadcast-preview="score-a">A +1</button>
                <button type="button" class="btn btn-sm" data-broadcast-preview="score-b">B +1</button>
                <button type="button" class="btn btn-sm" data-broadcast-preview="swap">Swap</button>
                <button type="button" class="btn btn-sm" data-broadcast-preview="reset">Reset</button>
            </div>`);
        return;
    }
    if (kind === 'splits') {
        const count = Math.max(1, broadcastItemCount(state.draft));
        const active = Math.min(count, Number(live.activeIndex) || 0);
        setBar(`
            <span class="display-muted">Test split: ${Math.min(active + 1, count)} / ${count}</span>
            <div class="counter-preview-test-btns">
                <button type="button" class="btn btn-sm" data-broadcast-preview="split-ahead">Split Ahead</button>
                <button type="button" class="btn btn-sm" data-broadcast-preview="split-behind">Split Behind</button>
                <button type="button" class="btn btn-sm" data-broadcast-preview="undo">Undo</button>
                <button type="button" class="btn btn-sm" data-broadcast-preview="reset">Reset</button>
            </div>`);
        return;
    }
    if (kind === 'timeline') {
        const count = Math.max(1, broadcastItemCount(state.draft));
        const active = Math.min(count - 1, Number(live.activeIndex) || 0);
        setBar(`
            <span class="display-muted">Test segment: ${active + 1} / ${count}</span>
            <div class="counter-preview-test-btns">
                <button type="button" class="btn btn-sm" data-broadcast-preview="prev">Prev</button>
                <button type="button" class="btn btn-sm" data-broadcast-preview="next">Next</button>
                <button type="button" class="btn btn-sm" data-broadcast-preview="complete">Complete</button>
                <button type="button" class="btn btn-sm" data-broadcast-preview="reset">Reset</button>
            </div>`);
        return;
    }
    if (kind === 'comparison') {
        setBar(`
            <span class="display-muted">Test comparison${live.swapped ? ' (Swapped)' : ''}</span>
            <div class="counter-preview-test-btns">
                <button type="button" class="btn btn-sm" data-broadcast-preview="swap">Swap Sides</button>
                <button type="button" class="btn btn-sm" data-broadcast-preview="reset">Reset</button>
            </div>`);
        return;
    }
    if (kind === 'kpi-strip') {
        const delta = Number(live.previewDelta) || 0;
        const deltaTxt = delta === 0 ? 'Live values' : `${delta > 0 ? '+' : ''}${delta}`;
        setBar(`
            <span class="display-muted">Test count-up: ${deltaTxt}</span>
            <div class="counter-preview-test-btns">
                <button type="button" class="btn btn-sm" data-broadcast-preview="kpi-minus-10">-10</button>
                <button type="button" class="btn btn-sm" data-broadcast-preview="kpi-plus-25">+25</button>
                <button type="button" class="btn btn-sm" data-broadcast-preview="kpi-plus-250">+250</button>
                <button type="button" class="btn btn-sm" data-broadcast-preview="reset">Reset</button>
            </div>`);
        return;
    }
    if (kind === 'clock') {
        const cfg = state.draft.clock || {};
        const effMode = live.mode || cfg.mode || 'digital';
        const eff12 = live.hour12 !== undefined ? live.hour12 : (cfg.hour12 !== false);
        const effSec = live.showSeconds !== undefined ? live.showSeconds : (cfg.showSeconds !== false);
        const modeLabel = effMode === 'analog' ? 'Analog' : effMode === 'analog-digital' ? 'Hybrid' : 'Digital';
        setBar(`
            <span class="display-muted">Test clock: ${modeLabel} · ${eff12 ? '12h' : '24h'}</span>
            <div class="counter-preview-test-btns">
                <button type="button" class="btn btn-sm" data-broadcast-preview="clock-mode">Mode</button>
                <button type="button" class="btn btn-sm" data-broadcast-preview="clock-12h">${eff12 ? '24h' : '12h'}</button>
                <button type="button" class="btn btn-sm" data-broadcast-preview="clock-sec">${effSec ? 'Hide Sec' : 'Show Sec'}</button>
                <button type="button" class="btn btn-sm" data-broadcast-preview="reset">Reset</button>
            </div>`);
        return;
    }
    setBar('');
}

function renderPreviewControls() {
    const fields = displaySourceFields(state.previewBinding, state.sets, state.draft.catalogId, state.draft.kind, state.variables, state.draft);
    const source = displaySourceSummary(state.previewBinding, state.sets, state.draft, true, state.variables);
    const backdropHex = BACKDROP_PRESETS[state.previewBackdrop] || state.previewBackdrop;
    $('#preview-controls').innerHTML = `
        ${controlsForFields(fields)}
        <div class="control-field"><label for="preview-backdrop">Custom backdrop color</label><input id="preview-backdrop" class="input" type="text" maxlength="9" pattern="#[a-fA-F0-9]{6}([a-fA-F0-9]{2})?" value="${esc(backdropHex)}" aria-describedby="preview-backdrop-help"><small id="preview-backdrop-help">Local preview only · #RRGGBB or #RRGGBBAA</small></div>
    `;
    $('#preview-source-summary').dataset.displaySourceState = source.ok ? 'ready' : 'empty';
    $('#preview-source-summary').innerHTML = `<strong>${esc(source.chain)}</strong><p>${esc(source.message)}</p>`;
    renderBroadcastPreviewTestBar();
    applyPreviewBackdrop();
}

function renderVariableTextFormats() {
    const host = $('#set-text-format-controls');
    const draft = state.draft;
    if (!host || !draft) return;
    const kind = draft.kind;
    const prop = { 'lower-third': 'lowerThird', 'quote-card': 'quoteCard', 'status-bug': 'statusBug', 'score-bug': 'scoreBug', 'kpi-strip': 'kpiStrip' }[kind] || kind;
    const cfg = draft[prop] || {};
    const isSetVariable = name => Boolean(name && (state.variables || []).some(variable => variable.name === name && variable.setId));
    let fields = [];
    if (kind === 'inventory' && draft.catalogId) fields = [['label', 'Item label']];
    else if (['counter', 'meter', 'bingo', 'checklist'].includes(kind) && cfg.sourceMode === 'set') fields = [['label', 'Entry label']];
    else if (kind === 'ticker' && cfg.sourceMode === 'set') fields = [['label', 'Headline'], ...(cfg.subField ? [['subtitle', 'Subtitle']] : [])];
    else if (kind === 'carousel' && cfg.sourceMode === 'set' && cfg.cardMode !== 'badge') {
        fields = cfg.cardMode === 'blueprint'
            ? (cfg.fieldLayout || []).filter(field => field.style !== 'image').map(field => [`field_${field.key}`, field.key])
            : [['title', 'Title'], ...(cfg.subtitleField ? [['subtitle', 'Subtitle']] : []), ...(cfg.badgeField ? [['badge', 'Badge']] : [])];
    } else if (kind === 'lower-third' && cfg.sourceMode === 'set') {
        fields = [['headline', 'Headline'], ...(cfg.kickerField ? [['kicker', 'Kicker']] : []), ...(cfg.tagField ? [['tag', 'Tag']] : [])];
    } else if (kind === 'quote-card' && cfg.sourceMode === 'set') {
        fields = [['quote', 'Quote'], ...[['author', 'Author'], ['role', 'Role'], ['category', 'Category']].filter(([key]) => cfg[`${key}Field`])];
    } else if (kind === 'leaderboard' && cfg.setId) fields = [['label', 'Entry label'], ...(cfg.subtitleField ? [['subtitle', 'Subtitle']] : [])];
    else if (kind === 'timeline' && cfg.sourceMode === 'set') fields = [['title', 'Title'], ...(cfg.subtitleField ? [['subtitle', 'Subtitle']] : [])];
    else if (kind === 'status-bug' && cfg.sourceMode === 'variable' && isSetVariable(cfg.variableName)) fields = [['label', 'Status']];
    else if (kind === 'score-bug' && cfg.sourceMode === 'variables') fields = [['nameA', 'Side A'], ['nameB', 'Side B'], ['round', 'Round']].filter(([key]) => isSetVariable(cfg[`${key}Var`]));
    else if (kind === 'kpi-strip') fields = (cfg.items || []).filter(item => item.sourceType === 'variable' && isSetVariable(item.variableName)).map(item => [`item_${item.id}`, item.label || 'Value']);
    host.hidden = fields.length === 0;
    if (!fields.length) { host.innerHTML = ''; return; }
    const options = [['full', 'Full value'], ['short', 'Short value'], ['field-label', 'Full field label'], ['short-field-label', 'Short field label']];
    host.innerHTML = `<div class="builder-card-heading"><div><h3>Variable Set text</h3><p class="display-muted">Choose a value or field label for each element. Missing short text uses its full version.</p></div></div>
        <div class="control-grid">${fields.map(([key, label]) => `<label class="field-label"><span>${esc(label)}</span><select class="input" data-bind="textFormats.${esc(key)}">${options.map(([value, name]) => `<option value="${value}"${(draft.textFormats?.[key] || 'full') === value ? ' selected' : ''}>${name}</option>`).join('')}</select></label>`).join('')}</div>`;
}

function renderBuilder() {
    const kind = state.draft.kind || 'inventory';
    builderView.dataset.kind = kind;
    document.querySelectorAll('[data-kinds]').forEach(node => { node.hidden = !node.dataset.kinds.split(' ').includes(kind); });
    $('#builder-kind-label').textContent = `${KIND_LABELS[kind] || 'Inventory'} designer`;
    $('#builder-intro').textContent = BROADCAST_INTROS[kind] || (kind === 'inventory'
        ? 'Arrange catalog items into reusable sections. Bind each player’s tracker in the overlay placement.'
        : kind === 'table'
            ? 'Choose columns, linked fields and row ordering. The preview source is local to this device; each placement chooses its own live rows.'
            : kind === 'speaker-badge'
                ? 'Design OBS audio-reactive speaker nameplates and avatars that light up automatically when your mic or guest audio crosses the gate.'
                : kind === 'counter'
                    ? 'Visualize counters and scores as pips, filled & outlined hearts, custom icons, or 5-count slashed tally marks.'
                    : kind === 'meter'
                        ? 'Build RPG HP bars, segmented meters, radial ring gauges, and vertical bars with optional damage trails and color thresholds.'
                        : kind === 'ticker'
                            ? 'Create smooth GPU-composited broadcast news ribbons from any List variable or Variable Set.'
                            : kind === 'bingo'
                                ? 'Design 3×3, 4×4, or 5×5 Stream Bingo cards with automatic row/column/diagonal line detection, stamp styles, and Operator Mode click-to-stamp.'
                                : kind === 'checklist'
                                    ? 'Track stream objectives, challenge runs, or speedrun milestones with progress bars, active-next highlights, and 1-click completion.'
                                    : kind === 'carousel'
                                        ? 'Showcase sponsors, team rosters, featured items, or custom broadcast slides with smooth auto-cycling transitions.'
                                        : kind === 'countdown'
                                            ? 'Bind to any StreamPulse timer and configure multi-stage growth, per-digit roll animations, stage colors, and optional tick sounds as it approaches 00:00.'
                                            : 'Design member badges and strips using fields, images, icons, fonts, zones and animated frames. Reuse this design with independent sources in any overlay.');
    $('#display-name').value = state.draft.name || '';
    $('#duplicate-display').disabled = !state.draft.id || state.displays.length >= 100;
    renderBuilderThemeBar();
    if (!NO_CATALOG_KINDS.has(kind)) renderCatalogControls();
    else {
        $('#preview-binding-help').textContent = kind === 'countdown'
            ? 'Bind a StreamPulse timer in Design, or override with ?timer=<timerId> in your OBS Browser Source URL.'
            : kind === 'speaker-badge'
                ? 'Triggers automatically from OBS audio meters for the selected input.'
                : 'Each overlay placement can use the saved source or override with a specific variable or Variable Set.';
        $('#placement-source-step').textContent = kind === 'countdown'
            ? 'Add this Display URL as a full-canvas (e.g. 1920×1080) OBS Browser Source so the final countdown can take over the screen.'
            : kind === 'speaker-badge'
                ? 'Add this Display URL as an OBS Browser Source (e.g. 420×110 for horizontal, 220×260 for vertical) or place it inside any Custom Overlay.'
                : 'Use the saved source as-is, or override the bound variable/set for this placement.';
    }
    $('#countdown-autostart-option').hidden = kind !== 'countdown';
    if ($('#countdown-autostart')) $('#countdown-autostart').checked = false;
    if (kind === 'inventory') { renderCatalogItems(); renderSections(); }
    if (kind === 'table') tableDesigner.render();
    if (kind === 'badge') badgeDesigner.render();
    if (kind === 'counter') counterDesigner.render();
    if (kind === 'meter') meterDesigner.render();
    if (kind === 'ticker') tickerDesigner.render();
    if (kind === 'bingo') bingoDesigner.render();
    if (kind === 'checklist') checklistDesigner.render();
    legacySurfaceDesigner.render();
    if (kind === 'carousel') carouselDesigner.render();
    if (kind === 'countdown') { countdownDesigner.render(); syncCountdownScrubberRange(); }
    if (kind === 'speaker-badge') speakerBadgeDesigner.render();
    if (isBroadcastKind(kind)) broadcastDesigner.render();
    renderVariableTextFormats();
    renderLayoutControls();
    renderPreviewControls();
    applyBuilderView();
    markDirty();
    schedulePreview();
}

function applyBuilderView() {
    builderView.dataset.builderView = state.builderView;
    document.querySelectorAll('button[data-builder-view]').forEach(button => {
        const active = button.dataset.builderView === state.builderView;
        button.classList.toggle('active', active);
        button.setAttribute('aria-selected', String(active));
    });
}

function schedulePreview() {
    if (state.previewFrame) cancelAnimationFrame(state.previewFrame);
    state.previewFrame = requestAnimationFrame(() => {
        state.previewFrame = 0;
        const summary = $('#preview-source-summary');
        if (summary) {
            const source = displaySourceSummary(state.previewBinding, state.sets, state.draft, true, state.variables);
            summary.dataset.displaySourceState = source.ok ? 'ready' : 'empty';
            summary.innerHTML = `<strong>${esc(source.chain)}</strong><p>${esc(source.message)}</p>`;
        }
        if (isBroadcastKind(state.draft.kind)) renderBroadcastPreviewTestBar();
        const stage = $('#display-preview');
        const isNumericPreview = state.draft.kind === 'counter' || state.draft.kind === 'meter';
        const isKpiPreview = state.draft.kind === 'kpi-strip';
        const isBadgePreview = state.draft.kind === 'badge';
        const isCountdownPreview = state.draft.kind === 'countdown';
        const keepHostSelector = (isNumericPreview || isKpiPreview) ? ':scope > .counter-preview-host' : isBadgePreview ? ':scope > .badge-preview-host' : isCountdownPreview ? ':scope > .countdown-preview-host' : '';
        const existingPersistentHost = keepHostSelector ? stage.querySelector(keepHostSelector) : null;
        if (!existingPersistentHost) {
            window.OverlayShared?.cleanupNode?.(stage);
            stage.replaceChildren();
        }
        if (!window.OverlayShared?.renderVariableDisplay) {
            stage.innerHTML = '<div class="preview-empty">The shared overlay renderer is unavailable. Reload the page to try again.</div>';
            return;
        }
        const host = existingPersistentHost || document.createElement('div');
        if (isNumericPreview || isKpiPreview) host.className = 'counter-preview-host';
        else if (isBadgePreview) host.className = 'badge-preview-host';
        else if (isCountdownPreview) host.className = 'countdown-preview-host';
        host.style.cssText = 'width:100%;height:100%;min-width:0;min-height:0;';
        const native = state.draft.kind === 'badge'
            ? [state.draft.badge.width || 640, state.draft.badge.height || 360]
            : state.draft.kind === 'table'
                ? [1280, 720]
                : state.draft.kind === 'ticker'
                    ? [960, 88]
                    : state.draft.kind === 'bingo'
                        ? [520, 520]
                        : state.draft.kind === 'checklist'
                            ? [420, 420]
                            : state.draft.kind === 'carousel'
                                ? [560, 220]
                                : state.draft.kind === 'countdown'
                                    ? [1280, 720]
                                    : state.draft.kind === 'speaker-badge'
                                        ? (state.draft.speakerBadge?.layout === 'vertical-card' ? [220, 260] : state.draft.speakerBadge?.layout === 'avatar-only' ? [160, 160] : [420, 110])
                                        : BROADCAST_PREVIEW_DIMS[state.draft.kind]
                                            ? BROADCAST_PREVIEW_DIMS[state.draft.kind]
                                            : isNumericPreview
                                    ? [560, 220]
                                    : [640, 360];
        const [width, height] = state.previewResolution === 'native' ? native : state.previewResolution.split('x').map(Number);
        stage.classList.add('is-aspect-preview');
        stage.style.aspectRatio = `${width} / ${height}`;
        stage.style.setProperty('--display-preview-ratio', width / height);
        const scale = Math.min((stage.clientWidth - 24) / width, (stage.clientHeight - 24) / height, 1);
        host.style.cssText = `width:${width}px;height:${height}px;min-width:0;min-height:0;transform:scale(${scale});transform-origin:center;flex:none;`;
        $('#preview-dimensions').textContent = `${width} × ${height}`;
        document.querySelectorAll('[data-preview-resolution]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.previewResolution === state.previewResolution)));
        if (!existingPersistentHost) stage.append(host);
        const display = { ...state.draft, id: displayPreviewId() };
        let previewVars = state.variables;
        let previewSets = state.sets;
        if (isNumericPreview && state.counterPreviewDelta !== 0) {
            const delta = state.counterPreviewDelta;
            const cfgKey = state.draft.kind === 'meter' ? 'meter' : 'counter';
            previewVars = state.variables.map(v => (v.type === 'counter' || v.type === 'number')
                ? { ...v, value: Math.max(0, (Number(v.value) || 0) + delta) }
                : v);
            previewSets = state.sets.map(s => s.id === (state.previewBinding?.setId || state.draft.catalogId)
                ? {
                    ...s,
                    roster: (s.roster || []).map(r => {
                        const key = state.draft[cfgKey]?.valueField || (s.fields || []).find(f => f.type === 'number' || f.type === 'counter')?.key;
                        if (!key) return r;
                        return { ...r, values: { ...(r.values || {}), [key]: Math.max(0, (Number(r.values?.[key]) || 0) + delta) } };
                    })
                }
                : s);
        }
        if (isBadgePreview && (state.badgePreviewHidden.size > 0 || Array.isArray(state.badgePreviewOrder))) {
            const targetSetId = state.draft.catalogId;
            previewSets = state.sets.map(s => {
                if (s.id !== targetSetId) return s;
                let roster = (s.roster || []).filter(r => r && !state.badgePreviewHidden.has(r.id));
                if (Array.isArray(state.badgePreviewOrder)) {
                    const orderMap = new Map(state.badgePreviewOrder.map((id, i) => [id, i]));
                    roster = [...roster].sort((a, b) => (orderMap.get(a.id) ?? 999) - (orderMap.get(b.id) ?? 999));
                }
                return { ...s, roster };
            });
        }
        const rendered = window.OverlayShared.renderVariableDisplay(host, {
            type: 'data-display',
            display: { ...state.previewBinding, displayId: display.id }
        }, {
            variableDisplays: [display, ...state.displays.filter(d => d && d.id !== display.id)],
            csvTables: state.csvTables,
            displayThemes: state.themes,
            preview: true,
            simulateSpeaking: state.draft.kind === 'speaker-badge' ? state.speakerSimulateSpeaking : false,
            variableSets: previewSets,
            customVars: previewVars,
            timers: state.timers,
            scheduleFeed: state.scheduleFeed,
            scheduleRundown: state.scheduleRundown,
            countdownPreview: state.draft.kind === 'countdown' && state.countdownPreviewMode === 'simulate'
                ? {
                    mode: 'simulate',
                    remainingMs: state.countdownPreviewRemainingMs,
                    totalMs: Math.max(1000, (Number(state.draft.countdown?.previewDurationSec) || 600) * 1000),
                    playing: state.countdownPreviewPlaying
                }
                : undefined,
            bingoState: state.draft.kind === 'bingo' ? { [display.id]: { stamped: [...state.bingoPreviewStamped], order: [] } } : undefined,
            checklistState: state.draft.kind === 'checklist' ? { [display.id]: { checked: [...state.checklistPreviewChecked] } } : undefined,
            carouselState: state.draft.kind === 'carousel' ? { [display.id]: { index: state.carouselPreviewIndex, paused: state.carouselPreviewPaused } } : undefined,
            broadcastState: isBroadcastKind(state.draft.kind) ? { [display.id]: state.broadcastPreviewState } : undefined
        });
        if (!rendered && !(isBadgePreview && state.badgePreviewHidden.size > 0)) {
            stage.innerHTML = `<div class="preview-empty">${esc(displaySourceSummary(state.previewBinding, state.sets, state.draft, true, state.variables).message)}</div>`;
        }
        if (isBadgePreview) {
            const stEl = $('#badge-preview-status');
            if (stEl) {
                const total = (catalogSet()?.roster || []).length;
                const hiddenCount = state.badgePreviewHidden.size;
                stEl.textContent = hiddenCount ? `Test show / hide (${Math.max(0, total - hiddenCount)}/${total} shown):` : 'Test show / hide:';
            }
        }
    });
}

function setNested(object, path, value) {
    const parts = path.split('.');
    let current = object;
    for (const key of parts.slice(0, -1)) current = current[key];
    current[parts.at(-1)] = value;
}

function readControlValue(input) {
    if (input.type === 'checkbox') return input.checked;
    if (input.type === 'number') return input.value === '' ? '' : Number(input.value);
    return input.value;
}

function updateBoundInput(input) {
    const path = input.dataset.bind;
    if (!path) return;
    const value = readControlValue(input);
    if (path === 'table.sourceMode') {
        const oldMode = ['schedule', 'manual', 'csv'].includes(state.draft.table.sourceMode) ? state.draft.table.sourceMode : 'set';
        const nextMode = ['schedule', 'manual', 'csv'].includes(value) ? value : 'set';
        if (oldMode === nextMode) return;
        const drafts = tableSourceDrafts.get(state.draft) || {};
        drafts[oldMode] = structuredClone(state.draft.table);
        state.draft.table = drafts[nextMode] || {
            ...defaultTable(),
            sourceMode: nextMode,
            columns: nextMode === 'schedule'
                ? [{ key: 'schedule:standard:title', label: 'Title', width: 2, type: 'text', align: 'left' }]
                : nextMode === 'manual' ? [{ key: 'column_1', label: 'Name', width: 2, type: 'text', align: 'left' }]
                : nextMode === 'csv' ? []
                : [{ key: '$label', label: 'Name', width: 2, type: 'text', align: 'left' }],
            ...(nextMode === 'csv' ? { csv: { mode: 'library', path: '', headers: true } } : {}),
            manualRows: [],
            maxRows: nextMode === 'schedule' ? 0 : 60
        };
        tableSourceDrafts.set(state.draft, drafts);
        renderCatalogControls();
        tableDesigner.render();
        if (nextMode === 'schedule') void refreshScheduleRundown();
        if (nextMode === 'csv') { void refreshCsvAssets(); void refreshCsvPreview(); }
        syncCsvPreviewTimer();
    } else if (path.startsWith('table.csv.')) {
        if (state.draft.table.csv?.[path.slice('table.csv.'.length)] === value) return;
        const previousFields = state.csvTables[displayPreviewId()]?.fields || [];
        if (path === 'table.csv.headers') csvHeaderRemap = previousFields;
        else csvHeaderRemap = null;
        state.csvTables = {};
        if (path === 'table.csv.mode') {
            state.draft.table.csv.mode = value;
            state.draft.table.csv.path = '';
            state.csvStatus = '';
            renderCatalogControls();
            if (value === 'library') void refreshCsvAssets();
        } else setNested(state.draft, path, value);
        clearTimeout(csvPreviewDebounce);
        csvPreviewDebounce = setTimeout(() => { void refreshCsvPreview(); }, path === 'table.csv.path' && input.tagName === 'INPUT' ? 500 : 0);
    } else if (path === 'catalogId') {
        state.draft.catalogId = value;
        state.draft.imageField = 'image';
        state.draft.labelField = 'name';
        state.draft.sections = state.draft.sections.map(section => ({ ...section, items: [] }));
        renderCatalogControls();
        renderVariableTextFormats();
        renderCatalogItems();
        renderSections();
        if (state.draft.kind === 'table') {
            state.draft.table = defaultTable();
            const choices = tableFieldOptions(state.sets, catalogSet()).slice(0, 4);
            state.draft.table.columns = choices.map(([key, label]) => ({ key, label, width: 1, type: catalogSet()?.fields?.find(field => field.key === key)?.type === 'image' ? 'image' : 'text', align: 'left' }));
            tableDesigner.render();
        }
        if (state.draft.kind === 'badge') {
            if (state.draft.badge?.imageGroup) {
                state.draft.badge.imageGroup.memberSource = { mode: 'catalog', setId: '', selector: 'active', path: [], fields: [], dedupe: true };
                state.draft.badge.imageGroup.memberFilters = [];
            }
            renderCatalogControls();
            badgeDesigner.render();
        }
    } else if (path === 'badge.imageGroup.rowScope') {
        state.draft.badge ||= {};
        state.draft.badge.imageGroup ||= {};
        state.draft.badge.imageGroup.rowScope = value || 'all';
        renderCatalogControls();
        badgeDesigner.render();
    } else if (path.startsWith('layout.')) {
        const key = path.slice('layout.'.length);
        if (value === '') {
            state.draft.layout[key] = '';
        } else if (Number.isFinite(value)) {
            const oldColumns = state.draft.layout.columns;
            state.draft.layout[key] = value;
            if (key === 'columns' && value !== oldColumns) reflowCells();
        }
    } else if (path.startsWith('style.')) {
        if (path === 'style.fontWeight' && value === '') delete state.draft.style.fontWeight;
        else setNested(state.draft, path, value);
        if (path === 'style.fontFamily') {
            window.OverlayShared?.loadGoogleFont?.(value);
            const sel = $('#style-fontFamily-select');
            if (sel) {
                const match = [...sel.options].find(opt => opt.value === value);
                sel.value = match ? value : '__custom__';
            }
        }
    } else if (path.startsWith('textFormats.')) {
        state.draft.textFormats ||= {};
        setNested(state.draft, path, value);
    } else if (path.includes('.')) {
        setNested(state.draft, path, value);
    } else {
        state.draft[path] = value;
        if (path === 'imageField' || path === 'labelField') {
            renderCatalogItems();
            renderSections();
        }
    }
    markDirty();
    schedulePreview();
}

function reflowCells() {
    for (const section of state.draft.sections) section.items.forEach((item, index) => { item.cell = index; });
    renderSections();
}

function normalizeFlowCells() {
    if (state.draft.layout.mode === 'flow') {
        for (const section of state.draft.sections) section.items.forEach((item, index) => { item.cell = index; });
    }
}

function saveChanged() {
    markDirty();
    schedulePreview();
}

function firstFreeCell(section) {
    const occupied = new Set(section.items.map(item => Number(item.cell)));
    for (let cell = 0; cell <= 255; cell++) if (!occupied.has(cell)) return cell;
    return -1;
}

function addItem(itemId, sectionId = state.draft.sections[0]?.id, index = null) {
    if (totalItems() >= 60) {
        showAlert('A display supports up to 60 items.');
        return;
    }
    if (!itemById(itemId) || state.draft.sections.some(section => section.items.some(item => item.itemId === itemId))) return;
    const section = sectionById(sectionId) || state.draft.sections[0];
    if (!section) return;
    const cell = state.draft.layout.mode === 'fixed' ? firstFreeCell(section) : section.items.length;
    if (cell < 0) {
        showAlert('This section has no empty fixed slots.');
        return;
    }
    const position = index == null ? section.items.length : Math.max(0, Math.min(section.items.length, index));
    section.items.splice(position, 0, { itemId, cell });
    normalizeFlowCells();
    renderCatalogItems();
    renderSections();
    saveChanged();
}

function removeItem(sectionId, itemId) {
    const section = sectionById(sectionId);
    if (!section) return;
    section.items = section.items.filter(item => item.itemId !== itemId);
    normalizeFlowCells();
    renderCatalogItems();
    renderSections();
    saveChanged();
}

function moveItem(itemId, fromId, toId, targetIndex = null) {
    const from = sectionById(fromId), to = sectionById(toId);
    if (!from || !to) return;
    const currentIndex = from.items.findIndex(item => item.itemId === itemId);
    if (currentIndex < 0) return;
    let insertionIndex = targetIndex;
    if (from === to && insertionIndex != null && currentIndex < insertionIndex) insertionIndex--;
    const movingCell = from.items[currentIndex].cell;
    if (from !== to && state.draft.layout.mode === 'fixed') {
        const targetOccupied = new Set(to.items.map(item => Number(item.cell)));
        if (targetOccupied.has(Number(movingCell))) {
            const replacement = firstFreeCell(to);
            if (replacement < 0) {
                showAlert('The destination section has no empty fixed slots.');
                return;
            }
            from.items[currentIndex].cell = replacement;
        }
    }
    const [placement] = from.items.splice(currentIndex, 1);
    const index = insertionIndex == null ? to.items.length : Math.max(0, Math.min(to.items.length, insertionIndex));
    to.items.splice(index, 0, placement);
    normalizeFlowCells();
    renderSections();
    saveChanged();
}

function reorderSection(fromId, toId) {
    const fromIndex = state.draft.sections.findIndex(section => section.id === fromId);
    const toIndex = state.draft.sections.findIndex(section => section.id === toId);
    if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return;
    const [section] = state.draft.sections.splice(fromIndex, 1);
    state.draft.sections.splice(toIndex, 0, section);
    renderSections();
    saveChanged();
}

function addSection() {
    if (state.draft.sections.length >= 20) {
        showAlert('A display supports up to 20 sections.');
        return;
    }
    let index = 1;
    while (state.draft.sections.some(section => section.id === `section_${index}`)) index++;
    state.draft.sections.push({ id: `section_${index}`, title: '', items: [] });
    renderSections();
    saveChanged();
    const last = $('#section-editor .display-section:last-child input');
    last?.focus();
}

async function removeSection(sectionId) {
    if (state.draft.sections.length <= 1) {
        showAlert('A display must keep at least one section. Add another section before removing this one.', 'info');
        return;
    }
    const index = state.draft.sections.findIndex(section => section.id === sectionId);
    if (index < 0) return;
    const section = state.draft.sections[index];
    if (section.items.length) {
        const target = state.draft.sections[index > 0 ? index - 1 : 1];
        const ok = await styledConfirm('Move Items & Remove Section', `“${section.title || 'Untitled section'}” contains ${section.items.length} item(s). Move them into “${target.title || 'Untitled section'}” before removing this section?`, { confirmText: 'Move & Remove' });
        if (!ok) return;
        target.items.push(...section.items);
    }
    state.draft.sections.splice(index, 1);
    normalizeFlowCells();
    if (state.draft.layout.mode === 'fixed') reflowCells();
    else renderSections();
    saveChanged();
}

function changeLayoutMode(mode) {
    state.draft.layout.mode = mode === 'fixed' ? 'fixed' : 'flow';
    normalizeFlowCells();
    renderLayoutControls();
    renderSections();
    saveChanged();
}

function setCell(input) {
    const section = sectionById(input.dataset.cellSection);
    const placement = section?.items.find(item => item.itemId === input.dataset.cellItem);
    if (!placement || input.value === '') return;
    const cell = Math.round(Number(input.value));
    if (!Number.isFinite(cell) || cell < 0 || cell > 255) {
        input.setCustomValidity('Choose a slot from 0 to 255.');
        input.reportValidity();
        return;
    }
    const collision = section.items.some(item => item !== placement && Number(item.cell) === cell);
    if (collision) {
        input.setCustomValidity('This section already uses that slot.');
        input.reportValidity();
        return;
    }
    input.setCustomValidity('');
    placement.cell = cell;
    markDirty();
    schedulePreview();
}

async function addNewDisplay(requestedKind) {
    if (!(await confirmDiscard())) return;
    if (state.displays.length >= 100) {
        showAlert('The display library is full (100 designs). Delete a design before creating another.');
        return;
    }
    const draft = defaults();
    const fallbackKind = state.libraryFilter !== 'all' ? state.libraryFilter : 'inventory';
    draft.kind = ALL_KINDS.includes(requestedKind) ? requestedKind : fallbackKind;
    draft.name = `${KIND_LABELS[draft.kind] || 'Inventory'} display`;
    draft.catalogId = NO_CATALOG_KINDS.has(draft.kind) ? '' : (state.sets.find(set => set.roster?.length)?.id || '');
    if (state.defaultThemeId && state.themes.some(t => t.id === state.defaultThemeId)) {
        draft.themeId = state.defaultThemeId;
        draft.themeOverrides = [];
    }
    const requestedCatalog = new URLSearchParams(location.search).get('catalog');
    if (state.sets.some(set => set.id === requestedCatalog)) draft.catalogId = requestedCatalog;
    if (draft.kind === 'counter') {
        draft.counter = defaultCounter();
        const firstCounter = state.variables.find(v => !v.setId && (v.type === 'counter' || v.type === 'number'));
        if (firstCounter) draft.counter.variables = [{ name: firstCounter.name, label: '', cap: null }];
    }
    if (draft.kind === 'meter') {
        draft.meter = defaultMeter();
        const firstCounter = state.variables.find(v => !v.setId && (v.type === 'counter' || v.type === 'number'));
        if (firstCounter) draft.meter.variables = [{ name: firstCounter.name, label: '', cap: null }];
    }
    if (draft.kind === 'ticker') {
        draft.ticker = defaultTicker();
        const firstList = state.variables.find(v => !v.setId && v.type === 'list');
        if (firstList) draft.ticker.listVariable = firstList.name;
    }
    if (draft.kind === 'bingo') {
        draft.bingo = defaultBingo();
    }
    if (draft.kind === 'checklist') {
        draft.checklist = defaultChecklist();
    }
    if (draft.kind === 'carousel') {
        draft.carousel = defaultCarousel();
    }
    if (draft.kind === 'countdown') {
        draft.countdown = defaultCountdown();
    }
    if (draft.kind === 'speaker-badge') {
        draft.speakerBadge = defaultSpeakerBadge();
    }
    if (isBroadcastKind(draft.kind)) {
        draft[broadcastPropForKind(draft.kind)] = defaultBroadcastConfig(draft.kind);
    }
    if (draft.kind === 'table') {
        draft.table = defaultTable();
        const catalog = state.sets.find(set => set.id === draft.catalogId);
        const choices = tableFieldOptions(state.sets, catalog).slice(0, 4);
        if (choices.length) draft.table.columns = choices.map(([key, label]) => ({
            key, label, width: 1, type: catalog?.fields?.find(field => field.key === key)?.type === 'image' ? 'image' : 'text', align: 'left'
        }));
    }
    beginDraft(draft);
}

async function duplicateDisplay(display) {
    if (!display || state.displays.length >= 100 || !(await confirmDiscard())) return;
    const copy = clone(display);
    copy.id = '';
    copy.name = `${display.name} copy`.slice(0, 80);
    beginDraft(copy);
}

function revertDisplay() {
    if (!state.draft || !state.baseline || state.busy) return;
    if (JSON.stringify(state.draft) === state.baseline) return;
    state.draft = JSON.parse(state.baseline);
    renderBuilder();
    showAlert('Reverted unsaved changes.', 'info');
}

function exportDisplayJson(display) {
    if (!display) return;
    const slug = String(display.name || display.id || 'display').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'display';
    const blob = new Blob([JSON.stringify(display, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${slug}.display.json`;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showAlert(`Exported “${display.name}” as JSON.`, 'success');
}

async function importDisplayJson(file) {
    if (!file) return;
    if (state.displays.length >= 100) {
        showAlert('The display library is full (100 designs). Delete a design before importing another.');
        return;
    }
    try {
        const raw = JSON.parse(await file.text());
        const candidate = raw && typeof raw === 'object' && raw.display && typeof raw.display === 'object' ? raw.display : raw;
        if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
            throw new Error('JSON file does not contain a valid display object.');
        }
        const kind = candidate.kind || 'inventory';
        if (!ALL_KINDS.includes(kind)) {
            throw new Error(`Unsupported display type “${kind}”.`);
        }
        const payload = { ...clone(candidate), id: '' };
        const result = await request('/api/variable-displays', {
            method: 'POST',
            body: JSON.stringify(payload)
        });
        const saved = result.display || result;
        const index = state.displays.findIndex(item => item.id === saved.id);
        if (index < 0) state.displays.push(clone(saved));
        else state.displays[index] = clone(saved);
        renderLibrary();
        showAlert(`Imported “${saved.name}”.`, 'success');
    } catch (error) {
        showAlert(`Could not import display JSON: ${error.message}`);
    }
}

async function showDependencies(id) {
    const display = state.displays.find(item => item.id === id);
    const dialog = $('#display-dependencies-dialog');
    const title = $('#display-deps-title');
    const body = $('#display-deps-body');
    if (!dialog || !body) return;
    title.textContent = display ? `“${display.name}” placements` : 'Overlay placements';
    body.innerHTML = '<p class="display-muted">Loading placements…</p>';
    if (!dialog.open) dialog.showModal();
    try {
        const { dependencies } = await request(`/api/variable-displays/${encodeURIComponent(id)}/dependencies`);
        if (!dependencies?.length) {
            body.innerHTML = '<p class="display-muted">No saved overlay placements reference this display.</p>';
            return;
        }
        body.innerHTML = dependencies.map(dep => dep.kind === 'overlay'
            ? `<div class="display-dep-item"><span>${esc(dep.label)}</span><a class="display-dep-link" href="/custom-overlay-editor.html?id=${encodeURIComponent(dep.id)}">Open overlay <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7M7 7h10v10"/></svg></a></div>`
            : `<div class="display-dep-item"><span>${esc(dep.label)}</span><span class="display-tag">${esc(dep.kind || 'Reference')}</span></div>`).join('');
    } catch (error) {
        body.innerHTML = `<p class="display-muted">Could not load placements: ${esc(error.message)}</p>`;
    }
}

async function deleteDisplay(id) {
    const display = state.displays.find(item => item.id === id);
    if (!display) return;
    try {
        const { dependencies } = await request(`/api/variable-displays/${encodeURIComponent(id)}/dependencies`);
        if (dependencies.length) {
            showAlert(`“${display.name}” is in use: ${dependencies.map(item => item.label).join('; ')}. Remove or replace these placements before deleting the design.`, 'info');
            return;
        }
        const ok = await styledConfirm('Delete Display', `Delete “${display.name}”? No saved placements use this design.`, { danger: true, confirmText: 'Delete' });
        if (!ok) return;
        await request(`/api/variable-displays/${encodeURIComponent(id)}`, { method: 'DELETE' });
        state.displays = state.displays.filter(item => item.id !== id);
        renderLibrary();
        showAlert(`Deleted “${display.name}”.`, 'success');
    } catch (error) {
        showAlert(`Could not delete the display: ${error.message}`);
    }
}

function validateDraft() {
    if (!state.draft.name.trim()) throw new Error('Enter a display name.');
    if (state.draft.kind === 'counter' || state.draft.kind === 'meter') {
        const cfg = state.draft[state.draft.kind] || {};
        if (cfg.sourceMode === 'set') {
            if (!catalogSet()) throw new Error('Choose a Variable Set for this display.');
        } else if (!Array.isArray(cfg.variables) || !cfg.variables.length) {
            throw new Error('Add at least one Counter or Number variable.');
        }
        return;
    }
    if (state.draft.kind === 'ticker') {
        const cfg = state.draft.ticker || {};
        if (cfg.sourceMode === 'set') {
            if (!catalogSet()) throw new Error('Choose a Variable Set for this ticker.');
        } else if (cfg.sourceMode !== 'schedule' && !cfg.listVariable) {
            throw new Error('Choose a List variable for this ticker.');
        }
        return;
    }
    if (state.draft.kind === 'bingo') {
        const cfg = state.draft.bingo || {};
        if (cfg.sourceMode === 'set' && !catalogSet()) throw new Error('Choose a Variable Set for this Bingo card.');
        if (cfg.sourceMode === 'list' && !cfg.listVariable) throw new Error('Choose a List variable for this Bingo card.');
        return;
    }
    if (state.draft.kind === 'checklist') {
        const cfg = state.draft.checklist || {};
        if (cfg.sourceMode === 'set' && !catalogSet()) throw new Error('Choose a Variable Set for this Checklist.');
        return;
    }
    if (state.draft.kind === 'carousel') {
        const cfg = state.draft.carousel || {};
        if (cfg.sourceMode === 'set' && !catalogSet()) throw new Error('Choose a Variable Set for this Carousel.');
        if (cfg.sourceMode === 'set' && cfg.cardMode === 'badge' && !cfg.badgeDisplayId) throw new Error('Choose a saved Badge design for this Carousel.');
        return;
    }
    if (state.draft.kind === 'countdown' || state.draft.kind === 'speaker-badge' || isBroadcastKind(state.draft.kind)) return;
    if (!(state.draft.kind === 'table' && ['schedule', 'manual', 'csv'].includes(state.draft.table?.sourceMode)) && !catalogSet()) throw new Error('Choose a Variable Set catalog.');
    if (state.draft.kind === 'table' && state.draft.table?.sourceMode === 'csv' && (!state.draft.table.csv?.path || !state.draft.table.columns.length)) throw new Error('Choose a CSV file and at least one column.');
    if (state.draft.kind === 'badge') return;
    if (state.draft.kind === 'table') {
        if (!state.draft.table.columns.length) throw new Error('Add at least one table column.');
        return;
    }
    if (state.draft.sections.length > 20) throw new Error('A display supports up to 20 sections.');
    if (totalItems() > 60) throw new Error('A display supports up to 60 items.');
    const seen = new Set();
    for (const section of state.draft.sections) {
        const cells = new Set();
        for (const placement of section.items) {
            if (seen.has(placement.itemId)) throw new Error('An item can appear only once in a display.');
            seen.add(placement.itemId);
            const cell = Number(placement.cell);
            if (!Number.isInteger(cell) || cell < 0 || cell > 255) throw new Error('Slot numbers must be between 0 and 255.');
            if (cells.has(cell)) throw new Error(`“${section.title || 'Untitled section'}” has two items in slot ${cell}.`);
            cells.add(cell);
        }
    }
    for (const [key, label] of appearanceColors) {
        const value = state.draft.style[key];
        if (!isHexColor(value) && value !== 'transparent' && !isColorVarToken(value)) throw new Error(`${label} must be a 6- or 8-digit hex color, transparent, or a {var.NAME} token.`);
    }
    for (const [key, label, min, max] of [...layoutFields, ...appearanceNumeric]) {
        const values = key in state.draft.layout ? state.draft.layout : state.draft.style;
        const value = Number(values[key]);
        if (values[key] === '' || !Number.isFinite(value) || value < min || value > max) throw new Error(`${label} must be between ${min} and ${max}.`);
        if (key === 'columns' && !Number.isInteger(value)) throw new Error('Columns must be a whole number.');
    }
    if (state.draft.layout.mode === 'flow') normalizeFlowCells();
}

async function saveDisplay() {
    if (state.busy || !markDirty()) return;
    try {
        validateDraft();
    } catch (error) {
        showAlert(error.message, 'info');
        return;
    }
    state.busy = true;
    builderView.inert = true;
    markDirty();
    $('#save-display').textContent = 'Saving…';
    try {
        const result = await request(state.draft.id ? `/api/variable-displays/${encodeURIComponent(state.draft.id)}` : '/api/variable-displays', {
            method: state.draft.id ? 'PUT' : 'POST',
            body: JSON.stringify(state.draft)
        });
        const saved = result.display || result;
        state.draft = clone(saved);
        state.previewBinding.displayId = saved.id;
        savePreviewPreferences();
        const index = state.displays.findIndex(display => display.id === saved.id);
        if (index < 0) state.displays.push(clone(saved));
        else state.displays[index] = clone(saved);
        state.baseline = JSON.stringify(state.draft);
        state.busy = false;
        builderView.inert = false;
        renderBuilder();
        showAlert('Display saved.', 'success');
        history.replaceState(null, '', `/variable-displays.html?id=${encodeURIComponent(saved.id)}`);
    } catch (error) {
        state.busy = false;
        builderView.inert = false;
        showAlert(`Could not save the display: ${error.message}`);
    } finally {
        $('#save-display').textContent = 'Save display';
        markDirty();
    }
}

function onBuilderInput(event) {
    const input = event.target;
    if (input.matches('select[data-bind^="table.csv."], input[type=checkbox][data-bind^="table.csv."]')) return;
    const colorPair = input.closest('.display-color-pair');
    if (colorPair) {
        if (input.type === 'color') colorPair.querySelector('input[type=text]').value = input.value;
        else if (/^#[a-f\d]{6}/i.test(input.value)) colorPair.querySelector('input[type=color]').value = input.value.slice(0, 7);
        const varBtn = colorPair.querySelector('[data-action="pick-style-color"]');
        if (varBtn) varBtn.classList.toggle('active', isColorVarToken(colorPair.querySelector('input[type=text]').value));
    }
    if (input.matches('[data-mf-prop="value"]')) {
        const filters = ensureMemberFilters();
        const idx = Number(input.dataset.mfIdx);
        if (filters[idx]) {
            filters[idx].value = input.value;
            renderPreviewControls();
            markDirty();
            schedulePreview();
        }
        return;
    }
    if (input.matches('[data-bind]')) updateBoundInput(input);
    else if (input.matches('[data-section-title]')) {
        const section = sectionById(input.dataset.sectionTitle);
        if (section) section.title = input.value;
        markDirty();
        schedulePreview();
    } else if (input.matches('[data-cell-section]')) setCell(input);
    else if (input.id === 'display-name') {
        state.draft.name = input.value;
        markDirty();
        schedulePreview();
    } else if (input.id === 'preview-backdrop') {
        if (isHexColor(input.value)) {
            state.previewBackdrop = input.value.trim();
            applyPreviewBackdrop();
            savePreviewPreferences();
        }
    }
}

function refreshMemberSourceDesigners() {
    renderCatalogControls();
    renderPreviewControls();
    if (state.draft?.kind === 'badge') badgeDesigner.render();
    else if (state.draft?.kind === 'table') tableDesigner.render();
    markDirty();
    schedulePreview();
}

function onBuilderChange(event) {
    const input = event.target;
    if (input.matches('[data-csv-upload]')) {
        const file = input.files?.[0], draft = state.draft;
        if (!file) return;
        void (async () => {
            try {
                if (!/\.csv$/i.test(file.name)) throw new Error('Choose a .csv file');
                if (file.size > 512 * 1024) throw new Error('CSV file is larger than 512 KB');
                const response = await fetch('/api/custom-overlays/assets', {
                    method: 'POST', headers: { 'Content-Type': 'text/csv', 'X-Asset-Name': file.name.replace(/[^\x20-\x7e]+/g, '-') }, body: file
                });
                const data = await response.json();
                if (!response.ok) throw new Error(data.error || 'Upload failed');
                if (state.draft !== draft || draft.table?.sourceMode !== 'csv') return;
                draft.table.csv.path = data.url;
                state.csvTables = {};
                markDirty();
                await refreshCsvAssets();
                await refreshCsvPreview();
            } catch (error) { showAlert(error.message); }
        })();
        return;
    }
    if (input.matches('[data-ms-prop]')) {
        const ms = ensureMemberSource();
        if (!ms) return;
        const prop = input.dataset.msProp;
        if (prop === 'mode') {
            ms.mode = input.value === 'linked' ? 'linked' : 'catalog';
            if (ms.mode === 'linked' && !ms.setId) {
                const autoParent = state.sets.find(s => s && (s.fields || []).some(f => ['ref', 'ref_list'].includes(f.type) && f.targetSet === state.draft.catalogId));
                if (autoParent) {
                    ms.setId = autoParent.id;
                    ms.selector = autoParent.slotsCount > 0 ? 'slot:1' : 'active';
                    ms.path = [];
                    ms.fields = [];
                }
            }
        } else if (prop === 'setId') {
            ms.setId = input.value || '';
            const nextSet = state.sets.find(s => s.id === ms.setId);
            ms.selector = nextSet?.slotsCount > 0 ? 'slot:1' : 'active';
            ms.path = [];
            ms.fields = [];
        } else if (prop === 'selector') {
            ms.selector = input.value || 'active';
        } else if (prop === 'dedupe') {
            ms.dedupe = input.checked;
        } else if (prop === 'roleLabels') {
            ms.roleLabels = input.value === 'short' ? 'short' : 'full';
        }
        refreshMemberSourceDesigners();
        return;
    }
    if (input.matches('[data-ms-path-idx]')) {
        const ms = ensureMemberSource();
        if (!ms) return;
        const idx = Number(input.dataset.msPathIdx);
        const nextPath = (ms.path || []).slice(0, idx);
        if (input.value) nextPath.push(input.value);
        ms.path = nextPath.slice(0, 4);
        ms.fields = [];
        refreshMemberSourceDesigners();
        return;
    }
    if (input.matches('[data-ms-field]')) {
        const ms = ensureMemberSource();
        if (!ms) return;
        ms.fields = [...$('#catalog-controls').querySelectorAll('[data-ms-field]:checked')].map(el => el.dataset.msField);
        renderPreviewControls();
        markDirty();
        schedulePreview();
        return;
    }
    if (input.matches('[data-mf-prop]')) {
        const filters = ensureMemberFilters();
        const idx = Number(input.dataset.mfIdx);
        const prop = input.dataset.mfProp;
        if (filters[idx]) {
            filters[idx][prop] = input.value;
            if (prop === 'op') renderCatalogControls();
            renderPreviewControls();
            markDirty();
            schedulePreview();
        }
        return;
    }
    if (input.id === 'style-fontFamily-select') {
        if (input.value !== '__custom__') {
            state.draft.style.fontFamily = input.value;
            const textInput = $('#style-fontFamily');
            if (textInput) textInput.value = input.value;
            window.OverlayShared?.loadGoogleFont?.(input.value);
            markDirty();
            schedulePreview();
        } else {
            $('#style-fontFamily')?.focus();
        }
        return;
    }
    if (input.matches('[data-source-field]')) {
        updateDisplaySource(state.previewBinding, 'fields', [...$('#preview-controls').querySelectorAll('[data-source-field]:checked')].map(input => input.value));
        savePreviewPreferences();
        renderPreviewControls();
        schedulePreview();
        return;
    }
    if (input.matches('[data-source-path]')) {
        updateDisplaySource(state.previewBinding, input.dataset.sourcePath, input.value);
        savePreviewPreferences();
        renderPreviewControls();
        schedulePreview();
    } else if (input.matches('[data-move-item]') && input.value) {
        moveItem(input.dataset.moveItem, input.dataset.fromSection, input.value);
    } else if (input.matches('[data-bind]')) {
        updateBoundInput(input);
        if (['style.bgMode', 'style.bgGradientType', 'style.shadow'].includes(input.dataset.bind)) renderLayoutControls();
        if (input.dataset.bind === 'catalogId') {
            updateDisplaySource(state.previewBinding, 'setId', '');
            savePreviewPreferences();
            renderPreviewControls();
        }
    } else if (input.matches('[data-cell-section]')) {
        setCell(input);
        renderSections();
    }
}

function onBuilderClick(event) {
    if (event.target.closest('[data-csv-browse]')) {
        const draft = state.draft;
        void (async () => {
            try {
                const response = await fetch('/api/system/choose-file', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'csv' }) });
                const data = await response.json();
                if (!response.ok) throw new Error(data.error || 'Could not open file chooser');
                if (data.path && state.draft === draft && draft.table?.sourceMode === 'csv' && draft.table.csv.mode === 'file') {
                    draft.table.csv.path = data.path;
                    state.csvTables = {};
                    renderCatalogControls();
                    markDirty();
                    await refreshCsvPreview();
                }
            } catch (error) { showAlert(error.message); }
        })();
        return;
    }
    const msActBtn = event.target.closest('[data-ms-act]');
    if (msActBtn) {
        const ms = ensureMemberSource();
        if (!ms) return;
        if (msActBtn.dataset.msAct === 'select-all') {
            const parentSet = resolveMemberSourceParentSet(state.sets, ms);
            ms.fields = (parentSet?.fields || [])
                .filter(f => ['ref', 'ref_list'].includes(f.type) && f.targetSet === state.draft.catalogId)
                .map(f => f.key);
        } else if (msActBtn.dataset.msAct === 'clear-fields') {
            ms.fields = [];
        }
        refreshMemberSourceDesigners();
        return;
    }
    if (event.target.closest('[data-mf-add]')) {
        const filters = ensureMemberFilters();
        if (filters.length >= 12) return;
        const choices = relatedFieldChoices(state.sets, state.draft.catalogId, ensureMemberSource(), { includeLabel: true });
        const firstKey = choices[0]?.key || '$label';
        filters.push({ field: firstKey, op: 'not_empty', value: '' });
        renderCatalogControls();
        renderPreviewControls();
        markDirty();
        schedulePreview();
        return;
    }
    const delFilterBtn = event.target.closest('[data-mf-del]');
    if (delFilterBtn) {
        const filters = ensureMemberFilters();
        const idx = Number(delFilterBtn.dataset.mfDel);
        if (Number.isInteger(idx) && idx >= 0 && idx < filters.length) {
            filters.splice(idx, 1);
            renderCatalogControls();
            renderPreviewControls();
            markDirty();
            schedulePreview();
        }
        return;
    }
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const menu = button.closest('details.display-card-menu');
    if (menu) menu.open = false;
    const { action, id, itemId, sectionId, mode, styleKey } = button.dataset;
    if (action === 'add-item') addItem(itemId);
    else if (action === 'pure-text-style') {
        Object.assign(state.draft.style, { bgMode: 'transparent', background: 'transparent', color: '#ffffff', borderWidth: 0, blur: 0, shadow: 'none', textShadow: 'crisp', showImages: false });
        if (state.draft.themeId) state.draft.themeOverrides = [...new Set([...(state.draft.themeOverrides || []), 'bgMode', 'background', 'color', 'borderWidth', 'blur', 'shadow'])];
        renderBuilderThemeBar();
        renderLayoutControls();
        markDirty();
        schedulePreview();
    }
    else if (action === 'remove-item') removeItem(sectionId, itemId);
    else if (action === 'remove-section') removeSection(sectionId);
    else if (action === 'layout-mode') changeLayoutMode(mode);
    else if (action === 'create') addNewDisplay();
    else if (action === 'edit') {
        void (async () => {
            if (!(await confirmDiscard())) return;
            const display = state.displays.find(candidate => candidate.id === id);
            if (display) beginDraft(display);
        })();
    } else if (action === 'duplicate') duplicateDisplay(state.displays.find(candidate => candidate.id === id));
    else if (action === 'delete') deleteDisplay(id);
    else if (action === 'copy-obs-url' && id) copyToClipboard(obsUrlFor(id), 'OBS URL');
    else if (action === 'open-operator' && id) window.open(operatorUrlFor(id), '_blank', 'noopener');
    else if (action === 'copy-operator-url' && id) copyToClipboard(operatorUrlFor(id), 'Operator Dock link');
    else if (action === 'export-json') exportDisplayJson(state.displays.find(candidate => candidate.id === id));
    else if (action === 'show-dependencies' && id) showDependencies(id);
    else if (action === 'pick-style-color' && styleKey) {
        openBadgeColorPicker({
            allowMember: false,
            onSelect: token => {
                state.draft.style[styleKey] = token;
                renderLayoutControls();
                markDirty();
                schedulePreview();
            }
        });
    } else if (action === 'pick-style-font') {
        openFontPicker({
            onSelect: token => {
                state.draft.style.fontFamily = token;
                renderLayoutControls();
                markDirty();
                schedulePreview();
            }
        });
    }
}

function onDragStart(event) {
    const catalogCard = event.target.closest('[data-catalog-item]');
    const placed = event.target.closest('[data-placed-item]');
    const sectionEl = event.target.closest('.display-section[data-section]');
    if (catalogCard && !catalogCard.classList.contains('is-added')) {
        state.dragged = { kind: 'catalog', itemId: catalogCard.dataset.catalogItem };
        event.dataTransfer?.setData('text/plain', catalogCard.dataset.catalogItem);
    } else if (placed) {
        if (event.target.closest('input, select, textarea, button')) {
            event.preventDefault();
            return;
        }
        state.dragged = { kind: 'placed', itemId: placed.dataset.placedItem, sectionId: placed.dataset.sectionId };
        placed.style.opacity = '0.5';
        event.dataTransfer?.setData('text/plain', placed.dataset.placedItem);
    } else if (sectionEl) {
        if (event.target.closest('input, select, textarea, button')) {
            event.preventDefault();
            return;
        }
        state.dragged = { kind: 'section', sectionId: sectionEl.dataset.section };
        sectionEl.style.opacity = '0.5';
        event.dataTransfer?.setData('text/plain', sectionEl.dataset.section);
    }
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
}

function onDragOver(event) {
    if (!state.dragged) return;
    if (state.dragged.kind === 'section') {
        const targetSection = event.target.closest('.display-section[data-section]');
        if (!targetSection || targetSection.dataset.section === state.dragged.sectionId) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
        document.querySelectorAll('.display-section.is-drop-target').forEach(element => element.classList.remove('is-drop-target'));
        targetSection.classList.add('is-drop-target');
        return;
    }
    const section = event.target.closest('[data-drop-section]');
    const row = event.target.closest('[data-placed-item]');
    if (!section && !row) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    document.querySelectorAll('.display-section.is-drop-target').forEach(element => element.classList.remove('is-drop-target'));
    (section || row.closest('.display-section'))?.classList.add('is-drop-target');
}

function onDragLeave(event) {
    const sectionEl = event.target.closest('.display-section');
    if (sectionEl && !sectionEl.contains(event.relatedTarget)) {
        sectionEl.classList.remove('is-drop-target');
    }
}

function onDrop(event) {
    if (!state.dragged) return;
    const drag = state.dragged;
    if (drag.kind === 'section') {
        const targetSection = event.target.closest('.display-section[data-section]');
        state.dragged = null;
        document.querySelectorAll('.display-section').forEach(element => {
            element.classList.remove('is-drop-target');
            element.style.opacity = '';
        });
        if (!targetSection || targetSection.dataset.section === drag.sectionId) return;
        event.preventDefault();
        reorderSection(drag.sectionId, targetSection.dataset.section);
        return;
    }
    const sectionTarget = event.target.closest('[data-drop-section]');
    const rowTarget = event.target.closest('[data-placed-item]');
    if (!sectionTarget && !rowTarget) return;
    event.preventDefault();
    state.dragged = null;
    document.querySelectorAll('.display-section.is-drop-target').forEach(element => element.classList.remove('is-drop-target'));
    document.querySelectorAll('.placed-item').forEach(element => { element.style.opacity = ''; });
    if (drag.kind === 'catalog') {
        const section = rowTarget?.dataset.sectionId || sectionTarget.dataset.dropSection;
        const targetIndex = rowTarget ? sectionById(section).items.findIndex(item => item.itemId === rowTarget.dataset.placedItem) : null;
        addItem(drag.itemId, section, targetIndex);
    } else {
        const toSection = rowTarget?.dataset.sectionId || sectionTarget.dataset.dropSection;
        const targetIndex = rowTarget ? sectionById(toSection).items.findIndex(item => item.itemId === rowTarget.dataset.placedItem) : null;
        moveItem(drag.itemId, drag.sectionId, toSection, targetIndex);
    }
}

function installEvents() {
    document.addEventListener('keydown', event => {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's' && state.draft && !builderView.hidden) {
            event.preventDefault();
            saveDisplay();
            return;
        }
        const target = event.target.closest('button[data-filter-kind],button[data-builder-view]');
        if (!target || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        const tabs = [...target.parentElement.querySelectorAll('button[role=tab]')];
        const index = tabs.indexOf(target);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
        event.preventDefault();
        tabs[next].focus();
        tabs[next].click();
    });
    document.querySelectorAll('[data-new-kind]').forEach(button => button.addEventListener('click', () => {
        addNewDisplay(button.dataset.newKind);
    }));
    $('#manage-themes-btn')?.addEventListener('click', () => themeManager.open());
    $('#builder-theme-bar')?.addEventListener('change', event => {
        const override = event.target.closest('[data-theme-override]');
        if (override && state.draft) {
            const overrides = new Set(state.draft.themeOverrides || []);
            if (override.checked) overrides.add(override.dataset.themeOverride);
            else overrides.delete(override.dataset.themeOverride);
            state.draft.themeOverrides = [...overrides];
            renderBuilderThemeBar();
            const details = $('#builder-theme-bar .dl-theme-overrides');
            if (details) details.open = true;
            markDirty();
            schedulePreview();
            return;
        }
        const sel = event.target.closest('#builder-theme-select');
        if (!sel || !state.draft) return;
        state.draft.themeId = sel.value || '';
        state.draft.themeOverrides = [];
        renderBuilderThemeBar();
        markDirty();
        schedulePreview();
    });
    $('#builder-theme-bar')?.addEventListener('click', event => {
        const btn = event.target.closest('[data-builder-theme-act]');
        if (!btn || !state.draft) return;
        const act = btn.dataset.builderThemeAct;
        if (act === 'manage') {
            themeManager.open(state.draft.themeId || '');
        } else if (act === 'detach') {
            const theme = state.themes.find(t => t.id === state.draft.themeId);
            if (theme && window.OverlayShared?.applyDisplayTheme) {
                const applied = window.OverlayShared.applyDisplayTheme(state.draft, theme);
                applied.themeId = '';
                applied.themeOverrides = [];
                state.draft = applied;
                renderBuilder();
                showAlert(`Applied “${theme.name}” values and detached from shared theme.`, 'info');
            }
        } else if (act === 'reset-overrides') {
            state.draft.themeOverrides = [];
            renderBuilderThemeBar();
            markDirty();
            schedulePreview();
        }
    });
    $('#display-kind-filter')?.addEventListener('change', event => {
        state.libraryFilter = event.target.value;
        try { localStorage.setItem('streampulse:display-library:filter', state.libraryFilter); } catch { /* Optional preference. */ }
        renderLibrary();
    });
    function setLibraryTab(tab, persist = true) {
        const next = tab === 'create' ? 'create' : 'saved';
        const savedPanel = $('#display-saved-panel');
        const createPanel = $('#display-create-panel');
        if (savedPanel) savedPanel.hidden = next !== 'saved';
        if (createPanel) createPanel.hidden = next !== 'create';
        document.querySelectorAll('[data-lib-tab]').forEach(btn => {
            const active = btn.dataset.libTab === next;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-selected', active ? 'true' : 'false');
        });
        if (persist) {
            try { localStorage.setItem('streampulse:display-library:tab', next); } catch { /* Optional preference. */ }
        }
    }
    document.querySelectorAll('[data-lib-tab]').forEach(btn => {
        btn.addEventListener('click', () => setLibraryTab(btn.dataset.libTab));
    });
    try {
        const savedTab = localStorage.getItem('streampulse:display-library:tab');
        setLibraryTab(savedTab === 'create' ? 'create' : 'saved', false);
    } catch {
        setLibraryTab('saved', false);
    }
    $('#display-create-search')?.addEventListener('input', event => {
        const q = String(event.target.value || '').trim().toLowerCase();
        document.querySelectorAll('#display-create-panel .display-create-group').forEach(group => {
            let visible = 0;
            group.querySelectorAll('.display-create-card').forEach(card => {
                const match = !q || card.textContent.toLowerCase().includes(q) || String(card.dataset.newKind || '').toLowerCase().includes(q);
                card.hidden = !match;
                if (match) visible += 1;
            });
            group.hidden = visible === 0;
        });
    });
    $('#display-usage-filter')?.addEventListener('change', event => {
        state.libraryUsage = event.target.value;
        try { localStorage.setItem('streampulse:display-library:usage', state.libraryUsage); } catch { /* Optional preference. */ }
        renderLibrary();
    });
    $('#display-sort')?.addEventListener('change', event => {
        state.librarySort = event.target.value;
        try { localStorage.setItem('streampulse:display-library:sort', state.librarySort); } catch { /* Optional preference. */ }
        renderLibrary();
    });
    document.querySelectorAll('[data-library-layout]').forEach(button => button.addEventListener('click', () => {
        state.libraryLayout = button.dataset.libraryLayout === 'list' ? 'list' : 'cards';
        try { localStorage.setItem('streampulse:display-library:layout', state.libraryLayout); } catch { /* Optional preference. */ }
        applyLibraryLayout();
    }));
    $('#import-display-btn')?.addEventListener('click', () => $('#import-display-file')?.click());
    $('#import-display-file')?.addEventListener('change', async event => {
        const file = event.target.files?.[0];
        try { await importDisplayJson(file); } finally { event.target.value = ''; }
    });
    document.querySelectorAll('button[data-builder-view]').forEach(button => button.addEventListener('click', () => {
        state.builderView = button.dataset.builderView;
        try { localStorage.setItem('streampulse:display-library:view', state.builderView); } catch { /* Optional preference. */ }
        applyBuilderView();
    }));
    document.querySelectorAll('[data-preview-resolution]').forEach(button => button.addEventListener('click', () => {
        state.previewResolution = button.dataset.previewResolution;
        savePreviewPreferences();
        schedulePreview();
    }));
    document.querySelectorAll('[data-preview-backdrop]').forEach(button => button.addEventListener('click', () => {
        state.previewBackdrop = button.dataset.previewBackdrop;
        applyPreviewBackdrop();
        savePreviewPreferences();
    }));
    $('#display-preview').addEventListener('click', event => {
        if (state.draft?.kind === 'bingo') {
            const cell = event.target.closest('[data-bingo-cell]');
            if (!cell) return;
            const idx = Number(cell.dataset.bingoCell);
            if (!Number.isInteger(idx)) return;
            if (state.bingoPreviewStamped.has(idx)) state.bingoPreviewStamped.delete(idx);
            else state.bingoPreviewStamped.add(idx);
            schedulePreview();
            return;
        }
        if (state.draft?.kind === 'checklist') {
            const item = event.target.closest('[data-checklist-item]');
            if (!item) return;
            const idx = Number(item.dataset.checklistItem);
            if (!Number.isInteger(idx)) return;
            if (state.checklistPreviewChecked.has(idx)) state.checklistPreviewChecked.delete(idx);
            else state.checklistPreviewChecked.add(idx);
            schedulePreview();
        }
    });
    document.querySelectorAll('[data-badge-preview]').forEach(button => button.addEventListener('click', () => {
        const act = button.dataset.badgePreview;
        const roster = (catalogSet()?.roster || []).filter(Boolean);
        if (!roster.length) return;
        const ids = roster.map(r => r.id);
        if (act === 'reset') {
            state.badgePreviewHidden.clear();
            state.badgePreviewOrder = null;
        } else if (act === 'hide-one') {
            const visible = ids.filter(id => !state.badgePreviewHidden.has(id));
            if (visible.length) state.badgePreviewHidden.add(visible[visible.length - 1]);
        } else if (act === 'show-one') {
            const hidden = [...state.badgePreviewHidden];
            if (hidden.length) state.badgePreviewHidden.delete(hidden[hidden.length - 1]);
        } else if (act === 'toggle-all') {
            const allHidden = ids.every(id => state.badgePreviewHidden.has(id));
            state.badgePreviewHidden.clear();
            if (!allHidden) ids.forEach(id => state.badgePreviewHidden.add(id));
        } else if (act === 'shuffle') {
            const next = [...(state.badgePreviewOrder || ids)];
            for (let i = next.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [next[i], next[j]] = [next[j], next[i]];
            }
            if (next.length > 1 && next.every((id, i) => id === (state.badgePreviewOrder || ids)[i])) {
                next.push(next.shift());
            }
            state.badgePreviewOrder = next;
        }
        schedulePreview();
    }));
    document.querySelectorAll('[data-counter-preview]').forEach(button => button.addEventListener('click', () => {
        const act = button.dataset.counterPreview;
        if (act === 'reset') state.counterPreviewDelta = 0;
        else state.counterPreviewDelta += Number(act) || 0;
        schedulePreview();
    }));
    document.querySelectorAll('[data-carousel-preview]').forEach(button => button.addEventListener('click', () => {
        const act = button.dataset.carouselPreview;
        const cfg = state.draft?.carousel || {};
        const count = cfg.sourceMode === 'schedule'
            ? Math.max(1, Math.min(cfg.scheduleMaxItems || 30, (window.OverlayShared?.scheduleRows?.(state.scheduleRundown, state.scheduleFeed, cfg.scheduleRange, cfg.scheduleIncludeBreaks) || []).length))
            : cfg.sourceMode === 'set'
            ? Math.max(1, (catalogSet()?.roster || []).filter(e => e && e.enabled !== false).length)
            : Math.max(1, (cfg.slides || []).length);
        if (act === 'prev') state.carouselPreviewIndex = ((state.carouselPreviewIndex - 1) % count + count) % count;
        else if (act === 'next') state.carouselPreviewIndex = (state.carouselPreviewIndex + 1) % count;
        else if (act === 'pause') {
            state.carouselPreviewPaused = !state.carouselPreviewPaused;
            button.textContent = state.carouselPreviewPaused ? 'Resume' : 'Pause';
        }
        schedulePreview();
    }));
    $('#broadcast-preview-test')?.addEventListener('click', event => {
        const button = event.target.closest('[data-broadcast-preview]');
        if (!button || !state.draft) return;
        const act = button.dataset.broadcastPreview;
        const kind = state.draft.kind;
        const live = { ...(state.broadcastPreviewState || {}) };
        if (act === 'reset') {
            state.broadcastPreviewState = {};
            renderBroadcastPreviewTestBar();
            schedulePreview();
            return;
        }
        if (kind === 'lower-third' || kind === 'quote-card' || kind === 'status-bug') {
            const count = Math.max(1, broadcastItemCount(state.draft));
            const cur = Number(live.index) || 0;
            if (act === 'next') { live.index = (cur + 1) % count; live.visible = true; }
            else if (act === 'prev') { live.index = ((cur - 1) % count + count) % count; live.visible = true; }
            else if (act === 'toggle-visible') { live.visible = live.visible === false; }
        } else if (kind === 'score-bug') {
            const cfg = state.draft.scoreBug || {};
            if (act === 'score-a') live.scoreA = (live.scoreA != null ? live.scoreA : (cfg.sideA?.score ?? 0)) + 1;
            else if (act === 'score-b') live.scoreB = (live.scoreB != null ? live.scoreB : (cfg.sideB?.score ?? 0)) + 1;
            else if (act === 'swap') live.swapped = !live.swapped;
        } else if (kind === 'splits') {
            const segs = state.draft.splits?.segments || [];
            const idx = Math.max(0, Number(live.activeIndex) || 0);
            const times = Array.isArray(live.times) ? [...live.times] : [];
            if (act === 'split-ahead' || act === 'split-behind') {
                if (idx < segs.length) {
                    const base = Number(segs[idx]?.pbMs) || (idx + 1) * 90000;
                    times[idx] = Math.max(1000, base + (act === 'split-ahead' ? -4200 : 6500));
                    live.times = times;
                    live.activeIndex = Math.min(segs.length, idx + 1);
                }
            } else if (act === 'undo') {
                const prev = Math.max(0, idx - 1);
                times[prev] = null;
                live.times = times;
                live.activeIndex = prev;
            }
        } else if (kind === 'timeline') {
            const count = Math.max(1, broadcastItemCount(state.draft));
            const cur = Math.max(0, Number(live.activeIndex) || 0);
            const done = new Set(Array.isArray(live.completed) ? live.completed : []);
            if (act === 'next') { done.add(cur); live.completed = [...done]; live.activeIndex = Math.min(count - 1, cur + 1); }
            else if (act === 'prev') { live.activeIndex = Math.max(0, cur - 1); }
            else if (act === 'complete') { done.add(cur); live.completed = [...done]; live.activeIndex = Math.min(count - 1, cur + 1); }
        } else if (kind === 'comparison') {
            if (act === 'swap') live.swapped = !live.swapped;
        } else if (kind === 'kpi-strip') {
            const cur = Number(live.previewDelta) || 0;
            if (act === 'kpi-plus-25') live.previewDelta = cur + 25;
            else if (act === 'kpi-plus-250') live.previewDelta = cur + 250;
            else if (act === 'kpi-minus-10') live.previewDelta = cur - 10;
        } else if (kind === 'clock') {
            const cfg = state.draft.clock || {};
            const modes = ['digital', 'analog', 'analog-digital'];
            if (act === 'clock-mode') {
                const cur = live.mode || cfg.mode || 'digital';
                live.mode = modes[(modes.indexOf(cur) + 1) % modes.length];
            } else if (act === 'clock-12h') {
                const cur = live.hour12 !== undefined ? live.hour12 : (cfg.hour12 !== false);
                live.hour12 = !cur;
            } else if (act === 'clock-sec') {
                const cur = live.showSeconds !== undefined ? live.showSeconds : (cfg.showSeconds !== false);
                live.showSeconds = !cur;
            }
        }
        state.broadcastPreviewState = live;
        renderBroadcastPreviewTestBar();
        schedulePreview();
    });
    $('#countdown-preview-scrubber')?.addEventListener('input', e => {
        stopCountdownPreviewSim();
        state.countdownPreviewMode = 'simulate';
        state.countdownPreviewRemainingMs = Math.max(0, Number(e.target.value) * 1000);
        updateCountdownScrubberReadout();
        schedulePreview();
    });
    document.querySelectorAll('[data-countdown-preview]').forEach(button => button.addEventListener('click', () => {
        const act = button.dataset.countdownPreview;
        const maxSec = Math.max(10, Number(state.draft?.countdown?.previewDurationSec) || 600);
        if (act === 'live') {
            stopCountdownPreviewSim();
            state.countdownPreviewMode = 'live';
            updateCountdownScrubberReadout();
            schedulePreview();
            return;
        }
        state.countdownPreviewMode = 'simulate';
        if (act === 'play') startCountdownPreviewSim(1);
        else if (act === 'fast') startCountdownPreviewSim(15);
        else if (act === 'pause') stopCountdownPreviewSim();
        else if (act === 'jump-start') { stopCountdownPreviewSim(); state.countdownPreviewRemainingMs = maxSec * 1000; }
        else if (act === 'jump-60') { stopCountdownPreviewSim(); state.countdownPreviewRemainingMs = 60000; }
        else if (act === 'jump-10') { stopCountdownPreviewSim(); state.countdownPreviewRemainingMs = 10000; }
        else if (act === 'jump-3') { stopCountdownPreviewSim(); state.countdownPreviewRemainingMs = 3000; }
        else if (act === 'jump-0') { stopCountdownPreviewSim(); state.countdownPreviewRemainingMs = 0; }
        updateCountdownScrubberReadout();
        schedulePreview();
    }));
    $('#display-library-search').addEventListener('input', () => {
        try { localStorage.setItem('streampulse:display-library:search', $('#display-library-search').value); } catch { /* Optional preference. */ }
        renderLibrary();
    });
    $('#display-search').addEventListener('input', renderCatalogItems);
    $('#display-list').addEventListener('click', onBuilderClick);
    $('#back-to-library').addEventListener('click', async () => {
        if (await confirmDiscard()) { stopCountdownPreviewSim(); openLibrary(); }
    });
    $('#save-display').addEventListener('click', saveDisplay);
    $('#revert-display')?.addEventListener('click', revertDisplay);
    $('#duplicate-display').addEventListener('click', () => duplicateDisplay(state.draft));
    $('#copy-obs-url')?.addEventListener('click', () => {
        if (state.draft?.id) {
            const autostart = state.draft.kind === 'countdown' && $('#countdown-autostart').checked;
            copyToClipboard(obsUrlFor(state.draft.id, state.previewBinding) + (autostart ? '&autostart=true' : ''), 'OBS URL');
        }
    });
    $('#open-operator')?.addEventListener('click', event => {
        if (!state.draft?.id) {
            event.preventDefault();
            return;
        }
        const menu = $('#builder-operator-menu');
        setTimeout(() => { if (menu) menu.open = false; }, 0);
    });
    $('#copy-operator-url')?.addEventListener('click', () => {
        const menu = $('#builder-operator-menu');
        if (menu) menu.open = false;
        if (state.draft?.id) copyToClipboard(operatorUrlFor(state.draft.id), 'Operator Dock link');
    });
    const depsDialog = $('#display-dependencies-dialog');
    $('#display-deps-close')?.addEventListener('click', () => depsDialog?.close());
    depsDialog?.addEventListener('click', event => {
        if (event.target === depsDialog) depsDialog.close();
    });
    $('#add-section').addEventListener('click', addSection);
    builderView.addEventListener('click', onBuilderClick);
    builderView.addEventListener('input', onBuilderInput);
    builderView.addEventListener('change', onBuilderChange);
    builderView.addEventListener('dragstart', onDragStart);
    builderView.addEventListener('dragover', onDragOver);
    builderView.addEventListener('dragleave', onDragLeave);
    builderView.addEventListener('drop', onDrop);
    builderView.addEventListener('dragend', () => {
        state.dragged = null;
        document.querySelectorAll('.display-section').forEach(element => {
            element.classList.remove('is-drop-target');
            element.style.opacity = '';
        });
        document.querySelectorAll('.placed-item').forEach(element => { element.style.opacity = ''; });
    });
    window.addEventListener('beforeunload', event => {
        if (state.draft && markDirty()) {
            event.preventDefault();
            event.returnValue = '';
        }
    });
}

function startLiveSources() {
    let socket, retry, stopped = false;
    const onVisibilityChange = () => {
        syncCsvPreviewTimer();
        if (document.hidden) return;
        if (state.pendingModuleRender) {
            state.pendingModuleRender = false;
            if (state.draft && !builderView.hidden) {
                if (state.draft.kind === 'table') { renderCatalogControls(); tableDesigner.render(); }
                if (state.draft.kind === 'ticker') tickerDesigner.render();
                if (state.draft.kind === 'carousel') carouselDesigner.render();
                if (isBroadcastKind(state.draft.kind)) broadcastDesigner.render();
                if (state.ontimeEnabled) void refreshScheduleRundown();
                schedulePreview();
            }
        }
        if (state.pendingPreviewRedraw) {
            state.pendingPreviewRedraw = false;
            if (state.draft && !builderView.hidden) {
                if (state.draft.kind === 'badge') refreshBoundDisplayNumbers($('#badge-designer'));
                schedulePreview();
            }
        }
        if (state.pendingLibraryRefresh) {
            state.pendingLibraryRefresh = false;
            if (!state.draft) renderLibrary();
        }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    const connect = () => {
        if (stopped) return;
        socket = new WebSocket(`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}`);
        socket.addEventListener('message', event => {
            let message;
            try { message = JSON.parse(event.data); } catch { return; }
            if (message.type === 'schedule-feed-update' && message.data) {
                state.scheduleFeed = message.data;
                if (state.draft && !builderView.hidden) {
                    if (document.hidden) state.pendingPreviewRedraw = true;
                    else schedulePreview();
                }
                return;
            }
            if (message.type === 'schedule-rundown-update') {
                if (message.data?.enabled === false) {
                    state.ontimeEnabled = false;
                    state.scheduleRundown = null;
                    if (state.draft && !builderView.hidden) {
                        if (document.hidden) { state.pendingModuleRender = true; return; }
                        if (state.draft.kind === 'table') { renderCatalogControls(); tableDesigner.render(); }
                        if (state.draft.kind === 'ticker') tickerDesigner.render();
                        if (state.draft.kind === 'carousel') carouselDesigner.render();
                        if (isBroadcastKind(state.draft.kind)) broadcastDesigner.render();
                        schedulePreview();
                    }
                    return;
                }
                if (!document.hidden && (state.draft?.table?.sourceMode === 'schedule' || state.draft?.ticker?.sourceMode === 'schedule' || state.draft?.carousel?.sourceMode === 'schedule' || state.draft?.timeline?.sourceMode === 'ontime' || state.draft?.lowerThird?.sourceMode === 'schedule' || state.draft?.quoteCard?.sourceMode === 'schedule')) {
                    void refreshScheduleRundown();
                } else {
                    state.scheduleRundown = null;
                }
                return;
            }
            if (message.type === 'ontime-update' && typeof message.data?.enabled === 'boolean' && state.ontimeEnabled !== message.data.enabled) {
                state.ontimeEnabled = message.data.enabled;
                if (state.draft && !builderView.hidden) {
                    if (document.hidden) { state.pendingModuleRender = true; return; }
                    if (state.draft.kind === 'table') { renderCatalogControls(); tableDesigner.render(); }
                    if (state.draft.kind === 'ticker') tickerDesigner.render();
                    if (state.draft.kind === 'carousel') carouselDesigner.render();
                    if (isBroadcastKind(state.draft.kind)) broadcastDesigner.render();
                    if (state.ontimeEnabled) void refreshScheduleRundown();
                    schedulePreview();
                }
                return;
            }
            if (message.type === 'variables-update' && message.data) {
                state.sets = message.data.sets || state.sets;
                state.variables = message.data.variables || state.variables;
                if (state.draft && !builderView.hidden) {
                    if (document.hidden) {
                        state.pendingPreviewRedraw = true;
                    } else {
                        if (state.draft.kind === 'badge') refreshBoundDisplayNumbers($('#badge-designer'));
                        schedulePreview();
                    }
                }
                return;
            }
            if ((message.type === 'variable-displays' || message.type === 'variable-displays-update') && message.data) {
                if (Array.isArray(message.data.displays)) state.displays = message.data.displays;
                if (Array.isArray(message.data.themes)) {
                    state.themes = message.data.themes;
                    updateThemesCountPill();
                }
                if (typeof message.data.defaultThemeId === 'string') state.defaultThemeId = message.data.defaultThemeId;
                if (message.data.usageCounts && typeof message.data.usageCounts === 'object') state.usageCounts = message.data.usageCounts;
                if (state.draft && !builderView.hidden) {
                    renderBuilderThemeBar();
                    if (document.hidden) state.pendingPreviewRedraw = true;
                    else schedulePreview();
                } else if (!state.draft) {
                    if (document.hidden) state.pendingLibraryRefresh = true;
                    else renderLibrary();
                }
            }
        });
        socket.addEventListener('close', () => { if (!stopped) retry = setTimeout(connect, 3000); });
    };
    connect();
    window.addEventListener('pagehide', () => {
        clearInterval(csvPreviewTimer);
        clearTimeout(csvPreviewDebounce);
        csvPreviewTimer = 0;
        stopped = true;
        clearTimeout(retry);
        socket?.close();
        document.removeEventListener('visibilitychange', onVisibilityChange);
        if (state.previewFrame) cancelAnimationFrame(state.previewFrame);
        window.OverlayShared?.cleanupNode?.($('#display-preview'));
    }, { once: true });
}

async function start() {
    installEvents();
    try {
        const filter = localStorage.getItem('streampulse:display-library:filter');
        if (filter === 'all' || ALL_KINDS.includes(filter)) state.libraryFilter = filter;
        const usage = localStorage.getItem('streampulse:display-library:usage');
        if (['all', 'used', 'unused'].includes(usage)) state.libraryUsage = usage;
        const sort = localStorage.getItem('streampulse:display-library:sort');
        if (['name', 'usage', 'kind'].includes(sort)) state.librarySort = sort;
        state.libraryLayout = localStorage.getItem('streampulse:display-library:layout') === 'list' ? 'list' : 'cards';
        state.builderView = localStorage.getItem('streampulse:display-library:view') === 'appearance' ? 'appearance' : 'design';
        $('#display-library-search').value = localStorage.getItem('streampulse:display-library:search') || '';
    } catch { /* Optional preferences. */ }
    applyLibraryLayout();
    try {
        await loadLibrary();
        const requestedId = new URLSearchParams(location.search).get('id');
        const requestedKind = new URLSearchParams(location.search).get('kind');
        if (requestedId) {
            const display = state.displays.find(candidate => candidate.id === requestedId);
            if (!display) showAlert('That saved display could not be found.');
            else beginDraft(display);
        } else if (ALL_KINDS.includes(requestedKind)) {
            addNewDisplay(requestedKind);
        }
        startLiveSources();
        const observer = new ResizeObserver(() => { if (state.draft && !builderView.hidden) schedulePreview(); });
        observer.observe($('#display-preview'));
        window.addEventListener('pagehide', () => observer.disconnect());
        window.addEventListener('pageshow', event => {
            if (!event.persisted) return;
            observer.observe($('#display-preview'));
            startLiveSources();
            syncCsvPreviewTimer();
        });
    } catch (error) {
        showAlert(`Could not load the Display Library or Variable Sets: ${error.message}. Check the server connection and retry.`, 'error');
        $('#display-list').innerHTML = '<div class="display-empty"><h3>Library could not be loaded</h3><p>Saved designs and source sets were not changed. Reload this page to retry.</p></div>';
        document.querySelectorAll('[data-new-kind]').forEach(button => { button.disabled = true; });
        const importBtn = $('#import-display-btn');
        if (importBtn) importBtn.disabled = true;
    }
}

start();
