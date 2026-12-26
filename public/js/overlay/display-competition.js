import {
    normalizeKpiStrip,
    normalizeLeaderboard,
    normalizeScoreBug
} from '../../../shared/display-competition.cjs';
import { filterSetEntriesByScope, formatDisplaySetText } from '../../../shared/display-source.cjs';
import { formatBoundSetText } from '../../../shared/variable-set-items.cjs';
import { formatAnimatedNumber, parseFormattedNumber } from '../../../shared/number-anim.cjs';
import { applyBroadcastSurface, resolveBroadcastColor } from './display-broadcast.js';
import { applyNumberAnimation } from './number-anim.js';
import { expandVariables, formatDuration } from './variables.js';

// ============================================================
// 4. AUTO-SORTED LEADERBOARD / STANDINGS
// ============================================================
export function renderDisplayLeaderboard(host, element, status, definition) {
    const cfg = normalizeLeaderboard(definition.leaderboard);
    const set = (status.variableSets || []).find(s => s.id === cfg.setId);
    const numField = cfg.scoreField || (set?.fields || []).find(f => f.type === 'number' || f.type === 'counter')?.key || '';

    let rows = [];
    if (set?.roster?.length) {
        const binding = element?.display || {};
        rows = filterSetEntriesByScope(set, binding.rows || cfg.rowScope || 'all', binding, status.variableSets).map(e => ({
            id: e.id,
            label: formatDisplaySetText(definition, 'label', status.variableSets, set, e, '$label', e.label || e.id),
            score: Number(e.values?.[numField]) || 0,
            subtitle: cfg.subtitleField ? formatDisplaySetText(definition, 'subtitle', status.variableSets, set, e, cfg.subtitleField, String(e.values?.[cfg.subtitleField] ?? '')) : '',
            avatar: cfg.avatarField ? String(e.values?.[cfg.avatarField] ?? '') : ''
        }));
    } else {
        rows = [
            { id: 's1', label: 'Vanguard', score: 2450, subtitle: 'Team Alpha', avatar: '' },
            { id: 's2', label: 'Nova', score: 2180, subtitle: 'Team Echo', avatar: '' },
            { id: 's3', label: 'Stryker', score: 1890, subtitle: 'Team Apex', avatar: '' },
            { id: 's4', label: 'Cipher', score: 1520, subtitle: 'Team Zero', avatar: '' }
        ];
    }
    rows.sort((a, b) => (cfg.sortDir === 'asc' ? a.score - b.score : b.score - a.score));
    rows = rows.slice(0, cfg.maxRows);
    const maxScore = Math.max(1, ...rows.map(r => Math.abs(r.score)));

    const root = document.createElement('div');
    root.className = 'sp-variable-display sp-bc-root';

    const card = document.createElement('div');
    card.className = 'sp-bc-card';
    Object.assign(card.style, { display: 'flex', flexDirection: 'column', gap: `${cfg.rowGap}px` });
    const palette = applyBroadcastSurface(card, cfg.style, status);

    if (cfg.showHeader && cfg.title) {
        const head = document.createElement('div');
        Object.assign(head.style, {
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingBottom: palette.hasBorder ? '8px' : '4px',
            borderBottom: palette.hasBorder ? `1px solid ${palette.borderColor}` : 'none',
            fontSize: `${Math.round(cfg.fontSize * 0.95)}px`,
            fontWeight: 'inherit',
            letterSpacing: '0.07em',
            textTransform: 'uppercase',
            color: palette.accent
        });
        head.textContent = expandVariables(cfg.title, status);
        card.append(head);
    }

    const rankColors = [cfg.goldColor, cfg.silverColor, cfg.bronzeColor];
    let listStartIdx = 0;
    if (cfg.layout === 'podium' && rows.length >= 2) {
        const podiumWrap = document.createElement('div');
        Object.assign(podiumWrap.style, { display: 'grid', gridTemplateColumns: rows.length >= 3 ? '1fr 1.15fr 1fr' : '1fr 1fr', alignItems: 'end', gap: '8px', marginBottom: '4px' });
        const order = rows.length >= 3 ? [1, 0, 2] : [0, 1];
        for (const rIdx of order) {
            const row = rows[rIdx];
            const topColor = rankColors[rIdx] || palette.accent;
            const pod = document.createElement('div');
            Object.assign(pod.style, {
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '4px',
                padding: rIdx === 0 ? '14px 8px' : '10px 8px',
                borderRadius: `${Math.max(6, cfg.style.radius - 2)}px`,
                background: palette.surface,
                borderTop: `3px solid ${topColor}`,
                textAlign: 'center'
            });
            pod.innerHTML = `<span style="font-size:11px;font-weight:inherit;color:${topColor};">#${rIdx + 1}</span>`;
            const nm = document.createElement('span');
            nm.textContent = row.label;
            Object.assign(nm.style, { fontSize: `${cfg.fontSize}px`, fontWeight: 'inherit', wordBreak: 'break-word' });
            const sc = document.createElement('span');
            sc.textContent = `${cfg.scorePrefix}${row.score}${cfg.scoreSuffix}`;
            Object.assign(sc.style, { fontSize: `${Math.max(12, cfg.fontSize - 1)}px`, fontWeight: 'inherit', color: topColor, fontVariantNumeric: 'tabular-nums' });
            pod.append(nm, sc);
            podiumWrap.append(pod);
        }
        card.append(podiumWrap);
        listStartIdx = Math.min(3, rows.length);
    }
    rows.slice(listStartIdx).forEach((row, offset) => {
        const idx = listStartIdx + offset;
        const rEl = document.createElement('div');
        const topColor = cfg.highlightTop3 && idx < 3 ? rankColors[idx] : palette.accent;
        Object.assign(rEl.style, {
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: cfg.layout === 'compact' ? '6px 10px' : '9px 12px',
            borderRadius: `${Math.max(4, cfg.style.radius - 4)}px`,
            background: palette.surface,
            overflow: 'hidden'
        });

        if (cfg.showBar && cfg.layout !== 'table') {
            const fill = document.createElement('div');
            fill.setAttribute('aria-hidden', 'true');
            const pct = Math.max(4, Math.min(100, Math.round((Math.abs(row.score) / maxScore) * 100)));
            Object.assign(fill.style, {
                position: 'absolute',
                inset: '0 auto 0 0',
                width: `${pct}%`,
                background: `linear-gradient(90deg, ${topColor}33, ${topColor}14)`,
                transition: 'width 420ms cubic-bezier(0.22, 1, 0.36, 1)',
                pointerEvents: 'none'
            });
            rEl.append(fill);
        }

        if (cfg.showRank) {
            const rk = document.createElement('span');
            rk.textContent = `#${idx + 1}`;
            Object.assign(rk.style, {
                position: 'relative',
                minWidth: '28px',
                textAlign: 'center',
                fontWeight: 'inherit',
                fontSize: `${Math.max(11, cfg.fontSize - 1)}px`,
                color: cfg.highlightTop3 && idx < 3 ? topColor : palette.muted,
                fontVariantNumeric: 'tabular-nums'
            });
            rEl.append(rk);
        }

        if (cfg.showAvatar && row.avatar) {
            const img = document.createElement('img');
            img.src = row.avatar;
            img.alt = '';
            img.referrerPolicy = 'no-referrer';
            Object.assign(img.style, { position: 'relative', width: '28px', height: '28px', borderRadius: '999px', objectFit: 'cover', flex: 'none' });
            rEl.append(img);
        }

        const nameWrap = document.createElement('div');
        Object.assign(nameWrap.style, { position: 'relative', display: 'flex', flexDirection: 'column', flex: '1', minWidth: '0' });
        const nm = document.createElement('span');
        nm.textContent = row.label;
        Object.assign(nm.style, { fontSize: `${cfg.fontSize}px`, fontWeight: String(cfg.style.fontWeight || '400'), wordBreak: 'break-word' });
        nameWrap.append(nm);
        if (row.subtitle) {
            const sub = document.createElement('span');
            sub.textContent = row.subtitle;
            Object.assign(sub.style, { fontSize: `${Math.max(10, cfg.fontSize - 3)}px`, color: palette.muted });
            nameWrap.append(sub);
        }
        rEl.append(nameWrap);

        const sc = document.createElement('span');
        sc.textContent = `${cfg.scorePrefix}${row.score}${cfg.scoreSuffix}`;
        Object.assign(sc.style, {
            position: 'relative',
            fontSize: `${cfg.fontSize}px`,
            fontWeight: 'inherit',
            fontVariantNumeric: 'tabular-nums',
            color: cfg.highlightTop3 && idx === 0 ? topColor : palette.color,
            whiteSpace: 'nowrap'
        });
        rEl.append(sc);
        card.append(rEl);
    });

    root.append(card);
    host.append(root);
    return true;
}

// ============================================================
// 5. BROADCAST SCORE BUG / MATCH HUD
// ============================================================
function readVar(status, name, fallback) {
    if (!name) return fallback;
    const found = (status.customVars || []).find(v => v.name === name);
    return found != null && found.value !== '' ? found.value : fallback;
}

export function renderDisplayScoreBug(host, element, status, definition) {
    const cfg = normalizeScoreBug(definition.scoreBug);
    const live = status?.broadcastState?.[definition.id] || {};
    const swapped = Boolean(live.swapped);

    const rawA = {
        ...cfg.sideA,
        name: cfg.sourceMode === 'variables' ? formatBoundSetText(definition, 'nameA', status, cfg.nameAVar, readVar(status, cfg.nameAVar, cfg.sideA.name)) : cfg.sideA.name,
        useVariableName: cfg.sourceMode === 'variables' && Boolean(definition.textFormats?.nameA),
        score: cfg.sourceMode === 'variables' ? Number(readVar(status, cfg.scoreAVar, cfg.sideA.score)) : (live.scoreA != null ? Number(live.scoreA) : cfg.sideA.score),
        series: live.seriesA != null ? Number(live.seriesA) : cfg.sideA.series
    };
    const rawB = {
        ...cfg.sideB,
        name: cfg.sourceMode === 'variables' ? formatBoundSetText(definition, 'nameB', status, cfg.nameBVar, readVar(status, cfg.nameBVar, cfg.sideB.name)) : cfg.sideB.name,
        useVariableName: cfg.sourceMode === 'variables' && Boolean(definition.textFormats?.nameB),
        score: cfg.sourceMode === 'variables' ? Number(readVar(status, cfg.scoreBVar, cfg.sideB.score)) : (live.scoreB != null ? Number(live.scoreB) : cfg.sideB.score),
        series: live.seriesB != null ? Number(live.seriesB) : cfg.sideB.series
    };
    const left = swapped ? rawB : rawA;
    const right = swapped ? rawA : rawB;
    const roundText = cfg.sourceMode === 'variables'
        ? formatBoundSetText(definition, 'round', status, cfg.roundVar, readVar(status, cfg.roundVar, cfg.roundLabel))
        : String(live.roundLabel != null ? live.roundLabel : cfg.roundLabel);
    const winPips = cfg.bestOf > 0 ? Math.ceil(cfg.bestOf / 2) : 0;

    const root = document.createElement('div');
    root.className = 'sp-variable-display sp-bc-root';

    const card = document.createElement('div');
    card.className = 'sp-bc-card';
    const isSplitHud = cfg.layout === 'split';
    Object.assign(card.style, {
        display: 'grid',
        gridTemplateColumns: cfg.layout === 'stacked' ? '1fr' : 'minmax(0,1fr) auto minmax(0,1fr)',
        alignItems: 'center',
        gap: isSplitHud ? '18px' : '10px'
    });
    const palette = applyBroadcastSurface(card, cfg.style, status);
    if (isSplitHud) {
        card.style.background = 'transparent';
        card.style.border = 'none';
        card.style.boxShadow = 'none';
    }

    const buildSide = (side, alignRight) => {
        const sColor = resolveBroadcastColor(side.color, palette.accent, status);
        const box = document.createElement('div');
        Object.assign(box.style, {
            display: 'flex',
            alignItems: 'center',
            flexDirection: alignRight ? 'row-reverse' : 'row',
            justifyContent: 'space-between',
            gap: '10px',
            padding: '8px 12px',
            borderRadius: `${Math.max(4, cfg.style.radius - 4)}px`,
            background: palette.surface,
            borderLeft: alignRight || (palette.isTransparent && !palette.hasBorder) ? 'none' : `4px solid ${sColor}`,
            borderRight: !alignRight || (palette.isTransparent && !palette.hasBorder) ? 'none' : `4px solid ${sColor}`
        });

        const info = document.createElement('div');
        Object.assign(info.style, { display: 'flex', alignItems: 'center', flexDirection: alignRight ? 'row-reverse' : 'row', gap: '8px', minWidth: '0' });
        if (cfg.showLogos && side.logo) {
            const img = document.createElement('img');
            img.src = side.logo;
            img.alt = '';
            img.referrerPolicy = 'no-referrer';
            Object.assign(img.style, { width: '28px', height: '28px', borderRadius: '6px', objectFit: 'contain', flex: 'none' });
            info.append(img);
        }
        const meta = document.createElement('div');
        Object.assign(meta.style, { display: 'flex', flexDirection: 'column', gap: '3px', alignItems: alignRight ? 'flex-end' : 'flex-start' });
        const nm = document.createElement('span');
        nm.textContent = cfg.layout === 'compact' && side.shortName && !side.useVariableName ? side.shortName : side.name;
        Object.assign(nm.style, { fontSize: `${Math.max(13, Math.round(cfg.fontSize * 0.82))}px`, fontWeight: String(cfg.style.fontWeight || '400'), letterSpacing: '0.03em' });
        meta.append(nm);
        if (cfg.showSeries && winPips > 0) {
            const pips = document.createElement('div');
            Object.assign(pips.style, { display: 'flex', gap: '4px' });
            for (let i = 0; i < winPips; i++) {
                const p = document.createElement('span');
                const filled = i < side.series;
                Object.assign(p.style, { width: '10px', height: '5px', borderRadius: '2px', background: filled ? sColor : `${palette.muted}44` });
                pips.append(p);
            }
            meta.append(pips);
        }
        info.append(meta);

        const sc = document.createElement('span');
        sc.textContent = String(side.score);
        Object.assign(sc.style, {
            fontSize: `${Math.round(cfg.fontSize * 1.25)}px`,
            fontWeight: 'inherit',
            fontVariantNumeric: 'tabular-nums',
            color: sColor,
            minWidth: '28px',
            textAlign: 'center'
        });
        box.append(info, sc);
        return box;
    };

    const center = document.createElement('div');
    Object.assign(center.style, { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '2px', padding: '0 6px' });
    if (cfg.showRound && roundText) {
        const rd = document.createElement('span');
        rd.textContent = expandVariables(roundText, status);
        Object.assign(rd.style, { fontSize: '11px', fontWeight: 'inherit', letterSpacing: '0.08em', textTransform: 'uppercase', color: palette.muted, whiteSpace: 'nowrap' });
        center.append(rd);
    }
    const vs = document.createElement('span');
    vs.textContent = 'VS';
    Object.assign(vs.style, { fontSize: '11px', fontWeight: 'inherit', color: palette.accent, opacity: '0.8' });
    center.append(vs);

    card.append(buildSide(left, false), center, buildSide(right, true));
    root.append(card);
    host.append(root);
    return true;
}

// ============================================================
// 6. LIVE STAT / KPI STRIP
// ============================================================
export function renderDisplayKpiStrip(host, element, status, definition) {
    const cfg = normalizeKpiStrip(definition.kpiStrip);
    const root = document.createElement('div');
    root.className = 'sp-variable-display sp-bc-root';

    const card = document.createElement('div');
    card.className = 'sp-bc-card';
    const isGrid = cfg.layout === 'grid';
    const isVert = cfg.layout === 'vertical';
    Object.assign(card.style, {
        display: 'grid',
        gridTemplateColumns: isVert ? '1fr' : isGrid ? `repeat(${cfg.columns}, minmax(0, 1fr))` : `repeat(${Math.max(1, cfg.items.length)}, minmax(0, 1fr))`,
        gap: cfg.dividers ? '0px' : '10px',
        alignItems: 'stretch'
    });
    const palette = applyBroadcastSurface(card, cfg.style, status);
    const liveState = status.broadcastState?.[definition.id] || {};
    const previewDelta = status.preview && Number.isFinite(Number(liveState.previewDelta)) ? Number(liveState.previewDelta) : 0;
    const numHistory = host._kpiNumAnimHistory instanceof Map ? host._kpiNumAnimHistory : (host._kpiNumAnimHistory = new Map());
    const prevTextMap = host._kpiPrevText instanceof Map ? host._kpiPrevText : (host._kpiPrevText = new Map());

    cfg.items.forEach((item, idx) => {
        let rawVal = item.valueTemplate || '0';
        if (item.sourceType === 'variable' && item.variableName) {
            const v = (status.customVars || []).find(x => x.name === item.variableName);
            rawVal = v ? formatBoundSetText(definition, `item_${item.id}`, status, item.variableName, v.value ?? '0') : '0';
        } else if (item.sourceType === 'timer' && item.timerId) {
            const t = status.timers?.[item.timerId];
            if (t) {
                const ms = t.kind === 'countdown' ? (t.remainingMs ?? 0) : (t.elapsedMs ?? 0);
                rawVal = formatDuration(Math.max(0, Math.round(ms / 1000)));
            } else {
                rawVal = '00:00';
            }
        } else {
            rawVal = expandVariables(rawVal, status);
        }

        let displayText = `${item.prefix}${rawVal}${item.suffix}`;
        if (previewDelta !== 0 && item.sourceType !== 'timer') {
            const parsed = parseFormattedNumber(displayText);
            if (parsed.hasNumber) {
                displayText = formatAnimatedNumber(parsed.value + previewDelta, parsed, cfg.numberAnim || {}).full;
            }
        }

        const cell = document.createElement('div');
        const cellAccent = item.accent ? resolveBroadcastColor(item.accent, palette.accent, status) : palette.accent;
        Object.assign(cell.style, {
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '4px',
            padding: '8px 12px',
            borderRadius: cfg.dividers ? '0' : `${Math.max(4, cfg.style.radius - 4)}px`,
            background: cfg.dividers ? 'transparent' : palette.surface,
            borderLeft: cfg.dividers && !isVert && idx > 0 ? `1px solid ${palette.borderColor}` : 'none',
            borderTop: cfg.dividers && isVert && idx > 0 ? `1px solid ${palette.borderColor}` : 'none',
            textAlign: 'center'
        });

        const valEl = document.createElement('div');
        Object.assign(valEl.style, {
            fontSize: `clamp(14px, ${cfg.valueSize}px, 8cqw)`,
            fontWeight: String(cfg.style.fontWeight || '400'),
            fontVariantNumeric: 'tabular-nums',
            color: item.accent ? cellAccent : palette.color,
            lineHeight: '1.1'
        });
        const slotKey = item.id || `kpi_${idx}`;
        if (cfg.numberAnim?.enabled) {
            applyNumberAnimation(valEl, displayText, cfg.numberAnim, { historyMap: numHistory, key: slotKey });
        } else {
            valEl.textContent = displayText;
            const prevTxt = prevTextMap.get(slotKey);
            if (cfg.flashOnChange && prevTxt !== undefined && prevTxt !== displayText) {
                valEl.style.transition = 'color 380ms ease, text-shadow 380ms ease';
                valEl.style.color = cellAccent;
                valEl.style.textShadow = `0 0 12px ${cellAccent}`;
                requestAnimationFrame(() => {
                    valEl.style.color = item.accent ? cellAccent : palette.color;
                    valEl.style.textShadow = '';
                });
            }
        }
        prevTextMap.set(slotKey, displayText);
        const lblEl = document.createElement('div');
        lblEl.textContent = expandVariables(item.label, status);
        Object.assign(lblEl.style, {
            fontSize: `${cfg.labelSize}px`,
            fontWeight: 'inherit',
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            color: palette.muted
        });
        cell.append(valEl, lblEl);
        card.append(cell);
    });

    root.append(card);
    host.append(root);
    return true;
}
