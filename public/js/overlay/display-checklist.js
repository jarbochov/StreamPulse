import {
    normalizeDisplayChecklist,
    resolveChecklistItems
} from '../../../shared/display-checklist.cjs';
import { fitWhenSized } from './fit.js';
import { resolveColorToken } from './variables.js';
import { loadGoogleFont } from './fonts.js';
import { applyDisplayBorderEffects, applyLegacyDisplaySurface } from './styles.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function ensureChecklistStyles() {
    if (typeof document === 'undefined' || document.getElementById('sp-checklist-display-styles')) return;
    const style = document.createElement('style');
    style.id = 'sp-checklist-display-styles';
    style.textContent = `
@keyframes sp-checklist-check-pop {
    0% { transform: scale(0.6); opacity: 0.35; }
    65% { transform: scale(1.18); opacity: 1; }
    100% { transform: scale(1); opacity: 1; }
}
.sp-display-checklist .sp-checklist-check.is-fresh {
    animation: sp-checklist-check-pop 260ms cubic-bezier(0.22, 1, 0.36, 1) both;
}
.sp-display-checklist .sp-checklist-bar-fill {
    transition: width 280ms cubic-bezier(0.22, 1, 0.36, 1), background-color 220ms ease;
}
.sp-display-checklist .sp-checklist-item {
    transition: background-color 180ms ease, border-color 180ms ease, opacity 180ms ease;
}
.sp-display-checklist[data-checklist-theme="modern"] .sp-checklist-card {
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.12), 0 10px 28px rgba(0, 0, 0, 0.34);
}
.sp-display-checklist[data-checklist-theme="esports"] .sp-checklist-card {
    box-shadow: inset 4px 0 0 var(--chk-accent, #38bdf8), 0 10px 28px rgba(0, 0, 0, 0.45);
}
.sp-display-checklist[data-checklist-theme="esports"] .sp-checklist-title {
    letter-spacing: 0.1em;
    font-weight: inherit;
}
.sp-display-checklist[data-checklist-theme="sports"] .sp-checklist-card {
    background-image: linear-gradient(180deg, rgba(255, 255, 255, 0.08) 0%, rgba(255, 255, 255, 0) 45%, rgba(0, 0, 0, 0.22) 100%);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.16), 0 8px 22px rgba(0, 0, 0, 0.38);
}
.sp-display-checklist[data-checklist-theme="arcade"] .sp-checklist-card {
    box-shadow: 0 0 14px color-mix(in srgb, var(--chk-accent, #e879f9) 34%, transparent), inset 0 0 12px color-mix(in srgb, var(--chk-accent, #e879f9) 14%, transparent);
}
.sp-display-checklist[data-checklist-theme="arcade"] .sp-checklist-title {
    text-shadow: 0 0 8px color-mix(in srgb, var(--chk-accent, #e879f9) 55%, transparent);
}
.sp-display-checklist[data-checklist-theme="minimal"]:not([data-shared-surface="true"]) .sp-checklist-card {
    background: transparent !important;
    border: none !important;
    box-shadow: none !important;
}
.sp-display-checklist[data-checklist-theme="minimal"] .sp-checklist-title,
.sp-display-checklist[data-checklist-theme="minimal"] .sp-checklist-label {
    text-shadow: 0 2px 6px rgba(0, 0, 0, 0.85), 0 0 2px rgba(0, 0, 0, 0.9);
}
.sp-display-checklist[data-checklist-theme="cozy"] .sp-checklist-card {
    box-shadow: inset 0 1px 0 rgba(255, 228, 230, 0.14), 0 10px 24px rgba(15, 5, 22, 0.42);
}
.sp-display-checklist .sp-checklist-item.is-active {
    box-shadow: inset 3px 0 0 var(--chk-accent, #38bdf8);
}
.sp-display-checklist[data-checklist-animate="false"] .sp-checklist-bar-fill,
.sp-display-checklist[data-checklist-animate="false"] .sp-checklist-item,
.sp-display-checklist[data-checklist-animate="false"] .sp-checklist-check.is-fresh,
html.sp-fx-paused .sp-display-checklist .sp-checklist-check.is-fresh,
html.sp-fx-paused .sp-display-checklist .sp-checklist-bar-fill {
    animation: none !important;
    transition: none !important;
}
@media (prefers-reduced-motion: reduce) {
    .sp-display-checklist .sp-checklist-check.is-fresh,
    .sp-display-checklist .sp-checklist-bar-fill,
    .sp-display-checklist .sp-checklist-item {
        animation: none !important;
        transition: none !important;
    }
}`;
    document.head.appendChild(style);
}

function resolveColor(raw, fallback, status, member = null) {
    if (!raw) return fallback;
    const str = String(raw).trim();
    if (member) {
        const m = /^\{\{member\.([a-z0-9_-]+)\}\}$/i.exec(str);
        if (m) return String(member.values?.[m[1]] ?? member[m[1]] ?? '').trim() || fallback;
    }
    if (!str.includes('{{') && !str.startsWith('@')) return str;
    return resolveColorToken(str, status, {}, member) || fallback;
}

function svgEl(tag, attrs = {}) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
        if (v !== undefined && v !== null) node.setAttribute(k, String(v));
    }
    return node;
}

function createCheckIcon(style, done, active, colors, size, fresh) {
    const svg = svgEl('svg', {
        viewBox: '0 0 24 24',
        width: size,
        height: size,
        fill: 'none',
        'aria-hidden': 'true',
        class: `sp-checklist-check${fresh ? ' is-fresh' : ''}`
    });
    svg.style.display = 'block';
    svg.style.flex = 'none';

    const strokeColor = done ? colors.doneColor : (active ? colors.accentColor : colors.mutedStroke);

    if (style === 'box') {
        svg.appendChild(svgEl('rect', {
            x: 3,
            y: 3,
            width: 18,
            height: 18,
            rx: 4,
            fill: done ? colors.doneColor : 'none',
            stroke: strokeColor,
            'stroke-width': 2
        }));
        if (done) {
            svg.appendChild(svgEl('path', {
                d: 'M7.5 12.2l3 3 6-6.4',
                stroke: '#090d16',
                'stroke-width': 2.5,
                'stroke-linecap': 'round',
                'stroke-linejoin': 'round'
            }));
        }
        return svg;
    }

    if (style === 'circle') {
        svg.appendChild(svgEl('circle', {
            cx: 12,
            cy: 12,
            r: 9,
            fill: done ? colors.doneColor : 'none',
            stroke: strokeColor,
            'stroke-width': 2
        }));
        if (done) {
            svg.appendChild(svgEl('path', {
                d: 'M7.8 12.2l2.8 2.8 5.6-6',
                stroke: '#090d16',
                'stroke-width': 2.4,
                'stroke-linecap': 'round',
                'stroke-linejoin': 'round'
            }));
        }
        return svg;
    }

    if (style === 'dot') {
        svg.appendChild(svgEl('circle', {
            cx: 12,
            cy: 12,
            r: 8.5,
            fill: 'none',
            stroke: strokeColor,
            'stroke-width': 2,
            opacity: done || active ? 0.95 : 0.65
        }));
        if (done || active) {
            svg.appendChild(svgEl('circle', {
                cx: 12,
                cy: 12,
                r: done ? 4.8 : 3.4,
                fill: done ? colors.doneColor : colors.accentColor
            }));
        }
        return svg;
    }

    // Default: 'check'
    if (done) {
        svg.appendChild(svgEl('path', {
            d: 'M4.5 12.5l5 5 10-11',
            stroke: colors.doneColor,
            'stroke-width': 2.8,
            'stroke-linecap': 'round',
            'stroke-linejoin': 'round'
        }));
    } else {
        svg.appendChild(svgEl('circle', {
            cx: 12,
            cy: 12,
            r: 7.5,
            fill: 'none',
            stroke: strokeColor,
            'stroke-width': 1.8,
            'stroke-dasharray': active ? '' : '3 3',
            opacity: active ? 0.9 : 0.55
        }));
    }
    return svg;
}

export function renderDisplayChecklist(host, element, status = {}, definition) {
    ensureChecklistStyles();
    const cfg = normalizeDisplayChecklist(definition?.checklist);
    const binding = element?.display || {};
    const resolved = resolveChecklistItems(definition, binding, status);

    const prevDone = host._checklistPrevDone instanceof Set ? host._checklistPrevDone : new Set();
    const nextDone = new Set(resolved.items.filter(item => item.done).map(item => item.index));

    const bg = resolveColor(cfg.background, '#0f172ad9', status);
    const itemBg = resolveColor(cfg.itemBackground, '#1e293b99', status);
    const doneBg = resolveColor(cfg.doneBackground, '#22c55e1f', status);
    const activeBg = resolveColor(cfg.activeBackground, '#38bdf826', status);
    const accentColor = resolveColor(cfg.accentColor, '#38bdf8', status);
    const doneColor = resolveColor(cfg.doneColor, '#22c55e', status);
    const textColor = resolveColor(cfg.textColor, '#f8fafc', status);
    const doneTextColor = resolveColor(cfg.doneTextColor, '#94a3b8', status);
    const borderColor = resolveColor(cfg.borderColor, '#ffffff24', status);

    const fontRaw = String(cfg.fontFamily || 'sans-serif').trim();
    const fontFamily = (fontRaw.includes('{{') || fontRaw.startsWith('@'))
        ? (resolveColorToken(fontRaw, status, {}) || 'sans-serif')
        : fontRaw;
    if (typeof loadGoogleFont === 'function' && fontFamily && !/^(sans-serif|serif|monospace|system-ui|inherit)$/i.test(fontFamily)) {
        loadGoogleFont(fontFamily);
    }

    const root = document.createElement('div');
    root.className = 'sp-variable-display sp-display-checklist';
    root.dataset.checklistTheme = cfg.theme;
    root.dataset.sharedSurface = String(Boolean(cfg.bgMode));
    root.dataset.checklistAnimate = String(cfg.animate !== false);
    root.dataset.doneCount = String(resolved.doneCount);
    root.dataset.totalCount = String(resolved.totalCount);
    root.style.setProperty('--chk-accent', accentColor);
    root.style.setProperty('--chk-done', doneColor);
    Object.assign(root.style, {
        width: '100%',
        height: '100%',
        padding: '4px',
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        fontFamily
    });

    const card = document.createElement('div');
    card.className = 'sp-checklist-card';
    Object.assign(card.style, {
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        gap: `${Math.max(6, Math.round(cfg.itemGap * 1.1))}px`,
        padding: `${cfg.padding}px`,
        background: bg,
        border: cfg.borderWidth > 0 ? `${cfg.borderWidth}px solid ${borderColor}` : 'none',
        borderRadius: `${cfg.radius}px`,
        boxSizing: 'border-box',
        overflow: 'hidden'
    });
    const textOnly = applyLegacyDisplaySurface(card, cfg, (value, fallback) => resolveColor(value, fallback, status));
    applyDisplayBorderEffects(card, definition.checklist || cfg, { borderWidth: cfg.borderWidth, borderColor, borderRadius: cfg.radius });

    const showTitle = cfg.showHeader && Boolean(resolved.title);
    const showTopRow = showTitle || cfg.showCounter;
    if (showTopRow) {
        const header = document.createElement('div');
        header.className = 'sp-checklist-header';
        Object.assign(header.style, {
            display: 'flex',
            alignItems: 'center',
            justifyContent: showTitle ? 'space-between' : 'flex-end',
            gap: '10px',
            flex: 'none'
        });

        if (showTitle) {
            const titleEl = document.createElement('div');
            titleEl.className = 'sp-checklist-title';
            titleEl.textContent = resolved.title;
            Object.assign(titleEl.style, {
                color: textColor,
                fontWeight: 'inherit',
                fontSize: `calc(${Math.max(11, Math.round(cfg.fontSize * 1.05))}px * var(--fit, 1))`,
                letterSpacing: '0.07em',
                textTransform: 'uppercase',
                lineHeight: '1.2',
                minWidth: '0',
                overflowWrap: 'anywhere'
            });
            header.appendChild(titleEl);
        }

        if (cfg.showCounter) {
            const counter = document.createElement('span');
            counter.className = 'sp-checklist-counter';
            counter.textContent = `${resolved.doneCount} / ${resolved.totalCount}`;
            const allDone = resolved.totalCount > 0 && resolved.doneCount === resolved.totalCount;
            const pillAccent = allDone ? doneColor : accentColor;
            Object.assign(counter.style, {
                flex: 'none',
                padding: '2px 9px',
                borderRadius: '999px',
                fontSize: `${Math.max(10, Math.round(cfg.fontSize * 0.82))}px`,
                fontWeight: 'inherit',
                fontVariantNumeric: 'tabular-nums',
                lineHeight: '1.35',
                color: pillAccent,
                background: textOnly ? 'transparent' : `color-mix(in srgb, ${pillAccent} 16%, transparent)`,
                border: textOnly ? 'none' : `1px solid color-mix(in srgb, ${pillAccent} 42%, transparent)`
            });
            header.appendChild(counter);
        }

        card.appendChild(header);
    }

    if (cfg.showProgressBar) {
        const track = document.createElement('div');
        track.className = 'sp-checklist-bar-track';
        Object.assign(track.style, {
            width: '100%',
            height: `${Math.max(4, Math.round(cfg.fontSize * 0.42))}px`,
            borderRadius: '999px',
            background: 'rgba(255, 255, 255, 0.12)',
            overflow: 'hidden',
            flex: 'none'
        });

        const fill = document.createElement('div');
        fill.className = 'sp-checklist-bar-fill';
        const isComplete = resolved.totalCount > 0 && resolved.doneCount === resolved.totalCount;
        Object.assign(fill.style, {
            width: `${resolved.percent}%`,
            height: '100%',
            borderRadius: '999px',
            background: isComplete ? doneColor : accentColor
        });
        track.appendChild(fill);
        card.appendChild(track);
    }

    const list = document.createElement('div');
    list.className = 'sp-checklist-list';
    Object.assign(list.style, {
        flex: '1',
        minHeight: '0',
        display: 'flex',
        flexDirection: 'column',
        gap: `${cfg.itemGap}px`,
        overflow: 'hidden'
    });

    const visibleItems = cfg.hideCompleted
        ? resolved.items.filter(item => !item.done)
        : resolved.items;

    const iconSize = Math.max(14, Math.min(28, Math.round(cfg.fontSize * 1.25)));
    const itemRadius = Math.max(3, Math.round(cfg.radius * 0.65));

    if (!visibleItems.length) {
        const empty = document.createElement('div');
        empty.className = 'sp-checklist-empty';
        Object.assign(empty.style, {
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: `${Math.max(6, Math.round(cfg.padding * 0.6))}px ${Math.max(8, Math.round(cfg.padding * 0.75))}px`,
            borderRadius: `${itemRadius}px`,
            background: textOnly ? 'transparent' : resolved.totalCount > 0 ? doneBg : itemBg,
            color: resolved.totalCount > 0 ? doneColor : doneTextColor,
            fontSize: `${cfg.fontSize}px`,
            fontWeight: 'inherit'
        });
        if (resolved.totalCount > 0) {
            empty.appendChild(createCheckIcon('circle', true, false, { accentColor, doneColor, mutedStroke: doneTextColor }, iconSize, false));
            const msg = document.createElement('span');
            msg.textContent = 'All objectives complete';
            empty.appendChild(msg);
        } else {
            empty.textContent = 'No objectives configured';
        }
        list.appendChild(empty);
    } else {
        for (const item of visibleItems) {
            const isActive = item.active && cfg.highlightActive;
            const itemAccent = resolveColor(cfg.accentColor, accentColor, status, item.entry || null);
            const itemDoneColor = resolveColor(cfg.doneColor, doneColor, status, item.entry || null);

            const row = document.createElement('div');
            row.className = `sp-checklist-item${item.done ? ' is-done' : ''}${isActive ? ' is-active' : ''}`;
            row.dataset.checklistItem = String(item.index);
            row.dataset.done = String(item.done);
            if (itemAccent !== accentColor) row.style.setProperty('--chk-accent', itemAccent);

            const rowBg = item.done ? doneBg : (isActive ? activeBg : itemBg);
            const rowBorder = isActive
                ? `color-mix(in srgb, ${itemAccent} 55%, transparent)`
                : (item.done ? `color-mix(in srgb, ${itemDoneColor} 35%, transparent)` : borderColor);

            Object.assign(row.style, {
                display: 'flex',
                alignItems: 'center',
                gap: `${Math.max(8, Math.round(cfg.fontSize * 0.65))}px`,
                padding: `${Math.max(5, Math.round(cfg.fontSize * 0.48))}px ${Math.max(8, Math.round(cfg.fontSize * 0.72))}px`,
                borderRadius: `${itemRadius}px`,
                background: textOnly ? 'transparent' : rowBg,
                border: cfg.borderWidth > 0 ? `${Math.min(2, cfg.borderWidth)}px solid ${rowBorder}` : 'none',
                boxSizing: 'border-box',
                minWidth: '0',
                flex: 'none'
            });

            const fresh = cfg.animate !== false && item.done && !prevDone.has(item.index);
            const icon = createCheckIcon(
                cfg.checkStyle,
                item.done,
                isActive,
                { accentColor: itemAccent, doneColor: itemDoneColor, mutedStroke: doneTextColor },
                iconSize,
                fresh
            );
            row.appendChild(icon);

            const label = document.createElement('span');
            label.className = 'sp-checklist-label';
            label.textContent = item.label;
            Object.assign(label.style, {
                flex: '1',
                minWidth: '0',
                color: item.done ? doneTextColor : textColor,
                fontSize: `calc(${cfg.fontSize}px * var(--fit, 1))`,
                fontWeight: 'inherit',
                lineHeight: '1.25',
                textDecoration: item.done && cfg.strikeDone ? 'line-through' : 'none',
                opacity: item.done ? '0.82' : '1',
                overflowWrap: 'break-word',
                wordBreak: 'break-word'
            });
            row.appendChild(label);

            list.appendChild(row);
        }
    }

    host._checklistPrevDone = nextDone;
    card.appendChild(list);
    root.appendChild(card);
    host.appendChild(root);
    const text = root.querySelectorAll('.sp-checklist-title, .sp-checklist-label');
    if (text.length) fitWhenSized(root, () => [{ box: list, text, min: 0.5 }]);
    return true;
}
