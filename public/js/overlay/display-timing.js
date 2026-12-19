import {
    normalizeComparison,
    normalizeSplits,
    normalizeTimeline
} from '../../../shared/display-timing.cjs';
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
        Object.assign(tEl.style, { fontSize: `${cfg.fontSize + 2}px`, fontWeight: '800', letterSpacing: '0.05em', color: palette.accent });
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
        Object.assign(nm.style, { fontWeight: isCurrent ? '800' : '600', color: isCurrent ? palette.color : (i < activeIdx ? palette.muted : palette.color) });
        row.append(nm);

        if (cfg.showDelta) {
            const dEl = document.createElement('span');
            if (delta != null) {
                dEl.textContent = fmtSplitMs(delta, true);
                dEl.style.color = isGold ? cfg.goldColor : (delta <= 0 ? cfg.aheadColor : cfg.behindColor);
            } else {
                dEl.textContent = '';
            }
            Object.assign(dEl.style, { fontWeight: '700', fontVariantNumeric: 'tabular-nums', fontSize: `${Math.max(11, cfg.fontSize - 1)}px` });
            row.append(dEl);
        }

        const timeEl = document.createElement('span');
        timeEl.textContent = hasTime ? fmtSplitMs(splitTime) : (cfg.showPb && seg.pbMs > 0 ? fmtSplitMs(seg.pbMs) : '—');
        Object.assign(timeEl.style, {
            fontWeight: hasTime ? '700' : '500',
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
// 8. RUN-OF-SHOW / SEGMENT TIMELINE
// ============================================================
export function renderDisplayTimeline(host, element, status, definition) {
    const cfg = normalizeTimeline(definition.timeline);
    const live = status?.broadcastState?.[definition.id] || {};
    const activeIdx = Math.max(0, Number(live.activeIndex) || 0);
    const completed = new Set(Array.isArray(live.completed) ? live.completed : []);

    let segs = cfg.segments;
    if (cfg.sourceMode === 'set' && cfg.setId) {
        const set = (status.variableSets || []).find(s => s.id === cfg.setId);
        if (set?.roster?.length) {
            segs = set.roster.filter(e => e.enabled !== false).map(e => ({
                id: e.id,
                title: cfg.titleField === 'label' ? (e.label || e.id) : String(e.values?.[cfg.titleField] ?? e.label ?? ''),
                subtitle: cfg.subtitleField ? String(e.values?.[cfg.subtitleField] ?? '') : '',
                durationMin: 0
            }));
        }
    }

    const root = document.createElement('div');
    root.className = 'sp-variable-display sp-bc-root';

    const card = document.createElement('div');
    card.className = 'sp-bc-card';
    Object.assign(card.style, { display: 'flex', flexDirection: 'column', gap: '10px' });
    const palette = applyBroadcastSurface(card, cfg.style, status);

    if (cfg.showHeader && cfg.title) {
        const head = document.createElement('div');
        Object.assign(head.style, {
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: `${Math.max(11, cfg.fontSize - 1)}px`,
            fontWeight: '800',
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
                fontWeight: '800',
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
        Object.assign(ttl.style, { fontSize: `${cfg.fontSize}px`, fontWeight: isActive ? '800' : '600', textDecoration: isDone ? 'line-through' : 'none', wordBreak: 'break-word' });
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
            Object.assign(dur.style, { fontSize: '11px', fontWeight: '700', color: palette.muted, fontVariantNumeric: 'tabular-nums', flex: 'none' });
            item.append(dur);
        }
        list.append(item);
    });

    card.append(list);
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

    const leftName = leftEntry?.label || 'Contender A';
    const rightName = rightEntry?.label || 'Contender B';
    const leftAvatar = cfg.avatarField && leftEntry ? String(leftEntry.values?.[cfg.avatarField] || '') : '';
    const rightAvatar = cfg.avatarField && rightEntry ? String(rightEntry.values?.[cfg.avatarField] || '') : '';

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
        Object.assign(ttl.style, { textAlign: 'center', fontSize: '12px', fontWeight: '800', letterSpacing: '0.1em', textTransform: 'uppercase', color: palette.muted });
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
        Object.assign(n.style, { fontSize: `${cfg.fontSize + (isCompact ? 1 : 3)}px`, fontWeight: '800', color, wordBreak: 'break-word', textAlign: isVersus ? 'center' : (alignRight ? 'right' : 'left') });
        h.append(n);
        return h;
    };
    const vsBadge = document.createElement('span');
    vsBadge.textContent = 'VS';
    Object.assign(vsBadge.style, { fontSize: '12px', fontWeight: '900', padding: '4px 8px', borderRadius: '999px', background: palette.surface, color: palette.muted });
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
        Object.assign(va.style, { fontWeight: st.a >= st.b ? '800' : '600', color: st.a > st.b ? leftCol : palette.color, fontVariantNumeric: 'tabular-nums' });
        const lbl = document.createElement('span');
        lbl.textContent = st.label;
        Object.assign(lbl.style, { textAlign: 'center', fontSize: `${Math.max(11, cfg.fontSize - 2)}px`, fontWeight: '700', textTransform: 'uppercase', letterSpacing: '0.06em', color: palette.muted });
        const vb = document.createElement('span');
        vb.textContent = String(st.b);
        Object.assign(vb.style, { fontWeight: st.b >= st.a ? '800' : '600', color: st.b > st.a ? rightCol : palette.color, fontVariantNumeric: 'tabular-nums' });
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
