/* global module */
'use strict';

/**
 * StreamPulse Subathon Math & Dynamic Rules Engine (Shared UMD Module)
 *
 * Used identically by:
 *   - Backend Subathon & Subathon Poll services (Node.js)
 *   - Subathon Studio live math simulator & effective-rates table (Browser)
 *   - Dynamic Subathon Rules overlay (/overlays/subathon-rules.html)
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.SubathonMath = factory();
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {

    function cloneJson(val) {
        return JSON.parse(JSON.stringify(val));
    }

    function toCents(amount) {
        const n = Number(amount);
        if (!Number.isFinite(n) || n <= 0) return 0;
        return Math.round(n * 100);
    }

    function formatCentsCode(code) {
        const c = Math.max(0, Math.min(99, Math.round(Number(code) || 0)));
        return `.${String(c).padStart(2, '0')}`;
    }

    function formatDollarExample(unitDollars, centCode, multiplier = 1) {
        const baseCents = Math.round((Number(unitDollars) || 0) * 100) * Math.max(1, multiplier);
        const code = Math.max(0, Math.min(99, Math.round(Number(centCode) || 0)));
        return `$${((baseCents + code) / 100).toFixed(2)}`;
    }

    function formatDurationSeconds(sec, { signed = false } = {}) {
        const raw = Math.round(Number(sec) || 0);
        const sign = raw < 0 ? '-' : (signed && raw > 0 ? '+' : '');
        const s = Math.abs(raw);
        const h = Math.floor(s / 3600);
        const m = Math.floor((s % 3600) / 60);
        const remS = s % 60;
        let body;
        if (h > 0) body = remS > 0 ? `${h}h ${m}m ${remS}s` : (m > 0 ? `${h}h ${m}m` : `${h}h`);
        else if (m > 0) body = remS > 0 ? `${m}m ${remS}s` : `${m}m`;
        else body = `${remS}s`;
        return `${sign}${body}`;
    }

    const DEFAULT_DONATION_TIERS = [
        { minAmount: 1, maxAmount: 9.99, secondsPerDollar: 60, label: 'Standard' },
        { minAmount: 10, maxAmount: 49.99, secondsPerDollar: 90, label: 'Supporter' },
        { minAmount: 50, maxAmount: null, secondsPerDollar: 120, label: 'High Roller' }
    ];

    const DEFAULT_BIT_TIERS = [
        { minBits: 100, maxBits: 999, secondsPer100Bits: 30, label: 'Standard' },
        { minBits: 1000, maxBits: 4999, secondsPer100Bits: 45, label: 'Cheer Tier 2' },
        { minBits: 5000, maxBits: null, secondsPer100Bits: 60, label: 'Mega Cheer' }
    ];

    const DEFAULT_DECAY_STAGES = [
        { threshold: 0, multiplier: 1.0, label: 'Stage 1 (Full Rate)' },
        { threshold: 4, multiplier: 0.75, label: 'Stage 2 (75%)' },
        { threshold: 8, multiplier: 0.5, label: 'Stage 3 (50%)' },
        { threshold: 12, multiplier: 0.25, label: 'Final Stage (25%)' }
    ];

    const DEFAULT_TIMER_PROFILE = {
        enabled: true,
        label: 'Main Subathon Timer',
        targetTimerId: 'subathon',
        eventFilter: {
            mode: 'all', // 'all' | 'cent_code' | 'selected'
            centCode: null,
            bitSuffix: null,
            allowedTypes: ['sub', 'resub', 'gift', 'bits', 'donation', 'follow', 'raid', 'channel_points']
        },
        rules: {
            subs: {
                enabled: true,
                tier1Seconds: 120,
                tier2Seconds: 240,
                tier3Seconds: 600,
                primeMode: 'tier1',
                primeSeconds: 120,
                giftSecondsPerSub: 120,
                resubBonusPerMonth: 0
            },
            bits: {
                enabled: true,
                pricingMode: 'linear', // 'linear' | 'step' | 'tiered'
                minBits: 100,
                secondsPer100Bits: 30,
                stepUnitBits: 500,
                stepSeconds: 150,
                stepPolicy: 'floor', // 'strict_multiple' | 'floor' | 'proportional'
                tierMode: 'bracket', // 'bracket' | 'progressive'
                tiers: cloneJson(DEFAULT_BIT_TIERS),
                subtract: {
                    enabled: false,
                    bitSuffix: 99,
                    rateMultiplier: 1.0,
                    label: 'Subtract Time'
                },
                exactAmounts: []
            },
            donations: {
                enabled: true,
                pricingMode: 'linear', // 'linear' | 'step' | 'tiered'
                minAmount: 1.00,
                secondsPerDollar: 60,
                stepUnitDollars: 5.00,
                stepSeconds: 300,
                stepPolicy: 'floor', // 'strict_multiple' | 'floor' | 'proportional'
                tierMode: 'bracket', // 'bracket' | 'progressive'
                tiers: cloneJson(DEFAULT_DONATION_TIERS),
                subtract: {
                    enabled: false,
                    centCode: 99,
                    rateMultiplier: 1.0,
                    label: 'Subtract Time'
                },
                exactAmounts: [
                    { amount: 4.20, seconds: 420, label: 'Blaze It' },
                    { amount: 13.37, seconds: 900, label: 'Leet Bonus' }
                ]
            },
            follows: {
                enabled: false,
                seconds: 15,
                maxPerHour: 40
            },
            raids: {
                enabled: true,
                minViewers: 5,
                baseSeconds: 30,
                secondsPerViewer: 2,
                maxRaidSeconds: 600
            },
            channelPoints: {
                enabled: false,
                rewards: []
            }
        },
        diminishingReturns: {
            enabled: false,
            metric: 'elapsed_hours', // 'elapsed_hours' | 'total_time_added_hours' | 'total_raised' | 'remaining_hours' | 'manual'
            manualStageIndex: null,
            applyToSubs: true,
            applyToDonations: true,
            applyToBits: true,
            applyToExact: false,
            stages: cloneJson(DEFAULT_DECAY_STAGES)
        },
        caps: {
            maxRemainingSeconds: 43200, // 12h ceiling (0 = no cap)
            minRemainingSeconds: 0,     // floor for subtract-time rules
            maxTotalAddedSeconds: 0,    // hard marathon total cap (0 = unlimited)
            maxSecondsPerEvent: 0,      // single event safety cap (0 = unlimited)
            cooldownPerUserSeconds: 0
        }
    };

    const DEFAULT_SECONDARY_TIMER_PROFILE = {
        ...cloneJson(DEFAULT_TIMER_PROFILE),
        enabled: false,
        label: 'Timer B',
        targetTimerId: '',
        rules: {
            ...cloneJson(DEFAULT_TIMER_PROFILE.rules),
            donations: {
                ...cloneJson(DEFAULT_TIMER_PROFILE.rules.donations),
                exactAmounts: []
            }
        }
    };

    const DEFAULT_POLL_OPTIONS_COLORS = [
        '#3b82f6', '#ec4899', '#10b981', '#f59e0b', '#8b5cf6',
        '#06b6d4', '#f43f5e', '#84cc16', '#f97316', '#14b8a6'
    ];

    const DEFAULT_SUBATHON_POLL = {
        id: 'subathon-poll-1',
        title: 'Next Game Vote',
        status: 'draft', // 'draft' | 'open' | 'closed'
        startedAt: null,
        endedAt: null,
        durationSeconds: 0, // 0 = indefinite until manually closed
        displayMode: 'both', // 'votes' | 'currency' | 'both'
        showCodes: true,
        showPercentages: true,
        blind: false,
        donations: {
            enabled: true,
            unitAmount: 5.00,
            multiplePolicy: 'strict_multiple', // 'strict_multiple' | 'floor' | 'proportional' | 'flat'
            minAmount: 5.00,
            routingMode: 'cent_code' // 'cent_code' | 'cent_or_message' | 'message_only'
        },
        bits: {
            enabled: true,
            unitBits: 500,
            multiplePolicy: 'strict_multiple', // 'strict_multiple' | 'floor' | 'proportional' | 'flat'
            minBits: 500,
            routingMode: 'bit_suffix' // 'bit_suffix' | 'suffix_or_message' | 'message_only'
        },
        unmatchedPolicy: 'inbox', // 'inbox' | 'ignore' | 'timer'
        options: [
            { id: 'opt-1', title: 'Option 1', color: '#3b82f6', centCode: 1, bitSuffix: 1, keywords: [], votes: 0, dollars: 0, bits: 0, entriesCount: 0 },
            { id: 'opt-2', title: 'Option 2', color: '#ec4899', centCode: 2, bitSuffix: 2, keywords: [], votes: 0, dollars: 0, bits: 0, entriesCount: 0 }
        ]
    };

    function normalizeDonationTiers(raw) {
        if (!Array.isArray(raw) || !raw.length) return cloneJson(DEFAULT_DONATION_TIERS);
        return raw
            .map((t, idx) => ({
                minAmount: Math.max(0, Number(t?.minAmount) || 0),
                maxAmount: t?.maxAmount === null || t?.maxAmount === '' || t?.maxAmount === undefined
                    ? null
                    : Math.max(0, Number(t.maxAmount) || 0),
                secondsPerDollar: Math.round(Number(t?.secondsPerDollar) || 0),
                label: String(t?.label || `Tier ${idx + 1}`).slice(0, 40)
            }))
            .sort((a, b) => a.minAmount - b.minAmount)
            .slice(0, 10);
    }

    function normalizeBitTiers(raw) {
        if (!Array.isArray(raw) || !raw.length) return cloneJson(DEFAULT_BIT_TIERS);
        return raw
            .map((t, idx) => ({
                minBits: Math.max(0, Math.round(Number(t?.minBits) || 0)),
                maxBits: t?.maxBits === null || t?.maxBits === '' || t?.maxBits === undefined
                    ? null
                    : Math.max(0, Math.round(Number(t.maxBits) || 0)),
                secondsPer100Bits: Math.round(Number(t?.secondsPer100Bits) || 0),
                label: String(t?.label || `Tier ${idx + 1}`).slice(0, 40)
            }))
            .sort((a, b) => a.minBits - b.minBits)
            .slice(0, 10);
    }

    function normalizeDecayStages(raw) {
        if (!Array.isArray(raw) || !raw.length) return cloneJson(DEFAULT_DECAY_STAGES);
        return raw
            .map((s, idx) => ({
                threshold: Math.max(0, Number(s?.threshold) || 0),
                multiplier: Math.max(0.05, Math.min(2.0, Number(s?.multiplier) || 1.0)),
                label: String(s?.label || `Stage ${idx + 1}`).slice(0, 50)
            }))
            .sort((a, b) => a.threshold - b.threshold)
            .slice(0, 10);
    }

    function normalizeTimerProfile(raw = {}, base = DEFAULT_TIMER_PROFILE) {
        const p = cloneJson(base);
        if (!raw || typeof raw !== 'object') return p;

        if (raw.enabled !== undefined) p.enabled = Boolean(raw.enabled);
        if (raw.label !== undefined) p.label = String(raw.label || '').trim().slice(0, 60) || base.label;
        if (raw.targetTimerId !== undefined) {
            p.targetTimerId = String(raw.targetTimerId || '').trim().toLowerCase().slice(0, 60);
        }

        if (raw.eventFilter && typeof raw.eventFilter === 'object') {
            const ef = raw.eventFilter;
            if (['all', 'cent_code', 'selected'].includes(ef.mode)) p.eventFilter.mode = ef.mode;
            if (ef.centCode !== undefined) {
                p.eventFilter.centCode = (ef.centCode === null || ef.centCode === '') ? null : Math.max(0, Math.min(99, parseInt(ef.centCode, 10) || 0));
            }
            if (ef.bitSuffix !== undefined) {
                p.eventFilter.bitSuffix = (ef.bitSuffix === null || ef.bitSuffix === '') ? null : Math.max(0, Math.min(99, parseInt(ef.bitSuffix, 10) || 0));
            }
            if (Array.isArray(ef.allowedTypes)) {
                p.eventFilter.allowedTypes = ef.allowedTypes.map(t => String(t).toLowerCase()).filter(Boolean);
            }
        }

        if (raw.rules && typeof raw.rules === 'object') {
            const r = raw.rules;
            if (r.subs) {
                if (r.subs.enabled !== undefined) p.rules.subs.enabled = r.subs.enabled !== false;
                if (r.subs.tier1Seconds !== undefined) p.rules.subs.tier1Seconds = Math.round(Number(r.subs.tier1Seconds) || 0);
                if (r.subs.tier2Seconds !== undefined) p.rules.subs.tier2Seconds = Math.round(Number(r.subs.tier2Seconds) || 0);
                if (r.subs.tier3Seconds !== undefined) p.rules.subs.tier3Seconds = Math.round(Number(r.subs.tier3Seconds) || 0);
                if (r.subs.primeMode !== undefined) p.rules.subs.primeMode = ['tier1', 'custom', 'disabled'].includes(r.subs.primeMode) ? r.subs.primeMode : 'tier1';
                if (r.subs.primeSeconds !== undefined) p.rules.subs.primeSeconds = Math.round(Number(r.subs.primeSeconds) || 0);
                if (r.subs.giftSecondsPerSub !== undefined) p.rules.subs.giftSecondsPerSub = Math.round(Number(r.subs.giftSecondsPerSub) || 0);
                if (r.subs.resubBonusPerMonth !== undefined) p.rules.subs.resubBonusPerMonth = Math.round(Number(r.subs.resubBonusPerMonth) || 0);
            }
            if (r.bits) {
                if (r.bits.enabled !== undefined) p.rules.bits.enabled = r.bits.enabled !== false;
                if (['linear', 'step', 'tiered'].includes(r.bits.pricingMode)) p.rules.bits.pricingMode = r.bits.pricingMode;
                if (r.bits.minBits !== undefined) p.rules.bits.minBits = Math.max(0, Math.round(Number(r.bits.minBits) || 0));
                if (r.bits.secondsPer100Bits !== undefined) p.rules.bits.secondsPer100Bits = Math.round(Number(r.bits.secondsPer100Bits) || 0);
                if (r.bits.stepUnitBits !== undefined) p.rules.bits.stepUnitBits = Math.max(1, Math.round(Number(r.bits.stepUnitBits) || 500));
                if (r.bits.stepSeconds !== undefined) p.rules.bits.stepSeconds = Math.round(Number(r.bits.stepSeconds) || 0);
                if (['strict_multiple', 'floor', 'proportional'].includes(r.bits.stepPolicy)) p.rules.bits.stepPolicy = r.bits.stepPolicy;
                if (['bracket', 'progressive'].includes(r.bits.tierMode)) p.rules.bits.tierMode = r.bits.tierMode;
                if (Array.isArray(r.bits.tiers)) p.rules.bits.tiers = normalizeBitTiers(r.bits.tiers);
                if (r.bits.subtract && typeof r.bits.subtract === 'object') {
                    if (r.bits.subtract.enabled !== undefined) p.rules.bits.subtract.enabled = Boolean(r.bits.subtract.enabled);
                    if (r.bits.subtract.bitSuffix !== undefined) p.rules.bits.subtract.bitSuffix = Math.max(1, Math.min(99, parseInt(r.bits.subtract.bitSuffix, 10) || 99));
                    if (r.bits.subtract.rateMultiplier !== undefined) p.rules.bits.subtract.rateMultiplier = Math.max(0.1, Math.min(10, Number(r.bits.subtract.rateMultiplier) || 1.0));
                    if (r.bits.subtract.label !== undefined) p.rules.bits.subtract.label = String(r.bits.subtract.label || 'Subtract Time').slice(0, 60);
                }
                if (Array.isArray(r.bits.exactAmounts)) {
                    p.rules.bits.exactAmounts = r.bits.exactAmounts.map(ea => ({
                        bits: Math.max(0, Math.round(Number(ea.bits) || 0)),
                        seconds: Math.round(Number(ea.seconds) || 0),
                        label: String(ea.label || '').slice(0, 60)
                    })).filter(ea => ea.bits > 0);
                }
            }
            if (r.donations) {
                if (r.donations.enabled !== undefined) p.rules.donations.enabled = r.donations.enabled !== false;
                if (['linear', 'step', 'tiered'].includes(r.donations.pricingMode)) p.rules.donations.pricingMode = r.donations.pricingMode;
                if (r.donations.minAmount !== undefined) p.rules.donations.minAmount = Math.max(0, Number(r.donations.minAmount) || 0);
                if (r.donations.secondsPerDollar !== undefined) p.rules.donations.secondsPerDollar = Math.round(Number(r.donations.secondsPerDollar) || 0);
                if (r.donations.stepUnitDollars !== undefined) p.rules.donations.stepUnitDollars = Math.max(0.01, Number(r.donations.stepUnitDollars) || 5);
                if (r.donations.stepSeconds !== undefined) p.rules.donations.stepSeconds = Math.round(Number(r.donations.stepSeconds) || 0);
                if (['strict_multiple', 'floor', 'proportional'].includes(r.donations.stepPolicy)) p.rules.donations.stepPolicy = r.donations.stepPolicy;
                if (['bracket', 'progressive'].includes(r.donations.tierMode)) p.rules.donations.tierMode = r.donations.tierMode;
                if (Array.isArray(r.donations.tiers)) p.rules.donations.tiers = normalizeDonationTiers(r.donations.tiers);
                if (r.donations.subtract && typeof r.donations.subtract === 'object') {
                    if (r.donations.subtract.enabled !== undefined) p.rules.donations.subtract.enabled = Boolean(r.donations.subtract.enabled);
                    if (r.donations.subtract.centCode !== undefined) p.rules.donations.subtract.centCode = Math.max(1, Math.min(99, parseInt(r.donations.subtract.centCode, 10) || 99));
                    if (r.donations.subtract.rateMultiplier !== undefined) p.rules.donations.subtract.rateMultiplier = Math.max(0.1, Math.min(10, Number(r.donations.subtract.rateMultiplier) || 1.0));
                    if (r.donations.subtract.label !== undefined) p.rules.donations.subtract.label = String(r.donations.subtract.label || 'Subtract Time').slice(0, 60);
                }
                if (Array.isArray(r.donations.exactAmounts)) {
                    p.rules.donations.exactAmounts = r.donations.exactAmounts.map(ea => ({
                        amount: Math.max(0, Number(ea.amount) || 0),
                        seconds: Math.round(Number(ea.seconds) || 0),
                        label: String(ea.label || '').slice(0, 60)
                    })).filter(ea => ea.amount > 0);
                }
            }
            if (r.follows) {
                if (r.follows.enabled !== undefined) p.rules.follows.enabled = r.follows.enabled === true;
                if (r.follows.seconds !== undefined) p.rules.follows.seconds = Math.round(Number(r.follows.seconds) || 0);
                if (r.follows.maxPerHour !== undefined) p.rules.follows.maxPerHour = Math.max(0, Math.round(Number(r.follows.maxPerHour) || 0));
            }
            if (r.raids) {
                if (r.raids.enabled !== undefined) p.rules.raids.enabled = r.raids.enabled !== false;
                if (r.raids.minViewers !== undefined) p.rules.raids.minViewers = Math.max(0, Math.round(Number(r.raids.minViewers) || 0));
                if (r.raids.baseSeconds !== undefined) p.rules.raids.baseSeconds = Math.round(Number(r.raids.baseSeconds) || 0);
                if (r.raids.secondsPerViewer !== undefined) p.rules.raids.secondsPerViewer = Number(r.raids.secondsPerViewer) || 0;
                if (r.raids.maxRaidSeconds !== undefined) p.rules.raids.maxRaidSeconds = Math.max(0, Math.round(Number(r.raids.maxRaidSeconds) || 0));
            }
            if (r.channelPoints) {
                if (r.channelPoints.enabled !== undefined) p.rules.channelPoints.enabled = r.channelPoints.enabled === true;
                if (Array.isArray(r.channelPoints.rewards)) {
                    p.rules.channelPoints.rewards = r.channelPoints.rewards.map(rw => ({
                        rewardTitle: String(rw.rewardTitle || '').trim().slice(0, 100),
                        seconds: Math.round(Number(rw.seconds) || 0)
                    })).filter(rw => rw.rewardTitle);
                }
            }
        }

        if (raw.diminishingReturns && typeof raw.diminishingReturns === 'object') {
            const dr = raw.diminishingReturns;
            if (dr.enabled !== undefined) p.diminishingReturns.enabled = Boolean(dr.enabled);
            if (['elapsed_hours', 'total_time_added_hours', 'total_raised', 'remaining_hours', 'manual'].includes(dr.metric)) {
                p.diminishingReturns.metric = dr.metric;
            }
            if (dr.manualStageIndex !== undefined) {
                p.diminishingReturns.manualStageIndex = (dr.manualStageIndex === null || dr.manualStageIndex === '' || dr.manualStageIndex === 'auto')
                    ? null
                    : Math.max(0, parseInt(dr.manualStageIndex, 10) || 0);
            }
            if (dr.applyToSubs !== undefined) p.diminishingReturns.applyToSubs = dr.applyToSubs !== false;
            if (dr.applyToDonations !== undefined) p.diminishingReturns.applyToDonations = dr.applyToDonations !== false;
            if (dr.applyToBits !== undefined) p.diminishingReturns.applyToBits = dr.applyToBits !== false;
            if (dr.applyToExact !== undefined) p.diminishingReturns.applyToExact = Boolean(dr.applyToExact);
            if (Array.isArray(dr.stages)) p.diminishingReturns.stages = normalizeDecayStages(dr.stages);
        }

        if (raw.caps && typeof raw.caps === 'object') {
            if (raw.caps.maxRemainingSeconds !== undefined) p.caps.maxRemainingSeconds = Math.max(0, Math.round(Number(raw.caps.maxRemainingSeconds) || 0));
            if (raw.caps.minRemainingSeconds !== undefined) p.caps.minRemainingSeconds = Math.max(0, Math.round(Number(raw.caps.minRemainingSeconds) || 0));
            if (raw.caps.maxTotalAddedSeconds !== undefined) p.caps.maxTotalAddedSeconds = Math.max(0, Math.round(Number(raw.caps.maxTotalAddedSeconds) || 0));
            if (raw.caps.maxSecondsPerEvent !== undefined) p.caps.maxSecondsPerEvent = Math.max(0, Math.round(Number(raw.caps.maxSecondsPerEvent) || 0));
            if (raw.caps.cooldownPerUserSeconds !== undefined) p.caps.cooldownPerUserSeconds = Math.max(0, Math.round(Number(raw.caps.cooldownPerUserSeconds) || 0));
        }

        return p;
    }

    function normalizeSubathonPoll(raw = {}, base = DEFAULT_SUBATHON_POLL) {
        const poll = cloneJson(base);
        if (!raw || typeof raw !== 'object') return poll;

        if (raw.id !== undefined) poll.id = String(raw.id || '').trim().slice(0, 80) || base.id;
        if (raw.title !== undefined) poll.title = String(raw.title || '').trim().slice(0, 140) || 'Subathon Poll';
        if (['draft', 'open', 'closed'].includes(raw.status)) poll.status = raw.status;
        if (raw.startedAt !== undefined) poll.startedAt = raw.startedAt ? String(raw.startedAt) : null;
        if (raw.endedAt !== undefined) poll.endedAt = raw.endedAt ? String(raw.endedAt) : null;
        if (raw.durationSeconds !== undefined) poll.durationSeconds = Math.max(0, Math.min(86400 * 7, Math.round(Number(raw.durationSeconds) || 0)));
        if (['votes', 'currency', 'both'].includes(raw.displayMode)) poll.displayMode = raw.displayMode;
        if (raw.showCodes !== undefined) poll.showCodes = raw.showCodes !== false;
        if (raw.showPercentages !== undefined) poll.showPercentages = raw.showPercentages !== false;
        if (raw.blind !== undefined) poll.blind = Boolean(raw.blind);
        if (['inbox', 'ignore', 'timer'].includes(raw.unmatchedPolicy)) poll.unmatchedPolicy = raw.unmatchedPolicy;

        if (raw.donations && typeof raw.donations === 'object') {
            const d = raw.donations;
            if (d.enabled !== undefined) poll.donations.enabled = d.enabled !== false;
            if (d.unitAmount !== undefined) poll.donations.unitAmount = Math.max(0.01, Number(d.unitAmount) || 5);
            if (['strict_multiple', 'floor', 'proportional', 'flat'].includes(d.multiplePolicy)) poll.donations.multiplePolicy = d.multiplePolicy;
            if (d.minAmount !== undefined) poll.donations.minAmount = Math.max(0, Number(d.minAmount) || 0);
            if (['cent_code', 'cent_or_message', 'message_only'].includes(d.routingMode)) poll.donations.routingMode = d.routingMode;
        }

        if (raw.bits && typeof raw.bits === 'object') {
            const b = raw.bits;
            if (b.enabled !== undefined) poll.bits.enabled = b.enabled !== false;
            if (b.unitBits !== undefined) poll.bits.unitBits = Math.max(1, Math.round(Number(b.unitBits) || 500));
            if (['strict_multiple', 'floor', 'proportional', 'flat'].includes(b.multiplePolicy)) poll.bits.multiplePolicy = b.multiplePolicy;
            if (b.minBits !== undefined) poll.bits.minBits = Math.max(0, Math.round(Number(b.minBits) || 0));
            if (['bit_suffix', 'suffix_or_message', 'message_only'].includes(b.routingMode)) poll.bits.routingMode = b.routingMode;
        }

        if (Array.isArray(raw.options) && raw.options.length >= 2) {
            const usedCent = new Set();
            const usedBit = new Set();
            poll.options = raw.options.slice(0, 10).map((opt, idx) => {
                let centCode = opt?.centCode !== undefined && opt?.centCode !== null && opt?.centCode !== ''
                    ? Math.max(1, Math.min(99, parseInt(opt.centCode, 10) || (idx + 1)))
                    : idx + 1;
                while (usedCent.has(centCode) && centCode < 99) centCode++;
                usedCent.add(centCode);

                let bitSuffix = opt?.bitSuffix !== undefined && opt?.bitSuffix !== null && opt?.bitSuffix !== ''
                    ? Math.max(1, Math.min(99, parseInt(opt.bitSuffix, 10) || (idx + 1)))
                    : idx + 1;
                while (usedBit.has(bitSuffix) && bitSuffix < 99) bitSuffix++;
                usedBit.add(bitSuffix);

                const keywords = Array.isArray(opt?.keywords)
                    ? opt.keywords.map(k => String(k || '').trim()).filter(Boolean).slice(0, 10)
                    : (typeof opt?.keywords === 'string'
                        ? opt.keywords.split(',').map(k => k.trim()).filter(Boolean).slice(0, 10)
                        : []);

                return {
                    id: String(opt?.id || `opt-${idx + 1}`).trim().slice(0, 60) || `opt-${idx + 1}`,
                    title: String(opt?.title || `Option ${idx + 1}`).trim().slice(0, 100) || `Option ${idx + 1}`,
                    color: String(opt?.color || DEFAULT_POLL_OPTIONS_COLORS[idx % DEFAULT_POLL_OPTIONS_COLORS.length]).slice(0, 40),
                    centCode,
                    bitSuffix,
                    keywords,
                    votes: Math.max(0, Number(opt?.votes) || 0),
                    dollars: Math.max(0, Number(opt?.dollars) || 0),
                    bits: Math.max(0, Math.round(Number(opt?.bits) || 0)),
                    entriesCount: Math.max(0, Math.round(Number(opt?.entriesCount) || 0))
                };
            });
        }

        return poll;
    }

    /**
     * Resolve active Diminishing Returns stage for a timer profile.
     */
    function resolveDecayStage(profile, context = {}) {
        const dr = profile?.diminishingReturns;
        if (!dr || !dr.enabled || !Array.isArray(dr.stages) || !dr.stages.length) {
            return {
                enabled: false,
                stageIndex: 0,
                multiplier: 1.0,
                label: 'Full Rate (100%)',
                metricValue: 0,
                nextStage: null,
                isManualOverride: false
            };
        }

        const stages = dr.stages;
        if (dr.manualStageIndex !== null && dr.manualStageIndex !== undefined) {
            const idx = Math.max(0, Math.min(stages.length - 1, Number(dr.manualStageIndex) || 0));
            return {
                enabled: true,
                stageIndex: idx,
                multiplier: stages[idx].multiplier,
                label: stages[idx].label,
                metricValue: 0,
                nextStage: stages[idx + 1] || null,
                isManualOverride: true
            };
        }

        if (dr.metric === 'manual') {
            return {
                enabled: true,
                stageIndex: 0,
                multiplier: stages[0].multiplier,
                label: stages[0].label,
                metricValue: 0,
                nextStage: stages[1] || null,
                isManualOverride: true
            };
        }

        let metricValue = 0;
        if (dr.metric === 'elapsed_hours') {
            const startedAtMs = context.sessionStartedAt ? Date.parse(context.sessionStartedAt) : 0;
            metricValue = startedAtMs > 0 ? Math.max(0, ((context.now || Date.now()) - startedAtMs) / 3600000) : 0;
        } else if (dr.metric === 'total_time_added_hours') {
            metricValue = Math.max(0, (Number(context.totalTimeAddedSeconds) || 0) / 3600);
        } else if (dr.metric === 'total_raised') {
            metricValue = Math.max(0, Number(context.totalDonations) || 0);
        } else if (dr.metric === 'remaining_hours') {
            metricValue = Math.max(0, (Number(context.currentRemainingSeconds) || 0) / 3600);
        }

        let activeIdx = 0;
        for (let i = 0; i < stages.length; i++) {
            if (metricValue >= stages[i].threshold) activeIdx = i;
        }

        return {
            enabled: true,
            stageIndex: activeIdx,
            multiplier: stages[activeIdx].multiplier,
            label: stages[activeIdx].label,
            metricValue: Number(metricValue.toFixed(2)),
            nextStage: stages[activeIdx + 1] || null,
            isManualOverride: false
        };
    }

    /**
     * Evaluate donation seconds for linear / step / tiered pricing modes.
     */
    function calculateDonationBaseSeconds(amountDollars, donationRules) {
        const d = donationRules || {};
        const mode = d.pricingMode || 'linear';
        const amount = Math.max(0, Number(amountDollars) || 0);

        if (mode === 'step') {
            const unitCents = toCents(d.stepUnitDollars || 5);
            const amtCents = toCents(amount);
            if (unitCents <= 0 || amtCents < unitCents) {
                return { ok: false, reason: 'below_step_unit', rawSeconds: 0 };
            }
            const policy = d.stepPolicy || 'floor';
            if (policy === 'strict_multiple') {
                if (amtCents % unitCents !== 0) {
                    return { ok: false, reason: 'non_multiple', rawSeconds: 0 };
                }
                const units = amtCents / unitCents;
                return { ok: true, rawSeconds: Math.round(units * (d.stepSeconds || 0)), units };
            }
            if (policy === 'proportional') {
                const units = amtCents / unitCents;
                return { ok: true, rawSeconds: Math.round(units * (d.stepSeconds || 0)), units };
            }
            const units = Math.floor(amtCents / unitCents);
            return { ok: true, rawSeconds: Math.round(units * (d.stepSeconds || 0)), units };
        }

        if (mode === 'tiered' && Array.isArray(d.tiers) && d.tiers.length) {
            const tiers = [...d.tiers].sort((a, b) => a.minAmount - b.minAmount);
            if (d.tierMode === 'progressive') {
                let totalSec = 0;
                for (let i = 0; i < tiers.length; i++) {
                    const tier = tiers[i];
                    const lower = i === 0 ? 0 : tier.minAmount;
                    const upper = tiers[i + 1]
                        ? tiers[i + 1].minAmount
                        : (tier.maxAmount !== null && tier.maxAmount !== undefined ? tier.maxAmount : Infinity);
                    if (amount <= lower) break;
                    const slice = Math.max(0, Math.min(amount, upper) - lower);
                    totalSec += slice * (tier.secondsPerDollar || 0);
                }
                return { ok: true, rawSeconds: Math.round(totalSec) };
            }
            // Whole-amount bracket: highest tier whose minAmount <= amount
            let matched = tiers[0];
            for (const tier of tiers) {
                const withinMax = tier.maxAmount === null || tier.maxAmount === undefined || amount <= tier.maxAmount + 0.0001;
                if (amount >= tier.minAmount - 0.0001 && withinMax) {
                    matched = tier;
                } else if (amount >= tier.minAmount - 0.0001 && (tier.maxAmount === null || tier.maxAmount === undefined)) {
                    matched = tier;
                }
            }
            return { ok: true, rawSeconds: Math.round(amount * (matched.secondsPerDollar || 0)), tierLabel: matched.label };
        }

        // Linear default
        return { ok: true, rawSeconds: Math.round(amount * (d.secondsPerDollar || 0)) };
    }

    /**
     * Evaluate bit seconds for linear / step / tiered pricing modes.
     */
    function calculateBitsBaseSeconds(bitsAmount, bitRules) {
        const b = bitRules || {};
        const mode = b.pricingMode || 'linear';
        const bits = Math.max(0, Math.round(Number(bitsAmount) || 0));

        if (mode === 'step') {
            const unit = Math.max(1, Math.round(Number(b.stepUnitBits) || 500));
            if (bits < unit) return { ok: false, reason: 'below_step_unit', rawSeconds: 0 };
            const policy = b.stepPolicy || 'floor';
            if (policy === 'strict_multiple') {
                if (bits % unit !== 0) return { ok: false, reason: 'non_multiple', rawSeconds: 0 };
                const units = bits / unit;
                return { ok: true, rawSeconds: Math.round(units * (b.stepSeconds || 0)), units };
            }
            if (policy === 'proportional') {
                const units = bits / unit;
                return { ok: true, rawSeconds: Math.round(units * (b.stepSeconds || 0)), units };
            }
            const units = Math.floor(bits / unit);
            return { ok: true, rawSeconds: Math.round(units * (b.stepSeconds || 0)), units };
        }

        if (mode === 'tiered' && Array.isArray(b.tiers) && b.tiers.length) {
            const tiers = [...b.tiers].sort((a, b2) => a.minBits - b2.minBits);
            if (b.tierMode === 'progressive') {
                let totalSec = 0;
                for (let i = 0; i < tiers.length; i++) {
                    const tier = tiers[i];
                    const lower = i === 0 ? 0 : tier.minBits;
                    const upper = tiers[i + 1]
                        ? tiers[i + 1].minBits
                        : (tier.maxBits !== null && tier.maxBits !== undefined ? tier.maxBits : Infinity);
                    if (bits <= lower) break;
                    const slice = Math.max(0, Math.min(bits, upper) - lower);
                    totalSec += (slice / 100) * (tier.secondsPer100Bits || 0);
                }
                return { ok: true, rawSeconds: Math.round(totalSec) };
            }
            let matched = tiers[0];
            for (const tier of tiers) {
                const withinMax = tier.maxBits === null || tier.maxBits === undefined || bits <= tier.maxBits;
                if (bits >= tier.minBits && withinMax) matched = tier;
                else if (bits >= tier.minBits && (tier.maxBits === null || tier.maxBits === undefined)) matched = tier;
            }
            return { ok: true, rawSeconds: Math.floor((bits / 100) * (matched.secondsPer100Bits || 0)), tierLabel: matched.label };
        }

        return { ok: true, rawSeconds: Math.floor((bits / 100) * (b.secondsPer100Bits || 0)) };
    }

    /**
     * Normalize incoming event aliases to canonical types.
     */
    function normalizeEvent(raw = {}) {
        const ev = { ...raw };
        let type = String(ev.type || ev.event || '').toLowerCase().trim();
        if (type === 'gift_bomb' || type === 'gift_sub' || type === 'subgift') type = 'gift';
        if (type === 'cheer') type = 'bits';
        if (type === 'tip') type = 'donation';
        if (type === 'sub_t1') { type = 'sub'; ev.tier = ev.tier || '1000'; }
        else if (type === 'sub_t2') { type = 'sub'; ev.tier = ev.tier || '2000'; }
        else if (type === 'sub_t3') { type = 'sub'; ev.tier = ev.tier || '3000'; }
        else if (type === 'gift_5') { type = 'gift'; ev.count = ev.count || 5; }
        else if (type === 'bits_500') { type = 'bits'; ev.amount = ev.amount || 500; }
        else if (type === 'don_5') { type = 'donation'; ev.amount = ev.amount || 5.0; }
        else if (type === 'don_exact') { type = 'donation'; ev.amount = ev.amount || 4.20; }
        else if (type === 'raid_25') { type = 'raid'; ev.viewers = ev.viewers || 25; }
        ev.type = type;
        ev.user = String(ev.user || ev.username || 'Anonymous').trim() || 'Anonymous';
        ev.message = String(ev.message || '').trim();
        return ev;
    }

    /**
     * Pure deterministic evaluator for a timer profile (dry-run safe).
     */
    function evaluateTimerEvent(profile, rawEvent, context = {}) {
        const ev = normalizeEvent(rawEvent);
        const type = ev.type;
        const rules = profile.rules || DEFAULT_TIMER_PROFILE.rules;

        // Optional per-timer event filter (mainly useful for Timer B)
        const ef = profile.eventFilter || { mode: 'all' };
        if (ef.mode === 'selected' && Array.isArray(ef.allowedTypes) && !ef.allowedTypes.includes(type)) {
            return { matched: false, reason: 'filtered_out_type', type };
        }
        if (ef.mode === 'cent_code') {
            if (type === 'donation') {
                const c = toCents(ev.amount);
                if (ef.centCode === null || (c % 100) !== ef.centCode) {
                    return { matched: false, reason: 'filtered_out_cent_code', type };
                }
            } else if (type === 'bits') {
                const b = Math.round(Number(ev.amount || ev.bits) || 0);
                if (ef.bitSuffix === null || (b % 100) !== ef.bitSuffix) {
                    return { matched: false, reason: 'filtered_out_bit_suffix', type };
                }
            } else {
                return { matched: false, reason: 'filtered_out_type', type };
            }
        }

        let rawSeconds = 0;
        let eventLabel = '';
        let isExact = false;
        let isSubtract = false;
        let breakdown = '';

        if (type === 'sub' || type === 'resub') {
            if (!rules.subs.enabled) return { matched: false, reason: 'subs_disabled' };
            const tier = String(ev.tier || '1000').toLowerCase();
            const isPrime = tier === 'prime' || tier.includes('prime') || ev.prime;
            if (isPrime) {
                if (rules.subs.primeMode === 'disabled') return { matched: false, reason: 'prime_disabled' };
                rawSeconds = rules.subs.primeMode === 'custom' ? rules.subs.primeSeconds : rules.subs.tier1Seconds;
                eventLabel = 'Prime Sub';
            } else if (tier === '3000' || tier === 'tier 3' || tier === 'tier3' || tier === '3') {
                rawSeconds = rules.subs.tier3Seconds;
                eventLabel = 'Tier 3 Sub';
            } else if (tier === '2000' || tier === 'tier 2' || tier === 'tier2' || tier === '2') {
                rawSeconds = rules.subs.tier2Seconds;
                eventLabel = 'Tier 2 Sub';
            } else {
                rawSeconds = rules.subs.tier1Seconds;
                eventLabel = 'Tier 1 Sub';
            }
            const streak = Math.max(0, parseInt(ev.streak || ev.months, 10) || 0);
            if (streak > 1 && rules.subs.resubBonusPerMonth > 0) {
                rawSeconds += streak * rules.subs.resubBonusPerMonth;
                eventLabel += ` (${streak} mo)`;
            }
        } else if (type === 'gift') {
            if (!rules.subs.enabled) return { matched: false, reason: 'subs_disabled' };
            const count = Math.max(1, parseInt(ev.count || ev.amount, 10) || 1);
            rawSeconds = count * (rules.subs.giftSecondsPerSub || 120);
            eventLabel = `${count} Gift Sub${count > 1 ? 's' : ''}`;
        } else if (type === 'bits') {
            if (!rules.bits.enabled) return { matched: false, reason: 'bits_disabled' };
            const bits = Math.max(0, parseInt(ev.amount || ev.bits, 10) || 0);
            const exact = (rules.bits.exactAmounts || []).find(ea => ea.bits === bits);
            if (exact) {
                rawSeconds = exact.seconds;
                isExact = true;
                isSubtract = rawSeconds < 0;
                eventLabel = exact.label ? `${bits} Bits (${exact.label})` : `${bits} Bits Exact`;
            } else {
                let effectiveBits = bits;
                if (rules.bits.subtract?.enabled && (bits % 100) === rules.bits.subtract.bitSuffix && bits > rules.bits.subtract.bitSuffix) {
                    isSubtract = true;
                    effectiveBits = bits - rules.bits.subtract.bitSuffix;
                }
                if (effectiveBits < (rules.bits.minBits || 0)) {
                    return { matched: false, reason: 'below_min_bits', min: rules.bits.minBits };
                }
                const calc = calculateBitsBaseSeconds(effectiveBits, rules.bits);
                if (!calc.ok) return { matched: false, reason: calc.reason };
                rawSeconds = isSubtract
                    ? -Math.abs(Math.round(calc.rawSeconds * (rules.bits.subtract?.rateMultiplier || 1)))
                    : calc.rawSeconds;
                eventLabel = isSubtract
                    ? `${bits} Bits (${rules.bits.subtract?.label || 'Subtract Time'})`
                    : `${bits} Bits${calc.tierLabel ? ` · ${calc.tierLabel}` : ''}`;
            }
        } else if (type === 'donation') {
            if (!rules.donations.enabled) return { matched: false, reason: 'donations_disabled' };
            const amount = Math.max(0, parseFloat(ev.amount) || 0);
            const amountCents = toCents(amount);

            const exact = (rules.donations.exactAmounts || []).find(ea => Math.abs(toCents(ea.amount) - amountCents) === 0);
            if (exact) {
                rawSeconds = exact.seconds;
                isExact = true;
                isSubtract = rawSeconds < 0;
                eventLabel = exact.label ? `$${amount.toFixed(2)} (${exact.label})` : `$${amount.toFixed(2)} Exact`;
            } else {
                let effectiveAmount = amount;
                if (ef.mode === 'cent_code' && ef.centCode !== null && amountCents > ef.centCode) {
                    effectiveAmount = (amountCents - ef.centCode) / 100;
                } else if (rules.donations.subtract?.enabled && (amountCents % 100) === rules.donations.subtract.centCode && amountCents > rules.donations.subtract.centCode) {
                    isSubtract = true;
                    effectiveAmount = (amountCents - rules.donations.subtract.centCode) / 100;
                }

                if (effectiveAmount < (rules.donations.minAmount || 0) - 0.0001) {
                    return { matched: false, reason: 'below_min_amount', min: rules.donations.minAmount };
                }
                const calc = calculateDonationBaseSeconds(effectiveAmount, rules.donations);
                if (!calc.ok) return { matched: false, reason: calc.reason };
                rawSeconds = isSubtract
                    ? -Math.abs(Math.round(calc.rawSeconds * (rules.donations.subtract?.rateMultiplier || 1)))
                    : calc.rawSeconds;
                eventLabel = isSubtract
                    ? `$${amount.toFixed(2)} (${rules.donations.subtract?.label || 'Subtract Time'})`
                    : `$${amount.toFixed(2)} Donation${calc.tierLabel ? ` · ${calc.tierLabel}` : ''}`;
            }
        } else if (type === 'follow') {
            if (!rules.follows.enabled) return { matched: false, reason: 'follows_disabled' };
            if (rules.follows.maxPerHour > 0 && (context.recentFollowsInHour || 0) >= rules.follows.maxPerHour) {
                return { matched: false, reason: 'follow_hourly_cap_reached' };
            }
            rawSeconds = rules.follows.seconds || 15;
            eventLabel = 'Follow';
        } else if (type === 'raid') {
            if (!rules.raids.enabled) return { matched: false, reason: 'raids_disabled' };
            const viewers = Math.max(0, parseInt(ev.viewers || ev.amount, 10) || 0);
            if (viewers < rules.raids.minViewers) return { matched: false, reason: 'below_min_viewers', min: rules.raids.minViewers };
            const calculated = rules.raids.baseSeconds + (viewers * rules.raids.secondsPerViewer);
            rawSeconds = Math.min(rules.raids.maxRaidSeconds || 600, calculated);
            eventLabel = `Raid (${viewers} viewers)`;
        } else if (type === 'channel_points' || type === 'redeem') {
            if (!rules.channelPoints.enabled) return { matched: false, reason: 'channel_points_disabled' };
            const rewardTitle = String(ev.rewardTitle || ev.name || '').trim().toLowerCase();
            const match = (rules.channelPoints.rewards || []).find(rw => rw.rewardTitle.toLowerCase() === rewardTitle);
            if (!match) return { matched: false, reason: 'reward_not_configured' };
            rawSeconds = match.seconds;
            isSubtract = rawSeconds < 0;
            eventLabel = `Reward: ${match.rewardTitle}`;
        } else {
            return { matched: false, reason: 'unsupported_event_type', type };
        }

        // Apply Diminishing Returns (only to enabled sources; subtract-time uses same effective scale unless exact)
        const decay = resolveDecayStage(profile, context);
        let decayFactor = 1.0;
        if (decay.enabled) {
            const dr = profile.diminishingReturns;
            const applies =
                (isExact && dr.applyToExact) ||
                (!isExact && (type === 'sub' || type === 'resub' || type === 'gift') && dr.applyToSubs) ||
                (!isExact && type === 'donation' && dr.applyToDonations) ||
                (!isExact && type === 'bits' && dr.applyToBits);
            if (applies) decayFactor = decay.multiplier;
        }

        // Apply Boost multiplier (only to positive additions, not subtractions)
        const boostFactor = rawSeconds > 0 ? Math.max(1, Number(context.boostMultiplier) || 1.0) : 1.0;
        let deltaSeconds = Math.round(rawSeconds * decayFactor * boostFactor);
        if (deltaSeconds === 0) return { matched: false, reason: 'zero_time' };

        const caps = profile.caps || {};
        let capped = false;
        let capReason = null;

        // Per-event cap
        if (caps.maxSecondsPerEvent > 0 && Math.abs(deltaSeconds) > caps.maxSecondsPerEvent) {
            deltaSeconds = Math.sign(deltaSeconds) * caps.maxSecondsPerEvent;
            capped = true;
            capReason = 'max_per_event';
        }

        // Total added marathon cap
        if (caps.maxTotalAddedSeconds > 0 && deltaSeconds > 0) {
            const alreadyAdded = Math.max(0, Number(context.totalTimeAddedSeconds) || 0);
            if (alreadyAdded >= caps.maxTotalAddedSeconds) {
                return { matched: false, reason: 'max_total_added_reached', maxTotalAddedSeconds: caps.maxTotalAddedSeconds };
            }
            if (alreadyAdded + deltaSeconds > caps.maxTotalAddedSeconds) {
                deltaSeconds = Math.max(1, Math.round(caps.maxTotalAddedSeconds - alreadyAdded));
                capped = true;
                capReason = 'max_total_added';
            }
        }

        // Remaining ceiling / floor caps (when currentRemainingSeconds is known)
        if (context.currentRemainingSeconds !== undefined && context.currentRemainingSeconds !== null) {
            const currentRem = Math.max(0, Number(context.currentRemainingSeconds) || 0);
            if (caps.maxRemainingSeconds > 0 && deltaSeconds > 0) {
                if (currentRem >= caps.maxRemainingSeconds) {
                    return { matched: false, reason: 'max_cap_reached', maxSeconds: caps.maxRemainingSeconds };
                }
                if (currentRem + deltaSeconds > caps.maxRemainingSeconds) {
                    deltaSeconds = Math.max(1, Math.round(caps.maxRemainingSeconds - currentRem));
                    capped = true;
                    capReason = 'max_remaining';
                }
            }
            if (deltaSeconds < 0) {
                const floorSec = Math.max(0, Number(caps.minRemainingSeconds) || 0);
                if (currentRem <= floorSec) {
                    return { matched: false, reason: 'min_floor_reached', minSeconds: floorSec };
                }
                if (currentRem + deltaSeconds < floorSec) {
                    deltaSeconds = -Math.max(1, Math.round(currentRem - floorSec));
                    capped = true;
                    capReason = 'min_floor';
                }
            }
        }

        const parts = [`Base ${formatDurationSeconds(rawSeconds, { signed: true })}`];
        if (decayFactor !== 1) parts.push(`× ${Math.round(decayFactor * 100)}% (${decay.label})`);
        if (boostFactor !== 1) parts.push(`× ${boostFactor}x Boost`);
        if (capped) parts.push(`(capped: ${capReason})`);
        breakdown = parts.join(' ');

        return {
            matched: true,
            type,
            user: ev.user,
            label: eventLabel,
            rawSeconds,
            decayFactor,
            decayStage: decay,
            boostFactor,
            deltaSeconds,
            isSubtract: deltaSeconds < 0,
            capped,
            capReason,
            breakdown
        };
    }

    /**
     * Match a donation/bit message to a poll option via keywords, option number, or title token.
     */
    function matchOptionByMessage(options, message) {
        const clean = String(message || '').toLowerCase().trim();
        if (!clean || !Array.isArray(options) || !options.length) return null;

        // Explicit !vote N or "option N" or "#N"
        const numMatch = clean.match(/(?:!vote\s+|option\s+|#)(\d{1,2})\b/i);
        if (numMatch) {
            const idx = parseInt(numMatch[1], 10) - 1;
            if (idx >= 0 && idx < options.length) return options[idx];
        }

        // Custom keywords first
        for (const opt of options) {
            for (const kw of (opt.keywords || [])) {
                const k = String(kw || '').toLowerCase().trim();
                if (k && clean.includes(k)) return opt;
            }
        }

        // Full option title substring
        for (const opt of options) {
            const title = String(opt.title || '').toLowerCase().trim();
            if (title.length >= 3 && clean.includes(title)) return opt;
        }
        return null;
    }

    /**
     * Pure deterministic evaluator for a Subathon Poll donation or bits event.
     *
     * Example: unitAmount = 5.00, Option 1 centCode = 1 (.01), multiplePolicy = 'strict_multiple'
     *   $5.01  -> Option 1, +1 vote ($5.00 base / $5.01 total)
     *   $10.01 -> Option 1, +2 votes ($10.00 base / $10.01 total)
     *   $7.01  -> rejected (non_multiple)
     *   $10.00 -> rejected (unmatched_code) unless message fallback is enabled
     */
    function evaluatePollEvent(pollConfig, rawEvent) {
        const ev = normalizeEvent(rawEvent);
        const type = ev.type;
        if (!pollConfig || !Array.isArray(pollConfig.options) || pollConfig.options.length < 2) {
            return { matched: false, reason: 'poll_unconfigured', type };
        }

        const options = pollConfig.options;

        if (type === 'donation') {
            const dCfg = pollConfig.donations || {};
            if (!dCfg.enabled) return { matched: false, reason: 'poll_donations_disabled', type };
            const amount = Math.max(0, parseFloat(ev.amount) || 0);
            const totalCents = toCents(amount);
            const unitCents = toCents(dCfg.unitAmount || 5);
            const minCents = toCents(dCfg.minAmount ?? dCfg.unitAmount ?? 5);

            if (totalCents <= 0) return { matched: false, reason: 'zero_amount', type };

            let option = null;
            let matchedVia = '';
            let baseCents = totalCents;

            if (dCfg.routingMode !== 'message_only') {
                const suffix = totalCents % 100;
                // First try exact cent suffix match (standard whole-dollar units like $5.01, $10.01)
                if (unitCents % 100 === 0) {
                    option = options.find(o => o.centCode === suffix) || null;
                    if (option) {
                        matchedVia = 'cent_code';
                        baseCents = totalCents - option.centCode;
                    }
                } else {
                    // Fractional unit (e.g. $2.50 + .01 = $2.51): check if subtracting an option's centCode aligns cleanly
                    option = options.find(o => totalCents > o.centCode && ((totalCents - o.centCode) % unitCents === 0)) || null;
                    if (!option) {
                        option = options.find(o => o.centCode === suffix) || null;
                    }
                    if (option) {
                        matchedVia = 'cent_code';
                        baseCents = totalCents - option.centCode;
                    }
                }
            }

            if (!option && (dCfg.routingMode === 'cent_or_message' || dCfg.routingMode === 'message_only')) {
                option = matchOptionByMessage(options, ev.message);
                if (option) {
                    matchedVia = 'message';
                    baseCents = totalCents;
                }
            }

            if (!option) {
                return {
                    matched: false,
                    reason: 'unmatched_code',
                    type,
                    amount,
                    centSuffix: totalCents % 100,
                    user: ev.user,
                    message: ev.message
                };
            }

            if (baseCents < minCents) {
                return {
                    matched: false,
                    reason: 'below_min_amount',
                    type,
                    amount,
                    optionId: option.id,
                    optionTitle: option.title,
                    minAmount: minCents / 100,
                    user: ev.user
                };
            }

            const policy = dCfg.multiplePolicy || 'strict_multiple';
            let votes = 0;
            if (policy === 'strict_multiple') {
                if (unitCents <= 0 || baseCents < unitCents || (baseCents % unitCents) !== 0) {
                    return {
                        matched: false,
                        reason: 'non_multiple',
                        type,
                        amount,
                        baseAmount: baseCents / 100,
                        unitAmount: unitCents / 100,
                        optionId: option.id,
                        optionTitle: option.title,
                        user: ev.user,
                        message: ev.message
                    };
                }
                votes = baseCents / unitCents;
            } else if (policy === 'floor') {
                votes = unitCents > 0 ? Math.floor(baseCents / unitCents) : 0;
                if (votes <= 0) {
                    return { matched: false, reason: 'below_unit', type, amount, optionId: option.id, optionTitle: option.title, user: ev.user };
                }
            } else if (policy === 'proportional') {
                votes = unitCents > 0 ? Number((baseCents / unitCents).toFixed(2)) : 0;
                if (votes <= 0) return { matched: false, reason: 'zero_votes', type, amount, user: ev.user };
            } else if (policy === 'flat') {
                votes = 1;
            }

            return {
                matched: true,
                type: 'donation',
                user: ev.user,
                message: ev.message,
                optionId: option.id,
                optionTitle: option.title,
                matchedVia,
                amount,
                baseAmount: baseCents / 100,
                bits: 0,
                votes,
                label: `$${amount.toFixed(2)} → ${option.title} (+${votes} vote${votes === 1 ? '' : 's'})`
            };
        }

        if (type === 'bits') {
            const bCfg = pollConfig.bits || {};
            if (!bCfg.enabled) return { matched: false, reason: 'poll_bits_disabled', type };
            const bits = Math.max(0, parseInt(ev.amount || ev.bits, 10) || 0);
            const unitBits = Math.max(1, Math.round(Number(bCfg.unitBits) || 500));
            const minBits = Math.max(0, Math.round(Number(bCfg.minBits ?? unitBits) || 0));

            if (bits <= 0) return { matched: false, reason: 'zero_bits', type };

            let option = null;
            let matchedVia = '';
            let baseBits = bits;

            if (bCfg.routingMode !== 'message_only') {
                const suffixMod = unitBits >= 100 ? 100 : (unitBits >= 10 ? 10 : 1);
                if (unitBits % suffixMod === 0) {
                    const suffix = bits % suffixMod;
                    option = options.find(o => o.bitSuffix === suffix) || null;
                    if (option) {
                        matchedVia = 'bit_suffix';
                        baseBits = bits - option.bitSuffix;
                    }
                } else {
                    option = options.find(o => bits > o.bitSuffix && ((bits - o.bitSuffix) % unitBits === 0)) || null;
                    if (option) {
                        matchedVia = 'bit_suffix';
                        baseBits = bits - option.bitSuffix;
                    }
                }
            }

            if (!option && (bCfg.routingMode === 'suffix_or_message' || bCfg.routingMode === 'message_only')) {
                option = matchOptionByMessage(options, ev.message);
                if (option) {
                    matchedVia = 'message';
                    baseBits = bits;
                }
            }

            if (!option) {
                return {
                    matched: false,
                    reason: 'unmatched_code',
                    type: 'bits',
                    bits,
                    user: ev.user,
                    message: ev.message
                };
            }

            if (baseBits < minBits) {
                return {
                    matched: false,
                    reason: 'below_min_bits',
                    type: 'bits',
                    bits,
                    optionId: option.id,
                    optionTitle: option.title,
                    minBits,
                    user: ev.user
                };
            }

            const policy = bCfg.multiplePolicy || 'strict_multiple';
            let votes = 0;
            if (policy === 'strict_multiple') {
                if (baseBits < unitBits || (baseBits % unitBits) !== 0) {
                    return {
                        matched: false,
                        reason: 'non_multiple',
                        type: 'bits',
                        bits,
                        baseBits,
                        unitBits,
                        optionId: option.id,
                        optionTitle: option.title,
                        user: ev.user,
                        message: ev.message
                    };
                }
                votes = baseBits / unitBits;
            } else if (policy === 'floor') {
                votes = Math.floor(baseBits / unitBits);
                if (votes <= 0) return { matched: false, reason: 'below_unit', type: 'bits', bits, user: ev.user };
            } else if (policy === 'proportional') {
                votes = Number((baseBits / unitBits).toFixed(2));
            } else if (policy === 'flat') {
                votes = 1;
            }

            return {
                matched: true,
                type: 'bits',
                user: ev.user,
                message: ev.message,
                optionId: option.id,
                optionTitle: option.title,
                matchedVia,
                amount: 0,
                baseAmount: 0,
                bits,
                baseBits,
                votes,
                label: `${bits} Bits → ${option.title} (+${votes} vote${votes === 1 ? '' : 's'})`
            };
        }

        return { matched: false, reason: 'not_poll_event_type', type };
    }

    /**
     * Build a PollWidget-compatible snapshot from a SubathonPoll so existing poll overlays
     * and Custom Overlay Poll elements render Subathon Polls with zero code duplication!
     */
    function toPollWidgetSnapshot(pollConfig) {
        if (!pollConfig || !Array.isArray(pollConfig.options) || pollConfig.options.length < 2) return null;
        const statusMap = { draft: 'DRAFT', open: 'ACTIVE', closed: 'COMPLETED' };
        const status = statusMap[pollConfig.status] || 'DRAFT';
        const dCfg = pollConfig.donations || {};
        const bCfg = pollConfig.bits || {};
        const displayMode = pollConfig.displayMode || 'both';
        const unit = Number(dCfg.unitAmount) || 5;
        const unitBits = Number(bCfg.unitBits) || 500;

        const hintParts = [];
        if (dCfg.enabled) {
            const firstOpt = pollConfig.options[0];
            const ex1 = formatDollarExample(unit, firstOpt.centCode, 1);
            const ex2 = formatDollarExample(unit, firstOpt.centCode, 2);
            const multNote = dCfg.multiplePolicy === 'strict_multiple' ? ` (multiples of $${unit})` : '';
            hintParts.push(`Donate ${ex1} (1 vote) / ${ex2} (2 votes)${multNote}`);
        }
        if (bCfg.enabled) {
            const firstOpt = pollConfig.options[0];
            const b1 = unitBits + firstOpt.bitSuffix;
            const b2 = unitBits * 2 + firstOpt.bitSuffix;
            hintParts.push(`Cheer ${b1} / ${b2} bits`);
        }

        return {
            id: pollConfig.id,
            source: 'subathon',
            title: pollConfig.title || 'Subathon Poll',
            status,
            duration: Number(pollConfig.durationSeconds) || 0,
            startedAt: pollConfig.startedAt,
            endedAt: pollConfig.endedAt,
            blind: Boolean(pollConfig.blind),
            displayMode,
            showCodes: pollConfig.showCodes !== false,
            subathonHint: hintParts.join(' · '),
            choices: pollConfig.options.map(opt => {
                const codeBadges = [];
                if (pollConfig.showCodes !== false) {
                    if (dCfg.enabled) codeBadges.push(formatDollarExample(unit, opt.centCode, 1));
                    if (bCfg.enabled) codeBadges.push(`${unitBits + opt.bitSuffix}b`);
                }
                const currencyParts = [];
                if ((opt.dollars || 0) > 0) currencyParts.push(`$${Number(opt.dollars).toFixed(2)}`);
                if ((opt.bits || 0) > 0) currencyParts.push(`${Math.round(opt.bits).toLocaleString()}b`);
                return {
                    id: opt.id,
                    title: opt.title,
                    color: opt.color,
                    centCode: opt.centCode,
                    bitSuffix: opt.bitSuffix,
                    codeLabel: codeBadges.join(' / '),
                    votes: Number(opt.votes) || 0,
                    dollars: Number(opt.dollars) || 0,
                    bits: Math.round(Number(opt.bits) || 0),
                    currencyText: currencyParts.join(' + ') || '$0'
                };
            })
        };
    }

    /**
     * Build structured dynamic rules model for /overlays/subathon-rules.html and Studio preview.
     */
    function buildDynamicRulesModel(config = {}, state = {}, options = {}) {
        const requestedMode = String(options.mode || 'auto').toLowerCase();
        const activeMode = config.mode === 'poll' ? 'poll' : 'timer';
        const effectiveMode = requestedMode === 'auto' ? activeMode : requestedMode;

        const timersObj = config.timers || {};
        let timerSlot = String(options.timerSlot || 'primary').toLowerCase();
        let profile = timersObj.primary || normalizeTimerProfile({
            targetTimerId: config.targetTimerId,
            rules: config.rules,
            caps: config.caps
        });
        if (timerSlot === 'secondary' && timersObj.secondary) {
            profile = timersObj.secondary;
        } else if (timerSlot !== 'primary' && timerSlot !== 'secondary') {
            if (timersObj.secondary && timersObj.secondary.targetTimerId === timerSlot) {
                profile = timersObj.secondary;
                timerSlot = 'secondary';
            } else if (timersObj.primary && timersObj.primary.targetTimerId === timerSlot) {
                profile = timersObj.primary;
                timerSlot = 'primary';
            }
        }

        const boostFactor = Number(config.activeMultiplier) > 1
            ? Number(config.activeMultiplier)
            : (config.multiplier?.active ? Math.max(1, Number(config.multiplier.factor) || 1) : 1);

        const decay = resolveDecayStage(profile, {
            sessionStartedAt: state.sessionStartedAt,
            totalTimeAddedSeconds: state.totalTimeAddedSeconds || 0,
            totalDonations: state.totalDonations || 0,
            currentRemainingSeconds: options.currentRemainingSeconds
        });

        const dr = profile.diminishingReturns || {};
        const multFor = (source) => {
            let m = boostFactor;
            if (decay.enabled) {
                if (source === 'subs' && dr.applyToSubs !== false) m *= decay.multiplier;
                if (source === 'donations' && dr.applyToDonations !== false) m *= decay.multiplier;
                if (source === 'bits' && dr.applyToBits !== false) m *= decay.multiplier;
                if (source === 'exact' && dr.applyToExact === true) m *= decay.multiplier;
            }
            return m;
        };

        const r = profile.rules || {};
        const pollSimultaneous = config.pollTimerEvents || { subs: true, follows: true, raids: true, channelPoints: true };
        const timerCards = [];
        const secondaryNoteCards = [];

        // Subs
        if (r.subs?.enabled !== false) {
            const m = multFor('subs');
            const t1 = Math.round((r.subs.tier1Seconds || 120) * m);
            const t2 = Math.round((r.subs.tier2Seconds || 0) * m);
            const t3 = Math.round((r.subs.tier3Seconds || 0) * m);
            const noteParts = [];
            if (t2 > 0) noteParts.push(`T2: ${formatDurationSeconds(t2, { signed: true })}`);
            if (t3 > 0) noteParts.push(`T3: ${formatDurationSeconds(t3, { signed: true })}`);
            if (r.subs.giftSecondsPerSub > 0) noteParts.push(`Gift: ${formatDurationSeconds(Math.round(r.subs.giftSecondsPerSub * m), { signed: true })}`);
            const card = {
                kind: 'subs',
                title: 'Tier 1 / Prime Sub',
                value: formatDurationSeconds(t1, { signed: true }),
                note: noteParts.join(' · ') || 'Per subscription',
                simultaneousInPoll: pollSimultaneous.subs !== false
            };
            timerCards.push(card);
        }

        // Donations (Timer Mode or 'both')
        if (r.donations?.enabled !== false) {
            const m = multFor('donations');
            const d = r.donations;
            if (d.pricingMode === 'tiered' && Array.isArray(d.tiers) && d.tiers.length) {
                const tierLines = d.tiers.map(t => {
                    const range = t.maxAmount !== null && t.maxAmount !== undefined
                        ? `$${t.minAmount}–$${t.maxAmount}`
                        : `$${t.minAmount}+`;
                    const eff = Math.round((t.secondsPerDollar || 0) * m);
                    return `${range}: ${formatDurationSeconds(eff, { signed: true })}/$1`;
                });
                timerCards.push({
                    kind: 'donations',
                    title: d.tierMode === 'progressive' ? 'Donations (Progressive Tiers)' : 'Donations (Tiered)',
                    value: tierLines[0],
                    note: tierLines.slice(1).join(' · ') || `Min $${Number(d.minAmount || 0).toFixed(2)}`,
                    details: tierLines,
                    simultaneousInPoll: false
                });
            } else if (d.pricingMode === 'step') {
                const eff = Math.round((d.stepSeconds || 0) * m);
                const policyNote = d.stepPolicy === 'strict_multiple' ? 'Exact multiples only' : (d.stepPolicy === 'proportional' ? 'Proportional' : 'Per full step');
                timerCards.push({
                    kind: 'donations',
                    title: `Every $${Number(d.stepUnitDollars || 5).toFixed(2)} Tip`,
                    value: formatDurationSeconds(eff, { signed: true }),
                    note: policyNote,
                    simultaneousInPoll: false
                });
            } else {
                const perDollar = Math.round((d.secondsPerDollar || 60) * m);
                timerCards.push({
                    kind: 'donations',
                    title: 'Donation / Tip',
                    value: formatDurationSeconds(perDollar, { signed: true }),
                    note: `Per $1.00${d.minAmount > 0 ? ` (min $${Number(d.minAmount).toFixed(2)})` : ''}`,
                    simultaneousInPoll: false
                });
            }

            if (d.subtract?.enabled) {
                const codeStr = formatCentsCode(d.subtract.centCode);
                const sampleAmt = d.pricingMode === 'step' ? (d.stepUnitDollars || 5) : 5;
                const sampleCalc = calculateDonationBaseSeconds(sampleAmt, d);
                const subSec = -Math.abs(Math.round((sampleCalc.rawSeconds || 0) * (d.subtract.rateMultiplier || 1) * (decay.enabled && dr.applyToDonations ? decay.multiplier : 1)));
                timerCards.push({
                    kind: 'subtract',
                    isSubtract: true,
                    title: d.subtract.label || 'Subtract Time',
                    value: `End in ${codeStr}`,
                    note: `e.g. ${formatDollarExample(sampleAmt, d.subtract.centCode)} → ${formatDurationSeconds(subSec, { signed: true })}`,
                    simultaneousInPoll: false
                });
            }

            if (Array.isArray(d.exactAmounts)) {
                const em = multFor('exact');
                for (const ea of d.exactAmounts) {
                    const eaSec = ea.seconds < 0 ? ea.seconds : Math.round(ea.seconds * em);
                    timerCards.push({
                        kind: eaSec < 0 ? 'subtract' : 'exact',
                        isSubtract: eaSec < 0,
                        title: `$${Number(ea.amount).toFixed(2)} Exact`,
                        value: formatDurationSeconds(eaSec, { signed: true }),
                        note: ea.label || (eaSec < 0 ? 'Subtracts time' : 'Exact bonus'),
                        simultaneousInPoll: false
                    });
                }
            }
        }

        // Bits
        if (r.bits?.enabled !== false) {
            const m = multFor('bits');
            const b = r.bits;
            if (b.pricingMode === 'tiered' && Array.isArray(b.tiers) && b.tiers.length) {
                const tierLines = b.tiers.map(t => {
                    const range = t.maxBits !== null && t.maxBits !== undefined ? `${t.minBits}–${t.maxBits}b` : `${t.minBits}+b`;
                    return `${range}: ${formatDurationSeconds(Math.round((t.secondsPer100Bits || 0) * m), { signed: true })}/100b`;
                });
                timerCards.push({
                    kind: 'bits',
                    title: 'Cheer Bits (Tiered)',
                    value: tierLines[0],
                    note: tierLines.slice(1).join(' · ') || `Min ${b.minBits} bits`,
                    details: tierLines,
                    simultaneousInPoll: false
                });
            } else if (b.pricingMode === 'step') {
                timerCards.push({
                    kind: 'bits',
                    title: `Every ${b.stepUnitBits || 500} Bits`,
                    value: formatDurationSeconds(Math.round((b.stepSeconds || 0) * m), { signed: true }),
                    note: b.stepPolicy === 'strict_multiple' ? 'Exact multiples only' : 'Per full step',
                    simultaneousInPoll: false
                });
            } else {
                timerCards.push({
                    kind: 'bits',
                    title: 'Cheer Bits',
                    value: formatDurationSeconds(Math.round((b.secondsPer100Bits || 30) * m), { signed: true }),
                    note: `Per 100 bits${b.minBits > 0 ? ` (min ${b.minBits})` : ''}`,
                    simultaneousInPoll: false
                });
            }
            if (b.subtract?.enabled) {
                timerCards.push({
                    kind: 'subtract',
                    isSubtract: true,
                    title: `${b.subtract.label || 'Subtract Time'} (Bits)`,
                    value: `End in ${String(b.subtract.bitSuffix).padStart(2, '0')} bits`,
                    note: `e.g. ${500 + b.subtract.bitSuffix} bits subtracts time`,
                    simultaneousInPoll: false
                });
            }
        }

        // Follows
        if (r.follows?.enabled) {
            const followSec = Math.round((r.follows.seconds || 15) * boostFactor);
            timerCards.push({
                kind: 'follows',
                title: 'New Follow',
                value: formatDurationSeconds(followSec, { signed: true }),
                note: r.follows.maxPerHour > 0 ? `Up to ${r.follows.maxPerHour}/hr` : 'Per follow',
                simultaneousInPoll: pollSimultaneous.follows !== false
            });
        }

        // Raids
        if (r.raids?.enabled) {
            const baseSec = Math.round((r.raids.baseSeconds || 30) * boostFactor);
            const perViewer = Math.round((r.raids.secondsPerViewer || 2) * boostFactor);
            timerCards.push({
                kind: 'raids',
                title: 'Incoming Raid',
                value: formatDurationSeconds(baseSec, { signed: true }),
                note: `+${formatDurationSeconds(perViewer)} per raider${r.raids.minViewers > 1 ? ` (${r.raids.minViewers}+ viewers)` : ''}`,
                simultaneousInPoll: pollSimultaneous.raids !== false
            });
        }

        // Channel Points
        if (r.channelPoints?.enabled && Array.isArray(r.channelPoints.rewards)) {
            for (const rw of r.channelPoints.rewards) {
                const sec = rw.seconds < 0 ? rw.seconds : Math.round(rw.seconds * boostFactor);
                timerCards.push({
                    kind: sec < 0 ? 'subtract' : 'channel_points',
                    isSubtract: sec < 0,
                    title: rw.rewardTitle,
                    value: formatDurationSeconds(sec, { signed: true }),
                    note: 'Channel Points',
                    simultaneousInPoll: pollSimultaneous.channelPoints !== false
                });
            }
        }

        // Caps note
        const caps = profile.caps || {};
        const capNotes = [];
        if (caps.maxRemainingSeconds > 0) capNotes.push(`Max timer: ${formatDurationSeconds(caps.maxRemainingSeconds)}`);
        if (caps.minRemainingSeconds > 0) capNotes.push(`Min floor: ${formatDurationSeconds(caps.minRemainingSeconds)}`);
        if (caps.maxTotalAddedSeconds > 0) capNotes.push(`Max added: ${formatDurationSeconds(caps.maxTotalAddedSeconds)}`);

        // Poll Rules section
        const poll = config.poll || null;
        const pollCards = [];
        let pollHowTo = '';
        if (poll && Array.isArray(poll.options) && poll.options.length >= 2) {
            const dCfg = poll.donations || {};
            const bCfg = poll.bits || {};
            const unit = Number(dCfg.unitAmount) || 5;
            const unitBits = Number(bCfg.unitBits) || 500;
            const ruleBits = [];
            if (dCfg.enabled) {
                const multText = dCfg.multiplePolicy === 'strict_multiple'
                    ? `Exact multiples of $${unit.toFixed(2)} + code`
                    : dCfg.multiplePolicy === 'floor'
                        ? `Every $${unit.toFixed(2)} + code = 1 vote`
                        : dCfg.multiplePolicy === 'flat'
                            ? `$${Number(dCfg.minAmount || unit).toFixed(2)}+ with code = 1 vote`
                            : `Every dollar + code counts toward total`;
                ruleBits.push(multText);
            }
            if (bCfg.enabled) {
                ruleBits.push(`${unitBits} bits + code = 1 vote`);
            }
            pollHowTo = ruleBits.join(' · ');

            for (const opt of poll.options) {
                const codes = [];
                const examples = [];
                if (dCfg.enabled) {
                    const ex1 = formatDollarExample(unit, opt.centCode, 1);
                    const ex2 = formatDollarExample(unit, opt.centCode, 2);
                    codes.push(ex1);
                    examples.push(`${ex1} = 1 vote · ${ex2} = 2 votes`);
                }
                if (bCfg.enabled) {
                    const b1 = unitBits + opt.bitSuffix;
                    const b2 = unitBits * 2 + opt.bitSuffix;
                    codes.push(`${b1} bits`);
                    examples.push(`${b1} / ${b2} bits`);
                }
                pollCards.push({
                    kind: 'poll_option',
                    optionId: opt.id,
                    title: opt.title,
                    color: opt.color,
                    value: codes.join(' / '),
                    note: examples.join('  |  '),
                    votes: Number(opt.votes) || 0,
                    dollars: Number(opt.dollars) || 0,
                    bits: Math.round(Number(opt.bits) || 0)
                });
            }
        }

        const simultaneousTimerCards = timerCards.filter(c => c.simultaneousInPoll);

        return {
            activeMode,
            effectiveMode,
            timerSlot,
            timerLabel: profile.label || 'Subathon Timer',
            targetTimerId: profile.targetTimerId || 'subathon',
            boostFactor,
            boostActive: boostFactor > 1,
            decay,
            capNotes,
            timerCards,
            poll: poll ? {
                id: poll.id,
                title: poll.title,
                status: poll.status,
                howTo: pollHowTo,
                cards: pollCards
            } : null,
            simultaneousTimerCards,
            secondaryNoteCards
        };
    }

    return {
        DEFAULT_DONATION_TIERS,
        DEFAULT_BIT_TIERS,
        DEFAULT_DECAY_STAGES,
        DEFAULT_TIMER_PROFILE,
        DEFAULT_SECONDARY_TIMER_PROFILE,
        DEFAULT_POLL_OPTIONS_COLORS,
        DEFAULT_SUBATHON_POLL,
        cloneJson,
        toCents,
        formatCentsCode,
        formatDollarExample,
        formatDurationSeconds,
        normalizeDonationTiers,
        normalizeBitTiers,
        normalizeDecayStages,
        normalizeTimerProfile,
        normalizeSubathonPoll,
        resolveDecayStage,
        calculateDonationBaseSeconds,
        calculateBitsBaseSeconds,
        normalizeEvent,
        evaluateTimerEvent,
        evaluatePollEvent,
        toPollWidgetSnapshot,
        buildDynamicRulesModel
    };
}));
