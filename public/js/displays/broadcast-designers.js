'use strict';

import { bindCommonAppearance, esc, renderCommonAppearanceHtml } from './broadcast-designer-shared.js';
import { rowScopeOptionsHtml } from './display-form.js';
import { renderNumberAnimControls, handleNumberAnimInput } from './number-anim-controls.js';
import { applyTimelineGeometry, renderTimelineDesignerHtml } from './timeline-designer.js';

const KIND_PROP = {
    'lower-third': 'lowerThird',
    'quote-card': 'quoteCard',
    'status-bug': 'statusBug',
    leaderboard: 'leaderboard',
    'score-bug': 'scoreBug',
    'kpi-strip': 'kpiStrip',
    splits: 'splits',
    timeline: 'timeline',
    comparison: 'comparison',
    clock: 'clock'
};

const KIND_NORMALIZER = {
    'lower-third': 'normalizeLowerThird',
    'quote-card': 'normalizeQuoteCard',
    'status-bug': 'normalizeStatusBug',
    leaderboard: 'normalizeLeaderboard',
    'score-bug': 'normalizeScoreBug',
    'kpi-strip': 'normalizeKpiStrip',
    splits: 'normalizeSplits',
    timeline: 'normalizeTimeline',
    comparison: 'normalizeComparison',
    clock: 'normalizeClock'
};

const KIND_PRESETS = {
    'lower-third': 'LOWER_THIRD_PRESETS',
    'quote-card': 'QUOTE_CARD_PRESETS',
    'status-bug': 'STATUS_BUG_PRESETS',
    leaderboard: 'LEADERBOARD_PRESETS',
    'score-bug': 'SCORE_BUG_PRESETS',
    'kpi-strip': 'KPI_STRIP_PRESETS',
    splits: 'SPLITS_PRESETS',
    timeline: 'TIMELINE_PRESETS',
    comparison: 'COMPARISON_PRESETS',
    clock: 'CLOCK_PRESETS'
};

const GRIP_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.5"/><circle cx="15" cy="6" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="9" cy="18" r="1.5"/><circle cx="15" cy="18" r="1.5"/></svg>';

export function isBroadcastKind(kind) {
    return Object.prototype.hasOwnProperty.call(KIND_PROP, kind);
}

export function broadcastPropForKind(kind) {
    return KIND_PROP[kind] || '';
}

export function defaultBroadcastConfig(kind) {
    const fn = window.OverlayShared?.[KIND_NORMALIZER[kind]];
    return typeof fn === 'function' ? fn({}) : { style: {} };
}

function msToMmSs(ms) {
    const s = Math.max(0, Math.round((Number(ms) || 0) / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function mmSsToMs(str) {
    const parts = String(str || '').trim().split(':').map(Number);
    if (parts.some(n => !Number.isFinite(n))) return 0;
    if (parts.length === 3) return ((parts[0] * 3600) + (parts[1] * 60) + parts[2]) * 1000;
    if (parts.length === 2) return ((parts[0] * 60) + parts[1]) * 1000;
    return Math.max(0, parts[0] || 0) * 1000;
}

function setFieldOptions(sets, setId, selected, { includeLabel = false, numericOnly = false } = {}) {
    const set = (sets || []).find(s => s.id === setId);
    const fields = (set?.fields || []).filter(f => (!numericOnly || f.type === 'number' || f.type === 'counter'));
    return [
        `<option value="">— None —</option>`,
        includeLabel ? `<option value="label"${selected === 'label' ? ' selected' : ''}>Entry Name (label)</option>` : '',
        ...fields.map(f => `<option value="${esc(f.key)}"${selected === f.key ? ' selected' : ''}>${esc(f.label || f.key)} (${esc(f.type)})</option>`)
    ].join('');
}

function setOptions(sets, selected) {
    return `<option value="">— Select Variable Set —</option>`
        + (sets || []).map(s => `<option value="${esc(s.id)}"${selected === s.id ? ' selected' : ''}>${esc(s.name || s.id)}</option>`).join('');
}

function varOptions(variables, selected) {
    return `<option value="">— Select Variable —</option>`
        + (variables || []).map(v => `<option value="${esc(v.name)}"${selected === v.name ? ' selected' : ''}>${esc(v.name)} (${esc(v.type || 'text')})</option>`).join('');
}

function timerOptions(timers, selected) {
    const list = Object.values(timers || {});
    return `<option value="">— Select Timer —</option>`
        + list.map(t => `<option value="${esc(t.id)}"${selected === t.id ? ' selected' : ''}>${esc(t.label || t.name || t.id)}</option>`).join('');
}

function renderListCard(listKey, idx, bodyHtml) {
    return `
        <div class="bc-list-row" draggable="true" data-bc-list="${esc(listKey)}" data-bc-idx="${idx}" style="display:flex;align-items:flex-start;gap:8px;padding:8px 10px;border:1px solid var(--border);border-radius:8px;background:var(--bg-inset);">
            <span class="bc-drag-handle" title="Drag to reorder" style="cursor:grab;color:var(--text-muted);padding-top:6px;flex:none;">${GRIP_SVG}</span>
            <div style="flex:1;display:grid;gap:6px;min-width:0;">${bodyHtml}</div>
            <button type="button" class="btn btn-danger btn-sm" data-bc-list-del="${esc(listKey)}" data-bc-idx="${idx}" title="Remove item" style="flex:none;">×</button>
        </div>`;
}

export function createBroadcastDesigner(designHost, appearanceHost, {
    getDraft,
    getSets,
    getVariables,
    getTimers,
    getRundown = () => null,
    getOntimeEnabled = () => true,
    onScheduleSource = () => {},
    onChange,
    pickColor,
    pickFont
}) {
    let dragSrc = null;
    let tlSelectedFieldIdx = 0;
    function scheduleControls(cfg, roles) {
        const choices = window.OverlayShared?.scheduleFieldOptions?.(getRundown(), getSets()) || [];
        return `<label class="field-label"><span>Schedule range</span><select class="input" data-bc-f="scheduleRange">${[['current', 'Current only'], ['current-upcoming', 'Current and upcoming'], ['all', 'Entire rundown']].map(([value, label]) => `<option value="${value}"${cfg.scheduleRange === value ? ' selected' : ''}>${label}</option>`).join('')}</select></label>
            <label class="check-row"><input type="checkbox" data-bc-bool="scheduleIncludeBreaks"${cfg.scheduleIncludeBreaks ? ' checked' : ''}><span>Include breaks</span></label>
            ${roles.map(([key, label]) => {
                const current = cfg[key] || '';
                const options = choices.some(([value]) => value === current) || !current ? choices : [...choices, [current, `${current} (unavailable)`]];
                return `<label class="field-label"><span>${label}</span><select class="input" data-bc-f="${key}"><option value="">None</option>${options.map(([value, name]) => `<option value="${esc(value)}"${current === value ? ' selected' : ''}>${esc(name)}</option>`).join('')}</select></label>`;
            }).join('')}`;
    }

    function getCfg() {
        const d = getDraft();
        if (!d || !isBroadcastKind(d.kind)) return null;
        const prop = KIND_PROP[d.kind];
        if (!d[prop]) d[prop] = defaultBroadcastConfig(d.kind);
        return d[prop];
    }

    function renderDesign() {
        const d = getDraft();
        const cfg = getCfg();
        if (!designHost || !d || !cfg) return;
        const sets = getSets?.() || [];
        const vars = getVariables?.() || [];
        const timers = getTimers?.() || {};
        const k = d.kind;

        if (k === 'lower-third') {
            designHost.innerHTML = `
                <div class="inspector-section">
                    <div class="micro-head">Layout &amp; Motion</div>
                    <div class="dl-theme-form-grid">
                        <label class="field-label"><span>Layout</span><select class="input" data-bc-f="layout">${[['classic', 'Classic'], ['split', 'Split'], ['stacked', 'Stacked'], ['minimal-bar', 'Minimal Bar'], ['ribbon', 'Ribbon']].map(([v, l]) => `<option value="${v}"${cfg.layout === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
                        <label class="field-label"><span>Alignment</span><select class="input" data-bc-f="align">${[['left', 'Left'], ['center', 'Center'], ['right', 'Right']].map(([v, l]) => `<option value="${v}"${cfg.align === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
                        <label class="field-label"><span>Transition</span><select class="input" data-bc-f="transition">${[['slide-left', 'Slide Left'], ['slide-up', 'Slide Up'], ['wipe', 'Broadcast Wipe'], ['fade', 'Fade'], ['scale', 'Scale']].map(([v, l]) => `<option value="${v}"${cfg.transition === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
                        <label class="field-label"><span>Accent Bar</span><select class="input" data-bc-f="accentBar">${[['left', 'Left'], ['bottom', 'Bottom'], ['top', 'Top'], ['none', 'None']].map(([v, l]) => `<option value="${v}"${cfg.accentBar === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
                        <label class="field-label"><span>Headline Size (px)</span><input type="number" class="input" data-bc-num="headlineSize" min="14" max="72" value="${cfg.headlineSize}"></label>
                        <label class="field-label"><span>Auto-Hide (sec, 0 = manual)</span><input type="number" class="input" data-bc-num="autoHideSec" min="0" max="300" value="${cfg.autoHideSec}"></label>
                    </div>
                    <div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:6px;">
                        <label class="check-row"><input type="checkbox" data-bc-bool="showKicker" ${cfg.showKicker ? 'checked' : ''}><span>Kicker</span></label>
                        <label class="check-row"><input type="checkbox" data-bc-bool="showTag" ${cfg.showTag ? 'checked' : ''}><span>Tag Pill</span></label>
                        <label class="check-row"><input type="checkbox" data-bc-bool="showAvatar" ${cfg.showAvatar ? 'checked' : ''}><span>Avatar</span></label>
                        <label class="check-row"><input type="checkbox" data-bc-bool="uppercaseKicker" ${cfg.uppercaseKicker ? 'checked' : ''}><span>Uppercase Kicker</span></label>
                    </div>
                </div>
                <div class="inspector-section">
                    <div class="micro-head">Cue Source</div>
                    <div class="dl-theme-form-grid">
                        <label class="field-label"><span>Source Mode</span><select class="input" data-bc-f="sourceMode" data-bc-rerender="1"><option value="cues"${cfg.sourceMode === 'cues' ? ' selected' : ''}>Saved Cue Queue</option><option value="set"${cfg.sourceMode === 'set' ? ' selected' : ''}>Variable Set</option>${getOntimeEnabled() ? `<option value="schedule"${cfg.sourceMode === 'schedule' ? ' selected' : ''}>Ontime schedule</option>` : cfg.sourceMode === 'schedule' ? '<option value="schedule" selected disabled>Ontime schedule (disabled)</option>' : ''}</select></label>
                        ${cfg.sourceMode === 'schedule' ? scheduleControls(cfg, [['scheduleHeadlineField', 'Headline'], ['scheduleKickerField', 'Kicker'], ['scheduleTagField', 'Tag'], ['scheduleAvatarField', 'Avatar']]) : ''}
                        ${cfg.sourceMode === 'set' ? `
                            <label class="field-label"><span>Variable Set</span><select class="input" data-bc-f="setId" data-bc-rerender="1">${setOptions(sets, cfg.setId)}</select></label>
                            <label class="field-label"><span>Entries to include</span><select class="input" data-bc-f="rowScope">${rowScopeOptionsHtml(cfg.rowScope || 'all')}</select></label>
                            <label class="field-label"><span>Headline Field</span><select class="input" data-bc-f="headlineField">${setFieldOptions(sets, cfg.setId, cfg.headlineField, { includeLabel: true })}</select></label>
                            <label class="field-label"><span>Kicker Field</span><select class="input" data-bc-f="kickerField">${setFieldOptions(sets, cfg.setId, cfg.kickerField)}</select></label>
                            <label class="field-label"><span>Tag Field</span><select class="input" data-bc-f="tagField">${setFieldOptions(sets, cfg.setId, cfg.tagField)}</select></label>
                            <label class="field-label"><span>Avatar Field</span><select class="input" data-bc-f="avatarField">${setFieldOptions(sets, cfg.setId, cfg.avatarField)}</select></label>
                        ` : ''}
                    </div>
                    ${cfg.sourceMode === 'cues' ? `
                        <div style="display:grid;gap:8px;margin-top:8px;">
                            ${(cfg.cues || []).map((c, idx) => renderListCard('cues', idx, `
                                <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
                                    <input type="text" class="input" data-bc-item="cues" data-bc-idx="${idx}" data-bc-k="headline" value="${esc(c.headline)}" placeholder="Headline">
                                    <input type="text" class="input" data-bc-item="cues" data-bc-idx="${idx}" data-bc-k="kicker" value="${esc(c.kicker)}" placeholder="Kicker / Subhead">
                                    <input type="text" class="input" data-bc-item="cues" data-bc-idx="${idx}" data-bc-k="tag" value="${esc(c.tag)}" placeholder="Tag (e.g. LIVE)">
                                    <input type="text" class="input" data-bc-item="cues" data-bc-idx="${idx}" data-bc-k="avatar" value="${esc(c.avatar)}" placeholder="Avatar / Logo URL">
                                </div>
                            `)).join('')}
                            <button type="button" class="btn btn-secondary btn-sm" data-bc-list-add="cues">+ Add Cue</button>
                        </div>
                    ` : ''}
                </div>`;
        } else if (k === 'quote-card') {
            designHost.innerHTML = `
                <div class="inspector-section">
                    <div class="micro-head">Layout &amp; Display</div>
                    <div class="dl-theme-form-grid">
                        <label class="field-label"><span>Layout</span><select class="input" data-bc-f="layout">${[['editorial', 'Editorial'], ['callout', 'Callout'], ['spotlight', 'Spotlight'], ['minimal', 'Minimal']].map(([v, l]) => `<option value="${v}"${cfg.layout === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
                        <label class="field-label"><span>Transition</span><select class="input" data-bc-f="transition">${[['fade', 'Fade'], ['slide-up', 'Slide Up'], ['wipe', 'Wipe'], ['scale', 'Scale']].map(([v, l]) => `<option value="${v}"${cfg.transition === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
                        <label class="field-label"><span>Quote Size (px)</span><input type="number" class="input" data-bc-num="quoteSize" min="14" max="56" value="${cfg.quoteSize}"></label>
                        <label class="field-label"><span>Author Size (px)</span><input type="number" class="input" data-bc-num="authorSize" min="10" max="32" value="${cfg.authorSize}"></label>
                    </div>
                    <div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:6px;">
                        <label class="check-row"><input type="checkbox" data-bc-bool="showQuoteMark" ${cfg.showQuoteMark ? 'checked' : ''}><span>Quote Mark</span></label>
                        <label class="check-row"><input type="checkbox" data-bc-bool="showCategory" ${cfg.showCategory ? 'checked' : ''}><span>Category Pill</span></label>
                        <label class="check-row"><input type="checkbox" data-bc-bool="showAvatar" ${cfg.showAvatar ? 'checked' : ''}><span>Avatar</span></label>
                        <label class="check-row"><input type="checkbox" data-bc-bool="showRole" ${cfg.showRole ? 'checked' : ''}><span>Role / Source</span></label>
                    </div>
                </div>
                <div class="inspector-section">
                    <div class="micro-head">Quote Queue</div>
                    <div class="dl-theme-form-grid">
                        <label class="field-label"><span>Source Mode</span><select class="input" data-bc-f="sourceMode" data-bc-rerender="1"><option value="cues"${cfg.sourceMode === 'cues' ? ' selected' : ''}>Saved Quotes</option><option value="set"${cfg.sourceMode === 'set' ? ' selected' : ''}>Variable Set</option>${getOntimeEnabled() ? `<option value="schedule"${cfg.sourceMode === 'schedule' ? ' selected' : ''}>Ontime schedule</option>` : cfg.sourceMode === 'schedule' ? '<option value="schedule" selected disabled>Ontime schedule (disabled)</option>' : ''}</select></label>
                        ${cfg.sourceMode === 'schedule' ? scheduleControls(cfg, [['scheduleQuoteField', 'Quote'], ['scheduleAuthorField', 'Author'], ['scheduleRoleField', 'Role'], ['scheduleCategoryField', 'Category'], ['scheduleAvatarField', 'Avatar']]) : ''}
                        ${cfg.sourceMode === 'set' ? `
                            <label class="field-label"><span>Variable Set</span><select class="input" data-bc-f="setId" data-bc-rerender="1">${setOptions(sets, cfg.setId)}</select></label>
                            <label class="field-label"><span>Entries to include</span><select class="input" data-bc-f="rowScope">${rowScopeOptionsHtml(cfg.rowScope || 'all')}</select></label>
                            <label class="field-label"><span>Quote Field</span><select class="input" data-bc-f="quoteField">${setFieldOptions(sets, cfg.setId, cfg.quoteField, { includeLabel: true })}</select></label>
                            <label class="field-label"><span>Author Field</span><select class="input" data-bc-f="authorField">${setFieldOptions(sets, cfg.setId, cfg.authorField)}</select></label>
                            <label class="field-label"><span>Role Field</span><select class="input" data-bc-f="roleField">${setFieldOptions(sets, cfg.setId, cfg.roleField)}</select></label>
                            <label class="field-label"><span>Category Field</span><select class="input" data-bc-f="categoryField">${setFieldOptions(sets, cfg.setId, cfg.categoryField)}</select></label>
                        ` : ''}
                    </div>
                    ${cfg.sourceMode === 'cues' ? `
                        <div style="display:grid;gap:8px;margin-top:8px;">
                            ${(cfg.cues || []).map((c, idx) => renderListCard('cues', idx, `
                                <textarea class="input" rows="2" data-bc-item="cues" data-bc-idx="${idx}" data-bc-k="quote" placeholder="Quote text…">${esc(c.quote)}</textarea>
                                <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;">
                                    <input type="text" class="input" data-bc-item="cues" data-bc-idx="${idx}" data-bc-k="author" value="${esc(c.author)}" placeholder="Author">
                                    <input type="text" class="input" data-bc-item="cues" data-bc-idx="${idx}" data-bc-k="role" value="${esc(c.role)}" placeholder="Role / Context">
                                    <input type="text" class="input" data-bc-item="cues" data-bc-idx="${idx}" data-bc-k="category" value="${esc(c.category)}" placeholder="Category">
                                </div>
                            `)).join('')}
                            <button type="button" class="btn btn-secondary btn-sm" data-bc-list-add="cues">+ Add Quote</button>
                        </div>
                    ` : ''}
                </div>`;
        } else if (k === 'status-bug') {
            designHost.innerHTML = `
                <div class="inspector-section">
                    <div class="micro-head">Bug Layout &amp; Clock</div>
                    <div class="dl-theme-form-grid">
                        <label class="field-label"><span>Layout</span><select class="input" data-bc-f="layout">${[['pill', 'Pill'], ['tag', 'Broadcast Tag'], ['split-clock', 'Split Clock'], ['compact', 'Compact']].map(([v, l]) => `<option value="${v}"${cfg.layout === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
                        <label class="field-label"><span>Font Size (px)</span><input type="number" class="input" data-bc-num="fontSize" min="10" max="36" value="${cfg.fontSize}"></label>
                        <label class="field-label"><span>Source Mode</span><select class="input" data-bc-f="sourceMode" data-bc-rerender="1"><option value="states"${cfg.sourceMode === 'states' ? ' selected' : ''}>Preset States</option><option value="variable"${cfg.sourceMode === 'variable' ? ' selected' : ''}>Bound Variable</option></select></label>
                        ${cfg.sourceMode === 'variable' ? `<label class="field-label"><span>Variable</span><select class="input" data-bc-f="variableName">${varOptions(vars, cfg.variableName)}</select></label>` : `<label class="field-label"><span>Clock Format</span><select class="input" data-bc-f="clockFormat">${[['12h', '12-Hour'], ['24h', '24-Hour'], ['seconds', 'With Seconds']].map(([v, l]) => `<option value="${v}"${cfg.clockFormat === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>`}
                    </div>
                    <div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:6px;">
                        <label class="check-row"><input type="checkbox" data-bc-bool="showDot" ${cfg.showDot ? 'checked' : ''}><span>Indicator Dot</span></label>
                        <label class="check-row"><input type="checkbox" data-bc-bool="showSublabel" ${cfg.showSublabel ? 'checked' : ''}><span>Sublabel</span></label>
                        <label class="check-row"><input type="checkbox" data-bc-bool="showClock" ${cfg.showClock ? 'checked' : ''}><span>Live Clock</span></label>
                    </div>
                </div>
                ${cfg.sourceMode === 'states' ? `
                    <div class="inspector-section">
                        <div class="micro-head">Status States</div>
                        <div style="display:grid;gap:8px;">
                            ${(cfg.states || []).map((st, idx) => renderListCard('states', idx, `
                                <div style="display:grid;grid-template-columns:1fr 1fr auto;gap:6px;align-items:center;">
                                    <input type="text" class="input" data-bc-item="states" data-bc-idx="${idx}" data-bc-k="label" value="${esc(st.label)}" placeholder="LIVE">
                                    <input type="text" class="input" data-bc-item="states" data-bc-idx="${idx}" data-bc-k="sublabel" value="${esc(st.sublabel)}" placeholder="Sublabel">
                                    <input type="color" data-bc-item="states" data-bc-idx="${idx}" data-bc-k="color" value="${esc(/^#[a-f0-9]{6}/i.test(st.color) ? st.color.slice(0, 7) : '#ef4444')}" style="width:32px;height:30px;padding:0;border:none;background:none;">
                                </div>
                            `)).join('')}
                            <button type="button" class="btn btn-secondary btn-sm" data-bc-list-add="states">+ Add State</button>
                        </div>
                    </div>
                ` : ''}`;
        } else if (k === 'leaderboard') {
            designHost.innerHTML = `
                <div class="inspector-section">
                    <div class="micro-head">Data Source &amp; Ranking</div>
                    <div class="dl-theme-form-grid">
                        <label class="field-label"><span>Header Title</span><input type="text" class="input" data-bc-f="title" value="${esc(cfg.title)}"></label>
                        <label class="field-label"><span>Layout</span><select class="input" data-bc-f="layout">${[['bars', 'Proportional Bars'], ['table', 'Clean Table'], ['compact', 'Compact'], ['podium', 'Podium Focus']].map(([v, l]) => `<option value="${v}"${cfg.layout === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
                        <label class="field-label"><span>Variable Set</span><select class="input" data-bc-f="setId" data-bc-rerender="1">${setOptions(sets, cfg.setId)}</select></label>
                        <label class="field-label"><span>Entries to include</span><select class="input" data-bc-f="rowScope">${rowScopeOptionsHtml(cfg.rowScope || 'all')}</select></label>
                        <label class="field-label"><span>Score Field</span><select class="input" data-bc-f="scoreField">${setFieldOptions(sets, cfg.setId, cfg.scoreField, { numericOnly: true })}</select></label>
                        <label class="field-label"><span>Subtitle Field</span><select class="input" data-bc-f="subtitleField">${setFieldOptions(sets, cfg.setId, cfg.subtitleField)}</select></label>
                        <label class="field-label"><span>Avatar Field</span><select class="input" data-bc-f="avatarField">${setFieldOptions(sets, cfg.setId, cfg.avatarField)}</select></label>
                        <label class="field-label"><span>Sort Direction</span><select class="input" data-bc-f="sortDir"><option value="desc"${cfg.sortDir === 'desc' ? ' selected' : ''}>Highest First</option><option value="asc"${cfg.sortDir === 'asc' ? ' selected' : ''}>Lowest First</option></select></label>
                        <label class="field-label"><span>Max Rows</span><input type="number" class="input" data-bc-num="maxRows" min="2" max="30" value="${cfg.maxRows}"></label>
                        <label class="field-label"><span>Score Prefix</span><input type="text" class="input" data-bc-f="scorePrefix" value="${esc(cfg.scorePrefix)}"></label>
                        <label class="field-label"><span>Score Suffix</span><input type="text" class="input" data-bc-f="scoreSuffix" value="${esc(cfg.scoreSuffix)}"></label>
                        <label class="field-label"><span>Font Size (px)</span><input type="number" class="input" data-bc-num="fontSize" min="11" max="32" value="${cfg.fontSize}"></label>
                        <label class="field-label"><span>Row Gap (px)</span><input type="number" class="input" data-bc-num="rowGap" min="2" max="24" value="${cfg.rowGap}"></label>
                    </div>
                    <div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:6px;">
                        <label class="check-row"><input type="checkbox" data-bc-bool="showHeader" ${cfg.showHeader ? 'checked' : ''}><span>Header</span></label>
                        <label class="check-row"><input type="checkbox" data-bc-bool="showRank" ${cfg.showRank ? 'checked' : ''}><span>Rank #</span></label>
                        <label class="check-row"><input type="checkbox" data-bc-bool="showBar" ${cfg.showBar ? 'checked' : ''}><span>Score Bars</span></label>
                        <label class="check-row"><input type="checkbox" data-bc-bool="showAvatar" ${cfg.showAvatar ? 'checked' : ''}><span>Avatars</span></label>
                        <label class="check-row"><input type="checkbox" data-bc-bool="highlightTop3" ${cfg.highlightTop3 ? 'checked' : ''}><span>Top-3 Podium Colors</span></label>
                    </div>
                </div>`;
        } else if (k === 'score-bug') {
            designHost.innerHTML = `
                <div class="inspector-section">
                    <div class="micro-head">Match Configuration</div>
                    <div class="dl-theme-form-grid">
                        <label class="field-label"><span>Layout</span><select class="input" data-bc-f="layout">${[['bar', 'Horizontal Bar'], ['split', 'Split HUD'], ['stacked', 'Stacked'], ['compact', 'Compact Codes']].map(([v, l]) => `<option value="${v}"${cfg.layout === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
                        <label class="field-label"><span>Source Mode</span><select class="input" data-bc-f="sourceMode" data-bc-rerender="1"><option value="manual"${cfg.sourceMode === 'manual' ? ' selected' : ''}>Live Operator / Companion</option><option value="variables"${cfg.sourceMode === 'variables' ? ' selected' : ''}>Bound Variables</option></select></label>
                        <label class="field-label"><span>Round Label</span><input type="text" class="input" data-bc-f="roundLabel" value="${esc(cfg.roundLabel)}"></label>
                        <label class="field-label"><span>Best Of (Series Pips)</span><select class="input" data-bc-num="bestOf">${[[0, 'Hidden'], [3, 'Best of 3'], [5, 'Best of 5'], [7, 'Best of 7'], [9, 'Best of 9']].map(([v, l]) => `<option value="${v}"${Number(cfg.bestOf) === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
                        <label class="field-label"><span>Font Size (px)</span><input type="number" class="input" data-bc-num="fontSize" min="12" max="48" value="${cfg.fontSize}"></label>
                    </div>
                    <div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:6px;">
                        <label class="check-row"><input type="checkbox" data-bc-bool="showRound" ${cfg.showRound ? 'checked' : ''}><span>Round Label</span></label>
                        <label class="check-row"><input type="checkbox" data-bc-bool="showSeries" ${cfg.showSeries ? 'checked' : ''}><span>Series Pips</span></label>
                        <label class="check-row"><input type="checkbox" data-bc-bool="showLogos" ${cfg.showLogos ? 'checked' : ''}><span>Team Logos</span></label>
                    </div>
                </div>
                <div class="inspector-section">
                    <div class="micro-head">Side A &amp; Side B</div>
                    <div class="dl-theme-form-grid">
                        <label class="field-label"><span>Side A Name</span><input type="text" class="input" data-bc-side="sideA" data-bc-k="name" value="${esc(cfg.sideA?.name)}"></label>
                        <label class="field-label"><span>Side B Name</span><input type="text" class="input" data-bc-side="sideB" data-bc-k="name" value="${esc(cfg.sideB?.name)}"></label>
                        <label class="field-label"><span>Side A Short</span><input type="text" class="input" data-bc-side="sideA" data-bc-k="shortName" value="${esc(cfg.sideA?.shortName)}"></label>
                        <label class="field-label"><span>Side B Short</span><input type="text" class="input" data-bc-side="sideB" data-bc-k="shortName" value="${esc(cfg.sideB?.shortName)}"></label>
                        <label class="field-label"><span>Side A Color</span><input type="color" data-bc-side="sideA" data-bc-k="color" value="${esc(/^#[a-f0-9]{6}/i.test(cfg.sideA?.color) ? cfg.sideA.color.slice(0, 7) : '#38bdf8')}"></label>
                        <label class="field-label"><span>Side B Color</span><input type="color" data-bc-side="sideB" data-bc-k="color" value="${esc(/^#[a-f0-9]{6}/i.test(cfg.sideB?.color) ? cfg.sideB.color.slice(0, 7) : '#f43f5e')}"></label>
                        <label class="field-label"><span>Side A Logo URL</span><input type="text" class="input" data-bc-side="sideA" data-bc-k="logo" value="${esc(cfg.sideA?.logo)}" placeholder="Optional logo URL"></label>
                        <label class="field-label"><span>Side B Logo URL</span><input type="text" class="input" data-bc-side="sideB" data-bc-k="logo" value="${esc(cfg.sideB?.logo)}" placeholder="Optional logo URL"></label>
                        ${cfg.sourceMode === 'variables' ? `
                            <label class="field-label"><span>Side A Score Var</span><select class="input" data-bc-f="scoreAVar">${varOptions(vars, cfg.scoreAVar)}</select></label>
                            <label class="field-label"><span>Side B Score Var</span><select class="input" data-bc-f="scoreBVar">${varOptions(vars, cfg.scoreBVar)}</select></label>
                        ` : ''}
                    </div>
                </div>`;
        } else if (k === 'kpi-strip') {
            designHost.innerHTML = `
                <div class="inspector-section">
                    <div class="micro-head">Strip Layout</div>
                    <div class="dl-theme-form-grid">
                        <label class="field-label"><span>Layout</span><select class="input" data-bc-f="layout">${[['horizontal', 'Horizontal Strip'], ['vertical', 'Vertical Stack'], ['grid', 'Grid']].map(([v, l]) => `<option value="${v}"${cfg.layout === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
                        <label class="field-label"><span>Grid Columns</span><input type="number" class="input" data-bc-num="columns" min="1" max="6" value="${cfg.columns}"></label>
                        <label class="field-label"><span>Value Size (px)</span><input type="number" class="input" data-bc-num="valueSize" min="14" max="56" value="${cfg.valueSize}"></label>
                        <label class="field-label"><span>Label Size (px)</span><input type="number" class="input" data-bc-num="labelSize" min="9" max="24" value="${cfg.labelSize}"></label>
                    </div>
                    <div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:6px;">
                        <label class="check-row"><input type="checkbox" data-bc-bool="dividers" ${cfg.dividers ? 'checked' : ''}><span>Clean Dividers</span></label>
                        <label class="check-row"><input type="checkbox" data-bc-bool="flashOnChange" ${cfg.flashOnChange ? 'checked' : ''}><span>Flash on Update</span></label>
                    </div>
                </div>
                ${renderNumberAnimControls(cfg.numberAnim, { compactHeading: true })}
                <div class="inspector-section">
                    <div class="micro-head">Metrics</div>
                    <div style="display:grid;gap:8px;">
                        ${(cfg.items || []).map((it, idx) => renderListCard('items', idx, `
                            <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
                                <input type="text" class="input" data-bc-item="items" data-bc-idx="${idx}" data-bc-k="label" value="${esc(it.label)}" placeholder="Label">
                                <select class="input" data-bc-item="items" data-bc-idx="${idx}" data-bc-k="sourceType" data-bc-rerender="1">
                                    <option value="template"${it.sourceType === 'template' ? ' selected' : ''}>Template / Static</option>
                                    <option value="variable"${it.sourceType === 'variable' ? ' selected' : ''}>Variable</option>
                                    <option value="timer"${it.sourceType === 'timer' ? ' selected' : ''}>Timer</option>
                                </select>
                                ${it.sourceType === 'variable'
                                    ? `<select class="input" data-bc-item="items" data-bc-idx="${idx}" data-bc-k="variableName">${varOptions(vars, it.variableName)}</select>`
                                    : it.sourceType === 'timer'
                                        ? `<select class="input" data-bc-item="items" data-bc-idx="${idx}" data-bc-k="timerId">${timerOptions(timers, it.timerId)}</select>`
                                        : `<input type="text" class="input" data-bc-item="items" data-bc-idx="${idx}" data-bc-k="valueTemplate" value="${esc(it.valueTemplate)}" placeholder="Value or {{var.x}}">`}
                                <div style="display:flex;gap:4px;">
                                    <input type="text" class="input" data-bc-item="items" data-bc-idx="${idx}" data-bc-k="prefix" value="${esc(it.prefix)}" placeholder="Pre" style="width:56px;">
                                    <input type="text" class="input" data-bc-item="items" data-bc-idx="${idx}" data-bc-k="suffix" value="${esc(it.suffix)}" placeholder="Suf" style="width:56px;">
                                </div>
                            </div>
                        `)).join('')}
                        <button type="button" class="btn btn-secondary btn-sm" data-bc-list-add="items">+ Add Metric</button>
                    </div>
                </div>`;
        } else if (k === 'splits') {
            designHost.innerHTML = `
                <div class="inspector-section">
                    <div class="micro-head">Splits Setup</div>
                    <div class="dl-theme-form-grid">
                        <label class="field-label"><span>Run Title</span><input type="text" class="input" data-bc-f="title" value="${esc(cfg.title)}"></label>
                        <label class="field-label"><span>Subtitle</span><input type="text" class="input" data-bc-f="subtitle" value="${esc(cfg.subtitle)}"></label>
                        <label class="field-label"><span>Linked Timer</span><select class="input" data-bc-f="timerId">${timerOptions(timers, cfg.timerId)}</select></label>
                        <label class="field-label"><span>Max Visible Splits</span><input type="number" class="input" data-bc-num="maxVisible" min="3" max="25" value="${cfg.maxVisible}"></label>
                        <label class="field-label"><span>Font Size (px)</span><input type="number" class="input" data-bc-num="fontSize" min="10" max="28" value="${cfg.fontSize}"></label>
                    </div>
                    <div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:6px;">
                        <label class="check-row"><input type="checkbox" data-bc-bool="showHeader" ${cfg.showHeader ? 'checked' : ''}><span>Header</span></label>
                        <label class="check-row"><input type="checkbox" data-bc-bool="showDelta" ${cfg.showDelta ? 'checked' : ''}><span>+/- Deltas</span></label>
                        <label class="check-row"><input type="checkbox" data-bc-bool="showPb" ${cfg.showPb ? 'checked' : ''}><span>PB Times</span></label>
                    </div>
                </div>
                <div class="inspector-section">
                    <div class="micro-head">Segments (PB &amp; Best in mm:ss)</div>
                    <div style="display:grid;gap:8px;">
                        ${(cfg.segments || []).map((seg, idx) => renderListCard('segments', idx, `
                            <div style="display:grid;grid-template-columns:1fr 84px 84px;gap:6px;">
                                <input type="text" class="input" data-bc-item="segments" data-bc-idx="${idx}" data-bc-k="name" value="${esc(seg.name)}" placeholder="Segment name">
                                <input type="text" class="input" data-bc-split-ms="pbMs" data-bc-idx="${idx}" value="${esc(msToMmSs(seg.pbMs))}" placeholder="PB mm:ss" title="PB Cumulative Time (mm:ss)">
                                <input type="text" class="input" data-bc-split-ms="bestMs" data-bc-idx="${idx}" value="${esc(msToMmSs(seg.bestMs))}" placeholder="Best" title="Gold Best Time (mm:ss)">
                            </div>
                        `)).join('')}
                        <button type="button" class="btn btn-secondary btn-sm" data-bc-list-add="segments">+ Add Split</button>
                    </div>
                </div>`;
        } else if (k === 'timeline') {
            designHost.innerHTML = renderTimelineDesignerHtml({
                cfg,
                sets,
                setOptions,
                setFieldOptions,
                renderListCard,
                selectedFieldIdx: tlSelectedFieldIdx,
                ontimeEnabled: getOntimeEnabled(),
                allowVarColor: Boolean(pickColor)
            });
        } else if (k === 'comparison') {
            const set = sets.find(s => s.id === cfg.setId);
            const roster = set?.roster || [];
            const numFields = (set?.fields || []).filter(f => f.type === 'number' || f.type === 'counter');
            const entryOpts = sel => `<option value="">— Auto —</option>` + roster.map(e => `<option value="${esc(e.id)}"${sel === e.id ? ' selected' : ''}>${esc(e.label || e.id)}</option>`).join('');
            designHost.innerHTML = `
                <div class="inspector-section">
                    <div class="micro-head">Comparison Source</div>
                    <div class="dl-theme-form-grid">
                        <label class="field-label"><span>Header Title</span><input type="text" class="input" data-bc-f="title" value="${esc(cfg.title)}"></label>
                        <label class="field-label"><span>Layout</span><select class="input" data-bc-f="layout">${[['bars', 'Opposing Bars'], ['versus', 'Versus Card'], ['compact', 'Compact']].map(([v, l]) => `<option value="${v}"${cfg.layout === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
                        <label class="field-label"><span>Variable Set</span><select class="input" data-bc-f="setId" data-bc-rerender="1">${setOptions(sets, cfg.setId)}</select></label>
                        <label class="field-label"><span>Avatar Field</span><select class="input" data-bc-f="avatarField">${setFieldOptions(sets, cfg.setId, cfg.avatarField)}</select></label>
                        <label class="field-label"><span>Left Entry</span><select class="input" data-bc-f="leftEntryId">${entryOpts(cfg.leftEntryId)}</select></label>
                        <label class="field-label"><span>Right Entry</span><select class="input" data-bc-f="rightEntryId">${entryOpts(cfg.rightEntryId)}</select></label>
                        <label class="field-label"><span>Left Color</span><input type="color" data-bc-f="leftColor" value="${esc(/^#[a-f0-9]{6}/i.test(cfg.leftColor) ? cfg.leftColor.slice(0, 7) : '#38bdf8')}"></label>
                        <label class="field-label"><span>Right Color</span><input type="color" data-bc-f="rightColor" value="${esc(/^#[a-f0-9]{6}/i.test(cfg.rightColor) ? cfg.rightColor.slice(0, 7) : '#f43f5e')}"></label>
                        <label class="field-label"><span>Font Size (px)</span><input type="number" class="input" data-bc-num="fontSize" min="10" max="28" value="${cfg.fontSize}"></label>
                    </div>
                    <div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:6px;">
                        <label class="check-row"><input type="checkbox" data-bc-bool="showHeader" ${cfg.showHeader ? 'checked' : ''}><span>Header</span></label>
                        <label class="check-row"><input type="checkbox" data-bc-bool="showAvatars" ${cfg.showAvatars ? 'checked' : ''}><span>Avatars</span></label>
                        <label class="check-row"><input type="checkbox" data-bc-bool="showWinnerBadge" ${cfg.showWinnerBadge ? 'checked' : ''}><span>Winner Highlight</span></label>
                    </div>
                    ${numFields.length ? `
                        <div style="margin-top:10px;">
                            <div class="micro-head" style="margin-bottom:6px;">Stat Fields (leave all unchecked for auto)</div>
                            <div style="display:flex;gap:10px;flex-wrap:wrap;">
                                ${numFields.map(f => `<label class="check-row"><input type="checkbox" data-bc-stat-field="${esc(f.key)}" ${(cfg.statFields || []).includes(f.key) ? 'checked' : ''}><span>${esc(f.label || f.key)}</span></label>`).join('')}
                            </div>
                        </div>
                    ` : ''}
                </div>`;
        } else if (k === 'clock') {
            const tzChoices = [
                ['local', 'Local System Time'],
                ['America/New_York', 'Eastern (America/New_York)'],
                ['America/Chicago', 'Central (America/Chicago)'],
                ['America/Denver', 'Mountain (America/Denver)'],
                ['America/Los_Angeles', 'Pacific (America/Los_Angeles)'],
                ['UTC', 'UTC'],
                ['Europe/London', 'London (Europe/London)'],
                ['Europe/Berlin', 'Central Europe (Europe/Berlin)'],
                ['Asia/Tokyo', 'Tokyo (Asia/Tokyo)']
            ];
            const isKnownTz = tzChoices.some(([v]) => v === cfg.timeZone);
            designHost.innerHTML = `
                <div class="inspector-section">
                    <div class="micro-head">Clock Mode &amp; Layout</div>
                    <div class="dl-theme-form-grid">
                        <label class="field-label"><span>Mode</span><select class="input" data-bc-f="mode" data-bc-rerender="1">${[['digital', 'Digital'], ['analog', 'Analog Watch'], ['analog-digital', 'Analog + Digital']].map(([v, l]) => `<option value="${v}"${cfg.mode === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
                        <label class="field-label"><span>Layout</span><select class="input" data-bc-f="layout">${[['inline', 'Inline Broadcast Strip'], ['stacked', 'Stacked'], ['split', 'Split (Date | Time)'], ['minimal', 'Minimal']].map(([v, l]) => `<option value="${v}"${cfg.layout === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
                        <label class="field-label"><span>Optional Label</span><input type="text" class="input" data-bc-f="label" value="${esc(cfg.label)}" placeholder="e.g. STUDIO TIME"></label>
                        <label class="field-label"><span>Colon Animation</span><select class="input" data-bc-f="colonStyle">${[['steady', 'Steady'], ['blink', 'Digital Blink'], ['pulse', 'Smooth Pulse']].map(([v, l]) => `<option value="${v}"${cfg.colonStyle === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
                        <label class="field-label"><span>Time Font Size (px)</span><input type="number" class="input" data-bc-num="timeSize" min="14" max="96" value="${cfg.timeSize}"></label>
                        <label class="field-label"><span>Date Font Size (px)</span><input type="number" class="input" data-bc-num="dateSize" min="10" max="42" value="${cfg.dateSize}"></label>
                        <label class="field-label"><span>AM / PM Size (%)</span><input type="number" class="input" data-bc-num="ampmScale" min="30" max="120" value="${cfg.ampmScale ?? 55}"></label>
                        <label class="field-label"><span>Timezone Size (%)</span><input type="number" class="input" data-bc-num="tzScale" min="30" max="120" value="${cfg.tzScale ?? 48}"></label>
                    </div>
                    <div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:6px;">
                        <label class="check-row"><input type="checkbox" data-bc-bool="hour12" ${cfg.hour12 ? 'checked' : ''}><span>12-Hour Clock</span></label>
                        <label class="check-row"><input type="checkbox" data-bc-bool="showAmPm" ${cfg.showAmPm ? 'checked' : ''}><span>AM / PM</span></label>
                        <label class="check-row"><input type="checkbox" data-bc-bool="padHours" ${cfg.padHours ? 'checked' : ''}><span>Leading Zero (09:00)</span></label>
                        <label class="check-row"><input type="checkbox" data-bc-bool="showSeconds" ${cfg.showSeconds ? 'checked' : ''}><span>Show Seconds</span></label>
                    </div>
                </div>
                <div class="inspector-section">
                    <div class="micro-head">Date, Timezone &amp; Verbosity</div>
                    <div class="dl-theme-form-grid">
                        <label class="field-label"><span>Date Format</span><select class="input" data-bc-f="dateFormat" data-bc-rerender="1">${[['none', 'Hidden (Time Only)'], ['iso', 'ISO (2026-12-19)'], ['short', 'Short (12/19/26)'], ['medium', 'Medium (Dec 19, 2026)'], ['long', 'Long (December 19, 2026)'], ['full', 'Full (Saturday, December 19, 2026)'], ['weekday-short', 'Weekday Short (Sat, Dec 19)'], ['custom', 'Custom Pattern']].map(([v, l]) => `<option value="${v}"${cfg.dateFormat === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
                        ${cfg.dateFormat === 'custom' ? `<label class="field-label"><span>Custom Pattern (YYYY, MMM, DD, ddd)</span><input type="text" class="input" data-bc-f="customDateFormat" value="${esc(cfg.customDateFormat)}" placeholder="ddd, MMM DD YYYY"></label>` : ''}
                        <label class="field-label"><span>Timezone</span><select class="input" data-bc-f="timeZone">${tzChoices.map(([v, l]) => `<option value="${esc(v)}"${cfg.timeZone === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}${!isKnownTz ? `<option value="${esc(cfg.timeZone)}" selected>${esc(cfg.timeZone)}</option>` : ''}</select></label>
                        <label class="field-label"><span>Timezone Display</span><select class="input" data-bc-f="tzDisplay" data-bc-rerender="1">${[['none', 'Hidden'], ['short', 'Short (EST)'], ['long', 'Full (Eastern Standard Time)'], ['offset', 'Offset (GMT-5)'], ['custom', 'Custom Label']].map(([v, l]) => `<option value="${v}"${cfg.tzDisplay === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
                        ${cfg.tzDisplay === 'custom' ? `<label class="field-label"><span>Custom TZ Label</span><input type="text" class="input" data-bc-f="customTzLabel" value="${esc(cfg.customTzLabel)}" placeholder="e.g. ET"></label>` : ''}
                        <label class="field-label"><span>Locale</span><select class="input" data-bc-f="locale">${[['en-US', 'English (US)'], ['en-GB', 'English (UK)'], ['en-CA', 'English (CA)'], ['de-DE', 'Deutsch'], ['fr-FR', 'Français'], ['ja-JP', '日本語']].map(([v, l]) => `<option value="${v}"${cfg.locale === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
                    </div>
                </div>
                ${cfg.mode !== 'digital' ? `
                    <div class="inspector-section">
                        <div class="micro-head">Analog Watch Face</div>
                        <div class="dl-theme-form-grid">
                            <label class="field-label"><span>Dial Markers</span><select class="input" data-bc-f="dialStyle">${[['ticks', '60 Ticks (Swiss)'], ['numbers', 'Arabic (1–12)'], ['roman', 'Roman (I–XII)'], ['minimal', '4 Cardinal Dots'], ['none', 'Clean Face']].map(([v, l]) => `<option value="${v}"${cfg.dialStyle === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
                            <label class="field-label"><span>Second Hand Motion</span><select class="input" data-bc-f="secondMotion"><option value="tick"${cfg.secondMotion === 'tick' ? ' selected' : ''}>Crisp 1s Tick (Lowest CPU)</option><option value="sweep"${cfg.secondMotion === 'sweep' ? ' selected' : ''}>Smooth Sweep</option></select></label>
                            <label class="field-label"><span>Dial Diameter (px)</span><input type="number" class="input" data-bc-num="dialSize" min="64" max="360" value="${cfg.dialSize}"></label>
                        </div>
                    </div>
                ` : ''}`;
        }
    }

    function renderAppearance() {
        const d = getDraft();
        const cfg = getCfg();
        if (!appearanceHost || !d || !cfg) return;
        const presets = window.OverlayShared?.[KIND_PRESETS[d.kind]] || {};
        appearanceHost.innerHTML = renderCommonAppearanceHtml(cfg.style || {}, presets, {
            allowVarColor: Boolean(pickColor),
            allowVarFont: Boolean(pickFont)
        });
    }

    function render() {
        renderDesign();
        renderAppearance();
    }

    if (appearanceHost) {
        bindCommonAppearance(appearanceHost, {
            getStyle: () => getCfg()?.style,
            applyPreset: presetId => {
                const d = getDraft();
                const cfg = getCfg();
                if (!d || !cfg) return;
                const preset = window.OverlayShared?.[KIND_PRESETS[d.kind]]?.[presetId];
                if (!preset) return;
                for (const prop of [
                    'layout', 'stripStyle', 'accentBar', 'transition', 'showQuoteMark', 'showDot', 'showClock', 'showBar',
                    'highlightTop3', 'dividers', 'mode', 'dateFormat', 'tzDisplay', 'showSeconds', 'dialStyle', 'secondMotion',
                    'sourceMode', 'eventWindow', 'showHeader', 'showCurrent', 'showNowBadge', 'maxItems', 'rotateSeconds', 'rotateTransition',
                    'align', 'currentEmphasis', 'upcomingStyle', 'upcomingOpacity', 'pastOpacity', 'currentTitleSize', 'upcomingTitleSize',
                    'metaSize', 'timeSize', 'badgeSize', 'currentWeight', 'upcomingWeight', 'nowLabel', 'upNextLabel',
                    'upcomingHeader', 'currentBadgeMode', 'currentBadgePosition', 'currentTimeMode', 'upcomingTimePosition',
                    'showArt', 'artPosition', 'artCurrentSize', 'artUpcomingSize', 'artAspect', 'artRadius', 'artFit', 'artBorderWidth', 'artBgOpacity',
                    'relativeTimeStyle', 'showRelativeTime', 'showMeta'
                ]) {
                    if (preset[prop] !== undefined) cfg[prop] = preset[prop];
                }
                if (Array.isArray(preset.itemFields)) {
                    cfg.itemFields = JSON.parse(JSON.stringify(preset.itemFields));
                }
                if (preset.style) cfg.style = { ...(cfg.style || {}), ...JSON.parse(JSON.stringify(preset.style)) };
            },
            rerender: render,
            onChange,
            pickColor,
            pickFont
        });
    }

    if (designHost && !designHost._bcBound) {
        designHost._bcBound = true;
        designHost.addEventListener('click', e => {
            const cfg = getCfg();
            const d = getDraft();
            if (!cfg || !d) return;
            const resetColorsBtn = e.target.closest('[data-bc-tl-reset-colors]');
            if (resetColorsBtn) {
                e.preventDefault();
                for (const ck of ['headerColor', 'currentBg', 'currentBorder', 'currentTitleColor', 'currentMetaColor', 'nowBadgeBg', 'nowBadgeColor', 'upcomingBg', 'upcomingBorder', 'upcomingTitleColor', 'upcomingMetaColor', 'timePillBg', 'timePillColor']) {
                    cfg[ck] = '';
                }
                renderDesign();
                onChange();
                return;
            }
            const setColBtn = e.target.closest('[data-bc-f-set-color]');
            if (setColBtn) {
                cfg[setColBtn.dataset.bcFSetColor] = setColBtn.dataset.bcFVal ?? '';
                renderDesign();
                onChange();
                return;
            }
            const varColBtn = e.target.closest('[data-bc-f-var-color]');
            if (varColBtn && pickColor) {
                const key = varColBtn.dataset.bcFVarColor;
                pickColor({
                    onSelect: token => {
                        const c = getCfg();
                        if (!c) return;
                        c[key] = token;
                        renderDesign();
                        onChange();
                    }
                });
                return;
            }
            const geomBtn = e.target.closest('[data-bc-tl-geom]');
            if (geomBtn) {
                applyTimelineGeometry(cfg, geomBtn.dataset.bcTlGeom);
                renderDesign();
                onChange();
                return;
            }
            const toggleInlineBtn = e.target.closest('[data-bc-tl-toggle-inline]');
            if (toggleInlineBtn) {
                e.stopPropagation();
                const idx = Number(toggleInlineBtn.dataset.bcTlToggleInline);
                if (cfg.itemFields?.[idx]) {
                    cfg.itemFields[idx].inline = !cfg.itemFields[idx].inline;
                    tlSelectedFieldIdx = idx;
                    renderDesign();
                    onChange();
                }
                return;
            }
            const pickFieldBtn = e.target.closest('[data-bc-tl-pick-field]');
            if (pickFieldBtn && !e.target.closest('[data-bc-list-del]')) {
                e.stopPropagation();
                tlSelectedFieldIdx = Number(pickFieldBtn.dataset.bcTlPickField) || 0;
                renderDesign();
                return;
            }
            const zoneEl = e.target.closest('[data-bc-tl-zone]');
            if (zoneEl && !e.target.closest('[data-bc-tl-pick-field]')) {
                const list = cfg.itemFields || [];
                const idx = Math.max(0, Math.min(list.length - 1, tlSelectedFieldIdx));
                if (list[idx]) {
                    list[idx].slot = zoneEl.dataset.bcTlZone;
                    renderDesign();
                    onChange();
                }
                return;
            }
            const segBtn = e.target.closest('[data-bc-set-k]');
            if (segBtn) {
                const k = segBtn.dataset.bcSetK;
                const v = segBtn.dataset.bcSetV;
                if (k === '__badge_mode') {
                    if (v === 'hidden') cfg.showNowBadge = false;
                    else { cfg.showNowBadge = true; cfg.currentBadgeMode = v; }
                } else if (k === '__time_fmt') {
                    if (v === 'off') cfg.showRelativeTime = false;
                    else { cfg.showRelativeTime = true; cfg.relativeTimeStyle = v; }
                } else if (k.startsWith('__item_')) {
                    const subKey = k.slice('__item_'.length);
                    const list = cfg.itemFields || [];
                    const idx = Math.max(0, Math.min(list.length - 1, tlSelectedFieldIdx));
                    if (list[idx]) list[idx][subKey] = subKey === 'inline' ? (v === 'true') : v;
                } else {
                    cfg[k] = v;
                }
                renderDesign();
                onChange();
                return;
            }
            const tlAddField = e.target.closest('[data-bc-tl-add-field]');
            if (tlAddField) {
                const key = tlAddField.dataset.bcTlAddField;
                cfg.itemFields ||= [];
                const defaults = {
                    hosts: { prefix: 'Host: ', role: 'caption', slot: 'footer' },
                    commentators: { prefix: 'Comms: ', role: 'caption', slot: 'footer' },
                    system: { role: 'badge', slot: 'main' },
                    system_full: { role: 'badge', slot: 'main' },
                    year: { inline: true, role: 'caption', slot: 'main' },
                    duration: { inline: true, role: 'caption', slot: 'trailing' }
                };
                const preset = defaults[key] || {};
                cfg.itemFields.push({
                    id: `tf_${Date.now().toString(36)}`,
                    key,
                    slot: preset.slot || 'main',
                    role: preset.role || 'subtitle',
                    inline: Boolean(preset.inline && cfg.itemFields.length > 0),
                    showOn: 'both',
                    prefix: preset.prefix || '',
                    suffix: '',
                    customText: '',
                    fontSize: null,
                    fontWeight: '',
                    textTransform: '',
                    color: '',
                    bgColor: ''
                });
                tlSelectedFieldIdx = cfg.itemFields.length - 1;
                renderDesign();
                onChange();
                return;
            }
            const itemVarColBtn = e.target.closest('[data-bc-item-var-color]');
            if (itemVarColBtn && pickColor) {
                const listKey = itemVarColBtn.dataset.bcItemVarColor;
                const idx = Number(itemVarColBtn.dataset.bcIdx);
                const fieldKey = itemVarColBtn.dataset.bcK;
                pickColor({
                    onSelect: token => {
                        const list = getCfg()?.[listKey];
                        if (!list?.[idx]) return;
                        list[idx][fieldKey] = token;
                        renderDesign();
                        onChange();
                    }
                });
                return;
            }
            const addBtn = e.target.closest('[data-bc-list-add]');
            if (addBtn) {
                const key = addBtn.dataset.bcListAdd;
                cfg[key] ||= [];
                if (d.kind === 'lower-third') cfg[key].push({ id: `cue_${Date.now().toString(36)}`, headline: 'New Headline', kicker: 'LIVE', tag: '', avatar: '', accent: '' });
                else if (d.kind === 'quote-card') cfg[key].push({ id: `q_${Date.now().toString(36)}`, quote: 'New quote text…', author: 'Speaker', role: '', category: '', avatar: '' });
                else if (d.kind === 'status-bug') cfg[key].push({ id: `st_${Date.now().toString(36)}`, label: 'STATUS', sublabel: '', color: '#38bdf8', pulse: true });
                else if (d.kind === 'kpi-strip') cfg[key].push({ id: `kpi_${Date.now().toString(36)}`, label: 'METRIC', sourceType: 'template', valueTemplate: '0', variableName: '', timerId: '', prefix: '', suffix: '', accent: '' });
                else if (d.kind === 'splits') cfg[key].push({ id: `seg_${Date.now().toString(36)}`, name: `Split ${cfg[key].length + 1}`, pbMs: 60000, bestMs: 55000 });
                else if (d.kind === 'timeline') cfg[key].push({ id: `tl_${Date.now().toString(36)}`, title: `Segment ${cfg[key].length + 1}`, subtitle: '', durationMin: 10 });
                renderDesign();
                onChange();
                return;
            }
            const delBtn = e.target.closest('[data-bc-list-del]');
            if (delBtn) {
                const key = delBtn.dataset.bcListDel;
                const idx = Number(delBtn.dataset.bcIdx);
                const allowEmpty = d.kind === 'quote-card' || d.kind === 'lower-third' || key === 'itemFields';
                if (Array.isArray(cfg[key]) && (allowEmpty || cfg[key].length > 1)) {
                    cfg[key].splice(idx, 1);
                    if (key === 'itemFields') {
                        tlSelectedFieldIdx = Math.max(0, Math.min(tlSelectedFieldIdx, cfg[key].length - 1));
                    }
                    renderDesign();
                    onChange();
                }
            }
        });

        const handleUpdate = e => {
            const cfg = getCfg();
            if (!cfg) return;
            if (handleNumberAnimInput(e, () => getCfg(), { rerender: renderDesign, onChange })) return;
            const t = e.target;
            if (t.dataset.bcFColorPick) {
                const key = t.dataset.bcFColorPick;
                const prev = String(cfg[key] || '');
                const alpha = /^#[a-f0-9]{8}$/i.test(prev) ? prev.slice(7) : '';
                cfg[key] = `${t.value}${alpha}`;
                const txtEl = designHost.querySelector(`[data-bc-f="${key}"]`);
                if (txtEl) txtEl.value = cfg[key];
                onChange();
                return;
            }
            if (t.dataset.bcStatField) {
                const set = new Set(cfg.statFields || []);
                if (t.checked) set.add(t.dataset.bcStatField);
                else set.delete(t.dataset.bcStatField);
                cfg.statFields = [...set];
                onChange();
                return;
            }
            if (t.dataset.bcSplitMs) {
                const idx = Number(t.dataset.bcIdx);
                if (cfg.segments?.[idx]) cfg.segments[idx][t.dataset.bcSplitMs] = mmSsToMs(t.value);
                onChange();
                return;
            }
            if (t.dataset.bcSide) {
                cfg[t.dataset.bcSide] ||= {};
                cfg[t.dataset.bcSide][t.dataset.bcK] = t.value;
                onChange();
                return;
            }
            if (t.dataset.bcItem) {
                const list = cfg[t.dataset.bcItem];
                const idx = Number(t.dataset.bcIdx);
                if (list?.[idx]) list[idx][t.dataset.bcK] = t.value;
                if (t.dataset.bcRerender) renderDesign();
                onChange();
                return;
            }
            if (t.dataset.bcItemColorPick) {
                const list = cfg[t.dataset.bcItemColorPick];
                const idx = Number(t.dataset.bcIdx);
                const k = t.dataset.bcK;
                if (list?.[idx]) {
                    const prev = String(list[idx][k] || '');
                    const alpha = /^#[a-f0-9]{8}$/i.test(prev) ? prev.slice(7) : '';
                    list[idx][k] = `${t.value}${alpha}`;
                    const txtEl = designHost.querySelector(`[data-bc-item="${t.dataset.bcItemColorPick}"][data-bc-idx="${idx}"][data-bc-k="${k}"]`);
                    if (txtEl) txtEl.value = list[idx][k];
                }
                onChange();
                return;
            }
            if (t.dataset.bcItemBool) {
                const list = cfg[t.dataset.bcItemBool];
                const idx = Number(t.dataset.bcIdx);
                if (list?.[idx]) list[idx][t.dataset.bcK] = Boolean(t.checked);
                onChange();
                return;
            }
            if (t.dataset.bcItemOptnum) {
                const list = cfg[t.dataset.bcItemOptnum];
                const idx = Number(t.dataset.bcIdx);
                if (list?.[idx]) list[idx][t.dataset.bcK] = t.value === '' ? null : (Number(t.value) || null);
                onChange();
                return;
            }
            if (t.dataset.bcItemNum) {
                const list = cfg[t.dataset.bcItemNum];
                const idx = Number(t.dataset.bcIdx);
                if (list?.[idx]) list[idx][t.dataset.bcK] = Number(t.value) || 0;
                onChange();
                return;
            }
            if (t.dataset.bcBool) {
                cfg[t.dataset.bcBool] = Boolean(t.checked);
                if (t.dataset.bcRerender) renderDesign();
                onChange();
                return;
            }
            if (t.dataset.bcNum) {
                cfg[t.dataset.bcNum] = Number(t.value) || 0;
                if (t.type === 'range') {
                    const span = t.closest('label')?.querySelector('span');
                    if (span) span.textContent = span.textContent.replace(/\(\d+%\)/, `(${cfg[t.dataset.bcNum]}%)`);
                }
                onChange();
                return;
            }
            if (t.dataset.bcF) {
                cfg[t.dataset.bcF] = t.value;
                if (t.dataset.bcF === 'sourceMode' && ['ontime', 'schedule'].includes(t.value)) onScheduleSource();
                if (t.dataset.bcRerender) renderDesign();
                onChange();
            }
        };
        designHost.addEventListener('input', handleUpdate);
        designHost.addEventListener('change', handleUpdate);

        // Drag-and-drop reordering for cue / state / metric / segment lists
        designHost.addEventListener('dragstart', e => {
            const row = e.target.closest('.bc-list-row');
            if (!row) return;
            dragSrc = { list: row.dataset.bcList, idx: Number(row.dataset.bcIdx) };
            e.dataTransfer.effectAllowed = 'move';
        });
        designHost.addEventListener('dragover', e => {
            if (dragSrc && e.target.closest('.bc-list-row')) e.preventDefault();
        });
        designHost.addEventListener('drop', e => {
            const row = e.target.closest('.bc-list-row');
            if (!row || !dragSrc || row.dataset.bcList !== dragSrc.list) return;
            e.preventDefault();
            const cfg = getCfg();
            const list = cfg?.[dragSrc.list];
            const toIdx = Number(row.dataset.bcIdx);
            if (Array.isArray(list) && dragSrc.idx !== toIdx) {
                const [moved] = list.splice(dragSrc.idx, 1);
                list.splice(toIdx, 0, moved);
                renderDesign();
                onChange();
            }
            dragSrc = null;
        });
    }

    return { render };
}
