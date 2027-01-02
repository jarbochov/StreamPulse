'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const SubathonMath = require('../public/js/subathon-math');
const { createTimerService } = require('../server/services/timers');
const { createSubathonService } = require('../server/services/subathon');
const { createSubathonRoutes } = require('../server/routes/subathon');
const { createStaticRouter } = require('../server/static-router');

describe('Subathon Math Engine, Poll Engine & Modular Gating', () => {
    it('evaluates cent-code and bit-suffix poll math accurately with strict non-multiple filtering', () => {
        const poll = SubathonMath.normalizeSubathonPoll({
            title: 'Next Game',
            status: 'open',
            donations: { enabled: true, unitAmount: 5, multiplePolicy: 'strict_multiple', minAmount: 5, routingMode: 'cent_code' },
            bits: { enabled: true, unitBits: 500, multiplePolicy: 'strict_multiple', minBits: 500, routingMode: 'bit_suffix' },
            options: [
                { id: 'opt-1', title: 'Mario Party', centCode: 1, bitSuffix: 1 },
                { id: 'opt-2', title: 'Zelda', centCode: 2, bitSuffix: 2 }
            ]
        });

        // $5.01 -> 1 vote for Option 1
        const r1 = SubathonMath.evaluatePollEvent(poll, { type: 'donation', amount: 5.01, user: 'Alice' });
        assert.equal(r1.matched, true);
        assert.equal(r1.optionId, 'opt-1');
        assert.equal(r1.votes, 1);

        // $10.01 -> 2 votes for Option 1
        const r2 = SubathonMath.evaluatePollEvent(poll, { type: 'donation', amount: 10.01, user: 'Bob' });
        assert.equal(r2.matched, true);
        assert.equal(r2.optionId, 'opt-1');
        assert.equal(r2.votes, 2);

        // $15.02 -> 3 votes for Option 2
        const r3 = SubathonMath.evaluatePollEvent(poll, { type: 'donation', amount: 15.02, user: 'Cara' });
        assert.equal(r3.matched, true);
        assert.equal(r3.optionId, 'opt-2');
        assert.equal(r3.votes, 3);

        // $7.01 -> non-multiple ignored in strict_multiple mode
        const rNonMult = SubathonMath.evaluatePollEvent(poll, { type: 'donation', amount: 7.01, user: 'Dan' });
        assert.equal(rNonMult.matched, false);
        assert.equal(rNonMult.reason, 'non_multiple');

        // $10.00 -> unmatched cent code
        const rUnmatched = SubathonMath.evaluatePollEvent(poll, { type: 'donation', amount: 10.00, user: 'Eve' });
        assert.equal(rUnmatched.matched, false);
        assert.equal(rUnmatched.reason, 'unmatched_code');

        // Floor mode accepts $7.01 as 1 vote
        const floorPoll = { ...poll, donations: { ...poll.donations, multiplePolicy: 'floor' } };
        const rFloor = SubathonMath.evaluatePollEvent(floorPoll, { type: 'donation', amount: 7.01, user: 'Dan' });
        assert.equal(rFloor.matched, true);
        assert.equal(rFloor.votes, 1);

        // Bits: 501 -> 1 vote Opt 1, 1002 -> 2 votes Opt 2, 751 -> non_multiple
        const b1 = SubathonMath.evaluatePollEvent(poll, { type: 'bits', amount: 501, user: 'Cheer1' });
        assert.equal(b1.matched, true);
        assert.equal(b1.optionId, 'opt-1');
        assert.equal(b1.votes, 1);

        const b2 = SubathonMath.evaluatePollEvent(poll, { type: 'bits', amount: 1002, user: 'Cheer2' });
        assert.equal(b2.matched, true);
        assert.equal(b2.optionId, 'opt-2');
        assert.equal(b2.votes, 2);

        const bNonMult = SubathonMath.evaluatePollEvent(poll, { type: 'bits', amount: 601, user: 'Cheer3' });
        assert.equal(bNonMult.matched, false);
        assert.equal(bNonMult.reason, 'non_multiple');

        const bUnmatched = SubathonMath.evaluatePollEvent(poll, { type: 'bits', amount: 751, user: 'Cheer4' });
        assert.equal(bUnmatched.matched, false);
        assert.equal(bUnmatched.reason, 'unmatched_code');
    });

    it('evaluates tiered brackets, progressive brackets, diminishing returns, subtract-time codes, and min floors', () => {
        const profile = SubathonMath.normalizeTimerProfile({
            rules: {
                donations: {
                    enabled: true,
                    pricingMode: 'tiered',
                    tierMode: 'bracket',
                    minAmount: 1,
                    tiers: [
                        { minAmount: 1, maxAmount: 9.99, secondsPerDollar: 60, label: 'Standard' },
                        { minAmount: 10, maxAmount: 49.99, secondsPerDollar: 90, label: 'Supporter' },
                        { minAmount: 50, maxAmount: null, secondsPerDollar: 120, label: 'High Roller' }
                    ],
                    subtract: { enabled: true, centCode: 99, rateMultiplier: 1.0, label: 'Drain' },
                    exactAmounts: [{ amount: 6.66, seconds: -300, label: 'Chaos' }]
                }
            },
            diminishingReturns: {
                enabled: true,
                metric: 'total_raised',
                applyToDonations: true,
                applyToExact: false,
                stages: [
                    { threshold: 0, multiplier: 1.0, label: 'Stage 1' },
                    { threshold: 100, multiplier: 0.5, label: 'Stage 2' }
                ]
            },
            caps: { maxRemainingSeconds: 36000, minRemainingSeconds: 300 }
        });

        // $20 in Supporter bracket (90s/$) at Stage 1 (100%) = +1800s
        const rBracket = SubathonMath.evaluateTimerEvent(profile, { type: 'donation', amount: 20 }, { totalDonations: 20, currentRemainingSeconds: 1800 });
        assert.equal(rBracket.matched, true);
        assert.equal(rBracket.deltaSeconds, 1800);

        // Same $20 at Stage 2 (50% diminishing returns after $100 raised) = +900s
        const rDecay = SubathonMath.evaluateTimerEvent(profile, { type: 'donation', amount: 20 }, { totalDonations: 150, currentRemainingSeconds: 1800 });
        assert.equal(rDecay.matched, true);
        assert.equal(rDecay.deltaSeconds, 900);
        assert.equal(rDecay.decayFactor, 0.5);

        // Progressive bracket test: $20 = ($9.99 * 60) + ($10.01 * 90) ≈ 599.4 + 900.9 = 1500s
        const progProfile = SubathonMath.normalizeTimerProfile({
            ...profile,
            rules: { ...profile.rules, donations: { ...profile.rules.donations, tierMode: 'progressive' } }
        });
        const rProg = SubathonMath.evaluateTimerEvent(progProfile, { type: 'donation', amount: 20 }, { totalDonations: 0, currentRemainingSeconds: 1800 });
        assert.equal(rProg.matched, true);
        assert.equal(rProg.deltaSeconds, 1500);

        // Subtract-time cent code (.99): $10.99 -> base $10 in Supporter bracket (900s) -> -900s
        const rSub = SubathonMath.evaluateTimerEvent(profile, { type: 'donation', amount: 10.99 }, { totalDonations: 0, currentRemainingSeconds: 1800 });
        assert.equal(rSub.matched, true);
        assert.equal(rSub.deltaSeconds, -900);
        assert.equal(rSub.isSubtract, true);

        // Exact negative amount $6.66 -> -300s, clamped by minRemainingSeconds floor (300s) when currentRemaining is 420s -> -120s
        const rFloor = SubathonMath.evaluateTimerEvent(profile, { type: 'donation', amount: 6.66 }, { totalDonations: 0, currentRemainingSeconds: 420 });
        assert.equal(rFloor.matched, true);
        assert.equal(rFloor.deltaSeconds, -120);
        assert.equal(rFloor.capped, true);
        assert.equal(rFloor.capReason, 'min_floor');
    });

    it('strictly gates all routes & event processing when subathon_enabled is false, and supports simultaneous Poll + Timer events when enabled', async () => {
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-subathon-qa-'));
        let moduleEnabled = false;
        const broadcasts = [];

        const timerService = createTimerService({ dataDir: tmpDir, broadcastToOverlays: () => {} });
        timerService.upsertTimer({ id: 'subathon', label: 'Main Subathon', kind: 'countdown', mode: 'duration', durationMs: 3600000 });
        timerService.upsertTimer({ id: 'timer-b', label: 'Challenge Timer', kind: 'countdown', mode: 'duration', durationMs: 1800000 });

        const subathonService = createSubathonService({
            dataDir: tmpDir,
            getConfig: () => ({ subathon_enabled: moduleEnabled }),
            timerService,
            broadcastToOverlays: (type, data) => broadcasts.push({ type, data })
        });
        const handleSubathonRoutes = createSubathonRoutes({ subathonService });

        const server = http.createServer(async (req, res) => {
            const url = new URL(req.url, 'http://127.0.0.1');
            if (await handleSubathonRoutes(req, res, url.pathname)) return;
            res.writeHead(404);
            res.end();
        });
        await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
        const base = `http://127.0.0.1:${server.address().port}`;

        try {
            // 1. Strictly gated when disabled
            assert.equal(subathonService.isModuleEnabled(), false);
            assert.equal(subathonService.isSubathonActive(), false);
            const resDisabled = await fetch(`${base}/api/subathon`);
            assert.equal(resDisabled.status, 404);
            const resPollDisabled = await fetch(`${base}/api/subathon/poll`);
            assert.equal(resPollDisabled.status, 404);
            assert.equal(subathonService.processEvent({ type: 'sub', user: 'Tester' }).reason, 'disabled');

            // 2. Enable module & configure Timer B + Subathon Poll
            moduleEnabled = true;
            assert.equal(subathonService.isModuleEnabled(), true);

            subathonService.updateConfig({
                enabled: true,
                timers: {
                    primary: { enabled: true, targetTimerId: 'subathon', rules: { subs: { enabled: true, tier1Seconds: 120 } } },
                    secondary: { enabled: true, label: 'Timer B', targetTimerId: 'timer-b', eventFilter: { mode: 'cent_code', centCode: 50 }, rules: { donations: { enabled: true, secondsPerDollar: 10 } } }
                }
            });

            // Timer B cent-code filter: $10.50 adds +100s to timer-b and also +600s to primary in Timer Mode
            const dualRes = subathonService.processEvent({ type: 'donation', amount: 10.50, user: 'DualDonor' });
            assert.equal(dualRes.applied, true);
            assert.equal(dualRes.records.length, 2);
            assert.equal(timerService.getTimerOrThrow('timer-b').remainingMs, 1800000 + 100000);

            // 3. Open Subathon Poll -> switches to Poll Mode
            const openRes = await fetch(`${base}/api/subathon/poll/open`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    title: 'Boss Challenge',
                    donations: { enabled: true, unitAmount: 5, multiplePolicy: 'strict_multiple', minAmount: 5, routingMode: 'cent_code' },
                    options: [
                        { id: 'opt-1', title: 'Hard Mode', centCode: 1, bitSuffix: 1 },
                        { id: 'opt-2', title: 'Speedrun', centCode: 2, bitSuffix: 2 }
                    ]
                })
            });
            assert.equal(openRes.status, 200);
            assert.equal(subathonService.getConfigSnapshot().mode, 'poll');

            // $10.01 votes 2x for Hard Mode (does NOT add timer time)
            const beforeMainMs = timerService.getTimerOrThrow('subathon').remainingMs;
            const voteRes = subathonService.processEvent({ type: 'donation', amount: 10.01, user: 'VoterA' });
            assert.equal(voteRes.applied, true);
            assert.equal(voteRes.target, 'poll');
            assert.equal(subathonService.getPollSnapshot().options[0].votes, 2);
            assert.equal(timerService.getTimerOrThrow('subathon').remainingMs, beforeMainMs);

            // Non-multiple $7.01 gets queued to Unassigned Inbox
            const inboxRes = subathonService.processEvent({ type: 'donation', amount: 7.01, user: 'VoterB', message: 'For Speedrun!' });
            assert.equal(inboxRes.applied, false);
            assert.equal(inboxRes.queuedToInbox, true);
            assert.equal(subathonService.getStateSnapshot().unassignedInbox.length, 1);

            // Operator assigns the inbox item to Option 2
            const inboxId = subathonService.getStateSnapshot().unassignedInbox[0].id;
            subathonService.assignUnassigned(inboxId, 'opt-2', { votes: 1 });
            assert.equal(subathonService.getPollSnapshot().options[1].votes, 1);
            assert.equal(subathonService.getStateSnapshot().unassignedInbox.length, 0);

            // Simultaneous non-poll event during Poll Mode: Tier 1 Sub STILL adds +120s to Main Timer!
            const subRes = subathonService.processEvent({ type: 'sub', tier: '1000', user: 'SubHero' });
            assert.equal(subRes.applied, true);
            assert.equal(subRes.target, 'timer');
            assert.equal(timerService.getTimerOrThrow('subathon').remainingMs, beforeMainMs + 120000);

            // Close Poll -> archives to pollHistory & CSV export works
            subathonService.closePoll();
            assert.equal(subathonService.getStateSnapshot().pollHistory.length, 1);
            assert.deepEqual(subathonService.getStateSnapshot().pollHistory[0].winners, ['Hard Mode']);
            const csvRes = await fetch(`${base}/api/subathon/poll/history/export?format=csv`);
            assert.equal(csvRes.status, 200);
            const csvText = await csvRes.text();
            assert.ok(csvText.includes('Boss Challenge'));
            assert.ok(csvText.includes('Hard Mode'));

            // Companion plain-text fields
            const modeField = await (await fetch(`${base}/api/subathon/field/mode`)).text();
            assert.equal(modeField, 'poll');
            const leaderField = await (await fetch(`${base}/api/subathon/field/poll_leader`)).text();
            assert.equal(leaderField, 'Hard Mode');

            // Dynamic Rules model reflects Poll Mode + simultaneous timer rules
            const dyn = subathonService.getDynamicRules({ mode: 'poll' });
            assert.equal(dyn.poll.cards.length, 2);
            assert.ok(dyn.poll.cards[0].value.includes('$5.01'));
            assert.ok(dyn.simultaneousTimerCards.some(c => c.kind === 'subs'));
        } finally {
            server.close();
            fs.rmSync(tmpDir, { recursive: true, force: true });
        }
    });

    describe('Headless Browser Verification (Studio Gating, Rules Overlay & Shared Poll Overlay)', () => {
        let browser, server, base, tmpDir, moduleEnabled;

        before(async () => {
            const puppeteer = require('puppeteer');
            tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-subathon-browser-'));
            moduleEnabled = false;

            const timerService = createTimerService({ dataDir: tmpDir, broadcastToOverlays: () => {} });
            timerService.upsertTimer({ id: 'subathon', label: 'Main Subathon', kind: 'countdown', mode: 'duration', durationMs: 3600000 });
            const subathonService = createSubathonService({
                dataDir: tmpDir,
                getConfig: () => ({ subathon_enabled: moduleEnabled }),
                timerService,
                broadcastToOverlays: () => {}
            });
            subathonService.updateConfig({
                enabled: true,
                mode: 'poll',
                timers: {
                    primary: {
                        targetTimerId: 'subathon',
                        rules: {
                            donations: {
                                enabled: true,
                                pricingMode: 'tiered',
                                subtract: { enabled: true, centCode: 99, rateMultiplier: 1, label: 'Drain Time' }
                            }
                        },
                        diminishingReturns: { enabled: true, metric: 'manual', manualStageIndex: 1 }
                    }
                }
            });
            subathonService.openPoll({
                title: 'Next Adventure',
                donations: { enabled: true, unitAmount: 5, multiplePolicy: 'strict_multiple' },
                bits: { enabled: true, unitBits: 500, multiplePolicy: 'strict_multiple' },
                options: [
                    { id: 'opt-1', title: 'Mario Galaxy', color: '#3b82f6', centCode: 1, bitSuffix: 1 },
                    { id: 'opt-2', title: 'Metroid Prime', color: '#10b981', centCode: 2, bitSuffix: 2 }
                ]
            });
            subathonService.castPollVote({ optionId: 'opt-1', votes: 3, amount: 15.03, user: 'Alice', type: 'donation' });

            const handleSubathon = createSubathonRoutes({ subathonService });
            const staticRouter = createStaticRouter(path.join(__dirname, '..', 'public'));
            server = http.createServer(async (req, res) => {
                const url = new URL(req.url, 'http://127.0.0.1');
                if (await handleSubathon(req, res, url.pathname)) return;
                if (url.pathname === '/api/timers') {
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify(timerService.buildTimersSnapshot()));
                    return;
                }
                if (url.pathname === '/api/polls/latest') {
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ poll: null }));
                    return;
                }
                if (url.pathname.startsWith('/api/')) {
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ modules: { subathon: moduleEnabled } }));
                    return;
                }
                if (staticRouter.handleRequest(req, res)) return;
                res.writeHead(404);
                res.end();
            });
            await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
            base = `http://127.0.0.1:${server.address().port}`;
            browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
        });

        after(async () => {
            await browser?.close();
            server?.close();
            if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
        });

        it('hides Subathon Studio tab & Rules overlay cleanly when subathon_enabled is false', async () => {
            moduleEnabled = false;
            const errors = [];
            const p = await browser.newPage();
            p.on('pageerror', e => errors.push(e.message));
            await p.goto(`${base}/editors/timers-editor.html`, { waitUntil: 'networkidle0' });
            const hidden = await p.$eval('#tab-btn-subathon', el => el.hidden);
            assert.equal(hidden, true, 'Subathon tab must stay hidden when module is disabled');
            await p.close();

            const rulesPage = await browser.newPage();
            rulesPage.on('pageerror', e => errors.push(e.message));
            await rulesPage.goto(`${base}/overlays/subathon-rules.html`, { waitUntil: 'networkidle0' });
            const rulesHidden = await rulesPage.$eval('#rules-root', el => el.hidden);
            assert.equal(rulesHidden, true, 'Rules overlay must stay hidden when module is disabled');
            await rulesPage.close();
            assert.deepEqual(errors, []);
        });

        it('renders Subathon Studio (Timer Math + Poll + Rules), dynamic Rules overlay, and shared Subathon Poll overlay when enabled', async () => {
            moduleEnabled = true;
            const errors = [];

            // 1. Timers Studio -> Subathon tabs
            const studio = await browser.newPage();
            studio.on('pageerror', e => errors.push(e.message));
            await studio.setViewport({ width: 1440, height: 900 });
            await studio.goto(`${base}/editors/timers-editor.html#subathon`, { waitUntil: 'networkidle0' });
            assert.equal(await studio.$eval('#tab-btn-subathon', el => el.hidden), false);
            await studio.click('#sb-subnav-poll');
            const pollTitle = await studio.$eval('#sb-poll-title', el => el.value);
            assert.equal(pollTitle, 'Next Adventure');
            await studio.close();

            // 2. Dynamic Rules Overlay in Poll Mode (auto) & Timer Mode (?mode=timer)
            const rulesPoll = await browser.newPage();
            rulesPoll.on('pageerror', e => errors.push(e.message));
            await rulesPoll.goto(`${base}/overlays/subathon-rules.html`, { waitUntil: 'networkidle0' });
            const pollRulesText = await rulesPoll.$eval('#rules-root', el => el.textContent);
            assert.ok(pollRulesText.includes('$5.01'), 'Poll rules must show $5.01 code');
            assert.ok(pollRulesText.includes('Mario Galaxy'), 'Poll rules must show option title');
            assert.ok(pollRulesText.includes('Tier 1 / Prime Sub'), 'Poll rules must show simultaneous sub rules');
            await rulesPoll.close();

            const rulesTimer = await browser.newPage();
            rulesTimer.on('pageerror', e => errors.push(e.message));
            await rulesTimer.goto(`${base}/overlays/subathon-rules.html?mode=timer`, { waitUntil: 'networkidle0' });
            const timerRulesText = await rulesTimer.$eval('#rules-root', el => el.textContent);
            assert.ok(timerRulesText.includes('Drain Time'), 'Timer rules must show subtract-time rule');
            assert.ok(timerRulesText.includes('75%'), 'Timer rules must show active diminishing-returns badge');
            await rulesTimer.close();

            // 3. Shared Poll Overlay (?source=subathon)
            const pollOv = await browser.newPage();
            pollOv.on('pageerror', e => errors.push(e.message));
            await pollOv.goto(`${base}/overlays/poll.html?source=subathon`, { waitUntil: 'networkidle0' });
            const pollOvText = await pollOv.$eval('#poll-stage', el => el.textContent);
            assert.ok(pollOvText.includes('Next Adventure'));
            assert.ok(pollOvText.includes('$5.01'));
            assert.ok(pollOvText.includes('$15.03'));
            await pollOv.close();

            assert.deepEqual(errors, []);
        });
    });
});
