/**
 * Ontime Studio — People Roster Matching, Schedule Cue Filters & Variable Set Sync
 */

import { esc } from '../shared/client-core.js';

const DEFAULT_ONTIME_FIELDS = [
    'title', 'estimate', 'cue', 'note',
    'Player_1', 'Player_2', 'Player_3', 'Player_4', 'Player_5',
    'Commentator_1', 'Commentator_2', 'Commentator_3',
    'Host_1', 'Host_2',
    'System_Original', 'System_Tech', 'Release_Year', 'Game_Type'
];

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

export function renderMappingsTab({
    host,
    ontimeState,
    variableSets,
    variableSetsEnabled,
    filterDraft,
    ruleDraft,
    onlyUnmatchedPeople,
    showCustomBuilder
}) {
    if (!host) return;
    const cfg = ontimeState?.config || {};
    const mappings = ontimeState?.mappings || [];
    const peopleAudit = ontimeState?.peopleAudit || { items: [], totalNames: 0, matchedCount: 0, aliasedCount: 0, unmatchedCount: 0 };
    const activePeopleSetId = cfg.peopleSetId || cfg.resolvedPeopleSetId || '';
    const activePeopleSet = variableSets.find(s => s.id === activePeopleSetId) || null;
    const peopleRoster = (activePeopleSet?.roster || []).filter(e => e && e.enabled !== false);

    const ontimeFields = getOntimeFieldChoices(ontimeState);
    const detectedCustom = ontimeState?.availableFields?.custom || [];
    const filters = Array.isArray(filterDraft) ? filterDraft : (cfg.filters || []);

    const selectedSet = variableSets.find(s => s.id === ruleDraft?.targetSetId) || null;
    const slotCount = Number(selectedSet?.slotsCount) || 0;
    const setFields = selectedSet?.fields || [];

    const visiblePeople = onlyUnmatchedPeople
        ? (peopleAudit.items || []).filter(p => p.status === 'unmatched' || p.status === 'unlinked')
        : (peopleAudit.items || []);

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

    const personStatusPill = item => {
        if (item.status === 'matched') return '<span class="ot-pill is-live">Matched</span>';
        if (item.status === 'aliased') return '<span class="ot-pill is-accent">Linked Alias</span>';
        if (item.status === 'unmatched') return '<span class="ot-pill is-danger">Needs Match</span>';
        return '<span class="ot-pill">Pick People Set</span>';
    };

    const builderVisible = Boolean(showCustomBuilder || ruleDraft?.id || mappings.length > 0);

    host.innerHTML = `
        <datalist id="ot-detected-fields-list">
            ${ontimeFields.map(f => `<option value="${esc(f)}"></option>`).join('')}
        </datalist>

        <div class="ot-card">
            <div class="ot-card-head">
                <div>
                    <strong>1. People Roster &amp; Name Association</strong>
                    <div style="font-size:0.78rem;color:var(--text-muted);">
                        Link your <strong>People</strong> Variable Set once. Matching or associating an Ontime name replaces it with your Variable Set person across <strong>every run on the Schedule Overlay, Live Rundown, and Variable Sets</strong>.
                    </div>
                </div>
                <div class="ot-toolbar">
                    ${peopleAudit.totalNames ? `<span class="ot-pill is-live">${peopleAudit.matchedCount + peopleAudit.aliasedCount} / ${peopleAudit.totalNames} matched</span>` : ''}
                    ${peopleAudit.unmatchedCount > 0 ? `<span class="ot-pill is-danger">${peopleAudit.unmatchedCount} need match</span>` : ''}
                    <a class="btn btn-sm" href="/placeholders.html#sets" target="_blank" rel="noopener">Edit People Set</a>
                </div>
            </div>

            ${!variableSetsEnabled ? `
                <div style="font-size:0.82rem;color:var(--text-muted);">Variable Sets are disabled. Enable <strong>Variable Sets</strong> in <a href="/config-editor.html" style="color:var(--accent);">Config Editor</a> to associate Ontime people with your roster.</div>
            ` : (!variableSets.length ? `
                <div style="font-size:0.82rem;color:var(--text-muted);">No Variable Sets exist yet. Create your <strong>People</strong> set in <a href="/placeholders.html#sets" style="color:var(--accent);">Placeholders &amp; Variables → Sets</a> (or import your volunteer CSV there), then select it here.</div>
            ` : `
                <div class="ot-form-grid" style="align-items:end;">
                    <label class="ot-field">
                        <span>People Roster Variable Set</span>
                        <select id="ot-people-set">
                            <option value="">— Auto-detect People set —</option>
                            ${variableSets.map(s => `<option value="${esc(s.id)}"${activePeopleSetId === s.id ? ' selected' : ''}>${esc(s.name || s.id)} (${(s.roster || []).length} people)</option>`).join('')}
                        </select>
                    </label>
                    <label class="ot-check" style="padding-bottom:0.45rem;">
                        <input type="checkbox" data-ot-people-filter="unmatched"${onlyUnmatchedPeople ? ' checked' : ''}>
                        <span>Show unmatched names only</span>
                    </label>
                </div>

                <div class="ot-table-wrap">
                    <table class="ot-table">
                        <thead>
                            <tr>
                                <th>Ontime Name</th>
                                <th>Runs</th>
                                <th>Status</th>
                                <th>Associate With Variable Set Person</th>
                                <th style="text-align:right;"></th>
                            </tr>
                        </thead>
                        <tbody>
                            ${visiblePeople.length ? visiblePeople.map(item => `
                                <tr>
                                    <td>
                                        <strong>${esc(item.rawName)}</strong>
                                        ${item.sampleCues?.length ? `<div style="font-size:0.72rem;color:var(--text-muted);">${esc(item.sampleCues.join(', '))}</div>` : ''}
                                    </td>
                                    <td style="white-space:nowrap;">${item.cueCount}</td>
                                    <td style="white-space:nowrap;">${personStatusPill(item)}</td>
                                    <td>
                                        ${activePeopleSet ? `
                                            <select class="ot-role-select${item.status === 'aliased' ? ' is-overridden' : (item.status === 'unmatched' ? ' is-unmatched' : '')}" data-ot-alias-raw="${esc(item.rawName)}" aria-label="Associate ${esc(item.rawName)} with Person">
                                                <option value="">${item.status === 'matched' ? `Auto-matched: ${esc(item.matchedLabel)}` : '— Pick Person from Roster —'}</option>
                                                ${peopleRoster.map(entry => `<option value="${esc(entry.id)}"${item.matchedEntryId === entry.id ? ' selected' : ''}>${esc(entry.label || entry.id)}</option>`).join('')}
                                            </select>
                                        ` : '<span style="font-size:0.78rem;color:var(--text-muted);">Select a People Variable Set above</span>'}
                                    </td>
                                    <td style="text-align:right;white-space:nowrap;">
                                        ${item.status === 'aliased' ? `<button type="button" class="btn btn-sm" data-ot-del-alias="${esc(item.rawName)}">Reset</button>` : ''}
                                    </td>
                                </tr>
                            `).join('') : `<tr><td colspan="5" style="text-align:center;color:var(--text-muted);padding:1rem;">${peopleAudit.totalNames ? 'Every Ontime person name is matched to your People Variable Set.' : 'No person names detected in the current rundown yet.'}</td></tr>`}
                        </tbody>
                    </table>
                </div>
            `)}
        </div>

        <div class="ot-card">
            <div class="ot-card-head">
                <div>
                    <strong>2. Schedule Cue Filters &amp; Timing Rules</strong>
                    <div style="font-size:0.78rem;color:var(--text-muted);">Hide non-game cues (breaks, tech checks, sponsors, setup blocks) from Schedule Overlays and Twitch auto-sync while keeping timing &amp; linked delays accurate.</div>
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
            </div>
        </div>

        <div class="ot-card">
            <div class="ot-card-head">
                <div>
                    <strong>3. Optional: Auto-Fill Variable Sets on Cue Change</strong>
                    <div style="font-size:0.78rem;color:var(--text-muted);">
                        Automatically push the active run's Players, Hosts, Commentators, and Game metadata into Variable Sets so Badges, Lower-Thirds, Custom Overlays, and Versus update live.
                        ${detectedCustom.length ? `<span style="color:var(--accent);">(${detectedCustom.length} Ontime fields detected)</span>` : ''}
                    </div>
                </div>
                ${variableSetsEnabled && variableSets.length ? `
                    <div class="ot-toolbar">
                        <button type="button" class="btn btn-sm" data-ot-act="toggle-custom-builder">${builderVisible ? 'Hide Custom Mapping Builder' : '+ Custom Variable Set Mapping'}</button>
                    </div>
                ` : ''}
            </div>

            ${!variableSetsEnabled || !variableSets.length ? `
                <div style="font-size:0.82rem;color:var(--text-muted);">Enable Variable Sets and create a People set first to auto-populate Variable Sets from Ontime cues.</div>
            ` : `
                ${!mappings.length ? `
                    <div class="ot-starter-callout">
                        <div>
                            <strong>Quick Setup: Marathon Lineup Set (Recommended)</strong>
                            <div style="font-size:0.78rem;color:var(--text-muted);margin-top:0.2rem;">
                                Creates a 2-slot (<code>Now</code> &amp; <code>Next</code>) Variable Set with linked People fields for <code>Player 1–4</code>, <code>Commentator 1–2</code>, <code>Host 1–2</code>, <code>Game</code>, <code>System</code>, and <code>Estimate</code>, and wires Ontime automatically.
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
                                <input type="text" id="ot-rule-name" value="${esc(ruleDraft?.name || '')}" placeholder="e.g. Active Run Roles">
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
                                    <input type="text" list="ot-detected-fields-list" data-ot-mf-src="${idx}" value="${esc(row.ontimeField)}" placeholder="Ontime field (e.g. Player_1, title)" aria-label="Ontime field">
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

export { autoSuggestFieldRows };
