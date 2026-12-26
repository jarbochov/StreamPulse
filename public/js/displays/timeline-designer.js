'use strict';

/**
 * Flagship Run-of-Show / Schedule Timeline Designer for StreamPulse Display Library.
 *
 * Follows the exact visual UX pattern established by Badge Display:
 *  - Visual SVG Layout Geometry tiles (zero dropdown walls)
 *  - Interactive clickable 5-Zone Card Blueprint (Header, Title Row, Main, Trailing, Footer + Box Art)
 *  - Drag-and-drop field strip with 1-click "Same Row" toggle + focused selected-field inspector
 *  - Segmented pill bars for emphasis, badges, time display, game box art, and transitions
 *  - Clean collapsible disclosures for deep typography, labels, and Current vs. Upcoming colors
 */

import { esc } from './broadcast-designer-shared.js';
import { rowScopeOptionsHtml } from './display-form.js';

const GRIP_SVG = '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.5"/><circle cx="15" cy="6" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="9" cy="18" r="1.5"/><circle cx="15" cy="18" r="1.5"/></svg>';

const FIELD_META = {
    system_full: 'System + Tech',
    system: 'System',
    system_tech: 'Hardware',
    year: 'Year',
    subtitle: 'Category',
    tags: 'Tags',
    players: 'Players',
    hosts: 'Hosts',
    commentators: 'Comms',
    duration: 'Duration',
    catalog: 'Attached Set / Field',
    custom: 'Custom'
};

const ZONE_LABELS = {
    header: 'Card Header',
    'title-row': 'Title Row',
    main: 'Main Details',
    trailing: 'Trailing (Right)',
    footer: 'Card Footer'
};

const QUICK_ADD_FIELDS = [
    ['system', 'System'],
    ['year', 'Year'],
    ['subtitle', 'Category'],
    ['tags', 'Tags'],
    ['players', 'Players'],
    ['hosts', 'Hosts'],
    ['commentators', 'Comms'],
    ['duration', 'Duration'],
    ['catalog', 'Ontime / Set Field'],
    ['custom', 'Custom']
];

const GEOMETRIES = [
    {
        id: 'full-schedule',
        label: 'Full Schedule',
        match: cfg => cfg.layout === 'stacked-schedule',
        svg: '<svg viewBox="0 0 60 30" fill="none"><rect x="2" y="2" width="56" height="11" rx="3" fill="currentColor" fill-opacity=".28" stroke="currentColor" stroke-width="1.2"/><rect x="6" y="5.5" width="24" height="3" rx="1.5" fill="currentColor"/><rect x="2" y="16" width="56" height="5" rx="2" fill="currentColor" fill-opacity=".15"/><rect x="2" y="23" width="56" height="5" rx="2" fill="currentColor" fill-opacity=".15"/></svg>'
    },
    {
        id: 'bottom-bar',
        label: 'Bottom Bar',
        match: cfg => cfg.layout === 'rotating-strip' && cfg.stripStyle === 'stacked-center',
        svg: '<svg viewBox="0 0 60 30" fill="none"><rect x="2" y="4" width="56" height="22" rx="3" stroke="currentColor" stroke-opacity=".45"/><rect x="20" y="7" width="20" height="3.5" rx="1.5" fill="currentColor" fill-opacity=".7"/><rect x="11" y="13" width="38" height="4.5" rx="1.5" fill="currentColor"/><rect x="17" y="20" width="26" height="2.5" rx="1" fill="currentColor" fill-opacity=".45"/></svg>'
    },
    {
        id: 'ticker-strip',
        label: 'Ticker Strip',
        match: cfg => cfg.layout === 'rotating-strip' && cfg.stripStyle !== 'stacked-center',
        svg: '<svg viewBox="0 0 60 30" fill="none"><rect x="2" y="8" width="56" height="14" rx="3" stroke="currentColor" stroke-opacity=".45"/><rect x="5" y="12" width="11" height="6" rx="2" fill="currentColor"/><rect x="19" y="12" width="22" height="3" rx="1.5" fill="currentColor" fill-opacity=".85"/><rect x="19" y="16.5" width="14" height="2" rx="1" fill="currentColor" fill-opacity=".45"/><rect x="46" y="12.5" width="9" height="5" rx="2" fill="currentColor" fill-opacity=".45"/></svg>'
    },
    {
        id: 'horizontal',
        label: 'Horizontal',
        match: cfg => cfg.layout === 'horizontal',
        svg: '<svg viewBox="0 0 60 30" fill="none"><rect x="2" y="5" width="17" height="20" rx="2.5" fill="currentColor" fill-opacity=".28" stroke="currentColor"/><rect x="21.5" y="5" width="17" height="20" rx="2.5" fill="currentColor" fill-opacity=".14"/><rect x="41" y="5" width="17" height="20" rx="2.5" fill="currentColor" fill-opacity=".14"/></svg>'
    },
    {
        id: 'sidebar',
        label: 'Sidebar List',
        match: cfg => cfg.layout === 'vertical' || cfg.layout === 'compact',
        svg: '<svg viewBox="0 0 60 30" fill="none"><rect x="12" y="2" width="36" height="7" rx="2" fill="currentColor" fill-opacity=".3" stroke="currentColor"/><rect x="12" y="11.5" width="36" height="6.5" rx="2" fill="currentColor" fill-opacity=".14"/><rect x="12" y="20.5" width="36" height="6.5" rx="2" fill="currentColor" fill-opacity=".14"/></svg>'
    }
];

const EMPHASIS_CARDS = [
    ['hero-card', 'Hero Card', '<svg viewBox="0 0 60 24" fill="none"><rect x="4" y="3" width="52" height="18" rx="4" fill="currentColor" fill-opacity=".24" stroke="currentColor" stroke-width="1.3"/><rect x="10" y="9" width="26" height="4" rx="1.5" fill="currentColor"/></svg>'],
    ['accent-bar', 'Accent Rail', '<svg viewBox="0 0 60 24" fill="none"><rect x="4" y="3" width="52" height="18" rx="3" fill="currentColor" fill-opacity=".12"/><rect x="4" y="3" width="4" height="18" rx="1.5" fill="currentColor"/><rect x="13" y="9" width="26" height="4" rx="1.5" fill="currentColor"/></svg>'],
    ['glow-frame', 'Glow Frame', '<svg viewBox="0 0 60 24" fill="none"><rect x="4" y="3" width="52" height="18" rx="4" fill="currentColor" fill-opacity=".1" stroke="currentColor" stroke-width="2"/><rect x="10" y="9" width="26" height="4" rx="1.5" fill="currentColor"/></svg>'],
    ['solid-accent', 'Solid Fill', '<svg viewBox="0 0 60 24" fill="none"><rect x="4" y="3" width="52" height="18" rx="4" fill="currentColor"/><rect x="10" y="9" width="26" height="4" rx="1.5" fill="#0b1120" fill-opacity=".85"/></svg>'],
    ['minimal', 'Minimal', '<svg viewBox="0 0 60 24" fill="none"><rect x="10" y="7" width="32" height="4.5" rx="1.5" fill="currentColor"/><rect x="10" y="14" width="20" height="2.5" rx="1" fill="currentColor" fill-opacity=".45"/></svg>']
];

const WEIGHT_OPTIONS = [
    ['inherit', 'Base'],
    ['400', '400'],
    ['500', '500'],
    ['600', '600'],
    ['700', '700'],
    ['800', '800']
];

function segControl(label, key, value, options, { rerender = false } = {}) {
    return `
        <div class="tl-seg-row">
            <span class="tl-seg-label">${esc(label)}</span>
            <div class="tl-seg" role="group" aria-label="${esc(label)}">
                ${options.map(([v, text]) => `
                    <button type="button" class="tl-seg-btn${String(value) === String(v) ? ' active' : ''}" data-bc-set-k="${esc(key)}" data-bc-set-v="${esc(v)}"${rerender ? ' data-bc-rerender="1"' : ''} aria-pressed="${String(value) === String(v)}">${esc(text)}</button>
                `).join('')}
            </div>
        </div>`;
}

function optColorRow(label, key, value, { allowVar = true, fallbackHex = '#38bdf8' } = {}) {
    const clean = String(value || '').trim();
    const hex6 = /^#[a-f0-9]{6}/i.test(clean) ? clean.slice(0, 7) : fallbackHex;
    return `
        <label class="field-label">
            <span>${esc(label)}</span>
            <div class="color-row">
                <input type="color" data-bc-f-color-pick="${esc(key)}" value="${esc(hex6)}">
                <input type="text" class="input" data-bc-f="${esc(key)}" value="${esc(clean)}" placeholder="Theme default">
                <button type="button" class="btn btn-secondary btn-sm" data-bc-f-set-color="${esc(key)}" data-bc-f-val="transparent" title="Transparent">None</button>
                <button type="button" class="btn btn-secondary btn-sm" data-bc-f-set-color="${esc(key)}" data-bc-f-val="" title="Reset to theme default">Auto</button>
                ${allowVar ? `<button type="button" class="btn btn-secondary btn-sm" data-bc-f-var-color="${esc(key)}" title="Bind to a Color Variable">Var</button>` : ''}
            </div>
        </label>`;
}

export function applyTimelineGeometry(cfg, geomId) {
    if (geomId === 'full-schedule') {
        Object.assign(cfg, { layout: 'stacked-schedule', eventWindow: 'current-upcoming', showCurrent: true });
    } else if (geomId === 'bottom-bar') {
        Object.assign(cfg, { layout: 'rotating-strip', stripStyle: 'stacked-center', rotateTransition: 'choreographed-zoom', align: 'center', eventWindow: 'upcoming-only', showHeader: false, showNowBadge: false, relativeTimeStyle: 'prefix' });
    } else if (geomId === 'ticker-strip') {
        Object.assign(cfg, { layout: 'rotating-strip', stripStyle: 'horizontal', rotateTransition: 'slide-up', align: 'left', eventWindow: 'upcoming-only', showNowBadge: true });
    } else if (geomId === 'horizontal') {
        Object.assign(cfg, { layout: 'horizontal' });
    } else if (geomId === 'sidebar') {
        Object.assign(cfg, { layout: 'vertical' });
    }
}

export function renderTimelineDesignerHtml({
    cfg,
    sets,
    setOptions,
    setFieldOptions,
    renderListCard,
    selectedFieldIdx = 0,
    ontimeEnabled = true,
    allowVarColor = true
}) {
    const isRotating = cfg.layout === 'rotating-strip';
    const isStacked = cfg.layout === 'stacked-schedule';
    const isScheduleSource = cfg.sourceMode === 'schedule' || cfg.sourceMode === 'ontime';
    const fields = Array.isArray(cfg.itemFields) ? cfg.itemFields : [];
    const safeSel = fields.length ? Math.max(0, Math.min(fields.length - 1, selectedFieldIdx)) : -1;
    const activeField = safeSel >= 0 ? fields[safeSel] : null;
    const hasArt = Boolean(cfg.showArt && cfg.showArt !== 'off');
    const showSideArt = hasArt && cfg.artPosition !== 'background';

    const membersIn = slot => fields
        .map((field, index) => ({ field, index }))
        .filter(item => (item.field.slot || 'main') === slot);

    const renderZone = (slot, label, anchorHtml = '') => {
        const items = membersIn(slot);
        const isTarget = Boolean(activeField && (activeField.slot || 'main') === slot);
        const pills = items.map(({ field, index }) => {
            const name = FIELD_META[field.key] || field.key;
            const inlineMark = field.inline ? '+ ' : '';
            return `<button type="button" class="tl-bp-pill${index === safeSel ? ' is-selected' : ''}" data-bc-tl-pick-field="${index}" title="Select ${esc(name)}">${esc(inlineMark + name)}</button>`;
        }).join('');
        return `
            <div class="tl-bp-zone${isTarget ? ' is-target' : ''}${items.length ? ' has-items' : ''}" data-bc-tl-zone="${slot}" role="button" tabindex="0" title="Click to place selected field in ${esc(ZONE_LABELS[slot])}">
                <span class="tl-bp-zone-label">${esc(label)}</span>
                ${anchorHtml}
                ${pills}
            </div>`;
    };

    const hasColorOverrides = Boolean(
        cfg.headerColor || cfg.currentBg || cfg.currentBorder || cfg.currentTitleColor || cfg.currentMetaColor
        || cfg.nowBadgeBg || cfg.nowBadgeColor || cfg.upcomingBg || cfg.upcomingBorder
        || cfg.upcomingTitleColor || cfg.upcomingMetaColor || cfg.timePillBg || cfg.timePillColor
    );

    const badgeModeValue = cfg.showNowBadge === false ? 'hidden' : (cfg.currentBadgeMode || 'auto');
    const timeFormatValue = cfg.showRelativeTime === false ? 'off' : (cfg.relativeTimeStyle || 'pill');

    return `
        <div class="inspector-section">
            <div class="micro-head">Layout &amp; Data Source</div>
            <div class="tl-geom-grid" style="margin-bottom:10px;">
                ${GEOMETRIES.map(g => `
                    <button type="button" class="tl-geom-btn${g.match(cfg) ? ' active' : ''}" data-bc-tl-geom="${g.id}">
                        ${g.svg}
                        <span>${esc(g.label)}</span>
                    </button>
                `).join('')}
            </div>

            <div class="tl-controls-grid">
                ${segControl('Data Source', 'sourceMode', cfg.sourceMode, [
                    ['schedule', 'Live Schedule'],
                    ...(ontimeEnabled || cfg.sourceMode === 'ontime' ? [['ontime', ontimeEnabled ? 'Ontime Rundown' : 'Ontime Rundown (disabled)']] : []),
                    ['segments', 'Custom Segments'],
                    ['set', 'Variable Set']
                ], { rerender: true })}
                ${segControl('Event Window', 'eventWindow', cfg.eventWindow, [
                    ['current-upcoming', 'Current + Next'],
                    ['upcoming-only', 'Upcoming Only'],
                    ['all', 'All']
                ], { rerender: true })}
                ${segControl('Align', 'align', cfg.align, [
                    ['left', 'Left'],
                    ['center', 'Center'],
                    ['right', 'Right']
                ])}
                <label class="field-label" style="width:105px;">
                    <span>${cfg.sourceMode === 'ontime' ? 'Max Events (0 = all)' : 'Max Events'}</span>
                    <input type="number" class="input" data-bc-num="maxItems" min="${cfg.sourceMode === 'ontime' ? '0' : '1'}" max="${cfg.sourceMode === 'ontime' ? '200' : '20'}" value="${Number.isFinite(Number(cfg.maxItems)) ? Number(cfg.maxItems) : 4}">
                </label>
            </div>
            ${!ontimeEnabled && cfg.sourceMode === 'ontime' ? '<p class="display-muted">Ontime is disabled. This saved source is preserved until Ontime is enabled again.</p>' : ''}
            ${cfg.sourceMode === 'ontime' ? `<label class="check-row"><input type="checkbox" data-bc-bool="includeBreaks"${cfg.includeBreaks ? ' checked' : ''}><span>Include breaks</span></label><p class="display-muted">All includes past and upcoming events; skipped events are excluded.</p>` : ''}

            ${cfg.sourceMode === 'set' ? `
                <div class="dl-theme-form-grid" style="margin-top:10px;">
                    <label class="field-label"><span>Variable Set</span><select class="input" data-bc-f="setId" data-bc-rerender="1">${setOptions(sets, cfg.setId)}</select></label>
                    <label class="field-label"><span>Entries Scope</span><select class="input" data-bc-f="rowScope">${rowScopeOptionsHtml(cfg.rowScope || 'all')}</select></label>
                    <label class="field-label"><span>Title Field</span><select class="input" data-bc-f="titleField">${setFieldOptions(sets, cfg.setId, cfg.titleField, { includeLabel: true })}</select></label>
                    <label class="field-label"><span>Subtitle Field</span><select class="input" data-bc-f="subtitleField">${setFieldOptions(sets, cfg.setId, cfg.subtitleField, { includeLabel: false })}</select></label>
                </div>
            ` : ''}

            ${isRotating ? `
                <div class="tl-controls-grid" style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border);">
                    ${segControl('Slide Animation', 'rotateTransition', cfg.rotateTransition, [
                        ['choreographed-zoom', 'Time-Zoom Choreo'],
                        ['slide-up', 'Slide Up'],
                        ['slide-left', 'Slide Left'],
                        ['fade', 'Fade'],
                        ['none', 'Cut']
                    ], { rerender: true })}
                    ${segControl('Bar Arrangement', 'stripStyle', cfg.stripStyle, [
                        ['stacked-center', 'Stacked Bar'],
                        ['horizontal', 'Horizontal Strip']
                    ], { rerender: true })}
                    <label class="field-label" style="width:110px;">
                        <span>Rotate (sec)</span>
                        <input type="number" class="input" data-bc-num="rotateSeconds" min="3" max="120" value="${Number(cfg.rotateSeconds) || 12}">
                    </label>
                </div>
            ` : ''}
        </div>

        <div class="inspector-section">
            <div class="micro-head" style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                <span>Card Zone Blueprint &amp; Fields</span>
                <span style="font-size:11px;font-weight:500;text-transform:none;letter-spacing:0;color:var(--text-muted);">Click a field pill, then click any zone to place it</span>
            </div>

            <div class="tl-blueprint">
                <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;">
                    <span style="font-size:10.5px;font-weight:700;text-transform:uppercase;color:var(--text-muted);margin-right:2px;">Add:</span>
                    ${QUICK_ADD_FIELDS.map(([fk, fl]) => `<button type="button" class="btn btn-secondary btn-sm" data-bc-tl-add-field="${fk}">+ ${fl}</button>`).join('')}
                </div>

                <div class="tl-bp-card">
                    ${renderZone('header', 'Card Header')}
                    <div class="tl-bp-core${showSideArt ? '' : ' no-art'}">
                        ${showSideArt && cfg.artPosition === 'left' ? '<div class="tl-bp-art">Box Art<br>Left</div>' : ''}
                        <div class="tl-bp-center">
                            ${renderZone('title-row', 'Title Row', '<span class="tl-bp-title-anchor">Game Title</span>')}
                            ${renderZone('main', 'Main Details')}
                        </div>
                        ${renderZone('trailing', 'Trailing')}
                        ${showSideArt && cfg.artPosition === 'right' ? '<div class="tl-bp-art">Box Art<br>Right</div>' : ''}
                    </div>
                    ${renderZone('footer', 'Card Footer')}
                </div>

                ${fields.length ? `
                    <div class="tl-field-strip">
                        ${fields.map((f, idx) => `
                            <div class="tl-field-chip-row bc-list-row${idx === safeSel ? ' is-selected' : ''}" draggable="true" data-bc-list="itemFields" data-bc-idx="${idx}" data-bc-tl-pick-field="${idx}">
                                <span class="bc-drag-handle" title="Drag to reorder" style="cursor:grab;color:var(--text-muted);flex:none;">${GRIP_SVG}</span>
                                <strong style="font-size:12px;flex:1;min-width:0;">${esc(FIELD_META[f.key] || f.key)}${f.prefix ? ` <span style="font-weight:400;color:var(--text-muted);">(${esc(f.prefix.trim())})</span>` : ''}</strong>
                                <span style="font-size:10.5px;color:var(--text-muted);">${esc(ZONE_LABELS[f.slot || 'main'])}</span>
                                <button type="button" class="tl-seg-btn${f.inline ? ' active' : ''}" style="border:1px solid var(--border);" data-bc-tl-toggle-inline="${idx}" title="Put side-by-side with the previous field in the same zone">${f.inline ? 'Same Row' : 'New Line'}</button>
                                <button type="button" class="btn btn-danger btn-sm" data-bc-list-del="itemFields" data-bc-idx="${idx}" title="Remove field">×</button>
                            </div>
                        `).join('')}
                    </div>
                ` : '<div style="font-size:12px;color:var(--text-muted);text-align:center;padding:6px;">No detail fields yet. Click any <strong>+</strong> button above to add System, Year, Players, or Hosts.</div>'}

                ${activeField ? `
                    <div class="tl-field-inspector">
                        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                            <strong style="font-size:12px;">Editing Field #${safeSel + 1}: ${esc(FIELD_META[activeField.key] || activeField.key)}</strong>
                            <span style="font-size:11px;color:var(--text-muted);">Zone: <strong>${esc(ZONE_LABELS[activeField.slot || 'main'])}</strong></span>
                        </div>
                        <div class="tl-controls-grid">
                            ${['system', 'system_full', 'system_tech'].includes(activeField.key) ? segControl('System Detail', '__item_key', activeField.key, [
                                ['system', 'System Only'],
                                ['system_full', 'System + Tech'],
                                ['system_tech', 'Hardware / Tech Only']
                            ]) : ''}
                            ${segControl('Display Style', '__item_role', activeField.role, [
                                ['subtitle', 'Text'],
                                ['badge', 'Badge Pill'],
                                ['caption', 'Caption'],
                                ['title', 'Bold']
                            ])}
                            ${segControl('Show On', '__item_showOn', activeField.showOn, [
                                ['both', 'All Items'],
                                ['current', 'Current Only'],
                                ['upcoming', 'Upcoming Only']
                            ])}
                            ${segControl('Row Flow', '__item_inline', activeField.inline ? 'true' : 'false', [
                                ['false', 'New Line'],
                                ['true', 'Same Row']
                            ])}
                        </div>
                        ${activeField.key === 'catalog' ? `
                            <label class="field-label">
                                <span>Attached Variable Set ID or Ontime Field Name</span>
                                <input type="text" class="input" data-bc-item="itemFields" data-bc-idx="${safeSel}" data-bc-k="fieldKey" value="${esc(activeField.fieldKey || '')}" placeholder="e.g. sponsors, tags, Stage, or any Ontime custom field">
                            </label>
                        ` : ''}
                        ${activeField.key === 'custom' ? `
                            <label class="field-label">
                                <span>Custom Text or {{Placeholder}}</span>
                                <input type="text" class="input" data-bc-item="itemFields" data-bc-idx="${safeSel}" data-bc-k="customText" value="${esc(activeField.customText || '')}" placeholder="e.g. {{var.event_name}}">
                            </label>
                        ` : ''}
                        <div class="dl-theme-form-grid">
                            <label class="field-label">
                                <span>Prefix (e.g. "Host: " or "(")</span>
                                <input type="text" class="input" data-bc-item="itemFields" data-bc-idx="${safeSel}" data-bc-k="prefix" value="${esc(activeField.prefix || '')}" placeholder="None">
                            </label>
                            <label class="field-label">
                                <span>Suffix (e.g. ")")</span>
                                <input type="text" class="input" data-bc-item="itemFields" data-bc-idx="${safeSel}" data-bc-k="suffix" value="${esc(activeField.suffix || '')}" placeholder="None">
                            </label>
                            <label class="field-label">
                                <span>Font Size (px, blank = auto)</span>
                                <input type="number" class="input" data-bc-item-optnum="itemFields" data-bc-idx="${safeSel}" data-bc-k="fontSize" min="8" max="48" value="${activeField.fontSize ?? ''}" placeholder="Auto">
                            </label>
                            <label class="field-label">
                                <span>Text Color</span>
                                <div class="color-row">
                                    <input type="color" data-bc-item-color-pick="itemFields" data-bc-idx="${safeSel}" data-bc-k="color" value="${esc(/^#[a-f0-9]{6}/i.test(activeField.color || '') ? activeField.color.slice(0, 7) : '#f8fafc')}">
                                    <input type="text" class="input" data-bc-item="itemFields" data-bc-idx="${safeSel}" data-bc-k="color" value="${esc(activeField.color || '')}" placeholder="Theme default">
                                    ${allowVarColor ? `<button type="button" class="btn btn-secondary btn-sm" data-bc-item-var-color="itemFields" data-bc-idx="${safeSel}" data-bc-k="color">Var</button>` : ''}
                                </div>
                            </label>
                            <label class="field-label">
                                <span>Pill Background Fill</span>
                                <div class="color-row">
                                    <input type="color" data-bc-item-color-pick="itemFields" data-bc-idx="${safeSel}" data-bc-k="bgColor" value="${esc(/^#[a-f0-9]{6}/i.test(activeField.bgColor || '') ? activeField.bgColor.slice(0, 7) : '#38bdf8')}">
                                    <input type="text" class="input" data-bc-item="itemFields" data-bc-idx="${safeSel}" data-bc-k="bgColor" value="${esc(activeField.bgColor || '')}" placeholder="None / Auto">
                                    ${allowVarColor ? `<button type="button" class="btn btn-secondary btn-sm" data-bc-item-var-color="itemFields" data-bc-idx="${safeSel}" data-bc-k="bgColor">Var</button>` : ''}
                                </div>
                            </label>
                        </div>
                    </div>
                ` : ''}
            </div>
        </div>

        <div class="inspector-section">
            <div class="micro-head">Current vs. Upcoming Emphasis, Badges, Time &amp; Box Art</div>
            <div class="tl-geom-grid" style="margin-bottom:10px;">
                ${EMPHASIS_CARDS.map(([id, label, svg]) => `
                    <button type="button" class="tl-geom-btn${cfg.currentEmphasis === id ? ' active' : ''}" data-bc-set-k="currentEmphasis" data-bc-set-v="${id}" data-bc-rerender="1">
                        ${svg}
                        <span>${esc(label)}</span>
                    </button>
                `).join('')}
            </div>

            <div class="tl-controls-grid">
                ${segControl('Upcoming Style', 'upcomingStyle', cfg.upcomingStyle, [
                    ['cards', 'Cards'],
                    ['rows', 'Rows'],
                    ['dividers', 'Dividers'],
                    ['minimal', 'Minimal']
                ], { rerender: true })}
                ${segControl('Current Badge', '__badge_mode', badgeModeValue, [
                    ['auto', 'Auto'],
                    ['up-next', 'Always UP NEXT'],
                    ['now-and-up-next', 'NOW + UP NEXT'],
                    ['hidden', 'Off']
                ], { rerender: true })}
                ${badgeModeValue !== 'hidden' ? segControl('Badge Position', 'currentBadgePosition', cfg.currentBadgePosition, [
                    ['above', 'Above Title'],
                    ['inline', 'Before Title'],
                    ['right', 'Right']
                ], { rerender: true }) : ''}
                ${segControl('Current Item Time', 'currentTimeMode', cfg.currentTimeMode, [
                    ['hidden', 'Hidden'],
                    ['duration', 'Duration'],
                    ['remaining', 'Remaining']
                ], { rerender: true })}
                ${segControl('Upcoming Time', '__time_fmt', timeFormatValue, [
                    ['pill', 'Pill (45m)'],
                    ['prefix', 'in 45m'],
                    ['plain', 'Plain'],
                    ['clock', 'Clock'],
                    ['off', 'Off']
                ], { rerender: true })}
                ${timeFormatValue !== 'off' && isStacked ? segControl('Time Position', 'upcomingTimePosition', cfg.upcomingTimePosition, [
                    ['right', 'Right'],
                    ['left', 'Left'],
                    ['inline-title', 'Next to Title'],
                    ['below', 'Below']
                ], { rerender: true }) : ''}
            </div>

            <div class="tl-controls-grid" style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border);">
                ${segControl('Game Box Art (Variable Set / IGDB)', 'showArt', cfg.showArt || 'off', [
                    ['off', 'Off'],
                    ['both', 'All'],
                    ['current-only', 'Current Only'],
                    ['upcoming-only', 'Upcoming Only']
                ], { rerender: true })}
                ${hasArt ? segControl('Art Placement', 'artPosition', cfg.artPosition || 'left', [
                    ['left', 'Left'],
                    ['right', 'Right'],
                    ['background', 'Backdrop']
                ], { rerender: true }) : ''}
                ${hasArt && cfg.artPosition !== 'background' ? segControl('Aspect', 'artAspect', cfg.artAspect || '3:4', [
                    ['3:4', '3:4 Box'],
                    ['1:1', '1:1'],
                    ['16:9', '16:9']
                ], { rerender: true }) : ''}
                ${hasArt && cfg.artPosition === 'background' ? `
                    <label class="field-label" style="min-width:160px;">
                        <span>Backdrop Opacity (${Number(cfg.artBgOpacity) || 22}%)</span>
                        <input type="range" data-bc-num="artBgOpacity" min="6" max="65" step="2" value="${Number(cfg.artBgOpacity) || 22}">
                    </label>
                ` : ''}
                ${hasArt && cfg.artPosition !== 'background' ? `
                    <label class="field-label" style="width:92px;"><span>Current px</span><input type="number" class="input" data-bc-num="artCurrentSize" min="28" max="180" value="${Number(cfg.artCurrentSize) || 72}"></label>
                    <label class="field-label" style="width:92px;"><span>Next px</span><input type="number" class="input" data-bc-num="artUpcomingSize" min="22" max="120" value="${Number(cfg.artUpcomingSize) || 44}"></label>
                    <label class="field-label" style="width:82px;"><span>Radius</span><input type="number" class="input" data-bc-num="artRadius" min="0" max="24" value="${Number(cfg.artRadius) || 6}"></label>
                ` : ''}
            </div>
            <div style="display:flex;gap:12px 16px;flex-wrap:wrap;margin-top:8px;">
                <label class="check-row"><input type="checkbox" data-bc-bool="showSystemIcon" ${cfg.showSystemIcon !== false ? 'checked' : ''}><span>Show Matched System Logos</span></label>
                <label class="check-row"><input type="checkbox" data-bc-bool="useSystemColor" ${cfg.useSystemColor !== false ? 'checked' : ''}><span>Use Matched System Brand Colors</span></label>
            </div>
        </div>

        <details class="tl-details">
            <summary>Typography, Sizing, Dimming &amp; Spacing</summary>
            <div class="dl-theme-form-grid">
                <label class="field-label"><span>Current Title (px)</span><input type="number" class="input" data-bc-num="currentTitleSize" min="11" max="56" value="${Number(cfg.currentTitleSize) || 18}"></label>
                <label class="field-label"><span>Upcoming Title (px)</span><input type="number" class="input" data-bc-num="upcomingTitleSize" min="10" max="42" value="${Number(cfg.upcomingTitleSize) || 14}"></label>
                <label class="field-label"><span>Metadata (px)</span><input type="number" class="input" data-bc-num="metaSize" min="9" max="28" value="${Number(cfg.metaSize) || 12}"></label>
                <label class="field-label"><span>Time / Countdown (px)</span><input type="number" class="input" data-bc-num="timeSize" min="9" max="32" value="${Number(cfg.timeSize) || 12}"></label>
                <label class="field-label"><span>Header (px)</span><input type="number" class="input" data-bc-num="headerSize" min="9" max="36" value="${Number(cfg.headerSize) || 13}"></label>
                <label class="field-label"><span>Badge (px)</span><input type="number" class="input" data-bc-num="badgeSize" min="8" max="24" value="${Number(cfg.badgeSize) || 10}"></label>
                <label class="field-label"><span>Current Padding (px)</span><input type="number" class="input" data-bc-num="currentPadding" min="2" max="36" value="${Number(cfg.currentPadding) || 12}"></label>
                <label class="field-label"><span>Upcoming Padding (px)</span><input type="number" class="input" data-bc-num="itemPadding" min="2" max="28" value="${Number(cfg.itemPadding) || 9}"></label>
                <label class="field-label"><span>Item Gap (px)</span><input type="number" class="input" data-bc-num="itemGap" min="2" max="32" value="${Number(cfg.itemGap) || 8}"></label>
                <label class="field-label"><span>Item Radius (px)</span><input type="number" class="input" data-bc-num="itemRadius" min="0" max="28" value="${Number(cfg.itemRadius) || 8}"></label>
                <label class="field-label">
                    <span>Upcoming Dimming (${Number(cfg.upcomingOpacity) || 88}%)</span>
                    <input type="range" data-bc-num="upcomingOpacity" min="30" max="100" step="2" value="${Number(cfg.upcomingOpacity) || 88}">
                </label>
                ${!isScheduleSource ? `
                    <label class="field-label">
                        <span>Past / Done Dimming (${Number(cfg.pastOpacity) || 48}%)</span>
                        <input type="range" data-bc-num="pastOpacity" min="15" max="100" step="2" value="${Number(cfg.pastOpacity) || 48}">
                    </label>
                ` : ''}
            </div>
            <div class="tl-controls-grid" style="margin-top:10px;">
                ${segControl('Current Weight', 'currentWeight', String(cfg.currentWeight || 'inherit'), WEIGHT_OPTIONS, { rerender: true })}
                ${segControl('Upcoming Weight', 'upcomingWeight', String(cfg.upcomingWeight || 'inherit'), WEIGHT_OPTIONS, { rerender: true })}
            </div>
        </details>

        <details class="tl-details">
            <summary>Headers, Custom Labels &amp; Toggles</summary>
            <div class="dl-theme-form-grid" style="margin-bottom:10px;">
                <label class="field-label"><span>Header Title</span><input type="text" class="input" data-bc-f="title" value="${esc(cfg.title)}" placeholder="RUN OF SHOW"></label>
                <label class="field-label"><span>Active Badge Text</span><input type="text" class="input" data-bc-f="nowLabel" value="${esc(cfg.nowLabel || 'NOW')}" placeholder="NOW PLAYING"></label>
                <label class="field-label"><span>Up-Next Badge Text</span><input type="text" class="input" data-bc-f="upNextLabel" value="${esc(cfg.upNextLabel || 'UP NEXT')}" placeholder="(UP NEXT)"></label>
                ${isStacked ? `<label class="field-label"><span>Upcoming Section Label</span><input type="text" class="input" data-bc-f="upcomingHeader" value="${esc(cfg.upcomingHeader || '')}" placeholder="e.g. COMING UP"></label>` : ''}
                <label class="field-label"><span>Imminent / &ldquo;Soon&rdquo; Text</span><input type="text" class="input" data-bc-f="soonLabel" value="${esc(cfg.soonLabel || '')}" placeholder="SOON (or global default)"></label>
                <label class="field-label"><span>Show &ldquo;Soon&rdquo; Under (min)</span><input type="number" class="input" data-bc-num="soonThresholdMin" min="0" max="120" value="${Number(cfg.soonThresholdMin) || 0}"></label>
                <label class="field-label"><span>Relative Time Prefix</span><input type="text" class="input" data-bc-f="relativePrefix" value="${esc(cfg.relativePrefix ?? 'in ')}" placeholder="in "></label>
            </div>
            <div class="tl-controls-grid" style="margin-bottom:10px;">
                ${segControl('Inline Separator', 'metaSeparator', cfg.metaSeparator || ' · ', [
                    [' · ', '·'],
                    [' | ', '|'],
                    [' — ', '—'],
                    [' / ', '/'],
                    ['  ', 'Space']
                ], { rerender: true })}
            </div>
            <div style="display:flex;gap:10px 14px;flex-wrap:wrap;">
                <label class="check-row"><input type="checkbox" data-bc-bool="showHeader" ${cfg.showHeader ? 'checked' : ''}><span>Header Bar</span></label>
                <label class="check-row"><input type="checkbox" data-bc-bool="showCurrent" ${cfg.showCurrent !== false ? 'checked' : ''}><span>Current Event</span></label>
                <label class="check-row"><input type="checkbox" data-bc-bool="showMeta" data-bc-rerender="1" ${cfg.showMeta !== false ? 'checked' : ''}><span>Show Card Fields</span></label>
                <label class="check-row"><input type="checkbox" data-bc-bool="showDuration" ${cfg.showDuration ? 'checked' : ''}><span>Fallback Durations</span></label>
                ${!isScheduleSource ? `<label class="check-row"><input type="checkbox" data-bc-bool="hideCompleted" ${cfg.hideCompleted ? 'checked' : ''}><span>Hide Completed</span></label>` : ''}
                ${!isStacked && !isRotating ? `
                    <label class="check-row"><input type="checkbox" data-bc-bool="showProgress" ${cfg.showProgress ? 'checked' : ''}><span>Progress Counter (1/4 · 25%)</span></label>
                    <label class="check-row"><input type="checkbox" data-bc-bool="showNumbers" ${cfg.showNumbers ? 'checked' : ''}><span>Step Numbers</span></label>
                ` : ''}
                ${isRotating ? `<label class="check-row"><input type="checkbox" data-bc-bool="showPager" ${cfg.showPager !== false ? 'checked' : ''}><span>Slide Counter (1/4)</span></label>` : ''}
            </div>
        </details>

        <details class="tl-details"${hasColorOverrides ? ' open' : ''}>
            <summary style="display:flex;align-items:center;justify-content:space-between;">
                <span>Current vs. Upcoming Color Overrides (Blank = Theme)</span>
                ${hasColorOverrides ? '<button type="button" class="btn btn-secondary btn-sm" data-bc-tl-reset-colors="1">Reset All to Theme</button>' : ''}
            </summary>
            <div style="display:grid;gap:12px;">
                <div>
                    <div class="micro-head" style="margin-bottom:6px;">Current / Active Event</div>
                    <div class="dl-theme-form-grid">
                        ${optColorRow('Current Card Fill', 'currentBg', cfg.currentBg, { allowVar: allowVarColor, fallbackHex: '#1e3a5f' })}
                        ${optColorRow('Current Border / Rail', 'currentBorder', cfg.currentBorder, { allowVar: allowVarColor, fallbackHex: '#38bdf8' })}
                        ${optColorRow('Current Title Color', 'currentTitleColor', cfg.currentTitleColor, { allowVar: allowVarColor, fallbackHex: '#ffffff' })}
                        ${optColorRow('Current Meta Color', 'currentMetaColor', cfg.currentMetaColor, { allowVar: allowVarColor, fallbackHex: '#cbd5e1' })}
                        ${optColorRow('NOW Badge Fill', 'nowBadgeBg', cfg.nowBadgeBg, { allowVar: allowVarColor, fallbackHex: '#38bdf8' })}
                        ${optColorRow('NOW Badge Text', 'nowBadgeColor', cfg.nowBadgeColor, { allowVar: allowVarColor, fallbackHex: '#090d16' })}
                    </div>
                </div>
                <div>
                    <div class="micro-head" style="margin-bottom:6px;">Upcoming Events, Header &amp; Time</div>
                    <div class="dl-theme-form-grid">
                        ${optColorRow('Upcoming Card Fill', 'upcomingBg', cfg.upcomingBg, { allowVar: allowVarColor, fallbackHex: '#1e293b' })}
                        ${optColorRow('Upcoming Border / Divider', 'upcomingBorder', cfg.upcomingBorder, { allowVar: allowVarColor, fallbackHex: '#334155' })}
                        ${optColorRow('Upcoming Title Color', 'upcomingTitleColor', cfg.upcomingTitleColor, { allowVar: allowVarColor, fallbackHex: '#f8fafc' })}
                        ${optColorRow('Upcoming Meta Color', 'upcomingMetaColor', cfg.upcomingMetaColor, { allowVar: allowVarColor, fallbackHex: '#94a3b8' })}
                        ${optColorRow('Time Pill Fill', 'timePillBg', cfg.timePillBg, { allowVar: allowVarColor, fallbackHex: '#1e3a5f' })}
                        ${optColorRow('Time Text Color', 'timePillColor', cfg.timePillColor, { allowVar: allowVarColor, fallbackHex: '#38bdf8' })}
                        ${optColorRow('Header Title Color', 'headerColor', cfg.headerColor, { allowVar: allowVarColor, fallbackHex: '#38bdf8' })}
                    </div>
                </div>
            </div>
        </details>

        ${cfg.sourceMode === 'segments' ? `
            <div class="inspector-section">
                <div class="micro-head">Show Segments (Drag to Reorder)</div>
                <div style="display:grid;gap:8px;">
                    ${(cfg.segments || []).map((seg, idx) => renderListCard('segments', idx, `
                        <div style="display:grid;grid-template-columns:1fr 1fr 70px;gap:6px;">
                            <input type="text" class="input" data-bc-item="segments" data-bc-idx="${idx}" data-bc-k="title" value="${esc(seg.title)}" placeholder="Title">
                            <input type="text" class="input" data-bc-item="segments" data-bc-idx="${idx}" data-bc-k="subtitle" value="${esc(seg.subtitle)}" placeholder="Subtitle">
                            <input type="number" class="input" data-bc-item-num="segments" data-bc-idx="${idx}" data-bc-k="durationMin" min="0" max="600" value="${seg.durationMin}" title="Duration (min)">
                        </div>
                    `)).join('')}
                    <button type="button" class="btn btn-secondary btn-sm" data-bc-list-add="segments">+ Add Segment</button>
                </div>
            </div>
        ` : ''}`;
}
