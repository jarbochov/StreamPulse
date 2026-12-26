'use strict';

const { isColorVarExpression } = require('./color-contrast.cjs');
const { preserveThemeBorder } = require('./display-theme-style.cjs');

const SPEAKER_LAYOUTS = ['horizontal', 'cspan-banner', 'compact-pill', 'vertical-card', 'avatar-only'];
const AVATAR_SHAPES = ['circle', 'squircle', 'square'];

const text = (value, limit = 120) => String(value ?? '').trim().slice(0, limit);
const num = (value, fallback, min, max) => (Number.isFinite(Number(value)) && value !== '' && value != null
    ? Math.max(min, Math.min(max, Number(value)))
    : fallback);
const hexColor = (value, fallback) => {
    const s = String(value || '').trim();
    if (/^#[a-f0-9]{6}(?:[a-f0-9]{2})?$/i.test(s) || s === 'transparent' || isColorVarExpression(s)) return s;
    return fallback;
};

function defaultSpeakerBadge() {
    return {
        layout: 'horizontal',
        profile: {
            name: 'Host',
            handle: '@channel',
            pronouns: '',
            location: '',
            statusTag: 'LIVE',
            avatar: '',
            avatarShape: 'circle',
            avatarScale: 1,
            iconScale: 1
        },
        audio: {
            inputName: 'Mic/Aux',
            thresholdDb: -36,
            holdMs: 280
        },
        visibility: {
            showAvatar: true,
            showHandle: true,
            showPronouns: false,
            showLocation: false,
            showStatus: false,
            showEq: true
        },
        effects: {
            highlightOnSpeak: true,
            popOnSpeak: true,
            pulseRing: true,
            dimWhenIdle: false,
            idleOpacity: 0.7,
            activeColor: '#6366f1',
            glowSpread: 16,
            barColor: '#6366f1',
            statusColor: '#22c55e'
        },
        style: {
            background: '#0f172ae6',
            color: '#f8fafc',
            borderColor: '#ffffff24',
            borderWidth: 1,
            borderRadius: 14,
            blur: 10,
            shadow: '0 8px 24px rgba(0,0,0,0.35)',
            fontFamily: "'Inter', sans-serif",
            subtitleFontFamily: '',
            pillFontFamily: '',
            fontSize: 18,
            autoSize: false,
            fontWeight: '400',
            lineHeight: 1.2,
            letterSpacing: 0,
            paddingX: 16,
            paddingY: 10,
            align: 'left',
            valign: 'center'
        }
    };
}

function normalizeDisplaySpeakerBadge(input = {}) {
    const def = defaultSpeakerBadge();
    const src = input && typeof input === 'object' ? input : {};
    const prof = src.profile || {};
    const aud = src.audio || {};
    const vis = src.visibility || {};
    const fx = src.effects || {};
    const st = src.style || {};
    const cleanFont = value => text(value, 120).replace(/[;<>]/g, '');

    return {
        layout: SPEAKER_LAYOUTS.includes(src.layout) ? src.layout : def.layout,
        profile: {
            name: text(prof.name, 80) || def.profile.name,
            handle: text(prof.handle, 80),
            pronouns: text(prof.pronouns, 40),
            location: text(prof.location, 80),
            statusTag: text(prof.statusTag, 40),
            avatar: text(prof.avatar, 500),
            avatarShape: AVATAR_SHAPES.includes(prof.avatarShape) ? prof.avatarShape : def.profile.avatarShape,
            avatarScale: num(prof.avatarScale, def.profile.avatarScale, 0.5, 2),
            iconScale: num(prof.iconScale, def.profile.iconScale, 0.5, 2)
        },
        audio: {
            inputName: text(aud.inputName, 120) || def.audio.inputName,
            thresholdDb: num(aud.thresholdDb, def.audio.thresholdDb, -70, 0),
            holdMs: Math.round(num(aud.holdMs, def.audio.holdMs, 50, 2000))
        },
        visibility: {
            showAvatar: vis.showAvatar !== false,
            showHandle: vis.showHandle !== false,
            showPronouns: vis.showPronouns === true,
            showLocation: vis.showLocation === true,
            showStatus: vis.showStatus === true,
            showEq: vis.showEq !== false
        },
        effects: {
            highlightOnSpeak: fx.highlightOnSpeak !== false,
            popOnSpeak: fx.popOnSpeak !== false,
            pulseRing: fx.pulseRing !== false,
            dimWhenIdle: fx.dimWhenIdle === true,
            idleOpacity: num(fx.idleOpacity, def.effects.idleOpacity, 0.1, 1),
            activeColor: hexColor(fx.activeColor, def.effects.activeColor),
            glowSpread: Math.round(num(fx.glowSpread, def.effects.glowSpread, 0, 48)),
            barColor: hexColor(fx.barColor, def.effects.barColor),
            statusColor: hexColor(fx.statusColor, def.effects.statusColor)
        },
        style: {
            ...preserveThemeBorder(st),
            ...(st.gradient && typeof st.gradient === 'object' ? {
                gradient: {
                    enabled: st.gradient.enabled === true,
                    from: hexColor(st.gradient.from, def.style.background),
                    to: hexColor(st.gradient.to, def.style.background),
                    type: ['linear', 'radial', 'conic'].includes(st.gradient.type) ? st.gradient.type : 'linear',
                    angle: num(st.gradient.angle, 135, 0, 360),
                    animate: st.gradient.animate === true
                }
            } : {}),
            background: hexColor(st.background, def.style.background),
            color: hexColor(st.color, def.style.color),
            borderColor: hexColor(st.borderColor, def.style.borderColor),
            borderWidth: Math.round(num(st.borderWidth, def.style.borderWidth, 0, 12)),
            borderRadius: Math.round(num(st.borderRadius, def.style.borderRadius, 0, 64)),
            blur: Math.round(num(st.blur, def.style.blur, 0, 32)),
            shadow: text(st.shadow, 160) || def.style.shadow,
            fontFamily: cleanFont(st.fontFamily) || def.style.fontFamily,
            subtitleFontFamily: cleanFont(st.subtitleFontFamily),
            pillFontFamily: cleanFont(st.pillFontFamily),
            fontSize: Math.round(num(st.fontSize, def.style.fontSize, 10, 64)),
            autoSize: st.autoSize === true,
            fontWeight: ['400', '500', '600', '700', '800', '900'].includes(String(st.fontWeight)) ? String(st.fontWeight) : def.style.fontWeight,
            lineHeight: num(st.lineHeight, def.style.lineHeight, 0.9, 2),
            letterSpacing: num(st.letterSpacing, def.style.letterSpacing, -2, 10),
            paddingX: Math.round(num(st.paddingX, def.style.paddingX, 0, 64)),
            paddingY: Math.round(num(st.paddingY, def.style.paddingY, 0, 48)),
            align: ['left', 'center', 'right'].includes(st.align) ? st.align : def.style.align,
            valign: ['top', 'center', 'bottom'].includes(st.valign) ? st.valign : def.style.valign
        }
    };
}

module.exports = {
    SPEAKER_LAYOUTS,
    AVATAR_SHAPES,
    defaultSpeakerBadge,
    normalizeDisplaySpeakerBadge
};
