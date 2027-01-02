const fs = require('fs');
const path = require('path');
const { normalizeNumericBindings } = require('../../shared/numeric-bindings.cjs');
const { normalizeDisplayBinding } = require('../../shared/variable-displays.cjs');
const { normalizeRowScope, normalizeMemberSource, normalizeMemberFilters } = require('../../shared/display-source.cjs');
const { normalizeNumberAnim } = require('../../shared/number-anim.cjs');
const { normalizeBadgeTransition } = require('../../shared/badge-transitions.cjs');
const { normalizeLayerMotion } = require('../../shared/element-motion.cjs');
const { sanitizeOverlayId } = require('./game-plan');
const { safeWriteFileSync: defaultSafeWrite } = require('../routes/helpers');
const { settings: normalizePollSettings } = require('../../public/js/poll-widget');
const { createTakeoverScheduler } = require('./overlay-takeovers');

const DEFAULT_RANDOMIZER_PRESETS = [
    {
        id: 'jackbox',
        name: 'Jackbox Party Games (60 Games)',
        buttonPreset: 'games',
        quotePreset: 'hype',
        winnerHeader: 'NEXT GAME TO PLAY',
        winnerSub: 'Booting up... prepare your phones!',
        choices: [
            "Bidiots", "Blather Round", "Bomb Corp", "Bracketeering", "Champ'd Up",
            "Civic Doodle", "Devils and the Details", "Dictionarium", "Dodo Re Mi",
            "Drawful", "Drawful 2", "Drawful Dirty", "Drawful Animate", "Earwax",
            "Fakin' It", "Fakin' It All Night Long", "Fibbage", "Fibbage 2", "Fibbage 3",
            "Fibbage 4", "Fibbage XL", "FixyText", "Guesspionage", "Hypnotorious",
            "Job Job", "Joke Boat", "Junktopia", "Let Me Finish", "Lie Swatter",
            "Mad Verse City", "Monster Seeking Monster", "Nonsensory", "Patently Stupid",
            "Push the Button", "Poll Mine", "Quiplash", "Quiplash 2", "Quiplash 3",
            "Quiplash XL", "Quixort", "Rifftrax: the Game", "Role Models", "Roomerang",
            "Split the Room", "Survey Scramble", "Survive the Internet", "Talking Points",
            "Tee K.O.", "Tee K.O. 2", "Timejinx", "Trivia Murder Party",
            "Trivia Murder Party 2", "Use Your Words", "Weapons Drawn",
            "Wheel of Enormous Proportions", "Word Spud", "You Don't Know Jack 2015",
            "You Don't Know Jack Full Stream", "Zeeple Dome", "What the Dub"
        ]
    },
    {
        id: 'decision',
        name: 'Quick Decision (Yes / No / Maybe)',
        buttonPreset: 'chaos',
        quotePreset: 'multiverse',
        winnerHeader: 'THE ORACLE HAS SPOKEN',
        winnerSub: 'The timeline has shifted. Fate is sealed.',
        choices: [
            "Yes, absolutely!", "No way", "Ask chat", "Spin again",
            "Definitely yes", "Hard no", "Maybe later", "Roll a die"
        ]
    },
    {
        id: 'punishments',
        name: 'Stream Challenges & Punishments',
        buttonPreset: 'punish',
        quotePreset: 'roast',
        winnerHeader: 'PUNISHMENT CHOSEN',
        winnerSub: 'No mercy. Do not pass GO. Fate is sealed.',
        choices: [
            "10 Pushups / Situps", "Hydrate check (huge gulp)", "Chat picks next music track",
            "Play next round one-handed", "Give a VIP/Sub badge shoutout", "No talking for 3 minutes",
            "Switch camera angle / face cam zoom", "Sing a 15-second jingle"
        ]
    }
];

const DEFAULT_RANDOMIZER_BUTTON_PRESETS = [
    {
        id: 'chaos',
        name: 'Chaos & Mayhem (Original Randomizer)',
        phrases: [
            "Let Chaos Reign!", "Shake It Up!", "Spin the Wheel of Destiny!",
            "Summon Randomness!", "Unleash the Fates!", "Roll the Cosmic Dice!",
            "Mayhem Mode!", "Toss into the Void!", "Destiny, Take the Wheel!",
            "Invoke the Randomizer!", "Disorder, Please!", "Activate Quantum Luck!",
            "Who Knows?!", "Bring the Pandemonium!", "Release the Kraken!",
            "YOLO Button!", "Throw a Curveball!", "Hurl into Uncertainty!",
            "Choose or Lose!", "Hit Me With Chaos!", "Spin and Grin!",
            "Let the Universe Decide!", "Go Bananas!", "SLAM IT ON IN THERE!",
            "Guess You'll Die?", "Hey look over there!", "LET IT BURN",
            "Punch it Margaret!", "What's the Worst That Could Happen?"
        ]
    },
    {
        id: 'games',
        name: 'Game Night & Jackbox',
        phrases: [
            "Pick Next Game!", "Spin the Wheel!", "What Are We Playing?",
            "Game On!", "Wheel of Destiny", "Next Up!", "Choose the Game!"
        ]
    },
    {
        id: 'punish',
        name: 'Challenges & Punishments',
        phrases: [
            "Choose My Fate!", "Spin the Wheel of Pain!", "Hit Me With It!",
            "No Mercy!", "I Regret Nothing!", "Make Me Suffer!"
        ]
    },
    {
        id: 'simple',
        name: 'Simple & Direct',
        phrases: [
            "Spin", "Randomize", "Roll the Dice", "Decide Now"
        ]
    }
];

const DEFAULT_RANDOMIZER_QUOTE_PRESETS = [
    {
        id: 'multiverse',
        name: 'Multiverse Respin Quotes (15 Lines)',
        quotes: [
            "The timeline has shifted. But is this really better?",
            "Another universe, another glorious outcome.",
            "You just quantum-leaped to a new result!",
            "That butterfly just flapped its wings. Welcome to a new timeline.",
            "The fabric of fate is fraying. Result updated!",
            "You have rewound the cosmic clock. Again.",
            "A ripple in the multiverse delivers a different destiny.",
            "Parallel worlds say hello! Enjoy your alternate fate.",
            "The universe blinks. Your wish is (randomly) granted.",
            "You've seen another potential future. Satisfied?",
            "You've created a new branch of reality. Good luck!",
            "Another roll, another dimension.",
            "Multiverse roulette: new path unlocked.",
            "Alternate luck engaged. Fate is fickle.",
            "You glitched the matrix. This is your new outcome."
        ]
    },
    {
        id: 'hype',
        name: 'Stream Hype & Victory',
        quotes: [
            "A champion emerges from the chaos!", "Bow down to the chosen destiny!",
            "History has been made on stream!", "The gods of RNG have smiled upon us!",
            "Absolute perfection. No notes.", "Destiny has chosen its champion!"
        ]
    },
    {
        id: 'roast',
        name: 'Sarcastic & Chat Roasts',
        quotes: [
            "Blame RNG, not your lack of skill.", "Chat is in absolute shambles right now.",
            "Quantum luck has spoken. Strictly no refunds!", "Honestly, that looks like a skill issue.",
            "Do not pass GO. Do not collect 200 bits.", "Could have been worse. Probably."
        ]
    },
    {
        id: 'minimal',
        name: 'Short & Clean',
        quotes: [
            "Fate is sealed.", "Next up on stream.", "Here we go!",
            "The universe has spoken.", "Decision locked in."
        ]
    }
];

const RANDOMIZER_HISTORY_LIMITS = [25, 50, 100, 250];

function normalizeRandomizerPreset(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const id = String(raw.id || '').trim();
    if (!id) return null;
    const name = String(raw.name || id).trim();
    const choices = Array.isArray(raw.choices) ? raw.choices.map(c => String(c).trim()).filter(Boolean) : [];
    const validModes = ['equal', 'manual', 'growth', 'momentum'];
    const weightMode = validModes.includes(raw.weightMode) ? raw.weightMode : 'equal';
    const settingsRaw = raw.weightSettings || {};
    const weightSettings = {
        step: Math.max(0.1, Math.min(100, Number(settingsRaw.step) || 1)),
        max: Math.max(1, Math.min(1000, Number(settingsRaw.max) || 20)),
        base: Math.max(0.1, Math.min(100, Number(settingsRaw.base) || 1))
    };
    const weights = {};
    if (raw.weights && typeof raw.weights === 'object') {
        for (const [k, v] of Object.entries(raw.weights)) {
            const num = Number(v);
            if (!Number.isNaN(num) && num > 0) weights[k] = Math.round(num * 100) / 100;
        }
    }
    const choiceStats = {};
    if (raw.choiceStats && typeof raw.choiceStats === 'object') {
        for (const [k, v] of Object.entries(raw.choiceStats)) {
            if (v && typeof v === 'object') {
                choiceStats[k] = {
                    picks: Math.max(0, Number(v.picks) || 0),
                    unpickedSpins: Math.max(0, Number(v.unpickedSpins) || 0),
                    effectiveWeight: Math.max(0.01, Number(v.effectiveWeight) || 1)
                };
            }
        }
    }
    const deckLogo = raw.deckLogo !== undefined ? String(raw.deckLogo || '').trim() : undefined;
    const deckWatermark = raw.deckWatermark !== undefined ? String(raw.deckWatermark || '').trim() : undefined;
    const eliminationMode = !!raw.eliminationMode;
    const eliminated = Array.isArray(raw.eliminated)
        ? [...new Set(raw.eliminated.map(c => String(c).trim()).filter(c => c && choices.includes(c)))]
        : [];
    const historyLimit = RANDOMIZER_HISTORY_LIMITS.includes(Number(raw.historyLimit)) ? Number(raw.historyLimit) : 100;
    const spinHistory = Array.isArray(raw.spinHistory)
        ? raw.spinHistory.filter(h => h && typeof h === 'object').slice(-historyLimit).map(h => ({
            type: ['reset', 'manual'].includes(h.type) ? h.type : 'spin',
            winner: String(h.winner || ''),
            eliminated: !!h.eliminated,
            at: Number(h.at) || 0
        }))
        : [];
    return {
        ...raw,
        id,
        name,
        choices,
        eliminationMode,
        eliminated,
        historyLimit,
        spinHistory,
        weightMode,
        weightSettings,
        weights,
        choiceStats,
        ...(deckLogo !== undefined ? { deckLogo } : {}),
        ...(deckWatermark !== undefined ? { deckWatermark } : {})
    };
}

function getEffectiveWeights(preset, choiceList = null) {
    const choices = choiceList || preset?.choices || [];
    const mode = preset?.weightMode || 'equal';
    const baseMap = preset?.weights || {};
    const statsMap = preset?.choiceStats || {};
    const settings = preset?.weightSettings || { step: 1, max: 20, base: 1 };
    const defaultBase = settings.base || 1;

    const weights = {};
    let totalWeight = 0;

    for (const c of choices) {
        let w = 1;
        const userBase = baseMap[c] != null ? Number(baseMap[c]) : defaultBase;
        if (mode === 'equal') {
            w = 1;
        } else if (mode === 'manual') {
            w = Math.max(0.01, userBase);
        } else if (mode === 'growth' || mode === 'momentum') {
            if (statsMap[c]?.effectiveWeight != null) {
                w = Math.max(0.01, Number(statsMap[c].effectiveWeight));
            } else {
                w = Math.max(0.01, userBase);
            }
        }
        weights[c] = Math.round(w * 100) / 100;
        totalWeight += weights[c];
    }
    totalWeight = Math.round(totalWeight * 100) / 100;
    return { weights, totalWeight, mode };
}

function pickWeightedWinner(choices, weightsMap = {}) {
    if (!choices || !choices.length) return { winner: 'Winner', winnerIndex: -1 };
    let total = 0;
    const entries = choices.map((c, idx) => {
        const w = Math.max(0.01, Number(weightsMap[c]) || 1);
        total += w;
        return { choice: c, index: idx, weight: w };
    });
    let rnd = Math.random() * total;
    for (const entry of entries) {
        if (rnd < entry.weight) {
            return { winner: entry.choice, winnerIndex: entry.index };
        }
        rnd -= entry.weight;
    }
    const last = entries[entries.length - 1];
    return { winner: last.choice, winnerIndex: last.index };
}

function updatePresetWeightsAfterSpin(preset, winner) {
    if (!preset || (preset.weightMode !== 'growth' && preset.weightMode !== 'momentum')) {
        return preset;
    }
    const mode = preset.weightMode;
    const settings = preset.weightSettings || { step: 1, max: 20, base: 1 };
    const step = settings.step || 1;
    const max = settings.max || 20;
    const defaultBase = settings.base || 1;
    const baseMap = preset.weights || {};
    const stats = preset.choiceStats = preset.choiceStats || {};

    const choices = preset.choices || [];
    for (const c of choices) {
        if (!stats[c]) {
            const b = baseMap[c] != null ? Number(baseMap[c]) : defaultBase;
            stats[c] = { picks: 0, unpickedSpins: 0, effectiveWeight: b };
        }
    }

    if (mode === 'growth') {
        for (const c of choices) {
            const isWinner = c.toLowerCase() === String(winner).toLowerCase();
            const b = baseMap[c] != null ? Number(baseMap[c]) : defaultBase;
            if (isWinner) {
                stats[c].picks = (stats[c].picks || 0) + 1;
                stats[c].unpickedSpins = 0;
                stats[c].effectiveWeight = b;
            } else {
                stats[c].unpickedSpins = (stats[c].unpickedSpins || 0) + 1;
                const nextW = Math.min(max, (stats[c].effectiveWeight || b) + step);
                stats[c].effectiveWeight = Math.round(nextW * 100) / 100;
            }
        }
    } else if (mode === 'momentum') {
        for (const c of choices) {
            const isWinner = c.toLowerCase() === String(winner).toLowerCase();
            const b = baseMap[c] != null ? Number(baseMap[c]) : defaultBase;
            if (isWinner) {
                stats[c].picks = (stats[c].picks || 0) + 1;
                stats[c].unpickedSpins = 0;
                const nextW = Math.min(max, (stats[c].effectiveWeight || b) + step);
                stats[c].effectiveWeight = Math.round(nextW * 100) / 100;
            } else {
                stats[c].unpickedSpins = (stats[c].unpickedSpins || 0) + 1;
            }
        }
    }

    return preset;
}

function resetPresetWeights(preset, mode = '') {
    if (!preset) return null;
    const defaultBase = preset.weightSettings?.base || 1;
    if (mode === 'equal' || preset.weightMode === 'equal') {
        preset.weights = {};
        for (const c of (preset.choices || [])) {
            preset.weights[c] = defaultBase;
        }
    }
    const baseMap = preset.weights || {};
    const stats = {};
    for (const c of (preset.choices || [])) {
        const b = baseMap[c] != null ? Number(baseMap[c]) : defaultBase;
        stats[c] = { picks: 0, unpickedSpins: 0, effectiveWeight: b };
    }
    preset.choiceStats = stats;
    return preset;
}

// Inserts the copy after its source in `presets`; returns null when the source is unknown.
function duplicateRandomizerPreset(presets, id) {
    const index = presets.findIndex(p => p.id === id);
    if (index === -1) return null;
    const source = presets[index];
    const ids = new Set(presets.map(p => p.id));
    const names = new Set(presets.map(p => String(p.name).toLowerCase()));
    const now = Date.now();
    let copyId = `preset_${now}`;
    for (let n = 2; ids.has(copyId); n++) copyId = `preset_${now}_${n}`;
    const baseName = String(source.name).replace(/ \(Copy(?: \d+)?\)$/i, '');
    let name = `${baseName} (Copy)`;
    for (let n = 2; names.has(name.toLowerCase()); n++) name = `${baseName} (Copy ${n})`;
    const copy = normalizeRandomizerPreset({
        ...globalThis.structuredClone(source),
        id: copyId,
        name,
        choiceStats: {},
        eliminated: [],
        spinHistory: [],
        createdAt: now,
        updatedAt: now
    });
    presets.splice(index + 1, 0, copy);
    return copy;
}


const TEXT_SOURCE_TYPES = new Set(['text', 'random-text', 'markdown']);
const TEXT_SOURCE_EXTS = new Set(['.txt', '.md', '.markdown', '.text']);
const TEXT_SOURCE_MAX_BYTES = 512 * 1024;
const CUSTOM_OVERLAY_ELEMENT_TYPES = new Set(['text', 'random-text', 'markdown', 'image', 'video', 'shape', 'embed', 'progress', 'poll', 'game-list', 'qr', 'alert', 'slideshow', 'icon', 'cutout', 'pattern', 'procedural-pattern', 'speaker-badge', 'data-display']);
const PAGE_TRANSITIONS = ['none', 'fade', 'slide', 'morph'];
const Motion = require('../../public/js/motion-easing');
const isPageEasing = name => Motion.isEasing(name);
const PAGE_ENTER_EXITS = ['fade', 'slide', 'zoom', 'none'];
const PAGE_DIRECTIONS = ['left', 'right', 'up', 'down'];
const { BORDER_STYLES, BORDER_ANIM_TYPES } = require('../../shared/border-catalog.cjs');
const BORDER_PLACEMENTS = ['inside', 'center', 'outside'];
const TEXT_ANIM_TYPES = [
    'none',
    'pulse', 'heartbeat', 'float', 'wave', 'wiggle', 'wobble', 'shake', 'swing', 'bounce', 'glitch',
    'word-bounce', 'word-wave', 'word-wiggle', 'word-wobble', 'word-pop', 'word-reveal',
    'char-bounce', 'char-wave', 'char-wiggle', 'char-wobble', 'char-jitter', 'char-pop', 'typing', 'matrix'
];
const TEXT_ANIM_MODES = ['loop', 'once'];
const IMAGE_GROUP_LAYOUTS = ['row', 'column', 'grid', 'overlap', 'cards', 'chips', 'spotlight', 'banners', 'stagger'];
const IMAGE_GROUP_SHAPES = ['rounded', 'circle', 'square', 'squircle', 'hexagon', 'diamond', 'octagon'];
const IMAGE_GROUP_ASPECTS = ['1:1', '4:3', '16:9', '3:4', '21:9'];
const IMAGE_GROUP_LABEL_POSITIONS = ['below', 'above', 'left', 'right', 'inside-bottom', 'inside-top', 'split'];
const IMAGE_GROUP_FIELD_ROLES = ['title', 'subtitle', 'badge', 'accent', 'caption'];
const IMAGE_GROUP_SLOTS = ['main', 'header', 'footer', 'leading', 'trailing', 'avatar-top', 'avatar-bottom', 'corner-tl', 'corner-tr', 'corner-bl', 'corner-br', 'avatar-tl', 'avatar-tr', 'avatar-bl', 'avatar-br'];
const IMAGE_GROUP_FIELD_ALIGNS = ['auto', 'left', 'center', 'right'];
const IMAGE_GROUP_CARD_WIDTH_MODES = ['auto', 'full', 'fixed'];
const PATTERN_LAYOUTS = ['grid', 'brick', 'stagger', 'alternating', 'checkerboard'];
const PATTERN_SYMMETRIES = ['none', 'quad', 'radial'];
const PATTERN_MOTIONS = ['none', 'scroll', 'alt-rows', 'alt-cols', 'weave', 'sway', 'spin', 'scroll-spin', 'wave', 'float', 'drift', 'orbit', 'pulse', 'pan', 'sweep', 'fall', 'aurora', 'flow'];
const PATTERN_TRACK_MODES = ['uniform', 'opposite', 'stagger', 'sine', 'alternate-stop', 'alt-rows', 'stagger-rows', 'alt-cols', 'stagger-cols'];
const PATTERN_FLIPS = ['none', 'tilt', 'h', 'v', 'both'];
const PATTERN_BLENDS = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'luminosity', 'plus-lighter'];
const PATTERN_HUE_SHIFTS = ['none', 'cycle', 'wave-x', 'wave-y'];
const PATTERN_ASPECT_RATIOS = ['1:1', '16:9', '4:3', '3:2', '2:1', '3:4', '9:16', 'natural'];
const PATTERN_DISTRIBUTIONS = ['diagonal', 'row', 'col', 'grid', 'random'];
const PATTERN_PALETTES = ['dual', 'multicolor', 'christmas', 'autumn', 'halloween', 'winter', 'valentines', 'neon', 'warm', 'cool', 'pastel', 'forest', 'sunset', 'synthwave', 'galaxy', 'terracotta', 'vaporwave', 'ocean', 'royal', 'sakura', 'coffee', 'monochrome'];
const PATTERN_FILL_MODES = ['tinted', 'solid', 'outline'];
const PATTERN_IN_PLACE_MODES = ['auto', 'gentle', 'pulse', 'sparkle', 'none'];
const PATTERN_SPIN_MODES = ['none', 'auto', 'spin', 'reverse', 'sway'];
const PATTERN_PAN_DIRECTIONS = ['continuous', 'oscillate'];
const PATTERN_COLOR_MODES = ['mosaic', 'radial', 'rows', 'columns', 'diagonal', 'spiral', 'checker'];
const PATTERN_COLOR_ANIMS = ['none', 'cycle', 'breathe', 'rainbow', 'wave-x', 'wave-y', 'wave-diag', 'radial-wave'];
const SNOWFLAKE_STYLES = ['all', 'dendrite', 'plate', 'fern', 'rosette', 'cross', 'needle'];

function normalizeSpeakerBadge(badge = {}) {
    const rawSpeaker = badge?.speaker && typeof badge.speaker === 'object' ? badge.speaker : {};
    const rawCallIn = rawSpeaker?.callIn && typeof rawSpeaker.callIn === 'object' ? rawSpeaker.callIn : {};
    const rawAudio = badge?.audio && typeof badge.audio === 'object' ? badge.audio : {};
    const rawReaction = badge?.reaction && typeof badge.reaction === 'object' ? badge.reaction : {};

    const callIn = {
        enabled: rawCallIn.enabled === true,
        statusText: String(rawCallIn.statusText || 'ON THE LINE').trim().slice(0, 40) || 'ON THE LINE',
        location: String(rawCallIn.location || '').trim().slice(0, 80),
        statusColor: /^#[0-9a-f]{6}$/i.test(String(rawCallIn.statusColor || '')) ? rawCallIn.statusColor : '#22c55e',
        showLocation: rawCallIn.showLocation !== false
    };

    const speaker = {
        name: String(rawSpeaker.name || 'Alex Rivera').trim().slice(0, 80) || 'Alex Rivera',
        handle: String(rawSpeaker.handle || '').trim().slice(0, 60),
        pronouns: String(rawSpeaker.pronouns || '').trim().slice(0, 30),
        avatarSrc: String(rawSpeaker.avatarSrc || '').trim().slice(0, 500),
        avatarShape: ['circle', 'squircle', 'square'].includes(rawSpeaker.avatarShape) ? rawSpeaker.avatarShape : 'circle',
        avatarScale: Math.max(0.5, Math.min(2, Number.isFinite(Number(rawSpeaker.avatarScale)) && rawSpeaker.avatarScale != null ? Number(rawSpeaker.avatarScale) : 1)),
        iconScale: Math.max(0.5, Math.min(1.8, Number.isFinite(Number(rawSpeaker.iconScale)) && rawSpeaker.iconScale != null ? Number(rawSpeaker.iconScale) : 1)),
        showAvatar: rawSpeaker.showAvatar !== false,
        showHandle: rawSpeaker.showHandle !== false,
        showPronouns: rawSpeaker.showPronouns !== false,
        callIn
    };

    const audio = {
        inputName: String(rawAudio.inputName || 'Mic/Aux').trim().slice(0, 100) || 'Mic/Aux',
        thresholdDb: Math.max(-80, Math.min(0, Math.round(Number.isFinite(Number(rawAudio.thresholdDb)) && rawAudio.thresholdDb != null ? Number(rawAudio.thresholdDb) : -36))),
        holdMs: Math.max(50, Math.min(2000, Math.round(Number(rawAudio.holdMs) || 280)))
    };

    const reaction = {
        highlightBorder: rawReaction.highlightBorder !== false,
        activeColor: /^#[0-9a-f]{6}$/i.test(String(rawReaction.activeColor || '')) ? rawReaction.activeColor : '#6366f1',
        idleBorderColor: String(rawReaction.idleBorderColor || 'rgba(255, 255, 255, 0.12)').slice(0, 60),
        borderWidth: Math.max(0, Math.min(20, Math.round(Number(rawReaction.borderWidth ?? 2) || 0))),
        glowSpread: Math.max(0, Math.min(60, Math.round(Number(rawReaction.glowSpread ?? 12) || 0))),
        visualizer: ['bars', 'wave', 'pulse-ring', 'both', 'none'].includes(rawReaction.visualizer) ? rawReaction.visualizer : 'bars',
        barCount: Math.max(3, Math.min(9, Math.round(Number(rawReaction.barCount) || 5))),
        visualizerPosition: ['inline', 'avatar-badge', 'bottom'].includes(rawReaction.visualizerPosition) ? rawReaction.visualizerPosition : 'inline',
        visualizerColor: rawReaction.visualizerColor === 'match' || /^#[0-9a-f]{6}$/i.test(String(rawReaction.visualizerColor || '')) ? rawReaction.visualizerColor : 'match',
        motionPop: rawReaction.motionPop !== false,
        dimWhenIdle: rawReaction.dimWhenIdle === true,
        idleOpacity: Math.max(0.1, Math.min(1.0, Math.round((Number(rawReaction.idleOpacity) || 0.7) * 100) / 100))
    };

    const layout = ['horizontal', 'compact-pill', 'vertical-card', 'cspan-banner', 'avatar-only'].includes(badge?.layout)
        ? badge.layout
        : 'horizontal';

    return {
        speaker,
        audio,
        reaction,
        layout,
        autoSize: badge?.autoSize !== false,
        paddingX: badge?.paddingX != null && Number.isFinite(Number(badge.paddingX)) ? Math.max(0, Math.min(64, Number(badge.paddingX))) : null,
        paddingY: badge?.paddingY != null && Number.isFinite(Number(badge.paddingY)) ? Math.max(0, Math.min(64, Number(badge.paddingY))) : null,
        typography: {
            subtitleFontFamily: String(badge?.typography?.subtitleFontFamily || '').trim().slice(0, 120),
            pillFontFamily: String(badge?.typography?.pillFontFamily || '').trim().slice(0, 120)
        }
    };
}

function normalizePattern(p = {}, isProcedural = false) {
    const num = (value, min, max, fallback) => (Number.isFinite(Number(value)) && value !== '' && value !== null ? Math.max(min, Math.min(max, Number(value))) : fallback);
    let rawLayout = p.layout;
    let rawMotion = p.motion;
    let rawSymmetry = p.symmetry;
    let rawKaleidoMorph = p.kaleidoMorph;
    if (!PATTERN_SYMMETRIES.includes(rawSymmetry)) {
        if (rawLayout === 'kaleidoscope-quad') {
            rawSymmetry = 'quad';
            rawLayout = 'grid';
        } else if (rawLayout === 'kaleidoscope-radial') {
            rawSymmetry = 'radial';
            rawLayout = 'grid';
        } else if (rawMotion === 'kaleidoscope') {
            rawSymmetry = 'radial';
            rawKaleidoMorph = true;
            rawMotion = 'none';
        } else {
            rawSymmetry = 'none';
        }
    }
    if (rawLayout === 'kaleidoscope-quad' || rawLayout === 'kaleidoscope-radial') rawLayout = 'grid';
    if (rawMotion === 'kaleidoscope') {
        rawKaleidoMorph = true;
        rawMotion = 'none';
    }
    const isPreset = isProcedural || p.sourceType === 'preset';
    const motion = PATTERN_MOTIONS.includes(rawMotion) ? rawMotion : (isPreset ? 'drift' : 'scroll');
    const defaultTrack = (motion === 'alt-rows' || motion === 'alt-cols') ? 'opposite' : 'uniform';
    const sourceType = (p.sourceType === 'icon' || p.sourceType === 'preset') ? p.sourceType : (isPreset ? 'preset' : 'image');
    const layout = PATTERN_LAYOUTS.includes(rawLayout) ? rawLayout : 'brick';
    const symmetry = PATTERN_SYMMETRIES.includes(rawSymmetry) ? rawSymmetry : 'none';
    const defaultOffsetX = layout === 'brick' ? 50 : 0;
    const defaultOffsetY = layout === 'stagger' ? 50 : 0;
    const tiles = (Array.isArray(p.tiles) ? p.tiles : []).slice(0, 3).map(raw => {
        const t = raw && typeof raw === 'object' ? raw : {};
        return {
            sourceType: t.sourceType === 'icon' ? 'icon' : 'image',
            src: String(t.src || '').trim().slice(0, 2000),
            content: String(t.content || 'fa-solid fa-star').trim().slice(0, 200),
            color: String(t.color || '#ffffff').trim().slice(0, 80),
            scale: Math.round(num(t.scale, 25, 200, 100))
        };
    });
    const cleanAccent = String(p.accent && p.accent !== 'transparent' ? p.accent : '#58a6ff').slice(0, 80);
    const cleanSecondary = String(p.secondary && p.secondary !== 'transparent' ? p.secondary : cleanAccent).slice(0, 80);
    const rawPalette = String(p.palette || '').trim().slice(0, 64);
    const palette = (PATTERN_PALETTES.includes(rawPalette) || rawPalette === 'custom' || /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(rawPalette))
        ? rawPalette
        : 'dual';
    const customColors = Array.isArray(p.customColors)
        ? p.customColors.map(c => String(c || '').trim().slice(0, 80)).filter(Boolean).slice(0, 8)
        : [];
    const fillMode = PATTERN_FILL_MODES.includes(p.fillMode) ? p.fillMode : 'tinted';
    const defaultFillOpacity = fillMode === 'solid' ? 100 : (fillMode === 'outline' ? 0 : 30);
    const fillOpacity = Math.round(num(p.fillOpacity, 0, 100, defaultFillOpacity));
    const inPlace = PATTERN_IN_PLACE_MODES.includes(p.inPlace) ? p.inPlace : (motion !== 'none' ? 'auto' : 'none');
    const snowflakeStyle = SNOWFLAKE_STYLES.includes(p.snowflakeStyle) ? p.snowflakeStyle : 'all';
    const sizeVariance = Math.round(num(p.sizeVariance ?? p.scaleJitter, 0, 100, 0));
    const scatter = Math.round(num(p.scatter ?? p.positionJitter, 0, 100, 0));
    const inPlaceSpeed = Math.round(num(p.inPlaceSpeed ?? p.twinkleSpeed, 0.2, 10, 1) * 10) / 10;
    const spin = PATTERN_SPIN_MODES.includes(p.spin) ? p.spin : 'auto';
    const spinSpeed = Math.round(num(p.spinSpeed, 0.1, 120, isPreset ? 1 : 8) * 10) / 10;
    const panDirection = PATTERN_PAN_DIRECTIONS.includes(p.panDirection) ? p.panDirection : 'continuous';
    const panAngle = Math.round(num(p.panAngle, 0, 360, 45));
    const vignette = Math.round(num(p.vignette, 0, 100, 0));
    const vignetteColor = String(p.vignetteColor || '#000000').slice(0, 80);
    const rotationVariance = Math.round(num(p.rotationVariance ?? p.rotationJitter, 0, 100, 0));
    const colorMode = PATTERN_COLOR_MODES.includes(p.colorMode) ? p.colorMode : 'mosaic';
    const colorAnim = PATTERN_COLOR_ANIMS.includes(p.colorAnim) ? p.colorAnim : 'none';
    const colorSpeed = Math.round(num(p.colorSpeed, 0.1, 10, 1) * 10) / 10;
    const colorAnimStrength = Math.round(num(p.colorAnimStrength, 0, 100, 100));
    const colorAnimScale = Math.round(num(p.colorAnimScale, 25, 400, 100));
    const defaultDensity = p.preset === 'sunburst' ? 28 : (p.preset === 'starfield' ? 600 : (p.preset === 'sparkles' ? 75 : 100));
    const density = Math.round(num(p.density, 4, 8000, defaultDensity));
    return {
        sourceType,
        tileDistribution: PATTERN_DISTRIBUTIONS.includes(p.tileDistribution) ? p.tileDistribution : 'diagonal',
        tile1Scale: Math.round(num(p.tile1Scale, 25, 200, 100)),
        tiles,
        preset: String(p.preset || 'hexagons').slice(0, 40),
        palette,
        ...(customColors.length >= 2 ? { customColors } : {}),
        fillMode,
        fillOpacity,
        inPlace,
        inPlaceSpeed,
        spin,
        spinSpeed,
        panDirection,
        panAngle,
        vignette,
        vignetteColor,
        rotationVariance,
        colorMode,
        colorAnim,
        colorSpeed,
        colorAnimStrength,
        colorAnimScale,
        density,
        snowflakeStyle,
        sizeVariance,
        scatter,
        accent: cleanAccent,
        secondary: cleanSecondary,
        color: String(p.color || 'transparent').slice(0, 80),
        lineWidth: Math.max(0, Math.min(50, Number(p.lineWidth) || 0)),
        scale: Math.max(10, Math.min(1000, Math.round(Number(p.scale) || 100))),
        layout,
        symmetry,
        kaleidoMorph: rawKaleidoMorph !== undefined ? Boolean(rawKaleidoMorph) : true,
        kaleidoSpeed: Math.round(num(p.kaleidoSpeed ?? p.spinSpeed, 0.5, 120, 8) * 10) / 10,
        kaleidoDirection: p.kaleidoDirection === 'ccw' ? 'ccw' : (p.spinDirection === 'ccw' ? 'ccw' : 'cw'),
        kaleidoDepth: Math.round(num(p.kaleidoDepth ?? p.waveAmount, 5, 100, 35)),
        aspectRatio: PATTERN_ASPECT_RATIOS.includes(p.aspectRatio) ? p.aspectRatio : '1:1',
        tileSize: Math.round(num(p.tileSize, 16, 1024, 96)),
        gap: Math.round(num(p.gap, 0, 256, 16)),
        offsetX: Math.round(num(p.offsetX, 0, 100, defaultOffsetX)),
        offsetY: Math.round(num(p.offsetY, 0, 100, defaultOffsetY)),
        angle: Math.round(num(p.angle, -180, 180, -15)),
        tileAngle: Math.round(num(p.tileAngle, -180, 180, 0)),
        alternateFlip: PATTERN_FLIPS.includes(p.alternateFlip) ? p.alternateFlip : 'tilt',
        tileOpacity: Math.round(num(p.tileOpacity, 0.05, 1, 1) * 100) / 100,
        altOpacity: Math.round(num(p.altOpacity, 0, 1, 0.4) * 100) / 100,
        altScale: Math.round(num(p.altScale, 10, 200, 100)),
        blendMode: PATTERN_BLENDS.includes(p.blendMode) ? p.blendMode : 'normal',
        wedges: Math.round(num(p.wedges, 4, 16, 6) / 2) * 2,
        feather: Math.round(num(p.feather, 0, 100, 0)),
        motion,
        trackMode: PATTERN_TRACK_MODES.includes(p.trackMode) ? p.trackMode : defaultTrack,
        scrollAngle: Math.round(num(p.scrollAngle, 0, 360, 315)),
        speed: Math.round(num(p.speed, 0.1, 120, (isPreset ? 1 : 12)) * 10) / 10,
        spinDirection: ['cw', 'ccw', 'alternate'].includes(p.spinDirection) ? p.spinDirection : 'cw',
        waveAmount: Math.round(num(p.waveAmount, 5, 100, 25)),
        hueShift: PATTERN_HUE_SHIFTS.includes(p.hueShift) ? p.hueShift : 'none',
        hueSpeed: Math.round(num(p.hueSpeed, 1, 120, 12) * 10) / 10,
        hueJitter: Math.round(num(p.hueJitter, 0, 180, 0)),
        brightnessJitter: Math.round(num(p.brightnessJitter, 0, 50, 0)),
        saturationJitter: Math.round(num(p.saturationJitter, 0, 50, 0)),
        scaleJitter: Math.round(num(p.scaleJitter, 0, 50, 0)),
        rotationJitter: Math.round(num(p.rotationJitter, 0, 180, 0)),
        positionJitter: Math.round(num(p.positionJitter, 0, 50, 0)),
        animateJitter: p.animateJitter === true,
        jitterSpeed: Math.round(num(p.jitterSpeed, 0.5, 60, 6) * 10) / 10,
        twinkle: Math.round(num(p.twinkle, 0, 100, 0)),
        twinkleSpeed: Math.round(num(p.twinkleSpeed, 0.5, 30, 4) * 10) / 10
    };
}

function normalizeGradient(g) {
    g = g || {};
    const rawMid = String(g.mid || '').trim().slice(0, 160);
    const rawColors = Array.isArray(g.colors)
        ? g.colors.map(c => String(c || '').trim().slice(0, 160)).filter(c => c && c !== 'transparent' && c !== 'none').slice(0, 8)
        : [];
    const colors = rawColors.length >= 2 ? rawColors : undefined;
    const paletteId = typeof g.paletteId === 'string' && g.paletteId.trim()
        ? g.paletteId.trim().slice(0, 64)
        : '';
    const from = colors ? colors[0] : String(g.from || '#1f6feb').slice(0, 160);
    const to = colors ? colors[colors.length - 1] : String(g.to || '#8957e5').slice(0, 160);
    const mid = colors
        ? (colors.length === 3 ? colors[1] : '')
        : (rawMid && rawMid !== 'transparent' && rawMid !== 'none' ? rawMid : '');
    return {
        enabled: g.enabled === true,
        from,
        to,
        angle: Number.isFinite(Number(g.angle)) && g.angle !== '' && g.angle !== null ? Math.max(0, Math.min(360, Number(g.angle))) : 135,
        type: g.type === 'radial' ? 'radial' : 'linear',
        blendMode: g.blendMode === 'stepped' ? 'stepped' : 'smooth',
        spread: Number.isFinite(Number(g.spread)) && g.spread !== '' && g.spread !== null ? Math.max(10, Math.min(400, Number(g.spread))) : 100,
        repeat: g.repeat === true,
        mid,
        ...(colors ? { colors } : {}),
        ...(paletteId ? { paletteId } : {}),
        position: ['center', 'top', 'bottom', 'left', 'right'].includes(g.position) ? g.position : 'center',
        animate: g.animate === true,
        speed: Math.max(1, Math.min(120, Number(g.speed) || 8))
    };
}

function normalizeBorderGlow(g = {}) {
    return {
        enabled: g.enabled === true,
        color: String(g.color || '').slice(0, 80),
        blur: Math.max(0, Math.min(100, Math.round(Number(g.blur ?? 16)))),
        spread: Math.max(0, Math.min(50, Math.round(Number(g.spread ?? 2)))),
        neon: g.neon === true,
        inner: g.inner === true
    };
}

function normalizeInnerShadow(s = {}) {
    return {
        blur: Math.max(0, Math.min(100, Math.round(Number(s.blur) || 0))),
        spread: Math.max(0, Math.min(50, Math.round(Number(s.spread) || 0))),
        x: Math.max(-50, Math.min(50, Math.round(Number(s.x) || 0))),
        y: Math.max(-50, Math.min(50, Math.round(Number(s.y) || 0))),
        color: String(s.color || 'rgba(0,0,0,0.5)').slice(0, 80)
    };
}

function normalizeBorderAnimation(a = {}) {
    const rawColor3 = String(a.color3 || '').trim().slice(0, 80);
    return {
        type: BORDER_ANIM_TYPES.includes(a.type) ? a.type : 'none',
        speed: Math.max(0.5, Math.min(60, Math.round((Number(a.speed) || 4) * 10) / 10)),
        color2: String(a.color2 || '').slice(0, 80),
        color3: rawColor3 && rawColor3 !== 'transparent' && rawColor3 !== 'none' ? rawColor3 : '',
        size: Math.max(5, Math.min(100, Math.round(Number(a.size) || 35))),
        mode: ['spotlight', 'two-tone', 'fade-white', 'fade-black', 'rainbow'].includes(a.mode) ? a.mode : 'spotlight',
        direction: ['cw', 'ccw', 'alternate'].includes(a.direction) ? a.direction : 'cw'
    };
}

function normalizeRetro(retro = {}) {
    const num = (value, min, max, fallback) => (Number.isFinite(Number(value)) && value !== '' && value !== null ? Math.max(min, Math.min(max, Number(value))) : fallback);
    const bool = value => value === true || value === 'true' || value === 1;

    let display = ['none', 'crt', 'lcd'].includes(retro.display) ? retro.display : 'none';
    if (retro.type === 'crt' && display === 'none') display = 'crt';
    if (retro.type === 'lcd' && display === 'none') display = 'lcd';

    const vhs = bool(retro.vhs) || retro.signal === 'vhs' || retro.type === 'vhs';
    const ntsc = bool(retro.ntsc) || retro.signal === 'ntsc' || retro.type === 'ntsc';
    const staticSignal = bool(retro.static) || retro.signal === 'static' || retro.type === 'static';

    let scanlineScale = 1.0;
    if (retro.crtScanlineScale != null) {
        scanlineScale = num(retro.crtScanlineScale, 0.2, 6.0, 1.0);
    } else if (retro.crtScanlineSize != null || retro.scanlineSize != null) {
        scanlineScale = num(Number(retro.crtScanlineSize ?? retro.scanlineSize) / 4.0, 0.2, 6.0, 1.0);
    }

    let maskScale = 1.0;
    if (retro.crtMaskScale != null) {
        maskScale = num(retro.crtMaskScale, 0.2, 6.0, 1.0);
    } else if (retro.crtMaskSize != null || retro.maskSize != null) {
        maskScale = num(Number(retro.crtMaskSize ?? retro.maskSize) / 2.0, 0.2, 6.0, 1.0);
    }

    const mask = ['none', 'aperture', 'slot', 'dot', 'slot-mask', 'shadow-mask'].includes(retro.crtMask || retro.mask)
        ? (retro.crtMask || retro.mask)
        : 'aperture';

    const lcdPalette = ['default', 'dmg-green', 'pocket', 'cyber-blue', 'amber', 'gameboy-color', 'virtual-boy'].includes(retro.lcdPalette || retro.palette)
        ? (retro.lcdPalette || retro.palette)
        : 'default';

    return {
        display,
        vhs,
        ntsc,
        static: staticSignal,

        // CRT Screen
        crtScanlines: num(retro.crtScanlines ?? retro.scanlines, 0, 100, 45),
        crtScanlineScale: scanlineScale,
        crtScanlineSize: scanlineScale * 4.0,
        crtCurvature: num(retro.crtCurvature ?? retro.curvature, 0, 60, 12),
        crtBloom: num(retro.crtBloom ?? retro.bloom, 0, 100, 25),
        crtVignette: num(retro.crtVignette ?? retro.vignette, 0, 100, 20),
        crtMask: mask,
        crtMaskScale: maskScale,
        crtMaskSize: maskScale * 2.0,
        crtMaskStrength: num(retro.crtMaskStrength, 0, 100, 35),
        crtInterlace: num(retro.crtInterlace, 0, 100, 0),

        // LCD Screen
        lcdGrid: num(retro.lcdGrid ?? retro.grid, 0, 100, 35),
        lcdPalette,
        lcdGhosting: num(retro.lcdGhosting, 0, 100, 0),

        // VHS Signal
        vhsJitter: num(retro.vhsJitter ?? retro.jitter, 0, 100, 25),
        vhsGlitch: num(retro.vhsGlitch ?? retro.glitch, 0, 100, 20),
        vhsChroma: num(retro.vhsChroma ?? retro.chromatic, 0, 100, 20),
        vhsNoise: num(retro.vhsNoise ?? retro.noise, 0, 100, 15),
        vhsHeadNoise: num(retro.vhsHeadNoise, 0, 100, 25),

        // NTSC Signal
        ntscBleed: num(retro.ntscBleed ?? retro.bleed, 0, 100, 30),
        ntscGhost: num(retro.ntscGhost ?? retro.ghosting, 0, 100, 25),
        ntscNoise: num(retro.ntscNoise ?? retro.noise, 0, 100, 12),
        ntscHue: num(retro.ntscHue, -30, 30, 0),

        // TV Static & White Noise
        staticNoise: num(retro.staticNoise ?? retro.noise, 0, 100, 55),
        staticScale: num(retro.staticScale ?? retro.noiseScale, 1.0, 10.0, 2.0),
        staticSpeed: num(retro.staticSpeed ?? retro.noiseSpeed, 2, 60, 16),
        staticPure: bool(retro.staticPure),
        staticColor: bool(retro.staticColor),
        staticGlitch: num(retro.staticGlitch ?? retro.glitch, 0, 100, 40),
        staticRoll: num(retro.staticRoll ?? retro.roll, 0, 100, 15)
    };
}

function normalizeMediaFilter(f = {}) {
    const hex = (value, fallback) => (/^#[0-9a-f]{6}$/i.test(String(value || '')) ? String(value).toLowerCase() : fallback);
    const num = (value, min, max, fallback) => (Number.isFinite(Number(value)) && value !== '' && value !== null ? Math.max(min, Math.min(max, Number(value))) : fallback);
    const ht = f.halftone || {};
    return {
        blur: num(f.blur, 0, 60, 0),
        brightness: num(f.brightness, 0, 200, 100),
        contrast: num(f.contrast, 0, 200, 100),
        saturate: num(f.saturate, 0, 300, 100),
        grayscale: num(f.grayscale, 0, 100, 0),
        tint: { enabled: f.tint?.enabled === true, color: hex(f.tint?.color, '#000000'), opacity: num(f.tint?.opacity, 0, 1, 0.4) },
        duotone: {
            enabled: f.duotone?.enabled === true, dark: hex(f.duotone?.dark, '#1b1464'), light: hex(f.duotone?.light, '#ff9de2'),
            animate: ['none', 'blend', 'hue', 'both'].includes(f.duotone?.animate) ? f.duotone.animate : 'none',
            dark2: hex(f.duotone?.dark2, '#0b3d2e'), light2: hex(f.duotone?.light2, '#7dffb2'), speed: num(f.duotone?.speed, 1, 60, 6)
        },
        grain: { enabled: f.grain?.enabled === true, amount: num(f.grain?.amount, 0, 1, 0.25), size: num(f.grain?.size, 0.5, 4, 1), animate: f.grain?.animate !== false },
        halftone: {
            mode: [
                'none', 'dots', 'lines', 'crosshatch',
                'bayer', 'bayer-2', 'bayer-4', 'bayer-8', 'bayer-16',
                'cluster-4', 'cluster-8', 'lines-h', 'blue-noise', 'custom',
                'floyd-steinberg', 'atkinson', 'sierra-lite', 'sierra', 'burkes', 'jarvis',
                'pixelate'
            ].includes(ht.mode) ? ht.mode : 'none',
            size: Math.round(num(ht.size, 1, 48, 8)),
            angle: Math.round(num(ht.angle, -180, 180, 45)),
            threshold: Math.round(num(ht.threshold, 5, 95, 50)),
            softness: Math.round(num(ht.softness, 0, 100, 12)),
            pixelSize: Math.round(num(ht.pixelSize, 1, 32, 1)),
            levels: Math.round(num(ht.levels, 2, 16, 4)),
            colorMode: ['manga', 'ink-only', 'color'].includes(ht.colorMode) ? ht.colorMode : 'manga',
            customMatrix: String(ht.customMatrix || '').slice(0, 500),
            inkColor: hex(ht.inkColor, '#0f172a'),
            paperColor: hex(ht.paperColor, '#ffffff'),
            invert: ht.invert === true,
            fadeMode: ['none', 'linear', 'radial'].includes(ht.fadeMode) ? ht.fadeMode : 'none',
            fadeAngle: Math.round(num(ht.fadeAngle, 0, 360, 135)),
            fadeCenterX: Math.round(num(ht.fadeCenterX, 0, 100, 50)),
            fadeCenterY: Math.round(num(ht.fadeCenterY, 0, 100, 50)),
            fadeStart: Math.round(num(ht.fadeStart, 0, 100, 15)),
            fadeEnd: Math.round(num(ht.fadeEnd, 0, 100, 85)),
            fadeInvert: ht.fadeInvert === true,
            fadeStyle: ['dots', 'blend'].includes(ht.fadeStyle) ? ht.fadeStyle : 'dots'
        },
        retro: normalizeRetro(f.retro || {})
    };
}

function normalizeAssetTagList(input) {
    const seen = new Set();
    const out = [];
    for (const raw of Array.isArray(input) ? input : String(input || '').split(',')) {
        const tag = String(raw || '').trim().replace(/\s+/g, ' ').slice(0, 30);
        if (tag && !seen.has(tag.toLowerCase())) { seen.add(tag.toLowerCase()); out.push(tag); }
    }
    return out;
}

const ASSET_KIND_BY_EXT = {
    '.png': 'image', '.jpg': 'image', '.jpeg': 'image', '.gif': 'image', '.webp': 'image', '.svg': 'image',
    '.mp4': 'video', '.webm': 'video', '.ogg': 'video',
    '.ttf': 'font', '.otf': 'font', '.woff': 'font', '.woff2': 'font',
    '.mp3': 'audio', '.wav': 'audio', '.m4a': 'audio', '.aac': 'audio', '.oga': 'audio',
    '.txt': 'text', '.md': 'text', '.markdown': 'text', '.text': 'text', '.csv': 'text'
};
const assetKind = name => ASSET_KIND_BY_EXT[path.extname(name).toLowerCase()] || 'other';
const assetLabel = name => name.replace(/^[a-z0-9]{6,}-/, '').replace(/\.[A-Za-z0-9]+$/, '').replace(/^[-_.]+|[-_.]+$/g, '');
const assetFontFamily = name => assetLabel(name).replace(/[^a-zA-Z0-9 _-]+/g, '').replace(/[-_]+/g, ' ').trim() || 'Uploaded Font';

const assetNameBoundary = '(?![A-Za-z0-9._%-])';
const escapeRegExp = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function assetReferencedIn(text, name, family) {
    if (new RegExp(`/custom-overlay-assets/${escapeRegExp(encodeURIComponent(name))}${assetNameBoundary}`).test(text) || new RegExp(`/custom-overlay-assets/${escapeRegExp(name)}${assetNameBoundary}`).test(text)) return true;
    return !!family && (text.includes(`'${family}'`) || text.includes(JSON.stringify(family)));
}

function rewriteAssetReferences(text, oldName, newName, oldFamily, newFamily) {
    let result = text;
    for (const [from, to] of [[encodeURIComponent(oldName), encodeURIComponent(newName)], [oldName, newName]]) {
        result = result.replace(new RegExp(`/custom-overlay-assets/${escapeRegExp(from)}${assetNameBoundary}`, 'g'), `/custom-overlay-assets/${to}`);
    }
    if (oldFamily && newFamily && oldFamily !== newFamily) {
        result = result.split(`'${oldFamily}'`).join(`'${newFamily}'`);
        result = result.split(JSON.stringify(oldFamily)).join(JSON.stringify(newFamily));
    }
    return result;
}

function normalizeTextAnimation(ta = {}) {
    return {
        type: TEXT_ANIM_TYPES.includes(ta?.type) ? ta.type : 'none',
        mode: TEXT_ANIM_MODES.includes(ta?.mode) ? ta.mode : 'loop',
        delay: Math.max(0, Math.min(30, Math.round((Number(ta?.delay) || 0) * 10) / 10)),
        speed: Math.max(0.3, Math.min(30, Number(ta?.speed) || 3)),
        intensity: Math.max(10, Math.min(100, Math.round(Number(ta?.intensity) || 50)))
    };
}

function normalizeBlurFill(raw) {
    const b = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const clamp = (v, fb, min, max) => {
        const n = Number(v);
        return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fb;
    };
    return {
        blur: clamp(b.blur, 24, 0, 80),
        dim: clamp(b.dim, 30, 0, 85),
        zoom: clamp(b.zoom, 112, 100, 200),
        shadow: clamp(b.shadow, 45, 0, 100)
    };
}

const PAGE_STATE_STYLE_KEYS = [
    'fontFamily', 'fontSize', 'fontWeight', 'color', 'textAlign', 'verticalAlign', 'lineHeight', 'letterSpacing',
    'textTransform', 'textDecoration', 'fontStyle', 'tabularNums', 'background', 'fill', 'borderColor', 'borderWidth',
    'borderStyle', 'borderPlacement', 'borderRadius', 'borderRadiusCorners', 'padding', 'opacity', 'rotate', 'blur', 'shape',
    'objectFit', 'blurFill', 'focusX', 'focusY', 'gradient', 'textGradient', 'borderGradient', 'borderGlow', 'borderAnimation',
    'shadow', 'innerShadow', 'textStroke', 'textShadow', 'textAnimation'
];
const isClearedStyle = value => value === null || (typeof value === 'string' && !value.trim());

// A cleared (null or empty) override is saved as the element default, so it still differs from the base style.
function normalizePageStateStyle(rawStyle = {}, entry = {}, defaultStyle = () => ({})) {
    const s = (rawStyle && typeof rawStyle === 'object' && !Array.isArray(rawStyle)) ? rawStyle : {};
    const out = {};
    const pickStr = (k, max = 120) => {
        const val = s[k] !== undefined ? s[k] : entry[k];
        if (typeof val === 'string' && val.trim()) out[k] = val.trim().slice(0, max);
    };
    const pickNum = (k, min, max, round = false) => {
        const rawVal = s[k] !== undefined ? s[k] : entry[k];
        if (rawVal !== undefined && rawVal !== null && rawVal !== '' && Number.isFinite(Number(rawVal))) {
            const clamped = Math.max(min, Math.min(max, Number(rawVal)));
            out[k] = round ? Math.round(clamped) : clamped;
        }
    };
    const pickEnum = (k, allowed) => {
        const val = s[k] !== undefined ? s[k] : entry[k];
        if (allowed.includes(val)) out[k] = val;
    };
    pickStr('fontFamily', 120);
    pickNum('fontSize', 8, 400);
    pickStr('fontWeight', 20);
    pickStr('color', 160);
    pickEnum('textAlign', ['left', 'center', 'right']);
    pickEnum('verticalAlign', ['top', 'middle', 'bottom']);
    pickNum('lineHeight', 0.5, 3);
    pickNum('letterSpacing', -10, 50);
    pickEnum('textTransform', ['none', 'uppercase', 'lowercase', 'capitalize']);
    pickEnum('textDecoration', ['none', 'underline', 'line-through']);
    pickEnum('fontStyle', ['normal', 'italic']);
    if (s.tabularNums !== undefined) out.tabularNums = s.tabularNums === true;
    pickStr('background', 160);
    pickStr('fill', 80);
    pickStr('borderColor', 160);
    pickNum('borderWidth', 0, 40);
    pickEnum('borderStyle', BORDER_STYLES);
    pickEnum('borderPlacement', BORDER_PLACEMENTS);
    pickNum('borderRadius', 0, 200, true);
    if (s.borderRadiusCorners && typeof s.borderRadiusCorners === 'object') {
        const cornerVal = v => Math.max(0, Math.min(200, Math.round(Number(v) || 0)));
        out.borderRadiusCorners = {
            enabled: s.borderRadiusCorners.enabled === true,
            tl: cornerVal(s.borderRadiusCorners.tl),
            tr: cornerVal(s.borderRadiusCorners.tr),
            br: cornerVal(s.borderRadiusCorners.br),
            bl: cornerVal(s.borderRadiusCorners.bl)
        };
    }
    pickNum('padding', 0, 200);
    pickNum('opacity', 0, 1);
    pickNum('rotate', -360, 360);
    pickNum('blur', 0, 60);
    pickEnum('shape', ['rectangle', 'circle', 'pill', 'line']);
    pickEnum('objectFit', ['cover', 'contain', 'contain-blur']);
    if (s.blurFill && typeof s.blurFill === 'object') out.blurFill = normalizeBlurFill(s.blurFill);
    pickNum('focusX', 0, 100);
    pickNum('focusY', 0, 100);
    if (s.gradient && typeof s.gradient === 'object') out.gradient = normalizeGradient(s.gradient);
    if (s.textGradient && typeof s.textGradient === 'object') out.textGradient = normalizeGradient(s.textGradient);
    if (s.borderGradient && typeof s.borderGradient === 'object') out.borderGradient = normalizeGradient(s.borderGradient);
    if (s.borderGlow && typeof s.borderGlow === 'object') out.borderGlow = normalizeBorderGlow(s.borderGlow);
    if (s.borderAnimation && typeof s.borderAnimation === 'object') out.borderAnimation = normalizeBorderAnimation(s.borderAnimation);
    if (s.shadow && typeof s.shadow === 'object') {
        out.shadow = {
            blur: Math.max(0, Math.min(100, Number(s.shadow.blur) || 0)),
            color: String(s.shadow.color || 'rgba(0,0,0,0.5)').slice(0, 80)
        };
    }
    if (s.innerShadow && typeof s.innerShadow === 'object') out.innerShadow = normalizeInnerShadow(s.innerShadow);
    if (s.textStroke && typeof s.textStroke === 'object') {
        out.textStroke = {
            width: Math.max(0, Math.min(20, Number(s.textStroke.width) || 0)),
            color: String(s.textStroke.color || '#000000').slice(0, 80)
        };
    }
    if (s.textShadow && typeof s.textShadow === 'object') {
        out.textShadow = {
            blur: Math.max(0, Math.min(60, Number(s.textShadow.blur) || 0)),
            x: Number.isFinite(Number(s.textShadow.x)) ? Math.max(-40, Math.min(40, Math.round(Number(s.textShadow.x)))) : 0,
            y: Number.isFinite(Number(s.textShadow.y)) ? Math.max(-40, Math.min(40, Math.round(Number(s.textShadow.y)))) : 2,
            color: String(s.textShadow.color || 'rgba(0,0,0,0.7)').slice(0, 80)
        };
    }
    if (s.textAnimation && typeof s.textAnimation === 'object') {
        out.textAnimation = normalizeTextAnimation(s.textAnimation);
    }
    for (const key of PAGE_STATE_STYLE_KEYS) {
        if (isClearedStyle(s[key])) out[key] = defaultStyle()[key];
    }
    return Object.keys(out).length ? out : undefined;
}

function normalizePageStates(raw, defaultStyle) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
    const out = {};
    for (const [rawPid, entry] of Object.entries(raw)) {
        const pid = sanitizeOverlayId(rawPid).slice(0, 40);
        if (!pid || !entry || typeof entry !== 'object') continue;
        const clean = {};
        const hasNumber = key => entry[key] !== undefined && entry[key] !== null && entry[key] !== '' && Number.isFinite(Number(entry[key]));
        if (hasNumber('x')) clean.x = Math.round(Number(entry.x));
        if (hasNumber('y')) clean.y = Math.round(Number(entry.y));
        if (hasNumber('width')) clean.width = Math.max(1, Math.min(3840, Math.round(Number(entry.width))));
        if (hasNumber('height')) clean.height = Math.max(1, Math.min(2160, Math.round(Number(entry.height))));
        if (typeof entry.visible === 'boolean') clean.visible = entry.visible;
        if (hasNumber('opacity')) clean.opacity = Math.max(0, Math.min(1, Number(entry.opacity)));
        if (hasNumber('rotate')) clean.rotate = Math.max(-360, Math.min(360, Number(entry.rotate)));
        if (hasNumber('borderRadius')) clean.borderRadius = Math.max(0, Math.min(200, Math.round(Number(entry.borderRadius))));
        if (hasNumber('feather')) clean.feather = Math.max(0, Math.min(100, Math.round(Number(entry.feather))));
        if (['rectangle', 'circle', 'pill'].includes(entry.cutoutShape)) clean.cutoutShape = entry.cutoutShape;
        if (['none', 'shrink', 'fit'].includes(entry.textFit)) clean.textFit = entry.textFit;
        const styleOvr = normalizePageStateStyle(entry.style, entry, defaultStyle);
        if (styleOvr) clean.style = styleOvr;
        if (Object.keys(clean).length) out[pid] = clean;
    }
    return Object.keys(out).length ? out : undefined;
}

function normalizeStepStates(raw, defaultStyle) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
    const out = {};
    for (const [rawKey, entry] of Object.entries(raw)) {
        const idx = Number.parseInt(String(rawKey), 10);
        if (!Number.isInteger(idx) || idx < 1 || idx > 32 || !entry || typeof entry !== 'object') continue;
        const sid = String(idx);
        const clean = {};
        const hasNumber = key => entry[key] !== undefined && entry[key] !== null && entry[key] !== '' && Number.isFinite(Number(entry[key]));
        if (hasNumber('x')) clean.x = Math.round(Number(entry.x));
        if (hasNumber('y')) clean.y = Math.round(Number(entry.y));
        if (hasNumber('width')) clean.width = Math.max(1, Math.min(3840, Math.round(Number(entry.width))));
        if (hasNumber('height')) clean.height = Math.max(1, Math.min(2160, Math.round(Number(entry.height))));
        if (typeof entry.visible === 'boolean') clean.visible = entry.visible;
        if (hasNumber('opacity')) clean.opacity = Math.max(0, Math.min(1, Number(entry.opacity)));
        if (hasNumber('rotate')) clean.rotate = Math.max(-360, Math.min(360, Number(entry.rotate)));
        if (hasNumber('borderRadius')) clean.borderRadius = Math.max(0, Math.min(200, Math.round(Number(entry.borderRadius))));
        if (hasNumber('feather')) clean.feather = Math.max(0, Math.min(100, Math.round(Number(entry.feather))));
        if (['rectangle', 'circle', 'pill'].includes(entry.cutoutShape)) clean.cutoutShape = entry.cutoutShape;
        if (['none', 'shrink', 'fit'].includes(entry.textFit)) clean.textFit = entry.textFit;
        const styleOvr = normalizePageStateStyle(entry.style, entry, defaultStyle);
        if (styleOvr) clean.style = styleOvr;
        if (Object.keys(clean).length) out[sid] = clean;
    }
    return Object.keys(out).length ? out : undefined;
}

const VARIANT_GUIDE_ANCHORS = new Set(['bottom', 'top', 'left', 'right', 'custom']);

function normalizeVariantStates(raw, defaultStyle = () => ({})) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
    const out = {};
    for (const [rawVid, entry] of Object.entries(raw)) {
        const vid = sanitizeOverlayId(rawVid).slice(0, 40);
        if (!vid || !entry || typeof entry !== 'object') continue;
        const clean = {};
        const hasNumber = key => entry[key] !== undefined && entry[key] !== null && entry[key] !== '' && Number.isFinite(Number(entry[key]));
        if (hasNumber('x')) clean.x = Math.round(Number(entry.x));
        if (hasNumber('y')) clean.y = Math.round(Number(entry.y));
        if (hasNumber('width')) clean.width = Math.max(1, Math.min(3840, Math.round(Number(entry.width))));
        if (hasNumber('height')) clean.height = Math.max(1, Math.min(2160, Math.round(Number(entry.height))));
        if (typeof entry.visible === 'boolean') clean.visible = entry.visible;
        if (hasNumber('opacity')) clean.opacity = Math.max(0, Math.min(1, Number(entry.opacity)));
        if (hasNumber('rotate')) clean.rotate = Math.max(-360, Math.min(360, Number(entry.rotate)));
        if (hasNumber('borderRadius')) clean.borderRadius = Math.max(0, Math.min(200, Math.round(Number(entry.borderRadius))));
        if (['none', 'shrink', 'fit'].includes(entry.textFit)) clean.textFit = entry.textFit;
        for (const [key, min, max] of [['fontSize', 8, 400], ['padding', 0, 200]]) {
            const value = entry[key] !== undefined ? entry[key] : entry.style?.[key];
            if (isClearedStyle(value)) clean[key] = defaultStyle()[key];
            else if (value !== undefined && Number.isFinite(Number(value))) clean[key] = Math.max(min, Math.min(max, Number(value)));
        }
        if (Object.keys(clean).length) out[vid] = clean;
    }
    return Object.keys(out).length ? out : undefined;
}

function normalizeVariantGuide(raw, canvasW = 1920, canvasH = 1080) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const anchor = VARIANT_GUIDE_ANCHORS.has(raw.anchor) ? raw.anchor : '';
    if (!anchor) return null;
    const w = Math.max(1, Math.min(3840, Math.round(Number(raw.width) || canvasW)));
    const h = Math.max(1, Math.min(2160, Math.round(Number(raw.height) || canvasH)));
    let x = Number.isFinite(Number(raw.x)) ? Math.round(Number(raw.x)) : 0;
    let y = Number.isFinite(Number(raw.y)) ? Math.round(Number(raw.y)) : 0;
    if (anchor === 'bottom') { x = 0; y = Math.max(0, canvasH - h); }
    else if (anchor === 'top') { x = 0; y = 0; }
    else if (anchor === 'left') { x = 0; y = 0; }
    else if (anchor === 'right') { x = Math.max(0, canvasW - w); y = 0; }
    return { anchor, x, y, width: w, height: h };
}

function normalizeVariants(input = {}, canvas = { width: 1920, height: 1080 }) {
    const canvasW = Math.max(1, Math.min(3840, Number(canvas?.width) || 1920));
    const canvasH = Math.max(1, Math.min(2160, Number(canvas?.height) || 1080));
    const seen = new Set();
    const items = (Array.isArray(input?.items) ? input.items : []).slice(0, 30).map((item, index) => {
        let id = sanitizeOverlayId(item?.id).slice(0, 40) || (index === 0 ? 'default' : `variant-${index + 1}`);
        while (seen.has(id)) id = `${id}-${index + 1}`;
        seen.add(id);
        const guide = normalizeVariantGuide(item?.guide, canvasW, canvasH);
        return {
            id,
            name: String(item?.name || '').trim().slice(0, 60) || (index === 0 ? 'Default' : `Variant ${index + 1}`),
            ...(guide ? { guide } : {})
        };
    });
    if (!items.length) items.push({ id: 'default', name: 'Default' });
    return {
        enabled: input?.enabled === true,
        transitionMs: Math.max(0, Math.min(5000, Math.round(Number(input?.transitionMs ?? 380) || 0))),
        transitionEasing: isPageEasing(input?.transitionEasing) ? input.transitionEasing : 'smooth',
        items
    };
}

function normalizeObsLink(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
    const enabled = raw.enabled === true;
    const sourceName = String(raw.sourceName || '').trim().slice(0, 120);
    const sceneName = String(raw.sceneName || '').trim().slice(0, 120);
    const fit = ['cover', 'contain', 'stretch', 'none'].includes(raw.fit) ? raw.fit : 'cover';
    const syncVisibility = raw.syncVisibility !== false;
    if (!enabled && !sourceName && !sceneName) return undefined;
    return {
        enabled,
        sourceName,
        sceneName,
        fit,
        syncVisibility
    };
}

function normalizeOverlayElement(element = {}, index = 0, alertTriggers = {}) {
    const type = CUSTOM_OVERLAY_ELEMENT_TYPES.has(element.type) ? element.type : 'text';
    const morphId = sanitizeOverlayId(element.morphId).slice(0, 40);
    let defaults;
    const defaultStyle = () => (defaults ||= normalizeOverlayElement({ type, obsLink: element.obsLink, imageGroup: element.imageGroup }).style);
    const pageStates = normalizePageStates(element.pageStates, defaultStyle);
    const variantStates = normalizeVariantStates(element.variantStates, defaultStyle);
    const stepStates = normalizeStepStates(element.stepStates, defaultStyle);
    const obsLink = normalizeObsLink(element.obsLink);
    const lookRules = new Set();
    const looks = (Array.isArray(element.alert?.looks) ? element.alert.looks : []).slice(0, 12).map((raw, n) => {
        const l = raw || {};
        // Normalize looks through the same presentation schema as their parent, without nested looks or behavior.
        const keys = ['layout', 'hideText', 'hideMessage', 'effectsTarget', 'mediaFit', 'mediaFocusX', 'mediaFocusY',
            'padding', 'mediaScale', 'titleSize', 'messageSize', 'titleColor', 'gap'];
        const legacy = Object.fromEntries(keys.filter(k => k in l).map(k => [k, l[k]]));
        const normalized = normalizeOverlayElement({
            type: 'alert',
            alert: { ...element.alert, ...legacy, ...l.alert, looks: [] },
            style: { ...element.style, ...l.style },
            mediaFilter: l.mediaFilter || element.mediaFilter
        }, n, alertTriggers);
        const { rotate: _rotate, ...style } = normalized.style;
        const ruleIds = [...new Set(Array.isArray(l.ruleIds) ? l.ruleIds.map(x => String(x).slice(0, 80)) : [])]
            .filter(id => id && !lookRules.has(id)).slice(0, 200);
        ruleIds.forEach(id => lookRules.add(id));
        return {
            id: sanitizeOverlayId(l.id).slice(0, 40) || `look${n + 1}`,
            name: String(l.name || `Look ${n + 1}`).trim().slice(0, 40),
            ruleIds,
            alert: Object.fromEntries(keys.map(k => [k, normalized.alert[k]])),
            style,
            mediaFilter: normalized.mediaFilter
        };
    });
    return {
        id: sanitizeOverlayId(element.id) || `element-${index + 1}`,
        name: String(element.name || '').trim().slice(0, 80),
        locked: element.locked === true,
        group: sanitizeOverlayId(element.group).slice(0, 40),
        groupName: element.group ? String(element.groupName || '').trim().slice(0, 60) : '',
        page: element.page === '*' ? '*' : sanitizeOverlayId(element.page).slice(0, 40),
        ...(morphId ? { morphId } : {}),
        ...(pageStates ? { pageStates } : {}),
        ...(variantStates ? { variantStates } : {}),
        ...(stepStates ? { stepStates } : {}),
        ...(obsLink ? { obsLink } : {}),
        ...(type === 'text' && element.cycle?.enabled ? {
            cycle: {
                enabled: true,
                intervalSeconds: Math.max(1, Math.min(300, Math.round(Number(element.cycle.intervalSeconds) || 5))),
                transition: ['fade', 'slide-up', 'flip', 'none'].includes(element.cycle.transition) ? element.cycle.transition : 'fade',
                durationMs: Math.max(50, Math.min(2000, Math.round(Number(element.cycle.durationMs) || 350))),
                skipEmpty: element.cycle.skipEmpty !== false
            }
        } : {}),
        ...(type === 'text' && element.numberAnim?.enabled ? {
            numberAnim: normalizeNumberAnim(element.numberAnim)
        } : {}),
        type,
        display: type === 'data-display' ? normalizeDisplayBinding(element.display) : undefined,
        poll: type === 'poll' ? normalizePollSettings(element.poll) : undefined,
        speakerBadge: type === 'speaker-badge' ? normalizeSpeakerBadge(element.speakerBadge) : undefined,
        mediaFilter: normalizeMediaFilter(element.mediaFilter),
        pattern: normalizePattern(element.pattern, type === 'procedural-pattern'),
        slideshow: {
            source: element.slideshow?.source === 'manual' ? 'manual' : 'tags',
            tags: normalizeAssetTagList(element.slideshow?.tags).slice(0, 20),
            tagMode: element.slideshow?.tagMode === 'all' ? 'all' : 'any',
            files: [...new Set((Array.isArray(element.slideshow?.files) ? element.slideshow.files : []).map(value => String(value || '').slice(0, 200)).filter(name => name && !/[\\/]/.test(name)))].slice(0, 500),
            kinds: element.slideshow?.kinds === 'both' ? 'both' : element.slideshow?.kinds === 'video' ? 'video' : 'image',
            seconds: Math.max(1, Math.min(3600, Math.round((Number(element.slideshow?.seconds) || 5) * 10) / 10)),
            order: ['sequential', 'shuffle', 'random'].includes(element.slideshow?.order) ? element.slideshow.order : 'sequential',
            fit: ['cover', 'contain', 'contain-blur'].includes(element.slideshow?.fit) ? element.slideshow.fit : 'cover',
            blurFill: normalizeBlurFill(element.slideshow?.blurFill),
            transition: ['none', 'fade', 'slide'].includes(element.slideshow?.transition) ? element.slideshow.transition : 'fade',
            direction: PAGE_DIRECTIONS.includes(element.slideshow?.direction) ? element.slideshow.direction : 'left',
            transitionMs: Math.max(0, Math.min(5000, Math.round(Number(element.slideshow?.transitionMs ?? 800)))),
            advance: element.slideshow?.advance === 'manual' ? 'manual' : 'auto',
            caption: ['off', 'caption', 'name'].includes(element.slideshow?.caption) ? element.slideshow.caption : element.slideshow?.caption === true ? 'name' : 'off',
            kenBurns: element.slideshow?.kenBurns === true
        },
        gameList: {
            filter: ['scheduled', 'backlog', 'played', 'all'].includes(element.gameList?.filter) || /^list-[a-z0-9-]{1,40}$/.test(element.gameList?.filter || '') ? element.gameList.filter : 'scheduled',
            period: String(element.gameList?.period || '').slice(0, 40),
            periods: [...new Set((Array.isArray(element.gameList?.periods) ? element.gameList.periods : []).map(value => String(value || '').trim().slice(0, 40)).filter(Boolean))].slice(0, 20),
            when: /^(thisYear|lastYear|thisMonth|lastMonth|\d{4}|\d{4}-(0[1-9]|1[0-2]))$/.test(element.gameList?.when || '') ? element.gameList.when : '',
            groupBy: ['month', 'year'].includes(element.gameList?.groupBy) ? element.gameList.groupBy : 'period',
            maxPeriods: Math.max(0, Math.min(20, Math.round(Number(element.gameList?.maxPeriods) || 0))),
            periodsAcross: Math.max(0, Math.min(8, Math.round(Number(element.gameList?.periodsAcross) || 0))),
            layout: ['grid', 'strip', 'list', 'kanban', 'tiers', 'ticker'].includes(element.gameList?.layout) ? element.gameList.layout : 'grid',
            columns: element.gameList?.columns === 0 ? 0 : Math.max(1, Math.min(12, Math.round(Number(element.gameList?.columns) || 3))),
            coverRatio: ['3/4', '1/1', '4/3', '16/9', '21/9', '2/3'].includes(element.gameList?.coverRatio) ? element.gameList.coverRatio : '3/4',
            tickerDirection: element.gameList?.tickerDirection === 'right' ? 'right' : 'left',
            tickerFade: element.gameList?.tickerFade !== false,
            tickerPace: Math.max(0.5, Math.min(30, Math.round((Number(element.gameList?.tickerPace) || 3) * 10) / 10)),
            tickerSpeed: Math.max(10, Math.min(600, Math.round(Number(element.gameList?.tickerSpeed) || 60))),
            alignH: ['left', 'center', 'right'].includes(element.gameList?.alignH) ? element.gameList.alignH : 'left',
            alignV: ['top', 'middle', 'bottom'].includes(element.gameList?.alignV) ? element.gameList.alignV : 'top',
            gap: Math.max(0, Math.min(80, Number(element.gameList?.gap ?? 12))),
            groupGap: element.gameList?.groupGap === undefined || element.gameList?.groupGap === null || element.gameList?.groupGap === '' || !Number.isFinite(Number(element.gameList.groupGap)) ? null : Math.max(0, Math.min(200, Number(element.gameList.groupGap))),
            max: Math.max(0, Math.min(100, Math.round(Number(element.gameList?.max) || 0))),
            coverFit: ['cover', 'contain', 'natural'].includes(element.gameList?.coverFit) ? element.gameList.coverFit : 'cover',
            fit: element.gameList?.fit === 'shrink' ? 'shrink' : 'none',
            coverScale: Math.max(25, Math.min(400, Math.round(Number(element.gameList?.coverScale) || 100))),
            headingSize: Math.max(0, Math.min(300, Math.round(Number(element.gameList?.headingSize) || 0))),
            titleSize: Math.max(0, Math.min(300, Math.round(Number(element.gameList?.titleSize) || 0))),
            titleWrap: element.gameList?.titleWrap === 'wrap' ? 'wrap' : 'ellipsis',
            titlePlacement: element.gameList?.titlePlacement === 'overlay' ? 'overlay' : 'below',
            headingScale: Math.max(0, Math.min(400, Math.round(Number(element.gameList?.headingScale) || 0))),
            titleScale: Math.max(0, Math.min(400, Math.round(Number(element.gameList?.titleScale) || 0))),
            metaScale: Math.max(0, Math.min(400, Math.round(Number(element.gameList?.metaScale) || 0))),
            showCovers: element.gameList?.showCovers !== false,
            showTitles: element.gameList?.showTitles !== false,
            showStatusBadge: Boolean(element.gameList?.showStatusBadge),
            showGroupBadge: Boolean(element.gameList?.showGroupBadge),
            meta: ['none', 'group', 'status', 'date', 'period', 'year', 'genres', 'note', 'rating', 'tags'].includes(element.gameList?.meta) ? element.gameList.meta : 'none',
            tierSource: element.gameList?.tierSource === 'tier' ? 'tier' : 'stars',
            sort: ['plan', 'date', 'date-asc', 'date-desc', 'group', 'collection', 'status', 'name', 'name-desc', 'rating'].includes(element.gameList?.sort) ? element.gameList.sort : 'plan',
            headings: element.gameList?.headings !== false,
            highlightCurrent: element.gameList?.highlightCurrent !== false,
            accent: String(element.gameList?.accent || '#3fb950').slice(0, 80)
        },
        qr: {
            fg: /^#[0-9a-f]{6}$/i.test(element.qr?.fg || '') ? element.qr.fg : '#000000',
            bg: /^#[0-9a-f]{6}$/i.test(element.qr?.bg || '') || element.qr?.bg === 'transparent' ? element.qr.bg : '#ffffff',
            margin: Math.max(0, Math.min(8, Math.round(Number(element.qr?.margin ?? 2)))),
            ecc: ['L', 'M', 'Q', 'H'].includes(element.qr?.ecc) ? element.qr.ecc : 'M'
        },
        progress: {
            kind: element.progress?.kind === 'ring' ? 'ring' : 'bar',
            label: String(element.progress?.label ?? '{{progress}}%').slice(0, 200),
            showLabel: element.progress?.showLabel !== false,
            trackColor: String(element.progress?.trackColor || 'rgba(255,255,255,0.18)').slice(0, 80),
            thickness: Math.max(2, Math.min(40, Number(element.progress?.thickness) || 10))
        },
        content: String(element.content || '').slice(0, 20000),
        columns: type === 'markdown' ? Math.max(1, Math.min(6, Math.round(Number(element.columns)) || 1)) : 1,
        headingScale: type === 'markdown' && Number.isFinite(Number(element.headingScale)) ? Math.max(40, Math.min(200, Math.round(Number(element.headingScale)))) : 100,
        headingSpan: type === 'markdown' && Number.isFinite(Number(element.headingSpan)) ? Math.max(0, Math.min(6, Math.round(Number(element.headingSpan)))) : 6,
        textFit: ['shrink', 'fit'].includes(element.textFit) && TEXT_SOURCE_TYPES.has(type) ? element.textFit : 'none',
        source: {
            mode: ['library', 'file', 'variable'].includes(element.source?.mode) && TEXT_SOURCE_TYPES.has(type) ? element.source.mode : 'inline',
            path: String(element.source?.path || '').trim().slice(0, 1000),
            variable: String(element.source?.variable || '').trim().slice(0, 80),
            split: element.source?.split === 'blocks' ? 'blocks' : 'lines'
        },
        items: Array.isArray(element.items) ? element.items.map(item => String(item).slice(0, 2000)).filter(Boolean).slice(0, 2000) : [],
        src: String(element.src || '').slice(0, 2000),
        imageGroup: type === 'image' ? (() => {
            const ig = element.imageGroup || {};
            const normKey = raw => String(raw || '').toLowerCase().replace(/[^a-z0-9_]/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
            const SPECIAL_SEGMENTS = new Set(['$label', '$role', '$parent', '$id']);
            const normFieldPath = raw => String(raw || '')
                .trim()
                .split('.')
                .slice(0, 5)
                .map(seg => (SPECIAL_SEGMENTS.has(seg) ? seg : normKey(seg)))
                .filter(Boolean)
                .join('.')
                .slice(0, 120);
            const optNum = (raw, min, max) => (raw === null || raw === undefined || raw === '') ? null : Math.max(min, Math.min(max, Math.round(Number(raw) || 0)));
            const hasFieldsArr = Array.isArray(ig.fields);
            const normField = (f, idx) => {
                if (!f || typeof f !== 'object') return null;
                const key = normFieldPath(f.key);
                if (!key) return null;
                const rawIcon = String(f.icon || '').trim().replace(/^fab\b/, 'fa-brands').replace(/^fas\b/, 'fa-solid').replace(/^far\b/, 'fa-regular').replace(/\s+/g, ' ').slice(0, 80);
                const icon = rawIcon === 'none' ? 'none' : (/^[a-z0-9 -]+$/i.test(rawIcon) && /\bfa-[a-z0-9-]+/i.test(rawIcon) ? rawIcon : '');
                return {
                    key,
                    contentSource: f.contentSource === 'field-label' ? 'field-label' : 'value',
                    valueFormat: f.valueFormat === 'short' ? 'short' : 'full',
                    shortField: normFieldPath(f.shortField),
                    kind: ['auto', 'text', 'image'].includes(f.kind) ? f.kind : 'auto',
                    customSrc: String(f.customSrc || '').trim().slice(0, 1000),
                    role: IMAGE_GROUP_FIELD_ROLES.includes(f.role) ? f.role : (idx === 0 ? 'title' : 'subtitle'),
                    slot: IMAGE_GROUP_SLOTS.includes(f.slot) ? f.slot : 'main',
                    align: IMAGE_GROUP_FIELD_ALIGNS.includes(f.align) ? f.align : 'auto',
                    inline: f.inline === true,
                    prefix: String(f.prefix || '').slice(0, 24),
                    suffix: String(f.suffix || '').slice(0, 24),
                    icon,
                    sizeScale: Math.max(50, Math.min(200, Math.round(Number(f.sizeScale) || 100))),
                    fontSize: optNum(f.fontSize, 8, 96),
                    padX: optNum(f.padX, 0, 32),
                    padY: optNum(f.padY, 0, 32),
                    imgSize: Math.max(10, Math.min(200, Math.round(Number(f.imgSize) || 28))),
                    imgShape: ['rounded', 'circle', 'square', 'auto'].includes(f.imgShape) ? f.imgShape : 'rounded',
                    imgFit: ['contain', 'cover'].includes(f.imgFit) ? f.imgFit : 'contain',
                    imgBorderW: Math.max(0, Math.min(8, Math.round(Number(f.imgBorderW) || 0))),
                    fontFamily: String(f.fontFamily || '').slice(0, 120),
                    fontWeight: ['400', '600', '700', '900'].includes(String(f.fontWeight || '')) ? String(f.fontWeight) : '',
                    fontStyle: ['normal', 'italic'].includes(f.fontStyle) ? f.fontStyle : '',
                    textTransform: ['none', 'uppercase', 'lowercase', 'capitalize'].includes(f.textTransform) ? f.textTransform : '',
                    textShadow: ['inherit', 'none', 'soft', 'hard', 'glow'].includes(f.textShadow) ? f.textShadow : 'inherit',
                    color: String(f.color || '').slice(0, 160),
                    bgColor: String(f.bgColor || '').slice(0, 160)
                };
            };
            const fields = hasFieldsArr
                ? ig.fields.map((f, idx) => normField(f, idx)).filter(Boolean).slice(0, 10)
                : [
                    ...(normFieldPath(ig.labelField) ? [normField({ key: normFieldPath(ig.labelField), role: 'title' }, 0)] : []),
                    ...(normFieldPath(ig.subField) ? [normField({ key: normFieldPath(ig.subField), role: 'subtitle' }, 1)] : [])
                ];
            const normFilters = normalizeMemberFilters(ig.memberFilters);
            return {
                numberBindings: normalizeNumericBindings(ig.numberBindings, 'imageGroup'),
                enabled: ig.enabled === true,
                setId: normKey(ig.setId),
                filterMode: ['all', 'inGroup', 'linked', 'checklist'].includes(ig.filterMode) ? ig.filterMode : 'inGroup',
                linkedSource: {
                    setId: normKey(ig.linkedSource?.setId),
                    selector: /^(active|slot:\d{1,2}|entry:[a-z0-9_]{1,24})$/.test(ig.linkedSource?.selector || '') ? ig.linkedSource.selector : 'active',
                    fields: Array.isArray(ig.linkedSource?.fields) ? [...new Set(ig.linkedSource.fields.map(normKey).filter(Boolean))].slice(0, 12) : []
                },
                showMode: ig.showMode === 'dim' ? 'dim' : 'active',
                imageField: normFieldPath(ig.imageField || 'image') || 'image',
                labelField: fields[0]?.key || normFieldPath(ig.labelField),
                subField: fields[1]?.key || normFieldPath(ig.subField),
                fields,
                onlySelected: ig.onlySelected === true,
                rowScope: normalizeRowScope(ig.rowScope, 'all'),
                ...(ig.memberSource ? { memberSource: normalizeMemberSource(ig.memberSource) } : {}),
                ...(normFilters.length ? { memberFilters: normFilters } : {}),
                fallbackMode: ['skip', 'hide-image', 'initials', 'placeholder', 'blank', 'icon'].includes(ig.fallbackMode) ? ig.fallbackMode : 'skip',
                fallbackImage: String(ig.fallbackImage || '').trim().slice(0, 1000),
                fallbackInitials: String(ig.fallbackInitials || '').trim().slice(0, 40),
                initialsMaxChars: Math.max(1, Math.min(4, Math.round(Number(ig.initialsMaxChars ?? 2) || 2))),
                initialsSize: Math.max(15, Math.min(90, Math.round(Number(ig.initialsSize ?? 38) || 38))),
                initialsFontFamily: String(ig.initialsFontFamily || '').slice(0, 120),
                initialsFontWeight: ['400', '600', '700', '900'].includes(String(ig.initialsFontWeight || '')) ? String(ig.initialsFontWeight) : '400',
                initialsColor: String(ig.initialsColor || '').slice(0, 160),
                initialsLetterSpacing: Math.max(-4, Math.min(16, Number.isFinite(Number(ig.initialsLetterSpacing)) ? Number(ig.initialsLetterSpacing) : 0)),
                initialsTextTransform: ['uppercase', 'lowercase', 'capitalize', 'none'].includes(ig.initialsTextTransform) ? ig.initialsTextTransform : 'uppercase',
                fallbackIcon: (() => {
                    const rawIcon = String(ig.fallbackIcon ?? '').trim().slice(0, 120);
                    if (!rawIcon) return 'fa-solid fa-user';
                    if (rawIcon.startsWith('@') || rawIcon.includes('{') || rawIcon.startsWith('var:')) return rawIcon;
                    const normalized = rawIcon.replace(/^fab\b/, 'fa-brands').replace(/^fas\b/, 'fa-solid').replace(/^far\b/, 'fa-regular').replace(/\s+/g, ' ');
                    return /^[a-z0-9 -]+$/i.test(normalized) && /\bfa-[a-z0-9-]+/i.test(normalized) ? normalized : 'fa-solid fa-user';
                })(),
                fallbackIconSize: Math.max(15, Math.min(95, Math.round(Number(ig.fallbackIconSize ?? 48) || 48))),
                fallbackIconColor: String(ig.fallbackIconColor || '').slice(0, 160),
                sortOrder: ['roster', 'reverse', 'alpha'].includes(ig.sortOrder) ? ig.sortOrder : 'roster',
                maxItems: Math.max(0, Math.min(60, Math.round(Number(ig.maxItems) || 0))),
                showOverflowBadge: ig.showOverflowBadge !== false,
                showAvatar: ig.showAvatar !== false,
                layout: IMAGE_GROUP_LAYOUTS.includes(ig.layout) ? ig.layout : 'row',
                wrap: ig.wrap === true,
                autoScaleMode: ['off', 'shrink', 'fit', 'vertical', 'horizontal'].includes(ig.autoScaleMode)
                    ? ig.autoScaleMode
                    : (ig.autoScale === true ? 'shrink' : 'off'),
                autoScale: ['shrink', 'fit', 'vertical', 'horizontal'].includes(ig.autoScaleMode)
                    ? true
                    : (ig.autoScaleMode === 'off' ? false : ig.autoScale === true),
                columns: Math.max(0, Math.min(12, Math.round(Number(ig.columns) || 0))),
                shape: IMAGE_GROUP_SHAPES.includes(ig.shape) ? ig.shape : 'rounded',
                aspectRatio: IMAGE_GROUP_ASPECTS.includes(ig.aspectRatio) ? ig.aspectRatio : '1:1',
                size: Math.max(16, Math.min(400, Math.round(Number(ig.size) || 56))),
                avatarRadius: Math.max(0, Math.min(100, Math.round(Number(ig.avatarRadius ?? 10)))),
                gap: Math.max(0, Math.min(80, Math.round(Number(ig.gap ?? 10)))),
                rowGap: optNum(ig.rowGap, 0, 120),
                innerGap: Math.max(0, Math.min(60, Math.round(Number(ig.innerGap ?? 8)))),
                fieldGap: Math.max(0, Math.min(40, Math.round(Number(ig.fieldGap ?? 2)))),
                overlap: Math.max(4, Math.min(60, Math.round(Number(ig.overlap ?? 16)))),
                staggerOffset: Math.max(0, Math.min(80, Math.round(Number(ig.staggerOffset ?? 18)))),
                spotlightScale: Math.max(1.1, Math.min(2.0, Math.round((Number(ig.spotlightScale) || 1.35) * 100) / 100)),
                avatarBorderWidth: Math.max(0, Math.min(12, Math.round(Number(ig.avatarBorderWidth) || 0))),
                avatarBorderColor: String(ig.avatarBorderColor || 'rgba(255,255,255,0.28)').slice(0, 160),
                avatarBorderGradient: normalizeGradient(ig.avatarBorderGradient),
                avatarBorderStyle: BORDER_STYLES.includes(ig.avatarBorderStyle) ? ig.avatarBorderStyle : 'solid',
                avatarBorderGlow: normalizeBorderGlow(ig.avatarBorderGlow),
                avatarBorderAnimation: normalizeBorderAnimation(ig.avatarBorderAnimation),
                avatarBg: String(ig.avatarBg || '#1e293b').slice(0, 160),
                avatarPadding: Math.max(0, Math.min(48, Math.round(Number(ig.avatarPadding) || 0))),
                avatarFit: ig.avatarFit === 'contain' ? 'contain' : 'cover',
                avatarShadow: Math.max(0, Math.min(40, Math.round(Number(ig.avatarShadow) || 0))),
                showLabels: ig.showLabels === true,
                labelPosition: IMAGE_GROUP_LABEL_POSITIONS.includes(ig.labelPosition) ? ig.labelPosition : 'below',
                textAlign: IMAGE_GROUP_FIELD_ALIGNS.includes(ig.textAlign) ? ig.textAlign : 'auto',
                textWrap: ['fit', 'fit-fill', 'wrap', 'truncate'].includes(ig.textWrap) ? ig.textWrap : 'fit',
                labelSize: Math.max(0, Math.min(72, Math.round(Number(ig.labelSize) || 0))),
                subFontFamily: String(ig.subFontFamily || '').slice(0, 120),
                badgeFontFamily: String(ig.badgeFontFamily || '').slice(0, 120),
                labelColor: String(ig.labelColor || '').slice(0, 160),
                subColor: String(ig.subColor || '').slice(0, 160),
                autoTextContrast: ig.autoTextContrast !== false,
                labelBg: String(ig.labelBg || 'transparent').slice(0, 160),
                badgeBg: String(ig.badgeBg || 'rgba(56,189,248,0.16)').slice(0, 160),
                badgeColor: ig.badgeColor === '' ? '' : String(ig.badgeColor || '#38bdf8').slice(0, 160),
                delimiter: String(ig.delimiter || '').slice(0, 20),
                delimiterColor: String(ig.delimiterColor || '').slice(0, 160),
                showStatusDot: ig.showStatusDot === true,
                cardFrame: ig.cardFrame === true,
                cardWidthMode: IMAGE_GROUP_CARD_WIDTH_MODES.includes(ig.cardWidthMode) ? ig.cardWidthMode : 'auto',
                cardWidth: Math.max(60, Math.min(1600, Math.round(Number(ig.cardWidth) || 240))),
                cardMinHeight: Math.max(0, Math.min(800, Math.round(Number(ig.cardMinHeight) || 0))),
                cardAlign: ['top', 'center', 'bottom'].includes(ig.cardAlign) ? ig.cardAlign : 'center',
                cardBg: String(ig.cardBg || 'rgba(15,23,42,0.78)').slice(0, 160),
                cardGradient: normalizeGradient(ig.cardGradient),
                cardBlur: Math.max(0, Math.min(40, Math.round(Number(ig.cardBlur) || 0))),
                cardBorderWidth: Math.max(0, Math.min(16, Math.round(Number(ig.cardBorderWidth ?? 1)))),
                cardBorderColor: String(ig.cardBorderColor || 'rgba(255,255,255,0.16)').slice(0, 160),
                cardBorderGradient: normalizeGradient(ig.cardBorderGradient),
                cardBorderStyle: BORDER_STYLES.includes(ig.cardBorderStyle) ? ig.cardBorderStyle : 'solid',
                cardBorderGlow: normalizeBorderGlow(ig.cardBorderGlow),
                cardBorderAnimation: normalizeBorderAnimation(ig.cardBorderAnimation),
                cardRadius: Math.max(0, Math.min(999, Math.round(Number(ig.cardRadius ?? 12)))),
                cardPadding: Math.max(0, Math.min(48, Math.round(Number(ig.cardPadding ?? 8)))),
                cardPaddingX: optNum(ig.cardPaddingX, 0, 64),
                cardPaddingY: optNum(ig.cardPaddingY, 0, 64),
                cornerInset: Math.max(0, Math.min(32, Math.round(Number(ig.cornerInset ?? 6)))),
                cardShadow: Math.max(0, Math.min(48, Math.round(Number(ig.cardShadow) || 0))),
                ...(ig.transition && typeof ig.transition === 'object' ? { transition: normalizeBadgeTransition(ig.transition) } : {})
            };
        })() : undefined,
        video: {
            autoplay: element.video?.autoplay !== false,
            loop: element.video?.loop !== false,
            sound: element.video?.sound === true || element.video?.muted === false,
            volume: Math.max(0, Math.min(100, Math.round(Number(element.video?.volume ?? 100))))
        },
        alert: {
            layout: ['stack', 'side', 'text', 'media'].includes(element.alert?.layout) ? element.alert.layout : 'stack',
            hideText: Boolean(element.alert?.hideText),
            hideMessage: Boolean(element.alert?.hideMessage),
            looks,
            effectsTarget: element.alert?.effectsTarget === 'media' ? 'media' : 'box',
            mediaFit: element.alert?.mediaFit === 'cover' ? 'cover' : 'contain',
            mediaFocusX: Number.isFinite(Number(element.alert?.mediaFocusX)) && element.alert?.mediaFocusX !== null && element.alert?.mediaFocusX !== '' ? Math.max(0, Math.min(100, Math.round(Number(element.alert.mediaFocusX)))) : 50,
            mediaFocusY: Number.isFinite(Number(element.alert?.mediaFocusY)) && element.alert?.mediaFocusY !== null && element.alert?.mediaFocusY !== '' ? Math.max(0, Math.min(100, Math.round(Number(element.alert.mediaFocusY)))) : 50,
            padding: element.alert?.padding === null || element.alert?.padding === undefined || element.alert?.padding === '' || !Number.isFinite(Number(element.alert.padding)) ? null : Math.max(0, Math.min(200, Math.round(Number(element.alert.padding)))),
            mediaScale: Math.max(10, Math.min(100, Number(element.alert?.mediaScale) || 60)),
            titleSize: Math.max(8, Math.min(300, Number(element.alert?.titleSize) || 44)),
            messageSize: Math.max(8, Math.min(300, Number(element.alert?.messageSize) || 28)),
            titleColor: String(element.alert?.titleColor || '#ffd166').slice(0, 80),
            gap: Math.max(0, Math.min(100, Number(element.alert?.gap) || 12)),
            sound: element.alert?.sound !== false,
            videoSound: Boolean(element.alert?.videoSound),
            videoLoop: element.alert?.videoLoop !== false,
            showOnPreview: Boolean(element.alert?.showOnPreview),
            sampleImage: String(element.alert?.sampleImage || '').slice(0, 2000),
            sampleEmoji: String(element.alert?.sampleEmoji || '').trim().slice(0, 40),
            alertMode: element.alert?.alertMode === 'all'
                ? 'all'
                : element.alert?.alertMode === 'selected'
                    ? 'selected'
                    : (Array.isArray(element.alert?.triggers) && element.alert.triggers.length > 0 ? 'selected' : 'all'),
            triggers: Array.isArray(element.alert?.triggers) ? element.alert.triggers.filter(t => !alertTriggers || alertTriggers[t]).slice(0, 20) : []
        },
        cutout: {
            shape: ['rectangle', 'circle', 'pill'].includes(element.cutout?.shape) ? element.cutout.shape : 'rectangle',
            feather: Math.max(0, Math.min(100, Math.round(Number(element.cutout?.feather) || 0)))
        },
        random: {
            mode: ['random', 'order'].includes(element.random?.mode) ? element.random.mode : 'random',
            intervalSeconds: Math.max(1, Math.min(3600, Number(element.random?.intervalSeconds) || 5)),
            typewriter: element.random?.typewriter === true,
            typewriterSpeed: Math.max(10, Math.min(1000, Number(element.random?.typewriterSpeed) || 110)),
            marquee: element.random?.marquee === true,
            marqueeSpeed: Math.max(10, Math.min(240, Number(element.random?.marqueeSpeed) || 60))
        },
        x: Number.isFinite(Number(element.x)) ? Number(element.x) : 0,
        y: Number.isFinite(Number(element.y)) ? Number(element.y) : 0,
        width: Math.max(1, Math.min(3840, Number(element.width) || 400)),
        height: Math.max(1, Math.min(2160, Number(element.height) || 100)),
        zIndex: Math.round(Number(element.zIndex) || 0),
        visible: element.visible !== false,
        style: {
            numberBindings: normalizeNumericBindings(element.style?.numberBindings, 'style'),
            fontFamily: String(element.style?.fontFamily || 'sans-serif').slice(0, 120),
            fontSize: Math.max(8, Math.min(400, Number(element.style?.fontSize) || 32)),
            fontWeight: String(element.style?.fontWeight || '400').slice(0, 20),
            color: String(element.style?.color || '#ffffff').slice(0, 160),
            textAlign: ['left', 'center', 'right'].includes(element.style?.textAlign) ? element.style.textAlign : 'left',
            verticalAlign: ['top', 'middle', 'bottom'].includes(element.style?.verticalAlign) ? element.style.verticalAlign : 'top',
            background: String(element.style?.background || 'transparent').slice(0, 160),
            borderColor: String(element.style?.borderColor || 'transparent').slice(0, 160),
            borderWidth: Math.max(0, Math.min(40, Number(element.style?.borderWidth) || 0)),
            borderStyle: BORDER_STYLES.includes(element.style?.borderStyle) ? element.style.borderStyle : 'solid',
            borderPlacement: BORDER_PLACEMENTS.includes(element.style?.borderPlacement) ? element.style.borderPlacement
                : type === 'shape' && obsLink?.enabled === true ? 'outside' : 'inside',
            borderRadius: Math.max(0, Math.min(200, Number(element.style?.borderRadius) || 0)),
            borderRadiusCorners: {
                enabled: element.style?.borderRadiusCorners?.enabled === true,
                tl: Math.max(0, Math.min(200, Math.round(Number(element.style?.borderRadiusCorners?.tl ?? element.style?.borderRadius ?? 0) || 0))),
                tr: Math.max(0, Math.min(200, Math.round(Number(element.style?.borderRadiusCorners?.tr ?? element.style?.borderRadius ?? 0) || 0))),
                br: Math.max(0, Math.min(200, Math.round(Number(element.style?.borderRadiusCorners?.br ?? element.style?.borderRadius ?? 0) || 0))),
                bl: Math.max(0, Math.min(200, Math.round(Number(element.style?.borderRadiusCorners?.bl ?? element.style?.borderRadius ?? 0) || 0)))
            },
            borderGlow: normalizeBorderGlow(element.style?.borderGlow),
            borderAnimation: normalizeBorderAnimation(element.style?.borderAnimation),
            padding: (TEXT_SOURCE_TYPES.has(type) || (type === 'image' && element.imageGroup?.enabled === true)) ? Math.max(0, Math.min(200, Number(element.style?.padding) || 0)) : 0,
            opacity: Number.isFinite(Number(element.style?.opacity))
                ? Math.max(0, Math.min(1, Number(element.style.opacity)))
                : 1,
            objectFit: ['contain', 'contain-blur'].includes(element.style?.objectFit) ? element.style.objectFit : 'cover',
            blurFill: normalizeBlurFill(element.style?.blurFill),
            focusX: Number.isFinite(Number(element.style?.focusX)) ? Math.max(0, Math.min(100, Number(element.style.focusX))) : 50,
            focusY: Number.isFinite(Number(element.style?.focusY)) ? Math.max(0, Math.min(100, Number(element.style.focusY))) : 50,
            shape: ['rectangle', 'circle', 'pill', 'line'].includes(element.style?.shape) ? element.style.shape : 'rectangle',
            fill: String(element.style?.fill || '#1f6feb').slice(0, 80),
            gradient: normalizeGradient(element.style?.gradient),
            textGradient: normalizeGradient(element.style?.textGradient),
            borderGradient: normalizeGradient(element.style?.borderGradient),
            blur: Math.max(0, Math.min(60, Number(element.style?.blur) || 0)),
            shadow: {
                blur: Math.max(0, Math.min(100, Number(element.style?.shadow?.blur) || 0)),
                color: String(element.style?.shadow?.color || 'rgba(0,0,0,0.5)').slice(0, 80)
            },
            innerShadow: normalizeInnerShadow(element.style?.innerShadow),
            textStroke: {
                width: Math.max(0, Math.min(20, Number(element.style?.textStroke?.width) || 0)),
                color: String(element.style?.textStroke?.color || '#000000').slice(0, 80)
            },
            textShadow: {
                blur: Math.max(0, Math.min(60, Number(element.style?.textShadow?.blur) || 0)),
                x: Number.isFinite(Number(element.style?.textShadow?.x)) ? Math.max(-40, Math.min(40, Math.round(Number(element.style.textShadow.x)))) : 0,
                y: Number.isFinite(Number(element.style?.textShadow?.y)) ? Math.max(-40, Math.min(40, Math.round(Number(element.style.textShadow.y)))) : 2,
                color: String(element.style?.textShadow?.color || 'rgba(0,0,0,0.7)').slice(0, 80)
            },
            fontStyle: element.style?.fontStyle === 'italic' ? 'italic' : 'normal',
            tabularNums: element.style?.tabularNums === true,
            textAnimation: normalizeTextAnimation(element.style?.textAnimation),
            textTransform: ['none', 'uppercase', 'lowercase', 'capitalize'].includes(element.style?.textTransform) ? element.style.textTransform : 'none',
            textDecoration: ['none', 'underline', 'line-through'].includes(element.style?.textDecoration) ? element.style.textDecoration : 'none',
            lineHeight: Math.max(0.5, Math.min(3, Number(element.style?.lineHeight) || 1.2)),
            letterSpacing: Math.max(-10, Math.min(50, Number(element.style?.letterSpacing) || 0)),
            rotate: Number.isFinite(Number(element.style?.rotate)) ? Math.max(-360, Math.min(360, Number(element.style.rotate))) : 0
        }
    };
}

function normalizePages(input = {}) {
    const seen = new Set();
    const kind = input.kind === 'states' || (!input.kind && input.transition === 'morph') ? 'states' : 'pages';
    const defaultLabel = kind === 'states' ? 'State' : 'Page';
    const items = (Array.isArray(input.items) ? input.items : []).slice(0, 50).map((item, index) => {
        let id = sanitizeOverlayId(item?.id).slice(0, 40) || `page-${index + 1}`;
        while (seen.has(id) || id === '*') id = `${id}-${index + 1}`;
        seen.add(id);
        return {
            id,
            name: String(item?.name || '').trim().slice(0, 60) || `${defaultLabel} ${index + 1}`,
            duration: Math.max(0, Math.min(86400, Number(item?.duration) || 0)),
            enabled: item?.enabled !== false,
            trigger: ['alert', 'featured', 'command', 'poll-end', 'poll-active', 'goal-reached'].includes(item?.trigger) ? item.trigger : '',
            triggerName: String(item?.triggerName || '').trim().toLowerCase().replace(/^[^a-z0-9_]+/, '').slice(0, 60),
            triggerAlertMode: item?.trigger === 'alert'
                ? (item?.triggerAlertMode === 'all'
                    ? 'all'
                    : item?.triggerAlertMode === 'selected'
                        ? 'selected'
                        : (Array.isArray(item?.triggerRules) && item.triggerRules.length === 0 ? 'selected' : 'all'))
                : 'all',
            triggerRules: item?.trigger === 'alert' && Array.isArray(item.triggerRules) ? [...new Set(item.triggerRules.map(String))].slice(0, 100) : [],
            triggerSeconds: Math.max(0, Math.min(3600, Number(item?.triggerSeconds) || 0))
        };
    });
    if (!items.length) items.push({ id: 'page-1', name: `${defaultLabel} 1`, duration: 0, enabled: true, trigger: '', triggerName: '', triggerAlertMode: 'all', triggerRules: [], triggerSeconds: 0 });
    if (!items.some(item => item.enabled)) items[0].enabled = true;
    return {
        enabled: input.enabled === true,
        kind,
        mode: input.mode === 'auto' ? 'auto' : 'manual',
        cycleSeconds: Math.max(1, Math.min(86400, Number(input.cycleSeconds) || 10)),
        loop: input.loop !== false,
        transition: kind === 'pages' ? (['fade', 'slide'].includes(input.transition) ? input.transition : 'none') : (PAGE_TRANSITIONS.includes(input.transition) ? input.transition : 'morph'),
        transitionEasing: isPageEasing(input.transitionEasing) ? input.transitionEasing : 'smooth',
        enterExit: PAGE_ENTER_EXITS.includes(input.enterExit) ? input.enterExit : 'fade',
        transitionMs: Math.max(0, Math.min(5000, Number(input.transitionMs ?? (kind === 'states' ? 650 : 500)))),
        transitionDirection: PAGE_DIRECTIONS.includes(input.transitionDirection) ? input.transitionDirection : 'left',
        transitionDistance: Math.max(10, Math.min(2000, Math.round(Number(input.transitionDistance) || 120))),
        items
    };
}

function normalizeCustomOverlay(input = {}, idOverride = '', alertTriggers = {}) {
    const id = sanitizeOverlayId(idOverride || input.id);
    if (!id) throw new Error('Overlay id is required');
    const canvas = {
        width: Math.max(1, Math.min(3840, Number(input.canvas?.width) || 1920)),
        height: Math.max(1, Math.min(2160, Number(input.canvas?.height) || 1080)),
        background: String(input.canvas?.background || 'transparent').slice(0, 120),
        ...(input.canvas?.gradient ? { gradient: normalizeGradient(input.canvas.gradient) } : {})
    };
    const pages = normalizePages(input.pages);
    const variants = normalizeVariants(input.variants, canvas);
    const pageIds = new Set(pages.items.map(item => item.id));
    const elements = (Array.isArray(input.elements)
        ? input.elements.slice(0, 100).map((el, idx) => normalizeOverlayElement(el, idx, alertTriggers))
        : []).map(element => ({ ...element, page: element.page === '*' || pageIds.has(element.page) ? element.page : pages.items[0].id }));
    const variableSetRotations = Array.isArray(input.variableSetRotations)
        ? input.variableSetRotations.slice(0, 20).map(r => {
            const setId = String(r?.setId || '').toLowerCase().replace(/[^a-z0-9_]/g, '_').replace(/^_+|_+$/g, '').slice(0, 24);
            if (!setId) return null;
            const trigger = r?.trigger === 'page' ? 'page' : 'timer';
            const mode = r?.mode === 'random' ? 'random' : 'sequential';
            const intervalSeconds = Math.max(1, Math.min(3600, Number(r?.intervalSeconds) || 10));
            const pageId = String(r?.pageId || '').trim().slice(0, 40);
            const transition = ['none', 'fade', 'slide-up', 'flip'].includes(r?.transition) ? r.transition : 'fade';
            const durationMs = Math.max(50, Math.min(2000, Number(r?.durationMs) || 350));
            const enabled = r?.enabled !== false;
            return { setId, trigger, mode, intervalSeconds, pageId, transition, durationMs, enabled };
        }).filter(Boolean)
        : [];
    // Per-overlay opt-in to each set's server-owned rotation; legacy timer rules stay until server.js migrates them.
    const variableSetFollow = Object.fromEntries(Object.entries(input.variableSetFollow && typeof input.variableSetFollow === 'object' ? input.variableSetFollow : {})
        .slice(0, 30)
        .map(([key, value]) => [String(key).toLowerCase().replace(/[^a-z0-9_]/g, '_').replace(/^_+|_+$/g, '').slice(0, 24), value === true || value === 'true'])
        .filter(([key]) => key));
    const variableSetTransitions = Object.fromEntries(Object.entries(input.variableSetTransitions && typeof input.variableSetTransitions === 'object' ? input.variableSetTransitions : {})
        .slice(0, 30)
        .map(([key, cfg]) => {
            const setId = String(key).toLowerCase().replace(/[^a-z0-9_]/g, '_').replace(/^_+|_+$/g, '').slice(0, 24);
            if (!setId || !cfg || typeof cfg !== 'object') return null;
            const transition = ['none', 'fade', 'slide-up', 'flip'].includes(cfg.transition) ? cfg.transition : '';
            if (!transition) return null;
            const durationMs = Math.max(50, Math.min(2000, Math.round(Number(cfg.durationMs) || 350)));
            return [setId, { transition, durationMs }];
        })
        .filter(Boolean));
    return {
        id,
        name: String(input.name || id).trim().slice(0, 120) || id,
        revision: Math.max(1, Math.round(Number(input.revision) || 1)),
        updatedAt: input.updatedAt || new Date().toISOString(),
        canvas,
        pages,
        variants,
        variableSetRotations,
        variableSetFollow,
        variableSetTransitions,
        elements
    };
}

function normalizeOverlayPresets(list, alertTriggers = {}) {
    return (Array.isArray(list) ? list : []).slice(0, 100).map(preset => {
        const elements = (Array.isArray(preset?.elements) ? preset.elements : []).slice(0, 40).map((el, idx) => ({
            ...normalizeOverlayElement(el, idx, alertTriggers),
            ...(el?.motion ? { motion: normalizeLayerMotion(el.motion) } : {})
        }));
        const id = sanitizeOverlayId(preset?.id);
        if (!id || !elements.length) return null;
        return {
            id, name: String(preset.name || 'Preset').trim().slice(0, 60) || 'Preset',
            category: String(preset.category || 'My presets').trim().slice(0, 30) || 'My presets',
            width: Math.max(1, Math.round(Number(preset.width) || 1)), height: Math.max(1, Math.round(Number(preset.height) || 1)),
            elements
        };
    }).filter(Boolean);
}

function escapeXml(unsafe) {
    if (unsafe == null) return '';
    return String(unsafe)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

function generateSvgThumbnail(overlay, { customOverlayAssetsDir = '', page = null, activePage = null } = {}) {
    if (!overlay || !overlay.canvas) {
        return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" width="1920" height="1080"><rect width="100%" height="100%" fill="#0b0f17"/></svg>';
    }

    const width = Math.max(10, Math.round(Number(overlay.canvas.width) || 1920));
    const height = Math.max(10, Math.round(Number(overlay.canvas.height) || 1080));
    const bg = overlay.canvas.background || 'transparent';
    const canvasGrad = overlay.canvas.gradient;

    const defs = [];
    const elementsSvg = [];

    // Background gradient or color
    if (canvasGrad && canvasGrad.enabled) {
        const gradId = 'canvas-bg-grad';
        const stops = (Array.isArray(canvasGrad.colors) && canvasGrad.colors.length >= 2)
            ? canvasGrad.colors
            : [canvasGrad.from || '#1f6feb', canvasGrad.mid || '', canvasGrad.to || '#8957e5'].filter(Boolean);
        const stepped = canvasGrad.blendMode === 'stepped';
        const stopTags = stepped
            ? stops.flatMap((col, i) => {
                const a = Math.round((i / stops.length) * 100);
                const b = Math.round(((i + 1) / stops.length) * 100);
                return [
                    `<stop offset="${a}%" stop-color="${escapeXml(col)}" />`,
                    `<stop offset="${b}%" stop-color="${escapeXml(col)}" />`
                ];
            }).join('\n            ')
            : stops.map((col, i) => {
                const pct = stops.length > 1 ? Math.round((i / (stops.length - 1)) * 100) : 0;
                return `<stop offset="${pct}%" stop-color="${escapeXml(col)}" />`;
            }).join('\n            ');
        defs.push(`<linearGradient id="${gradId}" x1="0%" y1="0%" x2="100%" y2="100%">
            ${stopTags}
        </linearGradient>`);
        elementsSvg.push(`<rect width="100%" height="100%" fill="url(#${gradId})" />`);
    } else if (bg && bg !== 'transparent') {
        elementsSvg.push(`<rect width="100%" height="100%" fill="${escapeXml(bg)}" />`);
    }

    const pagesEnabled = Boolean(overlay.pages?.enabled);
    let targetPage = page || activePage;
    if (!targetPage && pagesEnabled) {
        const items = overlay.pages.items || [];
        const first = items.find(item => item.enabled && !item.trigger) || items.find(item => item.enabled) || items[0];
        targetPage = first ? first.id : '';
    }

    const elements = Array.isArray(overlay.elements) ? [...overlay.elements] : [];
    elements.sort((a, b) => (Number(a.zIndex) || 0) - (Number(b.zIndex) || 0));

    const basePageId = overlay.pages?.items?.[0]?.id || '';
    elements.forEach((rawEl, idx) => {
        if (pagesEnabled && targetPage && rawEl.page && rawEl.page !== '*' && rawEl.page !== targetPage) return;
        const st = (pagesEnabled && targetPage && targetPage !== basePageId && rawEl.page === '*' && rawEl.pageStates?.[targetPage]) ? rawEl.pageStates[targetPage] : null;
        const el = st ? {
            ...rawEl,
            x: st.x ?? rawEl.x,
            y: st.y ?? rawEl.y,
            width: st.width ?? rawEl.width,
            height: st.height ?? rawEl.height,
            visible: st.visible ?? rawEl.visible,
            textFit: st.textFit ?? rawEl.textFit,
            cutout: {
                ...(rawEl.cutout || {}),
                ...(st.cutoutShape !== undefined ? { shape: st.cutoutShape } : {}),
                ...(st.feather !== undefined ? { feather: st.feather } : {})
            },
            style: {
                ...(rawEl.style || {}),
                ...(st.style || {}),
                ...(st.opacity !== undefined ? { opacity: st.opacity } : {}),
                ...(st.rotate !== undefined ? { rotate: st.rotate } : {}),
                ...(st.borderRadius !== undefined ? { borderRadius: st.borderRadius } : {})
            }
        } : rawEl;
        if (el.visible === false) return;
        const x = Number(el.x) || 0;
        const y = Number(el.y) || 0;
        const w = Math.max(1, Number(el.width) || 100);
        const h = Math.max(1, Number(el.height) || 100);
        const style = el.style || {};
        const opacity = style.opacity != null ? Number(style.opacity) : 1;
        const rx = Number(style.borderRadius) || 0;

        let transform = '';
        const rot = Number(style.rotate ?? el.rotation) || 0;
        if (rot) {
            transform = ` transform="rotate(${rot}, ${x + w / 2}, ${y + h / 2})"`;
        }
        const opacityAttr = (opacity >= 0 && opacity < 1) ? ` opacity="${opacity}"` : '';

        // Gradient support for element fill
        let bgFill = style.background && style.background !== 'transparent' ? style.background : 'none';
        if (style.gradient && style.gradient.enabled) {
            const gradId = `el-grad-${escapeXml(el.id || idx)}`;
            const from = style.gradient.from || '#1f6feb';
            const to = style.gradient.to || '#8957e5';
            const mid = style.gradient.mid ? `<stop offset="50%" stop-color="${escapeXml(style.gradient.mid)}" />` : '';
            defs.push(`<linearGradient id="${gradId}" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stop-color="${escapeXml(from)}" />
                ${mid}
                <stop offset="100%" stop-color="${escapeXml(to)}" />
            </linearGradient>`);
            bgFill = `url(#${gradId})`;
        }

        const borderWidth = Number(style.borderWidth) || 0;
        const borderColor = style.borderColor || 'none';
        const borderAnim = style.borderAnimation || {};
        const borderGrad = style.borderGradient || {};

        let borderStroke = '';
        let strokeDashAttr = '';

        if (borderWidth > 0) {
            if (borderGrad.enabled) {
                const bGradId = `b-grad-${escapeXml(el.id || idx)}`;
                const bFrom = borderGrad.from || '#1f6feb';
                const bTo = borderGrad.to || '#8957e5';
                const bMid = borderGrad.mid ? `<stop offset="50%" stop-color="${escapeXml(borderGrad.mid)}" />` : '';
                defs.push(`<linearGradient id="${bGradId}" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stop-color="${escapeXml(bFrom)}" />
                    ${bMid}
                    <stop offset="100%" stop-color="${escapeXml(bTo)}" />
                </linearGradient>`);
                borderStroke = `url(#${bGradId})`;
            } else if (borderAnim.type === 'rainbow') {
                const rbId = `b-rb-${escapeXml(el.id || idx)}`;
                defs.push(`<linearGradient id="${rbId}" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stop-color="#ff0055" />
                    <stop offset="17%" stop-color="#ff9900" />
                    <stop offset="33%" stop-color="#ffee00" />
                    <stop offset="50%" stop-color="#00ff66" />
                    <stop offset="67%" stop-color="#00bbff" />
                    <stop offset="83%" stop-color="#8800ff" />
                    <stop offset="100%" stop-color="#ff0055" />
                </linearGradient>`);
                borderStroke = `url(#${rbId})`;
            } else if (borderAnim.type === 'gradient') {
                const bgAnimId = `b-an-grad-${escapeXml(el.id || idx)}`;
                const c1 = borderColor && borderColor !== 'none' && borderColor !== 'transparent' ? borderColor : '#1f6feb';
                const c2 = borderAnim.color2 || '#8957e5';
                const mid = borderAnim.color3 ? `<stop offset="50%" stop-color="${escapeXml(borderAnim.color3)}" />` : '';
                defs.push(`<linearGradient id="${bgAnimId}" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stop-color="${escapeXml(c1)}" />
                    ${mid}
                    <stop offset="100%" stop-color="${escapeXml(c2)}" />
                </linearGradient>`);
                borderStroke = `url(#${bgAnimId})`;
            } else if (borderAnim.type === 'rotating' || borderAnim.type === 'radial') {
                const mode = borderAnim.mode || 'spotlight';
                if (mode === 'rainbow') {
                    const rbId = `b-rb-${escapeXml(el.id || idx)}`;
                    defs.push(`<linearGradient id="${rbId}" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stop-color="#ff0055" />
                        <stop offset="17%" stop-color="#ff9900" />
                        <stop offset="33%" stop-color="#ffee00" />
                        <stop offset="50%" stop-color="#00ff66" />
                        <stop offset="67%" stop-color="#00bbff" />
                        <stop offset="83%" stop-color="#8800ff" />
                        <stop offset="100%" stop-color="#ff0055" />
                    </linearGradient>`);
                    borderStroke = `url(#${rbId})`;
                } else {
                    const beamId = `b-beam-${escapeXml(el.id || idx)}`;
                    const head = borderAnim.color2 || (mode === 'spotlight' ? '#ffffff' : '#38bdf8');
                    const trail = borderColor && borderColor !== 'none' && borderColor !== 'transparent' ? borderColor : '#38bdf8';
                    const mid = borderAnim.color3 ? `<stop offset="50%" stop-color="${escapeXml(borderAnim.color3)}" />` : '';
                    defs.push(`<linearGradient id="${beamId}" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stop-color="${escapeXml(head)}" />
                        ${mid}
                        <stop offset="100%" stop-color="${escapeXml(trail)}" />
                    </linearGradient>`);
                    borderStroke = `url(#${beamId})`;
                }
            } else if (borderColor && borderColor !== 'none' && borderColor !== 'transparent') {
                borderStroke = borderColor;
            }

            if (borderAnim.type === 'marching' || style.borderStyle === 'dashed') {
                strokeDashAttr = ' stroke-dasharray="8,6"';
            } else if (style.borderStyle === 'dotted') {
                strokeDashAttr = ` stroke-dasharray="${borderWidth},${borderWidth * 1.5}"`;
            }
        }

        const renderBorderOverlay = () => {
            if (borderWidth <= 0 || !borderStroke) return '';
            const halfB = borderWidth / 2;
            const bx = x + halfB;
            const by = y + halfB;
            const bw = Math.max(0, w - borderWidth);
            const bh = Math.max(0, h - borderWidth);
            const brx = Math.max(0, rx - halfB);
            return `<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="${brx}" fill="none" stroke="${escapeXml(borderStroke)}" stroke-width="${borderWidth}"${strokeDashAttr}${opacityAttr}${transform} />`;
        };

        const strokeAttr = borderWidth > 0 && borderStroke ? ` stroke="${escapeXml(borderStroke)}" stroke-width="${borderWidth}"${strokeDashAttr}` : '';

        if (el.type === 'shape') {
            const shape = style.shape || 'rectangle';
            const shapeFill = style.fill || bgFill;
            if (shape === 'circle' || shape === 'ellipse') {
                elementsSvg.push(`<ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${w / 2}" ry="${h / 2}" fill="${escapeXml(shapeFill)}"${strokeAttr}${opacityAttr}${transform} />`);
            } else if (shape === 'triangle') {
                const points = `${x + w / 2},${y} ${x + w},${y + h} ${x},${y + h}`;
                elementsSvg.push(`<polygon points="${points}" fill="${escapeXml(shapeFill)}"${strokeAttr}${opacityAttr}${transform} />`);
            } else if (shape === 'line') {
                const strokeColor = borderStroke || style.borderColor || style.color || '#fff';
                elementsSvg.push(`<line x1="${x}" y1="${y + h / 2}" x2="${x + w}" y2="${y + h / 2}" stroke="${escapeXml(strokeColor)}" stroke-width="${Math.max(2, borderWidth)}"${strokeDashAttr}${opacityAttr}${transform} />`);
            } else {
                elementsSvg.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${escapeXml(shapeFill)}"${strokeAttr}${opacityAttr}${transform} />`);
            }
        } else if (el.type === 'cutout') {
            const maskId = `cutout-mask-${idx}`;
            const shape = el.cutout?.shape || 'rect';
            const cutoutShape = shape === 'circle' || shape === 'ellipse'
                ? `<ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${w / 2}" ry="${h / 2}" fill="#000000" />`
                : `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="#000000" />`;
            defs.push(`<mask id="${maskId}">
                <rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff" />
                <g${transform}>${cutoutShape}</g>
            </mask>`);
            const under = elementsSvg.splice(0, elementsSvg.length);
            if (under.length) {
                elementsSvg.push(`<g mask="url(#${maskId})">\n    ${under.join('\n    ')}\n    </g>`);
            }
        } else if (el.type === 'image-group' || (el.type === 'image' && el.imageGroup?.enabled === true)) {
            if (bgFill !== 'none') elementsSvg.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${escapeXml(bgFill)}"${strokeAttr}${opacityAttr}${transform} />`);
            const gs = el.imageGroup || el.groupStrip || {};
            const count = Math.min(4, Math.max(2, Number(gs.maxItems || gs.limit) || 3));
            const vertical = gs.direction === 'vertical' || gs.layout === 'vertical' || (h > w * 1.15);
            const gap = Math.min(18, Number(gs.gap) || 10);
            const pad = 10;
            const showAvatar = gs.showImage !== false;
            const cardBg = escapeXml(gs.cardBackground || style.cardBackground || 'rgba(15, 23, 42, 0.85)');
            const cardAccent = escapeXml(gs.accentColor || style.accentColor || '#7c5cff');
            const cardW = vertical ? Math.max(40, w - pad * 2) : Math.max(40, (w - pad * 2 - gap * (count - 1)) / count);
            const cardH = vertical ? Math.max(28, (h - pad * 2 - gap * (count - 1)) / count) : Math.max(36, h - pad * 2);
            const cards = Array.from({ length: count }, (_, i) => {
                const cx = vertical ? x + pad : x + pad + i * (cardW + gap);
                const cy = vertical ? y + pad + i * (cardH + gap) : y + pad;
                const avSize = showAvatar ? Math.min(28, cardH * 0.55, cardW * 0.28) : 0;
                const textX = showAvatar ? cx + 18 + avSize : cx + 12;
                const textW = Math.max(16, showAvatar ? cardW - avSize - 28 : cardW - 24);
                return `<rect x="${cx}" y="${cy}" width="${cardW}" height="${cardH}" rx="8" fill="${cardBg}" stroke="rgba(255,255,255,0.12)" stroke-width="1" />
                    ${showAvatar ? `<circle cx="${cx + 10 + avSize / 2}" cy="${cy + cardH / 2}" r="${avSize / 2}" fill="${cardAccent}" opacity="0.85" />` : ''}
                    <rect x="${textX}" y="${cy + cardH / 2 - 7}" width="${textW}" height="6" rx="3" fill="rgba(255,255,255,0.75)" />
                    <rect x="${textX}" y="${cy + cardH / 2 + 3}" width="${Math.max(12, textW * 0.65)}" height="4" rx="2" fill="rgba(255,255,255,0.35)" />`;
            }).join('');
            elementsSvg.push(`<g${opacityAttr}${transform}>${cards}</g>`);
        } else if (el.type === 'image') {
            let href = el.src || '';
            if (customOverlayAssetsDir && href.startsWith('/custom-overlay-assets/')) {
                const filename = href.replace('/custom-overlay-assets/', '');
                const filePath = path.join(customOverlayAssetsDir, filename);
                try {
                    const stats = fs.statSync(filePath);
                    if (stats.size > 0 && stats.size <= 50 * 1024 * 1024) {
                        const ext = path.extname(filename).toLowerCase().replace('.', '');
                        const mime = ext === 'svg' ? 'image/svg+xml' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : 'image/png';
                        const b64 = fs.readFileSync(filePath).toString('base64');
                        href = `data:${mime};base64,${b64}`;
                    }
                } catch {}
            }
            if (bgFill !== 'none') {
                elementsSvg.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${escapeXml(bgFill)}"${opacityAttr}${transform} />`);
            }
            if (href) {
                let clipAttr = '';
                if (rx > 0) {
                    const clipId = `clip-${escapeXml(el.id || idx)}`;
                    defs.push(`<clipPath id="${clipId}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" /></clipPath>`);
                    clipAttr = ` clip-path="url(#${clipId})"`;
                }
                const focusX = style.focusX != null ? Number(style.focusX) : 50;
                const focusY = style.focusY != null ? Number(style.focusY) : 50;
                const xAlign = focusX < 35 ? 'xMin' : focusX > 65 ? 'xMax' : 'xMid';
                const yAlign = focusY < 35 ? 'YMin' : focusY > 65 ? 'YMax' : 'YMid';
                const fit = (style.objectFit === 'contain' || style.objectFit === 'contain-blur') ? 'meet' : 'slice';
                elementsSvg.push(`<image href="${escapeXml(href)}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="${xAlign}${yAlign} ${fit}"${clipAttr}${opacityAttr}${transform} />`);
            } else {
                elementsSvg.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="rgba(255,255,255,0.05)" stroke="rgba(255,255,255,0.15)" stroke-width="1"${opacityAttr}${transform} />`);
            }
            const borderSvg = renderBorderOverlay();
            if (borderSvg) elementsSvg.push(borderSvg);
        } else if (['text', 'random-text', 'markdown'].includes(el.type)) {
            if (bgFill !== 'none') {
                elementsSvg.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${escapeXml(bgFill)}"${opacityAttr}${transform} />`);
            }
            let rawContent = el.content || (el.items && el.items.length ? el.items[0] : '') || el.name || '';
            if (rawContent) {
                // Resolve {{var|fallback}} tokens to their fallback text for cleaner static previews
                rawContent = String(rawContent).replace(/\{\{[^|}]+\|([^}]+)\}\}/g, '$1');
                if (el.type === 'markdown') {
                    rawContent = rawContent
                        .replace(/^#{1,6}\s+/gm, '')
                        .replace(/\*\*(.*?)\*\*/g, '$1')
                        .replace(/__(.*?)__/g, '$1')
                        .replace(/\*(.*?)\*/g, '$1')
                        .replace(/`([^`]+)`/g, '$1');
                }
                const transformMode = style.textTransform || 'none';
                if (transformMode === 'uppercase') rawContent = rawContent.toUpperCase();
                else if (transformMode === 'lowercase') rawContent = rawContent.toLowerCase();
                else if (transformMode === 'capitalize') rawContent = rawContent.replace(/\b\w/g, c => c.toUpperCase());

                const fontSize = Math.max(10, Math.min(180, Number(style.fontSize) || 24));
                const fontFamily = style.fontFamily ? style.fontFamily.replace(/['"]/g, '') : '-apple-system, system-ui, sans-serif';
                const textColor = style.color || '#ffffff';
                const textAlign = style.textAlign || 'left';
                const fontWeight = style.fontWeight || '400';
                const fontStyleAttr = style.fontStyle === 'italic' ? ' font-style="italic"' : '';
                const letterSpacingAttr = style.letterSpacing ? ` letter-spacing="${escapeXml(String(style.letterSpacing))}"` : '';
                const pad = Number(style.padding) >= 0 ? Number(style.padding) : 12;

                let textAnchor = 'start';
                let tx = x + pad;
                if (textAlign === 'center') {
                    textAnchor = 'middle';
                    tx = x + w / 2;
                } else if (textAlign === 'right') {
                    textAnchor = 'end';
                    tx = x + w - pad;
                }

                const lines = rawContent.split('\n').slice(0, 8);
                const lineHeight = fontSize * 1.25;
                const totalTextH = lines.length * lineHeight;
                let ty = y + (h - totalTextH) / 2 + fontSize * 0.88;
                if (style.verticalAlign === 'top') {
                    ty = y + fontSize * 0.9 + pad;
                } else if (style.verticalAlign === 'bottom') {
                    ty = y + h - totalTextH + fontSize * 0.9 - pad;
                }

                const textClipId = `tclip-${escapeXml(el.id || idx)}`;
                defs.push(`<clipPath id="${textClipId}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" /></clipPath>`);
                const tspans = lines.map((line, i) => `<tspan x="${tx}" dy="${i === 0 ? 0 : lineHeight}">${escapeXml(line)}</tspan>`).join('');
                elementsSvg.push(`<g clip-path="url(#${textClipId})"${opacityAttr}${transform}><text x="${tx}" y="${ty}" fill="${escapeXml(textColor)}" font-family="${escapeXml(fontFamily)}" font-size="${fontSize}" font-weight="${escapeXml(fontWeight)}"${fontStyleAttr}${letterSpacingAttr} text-anchor="${textAnchor}">${tspans}</text></g>`);
            }
            const borderSvg = renderBorderOverlay();
            if (borderSvg) elementsSvg.push(borderSvg);
        } else if (el.type === 'icon') {
            if (bgFill !== 'none') {
                elementsSvg.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${escapeXml(bgFill)}"${opacityAttr}${transform} />`);
            }
            const cls = String(el.content || '').trim().toLowerCase();
            const iconColor = style.color || '#ffffff';
            const iconSize = Math.min(w, h) * 0.7;
            const ix = x + (w - iconSize) / 2;
            const iy = y + (h - iconSize) / 2;

            if (cls.includes('twitch')) {
                elementsSvg.push(`<g transform="translate(${ix}, ${iy}) scale(${iconSize / 24})"${opacityAttr}${transform}>
                    <path d="M11.571 4.714h1.715v5.143H11.57zm4.715 0H18v5.143h-1.714zM6 0L1.714 4.286v15.428h5.143V24l4.286-4.286h3.428L22.286 12V0zm14.571 11.143l-3.428 3.428h-3.429l-3 3v-3H6.857V1.714h13.714Z" fill="${escapeXml(iconColor)}" />
                </g>`);
            } else if (cls.includes('youtube')) {
                elementsSvg.push(`<g transform="translate(${ix}, ${iy}) scale(${iconSize / 24})"${opacityAttr}${transform}>
                    <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" fill="${escapeXml(iconColor)}" />
                </g>`);
            } else if (cls.includes('discord')) {
                elementsSvg.push(`<g transform="translate(${ix}, ${iy}) scale(${iconSize / 24})"${opacityAttr}${transform}>
                    <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994.021-.041.001-.09-.041-.106a13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.929 1.793 8.18 1.793 12.061 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.894.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" fill="${escapeXml(iconColor)}" />
                </g>`);
            } else if (cls.includes('twitter') || cls.includes('fa-x')) {
                elementsSvg.push(`<g transform="translate(${ix}, ${iy}) scale(${iconSize / 24})"${opacityAttr}${transform}>
                    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" fill="${escapeXml(iconColor)}" />
                </g>`);
            } else {
                elementsSvg.push(`<circle cx="${x + w / 2}" cy="${y + h / 2}" r="${iconSize / 2}" fill="none" stroke="${escapeXml(iconColor)}" stroke-width="2"${opacityAttr}${transform} />`);
            }
            const borderSvg = renderBorderOverlay();
            if (borderSvg) elementsSvg.push(borderSvg);
        } else if (['video', 'embed'].includes(el.type)) {
            elementsSvg.push(`<g${opacityAttr}${transform}>
                <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${bgFill !== 'none' ? escapeXml(bgFill) : '#0f172a'}" stroke="${borderWidth > 0 && borderStroke ? escapeXml(borderStroke) : 'rgba(255,255,255,0.15)'}" stroke-width="${Math.max(1, borderWidth)}"${strokeDashAttr} />
                <circle cx="${x + w / 2}" cy="${y + h / 2}" r="${Math.min(32, w / 4, h / 4)}" fill="rgba(255,255,255,0.12)" />
                <polygon points="${x + w / 2 - 8},${y + h / 2 - 12} ${x + w / 2 + 14},${y + h / 2} ${x + w / 2 - 8},${y + h / 2 + 12}" fill="#ffffff" />
                <text x="${x + w / 2}" y="${y + h / 2 + Math.min(32, w / 4, h / 4) + 20}" fill="rgba(255,255,255,0.7)" font-family="-apple-system, system-ui, sans-serif" font-size="12" font-weight="600" text-anchor="middle">${escapeXml(el.name || (el.type === 'embed' ? 'Web Embed' : 'Video Player'))}</text>
            </g>`);
        } else if (el.type === 'alert') {
            // Alerts are event-driven overlay popups; hide when idle unless showOnPreview is true
            if (el.alert?.showOnPreview === true) {
                const alertTitle = el.alert.sampleTitle || 'NEW FOLLOWER!';
                const alertUser = el.alert.sampleUser || 'StreamerFan123';
                const titleColor = el.alert.titleColor || '#ffd166';
                elementsSvg.push(`<g${opacityAttr}${transform}>
                    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${bgFill !== 'none' ? escapeXml(bgFill) : 'rgba(30, 41, 59, 0.9)'}" stroke="${borderWidth > 0 && borderStroke ? escapeXml(borderStroke) : 'rgba(250, 204, 21, 0.4)'}" stroke-width="${Math.max(1, borderWidth)}"${strokeDashAttr} />
                    <circle cx="${x + 36}" cy="${y + h / 2}" r="16" fill="rgba(250, 204, 21, 0.2)" />
                    <path d="M ${x + 36} ${y + h / 2 - 8} A 6 6 0 0 1 ${x + 42} ${y + h / 2 - 2} L ${x + 44} ${y + h / 2 + 4} L ${x + 28} ${y + h / 2 + 4} L ${x + 30} ${y + h / 2 - 2} A 6 6 0 0 1 ${x + 36} ${y + h / 2 - 8} Z" fill="#facc15" />
                    <text x="${x + 64}" y="${y + h / 2 - 4}" fill="${escapeXml(titleColor)}" font-family="-apple-system, system-ui, sans-serif" font-size="14" font-weight="700">${escapeXml(alertTitle)}</text>
                    <text x="${x + 64}" y="${y + h / 2 + 14}" fill="#ffffff" font-family="-apple-system, system-ui, sans-serif" font-size="12">${escapeXml(alertUser)}</text>
                </g>`);
            }
        } else if (el.type === 'pattern' || el.type === 'procedural-pattern') {
            const patId = `pat-${escapeXml(el.id || idx)}`;
            const pat = el.pattern || {};
            const preset = String(pat.preset || pat.layout || 'hexagons').toLowerCase();
            const pColor = escapeXml(pat.color || style.color || '#7c5cff');
            const pColor2 = escapeXml(pat.color2 || 'rgba(255,255,255,0.22)');
            const tileSize = Math.max(20, Math.min(96, Number(pat.size) || 40));
            const half = tileSize / 2;
            let patContent = `<circle cx="${half}" cy="${half}" r="${Math.max(2, tileSize * 0.14)}" fill="${pColor}" opacity="0.65" />`;
            if (preset.includes('checker')) {
                patContent = `<rect width="${half}" height="${half}" fill="${pColor}" opacity="0.45"/><rect x="${half}" y="${half}" width="${half}" height="${half}" fill="${pColor}" opacity="0.45"/>`;
            } else if (preset.includes('diamond')) {
                patContent = `<polygon points="${half},2 ${tileSize - 2},${half} ${half},${tileSize - 2} 2,${half}" fill="none" stroke="${pColor}" stroke-width="1.5" opacity="0.65"/>`;
            } else if (preset.includes('triangle')) {
                patContent = `<polygon points="${half},3 ${tileSize - 3},${tileSize - 3} 3,${tileSize - 3}" fill="none" stroke="${pColor}" stroke-width="1.5" opacity="0.65"/>`;
            } else if (preset.includes('chevron')) {
                patContent = `<polyline points="0,${half} ${half},4 ${tileSize},${half}" fill="none" stroke="${pColor}" stroke-width="2" opacity="0.6"/>`;
            } else if (preset.includes('hex') || preset.includes('scale') || preset.includes('circuit')) {
                patContent = `<polygon points="${half},2 ${tileSize - 3},${tileSize * 0.28} ${tileSize - 3},${tileSize * 0.72} ${half},${tileSize - 2} 3,${tileSize * 0.72} 3,${tileSize * 0.28}" fill="none" stroke="${pColor}" stroke-width="1.5" opacity="0.6"/><circle cx="${half}" cy="${half}" r="2.2" fill="${pColor2}"/>`;
            } else if (preset.includes('grid')) {
                patContent = `<path d="M ${tileSize} 0 L 0 0 0 ${tileSize}" fill="none" stroke="${pColor}" stroke-width="1.2" opacity="0.5"/>`;
            } else if (preset.includes('star') || preset.includes('confetti')) {
                patContent = `<polygon points="${half},${tileSize * 0.15} ${half + 2.5},${half - 2.5} ${tileSize * 0.85},${half} ${half + 2.5},${half + 2.5} ${half},${tileSize * 0.85} ${half - 2.5},${half + 2.5} ${tileSize * 0.15},${half} ${half - 2.5},${half - 2.5}" fill="${pColor}" opacity="0.75"/><circle cx="${tileSize * 0.2}" cy="${tileSize * 0.22}" r="1.5" fill="${pColor2}"/>`;
            }
            defs.push(`<pattern id="${patId}" width="${tileSize}" height="${tileSize}" patternUnits="userSpaceOnUse">${patContent}</pattern>`);
            elementsSvg.push(`<g${opacityAttr}${transform}>
                ${bgFill !== 'none' ? `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${escapeXml(bgFill)}" />` : ''}
                <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="url(#${patId})"${strokeAttr} />
            </g>`);
        } else if (el.type === 'slideshow') {
            const firstItem = Array.isArray(el.items) && el.items.length ? el.items[0] : null;
            let href = (firstItem && (firstItem.src || firstItem.url)) || el.src || '';
            if (customOverlayAssetsDir && href.startsWith('/custom-overlay-assets/')) {
                const filename = href.replace('/custom-overlay-assets/', '');
                const filePath = path.join(customOverlayAssetsDir, filename);
                try {
                    const stats = fs.statSync(filePath);
                    if (stats.size > 0 && stats.size <= 50 * 1024 * 1024) {
                        const ext = path.extname(filename).toLowerCase().replace('.', '');
                        const mime = ext === 'svg' ? 'image/svg+xml' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : 'image/png';
                        href = `data:${mime};base64,${fs.readFileSync(filePath).toString('base64')}`;
                    }
                } catch {}
            }
            if (bgFill !== 'none') elementsSvg.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${escapeXml(bgFill)}"${opacityAttr}${transform} />`);
            if (href) {
                let clipAttr = '';
                if (rx > 0) {
                    const clipId = `clip-${escapeXml(el.id || idx)}`;
                    defs.push(`<clipPath id="${clipId}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" /></clipPath>`);
                    clipAttr = ` clip-path="url(#${clipId})"`;
                }
                const fit = (style.objectFit === 'contain' || style.objectFit === 'contain-blur') ? 'meet' : 'slice';
                elementsSvg.push(`<image href="${escapeXml(href)}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid ${fit}"${clipAttr}${opacityAttr}${transform} />`);
            } else {
                elementsSvg.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="rgba(255,255,255,0.06)" stroke="rgba(255,255,255,0.18)" stroke-width="1"${opacityAttr}${transform} />`);
            }
            const borderSvg = renderBorderOverlay();
            if (borderSvg) elementsSvg.push(borderSvg);
        } else if (['timer', 'stopwatch', 'countdown'].includes(el.type)) {
            if (bgFill !== 'none' || borderWidth > 0) {
                elementsSvg.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${escapeXml(bgFill)}"${strokeAttr}${opacityAttr}${transform} />`);
            }
            const fontSize = Math.max(14, Math.min(120, Number(style.fontSize) || Math.min(h * 0.55, 42)));
            const textColor = escapeXml(style.color || '#ffffff');
            const fontFamily = escapeXml(style.fontFamily ? style.fontFamily.replace(/['"]/g, '') : 'ui-monospace, Menlo, monospace');
            const sampleTime = el.type === 'stopwatch' ? '01:23:45' : '00:05:00';
            elementsSvg.push(`<text x="${x + w / 2}" y="${y + h / 2 + fontSize * 0.35}" fill="${textColor}" font-family="${fontFamily}" font-size="${fontSize}" font-weight="${escapeXml(style.fontWeight || '700')}" text-anchor="middle"${opacityAttr}${transform}>${sampleTime}</text>`);
        } else if (el.type === 'chat' || el.type === 'recent-events') {
            elementsSvg.push(`<g${opacityAttr}${transform}>
                <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${bgFill !== 'none' ? escapeXml(bgFill) : 'rgba(13, 17, 23, 0.78)'}"${strokeAttr} />
                ${[0, 1, 2].map(i => {
                    const ry = y + 14 + i * Math.min(34, (h - 24) / 3);
                    const badgeC = ['#7c5cff', '#3fb950', '#38bdf8'][i];
                    return ry + 16 < y + h ? `<rect x="${x + 12}" y="${ry}" width="${Math.min(54, w * 0.25)}" height="12" rx="4" fill="${badgeC}" opacity="0.85" />
                        <rect x="${x + 18 + Math.min(54, w * 0.25)}" y="${ry + 2}" width="${Math.max(20, (w - 92) * (0.85 - i * 0.15))}" height="8" rx="4" fill="rgba(255,255,255,0.55)" />` : '';
                }).join('')}
            </g>`);
        } else if (el.type === 'music') {
            const artSize = Math.max(24, Math.min(h - 16, w * 0.35, 80));
            elementsSvg.push(`<g${opacityAttr}${transform}>
                <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${bgFill !== 'none' ? escapeXml(bgFill) : 'rgba(15, 23, 42, 0.85)'}"${strokeAttr} />
                <rect x="${x + 10}" y="${y + (h - artSize) / 2}" width="${artSize}" height="${artSize}" rx="6" fill="rgba(124, 92, 255, 0.35)" />
                <rect x="${x + artSize + 20}" y="${y + h / 2 - 10}" width="${Math.max(30, w - artSize - 34)}" height="8" rx="4" fill="rgba(255,255,255,0.8)" />
                <rect x="${x + artSize + 20}" y="${y + h / 2 + 4}" width="${Math.max(20, (w - artSize - 34) * 0.6)}" height="6" rx="3" fill="rgba(255,255,255,0.45)" />
            </g>`);
        } else if (el.type === 'speaker-badge') {
            const horiz = w > h * 1.8;
            if (horiz) {
                const avR = Math.max(10, Math.min(h * 0.34, 24));
                elementsSvg.push(`<g${opacityAttr}${transform}>
                    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx || 10}" fill="${bgFill !== 'none' ? escapeXml(bgFill) : 'rgba(15, 23, 42, 0.85)'}"${strokeAttr} />
                    <circle cx="${x + 16 + avR}" cy="${y + h / 2}" r="${avR}" fill="rgba(124, 92, 255, 0.35)" stroke="#3fb950" stroke-width="2" />
                    <rect x="${x + 28 + avR * 2}" y="${y + h / 2 - 9}" width="${Math.max(30, w - avR * 2 - 48)}" height="7" rx="3.5" fill="rgba(255,255,255,0.85)" />
                    <rect x="${x + 28 + avR * 2}" y="${y + h / 2 + 3}" width="${Math.max(20, (w - avR * 2 - 48) * 0.55)}" height="5" rx="2.5" fill="rgba(255,255,255,0.45)" />
                </g>`);
            } else {
                const avR = Math.max(12, Math.min(w, h) * 0.32);
                elementsSvg.push(`<g${opacityAttr}${transform}>
                    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${bgFill !== 'none' ? escapeXml(bgFill) : 'rgba(15, 23, 42, 0.82)'}"${strokeAttr} />
                    <circle cx="${x + w / 2}" cy="${y + h * 0.42}" r="${avR}" fill="rgba(124, 92, 255, 0.35)" stroke="#7c5cff" stroke-width="2.5" />
                    <rect x="${x + w * 0.2}" y="${y + h * 0.76}" width="${w * 0.6}" height="8" rx="4" fill="rgba(255,255,255,0.8)" />
                </g>`);
            }
        } else if (el.type === 'game-list') {
            elementsSvg.push(`<g${opacityAttr}${transform}>
                <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${bgFill !== 'none' ? escapeXml(bgFill) : 'rgba(15, 23, 42, 0.8)'}" stroke="${borderWidth > 0 && borderStroke ? escapeXml(borderStroke) : '#3fb950'}" stroke-width="${Math.max(1, borderWidth)}"${strokeDashAttr} />
                <text x="${x + 16}" y="${y + 28}" fill="#3fb950" font-family="-apple-system, system-ui, sans-serif" font-size="13" font-weight="700">GAME PLAN</text>
                <rect x="${x + 16}" y="${y + 40}" width="${Math.min(60, w / 4)}" height="${Math.min(80, h - 50)}" rx="4" fill="rgba(255,255,255,0.1)" />
                <rect x="${x + 16 + Math.min(60, w / 4) + 12}" y="${y + 40}" width="${Math.min(60, w / 4)}" height="${Math.min(80, h - 50)}" rx="4" fill="rgba(255,255,255,0.1)" />
            </g>`);
        } else if (el.type === 'poll') {
            const accent = escapeXml(el.poll?.accent || '#a78bfa');
            const rowHeight = h * .18;
            elementsSvg.push(`<g${opacityAttr}${transform}>
                <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${bgFill !== 'none' ? escapeXml(bgFill) : 'rgba(13,17,23,0.85)'}"${strokeAttr} />
                <text x="${x + w * .03}" y="${y + h * .17}" fill="${escapeXml(style.color || '#fff')}" font-family="sans-serif" font-size="${h * .1}" font-weight="700">Poll question</text>
                ${[.65, .25, .1].map((fraction, i) => `<rect x="${x + w * .03}" y="${y + h * .3 + i * rowHeight}" width="${w * .94 * fraction}" height="${h * .05}" rx="2" fill="${accent}" />`).join('')}
            </g>`);
        } else if (el.type === 'progress' || el.type === 'goal') {
            elementsSvg.push(`<g${opacityAttr}${transform}>
                <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${bgFill !== 'none' ? escapeXml(bgFill) : 'rgba(15, 23, 42, 0.6)'}" stroke="${borderWidth > 0 && borderStroke ? escapeXml(borderStroke) : 'rgba(255,255,255,0.15)'}" stroke-width="${Math.max(1, borderWidth)}"${strokeDashAttr} />
                <rect x="${x + 8}" y="${y + h / 2 - 4}" width="${w - 16}" height="8" rx="4" fill="rgba(255,255,255,0.18)" />
                <rect x="${x + 8}" y="${y + h / 2 - 4}" width="${(w - 16) * 0.65}" height="8" rx="4" fill="#3fb950" />
                <text x="${x + w / 2}" y="${y + h / 2 - 10}" fill="#ffffff" font-family="-apple-system, system-ui, sans-serif" font-size="11" font-weight="600" text-anchor="middle">${el.type === 'goal' ? 'Goal · 65%' : '65%'}</text>
            </g>`);
        } else if (el.type === 'qr') {
            const m = Math.max(6, Math.min(w, h) * 0.08);
            const f = Math.max(8, Math.min(w, h) * 0.26);
            elementsSvg.push(`<g${opacityAttr}${transform}>
                <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="#ffffff" stroke="${borderWidth > 0 && borderStroke ? escapeXml(borderStroke) : 'none'}" stroke-width="${borderWidth}"${strokeDashAttr} />
                <rect x="${x + m}" y="${y + m}" width="${f}" height="${f}" fill="none" stroke="#000" stroke-width="${Math.max(2, f * 0.14)}" />
                <rect x="${x + m + f * 0.28}" y="${y + m + f * 0.28}" width="${f * 0.44}" height="${f * 0.44}" fill="#000" />
                <rect x="${x + w - m - f}" y="${y + m}" width="${f}" height="${f}" fill="none" stroke="#000" stroke-width="${Math.max(2, f * 0.14)}" />
                <rect x="${x + w - m - f * 0.72}" y="${y + m + f * 0.28}" width="${f * 0.44}" height="${f * 0.44}" fill="#000" />
                <rect x="${x + m}" y="${y + h - m - f}" width="${f}" height="${f}" fill="none" stroke="#000" stroke-width="${Math.max(2, f * 0.14)}" />
                <rect x="${x + m + f * 0.28}" y="${y + h - m - f * 0.72}" width="${f * 0.44}" height="${f * 0.44}" fill="#000" />
                <rect x="${x + w * 0.45}" y="${y + h * 0.45}" width="${f * 0.35}" height="${f * 0.35}" fill="#000" />
            </g>`);
        } else {
            if (bgFill !== 'none' || borderWidth > 0) {
                elementsSvg.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${escapeXml(bgFill)}"${strokeAttr}${opacityAttr}${transform} />`);
            } else {
                elementsSvg.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="rgba(255,255,255,0.06)" stroke="rgba(255,255,255,0.15)" stroke-width="1"${opacityAttr}${transform} />`);
            }
            if (el.name) {
                elementsSvg.push(`<text x="${x + w / 2}" y="${y + h / 2 + 4}" fill="rgba(255,255,255,0.7)" font-family="-apple-system, system-ui, sans-serif" font-size="12" font-weight="500" text-anchor="middle"${opacityAttr}${transform}>${escapeXml(el.name)}</text>`);
            }
        }
    });

    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
    <defs>
        ${defs.join('\n        ')}
    </defs>
    ${elementsSvg.join('\n    ')}
</svg>`;
}

function normalizeStylePresets(list = []) {
    return (Array.isArray(list) ? list : []).map(item => {
        if (!item || typeof item !== 'object') return null;
        const id = sanitizeOverlayId(item.id || item.name).slice(0, 48);
        const name = String(item.name || id).trim().slice(0, 60);
        if (!id || !name) return null;
        const style = normalizeOverlayElement({ type: 'text', style: item.style || {} }, 0).style;
        return {
            id,
            name,
            category: ['all', 'text', 'box', 'media'].includes(item.category) ? item.category : 'all',
            style,
            updatedAt: item.updatedAt || new Date().toISOString()
        };
    }).filter(Boolean).slice(0, 100);
}

function createOverlayService({
    dataDir,
    safeWriteFileSync = defaultSafeWrite,
    broadcastToOverlays = () => {},
    ALERT_TRIGGERS = {},
    log = console.log,
    warn = console.warn
} = {}) {
    const customOverlaysPath = path.join(dataDir, 'custom-overlays.json');
    const overlayPresetsPath = path.join(dataDir, 'overlay-presets.json');
    const stylePresetsPath = path.join(dataDir, 'style-presets.json');
    const assetTagsPath = path.join(dataDir, 'asset-tags.json');
    const assetCaptionsPath = path.join(dataDir, 'asset-captions.json');
    const customOverlayAssetsDir = path.join(dataDir, 'custom-overlay-assets');
    const customOverlayHistoryDir = path.join(dataDir, 'custom-overlay-history');
    const customOverlayHistoryLimit = 30;
    const customOverlayThumbnailsDir = path.join(dataDir, 'custom-overlay-thumbnails');

    try {
        if (!fs.existsSync(customOverlayThumbnailsDir)) {
            fs.mkdirSync(customOverlayThumbnailsDir, { recursive: true });
        }
    } catch {}

    function getOverlayThumbnailPath(id) {
        const cleanId = sanitizeOverlayId(id);
        if (!cleanId) return null;
        const webp = path.join(customOverlayThumbnailsDir, `${cleanId}.webp`);
        if (fs.existsSync(webp)) return { path: webp, mime: 'image/webp' };
        const png = path.join(customOverlayThumbnailsDir, `${cleanId}.png`);
        if (fs.existsSync(png)) return { path: png, mime: 'image/png' };
        const svg = path.join(customOverlayThumbnailsDir, `${cleanId}.svg`);
        if (fs.existsSync(svg)) return { path: svg, mime: 'image/svg+xml; charset=utf-8' };
        return null;
    }

    function deleteOverlayThumbnail(id) {
        const cleanId = sanitizeOverlayId(id);
        if (!cleanId) return;
        for (const ext of ['.webp', '.png', '.svg', '.jpg', '.jpeg']) {
            try {
                const p = path.join(customOverlayThumbnailsDir, `${cleanId}${ext}`);
                if (fs.existsSync(p)) fs.unlinkSync(p);
            } catch {}
        }
    }

    function renameOverlayThumbnail(oldId, newId) {
        const cleanOld = sanitizeOverlayId(oldId);
        const cleanNew = sanitizeOverlayId(newId);
        if (!cleanOld || !cleanNew) return;
        for (const ext of ['.webp', '.png', '.svg', '.jpg', '.jpeg']) {
            try {
                const oldPath = path.join(customOverlayThumbnailsDir, `${cleanOld}${ext}`);
                const newPath = path.join(customOverlayThumbnailsDir, `${cleanNew}${ext}`);
                if (fs.existsSync(oldPath)) fs.renameSync(oldPath, newPath);
            } catch {}
        }
    }

    function saveOverlayThumbnail(id, dataUrlOrBuffer) {
        const cleanId = sanitizeOverlayId(id);
        if (!cleanId || !dataUrlOrBuffer) return false;
        try {
            fs.mkdirSync(customOverlayThumbnailsDir, { recursive: true });
            if (typeof dataUrlOrBuffer === 'string') {
                const match = dataUrlOrBuffer.match(/^data:image\/(webp|png|jpeg|svg\+xml);base64,(.+)$/);
                if (match) {
                    const ext = match[1] === 'svg+xml' ? '.svg' : match[1] === 'jpeg' ? '.jpg' : `.${match[1]}`;
                    const buf = Buffer.from(match[2], 'base64');
                    fs.writeFileSync(path.join(customOverlayThumbnailsDir, `${cleanId}${ext}`), buf);
                    return true;
                }
                if (dataUrlOrBuffer.trim().startsWith('<svg')) {
                    fs.writeFileSync(path.join(customOverlayThumbnailsDir, `${cleanId}.svg`), dataUrlOrBuffer, 'utf8');
                    return true;
                }
            } else if (Buffer.isBuffer(dataUrlOrBuffer)) {
                fs.writeFileSync(path.join(customOverlayThumbnailsDir, `${cleanId}.webp`), dataUrlOrBuffer);
                return true;
            }
        } catch (err) {
            warn('[Overlays] Could not save overlay thumbnail:', err.message);
        }
        return false;
    }

    const randomizerPresetsPath = path.join(dataDir, 'randomizer-presets.json');
    const randomizerButtonPresetsPath = path.join(dataDir, 'randomizer-button-presets.json');
    const randomizerQuotePresetsPath = path.join(dataDir, 'randomizer-quote-presets.json');

    let customOverlays = {};
    let assetTags = {};
    let assetCaptions = {};
    let overlayPresets = [];
    let stylePresets = [];
    const overlayPageState = new Map();
    const overlayVariantState = new Map();

    function loadRandomizerPresets() {
        try {
            if (fs.existsSync(randomizerPresetsPath)) {
                const data = JSON.parse(fs.readFileSync(randomizerPresetsPath, 'utf8'));
                if (Array.isArray(data) && data.length) {
                    return data.map(normalizeRandomizerPreset).filter(Boolean);
                }
            }
        } catch (e) {
            warn('[Randomizer] Error loading presets:', e.message);
        }
        const defaults = DEFAULT_RANDOMIZER_PRESETS.map(normalizeRandomizerPreset).filter(Boolean);
        safeWriteFileSync(randomizerPresetsPath, JSON.stringify(defaults, null, 2));
        return defaults;
    }

    function saveRandomizerPresets(presets) {
        try {
            const normalized = Array.isArray(presets) ? presets.map(normalizeRandomizerPreset).filter(Boolean) : [];
            safeWriteFileSync(randomizerPresetsPath, JSON.stringify(normalized, null, 2));
            return true;
        } catch (e) {
            warn('[Randomizer] Error saving presets:', e.message);
            return false;
        }
    }

    function loadRandomizerButtonPresets() {
        try {
            if (fs.existsSync(randomizerButtonPresetsPath)) {
                const data = JSON.parse(fs.readFileSync(randomizerButtonPresetsPath, 'utf8'));
                if (Array.isArray(data) && data.length) return data;
            }
        } catch (e) {
            warn('[Randomizer] Error loading button presets:', e.message);
        }
        safeWriteFileSync(randomizerButtonPresetsPath, JSON.stringify(DEFAULT_RANDOMIZER_BUTTON_PRESETS, null, 2));
        return DEFAULT_RANDOMIZER_BUTTON_PRESETS;
    }

    function randomizerAssetUsers(name, assetReferencedIn) {
        const users = [];
        const isRef = (val) => {
            if (!val || typeof val !== 'string') return false;
            if (typeof assetReferencedIn === 'function') {
                if (assetReferencedIn(val, name, null)) return true;
            }
            const clean = val.split('?')[0];
            const decodedName = decodeURIComponent(name);
            const encodedName = encodeURIComponent(name);
            if (clean.includes(`/custom-overlay-assets/${encodedName}`) || clean.includes(`/custom-overlay-assets/${name}`) || clean.includes(`/custom-overlay-assets/${decodedName}`)) return true;
            if (clean === name || clean === decodedName || clean.endsWith(`/${name}`) || clean.endsWith(`/${decodedName}`)) return true;
            return false;
        };
        const presets = loadRandomizerPresets();
        for (const preset of presets) {
            if (preset.deckLogo && isRef(preset.deckLogo)) {
                users.push({
                    id: `randomizer:preset:${preset.id}`,
                    name: `Randomizer: ${preset.name || preset.id}`
                });
            }
        }
        return users;
    }

    function rewriteRandomizerReferences(oldName, newName, rewriteAssetReferences) {
        const presets = loadRandomizerPresets();
        let changed = false;
        for (const preset of presets) {
            if (!preset.deckLogo || typeof preset.deckLogo !== 'string') continue;
            let next = preset.deckLogo;
            if (typeof rewriteAssetReferences === 'function') {
                next = rewriteAssetReferences(preset.deckLogo, oldName, newName, null, null);
            }
            if (next === preset.deckLogo) {
                for (const [from, to] of [
                    [encodeURIComponent(oldName), encodeURIComponent(newName)],
                    [oldName, newName],
                    [decodeURIComponent(oldName), decodeURIComponent(newName)]
                ]) {
                    if (next.includes(from)) {
                        next = next.split(from).join(to);
                    }
                }
            }
            if (next !== preset.deckLogo) {
                preset.deckLogo = next;
                changed = true;
            }
        }
        if (changed) {
            saveRandomizerPresets(presets);
        }
        return changed;
    }

    function saveRandomizerButtonPresets(presets) {
        try {
            safeWriteFileSync(randomizerButtonPresetsPath, JSON.stringify(presets, null, 2));
            return true;
        } catch (e) {
            warn('[Randomizer] Error saving button presets:', e.message);
            return false;
        }
    }

    function loadRandomizerQuotePresets() {
        try {
            if (fs.existsSync(randomizerQuotePresetsPath)) {
                const data = JSON.parse(fs.readFileSync(randomizerQuotePresetsPath, 'utf8'));
                if (Array.isArray(data) && data.length) return data;
            }
        } catch (e) {
            warn('[Randomizer] Error loading quote presets:', e.message);
        }
        safeWriteFileSync(randomizerQuotePresetsPath, JSON.stringify(DEFAULT_RANDOMIZER_QUOTE_PRESETS, null, 2));
        return DEFAULT_RANDOMIZER_QUOTE_PRESETS;
    }

    function saveRandomizerQuotePresets(presets) {
        try {
            safeWriteFileSync(randomizerQuotePresetsPath, JSON.stringify(presets, null, 2));
            return true;
        } catch (e) {
            warn('[Randomizer] Error saving quote presets:', e.message);
            return false;
        }
    }

    let lastRandomizerStatus = {
        lastMode: 'roller',
        lastDuration: 6,
        lastWinner: '',
        lastPreset: null,
        remaining: 0,
        removed: 0,
        elimination: false,
        at: null
    };

    function setRandomizerStatus(status = {}) {
        lastRandomizerStatus = { ...lastRandomizerStatus, ...status };
    }

    function getRandomizerStatus() {
        if (!lastRandomizerStatus.at) {
            try {
                const presets = loadRandomizerPresets();
                const p = presets[0];
                if (p) {
                    return {
                        lastMode: p.mode || 'roller',
                        lastDuration: p.duration || 6,
                        lastWinner: '',
                        lastPreset: p.id || 'default',
                        remaining: (p.choices || []).length - (p.eliminated || []).length,
                        removed: (p.eliminated || []).length,
                        elimination: Boolean(p.eliminationMode),
                        at: null
                    };
                }
            } catch {}
        }
        return lastRandomizerStatus;
    }

    function loadCustomOverlays() {
        try {
            if (fs.existsSync(customOverlaysPath)) {
                const stored = JSON.parse(fs.readFileSync(customOverlaysPath, 'utf8'));
                customOverlays = Object.fromEntries(Object.entries(stored || {}).map(([id, overlay]) => {
                    const normalized = normalizeCustomOverlay(overlay, id, ALERT_TRIGGERS);
                    return [normalized.id, normalized];
                }));
            }
            log(`[Overlays] Loaded ${Object.keys(customOverlays).length} custom overlays`);
        } catch (err) {
            warn(`[Overlays] Could not load custom overlays: ${err.message}`);
            customOverlays = {};
        }
    }

    function saveCustomOverlays() {
        safeWriteFileSync(customOverlaysPath, JSON.stringify(customOverlays, null, 2));
    }

    const historyFile = id => path.join(customOverlayHistoryDir, `${sanitizeOverlayId(id)}.json`);

    function readOverlayHistory(id) {
        try {
            const list = JSON.parse(fs.readFileSync(historyFile(id), 'utf8'));
            return Array.isArray(list) ? list : [];
        } catch {
            return [];
        }
    }

    function recordOverlayRevision(previous) {
        if (!previous) return;
        try {
            fs.mkdirSync(customOverlayHistoryDir, { recursive: true });
            const list = readOverlayHistory(previous.id).filter(entry => entry.revision !== previous.revision);
            list.push({
                revision: previous.revision,
                updatedAt: previous.updatedAt || '',
                name: previous.name,
                canvas: previous.canvas,
                pages: previous.pages,
                variants: previous.variants,
                variableSetRotations: previous.variableSetRotations,
                variableSetFollow: previous.variableSetFollow,
                variableSetTransitions: previous.variableSetTransitions,
                elements: previous.elements
            });
            fs.writeFileSync(historyFile(previous.id), JSON.stringify(list.slice(-customOverlayHistoryLimit)));
        } catch (err) {
            warn('[Overlays] Could not record revision history:', err.message);
        }
    }

    const pageOf = (overlay, state) => overlay.pages.items.find(item => item.id === state.page) || overlay.pages.items[0];

    function pageSnapshot(overlay) {
        const state = overlayPageState.get(overlay.id);
        const items = overlay.pages.items;
        const index = Math.max(0, items.findIndex(item => item.id === state?.page));
        return {
            id: overlay.id,
            enabled: overlay.pages.enabled,
            page: items[index].id,
            name: items[index].name,
            index,
            count: items.length,
            auto: !!state?.auto,
            goalReached: state?.goalReached || null,
            pages: items.map(({ id, name, duration, enabled, trigger }) => ({ id, name, duration, enabled, trigger }))
        };
    }

    function broadcastPage(overlay) {
        if (typeof broadcastToOverlays === 'function') {
            broadcastToOverlays('custom-overlay-page', pageSnapshot(overlay));
        }
    }

    function scheduleAutoAdvance(overlay) {
        const state = overlayPageState.get(overlay.id);
        if (!state) return;
        clearTimeout(state.timer);
        state.timer = null;
        if (!state.auto || !overlay.pages.enabled || overlay.pages.items.filter(item => item.enabled && !item.trigger).length < 2 || state.takeovers?.active) return;
        const seconds = pageOf(overlay, state).duration || overlay.pages.cycleSeconds;
        state.timer = setTimeout(() => {
            const live = customOverlays[overlay.id];
            if (!live) return;
            movePage(live, 'next', { auto: true });
        }, seconds * 1000);
        state.timer.unref?.();
    }

    function movePage(overlay, action, { target, auto } = {}) {
        let state = overlayPageState.get(overlay.id);
        if (!state) {
            state = { page: overlay.pages.items[0].id, auto: false, timer: null };
            overlayPageState.set(overlay.id, state);
        }
        const items = overlay.pages.items;
        const current = Math.max(0, items.findIndex(item => item.id === state.page));
        const step = dir => {
            for (let i = 1; i <= items.length; i++) {
                let at = current + dir * i;
                if (at < 0 || at >= items.length) {
                    if (!overlay.pages.loop) return -1;
                    at = (at + items.length) % items.length;
                }
                if (items[at].enabled && !items[at].trigger) return at === current ? -1 : at;
            }
            return -1;
        };
        const manual = !auto;
        let next = current;
        if (action === 'next') next = step(1);
        else if (action === 'prev') next = step(-1);
        else if (action === 'first') next = items.findIndex(item => item.enabled && !item.trigger);
        else if (action === 'last') next = items.map(item => item.enabled && !item.trigger).lastIndexOf(true);
        else if (action === 'goto') {
            const key = String(target ?? '').trim().toLowerCase();
            next = items.findIndex(item => item.id === key || item.name.toLowerCase() === key);
            if (next < 0 && /^\d+$/.test(key)) next = Number(key) - 1;
            if (next < 0 || next >= items.length || !items[next].enabled) return false;
        }
        if (next < 0) {
            if (auto) {
                state.auto = false;
                clearTimeout(state.timer);
                broadcastPage(overlay);
            }
            return false;
        }
        if (manual) {
            state.takeovers?.clear();
            state.returnPage = null;
            state.goalReached = null;
        }
        state.page = items[next].id;
        scheduleAutoAdvance(overlay);
        broadcastPage(overlay);
        return true;
    }

    function setPageAuto(overlay, on) {
        let state = overlayPageState.get(overlay.id);
        if (!state) {
            state = { page: overlay.pages.items[0].id, auto: false, timer: null };
            overlayPageState.set(overlay.id, state);
        }
        state.auto = on === undefined ? !state.auto : !!on;
        scheduleAutoAdvance(overlay);
        broadcastPage(overlay);
    }

    function syncOverlayPages(overlay, previous) {
        const state = overlayPageState.get(overlay.id) || { page: overlay.pages.items[0].id, auto: false, timer: null };
        overlayPageState.set(overlay.id, state);
        const items = overlay.pages.items;
        state.takeovers?.prune(entry => overlay.pages.enabled && items.some(item => item.id === entry.page && item.enabled && item.trigger === entry.kind));
        if (!items.some(item => item.id === state.page && item.enabled && (!item.trigger || state.takeovers?.active))) {
            let from = items.findIndex(item => item.id === state.page);
            if (from >= 0) from += 1;
            else {
                const oldAt = (previous?.pages?.items || []).findIndex(item => item.id === state.page);
                from = oldAt >= 0 ? Math.min(oldAt, items.length) : 0;
            }
            let pick = null;
            for (let i = 0; i < items.length && !pick; i++) {
                const candidate = items[(from + i) % items.length];
                if (candidate.enabled && !candidate.trigger) pick = candidate;
            }
            state.page = (pick || items[0]).id;
        }
        if (!previous || previous.pages?.mode !== overlay.pages.mode || previous.pages?.enabled !== overlay.pages.enabled) {
            state.auto = overlay.pages.enabled && overlay.pages.mode === 'auto';
        }
        if (!overlay.pages.enabled) state.auto = false;
        scheduleAutoAdvance(overlay);
    }

    function pollEmbedResultsSeconds(element, poll = {}) {
        if (element.type !== 'embed') return 0;
        const src = String(element.src || '').trim();
        if (!src) return 0;
        try {
            const parsed = new URL(src, 'http://localhost');
            const pathname = parsed.pathname.toLowerCase();
            if (pathname !== '/poll.html' && pathname !== '/overlays/poll.html') return 0;
            const rawResults = parsed.searchParams.get('results');
            if (rawResults !== null && rawResults !== '') {
                const n = Number(rawResults);
                return Number.isFinite(n) ? Math.max(0, Math.min(300, n)) : 15;
            }
            const pollDefault = Number(poll?.settings?.resultsSeconds);
            return Number.isFinite(pollDefault) ? Math.max(0, Math.min(300, pollDefault)) : 15;
        } catch {
            return 0;
        }
    }

    function pollResultsSeconds(overlay, page, poll = {}) {
        return overlay.elements.reduce((seconds, element) => {
            if (element.visible === false || (element.page !== page.id && element.page !== '*')) return seconds;
            if (element.type === 'poll') {
                return Math.max(seconds, normalizePollSettings(element.poll).resultsSeconds);
            }
            if (element.type === 'embed') {
                return Math.max(seconds, pollEmbedResultsSeconds(element, poll));
            }
            return seconds;
        }, 0);
    }

    function normalizeGoalReachedMeta(name, meta = {}) {
        const src = (meta && typeof meta === 'object') ? meta : {};
        const id = String(src.id || src.goalId || name || '').trim().slice(0, 80);
        const title = String(src.title || src.name || id || 'Goal Reached').trim().slice(0, 140);
        const unit = String(src.unit || 'count').trim().toLowerCase().slice(0, 24) || 'count';
        const targetNum = Number(src.target ?? src.amount ?? 0);
        const target = Number.isFinite(targetNum) ? targetNum : 0;
        const amountRaw = src.amount ?? src.current ?? src.progress ?? target;
        const amountNum = Number(amountRaw);
        const amount = Number.isFinite(amountNum) ? amountNum : target;
        const formatVal = (val) => unit === 'usd'
            ? `$${Number(val || 0).toLocaleString(undefined, { minimumFractionDigits: Number.isInteger(Number(val)) ? 0 : 2, maximumFractionDigits: 2 })}`
            : String(val ?? '');
        const target_text = String(src.target_text ?? '').trim() || formatVal(target);
        const amount_text = String(src.amount_text ?? src.current_text ?? '').trim() || formatVal(amount);
        return { id, title, target, amount, unit, target_text, amount_text };
    }

    function takeoverScheduler(overlay, state) {
        if (!state.takeovers) state.takeovers = createTakeoverScheduler(entry => {
            const live = customOverlays[overlay.id];
            if (!live) return;
            const before = state.page;
            const prevGoalReached = state.goalReached || null;
            if (entry) {
                state.page = entry.page;
                state.goalReached = entry.goalReached || null;
            } else {
                state.page = live.pages.items.find(p => p.id === state.returnPage && p.enabled && !p.trigger)?.id
                    || live.pages.items.find(p => p.enabled && !p.trigger)?.id || live.pages.items[0].id;
                state.returnPage = null;
                state.goalReached = null;
            }
            scheduleAutoAdvance(live);
            if (state.page !== before || state.goalReached !== prevGoalReached) broadcastPage(live);
        });
        return state.takeovers;
    }

    function releaseTakeovers(kind) {
        for (const state of overlayPageState.values()) state.takeovers?.remove(kind);
    }

    function takeoverPages(kind, name, ms, poll = {}) {
        const goalReached = kind === 'goal-reached' ? normalizeGoalReachedMeta(name, poll) : null;
        for (const overlay of Object.values(customOverlays)) {
            if (!overlay.pages?.enabled) continue;
            const target = overlay.pages.items.find(p => {
                if (p.enabled === false || p.trigger !== kind) return false;
                if (kind === 'featured') return true;
                if (kind === 'alert') {
                    const mode = p.triggerAlertMode || (Array.isArray(p.triggerRules) && p.triggerRules.length ? 'selected' : 'all');
                    if (mode === 'all') return true;
                    return Array.isArray(p.triggerRules) && p.triggerRules.length > 0 && (p.triggerRules.includes(name) || (name && p.triggerRules.some(r => r.toLowerCase() === String(name).toLowerCase())));
                }
                return !p.triggerName || p.triggerName === String(name || '').toLowerCase();
            });
            if (!target) {
                if (kind === 'poll-end') {
                    const state = overlayPageState.get(overlay.id);
                    const pendingPoll = state?.takeovers?.get('poll-active');
                    if (pendingPoll?.kind === 'poll-active') {
                        const curPage = overlay.pages.items.find(p => p.id === pendingPoll.page && p.enabled);
                        if (curPage) {
                            const resultsSeconds = curPage.triggerSeconds ? 0 : pollResultsSeconds(overlay, curPage, poll);
                            const endedAt = Date.parse(poll.endedAt);
                            const remaining = (Number.isFinite(endedAt) ? endedAt : Date.now()) + resultsSeconds * 1000 - Date.now();
                            if (resultsSeconds && remaining > 0) {
                                state.takeovers.offer({ ...pendingPoll, expiresAt: Date.now() + remaining });
                            } else {
                                state.takeovers.remove('poll-active');
                            }
                        }
                    }
                }
                continue;
            }
            let state = overlayPageState.get(overlay.id);
            if (!state) {
                state = { page: overlay.pages.items[0].id, auto: false, timer: null };
                overlayPageState.set(overlay.id, state);
            }
            const scheduler = takeoverScheduler(overlay, state);
            if (!scheduler.active) state.returnPage = state.page;
            clearTimeout(state.timer);
            state.timer = null;
            const defaultSeconds = kind === 'goal-reached' ? 12 : 10;
            const seconds = target.triggerSeconds || (ms ? ms / 1000 : defaultSeconds);
            // Twitch is polled every 10s: keep the active page mounted while waiting for its final result.
            const pollGraceMs = kind === 'poll-active' && !target.triggerSeconds && pollResultsSeconds(overlay, target) > 0 ? 30000 : 0;
            scheduler.offer({ kind, page: target.id, expiresAt: Date.now() + seconds * 1000 + pollGraceMs, ...(goalReached ? { goalReached } : {}) });
        }
    }

    function dropOverlayPages(id) {
        const state = overlayPageState.get(id);
        if (state) {
            clearTimeout(state.timer);
            state.takeovers?.clear();
        }
        overlayPageState.delete(id);
        overlayVariantState.delete(id);
    }

    function variantSnapshot(overlay) {
        const variants = overlay.variants || normalizeVariants({}, overlay.canvas);
        const items = variants.items || [{ id: 'default', name: 'Default' }];
        const state = overlayVariantState.get(overlay.id);
        const index = Math.max(0, items.findIndex(item => item.id === state?.variant));
        const active = items[index] || items[0];
        return {
            id: overlay.id,
            enabled: variants.enabled === true,
            variant: active.id,
            name: active.name,
            index,
            count: items.length,
            transitionMs: variants.transitionMs ?? 380,
            transitionEasing: variants.transitionEasing || 'smooth',
            variants: items.map(({ id, name, guide }) => ({ id, name, ...(guide ? { guide } : {}) }))
        };
    }

    function broadcastVariant(overlay, transition = null) {
        if (typeof broadcastToOverlays === 'function') {
            const snap = variantSnapshot(overlay);
            broadcastToOverlays('custom-overlay-variant', transition ? { ...snap, transition } : snap);
        }
    }

    function syncOverlayVariants(overlay) {
        if (!overlay) return;
        const items = overlay.variants?.items || [{ id: 'default', name: 'Default' }];
        const cur = overlayVariantState.get(overlay.id);
        if (!cur || !items.some(item => item.id === cur.variant)) {
            overlayVariantState.set(overlay.id, { variant: items[0].id });
        }
    }

    function setOverlayVariant(overlayOrId, target, { transitionMs, easing, startAt, serverNow } = {}) {
        const overlay = typeof overlayOrId === 'string'
            ? customOverlays[sanitizeOverlayId(overlayOrId)]
            : overlayOrId;
        if (!overlay) return null;
        if (!overlay.variants?.enabled) return null;
        const items = overlay.variants.items || [];
        if (!items.length) return null;
        let state = overlayVariantState.get(overlay.id);
        if (!state || !items.some(item => item.id === state.variant)) {
            state = { variant: items[0].id };
            overlayVariantState.set(overlay.id, state);
        }
        const curIdx = Math.max(0, items.findIndex(item => item.id === state.variant));
        const rawKey = String(target ?? '').trim();
        const key = rawKey.toLowerCase();
        let nextIdx = -1;
        if (key === 'toggle' || key === 'next') {
            nextIdx = (curIdx + 1) % items.length;
        } else if (key === 'prev' || key === 'previous') {
            nextIdx = (curIdx - 1 + items.length) % items.length;
        } else if (key === 'default' || key === 'first') {
            nextIdx = items.findIndex(item => item.id === key);
            if (nextIdx < 0) nextIdx = 0;
        } else if (key) {
            nextIdx = items.findIndex(item => item.id.toLowerCase() === key || item.name.toLowerCase() === key);
            if (nextIdx < 0 && /^\d+$/.test(key)) {
                const n = Number(key) - 1;
                if (n >= 0 && n < items.length) nextIdx = n;
            }
        }
        if (nextIdx < 0 || nextIdx >= items.length) return false;
        state.variant = items[nextIdx].id;
        const resolvedMs = transitionMs !== undefined && transitionMs !== null && Number.isFinite(Number(transitionMs))
            ? Math.max(0, Math.min(5000, Math.round(Number(transitionMs))))
            : (overlay.variants.transitionMs ?? 380);
        const resolvedEasing = isPageEasing(easing) ? easing : (overlay.variants.transitionEasing || 'smooth');
        const transition = {
            durationMs: resolvedMs,
            easing: resolvedEasing,
            ...(Number.isFinite(Number(startAt)) ? { startAt: Number(startAt) } : {}),
            ...(Number.isFinite(Number(serverNow)) ? { serverNow: Number(serverNow) } : {})
        };
        broadcastVariant(overlay, transition);
        return variantSnapshot(overlay);
    }

    function stop() {
        for (const id of overlayPageState.keys()) dropOverlayPages(id);
    }

    function start() {
        for (const overlay of Object.values(customOverlays)) syncOverlayPages(overlay);
    }

    // Asset tags & captions
    function loadAssetTags() {
        try {
            if (fs.existsSync(assetTagsPath)) {
                assetTags = JSON.parse(fs.readFileSync(assetTagsPath, 'utf8')) || {};
            } else {
                assetTags = {};
            }
        } catch (error) {
            warn('[Assets] Could not load asset tags:', error.message);
        }
    }

    function loadAssetCaptions() {
        try {
            if (fs.existsSync(assetCaptionsPath)) {
                assetCaptions = JSON.parse(fs.readFileSync(assetCaptionsPath, 'utf8')) || {};
            } else {
                assetCaptions = {};
            }
        } catch (error) {
            warn('[Assets] Could not load asset captions:', error.message);
        }
    }

    loadAssetTags();
    loadAssetCaptions();

    function saveAssetCaptions() {
        safeWriteFileSync(assetCaptionsPath, JSON.stringify(assetCaptions, null, 2));
    }

    function saveAssetTags() {
        safeWriteFileSync(assetTagsPath, JSON.stringify(assetTags, null, 2));
    }

    function setAssetTags(name, tags) {
        const list = normalizeAssetTagList(tags);
        if (list.length) assetTags[name] = list;
        else delete assetTags[name];
    }

    function assetMatchesTags(name, wanted, mode) {
        const have = new Set((assetTags[name] || []).map(tag => tag.toLowerCase()));
        const need = wanted.map(tag => tag.toLowerCase());
        if (!need.length) return false;
        return mode === 'all' ? need.every(tag => have.has(tag)) : need.some(tag => have.has(tag));
    }

    // Presets
    function loadOverlayPresets() {
        try {
            if (fs.existsSync(overlayPresetsPath)) {
                overlayPresets = normalizeOverlayPresets(JSON.parse(fs.readFileSync(overlayPresetsPath, 'utf8')), ALERT_TRIGGERS);
            } else {
                overlayPresets = [];
            }
        } catch (error) {
            warn('[Presets] Could not load overlay presets:', error.message);
        }
    }

    loadOverlayPresets();

    function saveOverlayPresets() {
        safeWriteFileSync(overlayPresetsPath, JSON.stringify(overlayPresets, null, 2));
    }

    function loadStylePresets() {
        try {
            if (fs.existsSync(stylePresetsPath)) {
                stylePresets = normalizeStylePresets(JSON.parse(fs.readFileSync(stylePresetsPath, 'utf8')));
            } else {
                stylePresets = [];
            }
        } catch (error) {
            warn('[Presets] Could not load style presets:', error.message);
        }
    }

    loadStylePresets();

    function saveStylePresets() {
        safeWriteFileSync(stylePresetsPath, JSON.stringify(stylePresets, null, 2));
    }

    // Initial load
    loadCustomOverlays();
    Object.values(customOverlays).forEach(overlay => {
        syncOverlayPages(overlay);
        syncOverlayVariants(overlay);
    });

    return {
        getCustomOverlays: () => customOverlays,
        setCustomOverlays: (val) => { customOverlays = val; },
        loadCustomOverlays,
        saveCustomOverlays,
        normalizeCustomOverlay: (input, idOverride) => normalizeCustomOverlay(input, idOverride, ALERT_TRIGGERS),
        normalizeOverlayElement: (el, idx) => normalizeOverlayElement(el, idx, ALERT_TRIGGERS),
        normalizePages,
        normalizeVariants,
        normalizeGradient,
        normalizeMediaFilter,
        normalizeRetro,
        readOverlayHistory,
        recordOverlayRevision,
        pageSnapshot,
        broadcastPage,
        movePage,
        setPageAuto,
        syncOverlayPages,
        variantSnapshot,
        broadcastVariant,
        syncOverlayVariants,
        setOverlayVariant,
        takeoverPages,
        releaseTakeovers,
        dropOverlayPages,
        assetReferencedIn,
        rewriteAssetReferences,
        getAssetTags: () => assetTags,
        loadAssetTags,
        setAssetTags,
        saveAssetTags,
        assetMatchesTags,
        getAssetCaptions: () => assetCaptions,
        loadAssetCaptions,
        saveAssetCaptions,
        getOverlayPresets: () => overlayPresets,
        setOverlayPresets: (val) => { overlayPresets = val; },
        loadOverlayPresets,
        saveOverlayPresets,
        normalizeOverlayPresets: (list) => normalizeOverlayPresets(list, ALERT_TRIGGERS),
        getStylePresets: () => stylePresets,
        setStylePresets: (val) => { stylePresets = val; },
        loadStylePresets,
        saveStylePresets,
        normalizeStylePresets,
        loadRandomizerPresets,
        saveRandomizerPresets,
        loadRandomizerButtonPresets,
        saveRandomizerButtonPresets,
        loadRandomizerQuotePresets,
        saveRandomizerQuotePresets,
        getRandomizerStatus,
        setRandomizerStatus,
        // Thumbnail helpers
        generateSvgThumbnail: (overlay, opts = {}) => generateSvgThumbnail(overlay, {
            customOverlayAssetsDir,
            activePage: overlayPageState.get(overlay?.id)?.page,
            ...opts
        }),
        getOverlayPageState: (id) => overlayPageState.get(id),
        start,
        stop,
        getOverlayThumbnailPath,
        saveOverlayThumbnail,
        deleteOverlayThumbnail,
        renameOverlayThumbnail,
        customOverlayThumbnailsDir,
        // Paths & directories
        customOverlaysPath,
        overlayPresetsPath,
        stylePresetsPath,
        assetTagsPath,
        assetCaptionsPath,
        customOverlayAssetsDir,
        customOverlayHistoryDir,
        customOverlayHistoryLimit,
        randomizerPresetsPath,
        randomizerButtonPresetsPath,
        randomizerQuotePresetsPath,
        TEXT_SOURCE_TYPES,
        TEXT_SOURCE_EXTS,
        TEXT_SOURCE_MAX_BYTES,
        CUSTOM_OVERLAY_ELEMENT_TYPES,
        BORDER_STYLES,
        TEXT_ANIM_TYPES,
        DEFAULT_RANDOMIZER_PRESETS,
        DEFAULT_RANDOMIZER_BUTTON_PRESETS,
        DEFAULT_RANDOMIZER_QUOTE_PRESETS,
        normalizeRandomizerPreset,
        randomizerAssetUsers,
        rewriteRandomizerReferences,
        getEffectiveWeights,
        pickWeightedWinner,
        updatePresetWeightsAfterSpin,
        resetPresetWeights,
        duplicateRandomizerPreset
    };
}

module.exports = {
    createOverlayService,
    generateSvgThumbnail,
    normalizeGradient,
    normalizeMediaFilter,
    normalizeRetro,
    normalizeAssetTagList,
    normalizeObsLink,
    normalizePageStates,
    normalizeOverlayElement,
    normalizePages,
    normalizeCustomOverlay,
    normalizeOverlayPresets,
    normalizeStylePresets,
    normalizeRandomizerPreset,
    getEffectiveWeights,
    pickWeightedWinner,
    updatePresetWeightsAfterSpin,
    resetPresetWeights,
    duplicateRandomizerPreset,
    assetReferencedIn,
    rewriteAssetReferences,
    assetKind,
    assetLabel,
    assetFontFamily,
    TEXT_SOURCE_TYPES,
    TEXT_SOURCE_EXTS,
    TEXT_SOURCE_MAX_BYTES,
    CUSTOM_OVERLAY_ELEMENT_TYPES,
    BORDER_STYLES,
    TEXT_ANIM_TYPES,
    DEFAULT_RANDOMIZER_PRESETS,
    DEFAULT_RANDOMIZER_BUTTON_PRESETS,
    DEFAULT_RANDOMIZER_QUOTE_PRESETS,
    PATTERN_PALETTES,
    PATTERN_SPIN_MODES,
    PATTERN_PAN_DIRECTIONS,
    PATTERN_COLOR_MODES,
    PATTERN_COLOR_ANIMS
};
