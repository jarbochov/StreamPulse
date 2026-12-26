const { resolveDisplayOwner, normalizeRowScope, normalizeMemberSource, normalizeMemberFilters } = require('./display-source.cjs');
const { normalizeDisplayTable } = require('./display-table.cjs');
const { preserveThemeBorder, normalizeLegacySurface } = require('./display-theme-style.cjs');
const { normalizeDisplayCounter } = require('./display-counter.cjs');
const { normalizeDisplayMeter } = require('./display-meter.cjs');
const { normalizeDisplayTicker } = require('./display-ticker.cjs');
const { normalizeDisplayBingo } = require('./display-bingo.cjs');
const { normalizeDisplayChecklist } = require('./display-checklist.cjs');
const { normalizeDisplayCarousel } = require('./display-carousel.cjs');
const { normalizeDisplayCountdown } = require('./display-countdown.cjs');
const { normalizeDisplaySpeakerBadge } = require('./display-speaker-badge.cjs');
const { normalizeLowerThird, normalizeQuoteCard, normalizeStatusBug } = require('./display-broadcast.cjs');
const { normalizeLeaderboard, normalizeScoreBug, normalizeKpiStrip } = require('./display-competition.cjs');
const { normalizeSplits, normalizeTimeline, normalizeComparison, normalizeClock } = require('./display-timing.cjs');
const { normalizeThemeOverrides } = require('./display-themes.cjs');
const { normalizeBadgeTransition } = require('./badge-transitions.cjs');
const { isColorVarExpression } = require('./color-contrast.cjs');
const key = value => String(value || '').replace(/[^a-z0-9_-]/gi, '_').slice(0, 60);
const text = (value, limit = 80) => String(value ?? '').trim().slice(0, limit);
const number = (value, fallback, min, max) => Number.isFinite(Number(value)) && value !== '' && value != null ? Math.max(min, Math.min(max, Number(value))) : fallback;
const color = (value, fallback) => {
    const clean = String(value || '').trim();
    if (/^#[a-f0-9]{6}(?:[a-f0-9]{2})?$/i.test(clean) || clean === 'transparent' || isColorVarExpression(clean)) return clean;
    return fallback;
};
const normalizeTextFormats = value => Object.fromEntries(Object.entries(value && typeof value === 'object' && !Array.isArray(value) ? value : {}).slice(0, 40)
    .filter(([name, format]) => /^[a-z0-9_-]{1,60}$/i.test(name) && ['full', 'short', 'field-label', 'short-field-label'].includes(format)));

const DISPLAY_KINDS = [
    'inventory', 'table', 'badge', 'counter', 'meter', 'ticker', 'bingo', 'checklist', 'carousel', 'countdown', 'speaker-badge',
    'lower-third', 'quote-card', 'status-bug',
    'leaderboard', 'score-bug', 'kpi-strip',
    'splits', 'timeline', 'comparison', 'clock'
];

function normalizeDisplay(input = {}, id = input.id) {
    if (input.kind && !DISPLAY_KINDS.includes(input.kind)) throw new Error('Unsupported display kind');
    const seen = new Set();
    const sections = (Array.isArray(input.sections) ? input.sections : []).slice(0, 20).map((section, index) => {
        const cells = new Set();
        return {
            id: `section_${index + 1}`,
            title: text(section.title),
            items: (Array.isArray(section.items) ? section.items : []).slice(0, 60).map((item, itemIndex) => {
                const itemId = key(item.itemId);
                const cell = input.layout?.mode === 'fixed' ? Math.round(number(item.cell, itemIndex, 0, 255)) : itemIndex;
                if (!itemId || seen.has(itemId)) throw new Error('Each item may appear once in a display');
                if (cells.has(cell)) throw new Error('Two items cannot occupy the same cell');
                seen.add(itemId);
                cells.add(cell);
                return { itemId, cell };
            })
        };
    });
    if (seen.size > 60) throw new Error('A display supports up to 60 items');
    const style = input.style || {};
    const textFormats = normalizeTextFormats(input.textFormats);
    return {
        id: key(id), name: text(input.name) || `${input.kind || 'inventory'} display`, kind: input.kind || 'inventory',
        themeId: key(input.themeId || ''),
        themeOverrides: normalizeThemeOverrides(input.themeOverrides),
        ...(input.kind === 'table' ? { table: normalizeDisplayTable(input.table) } : {}),
        ...(input.kind === 'badge' ? {
            badge: (() => {
                const b = JSON.parse(JSON.stringify(input.badge || {}));
                if (b.imageGroup && typeof b.imageGroup === 'object') {
                    if (b.imageGroup.transition) {
                        b.imageGroup.transition = normalizeBadgeTransition(b.imageGroup.transition);
                    }
                    if (b.imageGroup.memberSource) {
                        b.imageGroup.memberSource = normalizeMemberSource(b.imageGroup.memberSource);
                    }
                    if (b.imageGroup.memberFilters) {
                        b.imageGroup.memberFilters = normalizeMemberFilters(b.imageGroup.memberFilters);
                    }
                    delete b.imageGroup.scheduleRoles;
                }
                return b;
            })()
        } : {}),
        ...(input.kind === 'counter' ? { counter: normalizeDisplayCounter(input.counter) } : {}),
        ...(input.kind === 'meter' ? { meter: normalizeDisplayMeter(input.meter) } : {}),
        ...(input.kind === 'ticker' ? { ticker: normalizeDisplayTicker(input.ticker) } : {}),
        ...(input.kind === 'bingo' ? { bingo: normalizeDisplayBingo(input.bingo) } : {}),
        ...(input.kind === 'checklist' ? { checklist: normalizeDisplayChecklist(input.checklist) } : {}),
        ...(input.kind === 'carousel' ? { carousel: normalizeDisplayCarousel(input.carousel) } : {}),
        ...(input.kind === 'countdown' ? { countdown: normalizeDisplayCountdown(input.countdown) } : {}),
        ...(input.kind === 'speaker-badge' ? { speakerBadge: normalizeDisplaySpeakerBadge(input.speakerBadge) } : {}),
        ...(input.kind === 'lower-third' ? { lowerThird: normalizeLowerThird(input.lowerThird) } : {}),
        ...(input.kind === 'quote-card' ? { quoteCard: normalizeQuoteCard(input.quoteCard) } : {}),
        ...(input.kind === 'status-bug' ? { statusBug: normalizeStatusBug(input.statusBug) } : {}),
        ...(input.kind === 'leaderboard' ? { leaderboard: normalizeLeaderboard(input.leaderboard) } : {}),
        ...(input.kind === 'score-bug' ? { scoreBug: normalizeScoreBug(input.scoreBug) } : {}),
        ...(input.kind === 'kpi-strip' ? { kpiStrip: normalizeKpiStrip(input.kpiStrip) } : {}),
        ...(input.kind === 'splits' ? { splits: normalizeSplits(input.splits) } : {}),
        ...(input.kind === 'timeline' ? { timeline: normalizeTimeline(input.timeline) } : {}),
        ...(input.kind === 'comparison' ? { comparison: normalizeComparison(input.comparison) } : {}),
        ...(input.kind === 'clock' ? { clock: normalizeClock(input.clock) } : {}),
        ...(Object.keys(textFormats).length ? { textFormats } : {}),
        catalogId: key(input.catalogId), imageField: key(input.imageField) || 'image', labelField: key(input.labelField) || 'name',
        layout: {
            mode: input.layout?.mode === 'fixed' ? 'fixed' : 'flow',
            columns: Math.round(number(input.layout?.columns, 6, 1, 16)),
            cellWidth: number(input.layout?.cellWidth, 80, 24, 300),
            cellHeight: number(input.layout?.cellHeight, 92, 24, 360),
            gap: number(input.layout?.gap, 8, 0, 80),
            sectionGap: number(input.layout?.sectionGap, 16, 0, 100)
        },
        style: {
            ...preserveThemeBorder(style),
            ...normalizeLegacySurface(style),
            ...(Object.prototype.hasOwnProperty.call(style, 'showImages') ? { showImages: style.showImages !== false } : {}),
            background: color(style.background, '#10182700'), cellBackground: color(style.cellBackground, '#182338cc'),
            color: color(style.color, '#eef4ff'), borderColor: color(style.borderColor, '#ffffff22'),
            borderWidth: number(style.borderWidth, 1, 0, 12), radius: number(style.radius, 8, 0, 100),
            padding: number(style.padding, 12, 0, 100), fontSize: number(style.fontSize, 12, 8, 60),
            fontFamily: text(style.fontFamily, 120).replace(/[;<>]/g, '') || 'sans-serif',
            inactiveOpacity: number(style.inactiveOpacity, 0.3, 0, 1),
            showLabels: style.showLabels !== false, showLevels: style.showLevels === true,
            showOwner: style.showOwner === true, showSectionTitles: style.showSectionTitles !== false
        },
        sections: sections.length ? sections : [{ id: 'section_1', title: '', items: [] }]
    };
}

function normalizeDisplayBinding(input = {}) {
    if (input.badgeSource) {
        const source = input.badgeSource, linked = source.linkedSource || {};
        const followsLinks = ['linked', 'checklist'].includes(source.filterMode);
        input = { ...input, setId: followsLinks ? linked.setId : source.setId,
            selector: followsLinks ? linked.selector : 'active', path: [],
            tracker: source.filterMode === 'checklist' ? linked.fields?.[0] : '',
            fields: source.filterMode === 'linked' ? linked.fields : [],
            rows: source.onlySelected ? (source.filterMode === 'inGroup' ? 'group-slots' : 'slots') : source.filterMode === 'inGroup' ? 'group' : 'all',
            showMode: source.showMode };
    }
    return {
        displayId: key(input.displayId), setId: key(input.setId),
        selector: /^(active|slot:\d{1,2}|entry:[a-z0-9_-]{1,60})$/.test(input.selector || '') ? input.selector : 'active',
        path: (Array.isArray(input.path) ? input.path : []).slice(0, 4).map(key).filter(Boolean),
        tracker: key(input.tracker), showMode: input.showMode === 'active' ? 'active' : 'dim',
        rows: input.rows ? normalizeRowScope(input.rows, '', ['ordered']) : '',
        fields: [...new Set((input.listField ? [input.listField] : Array.isArray(input.fields) ? input.fields : []).slice(0, 10).map(key).filter(Boolean))],
        ...(input.variableName ? { variableName: String(input.variableName).replace(/[^a-z0-9_.-]/gi, '').slice(0, 80) } : {})
    };
}

module.exports = { DISPLAY_KINDS, normalizeDisplay, normalizeDisplayBinding, resolveDisplayOwner };
