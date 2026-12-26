'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { EventEmitter } = require('node:events');

const { mapOntimeSchedule, discoverOntimeFields, splitMultiValues, DAY_MS } = require('../server/services/ontime-schedule');
const { createScheduleFeedService, formatRelativeTime } = require('../server/services/schedule-feed');
const { createTwitchChannelService, buildSearchCandidates, scoreCategoryMatch } = require('../server/services/twitch-channel');
const { createOntimeService } = require('../server/services/ontime');
const { createOntimeAndScheduleRoutes } = require('../server/routes/ontime');
const { createSystemRoutes } = require('../server/routes/system');
const createVariablesStore = require('../server/services/variables');
const { createMatchupService } = require('../server/services/matchup');
const createVariableDisplays = require('../server/services/variable-displays');
const createVariableDisplayRoutes = require('../server/routes/variable-displays');

function makeTmpDir() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'sp-ontime-'));
}

function sampleRundown() {
    const H = 3600000;
    const M = 60000;
    return {
        order: ['cue_1', 'brk_1', 'del_1', 'cue_skip', 'cue_2', 'cue_3'],
        entries: {
            cue_1: {
                id: 'cue_1',
                type: 'event',
                cue: '1',
                title: 'Super Mario World',
                timeStart: 22 * H,
                duration: 90 * M,
                dayOffset: 0,
                custom: {
                    System_Original: 'SNES',
                    System_Tech: 'Analogue Pocket',
                    Release_Year: '1990',
                    Game_Type: '96 Exit Race',
                    Tags: '#speedrun #any% #race',
                    Player_1: 'Alex',
                    Player_2: 'Sam',
                    Host_1: 'Riley'
                }
            },
            brk_1: {
                id: 'brk_1',
                type: 'event',
                cue: 'B1',
                title: 'Setup Break',
                timeStart: 23 * H + 30 * M,
                duration: 20 * M,
                linkStart: true,
                custom: { System_Original: 'Break' }
            },
            del_1: {
                id: 'del_1',
                type: 'delay',
                duration: 15 * M
            },
            cue_skip: {
                id: 'cue_skip',
                type: 'event',
                cue: 'S',
                title: 'Skipped Bonus',
                skip: true,
                timeStart: 23 * H + 50 * M,
                duration: 30 * M
            },
            cue_2: {
                id: 'cue_2',
                type: 'event',
                cue: '2',
                title: 'A Link to the Past',
                timeStart: 0,
                duration: 120 * M,
                linkStart: true,
                custom: {
                    System_Original: 'SNES',
                    System_Tech: 'Original Hardware',
                    Release_Year: '1991',
                    Player_1: 'Jordan',
                    Player_2: 'UnknownRunner',
                    Host_1: 'Alex'
                }
            },
            cue_3: {
                id: 'cue_3',
                type: 'event',
                cue: '3',
                title: 'Super Metroid',
                timeStart: 2 * H,
                duration: 60 * M,
                dayOffset: 1,
                custom: {
                    System_Original: 'SNES',
                    Release_Year: '1994',
                    Player_1: 'Sam'
                }
            }
        }
    };
}

test('game metadata is independent of Twitch category and cue overrides take precedence', () => {
    const dir = makeTmpDir();
    const feed = createScheduleFeedService();
    let ontime;
    const twitch = createTwitchChannelService({ dataDir: dir, onMappingsChanged: mapping => ontime?.onGameMetadataChanged(mapping) });
    ontime = createOntimeService({ dataDir: dir, isEnabled: () => true, scheduleFeed: feed, twitchChannelService: twitch });
    try {
        ontime.ingestSnapshot({ rundown: sampleRundown(), runtime: { eventNow: { id: 'cue_1' } }, forceSync: true });
        twitch.upsertMapping({ match: 'Super Mario World', categoryName: 'Retro', categoryId: '123', metadata: { system: 'Custom system', year: '1995', coverArt: '/assets/cover.png' } });
        assert.equal(twitch.resolveForTitle('Super Mario World').categoryName, 'Retro');
        assert.equal(feed.getSnapshot().current.system, 'Custom system');
        assert.equal(feed.getSnapshot().current.year, '1995');
        assert.equal(ontime.getRundown().events[0].coverArt, '/assets/cover.png');
        ontime.setCueOverride('cue_1', { metadata: { system: 'Cue system', year: '1996' } });
        assert.equal(feed.getSnapshot().current.system, 'Cue system');
        assert.equal(feed.getSnapshot().current.year, '1996');
        twitch.upsertMapping({ match: 'Super Mario World', categoryName: 'Just Chatting', categoryId: '456' });
        assert.equal(twitch.resolveForTitle('Super Mario World').mapping.metadata.system, 'Custom system');
        ontime.setCueOverride('cue_1', { metadata: {} });
        assert.equal(feed.getSnapshot().current.system, 'Custom system');
        assert.equal(createTwitchChannelService({ dataDir: dir }).resolveForTitle('Super Mario World').mapping.metadata.year, '1995');
        twitch.upsertMapping({ match: 'Mario', matchType: 'contains', categoryName: 'Retro' });
        twitch.upsertMapping({ match: 'Mario', matchType: 'contains', metadata: { system: 'Broader system' } });
        twitch.upsertMapping({ match: 'Mario Sample', metadata: { year: '2000' } });
        const independent = twitch.resolveForTitle('Mario Sample');
        assert.equal(independent.categoryName, 'Retro');
        assert.equal(independent.mapping.metadata.year, '2000');
        assert.equal(independent.mapping.metadata.system, 'Broader system');
        twitch.upsertMapping({ match: 'Mario Sample', metadata: {} });
        assert.equal(twitch.resolveForTitle('Mario Sample').mapping.metadata.system, 'Broader system');
    } finally {
        ontime.destroy();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('disabling Ontime aborts in-flight work and preserves an external schedule', async () => {
    let enabled = true;
    let socket;
    let finishFetch;
    let fetchSignal;
    const broadcasts = [];
    const feed = createScheduleFeedService();
    const ontime = createOntimeService({
        isEnabled: () => enabled,
        scheduleFeed: feed,
        broadcastToOverlays: (type, data) => broadcasts.push({ type, data }),
        createWebSocket: () => {
            socket = new EventEmitter();
            socket.send = () => {};
            socket.close = () => {};
            return socket;
        },
        fetchFn: (_url, options) => {
            fetchSignal = options.signal;
            return new Promise(resolve => { finishFetch = resolve; });
        }
    });
    try {
        ontime.start();
        socket.emit('open');
        ontime.ingestSnapshot({ rundown: sampleRundown(), runtime: { eventNow: { id: 'cue_1' } } });
        feed.setSnapshot('external', { current: { id: 'external-1', title: 'External event' } });
        enabled = false;
        ontime.syncEnabledState();
        assert.equal(fetchSignal.aborted, true);
        assert.equal(ontime.getRundown().available, false);
        assert.equal(feed.getSnapshot().provider, 'external');
        assert.ok(broadcasts.some(message => message.type === 'schedule-rundown-update' && message.data.enabled === false));
        finishFetch({ ok: true, json: async () => sampleRundown() });
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(feed.getSnapshot().provider, 'external');
        assert.equal(ontime.getRundown().events.length, 0);
    } finally {
        ontime.destroy();
    }
});

test('expanded Ontime lineup preserves occupied slots and clears only managed assignments', () => {
    const dir = makeTmpDir();
    const store = createVariablesStore({ dataDir: dir });
    store.setModuleEnabled(true);
    store.upsertSet('people', { name: 'People', fields: [], roster: [] });
    const ontime = createOntimeService({
        dataDir: dir, isEnabled: () => true, variablesStore: store,
        scheduleFeed: createScheduleFeedService()
    });
    try {
        ontime.createStarterLineupSet({ peopleSetId: 'people', setId: 'lineup' });
        const rule = ontime.getState().mappings.find(item => item.targetSetId === 'lineup');
        ontime.setMappings([{ ...rule, syncCount: 3, windowSync: true }]);
        const getSet = () => store.listSets().find(set => set.id === 'lineup');
        assert.equal(getSet().slotsCount, 3);
        const runtime = { eventNow: { id: 'cue_1' } };
        ontime.ingestSnapshot({ rundown: sampleRundown(), runtime, forceSync: true });
        const managedId = ontime.getState().mappings[0].managedEntryIds[0];
        assert.equal(getSet().slots[2], managedId);
        assert.equal(ontime.getRundown().events.length, 4);
        store.mutateEntry('lineup', 'add', { entry: { id: 'manual', label: 'Manual', values: {} } });
        store.assignSetSlot('lineup', 3, 'manual');
        ontime.ingestSnapshot({ rundown: sampleRundown(), runtime, forceSync: true });
        assert.equal(getSet().slots[2], 'manual');
        assert.match(ontime.getStatus().warnings.join(' '), /occupied/i);
        store.assignSetSlot('lineup', 3, managedId);
        ontime.ingestSnapshot({ rundown: sampleRundown(), runtime: { eventNow: { id: 'cue_3' } }, forceSync: true });
        assert.equal(getSet().slots[2] || '', '');
        assert.ok(getSet().roster.some(entry => entry.id === managedId));
    } finally {
        ontime.destroy();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('mapOntimeSchedule handles break promotion, delay blocks, linkStart midnight rollover, and frozen vs live countdown', () => {
    const H = 3600000;
    const M = 60000;
    const nowMs = new Date(2026, 5, 10, 22, 30, 0).getTime();
    const rundown = sampleRundown();

    // 1. Playing cue_1 with live expectedFinish -> countdownActive = true
    const playing = mapOntimeSchedule(rundown, {
        timer: { playback: 'play', expectedFinish: 23 * H + 30 * M, current: 60 * M },
        eventNow: { id: 'cue_1' }
    }, { nowMs });
    assert.equal(playing.countdownActive, true);
    assert.equal(playing.current.id, 'cue_1');
    assert.equal(playing.current.isUpNext, false);
    assert.deepEqual(playing.upcoming.map(u => u.id), ['cue_2', 'cue_3'], 'Break and skipped cues must be excluded from upcoming');
    // cue_2 links after cue_1 (23:30) + brk_1 (20m) = 23:50 same day; cue_3 has dayOffset=1 + 15m delay = next day 02:15
    assert.ok(playing.upcoming[1].expectedStartMs - playing.upcoming[0].expectedStartMs > 2 * H);

    // 2. Active cue is a Break (brk_1) -> promotes cue_2 to displayCurrent with isUpNext = true
    const onBreak = mapOntimeSchedule(rundown, {
        timer: { playback: 'pause', expectedFinish: null, current: 20 * M },
        eventNow: { id: 'brk_1' }
    }, { nowMs });
    assert.equal(onBreak.countdownActive, false, 'Paused clock freezes countdown');
    assert.equal(onBreak.rawCurrent.id, 'brk_1');
    assert.equal(onBreak.current.id, 'cue_2');
    assert.equal(onBreak.current.isUpNext, true);
    assert.deepEqual(onBreak.upcoming.map(u => u.id), ['cue_3']);

    // 3. Relative time formatter rules (including customizable soonLabel, soonThresholdMin & relativePrefix)
    assert.equal(formatRelativeTime(0), 'SOON');
    assert.equal(formatRelativeTime(-5000), 'SOON');
    assert.equal(formatRelativeTime(0, { soonLabel: 'ANY MOMENT' }), 'ANY MOMENT');
    assert.equal(formatRelativeTime(2 * M, { soonLabel: 'STARTING SOON', soonThresholdMin: 3 }), 'STARTING SOON');
    assert.equal(formatRelativeTime(45 * M), '45 min');
    assert.equal(formatRelativeTime(45 * M, { prefix: true }), 'in 45 min');
    assert.equal(formatRelativeTime(45 * M, { prefix: true, relativePrefix: 'Starts in ' }), 'Starts in 45 min');
    assert.equal(formatRelativeTime(135 * M), '2 h 15 m');
    assert.equal(formatRelativeTime(DAY_MS + 3 * H + 10 * M), '1 d 3 h 10 m');

    // 4. Multi-rule cue filtering, custom fieldMap & field discovery
    const multiFiltered = mapOntimeSchedule(rundown, {
        timer: { playback: 'play', expectedFinish: 23 * H + 30 * M, current: 60 * M },
        eventNow: { id: 'cue_1' }
    }, {
        nowMs,
        filters: [
            { field: 'System_Original', contains: 'Break' },
            { field: 'title', contains: 'Link to the Past' }
        ]
    });
    assert.deepEqual(multiFiltered.upcoming.map(u => u.id), ['cue_3'], 'Both filter rules must hide matching cues');

    const customFieldRundown = {
        order: ['c1'],
        entries: {
            c1: {
                id: 'c1',
                type: 'event',
                title: 'Fallback Title',
                timeStart: 12 * H,
                duration: 45 * M,
                custom: {
                    Run_Title: 'Metroid Prime',
                    Console_Orig: 'GameCube',
                    Hardware_Box: 'Wii HDMI',
                    Runner_1: 'SamusFan',
                    Runner_2: 'Chozo',
                    Incentive: 'Save the Animals'
                }
            }
        }
    };
    const customMapped = mapOntimeSchedule(customFieldRundown, {
        timer: { playback: 'play', expectedFinish: 12 * H + 45 * M, current: 45 * M },
        eventNow: { id: 'c1' }
    }, {
        nowMs,
        fieldMap: {
            title: 'Run_Title',
            system: 'Console_Orig',
            systemTech: 'Hardware_Box',
            players: 'Runner_1, Runner_2',
            extraFields: ['Incentive']
        }
    });
    assert.equal(customMapped.current.title, 'Metroid Prime');
    assert.equal(customMapped.current.system, 'GameCube');
    assert.equal(customMapped.current.systemTech, 'Wii HDMI');
    assert.deepEqual(customMapped.current.players, ['SamusFan', 'Chozo']);
    assert.equal(customMapped.current.extra.Incentive, 'Save the Animals');

    // Multi-value tag splitting supports #hashtags and comma/semicolon lists
    assert.deepEqual(splitMultiValues('#speedrun #any% #100%'), ['#speedrun', '#any%', '#100%']);
    assert.deepEqual(splitMultiValues('Speedrun, Co-op; Race'), ['Speedrun', 'Co-op', 'Race']);
    assert.deepEqual(playing.current.tags, ['#speedrun', '#any%', '#race']);

    const discovered = discoverOntimeFields(rundown);
    assert.ok(discovered.custom.includes('System_Original'));
    assert.ok(discovered.custom.includes('Player_1'));
    assert.ok(discovered.all.includes('title'));
});

test('Twitch Category Sync resolves exact/contains/regex mappings, templates titles, skips breaks, and dedupes updates', async () => {
    const dir = makeTmpDir();
    const helixCalls = [];
    const markerCalls = [];
    const mockTwitch = {
        getGameCategoryByName: async name => {
            if (/^super mario world$/i.test(name)) return { id: '1229', name: 'Super Mario World' };
            if (/^super metroid$/i.test(name)) return { id: '7605', name: 'Super Metroid' };
            if (/^retro$/i.test(name)) return { id: '27284', name: 'Retro' };
            return null;
        },
        searchCategories: async q => {
            if (/link to the past/i.test(q)) return [{ id: '9435', name: 'The Legend of Zelda: A Link to the Past' }];
            if (/super metroid/i.test(q)) return [{ id: '7605', name: 'Super Metroid' }];
            return [];
        },
        updateChannelInfo: async payload => {
            helixCalls.push(payload);
            return { ok: true, gameId: payload.gameId || '1229', categoryName: payload.categoryName || 'Super Mario World', title: payload.title || '' };
        },
        createStreamMarker: async desc => {
            markerCalls.push(desc);
            return { ok: true, marker: { id: 'm1', description: desc } };
        }
    };

    try {
        const svc = createTwitchChannelService({
            dataDir: dir,
            twitchService: mockTwitch,
            gameInfoService: {
                refreshGameInfo: async () => null,
                publicGameInfo: name => (/super metroid/i.test(name)
                    ? { name, twitchId: '7605', cover: 'https://images.igdb.com/cover.jpg', releaseYear: 1994, platforms: ['SNES'], developers: ['Nintendo R&D1'], igdbUrl: 'https://igdb.com/games/super-metroid' }
                    : { name })
            },
            resolvePlaceholders: text => text.replace(/\{\{\s*var\.event\s*\}\}/gi, 'MMM 2026')
        });
        svc.updateConfig({
            autoUpdateCategory: true,
            autoUpdateTitle: true,
            titleTemplate: '{{title}} ({{system}}) — {{var.event}}',
            createMarkers: true,
            skipBreaks: true,
            fallbackCategory: 'Retro'
        });
        svc.upsertMapping({ match: 'SMW 96 Exit', matchType: 'exact', categoryName: 'Super Mario World', categoryId: '1229' });
        svc.upsertMapping({ match: 'Mario', matchType: 'contains', categoryName: 'Super Mario Bros.' });

        // Exact wins over contains & global StreamPulse placeholder resolves in title template
        const r1 = svc.resolveForTitle('SMW 96 Exit', { system: 'SNES' });
        assert.equal(r1.matched, true);
        assert.equal(r1.categoryId, '1229');
        assert.equal(r1.title, 'SMW 96 Exit (SNES) — MMM 2026');

        // Smart candidate stripping & best-guess scoring
        assert.ok(buildSearchCandidates('Super Mario World (96 Exit) — Race').includes('Super Mario World'));
        assert.ok(scoreCategoryMatch('Super Mario World (96 Exit)', 'Super Mario World') >= 95);
        assert.ok(scoreCategoryMatch('A Link to the Past', 'The Legend of Zelda: A Link to the Past') >= 60);

        // Break skipped
        const brkRes = await svc.applyForItem({ id: 'b1', title: 'Setup Break', isBreak: true });
        assert.equal(brkRes.skipped, true);
        assert.equal(helixCalls.length, 0);

        // Live apply hits Helix + marker once; second identical call is deduped
        const liveItem = { id: 'c1', title: 'SMW 96 Exit', system: 'SNES', players: ['Alex', 'Sam'] };
        const a1 = await svc.applyForItem(liveItem);
        assert.equal(a1.ok, true);
        assert.equal(helixCalls.length, 1);
        assert.equal(markerCalls.length, 1);
        const a2 = await svc.applyForItem(liveItem);
        assert.equal(a2.unchanged, true);
        assert.equal(helixCalls.length, 1);

        // Unknown title uses fallback category ("Retro")
        const a3 = await svc.applyForItem({ id: 'c2', title: 'Obscure Homebrew 1988', system: 'NES' });
        assert.equal(a3.ok, true);
        assert.equal(helixCalls.at(-1).gameId, '27284');

        // Pre-show validation: exact mapped + cleaned suffix verified + best guess + unverified
        const report = await svc.validateItems([
            { id: 'c1', title: 'SMW 96 Exit' },
            { id: 'c3', title: 'Super Metroid (Any% Race)' },
            { id: 'c4', title: 'A Link to the Past' },
            { id: 'c2', title: 'Obscure Homebrew 1988' }
        ], { lookupTwitch: true });
        assert.equal(report.total, 4);
        assert.equal(report.mappedCount, 1);
        assert.equal(report.verifiedCount, 1, 'Suffix-stripped Super Metroid (Any% Race) should verify automatically');
        assert.equal(report.guessCount, 1, 'A Link to the Past should surface as a Best Guess');
        assert.equal(report.items.find(i => i.id === 'c4').bestGuess.name, 'The Legend of Zelda: A Link to the Past');
        const metroidRow = report.items.find(i => i.id === 'c3');
        assert.equal(metroidRow.gameInfo.releaseYear, 1994, 'Should reuse existing gameInfoService IGDB metadata');
        assert.deepEqual(metroidRow.gameInfo.platforms, ['SNES']);
        assert.match(metroidRow.matchReason, /Auto-matched/i);

        // Cached twitchId / previous lookup must stay Verified even when lookupTwitch is false!
        const cachedReport = await svc.validateItems([
            { id: 'c3', title: 'Super Metroid' },
            { id: 'c4', title: 'A Link to the Past' }
        ], { lookupTwitch: false });
        assert.equal(cachedReport.items.find(i => i.id === 'c3').twitchVerified, true, 'Cached gameInfo twitchId must mark Verified on Twitch without re-checking');
        assert.equal(cachedReport.items.find(i => i.id === 'c4').bestGuess.name, 'The Legend of Zelda: A Link to the Past', 'Previous best-guess lookup must persist across non-lookup refreshes');
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('Ontime service drives Marathon Lineup set -> Versus Live Follow, respects cueOverrides, overlayDelay, and opt-in gate', async () => {
    const dir = makeTmpDir();
    let ontimeEnabled = false;
    let matchup = null;
    const store = createVariablesStore({
        dataDir: dir,
        onChange: () => matchup?.syncFromVariableSets({ reason: 'variables-change' })
    });
    store.setModuleEnabled(true);
    store.upsertSet('people', {
        name: 'People',
        slotsCount: 0,
        fields: [
            { key: 'pronouns', label: 'Pronouns', type: 'text' },
            { key: 'accent', label: 'Accent', type: 'color' }
        ],
        roster: [
            { id: 'alex', label: 'Alex', values: { pronouns: 'he/him', accent: '#ef4444' } },
            { id: 'sam', label: 'Sam', values: { pronouns: 'they/them', accent: '#3b82f6' } },
            { id: 'jordan', label: 'Jordan', values: { pronouns: 'she/her', accent: '#10b981' } },
            { id: 'riley', label: 'Riley', values: { pronouns: 'he/they', accent: '#f59e0b' } }
        ]
    });
    matchup = createMatchupService({
        dataDir: dir,
        getVariableSets: () => store.listSets(),
        isVariableSetsEnabled: () => true
    });
    const scheduleFeed = createScheduleFeedService();
    const ontime = createOntimeService({
        dataDir: dir,
        isEnabled: () => ontimeEnabled,
        variablesStore: store,
        scheduleFeed
    });

    try {
        // Disabled gate
        assert.equal(ontime.getStatus().enabled, false);
        assert.throws(() => ontime.resyncActiveCue(), /disabled/i);

        // Enable and scaffold Marathon Lineup set in 1 click
        ontimeEnabled = true;
        const { set: lineupSet } = ontime.createStarterLineupSet({ peopleSetId: 'people', setId: 'lineup' });
        assert.equal(lineupSet.id, 'lineup');
        assert.equal(lineupSet.slotsCount, 2);

        // Link Versus to Lineup -> People
        matchup.setVariableSource({
            enabled: true,
            setId: 'lineup',
            mode: 'linked',
            selector: 'slot:1',
            roleFields: ['player_1', 'player_2', 'player_3', 'player_4'],
            nameField: '$label',
            tagField: 'pronouns',
            colorField: 'accent',
            titleField: 'game'
        });

        // Ingest Ontime cue_1 -> Lineup Now updates -> Versus auto-updates!
        ontime.ingestSnapshot({
            rundown: sampleRundown(),
            runtime: { timer: { playback: 'play', expectedFinish: 23.5 * 3600000, current: 3600000 }, eventNow: { id: 'cue_1' } },
            nowMs: new Date(2026, 5, 10, 22, 30, 0).getTime()
        });
        const m1 = matchup.getMatchup();
        assert.equal(m1.title, 'Super Mario World');
        assert.deepEqual(m1.competitors.map(c => c.name), ['Alex', 'Sam']);
        assert.deepEqual(m1.competitors.map(c => c.tag), ['he/him', 'they/them']);

        // StreamPulse-owned cue override swaps Player 2 to Jordan immediately without touching Ontime!
        ontime.setCueOverride('cue_1', { roles: { player_2: 'jordan' } });
        assert.deepEqual(matchup.getMatchup().competitors.map(c => c.name), ['Alex', 'Jordan']);

        // Pre-show validation flags UnknownRunner on cue_2
        const report = await ontime.validateRundown();
        assert.equal(report.unmatchedRoles, 1);
        assert.equal(report.issues[0].rawValue, 'UnknownRunner');

        // Global person alias maps UnknownRunner -> Riley across the entire schedule & Schedule Feed!
        ontime.setPersonAlias('UnknownRunner', 'riley');
        const feedAfterAlias = scheduleFeed.getSnapshot();
        assert.deepEqual(feedAfterAlias.next.players, ['Jordan', 'Riley'], 'Person alias must replace raw name on Schedule Feed');
        assert.equal(ontime.getState().peopleAudit.unmatchedCount, 0);

        // Renaming a Person in Variable Sets propagates to Schedule Feed via onVariablesChanged()
        store.mutateEntry('people', 'update', { entry: 'riley', patch: { label: 'Riley R.' } });
        ontime.onVariablesChanged();
        assert.deepEqual(scheduleFeed.getSnapshot().next.players, ['Jordan', 'Riley R.']);

        // Clearing override reverts back to Sam
        ontime.deleteCueOverride('cue_1');
        assert.deepEqual(matchup.getMatchup().competitors.map(c => c.name), ['Alex', 'Sam']);

        // Generic Catalog Linkers: Systems (logo + brand color + alias + 1-click createCatalogEntry) & Games (curated coverArt)
        const snesLogo = 'data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2224%22%20height%3D%2224%22%3E%3Crect%20width%3D%2224%22%20height%3D%2224%22%20fill%3D%22%237c3aed%22%2F%3E%3C%2Fsvg%3E';
        const customGameArt = 'data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2260%22%20height%3D%2280%22%3E%3Crect%20width%3D%2260%22%20height%3D%2280%22%20fill%3D%22%2322c55e%22%2F%3E%3C%2Fsvg%3E';
        store.upsertSet('systems', {
            name: 'Systems',
            slotsCount: 1,
            fields: [
                { key: 'name', label: 'Name', type: 'text' },
                { key: 'logo', label: 'Logo', type: 'image' },
                { key: 'brand_color', label: 'Brand Color', type: 'color' }
            ],
            roster: [
                { id: 'snes', label: 'Super Nintendo', values: { name: 'Super Nintendo', logo: snesLogo, brand_color: '#7c3aed' } }
            ]
        });
        store.upsertSet('games', {
            name: 'Games',
            slotsCount: 0,
            fields: [
                { key: 'title', label: 'Title', type: 'text' },
                { key: 'cover', label: 'Cover Art', type: 'image' }
            ],
            roster: [
                { id: 'smw', label: 'Super Mario World', values: { title: 'Super Mario World', cover: customGameArt } }
            ]
        });
        ontime.setCatalogLinks({
            link: { id: 'systems', name: 'Systems', kind: 'systems', setId: 'systems', ontimeFields: ['System_Original', 'System_Tech'] }
        });
        ontime.setCatalogLinks({
            link: { id: 'games', name: 'Games', kind: 'games', setId: 'games', ontimeFields: ['title'] }
        });
        // Direct match on SNES (slug/id) enriches Schedule Feed with logo, color, and clean display name; Games set supplies curated coverArt
        const enrichedFeed = scheduleFeed.getSnapshot();
        assert.equal(enrichedFeed.current.system, 'Super Nintendo', 'Systems linker must replace raw Ontime code with clean Variable Set label');
        assert.equal(enrichedFeed.current.systemMeta.icon, snesLogo);
        assert.equal(enrichedFeed.current.systemMeta.color, '#7c3aed');
        assert.equal(enrichedFeed.current.coverArt, customGameArt, 'Games Variable Set coverArt must populate Schedule Feed');

        // 1-click "+ Add Entry to Set" creates Analogue Pocket directly inside Systems set and flips unmatched -> matched!
        const beforeSysAudit = ontime.getState().catalogAudits.find(a => a.id === 'systems');
        assert.ok(beforeSysAudit.items.some(i => i.rawValue === 'Analogue Pocket' && i.status === 'unmatched'));
        const createdRes = ontime.createCatalogEntry({ setId: 'systems', linkId: 'systems', rawValue: 'Analogue Pocket', label: 'Analogue Pocket' });
        assert.equal(createdRes.entry.id, 'analogue_pocket');
        const afterSysAudit = createdRes.state.catalogAudits.find(a => a.id === 'systems');
        assert.ok(afterSysAudit.items.some(i => i.rawValue === 'Analogue Pocket' && i.status === 'matched'));
        assert.equal(scheduleFeed.getSnapshot().current.systemTechMeta.entryId, 'analogue_pocket');

        // Multi-value Tags catalog linker (#speedrun #any% #race) + In-Group sync + Direct Slot spread + ref_list sync!
        store.upsertSet('tags', {
            name: 'Tags',
            slotsCount: 3,
            fields: [
                { key: 'name', label: 'Name', type: 'text' },
                { key: 'color', label: 'Color', type: 'color' }
            ],
            roster: [
                { id: 'speedrun', label: '#speedrun', values: { name: '#speedrun', color: '#0ea5e9' } },
                { id: 'any_percent', label: 'Any%', values: { name: 'Any%', color: '#8b5cf6' } },
                { id: 'race', label: '#race', values: { name: '#race', color: '#f43f5e' } },
                { id: 'casual', label: '#casual', values: { name: '#casual', color: '#10b981' } }
            ]
        });
        ontime.setCatalogLinks({
            link: { id: 'tags', name: 'Tags', kind: 'tags', setId: 'tags', ontimeFields: ['Tags'], multiValue: true }
        });
        // Alias #any% -> any_percent so all 3 tags match across Schedule Feed and Variable Sets
        ontime.setCatalogAlias('tags', '#any%', 'any_percent');
        const feedWithTags = scheduleFeed.getSnapshot();
        assert.deepEqual(feedWithTags.current.tags, ['#speedrun', 'Any%', '#race']);
        assert.equal(feedWithTags.current.tagsMeta.length, 3);
        assert.equal(feedWithTags.current.tagsMeta[0].color, '#0ea5e9');

        // Sync active tags into Tags Variable Set via BOTH `group` (inGroup) AND `slots` (multi-value spread)
        ontime.setMappings([
            ...ontime.getState().mappings,
            {
                id: 'tags_group_sync',
                name: 'Active Tags Group',
                targetMode: 'group',
                targetSetId: 'tags',
                fields: [{ roleKey: 'tags', ontimeField: 'Tags', kind: 'ref_list', spread: true }]
            },
            {
                id: 'tags_slots_spread',
                name: 'Active Tags Slots',
                targetMode: 'slots',
                targetSetId: 'tags',
                fields: [{ roleKey: 'tags_spread', ontimeField: 'Tags', kind: 'ref_list', slot: 0, spread: true }]
            }
        ]);
        ontime.resyncActiveCue();
        const syncedTagsSet = store.listSets().find(s => s.id === 'tags');
        const inGroupIds = syncedTagsSet.roster.filter(e => e.inGroup).map(e => e.id);
        assert.deepEqual(inGroupIds, ['speedrun', 'any_percent', 'race'], 'targetMode=group must mark only matched tags In Group');
        assert.deepEqual(syncedTagsSet.slots, ['speedrun', 'any_percent', 'race'], 'slots spread must fill Slots 1..N with all matched tags');

        // Per-cue catalog overrides (Systems + Tags) propagate to Schedule Feed & synced Variable Sets without touching Ontime!
        ontime.setCueOverride('cue_1', { catalogs: { system_tech: 'snes', tags: ['casual'] } });
        assert.equal(scheduleFeed.getSnapshot().current.systemTech, 'Super Nintendo');
        assert.deepEqual(scheduleFeed.getSnapshot().current.tags, ['#casual']);
        const tagsAfterOverride = store.listSets().find(s => s.id === 'tags');
        assert.deepEqual(tagsAfterOverride.roster.filter(e => e.inGroup).map(e => e.id), ['casual'], 'Per-cue tag override must update synced In-Group set');
        assert.deepEqual(tagsAfterOverride.slots, ['casual', '', ''], 'Per-cue tag override must update spread slots and clear extras');
        ontime.deleteCueOverride('cue_1');

        // StreamPulse-owned Variable Set attachment (zero Ontime fields!) with 1-click syncInGroup directly on the linker!
        store.upsertSet('sponsors', {
            name: 'Sponsors',
            slotsCount: 0,
            fields: [{ key: 'name', label: 'Name', type: 'text' }, { key: 'color', label: 'Color', type: 'color' }],
            roster: [
                { id: 'acme', label: 'Acme Corp', values: { name: 'Acme Corp', color: '#f59e0b' } },
                { id: 'pixel', label: 'Pixel Cafe', values: { name: 'Pixel Cafe', color: '#ec4899' } }
            ]
        });
        ontime.setCatalogLinks({
            link: { id: 'sponsors', name: 'Sponsors', kind: 'custom', setId: 'sponsors', ontimeFields: [], multiValue: true, syncInGroup: true }
        });
        ontime.setCueOverride('cue_1', { catalogs: { sponsors: ['acme', 'pixel'] } });
        const feedWithSponsors = scheduleFeed.getSnapshot();
        assert.equal(feedWithSponsors.current.resolvedCatalogs.sponsors.length, 2, 'StreamPulse-owned attached set must enrich Schedule Feed with zero Ontime fields');
        const syncedSponsors = store.listSets().find(s => s.id === 'sponsors');
        assert.deepEqual(syncedSponsors.roster.filter(e => e.inGroup).map(e => e.id), ['acme', 'pixel'], 'syncInGroup on attached Variable Set must auto-sync active run entries');
        ontime.deleteCueOverride('cue_1');
    } finally {
        ontime.destroy();
        matchup.destroy();
        store.dispose();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('Decoupled Schedule Display (stacked & rotating) and Ontime Studio render cleanly in browser with zero errors', async () => {
    const puppeteer = (await import('puppeteer')).default;
    const dir = makeTmpDir();
    let ontimeEnabled = false;
    const store = createVariablesStore({ dataDir: dir });
    store.setModuleEnabled(true);
    store.upsertSet('people', {
        name: 'People',
        slotsCount: 0,
        fields: [{ key: 'pronouns', label: 'Pronouns', type: 'text' }],
        roster: [
            { id: 'alex', label: 'Alex', values: { pronouns: 'he/him' } },
            { id: 'sam', label: 'Sam', values: { pronouns: 'they/them' } },
            { id: 'jordan', label: 'Jordan', values: { pronouns: 'she/her' } }
        ]
    });
    const snesLogoUri = 'data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2224%22%20height%3D%2224%22%3E%3Crect%20width%3D%2224%22%20height%3D%2224%22%20fill%3D%22%237c3aed%22%2F%3E%3C%2Fsvg%3E';
    store.upsertSet('systems', {
        name: 'Systems',
        slotsCount: 1,
        fields: [
            { key: 'name', label: 'Name', type: 'text' },
            { key: 'logo', label: 'Logo', type: 'image' },
            { key: 'brand_color', label: 'Brand Color', type: 'color' }
        ],
        roster: [
            { id: 'snes', label: 'Super Nintendo', values: { name: 'Super Nintendo', logo: snesLogoUri, brand_color: '#7c3aed' } }
        ]
    });
    store.upsertSet('tags', {
        name: 'Tags',
        slotsCount: 0,
        fields: [
            { key: 'name', label: 'Name', type: 'text' },
            { key: 'color', label: 'Color', type: 'color' }
        ],
        roster: [
            { id: 'speedrun', label: '#speedrun', values: { name: '#speedrun', color: '#0ea5e9' } },
            { id: 'any_percent', label: '#any%', values: { name: '#any%', color: '#8b5cf6' } }
        ]
    });
    const displays = createVariableDisplays({ dataDir: dir });
    const handleDisplayRoutes = createVariableDisplayRoutes(displays);
    const scheduleFeed = createScheduleFeedService();
    const twitchChannel = createTwitchChannelService({
        dataDir: dir,
        twitchService: {
            searchCategories: async q => {
                if (/link to the past/i.test(q)) return [{ id: '9435', name: 'The Legend of Zelda: A Link to the Past' }];
                return [{ id: '1229', name: `Category: ${q}` }];
            },
            getGameCategoryByName: async name => (/^super mario world$/i.test(name) ? { id: '1229', name: 'Super Mario World' } : null),
            updateChannelInfo: async payload => ({ ok: true, ...payload })
        }
    });
    const ontime = createOntimeService({
        dataDir: dir,
        isEnabled: () => ontimeEnabled,
        variablesStore: store,
        scheduleFeed,
        twitchChannelService: twitchChannel
    });
    const handleOntimeRoutes = createOntimeAndScheduleRoutes({
        scheduleFeed,
        twitchChannelService: twitchChannel,
        twitchService: { searchCategories: async q => [{ id: '1229', name: `Category: ${q}` }] },
        ontimeService: ontime,
        isOntimeEnabled: () => ontimeEnabled
    });

    // Save two decoupled Display Library timelines (stacked-schedule with custom emphasis/labels/filter & rotating-strip)
    const stackedDisp = displays.save({
        id: 'disp_stacked_sched',
        name: 'Full Marathon Schedule',
        kind: 'timeline',
        timeline: {
            title: 'MARATHON SCHEDULE',
            layout: 'stacked-schedule',
            sourceMode: 'schedule',
            eventWindow: 'current-upcoming',
            showCurrent: true,
            maxItems: 1,
            currentEmphasis: 'accent-bar',
            upcomingStyle: 'dividers',
            currentBadgeMode: 'up-next',
            currentBadgePosition: 'inline',
            currentTimeMode: 'hidden',
            upcomingTimePosition: 'left',
            showArt: 'both',
            artPosition: 'left',
            artCurrentSize: 64,
            artUpcomingSize: 40,
            systemPlacement: 'with-title',
            playersPlacement: 'inline',
            hostsPlacement: 'stacked',
            nowLabel: 'ON STAGE',
            upNextLabel: '(UP NEXT)',
            upcomingHeader: 'NEXT UP',
            currentTitleSize: 24,
            upcomingTitleSize: 15,
            currentBorder: '#22d3ee',
            upcomingTitleColor: '#f8fafc'
        }
    });
    const stripDisp = displays.save({
        id: 'disp_strip_sched',
        name: 'Bottom Strip Schedule',
        kind: 'timeline',
        timeline: {
            title: 'UP NEXT',
            layout: 'rotating-strip',
            stripStyle: 'stacked-center',
            rotateTransition: 'choreographed-zoom',
            sourceMode: 'schedule',
            maxItems: 3,
            rotateSeconds: 5
        }
    });
    const castBadgeDisp = displays.save({
        id: 'disp_cast_badge',
        name: 'Active Run Cast Badge',
        kind: 'badge',
        catalogId: 'people',
        badge: {
            imageGroup: {
                enabled: true,
                memberSource: {
                    mode: 'linked',
                    setId: 'lineup',
                    selector: 'slot:1',
                    path: [],
                    fields: ['player_1', 'player_2', 'host_1', 'commentator_1'],
                    dedupe: true
                },
                showAvatar: false,
                showLabels: true,
                fields: [
                    { key: 'pronouns', role: 'subtitle', slot: 'main' },
                    { key: '$role', role: 'badge', slot: 'trailing' }
                ]
            }
        }
    });

    const publicRoot = path.resolve(__dirname, '../public');
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://fixture');
        const pathname = url.pathname;
        if (await handleOntimeRoutes(req, res, url, pathname)) return;
        if (await handleDisplayRoutes(req, res, url, pathname)) return;
        if (pathname.startsWith('/api/variables')) {
            await store.handleApi(req, res, pathname, async r => {
                const chunks = [];
                for await (const c of r) chunks.push(c);
                return Buffer.concat(chunks).toString();
            });
            return;
        }
        if (pathname.startsWith('/api/')) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            const body = pathname === '/api/timers' ? { timers: {} }
                : pathname === '/api/operator' ? { profiles: [{ id: 'default', name: 'Default', cards: [] }], activeProfileId: 'default', runbooks: [] }
                : pathname === '/api/operator/runbooks' ? { runbooks: [] }
                : pathname === '/api/display-themes' ? { themes: [], defaultThemeId: '' }
                : { status: 'ok', modules: { ontime: ontimeEnabled, variableSets: true } };
            res.end(JSON.stringify(body));
            return;
        }
        const mapped = pathname === '/ontime.html' ? '/tools/ontime.html'
            : pathname === '/operator.html' ? '/tools/operator.html'
            : pathname === '/variable-displays.html' ? '/library/variable-displays.html'
            : pathname === '/admin.css' ? '/css/admin.css'
            : pathname === '/overlay-shared.js' ? '/js/overlay-shared.js' : pathname;
        const file = path.resolve(publicRoot, `.${mapped}`);
        const contentType = pathname.endsWith('.js') ? 'text/javascript' : pathname.endsWith('.css') ? 'text/css' : 'text/html';
        res.writeHead(200, { 'Content-Type': contentType });
        res.end(file.startsWith(`${publicRoot}${path.sep}`) && fs.existsSync(file) && fs.statSync(file).isFile() ? fs.readFileSync(file) : '');
    });

    let browser;
    try {
        await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
        const origin = `http://127.0.0.1:${server.address().port}`;

        // 1. Push a schedule feed via generic HTTP API while Ontime is DISABLED (proves total decoupling!)
        const now = Date.now();
        const pushRes = await fetch(`${origin}/api/schedule/feed`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                provider: 'external',
                countdownActive: true,
                current: { id: 'ext_1', title: 'Chrono Trigger', system: 'SNES', systemTech: 'MiSTer', systemMeta: { entryId: 'snes', label: 'SNES', icon: snesLogoUri, iconType: 'image', color: '#7c3aed' }, year: '1995', players: ['Alex'], hosts: ['Riley'], coverArt: 'data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2260%22%20height%3D%2280%22%3E%3Crect%20width%3D%2260%22%20height%3D%2280%22%20fill%3D%22%2338bdf8%22%2F%3E%3C%2Fsvg%3E', durationMs: 90 * 60000 },
                upcoming: [
                    { id: 'ext_2', title: 'EarthBound', system: 'SNES', year: '1994', players: ['Sam'], expectedStartMs: now + 40 * 60000 },
                    { id: 'ext_3', title: 'Hidden Second Run', system: 'SNES', year: '1995', players: ['Alex'], expectedStartMs: now + 120 * 60000 }
                ]
            })
        });
        assert.equal(pushRes.status, 200);
        // Ontime write endpoint must still return 403 while disabled
        const blocked = await fetch(`${origin}/api/ontime/resync`, { method: 'POST' });
        assert.equal(blocked.status, 403);

        browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
        const page = await browser.newPage();
        const errors = [];
        page.on('pageerror', err => errors.push(err.message));
        await page.evaluateOnNewDocument(() => { window.WebSocket = class extends window.EventTarget {}; });
        await page.setRequestInterception(true);
        page.on('request', req => (req.url().startsWith(origin) || req.url().startsWith('data:') ? req.continue() : req.abort()));

        // Verify stacked-schedule Display Library overlay renders generic external feed (Ontime OFF!) + respects maxItems: 1, up-next badge on current, stacked hosts & hidden current time
        await page.goto(`${origin}/overlays/display.html?id=${stackedDisp.id}`);
        await page.waitForFunction(() => document.body.textContent.includes('Chrono Trigger') && document.body.textContent.includes('EarthBound'));
        const stackedText = await page.evaluate(() => document.body.textContent);
        assert.match(stackedText, /40 min/);
        assert.match(stackedText, /\(UP NEXT\)/, 'currentBadgeMode=up-next must show UP NEXT label on current item');
        assert.match(stackedText, /Host: Riley/, 'hostsPlacement=stacked must display stacked Host line');
        assert.match(stackedText, /NEXT UP/);
        assert.ok(await page.$('img.sp-tl-boxart'), 'showArt=both must render IGDB/Twitch cover art thumbnail');
        assert.ok(await page.$('img.sp-tl-sys-logo'), 'showSystemIcon=true must render matched System logo image');
        assert.ok(!stackedText.includes('90m'), 'currentTimeMode=hidden must hide duration on current item');
        assert.ok(!stackedText.includes('Hidden Second Run'), 'maxItems: 1 must cap upcoming events to 1');

        // Verify rotating-strip Display Library overlay renders generic external feed with NodeCG-style Time-Zoom choreo classes
        await page.goto(`${origin}/overlays/display.html?id=${stripDisp.id}`);
        await page.waitForFunction(() => document.body.textContent.includes('EarthBound'));
        assert.match(await page.evaluate(() => document.body.textContent), /in 40 min/);
        assert.ok(await page.$('.sp-tl-anim-time'), 'choreographed-zoom must attach .sp-tl-anim-time');
        assert.ok(await page.$('.sp-tl-anim-title'), 'choreographed-zoom must attach .sp-tl-anim-title');

        // Verify URL query overrides (?soonLabel=...&soonMin=...) override imminent text cleanly
        await page.goto(`${origin}/overlays/display.html?id=${stripDisp.id}&soonLabel=SHORTLY&soonMin=60`);
        await page.waitForFunction(() => document.body.textContent.includes('SHORTLY'));

        let disabledRundownRequests = 0;
        const countDisabledRundown = req => {
            if (new URL(req.url()).pathname === '/api/ontime/rundown') disabledRundownRequests += 1;
        };
        page.on('request', countDisabledRundown);
        await page.goto(`${origin}/variable-displays.html?id=${stackedDisp.id}`);
        await page.waitForSelector('.tl-blueprint');
        assert.ok(await page.$('[data-bc-set-k="sourceMode"][data-bc-set-v="schedule"]'), 'generic Live Schedule stays available');
        assert.equal(await page.$('[data-bc-set-k="sourceMode"][data-bc-set-v="ontime"]'), null);
        assert.equal(disabledRundownRequests, 0);
        page.off('request', countDisabledRundown);

        // 2. Enable Ontime, ingest rundown, test Ontime Studio end-to-end
        ontimeEnabled = true;
        ontime.ingestSnapshot({
            rundown: sampleRundown(),
            runtime: { timer: { playback: 'play', expectedFinish: 23.5 * 3600000, current: 3600000 }, eventNow: { id: 'cue_1' } },
            nowMs: new Date(2026, 5, 10, 22, 30, 0).getTime()
        });
        await page.goto(`${origin}/tools/ontime.html`);
        await page.waitForSelector('#main-nav a, #main-nav button');
        await page.waitForFunction(() => document.body.textContent.includes('Super Mario World'));
        assert.equal(await page.$eval('#ot-disabled-banner', el => getComputedStyle(el).display), 'none');

        // 1. Live Rundown: inline People role dropdown works immediately even BEFORE creating a Lineup set!
        await page.waitForSelector('select[data-ot-ov-cue="cue_1"][data-ot-ov-role="player_2"]');
        await page.select('select[data-ot-ov-cue="cue_1"][data-ot-ov-role="player_2"]', 'jordan');
        await page.waitForFunction(() => document.querySelector('select[data-ot-ov-cue="cue_1"][data-ot-ov-role="player_2"]')?.classList.contains('is-overridden'));

        // 2. Schedule Overlays tab: lists existing overlays, live preview iframe, and 1-click preset creation
        await page.click('[data-ot-tab="overlays"]');
        await page.waitForSelector('iframe.ot-preview-frame');
        await page.click('[data-ot-act="create-overlay-strip"]');
        await page.waitForFunction(() => document.body.textContent.includes('Up-Next Rotating Strip'));

        // 3. Catalogs & Sync tab (#catalogs): associate People alias, add Systems catalog linker + 1-click "+ Add to Set", create starter Lineup set & edit rule
        await page.click('[data-ot-tab="catalogs"]');
        await page.waitForFunction(() => window.location.hash.startsWith('#catalogs'));
        await page.waitForSelector('select[data-ot-cat-alias-raw="UnknownRunner"]');
        await page.select('select[data-ot-cat-alias-raw="UnknownRunner"]', 'jordan');
        await page.waitForFunction(() => document.body.textContent.includes('Linked Alias'));

        // Link Systems preset (auto-detects Systems Variable Set), verify URL hash updates to #catalogs/systems & 1-click "+ Add to Set" for Analogue Pocket
        await Promise.all([
            page.waitForResponse(r => r.url().includes('/api/ontime/catalog-links') && r.status() === 200),
            page.click('[data-ot-add-preset="systems"]')
        ]);
        await page.waitForFunction(() => window.location.hash === '#catalogs/systems');
        await page.waitForSelector('button[data-ot-add-entry-raw="Analogue Pocket"]');
        await Promise.all([
            page.waitForResponse(r => r.url().includes('/api/ontime/catalog-entries') && r.status() === 200),
            page.click('button[data-ot-add-entry-raw="Analogue Pocket"]')
        ]);
        await page.waitForFunction(() => !document.querySelector('button[data-ot-add-entry-raw="Analogue Pocket"]'));

        // Attach Tags preset (StreamPulse-owned direct per-game assignment with zero Ontime fields + syncInGroup!), toggle #speedrun on cue_1 directly in #catalogs/tags!
        await Promise.all([
            page.waitForResponse(r => r.url().includes('/api/ontime/catalog-links') && r.status() === 200),
            page.click('[data-ot-add-preset="tags"]')
        ]);
        await page.waitForFunction(() => window.location.hash === '#catalogs/tags');
        await page.waitForSelector('#ot-panel-catalogs button[data-ot-cat-tag-cue="cue_1"][data-ot-cat-tag-id="speedrun"]');
        await Promise.all([
            page.waitForResponse(r => r.url().includes('/api/ontime/overrides/cue_1') && r.status() === 200),
            page.click('#ot-panel-catalogs button[data-ot-cat-tag-cue="cue_1"][data-ot-cat-tag-id="speedrun"]')
        ]);
        await page.waitForFunction(() => document.querySelector('#ot-panel-catalogs button[data-ot-cat-tag-cue="cue_1"][data-ot-cat-tag-id="speedrun"]')?.classList.contains('is-on'));

        await page.waitForSelector('[data-ot-act="create-starter"]');
        await page.click('[data-ot-act="create-starter"]');
        await page.waitForFunction(() => document.body.textContent.includes('Marathon Lineup'));

        await page.waitForSelector('[data-ot-edit-rule]');
        await page.click('[data-ot-edit-rule]');
        await page.waitForSelector('[data-ot-act="rule-save"]');
        await page.click('[data-ot-act="rule-save"]');
        await page.waitForFunction(() => document.body.textContent.includes('Saved Variable Set Mappings (1)'));

        // 3b. Dedicated Filters & Timing tab (#filters): verify hash deep-link, cue filters & auto-detected Ontime fields (no hardcoded schema form or Soon display text)
        await page.goto(`${origin}/tools/ontime.html#filters`);
        await page.waitForSelector('[data-ot-act="add-filter"]');
        assert.equal(await page.evaluate(() => window.location.hash), '#filters');
        await page.click('[data-ot-act="add-filter"]');
        await page.waitForSelector('[data-ot-flt-field="1"]');
        await page.$eval('[data-ot-flt-field="1"]', el => { el.value = 'title'; });
        await page.$eval('[data-ot-flt-contains="1"]', el => { el.value = 'Sponsor'; });
        await Promise.all([
            page.waitForResponse(r => r.url().includes('/api/ontime/config') && r.status() === 200),
            page.click('[data-ot-act="save-schedule-rules"]')
        ]);
        await page.waitForFunction(() => document.querySelectorAll('[data-ot-filter-idx]').length === 2);
        const filtersText = await page.evaluate(() => document.body.textContent);
        assert.match(filtersText, /\{\{schedule\.now\.custom\.system_original\}\}/, 'Auto-detected Ontime fields must display copyable placeholders');
        assert.equal(await page.$('#ot-soon-label'), null, 'Soon text belongs in Display Library settings, not Ontime Filters');
        assert.equal(await page.$('#ot-fm-tags'), null, 'Filters tab must not render a hardcoded marathon field schema form');

        // Verify Live Rundown (#rundown) exposes per-cue Linked Catalog dropdowns (System / System Tech) once Systems is linked!
        await page.goto(`${origin}/tools/ontime.html#rundown`);
        await page.waitForSelector('select[data-ot-cat-ov-cue="cue_1"][data-ot-cat-ov-key="system_tech"]');
        await page.select('select[data-ot-cat-ov-cue="cue_1"][data-ot-cat-ov-key="system_tech"]', 'snes');
        await page.waitForFunction(() => document.querySelector('select[data-ot-cat-ov-cue="cue_1"][data-ot-cat-ov-key="system_tech"]')?.classList.contains('is-overridden'));

        // 4. Twitch Category Sync tab: PlaceholderPicker on Stream Title Template + smart Best Guess + 1-click Accept + manual rule
        await page.click('[data-ot-tab="twitch"]');
        await page.waitForSelector('[data-ot-act="tw-pick-placeholder"]');
        await page.click('[data-ot-act="tw-pick-placeholder"]');
        await page.waitForSelector('#sp-picker[open] button[data-token="players"]');
        await page.click('#sp-picker[open] button[data-token="players"]');
        await page.waitForFunction(() => document.getElementById('ot-tw-template')?.value.includes('{{players}}'));

        await page.click('[data-ot-act="tw-audit-twitch"]');
        await page.waitForFunction(() => document.body.textContent.includes('Best Guess') && document.body.textContent.includes('Verified on Twitch'));
        await Promise.all([
            page.waitForResponse(r => r.url().includes('/api/twitch/category-mappings/validate') && r.status() === 200),
            page.click('[data-ot-fix-pick-game="A Link to the Past"]')
        ]);
        await page.waitForFunction(() => document.body.textContent.includes('The Legend of Zelda: A Link to the Past'));

        await page.waitForSelector('#ot-tw-match');
        await page.type('#ot-tw-match', 'SMW 96 Exit');
        await page.type('#ot-tw-cat-name', 'Super Mario World');
        await page.click('[data-ot-act="tw-add-map"]');
        await page.waitForFunction(() => document.body.textContent.includes('SMW 96 Exit'));

        // 5. Operator Mode #display=<id> dock for an Ontime schedule display must show live Ontime schedule (NOT dummy segments!)
        await page.goto(`${origin}/operator.html?dock=1&bare=1&preset=default#display=${stackedDisp.id}`);
        await page.waitForFunction(() => document.body.textContent.includes('Super Mario World') && document.body.textContent.includes('A Link to the Past'));
        const opText = await page.evaluate(() => document.body.textContent);
        assert.ok(!opText.includes('Intro & News'), 'Operator dock for schedule-mode timeline must NOT render dummy custom segments');
        assert.match(opText, /Re-Sync/);

        // 6. Badge Display with saved linked memberSource (lineup -> slot:1) renders active cast + People fields + $role badge (with zero Ontime coupling in Display Library!)
        await page.goto(`${origin}/overlays/display.html?id=${castBadgeDisp.id}`);
        await page.waitForFunction(() => document.body.textContent.includes('he/him') && document.body.textContent.includes('Player 1'));
        const castBadgeText = await page.evaluate(() => document.body.textContent);
        assert.match(castBadgeText, /she\/her/, 'Active cue overridden Player 2 (Jordan) must render with People set fields');
        assert.match(castBadgeText, /Player 2/, '$role badge must show exact linking field label (Player 2)');
        assert.ok(!castBadgeText.includes('they/them'), 'Inactive person (Sam, swapped out of cue_1) must NOT appear in linked badge');

        // 7. Display Library Timeline Designer visual Blueprint & geometry controls render with zero errors
        await page.goto(`${origin}/variable-displays.html?id=${stackedDisp.id}`);
        await page.waitForSelector('.tl-blueprint .tl-bp-zone[data-bc-tl-zone="footer"]');
        assert.ok(await page.$('[data-bc-set-k="sourceMode"][data-bc-set-v="ontime"]'), 'Ontime source appears when enabled');
        await page.click('.tl-bp-zone[data-bc-tl-zone="footer"]');
        await page.waitForSelector('.tl-geom-btn[data-bc-tl-geom="bottom-bar"]');
        await page.click('.tl-geom-btn[data-bc-tl-geom="bottom-bar"]');
        await page.waitForFunction(() => document.querySelector('.tl-geom-btn[data-bc-tl-geom="bottom-bar"]')?.classList.contains('active'));

        assert.deepEqual(errors, []);
    } finally {
        if (browser) await browser.close();
        server.closeAllConnections?.();
        server.close();
        ontime.destroy();
        store.dispose();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('System /api/config persists and returns ontime_enabled toggle', async () => {
    const dir = makeTmpDir();
    const cfgPath = path.join(dir, 'config.json');
    let cfg = { ontime_enabled: false };
    fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));
    const handleSystem = createSystemRoutes({
        rootDir: dir,
        configPath: cfgPath,
        getConfig: () => cfg,
        safeWriteFileSync: (p, data) => fs.writeFileSync(p, data),
        applyRuntimeConfig: next => { cfg = next; },
        getRestartRequiredConfigChanges: () => [],
        normalizeViewerTrackingConfig: c => c,
        normalizeWeatherConfig: c => c,
        normalizeGoalsConfig: c => c,
        normalizeClipCandidateConfig: c => c
    });
    const srv = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://fixture');
        if (await handleSystem(req, res, url, url.pathname)) return;
        res.writeHead(404);
        res.end();
    });
    try {
        await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve));
        const origin = `http://127.0.0.1:${srv.address().port}`;
        const before = await (await fetch(`${origin}/api/config`)).json();
        assert.equal(before.ontime_enabled, false);
        const saveRes = await fetch(`${origin}/api/config`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ontime_enabled: true })
        });
        assert.equal(saveRes.status, 200);
        const after = await (await fetch(`${origin}/api/config`)).json();
        assert.equal(after.ontime_enabled, true);
        assert.equal(JSON.parse(fs.readFileSync(cfgPath, 'utf8')).ontime_enabled, true);
    } finally {
        srv.closeAllConnections?.();
        srv.close();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
