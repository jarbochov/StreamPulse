'use strict';

// Native StreamPulse Poll Engine: manages live multi-platform chat polls,
// voting rules, timers, tournament brackets, overlay takeovers, and victory celebrations.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DEFAULT_PRESETS = [
    {
        id: 'game-of-night',
        title: 'Game of the Night',
        choices: ['Option A', 'Option B', 'Option C'],
        duration: 60,
        blind: true,
        keywordVoting: true,
        subMultiplier: 1
    },
    {
        id: 'next-game',
        title: 'Which game should we play next?',
        choices: ['Zelda: Tears of the Kingdom', 'Elden Ring', 'Metroid Prime'],
        duration: 120,
        blind: false,
        keywordVoting: true,
        subMultiplier: 2
    },
    {
        id: 'channel-challenge',
        title: 'Channel Challenge: Attempt Hardcore Run?',
        choices: ['Accept the Challenge!', 'No, Stay Safe!'],
        duration: 60,
        blind: false,
        keywordVoting: true,
        subMultiplier: 1
    }
];

const DEFAULT_TOURNAMENT_PRESETS = [
    {
        id: 'tp-8p-single-bo3',
        name: '8-Player Single Elimination (Bo3)',
        title: 'Community Championship (8 Players)',
        format: 'single',
        progressionMode: 'manual',
        scoringType: 'bestOf',
        bestOf: 3,
        matchDuration: 120,
        entrants: ['Apex', 'Blaze', 'Cipher', 'Drift', 'Echo', 'Frost', 'Ghost', 'Helix']
    },
    {
        id: 'tp-16p-single-bo3',
        name: '16-Player Single Elimination',
        title: 'Stream Invitational (16 Players)',
        format: 'single',
        progressionMode: 'manual',
        scoringType: 'bestOf',
        bestOf: 3,
        matchDuration: 120,
        entrants: [
            'Seed 1 - Alpha', 'Seed 2 - Bravo', 'Seed 3 - Charlie', 'Seed 4 - Delta',
            'Seed 5 - Echo', 'Seed 6 - Foxtrot', 'Seed 7 - Golf', 'Seed 8 - Hotel',
            'Seed 9 - India', 'Seed 10 - Juliet', 'Seed 11 - Kilo', 'Seed 12 - Lima',
            'Seed 13 - Mike', 'Seed 14 - November', 'Seed 15 - Oscar', 'Seed 16 - Papa'
        ]
    },
    {
        id: 'tp-8p-double-bo3',
        name: '8-Player Double Elimination',
        title: 'Double Elimination Major (8 Players)',
        format: 'double',
        progressionMode: 'manual',
        scoringType: 'bestOf',
        bestOf: 3,
        matchDuration: 120,
        entrants: ['Shadow', 'Viper', 'Phoenix', 'Titan', 'Rogue', 'Raven', 'Saber', 'Nova']
    },
    {
        id: 'tp-6p-single-bye',
        name: '6-Player Single Elimination (2 BYEs)',
        title: '6-Player Showdown (Top 2 BYE)',
        format: 'single',
        progressionMode: 'manual',
        scoringType: 'bestOf',
        bestOf: 3,
        matchDuration: 120,
        entrants: ['Seed 1 (BYE)', 'Seed 2 (BYE)', 'Challenger 3', 'Challenger 4', 'Challenger 5', 'Challenger 6']
    },
    {
        id: 'tp-5p-round-robin',
        name: '5-Player Round Robin (All vs All)',
        title: 'Round Robin League (5 Players)',
        format: 'roundRobin',
        progressionMode: 'manual',
        scoringType: 'points',
        bestOf: 1,
        matchDuration: 90,
        entrants: ['Aces', 'Kings', 'Queens', 'Jacks', 'Jokers']
    },
    {
        id: 'tp-4p-quick-bo5',
        name: '4-Player Final Four (Bo5)',
        title: 'Final Four Showdown',
        format: 'single',
        progressionMode: 'manual',
        scoringType: 'bestOf',
        bestOf: 5,
        matchDuration: 180,
        entrants: ['Player 1', 'Player 2', 'Player 3', 'Player 4']
    }
];

// --- Tournament Entrant Parsing (Supports Tags and Custom Hex Colors) ---
function parseEntrant(item) {
    if (!item) return null;
    if (typeof item === 'object') {
        const name = String(item.name || '').trim();
        const tag = String(item.tag || '').trim();
        const color = String(item.color || '').trim();
        return name ? { name, tag, ...(color ? { color } : {}) } : null;
    }
    let raw = String(item).trim();
    if (!raw) return null;

    // Extract trailing or bracketed hex color code e.g. #ef4444
    let extractedColor = '';
    const colorMatch = raw.match(/(?:^|\s+)#([0-9a-fA-F]{3,8})(?:\s*)$/);
    if (colorMatch) {
        extractedColor = '#' + colorMatch[1];
        raw = raw.slice(0, colorMatch.index).trim();
    }

    // Pattern 1: Name [Tag] e.g. Daigo [Ryu] or Chrono Trigger [#ef4444]
    let m = raw.match(/^(.*?)\s*\[(.*?)\]$/);
    if (m && m[1].trim()) {
        const tagVal = m[2].trim();
        if (!extractedColor && /^#[0-9a-fA-F]{3,8}$/.test(tagVal)) {
            return { name: m[1].trim(), tag: '', color: tagVal };
        }
        return { name: m[1].trim(), tag: tagVal, ...(extractedColor ? { color: extractedColor } : {}) };
    }

    // Pattern 2: Tag | Name e.g. FOX | SonicFox or #ef4444 | Chrono Trigger
    m = raw.match(/^(.*?)\s*\|\s*(.*)$/);
    if (m && m[1].trim() && m[2].trim()) {
        const tagVal = m[1].trim();
        if (!extractedColor && /^#[0-9a-fA-F]{3,8}$/.test(tagVal)) {
            return { name: m[2].trim(), tag: '', color: tagVal };
        }
        return { name: m[2].trim(), tag: tagVal, ...(extractedColor ? { color: extractedColor } : {}) };
    }

    // Pattern 3: Name (Tag) e.g. Tokido (Ken) or Chrono Trigger (#ef4444)
    m = raw.match(/^(.*?)\s*\((.*?)\)$/);
    if (m && m[1].trim()) {
        const tagVal = m[2].trim();
        if (!extractedColor && /^#[0-9a-fA-F]{3,8}$/.test(tagVal)) {
            return { name: m[1].trim(), tag: '', color: tagVal };
        }
        return { name: m[1].trim(), tag: tagVal, ...(extractedColor ? { color: extractedColor } : {}) };
    }

    // Pattern 4: Name, Tag e.g. MenaRD, Zangief
    m = raw.match(/^(.*?)\s*,\s*(.*?)$/);
    if (m && m[1].trim()) {
        return { name: m[1].trim(), tag: m[2].trim(), ...(extractedColor ? { color: extractedColor } : {}) };
    }

    return { name: raw, tag: '', ...(extractedColor ? { color: extractedColor } : {}) };
}

function createPollService({
    dataDir,
    broadcastToOverlays = () => {},
    onTakeover = () => {},
    onAlert = () => {},
    getTwitchPoll = () => null,
    chatbotAnnouncer = null,
    log = console.log,
    error = console.error
}) {
    const filePath = path.join(dataDir, 'polls.json');
    let activePoll = null;
    let pollHistory = [];
    let savedPresets = [...DEFAULT_PRESETS];
    let activeTournament = null;
    let tournamentHistory = [];
    let tournamentPresets = [...DEFAULT_TOURNAMENT_PRESETS];
    let tournamentDrafts = [];
    let activePollTournament = null;
    let pollTournamentHistory = [];
    let pollTournamentPresets = [];
    let pollTimer = null;
    let voters = new Map(); // userId -> { choiceId, weight }

    // Each save serializes the full history, so a burst of chat votes shares one write per second.
    let voteSaveTimer = null;

    // Load persisted state and history
    function load() {
        cancelVoteSave();
        try {
            if (fs.existsSync(filePath)) {
                const raw = fs.readFileSync(filePath, 'utf8');
                const data = JSON.parse(raw);
                if (Array.isArray(data.history)) {
                    pollHistory = data.history.slice(0, 200);
                }
                if (Array.isArray(data.presets) && data.presets.length > 0) {
                    savedPresets = data.presets;
                }
                if (data.tournament) {
                    if (data.tournament.isPoll && !data.pollTournament) {
                        activePollTournament = data.tournament;
                    } else {
                        activeTournament = data.tournament;
                    }
                } else {
                    activeTournament = null;
                }
                if (Array.isArray(data.tournamentHistory)) {
                    tournamentHistory = data.tournamentHistory.slice(0, 30);
                }
                if (Array.isArray(data.tournamentPresets)) {
                    tournamentPresets = data.tournamentPresets;
                }
                if (Array.isArray(data.tournamentDrafts)) {
                    tournamentDrafts = data.tournamentDrafts.slice(0, 30);
                }
                if (data.pollTournament) {
                    activePollTournament = data.pollTournament;
                } else if (!data.tournament || !data.tournament.isPoll) {
                    activePollTournament = null;
                }
                if (Array.isArray(data.pollTournamentHistory)) {
                    pollTournamentHistory = data.pollTournamentHistory.slice(0, 30);
                }
                if (Array.isArray(data.pollTournamentPresets)) {
                    pollTournamentPresets = data.pollTournamentPresets.slice(0, 100);
                }
                if (data.active && data.active.status === 'ACTIVE') {
                    activePoll = data.active;
                    if (Array.isArray(data.voters)) {
                        voters = new Map(data.voters);
                    }
                    startTimer();
                } else {
                    activePoll = null;
                    voters = new Map();
                    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
                }
            }
        } catch (err) {
            error('[Polls] Error loading polls.json:', err.message);
        }
    }
    load();

    function cancelVoteSave() {
        clearTimeout(voteSaveTimer);
        voteSaveTimer = null;
    }

    function saveVotesSoon() {
        if (!voteSaveTimer) voteSaveTimer = setTimeout(save, 1000);
    }

    function flush() {
        if (voteSaveTimer) save();
    }

    function save({ atomic = false, throwOnError = false } = {}) {
        cancelVoteSave();
        let temporaryPath;
        try {
            const payload = {
                active: activePoll,
                voters: [...voters.entries()],
                history: pollHistory.slice(0, 200),
                presets: savedPresets,
                tournament: activeTournament,
                tournamentHistory: tournamentHistory.slice(0, 30),
                tournamentPresets,
                tournamentDrafts: tournamentDrafts.slice(0, 30),
                pollTournament: activePollTournament,
                pollTournamentHistory: pollTournamentHistory.slice(0, 30),
                pollTournamentPresets
            };
            const contents = JSON.stringify(payload, null, 2);
            if (atomic) {
                temporaryPath = `${filePath}.${crypto.randomUUID()}.tmp`;
                fs.writeFileSync(temporaryPath, contents, {
                    flag: 'wx',
                    mode: fs.existsSync(filePath) ? fs.statSync(filePath).mode & 0o777 : 0o600
                });
                fs.renameSync(temporaryPath, filePath);
            } else {
                fs.writeFileSync(filePath, contents);
            }
        } catch (err) {
            if (temporaryPath && fs.existsSync(temporaryPath)) fs.unlinkSync(temporaryPath);
            error('[Polls] Error saving polls.json:', err.message);
            if (throwOnError) throw err;
        }
    }

    function recalculateVotes() {
        if (!activePoll) return;
        const total = activePoll.choices.reduce((sum, c) => sum + (c.votes || 0), 0);
        activePoll.totalVotes = total;
        activePoll.choices.forEach(c => {
            c.percent = total > 0 ? (c.votes / total) * 100 : 0;
        });

        let maxVotes = -1;
        let winner = null;
        let isTie = false;
        for (const c of activePoll.choices) {
            if (c.votes > maxVotes) {
                maxVotes = c.votes;
                winner = c;
                isTie = false;
            } else if (c.votes === maxVotes && maxVotes > 0) {
                isTie = true;
            }
        }

        activePoll.winner = isTie ? '' : (winner?.title || '');
        activePoll.winningVotes = maxVotes > 0 ? maxVotes : 0;
        activePoll.winningPercent = winner && total > 0 && !isTie ? Math.round(winner.percent) : 0;
        activePoll.isTie = isTie;

        const linked = getLinkedTournament(activePoll);
        const match = linked?.tournament.matches.find(m => m.id === activePoll.tournamentMatchId);
        if (match?.status === 'ACTIVE') {
            if (match.entrant1 && activePoll.choices[0]) {
                match.entrant1.votes = activePoll.choices[0].votes;
                match.entrant1.percent = Math.round(activePoll.choices[0].percent);
            }
            if (match.entrant2 && activePoll.choices[1]) {
                match.entrant2.votes = activePoll.choices[1].votes;
                match.entrant2.percent = Math.round(activePoll.choices[1].percent);
            }
            if (linked.isPoll) broadcastPollTournamentUpdate();
            else broadcastTournamentUpdate();
        }
    }

    function getLinkedTournament(poll) {
        if (!poll?.tournamentMatchId) return null;
        const candidates = [
            { tournament: activePollTournament, isPoll: true },
            { tournament: activeTournament, isPoll: false }
        ].filter(({ tournament }) => tournament?.matches?.some(m => m.id === poll.tournamentMatchId));
        if (poll.tournamentId) {
            return candidates.find(({ tournament }) => tournament.id === poll.tournamentId) || null;
        }
        // Older saved polls have no tournament ID; prefer the active match with matching choices.
        return candidates.find(({ tournament }) => {
            const match = tournament.matches.find(m => m.id === poll.tournamentMatchId);
            return match.status === 'ACTIVE' && match.entrant1?.name === poll.choices?.[0]?.title &&
                match.entrant2?.name === poll.choices?.[1]?.title;
        }) || candidates.find(({ tournament }) =>
            tournament.matches.find(m => m.id === poll.tournamentMatchId)?.status === 'ACTIVE'
        ) || candidates[0] || null;
    }

    function getPublicPayload(poll = activePoll) {
        if (!poll) return null;
        const now = Date.now();
        const start = Date.parse(poll.startedAt);
        const remaining = poll.duration > 0 && Number.isFinite(start)
            ? Math.max(0, Math.ceil(poll.duration - (now - start) / 1000))
            : 0;

        const isBlindActive = poll.status === 'ACTIVE' && poll.settings?.blind;
        const sortedChoices = [...(poll.choices || [])].sort((a, b) => (b.votes || 0) - (a.votes || 0));
        const leader = (!isBlindActive && sortedChoices[0]?.votes > 0) ? sortedChoices[0].title : '';

        return {
            id: poll.id,
            active: poll.status === 'ACTIVE',
            title: poll.title,
            status: poll.status,
            leader,
            source: 'streampulse',
            duration: poll.duration,
            startedAt: poll.startedAt,
            endedAt: poll.endedAt,
            remainingSeconds: remaining,
            totalVotes: poll.totalVotes,
            uniqueVoters: Number.isFinite(Number(poll.uniqueVoters)) ? Number(poll.uniqueVoters) : (Array.isArray(poll.votes) ? poll.votes.length : (poll === activePoll ? voters.size : 0)),
            votes: Array.isArray(poll.votes) ? poll.votes : undefined,
            blind: !!isBlindActive,
            keywordVoting: poll.settings?.keywordVoting !== false,
            isTie: !isBlindActive && !!poll.isTie,
            winner: poll.status === 'COMPLETED' ? poll.winner : '',
            winningVotes: poll.status === 'COMPLETED' ? poll.winningVotes : 0,
            winningPercent: poll.status === 'COMPLETED' ? poll.winningPercent : 0,
            tournamentMatchId: poll.tournamentMatchId || null,
            tournamentId: poll.tournamentId || null,
            settings: {
                blind: !!poll.settings?.blind,
                keywordVoting: poll.settings?.keywordVoting !== false,
                numberVoting: poll.settings?.numberVoting !== false,
                allowVoteChange: Boolean(poll.settings?.allowVoteChange),
                subMultiplier: Number(poll.settings?.subMultiplier) || 1,
                resultsSeconds: Number(poll.settings?.resultsSeconds) || 15,
                celebration: poll.settings?.celebration || {}
            },
            choices: (poll.choices || []).map((c, i) => ({
                id: c.id ?? String(i + 1),
                title: c.title,
                votes: isBlindActive ? 0 : c.votes,
                percent: isBlindActive ? 0 : Math.round(c.percent)
            }))
        };
    }

    function broadcastUpdate() {
        if (!activePoll) return;
        const payload = getPublicPayload(activePoll);
        broadcastToOverlays('poll-update', payload);
    }

    function broadcastTournamentUpdate() {
        if (!activeTournament) return;
        broadcastToOverlays('tournament-update', getPublicTournament(activeTournament));
    }

    function broadcastPollTournamentUpdate() {
        if (!activePollTournament) return;
        broadcastToOverlays('poll-tournament-update', getPublicTournament(activePollTournament));
    }

    function getPublicTournament(tournament) {
        if (!tournament || activePoll?.status !== 'ACTIVE' || !activePoll.settings?.blind ||
            getLinkedTournament(activePoll)?.tournament !== tournament) return tournament;
        const publicTournament = JSON.parse(JSON.stringify(tournament));
        const match = publicTournament.matches.find(m => m.id === activePoll.tournamentMatchId);
        if (match) {
            for (const entrant of [match.entrant1, match.entrant2]) {
                if (entrant) { entrant.votes = 0; entrant.percent = 0; }
            }
            match.winner = null;
            match.pendingWinner = null;
            match.winReady = false;
            match.isDraw = false;
            match.isTie = false;
            match.winningVotes = 0;
            match.winningPercent = 0;
        }
        return publicTournament;
    }

    function getPublicMatchResult(match, tournament) {
        const publicTournament = getPublicTournament(tournament);
        return {
            match: match ? publicTournament.matches.find(m => m.id === match.id) : null,
            tournament: publicTournament
        };
    }

    function startTimer() {
        if (pollTimer) clearInterval(pollTimer);
        let untimedSyncTicks = 0;
        pollTimer = setInterval(() => {
            if (!activePoll || activePoll.status !== 'ACTIVE') {
                clearInterval(pollTimer);
                pollTimer = null;
                return;
            }

            if (activePoll.duration > 0) {
                const now = Date.now();
                const start = Date.parse(activePoll.startedAt);
                const remaining = Math.max(0, Math.ceil(activePoll.duration - (now - start) / 1000));
                activePoll.remainingSeconds = remaining;

                if (remaining <= 0) {
                    finishPoll('COMPLETED');
                    return;
                }
            }

            // Periodic sync (every 5 seconds or when under 10 seconds)
            if (activePoll.duration > 0
                ? activePoll.remainingSeconds <= 10 || activePoll.remainingSeconds % 5 === 0
                : ++untimedSyncTicks % 5 === 0) {
                broadcastUpdate();
            }
        }, 1000);
    }

    function createPoll(params = {}) {
        if (typeof params === 'string') {
            try { params = JSON.parse(params); } catch { params = {}; }
        }

        const title = String(params.title || params.question || '').trim();
        if (!title) throw new Error('Poll question/title is required');

        const rawChoices = Array.isArray(params.choices) ? params.choices : [];
        const cleanChoices = rawChoices
            .map((c, i) => ({
                id: String(i + 1),
                title: typeof c === 'string' ? c.trim() : String(c.title || '').trim(),
                votes: 0,
                percent: 0
            }))
            .filter(c => c.title.length > 0)
            .slice(0, 10); // Supports up to 10 choices!

        if (cleanChoices.length < 2) {
            throw new Error('A poll requires at least 2 distinct choices (up to 10)');
        }

        const duration = Math.max(0, Math.min(86400, Number(params.duration) || 0)); // 0 = manual
        const settings = {
            blind: Boolean(params.blind),
            keywordVoting: params.keywordVoting !== false,
            numberVoting: params.numberVoting !== false,
            allowVoteChange: Boolean(params.allowVoteChange),
            allowMultiple: Boolean(params.allowMultiple),
            subMultiplier: Math.max(1, Math.min(10, Number(params.subMultiplier) || 1)),
            resultsSeconds: Math.max(3, Math.min(300, Number(params.resultsSeconds) || 15)),
            celebration: {
                sound: String(params.celebration?.sound || ''),
                volume: (() => {
                    const v = Number(params.celebration?.volume);
                    return Math.max(0, Math.min(100, Number.isFinite(v) ? v : 75));
                })(),
                video: String(params.celebration?.video || ''),
                videoSound: Boolean(params.celebration?.videoSound),
                confetti: params.celebration?.confetti !== false,
                countdownSound: Boolean(params.celebration?.countdownSound)
            }
        };

        // Do not discard a tournament vote when another poll is started.
        if (activePoll && activePoll.status === 'ACTIVE') {
            if (getLinkedTournament(activePoll)) {
                throw new Error('End the current match vote before starting another poll');
            }
            finishPoll('TERMINATED');
        }

        voters.clear();

        activePoll = {
            id: `poll-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            title,
            choices: cleanChoices,
            status: 'ACTIVE',
            duration,
            startedAt: new Date().toISOString(),
            endedAt: null,
            remainingSeconds: duration,
            totalVotes: 0,
            winner: '',
            winningVotes: 0,
            winningPercent: 0,
            isTie: false,
            tournamentMatchId: params.tournamentMatchId || null,
            tournamentId: params.tournamentId || null,
            announceChat: params.announceChat !== false,
            settings
        };

        save();
        startTimer();

        const payload = getPublicPayload(activePoll);
        const takeoverMs = duration > 0 ? duration * 1000 : 3600000;
        onTakeover('poll-active', activePoll.title, takeoverMs);
        broadcastToOverlays('poll-update', payload);

        if (activePoll.announceChat && chatbotAnnouncer?.announcePollStart) {
            Promise.resolve().then(() => chatbotAnnouncer.announcePollStart(activePoll)).catch(() => {});
        }

        log(`[Polls] Started native poll: "${activePoll.title}" with ${cleanChoices.length} choices (duration: ${duration}s)`);
        return payload;
    }

    function finishPoll(status = 'COMPLETED', { advanceLinked = true, winnerName } = {}) {
        if (!activePoll || activePoll.status !== 'ACTIVE') return null;

        if (pollTimer) {
            clearInterval(pollTimer);
            pollTimer = null;
        }

        activePoll.status = status;
        activePoll.endedAt = new Date().toISOString();
        activePoll.remainingSeconds = 0;
        recalculateVotes();
        if (winnerName !== undefined) {
            const choice = activePoll.choices.find(c => c.title === winnerName);
            activePoll.winner = winnerName;
            activePoll.isTie = winnerName === 'DRAW';
            activePoll.winningVotes = choice?.votes || 0;
            activePoll.winningPercent = Math.round(choice?.percent || 0);
        }

        const voteRecords = [...voters.entries()].map(([uid, v]) => ({
            userId: uid,
            username: v.username || uid,
            choiceIndex: v.choiceId,
            choiceTitle: v.choiceTitle || activePoll.choices[v.choiceId]?.title || '',
            weight: Number(v.weight) || 1,
            isSub: Boolean(v.isSub),
            votedAt: v.votedAt || activePoll.endedAt
        }));
        const finishedPoll = {
            ...activePoll,
            uniqueVoters: voters.size,
            votes: voteRecords
        };
        const payload = getPublicPayload(finishedPoll);

        pollHistory.unshift(finishedPoll);
        if (pollHistory.length > 200) pollHistory.length = 200;

        activePoll = null;
        voters.clear();
        save();

        const resultsMs = Math.max(3000, (finishedPoll.settings?.resultsSeconds || 15) * 1000);
        onTakeover('poll-end', finishedPoll.title, resultsMs, payload);
        broadcastToOverlays('poll-update', payload);

        if (status === 'COMPLETED' && finishedPoll.announceChat && chatbotAnnouncer?.announcePollEnd) {
            Promise.resolve().then(() => chatbotAnnouncer.announcePollEnd(finishedPoll)).catch(() => {});
        }

        // Handle linked tournament match cleanly
        if (advanceLinked && finishedPoll.tournamentMatchId) {
            const linked = getLinkedTournament(finishedPoll);
            const isPollTourney = linked?.isPoll;
            const targetTourney = linked?.tournament;
            const broadcastFn = isPollTourney ? broadcastPollTournamentUpdate : broadcastTournamentUpdate;
            if (targetTourney && Array.isArray(targetTourney.matches)) {
                const match = targetTourney.matches.find(m => m.id === finishedPoll.tournamentMatchId);
                if (status === 'COMPLETED' && finishedPoll.winner && !finishedPoll.isTie && (finishedPoll.totalVotes || 0) > 0) {
                    advanceTournamentMatch(finishedPoll.tournamentMatchId, finishedPoll.winner, { isPoll: isPollTourney });
                } else if (status === 'TERMINATED') {
                    if (match) {
                        match.status = 'PENDING';
                        match.winner = null;
                        if (match.entrant1) { match.entrant1.votes = 0; match.entrant1.percent = 0; }
                        if (match.entrant2) { match.entrant2.votes = 0; match.entrant2.percent = 0; }
                        save();
                        broadcastFn();
                    }
                } else {
                    if (match) {
                        const tieBreaker = targetTourney.tieBreaker || 'manual';
                        let resolvedWinner = null;
                        if (status === 'COMPLETED' && finishedPoll.isTie && (finishedPoll.totalVotes || 0) > 0) {
                            if (tieBreaker === 'higherSeed') {
                                const s1 = match.entrant1?.seed || 999;
                                const s2 = match.entrant2?.seed || 999;
                                resolvedWinner = s1 <= s2 ? match.entrant1?.name : match.entrant2?.name;
                            } else if (tieBreaker === 'coinFlip' || tieBreaker === 'random') {
                                resolvedWinner = Math.random() < 0.5 ? match.entrant1?.name : match.entrant2?.name;
                            }
                        }
                        if (resolvedWinner) {
                            log(`[Polls] Tournament match poll "${finishedPoll.title}" tied — resolved by ${tieBreaker}: "${resolvedWinner}".`);
                            advanceTournamentMatch(finishedPoll.tournamentMatchId, resolvedWinner, { isPoll: isPollTourney });
                        } else {
                            match.status = 'PENDING';
                            match.winner = null;
                            save();
                            broadcastFn();
                            log(`[Polls] Tournament match poll "${finishedPoll.title}" completed with 0 votes or tie — match retained for resolution.`);
                        }
                    }
                }
            }
        }

        if (status === 'COMPLETED' && finishedPoll.winner) {
            log(`[Polls] Poll completed: "${finishedPoll.title}" — Winner: "${finishedPoll.winner}" (${finishedPoll.winningVotes} votes / ${finishedPoll.winningPercent}%)`);
            try {
                onAlert({
                    type: 'poll_end',
                    title: finishedPoll.title,
                    winner: finishedPoll.winner,
                    votes: finishedPoll.winningVotes,
                    percent: finishedPoll.winningPercent,
                    total_votes: finishedPoll.totalVotes,
                    user: finishedPoll.winner,
                    celebration: finishedPoll.settings?.celebration || {}
                });
            } catch (err) {
                error('[Polls] Error delivering poll_end alert:', err.message);
            }
        } else {
            log(`[Polls] Poll ended: "${finishedPoll.title}" (status: ${status})`);
        }

        return payload;
    }

    function extendPoll(extraSeconds = 30) {
        if (!activePoll || activePoll.status !== 'ACTIVE') return null;
        const add = Math.max(5, Math.min(3600, Number(extraSeconds) || 30));
        const elapsed = Math.max(0, (Date.now() - Date.parse(activePoll.startedAt)) / 1000);
        const duration = Number(activePoll.duration) || 0;
        activePoll.duration = (duration > 0 ? Math.max(duration, elapsed) : elapsed) + add;
        activePoll.remainingSeconds = Math.ceil(activePoll.duration - elapsed);
        save();
        onTakeover('poll-active', activePoll.title, Math.max(1000, activePoll.remainingSeconds * 1000));
        broadcastUpdate();
        log(`[Polls] Extended poll by ${add}s (new duration: ${activePoll.duration}s)`);
        return getPublicPayload(activePoll);
    }

    function addChoiceToActivePoll(title) {
        if (!activePoll || activePoll.status !== 'ACTIVE') throw new Error('No active poll running');
        const clean = String(title || '').trim();
        if (!clean) throw new Error('Option title is required');
        if (activePoll.choices.length >= 10) throw new Error('Maximum of 10 options allowed');
        if (activePoll.choices.some(c => c.title.toLowerCase() === clean.toLowerCase())) {
            throw new Error('Option already exists in active poll');
        }
        const newChoice = {
            id: String(activePoll.choices.length + 1),
            title: clean,
            votes: 0,
            percent: 0
        };
        activePoll.choices.push(newChoice);
        recalculateVotes();
        save();
        broadcastUpdate();
        log(`[Polls] Added option "${clean}" to active poll: "${activePoll.title}"`);
        return getPublicPayload(activePoll);
    }

    function cancelPoll() {
        const linked = getLinkedTournament(activePoll);
        const result = finishPoll('TERMINATED');
        if (linked) {
            linked.tournament.activeMatchId = null;
            save();
            if (linked.isPoll) broadcastPollTournamentUpdate();
            else broadcastTournamentUpdate();
        }
        return result;
    }

    function castVote({ user = '', userId = '', choiceIndex = -1, isSub = false }) {
        if (!activePoll || activePoll.status !== 'ACTIVE') return false;
        if (activePoll.duration > 0 && Date.now() >= Date.parse(activePoll.startedAt) + activePoll.duration * 1000) {
            finishPoll();
            return false;
        }
        if (choiceIndex < 0 || choiceIndex >= activePoll.choices.length) return false;

        const uid = String(userId || user || '').trim().toLowerCase();
        if (!uid) return false;

        let weight = 1;
        if (isSub && activePoll.settings?.subMultiplier > 1) {
            weight = activePoll.settings.subMultiplier;
        }

        const previous = voters.get(uid);
        if (!activePoll.settings?.allowMultiple && previous) {
            if (!activePoll.settings?.allowVoteChange || previous.choiceId === choiceIndex) return false;
            const previousChoice = activePoll.choices[previous.choiceId];
            if (!previousChoice) return false;
            previousChoice.votes = Math.max(0, previousChoice.votes - previous.weight);
        }

        const displayName = String(user || userId || uid).trim();
        const choiceTitle = activePoll.choices[choiceIndex]?.title || '';
        voters.set(uid, {
            choiceId: choiceIndex,
            choiceTitle,
            username: displayName,
            weight,
            isSub: Boolean(isSub),
            votedAt: new Date().toISOString()
        });
        activePoll.choices[choiceIndex].votes += weight;
        recalculateVotes();
        saveVotesSoon();
        broadcastUpdate();
        return true;
    }

    function handleChatMessage(msg = {}) {
        if (!activePoll || activePoll.status !== 'ACTIVE') return false;

        const user = msg.chatname || msg.username || msg.user || '';
        const userId = msg.userId || msg.id || user.toLowerCase();
        if (!userId) return false;

        const text = String(msg.message || msg.text || '').trim();
        if (!text) return false;

        // Never count announcements or bot messages as votes
        if (/^\[(?:bot|poll|tournament)/i.test(text)) return false;
        if (chatbotAnnouncer?.isBotMessage?.(text)) return false;
        const botTag = chatbotAnnouncer?.getTag?.();
        if (botTag && text.toLowerCase().startsWith(botTag.toLowerCase())) return false;

        let choiceIndex = -1;

        // 1. Command format: !vote 1, <prefix>vote 1, or !vote <word>
        const botPrefix = chatbotAnnouncer?.getPrefix?.() || '!';
        const escapedPrefix = botPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const cmdMatch = text.match(new RegExp(`^(?:${escapedPrefix}|!)vote\\s+(.+)$`, 'i'));
        if (cmdMatch) {
            const arg = cmdMatch[1].trim();
            // Ignore if arg contains choice prompt syntax like "1: Title" or "1 - Title"
            if (/^\d+\s*[:\-\u2014]/.test(arg)) return false;

            // Only treat as option number if arg is strictly digits (e.g. "1", "2")
            const num = /^\d+$/.test(arg) ? parseInt(arg, 10) : NaN;
            if (!isNaN(num) && num >= 1 && num <= activePoll.choices.length) {
                choiceIndex = num - 1;
            } else {
                const argLower = arg.toLowerCase();
                choiceIndex = activePoll.choices.findIndex(c => c.title.toLowerCase() === argLower || c.title.toLowerCase().startsWith(argLower));
            }
        } else {
            // 2. Direct single digit or 10: "1" through "10"
            const numMatch = text.match(/^([1-9]|10)$/);
            if (numMatch && activePoll.settings?.numberVoting !== false) {
                const num = parseInt(numMatch[1], 10);
                if (num >= 1 && num <= activePoll.choices.length) {
                    choiceIndex = num - 1;
                }
            }
        }

        // 3. Keyword / natural word voting (if enabled)
        if (choiceIndex === -1 && activePoll.settings?.keywordVoting &&
            !(activePoll.settings?.numberVoting === false && !cmdMatch && /^\d+$/.test(text))) {
            const textLower = text.toLowerCase();
            for (let i = 0; i < activePoll.choices.length; i++) {
                const title = activePoll.choices[i].title.toLowerCase();
                const words = title.split(/\s+/).filter(w => w.length > 2);
                if (textLower === title || words.some(w => textLower.includes(w))) {
                    choiceIndex = i;
                    break;
                }
            }
        }

        if (choiceIndex === -1) return false;

        const isSub = Boolean(msg.subscriber || msg.isSub || msg.membership);
        return castVote({ user, userId, choiceIndex, isSub });
    }

    function getLatestPoll() {
        if (activePoll) {
            return getPublicPayload(activePoll);
        }
        if (pollHistory.length > 0) {
            const latest = pollHistory[0];
            const end = Date.parse(latest.endedAt);
            const resultsSec = latest.settings?.resultsSeconds || 15;
            if (Number.isFinite(end) && Date.now() < end + resultsSec * 1000) {
                return getPublicPayload(latest);
            }
        }
        // Fall back to external Twitch poll
        return getTwitchPoll();
    }

    // --- Saved Presets / Templates ---
    function getPresets() {
        return savedPresets;
    }

    function savePreset(preset = {}) {
        const title = String(preset.title || '').trim();
        if (!title) throw new Error('Preset title is required');
        const rawChoices = Array.isArray(preset.choices) ? preset.choices : [];
        const cleanChoices = rawChoices.map(c => typeof c === 'string' ? c.trim() : String(c.title || '').trim()).filter(Boolean);
        if (cleanChoices.length < 2) throw new Error('Preset requires at least 2 choices');

        const id = preset.id || `preset-${Date.now().toString(36)}`;
        const existingIdx = savedPresets.findIndex(p => p.id === id);
        const item = {
            id,
            title,
            choices: cleanChoices,
            duration: preset.duration != null && preset.duration !== '' && Number.isFinite(Number(preset.duration)) ? Math.max(0, Number(preset.duration)) : 60,
            blind: Boolean(preset.blind),
            numberVoting: preset.numberVoting !== false,
            keywordVoting: preset.keywordVoting !== false,
            allowVoteChange: Boolean(preset.allowVoteChange),
            subMultiplier: Number(preset.subMultiplier) || 1,
            celebration: preset.celebration || { sound: '', confetti: true, volume: 75 }
        };

        if (existingIdx >= 0) savedPresets[existingIdx] = item;
        else savedPresets.push(item);
        save();
        return item;
    }

    function deletePreset(id) {
        savedPresets = savedPresets.filter(p => p.id !== id);
        save();
        return { ok: true };
    }

    // --- Tournament Bracket Generation & Management ---
    function generateSeedPairs(size) {
        if (size <= 2) return [[1, 2]];
        let rounds = [1, 2];
        while (rounds.length < size) {
            const next = [];
            const sum = rounds.length * 2 + 1;
            for (const s of rounds) {
                next.push(s);
                next.push(sum - s);
            }
            rounds = next;
        }
        const pairs = [];
        for (let i = 0; i < rounds.length; i += 2) {
            pairs.push([rounds[i], rounds[i + 1]]);
        }
        return pairs;
    }

    function generateRoundRobinRounds(entrants, bestOf, targetScore, legs = 1, roundsBestOf = 0) {
        const list = [...entrants];
        const isOdd = list.length % 2 !== 0;
        if (isOdd) list.push(null);
        const numRounds = list.length - 1;
        const half = list.length / 2;
        const matches = [];

        // Leg 1
        for (let r = 0; r < numRounds; r++) {
            for (let i = 0; i < half; i++) {
                const e1 = list[i];
                const e2 = list[list.length - 1 - i];
                if (e1 && e2) {
                    const e1Name = typeof e1 === 'object' ? e1.name : e1;
                    const e1Tag = typeof e1 === 'object' ? (e1.tag || '') : '';
                    const e1Color = typeof e1 === 'object' ? (e1.color || '') : '';
                    const e2Name = typeof e2 === 'object' ? e2.name : e2;
                    const e2Tag = typeof e2 === 'object' ? (e2.tag || '') : '';
                    const e2Color = typeof e2 === 'object' ? (e2.color || '') : '';
                    matches.push({
                        id: `rr_1_${r + 1}_${matches.length + 1}`,
                        round: r + 1,
                        roundName: legs > 1 ? `Round ${r + 1} (Leg 1)` : `Round ${r + 1}`,
                        bracket: 'roundRobin',
                        matchIndex: matches.length,
                        leg: 1,
                        entrant1: { name: e1Name, tag: e1Tag, color: e1Color, seed: entrants.findIndex(x => (typeof x === 'object' ? x.name : x) === e1Name) + 1, score: 0, rounds: 0, votes: 0, percent: 0 },
                        entrant2: { name: e2Name, tag: e2Tag, color: e2Color, seed: entrants.findIndex(x => (typeof x === 'object' ? x.name : x) === e2Name) + 1, score: 0, rounds: 0, votes: 0, percent: 0 },
                        entrants: [e1Name, e2Name],
                        scores: [0, 0],
                        targetScore,
                        bestOf: Number(bestOf) || 0,
                        roundsBestOf: Number(roundsBestOf) || 0,
                        matchDetails: '',
                        status: 'PENDING',
                        winner: null
                    });
                }
            }
            const fixed = list[0];
            const rest = list.slice(1);
            rest.unshift(rest.pop());
            list.splice(0, list.length, fixed, ...rest);
        }

        // Leg 2 (Double Round Robin: Home & Away reversed)
        if (legs > 1) {
            const leg2List = [...entrants];
            if (isOdd) leg2List.push(null);
            for (let r = 0; r < numRounds; r++) {
                for (let i = 0; i < half; i++) {
                    const e2 = leg2List[i];
                    const e1 = leg2List[leg2List.length - 1 - i];
                    if (e1 && e2) {
                        const e1Name = typeof e1 === 'object' ? e1.name : e1;
                        const e1Tag = typeof e1 === 'object' ? (e1.tag || '') : '';
                        const e1Color = typeof e1 === 'object' ? (e1.color || '') : '';
                        const e2Name = typeof e2 === 'object' ? e2.name : e2;
                        const e2Tag = typeof e2 === 'object' ? (e2.tag || '') : '';
                        const e2Color = typeof e2 === 'object' ? (e2.color || '') : '';
                        matches.push({
                            id: `rr_2_${r + 1}_${matches.length + 1}`,
                            round: numRounds + r + 1,
                            roundName: `Round ${numRounds + r + 1} (Leg 2)`,
                            bracket: 'roundRobin',
                            matchIndex: matches.length,
                            leg: 2,
                            entrant1: { name: e1Name, tag: e1Tag, color: e1Color, seed: entrants.findIndex(x => (typeof x === 'object' ? x.name : x) === e1Name) + 1, score: 0, rounds: 0, votes: 0, percent: 0 },
                            entrant2: { name: e2Name, tag: e2Tag, color: e2Color, seed: entrants.findIndex(x => (typeof x === 'object' ? x.name : x) === e2Name) + 1, score: 0, rounds: 0, votes: 0, percent: 0 },
                            entrants: [e1Name, e2Name],
                            scores: [0, 0],
                            targetScore,
                            bestOf: Number(bestOf) || 0,
                            roundsBestOf: Number(roundsBestOf) || 0,
                            matchDetails: '',
                            status: 'PENDING',
                            winner: null
                        });
                    }
                }
                const fixed = leg2List[0];
                const rest = leg2List.slice(1);
                rest.unshift(rest.pop());
                leg2List.splice(0, leg2List.length, fixed, ...rest);
            }
        }

        return matches;
    }

    function recalculateRoundRobinStandings(tournament) {
        if (!tournament || tournament.format !== 'roundRobin') return;
        const stats = {};
        const winPts = tournament.pointsPerWin !== undefined ? tournament.pointsPerWin : 3;
        const drawPts = tournament.pointsPerDraw !== undefined ? tournament.pointsPerDraw : 1;
        const lossPts = tournament.pointsPerLoss !== undefined ? tournament.pointsPerLoss : 0;

        (tournament.entrantsList || []).forEach(name => {
            const parsed = parseEntrant(name);
            const rawName = parsed ? parsed.name : name;
            stats[rawName] = { name: rawName, tag: parsed?.tag || '', played: 0, won: 0, lost: 0, draws: 0, scoreFor: 0, scoreAgainst: 0, diff: 0, points: 0 };
        });

        for (const m of tournament.matches) {
            if (m.status === 'COMPLETED' && (m.winner || m.isDraw)) {
                const e1 = m.entrant1?.name;
                const e2 = m.entrant2?.name;
                const s1 = m.entrant1?.score || (Array.isArray(m.scores) ? m.scores[0] : 0) || 0;
                const s2 = m.entrant2?.score || (Array.isArray(m.scores) ? m.scores[1] : 0) || 0;

                if (stats[e1]) {
                    stats[e1].played++;
                    stats[e1].scoreFor += s1;
                    stats[e1].scoreAgainst += s2;
                    stats[e1].diff = stats[e1].scoreFor - stats[e1].scoreAgainst;
                }
                if (stats[e2]) {
                    stats[e2].played++;
                    stats[e2].scoreFor += s2;
                    stats[e2].scoreAgainst += s1;
                    stats[e2].diff = stats[e2].scoreFor - stats[e2].scoreAgainst;
                }

                if (m.winner === 'DRAW' || m.isDraw) {
                    if (stats[e1]) { stats[e1].draws++; stats[e1].points += drawPts; }
                    if (stats[e2]) { stats[e2].draws++; stats[e2].points += drawPts; }
                } else if (m.winner === e1) {
                    if (stats[e1]) { stats[e1].won++; stats[e1].points += winPts; }
                    if (stats[e2]) { stats[e2].lost++; stats[e2].points += lossPts; }
                } else if (m.winner === e2) {
                    if (stats[e2]) { stats[e2].won++; stats[e2].points += winPts; }
                    if (stats[e1]) { stats[e1].lost++; stats[e1].points += lossPts; }
                }
            }
        }

        const sorted = Object.values(stats).sort((a, b) => b.points - a.points || b.won - a.won || b.diff - a.diff || b.scoreFor - a.scoreFor);
        tournament.standings = sorted;

        const allFinished = tournament.matches.every(m => m.status === 'COMPLETED');
        if (allFinished && sorted.length > 0) {
            tournament.status = 'COMPLETED';
            tournament.champion = sorted[0].name;
            tournament.endedAt ||= new Date().toISOString();
        } else {
            tournament.status = tournament.matches.some(m => m.status !== 'PENDING') ? 'IN_PROGRESS' : 'READY';
            tournament.champion = null;
            tournament.endedAt = null;
        }
    }

    function archiveTournament(tournament, isPoll) {
        const history = isPoll ? pollTournamentHistory : tournamentHistory;
        if (history.some(item => item.id === tournament.id)) return;
        history.unshift(JSON.parse(JSON.stringify(tournament)));
        if (history.length > 30) history.length = 30;
    }

    function validateTournamentConfiguration({ format = 'single', tieBreaker = 'manual' }, entrantCount) {
        if (!['single', 'double', 'roundRobin', 'round-robin'].includes(format)) {
            throw new Error('Invalid tournament format');
        }
        if (!['manual', 'higherSeed', 'coinFlip', 'random'].includes(tieBreaker)) {
            throw new Error('Invalid tournament tie breaker');
        }
        if (format === 'double' && entrantCount > 16) {
            throw new Error('Double elimination supports at most 16 participants');
        }
        if (!['roundRobin', 'round-robin'].includes(format) && entrantCount > 32) {
            throw new Error('Elimination tournaments support at most 32 participants');
        }
    }

    function sweepByes(matches) {
        if (!Array.isArray(matches)) return;
        let changed = false;
        for (const m of matches) {
            if (m.status !== 'PENDING' || m.isBye) continue;
            const e1IsBye = m.entrant1?.name === 'BYE';
            const e2IsBye = m.entrant2?.name === 'BYE';
            const e1Valid = m.entrant1?.name && m.entrant1.name !== 'TBD' && m.entrant1.name !== 'BYE';
            const e2Valid = m.entrant2?.name && m.entrant2.name !== 'TBD' && m.entrant2.name !== 'BYE';

            if (e1IsBye && e2Valid) {
                m.isBye = true;
                m.status = 'COMPLETED';
                m.winner = m.entrant2.name;
                if (m.nextMatchId) {
                    const nextM = matches.find(x => x.id === m.nextMatchId);
                    if (nextM) {
                        const obj = { ...m.entrant2, score: 0, rounds: 0, votes: 0, percent: 0 };
                        if (m.nextSlot === 1) nextM.entrant1 = obj;
                        else nextM.entrant2 = obj;
                        nextM.entrants = [nextM.entrant1?.name || 'TBD', nextM.entrant2?.name || 'TBD'];
                        changed = true;
                    }
                }
                if (m.loserNextMatchId) {
                    const loserM = matches.find(x => x.id === m.loserNextMatchId);
                    if (loserM) {
                        const byeObj = { name: 'BYE', tag: '', seed: 0, score: 0, rounds: 0, votes: 0, percent: 0 };
                        if (m.loserNextSlot === 1) loserM.entrant1 = byeObj;
                        else loserM.entrant2 = byeObj;
                        loserM.entrants = [loserM.entrant1?.name || 'TBD', loserM.entrant2?.name || 'TBD'];
                        changed = true;
                    }
                }
            } else if (e2IsBye && e1Valid) {
                m.isBye = true;
                m.status = 'COMPLETED';
                m.winner = m.entrant1.name;
                if (m.nextMatchId) {
                    const nextM = matches.find(x => x.id === m.nextMatchId);
                    if (nextM) {
                        const obj = { ...m.entrant1, score: 0, rounds: 0, votes: 0, percent: 0 };
                        if (m.nextSlot === 1) nextM.entrant1 = obj;
                        else nextM.entrant2 = obj;
                        nextM.entrants = [nextM.entrant1?.name || 'TBD', nextM.entrant2?.name || 'TBD'];
                        changed = true;
                    }
                }
                if (m.loserNextMatchId) {
                    const loserM = matches.find(x => x.id === m.loserNextMatchId);
                    if (loserM) {
                        const byeObj = { name: 'BYE', tag: '', seed: 0, score: 0, rounds: 0, votes: 0, percent: 0 };
                        if (m.loserNextSlot === 1) loserM.entrant1 = byeObj;
                        else loserM.entrant2 = byeObj;
                        loserM.entrants = [loserM.entrant1?.name || 'TBD', loserM.entrant2?.name || 'TBD'];
                        changed = true;
                    }
                }
            } else if (e1IsBye && e2IsBye) {
                m.isBye = true;
                m.status = 'COMPLETED';
                m.winner = 'BYE';
                if (m.nextMatchId) {
                    const nextM = matches.find(x => x.id === m.nextMatchId);
                    if (nextM) {
                        const obj = { name: 'BYE', tag: '', score: 0, rounds: 0, votes: 0, percent: 0 };
                        if (m.nextSlot === 1) nextM.entrant1 = obj;
                        else nextM.entrant2 = obj;
                        nextM.entrants = [nextM.entrant1?.name || 'TBD', nextM.entrant2?.name || 'TBD'];
                        changed = true;
                    }
                }
                if (m.loserNextMatchId) {
                    const loserM = matches.find(x => x.id === m.loserNextMatchId);
                    if (loserM) {
                        const byeObj = { name: 'BYE', tag: '', seed: 0, score: 0, rounds: 0, votes: 0, percent: 0 };
                        if (m.loserNextSlot === 1) loserM.entrant1 = byeObj;
                        else loserM.entrant2 = byeObj;
                        loserM.entrants = [loserM.entrant1?.name || 'TBD', loserM.entrant2?.name || 'TBD'];
                        changed = true;
                    }
                }
            }
        }
        if (changed) sweepByes(matches);
    }

    function createTournament(input = {}, opts = {}) {
        const {
            title,
            logo = '',
            logoSize = '',
            format = 'single',
            entrants = [],
            progressionMode = 'vote',
            scoringType = 'points',
            bestOf = 0,
            roundsBestOf = 0,
            targetScore: rawTargetScore = 0,
            matchDuration = 60,
            blind = false,
            subMultiplier = 1,
            numberVoting = true,
            keywordVoting = true,
            allowVoteChange = false,
            celebration = { sound: '', confetti: true, volume: 75 },
            roundRobinLegs = 1,
            pointsSystem = '3-1-0',
            pointsPerWin,
            pointsPerDraw,
            pointsPerLoss = 0,
            allowDraws = true,
            tieBreaker = 'manual',
            isPoll: inputIsPoll = false
        } = input;
        const isPoll = Boolean(opts.isPoll !== undefined ? opts.isPoll : inputIsPoll);
        const cleanEntrants = (Array.isArray(entrants) ? entrants : [])
            .map(parseEntrant)
            .filter(Boolean);

        if (cleanEntrants.length < 2) {
            throw new Error('Tournament requires at least 2 participants');
        }
        if (isPoll && format === 'double' && ![2, 4, 8, 16].includes(cleanEntrants.length)) {
            throw new Error('Poll double elimination requires exactly 2, 4, 8, or 16 participants');
        }
        validateTournamentConfiguration({ format, tieBreaker }, cleanEntrants.length);
        const currentTournament = isPoll ? activePollTournament : activeTournament;
        if (!opts.buildOnly && currentTournament && getLinkedTournament(activePoll)?.tournament === currentTournament) {
            throw new Error('End the current match vote before replacing its tournament');
        }

        const targetScore = (Number(bestOf) > 0)
            ? Math.ceil(Number(bestOf) / 2)
            : Math.max(0, parseInt(rawTargetScore, 10) || 0);
        const numRoundsBestOf = Math.max(0, parseInt(roundsBestOf, 10) || 0);

        if (format === 'roundRobin' || format === 'round-robin') {
            const rawEntrants = [...cleanEntrants];
            const legs = Math.max(1, Math.min(2, parseInt(roundRobinLegs, 10) || 1));
            let winPts = 3, drawPts = 1, lossPts = 0;
            if (pointsSystem === '1-0-0') { winPts = 1; drawPts = 0; lossPts = 0; }
            else if (pointsSystem === '2-1-0') { winPts = 2; drawPts = 1; lossPts = 0; }
            if (pointsPerWin !== undefined) winPts = Number(pointsPerWin) || 0;
            if (pointsPerDraw !== undefined) drawPts = Number(pointsPerDraw) || 0;
            if (pointsPerLoss !== undefined) lossPts = Number(pointsPerLoss) || 0;

            const rrMatches = generateRoundRobinRounds(rawEntrants, bestOf, targetScore, legs, numRoundsBestOf);
            const standings = rawEntrants.map((e, idx) => ({
                name: e.name,
                tag: e.tag || '',
                color: e.color || '',
                seed: idx + 1,
                played: 0,
                won: 0,
                lost: 0,
                draws: 0,
                scoreFor: 0,
                scoreAgainst: 0,
                diff: 0,
                points: 0
            }));

            const tourneyObj = {
                id: `tourney-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
                title: title || 'StreamPulse Tournament',
                logo: String(logo || '').trim(),
                logoSize: String(logoSize || '').trim(),
                format: 'roundRobin',
                progressionMode,
                scoringType,
                bestOf: Number(bestOf) || 0,
                roundsBestOf: numRoundsBestOf,
                targetScore,
                roundRobinLegs: legs,
                pointsSystem,
                pointsPerWin: winPts,
                pointsPerDraw: drawPts,
                pointsPerLoss: lossPts,
                allowDraws: Boolean(allowDraws),
                tieBreaker,
                entrantCount: rawEntrants.length,
                bracketSize: rawEntrants.length,
                roundCount: Math.max(...rrMatches.map(m => m.round || 1)),
                matchDuration: isPoll && matchDuration != null && matchDuration !== '' && Number(matchDuration) === 0 ? 0 : Math.max(10, Number(matchDuration) || 60),
                blind: Boolean(blind),
                numberVoting: numberVoting !== false,
                keywordVoting: keywordVoting !== false,
                celebration,
                allowVoteChange: Boolean(allowVoteChange),
                subMultiplier: Number(subMultiplier) || 1,
                status: 'READY',
                activeMatchId: rrMatches[0]?.id || null,
                highlightLive: true,
                champion: null,
                createdAt: new Date().toISOString(),
                matches: rrMatches,
                entrantsList: rawEntrants.map(e => e.tag ? `${e.name} [${e.tag}]` : e.name),
                standings,
                announceChat: input.announceChat !== false,
                isPoll: Boolean(isPoll)
            };

            if (isPoll) {
                archiveReplacedPollTournament();
                activePollTournament = tourneyObj;
                save();
                broadcastPollTournamentUpdate();
                return activePollTournament;
            } else {
                activeTournament = tourneyObj;
                save();
                broadcastTournamentUpdate();
                return activeTournament;
            }
        }

        // Determine smallest power of 2 >= cleanEntrants.length (between 2 and 32)
        const entrantCount = cleanEntrants.length;
        let bracketSize = 2;
        while (bracketSize < entrantCount && bracketSize < 32) {
            bracketSize *= 2;
        }

        while (cleanEntrants.length < bracketSize) {
            cleanEntrants.push({ name: 'BYE', tag: '' });
        }

        const seedPairs = generateSeedPairs(bracketSize);
        const roundCount = Math.log2(bracketSize);
        const getRoundName = (roundIndex, totalRounds) => {
            const rem = totalRounds - roundIndex;
            if (rem === 0) return 'Grand Finals';
            if (rem === 1) return 'Semifinals';
            if (rem === 2) return 'Quarterfinals';
            if (rem === 3) return 'Round of 16';
            if (rem === 4) return 'Round of 32';
            return `Round ${roundIndex + 1}`;
        };

        const roundMatches = [];
        for (let r = 0; r < roundCount; r++) {
            const rMatches = [];
            const mCount = bracketSize / Math.pow(2, r + 1);
            const rName = getRoundName(r, roundCount - 1);

            for (let m = 0; m < mCount; m++) {
                const id = `m_${r + 1}_${m + 1}`;
                let entrant1 = { name: 'TBD', tag: '', color: '', seed: 0, score: 0, votes: 0, percent: 0 };
                let entrant2 = { name: 'TBD', tag: '', color: '', seed: 0, score: 0, votes: 0, percent: 0 };

                if (r === 0) {
                    const pair = seedPairs[m];
                    const s1 = pair[0];
                    const s2 = pair[1];
                    const e1 = cleanEntrants[s1 - 1];
                    const e2 = cleanEntrants[s2 - 1];
                    entrant1 = {
                        name: e1?.name || `Seed ${s1}`,
                        tag: e1?.tag || '',
                        color: e1?.color || (m % 2 === 0 ? '#ef4444' : '#3b82f6'),
                        seed: s1,
                        score: 0,
                        votes: 0,
                        percent: 0
                    };
                    entrant2 = {
                        name: e2?.name || `Seed ${s2}`,
                        tag: e2?.tag || '',
                        color: e2?.color || (m % 2 === 0 ? '#3b82f6' : '#ef4444'),
                        seed: s2,
                        score: 0,
                        votes: 0,
                        percent: 0
                    };
                }

                rMatches.push({
                    id,
                    round: r + 1,
                    bracket: 'winners',
                    roundName: rName,
                    matchIndex: m,
                    entrant1,
                    entrant2,
                    entrants: [entrant1.name, entrant2.name],
                    scores: [0, 0],
                    targetScore,
                    bestOf: Number(bestOf) || 0,
                    matchDetails: '',
                    status: 'PENDING',
                    winner: null,
                    nextMatchId: null,
                    nextSlot: (m % 2) + 1
                });
            }
            roundMatches.push(rMatches);
        }

        // Link nextMatchId
        for (let r = 0; r < roundCount - 1; r++) {
            const currentR = roundMatches[r];
            const nextR = roundMatches[r + 1];
            for (let m = 0; m < currentR.length; m++) {
                const nextIdx = Math.floor(m / 2);
                currentR[m].nextMatchId = nextR[nextIdx].id;
                currentR[m].nextSlot = (m % 2) + 1;
            }
        }

        let allMatches = roundMatches.flat();

        // Handle double elimination bracket expansion if selected
        if (format === 'double') {
            const lbMatches = [];
            if (bracketSize === 2) {
                const wbFinals = allMatches.find(m => m.round === 1);
                if (wbFinals) {
                    wbFinals.roundName = 'Winners Finals';
                    wbFinals.nextMatchId = 'gf_1';
                    wbFinals.nextSlot = 1;
                    wbFinals.loserNextMatchId = 'gf_1';
                    wbFinals.loserNextSlot = 2;
                }
                const gf = {
                    id: 'gf_1',
                    round: 2,
                    bracket: 'grand_finals',
                    roundName: 'Grand Finals',
                    matchIndex: 0,
                    entrant1: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 },
                    entrant2: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 },
                    scores: [0, 0],
                    targetScore,
                    bestOf: Number(bestOf) || 0,
                    matchDetails: '',
                    status: 'PENDING',
                    winner: null,
                    nextMatchId: null,
                    nextSlot: 1
                };
                allMatches = [...allMatches, gf];
            } else if (bracketSize === 4) {
                const m1 = allMatches.find(m => m.id === 'm_1_1');
                const m2 = allMatches.find(m => m.id === 'm_1_2');
                const wbFinals = allMatches.find(m => m.id === 'm_2_1');
                if (m1) { m1.loserNextMatchId = 'lb_1_1'; m1.loserNextSlot = 1; }
                if (m2) { m2.loserNextMatchId = 'lb_1_1'; m2.loserNextSlot = 2; }
                if (wbFinals) {
                    wbFinals.roundName = 'Winners Finals';
                    wbFinals.nextMatchId = 'gf_1';
                    wbFinals.nextSlot = 1;
                    wbFinals.loserNextMatchId = 'lb_2_1';
                    wbFinals.loserNextSlot = 2;
                }
                lbMatches.push({
                    id: 'lb_1_1',
                    round: 1,
                    bracket: 'losers',
                    roundName: 'Losers Round 1',
                    matchIndex: 0,
                    entrant1: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 },
                    entrant2: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 },
                    scores: [0, 0], targetScore, bestOf: Number(bestOf) || 0, matchDetails: '',
                    status: 'PENDING',
                    winner: null,
                    nextMatchId: 'lb_2_1',
                    nextSlot: 1
                });
                lbMatches.push({
                    id: 'lb_2_1',
                    round: 2,
                    bracket: 'losers',
                    roundName: 'Losers Finals',
                    matchIndex: 0,
                    entrant1: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 },
                    entrant2: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 },
                    scores: [0, 0], targetScore, bestOf: Number(bestOf) || 0, matchDetails: '',
                    status: 'PENDING',
                    winner: null,
                    nextMatchId: 'gf_1',
                    nextSlot: 2
                });
                const gf = {
                    id: 'gf_1',
                    round: 3,
                    bracket: 'grand_finals',
                    roundName: 'Grand Finals',
                    matchIndex: 0,
                    entrant1: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 },
                    entrant2: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 },
                    scores: [0, 0], targetScore, bestOf: Number(bestOf) || 0, matchDetails: '',
                    status: 'PENDING',
                    winner: null,
                    nextMatchId: null,
                    nextSlot: 1
                };
                allMatches = [...allMatches, ...lbMatches, gf];
            } else if (bracketSize === 8) {
                const m1 = allMatches.find(m => m.id === 'm_1_1');
                const m2 = allMatches.find(m => m.id === 'm_1_2');
                const m3 = allMatches.find(m => m.id === 'm_1_3');
                const m4 = allMatches.find(m => m.id === 'm_1_4');
                const wsf1 = allMatches.find(m => m.id === 'm_2_1');
                const wsf2 = allMatches.find(m => m.id === 'm_2_2');
                const wbFinals = allMatches.find(m => m.id === 'm_3_1');

                if (m1) { m1.loserNextMatchId = 'lb_1_1'; m1.loserNextSlot = 1; }
                if (m2) { m2.loserNextMatchId = 'lb_1_1'; m2.loserNextSlot = 2; }
                if (m3) { m3.loserNextMatchId = 'lb_1_2'; m3.loserNextSlot = 1; }
                if (m4) { m4.loserNextMatchId = 'lb_1_2'; m4.loserNextSlot = 2; }
                if (wsf1) { wsf1.loserNextMatchId = 'lb_2_2'; wsf1.loserNextSlot = 2; }
                if (wsf2) { wsf2.loserNextMatchId = 'lb_2_1'; wsf2.loserNextSlot = 2; }
                if (wbFinals) {
                    wbFinals.roundName = 'Winners Finals';
                    wbFinals.nextMatchId = 'gf_1';
                    wbFinals.nextSlot = 1;
                    wbFinals.loserNextMatchId = 'lb_4_1';
                    wbFinals.loserNextSlot = 2;
                }

                lbMatches.push({
                    id: 'lb_1_1', round: 1, bracket: 'losers', roundName: 'Losers Round 1', matchIndex: 0,
                    entrant1: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 }, entrant2: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 },
                    scores: [0, 0], targetScore, bestOf: Number(bestOf) || 0, matchDetails: '',
                    status: 'PENDING', winner: null, nextMatchId: 'lb_2_1', nextSlot: 1
                });
                lbMatches.push({
                    id: 'lb_1_2', round: 1, bracket: 'losers', roundName: 'Losers Round 1', matchIndex: 1,
                    entrant1: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 }, entrant2: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 },
                    scores: [0, 0], targetScore, bestOf: Number(bestOf) || 0, matchDetails: '',
                    status: 'PENDING', winner: null, nextMatchId: 'lb_2_2', nextSlot: 1
                });
                lbMatches.push({
                    id: 'lb_2_1', round: 2, bracket: 'losers', roundName: 'Losers Round 2', matchIndex: 0,
                    entrant1: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 }, entrant2: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 },
                    scores: [0, 0], targetScore, bestOf: Number(bestOf) || 0, matchDetails: '',
                    status: 'PENDING', winner: null, nextMatchId: 'lb_3_1', nextSlot: 1
                });
                lbMatches.push({
                    id: 'lb_2_2', round: 2, bracket: 'losers', roundName: 'Losers Round 2', matchIndex: 1,
                    entrant1: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 }, entrant2: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 },
                    scores: [0, 0], targetScore, bestOf: Number(bestOf) || 0, matchDetails: '',
                    status: 'PENDING', winner: null, nextMatchId: 'lb_3_1', nextSlot: 2
                });
                lbMatches.push({
                    id: 'lb_3_1', round: 3, bracket: 'losers', roundName: 'Losers Semifinals', matchIndex: 0,
                    entrant1: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 }, entrant2: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 },
                    scores: [0, 0], targetScore, bestOf: Number(bestOf) || 0, matchDetails: '',
                    status: 'PENDING', winner: null, nextMatchId: 'lb_4_1', nextSlot: 1
                });
                lbMatches.push({
                    id: 'lb_4_1', round: 4, bracket: 'losers', roundName: 'Losers Finals', matchIndex: 0,
                    entrant1: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 }, entrant2: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 },
                    scores: [0, 0], targetScore, bestOf: Number(bestOf) || 0, matchDetails: '',
                    status: 'PENDING', winner: null, nextMatchId: 'gf_1', nextSlot: 2
                });
                const gf = {
                    id: 'gf_1', round: 5, bracket: 'grand_finals', roundName: 'Grand Finals', matchIndex: 0,
                    entrant1: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 }, entrant2: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 },
                    scores: [0, 0], targetScore, bestOf: Number(bestOf) || 0, matchDetails: '',
                    status: 'PENDING', winner: null, nextMatchId: null, nextSlot: 1
                };
                allMatches = [...allMatches, ...lbMatches, gf];
            } else if (bracketSize === 16) {
                for (let i = 1; i <= 8; i++) {
                    const m = allMatches.find(x => x.id === `m_1_${i}`);
                    if (m) {
                        const lbIdx = Math.ceil(i / 2);
                        m.loserNextMatchId = `lb_1_${lbIdx}`;
                        m.loserNextSlot = ((i - 1) % 2) + 1;
                    }
                }
                for (let i = 1; i <= 4; i++) {
                    const m = allMatches.find(x => x.id === `m_2_${i}`);
                    if (m) {
                        m.loserNextMatchId = `lb_2_${5 - i}`;
                        m.loserNextSlot = 2;
                    }
                }
                const wsf1 = allMatches.find(m => m.id === 'm_3_1');
                const wsf2 = allMatches.find(m => m.id === 'm_3_2');
                if (wsf1) { wsf1.loserNextMatchId = 'lb_4_2'; wsf1.loserNextSlot = 2; }
                if (wsf2) { wsf2.loserNextMatchId = 'lb_4_1'; wsf2.loserNextSlot = 2; }
                const wbFinals = allMatches.find(m => m.id === 'm_4_1');
                if (wbFinals) {
                    wbFinals.roundName = 'Winners Finals';
                    wbFinals.nextMatchId = 'gf_1';
                    wbFinals.nextSlot = 1;
                    wbFinals.loserNextMatchId = 'lb_6_1';
                    wbFinals.loserNextSlot = 2;
                }
                for (let i = 1; i <= 4; i++) {
                    lbMatches.push({
                        id: `lb_1_${i}`, round: 1, bracket: 'losers', roundName: 'Losers Round 1', matchIndex: i - 1,
                        entrant1: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 }, entrant2: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 },
                        scores: [0, 0], targetScore, bestOf: Number(bestOf) || 0, matchDetails: '',
                        status: 'PENDING', winner: null, nextMatchId: `lb_2_${i}`, nextSlot: 1
                    });
                }
                for (let i = 1; i <= 4; i++) {
                    const nextIdx = Math.ceil(i / 2);
                    lbMatches.push({
                        id: `lb_2_${i}`, round: 2, bracket: 'losers', roundName: 'Losers Round 2', matchIndex: i - 1,
                        entrant1: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 }, entrant2: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 },
                        scores: [0, 0], targetScore, bestOf: Number(bestOf) || 0, matchDetails: '',
                        status: 'PENDING', winner: null, nextMatchId: `lb_3_${nextIdx}`, nextSlot: ((i - 1) % 2) + 1
                    });
                }
                for (let i = 1; i <= 2; i++) {
                    lbMatches.push({
                        id: `lb_3_${i}`, round: 3, bracket: 'losers', roundName: 'Losers Round 3', matchIndex: i - 1,
                        entrant1: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 }, entrant2: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 },
                        scores: [0, 0], targetScore, bestOf: Number(bestOf) || 0, matchDetails: '',
                        status: 'PENDING', winner: null, nextMatchId: `lb_4_${i}`, nextSlot: 1
                    });
                }
                for (let i = 1; i <= 2; i++) {
                    lbMatches.push({
                        id: `lb_4_${i}`, round: 4, bracket: 'losers', roundName: 'Losers Round 4', matchIndex: i - 1,
                        entrant1: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 }, entrant2: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 },
                        scores: [0, 0], targetScore, bestOf: Number(bestOf) || 0, matchDetails: '',
                        status: 'PENDING', winner: null, nextMatchId: 'lb_5_1', nextSlot: i
                    });
                }
                lbMatches.push({
                    id: 'lb_5_1', round: 5, bracket: 'losers', roundName: 'Losers Semifinals', matchIndex: 0,
                    entrant1: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 }, entrant2: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 },
                    scores: [0, 0], targetScore, bestOf: Number(bestOf) || 0, matchDetails: '',
                    status: 'PENDING', winner: null, nextMatchId: 'lb_6_1', nextSlot: 1
                });
                lbMatches.push({
                    id: 'lb_6_1', round: 6, bracket: 'losers', roundName: 'Losers Finals', matchIndex: 0,
                    entrant1: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 }, entrant2: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 },
                    scores: [0, 0], targetScore, bestOf: Number(bestOf) || 0, matchDetails: '',
                    status: 'PENDING', winner: null, nextMatchId: 'gf_1', nextSlot: 2
                });
                const gf = {
                    id: 'gf_1', round: 7, bracket: 'grand_finals', roundName: 'Grand Finals', matchIndex: 0,
                    entrant1: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 }, entrant2: { name: 'TBD', seed: 0, score: 0, votes: 0, percent: 0 },
                    scores: [0, 0], targetScore, bestOf: Number(bestOf) || 0, matchDetails: '',
                    status: 'PENDING', winner: null, nextMatchId: null, nextSlot: 1
                };
                allMatches = [...allMatches, ...lbMatches, gf];
            }
        }

        sweepByes(allMatches);

        const firstPlayable = allMatches.find(m =>
            !m.isBye &&
            m.status === 'PENDING' &&
            m.entrant1?.name && m.entrant1.name !== 'TBD' && m.entrant1.name !== 'BYE' &&
            m.entrant2?.name && m.entrant2.name !== 'TBD' && m.entrant2.name !== 'BYE'
        );

        allMatches.forEach(m => {
            m.roundsBestOf = numRoundsBestOf;
            if (m.entrant1 && m.entrant1.rounds === undefined) m.entrant1.rounds = 0;
            if (m.entrant2 && m.entrant2.rounds === undefined) m.entrant2.rounds = 0;
        });

        const elimTourneyObj = {
            id: `tourney-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            title: title || 'StreamPulse Tournament',
            logo: String(logo || '').trim(),
            logoSize: String(logoSize || '').trim(),
            format,
            progressionMode,
            scoringType,
            bestOf: Number(bestOf) || 0,
            roundsBestOf: numRoundsBestOf,
            targetScore,
            entrantCount,
            bracketSize,
            roundCount,
            matchDuration: isPoll && matchDuration != null && matchDuration !== '' && Number(matchDuration) === 0 ? 0 : Math.max(10, Number(matchDuration) || 60),
            blind: Boolean(blind),
            numberVoting: numberVoting !== false,
            keywordVoting: keywordVoting !== false,
            celebration,
            allowVoteChange: Boolean(allowVoteChange),
            subMultiplier: Number(subMultiplier) || 1,
            tieBreaker,
            status: 'READY',
            activeMatchId: firstPlayable ? firstPlayable.id : (allMatches[0]?.id || null),
            highlightLive: true,
            champion: null,
            createdAt: new Date().toISOString(),
            matches: allMatches,
            entrantsList: cleanEntrants.filter(e => e.name !== 'BYE').map(e => e.tag ? `${e.name} [${e.tag}]` : e.name),
            announceChat: input.announceChat !== false,
            isPoll: Boolean(isPoll)
        };

        if (opts.buildOnly) return elimTourneyObj;

        if (isPoll) {
            archiveReplacedPollTournament();
            activePollTournament = elimTourneyObj;
            save();
            broadcastPollTournamentUpdate();
            return activePollTournament;
        } else {
            activeTournament = elimTourneyObj;
            save();
            broadcastTournamentUpdate();
            return activeTournament;
        }
    }

    function buildPollBracketRepair() {
        const tournament = activePollTournament;
        if (!tournament || tournament.format !== 'double' || ![4, 8, 16].includes(tournament.bracketSize) ||
            tournament.entrantCount !== tournament.bracketSize || tournament.status === 'COMPLETED' || tournament.champion) {
            throw new Error('This tournament cannot be safely repaired automatically');
        }
        const template = createTournament({
            format: 'double',
            entrants: Array.from({ length: tournament.bracketSize }, (_, i) => `Repair seed ${i + 1}`),
            bestOf: tournament.bestOf,
            roundsBestOf: tournament.roundsBestOf,
            targetScore: tournament.targetScore,
            isPoll: true
        }, { isPoll: true, buildOnly: true });
        const winners = template.matches.filter(m => m.bracket === 'winners');
        const matches = tournament.matches;
        if (!Array.isArray(matches) || matches.length !== winners.length ||
            new Set(matches.map(m => m.id)).size !== winners.length ||
            winners.some(m => !matches.some(saved => saved.id === m.id && saved.bracket === 'winners'))) {
            throw new Error('Repair requires an intact winners bracket with no saved losers or finals matches');
        }
        const firstRound = matches.filter(m => m.round === 1);
        const names = firstRound.flatMap(m => [m.entrant1?.name, m.entrant2?.name]);
        if (names.length !== tournament.bracketSize || new Set(names).size !== names.length ||
            names.some(name => !name || name === 'TBD' || name === 'BYE')) {
            throw new Error('Repair requires distinct, fully seeded entrants without BYEs');
        }

        const draft = JSON.parse(JSON.stringify(tournament));
        const byId = new Map(draft.matches.map(m => [m.id, m]));
        const additions = template.matches.filter(m => m.bracket !== 'winners');
        const addedById = new Map(additions.map(m => [m.id, m]));
        let completed = 0;
        for (const shape of winners) {
            const match = byId.get(shape.id);
            if (match.round !== shape.round || !['PENDING', 'ACTIVE', 'COMPLETED'].includes(match.status) ||
                (match.status !== 'COMPLETED' && match.winner)) {
                throw new Error(`Cannot safely recover result for ${match.id}`);
            }
            if (match.status === 'COMPLETED') {
                if (!match.entrant1?.name || !match.entrant2?.name ||
                    match.entrant1.name === match.entrant2.name ||
                    ![match.entrant1.name, match.entrant2.name].includes(match.winner) ||
                    !names.includes(match.entrant1.name) || !names.includes(match.entrant2.name)) {
                    throw new Error(`Cannot safely recover result for ${match.id}`);
                }
                completed++;
            }
            if (shape.nextMatchId !== 'gf_1') {
                const next = byId.get(shape.nextMatchId);
                if (!next || match.nextMatchId !== shape.nextMatchId || match.nextSlot !== shape.nextSlot) {
                    throw new Error(`Winners routing is inconsistent at ${match.id}`);
                }
                const savedNextName = next[`entrant${shape.nextSlot}`]?.name || 'TBD';
                if (savedNextName !== (match.status === 'COMPLETED' ? match.winner : 'TBD')) {
                    throw new Error(`Winners results are inconsistent at ${match.id}`);
                }
            }
            match.nextMatchId = shape.nextMatchId;
            match.nextSlot = shape.nextSlot;
            match.loserNextMatchId = shape.loserNextMatchId;
            match.loserNextSlot = shape.loserNextSlot;
            if (shape.nextMatchId === 'gf_1') match.roundName = shape.roundName;
            if (match.status === 'COMPLETED') {
                const winner = match.entrant1.name === match.winner ? match.entrant1 : match.entrant2;
                const loser = winner === match.entrant1 ? match.entrant2 : match.entrant1;
                const resetEntrant = entrant => ({ ...entrant, score: 0, rounds: 0, votes: 0, percent: 0 });
                const loserMatch = addedById.get(shape.loserNextMatchId);
                if (!loserMatch) throw new Error(`Missing loser destination for ${match.id}`);
                loserMatch[`entrant${shape.loserNextSlot}`] = resetEntrant(loser);
                if (shape.nextMatchId === 'gf_1') addedById.get('gf_1').entrant1 = resetEntrant(winner);
            }
        }
        additions.forEach(match => {
            match.entrants = [match.entrant1?.name || 'TBD', match.entrant2?.name || 'TBD'];
        });
        draft.matches.push(...additions);
        const fingerprint = crypto.createHash('sha256').update(JSON.stringify(tournament)).digest('hex');
        return {
            draft,
            preview: {
                tournamentId: tournament.id,
                fingerprint,
                completedWinners: completed,
                losersMatches: additions.filter(m => m.bracket === 'losers').length,
                readyLosersMatches: additions.filter(m => m.bracket === 'losers' &&
                    m.entrant1?.name !== 'TBD' && m.entrant2?.name !== 'TBD').length
            }
        };
    }

    function previewPollBracketRepair() {
        return buildPollBracketRepair().preview;
    }

    function repairPollBracket({ tournamentId, fingerprint } = {}) {
        const { draft, preview } = buildPollBracketRepair();
        if (!tournamentId || tournamentId !== preview.tournamentId || !fingerprint || fingerprint !== preview.fingerprint) {
            throw new Error('Tournament changed since the repair preview; review it again');
        }
        const backupPath = path.join(dataDir, `polls-before-bracket-repair-${crypto.randomUUID()}.json`);
        flush();
        fs.copyFileSync(filePath, backupPath, fs.constants.COPYFILE_EXCL);
        const original = activePollTournament;
        activePollTournament = draft;
        try {
            save({ atomic: true, throwOnError: true });
        } catch (err) {
            activePollTournament = original;
            throw err;
        }
        broadcastPollTournamentUpdate();
        return { tournament: activePollTournament, backup: path.basename(backupPath) };
    }

    function resolveTargetTournament(matchId, isPoll = false) {
        if (isPoll === true) {
            return { tournament: activePollTournament, isPoll: true };
        }
        if (isPoll === false) {
            return { tournament: activeTournament, isPoll: false };
        }
        if (matchId && activeTournament?.matches?.some(m => m.id === matchId)) {
            return { tournament: activeTournament, isPoll: false };
        }
        if (matchId && activePollTournament?.matches?.some(m => m.id === matchId)) {
            return { tournament: activePollTournament, isPoll: true };
        }
        return {
            tournament: activeTournament || activePollTournament,
            isPoll: Boolean(!activeTournament && activePollTournament)
        };
    }

    function toggleBlind() {
        if (!activePoll) return null;
        if (!activePoll.settings) activePoll.settings = {};
        activePoll.settings.blind = !activePoll.settings.blind;
        broadcastUpdate();
        save();
        return getPublicPayload(activePoll);
    }

    function toggleVoting() {
        if (!activePoll) return null;
        if (!activePoll.settings) activePoll.settings = {};
        activePoll.settings.keywordVoting = activePoll.settings.keywordVoting === false ? true : false;
        broadcastUpdate();
        save();
        return getPublicPayload(activePoll);
    }

    function parseVotingRuleBool(raw) {
        if (typeof raw === 'boolean') return raw;
        if (raw === 1 || raw === '1' || String(raw).trim().toLowerCase() === 'true') return true;
        if (raw === 0 || raw === '0' || String(raw).trim().toLowerCase() === 'false') return false;
        return null;
    }

    function updatePollVotingSettings(settings = {}) {
        if (!activePoll || activePoll.status !== 'ACTIVE') throw new Error('No active poll');
        const keys = ['numberVoting', 'keywordVoting', 'allowVoteChange'];
        const updates = keys.filter(key => settings[key] !== undefined);
        const parsed = {};
        for (const key of updates) {
            const val = parseVotingRuleBool(settings[key]);
            if (val === null) throw new Error('Provide boolean voting rules');
            parsed[key] = val;
        }
        if (!updates.length) throw new Error('Provide boolean voting rules');
        const linked = getLinkedTournament(activePoll);
        activePoll.settings ||= {};
        for (const key of updates) {
            activePoll.settings[key] = parsed[key];
            if (linked) linked.tournament[key] = parsed[key];
        }
        save();
        broadcastUpdate();
        if (linked?.isPoll) broadcastPollTournamentUpdate();
        else if (linked) broadcastTournamentUpdate();
        return getPublicPayload(activePoll);
    }

    function getTournament({ isPoll = false } = {}) {
        const t = getPublicTournament(isPoll ? activePollTournament : activeTournament);
        if (!t) return null;
        let activeMatch = null;
        if (t.matches && t.matches.length) {
            if (t.activeMatchId) {
                activeMatch = t.matches.find(m => m.id === t.activeMatchId) || null;
            }
            if (!activeMatch) {
                activeMatch = t.matches.find(m => m.status === 'ACTIVE') ||
                    t.matches.find(m => m.status === 'READY' && !m.isBye) ||
                    t.matches.find(m => !m.isBye && !m.winner) ||
                    t.matches[0] || null;
            }
        }
        let enrichedMatch = null;
        if (activeMatch) {
            const e1Score = Number(activeMatch.e1Score ?? activeMatch.entrant1?.score ?? 0);
            const e2Score = Number(activeMatch.e2Score ?? activeMatch.entrant2?.score ?? 0);
            const targetScore = Number(activeMatch.targetScore ?? t.targetScore ?? 0);
            const blindActiveMatch = activePoll?.status === 'ACTIVE' && activePoll.settings?.blind &&
                activePoll.tournamentMatchId === activeMatch.id && getLinkedTournament(activePoll)?.tournament.id === t.id;
            let pendingWinner = null;
            if (targetScore > 0 && !blindActiveMatch) {
                if (e1Score >= targetScore) pendingWinner = activeMatch.entrant1?.name || 'Entrant 1';
                else if (e2Score >= targetScore) pendingWinner = activeMatch.entrant2?.name || 'Entrant 2';
            }
            const winReady = !blindActiveMatch && Boolean(pendingWinner || (targetScore > 0 && (e1Score >= targetScore - 1 || e2Score >= targetScore - 1)));
            enrichedMatch = {
                ...activeMatch,
                e1Score,
                e2Score,
                pendingWinner,
                winReady
            };
        }
        return {
            ...t,
            active: t.status === 'ACTIVE',
            activeMatch: enrichedMatch
        };
    }

    function startTournamentMatch(matchId, { isPoll = false } = {}) {
        const { tournament: targetTourney, isPoll: isPollTourney } = resolveTargetTournament(matchId, isPoll);
        if (!targetTourney) throw new Error('No active tournament');
        const match = targetTourney.matches.find(m => m.id === matchId);
        if (!match) throw new Error(`Match ${matchId} not found`);
        if (match.isBye || match.entrant1?.name === 'BYE' || match.entrant2?.name === 'BYE') {
            throw new Error('Cannot start a BYE match — this competitor automatically advances to the next round');
        }

        if (!match.entrant1?.name || match.entrant1.name === 'TBD' || !match.entrant2?.name || match.entrant2.name === 'TBD') {
            throw new Error('Both match participants must be decided before starting');
        }
        if (match.status === 'COMPLETED') {
            throw new Error('Reset this match before starting its vote again');
        }
        if (activePoll?.status === 'ACTIVE') {
            throw new Error('End the current poll before starting another match');
        }

        match.status = 'ACTIVE';
        targetTourney.activeMatchId = match.id;
        targetTourney.status = 'IN_PROGRESS';

        // Launch native poll for matchup
        const poll = createPoll({
            title: `${targetTourney.title} — ${match.roundName}: ${match.entrant1.name} vs ${match.entrant2.name}`,
            choices: [match.entrant1.name, match.entrant2.name],
            duration: targetTourney.matchDuration,
            blind: targetTourney.blind,
            numberVoting: targetTourney.numberVoting !== false,
            keywordVoting: targetTourney.keywordVoting !== false,
            allowVoteChange: Boolean(targetTourney.allowVoteChange),
            subMultiplier: targetTourney.subMultiplier,
            tournamentMatchId: match.id,
            tournamentId: targetTourney.id,
            celebration: targetTourney.celebration || { sound: '', confetti: true },
            announceChat: targetTourney.announceChat !== false
        });

        save();
        if (isPollTourney) broadcastPollTournamentUpdate();
        else broadcastTournamentUpdate();
        return { match: getPublicMatchResult(match, targetTourney).match, poll };
    }
    function validateMatchResult(tournament, match, winnerName) {
        if (match.isBye || [match.entrant1, match.entrant2].some(e => !e?.name || ['BYE', 'TBD'].includes(e.name))) {
            throw new Error('Both match participants must be decided before advancing');
        }
        const wName = String(winnerName || match.entrant1.name).trim();
        const isDraw = wName === 'DRAW' || wName === 'TIE';
        if (isDraw && (tournament.format !== 'roundRobin' || !tournament.allowDraws)) {
            throw new Error('Draws are only allowed in round robin tournaments with draws enabled');
        }
        if (!isDraw && ![match.entrant1.name, match.entrant2.name].includes(wName)) {
            throw new Error('Winner must be a match participant');
        }
        const normalizedWinner = isDraw ? 'DRAW' : wName;
        if (match.status === 'COMPLETED' && match.winner !== normalizedWinner) {
            throw new Error('Reset this match before changing its result');
        }
        return { wName: normalizedWinner, isDraw };
    }

    function advanceTournamentMatch(matchId, winnerName, { isPoll = false } = {}) {
        const { tournament: targetTourney, isPoll: isPollTourney } = resolveTargetTournament(matchId, isPoll);
        if (!targetTourney) return null;
        const match = targetTourney.matches.find(m => m.id === matchId);
        if (!match) return null;
        const linkedPoll = getLinkedTournament(activePoll)?.tournament === targetTourney;
        if (linkedPoll && activePoll.tournamentMatchId !== match.id) {
            throw new Error('End the current match vote before advancing a tournament match');
        }
        const { wName, isDraw } = validateMatchResult(targetTourney, match, winnerName);
        if (match.status === 'COMPLETED') return getPublicTournament(targetTourney);
        if (linkedPoll) finishPoll('COMPLETED', { advanceLinked: false, winnerName: wName });
        match.status = 'COMPLETED';
        match.winner = isDraw ? 'DRAW' : wName;
        match.isDraw = isDraw;

        const isEntrant1Winner = !isDraw && match.entrant1?.name === wName;
        const winnerObj = isDraw ? null : (isEntrant1Winner ? match.entrant1 : match.entrant2);
        const loserObj = isDraw ? null : (isEntrant1Winner ? match.entrant2 : match.entrant1);

        // Advance winner to next match
        if (targetTourney.format === 'roundRobin') {
            recalculateRoundRobinStandings(targetTourney);
            const nextPending = targetTourney.matches.find(m => m.status === 'PENDING');
            if (targetTourney.highlightLive !== false && targetTourney.activeMatchId === match.id) {
                targetTourney.activeMatchId = nextPending ? nextPending.id : null;
            }
            if (targetTourney.status === 'COMPLETED') {
                archiveTournament(targetTourney, isPollTourney);

                log(`[Tournament] Round Robin completed! Champion: "${targetTourney.champion}"!`);
                if (targetTourney.announceChat !== false && chatbotAnnouncer?.announceTournamentChampion) {
                    Promise.resolve().then(() => chatbotAnnouncer.announceTournamentChampion(targetTourney)).catch(() => {});
                }
                try {
                    onAlert({
                        type: 'poll_end',
                        title: `${targetTourney.title} Champion`,
                        winner: targetTourney.champion,
                        votes: 0,
                        percent: 100,
                        total_votes: 0,
                        user: targetTourney.champion,
                        celebration: targetTourney.celebration || { confetti: true }
                    });
                } catch (err) {
                    error('[Tournament] Alert error:', err.message);
                }
            }
        } else if (targetTourney.format === 'double' && match.id === 'gf_1' &&
            winnerObj === match.entrant2 && match.entrant1?.name !== match.entrant2?.name) {
            const resetEntrant = entrant => ({ ...entrant, score: 0, rounds: 0, votes: 0, percent: 0 });
            const reset = {
                ...match,
                id: 'gf_reset',
                round: match.round + 1,
                roundName: 'Grand Finals Reset',
                entrant1: resetEntrant(match.entrant1),
                entrant2: resetEntrant(match.entrant2),
                entrants: [match.entrant1.name, match.entrant2.name],
                scores: [0, 0],
                status: 'PENDING',
                winner: null,
                isDraw: false,
                pendingWinner: null,
                nextMatchId: null
            };
            targetTourney.matches.push(reset);
            targetTourney.status = 'IN_PROGRESS';
            targetTourney.champion = null;
            targetTourney.endedAt = null;
            if (targetTourney.activeMatchId === match.id) targetTourney.activeMatchId = reset.id;
        } else if (match.nextMatchId) {
            const nextMatch = targetTourney.matches.find(m => m.id === match.nextMatchId);
            if (nextMatch) {
                const targetObj = { name: wName, tag: winnerObj?.tag || '', color: winnerObj?.color || '', seed: winnerObj?.seed || 0, score: 0, rounds: 0, votes: 0, percent: 0 };
                if (match.nextSlot === 1) nextMatch.entrant1 = targetObj;
                else nextMatch.entrant2 = targetObj;
                nextMatch.entrants = [nextMatch.entrant1?.name || 'TBD', nextMatch.entrant2?.name || 'TBD'];
            }
            const nextPlayable = targetTourney.matches.find(m =>
                !m.isBye && m.status === 'PENDING' &&
                m.entrant1?.name && m.entrant1.name !== 'TBD' && m.entrant1.name !== 'BYE' &&
                m.entrant2?.name && m.entrant2.name !== 'TBD' && m.entrant2.name !== 'BYE'
            );
            if (targetTourney.highlightLive !== false && targetTourney.activeMatchId === match.id) {
                targetTourney.activeMatchId = nextPlayable ? nextPlayable.id : null;
            }
        } else {
            // Grand Finals completed! Crown tournament champion!
            targetTourney.status = 'COMPLETED';
            targetTourney.champion = wName;
            targetTourney.endedAt = new Date().toISOString();
            archiveTournament(targetTourney, isPollTourney);

            log(`[Tournament] Champion crowned: "${wName}" in "${targetTourney.title}"!`);
            if (targetTourney.announceChat !== false && chatbotAnnouncer?.announceTournamentChampion) {
                Promise.resolve().then(() => chatbotAnnouncer.announceTournamentChampion(targetTourney)).catch(() => {});
            }
            try {
                onAlert({
                    type: 'poll_end',
                    title: `${targetTourney.title} Champion`,
                    winner: wName,
                    votes: (match.entrant1?.votes || 0) + (match.entrant2?.votes || 0),
                    percent: 100,
                    total_votes: (match.entrant1?.votes || 0) + (match.entrant2?.votes || 0),
                    user: wName,
                    celebration: targetTourney.celebration || { confetti: true }
                });
            } catch (err) {
                error('[Tournament] Alert error:', err.message);
            }
        }

        // Handle double elimination loser routing
        if (targetTourney.format === 'double' && match.loserNextMatchId && loserObj && loserObj.name !== 'BYE' && loserObj.name !== 'TBD') {
            const loserMatch = targetTourney.matches.find(m => m.id === match.loserNextMatchId);
            if (loserMatch) {
                const targetLoser = {
                    name: loserObj.name,
                    tag: loserObj.tag || '',
                    color: loserObj.color || '',
                    seed: loserObj.seed || 0,
                    score: 0,
                    rounds: 0,
                    votes: 0,
                    percent: 0
                };
                if (match.loserNextSlot === 1) loserMatch.entrant1 = targetLoser;
                else loserMatch.entrant2 = targetLoser;
                loserMatch.entrants = [loserMatch.entrant1?.name || 'TBD', loserMatch.entrant2?.name || 'TBD'];
                if (loserMatch.entrant1?.name === 'BYE' || loserMatch.entrant2?.name === 'BYE') {
                    sweepByes(targetTourney.matches);
                }
            }
        }

        save();
        if (isPollTourney) broadcastPollTournamentUpdate();
        else broadcastTournamentUpdate();
        return getPublicTournament(targetTourney);
    }

    function updateMatchScore(matchId, {
        entrant1Score, entrant2Score, entrant, entrantIndex, delta, score, winner, matchDetails,
        entrant1Tag, entrant2Tag, entrant1Rounds, entrant2Rounds, rounds, roundDelta,
        entrant1Color, entrant2Color, color, preserveActiveMatch = false, isPoll = false
    } = {}) {
        const { tournament: targetTourney, isPoll: isPollTourney } = resolveTargetTournament(matchId, isPoll);
        if (!targetTourney) throw new Error('No active tournament');
        const match = targetTourney.matches.find(m => m.id === matchId);
        if (!match) throw new Error(`Match ${matchId} not found`);
        if (winner && getLinkedTournament(activePoll)?.tournament === targetTourney &&
            activePoll.tournamentMatchId !== match.id) {
            throw new Error('End the current match vote before advancing a tournament match');
        }
        if (winner) validateMatchResult(targetTourney, match, winner);
        const wasCompleted = match.status === 'COMPLETED';

        if (entrant === undefined && (entrantIndex === 0 || entrantIndex === 1)) {
            entrant = entrantIndex === 0 ? match.entrant1?.name : match.entrant2?.name;
        }

        if (delta !== undefined && (entrantIndex === 0 || entrantIndex === 1 || entrant !== undefined)) {
            const d = parseInt(delta, 10) || 0;
            if (entrantIndex === 0 || (entrant && match.entrant1?.name === entrant)) {
                entrant1Score = Math.max(0, (match.entrant1?.score || 0) + d);
            } else if (entrantIndex === 1 || (entrant && match.entrant2?.name === entrant)) {
                entrant2Score = Math.max(0, (match.entrant2?.score || 0) + d);
            }
        }

        if (entrant !== undefined && score !== undefined) {
            if (match.entrant1?.name === entrant) entrant1Score = score;
            else if (match.entrant2?.name === entrant) entrant2Score = score;
        }

        if (entrant !== undefined && rounds !== undefined) {
            if (match.entrant1?.name === entrant) entrant1Rounds = rounds;
            else if (match.entrant2?.name === entrant) entrant2Rounds = rounds;
        }

        if (entrant !== undefined && color !== undefined) {
            if (match.entrant1?.name === entrant) entrant1Color = color;
            else if (match.entrant2?.name === entrant) entrant2Color = color;
        }

        if (entrant1Color !== undefined && match.entrant1) {
            match.entrant1.color = String(entrant1Color).trim();
            const e1Name = match.entrant1.name;
            targetTourney.matches.forEach(m => {
                if (m.entrant1 && m.entrant1.name === e1Name) m.entrant1.color = match.entrant1.color;
                if (m.entrant2 && m.entrant2.name === e1Name) m.entrant2.color = match.entrant1.color;
            });
        }
        if (entrant2Color !== undefined && match.entrant2) {
            match.entrant2.color = String(entrant2Color).trim();
            const e2Name = match.entrant2.name;
            targetTourney.matches.forEach(m => {
                if (m.entrant1 && m.entrant1.name === e2Name) m.entrant1.color = match.entrant2.color;
                if (m.entrant2 && m.entrant2.name === e2Name) m.entrant2.color = match.entrant2.color;
            });
        }

        const maxGameScore = Number(match.targetScore || targetTourney.targetScore) || 0;

        if (entrant1Score !== undefined) {
            let s1 = Math.max(0, parseInt(entrant1Score, 10) || 0);
            if (maxGameScore > 0) s1 = Math.min(maxGameScore, s1);
            if (match.entrant1) match.entrant1.score = s1;
            if (Array.isArray(match.scores)) match.scores[0] = s1;
        }
        if (entrant2Score !== undefined) {
            let s2 = Math.max(0, parseInt(entrant2Score, 10) || 0);
            if (maxGameScore > 0) s2 = Math.min(maxGameScore, s2);
            if (match.entrant2) match.entrant2.score = s2;
            if (Array.isArray(match.scores)) match.scores[1] = s2;
        }
        const seriesDecided = maxGameScore > 0 && (
            (match.entrant1?.score || 0) >= maxGameScore ||
            (match.entrant2?.score || 0) >= maxGameScore
        );
        if (entrant1Rounds !== undefined && match.entrant1) {
            match.entrant1.rounds = seriesDecided ? 0 : Math.max(0, parseInt(entrant1Rounds, 10) || 0);
        }
        if (entrant2Rounds !== undefined && match.entrant2) {
            match.entrant2.rounds = seriesDecided ? 0 : Math.max(0, parseInt(entrant2Rounds, 10) || 0);
        }
        if (roundDelta !== undefined && entrant !== undefined) {
            const rd = parseInt(roundDelta, 10) || 0;
            if (!seriesDecided || rd < 0) {
                if (match.entrant1?.name === entrant) {
                    match.entrant1.rounds = Math.max(0, (match.entrant1.rounds || 0) + rd);
                } else if (match.entrant2?.name === entrant) {
                    match.entrant2.rounds = Math.max(0, (match.entrant2.rounds || 0) + rd);
                }
            }
        }

        // Automatic game score advancement when rounds target is achieved
        const rb = Number(match.roundsBestOf || targetTourney.roundsBestOf) || 0;
        const targetRounds = rb > 0 ? Math.ceil(rb / 2) : 0;
        if (targetRounds > 0 && !seriesDecided) {
            if ((match.entrant1?.rounds || 0) >= targetRounds) {
                match.entrant1.rounds = 0;
                if (match.entrant2) match.entrant2.rounds = 0;
                const nextS1 = (match.entrant1.score || 0) + 1;
                match.entrant1.score = maxGameScore > 0 ? Math.min(maxGameScore, nextS1) : nextS1;
                if (Array.isArray(match.scores)) match.scores[0] = match.entrant1.score;
            } else if ((match.entrant2?.rounds || 0) >= targetRounds) {
                if (match.entrant1) match.entrant1.rounds = 0;
                match.entrant2.rounds = 0;
                const nextS2 = (match.entrant2.score || 0) + 1;
                match.entrant2.score = maxGameScore > 0 ? Math.min(maxGameScore, nextS2) : nextS2;
                if (Array.isArray(match.scores)) match.scores[1] = match.entrant2.score;
            } else {
                if (match.entrant1) match.entrant1.rounds = Math.min(targetRounds - 1, match.entrant1.rounds || 0);
                if (match.entrant2) match.entrant2.rounds = Math.min(targetRounds - 1, match.entrant2.rounds || 0);
            }
        } else {
            if (match.entrant1) match.entrant1.rounds = 0;
            if (match.entrant2) match.entrant2.rounds = 0;
        }

        if (entrant1Tag !== undefined && match.entrant1) {
            match.entrant1.tag = String(entrant1Tag).trim();
        }
        if (entrant2Tag !== undefined && match.entrant2) {
            match.entrant2.tag = String(entrant2Tag).trim();
        }
        if (matchDetails !== undefined) {
            match.matchDetails = String(matchDetails).trim();
        }

        if (!preserveActiveMatch && targetTourney.highlightLive !== false) {
            targetTourney.activeMatchId = match.id;
        }
        if (match.status === 'PENDING') {
            match.status = 'ACTIVE';
        }
        if (targetTourney.status === 'READY') {
            targetTourney.status = 'IN_PROGRESS';
        }

        match.pendingWinner = null;
        if (!winner && match.targetScore > 0) {
            if (match.entrant1.score >= match.targetScore && match.entrant1.name !== 'TBD') match.pendingWinner = match.entrant1.name;
            else if (match.entrant2.score >= match.targetScore && match.entrant2.name !== 'TBD') match.pendingWinner = match.entrant2.name;
        }

        if (winner && !wasCompleted) {
            advanceTournamentMatch(match.id, winner, { isPoll: isPollTourney });
        } else {
            recalculateRoundRobinStandings(targetTourney);
            save();
            if (isPollTourney) broadcastPollTournamentUpdate();
            else broadcastTournamentUpdate();
        }

        return { ...getPublicMatchResult(match, targetTourney), autoAdvanced: Boolean(winner) };
    }

    function selectActiveMatch(matchId, { isPoll = false } = {}) {
        const { tournament: targetTourney, isPoll: isPollTourney } = resolveTargetTournament(matchId, isPoll);
        if (!targetTourney) throw new Error('No active tournament');

        if (!matchId || matchId === 'none' || matchId === 'null') {
            targetTourney.activeMatchId = null;
            save();
            if (isPollTourney) broadcastPollTournamentUpdate();
            else broadcastTournamentUpdate();
            return getPublicMatchResult(null, targetTourney);
        }

        const match = targetTourney.matches.find(m => m.id === matchId);
        if (!match) throw new Error(`Match ${matchId} not found`);

        targetTourney.activeMatchId = match.id;
        if ((!isPollTourney || targetTourney.progressionMode === 'manual') &&
            match.status === 'PENDING' && match.entrant1?.name !== 'TBD' && match.entrant2?.name !== 'TBD') {
            match.status = 'ACTIVE';
        }
        save();
        if (isPollTourney) broadcastPollTournamentUpdate();
        else broadcastTournamentUpdate();
        return getPublicMatchResult(match, targetTourney);
    }

    function cascadeClearDownstream(startMatchId, oldWinnerName, targetTourney = activeTournament) {
        if (!targetTourney || !Array.isArray(targetTourney.matches)) return;
        const visitedEdges = new Set();

        function clearStep(mId, winnerName) {
            if (!mId) return;

            const current = targetTourney.matches.find(m => m.id === mId);
            if (!current) return;

            const loserName = winnerName === current.entrant1?.name ? current.entrant2?.name : current.entrant1?.name;
            const downstreams = targetTourney.matches.filter(m =>
                m.id !== current.id && !visitedEdges.has(`${current.id}->${m.id}`) &&
                (m.id === current.nextMatchId || (winnerName && m.id === current.loserNextMatchId))
            );

            for (const ds of downstreams) {
                visitedEdges.add(`${current.id}->${ds.id}`);
                const nextWinner = ds.winner;
                if (ds.id === current.nextMatchId) {
                    if (current.nextSlot === 1 || ds.entrant1?.name === winnerName) {
                        ds.entrant1 = { name: 'TBD', seed: 0, score: 0, rounds: 0, votes: 0, percent: 0 };
                    }
                    if (current.nextSlot === 2 || ds.entrant2?.name === winnerName) {
                        ds.entrant2 = { name: 'TBD', seed: 0, score: 0, rounds: 0, votes: 0, percent: 0 };
                    }
                }
                if (winnerName && ds.id === current.loserNextMatchId) {
                    if (current.loserNextSlot === 1 || ds.entrant1?.name === loserName) {
                        ds.entrant1 = { name: 'TBD', seed: 0, score: 0, rounds: 0, votes: 0, percent: 0 };
                    }
                    if (current.loserNextSlot === 2 || ds.entrant2?.name === loserName) {
                        ds.entrant2 = { name: 'TBD', seed: 0, score: 0, rounds: 0, votes: 0, percent: 0 };
                    }
                }
                ds.entrants = [ds.entrant1?.name || 'TBD', ds.entrant2?.name || 'TBD'];
                ds.status = 'PENDING';
                ds.winner = null;
                ds.isDraw = false;
                ds.pendingWinner = null;
                ds.scores = [0, 0];
                if (ds.entrant1) { ds.entrant1.score = 0; ds.entrant1.rounds = 0; ds.entrant1.votes = 0; ds.entrant1.percent = 0; }
                if (ds.entrant2) { ds.entrant2.score = 0; ds.entrant2.rounds = 0; ds.entrant2.votes = 0; ds.entrant2.percent = 0; }

                clearStep(ds.id, nextWinner);
            }
        }

        clearStep(startMatchId, oldWinnerName);

        const grandFinal = targetTourney.matches.find(m => m.id === 'gf_1');
        if (grandFinal && grandFinal.status !== 'COMPLETED') {
            targetTourney.matches = targetTourney.matches.filter(m => m.id !== 'gf_reset');
            if (targetTourney.activeMatchId === 'gf_reset') targetTourney.activeMatchId = null;
        }

        if (targetTourney.champion && (targetTourney.champion === oldWinnerName || !targetTourney.matches.some(m => m.roundName === 'Grand Finals' && m.status === 'COMPLETED'))) {
            targetTourney.champion = null;
            targetTourney.endedAt = null;
            if (targetTourney.status === 'COMPLETED') {
                targetTourney.status = 'IN_PROGRESS';
            }
        }
    }

    function rollbackTournamentMatch(matchId, { isPoll = false } = {}) {
        const { tournament: targetTourney, isPoll: isPollTourney } = resolveTargetTournament(matchId, isPoll);
        if (!targetTourney) throw new Error('No active tournament');
        const match = targetTourney.matches.find(m => m.id === matchId);
        if (!match) throw new Error(`Match ${matchId} not found`);
        if (getLinkedTournament(activePoll)?.tournament === targetTourney) {
            throw new Error('End the current match vote before rolling back a tournament match');
        }

        const oldWinner = match.winner;
        match.status = 'ACTIVE';
        match.winner = null;
        match.isDraw = false;
        match.pendingWinner = null;
        if (match.entrant1) { match.entrant1.score = 0; match.entrant1.rounds = 0; match.entrant1.votes = 0; match.entrant1.percent = 0; }
        if (match.entrant2) { match.entrant2.score = 0; match.entrant2.rounds = 0; match.entrant2.votes = 0; match.entrant2.percent = 0; }
        match.scores = [0, 0];

        cascadeClearDownstream(match.id, oldWinner, targetTourney);

        targetTourney.activeMatchId = match.id;
        targetTourney.status = 'IN_PROGRESS';
        targetTourney.champion = null;
        targetTourney.endedAt = null;
        recalculateRoundRobinStandings(targetTourney);
        save();
        if (isPollTourney) broadcastPollTournamentUpdate();
        else broadcastTournamentUpdate();
        return getPublicMatchResult(match, targetTourney);
    }

    function resetMatch(matchId, { isPoll = false } = {}) {
        const { tournament: targetTourney, isPoll: isPollTourney } = resolveTargetTournament(matchId, isPoll);
        if (!targetTourney) throw new Error('No active tournament');
        const match = targetTourney.matches.find(m => m.id === matchId);
        if (!match) throw new Error(`Match ${matchId} not found`);
        if (getLinkedTournament(activePoll)?.tournament === targetTourney) {
            throw new Error('End the current match vote before resetting a tournament match');
        }

        const oldWinner = match.winner;
        match.status = 'PENDING';
        match.winner = null;
        match.isDraw = false;
        match.pendingWinner = null;
        if (match.entrant1) { match.entrant1.score = 0; match.entrant1.rounds = 0; match.entrant1.votes = 0; match.entrant1.percent = 0; }
        if (match.entrant2) { match.entrant2.score = 0; match.entrant2.rounds = 0; match.entrant2.votes = 0; match.entrant2.percent = 0; }
        match.scores = [0, 0];

        cascadeClearDownstream(match.id, oldWinner, targetTourney);
        targetTourney.champion = null;
        targetTourney.endedAt = null;
        if (targetTourney.status === 'COMPLETED') targetTourney.status = 'IN_PROGRESS';
        recalculateRoundRobinStandings(targetTourney);

        save();
        if (isPollTourney) broadcastPollTournamentUpdate();
        else broadcastTournamentUpdate();
        return getPublicMatchResult(match, targetTourney);
    }

    function updateTournamentSettings(settings = {}, { isPoll = false } = {}) {
        if (settings.isPoll !== undefined) isPoll = Boolean(settings.isPoll);
        const { tournament: targetTourney, isPoll: isPollTourney } = resolveTargetTournament(settings.activeMatchId, isPoll);
        if (!targetTourney) throw new Error('No active tournament');
        if (settings.tieBreaker !== undefined) validateTournamentConfiguration({ tieBreaker: settings.tieBreaker });
        if (settings.title) targetTourney.title = String(settings.title).trim();
        if (settings.logo !== undefined) targetTourney.logo = String(settings.logo || '').trim();
        if (settings.logoSize !== undefined) targetTourney.logoSize = String(settings.logoSize || '').trim();
        if (settings.progressionMode) targetTourney.progressionMode = settings.progressionMode;
        if (settings.scoringType) targetTourney.scoringType = settings.scoringType;
        if (settings.bestOf !== undefined) {
            targetTourney.bestOf = Number(settings.bestOf) || 0;
            const targetScore = settings.targetScore !== undefined
                ? (Number(settings.targetScore) || 0)
                : (targetTourney.bestOf > 0 ? Math.ceil(targetTourney.bestOf / 2) : 0);
            targetTourney.targetScore = targetScore;
            targetTourney.matches.forEach(m => {
                m.bestOf = targetTourney.bestOf;
                m.targetScore = targetScore;
                if (targetScore > 0 && !m.winner) {
                    if (m.entrant1) m.entrant1.score = Math.min(targetScore, m.entrant1.score || 0);
                    if (m.entrant2) m.entrant2.score = Math.min(targetScore, m.entrant2.score || 0);
                    if (Array.isArray(m.scores)) {
                        m.scores[0] = Math.min(targetScore, m.scores[0] || 0);
                        m.scores[1] = Math.min(targetScore, m.scores[1] || 0);
                    }
                }
            });
        } else if (settings.targetScore !== undefined) {
            const targetScore = Number(settings.targetScore) || 0;
            targetTourney.targetScore = targetScore;
            targetTourney.matches.forEach(m => {
                m.targetScore = targetScore;
                if (targetScore > 0 && !m.winner) {
                    if (m.entrant1) m.entrant1.score = Math.min(targetScore, m.entrant1.score || 0);
                    if (m.entrant2) m.entrant2.score = Math.min(targetScore, m.entrant2.score || 0);
                    if (Array.isArray(m.scores)) {
                        m.scores[0] = Math.min(targetScore, m.scores[0] || 0);
                        m.scores[1] = Math.min(targetScore, m.scores[1] || 0);
                    }
                }
            });
        }
        if (settings.roundsBestOf !== undefined) {
            const rb = Math.max(0, parseInt(settings.roundsBestOf, 10) || 0);
            targetTourney.roundsBestOf = rb;
            targetTourney.matches.forEach(m => {
                m.roundsBestOf = rb;
            });
        }
        if (settings.matchDuration !== undefined) {
            const dur = isPollTourney && settings.matchDuration != null && settings.matchDuration !== '' && Number(settings.matchDuration) === 0 ? 0 : Math.max(10, Number(settings.matchDuration) || 60);
            targetTourney.matchDuration = dur;
            // Also update any currently active match poll
            if (getLinkedTournament(activePoll)?.tournament === targetTourney) {
                if (settings.updateActiveMatchTimer !== false) {
                    activePoll.duration = dur;
                    const now = Date.now();
                    const start = activePoll.startedAt ? new Date(activePoll.startedAt).getTime() : now;
                    activePoll.remainingSeconds = Math.max(0, Math.ceil(dur - (now - start) / 1000));
                    broadcastToOverlays('poll-update', getPublicPayload(activePoll));
                }
            }
        }
        if (settings.extendDuration) {
            const addSec = parseInt(settings.extendDuration, 10) || 30;
            if (getLinkedTournament(activePoll)?.tournament === targetTourney) {
                extendPoll(addSec);
            }
        }
        if (settings.blind !== undefined) targetTourney.blind = Boolean(settings.blind);
        let activePollRulesChanged = false;
        for (const key of ['numberVoting', 'keywordVoting', 'allowVoteChange']) {
            if (settings[key] === undefined) continue;
            const parsed = parseVotingRuleBool(settings[key]);
            if (parsed === null) throw new Error(`Invalid boolean value for ${key}`);
            targetTourney[key] = parsed;
            if (getLinkedTournament(activePoll)?.tournament === targetTourney) {
                activePoll.settings[key] = targetTourney[key];
                activePollRulesChanged = true;
            }
        }
        if (activePollRulesChanged) broadcastUpdate();
        if (settings.highlightLive !== undefined) targetTourney.highlightLive = Boolean(settings.highlightLive);
        if (settings.activeMatchId !== undefined) {
            targetTourney.activeMatchId = (settings.activeMatchId === null || settings.activeMatchId === 'none' || settings.activeMatchId === '') ? null : String(settings.activeMatchId);
        }
        if (settings.announceChat !== undefined) targetTourney.announceChat = Boolean(settings.announceChat);
        if (settings.tieBreaker !== undefined) {
            targetTourney.tieBreaker = settings.tieBreaker;
        }
        save();
        if (isPollTourney) broadcastPollTournamentUpdate();
        else broadcastTournamentUpdate();
        return getPublicTournament(targetTourney);
    }

    function updateTournamentView(viewOptions = {}, { isPoll = false } = {}) {
        if (viewOptions.isPoll !== undefined) isPoll = Boolean(viewOptions.isPoll);
        const { tournament: targetTourney, isPoll: isPollTourney } = resolveTargetTournament(viewOptions.activeMatchId, isPoll);
        if (!targetTourney) throw new Error('No active tournament');

        if (!targetTourney.viewSettings) {
            targetTourney.viewSettings = {
                focus: false,
                bracket: 'all',
                targetRound: null,
                targetMatchId: null
            };
        }
        const current = targetTourney.viewSettings;

        if (isPollTourney && ['display', 'dynamicSection', 'followActive', 'targetMatchId'].some(key => viewOptions[key] !== undefined)) {
            const next = { display: 'tree', section: 'all', followActive: false, targetMatchId: null, ...current.dynamic };
            if (viewOptions.display !== undefined) {
                if (!['tree', 'focus', 'match'].includes(viewOptions.display)) throw new Error('Invalid dynamic display');
                next.display = viewOptions.display;
            }
            if (viewOptions.dynamicSection !== undefined) {
                if (!['all', 'winners', 'losers', 'finals'].includes(viewOptions.dynamicSection)) throw new Error('Invalid dynamic bracket section');
                next.section = viewOptions.dynamicSection;
            }
            if (viewOptions.followActive !== undefined) {
                const value = String(viewOptions.followActive).toLowerCase();
                if (!['true', 'false', '1', '0'].includes(value)) throw new Error('Invalid followActive value');
                next.followActive = value === 'true' || value === '1';
            }
            if (viewOptions.targetMatchId !== undefined) {
                const id = String(viewOptions.targetMatchId || '');
                if (id && !(targetTourney.matches || []).some(match => match.id === id && !match.isBye)) throw new Error('Match not found');
                next.targetMatchId = id || null;
            }
            current.dynamic = next;
        }

        // 1. Focus mode handling (enable, disable, toggle)
        if (viewOptions.focus !== undefined) {
            const fVal = String(viewOptions.focus).trim().toLowerCase();
            if (fVal === 'toggle') {
                current.focus = !current.focus;
            } else if (fVal === '1' || fVal === 'true' || fVal === 'on' || viewOptions.focus === true || viewOptions.focus === 1) {
                current.focus = true;
            } else if (fVal === '0' || fVal === 'false' || fVal === 'off' || viewOptions.focus === false || viewOptions.focus === 0) {
                current.focus = false;
            }
        }

        // 2. Bracket section handling (all, winners, losers, finals, cycle, next, prev)
        const bracketVal = viewOptions.bracket || viewOptions.section;
        if (bracketVal !== undefined) {
            const sections = ['all', 'winners', 'losers', 'finals'];
            const clean = String(bracketVal).trim().toLowerCase();
            if (clean === 'cycle' || clean === 'next') {
                const idx = sections.indexOf(current.bracket || 'all');
                current.bracket = sections[(idx + 1) % sections.length];
            } else if (clean === 'prev') {
                const idx = sections.indexOf(current.bracket || 'all');
                current.bracket = sections[(idx - 1 + sections.length) % sections.length];
            } else if (sections.includes(clean)) {
                current.bracket = clean;
            }
        }

        // 3. Round panning / target handling (next, prev, specific number or name, auto/reset)
        if (viewOptions.round !== undefined) {
            const roundVal = String(viewOptions.round).trim().toLowerCase();
            const availableRounds = Array.from(new Set((targetTourney.matches || []).map(m => m.round || 1))).sort((a, b) => a - b);
            if (roundVal === 'next') {
                const curR = current.targetRound || (targetTourney.matches?.find(m => m.id === targetTourney.activeMatchId)?.round) || availableRounds[0] || 1;
                const curIdx = availableRounds.indexOf(curR);
                if (curIdx >= 0 && curIdx < availableRounds.length - 1) {
                    current.targetRound = availableRounds[curIdx + 1];
                } else {
                    current.targetRound = availableRounds[0] || 1;
                }
                current.focus = true;
            } else if (roundVal === 'prev') {
                const curR = current.targetRound || (targetTourney.matches?.find(m => m.id === targetTourney.activeMatchId)?.round) || availableRounds[0] || 1;
                const curIdx = availableRounds.indexOf(curR);
                if (curIdx > 0) {
                    current.targetRound = availableRounds[curIdx - 1];
                } else {
                    current.targetRound = availableRounds[availableRounds.length - 1] || 1;
                }
                current.focus = true;
            } else if (roundVal === 'auto' || roundVal === 'active' || roundVal === 'reset' || roundVal === 'none') {
                current.targetRound = null;
                current.targetMatchId = null;
            } else if (/^\d+$/.test(roundVal)) {
                current.targetRound = parseInt(roundVal, 10);
                current.focus = true;
            } else if (roundVal === 'finals' || roundVal === 'grand_finals' || roundVal === 'gf') {
                current.targetRound = availableRounds[availableRounds.length - 1] || roundVal;
                current.focus = true;
            } else if (roundVal) {
                current.targetRound = roundVal;
                current.focus = true;
            }
        }

        // 4. Target Match ID handling
        if (viewOptions.matchId !== undefined) {
            const mId = String(viewOptions.matchId).trim();
            if (mId === 'auto' || mId === 'active' || mId === 'reset' || mId === '' || mId === 'null') {
                current.targetMatchId = null;
            } else {
                current.targetMatchId = mId;
                current.focus = true;
            }
        }

        save();

        const viewPayload = {
            isPoll: isPollTourney,
            ...current
        };
        if (isPollTourney) {
            broadcastToOverlays('poll-tournament-view', viewPayload);
            broadcastPollTournamentUpdate();
        } else {
            broadcastToOverlays('tournament-view', viewPayload);
            broadcastTournamentUpdate();
        }

        return {
            ok: true,
            view: current,
            tournament: getPublicTournament(targetTourney)
        };
    }

    function resetTournament({ isPoll = false, saveToHistory = true } = {}) {
        const targetTourney = isPoll ? activePollTournament : activeTournament;
        if (!targetTourney) return { ok: true };
        if (getLinkedTournament(activePoll)?.tournament === targetTourney) {
            finishPoll('TERMINATED');
        }
        if (saveToHistory) {
            const hasStarted = targetTourney.matches?.some(m => m.status === 'COMPLETED' || m.status === 'ACTIVE') || targetTourney.status === 'COMPLETED';
            if (hasStarted) {
                const historyItem = {
                    ...JSON.parse(JSON.stringify(targetTourney)),
                    id: targetTourney.id || `th_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                    endedAt: targetTourney.endedAt || new Date().toISOString()
                };
                archiveTournament(historyItem, isPoll);
            }
        }
        if (isPoll) {
            activePollTournament = null;
            broadcastToOverlays('poll-tournament-update', null);
        } else {
            activeTournament = null;
            broadcastToOverlays('tournament-update', null);
        }
        save();
        return { ok: true };
    }

    function getTournamentHistory({ isPoll = false } = {}) {
        return isPoll ? pollTournamentHistory : tournamentHistory;
    }

    function archiveReplacedPollTournament() {
        const previous = activePollTournament;
        if (!previous || previous.status === 'COMPLETED' ||
            !previous.matches?.some(m => m.status === 'COMPLETED' || m.status === 'ACTIVE')) return;
        pollTournamentHistory = [{
            ...JSON.parse(JSON.stringify(previous)), id: `archive-${crypto.randomUUID()}`,
            tournamentId: previous.id, endedAt: new Date().toISOString()
        }, ...pollTournamentHistory].slice(0, 30);
    }

    function savePollTournamentCheckpoint(name) {
        if (!activePollTournament) throw new Error('No poll tournament to save');
        const snapshot = JSON.parse(JSON.stringify(activePollTournament));
        const item = {
            ...snapshot,
            id: `checkpoint-${crypto.randomUUID()}`,
            tournamentId: snapshot.id,
            savedName: String(name || snapshot.title || 'Bracket checkpoint').trim().slice(0, 160),
            savedAt: new Date().toISOString(),
            isCheckpoint: true
        };
        const previous = pollTournamentHistory;
        pollTournamentHistory = [item, ...previous].slice(0, 30);
        try { save({ atomic: true, throwOnError: true }); } catch (err) {
            pollTournamentHistory = previous;
            throw err;
        }
        return item;
    }

    function restorePollTournament(id) {
        if (activePoll?.status === 'ACTIVE') throw new Error('End the current poll before loading a saved bracket');
        const item = pollTournamentHistory.find(t => t.id === id);
        if (!item) throw new Error('Poll tournament history record not found');
        const restored = JSON.parse(JSON.stringify(item));
        restored.id = item.tournamentId || item.id;
        delete restored.tournamentId;
        delete restored.savedName;
        delete restored.savedAt;
        delete restored.isCheckpoint;
        // A saved bracket is not a saved ballot; unfinished match votes must be started again.
        for (const match of restored.matches || []) {
            if (match.status !== 'ACTIVE') continue;
            match.status = 'PENDING';
            for (const entrant of [match.entrant1, match.entrant2]) {
                if (entrant) { entrant.votes = 0; entrant.percent = 0; }
            }
        }
        const previous = activePollTournament;
        const previousHistory = pollTournamentHistory;
        archiveReplacedPollTournament();
        activePollTournament = restored;
        try { save({ atomic: true, throwOnError: true }); } catch (err) {
            activePollTournament = previous;
            pollTournamentHistory = previousHistory;
            throw err;
        }
        broadcastPollTournamentUpdate();
        return restored;
    }

    function restoreTournament(id, { isPoll = false } = {}) {
        if (isPoll) return restorePollTournament(id);
        const item = tournamentHistory.find(t => t.id === id);
        if (!item) throw new Error('Tournament history record not found');
        activeTournament = JSON.parse(JSON.stringify(item));
        activeTournament.status = 'IN_PROGRESS';
        const activeMatch = (activeTournament.matches || []).find(m => !m.isBye && !m.winner) || activeTournament.matches?.[0];
        if (activeMatch) activeTournament.activeMatchId = activeMatch.id;
        save();
        broadcastTournamentUpdate();
        return activeTournament;
    }

    function deleteTournamentHistory(id, { isPoll = false } = {}) {
        if (isPoll) {
            const previous = pollTournamentHistory;
            pollTournamentHistory = previous.filter(t => t.id !== id);
            try { save({ atomic: true, throwOnError: true }); } catch (err) {
                pollTournamentHistory = previous;
                throw err;
            }
            return { ok: true };
        }
        tournamentHistory = tournamentHistory.filter(t => t.id !== id);
        save();
        return { ok: true };
    }

    function clearTournamentHistory() {
        tournamentHistory = [];
        save();
        return { ok: true };
    }

    function getTournamentPresets({ isPoll = false } = {}) {
        if (isPoll) return pollTournamentPresets;
        return tournamentPresets.map(p => ({
            ...p,
            isBuiltIn: DEFAULT_TOURNAMENT_PRESETS.some(b => b.id === p.id)
        }));
    }

    function saveTournamentPreset(preset = {}, { isPoll = false } = {}) {
        if (isPoll) {
            const source = preset.fromActive ? activePollTournament :
                preset.historyId ? pollTournamentHistory.find(t => t.id === preset.historyId) : preset;
            if (!source) throw new Error('Poll tournament not found');
            const name = String(preset.name || source.title || '').trim().slice(0, 160);
            if (!name) throw new Error('Template name is required');
            const entrants = (source.entrantsList || source.entrants || []).map(parseEntrant).filter(Boolean).map(entrant => {
                const original = source.matches?.flatMap(m => [m.entrant1, m.entrant2]).find(e => e?.name === entrant.name && e.color);
                return original ? { ...entrant, color: original.color } : entrant;
            });
            if (entrants.length < 2 || entrants.length > 32) throw new Error('Template requires 2 to 32 entrants');
            const format = source.format || 'single';
            if (!['single', 'double', 'roundRobin'].includes(format)) throw new Error('Invalid tournament format');
            validateTournamentConfiguration(source, entrants.length);
            if (format === 'double' && ![2, 4, 8, 16].includes(entrants.length)) {
                throw new Error('Poll double elimination requires exactly 2, 4, 8, or 16 participants');
            }
            if (pollTournamentPresets.length >= 100) throw new Error('Remove a tournament template before saving another (100 maximum)');
            const item = {
                id: `poll-template-${crypto.randomUUID()}`, name,
                title: String(source.title || name).trim().slice(0, 160),
                entrants: entrants.map(e => e.color ? e : e.tag ? `${e.name} [${e.tag}]` : e.name),
                format, logo: String(source.logo || ''), logoSize: String(source.logoSize || ''),
                progressionMode: 'vote', scoringType: 'points', bestOf: 0,
                matchDuration: source.matchDuration != null && source.matchDuration !== '' && Number(source.matchDuration) === 0 ? 0 : Math.max(10, Math.min(3600, Number(source.matchDuration) || 60)),
                blind: Boolean(source.blind), subMultiplier: Number(source.subMultiplier) || 1,
                numberVoting: source.numberVoting !== false, keywordVoting: source.keywordVoting !== false,
                allowVoteChange: Boolean(source.allowVoteChange),
                celebration: source.celebration || { sound: '', confetti: true, volume: 75 },
                announceChat: source.announceChat !== false, isPoll: true,
                roundRobinLegs: Number(source.roundRobinLegs) || 1,
                pointsSystem: source.pointsSystem || '3-1-0',
                pointsPerWin: source.pointsPerWin ?? 3, pointsPerDraw: source.pointsPerDraw ?? 1,
                pointsPerLoss: source.pointsPerLoss ?? 0, allowDraws: source.allowDraws !== false,
                tieBreaker: source.tieBreaker || 'manual',
                savedAt: new Date().toISOString()
            };
            pollTournamentPresets.push(item);
            try { save({ atomic: true, throwOnError: true }); } catch (err) {
                pollTournamentPresets.pop();
                throw err;
            }
            return item;
        }
        const name = String(preset.name || preset.title || '').trim();
        if (!name) throw new Error('Preset name is required');
        const entrants = Array.isArray(preset.entrants) ? preset.entrants.map(e => String(e).trim()).filter(Boolean) : [];
        if (entrants.length < 2) throw new Error('Preset requires at least 2 entrants');
        validateTournamentConfiguration(preset, entrants.length);

        const isBuiltIn = DEFAULT_TOURNAMENT_PRESETS.some(b => b.id === preset.id);
        const id = (preset.id && !isBuiltIn) ? preset.id : `preset-tourney-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        const existingIdx = tournamentPresets.findIndex(p => p.id === id);
        const item = {
            id,
            name,
            title: String(preset.title || name).trim(),
            format: preset.format || 'single',
            tieBreaker: preset.tieBreaker || 'manual',
            progressionMode: preset.progressionMode || 'manual',
            scoringType: preset.scoringType || 'bestOf',
            bestOf: Number(preset.bestOf) || 3,
            matchDuration: Number(preset.matchDuration) || 120,
            entrants,
            isCustom: true
        };
        if (existingIdx >= 0) tournamentPresets[existingIdx] = item;
        else tournamentPresets.push(item);
        save();
        return item;
    }

    function updateTournamentPreset(id, updates = {}) {
        const existingIdx = tournamentPresets.findIndex(p => p.id === id);
        if (existingIdx === -1) throw new Error(`Preset ${id} not found`);
        const p = tournamentPresets[existingIdx];
        validateTournamentConfiguration({ ...p, ...updates }, (updates.entrants || p.entrants).length);
        if (updates.name !== undefined && String(updates.name).trim()) p.name = String(updates.name).trim();
        if (updates.title !== undefined && String(updates.title).trim()) p.title = String(updates.title).trim();
        if (updates.format !== undefined) p.format = updates.format;
        if (updates.progressionMode !== undefined) p.progressionMode = updates.progressionMode;
        if (updates.scoringType !== undefined) p.scoringType = updates.scoringType;
        if (updates.bestOf !== undefined) p.bestOf = Number(updates.bestOf) || 3;
        if (updates.matchDuration !== undefined) p.matchDuration = Number(updates.matchDuration) || 120;
        if (Array.isArray(updates.entrants) && updates.entrants.length >= 2) {
            p.entrants = updates.entrants.map(e => String(e).trim()).filter(Boolean);
        }
        p.isCustom = true;
        save();
        return p;
    }

    function deleteTournamentPreset(id, { isPoll = false } = {}) {
        if (isPoll) {
            const previous = pollTournamentPresets;
            pollTournamentPresets = previous.filter(p => p.id !== id);
            try { save({ atomic: true, throwOnError: true }); } catch (err) {
                pollTournamentPresets = previous;
                throw err;
            }
            return { ok: true };
        }
        tournamentPresets = tournamentPresets.filter(p => p.id !== id);
        save();
        return { ok: true };
    }

    // --- In-Progress Tournament Drafts & Checkpoints ---
    function getTournamentDrafts() {
        return tournamentDrafts;
    }

    function saveTournamentDraft(name) {
        if (!activeTournament) throw new Error('No active tournament to save as draft');
        const draftName = String(name || activeTournament.title || 'Tournament Snapshot').trim();
        const item = {
            id: `draft-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            name: draftName,
            savedAt: new Date().toISOString(),
            tournament: JSON.parse(JSON.stringify(activeTournament))
        };
        tournamentDrafts.unshift(item);
        if (tournamentDrafts.length > 30) tournamentDrafts.length = 30;
        save();
        return item;
    }

    function restoreTournamentDraft(id) {
        const draft = tournamentDrafts.find(d => d.id === id);
        if (!draft || !draft.tournament) throw new Error(`Draft ${id} not found`);
        activeTournament = JSON.parse(JSON.stringify(draft.tournament));
        save();
        broadcastTournamentUpdate();
        return activeTournament;
    }

    function deleteTournamentDraft(id) {
        tournamentDrafts = tournamentDrafts.filter(d => d.id !== id);
        save();
        return { ok: true };
    }

    function csvCell(val) {
        const s = String(val ?? '');
        return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    }

    function deleteHistoryEntry(id) {
        const before = pollHistory.length;
        pollHistory = pollHistory.filter(p => p.id !== id);
        if (pollHistory.length !== before) {
            save();
            return true;
        }
        return false;
    }

    function exportHistory({ format = 'json', id = '' } = {}) {
        const items = (id ? pollHistory.filter(p => p.id === id) : pollHistory.slice(0, 200))
            .map(p => getPublicPayload(p));
        const fmt = String(format || 'json').toLowerCase();
        if (fmt === 'csv-votes' || fmt === 'votes-csv' || fmt === 'ballots') {
            const rows = [['poll_id', 'poll_title', 'status', 'started_at', 'ended_at', 'username', 'user_id', 'choice_index', 'choice_title', 'weight', 'is_sub', 'voted_at']];
            for (const p of items) {
                const votes = Array.isArray(p.votes) ? p.votes : [];
                for (const v of votes) {
                    rows.push([
                        p.id, p.title, p.status, p.startedAt || '', p.endedAt || '',
                        v.username || v.userId || '', v.userId || '',
                        Number.isFinite(Number(v.choiceIndex)) ? Number(v.choiceIndex) + 1 : '',
                        v.choiceTitle || '', v.weight ?? 1, v.isSub ? 'true' : 'false', v.votedAt || ''
                    ]);
                }
            }
            return {
                contentType: 'text/csv; charset=utf-8',
                filename: id ? `poll-votes-${id}.csv` : 'poll-votes-history.csv',
                body: rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n'
            };
        }
        if (fmt === 'csv') {
            const rows = [['poll_id', 'title', 'status', 'started_at', 'ended_at', 'duration_sec', 'unique_voters', 'total_votes', 'winner', 'winning_votes', 'winning_percent', 'choices_breakdown']];
            for (const p of items) {
                const breakdown = (p.choices || []).map((c, idx) => `${idx + 1}. ${c.title} (${c.votes}, ${c.percent}%)`).join(' | ');
                rows.push([
                    p.id, p.title, p.status, p.startedAt || '', p.endedAt || '',
                    p.duration || 0, p.uniqueVoters || 0, p.totalVotes || 0,
                    p.isTie ? 'TIE' : (p.winner || ''), p.winningVotes || 0, p.winningPercent || 0,
                    breakdown
                ]);
            }
            return {
                contentType: 'text/csv; charset=utf-8',
                filename: id ? `poll-${id}.csv` : 'poll-history.csv',
                body: rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n'
            };
        }
        return {
            contentType: 'application/json; charset=utf-8',
            filename: id ? `poll-${id}.json` : 'poll-history.json',
            body: JSON.stringify({ exportedAt: new Date().toISOString(), count: items.length, history: items }, null, 2)
        };
    }

    return {
        createPoll,
        finishPoll,
        extendPoll,
        cancelPoll,
        addChoiceToActivePoll,
        toggleBlind,
        toggleVoting,
        updatePollVotingSettings,
        castVote,
        flush,
        handleChatMessage,
        getActivePoll: () => activePoll ? getPublicPayload(activePoll) : null,
        getLatestPoll,
        getHistory: () => pollHistory.slice(0, 200).map(p => getPublicPayload(p)),
        deleteHistoryEntry,
        exportHistory,
        clearHistory: () => { pollHistory = []; save(); },
        // Presets
        getPresets,
        savePreset,
        deletePreset,
        // Tournaments
        createTournament,
        getTournament,
        getPollTournament: () => getPublicTournament(activePollTournament),
        previewPollBracketRepair,
        repairPollBracket,
        broadcastPollTournamentUpdate,
        startTournamentMatch,
        advanceTournamentMatch,
        updateMatchScore,
        selectActiveMatch,
        resetMatch,
        rollbackTournamentMatch,
        updateTournamentSettings,
        updateTournamentView,
        resetTournament,
        getTournamentHistory,
        savePollTournamentCheckpoint,
        restoreTournament,
        deleteTournamentHistory,
        clearTournamentHistory,
        getTournamentPresets,
        saveTournamentPreset,
        updateTournamentPreset,
        deleteTournamentPreset,
        getTournamentDrafts,
        saveTournamentDraft,
        restoreTournamentDraft,
        deleteTournamentDraft,
        parseEntrant,
        getChatbotStatus: () => chatbotAnnouncer?.isReady?.() || { ready: false, reason: 'Chatbot service not configured' },
        reload: load,
        destroy: () => { flush(); if (pollTimer) clearInterval(pollTimer); }
    };
}

module.exports = { createPollService, DEFAULT_PRESETS, parseEntrant };
