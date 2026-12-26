/**
 * Ontime Studio — Variable Set Catalog Linkers (People, Systems, Games, Tags & Custom)
 * and Multi-Value Variable Set Auto-Fill (#catalogs)
 */

import { esc } from '../shared/client-core.js';

const DEFAULT_ONTIME_FIELDS = [
    'title', 'estimate', 'cue', 'note',
    'Player_1', 'Player_2', 'Player_3', 'Player_4', 'Player_5',
    'Commentator_1', 'Commentator_2', 'Commentator_3',
    'Host_1', 'Host_2',
    'System_Original', 'System_Tech', 'Release_Year', 'Game_Type', 'Tags'
];

const DEFAULT_FIELD_MAP = {
    title: 'title',
    category: 'Game_Type',
    system: 'System_Original',
    systemTech: 'System_Tech',
    year: 'Release_Year',
    tags: 'Tags',
    players: 'Player_1, Player_2, Player_3, Player_4, Player_5',
    hosts: 'Host_1, Host_2',
    commentators: 'Commentator_1, Commentator_2, Commentator_3',
    extraFields: []
};

const KIND_ICONS = {
    people: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
    systems: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="6" width="20" height="12" rx="3"/><line x1="6" y1="12" x2="10" y2="12"/><line x1="8" y1="10" x2="8" y2="14"/><circle cx="15.5" cy="11" r="1"/><circle cx="17.5" cy="13" r="1"/></svg>',
    games: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>',
    tags: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg>',
    custom: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>'
};

const KIND_DESCRIPTIONS = {
    people: 'Auto-matches Ontime players, hosts, and commentators to your People Variable Set, and lets you swap people per run in Live Rundown.',
    systems: 'Associates Systems (logos & brand colors) to each run — either auto-matched from Ontime fields or assigned per game right in StreamPulse.',
    tags: 'Associates one or more Tags (e.g. #speedrun, #any%) to each game/run — auto-matched from an Ontime field or toggled per run in StreamPulse with zero Ontime custom fields required.',
    custom: 'Attach any Variable Set to your schedule so you can associate one or multiple entries directly to each game/run (with optional Ontime auto-matching).'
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

    if (targetMode === 'group') {
        const isTagsLike = /(tag|hash|badge|cat)/i.test(`${setObj.id} ${setObj.name || ''}`);
        const guess = isTagsLike
            ? (findOntime('Tags', 'Run_Tags', 'Game_Type', 'Category') || 'Tags')
            : (findOntime('Player_1', 'Tags') || 'Tags');
        return [{
            roleKey: 'group_source',
            ontimeField: guess,
            targetField: '',
            kind: 'ref_list',
            slot: 0,
            spread: true
        }];
    }

    if (targetMode === 'slots') {
        const isTagsLike = /(tag|hash|badge)/i.test(`${setObj.id} ${setObj.name || ''}`);
        if (isTagsLike) {
            return [{
                roleKey: 'tags_spread',
                ontimeField: findOntime('Tags', 'Run_Tags', 'Game_Type') || 'Tags',
                targetField: '',
                kind: 'ref_list',
                slot: 0,
                spread: true
            }];
        }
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
                slot: i + 1,
                spread: false
            });
        }
        return rows;
    }

    const rows = [];
    for (const f of (setObj.fields || [])) {
        const k = f.key.toLowerCase();
        let guess = findOntime(f.key, f.label);
        if (!guess) {
            if (k === 'game' || k === 'title') guess = 'title';
            else if (k === 'category' || k === 'game_type') guess = findOntime('Game_Type', 'Category');
            else if (k === 'tags' || k === 'hashtags' || k === 'run_tags') guess = findOntime('Tags', 'Run_Tags');
            else if (k === 'system' || k === 'system_original') guess = findOntime('System_Original', 'System');
            else if (k === 'system_tech' || k === 'hardware') guess = findOntime('System_Tech');
            else if (k === 'year' || k === 'release_year') guess = findOntime('Release_Year', 'Year');
            else if (k === 'estimate' || k === 'est') guess = 'estimate';
        }
        if (guess) {
            const kind = f.type === 'ref_list'
                ? 'ref_list'
                : (f.type === 'tags' ? 'tags' : (f.type === 'ref' ? 'ref' : 'text'));
            rows.push({
                roleKey: f.key,
                ontimeField: guess,
                targetField: f.key,
                kind,
                slot: 0,
                spread: false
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
            targetMode: ['slots', 'group'].includes(existingRule.targetMode) ? existingRule.targetMode : 'linked',
            nowEntryId: existingRule.nowEntryId || 'now',
            nextEntryId: existingRule.nextEntryId || 'next',
            syncNext: existingRule.syncNext !== false,
            syncCount: existingRule.syncCount || (existingRule.syncNext === false ? 1 : 2),
            fields: (existingRule.fields || []).map(f => ({ ...f }))
        };
    }
    const firstSet = variableSets[0] || null;
    const hasRefs = Boolean(firstSet?.fields?.some(f => f.type === 'ref' || f.type === 'ref_list'));
    const mode = hasRefs ? 'linked' : ((Number(firstSet?.slotsCount) || 0) > 0 ? 'slots' : 'group');
    return {
        id: '',
        name: firstSet ? `${firstSet.name || firstSet.id} Sync` : '',
        targetSetId: firstSet?.id || '',
        targetMode: mode,
        nowEntryId: 'now',
        nextEntryId: 'next',
        syncNext: true,
        syncCount: 2,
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

function ruleModeBadge(rule) {
    if (rule.targetMode === 'group') return 'In-Group Multi-Sync';
    if (rule.targetMode === 'slots') return 'Direct Slots';
    const count = rule.syncCount || (rule.syncNext === false ? 1 : 2);
    return `Lineup (${count} ${count === 1 ? 'slot' : 'slots'})`;
}

export function renderMappingsTab({
    host,
    ontimeState,
    variableSets,
    variableSetsEnabled,
    activeCatalogLinkId,
    ruleDraft,
    onlyUnmatchedCatalog,
    showCustomBuilder
}) {
    if (!host) return;
    const cfg = ontimeState?.config || {};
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
    const activeHasOntimeFields = Boolean(activeLink?.ontimeFields?.length);
    const nonBreakRuns = (ontimeState?.schedule?.allEvents || []).filter(ev => ev && !ev.isBreak);
    const cueOverrides = ontimeState?.cueOverrides || {};

    const renderPerRunAssignmentTable = () => {
        if (!activeLink || !activeSet) {
            return '<div class="ot-subtext">Select a Target Variable Set above to associate entries with each game/run on your schedule.</div>';
        }
        if (!nonBreakRuns.length) {
            return '<div class="ot-subtext">No schedule runs loaded yet. Once your Ontime rundown is loaded, every game/run appears here for quick assignment.</div>';
        }
        const ovKey = activeLink.kind === 'tags'
            ? 'tags'
            : (activeLink.kind === 'systems' ? 'system' : activeLink.id);
        return `
            <div class="ot-table-wrap">
                <table class="ot-table">
                    <thead>
                        <tr>
                            <th>Schedule Game / Run</th>
                            <th>Assigned ${esc(activeSet.name || activeSet.id)} (${activeLink.multiValue ? 'Click to toggle multiple' : 'Pick entry'})</th>
                            <th style="text-align:right;"></th>
                        </tr>
                    </thead>
                    <tbody>
                        ${nonBreakRuns.map(ev => {
                            const ovCats = cueOverrides[ev.id]?.catalogs || {};
                            const isOver = Object.prototype.hasOwnProperty.call(ovCats, ovKey);
                            if (activeLink.multiValue) {
                                const resolvedArr = activeLink.kind === 'tags'
                                    ? (ev.tagsMeta || [])
                                    : (Array.isArray(ev.resolvedCatalogs?.[activeLink.id]) ? ev.resolvedCatalogs[activeLink.id] : []);
                                const activeIds = isOver
                                    ? (Array.isArray(ovCats[ovKey]) ? ovCats[ovKey] : [])
                                    : resolvedArr.map(r => r.entryId).filter(Boolean);
                                const activeIdSet = new Set(activeIds);
                                return `
                                    <tr>
                                        <td>
                                            <strong>${esc(ev.title || '(Untitled)')}</strong>
                                            ${ev.system ? `<div style="font-size:0.72rem;color:var(--text-muted);">${esc([ev.system, ev.year].filter(Boolean).join(' · '))}</div>` : ''}
                                        </td>
                                        <td>
                                            <div class="ot-tag-toggle-grid" data-ot-tag-active="${esc(activeIds.join(','))}">
                                                ${activeRoster.length ? activeRoster.map(entry => {
                                                    const isOn = activeIdSet.has(entry.id);
                                                    return `<button type="button" class="ot-tag-toggle${isOn ? ' is-on' : ''}${isOn && isOver ? ' is-overridden' : ''}" data-ot-cat-tag-cue="${esc(ev.id)}" data-ot-cat-tag-key="${esc(ovKey)}" data-ot-cat-tag-id="${esc(entry.id)}" aria-pressed="${isOn}">${esc(entry.label || entry.id)}</button>`;
                                                }).join('') : '<span style="font-size:0.78rem;color:var(--text-muted);">Add entries to this Variable Set first</span>'}
                                            </div>
                                        </td>
                                        <td style="text-align:right;white-space:nowrap;">
                                            ${isOver ? `<button type="button" class="btn btn-sm" data-ot-cat-tag-reset="${esc(ev.id)}" data-ot-cat-tag-key="${esc(ovKey)}">Reset</button>` : ''}
                                        </td>
                                    </tr>
                                `;
                            }
                            const singleMeta = activeLink.kind === 'systems'
                                ? ev.systemMeta
                                : (ev.resolvedCatalogs?.[activeLink.id] || null);
                            const currentVal = isOver ? String(ovCats[ovKey] || '') : (singleMeta?.entryId || '');
                            return `
                                <tr>
                                    <td>
                                        <strong>${esc(ev.title || '(Untitled)')}</strong>
                                        ${ev.system && activeLink.kind !== 'systems' ? `<div style="font-size:0.72rem;color:var(--text-muted);">${esc([ev.system, ev.year].filter(Boolean).join(' · '))}</div>` : ''}
                                    </td>
                                    <td>
                                        <select class="ot-role-select${isOver ? ' is-overridden' : ''}" data-ot-cat-ov-cue="${esc(ev.id)}" data-ot-cat-ov-key="${esc(ovKey)}">
                                            <option value="__reset__">— None / Unassigned —</option>
                                            ${activeRoster.map(entry => `<option value="${esc(entry.id)}"${currentVal === entry.id ? ' selected' : ''}>${esc(entry.label || entry.id)}</option>`).join('')}
                                        </select>
                                    </td>
                                    <td style="text-align:right;white-space:nowrap;">
                                        ${isOver ? `<button type="button" class="btn btn-sm" data-ot-cat-tag-reset="${esc(ev.id)}" data-ot-cat-tag-key="${esc(ovKey)}">Clear</button>` : ''}
                                    </td>
                                </tr>
                            `;
                        }).join('')}
                    </tbody>
                </table>
            </div>
        `;
    };

    const visibleCatalogItems = activeAudit
        ? (onlyUnmatchedCatalog
            ? (activeAudit.items || []).filter(i => i.status === 'unmatched' || i.status === 'unlinked')
            : (activeAudit.items || []))
        : [];

    const hasKind = kind => catalogLinks.some(l => l.kind === kind && !l.virtual);
    const activePeopleSetId = cfg.peopleSetId || cfg.resolvedPeopleSetId || '';
    const linkedSystemsSetId = catalogLinks.find(l => l.kind === 'systems' && l.setId)?.setId || '';

    const ontimeFields = getOntimeFieldChoices(ontimeState);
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
            if (val) {
                const targetDesc = rule.targetMode === 'group'
                    ? 'In Group'
                    : (rule.targetMode === 'slots' ? (f.spread || !f.slot ? 'Slots 1–N' : `Slot ${f.slot}`) : f.targetField);
                bits.push(`${targetDesc}: ${val}`);
            }
        }
        return bits.length ? `Active cue "${curEvent.title}" → ${bits.join(' · ')}` : '';
    };

    const builderVisible = Boolean(showCustomBuilder || ruleDraft?.id || mappings.length > 0);

    host.innerHTML = `
        <datalist id="ot-detected-fields-list">
            ${ontimeFields.map(f => `<option value="${esc(f)}"></option>`).join('')}
        </datalist>

        <div class="ot-card">
            <div class="ot-card-head">
                <div>
                    <strong class="ot-card-title">1. Attach Variable Sets to Schedule Runs</strong>
                    <div class="ot-subtext">
                        Bring any Variable Set (<strong>People</strong>, <strong>Systems</strong>, <strong>Tags</strong>, <strong>Sponsors</strong>, etc.) into your schedule so you can associate entries directly to each game/run — with optional Ontime auto-matching and 1-click live sync to your Variable Set&rsquo;s <strong>In Group</strong> or <strong>Slots</strong>.
                    </div>
                </div>
                <div class="ot-toolbar">
                    ${variableSetsEnabled ? `
                        <button type="button" class="btn btn-sm" data-ot-add-preset="systems">${KIND_ICONS.systems} ${hasKind('systems') ? 'Systems' : '+ Systems'}</button>
                        <button type="button" class="btn btn-sm" data-ot-add-preset="tags">${KIND_ICONS.tags} ${hasKind('tags') ? 'Tags' : '+ Tags'}</button>
                        <button type="button" class="btn btn-primary btn-sm" data-ot-add-preset="custom">${KIND_ICONS.custom} + Attach Variable Set</button>
                    ` : ''}
                    <a class="btn btn-sm" href="/placeholders.html#sets" target="_blank" rel="noopener">Manage Variable Sets</a>
                </div>
            </div>

            ${!variableSetsEnabled ? `
                <div class="ot-subtext">Variable Sets are disabled. Enable <strong>Variable Sets</strong> in <a href="/config-editor.html">Config Editor</a> to link Ontime People, Systems, Games, Tags, or custom fields to your Variable Set catalogs.</div>
            ` : (!variableSets.length ? `
                <div class="ot-subtext">No Variable Sets exist yet. Create your <strong>People</strong>, <strong>Systems</strong>, <strong>Games</strong>, or <strong>Tags</strong> sets in <a href="/placeholders.html#sets">Placeholders &amp; Variables → Sets</a>, then link them here.</div>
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
                            <span>Ontime Auto-Match Field(s) (optional)</span>
                            <input type="text" id="ot-cat-fields" list="ot-detected-fields-list" value="${esc((activeLink.ontimeFields || []).join(', '))}" placeholder="Leave blank to assign directly per game/run">
                        </label>
                        ${activeSet && activeSetMediaFields.length ? `
                            <label class="ot-field">
                                <span>Logo / Icon Field</span>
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
                        <div style="grid-column:1 / -1;display:flex;flex-wrap:wrap;gap:0.75rem 1.25rem;align-items:center;justify-content:space-between;padding-top:0.25rem;">
                            <div style="display:flex;flex-wrap:wrap;gap:0.75rem 1.25rem;align-items:center;">
                                ${activeLink.kind !== 'people' ? `
                                    <label class="ot-check" title="Allow assigning multiple entries per run (e.g. #speedrun #any%)">
                                        <input type="checkbox" id="ot-cat-multi"${activeLink.multiValue ? ' checked' : ''}>
                                        <span>Multiple per run (e.g. <code>#tags</code>)</span>
                                    </label>
                                ` : ''}
                                <label class="ot-check" title="When a run goes live in Ontime, automatically mark its assigned entries In Group on this Variable Set">
                                    <input type="checkbox" id="ot-cat-sync-group"${activeLink.syncInGroup ? ' checked' : ''}>
                                    <span>Auto-sync active run to Set&rsquo;s <strong>In Group</strong></span>
                                </label>
                                ${activeSet && (Number(activeSet.slotsCount) || 0) > 0 ? `
                                    <label class="ot-check" title="Automatically assign this run's entries to Slots 1–${activeSet.slotsCount} on this Variable Set">
                                        <input type="checkbox" id="ot-cat-sync-slots"${activeLink.syncSlots ? ' checked' : ''}>
                                        <span>Fill Set&rsquo;s Slots (1–${activeSet.slotsCount})</span>
                                    </label>
                                ` : ''}
                            </div>
                            <div class="ot-toolbar">
                                <button type="button" class="btn btn-primary btn-sm" data-ot-act="save-catalog-link">Save</button>
                                ${activeLink.kind !== 'people' ? `<button type="button" class="btn btn-sm" data-ot-del-catalog="${esc(activeLink.id)}">Remove</button>` : ''}
                            </div>
                        </div>
                    </div>

                    ${!activeHasOntimeFields && activeLink.kind !== 'people' ? `
                        <div class="ot-card-head-plain">
                            <div class="ot-toolbar">
                                <span class="ot-pill is-accent">Assigned Directly in StreamPulse</span>
                                ${activeLink.multiValue ? '<span class="ot-pill">Multiple per run</span>' : '<span class="ot-pill">Single per run</span>'}
                                ${activeLink.syncInGroup ? '<span class="ot-pill is-live">Syncs In-Group Live</span>' : ''}
                                ${activeLink.syncSlots ? '<span class="ot-pill is-live">Fills Slots Live</span>' : ''}
                            </div>
                        </div>
                        ${renderPerRunAssignmentTable()}
                    ` : `
                        <div class="ot-card-head-plain">
                            <div class="ot-toolbar">
                                ${activeAudit?.totalValues ? `<span class="ot-pill is-live">${activeAudit.matchedCount + activeAudit.aliasedCount} / ${activeAudit.totalValues} matched</span>` : ''}
                                ${activeAudit?.unmatchedCount > 0 ? `<span class="ot-pill is-danger">${activeAudit.unmatchedCount} need match</span>` : ''}
                                ${activeLink.multiValue ? '<span class="ot-pill is-accent">Multi-Value Split</span>' : ''}
                                ${activeLink.syncInGroup ? '<span class="ot-pill is-live">Syncs In-Group Live</span>' : ''}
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
                                    `).join('') : `<tr><td colspan="5" style="text-align:center;color:var(--text-muted);padding:1rem;">${activeAudit?.totalValues ? `Every Ontime value for ${esc(activeLink.name)} is matched.` : `No values detected in Ontime for "${esc((activeLink.ontimeFields || []).join(', '))}". Clear the Ontime Auto-Match field above to assign directly per game/run.`}</td></tr>`}
                                </tbody>
                            </table>
                        </div>
                    `}
                ` : ''}
            `)}
        </div>

        <div class="ot-card">
            <div class="ot-card-head">
                <div>
                    <strong class="ot-card-title">2. Auto-Fill Variable Sets on Cue Change</strong>
                    <div class="ot-subtext">
                        Push active run data into Variable Sets automatically: fill <strong>Now / Next fields</strong> (including multi-entry <code>ref_list</code> &amp; <code>tags</code> fields), spread multi-value fields across <strong>Direct Slots</strong>, or sync <strong>In-Group</strong> membership for Badge / Tag displays.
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
                                            <span class="ot-pill is-accent" style="margin-left:0.35rem;">${esc(ruleModeBadge(rule))}</span>
                                            <span class="ot-pill" style="margin-left:0.25rem;">Set: ${esc(rule.targetSetId)}</span>
                                        </div>
                                        <div class="ot-toolbar">
                                            <button type="button" class="btn btn-sm" data-ot-edit-rule="${esc(rule.id)}">Edit</button>
                                            <button type="button" class="btn btn-sm" data-ot-del-rule="${esc(rule.id)}">Remove</button>
                                        </div>
                                    </div>
                                    <div class="ot-chip-row">
                                        ${(rule.fields || []).map(f => {
                                            const dest = rule.targetMode === 'group'
                                                ? 'In Group (multi-match)'
                                                : (rule.targetMode === 'slots' ? (f.spread || !f.slot ? 'Spread Slots 1–N' : `Slot ${f.slot}`) : f.targetField);
                                            return `<span class="ot-chip"><code>${esc(f.ontimeField)}</code> → <code>${esc(dest)}</code></span>`;
                                        }).join('')}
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
                                    <option value="linked"${ruleDraft?.targetMode === 'linked' ? ' selected' : ''}>Fill Lineup Entries (single, ref_list, tags)</option>
                                    <option value="group"${ruleDraft?.targetMode === 'group' ? ' selected' : ''}>Sync Active &ldquo;In Group&rdquo; Members (ideal for #tags / badges)</option>
                                    <option value="slots"${ruleDraft?.targetMode === 'slots' ? ' selected' : ''}${slotCount === 0 ? ' disabled' : ''}>Assign Directly to Set Slots${slotCount > 0 ? ` (1–${slotCount} or spread)` : ' (set has 0 slots)'}</option>
                                </select>
                            </label>
                            <label class="ot-field">
                                <span>Rule Label</span>
                                <input type="text" id="ot-rule-name" value="${esc(ruleDraft?.name || '')}" placeholder="e.g. Active Tags or Run Roles">
                            </label>
                        </div>

                        ${ruleDraft?.targetMode === 'linked' ? `
                            <label class="ot-field"><span>Schedule positions to sync (1–24)</span>
                                <input type="number" id="ot-rule-sync-count" min="1" max="24" step="1" value="${Number(ruleDraft.syncCount) || 2}">
                            </label>
                            <p class="ot-subtext">Slot 1 is current; later slots are upcoming runs. Saving adds missing slots. Occupied additional slots are left untouched and reported as warnings. Empty upcoming positions clear only their synced assignments. Use Manual or Locked set ordering.</p>
                        ` : ''}

                        ${ruleDraft?.targetMode === 'group' ? `
                            <div class="ot-subtext">
                                Every token found in the Ontime field(s) below (e.g. <code>#speedrun #any%</code> or <code>Speedrun, Co-op</code>) is matched against <strong>${esc(selectedSet?.name || ruleDraft.targetSetId)}</strong> and marked <strong>In Group</strong>; all other entries are marked out-of-group automatically.
                            </div>
                        ` : ''}

                        ${ruleDraft?.targetMode === 'linked' && !setFields.length ? `
                            <div class="ot-warn-note">This Variable Set has no custom fields to fill yet. Switch to <strong>Sync Active &ldquo;In Group&rdquo; Members</strong> or <strong>Assign Directly to Set Slots</strong>, or add fields in <a href="/placeholders.html#sets" style="color:var(--accent);">Placeholders &amp; Variables</a>.</div>
                        ` : ''}

                        <div class="ot-map-list">
                            ${(ruleDraft?.fields || []).length ? ruleDraft.fields.map((row, idx) => `
                                <div class="ot-map-row">
                                    <input type="text" list="ot-detected-fields-list" data-ot-mf-src="${idx}" value="${esc(row.ontimeField)}" placeholder="Ontime field (e.g. Tags, Player_1, System_Original)" aria-label="Ontime field">
                                    <span style="color:var(--text-muted);text-align:center;" aria-hidden="true">→</span>
                                    ${ruleDraft.targetMode === 'group' ? `
                                        <span class="ot-pill is-accent" style="justify-self:start;">All Matched Entries → In Group</span>
                                    ` : (ruleDraft.targetMode === 'slots' ? `
                                        <select data-ot-mf-slot="${idx}" aria-label="Target slot">
                                            <option value="0"${row.spread || Number(row.slot) === 0 ? ' selected' : ''}>Spread Multi-Value Across Slots 1–${slotCount}</option>
                                            ${Array.from({ length: Math.max(1, slotCount) }, (_, i) => {
                                                const n = i + 1;
                                                const sName = selectedSet?.slotNames?.[i] ? `Slot ${n} — ${selectedSet.slotNames[i]}` : `Slot ${n}`;
                                                return `<option value="${n}"${!row.spread && Number(row.slot) === n ? ' selected' : ''}>${esc(sName)}</option>`;
                                            }).join('')}
                                        </select>
                                    ` : `
                                        <select data-ot-mf-target="${idx}" aria-label="Target set field">
                                            <option value="">— Choose set field —</option>
                                            ${setFields.map(sf => `<option value="${esc(sf.key)}"${row.targetField === sf.key ? ' selected' : ''}>${esc(sf.label || sf.key)} (${esc(sf.type)}${sf.targetSet ? ` → ${esc(sf.targetSet)}` : ''})</option>`).join('')}
                                        </select>
                                    `)}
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
