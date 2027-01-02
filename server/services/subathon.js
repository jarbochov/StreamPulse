'use strict';

const fs = require('fs');
const path = require('path');
const SubathonMath = require('../../public/js/subathon-math');
const { createSubathonPollController, DEFAULT_SUBATHON_POLL_PRESETS } = require('./subathon-poll');

const DEFAULT_SUBATHON_THEME = {
    preset: 'dark', // 'dark' | 'glass' | 'arcade' | 'light' | 'minimal' | 'transparent'
    layout: 'grid', // 'grid' | 'compact' | 'ticker' | 'sheet'
    columns: 0, // 0 = auto-fit, 2, 3, 4
    scale: 1.0,
    showHeader: true,
    titleText: 'Subathon Rules',
    headerSize: '1.15rem',
    valueSize: '1.35rem',
    valueWeight: '800',
    fontFamily: '',
    headerFontFamily: '',
    showTotalBadge: true,
    showBoostBanner: true,
    showDecayBadge: true,
    showCapsFooter: true,
    showCardIcons: true,
    showNotes: true,
    showSubs: true,
    showDonations: true,
    showBits: true,
    showFollows: true,
    showRaids: true,
    showChannelPoints: true,
    showSubtract: true,
    showPollOptions: true,
    cardBackground: 'rgba(18, 24, 38, 0.88)',
    cardBorder: 'rgba(255, 255, 255, 0.12)',
    cardRadius: 10,
    textColor: '#ffffff',
    textMuted: 'rgba(255, 255, 255, 0.7)',
    accentColor: '#3b82f6',
    boostBannerColor: '#f59e0b',
    subtractColor: '#f87171',
    textShadow: '0 1px 4px rgba(0, 0, 0, 0.45)'
};

const DEFAULT_SUBATHON_CONFIG = {
    enabled: true,
    mode: 'timer', // 'timer' | 'poll'
    targetTimerId: 'subathon', // mirrored to timers.primary.targetTimerId for backward compatibility
    pollTimerEvents: {
        subs: true,
        follows: true,
        raids: true,
        channelPoints: true
    },
    timers: {
        primary: SubathonMath.cloneJson(SubathonMath.DEFAULT_TIMER_PROFILE),
        secondary: SubathonMath.cloneJson(SubathonMath.DEFAULT_SECONDARY_TIMER_PROFILE)
    },
    poll: SubathonMath.cloneJson(SubathonMath.DEFAULT_SUBATHON_POLL),
    pollPresets: SubathonMath.cloneJson(DEFAULT_SUBATHON_POLL_PRESETS),
    theme: SubathonMath.cloneJson(DEFAULT_SUBATHON_THEME),
    // Legacy top-level aliases kept synchronized with timers.primary
    rules: SubathonMath.cloneJson(SubathonMath.DEFAULT_TIMER_PROFILE.rules),
    caps: SubathonMath.cloneJson(SubathonMath.DEFAULT_TIMER_PROFILE.caps),
    multiplier: {
        active: false,
        factor: 2.0,
        expiresAt: null
    }
};

const DEFAULT_SUBATHON_STATE = {
    sessionStartedAt: null,
    totalTimeAddedSeconds: 0,
    totalSubs: 0,
    totalBits: 0,
    totalDonations: 0,
    totalFollows: 0,
    totalRaids: 0,
    history: [],
    pollLedger: [],
    unassignedInbox: [],
    pollHistory: []
};

const formatDurationSeconds = SubathonMath.formatDurationSeconds;

function syncPrimaryAliases(cfg) {
    cfg.targetTimerId = cfg.timers.primary.targetTimerId || 'subathon';
    cfg.timers.primary.targetTimerId = cfg.targetTimerId;
    cfg.rules = SubathonMath.cloneJson(cfg.timers.primary.rules);
    cfg.caps = SubathonMath.cloneJson(cfg.timers.primary.caps);
    return cfg;
}

function normalizeSubathonConfig(raw = {}, base = DEFAULT_SUBATHON_CONFIG) {
    const cfg = SubathonMath.cloneJson(base);
    if (!raw || typeof raw !== 'object') return syncPrimaryAliases(cfg);

    if (raw.enabled !== undefined) cfg.enabled = Boolean(raw.enabled);
    if (['timer', 'poll'].includes(raw.mode)) cfg.mode = raw.mode;

    if (raw.pollTimerEvents && typeof raw.pollTimerEvents === 'object') {
        const pte = raw.pollTimerEvents;
        if (pte.subs !== undefined) cfg.pollTimerEvents.subs = pte.subs !== false;
        if (pte.follows !== undefined) cfg.pollTimerEvents.follows = pte.follows !== false;
        if (pte.raids !== undefined) cfg.pollTimerEvents.raids = pte.raids !== false;
        if (pte.channelPoints !== undefined) cfg.pollTimerEvents.channelPoints = pte.channelPoints !== false;
    }

    // Build primary timer input by merging legacy top-level fields + explicit timers.primary
    const primaryPatch = {
        ...(raw.timers?.primary || {}),
        ...(raw.targetTimerId !== undefined && !raw.timers?.primary?.targetTimerId ? { targetTimerId: raw.targetTimerId } : {}),
        ...(raw.rules && !raw.timers?.primary?.rules ? { rules: raw.rules } : {}),
        ...(raw.caps && !raw.timers?.primary?.caps ? { caps: raw.caps } : {}),
        ...(raw.diminishingReturns && !raw.timers?.primary?.diminishingReturns ? { diminishingReturns: raw.diminishingReturns } : {})
    };
    cfg.timers.primary = SubathonMath.normalizeTimerProfile(primaryPatch, cfg.timers.primary);
    if (!cfg.timers.primary.targetTimerId) cfg.timers.primary.targetTimerId = 'subathon';

    if (raw.timers?.secondary) {
        cfg.timers.secondary = SubathonMath.normalizeTimerProfile(raw.timers.secondary, cfg.timers.secondary);
    }

    if (raw.poll && typeof raw.poll === 'object') {
        cfg.poll = SubathonMath.normalizeSubathonPoll(raw.poll, cfg.poll);
    }
    if (Array.isArray(raw.pollPresets)) {
        cfg.pollPresets = raw.pollPresets.slice(0, 30).map((pr, i) => ({
            id: String(pr?.id || `preset-${i + 1}`).slice(0, 60),
            name: String(pr?.name || pr?.title || `Preset ${i + 1}`).slice(0, 80),
            ...SubathonMath.normalizeSubathonPoll(pr)
        }));
    }

    if (raw.multiplier && typeof raw.multiplier === 'object') {
        if (raw.multiplier.active !== undefined) cfg.multiplier.active = raw.multiplier.active === true;
        if (raw.multiplier.factor !== undefined) cfg.multiplier.factor = Math.max(1, Math.min(10, Number(raw.multiplier.factor) || 2.0));
        if (raw.multiplier.expiresAt !== undefined) cfg.multiplier.expiresAt = raw.multiplier.expiresAt ? String(raw.multiplier.expiresAt) : null;
    }

    if (raw.theme && typeof raw.theme === 'object') {
        const t = raw.theme;
        if (t.preset !== undefined) cfg.theme.preset = String(t.preset).toLowerCase();
        if (t.layout !== undefined) cfg.theme.layout = String(t.layout).toLowerCase();
        if (t.columns !== undefined) {
            const colStr = String(t.columns).trim();
            cfg.theme.columns = /^var:|\{\{\s*var\./i.test(colStr) ? colStr : Math.max(0, parseInt(t.columns, 10) || 0);
        }
        if (t.scale !== undefined) {
            const scaleStr = String(t.scale).trim();
            cfg.theme.scale = /^var:|\{\{\s*var\./i.test(scaleStr) ? scaleStr : Math.max(0.5, Math.min(3.0, parseFloat(t.scale) || 1.0));
        }
        if (t.showHeader !== undefined) cfg.theme.showHeader = t.showHeader !== false;
        if (t.titleText !== undefined) cfg.theme.titleText = String(t.titleText || '').slice(0, 100);
        if (t.headerSize !== undefined) cfg.theme.headerSize = String(t.headerSize || '').slice(0, 80);
        if (t.valueSize !== undefined) cfg.theme.valueSize = String(t.valueSize || '').slice(0, 80);
        if (t.valueWeight !== undefined) cfg.theme.valueWeight = String(t.valueWeight || '').slice(0, 80);
        if (t.fontFamily !== undefined) cfg.theme.fontFamily = String(t.fontFamily || '').slice(0, 100);
        if (t.headerFontFamily !== undefined) cfg.theme.headerFontFamily = String(t.headerFontFamily || '').slice(0, 100);
        if (t.showTotalBadge !== undefined) cfg.theme.showTotalBadge = t.showTotalBadge !== false;
        if (t.showBoostBanner !== undefined) cfg.theme.showBoostBanner = t.showBoostBanner !== false;
        if (t.showDecayBadge !== undefined) cfg.theme.showDecayBadge = t.showDecayBadge !== false;
        if (t.showCapsFooter !== undefined) cfg.theme.showCapsFooter = t.showCapsFooter !== false;
        if (t.showCardIcons !== undefined) cfg.theme.showCardIcons = t.showCardIcons !== false;
        if (t.showNotes !== undefined) cfg.theme.showNotes = t.showNotes !== false;
        if (t.showSubs !== undefined) cfg.theme.showSubs = t.showSubs !== false;
        if (t.showDonations !== undefined) cfg.theme.showDonations = t.showDonations !== false;
        if (t.showBits !== undefined) cfg.theme.showBits = t.showBits !== false;
        if (t.showFollows !== undefined) cfg.theme.showFollows = t.showFollows !== false;
        if (t.showRaids !== undefined) cfg.theme.showRaids = t.showRaids !== false;
        if (t.showChannelPoints !== undefined) cfg.theme.showChannelPoints = t.showChannelPoints !== false;
        if (t.showSubtract !== undefined) cfg.theme.showSubtract = t.showSubtract !== false;
        if (t.showPollOptions !== undefined) cfg.theme.showPollOptions = t.showPollOptions !== false;
        if (t.cardBackground !== undefined) cfg.theme.cardBackground = String(t.cardBackground || '').slice(0, 100);
        if (t.cardBorder !== undefined) cfg.theme.cardBorder = String(t.cardBorder || '').slice(0, 100);
        if (t.cardRadius !== undefined) {
            const radStr = String(t.cardRadius).trim();
            cfg.theme.cardRadius = /^var:|\{\{\s*var\./i.test(radStr) ? radStr : Math.max(0, Math.min(50, parseInt(t.cardRadius, 10) || 0));
        }
        if (t.textColor !== undefined) cfg.theme.textColor = String(t.textColor || '').slice(0, 100);
        if (t.textMuted !== undefined) cfg.theme.textMuted = String(t.textMuted || '').slice(0, 100);
        if (t.accentColor !== undefined) cfg.theme.accentColor = String(t.accentColor || '').slice(0, 100);
        if (t.boostBannerColor !== undefined) cfg.theme.boostBannerColor = String(t.boostBannerColor || '').slice(0, 100);
        if (t.subtractColor !== undefined) cfg.theme.subtractColor = String(t.subtractColor || '').slice(0, 100);
        if (t.textShadow !== undefined) cfg.theme.textShadow = String(t.textShadow || '').slice(0, 120);
    }

    return syncPrimaryAliases(cfg);
}

function createSubathonService({
    dataDir,
    getConfig = () => ({}),
    timerService,
    broadcastToOverlays = () => {},
    onSubathonEvent = () => {},
    safeWriteFileSync = (filePath, content) => fs.writeFileSync(filePath, content, 'utf8')
}) {
    const SUBATHON_PATH = path.join(dataDir, 'subathon.json');

    let subathonStore = {
        config: SubathonMath.cloneJson(DEFAULT_SUBATHON_CONFIG),
        state: SubathonMath.cloneJson(DEFAULT_SUBATHON_STATE)
    };
    let multiplierExpiryTimer = null;

    function isModuleEnabled() {
        const cfg = getConfig();
        return cfg.subathon_enabled === true;
    }

    function isSubathonActive() {
        return isModuleEnabled() && subathonStore.config.enabled === true;
    }

    function saveSubathon() {
        try {
            safeWriteFileSync(SUBATHON_PATH, JSON.stringify(subathonStore, null, 2));
        } catch (err) {
            console.error(`[Subathon] Failed to save subathon store: ${err.message}`);
        }
    }

    function emitUpdate() {
        if (!isModuleEnabled()) return;
        const payload = {
            config: getConfigSnapshot(),
            state: getStateSnapshot(),
            rulesSummary: getRuleSummary(),
            dynamicRules: getDynamicRules()
        };
        broadcastToOverlays('subathon-update', payload);
        broadcastToOverlays('subathon-poll-update', pollController.getWidgetSnapshot());
    }

    const pollController = createSubathonPollController({
        getStore: () => subathonStore,
        saveStore: saveSubathon,
        onPollChanged: emitUpdate
    });

    function loadSubathon() {
        try {
            if (fs.existsSync(SUBATHON_PATH)) {
                const parsed = JSON.parse(fs.readFileSync(SUBATHON_PATH, 'utf8'));
                subathonStore.config = normalizeSubathonConfig(parsed.config || parsed);
                if (parsed.state && typeof parsed.state === 'object') {
                    subathonStore.state = {
                        ...SubathonMath.cloneJson(DEFAULT_SUBATHON_STATE),
                        ...parsed.state,
                        history: Array.isArray(parsed.state.history) ? parsed.state.history.slice(0, 150) : [],
                        pollLedger: Array.isArray(parsed.state.pollLedger) ? parsed.state.pollLedger.slice(0, 250) : [],
                        unassignedInbox: Array.isArray(parsed.state.unassignedInbox) ? parsed.state.unassignedInbox.slice(0, 100) : [],
                        pollHistory: Array.isArray(parsed.state.pollHistory) ? parsed.state.pollHistory.slice(0, 50) : []
                    };
                }
            } else {
                saveSubathon();
            }
        } catch (err) {
            console.warn(`[Subathon] Could not load ${SUBATHON_PATH}: ${err.message}`);
        }
    }

    loadSubathon();
    scheduleMultiplierExpiry();
    pollController.scheduleAutoCloseIfNeeded();

    function expireMultiplierIfNeeded() {
        const mult = subathonStore.config.multiplier;
        if (!mult.active || !mult.expiresAt) return false;
        const expiresAt = Date.parse(mult.expiresAt);
        if (!Number.isFinite(expiresAt) || expiresAt > Date.now()) return false;

        mult.active = false;
        mult.expiresAt = null;
        if (multiplierExpiryTimer) clearTimeout(multiplierExpiryTimer);
        multiplierExpiryTimer = null;
        saveSubathon();
        emitUpdate();
        return true;
    }

    function scheduleMultiplierExpiry() {
        if (multiplierExpiryTimer) clearTimeout(multiplierExpiryTimer);
        multiplierExpiryTimer = null;

        const mult = subathonStore.config.multiplier;
        if (!mult.active || !mult.expiresAt) return;
        const expiresAt = Date.parse(mult.expiresAt);
        if (!Number.isFinite(expiresAt)) return;

        const delay = expiresAt - Date.now();
        if (delay <= 0) {
            expireMultiplierIfNeeded();
            return;
        }

        multiplierExpiryTimer = setTimeout(() => {
            if (!expireMultiplierIfNeeded()) scheduleMultiplierExpiry();
        }, Math.min(delay, 2147483647));
        multiplierExpiryTimer.unref?.();
    }

    function getActiveMultiplier() {
        const mult = subathonStore.config.multiplier;
        if (!mult.active) return 1.0;
        if (mult.expiresAt) {
            const exp = Date.parse(mult.expiresAt);
            if (Number.isFinite(exp) && exp <= Date.now()) {
                expireMultiplierIfNeeded();
                return 1.0;
            }
        }
        return Number(mult.factor) || 1.0;
    }

    function getTimerRemainingSeconds(targetTimerId) {
        if (!timerService || !targetTimerId) return null;
        try {
            const timer = timerService.getTimerOrThrow(targetTimerId);
            const ms = timer.state === 'running'
                ? Math.max(0, (timer.startingRemainingMs || 0) - Math.max(0, Date.now() - (timer.startedAt || Date.now())))
                : Math.max(0, timer.remainingMs || 0);
            return ms / 1000;
        } catch {
            return null;
        }
    }

    function getConfigSnapshot() {
        const multiplierFactor = getActiveMultiplier();
        return {
            ...SubathonMath.cloneJson(subathonStore.config),
            activeMultiplier: multiplierFactor,
            isModuleEnabled: isModuleEnabled(),
            isActive: isSubathonActive()
        };
    }

    function getStateSnapshot() {
        return SubathonMath.cloneJson(subathonStore.state);
    }

    function getDynamicRules({ mode = 'auto', timerSlot = 'primary' } = {}) {
        const cfg = getConfigSnapshot();
        const targetId = timerSlot === 'secondary'
            ? cfg.timers.secondary.targetTimerId
            : (timerSlot === 'primary' ? cfg.timers.primary.targetTimerId : timerSlot);
        return SubathonMath.buildDynamicRulesModel(cfg, subathonStore.state, {
            mode,
            timerSlot,
            currentRemainingSeconds: getTimerRemainingSeconds(targetId)
        });
    }

    function getRuleSummary() {
        const cfg = getConfigSnapshot();
        const factor = cfg.activeMultiplier;
        const primary = cfg.timers.primary;
        const r = primary.rules;
        const decay = SubathonMath.resolveDecayStage(primary, {
            sessionStartedAt: subathonStore.state.sessionStartedAt,
            totalTimeAddedSeconds: subathonStore.state.totalTimeAddedSeconds,
            totalDonations: subathonStore.state.totalDonations,
            currentRemainingSeconds: getTimerRemainingSeconds(primary.targetTimerId)
        });
        const multStr = factor > 1 ? ` (${factor}x Boost)` : '';
        const drFactor = (src) => {
            if (!decay.enabled) return 1;
            const dr = primary.diminishingReturns;
            if (src === 'subs' && dr.applyToSubs !== false) return decay.multiplier;
            if (src === 'donations' && dr.applyToDonations !== false) return decay.multiplier;
            if (src === 'bits' && dr.applyToBits !== false) return decay.multiplier;
            return 1;
        };

        const t1 = Math.round(r.subs.tier1Seconds * factor * drFactor('subs'));
        const t2 = Math.round(r.subs.tier2Seconds * factor * drFactor('subs'));
        const t3 = Math.round(r.subs.tier3Seconds * factor * drFactor('subs'));
        const perDollar = Math.round(r.donations.secondsPerDollar * factor * drFactor('donations'));
        const per100Bits = Math.round(r.bits.secondsPer100Bits * factor * drFactor('bits'));
        const followSec = Math.round(r.follows.seconds * factor);

        const summaryParts = [];
        if (cfg.mode === 'poll' && cfg.poll?.status === 'open') {
            const unit = Number(cfg.poll.donations?.unitAmount) || 5;
            summaryParts.push(`Poll: ${cfg.poll.title} ($${unit.toFixed(2)} + code = 1 vote)`);
        }
        if (r.subs.enabled && t1 > 0) summaryParts.push(`1 Sub = ${formatDurationSeconds(t1)}`);
        if (cfg.mode !== 'poll' && r.donations.enabled) {
            if (r.donations.pricingMode === 'tiered') summaryParts.push('Donations = Tiered');
            else if (r.donations.pricingMode === 'step') summaryParts.push(`$${r.donations.stepUnitDollars} = ${formatDurationSeconds(Math.round(r.donations.stepSeconds * factor * drFactor('donations')))}`);
            else if (perDollar > 0) summaryParts.push(`$1 = ${formatDurationSeconds(perDollar)}`);
        }
        if (cfg.mode !== 'poll' && r.bits.enabled && per100Bits > 0) summaryParts.push(`100 Bits = ${formatDurationSeconds(per100Bits)}`);
        if (r.follows.enabled && followSec > 0) summaryParts.push(`Follow = ${formatDurationSeconds(followSec)}`);

        const prefixParts = [];
        if (cfg.mode === 'poll') prefixParts.push('[Poll Mode]');
        if (decay.enabled && decay.multiplier !== 1) prefixParts.push(`[${Math.round(decay.multiplier * 100)}% Decay]`);
        if (factor > 1) prefixParts.push(`[${factor}x Boost]`);

        return {
            mode: cfg.mode,
            multiplier: factor > 1 ? `${factor}x` : '',
            boostActive: factor > 1,
            happyHourActive: factor > 1,
            decayActive: decay.enabled,
            decayStage: decay,
            subTier1Formatted: formatDurationSeconds(t1) + multStr,
            subTier2Formatted: formatDurationSeconds(t2) + multStr,
            subTier3Formatted: formatDurationSeconds(t3) + multStr,
            tipRateFormatted: `${formatDurationSeconds(perDollar)} / $1.00` + multStr,
            bitsRateFormatted: `${formatDurationSeconds(per100Bits)} / 100 bits` + multStr,
            followFormatted: formatDurationSeconds(followSec) + multStr,
            formattedTotal: formatDurationSeconds(subathonStore.state.totalTimeAddedSeconds),
            summary: (prefixParts.length ? `${prefixParts.join(' ')} ` : '') + (summaryParts.join(' · ') || 'No active rates'),
            summaryParts
        };
    }

    function deepMergeTimerProfile(existing, patch) {
        if (!patch || typeof patch !== 'object') return existing;
        const mergedRules = { ...(existing.rules || {}) };
        for (const [k, v] of Object.entries(patch.rules || {})) {
            if (v && typeof v === 'object' && !Array.isArray(v)) {
                mergedRules[k] = {
                    ...(mergedRules[k] || {}),
                    ...v,
                    ...(v.subtract ? { subtract: { ...(mergedRules[k]?.subtract || {}), ...v.subtract } } : {})
                };
            } else {
                mergedRules[k] = v;
            }
        }
        return {
            ...existing,
            ...patch,
            eventFilter: { ...(existing.eventFilter || {}), ...(patch.eventFilter || {}) },
            rules: mergedRules,
            diminishingReturns: { ...(existing.diminishingReturns || {}), ...(patch.diminishingReturns || {}) },
            caps: { ...(existing.caps || {}), ...(patch.caps || {}) }
        };
    }

    function updateConfig(newConfig = {}) {
        const cur = subathonStore.config;
        const primaryPatch = newConfig.timers?.primary || {
            ...(newConfig.targetTimerId !== undefined ? { targetTimerId: newConfig.targetTimerId } : {}),
            ...(newConfig.rules ? { rules: newConfig.rules } : {}),
            ...(newConfig.caps ? { caps: newConfig.caps } : {}),
            ...(newConfig.diminishingReturns ? { diminishingReturns: newConfig.diminishingReturns } : {})
        };
        const mergedTimers = {
            primary: deepMergeTimerProfile(cur.timers.primary, primaryPatch),
            secondary: newConfig.timers?.secondary
                ? deepMergeTimerProfile(cur.timers.secondary, newConfig.timers.secondary)
                : cur.timers.secondary
        };

        subathonStore.config = normalizeSubathonConfig({
            ...cur,
            ...newConfig,
            pollTimerEvents: { ...(cur.pollTimerEvents || {}), ...(newConfig.pollTimerEvents || {}) },
            timers: mergedTimers,
            theme: { ...cur.theme, ...(newConfig.theme || {}) },
            multiplier: { ...cur.multiplier, ...(newConfig.multiplier || {}) }
        }, cur);

        if (subathonStore.config.enabled && !subathonStore.state.sessionStartedAt) {
            subathonStore.state.sessionStartedAt = new Date().toISOString();
        }

        saveSubathon();
        scheduleMultiplierExpiry();
        pollController.scheduleAutoCloseIfNeeded();
        emitUpdate();
        return getConfigSnapshot();
    }

    function setMode(mode) {
        const current = subathonStore.config.mode;
        let next = String(mode || '').toLowerCase().trim();
        if (next === 'toggle' || !next) next = current === 'poll' ? 'timer' : 'poll';
        if (!['timer', 'poll'].includes(next)) throw new Error(`Invalid subathon mode: ${mode}`);
        return updateConfig({ mode: next });
    }

    function setDecayStage(timerSlot = 'primary', stageIndex = null) {
        const slot = timerSlot === 'secondary' ? 'secondary' : 'primary';
        const val = (stageIndex === null || stageIndex === '' || stageIndex === 'auto')
            ? null
            : Math.max(0, parseInt(stageIndex, 10) || 0);
        subathonStore.config.timers[slot].diminishingReturns.manualStageIndex = val;
        syncPrimaryAliases(subathonStore.config);
        saveSubathon();
        emitUpdate();
        return getDynamicRules({ timerSlot: slot }).decay;
    }

    function setMultiplier(factor = 2.0, durationMinutes = 60) {
        const f = Math.max(1, Math.min(10, Number(factor) || 2.0));
        const active = f > 1;
        const expiresAt = active && durationMinutes > 0
            ? new Date(Date.now() + durationMinutes * 60000).toISOString()
            : null;

        subathonStore.config.multiplier = { active, factor: f, expiresAt };
        saveSubathon();
        scheduleMultiplierExpiry();
        emitUpdate();
        return subathonStore.config.multiplier;
    }

    function clearMultiplier() {
        subathonStore.config.multiplier = { active: false, factor: 1.0, expiresAt: null };
        if (multiplierExpiryTimer) clearTimeout(multiplierExpiryTimer);
        multiplierExpiryTimer = null;
        saveSubathon();
        emitUpdate();
        return subathonStore.config.multiplier;
    }

    function applyEventToTimerSlot(slot, ev) {
        const profile = subathonStore.config.timers[slot];
        if (!profile || !profile.enabled || !profile.targetTimerId) {
            return { applied: false, slot, reason: 'timer_profile_disabled' };
        }
        if (!timerService) return { applied: false, slot, reason: 'no_timer_service' };

        let timer;
        try {
            timer = timerService.getTimerOrThrow(profile.targetTimerId);
        } catch {
            return { applied: false, slot, reason: 'timer_not_found', targetTimerId: profile.targetTimerId };
        }

        const currentRemainingMs = timer.state === 'running'
            ? Math.max(0, (timer.startingRemainingMs || 0) - Math.max(0, Date.now() - (timer.startedAt || Date.now())))
            : Math.max(0, timer.remainingMs || 0);

        const oneHourAgo = Date.now() - 3600000;
        const recentFollowsInHour = subathonStore.state.history.filter(h =>
            h.type === 'follow' && h.timerSlot === slot && Date.parse(h.timestamp) > oneHourAgo
        ).length;

        const evalRes = SubathonMath.evaluateTimerEvent(profile, ev, {
            sessionStartedAt: subathonStore.state.sessionStartedAt,
            totalTimeAddedSeconds: subathonStore.state.totalTimeAddedSeconds,
            totalDonations: subathonStore.state.totalDonations,
            currentRemainingSeconds: currentRemainingMs / 1000,
            boostMultiplier: getActiveMultiplier(),
            recentFollowsInHour
        });

        if (!evalRes.matched) {
            return { applied: false, slot, reason: evalRes.reason, evaluation: evalRes };
        }

        const timerAction = evalRes.deltaSeconds >= 0 ? 'add_time' : 'subtract_time';
        const updatedTimer = timerService.applyTimerControl(timer, timerAction, { seconds: Math.abs(evalRes.deltaSeconds) });

        if (!subathonStore.state.sessionStartedAt) {
            subathonStore.state.sessionStartedAt = new Date().toISOString();
        }
        subathonStore.state.totalTimeAddedSeconds += evalRes.deltaSeconds;

        const record = {
            id: 'sb-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
            timestamp: new Date().toISOString(),
            timerSlot: slot,
            targetTimerId: profile.targetTimerId,
            type: evalRes.type,
            user: evalRes.user,
            label: evalRes.label,
            rawSeconds: evalRes.rawSeconds,
            deltaSeconds: evalRes.deltaSeconds,
            multiplier: evalRes.boostFactor,
            decayFactor: evalRes.decayFactor,
            breakdown: evalRes.breakdown,
            capped: evalRes.capped,
            capReason: evalRes.capReason,
            undoable: true
        };
        subathonStore.state.history.unshift(record);
        if (subathonStore.state.history.length > 150) subathonStore.state.history.pop();

        return { applied: true, slot, record, timer: updatedTimer, evaluation: evalRes };
    }

    function incrementEventStats(ev) {
        const type = ev.type;
        if (type === 'sub' || type === 'resub') subathonStore.state.totalSubs += 1;
        else if (type === 'gift') subathonStore.state.totalSubs += Math.max(1, parseInt(ev.count || ev.amount, 10) || 1);
        else if (type === 'bits') subathonStore.state.totalBits += Math.max(0, parseInt(ev.amount || ev.bits, 10) || 0);
        else if (type === 'donation') subathonStore.state.totalDonations = Number((subathonStore.state.totalDonations + Math.max(0, parseFloat(ev.amount) || 0)).toFixed(2));
        else if (type === 'follow') subathonStore.state.totalFollows += 1;
        else if (type === 'raid') subathonStore.state.totalRaids += 1;
    }

    function isAllowedInPollMode(type) {
        const pte = subathonStore.config.pollTimerEvents || {};
        if (type === 'sub' || type === 'resub' || type === 'gift') return pte.subs !== false;
        if (type === 'follow') return pte.follows !== false;
        if (type === 'raid') return pte.raids !== false;
        if (type === 'channel_points' || type === 'redeem') return pte.channelPoints !== false;
        return false;
    }

    function processEvent(event = {}) {
        if (!isSubathonActive()) return { applied: false, reason: 'disabled' };
        const ev = SubathonMath.normalizeEvent(event);
        const mode = subathonStore.config.mode || 'timer';

        // In Poll Mode, donations and bits route to the Subathon Poll!
        if (mode === 'poll' && (ev.type === 'donation' || ev.type === 'bits')) {
            const pollRes = pollController.processPollEvent(ev);
            if (pollRes.applied) {
                incrementEventStats(ev);
                saveSubathon();
                broadcastToOverlays('subathon-event', { ...pollRes, mode: 'poll' });
                emitUpdate();
                return pollRes;
            }
            if (!pollRes.fallbackToTimer) {
                return pollRes;
            }
            // If unmatchedPolicy === 'timer', fall through cleanly to timer evaluation
        }

        // In Poll Mode, non-money events (subs, follows, raids, channel points) run simultaneously against Timer rules
        if (mode === 'poll' && ev.type !== 'donation' && ev.type !== 'bits' && !isAllowedInPollMode(ev.type)) {
            return { applied: false, reason: 'disabled_during_poll_mode', type: ev.type };
        }

        const primaryRes = applyEventToTimerSlot('primary', ev);
        const secCfg = subathonStore.config.timers.secondary;
        const canRunSecondary = secCfg?.enabled && secCfg.targetTimerId && secCfg.targetTimerId !== subathonStore.config.timers.primary.targetTimerId;
        const secondaryRes = canRunSecondary ? applyEventToTimerSlot('secondary', ev) : null;

        const appliedResults = [primaryRes, secondaryRes].filter(r => r && r.applied);
        if (!appliedResults.length) {
            return primaryRes || { applied: false, reason: 'not_applied' };
        }

        incrementEventStats(ev);
        saveSubathon();

        const lead = appliedResults[0];
        const payload = {
            applied: true,
            target: 'timer',
            record: lead.record,
            records: appliedResults.map(r => r.record),
            timer: lead.timer,
            totalTimeAddedSeconds: subathonStore.state.totalTimeAddedSeconds,
            rulesSummary: getRuleSummary()
        };

        broadcastToOverlays('subathon-event', payload);
        emitUpdate();

        if (typeof onSubathonEvent === 'function') {
            onSubathonEvent({
                ...lead.record,
                totalTimeAddedSeconds: subathonStore.state.totalTimeAddedSeconds,
                formattedDelta: formatDurationSeconds(lead.record.deltaSeconds, { signed: true }),
                formattedTotal: formatDurationSeconds(subathonStore.state.totalTimeAddedSeconds),
                capped: lead.record.capped
            });
        }

        return payload;
    }

    /**
     * Dry-run math simulator — evaluates an event without mutating timers, polls, or stats.
     */
    function simulateEvent(event = {}, { mode = null, timerSlot = 'primary' } = {}) {
        const ev = SubathonMath.normalizeEvent(event);
        const effMode = mode || subathonStore.config.mode || 'timer';
        const result = {
            mode: effMode,
            event: ev,
            pollResult: null,
            timerResults: {}
        };

        if (effMode === 'poll' && (ev.type === 'donation' || ev.type === 'bits')) {
            result.pollResult = SubathonMath.evaluatePollEvent(subathonStore.config.poll, ev);
            return result;
        }

        const slots = timerSlot === 'all' ? ['primary', 'secondary'] : [timerSlot === 'secondary' ? 'secondary' : 'primary'];
        for (const slot of slots) {
            const profile = subathonStore.config.timers[slot];
            if (!profile) continue;
            result.timerResults[slot] = SubathonMath.evaluateTimerEvent(profile, ev, {
                sessionStartedAt: subathonStore.state.sessionStartedAt,
                totalTimeAddedSeconds: subathonStore.state.totalTimeAddedSeconds,
                totalDonations: subathonStore.state.totalDonations,
                currentRemainingSeconds: getTimerRemainingSeconds(profile.targetTimerId),
                boostMultiplier: getActiveMultiplier()
            });
        }
        return result;
    }

    function routeUnassignedToTimer(inboxId, timerSlot = 'primary') {
        const idx = (subathonStore.state.unassignedInbox || []).findIndex(i => i.id === inboxId);
        if (idx < 0) throw new Error('Unassigned entry not found');
        const item = subathonStore.state.unassignedInbox[idx];
        const ev = SubathonMath.normalizeEvent({
            type: item.type,
            user: item.user,
            amount: item.type === 'donation' ? item.amount : item.bits,
            message: item.message
        });
        const res = applyEventToTimerSlot(timerSlot === 'secondary' ? 'secondary' : 'primary', ev);
        if (!res.applied) {
            throw new Error(`Could not apply to timer (${res.reason})`);
        }
        incrementEventStats(ev);
        subathonStore.state.unassignedInbox.splice(idx, 1);
        saveSubathon();
        broadcastToOverlays('subathon-event', { applied: true, target: 'timer', record: res.record, timer: res.timer });
        emitUpdate();
        return res;
    }

    function undoLast() {
        const lastEntry = subathonStore.state.history.find(h => h.undoable);
        if (!lastEntry) throw new Error('No undoable subathon event found in history');
        if (!timerService) throw new Error('Timer service unavailable');

        const targetId = lastEntry.targetTimerId || subathonStore.config.targetTimerId;
        const timer = timerService.getTimerOrThrow(targetId);

        const invertAction = lastEntry.deltaSeconds >= 0 ? 'subtract_time' : 'add_time';
        timerService.applyTimerControl(timer, invertAction, { seconds: Math.abs(lastEntry.deltaSeconds) });

        subathonStore.state.totalTimeAddedSeconds -= lastEntry.deltaSeconds;
        lastEntry.undoable = false;
        lastEntry.undone = true;

        saveSubathon();
        emitUpdate();
        return { ok: true, undone: lastEntry };
    }

    function resetStats() {
        subathonStore.state = {
            ...SubathonMath.cloneJson(DEFAULT_SUBATHON_STATE),
            sessionStartedAt: new Date().toISOString(),
            pollHistory: subathonStore.state.pollHistory || []
        };
        saveSubathon();
        emitUpdate();
        return getStateSnapshot();
    }

    return {
        isModuleEnabled,
        isSubathonActive,
        getConfigSnapshot,
        getStateSnapshot,
        getRuleSummary,
        getDynamicRules,
        updateConfig,
        setMode,
        setDecayStage,
        setMultiplier,
        clearMultiplier,
        processEvent,
        simulateEvent,
        routeUnassignedToTimer,
        undoLast,
        resetStats,
        // Subathon Poll API
        getPollSnapshot: pollController.getPollSnapshot,
        getPollWidgetSnapshot: pollController.getWidgetSnapshot,
        updatePoll: pollController.updatePoll,
        openPoll: pollController.openPoll,
        closePoll: pollController.closePoll,
        resetPoll: pollController.resetPoll,
        castPollVote: pollController.recordVoteToOption,
        undoPollVote: pollController.undoVote,
        assignUnassigned: pollController.assignUnassigned,
        dismissUnassigned: pollController.dismissUnassigned,
        savePollPreset: pollController.savePreset,
        deletePollPreset: pollController.deletePreset,
        exportPollHistoryCsv: pollController.exportHistoryCsv
    };
}

module.exports = {
    DEFAULT_SUBATHON_THEME,
    DEFAULT_SUBATHON_CONFIG,
    DEFAULT_SUBATHON_STATE,
    formatDurationSeconds,
    normalizeSubathonConfig,
    createSubathonService
};
