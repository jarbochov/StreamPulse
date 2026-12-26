import {
    normalizeLowerThird,
    normalizeQuoteCard,
    normalizeStatusBug
} from '../../../shared/display-broadcast.cjs';
import { filterSetEntriesByScope, formatDisplaySetText } from '../../../shared/display-source.cjs';
import { formatBoundSetText } from '../../../shared/variable-set-items.cjs';
import { scheduleRows, scheduleFieldValue } from '../../../shared/display-schedule.cjs';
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
    node.style.fontWeight = String(st.fontWeight || '400');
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
    if (cfg.sourceMode === 'schedule') {
        items = scheduleRows(status.scheduleRundown, status.scheduleFeed, cfg.scheduleRange, cfg.scheduleIncludeBreaks).map(event => {
            const value = field => scheduleFieldValue(event, field, status.scheduleRundown, status.variableSets || []);
            return { id: event.id, headline: value(cfg.scheduleHeadlineField), kicker: value(cfg.scheduleKickerField), tag: value(cfg.scheduleTagField), avatar: value(cfg.scheduleAvatarField), accent: '' };
        });
    } else if (cfg.sourceMode === 'set' && cfg.setId) {
        const set = (status.variableSets || []).find(s => s.id === cfg.setId);
        if (set?.roster?.length) {
            const binding = element?.display || {};
            items = filterSetEntriesByScope(set, binding.rows || cfg.rowScope || 'all', binding, status.variableSets).map(e => ({
                id: e.id,
                headline: formatDisplaySetText(definition, 'headline', status.variableSets, set, e, cfg.headlineField === 'label' ? '$label' : cfg.headlineField, cfg.headlineField === 'label' ? (e.label || e.id) : String(e.values?.[cfg.headlineField] ?? e.label ?? '')),
                kicker: cfg.kickerField ? formatDisplaySetText(definition, 'kicker', status.variableSets, set, e, cfg.kickerField, String(e.values?.[cfg.kickerField] ?? '')) : '',
                tag: cfg.tagField ? formatDisplaySetText(definition, 'tag', status.variableSets, set, e, cfg.tagField, String(e.values?.[cfg.tagField] ?? '')) : '',
                avatar: cfg.avatarField ? String(e.values?.[cfg.avatarField] ?? '') : '',
                accent: ''
            }));
        }
    }
    const idx = Math.max(0, Math.min(Math.max(0, items.length - 1), Number(live.index) || 0));
    const cue = live.override?.headline ? { ...(items[idx] || {}), ...live.override } : (items[idx] || (cfg.sourceMode === 'cues' ? { headline: 'Broadcast Headline', kicker: 'LIVE', tag: '' } : null));
    if (!cue) return false;

    const root = document.createElement('div');
    root.className = 'sp-variable-display sp-bc-root';
    root.style.justifyContent = cfg.align === 'center' ? 'center' : cfg.align === 'right' ? 'flex-end' : 'flex-start';

    const card = document.createElement('div');
    card.className = `sp-bc-card${visible ? ` sp-bc-anim-${cfg.transition}` : ' is-hidden'}`;
    const isMinimalBar = cfg.layout === 'minimal-bar';
    const isSplit = cfg.layout === 'split';
    const isStacked = cfg.layout === 'stacked';
    const isRibbon = cfg.layout === 'ribbon';
    card.style.width = isMinimalBar ? 'auto' : '100%';
    card.style.display = 'flex';
    card.style.flexDirection = isStacked ? 'column' : 'row';
    card.style.alignItems = isStacked ? (cfg.align === 'center' ? 'center' : cfg.align === 'right' ? 'flex-end' : 'flex-start') : 'center';
    card.style.gap = isSplit ? '0px' : '14px';
    card.style.overflow = 'hidden';
    if (isRibbon) card.style.transform = 'skewX(-8deg)';

    const palette = applyBroadcastSurface(card, cfg.style, status);
    const effAccent = cue.accent ? resolveBroadcastColor(cue.accent, palette.accent, status) : palette.accent;
    if (isSplit) card.style.padding = '0';

    if (cfg.accentBar !== 'none' && !isSplit) {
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

    const innerSkew = isRibbon ? 'skewX(8deg)' : '';
    const padPx = Number(cfg.style.padding) || 16;

    if (cfg.showAvatar && cue.avatar) {
        const img = document.createElement('img');
        img.src = cue.avatar;
        img.alt = '';
        img.referrerPolicy = 'no-referrer';
        Object.assign(img.style, {
            width: `${Math.round(cfg.headlineSize * 1.9)}px`,
            height: `${Math.round(cfg.headlineSize * 1.9)}px`,
            borderRadius: '10px',
            objectFit: 'cover',
            flex: 'none',
            border: `2px solid ${effAccent}66`,
            marginLeft: isSplit ? `${padPx}px` : '0',
            transform: innerSkew
        });
        card.append(img);
    }

    if (isSplit) {
        const leftPane = document.createElement('div');
        Object.assign(leftPane.style, {
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            gap: '4px',
            padding: `${padPx}px ${Math.round(padPx * 1.25)}px`,
            background: effAccent,
            color: '#090d16',
            flex: 'none',
            alignSelf: 'stretch'
        });
        if (cfg.showTag && cue.tag) {
            const t = document.createElement('span');
            t.textContent = expandVariables(cue.tag, status);
            Object.assign(t.style, { fontSize: `${Math.max(10, Math.round(cfg.kickerSize * 0.85))}px`, fontWeight: 'inherit', letterSpacing: '0.09em', textTransform: 'uppercase', opacity: '0.85' });
            leftPane.append(t);
        }
        if (cfg.showKicker && cue.kicker) {
            const k = document.createElement('span');
            k.textContent = expandVariables(cue.kicker, status);
            Object.assign(k.style, { fontSize: `${cfg.kickerSize}px`, fontWeight: 'inherit', letterSpacing: cfg.uppercaseKicker ? '0.07em' : '0.01em', textTransform: cfg.uppercaseKicker ? 'uppercase' : 'none' });
            leftPane.append(k);
        }
        const rightPane = document.createElement('div');
        Object.assign(rightPane.style, { padding: `${padPx}px ${Math.round(padPx * 1.25)}px`, flex: '1', minWidth: '0', textAlign: cfg.align });
        const headline = document.createElement('div');
        headline.textContent = expandVariables(cue.headline || '', status);
        Object.assign(headline.style, { fontSize: `clamp(14px, ${cfg.headlineSize}px, 9cqw)`, fontWeight: String(cfg.style.fontWeight || '400'), lineHeight: '1.15', wordBreak: 'break-word' });
        rightPane.append(headline);
        if (leftPane.hasChildNodes()) card.append(leftPane);
        card.append(rightPane);
    } else {
        const body = document.createElement('div');
        Object.assign(body.style, { display: 'flex', flexDirection: 'column', gap: isStacked ? '8px' : '4px', minWidth: '0', flex: '1', textAlign: cfg.align, transform: innerSkew });

        const makeMetaRow = () => {
            if (!((cfg.showKicker && cue.kicker) || (cfg.showTag && cue.tag))) return null;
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
                    fontWeight: 'inherit',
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
                    fontWeight: 'inherit',
                    letterSpacing: cfg.uppercaseKicker ? '0.08em' : '0.01em',
                    textTransform: cfg.uppercaseKicker ? 'uppercase' : 'none'
                });
                topRow.append(kicker);
            }
            return topRow;
        };

        const headline = document.createElement('div');
        headline.textContent = expandVariables(cue.headline || '', status);
        Object.assign(headline.style, {
            fontSize: `clamp(14px, ${cfg.headlineSize}px, 9cqw)`,
            fontWeight: String(cfg.style.fontWeight || '400'),
            lineHeight: '1.15',
            wordBreak: 'break-word'
        });

        const metaRow = makeMetaRow();
        if (isStacked) {
            body.append(headline);
            if (metaRow) {
                const rule = document.createElement('div');
                Object.assign(rule.style, { width: '56px', height: '3px', borderRadius: '999px', background: effAccent, alignSelf: cfg.align === 'center' ? 'center' : cfg.align === 'right' ? 'flex-end' : 'flex-start' });
                body.append(rule, metaRow);
            }
        } else {
            if (metaRow) body.append(metaRow);
            body.append(headline);
        }
        card.append(body);
    }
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
    if (cfg.sourceMode === 'schedule') {
        items = scheduleRows(status.scheduleRundown, status.scheduleFeed, cfg.scheduleRange, cfg.scheduleIncludeBreaks).map(event => {
            const value = field => scheduleFieldValue(event, field, status.scheduleRundown, status.variableSets || []);
            return { id: event.id, quote: value(cfg.scheduleQuoteField), author: value(cfg.scheduleAuthorField), role: value(cfg.scheduleRoleField), category: value(cfg.scheduleCategoryField), avatar: value(cfg.scheduleAvatarField) };
        });
    } else if (cfg.sourceMode === 'set' && cfg.setId) {
        const set = (status.variableSets || []).find(s => s.id === cfg.setId);
        if (set?.roster?.length) {
            const binding = element?.display || {};
            items = filterSetEntriesByScope(set, binding.rows || cfg.rowScope || 'all', binding, status.variableSets).map(e => ({
                id: e.id,
                quote: formatDisplaySetText(definition, 'quote', status.variableSets, set, e, cfg.quoteField === 'label' ? '$label' : cfg.quoteField, cfg.quoteField === 'label' ? (e.label || e.id) : String(e.values?.[cfg.quoteField] ?? e.label ?? '')),
                author: cfg.authorField ? formatDisplaySetText(definition, 'author', status.variableSets, set, e, cfg.authorField, String(e.values?.[cfg.authorField] ?? '')) : '',
                role: cfg.roleField ? formatDisplaySetText(definition, 'role', status.variableSets, set, e, cfg.roleField, String(e.values?.[cfg.roleField] ?? '')) : '',
                category: cfg.categoryField ? formatDisplaySetText(definition, 'category', status.variableSets, set, e, cfg.categoryField, String(e.values?.[cfg.categoryField] ?? '')) : '',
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
    const isSpotlight = cfg.layout === 'spotlight';
    const isCallout = cfg.layout === 'callout';
    const isMinimal = cfg.layout === 'minimal';
    Object.assign(card.style, {
        display: 'flex',
        flexDirection: 'column',
        gap: isMinimal ? '8px' : '14px',
        alignItems: isSpotlight ? 'center' : 'stretch',
        textAlign: isSpotlight ? 'center' : 'left',
        overflow: 'hidden'
    });
    const palette = applyBroadcastSurface(card, cfg.style, status);

    if (isCallout) {
        const bar = document.createElement('div');
        bar.setAttribute('aria-hidden', 'true');
        Object.assign(bar.style, { position: 'absolute', left: '0', top: '0', bottom: '0', width: '5px', background: `linear-gradient(180deg, ${palette.accent}, ${palette.accentSecondary})` });
        card.style.paddingLeft = `${(Number(cfg.style.padding) || 20) + 10}px`;
        card.append(bar);
    }

    const makeCategoryEl = () => {
        if (!cfg.showCategory || !cue.category) return null;
        const cat = document.createElement('span');
        cat.textContent = expandVariables(cue.category, status);
        Object.assign(cat.style, {
            alignSelf: isSpotlight ? 'center' : 'flex-start',
            background: isMinimal ? 'transparent' : `${palette.accent}24`,
            color: palette.accent,
            border: isMinimal ? 'none' : `1px solid ${palette.accent}55`,
            borderRadius: '999px',
            padding: isMinimal ? '0' : '3px 10px',
            fontSize: '11px',
            fontWeight: 'inherit',
            letterSpacing: '0.08em',
            textTransform: 'uppercase'
        });
        return cat;
    };

    const makeAttributionEl = () => {
        if (!(cue.author || (cfg.showRole && cue.role))) return null;
        const foot = document.createElement('div');
        Object.assign(foot.style, {
            display: 'flex',
            alignItems: 'center',
            justifyContent: isSpotlight ? 'center' : 'flex-start',
            flexDirection: isSpotlight ? 'column' : 'row',
            gap: isSpotlight ? '4px' : '10px',
            paddingTop: (isCallout || isMinimal) ? '0' : (palette.hasBorder ? '10px' : '2px'),
            borderTop: (!isCallout && !isMinimal && palette.hasBorder) ? `1px solid ${palette.borderColor}` : 'none'
        });
        if (cfg.showAvatar && cue.avatar) {
            const img = document.createElement('img');
            img.src = cue.avatar;
            img.alt = '';
            img.referrerPolicy = 'no-referrer';
            Object.assign(img.style, { width: isSpotlight ? '44px' : '36px', height: isSpotlight ? '44px' : '36px', borderRadius: '999px', objectFit: 'cover', flex: 'none', border: `2px solid ${palette.accent}66` });
            foot.append(img);
        }
        const meta = document.createElement('div');
        Object.assign(meta.style, { display: 'flex', flexDirection: isMinimal ? 'row' : 'column', alignItems: isMinimal ? 'baseline' : (isSpotlight ? 'center' : 'flex-start'), gap: isMinimal ? '8px' : '2px', flexWrap: 'wrap' });
        if (cue.author) {
            const a = document.createElement('span');
            a.textContent = `${isMinimal ? '— ' : ''}${expandVariables(cue.author, status)}`;
            Object.assign(a.style, { fontSize: `${cfg.authorSize}px`, fontWeight: 'inherit', color: palette.color });
            meta.append(a);
        }
        if (cfg.showRole && cue.role) {
            const r = document.createElement('span');
            r.textContent = expandVariables(cue.role, status);
            Object.assign(r.style, { fontSize: `${Math.max(11, cfg.authorSize - 2)}px`, color: palette.muted });
            meta.append(r);
        }
        foot.append(meta);
        return foot;
    };

    const catEl = makeCategoryEl();
    const attrEl = makeAttributionEl();

    if (isCallout) {
        // Callout: Author + Category header at top, bold quote body below
        const topBar = document.createElement('div');
        Object.assign(topBar.style, { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' });
        if (attrEl) topBar.append(attrEl);
        if (catEl) topBar.append(catEl);
        if (topBar.hasChildNodes()) card.append(topBar);
    } else if (catEl) {
        card.append(catEl);
    }

    const quoteWrap = document.createElement('div');
    Object.assign(quoteWrap.style, {
        display: 'flex',
        flexDirection: isSpotlight ? 'column' : 'row',
        gap: isSpotlight ? '6px' : '12px',
        alignItems: isSpotlight ? 'center' : 'flex-start'
    });
    if (cfg.showQuoteMark) {
        const mark = document.createElement('div');
        mark.setAttribute('aria-hidden', 'true');
        const markSize = Math.round(cfg.quoteSize * (isSpotlight ? 1.5 : 1.2));
        mark.innerHTML = `<svg viewBox="0 0 24 24" width="${markSize}" height="${markSize}" fill="${palette.accent}" opacity="0.85"><path d="M10 7H6a2 2 0 0 0-2 2v4a2 2 0 0 0 2 2h2v2a2 2 0 0 1-2 2H5v2h1a4 4 0 0 0 4-4V7Zm10 0h-4a2 2 0 0 0-2 2v4a2 2 0 0 0 2 2h2v2a2 2 0 0 1-2 2h-1v2h1a4 4 0 0 0 4-4V7Z"/></svg>`;
        mark.style.flex = 'none';
        quoteWrap.append(mark);
    }
    const qText = document.createElement('div');
    qText.textContent = expandVariables(cue.quote || '', status);
    Object.assign(qText.style, {
        fontSize: `clamp(14px, ${cfg.quoteSize}px, 7cqw)`,
        fontWeight: String(cfg.style.fontWeight || '400'),
        fontStyle: cfg.layout === 'editorial' ? 'italic' : 'normal',
        lineHeight: '1.35',
        wordBreak: 'break-word',
        flex: '1'
    });
    quoteWrap.append(qText);
    card.append(quoteWrap);

    if (!isCallout && attrEl) card.append(attrEl);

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
                label: formatBoundSetText(definition, 'label', status, cfg.variableName, opt?.label || foundVar.value || 'STATUS'),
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
    const isTag = cfg.layout === 'tag';
    const isSplitClock = cfg.layout === 'split-clock';
    const isCompact = cfg.layout === 'compact';
    Object.assign(pill.style, {
        width: 'auto',
        display: 'inline-flex',
        flexDirection: isSplitClock ? 'column' : 'row',
        alignItems: isSplitClock ? 'flex-start' : 'center',
        gap: isTag ? '0px' : (isCompact ? '6px' : '10px'),
        overflow: 'hidden'
    });
    const palette = applyBroadcastSurface(pill, cfg.style, status);
    const stateCol = resolveBroadcastColor(active?.color, palette.accent, status);
    const pad = Number(cfg.style.padding) || 10;
    pill.style.padding = isTag ? '0' : isCompact ? `${Math.max(2, Math.round(pad * 0.5))}px ${Math.max(6, pad)}px` : `${pad}px ${Math.round(pad * 1.5)}px`;

    const primaryGroup = document.createElement('div');
    Object.assign(primaryGroup.style, {
        display: 'inline-flex',
        alignItems: 'center',
        gap: isCompact ? '6px' : '8px',
        padding: isTag ? `${pad}px ${Math.round(pad * 1.3)}px` : '0',
        background: isTag ? stateCol : 'transparent',
        color: isTag ? '#090d16' : palette.color
    });
    if (cfg.showDot) {
        const dot = document.createElement('span');
        dot.className = `sp-bc-dot${active?.pulse ? ' is-pulse' : ''}`;
        dot.style.background = isTag ? '#090d16' : stateCol;
        dot.style.boxShadow = isTag ? 'none' : `0 0 10px ${stateCol}`;
        primaryGroup.append(dot);
    }
    const lbl = document.createElement('span');
    lbl.textContent = expandVariables(active?.label || 'LIVE', status);
    Object.assign(lbl.style, {
        fontSize: `${cfg.fontSize}px`,
        fontWeight: String(cfg.style.fontWeight || '400'),
        letterSpacing: '0.06em',
        whiteSpace: 'nowrap'
    });
    primaryGroup.append(lbl);
    pill.append(primaryGroup);

    const hasSub = cfg.showSublabel && active?.sublabel && !isCompact;
    if (hasSub || cfg.showClock) {
        const secGroup = document.createElement('div');
        Object.assign(secGroup.style, {
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            padding: isTag ? `${pad}px ${Math.round(pad * 1.3)}px` : '0',
            borderTop: isSplitClock && palette.hasBorder ? `1px solid ${palette.borderColor}` : 'none',
            paddingTop: isSplitClock ? '4px' : (isTag ? `${pad}px` : '0')
        });
        if (hasSub) {
            if (!isTag && !isSplitClock) {
                const sep = document.createElement('span');
                sep.textContent = '·';
                sep.style.color = palette.muted;
                secGroup.append(sep);
            }
            const sub = document.createElement('span');
            sub.textContent = expandVariables(active.sublabel, status);
            Object.assign(sub.style, { fontSize: `${Math.max(11, cfg.fontSize - 2)}px`, color: palette.muted, fontWeight: 'inherit', whiteSpace: 'nowrap' });
            secGroup.append(sub);
        }
        if (cfg.showClock) {
            const clock = document.createElement('span');
            clock.textContent = formatBugClock(cfg.clockFormat);
            Object.assign(clock.style, {
                marginLeft: hasSub ? '4px' : '0',
                paddingLeft: (hasSub && palette.hasBorder) ? '10px' : '0',
                borderLeft: (hasSub && palette.hasBorder) ? `1px solid ${palette.borderColor}` : 'none',
                fontSize: `${Math.max(11, cfg.fontSize - 1)}px`,
                fontVariantNumeric: 'tabular-nums',
                color: palette.muted,
                whiteSpace: 'nowrap'
            });
            secGroup.append(clock);
            const tick = setInterval(() => {
                if (!document.hidden && clock.isConnected) clock.textContent = formatBugClock(cfg.clockFormat);
            }, 1000);
            root._cleanup = () => clearInterval(tick);
        }
        pill.append(secGroup);
    }

    root.append(pill);
    host.append(root);
    return true;
}
