import { resolveDisplayOwner } from '../../../shared/variable-displays.cjs';
import { formatDisplaySetText } from '../../../shared/display-source.cjs';
import { applyDisplayTheme } from '../../../shared/display-themes.cjs';
import { trackerMax } from '../../../shared/variable-links.cjs';
import variablePaths from '../../../shared/variable-paths.cjs';
import { renderDisplayTable } from './display-table.js';
import { renderSavedBadge } from './display-badges.js';
import { captureBadgeSnapshot } from './badge-transitions.js';
import { renderDisplayCounter } from './display-counter.js';
import { renderDisplayMeter } from './display-meter.js';
import { renderDisplayTicker } from './display-ticker.js';
import { renderDisplayBingo } from './display-bingo.js';
import { renderDisplayChecklist } from './display-checklist.js';
import { renderDisplayCarousel } from './display-carousel.js';
import { renderDisplayCountdown } from './display-countdown.js';
import { renderDisplayLowerThird, renderDisplayQuoteCard, renderDisplayStatusBug } from './display-broadcast.js';
import { renderDisplayKpiStrip, renderDisplayLeaderboard, renderDisplayScoreBug } from './display-competition.js';
import { renderDisplayClock, renderDisplayComparison, renderDisplaySplits, renderDisplayTimeline } from './display-timing.js';
import { renderSpeakerBadge } from './speakers.js';
import { fitWhenSized } from './fit.js';
import { applyDisplayBorderEffects, applyLegacyDisplaySurface } from './styles.js';
import { cleanupNode } from './lifecycle.js';
import { expandVariables, resolveColorToken } from './variables.js';

const { variableKey } = variablePaths;

let library = null, themesCache = [], bingoStateCache = {}, checklistStateCache = {}, carouselStateCache = {}, broadcastStateCache = {}, revision = null, pending = null;
const csvSnapshotIds = new WeakMap();
let nextCsvSnapshotId = 0;
let rundownCache = null, rundownPending = null, rundownRequested = 0, rundownLoaded = -1, rundownGeneration = 0;
export async function loadScheduleRundown(status, elements, force = false) {
    if (force) rundownRequested += 1;
    const needed = elements?.some(element => {
        const definition = status.variableDisplays?.find(item => item.id === element.display?.displayId);
        return element.type === 'data-display' && (
            (definition?.kind === 'table' && definition.table?.sourceMode === 'schedule')
            || (definition?.kind === 'ticker' && definition.ticker?.sourceMode === 'schedule')
            || (definition?.kind === 'carousel' && definition.carousel?.sourceMode === 'schedule')
            || (definition?.kind === 'timeline' && definition.timeline?.sourceMode === 'ontime')
            || (definition?.kind === 'lower-third' && definition.lowerThird?.sourceMode === 'schedule')
            || (definition?.kind === 'quote-card' && definition.quoteCard?.sourceMode === 'schedule')
        );
    });
    if (!needed) return;
    if (status.modules?.ontime === undefined) {
        try {
            const response = await fetch('/api/ontime/status', { cache: 'no-store' });
            const data = response.ok ? await response.json() : null;
            if (status.modules?.ontime === undefined) status.modules = { ...status.modules, ontime: data?.enabled === true };
        } catch {
            if (status.modules?.ontime === undefined) status.modules = { ...status.modules, ontime: false };
        }
    }
    if (status.modules?.ontime === false) {
        rundownGeneration += 1;
        rundownCache = null;
        rundownLoaded = rundownRequested;
        status.scheduleRundown = null;
        return;
    }
    while (status.modules?.ontime !== false && rundownLoaded < rundownRequested) {
        if (!rundownPending) {
            const requested = rundownRequested;
            const generation = rundownGeneration;
            rundownPending = fetch('/api/ontime/rundown', { cache: 'no-store' }).then(async response => {
                if (!response.ok) throw new Error('Ontime rundown unavailable');
                const data = await response.json();
                if (generation === rundownGeneration) {
                    rundownCache = data.rundown || null;
                    rundownLoaded = requested;
                }
            }).finally(() => { rundownPending = null; });
        }
        try { await rundownPending; } catch { rundownCache = null; break; }
    }
    status.scheduleRundown = status.modules?.ontime === false ? null : rundownCache;
}
export function setDisplayLibrary(data) {
    library = Array.isArray(data.displays) ? data.displays : [];
    if (Array.isArray(data.themes)) themesCache = data.themes;
    if (data.bingoState && typeof data.bingoState === 'object') bingoStateCache = data.bingoState;
    if (data.checklistState && typeof data.checklistState === 'object') checklistStateCache = data.checklistState;
    if (data.carouselState && typeof data.carouselState === 'object') carouselStateCache = data.carouselState;
    if (data.broadcastState && typeof data.broadcastState === 'object') broadcastStateCache = data.broadcastState;
    revision = data.revision;
}

export async function loadDisplayLibrary(status, elements) {
    if (!elements?.some(element => element.type === 'data-display')) return;
    if (!library || (status.variableDisplaysRevision != null && revision !== status.variableDisplaysRevision)) {
        if (!pending) pending = fetch('/api/variable-displays', { cache: 'no-store' }).then(async response => {
            if (!response.ok) throw new Error('Display library unavailable');
            const data = await response.json();
            if (revision == null || data.revision >= revision) setDisplayLibrary(data);
        }).finally(() => { pending = null; });
        try { await pending; } catch { /* Retry after the next status refresh. */ }
    }
    status.variableDisplays = library || [];
    await loadScheduleRundown(status, elements);
    if (!status.displayThemes) status.displayThemes = themesCache;
    if (!status.bingoState) status.bingoState = bingoStateCache;
    if (!status.checklistState) status.checklistState = checklistStateCache;
    if (!status.carouselState) status.carouselState = carouselStateCache;
    if (!status.broadcastState) status.broadcastState = broadcastStateCache;
    if (status.modules?.variableSets !== false && (!Array.isArray(status.variableSets) || !Array.isArray(status.customVars))) {
        try {
            const response = await fetch('/api/variables', { cache: 'no-store' });
            if (response.ok) {
                const data = await response.json();
                if (!Array.isArray(status.variableSets)) status.variableSets = data.sets || [];
                if (!Array.isArray(status.customVars) && Array.isArray(data.variables)) status.customVars = data.variables;
            }
        } catch { /* Missing sources remain hidden until data is available. */ }
    }
}

function collectReferencedVarNames(value, out) {
    if (!value) return;
    if (typeof value === 'string') {
        for (const m of value.matchAll(/\{\{?\s*(?:var\.)?([a-zA-Z0-9_.:-]+)(?:\|[^}]*)?\}?\}/g)) {
            if (m[1]) out.add(m[1].toLowerCase());
        }
        for (const m of value.matchAll(/(?:^|\s)var:([a-zA-Z0-9_.-]+)(?:\|[^\s]*)?/gi)) {
            if (m[1]) out.add(m[1].toLowerCase());
        }
        for (const m of value.matchAll(/(?:^|[\s(])@([a-zA-Z0-9_.-]{1,60})/g)) {
            if (m[1]) out.add(m[1].toLowerCase());
        }
        return;
    }
    if (Array.isArray(value)) {
        for (const item of value) collectReferencedVarNames(item, out);
        return;
    }
    if (typeof value === 'object') {
        for (const [k, v] of Object.entries(value)) {
            if (k === 'variables' && Array.isArray(v)) {
                for (const item of v) {
                    if (typeof item === 'string' && item.trim()) out.add(item.trim().toLowerCase());
                    else if (item && typeof item === 'object') {
                        for (const field of ['name', 'key', 'variable', 'variableName']) {
                            if (typeof item[field] === 'string' && item[field].trim()) out.add(item[field].trim().toLowerCase());
                        }
                        collectReferencedVarNames(item, out);
                    }
                }
            } else if ((k === 'variableName' || k === 'listVariable' || k === 'variable' || k === 'maxVariable' || k === 'capVariable' || ['scoreAVar', 'scoreBVar', 'nameAVar', 'nameBVar', 'roundVar'].includes(k)) && typeof v === 'string' && v.trim()) {
                out.add(v.trim().toLowerCase());
            } else {
                collectReferencedVarNames(v, out);
            }
        }
    }
}

function scopedCustomVars(definition, binding, customVars) {
    if (!customVars) return null;
    const refs = new Set();
    collectReferencedVarNames(definition, refs);
    collectReferencedVarNames(binding, refs);
    if (!refs.size) return null;
    if (Array.isArray(customVars)) {
        const filtered = [];
        for (const v of customVars) {
            const key = String(v?.key || '').toLowerCase();
            const name = String(v?.name || '').toLowerCase();
            const vKey = v?.name ? String(variableKey(v) || '').toLowerCase() : '';
            if (
                (key && (refs.has(key) || refs.has(`var.${key}`)))
                || (name && (refs.has(name) || refs.has(`var.${name}`)))
                || (vKey && (refs.has(vKey) || refs.has(`var.${vKey}`)))
            ) {
                filtered.push([v.key, v.group, v.name, v.value, v.min, v.max, v.step, v.options]);
            }
        }
        return filtered;
    }
    if (typeof customVars === 'object') {
        const filtered = {};
        for (const [k, v] of Object.entries(customVars)) {
            const lk = String(k).toLowerCase();
            const ln = String(v?.name || '').toLowerCase();
            if (refs.has(lk) || (ln && refs.has(ln)) || refs.has(`var.${lk}`) || (ln && refs.has(`var.${ln}`))) {
                filtered[k] = v;
            }
        }
        return filtered;
    }
    return null;
}

function scopedVariableSets(definition, binding, variableSets) {
    if (!Array.isArray(variableSets) || !variableSets.length) return null;
    const setIds = new Set();
    if (definition?.catalogId) setIds.add(definition.catalogId);
    if (binding?.setId) setIds.add(binding.setId);
    const collectSetIds = value => {
        if (!value || typeof value !== 'object') return;
        if (typeof value.setId === 'string' && value.setId) setIds.add(value.setId);
        for (const child of Object.values(value)) collectSetIds(child);
    };
    collectSetIds(definition);
    collectSetIds(binding);
    if (definition?.kind === 'carousel' && definition.carousel?.sourceMode === 'set') {
        const targetId = binding?.setId || definition.catalogId || '';
        if (!variableSets.some(set => set?.id === targetId) && variableSets[0]?.id) {
            setIds.add(variableSets[0].id);
        }
    }
    const refs = new Set();
    collectReferencedVarNames(definition, refs);
    collectReferencedVarNames(binding, refs);
    if (refs.size) {
        for (const s of variableSets) {
            const sid = String(s?.id || '').toLowerCase();
            if (!sid) continue;
            for (const ref of refs) {
                if (ref === sid || ref.startsWith(`${sid}.`) || ref.startsWith(`${sid}_`)) {
                    setIds.add(s.id);
                    break;
                }
            }
        }
    }
    if (!setIds.size) return null;
    let previousSize;
    do {
        previousSize = setIds.size;
        for (const s of variableSets) {
            if (!setIds.has(s.id)) continue;
            for (const f of s.fields || []) {
                if (f?.targetSet) setIds.add(f.targetSet);
            }
        }
    } while (setIds.size !== previousSize);
    return variableSets.filter(s => setIds.has(s.id));
}

export function renderVariableDisplay(host, element, status = {}) {
    const binding = element.display || {};
    const rawDefinition = status.variableDisplays?.find(display => display.id === binding.displayId);
    const themes = Array.isArray(status.displayThemes) ? status.displayThemes : themesCache;
    const linkedTheme = rawDefinition?.themeId ? themes.find(t => t.id === rawDefinition.themeId) : null;
    const definition = linkedTheme ? applyDisplayTheme(rawDefinition, linkedTheme) : rawDefinition;
    if (definition?.kind === 'countdown') {
        host._displaySignature = '';
        return renderDisplayCountdown(host, element, status, definition);
    }
    if (definition?.kind === 'speaker-badge') {
        const sb = definition.speakerBadge || {};
        const rawProfile = sb.profile || {};
        const expandText = value => String(value || '').includes('{{') ? expandVariables(value, status) : value;
        const prof = { ...rawProfile, name: expandText(rawProfile.name), handle: expandText(rawProfile.handle), pronouns: expandText(rawProfile.pronouns), statusTag: expandText(rawProfile.statusTag), location: expandText(rawProfile.location) };
        const vis = sb.visibility || {};
        const fx = sb.effects || {};
        const st = sb.style || {};
        const speaking = Boolean(status.speakerSpeaking?.[definition.id] ?? status.simulateSpeaking);
        const sig = JSON.stringify([definition, prof, speaking, element.style, element.width, element.height]);
        if (host._displaySignature === sig && host.querySelector('.sp-variable-display')) return true;
        host._displaySignature = sig;
        for (const child of host.querySelectorAll(':scope > .sp-variable-display')) cleanupNode(child);
        host.replaceChildren();
        const wrap = document.createElement('div');
        wrap.className = 'sp-variable-display';
        Object.assign(wrap.style, { width: '100%', height: '100%' });
        const synthEl = {
            id: definition.id,
            type: 'speaker-badge',
            style: {
                ...st,
                textAlign: st.align || 'left',
                verticalAlign: st.valign || 'center',
                ...(element.style || {})
            },
            speakerBadge: {
                layout: sb.layout || 'horizontal',
                autoSize: st.autoSize === true,
                paddingX: st.paddingX,
                paddingY: st.paddingY,
                typography: {
                    subtitleFontFamily: st.subtitleFontFamily || '',
                    pillFontFamily: st.pillFontFamily || ''
                },
                audio: sb.audio || {},
                speaker: {
                    name: prof.name || 'Host',
                    handle: prof.handle || '',
                    pronouns: prof.pronouns || '',
                    avatarSrc: prof.avatar || '',
                    avatarShape: prof.avatarShape || 'circle',
                    avatarScale: prof.avatarScale ?? 1,
                    iconScale: prof.iconScale ?? 1,
                    showAvatar: vis.showAvatar !== false,
                    showHandle: vis.showHandle !== false,
                    showPronouns: vis.showPronouns === true,
                    callIn: {
                        enabled: vis.showStatus === true || sb.layout === 'cspan-banner',
                        statusText: prof.statusTag || 'LIVE',
                        statusColor: fx.statusColor || '#22c55e',
                        location: prof.location || '',
                        showLocation: vis.showLocation === true
                    }
                },
                reaction: {
                    activeColor: fx.activeColor || '#6366f1',
                    glowSpread: fx.glowSpread ?? 16,
                    visualizer: vis.showEq !== false ? 'bars' : 'none',
                    visualizerColor: fx.barColor || 'match',
                    highlightBorder: fx.highlightOnSpeak !== false,
                    motionPop: fx.popOnSpeak !== false,
                    pulseRing: fx.pulseRing !== false,
                    dimWhenIdle: fx.dimWhenIdle === true,
                    idleOpacity: fx.idleOpacity ?? 0.7
                }
            }
        };
        renderSpeakerBadge(wrap, synthEl, { preview: Boolean(status.preview), speaking, status });
        host.append(wrap);
        return true;
    }
    const catalog = status.variableSets?.find(set => set.id === definition?.catalogId);
    const { set: ownerSet, entry: owner } = resolveDisplayOwner(status.variableSets, binding);
    const tracker = ownerSet?.fields?.find(field => field.key === binding.tracker && field.type === 'checklist' && field.targetSet === definition?.catalogId);
    const tracks = Boolean(binding.setId);
    const relevantSets = definition?.table?.sourceMode === 'schedule' || definition?.ticker?.sourceMode === 'schedule' || definition?.carousel?.sourceMode === 'schedule' || definition?.timeline?.sourceMode === 'ontime' || definition?.lowerThird?.sourceMode === 'schedule' || definition?.quoteCard?.sourceMode === 'schedule'
        ? (status.variableSets || []).filter(set => status.scheduleRundown?.catalogs?.some(link => link.setId === set.id))
        : definition?.kind === 'inventory'
        ? catalog?.roster
        : scopedVariableSets(definition, binding, status.variableSets);
    const relevantVars = scopedCustomVars(definition, binding, status.customVars);
    const kindLiveState = definition?.kind === 'bingo'
        ? (status.bingoState?.[definition.id] || bingoStateCache[definition.id] || null)
        : definition?.kind === 'checklist'
            ? (status.checklistState?.[definition.id] || checklistStateCache[definition.id] || null)
            : definition?.kind === 'carousel'
                ? (status.carouselState?.[definition.id] || carouselStateCache[definition.id] || null)
                : (definition?.id ? (status.broadcastState?.[definition.id] || broadcastStateCache[definition.id] || null) : null);
    const referencedBadge = definition?.kind === 'carousel' && definition.carousel?.cardMode === 'badge' && definition.carousel?.badgeDisplayId
        ? (status.variableDisplays?.find(d => d.id === definition.carousel.badgeDisplayId && d.kind === 'badge') || null)
        : null;
    const resolvedKpiValues = definition?.kind === 'kpi-strip'
        ? (definition.kpiStrip?.items || []).map(it => {
            if (it?.sourceType === 'template') return expandVariables(it.valueTemplate || '', status);
            if (it?.sourceType === 'timer' && it.timerId) {
                const t = status.timers?.[it.timerId];
                return t ? (t.kind === 'countdown' ? t.remainingMs : t.elapsedMs) : null;
            }
            return null;
        })
        : null;
    const scheduleSig = definition?.kind === 'timeline' || definition?.table?.sourceMode === 'schedule' || definition?.ticker?.sourceMode === 'schedule' || definition?.carousel?.sourceMode === 'schedule' || definition?.lowerThird?.sourceMode === 'schedule' || definition?.quoteCard?.sourceMode === 'schedule'
        ? [status.scheduleRundown?.revision, status.scheduleFeed?.updatedAt, status.scheduleFeed?.current?.id, status.scheduleFeed?.current?.resolvedRoles, status.scheduleFeed?.current?.tagsMeta, status.scheduleFeed?.current?.resolvedCatalogs, status.scheduleFeed?.next?.id, status.scheduleFeed?.next?.resolvedRoles]
        : null;
    const csvSnapshot = definition?.table?.sourceMode === 'csv' ? status.csvTables?.[definition.id] : null;
    if (csvSnapshot && !csvSnapshotIds.has(csvSnapshot)) csvSnapshotIds.set(csvSnapshot, ++nextCsvSnapshotId);
    const signature = JSON.stringify([definition, referencedBadge, relevantSets, tracks ? owner : null, tracker, binding, element.style, element.width, element.height, relevantVars, resolvedKpiValues, status.modules?.variableSets, kindLiveState, scheduleSig, csvSnapshot ? csvSnapshotIds.get(csvSnapshot) : null]);
    if (host._displaySignature === signature && host.querySelector('.sp-variable-display')) return true;
    host._displaySignature = signature;
    if (definition?.kind === 'badge') {
        captureBadgeSnapshot(host, definition.badge?.imageGroup?.transition);
    }
    for (const child of host.querySelectorAll(':scope > .sp-variable-display')) cleanupNode(child);
    host.replaceChildren();
    if (!definition) return false;
    if (definition.kind === 'counter') {
        const needsSets = definition.counter?.sourceMode === 'set' && !binding.variableName;
        if (needsSets && status.modules?.variableSets === false) return false;
        return renderDisplayCounter(host, element, status, definition);
    }
    if (definition.kind === 'meter') {
        const needsSets = definition.meter?.sourceMode === 'set' && !binding.variableName;
        if (needsSets && status.modules?.variableSets === false) return false;
        return renderDisplayMeter(host, element, status, definition);
    }
    if (definition.kind === 'ticker') {
        const needsSets = definition.ticker?.sourceMode === 'set' && !binding.variableName;
        if (needsSets && status.modules?.variableSets === false) return false;
        return renderDisplayTicker(host, element, status, definition);
    }
    if (definition.kind === 'bingo') {
        const needsSets = definition.bingo?.sourceMode === 'set' && !binding.variableName;
        if (needsSets && status.modules?.variableSets === false) return false;
        const mergedStatus = status.bingoState ? status : { ...status, bingoState: bingoStateCache };
        return renderDisplayBingo(host, element, mergedStatus, definition);
    }
    if (definition.kind === 'checklist') {
        const needsSets = definition.checklist?.sourceMode === 'set' && !binding.variableName;
        if (needsSets && status.modules?.variableSets === false) return false;
        const mergedStatus = status.checklistState ? status : { ...status, checklistState: checklistStateCache };
        return renderDisplayChecklist(host, element, mergedStatus, definition);
    }
    if (definition.kind === 'carousel') {
        const needsSets = definition.carousel?.sourceMode === 'set' && !binding.variableName;
        if (needsSets && status.modules?.variableSets === false) return false;
        const mergedStatus = status.carouselState ? status : { ...status, carouselState: carouselStateCache };
        return renderDisplayCarousel(host, element, mergedStatus, definition);
    }
    const mergedBroadcastStatus = status.broadcastState ? status : { ...status, broadcastState: broadcastStateCache };
    if (definition.kind === 'lower-third') return renderDisplayLowerThird(host, element, mergedBroadcastStatus, definition);
    if (definition.kind === 'quote-card') return renderDisplayQuoteCard(host, element, mergedBroadcastStatus, definition);
    if (definition.kind === 'status-bug') return renderDisplayStatusBug(host, element, mergedBroadcastStatus, definition);
    if (definition.kind === 'leaderboard') return renderDisplayLeaderboard(host, element, mergedBroadcastStatus, definition);
    if (definition.kind === 'score-bug') return renderDisplayScoreBug(host, element, mergedBroadcastStatus, definition);
    if (definition.kind === 'kpi-strip') return renderDisplayKpiStrip(host, element, mergedBroadcastStatus, definition);
    if (definition.kind === 'splits') return renderDisplaySplits(host, element, mergedBroadcastStatus, definition);
    if (definition.kind === 'timeline') return renderDisplayTimeline(host, element, mergedBroadcastStatus, definition);
    if (definition.kind === 'comparison') return renderDisplayComparison(host, element, mergedBroadcastStatus, definition);
    if (definition.kind === 'clock') return renderDisplayClock(host, element, mergedBroadcastStatus, definition);
    if (definition.kind === 'table' && ['schedule', 'manual', 'csv'].includes(definition.table?.sourceMode)) return renderDisplayTable(host, element, status, definition);
    if (!catalog || status.modules?.variableSets === false) return false;
    if (definition.kind === 'table') return renderDisplayTable(host, element, status, definition);
    if (definition.kind === 'badge') return renderSavedBadge(host, element, status, definition, { skipSignature: true });
    if (tracks && (!owner || !tracker)) return false;
    const { layout, style } = definition;
    const map = owner?.values?.[tracker?.key] || {};
    const members = new Map((catalog.roster || []).map(item => [item.id, item]));
    const sections = definition.sections.map(section => ({
        ...section,
        items: section.items.flatMap(placement => {
            const item = members.get(placement.itemId);
            if (!item || item.enabled === false) return [];
            const level = Math.max(0, Math.min(trackerMax(tracker, item), Number(map[item.id]) || 0));
            const inactive = tracks && level === 0;
            if (inactive && binding.showMode === 'active' && layout.mode !== 'fixed') return [];
            return [{ ...placement, item, level, inactive, tier: item.tiers?.find(tier => tier.level === level) }];
        })
    }));
    const rowCount = section => Math.ceil((layout.mode === 'fixed' ? Math.max(0, ...section.items.map(item => item.cell + 1)) : section.items.length) / layout.columns);
    const titleHeight = style.fontSize * 2.2;
    const width = style.padding * 2 + layout.columns * layout.cellWidth + (layout.columns - 1) * layout.gap;
    const height = Math.max(1, style.padding * 2 + (style.showOwner ? titleHeight : 0) + sections.reduce((total, section, index) => {
        const rows = rowCount(section);
        return total + (index ? layout.sectionGap : 0) + (section.title && style.showSectionTitles ? titleHeight : 0) + rows * layout.cellHeight + Math.max(0, rows - 1) * layout.gap;
    }, 0));
    const root = document.createElement('div');
    root.className = 'sp-variable-display';
    const fitted = [];
    Object.assign(root.style, { width: '100%', height: '100%', containerType: 'size', overflow: 'hidden' });
    const board = document.createElement('div');
    const unit = 'var(--display-unit)';
    root.style.setProperty('--display-unit', `min(calc(100cqw / ${width}), calc(100cqh / ${height}))`);
    const px = value => `calc(${unit} * ${value})`;
    const boardBg = resolveColorToken(style.background, status, {}) || 'transparent';
    const boardColor = resolveColorToken(style.color, status, {}) || '#eef4ff';
    const boardBorderColor = resolveColorToken(style.borderColor, status, {}) || 'transparent';
    const boardCellBg = resolveColorToken(style.cellBackground, status, {}) || 'transparent';
    const boardFont = resolveColorToken(style.fontFamily, status, {}) || 'sans-serif';
    Object.assign(board.style, { boxSizing: 'border-box', width: px(width), minHeight: px(height), padding: px(style.padding), background: boardBg, color: boardColor, fontFamily: boardFont, fontSize: px(style.fontSize), borderRadius: px(style.radius) });
    const textOnly = applyLegacyDisplaySurface(board, style, (value, fallback) => resolveColorToken(value, status, {}) || fallback);
    if (style.bgMode && style.borderWidth > 0) board.style.border = `${px(style.borderWidth)} solid ${boardBorderColor}`;
    if (board.style.boxShadow && board.style.boxShadow !== 'none') root.style.overflow = 'visible';
    applyDisplayBorderEffects(board, style, { borderWidth: style.borderWidth, borderColor: boardBorderColor, borderRadius: style.radius });
    if (style.showOwner) {
        const heading = document.createElement('div');
        heading.textContent = owner?.label || definition.name;
        Object.assign(heading.style, { height: px(titleHeight), fontWeight: 'inherit', overflowWrap: 'anywhere', fontSize: 'calc(1em * var(--fit, 1))' });
        fitted.push(heading);
        board.append(heading);
    }
    for (const [index, section] of sections.entries()) {
        const group = document.createElement('section');
        group.dataset.displaySection = section.id;
        if (index) group.style.marginTop = px(layout.sectionGap);
        if (section.title && style.showSectionTitles) {
            const heading = document.createElement('div');
            heading.textContent = section.title;
            Object.assign(heading.style, { height: px(titleHeight), fontWeight: 'inherit', overflowWrap: 'anywhere', fontSize: 'calc(1em * var(--fit, 1))' });
            fitted.push(heading);
            group.append(heading);
        }
        const grid = document.createElement('div');
        Object.assign(grid.style, { display: 'grid', gridTemplateColumns: `repeat(${layout.columns}, ${px(layout.cellWidth)})`, gridTemplateRows: `repeat(${rowCount(section)}, ${px(layout.cellHeight)})`, gap: px(layout.gap) });
        for (const [position, placement] of section.items.entries()) {
            const { item, level, inactive, tier } = placement;
            const cell = document.createElement('div');
            cell.dataset.displayItem = item.id;
            cell.dataset.level = level;
            const slot = layout.mode === 'fixed' ? placement.cell : position;
            Object.assign(cell.style, { gridColumn: String(slot % layout.columns + 1), gridRow: String(Math.floor(slot / layout.columns) + 1), position: 'relative', overflow: 'hidden', boxSizing: 'border-box', border: `${px(style.borderWidth)} solid ${boardBorderColor}`, borderRadius: px(style.radius), background: textOnly ? 'transparent' : boardCellBg, opacity: inactive ? String(style.inactiveOpacity) : '1', visibility: inactive && binding.showMode === 'active' ? 'hidden' : '', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: px(4) });
            const image = tier?.image || item.values?.[definition.imageField];
            if (image && style.showImages !== false) {
                const img = document.createElement('img');
                img.src = image;
                img.alt = '';
                img.referrerPolicy = 'no-referrer';
                Object.assign(img.style, { width: '100%', flex: '1', minHeight: '0', objectFit: 'contain', filter: inactive ? 'grayscale(1)' : '' });
                cell.append(img);
            }
            if (style.showLabels || style.showLevels) {
                const label = document.createElement('div');
                label.textContent = [style.showLabels ? tier?.label || formatDisplaySetText(definition, 'label', status.variableSets, catalog, item, definition.labelField, item.values?.[definition.labelField] || item.label) : '', style.showLevels && tracks ? `Lv.${level}` : ''].filter(Boolean).join(' ');
                Object.assign(label.style, { width: '100%', textAlign: 'center', maxHeight: image && style.showImages !== false ? 'max(50%, 1.6em)' : '100%', overflow: 'hidden', overflowWrap: 'anywhere', fontSize: 'calc(1em * var(--fit, 1))', flex: 'none' });
                fitted.push(label);
                cell.append(label);
            }
            grid.append(cell);
        }
        group.append(grid);
        board.append(group);
    }
    root.append(board);
    host.append(root);
    if (fitted.length) fitWhenSized(root, () => fitted.map(el => ({ box: el, text: [el], min: 0.3 })));
    return true;
}
