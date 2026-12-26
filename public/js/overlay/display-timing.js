import {
    normalizeClock,
    normalizeComparison,
    normalizeSplits,
    normalizeTimeline
} from '../../../shared/display-timing.cjs';
import { filterSetEntriesByScope } from '../../../shared/display-source.cjs';
import { applyBroadcastSurface, resolveBroadcastColor } from './display-broadcast.js';
import { expandVariables } from './variables.js';

function fmtSplitMs(ms, showSign = false) {
    if (ms == null || !Number.isFinite(Number(ms))) return '—';
    const n = Math.round(Number(ms));
    const sign = n < 0 ? '-' : (showSign ? '+' : '');
    const abs = Math.abs(n);
    const totalSec = Math.floor(abs / 1000);
    const tenths = Math.floor((abs % 1000) / 100);
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    const base = hrs > 0
        ? `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
        : `${mins}:${String(secs).padStart(2, '0')}`;
    return `${sign}${base}.${tenths}`;
}

// ============================================================
// 7. SPLITS / SEGMENT TRACKER
// ============================================================
export function renderDisplaySplits(host, element, status, definition) {
    const cfg = normalizeSplits(definition.splits);
    const live = status?.broadcastState?.[definition.id] || {};
    const activeIdx = Math.max(0, Number(live.activeIndex) || 0);
    const times = Array.isArray(live.times) ? live.times : [];

    const root = document.createElement('div');
    root.className = 'sp-variable-display sp-bc-root';

    const card = document.createElement('div');
    card.className = 'sp-bc-card';
    Object.assign(card.style, { display: 'flex', flexDirection: 'column', gap: '6px' });
    const palette = applyBroadcastSurface(card, cfg.style, status);

    if (cfg.showHeader) {
        const head = document.createElement('div');
        Object.assign(head.style, {
            display: 'flex',
            alignItems: 'baseline',
            justifyContent: 'space-between',
            gap: '8px',
            paddingBottom: palette.hasBorder ? '8px' : '4px',
            borderBottom: palette.hasBorder ? `1px solid ${palette.borderColor}` : 'none'
        });
        const tEl = document.createElement('span');
        tEl.textContent = expandVariables(cfg.title, status);
        Object.assign(tEl.style, { fontSize: `${cfg.fontSize + 2}px`, fontWeight: 'inherit', letterSpacing: '0.05em', color: palette.accent });
        const sEl = document.createElement('span');
        sEl.textContent = expandVariables(cfg.subtitle, status);
        Object.assign(sEl.style, { fontSize: `${Math.max(11, cfg.fontSize - 2)}px`, color: palette.muted });
        head.append(tEl, sEl);
        card.append(head);
    }

    const total = cfg.segments.length;
    const startIdx = Math.max(0, Math.min(Math.max(0, total - cfg.maxVisible), activeIdx - Math.floor(cfg.maxVisible / 2)));
    const visible = cfg.segments.slice(startIdx, startIdx + cfg.maxVisible);

    visible.forEach((seg, offset) => {
        const i = startIdx + offset;
        const isCurrent = i === activeIdx;
        const splitTime = times[i];
        const hasTime = splitTime != null && Number.isFinite(Number(splitTime));
        const delta = hasTime && seg.pbMs > 0 ? Number(splitTime) - seg.pbMs : null;
        const isGold = hasTime && seg.bestMs > 0 && Number(splitTime) <= seg.bestMs;

        const row = document.createElement('div');
        Object.assign(row.style, {
            display: 'grid',
            gridTemplateColumns: cfg.showDelta ? 'minmax(0,1fr) auto auto' : 'minmax(0,1fr) auto',
            alignItems: 'center',
            gap: '10px',
            padding: '7px 10px',
            borderRadius: `${Math.max(4, cfg.style.radius - 4)}px`,
            background: isCurrent ? (palette.isTransparent ? 'transparent' : `${palette.accent}28`) : palette.surface,
            borderLeft: isCurrent && (!palette.isTransparent || palette.hasBorder) ? `3px solid ${palette.accent}` : '3px solid transparent',
            fontSize: `${cfg.fontSize}px`
        });

        const nm = document.createElement('span');
        nm.textContent = seg.name;
        Object.assign(nm.style, { fontWeight: 'inherit', color: isCurrent ? palette.color : (i < activeIdx ? palette.muted : palette.color) });
        row.append(nm);

        if (cfg.showDelta) {
            const dEl = document.createElement('span');
            if (delta != null) {
                dEl.textContent = fmtSplitMs(delta, true);
                dEl.style.color = isGold ? cfg.goldColor : (delta <= 0 ? cfg.aheadColor : cfg.behindColor);
            } else {
                dEl.textContent = '';
            }
            Object.assign(dEl.style, { fontWeight: 'inherit', fontVariantNumeric: 'tabular-nums', fontSize: `${Math.max(11, cfg.fontSize - 1)}px` });
            row.append(dEl);
        }

        const timeEl = document.createElement('span');
        timeEl.textContent = hasTime ? fmtSplitMs(splitTime) : (cfg.showPb && seg.pbMs > 0 ? fmtSplitMs(seg.pbMs) : '—');
        Object.assign(timeEl.style, {
            fontWeight: 'inherit',
            fontVariantNumeric: 'tabular-nums',
            color: hasTime ? palette.color : palette.muted
        });
        row.append(timeEl);
        card.append(row);
    });

    root.append(card);
    host.append(root);
    return true;
}

// ============================================================
// 8. RUN-OF-SHOW / SEGMENT TIMELINE (Provider-Agnostic Schedule Support)
// ============================================================
const timelineCleanups = new WeakMap();

function formatRelativeScheduleTime(diffMs, { prefix = false } = {}) {
    const ms = Number(diffMs);
    if (!Number.isFinite(ms) || ms <= 0) return 'SOON';
    const mins = Math.ceil(ms / 60000);
    if (mins <= 0) return 'SOON';
    let out = '';
    if (mins <= 90) {
        out = `${mins} min`;
    } else {
        const d = Math.floor(mins / 1440);
        const h = Math.floor((mins % 1440) / 60);
        const m = mins % 60;
        const parts = [];
        if (d > 0) parts.push(`${d} d`);
        if (h > 0) parts.push(`${h} h`);
        if (m > 0 || !parts.length) parts.push(`${m} m`);
        out = parts.join(' ');
    }
    return prefix ? `in ${out}` : out;
}

function getTimelineUrlOverrides() {
    if (typeof window === 'undefined' || !window.location?.search) return {};
    try {
        const p = new URLSearchParams(window.location.search);
        const out = {};
        if (p.has('layout')) out.layout = p.get('layout');
        if (p.has('showCurrent')) out.showCurrent = p.get('showCurrent') !== '0' && p.get('showCurrent') !== 'false';
        if (p.has('maxItems') || p.has('maxGames')) {
            const n = parseInt(p.get('maxItems') ?? p.get('maxGames'), 10);
            if (Number.isFinite(n) && n >= 1) out.maxItems = Math.min(20, n);
        }
        if (p.has('rotateSeconds') || p.has('rotateTime')) {
            const n = parseInt(p.get('rotateSeconds') ?? p.get('rotateTime'), 10);
            if (Number.isFinite(n) && n >= 3) out.rotateSeconds = Math.min(120, n);
        }
        return out;
    } catch {
        return {};
    }
}

function buildMetaLine(item) {
    const parts = [];
    if (item.system) {
        parts.push(item.systemTech && item.systemTech.toLowerCase() !== item.system.toLowerCase()
            ? `${item.system} (${item.systemTech})`
            : item.system);
    } else if (item.systemTech) {
        parts.push(item.systemTech);
    }
    if (item.year) parts.push(item.year);
    if (Array.isArray(item.players) && item.players.length) parts.push(item.players.join(', '));
    else if (item.subtitle) parts.push(item.subtitle);
    return parts.filter(Boolean).join(' · ');
}

function sampleScheduleData() {
    const base = Date.now();
    return {
        countdownActive: true,
        countdownReference: base,
        current: {
            id: 'sample_now',
            title: 'Super Mario World',
            subtitle: '96 Exit Race',
            system: 'SNES',
            systemTech: 'Analogue Pocket',
            year: '1990',
            players: ['Alex', 'Sam'],
            durationMin: 85,
            isUpNext: false
        },
        upcoming: [
            { id: 'sample_1', title: 'A Link to the Past', subtitle: 'Any% NMG', system: 'SNES', year: '1991', players: ['Jordan'], expectedStartMs: base + 45 * 60000, durationMin: 95 },
            { id: 'sample_2', title: 'Chrono Trigger', subtitle: 'Any% Glitchless', system: 'SNES', year: '1995', players: ['Riley'], expectedStartMs: base + 140 * 60000, durationMin: 180 },
            { id: 'sample_3', title: 'Super Metroid', subtitle: '100% Race', system: 'SNES', year: '1994', players: ['Alex', 'Jordan'], expectedStartMs: base + 320 * 60000, durationMin: 75 }
        ]
    };
}

export function renderDisplayTimeline(host, element, status, definition) {
    const prevCleanup = timelineCleanups.get(host);
    if (typeof prevCleanup === 'function') {
        prevCleanup();
        timelineCleanups.delete(host);
    }

    const rawCfg = normalizeTimeline(definition.timeline);
    const overrides = getTimelineUrlOverrides();
    const cfg = {
        ...rawCfg,
        ...(overrides.layout && ['horizontal', 'vertical', 'compact', 'stacked-schedule', 'rotating-strip'].includes(overrides.layout) ? { layout: overrides.layout } : {}),
        ...(overrides.showCurrent !== undefined ? { showCurrent: overrides.showCurrent } : {}),
        ...(overrides.maxItems !== undefined ? { maxItems: overrides.maxItems } : {}),
        ...(overrides.rotateSeconds !== undefined ? { rotateSeconds: overrides.rotateSeconds } : {})
    };

    const live = status?.broadcastState?.[definition.id] || {};
    const activeIdx = Math.max(0, Number(live.activeIndex) || 0);
    const completed = new Set(Array.isArray(live.completed) ? live.completed : []);

    let segs = cfg.segments.map(s => ({ ...s }));
    let scheduleCurrent = null;
    let scheduleUpcoming = [];
    let countdownActive = false;
    let countdownReference = Date.now();

    if (cfg.sourceMode === 'schedule') {
        const feed = status?.scheduleFeed && (status.scheduleFeed.current || (status.scheduleFeed.upcoming || []).length)
            ? status.scheduleFeed
            : sampleScheduleData();
        countdownActive = Boolean(feed.countdownActive);
        countdownReference = Number(feed.countdownReference) || Date.now();
        scheduleCurrent = feed.current ? {
            ...feed.current,
            durationMin: feed.current.durationMin || Math.round((Number(feed.current.durationMs) || 0) / 60000)
        } : null;
        scheduleUpcoming = (feed.upcoming || []).map(u => ({
            ...u,
            durationMin: u.durationMin || Math.round((Number(u.durationMs) || 0) / 60000)
        }));
        segs = [scheduleCurrent, ...scheduleUpcoming].filter(Boolean);
    } else if (cfg.sourceMode === 'set' && cfg.setId) {
        const set = (status.variableSets || []).find(s => s.id === cfg.setId);
        if (set?.roster?.length) {
            const binding = element?.display || {};
            segs = filterSetEntriesByScope(set, binding.rows || cfg.rowScope || 'all', binding, status.variableSets).map(e => ({
                id: e.id,
                title: cfg.titleField === 'label' ? (e.label || e.id) : String(e.values?.[cfg.titleField] ?? e.label ?? ''),
                subtitle: cfg.subtitleField ? String(e.values?.[cfg.subtitleField] ?? '') : '',
                durationMin: 0
            }));
        }
    }

    // Derive current + upcoming for schedule layouts even when using segments or Variable Sets
    if (cfg.sourceMode !== 'schedule') {
        const clampedActive = Math.min(activeIdx, Math.max(0, segs.length - 1));
        scheduleCurrent = segs[clampedActive] || null;
        let cumMin = Number(scheduleCurrent?.durationMin) || 0;
        const baseNow = Date.now();
        countdownActive = false;
        countdownReference = baseNow;
        scheduleUpcoming = segs.slice(clampedActive + 1).map(s => {
            const expectedStartMs = cumMin > 0 ? baseNow + cumMin * 60000 : null;
            cumMin += Number(s.durationMin) || 0;
            return { ...s, expectedStartMs };
        });
    }

    const root = document.createElement('div');
    root.className = 'sp-variable-display sp-bc-root';

    const card = document.createElement('div');
    card.className = 'sp-bc-card';
    Object.assign(card.style, { display: 'flex', flexDirection: 'column', gap: '10px' });
    const palette = applyBroadcastSurface(card, cfg.style, status);

    const relTimeNodes = [];
    const registerRelNode = (el, expectedStartMs, prefix = false) => {
        if (!el || !expectedStartMs) return;
        const update = () => {
            const ref = countdownActive ? Date.now() : countdownReference;
            el.textContent = formatRelativeScheduleTime(expectedStartMs - ref, { prefix });
        };
        update();
        relTimeNodes.push(update);
    };

    const startCleanupBag = [];
    const registerInterval = (fn, ms) => {
        const id = setInterval(() => {
            if (typeof document !== 'undefined' && document.hidden) return;
            fn();
        }, ms);
        startCleanupBag.push(() => clearInterval(id));
    };

    if (cfg.layout === 'stacked-schedule') {
        if (cfg.showHeader && cfg.title) {
            const head = document.createElement('div');
            Object.assign(head.style, {
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: `${Math.max(11, cfg.fontSize - 1)}px`,
                fontWeight: 'inherit',
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                color: palette.accent
            });
            const lbl = document.createElement('span');
            lbl.textContent = expandVariables(cfg.title, status);
            head.append(lbl);
            card.append(head);
        }

        if (cfg.showCurrent && scheduleCurrent) {
            const hero = document.createElement('div');
            Object.assign(hero.style, {
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
                padding: '10px 12px',
                borderRadius: `${Math.max(4, cfg.style.radius - 4)}px`,
                background: palette.isTransparent ? 'transparent' : `${palette.accent}22`,
                border: palette.hasBorder ? `1px solid ${palette.accent}` : 'none'
            });
            const topRow = document.createElement('div');
            Object.assign(topRow.style, { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' });
            const badge = document.createElement('span');
            badge.textContent = scheduleCurrent.isUpNext ? 'UP NEXT' : 'NOW';
            Object.assign(badge.style, {
                fontSize: '10px',
                fontWeight: 'inherit',
                letterSpacing: '0.08em',
                padding: '2px 7px',
                borderRadius: '4px',
                background: palette.accent,
                color: '#090d16'
            });
            topRow.append(badge);
            if (cfg.showDuration && scheduleCurrent.durationMin > 0) {
                const dur = document.createElement('span');
                dur.textContent = `${scheduleCurrent.durationMin}m`;
                Object.assign(dur.style, { fontSize: '11px', color: palette.muted, fontVariantNumeric: 'tabular-nums' });
                topRow.append(dur);
            }
            hero.append(topRow);
            const titleEl = document.createElement('div');
            titleEl.textContent = scheduleCurrent.title;
            Object.assign(titleEl.style, { fontSize: `${cfg.fontSize + 2}px`, fontWeight: 'inherit', wordBreak: 'break-word' });
            hero.append(titleEl);
            if (cfg.showMeta) {
                const metaText = buildMetaLine(scheduleCurrent);
                if (metaText) {
                    const metaEl = document.createElement('div');
                    metaEl.textContent = metaText;
                    Object.assign(metaEl.style, { fontSize: `${Math.max(10, cfg.fontSize - 2)}px`, color: palette.muted, wordBreak: 'break-word' });
                    hero.append(metaEl);
                }
            }
            card.append(hero);
        }

        const upcomingSlice = scheduleUpcoming.slice(0, cfg.maxItems);
        if (upcomingSlice.length) {
            const list = document.createElement('div');
            Object.assign(list.style, { display: 'flex', flexDirection: 'column', gap: '7px' });
            for (const item of upcomingSlice) {
                const row = document.createElement('div');
                Object.assign(row.style, {
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    padding: '8px 11px',
                    borderRadius: `${Math.max(4, cfg.style.radius - 4)}px`,
                    background: palette.surface,
                    border: palette.hasBorder ? `1px solid ${palette.borderColor}` : 'none'
                });
                const left = document.createElement('div');
                Object.assign(left.style, { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: '0', flex: '1' });
                const ttl = document.createElement('div');
                ttl.textContent = item.title;
                Object.assign(ttl.style, { fontSize: `${cfg.fontSize}px`, fontWeight: 'inherit', wordBreak: 'break-word' });
                left.append(ttl);
                if (cfg.showMeta) {
                    const metaText = buildMetaLine(item);
                    if (metaText) {
                        const sub = document.createElement('div');
                        sub.textContent = metaText;
                        Object.assign(sub.style, { fontSize: `${Math.max(10, cfg.fontSize - 3)}px`, color: palette.muted, wordBreak: 'break-word' });
                        left.append(sub);
                    }
                }
                row.append(left);
                if (cfg.showRelativeTime && item.expectedStartMs) {
                    const rel = document.createElement('span');
                    Object.assign(rel.style, {
                        fontSize: `${Math.max(10, cfg.fontSize - 2)}px`,
                        fontWeight: 'inherit',
                        color: palette.accent,
                        padding: '2px 7px',
                        borderRadius: '999px',
                        background: palette.isTransparent ? 'transparent' : `${palette.accent}1f`,
                        fontVariantNumeric: 'tabular-nums',
                        whiteSpace: 'nowrap',
                        flex: 'none'
                    });
                    registerRelNode(rel, item.expectedStartMs, false);
                    row.append(rel);
                } else if (cfg.showDuration && item.durationMin > 0) {
                    const dur = document.createElement('span');
                    dur.textContent = `${item.durationMin}m`;
                    Object.assign(dur.style, { fontSize: '11px', color: palette.muted, fontVariantNumeric: 'tabular-nums', flex: 'none' });
                    row.append(dur);
                }
                list.append(row);
            }
            card.append(list);
        }

        if (countdownActive && relTimeNodes.length) {
            registerInterval(() => relTimeNodes.forEach(fn => fn()), 15000);
        }
    } else if (cfg.layout === 'rotating-strip') {
        const pool = (scheduleUpcoming.length ? scheduleUpcoming : (scheduleCurrent ? [scheduleCurrent] : [])).slice(0, cfg.maxItems);
        const strip = document.createElement('div');
        Object.assign(strip.style, {
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            minWidth: '0'
        });

        const tag = document.createElement('span');
        tag.textContent = cfg.showHeader && cfg.title ? expandVariables(cfg.title, status) : 'UP NEXT';
        Object.assign(tag.style, {
            fontSize: `${Math.max(10, cfg.fontSize - 3)}px`,
            fontWeight: 'inherit',
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            padding: '3px 8px',
            borderRadius: '4px',
            background: palette.accent,
            color: '#090d16',
            whiteSpace: 'nowrap',
            flex: 'none'
        });

        const content = document.createElement('div');
        Object.assign(content.style, {
            display: 'flex',
            flexDirection: 'column',
            gap: '2px',
            flex: '1',
            minWidth: '0',
            transition: 'opacity 0.28s ease, transform 0.28s ease'
        });
        const titleEl = document.createElement('div');
        Object.assign(titleEl.style, { fontSize: `${cfg.fontSize}px`, fontWeight: 'inherit', wordBreak: 'break-word' });
        const metaEl = document.createElement('div');
        Object.assign(metaEl.style, { fontSize: `${Math.max(10, cfg.fontSize - 3)}px`, color: palette.muted, wordBreak: 'break-word' });
        content.append(titleEl, metaEl);

        const rightCol = document.createElement('div');
        Object.assign(rightCol.style, { display: 'flex', alignItems: 'center', gap: '8px', flex: 'none' });
        const relEl = document.createElement('span');
        Object.assign(relEl.style, {
            fontSize: `${Math.max(11, cfg.fontSize - 1)}px`,
            fontWeight: 'inherit',
            color: palette.accent,
            fontVariantNumeric: 'tabular-nums',
            whiteSpace: 'nowrap'
        });
        const pagerEl = document.createElement('span');
        Object.assign(pagerEl.style, {
            fontSize: '10px',
            color: palette.muted,
            fontVariantNumeric: 'tabular-nums',
            whiteSpace: 'nowrap'
        });
        rightCol.append(relEl, pagerEl);

        strip.append(tag, content, rightCol);
        card.append(strip);

        let rotIdx = 0;
        const paintTimeOnly = () => {
            const cur = pool[rotIdx];
            if (!cur) { relEl.textContent = ''; return; }
            if (cfg.showRelativeTime && cur.expectedStartMs) {
                const ref = countdownActive ? Date.now() : countdownReference;
                relEl.textContent = formatRelativeScheduleTime(cur.expectedStartMs - ref, { prefix: true });
            } else if (cfg.showDuration && cur.durationMin > 0) {
                relEl.textContent = `${cur.durationMin}m`;
            } else {
                relEl.textContent = '';
            }
        };

        const paintSlide = (animate = false) => {
            const cur = pool[rotIdx];
            if (!cur) {
                titleEl.textContent = 'Schedule Clear';
                metaEl.textContent = '';
                relEl.textContent = '';
                pagerEl.textContent = '';
                return;
            }
            const apply = () => {
                titleEl.textContent = cur.title;
                const mText = cfg.showMeta ? buildMetaLine(cur) : '';
                metaEl.textContent = mText;
                metaEl.style.display = mText ? 'block' : 'none';
                pagerEl.textContent = pool.length > 1 ? `${rotIdx + 1}/${pool.length}` : '';
                paintTimeOnly();
                content.style.opacity = '1';
                content.style.transform = 'translateY(0)';
            };
            if (!animate) {
                apply();
                return;
            }
            content.style.opacity = '0';
            content.style.transform = 'translateY(4px)';
            const swapTimer = setTimeout(apply, 180);
            startCleanupBag.push(() => clearTimeout(swapTimer));
        };

        paintSlide(false);
        if (pool.length > 1) {
            registerInterval(() => {
                rotIdx = (rotIdx + 1) % pool.length;
                paintSlide(true);
            }, cfg.rotateSeconds * 1000);
        }
        if (countdownActive && pool.length > 0) {
            // Tick relative minutes in-place without resetting slide transitions
            registerInterval(paintTimeOnly, 15000);
        }
    } else {
        if (cfg.showHeader && cfg.title) {
            const head = document.createElement('div');
            Object.assign(head.style, {
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: `${Math.max(11, cfg.fontSize - 1)}px`,
                fontWeight: 'inherit',
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                color: palette.accent
            });
            const pct = segs.length ? Math.round((completed.size / segs.length) * 100) : 0;
            head.innerHTML = `<span></span><span style="color:${palette.muted};font-variant-numeric:tabular-nums;">${Math.min(activeIdx + 1, segs.length)} / ${segs.length}${cfg.showProgress ? ` · ${pct}%` : ''}</span>`;
            head.firstChild.textContent = expandVariables(cfg.title, status);
            card.append(head);
        }

        const list = document.createElement('div');
        const isHoriz = cfg.layout === 'horizontal';
        Object.assign(list.style, {
            display: 'grid',
            gridTemplateColumns: isHoriz ? `repeat(${Math.max(1, segs.length)}, minmax(0, 1fr))` : '1fr',
            gap: '8px'
        });

        segs.forEach((seg, idx) => {
            const isActive = idx === activeIdx;
            const isDone = completed.has(idx) && !isActive;
            const item = document.createElement('div');
            Object.assign(item.style, {
                display: 'flex',
                flexDirection: isHoriz ? 'column' : 'row',
                alignItems: isHoriz ? 'flex-start' : 'center',
                gap: '6px',
                padding: cfg.layout === 'compact' ? '6px 10px' : '9px 12px',
                borderRadius: `${Math.max(4, cfg.style.radius - 4)}px`,
                background: isActive ? (palette.isTransparent ? 'transparent' : `${palette.accent}26`) : palette.surface,
                border: palette.hasBorder ? `1px solid ${isActive ? palette.accent : palette.borderColor}` : 'none',
                opacity: isDone ? '0.52' : '1'
            });

            if (cfg.showNumbers) {
                const num = document.createElement('span');
                num.textContent = isDone ? 'DONE' : (isActive ? 'NOW' : String(idx + 1).padStart(2, '0'));
                Object.assign(num.style, {
                    fontSize: '10px',
                    fontWeight: 'inherit',
                    letterSpacing: '0.07em',
                    padding: '2px 6px',
                    borderRadius: '4px',
                    background: isActive ? palette.accent : (isDone ? `${palette.accentSecondary}33` : `${palette.muted}22`),
                    color: isActive ? '#090d16' : (isDone ? palette.accentSecondary : palette.muted),
                    flex: 'none'
                });
                item.append(num);
            }

            const meta = document.createElement('div');
            Object.assign(meta.style, { display: 'flex', flexDirection: 'column', gap: '2px', flex: '1', minWidth: '0' });
            const ttl = document.createElement('span');
            ttl.textContent = seg.title;
            Object.assign(ttl.style, { fontSize: `${cfg.fontSize}px`, fontWeight: 'inherit', textDecoration: isDone ? 'line-through' : 'none', wordBreak: 'break-word' });
            meta.append(ttl);
            if (seg.subtitle && cfg.layout !== 'compact') {
                const sub = document.createElement('span');
                sub.textContent = seg.subtitle;
                Object.assign(sub.style, { fontSize: `${Math.max(10, cfg.fontSize - 3)}px`, color: palette.muted });
                meta.append(sub);
            }
            item.append(meta);

            if (cfg.showDuration && seg.durationMin > 0) {
                const dur = document.createElement('span');
                dur.textContent = `${seg.durationMin}m`;
                Object.assign(dur.style, { fontSize: '11px', fontWeight: 'inherit', color: palette.muted, fontVariantNumeric: 'tabular-nums', flex: 'none' });
                item.append(dur);
            }
            list.append(item);
        });

        card.append(list);
    }

    if (startCleanupBag.length) {
        timelineCleanups.set(host, () => startCleanupBag.forEach(fn => { try { fn(); } catch { /* ignore */ } }));
    }

    root.append(card);
    host.append(root);
    return true;
}

// ============================================================
// 9. HEAD-TO-HEAD COMPARISON / STAT SHEET
// ============================================================
export function renderDisplayComparison(host, element, status, definition) {
    const cfg = normalizeComparison(definition.comparison);
    const live = status?.broadcastState?.[definition.id] || {};
    const set = (status.variableSets || []).find(s => s.id === cfg.setId);
    const roster = (set?.roster || []).filter(e => e.enabled !== false);

    const leftId = live.leftEntryId || cfg.leftEntryId || roster[0]?.id || '';
    const rightId = live.rightEntryId || cfg.rightEntryId || roster[1]?.id || roster[0]?.id || '';
    const leftEntry = roster.find(e => e.id === leftId) || null;
    const rightEntry = roster.find(e => e.id === rightId) || null;

    let stats = [];
    if (set && leftEntry && rightEntry) {
        const chosen = cfg.statFields.length
            ? (set.fields || []).filter(f => cfg.statFields.includes(f.key))
            : (set.fields || []).filter(f => f.type === 'number' || f.type === 'counter').slice(0, 6);
        stats = chosen.map(f => ({
            label: f.label || f.key,
            a: Number(leftEntry.values?.[f.key]) || 0,
            b: Number(rightEntry.values?.[f.key]) || 0
        }));
    }
    if (!stats.length) {
        stats = [
            { label: 'Attack', a: 88, b: 74 },
            { label: 'Defense', a: 62, b: 91 },
            { label: 'Speed', a: 95, b: 80 }
        ];
    }

    const swapped = Boolean(live.swapped);
    if (swapped) stats = stats.map(s => ({ label: s.label, a: s.b, b: s.a }));

    const rawLeftName = leftEntry?.label || 'Contender A';
    const rawRightName = rightEntry?.label || 'Contender B';
    const rawLeftAvatar = cfg.avatarField && leftEntry ? String(leftEntry.values?.[cfg.avatarField] || '') : '';
    const rawRightAvatar = cfg.avatarField && rightEntry ? String(rightEntry.values?.[cfg.avatarField] || '') : '';
    const leftName = swapped ? rawRightName : rawLeftName;
    const rightName = swapped ? rawLeftName : rawRightName;
    const leftAvatar = swapped ? rawRightAvatar : rawLeftAvatar;
    const rightAvatar = swapped ? rawLeftAvatar : rawRightAvatar;

    const root = document.createElement('div');
    root.className = 'sp-variable-display sp-bc-root';

    const card = document.createElement('div');
    card.className = 'sp-bc-card';
    Object.assign(card.style, { display: 'flex', flexDirection: 'column', gap: '12px' });
    const palette = applyBroadcastSurface(card, cfg.style, status);
    const leftCol = resolveBroadcastColor(cfg.leftColor, palette.accent, status);
    const rightCol = resolveBroadcastColor(cfg.rightColor, palette.accentSecondary, status);

    if (cfg.showHeader && cfg.title) {
        const ttl = document.createElement('div');
        ttl.textContent = expandVariables(cfg.title, status);
        Object.assign(ttl.style, { textAlign: 'center', fontSize: '12px', fontWeight: 'inherit', letterSpacing: '0.1em', textTransform: 'uppercase', color: palette.muted });
        card.append(ttl);
    }

    const header = document.createElement('div');
    const isVersus = cfg.layout === 'versus';
    const isCompact = cfg.layout === 'compact';
    Object.assign(header.style, { display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto minmax(0,1fr)', alignItems: 'center', gap: isCompact ? '6px' : '10px' });
    const makeHead = (name, avatar, color, alignRight) => {
        const h = document.createElement('div');
        Object.assign(h.style, {
            display: 'flex',
            alignItems: 'center',
            flexDirection: isVersus ? 'column' : (alignRight ? 'row-reverse' : 'row'),
            gap: isVersus ? '6px' : '10px',
            minWidth: '0',
            padding: isVersus ? '10px 8px' : '0',
            borderRadius: isVersus ? `${Math.max(6, cfg.style.radius - 4)}px` : '0',
            background: isVersus && !palette.isTransparent ? palette.surface : 'transparent',
            borderTop: isVersus && (!palette.isTransparent || palette.hasBorder) ? `3px solid ${color}` : 'none'
        });
        if (cfg.showAvatars && avatar) {
            const img = document.createElement('img');
            img.src = avatar;
            img.alt = '';
            img.referrerPolicy = 'no-referrer';
            const avSize = isVersus ? '52px' : (isCompact ? '26px' : '38px');
            Object.assign(img.style, { width: avSize, height: avSize, borderRadius: '999px', objectFit: 'cover', border: `2px solid ${color}`, flex: 'none' });
            h.append(img);
        }
        const n = document.createElement('span');
        n.textContent = name;
        Object.assign(n.style, { fontSize: `${cfg.fontSize + (isCompact ? 1 : 3)}px`, fontWeight: 'inherit', color, wordBreak: 'break-word', textAlign: isVersus ? 'center' : (alignRight ? 'right' : 'left') });
        h.append(n);
        return h;
    };
    const vsBadge = document.createElement('span');
    vsBadge.textContent = 'VS';
    Object.assign(vsBadge.style, { fontSize: '12px', fontWeight: 'inherit', padding: '4px 8px', borderRadius: '999px', background: palette.surface, color: palette.muted });
    header.append(makeHead(leftName, leftAvatar, leftCol, false), vsBadge, makeHead(rightName, rightAvatar, rightCol, true));
    card.append(header);

    stats.forEach(st => {
        const maxVal = Math.max(1, Math.abs(st.a), Math.abs(st.b));
        const pctA = Math.round((Math.abs(st.a) / maxVal) * 100);
        const pctB = Math.round((Math.abs(st.b) / maxVal) * 100);
        const row = document.createElement('div');
        Object.assign(row.style, { display: 'flex', flexDirection: 'column', gap: '4px' });

        const top = document.createElement('div');
        Object.assign(top.style, { display: 'grid', gridTemplateColumns: 'auto minmax(0,1fr) auto', alignItems: 'center', gap: '8px', fontSize: `${cfg.fontSize}px` });
        const va = document.createElement('span');
        va.textContent = String(st.a);
        Object.assign(va.style, { fontWeight: 'inherit', color: st.a > st.b ? leftCol : palette.color, fontVariantNumeric: 'tabular-nums' });
        const lbl = document.createElement('span');
        lbl.textContent = st.label;
        Object.assign(lbl.style, { textAlign: 'center', fontSize: `${Math.max(11, cfg.fontSize - 2)}px`, fontWeight: 'inherit', textTransform: 'uppercase', letterSpacing: '0.06em', color: palette.muted });
        const vb = document.createElement('span');
        vb.textContent = String(st.b);
        Object.assign(vb.style, { fontWeight: 'inherit', color: st.b > st.a ? rightCol : palette.color, fontVariantNumeric: 'tabular-nums' });
        top.append(va, lbl, vb);

        const bars = document.createElement('div');
        Object.assign(bars.style, { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px', height: '8px' });
        const trackA = document.createElement('div');
        Object.assign(trackA.style, { background: palette.surface, borderRadius: '999px 0 0 999px', overflow: 'hidden', display: 'flex', justifyContent: 'flex-end' });
        const fillA = document.createElement('div');
        Object.assign(fillA.style, { width: `${pctA}%`, height: '100%', background: leftCol, transition: 'width 360ms ease' });
        trackA.append(fillA);

        const trackB = document.createElement('div');
        Object.assign(trackB.style, { background: palette.surface, borderRadius: '0 999px 999px 0', overflow: 'hidden' });
        const fillB = document.createElement('div');
        Object.assign(fillB.style, { width: `${pctB}%`, height: '100%', background: rightCol, transition: 'width 360ms ease' });
        trackB.append(fillB);

        bars.append(trackA, trackB);
        row.append(top, bars);
        card.append(row);
    });

    root.append(card);
    host.append(root);
    return true;
}

// ============================================================
// 10. CLOCK & DATE (DIGITAL + ANALOG)
// ============================================================
const ROMAN_HOURS = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];

function ensureClockCss() {
    if (document.getElementById('sp-clock-display-css')) return;
    const style = document.createElement('style');
    style.id = 'sp-clock-display-css';
    style.textContent = `
@keyframes sp-clk-blink { 0%, 49% { opacity: 1; } 50%, 100% { opacity: 0.15; } }
@keyframes sp-clk-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.25; } }
.sp-clk-colon-blink { animation: sp-clk-blink 1s step-end infinite; }
.sp-clk-colon-pulse { animation: sp-clk-pulse 1s ease-in-out infinite; }
`;
    document.head.appendChild(style);
}

function getTzParts(now, timeZone, locale) {
    const opts = {
        year: 'numeric', month: '2-digit', day: '2-digit',
        weekday: 'long', hour: '2-digit', minute: '2-digit', second: '2-digit',
        hourCycle: 'h23'
    };
    if (timeZone && timeZone !== 'local') opts.timeZone = timeZone;
    let dtf;
    try {
        dtf = new Intl.DateTimeFormat(locale || 'en-US', opts);
    } catch {
        delete opts.timeZone;
        dtf = new Intl.DateTimeFormat('en-US', opts);
    }
    const map = {};
    for (const p of dtf.formatToParts(now)) map[p.type] = p.value;
    return {
        year: Number(map.year) || now.getFullYear(),
        month: Number(map.month) || (now.getMonth() + 1),
        day: Number(map.day) || now.getDate(),
        hour24: Number(map.hour) % 24,
        minute: Number(map.minute) || 0,
        second: Number(map.second) || 0,
        ms: now.getMilliseconds(),
        tz: opts.timeZone
    };
}

function formatClockDate(now, cfg, tz) {
    if (cfg.dateFormat === 'none') return '';
    const loc = cfg.locale || 'en-US';
    const base = tz ? { timeZone: tz } : {};
    try {
        if (cfg.dateFormat === 'iso') return now.toLocaleDateString('en-CA', { ...base, year: 'numeric', month: '2-digit', day: '2-digit' });
        if (cfg.dateFormat === 'short') return now.toLocaleDateString(loc, { ...base, dateStyle: 'short' });
        if (cfg.dateFormat === 'medium') return now.toLocaleDateString(loc, { ...base, dateStyle: 'medium' });
        if (cfg.dateFormat === 'long') return now.toLocaleDateString(loc, { ...base, dateStyle: 'long' });
        if (cfg.dateFormat === 'full') return now.toLocaleDateString(loc, { ...base, dateStyle: 'full' });
        if (cfg.dateFormat === 'weekday-short') return now.toLocaleDateString(loc, { ...base, weekday: 'short', month: 'short', day: 'numeric' });
        if (cfg.dateFormat === 'custom') {
            const p = getTzParts(now, tz || 'local', loc);
            const monthLong = now.toLocaleDateString(loc, { ...base, month: 'long' });
            const monthShort = now.toLocaleDateString(loc, { ...base, month: 'short' });
            const wdLong = now.toLocaleDateString(loc, { ...base, weekday: 'long' });
            const wdShort = now.toLocaleDateString(loc, { ...base, weekday: 'short' });
            return String(cfg.customDateFormat || 'YYYY-MM-DD')
                .replace(/YYYY/g, String(p.year))
                .replace(/YY/g, String(p.year).slice(-2))
                .replace(/MMMM/g, monthLong)
                .replace(/MMM/g, monthShort)
                .replace(/MM/g, String(p.month).padStart(2, '0'))
                .replace(/DD/g, String(p.day).padStart(2, '0'))
                .replace(/dddd/g, wdLong)
                .replace(/ddd/g, wdShort);
        }
    } catch { /* fallback below */ }
    return now.toLocaleDateString(loc);
}

function formatClockTz(now, cfg, tz) {
    if (cfg.tzDisplay === 'none') return '';
    if (cfg.tzDisplay === 'custom') return cfg.customTzLabel || '';
    const loc = cfg.locale || 'en-US';
    const optName = cfg.tzDisplay === 'long' ? 'long' : cfg.tzDisplay === 'offset' ? 'shortOffset' : 'short';
    try {
        const parts = new Intl.DateTimeFormat(loc, { ...(tz ? { timeZone: tz } : {}), timeZoneName: optName }).formatToParts(now);
        return parts.find(p => p.type === 'timeZoneName')?.value || '';
    } catch {
        return '';
    }
}

function buildAnalogSvg(cfg, palette) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 120 120');
    svg.setAttribute('width', String(cfg.dialSize));
    svg.setAttribute('height', String(cfg.dialSize));
    svg.style.flex = 'none';
    svg.style.display = 'block';

    const face = document.createElementNS(NS, 'circle');
    face.setAttribute('cx', '60');
    face.setAttribute('cy', '60');
    face.setAttribute('r', '56');
    face.setAttribute('fill', palette.isTransparent ? 'none' : palette.surface);
    face.setAttribute('stroke', palette.hasBorder ? palette.borderColor : palette.muted);
    face.setAttribute('stroke-width', '2');
    svg.append(face);

    if (cfg.dialStyle === 'ticks') {
        for (let i = 0; i < 60; i++) {
            const major = i % 5 === 0;
            const ang = (i * 6 - 90) * Math.PI / 180;
            const r1 = major ? 44 : 49;
            const r2 = 53;
            const line = document.createElementNS(NS, 'line');
            line.setAttribute('x1', (60 + r1 * Math.cos(ang)).toFixed(2));
            line.setAttribute('y1', (60 + r1 * Math.sin(ang)).toFixed(2));
            line.setAttribute('x2', (60 + r2 * Math.cos(ang)).toFixed(2));
            line.setAttribute('y2', (60 + r2 * Math.sin(ang)).toFixed(2));
            line.setAttribute('stroke', major ? palette.color : palette.muted);
            line.setAttribute('stroke-width', major ? '2.2' : '1');
            line.setAttribute('stroke-linecap', 'round');
            svg.append(line);
        }
    } else if (cfg.dialStyle === 'numbers' || cfg.dialStyle === 'roman') {
        for (let i = 0; i < 12; i++) {
            const ang = (i * 30 - 90) * Math.PI / 180;
            const t = document.createElementNS(NS, 'text');
            t.setAttribute('x', (60 + 44 * Math.cos(ang)).toFixed(2));
            t.setAttribute('y', (60 + 44 * Math.sin(ang) + 3.5).toFixed(2));
            t.setAttribute('text-anchor', 'middle');
            t.setAttribute('fill', palette.color);
            t.setAttribute('font-size', cfg.dialStyle === 'roman' ? '9' : '10.5');
            t.setAttribute('font-weight', String(cfg.style.fontWeight || '400'));
            t.textContent = cfg.dialStyle === 'roman' ? ROMAN_HOURS[i] : String(i === 0 ? 12 : i);
            svg.append(t);
        }
    } else if (cfg.dialStyle === 'minimal') {
        for (let i = 0; i < 4; i++) {
            const ang = (i * 90 - 90) * Math.PI / 180;
            const dot = document.createElementNS(NS, 'circle');
            dot.setAttribute('cx', (60 + 46 * Math.cos(ang)).toFixed(2));
            dot.setAttribute('cy', (60 + 46 * Math.sin(ang)).toFixed(2));
            dot.setAttribute('r', '2.5');
            dot.setAttribute('fill', palette.accent);
            svg.append(dot);
        }
    }

    const mkHand = (y2, w, color) => {
        const l = document.createElementNS(NS, 'line');
        l.setAttribute('x1', '60');
        l.setAttribute('y1', '60');
        l.setAttribute('x2', '60');
        l.setAttribute('y2', String(y2));
        l.setAttribute('stroke', color);
        l.setAttribute('stroke-width', String(w));
        l.setAttribute('stroke-linecap', 'round');
        return l;
    };
    const hHand = mkHand(28, 3.6, palette.color);
    const mHand = mkHand(17, 2.5, palette.color);
    const sHand = cfg.showSeconds ? mkHand(14, 1.4, palette.accent) : null;
    const pin = document.createElementNS(NS, 'circle');
    pin.setAttribute('cx', '60');
    pin.setAttribute('cy', '60');
    pin.setAttribute('r', '3.2');
    pin.setAttribute('fill', palette.accent);
    svg.append(hHand, mHand);
    if (sHand) svg.append(sHand);
    svg.append(pin);
    return { svg, hHand, mHand, sHand };
}

export function renderDisplayClock(host, element, status, definition) {
    ensureClockCss();
    const baseCfg = normalizeClock(definition.clock);
    const live = status?.broadcastState?.[definition.id] || {};
    const params = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
    const cfg = {
        ...baseCfg,
        mode: params.get('mode') || live.mode || baseCfg.mode,
        timeZone: params.get('tz') || live.timeZone || baseCfg.timeZone,
        hour12: params.has('hour12') ? params.get('hour12') !== '0' : (live.hour12 !== undefined ? live.hour12 : baseCfg.hour12),
        showSeconds: params.has('seconds') ? params.get('seconds') !== '0' : (live.showSeconds !== undefined ? live.showSeconds : baseCfg.showSeconds),
        dateFormat: params.get('date') || baseCfg.dateFormat
    };
    const visible = live.visible !== false;

    const root = document.createElement('div');
    root.className = 'sp-variable-display sp-bc-root';

    const card = document.createElement('div');
    card.className = `sp-bc-card${visible ? '' : ' is-hidden'}`;
    const isStacked = cfg.layout === 'stacked' || (cfg.mode === 'analog' && cfg.layout !== 'inline');
    const isSplit = cfg.layout === 'split';
    Object.assign(card.style, {
        width: cfg.layout === 'minimal' || cfg.layout === 'inline' ? 'auto' : '100%',
        display: 'inline-flex',
        flexDirection: isStacked ? 'column' : 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: cfg.layout === 'minimal' ? '8px' : '14px',
        fontVariantNumeric: 'tabular-nums'
    });
    const palette = applyBroadcastSurface(card, cfg.style, status);

    let analog = null;
    if (cfg.mode === 'analog' || cfg.mode === 'analog-digital') {
        analog = buildAnalogSvg(cfg, palette);
        card.append(analog.svg);
    }

    const textWrap = document.createElement('div');
    const isRowText = cfg.layout === 'inline' || isSplit || cfg.layout === 'minimal';
    Object.assign(textWrap.style, {
        display: 'flex',
        flexDirection: isRowText ? 'row' : 'column',
        alignItems: isSplit ? 'center' : (isRowText ? 'baseline' : 'center'),
        gap: isSplit ? '14px' : (cfg.layout === 'minimal' ? '8px' : (isRowText ? '12px' : '6px')),
        flexWrap: 'wrap',
        justifyContent: 'center'
    });

    const labelEl = cfg.label ? document.createElement('div') : null;
    if (labelEl) {
        labelEl.textContent = expandVariables(cfg.label, status);
        Object.assign(labelEl.style, { fontSize: `${Math.max(10, cfg.dateSize - 2)}px`, fontWeight: 'inherit', letterSpacing: '0.09em', textTransform: 'uppercase', color: palette.accent });
    }

    const dateEl = cfg.dateFormat !== 'none' ? document.createElement('div') : null;
    if (dateEl) {
        Object.assign(dateEl.style, {
            fontSize: `${cfg.dateSize}px`,
            fontWeight: 'inherit',
            color: (cfg.layout === 'inline' || isSplit) ? palette.color : palette.muted,
            whiteSpace: 'nowrap',
            paddingRight: isSplit && palette.hasBorder ? '14px' : '0',
            borderRight: isSplit && palette.hasBorder ? `1px solid ${palette.borderColor}` : 'none',
            paddingTop: (!isRowText && palette.hasBorder) ? '6px' : '0',
            borderTop: (!isRowText && palette.hasBorder && cfg.mode !== 'analog') ? `1px solid ${palette.borderColor}` : 'none'
        });
    }

    const timeEl = cfg.mode !== 'analog' ? document.createElement('div') : null;
    if (timeEl) {
        Object.assign(timeEl.style, {
            display: 'inline-flex',
            alignItems: 'baseline',
            gap: '0',
            fontSize: `${cfg.timeSize}px`,
            fontWeight: String(cfg.style.fontWeight || '400'),
            lineHeight: '1.08',
            whiteSpace: 'nowrap'
        });
    }

    if (labelEl) textWrap.append(labelEl);
    if (cfg.layout === 'inline' || isSplit) {
        if (dateEl) textWrap.append(dateEl);
        if (timeEl) textWrap.append(timeEl);
    } else {
        if (timeEl) textWrap.append(timeEl);
        if (dateEl) textWrap.append(dateEl);
    }
    if (textWrap.hasChildNodes()) card.append(textWrap);
    root.append(card);
    host.append(root);

    const colonCls = cfg.colonStyle === 'blink' ? 'sp-clk-colon-blink' : cfg.colonStyle === 'pulse' ? 'sp-clk-colon-pulse' : '';
    const renderTick = () => {
        if (!root.isConnected || document.hidden) return;
        const now = new Date();
        const p = getTzParts(now, cfg.timeZone, cfg.locale);
        if (analog) {
            const sec = cfg.secondMotion === 'sweep' ? (p.second + p.ms / 1000) : p.second;
            const min = p.minute + sec / 60;
            const hr = (p.hour24 % 12) + min / 60;
            analog.hHand.setAttribute('transform', `rotate(${(hr * 30).toFixed(2)} 60 60)`);
            analog.mHand.setAttribute('transform', `rotate(${(min * 6).toFixed(2)} 60 60)`);
            if (analog.sHand) analog.sHand.setAttribute('transform', `rotate(${(sec * 6).toFixed(2)} 60 60)`);
        }
        if (dateEl) {
            const dStr = formatClockDate(now, cfg, p.tz);
            const tzStr = cfg.mode === 'analog' ? formatClockTz(now, cfg, p.tz) : '';
            dateEl.textContent = [dStr, tzStr].filter(Boolean).join(' ');
        }
        if (timeEl) {
            const rawHr = cfg.hour12 ? ((p.hour24 % 12) || 12) : p.hour24;
            const hrStr = cfg.padHours || !cfg.hour12 ? String(rawHr).padStart(2, '0') : String(rawHr);
            const minStr = String(p.minute).padStart(2, '0');
            const secStr = String(p.second).padStart(2, '0');
            const ampm = cfg.hour12 && cfg.showAmPm ? (p.hour24 >= 12 ? 'PM' : 'AM') : '';
            const tzStr = formatClockTz(now, cfg, p.tz);
            const colon = colonCls ? `<span class="${colonCls}" style="display:inline-block;">:</span>` : ':';
            const ampmEm = ((Number(cfg.ampmScale) || 55) / 100).toFixed(2);
            const tzEm = ((Number(cfg.tzScale) || 48) / 100).toFixed(2);
            timeEl.innerHTML = `${hrStr}${colon}${minStr}${cfg.showSeconds ? `${colon}${secStr}` : ''}${ampm ? `<span style="font-size:${ampmEm}em;margin-left:.22em;opacity:.9;">${ampm}</span>` : ''}${tzStr ? `<span style="font-size:${tzEm}em;margin-left:.32em;color:${palette.muted};">${tzStr}</span>` : ''}`;
        }
    };

    renderTick();
    if (analog && cfg.showSeconds && cfg.secondMotion === 'sweep') {
        let rafId = 0;
        const loop = () => {
            rafId = 0;
            if (document.hidden || !root.isConnected) return;
            renderTick();
            rafId = requestAnimationFrame(loop);
        };
        const onVisibility = () => {
            if (document.hidden) {
                if (rafId) cancelAnimationFrame(rafId);
                rafId = 0;
            } else if (!rafId && root.isConnected) {
                renderTick();
                rafId = requestAnimationFrame(loop);
            }
        };
        document.addEventListener('visibilitychange', onVisibility);
        if (!document.hidden) rafId = requestAnimationFrame(loop);
        root._cleanup = () => {
            if (rafId) cancelAnimationFrame(rafId);
            document.removeEventListener('visibilitychange', onVisibility);
        };
    } else {
        const iv = setInterval(renderTick, 1000);
        root._cleanup = () => clearInterval(iv);
    }
    return true;
}
