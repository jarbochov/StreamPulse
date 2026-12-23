'use strict';

const { normalizeCommonStyle } = require('./display-broadcast.cjs');
const { normalizeRowScope } = require('./display-source.cjs');
const { normalizeNumberAnim } = require('./number-anim.cjs');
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
// 4. AUTO-SORTED LEADERBOARD / STANDINGS
// ============================================================
const LEADERBOARD_PRESETS = {
    'esports-standings': {
        label: 'Esports Standings',
        layout: 'bars',
        highlightTop3: true,
        style: { background: '#090d1af2', bgMode: 'gradient', bgGradientTo: '#131d38f2', bgGradientAngle: 145, surface: '#182338cc', accent: '#38bdf8', accentSecondary: '#818cf8', color: '#f8fafc', mutedColor: '#94a3b8', borderColor: '#38bdf855', borderWidth: 2, radius: 12, fontFamily: "'Rajdhani', sans-serif", fontWeight: '400' }
    },
    'sports-table': {
        label: 'Sports Desk',
        layout: 'table',
        highlightTop3: true,
        style: { background: '#0f172af5', bgMode: 'solid', surface: '#1e293bcc', accent: '#f59e0b', accentSecondary: '#ef4444', color: '#ffffff', mutedColor: '#cbd5e1', borderColor: '#ffffff24', borderWidth: 1, radius: 8, fontFamily: "'Oswald', sans-serif", fontWeight: '400' }
    },
    'minimal-glass': {
        label: 'Minimal Glass',
        layout: 'compact',
        highlightTop3: false,
        style: { background: '#0f172acc', bgMode: 'solid', surface: '#ffffff12', accent: '#38bdf8', accentSecondary: '#a855f7', color: '#f8fafc', mutedColor: '#cbd5e1', borderColor: '#ffffff26', borderWidth: 1, radius: 16, blur: 16, fontFamily: "'Inter', sans-serif", fontWeight: '400' }
    },
    'neon-arcade': {
        label: 'Neon Arcade',
        layout: 'bars',
        highlightTop3: true,
        style: { background: '#0b0820f2', bgMode: 'gradient', bgGradientTo: '#240b36f2', surface: '#1a1138cc', accent: '#f43f5e', accentSecondary: '#22d3ee', color: '#ffffff', mutedColor: '#e2e8f0', borderColor: '#f43f5eaa', borderWidth: 2, borderStyle: 'neon-tube', borderGlow: { enabled: true, color: '#f43f5e', blur: 16, neon: true }, radius: 12, fontFamily: "'Orbitron', sans-serif", fontWeight: '400' }
    },
    'text-only': {
        label: 'Pure White Text (Transparent)',
        layout: 'compact',
        highlightTop3: false,
        showBar: false,
        style: { bgMode: 'transparent', background: 'transparent', surface: 'transparent', color: '#ffffff', mutedColor: '#e2e8f0', accent: '#ffffff', accentSecondary: '#cbd5e1', borderColor: 'transparent', borderWidth: 0, borderStyle: 'solid', borderGlow: { enabled: false }, borderAnimation: { type: 'none' }, radius: 0, blur: 0, shadow: 'none', textShadow: 'crisp', padding: 6, fontFamily: "'Inter', sans-serif", fontWeight: '400' }
    }
};

function normalizeLeaderboard(input = {}) {
    const src = input && typeof input === 'object' ? input : {};
    return {
        title: txt(src.title, 'LEADERBOARD', 80),
        showHeader: src.showHeader !== false,
        layout: pick(src.layout, ['bars', 'table', 'compact', 'podium'], 'bars'),
        setId: txt(src.setId, '', 80),
        rowScope: normalizeRowScope(src.rowScope, 'all'),
        scoreField: txt(src.scoreField, '', 60),
        subtitleField: txt(src.subtitleField, '', 60),
        avatarField: txt(src.avatarField, '', 60),
        sortDir: pick(src.sortDir, ['desc', 'asc'], 'desc'),
        maxRows: Math.round(clamp(src.maxRows, 8, 2, 30)),
        scorePrefix: txt(src.scorePrefix, '', 16),
        scoreSuffix: txt(src.scoreSuffix, ' pts', 16),
        showRank: src.showRank !== false,
        showAvatar: src.showAvatar !== false,
        showBar: src.showBar !== false,
        highlightTop3: src.highlightTop3 !== false,
        goldColor: col(src.goldColor, '#fbbf24'),
        silverColor: col(src.silverColor, '#cbd5e1'),
        bronzeColor: col(src.bronzeColor, '#f97316'),
        fontSize: Math.round(clamp(src.fontSize, 15, 11, 32)),
        rowGap: Math.round(clamp(src.rowGap, 8, 2, 24)),
        style: normalizeCommonStyle(src.style, { padding: 16, radius: 12 })
    };
}

// ============================================================
// 5. BROADCAST SCORE BUG / MATCH HUD
// ============================================================
const SCORE_BUG_PRESETS = {
    'broadcast-sports': {
        label: 'Broadcast Sports',
        layout: 'bar',
        style: { background: '#0b1222f5', bgMode: 'gradient', bgGradientTo: '#162447f5', bgGradientAngle: 90, surface: '#1e293bcc', accent: '#38bdf8', accentSecondary: '#f59e0b', color: '#ffffff', mutedColor: '#cbd5e1', borderColor: '#ffffff2e', borderWidth: 1, radius: 8, fontFamily: "'Oswald', sans-serif", fontWeight: '400' }
    },
    'esports-hud': {
        label: 'Esports HUD',
        layout: 'split',
        style: { background: '#090d1af5', bgMode: 'solid', surface: '#131d38cc', accent: '#22d3ee', accentSecondary: '#f43f5e', color: '#ffffff', mutedColor: '#94a3b8', borderColor: '#22d3ee99', borderWidth: 2, borderStyle: 'chamfer', radius: 6, fontFamily: "'Rajdhani', sans-serif", fontWeight: '400' }
    },
    'minimal-glass': {
        label: 'Minimal Glass',
        layout: 'bar',
        style: { background: '#0f172acc', bgMode: 'solid', surface: '#ffffff14', accent: '#38bdf8', accentSecondary: '#818cf8', color: '#f8fafc', mutedColor: '#cbd5e1', borderColor: '#ffffff2a', borderWidth: 1, radius: 14, blur: 16, fontFamily: "'Inter', sans-serif", fontWeight: '400' }
    },
    'neon-versus': {
        label: 'Neon Versus',
        layout: 'bar',
        style: { background: '#0c0820f2', bgMode: 'gradient', bgGradientTo: '#240b36f2', surface: '#1a1138cc', accent: '#f43f5e', accentSecondary: '#22d3ee', color: '#ffffff', mutedColor: '#e2e8f0', borderColor: '#f43f5eaa', borderWidth: 2, borderStyle: 'neon-tube', borderGlow: { enabled: true, color: '#f43f5e', blur: 16, neon: true }, radius: 12, fontFamily: "'Orbitron', sans-serif", fontWeight: '400' }
    },
    'text-only': {
        label: 'Pure White Text (Transparent)',
        layout: 'compact',
        style: { bgMode: 'transparent', background: 'transparent', surface: 'transparent', color: '#ffffff', mutedColor: '#e2e8f0', accent: '#ffffff', accentSecondary: '#cbd5e1', borderColor: 'transparent', borderWidth: 0, borderStyle: 'solid', borderGlow: { enabled: false }, borderAnimation: { type: 'none' }, radius: 0, blur: 0, shadow: 'none', textShadow: 'crisp', padding: 4, fontFamily: "'Inter', sans-serif", fontWeight: '400' }
    }
};

function normalizeSide(src = {}, fallback = {}) {
    const s = src && typeof src === 'object' ? src : {};
    return {
        name: txt(s.name, fallback.name || 'Team', 48),
        shortName: txt(s.shortName, fallback.shortName || '', 12),
        score: Math.round(clamp(s.score, fallback.score ?? 0, -9999, 99999)),
        series: Math.round(clamp(s.series, fallback.series ?? 0, 0, 15)),
        color: col(s.color, fallback.color || '#38bdf8'),
        logo: txt(s.logo, '', 400)
    };
}

function normalizeScoreBug(input = {}) {
    const src = input && typeof input === 'object' ? input : {};
    return {
        layout: pick(src.layout, ['bar', 'split', 'stacked', 'compact'], 'bar'),
        sourceMode: pick(src.sourceMode, ['manual', 'variables'], 'manual'),
        sideA: normalizeSide(src.sideA, { name: 'ALPHA', shortName: 'ALP', score: 0, series: 0, color: '#38bdf8' }),
        sideB: normalizeSide(src.sideB, { name: 'OMEGA', shortName: 'OMG', score: 0, series: 0, color: '#f43f5e' }),
        scoreAVar: txt(src.scoreAVar, '', 80),
        scoreBVar: txt(src.scoreBVar, '', 80),
        nameAVar: txt(src.nameAVar, '', 80),
        nameBVar: txt(src.nameBVar, '', 80),
        roundVar: txt(src.roundVar, '', 80),
        bestOf: pick(Number(src.bestOf) || 0, [0, 3, 5, 7, 9], 3),
        roundLabel: txt(src.roundLabel, 'MATCH 1', 40),
        showSeries: src.showSeries !== false,
        showRound: src.showRound !== false,
        showLogos: src.showLogos !== false,
        fontSize: Math.round(clamp(src.fontSize, 20, 12, 48)),
        style: normalizeCommonStyle(src.style, { padding: 10, radius: 10 })
    };
}

// ============================================================
// 6. LIVE STAT / KPI STRIP
// ============================================================
const KPI_STRIP_PRESETS = {
    'telemetry-bar': {
        label: 'Telemetry Bar',
        layout: 'horizontal',
        dividers: true,
        style: { background: '#0b1120f2', bgMode: 'solid', surface: '#182338cc', accent: '#38bdf8', accentSecondary: '#22c55e', color: '#f8fafc', mutedColor: '#94a3b8', borderColor: '#38bdf844', borderWidth: 1, radius: 12, fontFamily: "'JetBrains Mono', monospace", fontWeight: '400' }
    },
    'esports-hud': {
        label: 'Esports HUD',
        layout: 'horizontal',
        dividers: true,
        style: { background: '#090d1af5', bgMode: 'gradient', bgGradientTo: '#162040f5', surface: '#131d38cc', accent: '#22d3ee', accentSecondary: '#a855f7', color: '#ffffff', mutedColor: '#94a3b8', borderColor: '#22d3ee88', borderWidth: 2, borderStyle: 'chamfer', radius: 6, fontFamily: "'Rajdhani', sans-serif", fontWeight: '400' }
    },
    'minimal-glass': {
        label: 'Minimal Glass',
        layout: 'grid',
        dividers: false,
        style: { background: '#0f172acc', bgMode: 'solid', surface: '#ffffff12', accent: '#38bdf8', accentSecondary: '#818cf8', color: '#f8fafc', mutedColor: '#cbd5e1', borderColor: '#ffffff24', borderWidth: 1, radius: 16, blur: 16, fontFamily: "'Inter', sans-serif", fontWeight: '400' }
    },
    'neon-matrix': {
        label: 'Neon Matrix',
        layout: 'horizontal',
        dividers: true,
        style: { background: '#0b0820f2', bgMode: 'gradient', bgGradientTo: '#240b36f2', surface: '#1a1138cc', accent: '#f43f5e', accentSecondary: '#22d3ee', color: '#ffffff', mutedColor: '#e2e8f0', borderColor: '#f43f5eaa', borderWidth: 2, borderStyle: 'neon-tube', borderGlow: { enabled: true, color: '#f43f5e', blur: 14, neon: true }, radius: 12, fontFamily: "'Orbitron', sans-serif", fontWeight: '400' }
    },
    'text-only': {
        label: 'Pure White Text (Transparent)',
        layout: 'horizontal',
        dividers: false,
        style: { bgMode: 'transparent', background: 'transparent', surface: 'transparent', color: '#ffffff', mutedColor: '#e2e8f0', accent: '#ffffff', accentSecondary: '#cbd5e1', borderColor: 'transparent', borderWidth: 0, borderStyle: 'solid', borderGlow: { enabled: false }, borderAnimation: { type: 'none' }, radius: 0, blur: 0, shadow: 'none', textShadow: 'crisp', padding: 4, fontFamily: "'Inter', sans-serif", fontWeight: '400' }
    }
};

function normalizeKpiStrip(input = {}) {
    const src = input && typeof input === 'object' ? input : {};
    const itemsRaw = Array.isArray(src.items) && src.items.length
        ? src.items
        : [
            { id: 'kpi_1', label: 'DEATHS', sourceType: 'template', valueTemplate: '0', variableName: '', timerId: '', prefix: '', suffix: '', accent: '' },
            { id: 'kpi_2', label: 'ATTEMPTS', sourceType: 'template', valueTemplate: '12', variableName: '', timerId: '', prefix: '#', suffix: '', accent: '' },
            { id: 'kpi_3', label: 'BEST PACE', sourceType: 'template', valueTemplate: '-0:14', variableName: '', timerId: '', prefix: '', suffix: '', accent: '#22c55e' }
        ];
    const items = itemsRaw.slice(0, 12).map((it, idx) => ({
        id: txt(it?.id, `kpi_${idx + 1}`, 40),
        label: txt(it?.label, `METRIC ${idx + 1}`, 48),
        sourceType: pick(it?.sourceType, ['variable', 'timer', 'template'], 'template'),
        variableName: txt(it?.variableName, '', 80),
        timerId: txt(it?.timerId, '', 80),
        valueTemplate: txt(it?.valueTemplate, '0', 120),
        prefix: txt(it?.prefix, '', 16),
        suffix: txt(it?.suffix, '', 16),
        accent: it?.accent ? col(it.accent, '') : ''
    }));
    return {
        layout: pick(src.layout, ['horizontal', 'vertical', 'grid'], 'horizontal'),
        columns: Math.round(clamp(src.columns, 3, 1, 6)),
        dividers: src.dividers !== false,
        flashOnChange: src.flashOnChange !== false,
        numberAnim: normalizeNumberAnim(src.numberAnim),
        valueSize: Math.round(clamp(src.valueSize, 26, 14, 56)),
        labelSize: Math.round(clamp(src.labelSize, 11, 9, 24)),
        items,
        style: normalizeCommonStyle(src.style, { padding: 14, radius: 12 })
    };
}

module.exports = {
    LEADERBOARD_PRESETS,
    normalizeLeaderboard,
    SCORE_BUG_PRESETS,
    normalizeScoreBug,
    KPI_STRIP_PRESETS,
    normalizeKpiStrip
};
