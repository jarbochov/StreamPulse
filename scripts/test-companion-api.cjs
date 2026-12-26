'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('stream');
const fs = require('fs');
const path = require('path');
const { createMatchupService } = require('../server/services/matchup');
const { createPollService } = require('../server/services/polls');
const { createAlertEngine, TRIGGERS } = require('../server/services/alerts');
const { createTwitchRoutes } = require('../server/routes/twitch');
const { createOverlayRoutes } = require('../server/routes/overlays');
const { createSystemRoutes } = require('../server/routes/system');
const { createGamePlanRoutes } = require('../server/routes/game-plan');
const { createGamePlanService } = require('../server/services/game-plan');
const { createTimerService } = require('../server/services/timers');
const { createTimersRoutes } = require('../server/routes/timers');
const { createGoalsService } = require('../server/services/goals');
const { createGoalsRoutes } = require('../server/routes/goals');
const { createTierListService } = require('../server/services/tier-list');
const { createTierListRoutes } = require('../server/routes/tier-list');

function createMockRequestResponse({ method = 'GET', url = '/', headers = {}, body = null }) {
    const req = new Readable({
        read() {
            if (body) {
                this.push(typeof body === 'string' ? body : JSON.stringify(body));
            }
            this.push(null);
        }
    });
    req.method = method;
    req.url = url;
    req.headers = { ...headers };
    if (body && !req.headers['content-type']) {
        req.headers['content-type'] = typeof body === 'string' ? 'application/x-www-form-urlencoded' : 'application/json';
    }

    const resHeaders = {};
    let statusCode = 200;
    const chunks = [];

    let onFinishResolve;
    const done = new Promise(resolve => { onFinishResolve = resolve; });

    const res = {
        statusCode: 200,
        writeHead(code, h = {}) {
            statusCode = code;
            this.statusCode = code;
            Object.assign(resHeaders, h);
            return this;
        },
        setHeader(name, value) {
            resHeaders[name.toLowerCase()] = value;
            return this;
        },
        getHeader(name) {
            return resHeaders[name.toLowerCase()];
        },
        write(chunk) {
            if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
            return true;
        },
        end(chunk) {
            if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
            const buf = Buffer.concat(chunks);
            const text = buf.toString('utf8');
            let json = null;
            try { json = JSON.parse(text); } catch {}
            onFinishResolve({
                status: statusCode,
                headers: resHeaders,
                text,
                json
            });
        }
    };

    return { req, res, done };
}

test('Companion & API Integration: HTTP GET/POST triggers and status snapshot', async (t) => {
    const testDir = path.join(__dirname, '..', 'data', `.test-companion-${Date.now()}`);
    fs.mkdirSync(testDir, { recursive: true });

    t.after(() => {
        try { fs.rmSync(testDir, { recursive: true, force: true }); } catch {}
    });

    const matchupService = createMatchupService({
        dataDir: testDir,
        safeWriteFileSync: (p, d) => fs.writeFileSync(p, d),
        broadcastToOverlays: () => {},
        log: () => {},
        warn: () => {}
    });

    const pollService = createPollService({
        dataDir: testDir,
        safeWriteFileSync: (p, d) => fs.writeFileSync(p, d),
        broadcastToOverlays: () => {},
        log: () => {},
        warn: () => {}
    });

    const alertEngine = createAlertEngine({
        dataDir: testDir,
        safeWriteFileSync: (p, d) => { try { fs.writeFileSync(p, d); } catch {} },
        broadcast: () => {},
        log: () => {},
        warn: () => {}
    });

    let mockOverlays = {
        'test-scene': {
            id: 'test-scene',
            name: 'Main Broadcast',
            elements: [
                { id: 'v1', type: 'video', name: 'Intro Bumper', src: '/video.mp4', video: { autoplay: true, sound: true, volume: 80 } },
                { id: 'yt1', type: 'embed', name: 'YT Player', src: 'https://youtube.com/watch?v=dQw4w9WgXcQ', video: { volume: 50 } }
            ]
        }
    };

    let randomizerStatus = {
        lastMode: 'wheel',
        lastDuration: 8,
        lastWinner: 'Pizza Night',
        lastPreset: 'dinner',
        remaining: 5,
        removed: 1,
        elimination: true,
        at: Date.now()
    };

    const mockOverlayService = {
        customOverlayAssetsDir: testDir,
        customOverlayHistoryDir: testDir,
        customOverlayHistoryLimit: 10,
        loadRandomizerPresets: () => [{ id: 'p1', choices: ['A', 'B'], eliminated: [] }],
        saveRandomizerPresets: () => {},
        loadRandomizerButtonPresets: () => [],
        saveRandomizerButtonPresets: () => {},
        loadRandomizerQuotePresets: () => [],
        saveRandomizerQuotePresets: () => {},
        getRandomizerStatus: () => randomizerStatus,
        setRandomizerStatus: (s) => { randomizerStatus = { ...randomizerStatus, ...s }; }
    };

    const gamePlanService = createGamePlanService({
        dataDir: testDir,
        safeWriteFileSync: (p, d) => fs.writeFileSync(p, d),
        broadcastToOverlays: () => {},
        getConfig: () => ({}),
        getStreamInfo: () => [{ category: 'Retro RPGs' }],
        getViewerStats: () => ({ live: true }),
        refreshGameInfo: async () => null,
        getGameInfoCached: () => null,
        GAME_INFO_VERSION: 1,
        sessionsDir: testDir
    });

    const twitchRoutes = createTwitchRoutes({
        twitchService: {
            getAccessToken: () => 'token',
            getTokenScopes: () => ['chat:read'],
            isBroadcasterSynced: () => true,
            setLatestPoll: () => {}
        },
        pollService,
        matchupService,
        dataDir: testDir,
        readJsonFileSafe: () => ({ data: [] })
    });

    let visibilityState = [{ key: 'credits', visible: true }, { key: 'music', visible: true }];
    const overlayRoutes = createOverlayRoutes({
        overlayService: mockOverlayService,
        alertEngine,
        getCustomOverlays: () => mockOverlays,
        broadcastToOverlays: () => {},
        getOverlayClients: () => new Set(['client1']),
        listOverlayVisibility: () => visibilityState,
        setOverlayVisibility: (key, action) => {
            const item = visibilityState.find(v => v.key === key);
            if (!item) return null;
            item.visible = action === 'toggle' ? !item.visible : (action === 'on');
            return item;
        },
        loadRandomizerPresets: () => [{ id: 'p1', choices: ['A', 'B'], eliminated: [] }],
        saveRandomizerPresets: () => {}
    });

    const gamePlanRoutes = createGamePlanRoutes({
        gamePlanService,
        twitchService: null
    });

    const mockStatus = () => {
        const m = matchupService.getMatchup();
        const p = pollService.getLatestPoll();
        const t = pollService.getTournament({ isPoll: false });
        return {
            uptime: 3600,
            sessionActive: true,
            matchup: m,
            poll: p,
            tournament: t,
            randomizer: randomizerStatus,
            viewers: { current: 152, peak: 240 },
            music: { state: 'playing', track: 'Solar Waves', artist: 'Astral Echo' },
            stream: {
                streamUptime: '01:00:00',
                uptimeSeconds: 3600,
                latestFollower: 'SuperFan99',
                latestSubscriber: 'MegaGifter'
            },
            gamePlan: {
                playingNow: { id: 'g1', name: 'Chrono Trigger' }
            },
            tierList: {
                title: 'Community Tier List',
                itemsCount: 5,
                tiersCount: 6,
                activeVote: {
                    itemId: 'i1',
                    itemName: 'Chrono Trigger',
                    consensus: {
                        totalVotes: 12,
                        agreementPercent: 83,
                        consensusTier: { label: 'S' }
                    }
                }
            },
            trivia: {
                status: 'question',
                activeCategory: 'Retro Gaming',
                activeQuestionText: 'What year was Super Mario World released?',
                totalVotes: 18,
                remainingSeconds: 12
            },
            customVars: [{ name: 'death_count', value: 7, type: 'counter' }]
        };
    };

    const systemRoutes = createSystemRoutes({
        rootDir: testDir,
        configPath: path.join(testDir, 'config.json'),
        getStatus: mockStatus,
        getExternalData: () => ({ 'x.big': Array.from({ length: 80 }, (_, i) => i), 'x.long': 'a'.repeat(900), 'x.total': { amount: 5 } })
    });

    const timerService = createTimerService({
        dataDir: testDir,
        safeWriteFileSync: (p, d) => fs.writeFileSync(p, d),
        broadcastToOverlays: () => {}
    });

    const timersRoutes = createTimersRoutes({ timerService });

    let goalsConfig = {
        goals: {
            enabled: true,
            items: [
                {
                    id: 'sub-goal',
                    title: 'Sub Goal',
                    type: 'subscribers',
                    tracking: 'persistent',
                    target: 20,
                    enabled: true,
                    manual_offset: 0
                }
            ]
        }
    };
    const goalsService = createGoalsService({
        dataDir: testDir,
        getConfig: () => goalsConfig,
        saveRuntimeConfigSection: (mutator) => {
            mutator(goalsConfig);
        },
        readJsonFileSafe: (_filePath, fallback) => fallback,
        onGoalAlert: () => {}
    });
    const goalsRoutes = createGoalsRoutes({
        goalsService,
        getConfig: () => goalsConfig,
        configPath: path.join(testDir, 'config.json'),
        safeWriteFileSync: (p, d) => fs.writeFileSync(p, d),
        applyRuntimeConfig: (next) => { goalsConfig = next; }
    });

    const tierListService = createTierListService({ dataDir: testDir, log: () => {} });
    const tierListRoutes = createTierListRoutes({ tierListService });

    const request = async (urlStr, options = {}) => {
        const method = options.method || 'GET';
        const body = options.body || null;
        const headers = options.headers || {};
        const { req, res, done } = createMockRequestResponse({ method, url: urlStr, headers, body });
        const urlObj = new URL(urlStr, 'http://localhost');
        const pathname = urlObj.pathname;

        let handled = await twitchRoutes(req, res, urlObj, pathname);
        if (!handled) handled = await overlayRoutes(req, res, urlObj, pathname);
        if (!handled) handled = await gamePlanRoutes(req, res, pathname, urlObj);
        if (!handled) handled = await timersRoutes(req, res, pathname);
        if (!handled) handled = await goalsRoutes(req, res, pathname, urlObj);
        if (!handled) handled = await tierListRoutes(req, res, pathname);
        if (!handled) handled = await systemRoutes(req, res, urlObj, pathname);

        if (!handled) {
            res.writeHead(404, { 'content-type': 'text/plain' });
            res.end('Not Found');
        }

        return await done;
    };

    await t.test('External data endpoint is read-only and size-limited', async () => {
        const r = await request('/api/external-data');
        assert.equal(r.status, 200);
        assert.equal(r.json.truncated, true);
        assert.equal(r.json.data['x.big'].length, 50);
        assert.equal(r.json.data['x.long'].length, 500);
        assert.equal(r.json.data['x.total'].amount, 5);
        assert.equal((await request('/api/external-data', { method: 'POST', body: {} })).status, 404);
    });

    await t.test('Matchup actions via GET and POST with query params', async () => {
        // Increment P1 score via GET query params
        const incP1 = await request('/api/matchup/score?competitor=1&delta=1');
        assert.equal(incP1.status, 200);
        assert.equal(incP1.json.competitor.score, 1);

        // Plain text field check
        const fieldScore = await request('/api/matchup/field/c1_score');
        assert.equal(fieldScore.status, 200);
        assert.equal(fieldScore.text, '1');

        // Swap sides via GET
        const swap = await request('/api/matchup/swap');
        assert.equal(swap.status, 200);
        assert.equal(swap.json.matchup.competitors[1].score, 1); // was P1, now P2

        // Reset scores via GET
        const resetScores = await request('/api/matchup/reset-scores');
        assert.equal(resetScores.status, 200);
        assert.equal(resetScores.json.matchup.competitors[0].score, 0);
        assert.equal(resetScores.json.matchup.competitors[1].score, 0);

        // Clock toggle via GET
        const toggleClock = await request('/api/matchup/clock/toggle');
        assert.equal(toggleClock.status, 200);
        assert.equal(toggleClock.json.clock.isRunning, true);

        const pauseClock = await request('/api/matchup/clock/pause');
        assert.equal(pauseClock.status, 200);
        assert.equal(pauseClock.json.clock.isRunning, false);

        // Race clock toggle-all via GET
        const toggleRace = await request('/api/matchup/clock/race/toggle-all');
        assert.equal(toggleRace.status, 200);
        assert.equal(toggleRace.json.clock.isRunning, true);

        // Finish runner 1 via GET
        const finishRunner = await request('/api/matchup/clock/race/finish?competitor=1');
        assert.equal(finishRunner.status, 200);
        assert.equal(finishRunner.json.matchup.competitors[0].timer.finished, true);
    });

    await t.test('Tournament actions via GET and POST', async () => {
        const tourney = pollService.createTournament({
            title: 'Championship 2026',
            entrants: ['Alpha', 'Beta', 'Gamma', 'Delta'],
            bestOf: 3
        });
        assert.ok(tourney);
        const matchId = tourney.matches[0].id;

        // Score update via GET
        const scoreMatch = await request(`/api/tournament/score?matchId=${matchId}&entrant=1&delta=2`);
        assert.equal(scoreMatch.status, 200);

        // Advance winner via GET
        const advance = await request(`/api/tournament/advance?matchId=${matchId}&winner=Alpha`);
        assert.equal(advance.status, 200);
        assert.equal(advance.json.tournament.matches[0].status, 'COMPLETED');

        // Rollback via GET
        const rollback = await request(`/api/tournament/rollback?matchId=${matchId}`);
        assert.equal(rollback.status, 200);
        assert.equal(rollback.json.tournament.matches[0].status, 'ACTIVE');

        // Bracket Camera & Section View Controls via GET
        const viewToggle = await request('/api/tournament/view?focus=toggle');
        assert.equal(viewToggle.status, 200);
        assert.equal(viewToggle.json.view.focus, true);

        const viewDisable = await request('/api/tournament/view?focus=0');
        assert.equal(viewDisable.status, 200);
        assert.equal(viewDisable.json.view.focus, false);

        const viewBracketWinners = await request('/api/tournament/view?bracket=winners');
        assert.equal(viewBracketWinners.status, 200);
        assert.equal(viewBracketWinners.json.view.bracket, 'winners');

        const viewBracketCycle = await request('/api/tournament/view?bracket=cycle');
        assert.equal(viewBracketCycle.status, 200);
        assert.equal(viewBracketCycle.json.view.bracket, 'losers');

        const viewRoundNext = await request('/api/tournament/view?round=next');
        assert.equal(viewRoundNext.status, 200);
        assert.equal(viewRoundNext.json.view.focus, true);
        assert.equal(viewRoundNext.json.view.targetRound, 2);

        const viewRoundPrev = await request('/api/tournament/view?round=prev');
        assert.equal(viewRoundPrev.status, 200);
        assert.equal(viewRoundPrev.json.view.targetRound, 1);

        // Plain text field lookups
        const focusField = await request('/api/status/field/tournament_focus');
        assert.equal(focusField.status, 200);
        assert.equal(focusField.text, '1');

        const bracketField = await request('/api/status/field/tournament_bracket');
        assert.equal(bracketField.status, 200);
        assert.equal(bracketField.text, 'losers');
    });

    await t.test('Live Polls actions via GET and POST', async () => {
        // Create poll with comma-separated choices via GET
        const createPoll = await request('/api/polls/create?title=Favorite+Snack&choices=Chips,Cookies,Fruit&duration=60&blind=true');
        assert.equal(createPoll.status, 200);
        assert.equal(createPoll.json.poll.title, 'Favorite Snack');
        assert.equal(createPoll.json.poll.choices.length, 3);
        assert.equal(createPoll.json.poll.blind, true);

        const rules = await request('/api/polls/settings?numberVoting=false&keywordVoting=false&allowVoteChange=true');
        assert.equal(rules.status, 200);
        assert.equal(rules.json.poll.settings.numberVoting, false);
        assert.equal(rules.json.poll.settings.keywordVoting, false);
        assert.equal(rules.json.poll.settings.allowVoteChange, true);
        const updateRules = await request('/api/polls/settings', { method: 'POST', body: { numberVoting: true } });
        assert.equal(updateRules.status, 200);
        assert.equal(updateRules.json.poll.settings.numberVoting, true);
        const invalidRules = await request('/api/polls/settings', { method: 'POST', body: { numberVoting: 'false', keywordVoting: true } });
        assert.equal(invalidRules.status, 400);
        const unchangedRules = await request('/api/polls/active');
        assert.equal(unchangedRules.json.poll.settings.numberVoting, true);
        assert.equal(unchangedRules.json.poll.settings.keywordVoting, false);

        // Toggle blind via GET
        const toggleBlind = await request('/api/polls/toggle-blind');
        assert.equal(toggleBlind.status, 200);
        assert.equal(toggleBlind.json.poll.blind, false);

        // Cast vote via GET
        const vote = await request('/api/polls/vote?user=Tester&choice=1');
        assert.equal(vote.status, 200);
        assert.equal(vote.json.voted, true);

        // Extend timer via GET
        const extend = await request('/api/polls/extend?seconds=45');
        assert.equal(extend.status, 200);
        assert.equal(extend.json.poll.duration, 105);

        // End poll via GET
        const end = await request('/api/polls/end');
        assert.equal(end.status, 200);
        assert.equal(end.json.poll.status, 'COMPLETED');

        // Audience Bracket View via GET
        const pollTourney = pollService.createTournament({
            title: 'Community Bracket',
            format: 'double',
            entrants: ['Game A', 'Game B', 'Game C', 'Game D']
        }, { isPoll: true });
        assert.ok(pollTourney);

        const pollView = await request('/api/polls/tournament/view?focus=1&bracket=finals');
        assert.equal(pollView.status, 200);
        assert.equal(pollView.json.view.focus, true);
        assert.equal(pollView.json.view.bracket, 'finals');
        const dynamic = await request('/api/polls/tournament/view?display=focus&dynamicSection=losers&followActive=0&targetMatchId=lb_1_1');
        assert.equal(dynamic.status, 200);
        assert.deepEqual(dynamic.json.view.dynamic, { display: 'focus', section: 'losers', followActive: false, targetMatchId: 'lb_1_1' });
        assert.equal(dynamic.json.view.bracket, 'finals', 'dynamic settings must not change existing static views');
        const invalid = await request('/api/polls/tournament/view?display=tree&targetMatchId=missing');
        assert.equal(invalid.status, 400);
        const unchanged = await request('/api/polls/tournament');
        assert.equal(unchanged.json.tournament.viewSettings.dynamic.display, 'focus', 'invalid commands must not partially apply');
    });

    await t.test('Alert actions via GET and POST', async () => {
        // Trigger test event via GET
        const testEvent = await request('/api/alerts/test-event?type=bits&user=Cheerer123&amount=250');
        assert.equal(testEvent.status, 200);
        assert.equal(testEvent.json.ok, true);

        // Pause alert queue via GET
        const pauseQueue = await request('/api/alerts/queue/pause');
        assert.equal(pauseQueue.status, 200);
        assert.equal(pauseQueue.json.queue.paused, true);

        // Resume queue via GET
        const resumeQueue = await request('/api/alerts/queue/resume');
        assert.equal(resumeQueue.status, 200);
        assert.equal(resumeQueue.json.queue.paused, false);

        // Clear queue via GET
        const clearQueue = await request('/api/alerts/queue/clear');
        assert.equal(clearQueue.status, 200);
        assert.equal(clearQueue.json.queue.pending, 0);

        // Configure a follow rule so test events enter alert history for replay
        alertEngine.setConfig({
            settings: { enabled: true, gapSeconds: 0 },
            rules: [{ id: 'follow-rule', trigger: 'follow', conditions: { cooldownSeconds: 0 }, variants: [{ id: 'v1', title: 'Followed: {{user}}', duration: 5 }] }]
        });
        await request('/api/alerts/test-event?type=follow&user=AlphaFan');
        await request('/api/alerts/queue/skip');
        await request('/api/alerts/test-event?type=follow&user=BetaFan');
        await request('/api/alerts/queue/skip');
        await request('/api/alerts/test-event?type=follow&user=GammaFan');
        await request('/api/alerts/queue/skip');

        // Replay last 2 alerts via GET query parameter
        const replayGet = await request('/api/alerts/replay?count=2');
        assert.equal(replayGet.status, 200);
        assert.equal(replayGet.json.ok, true);
        assert.equal(replayGet.json.count, 2);
        assert.deepEqual(replayGet.json.alerts.map(a => a.user), ['BetaFan', 'GammaFan']);

        // Advance queued GammaFan so it also finishes playing into history, leaving idle queue
        await request('/api/alerts/queue/skip');
        await request('/api/alerts/queue/skip');

        // Replay last 1 alert via POST default
        const replayPostDefault = await request('/api/alerts/replay', { method: 'POST', body: {} });
        assert.equal(replayPostDefault.status, 200);
        assert.equal(replayPostDefault.json.count, 1);
        assert.equal(replayPostDefault.json.alert.user, 'GammaFan');

        await request('/api/alerts/queue/clear');

        // Replay last 3 alerts via POST body
        const replayPostMulti = await request('/api/alerts/replay', { method: 'POST', body: { count: 3 } });
        assert.equal(replayPostMulti.status, 200);
        assert.equal(replayPostMulti.json.count, 3);
        await request('/api/alerts/queue/clear');
        alertEngine.stop();
    });

    await t.test('Video controls via /api/videos/control and custom overlay routes', async () => {
        // Global video pause via GET
        const vidPause = await request('/api/videos/control?action=pause');
        assert.equal(vidPause.status, 200);
        assert.equal(vidPause.json.action, 'pause');
        assert.equal(vidPause.json.target, 'all');

        // Target overlay video play via GET
        const ovPlay = await request('/api/custom-overlays/test-scene/video?action=play');
        assert.equal(ovPlay.status, 200);
        assert.equal(ovPlay.json.action, 'play');
    });

    await t.test('Game Plan and Overlay Visibility actions via GET', async () => {
        const gpAdvance = await request('/api/game-plan/advance');
        assert.equal(gpAdvance.status, 200);

        const ovToggle = await request('/api/overlay-visibility/credits?action=toggle');
        assert.equal(ovToggle.status, 200);
        assert.equal(ovToggle.json.visible, false);
    });

    await t.test('Plain-text fields endpoint /api/status/field/:field', async () => {
        const viewers = await request('/api/status/field/viewers');
        assert.equal(viewers.status, 200);
        assert.equal(viewers.text, '152');

        const track = await request('/api/status/field/track');
        assert.equal(track.status, 200);
        assert.equal(track.text, 'Solar Waves');

        const follow = await request('/api/status/field/latest_follow');
        assert.equal(follow.status, 200);
        assert.equal(follow.text, 'SuperFan99');

        const uptime = await request('/api/status/field/uptime');
        assert.equal(uptime.status, 200);
        assert.equal(uptime.text, '01:00:00');

        const tierVoting = await request('/api/status/field/tier_voting');
        assert.equal(tierVoting.status, 200);
        assert.equal(tierVoting.text, '1');

        const tierItem = await request('/api/status/field/tier_item');
        assert.equal(tierItem.status, 200);
        assert.equal(tierItem.text, 'Chrono Trigger');

        const tierConsensus = await request('/api/status/field/tier_consensus');
        assert.equal(tierConsensus.status, 200);
        assert.equal(tierConsensus.text, 'S');

        const tierAgreement = await request('/api/status/field/tier_agreement');
        assert.equal(tierAgreement.status, 200);
        assert.equal(tierAgreement.text, '83%');

        const tierVotes = await request('/api/status/field/tier_votes');
        assert.equal(tierVotes.status, 200);
        assert.equal(tierVotes.text, '12');

        const triviaState = await request('/api/status/field/trivia_state');
        assert.equal(triviaState.status, 200);
        assert.equal(triviaState.text, 'question');

        const triviaQ = await request('/api/status/field/trivia_question');
        assert.equal(triviaQ.status, 200);
        assert.equal(triviaQ.text, 'What year was Super Mario World released?');

        const triviaVotes = await request('/api/status/field/trivia_votes');
        assert.equal(triviaVotes.status, 200);
        assert.equal(triviaVotes.text, '18');
    });

    await t.test('Timers companion REST actions, toggle, and plain-text fields', async () => {
        // Create a countdown timer
        const createRes = await request('/api/timers', {
            method: 'POST',
            body: {
                id: 'stream-countdown',
                label: 'Stream Starting',
                kind: 'countdown',
                mode: 'duration',
                minutes: 10
            }
        });
        assert.equal(createRes.status, 200);
        assert.equal(createRes.json.ok, true);
        assert.equal(createRes.json.timer.endMessage, "Time's Up!");

        // Start timer via direct REST action
        const startRes = await request('/api/timers/stream-countdown/start');
        assert.equal(startRes.status, 200);
        assert.equal(startRes.json.timer.state, 'running');

        // Toggle (should pause since running)
        const toggleRes = await request('/api/timers/stream-countdown/toggle');
        assert.equal(toggleRes.status, 200);
        assert.equal(toggleRes.json.timer.state, 'paused');

        // Toggle again (should resume)
        const toggle2Res = await request('/api/timers/stream-countdown/toggle');
        assert.equal(toggle2Res.status, 200);
        assert.equal(toggle2Res.json.timer.state, 'running');

        // Add 5 minutes via query param
        const addRes = await request('/api/timers/stream-countdown/add_time?minutes=5');
        assert.equal(addRes.status, 200);
        assert.ok(addRes.json.timer.remainingMs > 600000);

        // Reset timer
        const resetRes = await request('/api/timers/stream-countdown/reset');
        assert.equal(resetRes.status, 200);
        assert.equal(resetRes.json.timer.state, 'idle');

        // Plain text field lookups for Companion buttons
        const stateField = await request('/api/timers/stream-countdown/field/state');
        assert.equal(stateField.status, 200);
        assert.equal(stateField.text, 'idle');

        const labelField = await request('/api/timers/stream-countdown/field/label');
        assert.equal(labelField.status, 200);
        assert.equal(labelField.text, 'Stream Starting');
    });

    await t.test('Goals & Tier List companion status, GET/POST parity, and manual progress add', async () => {
        // Goals status summary
        const statusInitial = await request('/api/goals/status');
        assert.equal(statusInitial.status, 200);
        assert.equal(statusInitial.json.enabled, true);
        assert.equal(statusInitial.json.total, 1);
        assert.equal(statusInitial.json.enabledCount, 1);
        assert.equal(statusInitial.json.completedCount, 0);
        assert.equal(statusInitial.json.activeGoal.id, 'sub-goal');
        assert.equal(statusInitial.json.activeGoal.progress, 0);

        // Add progress via GET query param
        const addGet = await request('/api/goals/sub-goal/add?amount=5');
        assert.equal(addGet.status, 200);
        assert.equal(addGet.json.ok, true);
        assert.equal(addGet.json.goals.items[0].progress, 5);

        // Add progress via POST JSON body
        const addPost = await request('/api/goals/sub-goal/add', {
            method: 'POST',
            body: { amount: 3 }
        });
        assert.equal(addPost.status, 200);
        assert.equal(addPost.json.goals.items[0].progress, 8);

        // Toggle goal enabled via GET
        const toggleOff = await request('/api/goals/sub-goal/toggle');
        assert.equal(toggleOff.status, 200);
        assert.equal(toggleOff.json.goals.items[0].enabled, false);

        const toggleOn = await request('/api/goals/sub-goal/toggle');
        assert.equal(toggleOn.status, 200);
        assert.equal(toggleOn.json.goals.items[0].enabled, true);

        // Reset goal clears manual_offset via GET
        const resetRes = await request('/api/goals/sub-goal/reset');
        assert.equal(resetRes.status, 200);
        assert.equal(resetRes.json.goals.items[0].progress, 0);

        // Tier list status endpoint via Companion
        const tlStatus = await request('/api/tier-list/status');
        assert.equal(tlStatus.status, 200);
        assert.equal(tlStatus.json.title, 'Community Tier List');
        assert.equal(tlStatus.json.tierCount, 6);
        assert.equal(tlStatus.json.voteStatus, 'idle');
        assert.equal(tlStatus.json.activeVote, null);
    });
});
