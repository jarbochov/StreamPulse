export const ROW_SCOPE_OPTIONS = [
    ['all', 'All enabled entries'],
    ['group', 'In Group only'],
    ['out-group', 'Out of Group only'],
    ['active', 'Active entry only'],
    ['slots', 'Live slots only'],
    ['out-slots', 'Not in live slots'],
    ['group-slots', 'In Group live slots'],
    ['out-group-slots', 'Out of Group live slots'],
    ['disabled', 'Disabled entries only'],
    ['all-including-disabled', 'All entries (including disabled)']
];

export const MEMBER_FILTER_OP_OPTIONS = [
    ['equals', 'equals'],
    ['not_equals', 'does not equal'],
    ['contains', 'contains'],
    ['not_contains', 'does not contain'],
    ['not_empty', 'is not empty'],
    ['empty', 'is empty'],
    ['gt', 'greater than (>)'],
    ['lt', 'less than (<)']
];

export function resolveMemberSourceParentSet(sets = [], memberSource = null) {
    if (!memberSource || memberSource.mode !== 'linked' || !memberSource.setId) return null;
    let cur = sets.find(s => s && s.id === memberSource.setId) || null;
    for (const key of (Array.isArray(memberSource.path) ? memberSource.path : [])) {
        const ref = cur?.fields?.find(f => f && f.key === key && f.type === 'ref');
        cur = ref ? (sets.find(s => s && s.id === ref.targetSet) || null) : null;
        if (!cur) break;
    }
    return cur;
}

export function relatedFieldChoices(sets = [], catalogId = '', memberSource = null, { includeLabel = true } = {}) {
    const catalog = sets.find(s => s && s.id === catalogId) || null;
    const out = [];
    const seen = new Set();
    const push = item => {
        if (!item.key || seen.has(item.key)) return;
        seen.add(item.key);
        out.push(item);
    };

    if (catalog) {
        if (includeLabel) push({ key: '$label', label: 'Entry label', type: 'text', group: 'Catalog' });
        for (const field of (catalog.fields || [])) {
            push({ key: field.key, label: field.label || field.key, type: field.type || 'text', group: 'Catalog' });
        }
    }

    const parentSet = resolveMemberSourceParentSet(sets, memberSource);
    if (parentSet) {
        const pName = parentSet.name || parentSet.id;
        push({ key: '$role', label: 'Linked Role (e.g. Player 1 / Host 1)', type: 'text', group: 'Linked Source' });
        push({ key: '$parent.$label', label: `${pName} → Entry label`, type: 'text', group: 'Linked Source' });
        for (const pf of (parentSet.fields || [])) {
            if (!pf || pf.type === 'checklist') continue;
            push({ key: `$parent.${pf.key}`, label: `${pName} → ${pf.label || pf.key}`, type: pf.type || 'text', group: 'Linked Source' });
        }
    }

    if (catalog) {
        for (const field of (catalog.fields || [])) {
            if (!field || field.type !== 'ref' || !field.targetSet) continue;
            const refSet = sets.find(s => s && s.id === field.targetSet);
            if (!refSet) continue;
            const fLabel = field.label || field.key;
            push({ key: `${field.key}.$label`, label: `${fLabel} → Entry label`, type: 'text', group: 'Related' });
            for (const rf of (refSet.fields || [])) {
                if (!rf || ['ref_list', 'checklist'].includes(rf.type)) continue;
                push({ key: `${field.key}.${rf.key}`, label: `${fLabel} → ${rf.label || rf.key}`, type: rf.type || 'text', group: 'Related' });
            }
        }
    }

    return out;
}

const setLabel = set => set?.name || 'Unnamed set';

function selectorOptions(set, binding) {
    const options = [['active', 'Active entry']];
    const count = Math.max(0, Number(set?.slotsCount) || Number(set?.slots?.length) || 0);
    for (let index = 1; index <= count; index++) options.push([`slot:${index}`, set?.slotNames?.[index - 1] || `Slot ${index}`]);
    for (const entry of set?.roster || []) options.push([`entry:${entry.id}`, entry.label || 'Unnamed entry']);
    if (binding.selector?.startsWith('slot:') && !options.some(([value]) => value === binding.selector)) {
        options.push([binding.selector, `Player ${Number(binding.selector.slice(5)) || 1} slot`]);
    }
    if (binding.selector?.startsWith('entry:') && !options.some(([value]) => value === binding.selector)) {
        const id = binding.selector.slice(6);
        options.push([binding.selector, set?.roster?.find(entry => entry.id === id)?.label || 'Selected entry']);
    }
    return options;
}

function selectedField(set, fieldKey) {
    return set?.fields?.find(field => field.key === fieldKey && field.type === 'ref');
}

const SELF_CONTAINED_KINDS = new Set([
    'countdown', 'speaker-badge', 'lower-third', 'quote-card', 'status-bug',
    'leaderboard', 'score-bug', 'kpi-strip', 'splits', 'timeline', 'comparison', 'clock'
]);

export function displaySourceFields(binding = {}, sets = [], catalogId = '', kind = 'inventory', variables = [], definition = null) {
    if (SELF_CONTAINED_KINDS.has(kind)) return [];
    if (kind === 'table' && ['manual', 'schedule', 'csv'].includes(definition?.table?.sourceMode)) return [];
    if (kind === 'counter' || kind === 'meter' || kind === 'ticker' || kind === 'bingo' || kind === 'checklist' || kind === 'carousel') {
        const cfg = definition?.[kind] || {};
        if (cfg.sourceMode === 'schedule') return [];
        if ((kind === 'checklist' || kind === 'carousel') && cfg.sourceMode === 'custom') return [];
        if (cfg.sourceMode === 'set') {
            return [
                {
                    path: 'setId',
                    label: 'Source Variable Set',
                    value: binding.setId || '',
                    options: [['', 'Design Variable Set'], ...sets.map(set => [set.id, set.name || 'Unnamed set'])]
                },
                {
                    path: 'rows',
                    label: 'Entries',
                    value: binding.rows || '',
                    options: [
                        ['', 'Use design default'],
                        ...ROW_SCOPE_OPTIONS
                    ]
                }
            ];
        }
        if (kind === 'bingo' && cfg.sourceMode === 'custom') return [];
        const allowedVars = (kind === 'ticker' || kind === 'bingo')
            ? (Array.isArray(variables) ? variables : []).filter(v => !v.setId && v.type === 'list')
            : (Array.isArray(variables) ? variables : []).filter(v => !v.setId && (v.type === 'counter' || v.type === 'number'));
        return [{
            path: 'variableName',
            label: (kind === 'ticker' || kind === 'bingo') ? 'Override list variable (optional)' : 'Override counter variable (optional)',
            value: binding.variableName || '',
            options: [
                ['', `Use design ${(kind === 'ticker' || kind === 'bingo') ? 'feed' : 'counters'}`],
                ...allowedVars.map(v => [v.name, (kind === 'ticker' || kind === 'bingo') ? `${v.name} (${(v.items || []).length} items)` : `${v.name} (${v.value ?? 0}${v.max !== '' && v.max != null ? ` / ${v.max}` : ''})`])
            ]
        }];
    }
    const inventory = kind === 'inventory', tracks = inventory || kind === 'badge';
    const sourceOptions = [['', inventory ? 'Whole catalog (no tracker)' : 'Design catalog'], ...sets.map(set => [set.id, set.name || 'Unnamed set'])];
    const fields = [{
        path: 'setId', label: inventory ? 'Tracker owner set' : 'Source set', value: binding.setId || '', options: sourceOptions
    }];
    const sourceSet = sets.find(set => set.id === binding.setId);
    if (sourceSet) {
        if (inventory || binding.rows === 'active' || (sourceSet.fields || []).some(field => ['ref', 'ref_list', 'checklist'].includes(field.type))) fields.push({
            path: 'selector', label: inventory ? 'Tracker owner entry' : 'Source entry', value: binding.selector || 'active',
            options: selectorOptions(sourceSet, binding)
        });
        let current = sourceSet;
        const path = Array.isArray(binding.path) ? binding.path : [];
        for (let index = 0; index < Math.min(path.length + 1, 4); index++) {
            const fieldKey = path[index];
            const refs = (current?.fields || []).filter(field => field.type === 'ref' && sets.some(set => set.id === field.targetSet));
            if (!refs.length && !fieldKey) break;
            const options = [['', 'Stop at this set'], ...refs.map(field => [
                field.key, `${field.label || field.key} → ${setLabel(sets.find(set => set.id === field.targetSet))}`
            ])];
            if (fieldKey && !options.some(([value]) => value === fieldKey)) {
                options.push([fieldKey, `${fieldKey} → linked set unavailable`]);
            }
            fields.push({
                path: `path.${index}`, label: index === 0 ? 'Linked role' : `Linked role · level ${index + 1}`,
                value: fieldKey || '', options
            });
            if (!fieldKey) break;
            const reference = selectedField(current, fieldKey);
            current = sets.find(set => set.id === reference?.targetSet);
            if (!current) break;
        }
        let currentSet = sourceSet;
        for (const key of path) currentSet = sets.find(set => set.id === selectedField(currentSet, key)?.targetSet);
        if (!inventory && !binding.tracker) {
            const members = (currentSet?.fields || []).filter(field => ['ref', 'ref_list'].includes(field.type) && field.targetSet === catalogId);
            const options = members.map(field => [field.key, field.label || field.key]);
            for (const key of binding.fields || []) if (!options.some(([value]) => value === key)) options.push([key, `${key} (unavailable)`]);
            if (options.length) fields.push({
                path: 'fields', label: 'Linked members', value: binding.fields || [], multiple: true, options
            });
        }
        if (tracks && (inventory || binding.tracker || (currentSet?.fields || []).some(field => field.type === 'checklist' && field.targetSet === catalogId)) && !(binding.fields || []).length) {
            fields.push({
                path: 'tracker', label: 'Progress tracker', value: binding.tracker || '',
                options: [['', inventory ? 'Choose a tracker' : 'No tracker'], ...(currentSet?.fields || [])
                    .filter(field => field.type === 'checklist' && field.targetSet === catalogId)
                    .map(field => [field.key, field.label || field.key])]
            });
        }
    }
    if (inventory || binding.tracker) fields.push({
        path: 'showMode', label: 'Untracked items', value: binding.showMode || 'dim',
        options: [['dim', 'Dim inactive items'], ['active', 'Show active items only']]
    });
    else if (!(binding.fields || []).length && !(binding.path || []).length) fields.push({
        path: 'rows', label: kind === 'table' ? 'Rows' : 'Members', value: binding.rows || '',
        options: [['', 'Use design default'], ...ROW_SCOPE_OPTIONS, ...(kind === 'table' ? [['ordered', 'Saved row order only']] : [])]
    });
    return fields;
}

export function updateDisplaySource(binding, path, value) {
    if (!binding || typeof binding !== 'object') return binding;
    if (path === 'setId') {
        binding.setId = value || '';
        binding.selector = 'active';
        binding.path = [];
        binding.tracker = '';
        binding.fields = [];
        return binding;
    }
    const pathMatch = /^path\.(\d)$/.exec(path);
    if (pathMatch) {
        const index = Number(pathMatch[1]);
        const nextPath = Array.isArray(binding.path) ? binding.path.slice(0, index) : [];
        if (value) nextPath.push(value);
        binding.path = nextPath.slice(0, 4);
        binding.tracker = '';
        binding.fields = [];
        return binding;
    }
    if (path === 'fields') binding.tracker = '';
    if (path === 'tracker') binding.fields = [];
    binding[path] = value;
    return binding;
}

export function displaySourceSummary(binding = {}, sets = [], definition, enabled = true, variables = []) {
    if (!definition) return { ok: false, chain: 'Saved design', message: 'Choose an available saved design.' };
    if (definition.kind === 'table' && definition.table?.sourceMode === 'schedule') {
        return { ok: true, chain: `${definition.name} → Ontime schedule`, message: 'Rows follow the selected Ontime rundown range.' };
    }
    if (definition.kind === 'table' && definition.table?.sourceMode === 'csv') {
        return { ok: Boolean(definition.table.csv?.path), chain: `${definition.name} → CSV file`, message: 'Rows refresh from the configured CSV file.' };
    }
    if (definition.kind === 'table' && definition.table?.sourceMode === 'manual') {
        const count = window.OverlayShared?.getDisplayRows?.(sets, definition, binding)?.entries.length || 0;
        return { ok: true, chain: `${definition.name} → Manual rows`, message: `${count} matching ${count === 1 ? 'row' : 'rows'}. Edit rows in Display Library or Operator.` };
    }
    if (definition.kind === 'ticker' && definition.ticker?.sourceMode === 'schedule') {
        return { ok: true, chain: `${definition.name} → Ontime schedule`, message: 'Ticker items follow the selected Ontime rundown range.' };
    }
    if (definition.kind === 'carousel' && definition.carousel?.sourceMode === 'schedule') {
        return { ok: true, chain: `${definition.name} → Ontime schedule`, message: 'Carousel slides follow the selected Ontime rundown range.' };
    }
    if (definition.kind === 'countdown') {
        const cd = definition.countdown || {};
        const stagesCount = Array.isArray(cd.stages) ? cd.stages.length : 0;
        const timerLabel = cd.timerId ? `Bound timer: ${cd.timerId}` : 'Uses active / preview timer';
        return {
            ok: true,
            chain: `${definition.name} · ${stagesCount} ${stagesCount === 1 ? 'stage' : 'stages'}`,
            message: `${timerLabel}. Use the scrubber or Play buttons above to test escalation and digit roll.`
        };
    }
    if (definition.kind === 'speaker-badge') {
        const sb = definition.speakerBadge || {};
        const input = sb.audio?.inputName || 'OBS audio input';
        const speaker = sb.profile?.name || definition.name;
        return {
            ok: true,
            chain: `${speaker} · ${input}`,
            message: 'Audio-reactive OBS speaker badge. Triggers automatically from OBS input volume meters.'
        };
    }
    if (definition.kind === 'lower-third') {
        const cfg = definition.lowerThird || {};
        if (cfg.sourceMode === 'set' && cfg.setId) {
            const setObj = sets.find(s => s.id === cfg.setId);
            const rows = (setObj?.roster || []).filter(r => r.enabled !== false).length;
            return {
                ok: Boolean(setObj),
                chain: `${definition.name} → ${setObj?.name || 'Missing Variable Set'}`,
                message: setObj ? `Reading ${rows} enabled ${rows === 1 ? 'entry' : 'entries'} from ${setObj.name}. Fire cues from Operator Mode or Companion.` : 'Choose a Variable Set in Design.'
            };
        }
        const cues = Array.isArray(cfg.cues) ? cfg.cues.length : 0;
        return {
            ok: true,
            chain: `${definition.name} · ${cues} ${cues === 1 ? 'cue' : 'cues'}`,
            message: 'Broadcast lower-third / chyron. Show, hide, or cycle cues live via Operator Mode or Companion.'
        };
    }
    if (definition.kind === 'quote-card') {
        const cfg = definition.quoteCard || {};
        if (cfg.sourceMode === 'set' && cfg.setId) {
            const setObj = sets.find(s => s.id === cfg.setId);
            const rows = (setObj?.roster || []).filter(r => r.enabled !== false).length;
            return {
                ok: Boolean(setObj),
                chain: `${definition.name} → ${setObj?.name || 'Missing Variable Set'}`,
                message: setObj ? `Reading ${rows} enabled ${rows === 1 ? 'entry' : 'entries'} from ${setObj.name}. Fire quotes from Operator Mode or Companion.` : 'Choose a Variable Set in Design.'
            };
        }
        const cues = Array.isArray(cfg.cues) ? cfg.cues.length : 0;
        return {
            ok: true,
            chain: `${definition.name} · ${cues} ${cues === 1 ? 'quote' : 'quotes'}`,
            message: cues ? 'Featured quote card. Show, hide, cycle, or push Quick Quotes from Operator Mode or Companion.' : 'No saved quotes yet — push live Quick Quotes from Operator Mode or add cues in Design.'
        };
    }
    if (definition.kind === 'status-bug') {
        const cfg = definition.statusBug || {};
        if (cfg.sourceMode === 'variable' && cfg.variableName) {
            const found = (variables || []).find(v => v.name === cfg.variableName);
            return found
                ? { ok: true, chain: `${definition.name} → ${found.name}`, message: `Bound to live variable "${found.name}".` }
                : { ok: false, chain: `${definition.name} → ${cfg.variableName}`, message: `Variable "${cfg.variableName}" was not found.` };
        }
        const count = Array.isArray(cfg.states) ? cfg.states.length : 0;
        return {
            ok: true,
            chain: `${definition.name} · ${count} ${count === 1 ? 'state' : 'states'}`,
            message: 'Broadcast status bug. Switch states or toggle visibility from Operator Mode or Companion.'
        };
    }
    if (definition.kind === 'leaderboard') {
        const cfg = definition.leaderboard || {};
        const setObj = sets.find(s => s.id === cfg.setId);
        if (setObj) {
            const rows = (setObj.roster || []).filter(r => r.enabled !== false).length;
            return {
                ok: true,
                chain: `${definition.name} → ${setObj.name}${cfg.scoreField ? ` (${cfg.scoreField})` : ''}`,
                message: `Auto-sorting ${rows} enabled ${rows === 1 ? 'entry' : 'entries'} (${cfg.sortDir === 'asc' ? 'ascending' : 'descending'}).`
            };
        }
        return {
            ok: true,
            chain: `${definition.name} · Sample standings`,
            message: 'Showing sample standings until bound to a Variable Set in Design.'
        };
    }
    if (definition.kind === 'score-bug') {
        const cfg = definition.scoreBug || {};
        const sideA = cfg.sideA?.name || 'Side A';
        const sideB = cfg.sideB?.name || 'Side B';
        return {
            ok: true,
            chain: `${definition.name} · ${sideA} vs ${sideB}`,
            message: cfg.sourceMode === 'variables'
                ? 'Bound to live Variables for match names, scores, and round label.'
                : 'Live match score bug. Score, swap sides, and update series pips from Operator Mode or Companion.'
        };
    }
    if (definition.kind === 'kpi-strip') {
        const cfg = definition.kpiStrip || {};
        const metrics = Array.isArray(cfg.metrics) ? cfg.metrics.length : 0;
        return {
            ok: true,
            chain: `${definition.name} · ${metrics} ${metrics === 1 ? 'metric' : 'metrics'}`,
            message: 'Live telemetry KPI strip combining Variables, Timers, and templates.'
        };
    }
    if (definition.kind === 'splits') {
        const cfg = definition.splits || {};
        const segs = Array.isArray(cfg.segments) ? cfg.segments.length : 0;
        return {
            ok: true,
            chain: `${definition.name} · ${segs} ${segs === 1 ? 'split' : 'splits'}`,
            message: 'Segment splits tracker. Split, skip, undo, or reset live from Operator Mode or Companion.'
        };
    }
    if (definition.kind === 'timeline') {
        const cfg = definition.timeline || {};
        if (cfg.sourceMode === 'set' && cfg.setId) {
            const setObj = sets.find(s => s.id === cfg.setId);
            const rows = (setObj?.roster || []).filter(r => r.enabled !== false).length;
            return {
                ok: Boolean(setObj),
                chain: `${definition.name} → ${setObj?.name || 'Missing Variable Set'}`,
                message: setObj ? `Run-of-Show driven by ${rows} enabled entries from ${setObj.name}.` : 'Choose a Variable Set in Design.'
            };
        }
        const segs = Array.isArray(cfg.segments) ? cfg.segments.length : 0;
        return {
            ok: true,
            chain: `${definition.name} · ${segs} ${segs === 1 ? 'segment' : 'segments'}`,
            message: 'Run-of-Show timeline. Advance, jump, complete, or reset segments from Operator Mode or Companion.'
        };
    }
    if (definition.kind === 'comparison') {
        const cfg = definition.comparison || {};
        const setObj = sets.find(s => s.id === cfg.setId);
        return {
            ok: true,
            chain: `${definition.name}${setObj ? ` → ${setObj.name}` : ' · Sample comparison'}`,
            message: setObj ? `Comparing two entries from ${setObj.name}. Pick or swap contenders from Operator Mode or Companion.` : 'Showing sample stats until bound to a Variable Set in Design.'
        };
    }
    if (definition.kind === 'clock') {
        const cfg = definition.clock || {};
        const modeLabel = cfg.mode === 'analog' ? 'Analog' : cfg.mode === 'analog-digital' ? 'Hybrid' : 'Digital';
        const tzLabel = cfg.timeZone && cfg.timeZone !== 'local' ? cfg.timeZone : 'Local time';
        return {
            ok: true,
            chain: `${definition.name} · ${modeLabel} · ${tzLabel}`,
            message: 'Live broadcast clock. Override timezone, mode, or format per OBS source via ?tz=, ?mode=, ?hour12=, ?seconds=, or ?date=.'
        };
    }
    if (definition.kind === 'counter' || definition.kind === 'meter' || definition.kind === 'ticker' || definition.kind === 'bingo' || definition.kind === 'checklist' || definition.kind === 'carousel') {
        const kind = definition.kind;
        const cfg = definition[kind] || {};
        if (kind === 'bingo' && cfg.sourceMode === 'custom') {
            return { ok: true, chain: `${definition.name} · ${cfg.size || 5}×${cfg.size || 5}`, message: `Custom Bingo board (${(cfg.items || []).length} prompts). Click squares in preview to test.` };
        }
        if (kind === 'checklist' && cfg.sourceMode === 'custom') {
            return { ok: true, chain: `${definition.name} · ${(cfg.items || []).length} items`, message: 'Custom Checklist objectives. Click items in preview to test checkmarks.' };
        }
        if (kind === 'carousel' && cfg.sourceMode === 'custom') {
            const count = (cfg.slides || []).length;
            return { ok: count > 0, chain: `${definition.name} · ${count} ${count === 1 ? 'slide' : 'slides'}`, message: count ? `Custom Showcase Carousel (${cfg.layout || 'auto'} layout). Use Prev/Next or Pause above to test.` : 'Add at least one slide to preview.' };
        }
        if (binding?.variableName) {
            const found = (variables || []).find(v => v.name === binding.variableName);
            return found
                ? { ok: true, chain: `${definition.name} → ${found.name}`, message: `Tracking live variable "${found.name}".` }
                : { ok: false, chain: `${definition.name} → ${binding.variableName}`, message: `Variable "${binding.variableName}" was not found.` };
        }
        if (cfg.sourceMode === 'set') {
            if (!enabled) return { ok: false, chain: 'Variable Sets disabled', message: 'Enable Variable Sets in System Config to track Variable Set displays.' };
            const setObj = sets.find(s => s.id === (binding.setId || definition.catalogId));
            if (!setObj) return { ok: false, chain: definition.name, message: 'Choose a Variable Set in Step 1.' };
            const scope = binding.rows || cfg.rowScope || 'all';
            const rows = window.OverlayShared?.filterSetEntriesByScope
                ? window.OverlayShared.filterSetEntriesByScope(setObj, scope, binding, sets).length
                : (setObj.roster || []).filter(r => r.enabled !== false).length;
            return { ok: rows > 0, chain: `${setObj.name || setObj.id}`, message: rows ? `Showing ${rows} matching ${rows === 1 ? 'entry' : 'entries'} from ${setObj.name || setObj.id}.` : 'No entries match the current group/slot filter yet.' };
        }
        if (kind === 'ticker') {
            if (!cfg.listVariable) return { ok: false, chain: definition.name, message: 'Choose a List variable in Step 1.' };
            const found = (variables || []).find(v => v.name === cfg.listVariable);
            const items = Array.isArray(found?.items) ? found.items.length : 0;
            return { ok: items > 0, chain: `${definition.name} → ${cfg.listVariable}`, message: items ? `Scrolling ${items} ${items === 1 ? 'item' : 'items'} from ${cfg.listVariable}.` : `List "${cfg.listVariable}" has no items yet.` };
        }
        const count = (cfg.variables || []).length;
        if (!count) return { ok: false, chain: definition.name, message: 'Add at least one Counter or Number variable in Step 1.' };
        return { ok: true, chain: `${definition.name} · ${count} ${count === 1 ? 'source' : 'sources'}`, message: `Tracking ${cfg.variables.map(v => v.label || v.name).join(', ')}.` };
    }
    if (!enabled) return { ok: false, chain: 'Variable Sets disabled', message: 'Enable Variable Sets in System Config to use live data displays.' };
    const catalog = sets.find(set => set.id === definition.catalogId);
    if (!catalog) return { ok: false, chain: definition.name, message: 'The design catalog is missing. Choose another catalog in Display Library.' };
    const shared = window.OverlayShared;
    const savedSource = definition.kind === 'badge'
        ? definition.badge?.imageGroup?.memberSource
        : definition.kind === 'table'
            ? definition.table?.memberSource
            : null;
    const savedFilters = definition.kind === 'badge'
        ? definition.badge?.imageGroup?.memberFilters
        : definition.kind === 'table'
            ? definition.table?.memberFilters
            : null;
    const hasBindingOverride = Boolean(binding.setId || binding.tracker || binding.fields?.length || binding.path?.length);
    const effectiveBinding = (!hasBindingOverride && savedSource?.mode === 'linked' && savedSource.setId)
        ? { setId: savedSource.setId, selector: savedSource.selector || 'active', path: savedSource.path || [], fields: savedSource.fields || [] }
        : binding;
    const parts = [effectiveBinding.setId ? sets.find(set => set.id === effectiveBinding.setId)?.name || 'Missing source set' : catalog.name || 'Catalog'];
    let current = sets.find(set => set.id === effectiveBinding.setId);
    const needsOwner = definition.kind === 'inventory' && effectiveBinding.setId || effectiveBinding.tracker || effectiveBinding.fields?.length || effectiveBinding.path?.length || binding.rows === 'active' || (!hasBindingOverride && savedSource?.mode === 'linked' && savedSource.setId);
    if (effectiveBinding.setId && needsOwner) {
        const selector = effectiveBinding.selector || 'active';
        parts.push(selector.startsWith('entry:') ? current?.roster?.find(entry => entry.id === selector.slice(6))?.label || 'Missing entry'
            : selector.startsWith('slot:') ? current?.slotNames?.[Number(selector.slice(5)) - 1] || `Slot ${selector.slice(5)}` : 'Active entry');
    }
    for (const key of effectiveBinding.path || []) {
        const field = current?.fields?.find(field => field.key === key && field.type === 'ref');
        parts.push(field?.label || `${key} (missing role)`);
        current = sets.find(set => set.id === field?.targetSet);
    }
    const { set, entry } = shared?.resolveDisplayOwner?.(sets, effectiveBinding) || {};
    if (effectiveBinding.setId && needsOwner && !entry) return { ok: false, chain: parts.join(' → '), message: 'No enabled entry resolves here. Assign the slot or linked role in Variable Set Operator.' };
    if (effectiveBinding.setId && !set) return { ok: false, chain: parts.join(' → '), message: 'The selected source set is missing.' };
    if (effectiveBinding.tracker || definition.kind === 'inventory' && effectiveBinding.setId) {
        const tracker = set?.fields?.find(field => field.key === effectiveBinding.tracker && field.type === 'checklist' && field.targetSet === catalog.id);
        if (!tracker) return { ok: false, chain: parts.join(' → '), message: 'Choose a progress tracker linked to this design catalog.' };
        parts.push(tracker.label || tracker.key);
    }
    if (effectiveBinding.fields?.length) {
        const fields = effectiveBinding.fields.map(key => set?.fields?.find(field => field.key === key && ['ref', 'ref_list'].includes(field.type) && field.targetSet === catalog.id));
        if (fields.some(field => !field)) return { ok: false, chain: parts.join(' → '), message: 'A linked member field is missing or targets a different catalog.' };
        parts.push(fields.map(field => field.label || field.key).join(' + '));
    } else if (!hasBindingOverride && savedSource?.mode === 'linked' && savedSource.setId) {
        parts.push('All linked fields');
    }
    if (Array.isArray(savedFilters) && savedFilters.length) {
        parts.push(`${savedFilters.length} filter${savedFilters.length === 1 ? '' : 's'}`);
    }
    if (definition.kind === 'inventory') {
        const count = (definition.sections || []).flatMap(section => section.items || []).filter(item => catalog.roster?.some(entry => entry.id === item.itemId && entry.enabled !== false)).length;
        return { ok: count > 0, chain: parts.join(' → '), message: count ? `${entry ? `Owner: ${entry.label}. ` : ''}${count} enabled arranged item${count === 1 ? '' : 's'}.` : 'No enabled arranged items. Add items in Display Library or enable them in Variable Sets.' };
    }
    const count = shared?.getDisplayRows?.(sets, definition, binding)?.entries.length || 0;
    return { ok: count > 0, chain: parts.join(' → '), message: count ? `${entry && needsOwner ? `Resolved: ${entry.label}. ` : ''}${count} enabled ${definition.kind === 'table' ? 'row' : 'member'}${count === 1 ? '' : 's'}.` : 'No enabled entries match this selection. Check linked members, filter rules, slots, grouping, and Enabled flags in Variable Set Operator.' };
}
