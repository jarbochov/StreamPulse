'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { createPollService } = require('../server/services/polls.js');
const { createMatchupService } = require('../server/services/matchup.js');

function scoreAndAdvance(svc, id, o) {
    const r = svc.updateMatchScore(id, o);
    if (r.match.pendingWinner) svc.advanceTournamentMatch(id, r.match.pendingWinner);
    return r;
}

test('Versus and poll double elimination require a reset only when the losers finalist wins', async (t) => {
    for (const isPoll of [false, true]) {
        for (const loserWins of [false, true]) {
            await t.test(`${isPoll ? 'poll' : 'versus'}: losers finalist ${loserWins ? 'wins' : 'loses'}`, () => {
                const dir = fs.mkdtempSync(path.join(__dirname, '..', '.test-grand-finals-'));
                const options = { dataDir: dir, log: () => {}, error: () => {} };
                let service = createPollService(options);
                try {
                    const tournament = service.createTournament({
                        format: 'double', entrants: Array.from({ length: 16 }, (_, i) => `Fixture ${i + 1}`)
                    }, { isPoll });
                    while (true) {
                        const match = tournament.matches.find(m => m.status === 'PENDING' &&
                            [m.entrant1, m.entrant2].every(e => e?.name && !['BYE', 'TBD'].includes(e.name)));
                        assert.ok(match, 'bracket must always have a playable match');
                        const winner = match.id === 'gf_1' && loserWins ? match.entrant2.name : match.entrant1.name;
                        service.advanceTournamentMatch(match.id, winner, { isPoll });
                        if (match.id === 'gf_1') break;
                    }
                    const final = tournament.matches.find(m => m.id === 'gf_1');
                    const reset = tournament.matches.find(m => m.id === 'gf_reset');
                    assert.equal(!!reset, loserWins);
                    service.advanceTournamentMatch(final.id, final.winner, { isPoll });
                    assert.equal(tournament.matches.filter(m => m.id === 'gf_reset').length, loserWins ? 1 : 0);
                    if (loserWins) {
                        assert.equal(tournament.status, 'IN_PROGRESS');
                        assert.equal(tournament.champion, null);
                        assert.equal(service.getTournamentHistory({ isPoll }).length, 0);
                        service.destroy();
                        service = createPollService(options);
                        const resumed = service.getTournament({ isPoll }).matches.find(m => m.id === 'gf_reset');
                        service.advanceTournamentMatch(resumed.id, resumed.entrant2.name, { isPoll });
                    }
                    const completed = service.getTournament({ isPoll });
                    assert.equal(completed.status, 'COMPLETED');
                    assert.equal(completed.champion, final.winner);
                    assert.equal(service.getTournamentHistory({ isPoll }).length, 1);
                    assert.equal(service.getTournamentHistory({ isPoll: !isPoll }).length, 0);
                } finally {
                    service.destroy();
                    fs.rmSync(dir, { recursive: true, force: true });
                }
            });
        }
    }
});

test('Invalid bracket creation and results do not mutate prior state or live ballots', (t) => {
    const dir = fs.mkdtempSync(path.join(__dirname, '..', '.test-bracket-validation-'));
    const service = createPollService({ dataDir: dir, log: () => {}, error: () => {} });
    t.after(() => { service.destroy(); fs.rmSync(dir, { recursive: true, force: true }); });
    const tournament = service.createTournament({ entrants: ['A', 'B', 'C', 'D'], blind: true });
    const file = path.join(dir, 'polls.json');
    const before = fs.readFileSync(file, 'utf8');
    for (const count of [17, 32, 33]) {
        assert.throws(() => service.createTournament({
            format: 'double', entrants: Array.from({ length: count }, (_, i) => `F${i}`)
        }), /at most 16/);
        assert.equal(fs.readFileSync(file, 'utf8'), before);
    }
    assert.throws(() => service.createTournament({ entrants: Array.from({ length: 33 }, (_, i) => `F${i}`) }), /at most 32/);
    assert.throws(() => service.createTournament({ format: 'swiss', entrants: ['A', 'B'] }), /Invalid tournament format/);
    assert.throws(() => service.createTournament({ tieBreaker: 'overtime', entrants: ['A', 'B'] }), /tie breaker/);
    assert.throws(() => service.updateTournamentSettings({ title: 'Should not save', tieBreaker: 'overtime' }), /tie breaker/);
    assert.equal(fs.readFileSync(file, 'utf8'), before);
    const unfinished = tournament.matches.find(m => m.entrant1.name === 'TBD');
    assert.throws(() => service.advanceTournamentMatch(unfinished.id, 'A'), /participants must be decided/);
    assert.equal(fs.readFileSync(file, 'utf8'), before);
    const first = tournament.matches[0];
    for (const winner of ['Outsider', 'DRAW', 'TIE']) {
        assert.throws(() => service.updateMatchScore(first.id, { winner, entrant1Score: 2 }), /participant|Draws/);
        assert.equal(fs.readFileSync(file, 'utf8'), before);
    }
    service.startTournamentMatch(first.id);
    service.castVote({ userId: 'Fixture', choiceIndex: 0 });
    const activeBefore = fs.readFileSync(file, 'utf8');
    assert.throws(() => service.advanceTournamentMatch(first.id, 'Outsider'), /participant/);
    assert.equal(fs.readFileSync(file, 'utf8'), activeBefore);
    assert.ok(service.getActivePoll());
    service.advanceTournamentMatch(first.id, first.entrant1.name);
    const completedBefore = fs.readFileSync(file, 'utf8');
    service.advanceTournamentMatch(first.id, first.entrant1.name);
    assert.equal(fs.readFileSync(file, 'utf8'), completedBefore, 'same result is idempotent');
    assert.throws(() => service.advanceTournamentMatch(first.id, first.entrant2.name), /Reset this match/);
    assert.equal(fs.readFileSync(file, 'utf8'), completedBefore);
    service.resetTournament({ saveToHistory: false });
    const noDraw = service.createTournament({ format: 'roundRobin', allowDraws: false, entrants: ['A', 'B'] });
    const noDrawBefore = fs.readFileSync(file, 'utf8');
    assert.throws(() => service.advanceTournamentMatch(noDraw.matches[0].id, 'DRAW'), /Draws/);
    assert.equal(fs.readFileSync(file, 'utf8'), noDrawBefore);
});

test('Round robin archives once in its own history and recalculates after draw rollback/reset', (t) => {
    for (const isPoll of [false, true]) {
        const dir = fs.mkdtempSync(path.join(__dirname, '..', '.test-round-robin-correction-'));
        const options = { dataDir: dir, log: () => {}, error: () => {} };
        let service = createPollService(options);
        t.after(() => { service.destroy(); fs.rmSync(dir, { recursive: true, force: true }); });
        let tournament = service.createTournament({ format: 'roundRobin', entrants: ['A', 'B', 'C'] }, { isPoll });
        for (const match of tournament.matches) {
            service.advanceTournamentMatch(match.id, 'DRAW', { isPoll });
        }
        const history = service.getTournamentHistory({ isPoll });
        assert.equal(history.length, 1);
        assert.equal(service.getTournamentHistory({ isPoll: !isPoll }).length, 0);
        const archive = JSON.stringify(history[0]);
        const firstId = tournament.matches[0].id;
        service.advanceTournamentMatch(firstId, 'TIE', { isPoll });
        assert.equal(history.length, 1);
        const correctedWinner = tournament.matches[0].entrant2.name;
        service.updateMatchScore(firstId, { isPoll, entrant1Score: 0, entrant2Score: 5 });
        assert.equal(tournament.champion, correctedWinner, 'completed score corrections recalculate tied standings');
        assert.equal(JSON.stringify(history[0]), archive);
        service.rollbackTournamentMatch(firstId, { isPoll });
        assert.equal(tournament.matches[0].isDraw, false);
        assert.equal(tournament.champion, null);
        assert.equal(tournament.endedAt, null);
        assert.equal(tournament.standings.reduce((sum, row) => sum + row.played, 0), 4);
        assert.equal(JSON.stringify(history[0]), archive, 'rollback must not change archived match objects');
        service.advanceTournamentMatch(firstId, tournament.matches[0].entrant1.name, { isPoll });
        assert.equal(tournament.champion, tournament.matches[0].entrant1.name);
        assert.equal(history.length, 1);
        assert.equal(JSON.stringify(history[0]), archive);
        service.resetMatch(firstId, { isPoll });
        assert.equal(tournament.matches[0].isDraw, false);
        assert.equal(tournament.status, 'IN_PROGRESS');
        assert.equal(tournament.champion, null);
        assert.equal(tournament.standings.reduce((sum, row) => sum + row.played, 0), 4);
        service.destroy();
        service = createPollService(options);
        tournament = service.getTournament({ isPoll });
        assert.equal(tournament.champion, null);
        assert.equal(tournament.matches[0].isDraw, false);
        assert.equal(tournament.standings.reduce((sum, row) => sum + row.played, 0), 4);
        assert.equal(JSON.stringify(service.getTournamentHistory({ isPoll })[0]), archive);
        service.resetTournament({ isPoll });
        assert.equal(service.getTournamentHistory({ isPoll }).length, 1);
    }
});

test('Poll tournament library preserves live votes, settings and source isolation across restart', () => {
    const dir = fs.mkdtempSync(path.join(__dirname, '..', '.test-poll-library-'));
    const options = { dataDir: dir, log: () => {}, error: () => {} };
    let service = createPollService(options);
    try {
        const versus = service.createTournament({ title: 'Versus only', entrants: ['V1', 'V2'] });
        const versusTemplate = service.saveTournamentPreset({ name: 'Versus template', entrants: ['V1', 'V2'] });
        const tournament = service.createTournament({
            title: 'Audience sixteen', format: 'double', isPoll: true,
            entrants: Array.from({ length: 16 }, (_, i) => `Seed ${i + 1} [Tag ${i + 1}]`),
            logo: '/custom-overlay-assets/fictional.svg', logoSize: '72', matchDuration: 45,
            subMultiplier: 2, blind: true, announceChat: false
        });
        const first = tournament.matches[0];
        service.advanceTournamentMatch(first.id, first.entrant1.name, { isPoll: true });
        const next = tournament.matches.find(m => m.status === 'PENDING' && m.bracket === 'winners');
        service.startTournamentMatch(next.id, { isPoll: true });
        service.castVote({ userId: 'fixture-voter', choiceIndex: 0, isSub: true });
        const active = service.getActivePoll();
        const before = JSON.stringify(service.getPollTournament());
        const preset = service.saveTournamentPreset({ name: 'Audience template', fromActive: true }, { isPoll: true });
        const checkpoint = service.savePollTournamentCheckpoint('Before next match');
        assert.equal(JSON.stringify(service.getPollTournament()), before, 'saving does not mutate the live bracket');
        assert.deepEqual(service.getActivePoll(), active, 'saving preserves active ballot and votes');
        assert.equal(preset.entrants.length, 16);
        assert.equal(preset.entrants[0].name, 'Seed 1');
        assert.equal(preset.entrants[0].tag, 'Tag 1');
        assert.equal(preset.format, 'double');
        assert.equal(preset.matchDuration, 45);
        assert.equal(preset.blind, true);
        assert.equal(preset.subMultiplier, 2);
        assert.equal(preset.logoSize, '72');
        assert.equal(preset.logo, tournament.logo);
        assert.equal(preset.announceChat, false);
        assert.equal(preset.matches, undefined, 'templates do not contain bracket results');
        assert.equal(service.getTournamentPresets().some(p => p.id === preset.id), false);
        assert.throws(() => service.restoreTournament(checkpoint.id, { isPoll: true }), /End the current poll/);
        assert.equal(JSON.stringify(service.getPollTournament()), before);
        service.destroy();
        service = createPollService(options);
        assert.equal(service.getTournamentPresets({ isPoll: true })[0].id, preset.id);
        assert.equal(service.getTournamentHistory({ isPoll: true })[0].id, checkpoint.id);
        assert.equal(service.getActivePoll().id, active.id);
        assert.equal(service.castVote({ userId: 'fixture-voter', choiceIndex: 1 }), false, 'saved library did not clear voter dedupe');
        service.finishPoll();
        const finishedMatches = service.getPollTournament().matches.filter(m => m.status === 'COMPLETED').length;
        const restored = service.restoreTournament(checkpoint.id, { isPoll: true });
        const beforeRestore = service.getTournamentHistory({ isPoll: true }).find(t => !t.isCheckpoint && t.tournamentId === restored.id);
        assert.equal(beforeRestore.matches.filter(m => m.status === 'COMPLETED').length, finishedMatches, 'loading an older checkpoint of the same bracket archives current progress first');
        assert.equal(restored.id, tournament.id);
        assert.equal(restored.matches[0].winner, first.winner, 'completed results retained');
        assert.equal(restored.matches.find(m => m.id === next.id).status, 'PENDING');
        assert.equal(restored.matches.find(m => m.id === next.id).entrant1.votes, 0, 'unfinished votes are not restored without a ballot');
        assert.equal(service.getActivePoll(), null);
        assert.equal(service.getTournament().id, versus.id);
        service.updateMatchScore(first.id, { isPoll: true, entrant1Color: '#123456' });
        const colored = service.saveTournamentPreset({ name: 'Colored fixture', fromActive: true }, { isPoll: true });
        assert.ok(colored.entrants.some(e => e.color === '#123456'), 'active entrant colors survive template saving');
        const fresh = service.createTournament(preset);
        assert.notEqual(fresh.id, restored.id);
        assert.equal(fresh.matches.length, 30);
        assert.equal(fresh.matches.some(m => m.winner), false, 'fresh template bracket has no saved winners');
        const archived = service.getTournamentHistory({ isPoll: true }).find(t => !t.isCheckpoint && t.tournamentId === restored.id);
        assert.ok(archived, 'replaced progress automatically archived');
        service.restoreTournament(archived.id, { isPoll: true });
        const resumed = service.getPollTournament();
        const pending = resumed.matches.find(m => m.status === 'PENDING' && m.entrant1?.name && m.entrant2?.name);
        service.advanceTournamentMatch(pending.id, pending.entrant1.name, { isPoll: true });
        service.createTournament(preset);
        const replacementHistory = service.getTournamentHistory({ isPoll: true }).filter(t => !t.isCheckpoint && t.tournamentId === restored.id);
        assert.equal(replacementHistory.length, 3, 'replacing a resumed bracket preserves each version rather than dropping new progress');
        assert.notEqual(replacementHistory[0].id, replacementHistory[1].id);
        assert.ok(replacementHistory[0].matches.filter(m => m.status === 'COMPLETED').length > replacementHistory[1].matches.filter(m => m.status === 'COMPLETED').length);
        service.deleteTournamentPreset(preset.id, { isPoll: true });
        service.deleteTournamentHistory(checkpoint.id, { isPoll: true });
        assert.equal(service.getTournamentPresets().some(p => p.id === versusTemplate.id), true);
        assert.equal(service.getTournamentPresets({ isPoll: true }).length, 1);
        assert.ok(!service.getTournamentHistory({ isPoll: true }).some(t => t.id === checkpoint.id));
    } finally {
        service.destroy();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('Poll tournament library exposes completed history, validates templates and rolls back failed saves', t => {
    const dir = fs.mkdtempSync(path.join(__dirname, '..', '.test-poll-library-errors-'));
    const service = createPollService({ dataDir: dir, log: () => {}, error: () => {} });
    try {
        assert.throws(() => service.savePollTournamentCheckpoint('empty'), /No poll tournament/);
        for (const count of [1, 3, 17, 33]) {
            assert.throws(() => service.saveTournamentPreset({
                name: 'invalid', format: 'double', entrants: Array.from({ length: count }, (_, i) => `Seed ${i}`)
            }, { isPoll: true }));
        }
        assert.equal(service.getTournamentPresets({ isPoll: true }).length, 0);
        const rr = service.saveTournamentPreset({
            name: 'Round robin', format: 'roundRobin', entrants: ['A', 'B', 'C'],
            roundRobinLegs: 2, pointsSystem: '2-1-0', pointsPerWin: 2, pointsPerDraw: 1, pointsPerLoss: 0
        }, { isPoll: true });
        assert.equal(rr.roundRobinLegs, 2);
        assert.equal(rr.pointsPerWin, 2);
        const tournament = service.createTournament({ title: 'Final fixture', entrants: ['A', 'B'], isPoll: true });
        service.advanceTournamentMatch(tournament.matches[0].id, 'A', { isPoll: true });
        const history = service.getTournamentHistory({ isPoll: true });
        assert.equal(history[0].champion, 'A');
        const completed = service.restoreTournament(history[0].id, { isPoll: true });
        assert.equal(completed.status, 'COMPLETED', 'loading final history does not un-crown the champion');
        const historicalTemplate = service.saveTournamentPreset({ name: 'From finals', historyId: history[0].id }, { isPoll: true });
        assert.deepEqual(historicalTemplate.entrants.map(e => typeof e === 'object' ? e.name : e), ['A', 'B']);
        const previous = fs.readFileSync(path.join(dir, 'polls.json'), 'utf8');
        const checkpoint = service.savePollTournamentCheckpoint('Safe checkpoint');
        const persisted = fs.readFileSync(path.join(dir, 'polls.json'), 'utf8');
        const rename = t.mock.method(fs, 'renameSync', () => { throw new Error('fixture disk failure'); });
        assert.throws(() => service.savePollTournamentCheckpoint('failed'), /fixture disk failure/);
        assert.throws(() => service.saveTournamentPreset({ name: 'failed', fromActive: true }, { isPoll: true }), /fixture disk failure/);
        assert.throws(() => service.deleteTournamentHistory(checkpoint.id, { isPoll: true }), /fixture disk failure/);
        assert.throws(() => service.deleteTournamentPreset(historicalTemplate.id, { isPoll: true }), /fixture disk failure/);
        assert.throws(() => service.restoreTournament(checkpoint.id, { isPoll: true }), /fixture disk failure/);
        assert.equal(fs.readFileSync(path.join(dir, 'polls.json'), 'utf8'), persisted);
        assert.equal(service.getTournamentHistory({ isPoll: true }).filter(t => t.isCheckpoint).length, 1);
        assert.ok(service.getTournamentPresets({ isPoll: true }).some(p => p.id === historicalTemplate.id));
        assert.notEqual(previous, persisted);
        rename.mock.restore();
    } finally {
        service.destroy();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('Poll Service: string payload parsing, up to 10 choices, presets, and tournaments', async () => {
    const tmpDir = fs.mkdtempSync(path.join(__dirname, '..', '.test-tournament-poll-'));
    let lastTakeover = null;
    let lastAlert = null;
    let overlayMessages = [];

    const service = createPollService({
        dataDir: tmpDir,
        broadcastToOverlays: (type, data) => overlayMessages.push({ type, data }),
        onTakeover: (type, title, ms) => { lastTakeover = { type, title, ms }; },
        onAlert: (alert) => { lastAlert = alert; },
        log: () => {},
        error: () => {}
    });

    try {
        // 1. Test string payload parsing (resilience against unparsed JSON strings)
        const stringPayload = JSON.stringify({
            title: 'Which adventure next?',
            choices: ['Option 1', 'Option 2', 'Option 3', 'Option 4', 'Option 5', 'Option 6', 'Option 7'],
            duration: 600 // 10 minutes!
        });
        const poll = service.createPoll(stringPayload);
        assert.equal(poll.title, 'Which adventure next?');
        assert.equal(poll.choices.length, 7, 'Should allow 7 choices (up to 10)');
        assert.equal(poll.duration, 600, 'Should allow 10 min (600s)');
        assert.equal(poll.status, 'ACTIVE');

        // 2. Chat voting with numbers up to 7
        service.handleChatMessage({ user: 'Alice', message: '7' });
        let active = service.getActivePoll();
        assert.equal(active.totalVotes, 1);
        assert.equal(active.choices[6].votes, 1);

        // 3. Deduplication: user cannot vote twice
        const dupVote = service.handleChatMessage({ user: 'Alice', message: '1' });
        assert.equal(dupVote, false, 'Duplicate vote from Alice is rejected');
        active = service.getActivePoll();
        assert.equal(active.totalVotes, 1, 'Total votes should remain 1');

        // 4. Stopping / Cancelling active poll
        service.cancelPoll();
        assert.equal(service.getActivePoll(), null, 'Cancelled poll should clear activePoll');

        // 5. Presets (Templates) CRUD
        const preset = service.savePreset({
            title: 'Nightly Challenge',
            choices: ['Easy Mode', 'Hard Mode', 'Ultra Nightmare'],
            duration: 300,
            blind: true
        });
        assert.ok(preset.id);
        const presets = service.getPresets();
        assert.ok(presets.some(p => p.title === 'Nightly Challenge'));

        service.deletePreset(preset.id);
        assert.ok(!service.getPresets().some(p => p.id === preset.id));

        // 6. Tournament Bracket Generation: 4 entrants single elimination
        const tourney = service.createTournament({
            title: 'RPG Masters',
            format: 'single',
            entrants: ['Chrono Trigger', 'Final Fantasy VI', 'EarthBound', 'Secret of Mana'],
            matchDuration: 60
        });
        assert.equal(tourney.bracketSize, 4);
        assert.equal(tourney.matches.length, 3, '4 entrants should generate 3 matches (2 Semis + 1 Finals)');
        assert.equal(tourney.matches[0].roundName, 'Semifinals');
        assert.equal(tourney.matches[2].roundName, 'Grand Finals');

        // Entrants seeded properly
        assert.equal(tourney.matches[0].entrant1.name, 'Chrono Trigger');
        assert.equal(tourney.matches[0].entrant2.name, 'Secret of Mana');

        // Start Match 1
        const matchResult = service.startTournamentMatch(tourney.matches[0].id);
        assert.equal(matchResult.match.status, 'ACTIVE');
        assert.ok(service.getActivePoll(), 'Starting tournament match should launch active poll');

        // Vote in match
        service.handleChatMessage({ user: 'Bob', message: '1' }); // Votes for Chrono Trigger
        service.handleChatMessage({ user: 'Charlie', message: '1' });
        service.handleChatMessage({ user: 'Dave', message: '2' }); // Votes for Secret of Mana

        // Advance Match 1
        service.advanceTournamentMatch(tourney.matches[0].id, 'Chrono Trigger');
        assert.equal(tourney.matches[0].status, 'COMPLETED');
        assert.equal(tourney.matches[0].winner, 'Chrono Trigger');

        // Chrono Trigger should have advanced to Finals (match 3, slot 1)
        assert.equal(tourney.matches[2].entrant1.name, 'Chrono Trigger');

        // Start Match 2
        service.startTournamentMatch(tourney.matches[1].id);
        service.handleChatMessage({ user: 'Bob', message: '1' }); // FF VI
        service.advanceTournamentMatch(tourney.matches[1].id, 'Final Fantasy VI');

        // FF VI advances to Finals (match 3, slot 2)
        assert.equal(tourney.matches[2].entrant2.name, 'Final Fantasy VI');

        // Grand Finals
        service.startTournamentMatch(tourney.matches[2].id);
        service.advanceTournamentMatch(tourney.matches[2].id, 'Chrono Trigger');

        assert.equal(tourney.status, 'COMPLETED');
        assert.equal(tourney.champion, 'Chrono Trigger');
        assert.equal(lastAlert?.winner, 'Chrono Trigger');

        // 7. Double Elimination 4-entrant tournament
        const doubleTourney = service.createTournament({
            title: 'Double Trouble',
            format: 'double',
            entrants: ['A', 'B', 'C', 'D'],
            matchDuration: 60
        });
        assert.equal(doubleTourney.format, 'double');
        assert.ok(doubleTourney.matches.some(m => m.bracket === 'losers'));

    } finally {
        service.destroy();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});

test('Tournament Service: Variable bracket sizes, manual scoring, series best-of auto-advancement, and match controls', async () => {
    const tmpDir = fs.mkdtempSync(path.join(__dirname, '..', '.test-tournament-'));
    let overlayMessages = [];
    let lastAlert = null;

    const service = createPollService({
        dataDir: tmpDir,
        broadcastToOverlays: (type, data) => overlayMessages.push({ type, data }),
        onAlert: (alert) => { lastAlert = alert; },
        log: () => {},
        error: () => {}
    });

    try {
        // 1. Bracket size scaling for 2 participants
        const t2 = service.createTournament({
            title: 'Head-to-Head Showdown',
            entrants: ['Player Alpha', 'Player Beta']
        });
        assert.equal(t2.bracketSize, 2);
        assert.equal(t2.roundCount, 1);
        assert.equal(t2.matches.length, 1);
        assert.equal(t2.matches[0].roundName, 'Grand Finals');

        // 2. Bracket size scaling for 3 participants (rounds up to 4 with 1 BYE)
        const t3 = service.createTournament({
            title: 'Tri-Force Clash',
            entrants: ['Link', 'Zelda', 'Ganon']
        });
        assert.equal(t3.bracketSize, 4);
        assert.equal(t3.roundCount, 2);
        // Link has BYE and auto-advances to Finals
        const t3Finals = t3.matches.find(m => m.round === 2);
        assert.equal(t3Finals.entrant1.name, 'Link', 'Seed 1 should auto-advance through BYE match');

        // 3. Bracket size scaling for 5 participants (rounds up to 8 with 3 BYEs)
        const t5 = service.createTournament({
            title: 'Five Champions',
            entrants: ['A', 'B', 'C', 'D', 'E']
        });
        assert.equal(t5.bracketSize, 8);
        assert.equal(t5.roundCount, 3);
        // Seeds 1, 2, 3 face BYE and auto-advance to Semifinals (Round 2)
        const t5Round2 = t5.matches.filter(m => m.round === 2);
        assert.ok(t5Round2.some(m => m.entrant1.name === 'A' || m.entrant2.name === 'A'));

        // 4. Bracket size scaling for 6 participants (rounds up to 8 with 2 BYEs)
        const t6 = service.createTournament({
            title: 'Hex Battle',
            entrants: ['1', '2', '3', '4', '5', '6']
        });
        assert.equal(t6.bracketSize, 8);
        assert.equal(t6.roundCount, 3);

        // 5. Manual Scored Tournament with Best-of-3 format
        const manualTourney = service.createTournament({
            title: 'FGC Championship',
            progressionMode: 'manual',
            scoringType: 'bestOf',
            bestOf: 3,
            entrants: ['Daigo [Ryu]', 'Justin Wong [Chun-Li]', 'Tokido (Ken)', 'MenaRD, Zangief']
        });
        assert.equal(manualTourney.progressionMode, 'manual');
        assert.equal(manualTourney.bestOf, 3);
        assert.equal(manualTourney.targetScore, 2, 'Best of 3 requires 2 wins');

        const m1 = manualTourney.matches[0];
        assert.equal(m1.entrant1.name, 'Daigo');
        assert.equal(m1.entrant1.tag, 'Ryu');
        assert.equal(m1.entrant2.name, 'MenaRD');
        assert.equal(m1.entrant2.tag, 'Zangief');

        // Score Game 1: Daigo wins (1 - 0)
        let res = service.updateMatchScore(m1.id, { entrant1Score: 1, entrant2Score: 0, matchDetails: 'Game 1' });
        assert.equal(res.autoAdvanced, false, 'Score 1 does not reach target 2 yet');
        assert.equal(res.match.status, 'ACTIVE');
        assert.equal(res.match.entrant1.score, 1);
        assert.equal(res.match.scores[0], 1);

        // Score Game 2: Daigo wins again (2 - 0) -> Target score 2 reached!
        res = service.updateMatchScore(m1.id, { entrant1Score: 2, entrant2Score: 0, matchDetails: 'Game 2 · Clean Sweep' });
        assert.equal(res.autoAdvanced, false, 'Reaching target does not auto-advance');
        assert.equal(res.match.pendingWinner, 'Daigo');
        assert.equal(res.match.status, 'ACTIVE');

        // Attempting to exceed targetScore (e.g. 3/2 games in a Bo3) clamps to targetScore (2)
        const clampRes = service.updateMatchScore(m1.id, { entrant1Score: 5 });
        assert.equal(clampRes.match.entrant1.score, 2, 'Game score must clamp to targetScore (2) and never allow 3/2 games');

        service.advanceTournamentMatch(m1.id, 'Daigo');
        assert.equal(res.match.status, 'COMPLETED');
        assert.equal(res.match.winner, 'Daigo');

        // Daigo should be placed in Grand Finals with his tag preserved
        const finalsMatch = manualTourney.matches.find(m => m.roundName === 'Grand Finals');
        assert.equal(finalsMatch.entrant1.name, 'Daigo');
        assert.equal(finalsMatch.entrant1.tag, 'Ryu');

        // 6. Select Active Match
        const m2 = manualTourney.matches[1]; // Justin Wong vs Tokido
        const selRes = service.selectActiveMatch(m2.id);
        assert.equal(selRes.tournament.activeMatchId, m2.id);

        // Score Match 2
        service.updateMatchScore(m2.id, { entrant1Score: 1, entrant2Score: 2, matchDetails: 'Game 3 Decider' });
        assert.equal(m2.pendingWinner, 'Tokido');
        service.advanceTournamentMatch(m2.id, 'Tokido');
        assert.equal(m2.winner, 'Tokido');
        assert.equal(finalsMatch.entrant2.name, 'Tokido');

        // 7. Reset Match
        const resetRes = service.resetMatch(m2.id);
        assert.equal(resetRes.match.status, 'PENDING');
        assert.equal(resetRes.match.entrant1.score, 0);
        assert.equal(resetRes.match.winner, null);
        assert.equal(finalsMatch.entrant2.name, 'TBD', 'Resetting match clears downstream slot');

        // 8. Update Tournament Settings
        const settingsRes = service.updateTournamentSettings({
            title: 'FGC Championship 2026',
            bestOf: 5
        });
        assert.equal(settingsRes.title, 'FGC Championship 2026');
        assert.equal(settingsRes.bestOf, 5);
        assert.equal(settingsRes.targetScore, 3, 'Best of 5 requires 3 wins');

        // 9. Non-multiple of 2 (Odd count: 3 entrants) with BYE handling
        const tOdd3 = service.createTournament({
            title: 'Tri-Wizard Duel',
            entrants: ['Harry', 'Ron', 'Hermione'],
            format: 'single',
            bestOf: 3
        });
        assert.equal(tOdd3.entrantCount, 3);
        assert.equal(tOdd3.bracketSize, 4);
        assert.equal(tOdd3.matches[0].isBye, true, 'Match 1 should be flagged as BYE');
        assert.equal(tOdd3.matches[0].winner, 'Harry', 'Seed 1 (Harry) should auto-advance');
        assert.equal(tOdd3.activeMatchId, tOdd3.matches[1].id, 'Active match should default to first playable match (Ron vs Hermione)');
        assert.equal(tOdd3.matches[2].entrant1.name, 'Harry', 'Harry should already be waiting in Grand Finals');

        // Play Ron vs Hermione
        scoreAndAdvance(service, tOdd3.matches[1].id, { entrant1Score: 0, entrant2Score: 2 });
        assert.equal(tOdd3.matches[1].winner, 'Hermione');
        assert.equal(tOdd3.matches[2].entrant2.name, 'Hermione', 'Hermione advances to Finals against Harry');
        assert.equal(tOdd3.activeMatchId, tOdd3.matches[2].id, 'Active match should automatically flow to Grand Finals');

        // Play Grand Finals
        scoreAndAdvance(service, tOdd3.matches[2].id, { entrant1Score: 2, entrant2Score: 1 });
        assert.equal(tOdd3.status, 'COMPLETED');
        assert.equal(tOdd3.champion, 'Harry');

        // 10. Round Robin Format (Odd count: 3 entrants, all-play-all)
        const tRR = service.createTournament({
            title: 'Retro Trio Round Robin',
            entrants: ['Chrono Trigger', 'EarthBound', 'Final Fantasy VI'],
            format: 'roundRobin',
            bestOf: 3
        });
        assert.equal(tRR.format, 'roundRobin');
        assert.equal(tRR.matches.length, 3, '3 entrants round robin generates 3 pairwise matches');
        assert.equal(tRR.standings.length, 3);
        assert.equal(tRR.standings[0].name, 'Chrono Trigger');

        // Match 1: EarthBound vs Final Fantasy VI -> EarthBound wins
        scoreAndAdvance(service, tRR.matches[0].id, { entrant1Score: 2, entrant2Score: 0 });
        assert.equal(tRR.matches[0].winner, 'EarthBound');
        assert.equal(tRR.standings.find(s => s.name === 'EarthBound').won, 1);

        // Match 2: Chrono Trigger vs Final Fantasy VI -> Chrono Trigger wins
        scoreAndAdvance(service, tRR.matches[1].id, { entrant1Score: 2, entrant2Score: 1 });
        assert.equal(tRR.matches[1].winner, 'Chrono Trigger');

        // Match 3: Chrono Trigger vs EarthBound -> Chrono Trigger wins (2-0 overall)
        scoreAndAdvance(service, tRR.matches[2].id, { entrant1Score: 2, entrant2Score: 0 });
        assert.equal(tRR.matches[2].winner, 'Chrono Trigger');
        assert.equal(tRR.status, 'COMPLETED');
        assert.equal(tRR.champion, 'Chrono Trigger');
        assert.equal(tRR.standings[0].name, 'Chrono Trigger');
        assert.equal(tRR.standings[0].won, 2);

        // 11. Tournament History Archiving & Restoring
        const history = service.getTournamentHistory();
        assert.ok(history.length >= 1, 'Completed tournaments should be archived to tournamentHistory');
        const archivedRR = history.find(h => h.id === tRR.id);
        assert.ok(archivedRR, 'Round Robin tournament should be found in history');
        assert.equal(archivedRR.champion, 'Chrono Trigger');

        // 12. Double Round Robin & Draw Handling
        const tDoubleRR = service.createTournament({
            title: 'Premier League Mini',
            entrants: ['Arsenal', 'Chelsea', 'Liverpool'],
            format: 'roundRobin',
            roundRobinLegs: 2,
            pointsSystem: '3-1-0',
            bestOf: 1
        });
        assert.equal(tDoubleRR.roundRobinLegs, 2);
        assert.equal(tDoubleRR.matches.length, 6, '3 entrants double round robin generates 6 matches');
        assert.equal(tDoubleRR.matches[3].leg, 2, 'Matches 4-6 are Leg 2');

        // Match 1: Chelsea vs Liverpool -> DRAW
        service.updateMatchScore(tDoubleRR.matches[0].id, { entrant1Score: 1, entrant2Score: 1 });
        service.advanceTournamentMatch(tDoubleRR.matches[0].id, 'DRAW');
        assert.equal(tDoubleRR.matches[0].winner, 'DRAW');
        assert.equal(tDoubleRR.matches[0].isDraw, true);

        const chelseaStat = tDoubleRR.standings.find(s => s.name === 'Chelsea');
        const liverpoolStat = tDoubleRR.standings.find(s => s.name === 'Liverpool');
        assert.equal(chelseaStat.draws, 1);
        assert.equal(chelseaStat.points, 1);
        assert.equal(liverpoolStat.draws, 1);
        assert.equal(liverpoolStat.points, 1);

        // Restore tournament from history
        const restored = service.restoreTournament(archivedRR.id);
        assert.equal(restored.title, 'Retro Trio Round Robin');
        assert.equal(restored.status, 'IN_PROGRESS');
        assert.ok(service.getTournament(), 'Restored tournament should become active tournament');

        // Delete history item
        service.deleteTournamentHistory(archivedRR.id);
        assert.equal(service.getTournamentHistory().find(h => h.id === archivedRR.id), undefined);

        // Clear history
        service.clearTournamentHistory();
        assert.equal(service.getTournamentHistory().length, 0);

        // 12. Tournament Presets Management
        const presets = service.getTournamentPresets();
        assert.ok(presets.length >= 5, 'Should include default tournament presets');
        const p8 = presets.find(p => p.id === 'tp-8p-single-bo3');
        assert.ok(p8);
        assert.equal(p8.entrants.length, 8);

        // Save custom tournament preset
        const customPreset = service.saveTournamentPreset({
            name: 'Custom 4-Player Invitational',
            title: 'Friday Night Fight Club',
            format: 'single',
            bestOf: 5,
            scoringType: 'bestOf',
            entrants: ['Player A', 'Player B', 'Player C', 'Player D']
        });
        assert.ok(customPreset.id);
        assert.ok(service.getTournamentPresets().some(p => p.id === customPreset.id));

        // Delete custom preset
        service.deleteTournamentPreset(customPreset.id);
        assert.equal(service.getTournamentPresets().find(p => p.id === customPreset.id), undefined);

        // 13. Tournament Rollback & Recursive Downstream Reset
        const tRoll = service.createTournament({
            title: 'Rollback Major',
            entrants: ['Daigo', 'Tokido', 'Justin', 'Punk'],
            format: 'single',
            bestOf: 3
        });
        assert.equal(tRoll.matches.length, 3);
        const rollM1 = tRoll.matches[0]; // Daigo vs Punk
        const rollM2 = tRoll.matches[1]; // Tokido vs Justin
        const rollFinals = tRoll.matches[2]; // Finals

        // Win M1 for Daigo
        scoreAndAdvance(service, rollM1.id, { entrant1Score: 2, entrant2Score: 0 });
        assert.equal(rollM1.winner, 'Daigo');
        assert.equal(rollFinals.entrant1.name, 'Daigo');

        // Win M2 for Tokido
        scoreAndAdvance(service, rollM2.id, { entrant1Score: 2, entrant2Score: 1 });
        assert.equal(rollM2.winner, 'Tokido');
        assert.equal(rollFinals.entrant2.name, 'Tokido');

        // Win Finals for Daigo -> tournament completes
        scoreAndAdvance(service, rollFinals.id, { entrant1Score: 2, entrant2Score: 0 });
        assert.equal(tRoll.status, 'COMPLETED');
        assert.equal(tRoll.champion, 'Daigo');

        // Broadcaster made a mistake on M1 (Punk actually won): Rollback M1!
        const rolledBack = service.rollbackTournamentMatch(rollM1.id);
        assert.ok(rolledBack);
        assert.equal(rollM1.status, 'ACTIVE');
        assert.equal(rollM1.winner, null, 'M1 winner should be cleared');
        assert.equal(rollM1.scores[0], 0, 'Scores reset to 0');
        assert.equal(rollM1.scores[1], 0);

        // Recursive Downstream Check:
        assert.equal(rollFinals.entrant1.name, 'TBD', 'Finals entrant 1 should cascade-revert to TBD');
        assert.equal(rollFinals.scores[0], 0, 'Finals score should be reset');
        assert.equal(rollFinals.winner, null, 'Finals winner should be cleared');
        assert.equal(rollFinals.status, 'PENDING', 'Finals should revert to PENDING status');
        assert.equal(tRoll.status, 'IN_PROGRESS', 'Tournament should no longer be COMPLETED');
        assert.equal(tRoll.champion, null, 'Champion should be cleared');

        // 14. In-Progress Tournament Checkpoints / Drafts
        const draft = service.saveTournamentDraft('Mid-tournament checkpoint');
        assert.ok(draft.id);
        assert.equal(draft.name, 'Mid-tournament checkpoint');
        assert.equal(draft.tournament.title, 'Rollback Major');

        const draftsList = service.getTournamentDrafts();
        assert.ok(draftsList.some(d => d.id === draft.id));

        // Advance M1 again with correct winner (Punk)
        scoreAndAdvance(service, rollM1.id, { entrant1Score: 0, entrant2Score: 2 });
        assert.equal(rollM1.winner, 'Punk');
        assert.equal(rollFinals.entrant1.name, 'Punk');

        // Restore checkpoint draft (where M1 was rolled back and P1/P2 were pending)
        const restoredTourney = service.restoreTournamentDraft(draft.id);
        assert.ok(restoredTourney);
        assert.equal(restoredTourney.matches[0].winner, null, 'Restored draft should match checkpoint state');
        assert.equal(restoredTourney.matches[2].entrant1.name, 'TBD');

        // Delete checkpoint draft
        const deleteSuccess = service.deleteTournamentDraft(draft.id);
        assert.equal(deleteSuccess.ok, true);
        assert.ok(!service.getTournamentDrafts().some(d => d.id === draft.id));

        // 15. Tournament Presets Management (Editing, Deleting, and isBuiltIn flags)
        const allPresets = service.getTournamentPresets();
        assert.ok(allPresets.length > 0, 'Should load default tournament presets');
        assert.equal(allPresets[0].isBuiltIn, true, 'Default preset should be flagged isBuiltIn');

        const newPreset = service.saveTournamentPreset({
            name: 'Speedrun Invitational',
            title: 'SGDQ Invitational',
            entrants: ['Runner A', 'Runner B', 'Runner C', 'Runner D'],
            format: 'single',
            bestOf: 3
        });
        assert.ok(newPreset.id);
        assert.equal(newPreset.name, 'Speedrun Invitational');
        assert.equal(newPreset.isCustom, true);

        // Update preset
        const updatedPreset = service.updateTournamentPreset(newPreset.id, {
            name: 'Speedrun Championship 2026',
            bestOf: 5
        });
        assert.equal(updatedPreset.name, 'Speedrun Championship 2026');
        assert.equal(updatedPreset.bestOf, 5);

        // Delete preset
        const delPresetRes = service.deleteTournamentPreset(newPreset.id);
        assert.equal(delPresetRes.ok, true);
        assert.ok(!service.getTournamentPresets().some(p => p.id === newPreset.id));

        // 16. Tournament Rounds-per-Game (FGC) and Auto Game Score Advancement
        const fgcTourney = service.createTournament({
            title: 'EVO 2026 Pools',
            format: 'single',
            entrants: ['Daigo', 'Justin Wong'],
            bestOf: 3, // First to 2 games
            roundsBestOf: 3 // Best of 3 rounds per game (first to 2 rounds)
        });
        assert.equal(fgcTourney.roundsBestOf, 3);
        const fgcMatch = fgcTourney.matches[0];
        assert.equal(fgcMatch.roundsBestOf, 3);
        assert.equal(fgcMatch.entrant1.rounds, 0);
        assert.equal(fgcMatch.entrant2.rounds, 0);

        // Win round 1 for Daigo
        service.updateMatchScore(fgcMatch.id, { entrant: 'Daigo', roundDelta: 1 });
        assert.equal(fgcMatch.entrant1.rounds, 1);
        assert.equal(fgcMatch.entrant1.score, 0);

        // Win round 2 for Daigo -> triggers game 1 win (2 rounds out of 3)!
        service.updateMatchScore(fgcMatch.id, { entrant: 'Daigo', roundDelta: 1 });
        assert.equal(fgcMatch.entrant1.score, 1, 'Game score should advance to 1');
        assert.equal(fgcMatch.entrant1.rounds, 0, 'Rounds should reset to 0 for game 2');
        assert.equal(fgcMatch.entrant2.rounds, 0);

        // Game 2: Daigo wins 2 more rounds -> triggers game 2 win and reaches match targetScore 2!
        service.updateMatchScore(fgcMatch.id, { entrant: 'Daigo', roundDelta: 1 });
        assert.equal(fgcMatch.entrant1.rounds, 1);
        service.updateMatchScore(fgcMatch.id, { entrant: 'Daigo', roundDelta: 1 });
        assert.equal(fgcMatch.entrant1.score, 2, 'Game score should advance to 2');
        assert.equal(fgcMatch.entrant1.rounds, 0);
        assert.equal(fgcMatch.pendingWinner, 'Daigo', 'Target score reached -> pendingWinner should be Daigo');

        // 17. Entrant color customization and propagation across matches
        const colorTourney = service.createTournament({
            title: 'Color Test Tournament',
            format: 'single',
            entrants: ['SonicFox', 'Go1', 'Dekillsage', 'HookGangGod'],
            bestOf: 3
        });
        const cMatch = colorTourney.matches[0];
        assert.ok(cMatch.entrant1.name === 'SonicFox');
        // Update SonicFox color to custom purple
        service.updateMatchScore(cMatch.id, { entrant: 'SonicFox', color: '#8b5cf6' });
        assert.equal(cMatch.entrant1.color, '#8b5cf6');
        // Advance SonicFox to finals
        service.updateMatchScore(cMatch.id, { entrant1Score: 2 });
        service.advanceTournamentMatch(cMatch.id, 'SonicFox');
        const colorFinalsMatch = colorTourney.matches.find(m => m.round === 2);
        assert.ok(colorFinalsMatch);
        assert.equal(colorFinalsMatch.entrant1.name, 'SonicFox');
        assert.equal(colorFinalsMatch.entrant1.color, '#8b5cf6', 'Entrant color should propagate to downstream bracket matches');

        // 18. Separation of Esports Tournament and Poll Tournament
        const esportsTourney = service.createTournament({
            title: 'Pro Championship 2026',
            format: 'single',
            entrants: ['Alpha', 'Beta'],
            bestOf: 5,
            isPoll: false
        });
        const pollTourney = service.createTournament({
            title: 'Chat Community Bracket',
            format: 'single',
            entrants: ['Option A', 'Option B'],
            bestOf: 3,
            isPoll: true
        });

        assert.equal(service.getTournament().title, 'Pro Championship 2026');
        assert.equal(service.getPollTournament().title, 'Chat Community Bracket');
        assert.notEqual(service.getTournament().id, service.getPollTournament().id);

        // Update score in poll tournament
        const pMatch = pollTourney.matches[0];
        service.updateMatchScore(pMatch.id, { entrant1Score: 2, isPoll: true });
        assert.equal(service.getPollTournament().matches[0].entrant1.score, 2);
        assert.equal(service.getTournament().matches[0].entrant1.score, 0, 'Actual tournament match should not be modified by poll tournament score');

        // Reset poll tournament
        service.resetTournament({ isPoll: true });
        assert.equal(service.getPollTournament(), null);
        assert.ok(service.getTournament(), 'Actual tournament must survive poll tournament reset');
        assert.equal(service.getTournament().title, 'Pro Championship 2026');

        // 19. Multi-Match Tournament: Unpinning activeMatchId, highlightLive toggle, and preserveActiveMatch scoring
        const multiTourney = service.createTournament({
            title: 'Multi-Station Open',
            format: 'single',
            entrants: ['P1', 'P2', 'P3', 'P4'],
            bestOf: 3
        });
        assert.equal(multiTourney.highlightLive, true, 'highlightLive should default to true');
        const mA = multiTourney.matches[0];
        const mB = multiTourney.matches[1];
        assert.equal(multiTourney.activeMatchId, mA.id);

        // Score match B with preserveActiveMatch: true -> should NOT hijack activeMatchId from mA
        service.updateMatchScore(mB.id, { entrant1Score: 1, preserveActiveMatch: true });
        assert.equal(multiTourney.activeMatchId, mA.id, 'preserveActiveMatch should keep mA pinned while scoring mB');
        assert.equal(mB.entrant1.score, 1);

        // Unpin active match completely (multi-game mode with no single pinned match)
        const unpinRes = service.selectActiveMatch(null);
        assert.equal(unpinRes.tournament.activeMatchId, null, 'selectActiveMatch(null) should clear activeMatchId');

        // Disable live highlight on bracket via settings
        const hlRes = service.updateTournamentSettings({ highlightLive: false });
        assert.equal(hlRes.highlightLive, false, 'updateTournamentSettings should update highlightLive to false');

        // 20. Companion-style tournament scoring via entrantIndex + delta / roundDelta
        service.updateMatchScore(mA.id, { entrantIndex: 0, delta: 1 });
        assert.equal(mA.entrant1.score, 1, 'entrantIndex 0 + delta 1 should increment entrant1 score');
        service.updateMatchScore(mA.id, { entrantIndex: 1, delta: 2 });
        assert.equal(mA.entrant2.score, 2, 'entrantIndex 1 + delta 2 should increment entrant2 score');
    } finally {
        service.destroy();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});

test('Matchup Service: Speedrun race clock runnerTimersMode (finish vs always) and finish delta calculation', async () => {
    const tmpDir = fs.mkdtempSync(path.join(__dirname, '..', '.test-tournament-matchup-'));
    const muService = createMatchupService({
        dataDir: tmpDir,
        broadcastToOverlays: () => {},
        onAlert: () => {},
        log: () => {},
        error: () => {}
    });

    try {
        // Default runnerTimersMode is 'finish'
        let m = muService.getMatchup();
        assert.equal(m.clock.runnerTimersMode, 'finish');

        // Switch to speedrun race mode with runnerTimersMode: 'finish'
        let clk = muService.setClockMode({ enabled: true, mode: 'race', runnerTimersMode: 'finish', estimate: '45:00' });
        assert.equal(clk.mode, 'race');
        assert.equal(clk.runnerTimersMode, 'finish');
        m = muService.getMatchup();

        // Simulate Runner 1 finishing at 2512.80s (41:52.80) and Runner 2 finishing at 2525.45s (42:05.45)
        m.competitors[0].timer = { elapsed: 2512.80, isRunning: true, startedAt: Date.now() - 1000, finished: false, finishTime: null };
        m.competitors[1].timer = { elapsed: 2525.45, isRunning: true, startedAt: Date.now() - 1000, finished: false, finishTime: null };

        // Runner 1 finishes first
        m = muService.finishCompetitorRace(0);
        assert.equal(m.competitors[0].timer.finished, true);
        assert.equal(m.competitors[0].timer.place, 1);
        assert.equal(m.competitors[0].timer.delta, 'WINNER');
        assert.equal(m.competitors[0].timer.deltaSeconds, 0);

        // Runner 2 finishes second (+12.65s behind Runner 1)
        m = muService.finishCompetitorRace(1);
        assert.equal(m.competitors[1].timer.finished, true);
        assert.equal(m.competitors[1].timer.place, 2);
        assert.ok(m.competitors[1].timer.delta.startsWith('+00:12.'), `Expected +00:12.xx delta, got ${m.competitors[1].timer.delta}`);
        assert.ok(Math.abs(m.competitors[1].timer.deltaSeconds - 12.65) < 0.5);

        // Switching runnerTimersMode to 'always' and back to 'finish'
        clk = muService.setClockMode({ runnerTimersMode: 'always' });
        assert.equal(clk.runnerTimersMode, 'always');
        clk = muService.setClockMode({ runnerTimersMode: 'finish' });
        assert.equal(clk.runnerTimersMode, 'finish');

        // Resetting all race timers clears placements and deltas
        m = muService.resetAllRace();
        assert.equal(m.competitors[0].timer.finished, false);
        assert.equal(m.competitors[0].timer.place, null);
        assert.equal(m.competitors[0].timer.delta, null);
        assert.equal(m.competitors[1].timer.finished, false);
        assert.equal(m.competitors[1].timer.place, null);
        assert.equal(m.competitors[1].timer.delta, null);
    } finally {
        muService.destroy();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});

test('Poll tournament: a vote expiring during restart resolves its saved result', async () => {
    for (const hasVotes of [true, false]) {
        const tmpDir = fs.mkdtempSync(path.join(__dirname, '..', '.test-poll-restart-'));
        const options = {
            dataDir: tmpDir,
            broadcastToOverlays: () => {},
            onTakeover: () => {},
            onAlert: () => {},
            log: () => {},
            error: () => {}
        };
        let service = createPollService(options);
        try {
            const tournament = service.createTournament({
                title: 'Audience bracket', format: 'double',
                entrants: ['A', 'B', 'C', 'D'], isPoll: true, announceChat: false,
                matchDuration: 10
            });
            const winner = tournament.matches[0].entrant1.name;
            service.startTournamentMatch('m_1_1', { isPoll: true });
            if (hasVotes) service.handleChatMessage({ user: 'TestVoter', message: '1' });
            service.destroy();
            const statePath = path.join(tmpDir, 'polls.json');
            const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
            state.active.startedAt = new Date(Date.now() - 30000).toISOString();
            fs.writeFileSync(statePath, JSON.stringify(state));
            service = createPollService(options);
            if (hasVotes) {
                assert.equal(service.handleChatMessage({ user: 'LateVoter', message: '2' }), false);
            } else {
                await new Promise(resolve => setTimeout(resolve, 1200));
            }
            assert.equal(service.getActivePoll(), null);
            const savedMatch = service.getPollTournament().matches.find(m => m.id === 'm_1_1');
            assert.equal(savedMatch.status, hasVotes ? 'COMPLETED' : 'PENDING');
            assert.equal(savedMatch.winner, hasVotes ? winner : null);
            assert.equal(service.getHistory()[0].totalVotes, hasVotes ? 1 : 0);
            service.destroy();
            service = createPollService(options);
            assert.equal(service.getPollTournament().matches.find(m => m.id === 'm_1_1').status,
                hasVotes ? 'COMPLETED' : 'PENDING');
        } finally {
            service.destroy();
            fs.rmSync(tmpDir, { recursive: true, force: true });
        }
    }
});

test('Poll tournament: supported double-elimination sizes run both grand final outcomes', () => {
    const scenarios = [2, 4, 8, 16].flatMap(size => [false, true].map(resetFinal => [size, resetFinal]));
    for (const [size, resetFinal] of scenarios) {
        const tmpDir = fs.mkdtempSync(path.join(__dirname, '..', '.test-poll-double-16-'));
        const options = {
            dataDir: tmpDir,
            broadcastToOverlays: () => {},
            onTakeover: () => {},
            onAlert: () => {},
            log: () => {},
            error: () => {}
        };
        let service = createPollService(options);
        try {
            let tournament = service.createTournament({
                title: 'Audience bracket',
                format: 'double',
                entrants: Array.from({ length: size }, (_, i) => `Entrant ${i + 1}`),
                isPoll: true,
                announceChat: false
            });
            assert.equal(tournament.matches.filter(m => m.bracket === 'winners').length, size - 1);
            assert.equal(tournament.matches.filter(m => m.bracket === 'losers').length, size - 2);
            assert.equal(tournament.matches.filter(m => m.bracket === 'grand_finals').length, 1);
            const losses = new Map(tournament.entrantsList.map(name => [name, 0]));
            let matchCount = 0;
            while (tournament.status !== 'COMPLETED') {
                const match = tournament.matches.find(m =>
                    m.status === 'PENDING' && !m.isBye &&
                    m.entrant1?.name && !['TBD', 'BYE'].includes(m.entrant1.name) &&
                    m.entrant2?.name && !['TBD', 'BYE'].includes(m.entrant2.name));
                assert.ok(match, 'an unfinished bracket must have a playable match');
                const vote = match.id === 'gf_1' && resetFinal ? 2 : 1;
                const loser = vote === 1 ? match.entrant2.name : match.entrant1.name;
                service.selectActiveMatch(match.id, { isPoll: true });
                assert.equal(match.status, 'PENDING', 'selecting a poll match must not start its vote');
                service.startTournamentMatch(match.id, { isPoll: true });
                assert.equal(service.handleChatMessage({ user: 'TestVoter', message: String(vote) }), true);
                service.finishPoll();
                losses.set(loser, losses.get(loser) + 1);
                assert.ok(++matchCount <= 2 * size - 1, 'bracket must terminate');
                if (match.id === 'gf_1' && resetFinal) {
                    assert.equal(tournament.status, 'IN_PROGRESS');
                    assert.equal(tournament.champion, null);
                    assert.equal(tournament.matches.find(m => m.id === 'gf_reset')?.status, 'PENDING');
                    service.advanceTournamentMatch('gf_1', match.winner, { isPoll: true });
                    assert.equal(tournament.matches.filter(m => m.id === 'gf_reset').length, 1);
                    service.destroy();
                    service = createPollService(options);
                    tournament = service.getPollTournament();
                    assert.equal(tournament.matches.find(m => m.id === 'gf_reset')?.status, 'PENDING');
                }
            }
            assert.equal(matchCount, resetFinal ? 2 * size - 1 : 2 * size - 2);
            for (const [entrant, count] of losses) {
                assert.equal(count, entrant === tournament.champion ? (resetFinal ? 1 : 0) : 2);
            }
            if (resetFinal) {
                const upstream = tournament.matches.filter(m => !m.id.startsWith('gf_'))
                    .map(m => [m.id, m.status, m.winner]);
                service.resetMatch('gf_1', { isPoll: true });
                assert.equal(tournament.matches.some(m => m.id === 'gf_reset'), false);
                assert.equal(tournament.status, 'IN_PROGRESS');
                assert.equal(tournament.champion, null);
                assert.deepEqual(tournament.matches.filter(m => !m.id.startsWith('gf_'))
                    .map(m => [m.id, m.status, m.winner]), upstream);
            }
        } finally {
            service.destroy();
            fs.rmSync(tmpDir, { recursive: true, force: true });
        }
    }
});

test('Linked match votes remain isolated across tournaments and restarts', () => {
    for (const legacy of [false, true]) {
        const tmpDir = fs.mkdtempSync(path.join(__dirname, '..', '.test-linked-vote-'));
        const options = { dataDir: tmpDir, broadcastToOverlays: () => {}, onTakeover: () => {},
            onAlert: () => {}, log: () => {}, error: () => {} };
        let service = createPollService(options);
        try {
            const pollTourney = service.createTournament({
                title: 'Audience', format: 'double', isPoll: true, announceChat: false,
                entrants: ['A', 'B', 'C', 'D'], matchDuration: 60
            });
            const versus = service.createTournament({
                title: 'Versus', entrants: ['X', 'Y', 'Z', 'W'], announceChat: false, matchDuration: 60
            });
            const match = versus.matches.find(m => m.id === 'm_1_1');
            service.startTournamentMatch(match.id);
            assert.equal(service.getActivePoll().tournamentId, versus.id);
            service.handleChatMessage({ user: 'Voter', message: '1' });
            service.updateTournamentSettings({ matchDuration: 120 }, { isPoll: true });
            assert.equal(service.getActivePoll().duration, 60);
            service.destroy();
            if (legacy) {
                const file = path.join(tmpDir, 'polls.json');
                const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
                delete saved.active.tournamentId;
                fs.writeFileSync(file, JSON.stringify(saved));
            }
            service = createPollService(options);
            service.finishPoll();
            assert.equal(service.getTournament().matches.find(m => m.id === match.id).winner, match.entrant1.name);
            assert.equal(service.getPollTournament().matches.find(m => m.id === match.id).status, 'PENDING');

            service.startTournamentMatch('m_1_1', { isPoll: true });
            service.handleChatMessage({ user: 'Voter', message: '1' });
            const activeId = service.getActivePoll().id;
            assert.throws(() => service.startTournamentMatch('m_1_2', { isPoll: true }), /End the current poll/);
            assert.throws(() => service.createPoll({ title: 'Other poll', choices: ['Yes', 'No'] }),
                /End the current match vote/);
            assert.throws(() => service.resetMatch('m_1_1', { isPoll: true }), /End the current match vote/);
            assert.throws(() => service.rollbackTournamentMatch('m_1_2', { isPoll: true }), /End the current match vote/);
            assert.throws(() => service.advanceTournamentMatch('m_1_2', 'B', { isPoll: true }), /End the current match vote/);
            assert.throws(() => service.createTournament({
                entrants: ['A', 'B'], format: 'double', isPoll: true
            }), /End the current match vote/);
            assert.equal(service.getPollTournament().id, pollTourney.id);
            assert.equal(service.getActivePoll().id, activeId);
            service.extendPoll(30);
            service.destroy();
            service = createPollService(options);
            assert.equal(service.getActivePoll().duration, 150);
            assert.equal(service.getActivePoll().totalVotes, 1);
            service.finishPoll();
            assert.equal(service.getPollTournament().matches.find(m => m.id === 'm_1_1').status, 'COMPLETED');
            assert.throws(() => service.startTournamentMatch('m_1_1', { isPoll: true }), /Reset this match/);
            service.startTournamentMatch('m_1_2', { isPoll: true });
            service.cancelPoll();
            service.destroy();
            service = createPollService(options);
            assert.equal(service.getPollTournament().matches.find(m => m.id === 'm_1_2').status, 'PENDING');
        } finally {
            service.destroy();
            fs.rmSync(tmpDir, { recursive: true, force: true });
        }
    }
});

test('Resetting a winners match clears both downstream paths without clearing unrelated matches', () => {
    const tmpDir = fs.mkdtempSync(path.join(__dirname, '..', '.test-bracket-reset-'));
    const service = createPollService({
        dataDir: tmpDir, broadcastToOverlays: () => {}, onTakeover: () => {},
        onAlert: () => {}, log: () => {}, error: () => {}
    });
    try {
        const tournament = service.createTournament({
            format: 'double', isPoll: true, entrants: ['A', 'B', 'C', 'D'], announceChat: false
        });
        for (const id of ['m_1_1', 'm_1_2', 'm_2_1', 'lb_1_1', 'lb_2_1']) {
            const match = tournament.matches.find(m => m.id === id);
            service.advanceTournamentMatch(id, match.entrant1.name, { isPoll: true });
        }
        const unchanged = tournament.matches.find(m => m.id === 'm_1_2').winner;
        service.resetMatch('m_1_1', { isPoll: true });
        assert.equal(tournament.matches.find(m => m.id === 'm_1_2').winner, unchanged);
        for (const id of ['m_2_1', 'lb_1_1']) {
            const match = tournament.matches.find(m => m.id === id);
            assert.equal(match.status, 'PENDING');
            assert.equal(match.entrant1.name, 'TBD');
        }
        const final = tournament.matches.find(m => m.id === 'gf_1');
        assert.equal(final.entrant1.name, 'TBD');
        assert.equal(final.entrant2.name, 'TBD');
    } finally {
        service.destroy();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});

test('Repair reconstructs a progressed winners-only poll bracket without losing votes or results', () => {
    const tmpDir = fs.mkdtempSync(path.join(__dirname, '..', '.test-bracket-repair-'));
    const options = { dataDir: tmpDir, broadcastToOverlays: () => {}, onTakeover: () => {},
        onAlert: () => {}, log: () => {}, error: () => {} };
    let service = createPollService(options);
    try {
        let tournament = service.createTournament({
            format: 'double', isPoll: true, announceChat: false,
            entrants: Array.from({ length: 16 }, (_, i) => `Entrant ${i + 1}`)
        });
        tournament.matches = tournament.matches.filter(m => m.bracket === 'winners');
        for (const match of tournament.matches) {
            delete match.loserNextMatchId;
            delete match.loserNextSlot;
            if (match.id === 'm_4_1') {
                match.roundName = 'Grand Finals';
                match.nextMatchId = null;
            }
        }
        const losses = new Map(tournament.entrantsList.map(name => [name, 0]));
        for (let i = 0; i < 14; i++) {
            const match = tournament.matches.find(m => m.status === 'PENDING' &&
                m.entrant1?.name !== 'TBD' && m.entrant2?.name !== 'TBD');
            service.startTournamentMatch(match.id, { isPoll: true });
            service.handleChatMessage({ user: 'Voter', message: '1' });
            service.finishPoll();
            losses.set(match.entrant2.name, losses.get(match.entrant2.name) + 1);
        }
        service.startTournamentMatch('m_4_1', { isPoll: true });
        const stale = service.previewPollBracketRepair();
        assert.equal(stale.completedWinners, 14);
        assert.equal(stale.losersMatches, 14);
        assert.equal(stale.readyLosersMatches, 4);
        service.handleChatMessage({ user: 'Voter', message: '1' });
        assert.throws(() => service.repairPollBracket(stale), /changed since the repair preview/);
        assert.equal(tournament.matches.length, 15);
        fs.chmodSync(path.join(tmpDir, 'polls.json'), 0o600);
        const preview = service.previewPollBracketRepair();
        const result = service.repairPollBracket(preview);
        const before = JSON.parse(fs.readFileSync(path.join(tmpDir, result.backup), 'utf8'));
        assert.equal(before.pollTournament.matches.length, 15);
        assert.equal(before.activePoll.totalVotes, 1, 'the backup includes votes still waiting to be saved');
        const repairedPath = path.join(tmpDir, 'polls.json');
        assert.equal(fs.statSync(repairedPath).isFile(), true);
        fs.accessSync(repairedPath, fs.constants.R_OK | fs.constants.W_OK);
        // Windows access is governed by ACLs, not POSIX owner/group permission bits.
        if (process.platform !== 'win32') {
            assert.equal(fs.statSync(repairedPath).mode & 0o777, 0o600);
        }
        tournament = result.tournament;
        assert.equal(tournament.matches.length, 30);
        assert.equal(service.getActivePoll().totalVotes, 1);
        for (const old of before.pollTournament.matches) {
            const restored = tournament.matches.find(m => m.id === old.id);
            assert.deepEqual(restored.entrant1, old.entrant1);
            assert.deepEqual(restored.entrant2, old.entrant2);
            assert.equal(restored.winner, old.winner);
            assert.equal(restored.status, old.status);
        }
        assert.throws(() => service.repairPollBracket(preview), /no saved losers or finals/);
        service.destroy();
        service = createPollService(options);
        tournament = service.getPollTournament();
        assert.equal(service.getActivePoll().totalVotes, 1);
        assert.equal(service.handleChatMessage({ user: 'Voter', message: '2' }), false);
        const winnersFinal = tournament.matches.find(m => m.id === 'm_4_1');
        losses.set(winnersFinal.entrant2.name, losses.get(winnersFinal.entrant2.name) + 1);
        service.finishPoll();
        while (tournament.status !== 'COMPLETED') {
            const match = tournament.matches.find(m => m.status === 'PENDING' &&
                m.entrant1?.name && m.entrant1.name !== 'TBD' &&
                m.entrant2?.name && m.entrant2.name !== 'TBD');
            assert.ok(match, 'repaired bracket must have a playable match');
            service.startTournamentMatch(match.id, { isPoll: true });
            service.handleChatMessage({ user: 'Voter', message: '1' });
            service.finishPoll();
            losses.set(match.entrant2.name, losses.get(match.entrant2.name) + 1);
        }
        for (const [entrant, count] of losses) {
            assert.equal(count, entrant === tournament.champion ? 0 : 2);
        }
    } finally {
        service.destroy();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});

test('Bracket repair refuses inconsistent data and leaves the original intact if saving fails', () => {
    const tmpDir = fs.mkdtempSync(path.join(__dirname, '..', '.test-bracket-repair-failure-'));
    const service = createPollService({
        dataDir: tmpDir, broadcastToOverlays: () => {}, onTakeover: () => {},
        onAlert: () => {}, log: () => {}, error: () => {}
    });
    const originalRename = fs.renameSync;
    try {
        const tournament = service.createTournament({
            format: 'double', isPoll: true, entrants: ['A', 'B', 'C', 'D'], announceChat: false
        });
        tournament.matches = tournament.matches.filter(m => m.bracket === 'winners');
        for (const match of tournament.matches) {
            delete match.loserNextMatchId;
            delete match.loserNextSlot;
            if (match.id === 'm_2_1') match.nextMatchId = null;
        }
        service.startTournamentMatch('m_1_1', { isPoll: true });
        service.handleChatMessage({ user: 'Voter', message: '1' });
        service.finishPoll();
        const next = tournament.matches.find(m => m.id === 'm_2_1');
        const originalName = next.entrant1.name;
        next.entrant1.name = 'Inconsistent entrant';
        assert.throws(() => service.previewPollBracketRepair(), /Winners results are inconsistent/);
        next.entrant1.name = originalName;
        const preview = service.previewPollBracketRepair();
        const before = fs.readFileSync(path.join(tmpDir, 'polls.json'), 'utf8');
        fs.renameSync = () => { throw new Error('Simulated disk failure'); };
        assert.throws(() => service.repairPollBracket(preview), /Simulated disk failure/);
        fs.renameSync = originalRename;
        assert.equal(fs.readFileSync(path.join(tmpDir, 'polls.json'), 'utf8'), before);
        assert.equal(service.getPollTournament(), tournament);
        assert.equal(tournament.matches.length, 3);
        assert.equal(fs.readdirSync(tmpDir).filter(name => name.endsWith('.tmp')).length, 0);
        assert.equal(fs.readdirSync(tmpDir).filter(name => name.startsWith('polls-before-bracket-repair-')).length, 1);
    } finally {
        fs.renameSync = originalRename;
        service.destroy();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});

test('Tournament Service: Double Elimination and mid-tournament match duration changes', async () => {
    const tmpDir = fs.mkdtempSync(path.join(__dirname, '..', '.test-double-elim-'));
    let overlayMessages = [];

    const service = createPollService({
        dataDir: tmpDir,
        broadcastToOverlays: (type, data) => overlayMessages.push({ type, data }),
        onTakeover: () => {},
        onAlert: () => {},
        log: () => {},
        error: () => {}
    });

    try {
        // 1. Create a 4-entrant Double Elimination Tournament
        const dt = service.createTournament({
            title: 'Double Trouble Championship',
            format: 'double',
            matchDuration: 60,
            entrants: ['Player 1', 'Player 2', 'Player 3', 'Player 4'],
            isPoll: true
        });

        assert.equal(dt.format, 'double');
        assert.equal(dt.matches.length, 6, '4-entrant double elim has 6 matches (2 W-R1, 1 W-Finals, 1 L-R1, 1 L-Finals, 1 Grand Finals)');
        
        const wr1_1 = dt.matches.find(m => m.id === 'm_1_1');
        const wr1_2 = dt.matches.find(m => m.id === 'm_1_2');
        const lr1_1 = dt.matches.find(m => m.id === 'lb_1_1');
        const lr2_1 = dt.matches.find(m => m.id === 'lb_2_1');
        const gf = dt.matches.find(m => m.id === 'gf_1');

        assert.ok(wr1_1 && wr1_2 && lr1_1 && lr2_1 && gf);
        assert.equal(wr1_1.loserNextMatchId, 'lb_1_1');
        assert.equal(wr1_1.loserNextSlot, 1);
        assert.equal(wr1_2.loserNextMatchId, 'lb_1_1');
        assert.equal(wr1_2.loserNextSlot, 2);

        // Advance WR1_1: Player 1 wins over Player 4
        service.advanceTournamentMatch('m_1_1', 'Player 1', { isPoll: true });
        assert.equal(lr1_1.entrant1.name, 'Player 4', 'Loser of m_1_1 must drop into lb_1_1 slot 1');

        // Advance WR1_2: Player 2 wins over Player 3
        service.advanceTournamentMatch('m_1_2', 'Player 2', { isPoll: true });
        assert.equal(lr1_1.entrant2.name, 'Player 3', 'Loser of m_1_2 must drop into lb_1_1 slot 2');

        // Advance Losers R1 (Player 4 vs Player 3): Player 3 wins
        service.advanceTournamentMatch('lb_1_1', 'Player 3', { isPoll: true });
        assert.equal(lr2_1.entrant1.name, 'Player 3', 'Winner of lb_1_1 must advance to lb_2_1 slot 1');

        // Advance Winners Finals (m_2_1): Player 1 beats Player 2
        service.advanceTournamentMatch('m_2_1', 'Player 1', { isPoll: true });
        assert.equal(gf.entrant1.name, 'Player 1', 'Winner of Winners Finals must advance to Grand Finals slot 1');
        assert.equal(lr2_1.entrant2.name, 'Player 2', 'Loser of Winners Finals must drop into Losers Finals slot 2');

        // Advance Losers Finals: Player 3 beats Player 2
        service.advanceTournamentMatch('lb_2_1', 'Player 3', { isPoll: true });
        assert.equal(gf.entrant2.name, 'Player 3', 'Winner of Losers Finals must advance to Grand Finals slot 2');

        // Advance Grand Finals: Player 1 wins Grand Finals!
        service.advanceTournamentMatch('gf_1', 'Player 1', { isPoll: true });
        assert.equal(dt.status, 'COMPLETED');
        assert.equal(dt.champion, 'Player 1');

        // Test 8-entrant double elimination
        const dt8 = service.createTournament({
            title: '8-Player Double Elim',
            format: 'double',
            matchDuration: 60,
            entrants: ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8'],
            isPoll: true
        });
        assert.equal(dt8.format, 'double');
        assert.equal(dt8.bracketSize, 8);
        // 7 winners matches + 6 losers matches + 1 grand finals = 14 matches
        assert.equal(dt8.matches.length, 14);

        // Winners R1 matches
        const m1_1 = dt8.matches.find(m => m.id === 'm_1_1');
        const m1_4 = dt8.matches.find(m => m.id === 'm_1_4');
        const m2_1 = dt8.matches.find(m => m.id === 'm_2_1');
        const m3_1 = dt8.matches.find(m => m.id === 'm_3_1');
        const lb1_1 = dt8.matches.find(m => m.id === 'lb_1_1');
        const lb4_1 = dt8.matches.find(m => m.id === 'lb_4_1');

        assert.equal(m1_1.loserNextMatchId, 'lb_1_1');
        assert.equal(m1_4.loserNextMatchId, 'lb_1_2');
        assert.equal(m2_1.loserNextMatchId, 'lb_2_2');
        assert.equal(m3_1.loserNextMatchId, 'lb_4_1');

        // Advance m_1_1: S1 beats S8
        service.advanceTournamentMatch('m_1_1', 'S1', { isPoll: true });
        assert.equal(lb1_1.entrant1.name, 'S8', 'Loser of m_1_1 must drop into lb_1_1 slot 1');

        // Resolve the preceding rounds before advancing Winners Finals.
        for (const id of ['m_1_2', 'm_1_3', 'm_1_4', 'm_2_1', 'm_2_2']) {
            const match = dt8.matches.find(m => m.id === id);
            service.advanceTournamentMatch(id, match.entrant1.name, { isPoll: true });
        }
        service.advanceTournamentMatch('m_3_1', 'S1', { isPoll: true });
        const gf8 = dt8.matches.find(m => m.id === 'gf_1');
        assert.equal(gf8.entrant1.name, 'S1');
        assert.equal(lb4_1.entrant2.name, m3_1.entrant2?.name || 'TBD');

        // 2. Mid-Tournament Match Duration and Extend Timer Controls
        const t2 = service.createTournament({
            title: 'Timed Showdown',
            format: 'single',
            matchDuration: 60,
            entrants: ['Alpha', 'Beta'],
            isPoll: true
        });
        assert.equal(t2.matchDuration, 60);

        // Update match duration mid-tournament before starting match
        service.updateTournamentSettings({ matchDuration: 90 }, { isPoll: true });
        assert.equal(t2.matchDuration, 90);

        // Start match poll with the new duration
        service.startTournamentMatch('m_1_1', { isPoll: true });
        let activePoll = service.getActivePoll();
        assert.ok(activePoll);
        assert.equal(activePoll.duration, 90);

        // Update match duration while poll is actively voting -> updates active poll duration!
        service.updateTournamentSettings({ matchDuration: 120 }, { isPoll: true });
        assert.equal(t2.matchDuration, 120);
        activePoll = service.getActivePoll();
        assert.equal(activePoll.duration, 120);

        // Extend live match timer by +30 seconds
        service.updateTournamentSettings({ extendDuration: 30 }, { isPoll: true });
        activePoll = service.getActivePoll();
        assert.equal(activePoll.duration, 150);

        // Extend live match timer by +60 seconds
        service.updateTournamentSettings({ extendDuration: 60 }, { isPoll: true });
        activePoll = service.getActivePoll();
        assert.equal(activePoll.duration, 210);

        service.cancelPoll();
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});
