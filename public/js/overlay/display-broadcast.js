import {
    normalizeLowerThird,
    normalizeQuoteCard,
    normalizeStatusBug
} from '../../../shared/display-broadcast.cjs';
import { loadGoogleFont } from './fonts.js';
import { applyDisplayBorderEffects, gradientStyle } from './styles.js';
import { expandVariables, resolveColorToken } from './variables.js';

function ensureBroadcastCss() {
    if (document.getElementById('sp-broadcast-displays-css')) return;
    const style = document.createElement('style');
    style.id = 'sp-broadcast-displays-css';
    style.textContent = `
@keyframes sp-bc-dot-pulse { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: 0.45; transform: scale(0.82); } }
@keyframes sp-bc-in-slide-left { from { opacity: 0; transform: translate3d(-28px, 0, 0); } to { opacity: 1; transform: translate3d(0, 0, 0); } }
@keyframes sp-bc-in-slide-up { from { opacity: 0; transform: translate3d(0, 22px, 0); } to { opacity: 1; transform: translate3d(0, 0, 0); } }
@keyframes sp-bc-in-wipe { from { opacity: 0; clip-path: inset(0 100% 0 0); } to { opacity: 1; clip-path: inset(0 0 0 0); } }
@keyframes sp-bc-in-fade { from { opacity: 0; } to { opacity: 1; } }
@keyframes sp-bc-in-scale { from { opacity: 0; transform: scale(0.94); } to { opacity: 1; transform: scale(1); } }
@keyframes sp-bc-flash { 0% { filter: brightness(1.45); } 100% { filter: brightness(1); } }
.sp-bc-root { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; box-sizing: border-box; container-type: inline-size; overflow: visible; }
.sp-bc-card { position: relative; box-sizing: border-box; width: 100%; max-width: 100%; transition: opacity 280ms ease, transform 320ms cubic-bezier(0.22, 1, 0.36, 1); }
.sp-bc-card.is-hidden { opacity: 0; pointer-events: none; transform: translate3d(0, 14px, 0); }
.sp-bc-anim-slide-left { animation: sp-bc-in-slide-left 360ms cubic-bezier(0.22, 1, 0.36, 1) both; }
.sp-bc-anim-slide-up { animation: sp-bc-in-slide-up 340ms cubic-bezier(0.22, 1, 0.36, 1) both; }
.sp-bc-anim-wipe { animation: sp-bc-in-wipe 420ms cubic-bezier(0.22, 1, 0.36, 1) both; }
.sp-bc-anim-fade { animation: sp-bc-in-fade 300ms ease both; }
.sp-bc-anim-scale { animation: sp-bc-in-scale 320ms cubic-bezier(0.22, 1, 0.36, 1) both; }
.sp-bc-dot { width: 9px; height: 9px; border-radius: 999px; flex: none; }
.sp-bc-dot.is-pulse { animation: sp-bc-dot-pulse 1.6s ease-in-out infinite; }
`;
    document.head.appendChild(style);
}

export function resolveBroadcastColor(value, fallback, status) {
    const raw = String(value || '').trim();
    if (raw.toLowerCase() === 'transparent' || raw.toLowerCase() === 'none') return 'transparent';
    return resolveColorToken(value, status) || fallback;
}

function textShadowCss(mode) {
    if (mode === 'soft') return '0 2px 10px rgba(0,0,0,0.65)';
    if (mode === 'crisp') return '0 2px 0 rgba(0,0,0,0.85), 0 0 12px rgba(0,0,0,0.55)';
    if (mode === 'strong') return '0 2px 4px rgba(0,0,0,0.95), 0 0 18px rgba(0,0,0,0.85)';
    return '';
}

export function applyBroadcastSurface(node, st = {}, status = {}) {
    const bg = resolveBroadcastColor(st.background, '#0f172ae6', status);
    const bgTo = resolveBroadcastColor(st.bgGradientTo, '#1e1b4be6', status);
    const color = resolveBroadcastColor(st.color, '#f8fafc', status);
    const accent = resolveBroadcastColor(st.accent, '#38bdf8', status);
    const borderColor = resolveBroadcastColor(st.borderColor, '#38bdf855', status);
    const isTransparent = st.bgMode === 'transparent' || bg === 'transparent';
    const bw = Math.max(0, Number(st.borderWidth) || 0);
    const hasBorder = bw > 0 && borderColor !== 'transparent';
    loadGoogleFont(st.fontFamily);
    if (isTransparent) {
        node.style.background = 'transparent';
        node.style.backgroundSize = '';
        node.style.backdropFilter = '';
        node.style.webkitBackdropFilter = '';
    } else if (st.bgMode === 'gradient') {
        const gs = gradientStyle({
            enabled: true,
            type: st.bgGradientType || 'linear',
            angle: Number(st.bgGradientAngle) || 135,
            from: bg,
            to: bgTo,
            animate: Boolean(st.bgGradientAnimate),
            speed: 6
        });
        node.style.background = gs.background || bg;
        node.style.backgroundSize = gs.backgroundSize || '';
        if (gs.animation) node.style.animation = gs.animation;
    } else {
        node.style.background = bg;
    }
    node.style.color = color;
    node.style.fontFamily = st.fontFamily || "'Inter', sans-serif";
    node.style.borderRadius = `${Number(st.radius) || 0}px`;
    node.style.padding = `${Number(st.padding) || 0}px`;
    node.style.border = hasBorder ? `${bw}px solid ${borderColor}` : 'none';
    const ts = textShadowCss(st.textShadow);
    if (ts) node.style.textShadow = ts;
    if (!isTransparent && Number(st.blur) > 0) {
        node.style.backdropFilter = `blur(${st.blur}px)`;
        node.style.webkitBackdropFilter = `blur(${st.blur}px)`;
    }
    const sh = isTransparent || st.shadow === 'none'
        ? ''
        : st.shadow === 'crisp'
            ? '0 6px 0 rgba(0,0,0,0.45)'
            : st.shadow === 'glow'
                ? `0 0 24px ${accent.slice(0, 7)}66`
                : '0 10px 28px rgba(0,0,0,0.38)';
    if (sh) node.style.boxShadow = sh;
    if (hasBorder) {
        applyDisplayBorderEffects(node, {
            borderStyle: st.borderStyle || 'solid',
            borderGlow: st.borderGlow,
            borderAnimation: st.borderAnimation
        }, {
            borderWidth: bw,
            borderColor,
            borderRadius: Number(st.radius) || 0
        });
    }
    const rawSurface = resolveBroadcastColor(st.surface, '#182338cc', status);
    return {
        bg,
        bgTo,
        color,
        muted: resolveBroadcastColor(st.mutedColor, '#94a3b8', status),
        surface: isTransparent && rawSurface === '#182338cc' ? 'transparent' : rawSurface,
        accent,
        accentSecondary: resolveBroadcastColor(st.accentSecondary, '#818cf8', status),
        borderColor,
        isTransparent,
        hasBorder
    };
}

function getLive(status, id) {
    return status?.broadcastState?.[id] || {};
}

// ============================================================
// 1. LOWER-THIRD / CHYRON
// ============================================================
export function renderDisplayLowerThird(host, element, status, definition) {
    ensureBroadcastCss();
    const cfg = normalizeLowerThird(definition.lowerThird);
    const live = getLive(status, definition.id);
    const visible = live.visible !== false;

    let items = cfg.cues;
    if (cfg.sourceMode === 'set' && cfg.setId) {
        const set = (status.variableSets || []).find(s => s.id === cfg.setId);
        if (set?.roster?.length) {
            items = set.roster.filter(e => e.enabled !== false).map(e => ({
                id: e.id,
                headline: cfg.headlineField === 'label' ? (e.label || e.id) : String(e.values?.[cfg.headlineField] ?? e.label ?? ''),
                kicker: cfg.kickerField ? String(e.values?.[cfg.kickerField] ?? '') : '',
                tag: cfg.tagField ? String(e.values?.[cfg.tagField] ?? '') : '',
                avatar: cfg.avatarField ? String(e.values?.[cfg.avatarField] ?? '') : '',
                accent: ''
            }));
        }
    }
    const idx = Math.max(0, Math.min(Math.max(0, items.length - 1), Number(live.index) || 0));
    const cue = live.override?.headline ? { ...(items[idx] || {}), ...live.override } : (items[idx] || { headline: 'Broadcast Headline', kicker: 'LIVE', tag: '' });

    const root = document.createElement('div');
    root.className = 'sp-variable-display sp-bc-root';
    root.style.justifyContent = cfg.align === 'center' ? 'center' : cfg.align === 'right' ? 'flex-end' : 'flex-start';

    const card = document.createElement('div');
    card.className = `sp-bc-card${visible ? ` sp-bc-anim-${cfg.transition}` : ' is-hidden'}`;
    card.style.width = cfg.layout === 'minimal-bar' ? 'auto' : '100%';
    card.style.display = 'flex';
    card.style.alignItems = 'center';
    card.style.gap = '14px';
    card.style.overflow = 'hidden';

    const palette = applyBroadcastSurface(card, cfg.style, status);
    const effAccent = cue.accent ? resolveBroadcastColor(cue.accent, palette.accent, status) : palette.accent;

    if (cfg.accentBar !== 'none') {
        const bar = document.createElement('div');
        bar.setAttribute('aria-hidden', 'true');
        if (cfg.accentBar === 'left') {
            Object.assign(bar.style, { position: 'absolute', left: '0', top: '0', bottom: '0', width: '6px', background: `linear-gradient(180deg, ${effAccent}, ${palette.accentSecondary})` });
            card.style.paddingLeft = `${(Number(cfg.style.padding) || 16) + 8}px`;
        } else if (cfg.accentBar === 'bottom') {
            Object.assign(bar.style, { position: 'absolute', left: '0', right: '0', bottom: '0', height: '4px', background: `linear-gradient(90deg, ${effAccent}, ${palette.accentSecondary})` });
        } else if (cfg.accentBar === 'top') {
            Object.assign(bar.style, { position: 'absolute', left: '0', right: '0', top: '0', height: '4px', background: `linear-gradient(90deg, ${effAccent}, ${palette.accentSecondary})` });
        }
        card.append(bar);
    }

    if (cfg.showAvatar && cue.avatar) {
        const img = document.createElement('img');
        img.src = cue.avatar;
        img.alt = '';
        img.referrerPolicy = 'no-referrer';
        Object.assign(img.style, { width: `${Math.round(cfg.headlineSize * 1.9)}px`, height: `${Math.round(cfg.headlineSize * 1.9)}px`, borderRadius: '10px', objectFit: 'cover', flex: 'none', border: `2px solid ${effAccent}66` });
        card.append(img);
    }

    const body = document.createElement('div');
    Object.assign(body.style, { display: 'flex', flexDirection: 'column', gap: '4px', minWidth: '0', flex: '1', textAlign: cfg.align });

    if ((cfg.showKicker && cue.kicker) || (cfg.showTag && cue.tag)) {
        const topRow = document.createElement('div');
        Object.assign(topRow.style, {
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            flexWrap: 'wrap',
            justifyContent: cfg.align === 'center' ? 'center' : cfg.align === 'right' ? 'flex-end' : 'flex-start'
        });
        if (cfg.showTag && cue.tag) {
            const tag = document.createElement('span');
            tag.textContent = expandVariables(cue.tag, status);
            Object.assign(tag.style, {
                background: effAccent,
                color: '#090d16',
                fontWeight: '800',
                fontSize: `${Math.max(10, Math.round(cfg.kickerSize * 0.85))}px`,
                letterSpacing: '0.07em',
                padding: '2px 8px',
                borderRadius: '4px',
                textTransform: 'uppercase'
            });
            topRow.append(tag);
        }
        if (cfg.showKicker && cue.kicker) {
            const kicker = document.createElement('span');
            kicker.textContent = expandVariables(cue.kicker, status);
            Object.assign(kicker.style, {
                color: palette.muted,
                fontSize: `${cfg.kickerSize}px`,
                fontWeight: '700',
                letterSpacing: cfg.uppercaseKicker ? '0.08em' : '0.01em',
                textTransform: cfg.uppercaseKicker ? 'uppercase' : 'none'
            });
            topRow.append(kicker);
        }
        body.append(topRow);
    }

    const headline = document.createElement('div');
    headline.textContent = expandVariables(cue.headline || '', status);
    Object.assign(headline.style, {
        fontSize: `clamp(14px, ${cfg.headlineSize}px, 9cqw)`,
        fontWeight: String(cfg.style.fontWeight || '700'),
        lineHeight: '1.15',
        wordBreak: 'break-word'
    });
    body.append(headline);
    card.append(body);
    root.append(card);
    host.append(root);

    if (visible && cfg.autoHideSec > 0 && live.shownAt > 0 && !status.preview) {
        const remaining = Math.max(0, (live.shownAt + cfg.autoHideSec * 1000) - Date.now());
        const timer = setTimeout(() => card.classList.add('is-hidden'), remaining);
        root._cleanup = () => clearTimeout(timer);
    }
    return true;
}

// ============================================================
// 2. FEATURED QUOTE / CALLOUT CARD
// ============================================================
export function renderDisplayQuoteCard(host, element, status, definition) {
    ensureBroadcastCss();
    const cfg = normalizeQuoteCard(definition.quoteCard);
    const live = getLive(status, definition.id);
    const visible = live.visible !== false;

    let items = cfg.cues;
    if (cfg.sourceMode === 'set' && cfg.setId) {
        const set = (status.variableSets || []).find(s => s.id === cfg.setId);
        if (set?.roster?.length) {
            items = set.roster.filter(e => e.enabled !== false).map(e => ({
                id: e.id,
                quote: cfg.quoteField === 'label' ? (e.label || e.id) : String(e.values?.[cfg.quoteField] ?? e.label ?? ''),
                author: cfg.authorField ? String(e.values?.[cfg.authorField] ?? '') : '',
                role: cfg.roleField ? String(e.values?.[cfg.roleField] ?? '') : '',
                category: cfg.categoryField ? String(e.values?.[cfg.categoryField] ?? '') : '',
                avatar: cfg.avatarField ? String(e.values?.[cfg.avatarField] ?? '') : ''
            }));
        }
    }
    const idx = Math.max(0, Math.min(Math.max(0, items.length - 1), Number(live.index) || 0));
    const cue = live.override?.quote ? { ...(items[idx] || {}), ...live.override } : (items[idx] || null);

    const root = document.createElement('div');
    root.className = 'sp-variable-display sp-bc-root';
    if (!cue || (!cue.quote && !cue.author)) {
        host.append(root);
        return true;
    }

    const card = document.createElement('div');
    card.className = `sp-bc-card${visible ? ` sp-bc-anim-${cfg.transition}` : ' is-hidden'}`;
    Object.assign(card.style, { display: 'flex', flexDirection: 'column', gap: '14px' });
    const palette = applyBroadcastSurface(card, cfg.style, status);

    if (cfg.showCategory && cue.category) {
        const cat = document.createElement('span');
        cat.textContent = expandVariables(cue.category, status);
        Object.assign(cat.style, {
            alignSelf: 'flex-start',
            background: `${palette.accent}24`,
            color: palette.accent,
            border: `1px solid ${palette.accent}55`,
            borderRadius: '999px',
            padding: '3px 10px',
            fontSize: '11px',
            fontWeight: '800',
            letterSpacing: '0.08em',
            textTransform: 'uppercase'
        });
        card.append(cat);
    }

    const quoteWrap = document.createElement('div');
    Object.assign(quoteWrap.style, { display: 'flex', gap: '12px', alignItems: 'flex-start' });
    if (cfg.showQuoteMark) {
        const mark = document.createElement('div');
        mark.setAttribute('aria-hidden', 'true');
        mark.innerHTML = `<svg viewBox="0 0 24 24" width="${Math.round(cfg.quoteSize * 1.2)}" height="${Math.round(cfg.quoteSize * 1.2)}" fill="${palette.accent}" opacity="0.85"><path d="M10 7H6a2 2 0 0 0-2 2v4a2 2 0 0 0 2 2h2v2a2 2 0 0 1-2 2H5v2h1a4 4 0 0 0 4-4V7Zm10 0h-4a2 2 0 0 0-2 2v4a2 2 0 0 0 2 2h2v2a2 2 0 0 1-2 2h-1v2h1a4 4 0 0 0 4-4V7Z"/></svg>`;
        mark.style.flex = 'none';
        quoteWrap.append(mark);
    }
    const qText = document.createElement('div');
    qText.textContent = expandVariables(cue.quote || '', status);
    Object.assign(qText.style, {
        fontSize: `clamp(14px, ${cfg.quoteSize}px, 7cqw)`,
        fontWeight: String(cfg.style.fontWeight || '600'),
        lineHeight: '1.35',
        wordBreak: 'break-word',
        flex: '1'
    });
    quoteWrap.append(qText);
    card.append(quoteWrap);

    if (cue.author || (cfg.showRole && cue.role)) {
        const foot = document.createElement('div');
        Object.assign(foot.style, {
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            paddingTop: palette.hasBorder ? '10px' : '2px',
            borderTop: palette.hasBorder ? `1px solid ${palette.borderColor}` : 'none'
        });
        if (cfg.showAvatar && cue.avatar) {
            const img = document.createElement('img');
            img.src = cue.avatar;
            img.alt = '';
            img.referrerPolicy = 'no-referrer';
            Object.assign(img.style, { width: '36px', height: '36px', borderRadius: '999px', objectFit: 'cover', flex: 'none', border: `2px solid ${palette.accent}66` });
            foot.append(img);
        }
        const meta = document.createElement('div');
        Object.assign(meta.style, { display: 'flex', flexDirection: 'column', gap: '2px' });
        if (cue.author) {
            const a = document.createElement('span');
            a.textContent = expandVariables(cue.author, status);
            Object.assign(a.style, { fontSize: `${cfg.authorSize}px`, fontWeight: '700', color: palette.color });
            meta.append(a);
        }
        if (cfg.showRole && cue.role) {
            const r = document.createElement('span');
            r.textContent = expandVariables(cue.role, status);
            Object.assign(r.style, { fontSize: `${Math.max(11, cfg.authorSize - 2)}px`, color: palette.muted });
            meta.append(r);
        }
        foot.append(meta);
        card.append(foot);
    }

    root.append(card);
    host.append(root);
    return true;
}

// ============================================================
// 3. MULTI-STATE BROADCAST BUG / STATUS PILL
// ============================================================
function formatBugClock(format) {
    const d = new Date();
    if (format === '24h') return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
    if (format === 'seconds') return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function renderDisplayStatusBug(host, element, status, definition) {
    ensureBroadcastCss();
    const cfg = normalizeStatusBug(definition.statusBug);
    const live = getLive(status, definition.id);
    const visible = live.visible !== false;

    let active = cfg.states[Math.max(0, Math.min(cfg.states.length - 1, Number(live.index) || 0))] || cfg.states[0];
    if (cfg.sourceMode === 'variable' && cfg.variableName) {
        const foundVar = (status.customVars || []).find(v => v.name === cfg.variableName);
        if (foundVar) {
            const opt = (foundVar.options || []).find(o => String(o.value) === String(foundVar.value) || String(o.label) === String(foundVar.value));
            active = {
                id: foundVar.name,
                label: String(opt?.label || foundVar.value || 'STATUS'),
                sublabel: '',
                color: opt?.color || cfg.style.accent,
                pulse: true
            };
        }
    }

    const root = document.createElement('div');
    root.className = 'sp-variable-display sp-bc-root';

    const pill = document.createElement('div');
    pill.className = `sp-bc-card${visible ? '' : ' is-hidden'}`;
    Object.assign(pill.style, {
        width: 'auto',
        display: 'inline-flex',
        alignItems: 'center',
        gap: '10px',
        padding: `${cfg.style.padding}px ${Math.round(cfg.style.padding * 1.5)}px`
    });
    const palette = applyBroadcastSurface(pill, cfg.style, status);
    const stateCol = resolveBroadcastColor(active?.color, palette.accent, status);

    if (cfg.showDot) {
        const dot = document.createElement('span');
        dot.className = `sp-bc-dot${active?.pulse ? ' is-pulse' : ''}`;
        dot.style.background = stateCol;
        dot.style.boxShadow = `0 0 10px ${stateCol}`;
        pill.append(dot);
    }

    const lbl = document.createElement('span');
    lbl.textContent = expandVariables(active?.label || 'LIVE', status);
    Object.assign(lbl.style, {
        fontSize: `${cfg.fontSize}px`,
        fontWeight: String(cfg.style.fontWeight || '800'),
        letterSpacing: '0.06em',
        whiteSpace: 'nowrap'
    });
    pill.append(lbl);

    if (cfg.showSublabel && active?.sublabel) {
        const sep = document.createElement('span');
        sep.textContent = '·';
        sep.style.color = palette.muted;
        const sub = document.createElement('span');
        sub.textContent = expandVariables(active.sublabel, status);
        Object.assign(sub.style, { fontSize: `${Math.max(11, cfg.fontSize - 2)}px`, color: palette.muted, fontWeight: '600', whiteSpace: 'nowrap' });
        pill.append(sep, sub);
    }

    if (cfg.showClock) {
        const clock = document.createElement('span');
        clock.textContent = formatBugClock(cfg.clockFormat);
        Object.assign(clock.style, {
            marginLeft: '4px',
            paddingLeft: palette.hasBorder ? '10px' : '6px',
            borderLeft: palette.hasBorder ? `1px solid ${palette.borderColor}` : 'none',
            fontSize: `${Math.max(11, cfg.fontSize - 1)}px`,
            fontVariantNumeric: 'tabular-nums',
            color: palette.muted,
            whiteSpace: 'nowrap'
        });
        pill.append(clock);
        const tick = setInterval(() => {
            if (!document.hidden && clock.isConnected) clock.textContent = formatBugClock(cfg.clockFormat);
        }, 1000);
        root._cleanup = () => clearInterval(tick);
    }

    root.append(pill);
    host.append(root);
    return true;
}
