'use strict';

const SubathonMath = require('../../public/js/subathon-math');

const DEFAULT_SUBATHON_POLL_PRESETS = [
    {
        id: 'preset-next-game',
        name: 'Next Game ($5.01 / $5.02)',
        title: 'Which Game Should We Play Next?',
        displayMode: 'both',
        donations: { enabled: true, unitAmount: 5, multiplePolicy: 'strict_multiple', minAmount: 5, routingMode: 'cent_code' },
        bits: { enabled: true, unitBits: 500, multiplePolicy: 'strict_multiple', minBits: 500, routingMode: 'bit_suffix' },
        options: [
            { id: 'opt-1', title: 'Mario Party', color: '#3b82f6', centCode: 1, bitSuffix: 1 },
            { id: 'opt-2', title: 'Zelda Randomizer', color: '#10b981', centCode: 2, bitSuffix: 2 },
            { id: 'opt-3', title: 'Viewer Choice Chaos', color: '#ec4899', centCode: 3, bitSuffix: 3 }
        ]
    },
    {
        id: 'preset-challenge',
        name: 'Save vs Kill ($1.01 / $1.02 Bid War)',
        title: 'Save or Kill the Animals?',
        displayMode: 'currency',
        donations: { enabled: true, unitAmount: 1, multiplePolicy: 'proportional', minAmount: 1, routingMode: 'cent_code' },
        bits: { enabled: true, unitBits: 100, multiplePolicy: 'proportional', minBits: 100, routingMode: 'bit_suffix' },
        options: [
            { id: 'opt-save', title: 'SAVE', color: '#10b981', centCode: 1, bitSuffix: 1 },
            { id: 'opt-kill', title: 'KILL', color: '#f43f5e', centCode: 2, bitSuffix: 2 }
        ]
    }
];

function createSubathonPollController({
    getStore,
    saveStore,
    onPollChanged = () => {}
}) {
    let closeTimer = null;

    function ensurePollData() {
        const store = getStore();
        if (!store.config.poll) {
            store.config.poll = SubathonMath.cloneJson(SubathonMath.DEFAULT_SUBATHON_POLL);
        }
        if (!Array.isArray(store.config.pollPresets)) {
            store.config.pollPresets = SubathonMath.cloneJson(DEFAULT_SUBATHON_POLL_PRESETS);
        }
        if (!Array.isArray(store.state.pollLedger)) store.state.pollLedger = [];
        if (!Array.isArray(store.state.unassignedInbox)) store.state.unassignedInbox = [];
        if (!Array.isArray(store.state.pollHistory)) store.state.pollHistory = [];
        return store;
    }

    function clearCloseTimer() {
        if (closeTimer) {
            clearTimeout(closeTimer);
            closeTimer = null;
        }
    }

    function scheduleAutoCloseIfNeeded() {
        clearCloseTimer();
        const store = ensurePollData();
        const poll = store.config.poll;
        if (poll.status !== 'open' || !poll.durationSeconds || !poll.startedAt) return;
        const startMs = Date.parse(poll.startedAt);
        if (!Number.isFinite(startMs)) return;
        const remainingMs = (startMs + poll.durationSeconds * 1000) - Date.now();
        if (remainingMs <= 0) {
            closePoll();
            return;
        }
        closeTimer = setTimeout(() => {
            closeTimer = null;
            closePoll();
        }, Math.min(remainingMs, 2147483647));
        closeTimer.unref?.();
    }

    function getPollSnapshot() {
        const store = ensurePollData();
        return SubathonMath.cloneJson(store.config.poll);
    }

    function getWidgetSnapshot() {
        const store = ensurePollData();
        return SubathonMath.toPollWidgetSnapshot(store.config.poll);
    }

    function updatePoll(patch = {}) {
        const store = ensurePollData();
        const current = store.config.poll;
        const merged = {
            ...current,
            ...patch,
            donations: { ...(current.donations || {}), ...(patch.donations || {}) },
            bits: { ...(current.bits || {}), ...(patch.bits || {}) }
        };
        // Preserve existing tallies when editing option labels/codes on an active poll unless reset explicitly
        if (Array.isArray(patch.options)) {
            const byId = new Map((current.options || []).map(o => [o.id, o]));
            merged.options = patch.options.map(opt => {
                const prev = opt?.id ? byId.get(opt.id) : null;
                if (!prev || patch.resetVotes) return opt;
                return {
                    ...prev,
                    ...opt,
                    votes: opt.votes !== undefined ? opt.votes : prev.votes,
                    dollars: opt.dollars !== undefined ? opt.dollars : prev.dollars,
                    bits: opt.bits !== undefined ? opt.bits : prev.bits,
                    entriesCount: opt.entriesCount !== undefined ? opt.entriesCount : prev.entriesCount
                };
            });
        }
        store.config.poll = SubathonMath.normalizeSubathonPoll(merged, current);
        saveStore();
        scheduleAutoCloseIfNeeded();
        onPollChanged();
        return getPollSnapshot();
    }

    function openPoll(overrides = {}) {
        const store = ensurePollData();
        if (overrides && Object.keys(overrides).length > 0) {
            updatePoll(overrides);
        }
        const poll = store.config.poll;
        if (poll.status === 'closed' || overrides.resetVotes) {
            poll.id = `subathon-poll-${Date.now().toString(36)}`;
            poll.options.forEach(o => { o.votes = 0; o.dollars = 0; o.bits = 0; o.entriesCount = 0; });
            store.state.pollLedger = [];
        }
        poll.status = 'open';
        poll.startedAt = new Date().toISOString();
        poll.endedAt = null;
        saveStore();
        scheduleAutoCloseIfNeeded();
        onPollChanged();
        return getPollSnapshot();
    }

    function closePoll() {
        const store = ensurePollData();
        clearCloseTimer();
        const poll = store.config.poll;
        if (poll.status === 'closed') return getPollSnapshot();
        poll.status = 'closed';
        poll.endedAt = new Date().toISOString();

        const totalVotes = poll.options.reduce((s, o) => s + (Number(o.votes) || 0), 0);
        const totalDollars = poll.options.reduce((s, o) => s + (Number(o.dollars) || 0), 0);
        const totalBits = poll.options.reduce((s, o) => s + (Number(o.bits) || 0), 0);
        const maxVotes = Math.max(0, ...poll.options.map(o => Number(o.votes) || 0));
        const winners = maxVotes > 0 ? poll.options.filter(o => (Number(o.votes) || 0) === maxVotes).map(o => o.title) : [];

        // Archive snapshot to pollHistory
        const archiveEntry = {
            id: poll.id,
            title: poll.title,
            startedAt: poll.startedAt,
            endedAt: poll.endedAt,
            displayMode: poll.displayMode,
            totalVotes: Number(totalVotes.toFixed(2)),
            totalDollars: Number(totalDollars.toFixed(2)),
            totalBits,
            winners,
            options: SubathonMath.cloneJson(poll.options),
            ledger: SubathonMath.cloneJson(store.state.pollLedger.slice(0, 200))
        };
        store.state.pollHistory.unshift(archiveEntry);
        if (store.state.pollHistory.length > 50) store.state.pollHistory.pop();

        saveStore();
        onPollChanged();
        return getPollSnapshot();
    }

    function resetPoll() {
        const store = ensurePollData();
        clearCloseTimer();
        const poll = store.config.poll;
        poll.id = `subathon-poll-${Date.now().toString(36)}`;
        poll.status = 'draft';
        poll.startedAt = null;
        poll.endedAt = null;
        poll.options.forEach(o => { o.votes = 0; o.dollars = 0; o.bits = 0; o.entriesCount = 0; });
        store.state.pollLedger = [];
        saveStore();
        onPollChanged();
        return getPollSnapshot();
    }

    function recordVoteToOption({ optionId, votes, amount = 0, bits = 0, user = 'Anonymous', type = 'manual', message = '', matchedVia = 'manual' }) {
        const store = ensurePollData();
        const poll = store.config.poll;
        const opt = poll.options.find(o => o.id === optionId);
        if (!opt) throw new Error(`Poll option not found: ${optionId}`);

        const numericVotes = Number(Number(votes).toFixed(2));
        if (!Number.isFinite(numericVotes) || numericVotes <= 0) {
            throw new Error('Vote count must be positive');
        }
        const numericAmount = Number((Number(amount) || 0).toFixed(2));
        const numericBits = Math.max(0, Math.round(Number(bits) || 0));

        opt.votes = Number(((Number(opt.votes) || 0) + numericVotes).toFixed(2));
        opt.dollars = Number(((Number(opt.dollars) || 0) + numericAmount).toFixed(2));
        opt.bits = (Number(opt.bits) || 0) + numericBits;
        opt.entriesCount = (Number(opt.entriesCount) || 0) + 1;

        const entry = {
            id: `spv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            timestamp: new Date().toISOString(),
            pollId: poll.id,
            type,
            user: String(user || 'Anonymous').trim() || 'Anonymous',
            optionId: opt.id,
            optionTitle: opt.title,
            votes: numericVotes,
            amount: numericAmount,
            bits: numericBits,
            matchedVia,
            message: String(message || '').slice(0, 240),
            undoable: true
        };
        store.state.pollLedger.unshift(entry);
        if (store.state.pollLedger.length > 250) store.state.pollLedger.pop();

        saveStore();
        onPollChanged();
        return { ok: true, entry, poll: getPollSnapshot() };
    }

    function processPollEvent(rawEvent) {
        const store = ensurePollData();
        const poll = store.config.poll;
        if (poll.status !== 'open') {
            return { applied: false, reason: 'poll_not_open', status: poll.status };
        }

        const evalRes = SubathonMath.evaluatePollEvent(poll, rawEvent);
        if (evalRes.matched) {
            const applied = recordVoteToOption({
                optionId: evalRes.optionId,
                votes: evalRes.votes,
                amount: evalRes.amount || 0,
                bits: evalRes.bits || 0,
                user: evalRes.user,
                type: evalRes.type,
                message: evalRes.message,
                matchedVia: evalRes.matchedVia
            });
            return {
                applied: true,
                target: 'poll',
                evaluation: evalRes,
                entry: applied.entry,
                poll: applied.poll
            };
        }

        // Handle unmatched / non-multiple donation or bits event according to unmatchedPolicy
        const isUnmatchedMoney = (evalRes.type === 'donation' || evalRes.type === 'bits')
            && ['unmatched_code', 'non_multiple', 'below_min_amount', 'below_min_bits', 'below_unit'].includes(evalRes.reason);

        if (isUnmatchedMoney && poll.unmatchedPolicy === 'inbox') {
            const ev = SubathonMath.normalizeEvent(rawEvent);
            const inboxItem = {
                id: `sbu-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                timestamp: new Date().toISOString(),
                type: ev.type,
                user: ev.user,
                amount: ev.type === 'donation' ? Number((parseFloat(ev.amount) || 0).toFixed(2)) : 0,
                bits: ev.type === 'bits' ? Math.max(0, parseInt(ev.amount || ev.bits, 10) || 0) : 0,
                message: ev.message || '',
                reason: evalRes.reason,
                suggestedOptionId: evalRes.optionId || null
            };
            store.state.unassignedInbox.unshift(inboxItem);
            if (store.state.unassignedInbox.length > 100) store.state.unassignedInbox.pop();
            saveStore();
            onPollChanged();
            return { applied: false, queuedToInbox: true, reason: evalRes.reason, inboxItem };
        }

        return {
            applied: false,
            reason: evalRes.reason,
            fallbackToTimer: isUnmatchedMoney && poll.unmatchedPolicy === 'timer',
            evaluation: evalRes
        };
    }

    function undoVote(entryId) {
        const store = ensurePollData();
        const entry = entryId
            ? store.state.pollLedger.find(e => e.id === entryId && e.undoable)
            : store.state.pollLedger.find(e => e.undoable);
        if (!entry) throw new Error('No undoable poll vote found');

        const opt = store.config.poll.options.find(o => o.id === entry.optionId);
        if (opt) {
            opt.votes = Math.max(0, Number(((Number(opt.votes) || 0) - entry.votes).toFixed(2)));
            opt.dollars = Math.max(0, Number(((Number(opt.dollars) || 0) - entry.amount).toFixed(2)));
            opt.bits = Math.max(0, (Number(opt.bits) || 0) - entry.bits);
            opt.entriesCount = Math.max(0, (Number(opt.entriesCount) || 0) - 1);
        }
        entry.undoable = false;
        entry.undone = true;
        saveStore();
        onPollChanged();
        return { ok: true, undone: entry, poll: getPollSnapshot() };
    }

    function assignUnassigned(inboxId, optionId, { votes } = {}) {
        const store = ensurePollData();
        const idx = store.state.unassignedInbox.findIndex(i => i.id === inboxId);
        if (idx < 0) throw new Error('Unassigned entry not found');
        const item = store.state.unassignedInbox[idx];
        const poll = store.config.poll;

        let computedVotes = Number(votes);
        if (!Number.isFinite(computedVotes) || computedVotes <= 0) {
            if (item.type === 'donation') {
                const unit = Math.max(0.01, Number(poll.donations?.unitAmount) || 5);
                computedVotes = Math.max(1, Math.floor(item.amount / unit));
            } else if (item.type === 'bits') {
                const unit = Math.max(1, Number(poll.bits?.unitBits) || 500);
                computedVotes = Math.max(1, Math.floor(item.bits / unit));
            } else {
                computedVotes = 1;
            }
        }

        const res = recordVoteToOption({
            optionId,
            votes: computedVotes,
            amount: item.amount,
            bits: item.bits,
            user: item.user,
            type: item.type,
            message: item.message,
            matchedVia: 'operator_assigned'
        });

        store.state.unassignedInbox.splice(idx, 1);
        saveStore();
        onPollChanged();
        return { ok: true, entry: res.entry, poll: res.poll };
    }

    function dismissUnassigned(inboxId) {
        const store = ensurePollData();
        const idx = store.state.unassignedInbox.findIndex(i => i.id === inboxId);
        if (idx < 0) throw new Error('Unassigned entry not found');
        const [removed] = store.state.unassignedInbox.splice(idx, 1);
        saveStore();
        onPollChanged();
        return { ok: true, removed };
    }

    function savePreset(preset = {}) {
        const store = ensurePollData();
        const id = String(preset.id || `preset-${Date.now().toString(36)}`).slice(0, 60);
        const normalized = SubathonMath.normalizeSubathonPoll(preset);
        const entry = {
            id,
            name: String(preset.name || normalized.title || 'Saved Preset').slice(0, 80),
            title: normalized.title,
            displayMode: normalized.displayMode,
            durationSeconds: normalized.durationSeconds,
            donations: normalized.donations,
            bits: normalized.bits,
            options: normalized.options.map(o => ({
                id: o.id, title: o.title, color: o.color, centCode: o.centCode, bitSuffix: o.bitSuffix, keywords: o.keywords
            }))
        };
        const idx = store.config.pollPresets.findIndex(p => p.id === id);
        if (idx >= 0) store.config.pollPresets[idx] = entry;
        else store.config.pollPresets.push(entry);
        saveStore();
        onPollChanged();
        return entry;
    }

    function deletePreset(id) {
        const store = ensurePollData();
        store.config.pollPresets = store.config.pollPresets.filter(p => p.id !== id);
        saveStore();
        onPollChanged();
        return { ok: true };
    }

    function exportHistoryCsv(historyId) {
        const store = ensurePollData();
        const escCsv = (val) => {
            const s = String(val ?? '');
            return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        };
        if (historyId) {
            const item = store.state.pollHistory.find(h => h.id === historyId);
            if (!item) return null;
            const rows = [['Timestamp', 'User', 'Type', 'Amount ($)', 'Bits', 'Option', 'Votes', 'Matched Via', 'Message']];
            for (const e of (item.ledger || [])) {
                rows.push([e.timestamp, e.user, e.type, e.amount, e.bits, e.optionTitle, e.votes, e.matchedVia, e.message]);
            }
            return rows.map(r => r.map(escCsv).join(',')).join('\n');
        }
        const rows = [['Poll ID', 'Title', 'Started', 'Ended', 'Winners', 'Total Votes', 'Total Dollars', 'Total Bits']];
        for (const h of (store.state.pollHistory || [])) {
            rows.push([h.id, h.title, h.startedAt || '', h.endedAt || '', (h.winners || []).join(' / '), h.totalVotes, h.totalDollars, h.totalBits]);
        }
        return rows.map(r => r.map(escCsv).join(',')).join('\n');
    }

    return {
        DEFAULT_SUBATHON_POLL_PRESETS,
        scheduleAutoCloseIfNeeded,
        clearCloseTimer,
        getPollSnapshot,
        getWidgetSnapshot,
        updatePoll,
        openPoll,
        closePoll,
        resetPoll,
        recordVoteToOption,
        processPollEvent,
        undoVote,
        assignUnassigned,
        dismissUnassigned,
        savePreset,
        deletePreset,
        exportHistoryCsv
    };
}

module.exports = {
    DEFAULT_SUBATHON_POLL_PRESETS,
    createSubathonPollController
};
