import {
    normalizeClock,
    normalizeComparison,
    normalizeSplits,
    normalizeTimeline
} from '../../../shared/display-timing.cjs';
import { filterSetEntriesByScope, formatDisplaySetText } from '../../../shared/display-source.cjs';
import { pickAutoContrastTextColor } from '../../../shared/color-contrast.cjs';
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

function ensureTimelineAnimCss() {
    if (typeof document === 'undefined' || document.getElementById('sp-timeline-anim-css')) return;
    const style = document.createElement('style');
    style.id = 'sp-timeline-anim-css';
    style.textContent = `
@keyframes sp-tl-time-zoom {
    0% { opacity: 0; transform: translateY(var(--tl-zoom-y, 12px)) scale(var(--tl-zoom-scale, 1.85)); }
    20% { opacity: 1; transform: translateY(var(--tl-zoom-y, 12px)) scale(var(--tl-zoom-scale, 1.85)); }
    56% { opacity: 1; transform: translateY(var(--tl-zoom-y, 12px)) scale(var(--tl-zoom-scale, 1.85)); }
    100% { opacity: 1; transform: translateY(0) scale(1); }
}
@keyframes sp-tl-title-pop {
    0% { opacity: 0; transform: translateY(4px) scale(var(--tl-title-scale, 1.16)); }
    25% { opacity: 1; transform: translateY(4px) scale(var(--tl-title-scale, 1.16)); }
    66% { opacity: 1; transform: translateY(4px) scale(var(--tl-title-scale, 1.16)); }
    100% { opacity: 1; transform: translateY(0) scale(1); }
}
@keyframes sp-tl-meta-in {
    0% { opacity: 0; transform: translateY(6px); }
    100% { opacity: 1; transform: translateY(0); }
}
.sp-tl-anim-time { opacity: 0; animation: sp-tl-time-zoom var(--tl-time-dur, 1.8s) cubic-bezier(0.22, 1, 0.36, 1) forwards; transform-origin: var(--tl-time-origin, center center); will-change: transform, opacity; }
.sp-tl-anim-title { opacity: 0; animation: sp-tl-title-pop var(--tl-title-dur, 1.5s) cubic-bezier(0.22, 1, 0.36, 1) var(--tl-title-delay, 0.8s) forwards; transform-origin: var(--tl-title-origin, center center); will-change: transform, opacity; }
.sp-tl-anim-meta { opacity: 0; animation: sp-tl-meta-in 0.7s ease var(--tl-meta-delay, 1.45s) forwards; will-change: transform, opacity; }
`;
    document.head.append(style);
}

function formatRelativeScheduleTime(diffMs, {
    prefix = false,
    relativePrefix = 'in ',
    soonLabel = 'SOON',
    soonThresholdMin = 0
} = {}) {
    const ms = Number(diffMs);
    const soonText = soonLabel || 'SOON';
    const thresh = Math.max(0, Number(soonThresholdMin) || 0);
    if (!Number.isFinite(ms) || ms <= 0) return soonText;
    const mins = Math.ceil(ms / 60000);
    if (mins <= thresh) return soonText;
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
    if (!prefix) return out;
    const pre = String(relativePrefix ?? 'in ');
    return pre ? (/\s$/.test(pre) ? `${pre}${out}` : `${pre} ${out}`) : out;
}

function formatScheduleTimeValue(expectedStartMs, {
    style = 'pill',
    countdownActive = false,
    countdownReference = Date.now(),
    soonLabel = 'SOON',
    soonThresholdMin = 0,
    relativePrefix = 'in '
} = {}) {
    if (!expectedStartMs) return '';
    if (style === 'clock') {
        try {
            return new Date(expectedStartMs).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
        } catch {
            return '';
        }
    }
    const ref = countdownActive ? Date.now() : countdownReference;
    return formatRelativeScheduleTime(expectedStartMs - ref, {
        prefix: style === 'prefix',
        relativePrefix,
        soonLabel,
        soonThresholdMin
    });
}

function getTimelineUrlOverrides() {
    if (typeof window === 'undefined' || !window.location?.search) return {};
    try {
        const p = new URLSearchParams(window.location.search);
        const out = {};
        if (p.has('layout')) out.layout = p.get('layout');
        if (p.has('eventWindow')) out.eventWindow = p.get('eventWindow');
        if (p.has('emphasis')) out.currentEmphasis = p.get('emphasis');
        if (p.has('currentBadge')) out.currentBadgeMode = p.get('currentBadge');
        if (p.has('currentTime')) out.currentTimeMode = p.get('currentTime');
        if (p.has('upcomingTimePos')) out.upcomingTimePosition = p.get('upcomingTimePos');
        if (p.has('soonLabel')) out.soonLabel = p.get('soonLabel');
        if (p.has('relativePrefix')) out.relativePrefix = p.get('relativePrefix');
        if (p.has('soonMin')) {
            const n = parseInt(p.get('soonMin'), 10);
            if (Number.isFinite(n) && n >= 0) out.soonThresholdMin = Math.min(120, n);
        }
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

function makeSampleCoverSvg(title, c1, c2) {
    const label = String(title || 'GAME').slice(0, 18).replace(/[&<>"]/g, '');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 160"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/></linearGradient></defs><rect width="120" height="160" rx="8" fill="url(#g)"/><rect x="10" y="10" width="100" height="140" rx="5" fill="none" stroke="rgba(255,255,255,0.28)" stroke-width="2"/><text x="60" y="84" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="13" font-weight="700">${label}</text><text x="60" y="104" text-anchor="middle" fill="rgba(255,255,255,0.72)" font-family="sans-serif" font-size="9">IGDB BOX ART</text></svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function resolveTimelineFieldValue(item, field, status) {
    const k = field.key;
    let raw = '';
    if (k === 'system_full') {
        if (item.system) {
            raw = item.systemTech && item.systemTech.toLowerCase() !== item.system.toLowerCase()
                ? `${item.system} (${item.systemTech})`
                : item.system;
        } else {
            raw = item.systemTech || '';
        }
    } else if (k === 'system') {
        raw = item.system || '';
    } else if (k === 'system_tech') {
        raw = item.systemTech || '';
    } else if (k === 'year') {
        raw = item.year || '';
    } else if (k === 'subtitle') {
        raw = item.subtitle && (!item.players?.length || item.subtitle !== item.players.join(', ')) ? item.subtitle : '';
    } else if (k === 'tags') {
        raw = Array.isArray(item.tags) ? item.tags.join(' ') : '';
    } else if (k === 'players') {
        raw = Array.isArray(item.players) ? item.players.join(', ') : '';
    } else if (k === 'hosts') {
        raw = Array.isArray(item.hosts) ? item.hosts.join(', ') : '';
    } else if (k === 'commentators') {
        raw = Array.isArray(item.commentators) ? item.commentators.join(', ') : '';
    } else if (k === 'duration') {
        raw = item.durationMin > 0 ? `${item.durationMin}m` : (item.estimate || '');
    } else if (k === 'catalog') {
        const fk = (field.fieldKey || '').trim();
        if (fk) {
            const rc = item.resolvedCatalogs?.[fk];
            if (Array.isArray(rc)) raw = rc.map(x => x.label).filter(Boolean).join(', ');
            else if (rc && typeof rc === 'object' && rc.label) raw = rc.label;
            else if (rc && typeof rc === 'object') raw = Object.values(rc).flatMap(v => (Array.isArray(v) ? v.map(x => x.label) : [v?.label])).filter(Boolean).join(', ');
            else if (item.custom && Object.prototype.hasOwnProperty.call(item.custom, fk)) raw = String(item.custom[fk] || '');
            else if (item.custom) {
                const lower = fk.toLowerCase();
                for (const [ck, cv] of Object.entries(item.custom)) {
                    if (ck.toLowerCase() === lower) { raw = String(cv || ''); break; }
                }
            }
        }
    } else if (k === 'custom') {
        raw = field.customText ? expandVariables(field.customText, status) : '';
    }
    if (!raw) return '';
    return `${field.prefix || ''}${raw}${field.suffix || ''}`;
}

function makeSampleSystemSvg(c1, c2) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="2" y="6" width="20" height="12" rx="6" fill="${c1}"/><rect x="6" y="10.5" width="4" height="1.5" rx=".5" fill="${c2}"/><rect x="7.25" y="9.25" width="1.5" height="4" rx=".5" fill="${c2}"/><circle cx="15.5" cy="10.5" r="1.15" fill="${c2}"/><circle cx="17.5" cy="12.5" r="1.15" fill="${c2}"/></svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function getSystemMetaForField(item, fieldKey) {
    if (!item || !fieldKey) return null;
    if (fieldKey === 'system_tech') return item.systemTechMeta || null;
    if (fieldKey === 'system' || fieldKey === 'system_full') return item.systemMeta || item.systemTechMeta || null;
    return null;
}

function renderMetaPillGroup(metaList, field, { cfg, metaColor, palette, status }) {
    const wrap = document.createElement('span');
    wrap.className = 'sp-tl-tags-group';
    Object.assign(wrap.style, { display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px' });
    const size = field.fontSize || Math.max(9, cfg.metaSize - 1);
    for (const tm of metaList) {
        const pill = document.createElement('span');
        pill.className = 'sp-tl-tag-pill';
        const tagColor = tm.color && cfg.useSystemColor !== false ? tm.color : '';
        const bg = field.bgColor
            ? resolveOptionalColor(field.bgColor, `${palette.accent}24`, status)
            : (tagColor || (palette.isTransparent ? 'transparent' : `${palette.accent}24`));
        const fg = field.color
            ? resolveOptionalColor(field.color, metaColor, status)
            : (tagColor && bg === tagColor ? pickAutoContrastTextColor(tagColor, '#ffffff', '#090d16') : palette.accent);
        if (tm.icon && cfg.showSystemIcon !== false) {
            if (tm.iconType === 'icon') {
                const ic = document.createElement('i');
                ic.className = tm.icon;
                ic.setAttribute('aria-hidden', 'true');
                Object.assign(ic.style, { fontSize: `${Math.max(9, Math.round(size * 0.95))}px`, lineHeight: '1' });
                pill.append(ic);
            } else {
                const im = document.createElement('img');
                im.src = tm.icon;
                im.alt = '';
                im.loading = 'lazy';
                im.referrerPolicy = 'no-referrer';
                Object.assign(im.style, { height: `${Math.max(11, Math.round(size * 1.1))}px`, width: 'auto', objectFit: 'contain', display: 'block' });
                pill.append(im);
            }
        }
        const lbl = document.createElement('span');
        lbl.textContent = `${field.prefix || ''}${tm.label}${field.suffix || ''}`;
        pill.append(lbl);
        Object.assign(pill.style, {
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            fontSize: `${size}px`,
            fontWeight: field.fontWeight || 'inherit',
            textTransform: field.textTransform || 'none',
            color: fg,
            background: bg,
            padding: '1px 7px',
            borderRadius: '999px',
            border: bg !== 'transparent' ? `1px solid ${tagColor && bg === tagColor ? 'rgba(255,255,255,0.22)' : `${fg}44`}` : 'none',
            lineHeight: '1.3'
        });
        wrap.append(pill);
    }
    return { el: wrap, isBadge: true };
}

function buildFieldChipNode(field, text, { item, cfg, metaColor, palette, status }) {
    if (field.key === 'tags') {
        const tagMetaList = Array.isArray(item?.tagsMeta) && item.tagsMeta.length
            ? item.tagsMeta
            : (Array.isArray(item?.tags) ? item.tags.map(t => ({ label: t, icon: '', iconType: '', color: '' })) : []);
        if (tagMetaList.length) {
            return renderMetaPillGroup(tagMetaList, field, { cfg, metaColor, palette, status });
        }
    }
    if (field.key === 'catalog' && field.fieldKey) {
        const rc = item?.resolvedCatalogs?.[field.fieldKey];
        if (Array.isArray(rc) && rc.length) {
            return renderMetaPillGroup(rc, field, { cfg, metaColor, palette, status });
        }
        if (rc && typeof rc === 'object' && rc.label) {
            return renderMetaPillGroup([rc], field, { cfg, metaColor, palette, status });
        }
    }
    const el = document.createElement('span');
    const sysMeta = getSystemMetaForField(item, field.key);
    const sysColor = sysMeta?.color && cfg.useSystemColor !== false ? sysMeta.color : '';
    const isBadge = field.role === 'badge' || Boolean(field.bgColor);
    const defaultSize = field.role === 'title'
        ? cfg.upcomingTitleSize
        : (field.role === 'badge' ? Math.max(9, cfg.metaSize - 1) : cfg.metaSize);
    const size = field.fontSize || defaultSize;

    let resolvedBg;
    if (field.bgColor) {
        resolvedBg = resolveOptionalColor(field.bgColor, `${palette.accent}26`, status);
    } else if (isBadge && sysColor) {
        resolvedBg = sysColor;
    } else if (isBadge) {
        resolvedBg = palette.isTransparent ? 'transparent' : `${palette.accent}24`;
    } else {
        resolvedBg = 'transparent';
    }

    let resolvedColor;
    if (field.color) {
        resolvedColor = resolveOptionalColor(field.color, metaColor, status);
    } else if (isBadge && sysColor && resolvedBg === sysColor) {
        resolvedColor = pickAutoContrastTextColor(sysColor, '#ffffff', '#090d16');
    } else if (!isBadge && sysColor) {
        resolvedColor = sysColor;
    } else {
        resolvedColor = field.role === 'badge' ? palette.accent : (field.role === 'title' ? palette.color : metaColor);
    }

    const showIcon = Boolean(sysMeta?.icon && cfg.showSystemIcon !== false);
    if (showIcon) {
        if (sysMeta.iconType === 'icon') {
            const iconEl = document.createElement('i');
            iconEl.className = `${sysMeta.icon} sp-tl-sys-icon`;
            iconEl.setAttribute('aria-hidden', 'true');
            Object.assign(iconEl.style, { fontSize: `${Math.max(10, Math.round(size * 0.95))}px`, lineHeight: '1', flex: 'none' });
            el.append(iconEl);
        } else {
            const img = document.createElement('img');
            img.src = sysMeta.icon;
            img.alt = '';
            img.loading = 'lazy';
            img.referrerPolicy = 'no-referrer';
            img.className = 'sp-tl-sys-logo';
            const iconH = Math.max(12, Math.round(size * 1.15));
            Object.assign(img.style, {
                height: `${iconH}px`,
                width: 'auto',
                maxWidth: `${Math.round(iconH * 2.1)}px`,
                objectFit: 'contain',
                display: 'block',
                flex: 'none'
            });
            el.append(img);
        }
        const txtNode = document.createElement('span');
        txtNode.textContent = text;
        el.append(txtNode);
    } else {
        el.textContent = text;
    }

    Object.assign(el.style, {
        display: showIcon ? 'inline-flex' : 'inline',
        alignItems: showIcon ? 'center' : undefined,
        gap: showIcon ? '5px' : undefined,
        fontSize: `${size}px`,
        fontWeight: field.fontWeight || (field.role === 'title' ? '600' : 'inherit'),
        textTransform: field.textTransform || (field.role === 'badge' ? 'uppercase' : 'none'),
        letterSpacing: field.role === 'badge' ? '0.05em' : 'normal',
        color: resolvedColor,
        background: resolvedBg,
        padding: isBadge ? '1px 7px' : '0',
        borderRadius: isBadge ? '4px' : '0',
        border: isBadge && resolvedBg !== 'transparent' ? `1px solid ${sysColor && resolvedBg === sysColor ? 'rgba(255,255,255,0.22)' : `${resolvedColor}44`}` : 'none',
        lineHeight: '1.3',
        wordBreak: 'break-word'
    });
    return { el, isBadge };
}

function buildZoneRowsElement(entries, { item, cfg, metaColor, palette, status, align = 'left' }) {
    if (!entries.length) return null;
    const sep = cfg.metaSeparator || ' · ';
    const justify = align === 'center' ? 'center' : (align === 'right' ? 'flex-end' : 'flex-start');
    const rows = [];
    for (const entry of entries) {
        const chip = buildFieldChipNode(entry.field, entry.text, { item, cfg, metaColor, palette, status });
        if (entry.field.inline && rows.length > 0) rows[rows.length - 1].push(chip);
        else rows.push([chip]);
    }
    const wrap = document.createElement('div');
    Object.assign(wrap.style, {
        display: 'flex',
        flexDirection: 'column',
        alignItems: align === 'center' ? 'center' : (align === 'right' ? 'flex-end' : 'flex-start'),
        gap: '2px',
        width: '100%'
    });
    for (const rowChips of rows) {
        const rowEl = document.createElement('div');
        Object.assign(rowEl.style, {
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: justify,
            gap: '4px 6px',
            width: '100%'
        });
        rowChips.forEach((chip, idx) => {
            if (idx > 0 && !chip.isBadge && !rowChips[idx - 1].isBadge && sep.trim()) {
                const sepEl = document.createElement('span');
                sepEl.textContent = sep.trim();
                Object.assign(sepEl.style, { fontSize: `${cfg.metaSize}px`, color: metaColor, opacity: '0.65', userSelect: 'none' });
                rowEl.append(sepEl);
            }
            rowEl.append(chip.el);
        });
        wrap.append(rowEl);
    }
    return wrap;
}

function renderComposableZones(item, cfg, { isCurrent = false, metaColor, palette, status, align = 'left' }) {
    const empty = { headerEl: null, titleRowNodes: [], mainEl: null, trailingEl: null, footerEl: null };
    if (cfg.showMeta === false) return empty;
    const fields = Array.isArray(cfg.itemFields) ? cfg.itemFields : [];
    const activeRole = isCurrent ? 'current' : 'upcoming';
    const visible = fields
        .filter(f => f && (f.showOn === 'both' || f.showOn === activeRole))
        .map(f => ({ field: f, text: resolveTimelineFieldValue(item, f, status) }))
        .filter(x => Boolean(x.text));

    const buckets = { header: [], 'title-row': [], main: [], trailing: [], footer: [] };
    for (const entry of visible) {
        const slot = buckets[entry.field.slot] ? entry.field.slot : 'main';
        buckets[slot].push(entry);
    }

    const opts = { item, cfg, metaColor, palette, status, align };
    const titleRowNodes = buckets['title-row'].map(e => buildFieldChipNode(e.field, e.text, opts));
    const headerEl = buildZoneRowsElement(buckets.header, opts);
    const mainEl = buildZoneRowsElement(buckets.main, opts);
    const trailingEl = buildZoneRowsElement(buckets.trailing, { ...opts, align: 'right' });
    if (trailingEl) trailingEl.style.width = 'auto';
    const footerEl = buildZoneRowsElement(buckets.footer, opts);
    if (footerEl) {
        footerEl.style.paddingTop = '4px';
        footerEl.style.marginTop = '2px';
        if (palette.hasBorder) footerEl.style.borderTop = `1px solid ${palette.borderColor}`;
    }

    return { headerEl, titleRowNodes, mainEl, trailingEl, footerEl };
}

function buildTitleRow(titleText, titleRowNodes, { fontSize, fontWeight, color, align = 'left' }) {
    const row = document.createElement('div');
    Object.assign(row.style, {
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: align === 'center' ? 'center' : (align === 'right' ? 'flex-end' : 'flex-start'),
        gap: '6px',
        lineHeight: '1.22'
    });
    const ttl = document.createElement('span');
    ttl.textContent = titleText;
    Object.assign(ttl.style, { fontSize: `${fontSize}px`, fontWeight, color, wordBreak: 'break-word' });
    row.append(ttl);
    for (const node of (titleRowNodes || [])) {
        row.append(node.el);
    }
    return row;
}

function shouldShowArt(cfg, isCurrent) {
    if (!cfg.showArt || cfg.showArt === 'off') return false;
    if (cfg.showArt === 'both') return true;
    if (cfg.showArt === 'current-only') return isCurrent;
    if (cfg.showArt === 'upcoming-only') return !isCurrent;
    return false;
}

function createArtThumb(artUrl, cfg, { isCurrent, palette }) {
    if (!artUrl) return null;
    const baseW = isCurrent ? (Number(cfg.artCurrentSize) || 72) : (Number(cfg.artUpcomingSize) || 44);
    const ratio = cfg.artAspect === '16:9' ? (9 / 16) : (cfg.artAspect === '1:1' ? 1 : (4 / 3));
    const h = Math.round(baseW * ratio);
    const img = document.createElement('img');
    img.src = artUrl;
    img.alt = '';
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    img.className = 'sp-tl-boxart';
    Object.assign(img.style, {
        width: `${baseW}px`,
        height: `${h}px`,
        objectFit: cfg.artFit || 'cover',
        borderRadius: `${Number(cfg.artRadius) || 0}px`,
        border: (Number(cfg.artBorderWidth) || 0) > 0 ? `${cfg.artBorderWidth}px solid ${palette.borderColor}` : 'none',
        flex: 'none',
        display: 'block',
        background: palette.surface
    });
    return img;
}

function attachBackgroundArt(cardEl, artUrl, cfg) {
    if (!artUrl) return;
    cardEl.style.position = 'relative';
    cardEl.style.overflow = 'hidden';
    const bg = document.createElement('img');
    bg.src = artUrl;
    bg.alt = '';
    bg.loading = 'lazy';
    bg.referrerPolicy = 'no-referrer';
    bg.className = 'sp-tl-bgart';
    Object.assign(bg.style, {
        position: 'absolute',
        inset: '0',
        width: '100%',
        height: '100%',
        objectFit: 'cover',
        opacity: String((Number(cfg.artBgOpacity) || 22) / 100),
        pointerEvents: 'none',
        zIndex: '0',
        filter: 'blur(1px)'
    });
    cardEl.prepend(bg);
}

function sampleScheduleData() {
    const base = Date.now();
    const snesMeta = { entryId: 'snes', label: 'SNES', icon: makeSampleSystemSvg('#ffffff', '#7c3aed'), iconType: 'image', color: '#7c3aed' };
    const saturnMeta = { entryId: 'saturn', label: 'Saturn', icon: makeSampleSystemSvg('#ffffff', '#0284c7'), iconType: 'image', color: '#0284c7' };
    const n64Meta = { entryId: 'n64', label: 'N64', icon: makeSampleSystemSvg('#ffffff', '#059669'), iconType: 'image', color: '#059669' };
    return {
        countdownActive: true,
        countdownReference: base,
        current: {
            id: 'sample_now',
            title: 'Super Mario World',
            subtitle: '96 Exit Race',
            system: 'SNES',
            systemTech: 'Analogue Pocket',
            systemMeta: snesMeta,
            year: '1990',
            tags: ['#speedrun', '#96exit'],
            tagsMeta: [
                { entryId: 'speedrun', label: '#speedrun', icon: '', iconType: '', color: '#0ea5e9' },
                { entryId: '96exit', label: '#96exit', icon: '', iconType: '', color: '#8b5cf6' }
            ],
            players: ['Alex', 'Sam'],
            hosts: ['Riley'],
            commentators: ['Jordan'],
            coverArt: makeSampleCoverSvg('SUPER MARIO', '#1d4ed8', '#7c3aed'),
            durationMin: 85,
            isUpNext: false
        },
        upcoming: [
            { id: 'sample_1', title: 'A Link to the Past', subtitle: 'Any% NMG', system: 'SNES', systemMeta: snesMeta, year: '1991', players: ['Jordan'], hosts: ['Alex'], coverArt: makeSampleCoverSvg('ZELDA ALTTP', '#047857', '#ca8a04'), expectedStartMs: base + 45 * 60000, durationMin: 95 },
            { id: 'sample_2', title: 'NiGHTS into Dreams', subtitle: 'Any%', system: 'Saturn', systemMeta: saturnMeta, year: '1996', players: ['Riley'], hosts: ['Sam'], coverArt: makeSampleCoverSvg('NIGHTS', '#b45309', '#be123c'), expectedStartMs: base + 140 * 60000, durationMin: 90 },
            { id: 'sample_3', title: 'Star Fox 64', subtitle: '100% Medals', system: 'N64', systemMeta: n64Meta, year: '1997', players: ['Alex', 'Jordan'], hosts: ['Riley'], coverArt: makeSampleCoverSvg('STAR FOX 64', '#991b1b', '#1e3a8a'), expectedStartMs: base + 320 * 60000, durationMin: 75 },
            { id: 'sample_4', title: 'Mega Man X', subtitle: '100%', system: 'SNES', systemMeta: snesMeta, year: '1993', players: ['Sam'], hosts: ['Alex'], coverArt: makeSampleCoverSvg('MEGA MAN X', '#0369a1', '#1d4ed8'), expectedStartMs: base + 410 * 60000, durationMin: 50 }
        ]
    };
}

function resolveOptionalColor(val, fallback, status) {
    if (!val) return fallback;
    if (String(val).trim().toLowerCase() === 'transparent') return 'transparent';
    return resolveBroadcastColor(val, fallback, status);
}

function applyCurrentItemStyle(el, cfg, colors, palette, { isHoriz = false } = {}) {
    const radius = `${cfg.itemRadius}px`;
    const pad = `${cfg.currentPadding}px ${Math.round(cfg.currentPadding * 1.15)}px`;
    const emphasis = cfg.currentEmphasis || 'hero-card';
    el.style.borderRadius = radius;
    el.style.padding = pad;

    if (emphasis === 'minimal') {
        el.style.background = cfg.currentBg ? colors.currentBg : 'transparent';
        el.style.border = cfg.currentBorder ? `1px solid ${colors.currentBorder}` : 'none';
        return;
    }
    if (emphasis === 'solid-accent') {
        el.style.background = cfg.currentBg || palette.accent;
        el.style.border = palette.hasBorder || cfg.currentBorder ? `1px solid ${colors.currentBorder}` : 'none';
        return;
    }
    if (emphasis === 'accent-bar') {
        el.style.background = colors.currentBg;
        el.style.border = palette.hasBorder ? `1px solid ${palette.borderColor}` : 'none';
        if (isHoriz) el.style.borderTop = `4px solid ${colors.currentBorder}`;
        else el.style.borderLeft = `4px solid ${colors.currentBorder}`;
        return;
    }
    if (emphasis === 'glow-frame') {
        el.style.background = colors.currentBg;
        el.style.border = `2px solid ${colors.currentBorder}`;
        el.style.boxShadow = `0 0 18px ${colors.currentBorder}44, inset 0 0 12px ${colors.currentBorder}1a`;
        return;
    }
    // hero-card (default)
    el.style.background = colors.currentBg;
    el.style.border = palette.hasBorder || cfg.currentBorder ? `1px solid ${colors.currentBorder}` : 'none';
    if (!palette.isTransparent) {
        el.style.boxShadow = `0 4px 14px rgba(0, 0, 0, 0.22)`;
    }
}

function applyUpcomingItemStyle(el, cfg, colors, palette, { idx = 0, total = 1 } = {}) {
    const styleMode = cfg.upcomingStyle || 'cards';
    const pad = `${cfg.itemPadding}px ${Math.round(cfg.itemPadding * 1.15)}px`;
    el.style.padding = pad;
    el.style.opacity = String((Number(cfg.upcomingOpacity) || 88) / 100);

    if (styleMode === 'minimal') {
        el.style.background = cfg.upcomingBg || 'transparent';
        el.style.border = 'none';
        el.style.borderRadius = '0';
        return;
    }
    if (styleMode === 'dividers') {
        el.style.background = cfg.upcomingBg || 'transparent';
        el.style.border = 'none';
        el.style.borderRadius = '0';
        if (idx < total - 1) {
            el.style.borderBottom = `1px solid ${colors.upcomingBorder}`;
        }
        return;
    }
    if (styleMode === 'rows') {
        el.style.background = colors.upcomingBg;
        el.style.border = 'none';
        el.style.borderRadius = `${Math.max(2, Math.min(cfg.itemRadius, 8))}px`;
        return;
    }
    // cards (default)
    el.style.background = colors.upcomingBg;
    el.style.borderRadius = `${cfg.itemRadius}px`;
    el.style.border = palette.hasBorder || cfg.upcomingBorder ? `1px solid ${colors.upcomingBorder}` : 'none';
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
        ...(overrides.eventWindow && ['all', 'current-upcoming', 'upcoming-only'].includes(overrides.eventWindow) ? { eventWindow: overrides.eventWindow } : {}),
        ...(overrides.currentEmphasis && ['hero-card', 'accent-bar', 'glow-frame', 'solid-accent', 'minimal'].includes(overrides.currentEmphasis) ? { currentEmphasis: overrides.currentEmphasis } : {}),
        ...(overrides.currentBadgeMode && ['auto', 'up-next', 'now-and-up-next'].includes(overrides.currentBadgeMode) ? { currentBadgeMode: overrides.currentBadgeMode } : {}),
        ...(overrides.currentTimeMode && ['hidden', 'duration', 'remaining'].includes(overrides.currentTimeMode) ? { currentTimeMode: overrides.currentTimeMode } : {}),
        ...(overrides.upcomingTimePosition && ['right', 'left', 'below', 'inline-title'].includes(overrides.upcomingTimePosition) ? { upcomingTimePosition: overrides.upcomingTimePosition } : {}),
        ...(overrides.showCurrent !== undefined ? { showCurrent: overrides.showCurrent } : {}),
        ...(overrides.maxItems !== undefined ? { maxItems: overrides.maxItems } : {}),
        ...(overrides.rotateSeconds !== undefined ? { rotateSeconds: overrides.rotateSeconds } : {}),
        ...(overrides.soonLabel !== undefined ? { soonLabel: overrides.soonLabel } : {}),
        ...(overrides.soonThresholdMin !== undefined ? { soonThresholdMin: overrides.soonThresholdMin } : {}),
        ...(overrides.relativePrefix !== undefined ? { relativePrefix: overrides.relativePrefix } : {})
    };

    const effectiveSoonLabel = (cfg.soonLabel || '').trim() || (status?.scheduleFeed?.soonLabel || '').trim() || 'SOON';
    const effectiveSoonThresholdMin = cfg.soonThresholdMin > 0
        ? cfg.soonThresholdMin
        : (Number(status?.scheduleFeed?.soonThresholdMin) || 0);
    const effectiveRelativePrefix = cfg.relativePrefix !== undefined ? cfg.relativePrefix : 'in ';

    const live = status?.broadcastState?.[definition.id] || {};
    const activeIdx = Math.max(0, Number(live.activeIndex) || 0);
    const completed = new Set(Array.isArray(live.completed) ? live.completed : []);

    let segs = cfg.segments.map(s => ({ ...s }));
    let scheduleCurrent = null;
    let scheduleUpcoming = [];
    let countdownActive = false;
    let countdownReference = Date.now();

    const isOntime = cfg.sourceMode === 'ontime';
    const isSchedule = cfg.sourceMode === 'schedule' || isOntime;
    if (isSchedule) {
        const feed = status?.scheduleFeed || (status?.preview ? sampleScheduleData() : {});
        countdownActive = Boolean(feed.countdownActive);
        countdownReference = Number(feed.countdownReference) || Date.now();
        const all = isOntime ? (status?.scheduleRundown?.events || []).filter(event => cfg.includeBreaks || !event.isBreak) : [];
        const currentId = isOntime ? (feed.provider === 'ontime' ? feed.current?.id : status?.scheduleRundown?.currentId) : feed.current?.id;
        const currentIndex = all.findIndex(event => event.id === currentId);
        const current = isOntime ? (currentIndex >= 0 ? { ...all[currentIndex], isUpNext: feed.provider === 'ontime' && feed.current?.id === currentId && feed.current?.isUpNext === true } : null) : feed.current;
        scheduleCurrent = current ? {
            ...current,
            durationMin: current.durationMin || Math.round((Number(current.durationMs) || 0) / 60000)
        } : null;
        const otherEvents = isOntime
            ? all.flatMap((event, index) => {
                if (index === currentIndex) return [];
                const past = currentIndex >= 0 && index < currentIndex;
                if (past && (cfg.eventWindow !== 'all' || cfg.hideCompleted)) return [];
                return [{ ...event, _timelinePast: past }];
            })
            : (feed.upcoming || []);
        scheduleUpcoming = otherEvents.map(u => ({
            ...u,
            durationMin: u.durationMin || Math.round((Number(u.durationMs) || 0) / 60000)
        }));
        segs = isOntime
            ? all.map((event, index) => ({ ...event, _timelinePast: currentIndex >= 0 && index < currentIndex }))
            : [scheduleCurrent, ...scheduleUpcoming].filter(Boolean);
    } else if (cfg.sourceMode === 'set' && cfg.setId) {
        const set = (status.variableSets || []).find(s => s.id === cfg.setId);
        if (set?.roster?.length) {
            const binding = element?.display || {};
            segs = filterSetEntriesByScope(set, binding.rows || cfg.rowScope || 'all', binding, status.variableSets).map(e => ({
                id: e.id,
                title: formatDisplaySetText(definition, 'title', status.variableSets, set, e, cfg.titleField === 'label' ? '$label' : cfg.titleField, cfg.titleField === 'label' ? (e.label || e.id) : String(e.values?.[cfg.titleField] ?? e.label ?? '')),
                subtitle: cfg.subtitleField ? formatDisplaySetText(definition, 'subtitle', status.variableSets, set, e, cfg.subtitleField, String(e.values?.[cfg.subtitleField] ?? '')) : '',
                durationMin: 0
            }));
        }
    }

    if (!isSchedule) {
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
    Object.assign(card.style, { display: 'flex', flexDirection: 'column', gap: `${cfg.itemGap}px`, textAlign: cfg.align });
    const palette = applyBroadcastSurface(card, cfg.style, status);

    // Derive Current vs Upcoming resolved color tokens (respecting overrides + theme + auto-contrast)
    const isSolidAccentCurrent = cfg.currentEmphasis === 'solid-accent';
    const defaultCurrentBg = palette.isTransparent ? 'transparent' : `${palette.accent}24`;
    const currentBg = resolveOptionalColor(cfg.currentBg, isSolidAccentCurrent ? palette.accent : defaultCurrentBg, status);
    const currentBorder = resolveOptionalColor(cfg.currentBorder, palette.accent, status);
    const solidContrast = pickAutoContrastTextColor(currentBg === 'transparent' ? palette.accent : currentBg, '', '#ffffff', '#090d16') || '#090d16';
    const currentTitleColor = resolveOptionalColor(cfg.currentTitleColor, isSolidAccentCurrent ? solidContrast : palette.color, status);
    const currentMetaColor = resolveOptionalColor(cfg.currentMetaColor, isSolidAccentCurrent ? `${solidContrast}cc` : palette.muted, status);
    const nowBadgeBg = resolveOptionalColor(cfg.nowBadgeBg, isSolidAccentCurrent ? solidContrast : palette.accent, status);
    const nowBadgeColor = resolveOptionalColor(cfg.nowBadgeColor, pickAutoContrastTextColor(nowBadgeBg === 'transparent' ? palette.accent : nowBadgeBg, '', '#ffffff', '#090d16') || '#090d16', status);
    const upcomingBg = resolveOptionalColor(cfg.upcomingBg, palette.surface, status);
    const upcomingBorder = resolveOptionalColor(cfg.upcomingBorder, palette.borderColor, status);
    const upcomingTitleColor = resolveOptionalColor(cfg.upcomingTitleColor, palette.color, status);
    const upcomingMetaColor = resolveOptionalColor(cfg.upcomingMetaColor, palette.muted, status);
    const timePillBg = resolveOptionalColor(cfg.timePillBg, palette.isTransparent ? 'transparent' : `${palette.accent}1f`, status);
    const timePillColor = resolveOptionalColor(cfg.timePillColor, palette.accent, status);
    const headerColor = resolveOptionalColor(cfg.headerColor, palette.accent, status);

    const colors = {
        currentBg, currentBorder, currentTitleColor, currentMetaColor,
        nowBadgeBg, nowBadgeColor,
        upcomingBg, upcomingBorder, upcomingTitleColor, upcomingMetaColor,
        timePillBg, timePillColor, headerColor
    };

    const flexAlign = cfg.align === 'center' ? 'center' : (cfg.align === 'right' ? 'flex-end' : 'flex-start');
    const relTimeNodes = [];
    const registerRelNode = (el, expectedStartMs, styleMode = cfg.relativeTimeStyle) => {
        if (!el || !expectedStartMs) return;
        const update = () => {
            el.textContent = formatScheduleTimeValue(expectedStartMs, {
                style: styleMode,
                countdownActive,
                countdownReference,
                soonLabel: effectiveSoonLabel,
                soonThresholdMin: effectiveSoonThresholdMin,
                relativePrefix: effectiveRelativePrefix
            });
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

    const makeTimeChip = (item, styleMode = cfg.relativeTimeStyle) => {
        if (cfg.showRelativeTime && item.expectedStartMs) {
            const rel = document.createElement('span');
            const isPill = styleMode === 'pill';
            Object.assign(rel.style, {
                fontSize: `${cfg.timeSize}px`,
                fontWeight: 'inherit',
                color: colors.timePillColor,
                padding: isPill ? '2px 8px' : '0',
                borderRadius: isPill ? '999px' : '0',
                background: isPill ? colors.timePillBg : 'transparent',
                fontVariantNumeric: 'tabular-nums',
                whiteSpace: 'nowrap',
                flex: 'none'
            });
            registerRelNode(rel, item.expectedStartMs, styleMode);
            return rel;
        }
        if (cfg.showDuration && item.durationMin > 0) {
            const dur = document.createElement('span');
            dur.textContent = `${item.durationMin}m`;
            Object.assign(dur.style, { fontSize: `${cfg.timeSize}px`, color: colors.upcomingMetaColor, fontVariantNumeric: 'tabular-nums', flex: 'none', whiteSpace: 'nowrap' });
            return dur;
        }
        return null;
    };

    const makeBadgeEl = (labelText, { subtle = false } = {}) => {
        const badge = document.createElement('span');
        badge.textContent = labelText;
        Object.assign(badge.style, {
            fontSize: `${cfg.badgeSize}px`,
            fontWeight: 'inherit',
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            padding: '2px 8px',
            borderRadius: '4px',
            background: subtle ? colors.timePillBg : colors.nowBadgeBg,
            color: subtle ? colors.timePillColor : colors.nowBadgeColor,
            whiteSpace: 'nowrap',
            flex: 'none'
        });
        return badge;
    };

    const resolveCurrentBadgeText = item => {
        if (cfg.currentBadgeMode === 'up-next') return cfg.upNextLabel || 'UP NEXT';
        return item?.isUpNext ? (cfg.upNextLabel || 'UP NEXT') : (cfg.nowLabel || 'NOW');
    };

    const makeCurrentTimeEl = item => {
        if (cfg.currentTimeMode === 'hidden') return null;
        if (cfg.currentTimeMode === 'remaining') {
            const remMs = Number(status?.scheduleFeed?.timeRemainingMs) || 0;
            if (remMs > 0) {
                const mins = Math.max(1, Math.ceil(remMs / 60000));
                const el = document.createElement('span');
                el.textContent = `${mins}m left`;
                Object.assign(el.style, { fontSize: `${cfg.timeSize}px`, color: colors.currentMetaColor, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', flex: 'none' });
                return el;
            }
        }
        if (item?.durationMin > 0) {
            const dur = document.createElement('span');
            dur.textContent = `${item.durationMin}m`;
            Object.assign(dur.style, { fontSize: `${cfg.timeSize}px`, color: colors.currentMetaColor, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', flex: 'none' });
            return dur;
        }
        return null;
    };

    const showCurrentCard = cfg.showCurrent && cfg.eventWindow !== 'upcoming-only';

    if (cfg.layout === 'stacked-schedule') {
        if (cfg.showHeader && cfg.title) {
            const head = document.createElement('div');
            Object.assign(head.style, {
                display: 'flex',
                alignItems: 'center',
                justifyContent: cfg.align === 'center' ? 'center' : (cfg.align === 'right' ? 'flex-end' : 'space-between'),
                fontSize: `${cfg.headerSize}px`,
                fontWeight: 'inherit',
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                color: colors.headerColor
            });
            const lbl = document.createElement('span');
            lbl.textContent = expandVariables(cfg.title, status);
            head.append(lbl);
            card.append(head);
        }

        let hero = null;
        if (showCurrentCard && scheduleCurrent) {
            hero = document.createElement('div');
            const showHeroArt = shouldShowArt(cfg, true) && Boolean(scheduleCurrent.coverArt);
            const isSideArt = showHeroArt && cfg.artPosition !== 'background';
            Object.assign(hero.style, {
                display: 'flex',
                flexDirection: 'column',
                alignItems: flexAlign,
                gap: '5px'
            });
            applyCurrentItemStyle(hero, cfg, colors, palette);
            if (showHeroArt && cfg.artPosition === 'background') {
                attachBackgroundArt(hero, scheduleCurrent.coverArt, cfg);
            }

            const zones = renderComposableZones(scheduleCurrent, cfg, {
                isCurrent: true,
                metaColor: colors.currentMetaColor,
                palette,
                status,
                align: cfg.align
            });

            const curTimeEl = makeCurrentTimeEl(scheduleCurrent);
            const curBadgeEl = cfg.showNowBadge ? makeBadgeEl(resolveCurrentBadgeText(scheduleCurrent)) : null;

            if (zones.headerEl) {
                zones.headerEl.style.position = 'relative';
                zones.headerEl.style.zIndex = '1';
                hero.append(zones.headerEl);
            }

            const coreRow = document.createElement('div');
            Object.assign(coreRow.style, {
                display: 'flex',
                flexDirection: isSideArt && cfg.artPosition === 'right' ? 'row-reverse' : 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
                width: '100%',
                position: 'relative',
                zIndex: '1'
            });

            if (isSideArt) {
                const thumb = createArtThumb(scheduleCurrent.coverArt, cfg, { isCurrent: true, palette });
                if (thumb) coreRow.append(thumb);
            }

            const heroBody = document.createElement('div');
            Object.assign(heroBody.style, {
                display: 'flex',
                flexDirection: 'column',
                alignItems: flexAlign,
                gap: '4px',
                flex: '1',
                minWidth: '0'
            });

            if (cfg.currentBadgePosition === 'above') {
                if (curBadgeEl || curTimeEl) {
                    const topRow = document.createElement('div');
                    Object.assign(topRow.style, {
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: cfg.align === 'center' ? 'center' : (cfg.align === 'right' ? 'flex-end' : 'space-between'),
                        gap: '8px',
                        width: '100%'
                    });
                    if (curBadgeEl) topRow.append(curBadgeEl);
                    if (curTimeEl) topRow.append(curTimeEl);
                    heroBody.append(topRow);
                }
                heroBody.append(buildTitleRow(scheduleCurrent.title, zones.titleRowNodes, {
                    fontSize: cfg.currentTitleSize,
                    fontWeight: cfg.currentWeight,
                    color: colors.currentTitleColor,
                    align: cfg.align
                }));
            } else {
                const headerLine = document.createElement('div');
                Object.assign(headerLine.style, {
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: cfg.align === 'center' ? 'center' : (cfg.align === 'right' ? 'flex-end' : 'space-between'),
                    flexWrap: 'wrap',
                    gap: '8px',
                    width: '100%'
                });
                const titleBlock = buildTitleRow(scheduleCurrent.title, zones.titleRowNodes, {
                    fontSize: cfg.currentTitleSize,
                    fontWeight: cfg.currentWeight,
                    color: colors.currentTitleColor,
                    align: cfg.align
                });
                titleBlock.style.flex = '1';
                titleBlock.style.minWidth = '0';
                if (cfg.currentBadgePosition === 'inline') {
                    if (curBadgeEl) headerLine.append(curBadgeEl);
                    headerLine.append(titleBlock);
                    if (curTimeEl) headerLine.append(curTimeEl);
                } else {
                    headerLine.append(titleBlock);
                    const rightGrp = document.createElement('div');
                    Object.assign(rightGrp.style, { display: 'flex', alignItems: 'center', gap: '6px', flex: 'none' });
                    if (curBadgeEl) rightGrp.append(curBadgeEl);
                    if (curTimeEl) rightGrp.append(curTimeEl);
                    if (rightGrp.childNodes.length) headerLine.append(rightGrp);
                }
                heroBody.append(headerLine);
            }

            if (zones.mainEl) heroBody.append(zones.mainEl);
            coreRow.append(heroBody);
            if (zones.trailingEl) {
                zones.trailingEl.style.flex = 'none';
                coreRow.append(zones.trailingEl);
            }
            hero.append(coreRow);
            if (zones.footerEl) {
                zones.footerEl.style.position = 'relative';
                zones.footerEl.style.zIndex = '1';
                hero.append(zones.footerEl);
            }
            card.append(hero);
        }

        const upcomingSlice = cfg.maxItems === 0 ? scheduleUpcoming : scheduleUpcoming.slice(0, cfg.maxItems);
        if (upcomingSlice.length) {
            if (cfg.upcomingHeader) {
                const upHead = document.createElement('div');
                upHead.textContent = expandVariables(cfg.upcomingHeader, status);
                Object.assign(upHead.style, {
                    fontSize: `${Math.max(10, cfg.headerSize - 2)}px`,
                    letterSpacing: '0.08em',
                    textTransform: 'uppercase',
                    color: colors.upcomingMetaColor,
                    paddingTop: '2px'
                });
                card.append(upHead);
            }

            const list = document.createElement('div');
            const pastList = document.createElement('div');
            Object.assign(list.style, {
                display: 'flex',
                flexDirection: 'column',
                gap: cfg.upcomingStyle === 'dividers' ? '0px' : `${cfg.itemGap}px`
            });
            Object.assign(pastList.style, { display: 'flex', flexDirection: 'column', gap: `${cfg.itemGap}px` });
            const firstUpcomingIndex = upcomingSlice.findIndex(item => !item._timelinePast);
            upcomingSlice.forEach((item, idx) => {
                const row = document.createElement('div');
                const showRowArt = shouldShowArt(cfg, false) && Boolean(item.coverArt);
                const isSideArt = showRowArt && cfg.artPosition !== 'background';
                const timePos = cfg.upcomingTimePosition || 'right';
                const isRowStackedTime = timePos === 'below';
                Object.assign(row.style, {
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px'
                });
                applyUpcomingItemStyle(row, cfg, colors, palette, { idx, total: upcomingSlice.length });
                if (showRowArt && cfg.artPosition === 'background') {
                    attachBackgroundArt(row, item.coverArt, cfg);
                }

                const zones = renderComposableZones(item, cfg, {
                    isCurrent: false,
                    metaColor: colors.upcomingMetaColor,
                    palette,
                    status,
                    align: cfg.align
                });

                if (zones.headerEl) {
                    zones.headerEl.style.position = 'relative';
                    zones.headerEl.style.zIndex = '1';
                    row.append(zones.headerEl);
                }

                const coreRow = document.createElement('div');
                Object.assign(coreRow.style, {
                    display: 'flex',
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    width: '100%',
                    position: 'relative',
                    zIndex: '1'
                });

                const thumb = isSideArt ? createArtThumb(item.coverArt, cfg, { isCurrent: false, palette }) : null;
                if (thumb && cfg.artPosition === 'left') coreRow.append(thumb);

                const timeEl = makeTimeChip(item, item._timelinePast ? 'clock' : cfg.relativeTimeStyle);
                if (timePos === 'left' && timeEl) coreRow.append(timeEl);

                const left = document.createElement('div');
                Object.assign(left.style, { display: 'flex', flexDirection: 'column', alignItems: flexAlign, gap: '2px', minWidth: '0', flex: '1' });

                const showUpNextTag = idx === firstUpcomingIndex && cfg.currentBadgeMode === 'now-and-up-next' && cfg.showNowBadge;
                const titleRow = buildTitleRow(item.title, zones.titleRowNodes, {
                    fontSize: cfg.upcomingTitleSize,
                    fontWeight: cfg.upcomingWeight,
                    color: colors.upcomingTitleColor,
                    align: cfg.align
                });
                if (showUpNextTag) titleRow.prepend(makeBadgeEl(cfg.upNextLabel || 'UP NEXT', { subtle: true }));
                if (timePos === 'inline-title' && timeEl) titleRow.append(timeEl);
                left.append(titleRow);

                if (zones.mainEl) left.append(zones.mainEl);
                if (isRowStackedTime && timeEl) left.append(timeEl);
                coreRow.append(left);

                if (zones.trailingEl || (timeEl && timePos === 'right')) {
                    const trailCol = document.createElement('div');
                    Object.assign(trailCol.style, { display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '3px', flex: 'none' });
                    if (timeEl && timePos === 'right') trailCol.append(timeEl);
                    if (zones.trailingEl) trailCol.append(zones.trailingEl);
                    coreRow.append(trailCol);
                }
                if (thumb && cfg.artPosition === 'right') coreRow.append(thumb);
                row.append(coreRow);

                if (zones.footerEl) {
                    zones.footerEl.style.position = 'relative';
                    zones.footerEl.style.zIndex = '1';
                    row.append(zones.footerEl);
                }
                (item._timelinePast ? pastList : list).append(row);
            });
            if (pastList.childElementCount) card.insertBefore(pastList, hero || card.querySelector(':scope > div:nth-child(2)') || null);
            if (list.childElementCount) card.append(list);
        }

        if (countdownActive && relTimeNodes.length) {
            registerInterval(() => relTimeNodes.forEach(fn => fn()), 15000);
        }
    } else if (cfg.layout === 'rotating-strip') {
        const poolBase = isOntime && cfg.eventWindow === 'all'
            ? segs.filter(item => (!cfg.hideCompleted || !item._timelinePast) && (cfg.showCurrent || item.id !== scheduleCurrent?.id))
            : cfg.eventWindow === 'upcoming-only'
            ? scheduleUpcoming
            : (cfg.showCurrent && scheduleCurrent ? [scheduleCurrent, ...scheduleUpcoming] : scheduleUpcoming);
        const pool = cfg.maxItems === 0 ? poolBase : poolBase.slice(0, cfg.maxItems);
        const isChoreo = cfg.rotateTransition === 'choreographed-zoom';
        const isStackedStrip = cfg.stripStyle === 'stacked-center';
        if (isChoreo) ensureTimelineAnimCss();

        const strip = document.createElement('div');
        Object.assign(strip.style, isStackedStrip ? {
            display: 'flex',
            flexDirection: 'column',
            alignItems: flexAlign,
            justifyContent: 'center',
            gap: '4px',
            minWidth: '0',
            width: '100%',
            padding: isChoreo ? '8px 4px' : '2px 0',
            transition: 'opacity 0.22s ease'
        } : {
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            minWidth: '0',
            width: '100%',
            padding: isChoreo ? '4px 6px' : '0',
            transition: 'opacity 0.22s ease'
        });

        const tag = makeBadgeEl(cfg.upNextLabel || 'UP NEXT');
        if (!cfg.showNowBadge) tag.style.display = 'none';

        const headerSlot = document.createElement('div');
        Object.assign(headerSlot.style, { width: '100%', display: 'none' });

        const content = document.createElement('div');
        Object.assign(content.style, {
            display: 'flex',
            flexDirection: 'column',
            alignItems: flexAlign,
            gap: '2px',
            flex: isStackedStrip ? '0 1 auto' : '1',
            minWidth: '0',
            width: isStackedStrip ? '100%' : 'auto',
            transition: (cfg.rotateTransition === 'none' || isChoreo) ? 'none' : 'opacity 0.26s ease, transform 0.26s ease'
        });
        const titleEl = document.createElement('div');
        Object.assign(titleEl.style, {
            fontSize: `${cfg.currentTitleSize}px`,
            fontWeight: cfg.currentWeight,
            color: colors.currentTitleColor,
            lineHeight: '1.2',
            wordBreak: 'break-word'
        });
        const metaWrap = document.createElement('div');
        Object.assign(metaWrap.style, { display: 'flex', flexDirection: 'column', alignItems: flexAlign, gap: '2px', width: '100%' });
        const footerSlot = document.createElement('div');
        Object.assign(footerSlot.style, { width: '100%', display: 'none' });
        if (!isStackedStrip) content.append(headerSlot);
        content.append(titleEl, metaWrap, footerSlot);

        const rightCol = document.createElement('div');
        Object.assign(rightCol.style, { display: 'flex', alignItems: 'center', justifyContent: flexAlign, gap: '8px', flex: 'none' });
        const relEl = document.createElement('span');
        const isPill = cfg.relativeTimeStyle === 'pill';
        Object.assign(relEl.style, {
            fontSize: `${cfg.timeSize}px`,
            fontWeight: 'inherit',
            color: colors.timePillColor,
            padding: isPill ? '2px 8px' : '0',
            borderRadius: isPill ? '999px' : '0',
            background: isPill ? colors.timePillBg : 'transparent',
            fontVariantNumeric: 'tabular-nums',
            whiteSpace: 'nowrap'
        });
        const trailSlot = document.createElement('div');
        Object.assign(trailSlot.style, { display: 'none' });
        const pagerEl = document.createElement('span');
        Object.assign(pagerEl.style, {
            fontSize: `${Math.max(9, cfg.badgeSize)}px`,
            color: colors.upcomingMetaColor,
            fontVariantNumeric: 'tabular-nums',
            whiteSpace: 'nowrap'
        });
        rightCol.append(relEl, trailSlot, pagerEl);

        const artSlot = document.createElement('div');
        Object.assign(artSlot.style, { flex: 'none', display: 'none' });

        let beat1El = relEl;
        if (isStackedStrip) {
            const topBar = document.createElement('div');
            Object.assign(topBar.style, { display: 'flex', alignItems: 'center', justifyContent: flexAlign, gap: '8px', width: '100%' });
            if (cfg.showNowBadge) topBar.append(tag);
            topBar.append(rightCol);
            beat1El = topBar;
            const stackedWrap = document.createElement('div');
            Object.assign(stackedWrap.style, { display: 'flex', flexDirection: 'column', alignItems: flexAlign, gap: '4px', flex: '1', minWidth: '0', width: '100%' });
            stackedWrap.append(headerSlot, topBar, content);
            if (shouldShowArt(cfg, false) && cfg.artPosition !== 'background') {
                strip.style.flexDirection = cfg.artPosition === 'right' ? 'row-reverse' : 'row';
                strip.style.alignItems = 'center';
                strip.style.gap = '12px';
                strip.append(artSlot, stackedWrap);
            } else {
                strip.append(stackedWrap);
            }
        } else if (cfg.artPosition === 'right') {
            strip.append(tag, content, rightCol, artSlot);
        } else {
            strip.append(artSlot, tag, content, rightCol);
        }
        card.append(strip);

        let rotIdx = 0;
        const paintTimeOnly = () => {
            const cur = pool[rotIdx];
            if (!cur) { relEl.textContent = ''; relEl.style.display = 'none'; return false; }
            const isNowItem = scheduleCurrent && cur.id === scheduleCurrent.id && !cur.isUpNext;
            if (isNowItem) {
                if (cfg.currentTimeMode === 'hidden') {
                    relEl.textContent = '';
                    relEl.style.display = 'none';
                    return false;
                }
                const cEl = makeCurrentTimeEl(cur);
                relEl.textContent = cEl ? cEl.textContent : '';
                relEl.style.display = relEl.textContent ? 'inline-block' : 'none';
                return Boolean(relEl.textContent);
            }
            if (cfg.showRelativeTime && cur.expectedStartMs) {
                const mode = cfg.relativeTimeStyle === 'pill' ? 'prefix' : cfg.relativeTimeStyle;
                relEl.textContent = formatScheduleTimeValue(cur.expectedStartMs, {
                    style: mode,
                    countdownActive,
                    countdownReference,
                    soonLabel: effectiveSoonLabel,
                    soonThresholdMin: effectiveSoonThresholdMin,
                    relativePrefix: effectiveRelativePrefix
                });
                relEl.style.display = relEl.textContent ? 'inline-block' : 'none';
                return Boolean(relEl.textContent);
            }
            if (cfg.showDuration && cur.durationMin > 0) {
                relEl.textContent = `${cur.durationMin}m`;
                relEl.style.display = 'inline-block';
                return true;
            }
            relEl.textContent = '';
            relEl.style.display = 'none';
            return false;
        };

        const restartChoreoClasses = hasBeat1 => {
            if (!isChoreo) return;
            const sec = Math.max(3, Number(cfg.rotateSeconds) || 12);
            const timeDur = Math.min(1.85, Math.max(0.85, sec * 0.24));
            const titleDelay = hasBeat1 ? Math.min(0.85, Math.max(0.35, sec * 0.11)) : 0;
            const titleDur = Math.min(1.5, Math.max(0.7, sec * 0.2));
            const metaDelay = hasBeat1 ? Math.min(1.5, Math.max(0.65, sec * 0.19)) : Math.min(0.5, sec * 0.09);

            strip.style.setProperty('--tl-time-dur', `${timeDur.toFixed(2)}s`);
            strip.style.setProperty('--tl-title-dur', `${titleDur.toFixed(2)}s`);
            strip.style.setProperty('--tl-title-delay', `${titleDelay.toFixed(2)}s`);
            strip.style.setProperty('--tl-meta-delay', `${metaDelay.toFixed(2)}s`);
            strip.style.setProperty('--tl-zoom-scale', isStackedStrip ? '1.85' : '1.32');
            strip.style.setProperty('--tl-zoom-y', isStackedStrip ? '12px' : '0px');
            strip.style.setProperty('--tl-title-scale', isStackedStrip ? '1.16' : '1.08');
            strip.style.setProperty('--tl-time-origin', isStackedStrip ? `${cfg.align} center` : 'right center');
            strip.style.setProperty('--tl-title-origin', `${cfg.align} center`);

            beat1El.classList.remove('sp-tl-anim-time');
            titleEl.classList.remove('sp-tl-anim-title');
            metaWrap.classList.remove('sp-tl-anim-meta');
            footerSlot.classList.remove('sp-tl-anim-meta');
            void strip.offsetWidth;
            if (hasBeat1) beat1El.classList.add('sp-tl-anim-time');
            titleEl.classList.add('sp-tl-anim-title');
            metaWrap.classList.add('sp-tl-anim-meta');
            if (footerSlot.style.display !== 'none') footerSlot.classList.add('sp-tl-anim-meta');
        };

        const paintSlide = (animate = false) => {
            const cur = pool[rotIdx];
            if (!cur) {
                tag.textContent = cfg.upNextLabel || 'UP NEXT';
                titleEl.textContent = 'Schedule Clear';
                metaWrap.innerHTML = '';
                headerSlot.innerHTML = '';
                footerSlot.innerHTML = '';
                relEl.textContent = '';
                pagerEl.textContent = '';
                return;
            }
            const apply = () => {
                const isNowItem = scheduleCurrent && cur.id === scheduleCurrent.id && !cur.isUpNext;
                tag.textContent = isNowItem
                    ? resolveCurrentBadgeText(cur)
                    : (cfg.showHeader && cfg.title ? expandVariables(cfg.title, status) : (cfg.upNextLabel || 'UP NEXT'));
                const zones = renderComposableZones(cur, cfg, {
                    isCurrent: isNowItem,
                    metaColor: colors.upcomingMetaColor,
                    palette,
                    status,
                    align: cfg.align
                });
                headerSlot.innerHTML = '';
                if (zones.headerEl) { headerSlot.append(zones.headerEl); headerSlot.style.display = 'block'; }
                else headerSlot.style.display = 'none';

                titleEl.innerHTML = '';
                titleEl.append(buildTitleRow(cur.title, zones.titleRowNodes, {
                    fontSize: cfg.currentTitleSize,
                    fontWeight: cfg.currentWeight,
                    color: colors.currentTitleColor,
                    align: cfg.align
                }));

                metaWrap.innerHTML = '';
                if (zones.mainEl) metaWrap.append(zones.mainEl);

                trailSlot.innerHTML = '';
                if (zones.trailingEl) { trailSlot.append(zones.trailingEl); trailSlot.style.display = 'block'; }
                else trailSlot.style.display = 'none';

                footerSlot.innerHTML = '';
                if (zones.footerEl) { footerSlot.append(zones.footerEl); footerSlot.style.display = 'block'; }
                else footerSlot.style.display = 'none';

                artSlot.innerHTML = '';
                if (shouldShowArt(cfg, isNowItem) && cur.coverArt && cfg.artPosition !== 'background') {
                    const thumb = createArtThumb(cur.coverArt, cfg, { isCurrent: isNowItem, palette });
                    if (thumb) { artSlot.append(thumb); artSlot.style.display = 'block'; }
                    else artSlot.style.display = 'none';
                } else {
                    artSlot.style.display = 'none';
                }
                pagerEl.textContent = cfg.showPager && pool.length > 1 ? `${rotIdx + 1}/${pool.length}` : '';
                const hasTimeText = paintTimeOnly();
                const hasBeat1 = isStackedStrip ? (hasTimeText || cfg.showNowBadge) : hasTimeText;
                strip.style.opacity = '1';
                content.style.opacity = '1';
                content.style.transform = 'translate(0, 0)';
                if (isChoreo) restartChoreoClasses(hasBeat1);
            };
            if (!animate || cfg.rotateTransition === 'none') {
                apply();
                return;
            }
            if (isChoreo) {
                strip.style.opacity = '0';
                const swapTimer = setTimeout(apply, 220);
                startCleanupBag.push(() => clearTimeout(swapTimer));
                return;
            }
            content.style.opacity = '0';
            if (cfg.rotateTransition === 'slide-up') content.style.transform = 'translateY(6px)';
            else if (cfg.rotateTransition === 'slide-left') content.style.transform = 'translateX(10px)';
            else content.style.transform = 'none';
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
            registerInterval(paintTimeOnly, 15000);
        }
    } else {
        // Horizontal, Vertical, and Compact Rundown layouts — with full 5-zone Blueprint, event filtering & Current vs Upcoming emphasis!
        const indexedSegs = segs.map((seg, idx) => ({
            seg,
            idx,
            isActive: isOntime ? Boolean(scheduleCurrent && seg.id === scheduleCurrent.id) : isSchedule ? idx === 0 && Boolean(scheduleCurrent && !scheduleCurrent.isUpNext) : idx === activeIdx,
            isDone: isOntime ? Boolean(seg._timelinePast) : isSchedule ? false : (completed.has(idx) && idx !== activeIdx)
        }));

        let filtered = indexedSegs;
        if (cfg.hideCompleted) {
            filtered = filtered.filter(x => !x.isDone);
        }
        if (cfg.eventWindow === 'upcoming-only') {
            filtered = filtered.filter(x => !x.isActive && !x.isDone && (isSchedule || x.idx > activeIdx));
            if (cfg.maxItems !== 0) filtered = filtered.slice(0, cfg.maxItems);
        } else if (cfg.eventWindow === 'current-upcoming') {
            filtered = filtered.filter(x => x.isActive || (!x.isDone && (isSchedule || x.idx >= activeIdx)));
            if (cfg.maxItems !== 0) filtered = filtered.slice(0, cfg.maxItems + (showCurrentCard ? 1 : 0));
        } else if (cfg.maxItems !== 0 && filtered.length > cfg.maxItems) {
            const curPos = Math.max(0, filtered.findIndex(x => x.isActive));
            const start = Math.max(0, Math.min(filtered.length - cfg.maxItems, curPos - Math.floor(cfg.maxItems / 3)));
            filtered = filtered.slice(start, start + cfg.maxItems);
        }

        if (!showCurrentCard) {
            filtered = filtered.filter(x => !x.isActive);
        }

        if (cfg.showHeader && cfg.title) {
            const head = document.createElement('div');
            Object.assign(head.style, {
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                fontSize: `${cfg.headerSize}px`,
                fontWeight: 'inherit',
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                color: colors.headerColor
            });
            const pct = segs.length ? Math.round((completed.size / segs.length) * 100) : 0;
            const leftSpan = document.createElement('span');
            leftSpan.textContent = expandVariables(cfg.title, status);
            head.append(leftSpan);
            if (cfg.showProgress) {
                const rightSpan = document.createElement('span');
                rightSpan.textContent = `${Math.min(activeIdx + 1, segs.length)} / ${segs.length} · ${pct}%`;
                Object.assign(rightSpan.style, { color: colors.upcomingMetaColor, fontVariantNumeric: 'tabular-nums' });
                head.append(rightSpan);
            }
            card.append(head);
        }

        const list = document.createElement('div');
        const isHoriz = cfg.layout === 'horizontal';
        Object.assign(list.style, {
            display: 'grid',
            gridTemplateColumns: isHoriz ? `repeat(${Math.max(1, filtered.length)}, minmax(0, 1fr))` : '1fr',
            gap: !isHoriz && cfg.upcomingStyle === 'dividers' ? '0px' : `${cfg.itemGap}px`
        });

        let seenActive = false;
        filtered.forEach(({ seg, idx, isActive, isDone }, visIdx) => {
            const isFirstUpcoming = !isActive && !isDone && seenActive && cfg.currentBadgeMode === 'now-and-up-next';
            if (isActive) seenActive = true;

            const item = document.createElement('div');
            Object.assign(item.style, {
                display: 'flex',
                flexDirection: 'column',
                gap: '4px'
            });

            if (isActive) {
                applyCurrentItemStyle(item, cfg, colors, palette, { isHoriz });
            } else {
                applyUpcomingItemStyle(item, cfg, colors, palette, { idx: visIdx, total: filtered.length });
                if (isDone) item.style.opacity = String((Number(cfg.pastOpacity) || 48) / 100);
            }

            if (shouldShowArt(cfg, isActive) && seg.coverArt && cfg.artPosition === 'background') {
                attachBackgroundArt(item, seg.coverArt, cfg);
            }

            const zones = cfg.layout !== 'compact'
                ? renderComposableZones(seg, cfg, {
                    isCurrent: isActive,
                    metaColor: isActive ? colors.currentMetaColor : colors.upcomingMetaColor,
                    palette,
                    status,
                    align: cfg.align
                })
                : { headerEl: null, titleRowNodes: [], mainEl: null, trailingEl: null, footerEl: null };

            if (zones.headerEl) {
                zones.headerEl.style.position = 'relative';
                zones.headerEl.style.zIndex = '1';
                item.append(zones.headerEl);
            }

            const coreRow = document.createElement('div');
            Object.assign(coreRow.style, {
                display: 'flex',
                flexDirection: isHoriz ? 'column' : (cfg.align === 'right' ? 'row-reverse' : 'row'),
                alignItems: isHoriz ? flexAlign : 'center',
                gap: '8px',
                width: '100%',
                position: 'relative',
                zIndex: '1'
            });

            if ((isActive && cfg.showNowBadge) || (isFirstUpcoming && cfg.showNowBadge) || (!isActive && cfg.showNumbers)) {
                const badgeText = isDone ? 'DONE' : (isActive ? resolveCurrentBadgeText(seg) : (isFirstUpcoming ? (cfg.upNextLabel || 'UP NEXT') : String(idx + 1).padStart(2, '0')));
                const num = makeBadgeEl(badgeText, { subtle: !isActive });
                if (!isActive && !isFirstUpcoming) {
                    num.style.background = isDone ? `${palette.accentSecondary}33` : `${colors.upcomingMetaColor}22`;
                    num.style.color = isDone ? palette.accentSecondary : colors.upcomingMetaColor;
                }
                coreRow.append(num);
            }

            const thumb = (shouldShowArt(cfg, isActive) && seg.coverArt && cfg.artPosition !== 'background')
                ? createArtThumb(seg.coverArt, cfg, { isCurrent: isActive, palette })
                : null;
            if (thumb && cfg.artPosition === 'left') coreRow.append(thumb);

            const meta = document.createElement('div');
            Object.assign(meta.style, { display: 'flex', flexDirection: 'column', alignItems: flexAlign, gap: '2px', flex: '1', minWidth: '0' });
            const titleRow = buildTitleRow(seg.title, zones.titleRowNodes, {
                fontSize: isActive ? cfg.currentTitleSize : cfg.upcomingTitleSize,
                fontWeight: isActive ? cfg.currentWeight : cfg.upcomingWeight,
                color: isActive ? colors.currentTitleColor : colors.upcomingTitleColor,
                align: cfg.align
            });
            if (isDone && titleRow.firstChild) titleRow.firstChild.style.textDecoration = 'line-through';
            meta.append(titleRow);
            if (zones.mainEl) meta.append(zones.mainEl);
            coreRow.append(meta);

            const timeEl = isActive ? makeCurrentTimeEl(seg) : makeTimeChip(seg, cfg.relativeTimeStyle);
            if (timeEl || zones.trailingEl) {
                const trailCol = document.createElement('div');
                Object.assign(trailCol.style, { display: 'flex', flexDirection: 'column', alignItems: isHoriz ? flexAlign : 'flex-end', gap: '3px', flex: 'none' });
                if (timeEl) trailCol.append(timeEl);
                if (zones.trailingEl) trailCol.append(zones.trailingEl);
                coreRow.append(trailCol);
            }
            if (thumb && cfg.artPosition === 'right') coreRow.append(thumb);
            item.append(coreRow);

            if (zones.footerEl) {
                zones.footerEl.style.position = 'relative';
                zones.footerEl.style.zIndex = '1';
                item.append(zones.footerEl);
            }

            list.append(item);
        });

        card.append(list);

        if (countdownActive && relTimeNodes.length) {
            registerInterval(() => relTimeNodes.forEach(fn => fn()), 15000);
        }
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
