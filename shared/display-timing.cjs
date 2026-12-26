'use strict';

const { normalizeCommonStyle } = require('./display-broadcast.cjs');
const { normalizeRowScope } = require('./display-source.cjs');
const { isColorVarExpression } = require('./color-contrast.cjs');

const clamp = (v, fb, min, max) => {
    const n = Number(v);
    return Number.isFinite(n) && v !== '' && v != null ? Math.max(min, Math.min(max, n)) : fb;
};
const txt = (v, fb = '', max = 160) => {
    const s = String(v ?? '').trim();
    return s ? s.slice(0, max) : fb;
};
const col = (v, fb) => {
    const s = String(v || '').trim();
    if (!s) return fb;
    if (s.toLowerCase() === 'transparent' || s.toLowerCase() === 'none') return 'transparent';
    if (/^#[a-f0-9]{6}(?:[a-f0-9]{2})?$/i.test(s)) return s;
    if (isColorVarExpression(s)) return s;
    if (/^rgba?\(/i.test(s)) return s;
    return fb;
};
const pick = (v, list, fb) => (list.includes(v) ? v : fb);

// ============================================================
// 7. SPLITS / SEGMENT TRACKER
// ============================================================
const SPLITS_PRESETS = {
    'speedrun-classic': {
        label: 'Speedrun Classic',
        style: { background: '#0b1120f5', bgMode: 'solid', surface: '#182338cc', accent: '#38bdf8', accentSecondary: '#818cf8', color: '#f8fafc', mutedColor: '#94a3b8', borderColor: '#ffffff24', borderWidth: 1, radius: 10, fontFamily: "'JetBrains Mono', monospace", fontWeight: '400' }
    },
    'esports-telemetry': {
        label: 'Esports Telemetry',
        style: { background: '#090d1af5', bgMode: 'gradient', bgGradientTo: '#131d38f5', surface: '#162040cc', accent: '#22d3ee', accentSecondary: '#a855f7', color: '#ffffff', mutedColor: '#94a3b8', borderColor: '#22d3ee88', borderWidth: 2, borderStyle: 'chamfer', radius: 6, fontFamily: "'Rajdhani', sans-serif", fontWeight: '400' }
    },
    'minimal-glass': {
        label: 'Minimal Glass',
        style: { background: '#0f172acc', bgMode: 'solid', surface: '#ffffff12', accent: '#38bdf8', accentSecondary: '#818cf8', color: '#f8fafc', mutedColor: '#cbd5e1', borderColor: '#ffffff26', borderWidth: 1, radius: 14, blur: 16, fontFamily: "'Inter', sans-serif", fontWeight: '400' }
    },
    'neon-rush': {
        label: 'Neon Rush',
        style: { background: '#0b0820f2', bgMode: 'gradient', bgGradientTo: '#240b36f2', surface: '#1a1138cc', accent: '#f43f5e', accentSecondary: '#22d3ee', color: '#ffffff', mutedColor: '#e2e8f0', borderColor: '#f43f5eaa', borderWidth: 2, borderStyle: 'neon-tube', borderGlow: { enabled: true, color: '#f43f5e', blur: 16, neon: true }, radius: 12, fontFamily: "'Orbitron', sans-serif", fontWeight: '400' }
    },
    'text-only': {
        label: 'Pure White Text (Transparent)',
        style: { bgMode: 'transparent', background: 'transparent', surface: 'transparent', color: '#ffffff', mutedColor: '#e2e8f0', accent: '#ffffff', accentSecondary: '#cbd5e1', borderColor: 'transparent', borderWidth: 0, borderStyle: 'solid', borderGlow: { enabled: false }, borderAnimation: { type: 'none' }, radius: 0, blur: 0, shadow: 'none', textShadow: 'crisp', padding: 6, fontFamily: "'JetBrains Mono', monospace", fontWeight: '400' }
    }
};

function normalizeSplits(input = {}) {
    const src = input && typeof input === 'object' ? input : {};
    const segsRaw = Array.isArray(src.segments) && src.segments.length
        ? src.segments
        : [
            { id: 'seg_1', name: 'Intro Stage', pbMs: 120000, bestMs: 112000 },
            { id: 'seg_2', name: 'Mid-Boss', pbMs: 300000, bestMs: 285000 },
            { id: 'seg_3', name: 'Final Escape', pbMs: 480000, bestMs: 460000 }
        ];
    const segments = segsRaw.slice(0, 40).map((s, idx) => ({
        id: txt(s?.id, `seg_${idx + 1}`, 40),
        name: txt(s?.name, `Split ${idx + 1}`, 80),
        pbMs: Math.max(0, Math.round(Number(s?.pbMs) || 0)),
        bestMs: Math.max(0, Math.round(Number(s?.bestMs) || 0))
    }));
    return {
        title: txt(src.title, 'ANY% RUN', 80),
        subtitle: txt(src.subtitle, 'PB Comparison', 80),
        timerId: txt(src.timerId, '', 80),
        showHeader: src.showHeader !== false,
        showDelta: src.showDelta !== false,
        showPb: src.showPb !== false,
        maxVisible: Math.round(clamp(src.maxVisible, 8, 3, 25)),
        aheadColor: col(src.aheadColor, '#22c55e'),
        behindColor: col(src.behindColor, '#ef4444'),
        goldColor: col(src.goldColor, '#fbbf24'),
        fontSize: Math.round(clamp(src.fontSize, 14, 10, 28)),
        segments,
        style: normalizeCommonStyle(src.style, { padding: 14, radius: 10 })
    };
}

// ============================================================
// 8. RUN-OF-SHOW / SEGMENT TIMELINE
// ============================================================
const optCol = v => {
    const s = String(v || '').trim();
    if (!s) return '';
    return col(s, '');
};

const TIMELINE_PRESETS = {
    'marathon-schedule': {
        label: 'Marathon Full Schedule',
        layout: 'stacked-schedule',
        sourceMode: 'schedule',
        eventWindow: 'current-upcoming',
        showHeader: true,
        showCurrent: true,
        maxItems: 4,
        currentEmphasis: 'hero-card',
        upcomingStyle: 'cards',
        upcomingOpacity: 88,
        currentTitleSize: 20,
        upcomingTitleSize: 15,
        metaSize: 12,
        timeSize: 12,
        badgeSize: 10,
        currentWeight: '700',
        upcomingWeight: '400',
        nowLabel: 'NOW PLAYING',
        upNextLabel: 'UP NEXT',
        upcomingHeader: 'COMING UP',
        relativeTimeStyle: 'pill',
        showRelativeTime: true,
        showMeta: true,
        style: { background: '#0b1222ee', bgMode: 'gradient', bgGradientTo: '#14203cee', surface: '#1e293bcc', accent: '#38bdf8', accentSecondary: '#22c55e', color: '#f8fafc', mutedColor: '#cbd5e1', borderColor: '#38bdf844', borderWidth: 1, radius: 12, padding: 14, fontFamily: "'Inter', sans-serif", fontWeight: '400' }
    },
    'bottom-schedule-strip': {
        label: 'Rotating Bottom Strip',
        layout: 'rotating-strip',
        stripStyle: 'horizontal',
        sourceMode: 'schedule',
        eventWindow: 'upcoming-only',
        showHeader: false,
        showCurrent: false,
        maxItems: 6,
        rotateSeconds: 12,
        rotateTransition: 'slide-up',
        currentEmphasis: 'accent-bar',
        upcomingStyle: 'cards',
        currentTitleSize: 18,
        upcomingTitleSize: 15,
        metaSize: 12,
        timeSize: 13,
        nowLabel: 'NOW',
        upNextLabel: 'UP NEXT',
        relativeTimeStyle: 'prefix',
        showRelativeTime: true,
        showMeta: true,
        style: { background: '#0b1222ee', bgMode: 'solid', surface: '#1e293bcc', accent: '#38bdf8', accentSecondary: '#22c55e', color: '#f8fafc', mutedColor: '#cbd5e1', borderColor: '#ffffff24', borderWidth: 1, radius: 10, padding: 10, fontFamily: "'Inter', sans-serif", fontWeight: '400' }
    },
    'bottom-bar-choreo': {
        label: 'Bottom Bar (Time-Zoom Choreo)',
        layout: 'rotating-strip',
        stripStyle: 'stacked-center',
        sourceMode: 'schedule',
        eventWindow: 'upcoming-only',
        showHeader: false,
        showCurrent: false,
        showNowBadge: false,
        maxItems: 6,
        rotateSeconds: 15,
        rotateTransition: 'choreographed-zoom',
        align: 'center',
        currentTitleSize: 22,
        upcomingTitleSize: 16,
        metaSize: 13,
        timeSize: 16,
        currentWeight: '700',
        relativeTimeStyle: 'prefix',
        showRelativeTime: true,
        showMeta: true,
        style: { background: '#14141499', bgMode: 'solid', surface: 'transparent', accent: '#7adb5c', accentSecondary: '#38bdf8', color: '#ffffff', mutedColor: '#cbd5e1', borderColor: 'transparent', borderWidth: 0, radius: 8, padding: 12, textShadow: 'crisp', fontFamily: "'Inter', sans-serif", fontWeight: '400' }
    },
    'esports-stack': {
        label: 'Esports Broadcast Stack',
        layout: 'stacked-schedule',
        sourceMode: 'schedule',
        eventWindow: 'current-upcoming',
        showHeader: true,
        showCurrent: true,
        maxItems: 4,
        currentEmphasis: 'accent-bar',
        upcomingStyle: 'rows',
        upcomingOpacity: 84,
        currentTitleSize: 22,
        upcomingTitleSize: 15,
        metaSize: 12,
        timeSize: 13,
        currentWeight: '700',
        upcomingWeight: '500',
        nowLabel: 'LIVE NOW',
        upNextLabel: 'NEXT MATCH',
        upcomingHeader: 'SCHEDULE',
        relativeTimeStyle: 'pill',
        style: { background: '#090d1af5', bgMode: 'gradient', bgGradientTo: '#131d38f5', surface: '#162040cc', accent: '#22d3ee', accentSecondary: '#a855f7', color: '#ffffff', mutedColor: '#94a3b8', borderColor: '#22d3ee88', borderWidth: 2, borderStyle: 'chamfer', radius: 6, padding: 16, fontFamily: "'Rajdhani', sans-serif", fontWeight: '400' }
    },
    'broadcast-rundown': {
        label: 'Broadcast Rundown',
        layout: 'horizontal',
        eventWindow: 'all',
        maxItems: 6,
        currentEmphasis: 'hero-card',
        upcomingStyle: 'cards',
        upcomingOpacity: 88,
        currentTitleSize: 16,
        upcomingTitleSize: 14,
        currentWeight: '600',
        upcomingWeight: '400',
        style: { background: '#0b1222f2', bgMode: 'gradient', bgGradientTo: '#162447f2', surface: '#1e293bcc', accent: '#38bdf8', accentSecondary: '#22c55e', color: '#f8fafc', mutedColor: '#94a3b8', borderColor: '#38bdf855', borderWidth: 1, radius: 12, fontFamily: "'Inter', sans-serif", fontWeight: '400' }
    },
    'podcast-deck': {
        label: 'Podcast Deck',
        layout: 'vertical',
        eventWindow: 'all',
        maxItems: 6,
        currentEmphasis: 'accent-bar',
        upcomingStyle: 'dividers',
        upcomingOpacity: 82,
        currentTitleSize: 17,
        upcomingTitleSize: 14,
        currentWeight: '600',
        upcomingWeight: '400',
        style: { background: '#111827f2', bgMode: 'solid', surface: '#1f2937cc', accent: '#f59e0b', accentSecondary: '#10b981', color: '#f9fafb', mutedColor: '#9ca3af', borderColor: '#f59e0b55', borderWidth: 1, radius: 12, fontFamily: "'Montserrat', sans-serif", fontWeight: '400' }
    },
    'minimal-glass': {
        label: 'Minimal Glass',
        layout: 'stacked-schedule',
        eventWindow: 'current-upcoming',
        maxItems: 4,
        currentEmphasis: 'glow-frame',
        upcomingStyle: 'rows',
        upcomingOpacity: 86,
        currentTitleSize: 19,
        upcomingTitleSize: 14,
        style: { background: '#0f172acc', bgMode: 'solid', surface: '#ffffff12', accent: '#38bdf8', accentSecondary: '#818cf8', color: '#f8fafc', mutedColor: '#cbd5e1', borderColor: '#ffffff24', borderWidth: 1, radius: 16, blur: 16, fontFamily: "'Inter', sans-serif", fontWeight: '400' }
    },
    'neon-stage': {
        label: 'Neon Stage',
        layout: 'stacked-schedule',
        eventWindow: 'current-upcoming',
        maxItems: 4,
        currentEmphasis: 'glow-frame',
        upcomingStyle: 'cards',
        upcomingOpacity: 86,
        currentTitleSize: 20,
        upcomingTitleSize: 14,
        style: { background: '#0b0820f2', bgMode: 'gradient', bgGradientTo: '#240b36f2', surface: '#1a1138cc', accent: '#f43f5e', accentSecondary: '#22d3ee', color: '#ffffff', mutedColor: '#e2e8f0', borderColor: '#f43f5eaa', borderWidth: 2, borderStyle: 'neon-tube', borderGlow: { enabled: true, color: '#f43f5e', blur: 14, neon: true }, radius: 12, fontFamily: "'Orbitron', sans-serif", fontWeight: '400' }
    },
    'text-only': {
        label: 'Pure White Text (Transparent)',
        layout: 'stacked-schedule',
        eventWindow: 'current-upcoming',
        maxItems: 4,
        currentEmphasis: 'minimal',
        upcomingStyle: 'minimal',
        upcomingOpacity: 78,
        currentTitleSize: 22,
        upcomingTitleSize: 15,
        currentWeight: '700',
        upcomingWeight: '400',
        relativeTimeStyle: 'plain',
        style: { bgMode: 'transparent', background: 'transparent', surface: 'transparent', color: '#ffffff', mutedColor: '#e2e8f0', accent: '#ffffff', accentSecondary: '#cbd5e1', borderColor: 'transparent', borderWidth: 0, borderStyle: 'solid', borderGlow: { enabled: false }, borderAnimation: { type: 'none' }, radius: 0, blur: 0, shadow: 'none', textShadow: 'crisp', padding: 4, fontFamily: "'Inter', sans-serif", fontWeight: '400' }
    }
};

function normalizeTimeline(input = {}) {
    const src = input && typeof input === 'object' ? input : {};
    const segsRaw = Array.isArray(src.segments) && src.segments.length
        ? src.segments
        : [
            { id: 'tl_1', title: 'Intro & News', subtitle: 'Opening Desk', durationMin: 10 },
            { id: 'tl_2', title: 'Main Topic', subtitle: 'Deep Dive', durationMin: 25 },
            { id: 'tl_3', title: 'Live Q&A', subtitle: 'Community Mailbag', durationMin: 15 },
            { id: 'tl_4', title: 'Wrap-Up', subtitle: 'Credits & Raids', durationMin: 5 }
        ];
    const segments = segsRaw.slice(0, 30).map((s, idx) => ({
        id: txt(s?.id, `tl_${idx + 1}`, 40),
        title: txt(s?.title, `Segment ${idx + 1}`, 80),
        subtitle: txt(s?.subtitle, '', 80),
        durationMin: Math.round(clamp(s?.durationMin, 10, 0, 600))
    }));
    const baseFont = Math.round(clamp(src.fontSize, 14, 10, 36));
    const defaultWindow = src.layout === 'stacked-schedule' || src.layout === 'rotating-strip' ? 'current-upcoming' : 'all';
    const WEIGHTS = ['inherit', '400', '500', '600', '700', '800', '900'];
    const PLACE_4 = ['hidden', 'inline', 'stacked', 'with-title'];
    const PLACE_3 = ['hidden', 'inline', 'stacked'];
    const placeFrom = (explicit, legacyBool, defaultWhenTrue, list) => {
        if (explicit && list.includes(explicit)) return explicit;
        return legacyBool ? defaultWhenTrue : 'hidden';
    };
    const showSystem = src.showSystem !== false;
    const showYear = src.showYear !== false;
    const showSubtitle = src.showSubtitle !== false;
    const showPlayers = src.showPlayers !== false;
    const showHosts = src.showHosts === true;
    const showCommentators = src.showCommentators === true;
    const systemPlacement = placeFrom(src.systemPlacement, showSystem, 'inline', PLACE_4);
    const yearPlacement = placeFrom(src.yearPlacement, showYear, 'inline', PLACE_4);
    const subtitlePlacement = placeFrom(src.subtitlePlacement, showSubtitle, 'inline', PLACE_4);
    const playersPlacement = placeFrom(src.playersPlacement, showPlayers, 'inline', PLACE_3);
    const hostsPlacement = placeFrom(src.hostsPlacement, showHosts, 'stacked', PLACE_3);
    const commentatorsPlacement = placeFrom(src.commentatorsPlacement, showCommentators, 'stacked', PLACE_3);
    const defaultCurrentTimeMode = src.showDuration === false ? 'hidden' : 'duration';
    return {
        title: txt(src.title, 'RUN OF SHOW', 80),
        layout: pick(src.layout, ['horizontal', 'vertical', 'compact', 'stacked-schedule', 'rotating-strip'], 'horizontal'),
        sourceMode: pick(src.sourceMode, ['segments', 'set', 'schedule'], 'segments'),
        setId: txt(src.setId, '', 80),
        rowScope: normalizeRowScope(src.rowScope, 'all'),
        titleField: txt(src.titleField, 'label', 60),
        subtitleField: txt(src.subtitleField, '', 60),

        // Filtering & windowing
        eventWindow: pick(src.eventWindow, ['all', 'current-upcoming', 'upcoming-only'], defaultWindow),
        maxItems: Math.round(clamp(src.maxItems, 4, 1, 20)),
        hideCompleted: src.hideCompleted === true,
        rotateSeconds: Math.round(clamp(src.rotateSeconds, 12, 3, 120)),
        rotateTransition: pick(src.rotateTransition, ['choreographed-zoom', 'slide-up', 'fade', 'slide-left', 'none'], 'slide-up'),
        stripStyle: pick(src.stripStyle, ['horizontal', 'stacked-center'], 'horizontal'),

        // Current vs Upcoming emphasis & visual hierarchy
        currentEmphasis: pick(src.currentEmphasis, ['hero-card', 'accent-bar', 'glow-frame', 'solid-accent', 'minimal'], 'hero-card'),
        upcomingStyle: pick(src.upcomingStyle, ['cards', 'rows', 'dividers', 'minimal'], 'cards'),
        upcomingOpacity: Math.round(clamp(src.upcomingOpacity, 88, 30, 100)),
        pastOpacity: Math.round(clamp(src.pastOpacity, 48, 15, 100)),
        align: pick(src.align, ['left', 'center', 'right'], 'left'),

        // Labels & badge/time placement
        nowLabel: txt(src.nowLabel, 'NOW', 32),
        upNextLabel: txt(src.upNextLabel, 'UP NEXT', 32),
        upcomingHeader: txt(src.upcomingHeader, '', 48),
        currentBadgeMode: pick(src.currentBadgeMode, ['auto', 'up-next', 'now-and-up-next'], 'auto'),
        currentBadgePosition: pick(src.currentBadgePosition, ['above', 'inline', 'right'], 'above'),
        currentTimeMode: pick(src.currentTimeMode, ['hidden', 'duration', 'remaining'], defaultCurrentTimeMode),
        upcomingTimePosition: pick(src.upcomingTimePosition, ['right', 'left', 'below', 'inline-title'], 'right'),

        // Granular sizing & spacing
        fontSize: baseFont,
        headerSize: Math.round(clamp(src.headerSize, Math.max(11, baseFont - 1), 9, 36)),
        currentTitleSize: Math.round(clamp(src.currentTitleSize, baseFont + 4, 11, 56)),
        upcomingTitleSize: Math.round(clamp(src.upcomingTitleSize, baseFont, 10, 42)),
        metaSize: Math.round(clamp(src.metaSize, Math.max(10, baseFont - 2), 9, 28)),
        timeSize: Math.round(clamp(src.timeSize, Math.max(11, baseFont - 2), 9, 32)),
        badgeSize: Math.round(clamp(src.badgeSize, 10, 8, 24)),
        currentWeight: pick(String(src.currentWeight ?? 'inherit'), WEIGHTS, 'inherit'),
        upcomingWeight: pick(String(src.upcomingWeight ?? 'inherit'), WEIGHTS, 'inherit'),
        itemGap: Math.round(clamp(src.itemGap, 8, 2, 32)),
        currentPadding: Math.round(clamp(src.currentPadding, 12, 2, 36)),
        itemPadding: Math.round(clamp(src.itemPadding, 9, 2, 28)),
        itemRadius: Math.round(clamp(src.itemRadius, 8, 0, 28)),

        // Current vs Upcoming color overrides (empty = inherit from Display/Shared Theme)
        headerColor: optCol(src.headerColor),
        currentBg: optCol(src.currentBg),
        currentBorder: optCol(src.currentBorder),
        currentTitleColor: optCol(src.currentTitleColor),
        currentMetaColor: optCol(src.currentMetaColor),
        nowBadgeBg: optCol(src.nowBadgeBg),
        nowBadgeColor: optCol(src.nowBadgeColor),
        upcomingBg: optCol(src.upcomingBg),
        upcomingBorder: optCol(src.upcomingBorder),
        upcomingTitleColor: optCol(src.upcomingTitleColor),
        upcomingMetaColor: optCol(src.upcomingMetaColor),
        timePillBg: optCol(src.timePillBg),
        timePillColor: optCol(src.timePillColor),

        // Visibility & metadata toggles
        showHeader: src.showHeader !== false,
        showProgress: src.showProgress !== false,
        showDuration: src.showDuration !== false,
        showNumbers: src.showNumbers !== false,
        showCurrent: src.showCurrent !== false,
        showNowBadge: src.showNowBadge !== false,
        showRelativeTime: src.showRelativeTime !== false,
        relativeTimeStyle: pick(src.relativeTimeStyle, ['pill', 'plain', 'prefix', 'clock'], 'pill'),
        showPager: src.showPager !== false,
        showMeta: src.showMeta !== false,
        showSystem: systemPlacement !== 'hidden',
        showSystemTech: src.showSystemTech !== false,
        showYear: yearPlacement !== 'hidden',
        showPlayers: playersPlacement !== 'hidden',
        showHosts: hostsPlacement !== 'hidden',
        showCommentators: commentatorsPlacement !== 'hidden',
        showSubtitle: subtitlePlacement !== 'hidden',
        systemPlacement,
        yearPlacement,
        subtitlePlacement,
        playersPlacement,
        hostsPlacement,
        commentatorsPlacement,
        metaSeparator: pick(String(src.metaSeparator ?? ' · '), [' · ', ' | ', ' — ', ' / ', '  '], ' · '),
        playersLabel: src.playersLabel !== undefined ? String(src.playersLabel).trim().slice(0, 24) : '',
        hostsLabel: src.hostsLabel !== undefined ? String(src.hostsLabel).trim().slice(0, 24) : 'Host',
        commentatorsLabel: src.commentatorsLabel !== undefined ? String(src.commentatorsLabel).trim().slice(0, 24) : 'Comms',

        segments,
        style: normalizeCommonStyle(src.style, { padding: 14, radius: 12 })
    };
}

// ============================================================
// 9. HEAD-TO-HEAD COMPARISON / STAT SHEET
// ============================================================
const COMPARISON_PRESETS = {
    'matchup-desk': {
        label: 'Matchup Desk',
        layout: 'bars',
        style: { background: '#0b1222f2', bgMode: 'gradient', bgGradientTo: '#162447f2', surface: '#1e293bcc', accent: '#38bdf8', accentSecondary: '#f43f5e', color: '#f8fafc', mutedColor: '#94a3b8', borderColor: '#ffffff24', borderWidth: 1, radius: 14, fontFamily: "'Oswald', sans-serif", fontWeight: '400' }
    },
    'esports-compare': {
        label: 'Esports Compare',
        layout: 'versus',
        style: { background: '#090d1af5', bgMode: 'solid', surface: '#131d38cc', accent: '#22d3ee', accentSecondary: '#f43f5e', color: '#ffffff', mutedColor: '#94a3b8', borderColor: '#22d3ee88', borderWidth: 2, borderStyle: 'chamfer', radius: 8, fontFamily: "'Rajdhani', sans-serif", fontWeight: '400' }
    },
    'minimal-glass': {
        label: 'Minimal Glass',
        layout: 'bars',
        style: { background: '#0f172acc', bgMode: 'solid', surface: '#ffffff12', accent: '#38bdf8', accentSecondary: '#a855f7', color: '#f8fafc', mutedColor: '#cbd5e1', borderColor: '#ffffff26', borderWidth: 1, radius: 16, blur: 16, fontFamily: "'Inter', sans-serif", fontWeight: '400' }
    },
    'neon-showdown': {
        label: 'Neon Showdown',
        layout: 'versus',
        style: { background: '#0b0820f2', bgMode: 'gradient', bgGradientTo: '#240b36f2', surface: '#1a1138cc', accent: '#22d3ee', accentSecondary: '#f43f5e', color: '#ffffff', mutedColor: '#e2e8f0', borderColor: '#22d3eeaa', borderWidth: 2, borderStyle: 'neon-tube', borderGlow: { enabled: true, color: '#22d3ee', blur: 16, neon: true }, radius: 14, fontFamily: "'Orbitron', sans-serif", fontWeight: '400' }
    },
    'text-only': {
        label: 'Pure White Text (Transparent)',
        layout: 'compact',
        style: { bgMode: 'transparent', background: 'transparent', surface: 'transparent', color: '#ffffff', mutedColor: '#e2e8f0', accent: '#ffffff', accentSecondary: '#cbd5e1', borderColor: 'transparent', borderWidth: 0, borderStyle: 'solid', borderGlow: { enabled: false }, borderAnimation: { type: 'none' }, radius: 0, blur: 0, shadow: 'none', textShadow: 'crisp', padding: 6, fontFamily: "'Inter', sans-serif", fontWeight: '400' }
    }
};

function normalizeComparison(input = {}) {
    const src = input && typeof input === 'object' ? input : {};
    return {
        title: txt(src.title, 'HEAD TO HEAD', 80),
        layout: pick(src.layout, ['bars', 'versus', 'compact'], 'bars'),
        setId: txt(src.setId, '', 80),
        leftEntryId: txt(src.leftEntryId, '', 80),
        rightEntryId: txt(src.rightEntryId, '', 80),
        avatarField: txt(src.avatarField, '', 60),
        subtitleField: txt(src.subtitleField, '', 60),
        statFields: Array.isArray(src.statFields) ? src.statFields.map(f => txt(f, '', 60)).filter(Boolean).slice(0, 12) : [],
        leftColor: col(src.leftColor, '#38bdf8'),
        rightColor: col(src.rightColor, '#f43f5e'),
        showHeader: src.showHeader !== false,
        showAvatars: src.showAvatars !== false,
        showWinnerBadge: src.showWinnerBadge !== false,
        fontSize: Math.round(clamp(src.fontSize, 14, 10, 28)),
        style: normalizeCommonStyle(src.style, { padding: 18, radius: 14 })
    };
}

// ============================================================
// 10. CLOCK & DATE (DIGITAL + ANALOG)
// ============================================================
const CLOCK_PRESETS = {
    'broadcast-pill': {
        label: 'Broadcast Pill',
        mode: 'digital',
        layout: 'inline',
        dateFormat: 'iso',
        tzDisplay: 'short',
        showSeconds: true,
        style: { bgMode: 'gradient', background: '#2a7b9b66', bgGradientTo: '#57c78566', bgGradientAngle: 315, surface: '#182338aa', color: '#ffffffdd', mutedColor: '#e2e8f0cc', accent: '#7adb5c', accentSecondary: '#38bdf8', borderColor: '#7adb5c66', borderWidth: 1, radius: 8, blur: 8, shadow: 'soft', padding: 12, fontFamily: "'JetBrains Mono', monospace", fontWeight: '400' }
    },
    'studio-digital': {
        label: 'Studio Digital',
        mode: 'digital',
        layout: 'stacked',
        dateFormat: 'full',
        tzDisplay: 'short',
        showSeconds: true,
        style: { bgMode: 'solid', background: '#0b1120f2', surface: '#182338cc', color: '#f8fafc', mutedColor: '#94a3b8', accent: '#38bdf8', accentSecondary: '#818cf8', borderColor: '#38bdf855', borderWidth: 2, radius: 14, blur: 10, shadow: 'soft', padding: 16, fontFamily: "'Rajdhani', sans-serif", fontWeight: '400' }
    },
    'swiss-analog': {
        label: 'Swiss Analog',
        mode: 'analog',
        layout: 'stacked',
        dialStyle: 'ticks',
        secondMotion: 'tick',
        dateFormat: 'weekday-short',
        tzDisplay: 'none',
        showSeconds: true,
        style: { bgMode: 'solid', background: '#0f172af2', surface: '#1e293bcc', color: '#f8fafc', mutedColor: '#94a3b8', accent: '#ef4444', accentSecondary: '#38bdf8', borderColor: '#ffffff33', borderWidth: 2, radius: 999, blur: 10, shadow: 'soft', padding: 16, fontFamily: "'Inter', sans-serif", fontWeight: '400' }
    },
    'analog-desk': {
        label: 'Analog + Digital Desk',
        mode: 'analog-digital',
        layout: 'inline',
        dialStyle: 'numbers',
        secondMotion: 'tick',
        dateFormat: 'medium',
        tzDisplay: 'short',
        showSeconds: true,
        style: { bgMode: 'gradient', background: '#0b1222f2', bgGradientTo: '#162447f2', surface: '#1e293bcc', color: '#f8fafc', mutedColor: '#cbd5e1', accent: '#38bdf8', accentSecondary: '#f59e0b', borderColor: '#38bdf866', borderWidth: 2, radius: 16, blur: 12, shadow: 'soft', padding: 16, fontFamily: "'Montserrat', sans-serif", fontWeight: '400' }
    },
    'text-only': {
        label: 'Pure White Text (Transparent)',
        mode: 'digital',
        layout: 'inline',
        dateFormat: 'none',
        tzDisplay: 'none',
        showSeconds: true,
        style: { bgMode: 'transparent', background: 'transparent', surface: 'transparent', color: '#ffffff', mutedColor: '#e2e8f0', accent: '#ffffff', accentSecondary: '#cbd5e1', borderColor: 'transparent', borderWidth: 0, borderStyle: 'solid', borderGlow: { enabled: false }, borderAnimation: { type: 'none' }, radius: 0, blur: 0, shadow: 'none', textShadow: 'crisp', padding: 6, fontFamily: "'Inter', sans-serif", fontWeight: '400' }
    }
};

function normalizeClock(input = {}) {
    const src = input && typeof input === 'object' ? input : {};
    return {
        mode: pick(src.mode, ['digital', 'analog', 'analog-digital'], 'digital'),
        layout: pick(src.layout, ['inline', 'stacked', 'split', 'minimal'], 'inline'),
        hour12: src.hour12 !== false,
        showAmPm: src.showAmPm !== false,
        padHours: src.padHours === true,
        showSeconds: src.showSeconds !== false,
        colonStyle: pick(src.colonStyle, ['steady', 'blink', 'pulse'], 'steady'),
        dateFormat: pick(src.dateFormat, ['none', 'iso', 'short', 'medium', 'long', 'full', 'weekday-short', 'custom'], 'iso'),
        customDateFormat: txt(src.customDateFormat, 'YYYY-MM-DD', 60),
        timeZone: txt(src.timeZone, 'local', 64),
        tzDisplay: pick(src.tzDisplay, ['none', 'short', 'long', 'offset', 'custom'], 'short'),
        customTzLabel: txt(src.customTzLabel, '', 32),
        locale: txt(src.locale, 'en-US', 24),
        label: txt(src.label, '', 48),
        dialStyle: pick(src.dialStyle, ['ticks', 'numbers', 'roman', 'minimal', 'none'], 'ticks'),
        secondMotion: pick(src.secondMotion, ['tick', 'sweep'], 'tick'),
        dialSize: Math.round(clamp(src.dialSize, 132, 64, 360)),
        timeSize: Math.round(clamp(src.timeSize, 36, 14, 96)),
        dateSize: Math.round(clamp(src.dateSize, 15, 10, 42)),
        ampmScale: Math.round(clamp(src.ampmScale, 55, 30, 120)),
        tzScale: Math.round(clamp(src.tzScale, 48, 30, 120)),
        style: normalizeCommonStyle(src.style, { padding: 14, radius: 12 })
    };
}

module.exports = {
    SPLITS_PRESETS,
    normalizeSplits,
    TIMELINE_PRESETS,
    normalizeTimeline,
    COMPARISON_PRESETS,
    normalizeComparison,
    CLOCK_PRESETS,
    normalizeClock
};
