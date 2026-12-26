/**
 * Ontime Studio — Unified Variable Set Catalog Linkers (People, Systems, Games & Custom),
 * Configurable Ontime Field Schema Map, Schedule Cue Filters & Variable Set Auto-Fill
 */

import { esc } from '../shared/client-core.js';

const DEFAULT_ONTIME_FIELDS = [
    'title', 'estimate', 'cue', 'note',
    'Player_1', 'Player_2', 'Player_3', 'Player_4', 'Player_5',
    'Commentator_1', 'Commentator_2', 'Commentator_3',
    'Host_1', 'Host_2',
    'System_Original', 'System_Tech', 'Release_Year', 'Game_Type'
];

const DEFAULT_FIELD_MAP = {
    title: 'title',
    category: 'Game_Type',
    system: 'System_Original',
    systemTech: 'System_Tech',
    year: 'Release_Year',
    players: 'Player_1, Player_2, Player_3, Player_4, Player_5',
    hosts: 'Host_1, Host_2',
    commentators: 'Commentator_1, Commentator_2, Commentator_3',
    extraFields: []
};

const KIND_ICONS = {
    people: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
    systems: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="6" width="20" height="12" rx="3"/><line x1="6" y1="12" x2="10" y2="12"/><line x1="8" y1="10" x2="8" y2="14"/><circle cx="15.5" cy="11" r="1"/><circle cx="17.5" cy="13" r="1"/></svg>',
    games: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>',
    custom: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>'
};

const KIND_DESCRIPTIONS = {
    people: 'Replaces Ontime player, host, and commentator names across Schedule Overlays, Live Rundown, and linked Variable Sets.',
    systems: 'Matches Original & Hardware systems to your Systems Variable Set so Schedule Overlays show console logos, brand colors, and clean names, and Variable Sets sync automatically.',
    games: 'Links Ontime run titles to your Games Variable Set to supply curated cover art (falling back to IGDB/Twitch automatically) and drive game-specific overlays.',
    custom: 'Matches any custom Ontime field(s) to a Variable Set catalog with persistent aliases and 1-click entry creation.'
};

export function getOntimeFieldChoices(ontimeState) {
    const detected = ontimeState?.availableFields?.all || [];
    return [...new Set([...detected, ...DEFAULT_ONTIME_FIELDS])];
}

function autoSuggestFieldRows(setObj, targetMode, ontimeFields) {
    if (!setObj) return [];
    const lowerMap = new Map(ontimeFields.map(f => [f.toLowerCase(), f]));
    const findOntime = (...candidates) => {
        for (const c of candidates) {
            const hit = lowerMap.get(String(c).toLowerCase());
            if (hit) return hit;
        }
        return '';
    };

    if (targetMode === 'slots') {
        const count = Math.min(10, Number(setObj.slotsCount) || 0);
        const rows = [];
        for (let i = 0; i < count; i++) {
            const slotName = (setObj.slotNames?.[i] || '').trim();
            const slug = slotName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
            const guess = findOntime(slotName, slug, `Player_${i + 1}`, `Host_${i + 1}`) || `Player_${i + 1}`;
            rows.push({
                roleKey: slug || `slot_${i + 1}`,
                ontimeField: guess,
                targetField: '',
                kind: 'ref',
                slot: i + 1
            });
        }
        return rows;
    }

    const rows = [];
    for (const f of (setObj.fields || [])) {
        const isRef = f.type === 'ref';
        const k = f.key.toLowerCase();
        let guess = findOntime(f.key, f.label);
        if (!guess) {
            if (k === 'game' || k === 'title') guess = 'title';
            else if (k === 'category' || k === 'game_type') guess = findOntime('Game_Type', 'Category');
            else if (k === 'system' || k === 'system_original') guess = findOntime('System_Original', 'System');
            else if (k === 'system_tech' || k === 'hardware') guess = findOntime('System_Tech');
            else if (k === 'year' || k === 'release_year') guess = findOntime('Release_Year', 'Year');
            else if (k === 'estimate' || k === 'est') guess = 'estimate';
        }
        if (guess) {
            rows.push({
                roleKey: f.key,
                ontimeField: guess,
                targetField: f.key,
                kind: isRef ? 'ref' : 'text',
                slot: 0
            });
        }
    }
    return rows;
}

export function createMappingsDraft(ontimeState, variableSets, existingRule = null) {
    const ontimeFields = getOntimeFieldChoices(ontimeState);
    if (existingRule) {
        return {
            id: existingRule.id || '',
            name: existingRule.name || '',
            targetSetId: existingRule.targetSetId || '',
            targetMode: existingRule.targetMode === 'slots' ? 'slots' : 'linked',
            nowEntryId: existingRule.nowEntryId || 'now',
            nextEntryId: existingRule.nextEntryId || 'next',
            syncNext: existingRule.syncNext !== false,
            fields: (existingRule.fields || []).map(f => ({ ...f }))
        };
    }
    const firstSet = variableSets[0] || null;
    const hasRefs = Boolean(firstSet?.fields?.some(f => f.type === 'ref'));
    const mode = hasRefs ? 'linked' : ((Number(firstSet?.slotsCount) || 0) > 0 ? 'slots' : 'linked');
    return {
        id: '',
        name: firstSet ? `${firstSet.name || firstSet.id} Sync` : '',
        targetSetId: firstSet?.id || '',
        targetMode: mode,
        nowEntryId: 'now',
        nextEntryId: 'next',
        syncNext: true,
        fields: firstSet ? autoSuggestFieldRows(firstSet, mode, ontimeFields) : []
    };
}

function renderCatalogItemPreview(item) {
    const parts = [];
    if (item.matchedIcon) {
        if (item.matchedIconType === 'icon') {
            parts.push(`<i class="${esc(item.matchedIcon)}" style="font-size:14px;color:${esc(item.matchedColor || 'var(--accent)')};flex:none;" aria-hidden="true"></i>`);
        } else {
            parts.push(`<img class="ot-catalog-thumb" src="${esc(item.matchedIcon)}" alt="" loading="lazy" referrerpolicy="no-referrer">`);
        }
    }
    if (item.matchedColor) {
        parts.push(`<span class="ot-color-swatch" style="background:${esc(item.matchedColor)};" title="Brand color: ${esc(item.matchedColor)}"></span>`);
    }
    return parts.join('');
}

function statusPillHtml(item) {
    if (item.status === 'matched') return '<span class="ot-pill is-live">Matched</span>';
    if (item.status === 'aliased') return '<span class="ot-pill is-accent">Linked Alias</span>';
    if (item.status === 'unmatched') return '<span class="ot-pill is-danger">Needs Match</span>';
    return '<span class="ot-pill">Pick Variable Set</span>';
}

export function renderMappingsTab({
    host,
    ontimeState,
    variableSets,
    variableSetsEnabled,
    activeCatalogLinkId,
    filterDraft,
    ruleDraft,
    onlyUnmatchedCatalog,
    showCustomBuilder
}) {
    if (!host) return;
    const cfg = ontimeState?.config || {};
    const fm = { ...DEFAULT_FIELD_MAP, ...(cfg.fieldMap || {}) };
    const mappings = ontimeState?.mappings || [];
    const catalogLinks = Array.isArray(ontimeState?.catalogLinks) ? ontimeState.catalogLinks : [];
    const catalogAudits = Array.isArray(ontimeState?.catalogAudits) ? ontimeState.catalogAudits : [];
    const auditById = new Map(catalogAudits.map(a => [a.id, a]));

    const activeLink = catalogLinks.find(l => l.id === activeCatalogLinkId) || catalogLinks[0] || null;
    const activeAudit = activeLink ? (auditById.get(activeLink.id) || { items: [], totalValues: 0, matchedCount: 0, aliasedCount: 0, unmatchedCount: 0 }) : null;
    const activeSet = activeLink?.setId ? (variableSets.find(s => s.id === activeLink.setId) || null) : null;
    const activeRoster = (activeSet?.roster || []).filter(e => e && e.enabled !== false);
    const activeSetMediaFields = (activeSet?.fields || []).filter(f => f.type === 'image' || f.type === 'icon');
    const activeSetColorFields = (activeSet?.fields || []).filter(f => f.type === 'color');

    const visibleCatalogItems = activeAudit
        ? (onlyUnmatchedCatalog
            ? (activeAudit.items || []).filter(i => i.status === 'unmatched' || i.status === 'unlinked')
            : (activeAudit.items || []))
        : [];

    const hasKind = kind => catalogLinks.some(l => l.kind === kind && !l.virtual);
    const activePeopleSetId = cfg.peopleSetId || cfg.resolvedPeopleSetId || '';
    const linkedSystemsSetId = catalogLinks.find(l => l.kind === 'systems' && l.setId)?.setId || '';

    const ontimeFields = getOntimeFieldChoices(ontimeState);
    const detectedCustom = ontimeState?.availableFields?.custom || [];
    const filters = Array.isArray(filterDraft) ? filterDraft : (cfg.filters || []);

    const selectedSet = variableSets.find(s => s.id === ruleDraft?.targetSetId) || null;
    const slotCount = Number(selectedSet?.slotsCount) || 0;
    const setFields = selectedSet?.fields || [];

    const curEvent = ontimeState?.schedule?.current || null;
    const formatFieldPreview = rule => {
        if (!curEvent) return '';
        const bits = [];
        for (const f of (rule.fields || []).slice(0, 6)) {
            const val = f.ontimeField === 'title' ? curEvent.title
                : (f.ontimeField === 'estimate' ? curEvent.estimate : (curEvent.custom?.[f.ontimeField] || ''));
            if (val) bits.push(`${f.targetField || `Slot ${f.slot}`}: ${val}`);
        }
        return bits.length ? `Active cue "${curEvent.title}" → ${bits.join(' · ')}` : '';
    };

    const builderVisible = Boolean(showCustomBuilder || ruleDraft?.id || mappings.length > 0);
    const hasCustomFieldMap = Boolean(
        fm.title !== DEFAULT_FIELD_MAP.title
        || fm.category !== DEFAULT_FIELD_MAP.category
        || fm.system !== DEFAULT_FIELD_MAP.system
        || fm.systemTech !== DEFAULT_FIELD_MAP.systemTech
        || fm.year !== DEFAULT_FIELD_MAP.year
        || fm.players !== DEFAULT_FIELD_MAP.players
        || fm.hosts !== DEFAULT_FIELD_MAP.hosts
        || fm.commentators !== DEFAULT_FIELD_MAP.commentators
        || (Array.isArray(fm.extraFields) && fm.extraFields.length > 0)
    );

    host.innerHTML = `
        <datalist id="ot-detected-fields-list">
            ${ontimeFields.map(f => `<option value="${esc(f)}"></option>`).join('')}
        </datalist>

        <div class="ot-card">
            <div class="ot-card-head">
                <div>
                    <strong class="ot-card-title">1. Variable Set Catalog Linkers (People, Systems, Games &amp; Custom)</strong>
                    <div class="ot-subtext">
                        Bind any Ontime field group to a Variable Set. Matched entries automatically enrich <strong>Schedule Overlays</strong> (clean names, System logos &amp; brand colors, Game cover art) and stay synchronized with linked Variable Sets.
                    </div>
                </div>
                <div class="ot-toolbar">
                    ${variableSetsEnabled ? `
                        <button type="button" class="btn btn-sm" data-ot-add-preset="systems">${KIND_ICONS.systems} ${hasKind('systems') ? 'Systems' : '+ Link Systems'}</button>
                        <button type="button" class="btn btn-sm" data-ot-add-preset="games">${KIND_ICONS.games} ${hasKind('games') ? 'Games' : '+ Link Games'}</button>
                        <button type="button" class="btn btn-sm" data-ot-add-preset="custom">${KIND_ICONS.custom} + Custom Linker</button>
                    ` : ''}
                    <a class="btn btn-sm" href="/placeholders.html#sets" target="_blank" rel="noopener">Manage Variable Sets</a>
                </div>
            </div>

            ${!variableSetsEnabled ? `
                <div class="ot-subtext">Variable Sets are disabled. Enable <strong>Variable Sets</strong> in <a href="/config-editor.html">Config Editor</a> to link Ontime People, Systems, Games, or custom fields to your Variable Set catalogs.</div>
            ` : (!variableSets.length ? `
                <div class="ot-subtext">No Variable Sets exist yet. Create your <strong>People</strong>, <strong>Systems</strong>, or <strong>Games</strong> sets in <a href="/placeholders.html#sets">Placeholders &amp; Variables → Sets</a>, then link them here.</div>
            ` : `
                <div class="ot-seg-bar" role="tablist" aria-label="Linked Variable Set Catalogs">
                    ${catalogLinks.map(link => {
                        const audit = auditById.get(link.id) || { totalValues: 0, matchedCount: 0, aliasedCount: 0, unmatchedCount: 0 };
                        const resolvedCount = audit.matchedCount + audit.aliasedCount;
                        const isSelected = activeLink && link.id === activeLink.id;
                        const countText = audit.totalValues
                            ? `${resolvedCount}/${audit.totalValues}`
                            : (link.setId ? 'Ready' : 'Unlinked');
                        return `
                            <button type="button" class="ot-seg-tab${isSelected ? ' active' : ''}" role="tab" aria-selected="${isSelected}" data-ot-select-catalog="${esc(link.id)}">
                                ${KIND_ICONS[link.kind] || KIND_ICONS.custom}
                                <span>${esc(link.name)}</span>
                                <span class="ot-seg-count${audit.unmatchedCount > 0 ? ' has-warn' : ''}">${esc(countText)}</span>
                            </button>
                        `;
                    }).join('')}
                </div>

                ${activeLink ? `
                    <div class="ot-subtext" style="margin-top:-0.25rem;">
                        ${esc(KIND_DESCRIPTIONS[activeLink.kind] || KIND_DESCRIPTIONS.custom)}
                    </div>

                    <div class="ot-catalog-config-strip" data-ot-active-link="${esc(activeLink.id)}">
                        ${activeLink.kind === 'custom' ? `
                            <label class="ot-field">
                                <span>Linker Name</span>
                                <input type="text" id="ot-cat-name" value="${esc(activeLink.name)}" placeholder="e.g. Sponsors or Categories">
                            </label>
                        ` : ''}
                        <label class="ot-field">
                            <span>Target Variable Set</span>
                            <select id="ot-cat-set" data-ot-cat-set-link="${esc(activeLink.id)}">
                                <option value="">— Select Variable Set —</option>
                                ${variableSets.map(s => `<option value="${esc(s.id)}"${activeLink.setId === s.id ? ' selected' : ''}>${esc(s.name || s.id)} (${(s.roster || []).length} entries)</option>`).join('')}
                            </select>
                        </label>
                        <label class="ot-field">
                            <span>Ontime Fields Bound (comma-separated)</span>
                            <input type="text" id="ot-cat-fields" list="ot-detected-fields-list" value="${esc((activeLink.ontimeFields || []).join(', '))}" placeholder="e.g. System_Original, System_Tech">
                        </label>
                        ${activeSet && activeSetMediaFields.length ? `
                            <label class="ot-field">
                                <span>Logo / Cover Art Field</span>
                                <select id="ot-cat-icon-field">
                                    <option value="">Auto (${esc(activeAudit?.iconField || activeSetMediaFields[0].key)})</option>
                                    ${activeSetMediaFields.map(f => `<option value="${esc(f.key)}"${activeLink.iconField === f.key ? ' selected' : ''}>${esc(f.label || f.key)} (${esc(f.type)})</option>`).join('')}
                                </select>
                            </label>
                        ` : ''}
                        ${activeSet && activeSetColorFields.length ? `
                            <label class="ot-field">
                                <span>Brand Color Field</span>
                                <select id="ot-cat-color-field">
                                    <option value="">Auto (${esc(activeAudit?.colorField || activeSetColorFields[0].key)})</option>
                                    ${activeSetColorFields.map(f => `<option value="${esc(f.key)}"${activeLink.colorField === f.key ? ' selected' : ''}>${esc(f.label || f.key)}</option>`).join('')}
                                </select>
                            </label>
                        ` : ''}
                        <div class="ot-toolbar" style="justify-content:flex-end;">
                            <button type="button" class="btn btn-primary btn-sm" data-ot-act="save-catalog-link">Save Linker</button>
                            ${activeLink.kind !== 'people' ? `<button type="button" class="btn btn-sm" data-ot-del-catalog="${esc(activeLink.id)}">Remove</button>` : ''}
                        </div>
                    </div>

                    <div class="ot-card-head-plain">
                        <div class="ot-toolbar">
                            ${activeAudit?.totalValues ? `<span class="ot-pill is-live">${activeAudit.matchedCount + activeAudit.aliasedCount} / ${activeAudit.totalValues} matched</span>` : ''}
                            ${activeAudit?.unmatchedCount > 0 ? `<span class="ot-pill is-danger">${activeAudit.unmatchedCount} need match</span>` : ''}
                            ${activeAudit?.iconField ? `<span class="ot-pill is-accent">Media: ${esc(activeAudit.iconField)}</span>` : ''}
                            ${activeAudit?.colorField ? `<span class="ot-pill is-accent">Color: ${esc(activeAudit.colorField)}</span>` : ''}
                        </div>
                        <label class="ot-check">
                            <input type="checkbox" data-ot-catalog-filter="unmatched"${onlyUnmatchedCatalog ? ' checked' : ''}>
                            <span>Show unmatched only</span>
                        </label>
                    </div>

                    <div class="ot-table-wrap">
                        <table class="ot-table">
                            <thead>
                                <tr>
                                    <th>Ontime Value</th>
                                    <th>Runs</th>
                                    <th>Status</th>
                                    <th>Associated Variable Set Entry</th>
                                    <th style="text-align:right;">Action</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${visibleCatalogItems.length ? visibleCatalogItems.map(item => `
                                    <tr>
                                        <td>
                                            <strong>${esc(item.rawValue)}</strong>
                                            ${item.sampleCues?.length ? `<div style="font-size:0.72rem;color:var(--text-muted);">${esc(item.sampleCues.join(', '))}</div>` : ''}
                                        </td>
                                        <td style="white-space:nowrap;">${item.cueCount}</td>
                                        <td style="white-space:nowrap;">${statusPillHtml(item)}</td>
                                        <td>
                                            ${activeSet ? `
                                                <div class="ot-catalog-match-cell">
                                                    ${renderCatalogItemPreview(item)}
                                                    <select class="ot-role-select${item.status === 'aliased' ? ' is-overridden' : (item.status === 'unmatched' ? ' is-unmatched' : '')}"
                                                        data-ot-cat-alias-link="${esc(activeLink.id)}"
                                                        data-ot-cat-alias-raw="${esc(item.rawValue)}"
                                                        aria-label="Associate ${esc(item.rawValue)} in ${esc(activeSet.name || activeSet.id)}">
                                                        <option value="">${item.status === 'matched' ? `Auto-matched: ${esc(item.matchedLabel)}` : `— Pick Entry from ${esc(activeSet.name || activeSet.id)} —`}</option>
                                                        ${activeRoster.map(entry => `<option value="${esc(entry.id)}"${item.matchedEntryId === entry.id ? ' selected' : ''}>${esc(entry.label || entry.id)}</option>`).join('')}
                                                    </select>
                                                </div>
                                            ` : '<span style="font-size:0.78rem;color:var(--text-muted);">Select a target Variable Set above</span>'}
                                        </td>
                                        <td style="text-align:right;white-space:nowrap;">
                                            <div class="ot-row-actions">
                                                ${item.status === 'unmatched' && activeSet ? `
                                                    <button type="button" class="btn btn-primary btn-sm"
                                                        data-ot-add-entry-set="${esc(activeSet.id)}"
                                                        data-ot-add-entry-link="${esc(activeLink.id)}"
                                                        data-ot-add-entry-raw="${esc(item.rawValue)}"
                                                        title="Create a new entry named ${esc(item.rawValue)} inside ${esc(activeSet.name || activeSet.id)}">
                                                        + Add to Set
                                                    </button>
                                                ` : ''}
                                                ${item.status === 'aliased' ? `
                                                    <button type="button" class="btn btn-sm"
                                                        data-ot-del-cat-alias-link="${esc(activeLink.id)}"
                                                        data-ot-del-cat-alias-raw="${esc(item.rawValue)}">
                                                        Reset
                                                    </button>
                                                ` : ''}
                                            </div>
                                        </td>
                                    </tr>
                                `).join('') : `<tr><td colspan="5" style="text-align:center;color:var(--text-muted);padding:1rem;">${activeAudit?.totalValues ? `Every Ontime value for ${esc(activeLink.name)} is matched.` : `No values detected yet for fields: ${esc((activeLink.ontimeFields || []).join(', ') || 'none')}.`}</td></tr>`}
                            </tbody>
                        </table>
                    </div>
                ` : ''}
            `)}
        </div>

        <details class="ot-details"${hasCustomFieldMap ? ' open' : ''}>
            <summary>
                2. Ontime Field Schema Map
                <span class="ot-pill" style="margin-left:0.45rem;">${detectedCustom.length ? `${detectedCustom.length} custom fields detected` : 'Standard marathon defaults'}</span>
                ${hasCustomFieldMap ? '<span class="ot-pill is-accent" style="margin-left:0.25rem;">Customized</span>' : ''}
            </summary>
            <div style="display:grid;gap:0.9rem;padding-top:0.85rem;">
                <div class="ot-subtext">
                    Configure which Ontime fields drive Game Title, Category, System (Original &amp; Tech), Release Year, Players, Hosts, Commentators, and any extra custom fields (accessible in overlays as <code>{{schedule.now.custom.&lt;field&gt;}}</code>).
                </div>

                ${detectedCustom.length ? `
                    <div class="ot-chip-row">
                        <span style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:var(--text-muted);margin-right:0.2rem;">Detected Ontime Fields:</span>
                        ${detectedCustom.map(f => `<span class="ot-chip"><code>${esc(f)}</code></span>`).join('')}
                    </div>
                ` : ''}

                <div class="ot-form-grid">
                    <label class="ot-field">
                        <span>Title Field</span>
                        <input type="text" id="ot-fm-title" list="ot-detected-fields-list" value="${esc(fm.title)}" placeholder="title">
                    </label>
                    <label class="ot-field">
                        <span>Category / Subtitle Field</span>
                        <input type="text" id="ot-fm-category" list="ot-detected-fields-list" value="${esc(fm.category)}" placeholder="Game_Type">
                    </label>
                    <label class="ot-field">
                        <span>System (Original) Field</span>
                        <input type="text" id="ot-fm-system" list="ot-detected-fields-list" value="${esc(fm.system)}" placeholder="System_Original">
                    </label>
                    <label class="ot-field">
                        <span>System (Tech / Hardware) Field</span>
                        <input type="text" id="ot-fm-system-tech" list="ot-detected-fields-list" value="${esc(fm.systemTech)}" placeholder="System_Tech">
                    </label>
                    <label class="ot-field">
                        <span>Release Year Field</span>
                        <input type="text" id="ot-fm-year" list="ot-detected-fields-list" value="${esc(fm.year)}" placeholder="Release_Year">
                    </label>
                    <label class="ot-field">
                        <span>Players Fields (prefix or comma list)</span>
                        <input type="text" id="ot-fm-players" list="ot-detected-fields-list" value="${esc(fm.players)}" placeholder="Player_1, Player_2, Player_3, Player_4, Player_5">
                    </label>
                    <label class="ot-field">
                        <span>Hosts Fields</span>
                        <input type="text" id="ot-fm-hosts" list="ot-detected-fields-list" value="${esc(fm.hosts)}" placeholder="Host_1, Host_2">
                    </label>
                    <label class="ot-field">
                        <span>Commentators Fields</span>
                        <input type="text" id="ot-fm-commentators" list="ot-detected-fields-list" value="${esc(fm.commentators)}" placeholder="Commentator_1, Commentator_2, Commentator_3">
                    </label>
                    <label class="ot-field" style="grid-column:1 / -1;">
                        <span>Extra Custom Pass-Through Fields (comma-separated)</span>
                        <input type="text" id="ot-fm-extra" list="ot-detected-fields-list" value="${esc((fm.extraFields || []).join(', '))}" placeholder="e.g. Incentive, Tech_Notes, Donation_Goal">
                    </label>
                </div>

                <div class="ot-toolbar" style="justify-content:flex-end;">
                    <button type="button" class="btn btn-sm" data-ot-act="reset-field-map">Reset Defaults</button>
                    <button type="button" class="btn btn-primary btn-sm" data-ot-act="save-field-map">Save Field Map</button>
                </div>
            </div>
        </details>

        <div class="ot-card">
            <div class="ot-card-head">
                <div>
                    <strong class="ot-card-title">3. Schedule Cue Filters &amp; Timing Rules</strong>
                    <div class="ot-subtext">Hide non-game cues (breaks, tech checks, sponsors, setup blocks) from Schedule Overlays and Twitch auto-sync while keeping timing &amp; linked delays accurate.</div>
                </div>
                <div class="ot-toolbar">
                    <button type="button" class="btn btn-sm" data-ot-act="add-filter">+ Add Filter Rule</button>
                    <button type="button" class="btn btn-primary btn-sm" data-ot-act="save-schedule-rules">Save Filters &amp; Timing</button>
                </div>
            </div>

            <div class="ot-filter-list" id="ot-filter-list">
                ${filters.length ? filters.map((rule, idx) => `
                    <div class="ot-filter-row" data-ot-filter-idx="${idx}">
                        <label class="ot-field">
                            <span>Ontime Field</span>
                            <input type="text" list="ot-detected-fields-list" data-ot-flt-field="${idx}" value="${esc(rule.field)}" placeholder="System_Original or title">
                        </label>
                        <label class="ot-field">
                            <span>Hide When Value Contains (comma-separated)</span>
                            <input type="text" data-ot-flt-contains="${idx}" value="${esc(rule.contains)}" placeholder="Break, Tech, Setup, Intermission">
                        </label>
                        <button type="button" class="btn btn-sm" data-ot-del-filter="${idx}" style="align-self:end;">Remove</button>
                    </div>
                `).join('') : '<div style="font-size:0.8rem;color:var(--text-muted);">No cue filters active — all non-skipped Ontime events appear in schedule overlays.</div>'}
            </div>

            <div class="ot-form-grid" style="padding-top:0.4rem;border-top:1px solid var(--border);">
                <label class="ot-field">
                    <span>Overlay Sync Delay (seconds)</span>
                    <input type="number" id="ot-overlay-delay" min="0" max="120" value="${Number(cfg.overlayDelaySeconds) || 0}">
                </label>
                <label class="ot-field">
                    <span>Timezone (optional IANA)</span>
                    <input type="text" id="ot-timezone" value="${esc(cfg.timeZone || '')}" placeholder="Local system time (e.g. America/New_York)">
                </label>
                <label class="ot-field">
                    <span>Imminent / &ldquo;Soon&rdquo; Text</span>
                    <input type="text" id="ot-soon-label" value="${esc(cfg.soonLabel || 'SOON')}" placeholder="SOON">
                </label>
                <label class="ot-field">
                    <span>Show &ldquo;Soon&rdquo; Under (minutes)</span>
                    <input type="number" id="ot-soon-min" min="0" max="120" value="${Number(cfg.soonThresholdMin) || 0}">
                </label>
            </div>
        </div>

        <div class="ot-card">
            <div class="ot-card-head">
                <div>
                    <strong class="ot-card-title">4. Auto-Fill Variable Sets on Cue Change</strong>
                    <div class="ot-subtext">
                        Automatically push the active run's Players, Hosts, Commentators, Systems, and Game metadata into Variable Sets so Badges, Lower-Thirds, Custom Overlays, and Versus update live.
                    </div>
                </div>
                ${variableSetsEnabled && variableSets.length ? `
                    <div class="ot-toolbar">
                        <button type="button" class="btn btn-sm" data-ot-act="toggle-custom-builder">${builderVisible ? 'Hide Custom Mapping Builder' : '+ Custom Variable Set Mapping'}</button>
                    </div>
                ` : ''}
            </div>

            ${!variableSetsEnabled || !variableSets.length ? `
                <div class="ot-subtext">Enable Variable Sets and create a catalog set first to auto-populate Variable Sets from Ontime cues.</div>
            ` : `
                ${!mappings.length ? `
                    <div class="ot-starter-callout">
                        <div>
                            <strong>Quick Setup: Marathon Lineup Set (Recommended)</strong>
                            <div class="ot-subtext" style="margin-top:0.2rem;">
                                Creates a 2-slot (<code>Now</code> &amp; <code>Next</code>) Variable Set with linked People fields (and linked Systems fields if selected) for <code>Player 1–4</code>, <code>Commentator 1–2</code>, <code>Host 1–2</code>, <code>Game</code>, <code>System</code>, and <code>Estimate</code>.
                            </div>
                        </div>
                        <div class="ot-form-grid" style="align-items:end;">
                            <label class="ot-field">
                                <span>People Roster Set</span>
                                <select id="ot-starter-people">
                                    ${variableSets.map(s => `<option value="${esc(s.id)}"${activePeopleSetId === s.id ? ' selected' : ''}>${esc(s.name || s.id)} (${(s.roster || []).length})</option>`).join('')}
                                </select>
                            </label>
                            <label class="ot-field">
                                <span>Systems Set (optional)</span>
                                <select id="ot-starter-systems">
                                    <option value="">— Plain Text System —</option>
                                    ${variableSets.map(s => `<option value="${esc(s.id)}"${linkedSystemsSetId === s.id ? ' selected' : ''}>${esc(s.name || s.id)} (${(s.roster || []).length})</option>`).join('')}
                                </select>
                            </label>
                            <label class="ot-field">
                                <span>New Lineup Set ID</span>
                                <input type="text" id="ot-starter-id" value="lineup" placeholder="lineup">
                            </label>
                            <div>
                                <button type="button" class="btn btn-primary btn-sm" data-ot-act="create-starter">Create &amp; Bind Marathon Lineup Set</button>
                            </div>
                        </div>
                    </div>
                ` : ''}

                ${mappings.length ? `
                    <div style="display:grid;gap:0.55rem;">
                        <div class="ot-micro">Saved Variable Set Mappings (${mappings.length})</div>
                        ${mappings.map(rule => {
                            const previewLine = formatFieldPreview(rule);
                            return `
                                <div class="ot-rule-card">
                                    <div class="ot-card-head">
                                        <div>
                                            <strong>${esc(rule.name || rule.targetSetId)}</strong>
                                            <span class="ot-pill is-accent" style="margin-left:0.35rem;">${rule.targetMode === 'linked' ? 'Linked Set (Now & Next)' : 'Direct Slots'}</span>
                                            <span class="ot-pill" style="margin-left:0.25rem;">Set: ${esc(rule.targetSetId)}</span>
                                        </div>
                                        <div class="ot-toolbar">
                                            <button type="button" class="btn btn-sm" data-ot-edit-rule="${esc(rule.id)}">Edit</button>
                                            <button type="button" class="btn btn-sm" data-ot-del-rule="${esc(rule.id)}">Remove</button>
                                        </div>
                                    </div>
                                    <div class="ot-chip-row">
                                        ${(rule.fields || []).map(f => `<span class="ot-chip"><code>${esc(f.ontimeField)}</code> → <code>${esc(rule.targetMode === 'slots' ? `Slot ${f.slot}` : f.targetField)}</code></span>`).join('')}
                                    </div>
                                    ${previewLine ? `<div style="font-size:0.76rem;color:var(--text-muted);">${esc(previewLine)}</div>` : ''}
                                </div>
                            `;
                        }).join('')}
                    </div>
                ` : ''}

                ${builderVisible ? `
                    <div class="ot-rule-card">
                        <div class="ot-card-head-plain">
                            <strong>${ruleDraft?.id ? `Edit Mapping: ${esc(ruleDraft.name || ruleDraft.targetSetId)}` : 'Custom Variable Set Mapping'}</strong>
                            <div class="ot-toolbar">
                                <button type="button" class="btn btn-sm" data-ot-act="rule-autosuggest">Auto-Map Fields</button>
                                <button type="button" class="btn btn-sm" data-ot-act="rule-add-row">+ Add Field</button>
                                ${ruleDraft?.id ? '<button type="button" class="btn btn-sm" data-ot-act="rule-cancel-edit">Cancel Edit</button>' : ''}
                                <button type="button" class="btn btn-primary btn-sm" data-ot-act="rule-save">${ruleDraft?.id ? 'Update Mapping' : 'Save Mapping'}</button>
                            </div>
                        </div>

                        <div class="ot-form-grid">
                            <label class="ot-field">
                                <span>Target Variable Set</span>
                                <select id="ot-rule-set">
                                    ${variableSets.map(s => `<option value="${esc(s.id)}"${ruleDraft?.targetSetId === s.id ? ' selected' : ''}>${esc(s.name || s.id)} (${(s.slotsCount || 0)} slots · ${(s.fields || []).length} fields)</option>`).join('')}
                                </select>
                            </label>
                            <label class="ot-field">
                                <span>How Ontime Updates This Set</span>
                                <select id="ot-rule-mode">
                                    <option value="linked"${ruleDraft?.targetMode === 'linked' ? ' selected' : ''}>Fill Fields on Now / Next Entries</option>
                                    <option value="slots"${ruleDraft?.targetMode === 'slots' ? ' selected' : ''}${slotCount === 0 ? ' disabled' : ''}>Assign Directly to Set Slots${slotCount > 0 ? ` (1–${slotCount})` : ' (set has 0 slots)'}</option>
                                </select>
                            </label>
                            <label class="ot-field">
                                <span>Rule Label</span>
                                <input type="text" id="ot-rule-name" value="${esc(ruleDraft?.name || '')}" placeholder="e.g. Active System or Run Roles">
                            </label>
                        </div>

                        ${ruleDraft?.targetMode === 'linked' ? `
                            <div style="display:flex;gap:1rem;flex-wrap:wrap;align-items:center;font-size:0.78rem;color:var(--text-muted);">
                                <label class="ot-check"><input type="checkbox" id="ot-rule-sync-next"${ruleDraft.syncNext !== false ? ' checked' : ''}><span>Also populate Slot 2 (<code>next</code>) with Up Next cue</span></label>
                            </div>
                        ` : ''}

                        ${ruleDraft?.targetMode === 'linked' && !setFields.length ? `
                            <div class="ot-warn-note">This Variable Set has no custom fields to fill yet. Switch to <strong>Assign Directly to Set Slots</strong>, add fields in <a href="/placeholders.html#sets" style="color:var(--accent);">Placeholders &amp; Variables</a>, or use the 1-click Marathon Lineup setup.</div>
                        ` : ''}

                        <div class="ot-map-list">
                            ${(ruleDraft?.fields || []).length ? ruleDraft.fields.map((row, idx) => `
                                <div class="ot-map-row">
                                    <input type="text" list="ot-detected-fields-list" data-ot-mf-src="${idx}" value="${esc(row.ontimeField)}" placeholder="Ontime field (e.g. Player_1, System_Original, title)" aria-label="Ontime field">
                                    <span style="color:var(--text-muted);text-align:center;" aria-hidden="true">→</span>
                                    ${ruleDraft.targetMode === 'slots' ? `
                                        <select data-ot-mf-slot="${idx}" aria-label="Target slot">
                                            ${Array.from({ length: Math.max(1, slotCount) }, (_, i) => {
                                                const n = i + 1;
                                                const sName = selectedSet?.slotNames?.[i] ? `Slot ${n} — ${selectedSet.slotNames[i]}` : `Slot ${n}`;
                                                return `<option value="${n}"${Number(row.slot) === n ? ' selected' : ''}>${esc(sName)}</option>`;
                                            }).join('')}
                                        </select>
                                    ` : `
                                        <select data-ot-mf-target="${idx}" aria-label="Target set field">
                                            <option value="">— Choose set field —</option>
                                            ${setFields.map(sf => `<option value="${esc(sf.key)}"${row.targetField === sf.key ? ' selected' : ''}>${esc(sf.label || sf.key)} (${esc(sf.type)}${sf.targetSet ? ` → ${esc(sf.targetSet)}` : ''})</option>`).join('')}
                                        </select>
                                    `}
                                    <button type="button" class="btn btn-sm" data-ot-mf-del="${idx}">Remove</button>
                                </div>
                            `).join('') : '<div style="font-size:0.78rem;color:var(--text-muted);">No field rows yet. Click "Auto-Map Fields" or "+ Add Field" above.</div>'}
                        </div>
                    </div>
                ` : ''}

                ${mappings.length ? `
                    <details class="ot-details">
                        <summary>Create another Marathon Lineup starter set…</summary>
                        <div class="ot-form-grid" style="align-items:end;padding-top:0.65rem;">
                            <label class="ot-field">
                                <span>People Roster Set</span>
                                <select id="ot-starter-people">
                                    ${variableSets.map(s => `<option value="${esc(s.id)}"${activePeopleSetId === s.id ? ' selected' : ''}>${esc(s.name || s.id)} (${(s.roster || []).length})</option>`).join('')}
                                </select>
                            </label>
                            <label class="ot-field">
                                <span>Systems Set (optional)</span>
                                <select id="ot-starter-systems">
                                    <option value="">— Plain Text System —</option>
                                    ${variableSets.map(s => `<option value="${esc(s.id)}"${linkedSystemsSetId === s.id ? ' selected' : ''}>${esc(s.name || s.id)} (${(s.roster || []).length})</option>`).join('')}
                                </select>
                            </label>
                            <label class="ot-field">
                                <span>New Lineup Set ID</span>
                                <input type="text" id="ot-starter-id" value="lineup" placeholder="lineup">
                            </label>
                            <div>
                                <button type="button" class="btn btn-primary btn-sm" data-ot-act="create-starter">Create &amp; Bind Marathon Lineup Set</button>
                            </div>
                        </div>
                    </details>
                ` : ''}
            `}
        </div>
    `;
}

export { autoSuggestFieldRows, DEFAULT_FIELD_MAP };
