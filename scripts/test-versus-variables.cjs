'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const createVariablesStore = require('../server/services/variables');
const { createMatchupService } = require('../server/services/matchup');
const { resolveMatchupFromVariableSets } = require('../server/services/matchup-variable-sync');
const { createTwitchRoutes } = require('../server/routes/twitch');

function makeTmpDir() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'sp-versus-vars-'));
}

function seedFixtureSets(store) {
    store.upsertSet('people', {
        name: 'People',
        slotsCount: 4,
        fields: [
            { key: 'name', label: 'Name', type: 'text' },
            { key: 'pronouns', label: 'Pronouns', type: 'text' },
            { key: 'accent', label: 'Accent Color', type: 'color' }
        ],
        roster: [
            { id: 'alex', label: 'Alex', inGroup: true, values: { name: 'Alex', pronouns: 'he/him', accent: '#ef4444' } },
            { id: 'sam', label: 'Sam', inGroup: true, values: { name: 'Sam', pronouns: 'they/them', accent: '#3b82f6' } },
            { id: 'jordan', label: 'Jordan', inGroup: true, values: { name: 'Jordan', pronouns: 'she/her', accent: '#10b981' } },
            { id: 'riley', label: 'Riley', inGroup: false, values: { name: 'Riley', pronouns: 'he/they', accent: '#f59e0b' } },
            { id: 'disabled_p', label: 'Disabled', enabled: false, inGroup: true, values: { name: 'Disabled', pronouns: 'n/a', accent: '#999999' } }
        ],
        slots: ['alex', 'sam', '', '']
    });
    store.upsertSet('games', {
        name: 'Games',
        slotsCount: 0,
        fields: [{ key: 'system', label: 'System', type: 'text' }],
        roster: [
            { id: 'smw', label: 'Super Mario World', values: { system: 'SNES' } },
            { id: 'alttp', label: 'A Link to the Past', values: { system: 'SNES' } }
        ]
    });
    store.upsertSet('lineup', {
        name: 'Lineup',
        slotsCount: 2,
        slotNames: ['Now', 'Next'],
        fields: [
            { key: 'game', label: 'Game', type: 'ref', targetSet: 'games' },
            { key: 'category', label: 'Category', type: 'text' },
            { key: 'system', label: 'System', type: 'text' },
            { key: 'estimate', label: 'Estimate', type: 'text' },
            { key: 'player_1', label: 'Player 1', type: 'ref', targetSet: 'people' },
            { key: 'player_2', label: 'Player 2', type: 'ref', targetSet: 'people' },
            { key: 'player_3', label: 'Player 3', type: 'ref', targetSet: 'people' },
            { key: 'player_4', label: 'Player 4', type: 'ref', targetSet: 'people' },
            { key: 'host_1', label: 'Host 1', type: 'ref', targetSet: 'people' }
        ],
        roster: [
            {
                id: 'run_1',
                label: 'SMW 3-Way Race',
                values: {
                    game: 'smw',
                    category: '96 Exit Race',
                    system: 'SNES · Analogue Pocket',
                    estimate: '1:25:00',
                    player_1: 'alex',
                    player_2: 'sam',
                    player_3: 'jordan',
                    player_4: '',
                    host_1: 'riley'
                }
            },
            {
                id: 'run_2',
                label: 'ALTTP 1v1',
                values: {
                    game: 'alttp',
                    category: 'Any% NMG',
                    system: 'SNES',
                    estimate: '1:40:00',
                    player_1: 'sam',
                    player_2: 'riley',
                    player_3: '',
                    player_4: '',
                    host_1: 'alex'
                }
            }
        ],
        slots: ['run_1', 'run_2']
    });
}

test('resolveMatchupFromVariableSets supports linked role fields, slots, group, and all modes', () => {
    const dir = makeTmpDir();
    const store = createVariablesStore({ dataDir: dir });
    try {
        store.setModuleEnabled(true);
        seedFixtureSets(store);
        const sets = store.listSets();

        // Linked mode: Lineup Slot 1 -> player_1..4 -> People + linked game ref for Title
        const linked = resolveMatchupFromVariableSets(sets, {
            setId: 'lineup',
            mode: 'linked',
            selector: 'slot:1',
            roleFields: ['player_1', 'player_2', 'player_3', 'player_4'],
            nameField: '$label',
            tagField: 'pronouns',
            colorField: 'accent',
            titleField: 'game',
            phaseField: 'category',
            detailsField: 'system',
            estimateField: 'estimate'
        });
        assert.equal(linked.ok, true);
        assert.equal(linked.competitors.length, 3);
        assert.deepEqual(linked.competitors.map(c => c.name), ['Alex', 'Sam', 'Jordan']);
        assert.deepEqual(linked.competitors.map(c => c.tag), ['he/him', 'they/them', 'she/her']);
        assert.deepEqual(linked.competitors.map(c => c.color), ['#ef4444', '#3b82f6', '#10b981']);
        assert.equal(linked.title, 'Super Mario World');
        assert.equal(linked.phase, '96 Exit Race');
        assert.equal(linked.details, 'SNES · Analogue Pocket');
        assert.equal(linked.estimate, '1:25:00');

        // Direct slots mode on People
        const slotsRes = resolveMatchupFromVariableSets(sets, {
            setId: 'people',
            mode: 'slots',
            nameField: '$label',
            tagField: 'pronouns'
        });
        assert.equal(slotsRes.ok, true);
        assert.deepEqual(slotsRes.competitors.map(c => c.name), ['Alex', 'Sam']);

        // In-group mode skips disabled entries
        const groupRes = resolveMatchupFromVariableSets(sets, {
            setId: 'people',
            mode: 'group',
            nameField: '$label'
        });
        assert.equal(groupRes.ok, true);
        assert.deepEqual(groupRes.competitors.map(c => c.name), ['Alex', 'Sam', 'Jordan']);

        // All mode caps at 4 and skips disabled
        const allRes = resolveMatchupFromVariableSets(sets, {
            setId: 'people',
            mode: 'all',
            nameField: '$label'
        });
        assert.equal(allRes.ok, true);
        assert.deepEqual(allRes.competitors.map(c => c.name), ['Alex', 'Sam', 'Jordan', 'Riley']);
    } finally {
        store.dispose();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('Matchup Variable Set sync respects module gate, preserves manual edits/swaps, and resets scores only on lineup change when opted in', () => {
    const dir = makeTmpDir();
    let varSetsEnabled = false;
    let matchup = null;
    const store = createVariablesStore({
        dataDir: dir,
        onChange: () => matchup?.syncFromVariableSets({ reason: 'variables-change' })
    });
    matchup = createMatchupService({
        dataDir: dir,
        getVariableSets: () => (varSetsEnabled ? store.listSets() : []),
        isVariableSetsEnabled: () => varSetsEnabled
    });

    try {
        store.setModuleEnabled(true);
        seedFixtureSets(store);

        // 1. Disabled module blocks configuration and leaves matchup untouched
        assert.equal(matchup.getVariableSource().variableSetsEnabled, false);
        assert.equal(matchup.getVariableSource().preview, null);
        assert.throws(() => matchup.setVariableSource({ setId: 'lineup', enabled: true }), /disabled/i);
        assert.equal(matchup.syncFromVariableSets({ force: true }).disabled, true);

        // 2. Enable Variable Sets and bind Lineup -> People with Live Follow
        varSetsEnabled = true;
        const cfgRes = matchup.setVariableSource({
            enabled: true,
            setId: 'lineup',
            mode: 'linked',
            selector: 'slot:1',
            roleFields: ['player_1', 'player_2', 'player_3', 'player_4'],
            nameField: '$label',
            tagField: 'pronouns',
            colorField: 'accent',
            titleField: 'game',
            phaseField: 'category',
            detailsField: 'system',
            estimateField: 'estimate',
            autoCount: true,
            resetOnLineupChange: false
        });
        assert.equal(cfgRes.sync.synced, true);
        assert.equal(cfgRes.matchup.competitorCount, 3);
        assert.deepEqual(cfgRes.matchup.competitors.map(c => c.name), ['Alex', 'Sam', 'Jordan']);
        assert.equal(cfgRes.matchup.title, 'Super Mario World');
        assert.equal(cfgRes.matchup.clock.estimate, '1:25:00');
        assert.equal(matchup.getField('variable_follow'), 'true');
        assert.equal(matchup.getField('variable_set'), 'lineup');

        // 3. Score points + swap sides + make manual tweak; unrelated variable changes must NOT overwrite them
        matchup.updateScore(0, { score: 2 });
        matchup.swapSides();
        assert.deepEqual(matchup.getMatchup().competitors.map(c => c.name), ['Sam', 'Alex', 'Jordan']);
        store.set('unrelated_var', 'hello');
        assert.deepEqual(matchup.getMatchup().competitors.map(c => c.name), ['Sam', 'Alex', 'Jordan']);
        assert.equal(matchup.getMatchup().competitors[1].score, 2);

        // 4. Editing a person's pronouns in People updates live WITHOUT resetting scores even with resetOnLineupChange: true
        matchup.setVariableSource({ resetOnLineupChange: true });
        matchup.setClockMode({ mode: 'race', enabled: true });
        matchup.startAllRace();
        matchup.finishCompetitorRace(0);
        assert.equal(matchup.getMatchup().competitors[0].timer.finished, true);

        store.mutateEntry('people', 'set', { entry: 'alex', field: 'pronouns', value: 'he/they' });
        const afterPronounEdit = matchup.getMatchup();
        assert.equal(afterPronounEdit.competitors[0].name, 'Alex');
        assert.equal(afterPronounEdit.competitors[0].tag, 'he/they');
        assert.equal(afterPronounEdit.competitors[1].score, 2, 'Typo/pronoun edit on same lineup must not reset scores');
        assert.equal(afterPronounEdit.competitors[0].timer.finished, true, 'Typo/pronoun edit must not reset race timer');

        // 5. Switching Lineup Slot 1 to run_2 changes the lineup -> auto-adjusts count to 2 AND resets scores/race timers
        store.assignSetSlot('lineup', 1, 'run_2');
        const afterRunSwitch = matchup.getMatchup();
        assert.equal(afterRunSwitch.competitorCount, 2);
        assert.deepEqual(afterRunSwitch.competitors.map(c => c.name), ['Sam', 'Riley']);
        assert.equal(afterRunSwitch.title, 'A Link to the Past');
        assert.equal(afterRunSwitch.phase, 'Any% NMG');
        assert.equal(afterRunSwitch.clock.estimate, '1:40:00');
        assert.deepEqual(afterRunSwitch.competitors.map(c => c.score), [0, 0]);
        assert.equal(afterRunSwitch.competitors[0].timer.finished, false);
        assert.equal(afterRunSwitch.clock.isRunning, false);
    } finally {
        matchup.destroy();
        store.dispose();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('Versus Variable Set HTTP endpoints and Studio UI stay hidden when disabled and work end-to-end when enabled', async () => {
    const puppeteer = (await import('puppeteer')).default;
    const dir = makeTmpDir();
    let varSetsEnabled = false;
    let matchup = null;
    const store = createVariablesStore({
        dataDir: dir,
        onChange: () => matchup?.syncFromVariableSets({ reason: 'variables-change' })
    });
    matchup = createMatchupService({
        dataDir: dir,
        getVariableSets: () => (varSetsEnabled ? store.listSets() : []),
        isVariableSetsEnabled: () => varSetsEnabled
    });
    store.setModuleEnabled(true);
    seedFixtureSets(store);

    const handleTwitchRoutes = createTwitchRoutes({
        twitchService: { getEventSubStatus: () => ({}), getTokenScopes: () => [] },
        matchupService: matchup
    });
    const publicRoot = path.resolve(__dirname, '../public');
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://fixture');
        const pathname = url.pathname;
        if (pathname.startsWith('/api/matchup')) {
            await handleTwitchRoutes(req, res, url, pathname);
            return;
        }
        if (pathname.startsWith('/api/variables')) {
            store.setModuleEnabled(varSetsEnabled);
            await store.handleApi(req, res, pathname, async request => {
                const chunks = [];
                for await (const chunk of request) chunks.push(chunk);
                return Buffer.concat(chunks).toString();
            });
            return;
        }
        if (pathname.startsWith('/api/')) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(pathname === '/api/status' ? { modules: { promoCreator: false } } : { status: 'ok', tournament: null, presets: [], drafts: [], history: [] }));
            return;
        }
        const mapped = pathname === '/versus.html' ? '/tools/versus.html' : pathname;
        const file = path.resolve(publicRoot, `.${mapped}`);
        const contentType = pathname.endsWith('.js') ? 'text/javascript' : pathname.endsWith('.css') ? 'text/css' : 'text/html';
        res.writeHead(200, { 'Content-Type': contentType });
        res.end(file.startsWith(`${publicRoot}${path.sep}`) && fs.existsSync(file) && fs.statSync(file).isFile() ? fs.readFileSync(file) : '');
    });

    let browser;
    try {
        await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
        const origin = `http://127.0.0.1:${server.address().port}`;

        // API gate check while disabled
        const disabledPost = await fetch(`${origin}/api/matchup/variable-source`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ setId: 'lineup', enabled: true })
        });
        assert.equal(disabledPost.status, 403);
        const disabledSync = await fetch(`${origin}/api/matchup/variable-source/sync`);
        assert.equal(disabledSync.status, 403);

        browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
        const page = await browser.newPage();
        const errors = [];
        page.on('pageerror', err => errors.push(err.message));
        await page.evaluateOnNewDocument(() => {
            window.WebSocket = class extends window.EventTarget {};
        });
        await page.setRequestInterception(true);
        page.on('request', req => (req.url().startsWith(origin) || req.url().startsWith('data:') ? req.continue() : req.abort()));

        // 1. Disabled mode: all Variable Set UI must remain hidden
        await page.goto(`${origin}/versus.html`);
        await page.waitForSelector('#matchup-competitors-grid .matchup-competitor-card');
        const hiddenState = await page.evaluate(() => ({
            panelHidden: document.querySelector('#matchup-varset-panel')?.hidden,
            tourneyBtnHidden: document.querySelector('#btn-tourney-import-varset')?.hidden,
            cardPickBtns: document.querySelectorAll('.vs-var-pick-btn').length
        }));
        assert.deepEqual(hiddenState, { panelHidden: true, tourneyBtnHidden: true, cardPickBtns: 0 });

        // 2. Enabled mode: panel, per-card picker, sync, follow, and tournament import modal all work
        varSetsEnabled = true;
        await page.reload();
        await page.waitForFunction(() => document.querySelector('#matchup-varset-panel')?.hidden === false);
        assert.equal(await page.$eval('#btn-tourney-import-varset', el => el.hidden), false);
        assert.ok((await page.$$('.vs-var-pick-btn')).length >= 2);

        await page.click('#matchup-varset-panel > summary');
        await page.waitForSelector('#vs-var-set');
        await page.select('#vs-var-set', 'lineup');
        await page.waitForSelector('#btn-vs-var-sync');
        await page.click('#btn-vs-var-sync');
        await page.waitForFunction(() => document.querySelectorAll('#matchup-competitors-grid .matchup-competitor-card').length === 3);
        const syncedNames = await page.evaluate(() => [0, 1, 2].map(i => document.querySelector(`#matchup-comp-name-${i}`)?.value));
        assert.deepEqual(syncedNames, ['Alex', 'Sam', 'Jordan']);

        // Companion GET follow toggle endpoint
        const followOn = await (await fetch(`${origin}/api/matchup/variable-source/follow?enabled=1`)).json();
        assert.equal(followOn.variableSource.enabled, true);

        // Per-card quick picker popover
        await page.click('.vs-var-pick-btn');
        await page.waitForSelector('.vs-var-popover [data-vs-pick-entry="riley"]');
        await page.click('.vs-var-popover [data-vs-pick-entry="riley"]');
        await page.waitForFunction(() => document.querySelector('#matchup-comp-name-0')?.value === 'Riley');

        // Tournament tab -> From Variable Set modal
        await page.click('#tab-btn-tourney');
        await page.waitForSelector('#btn-tourney-import-varset');
        await page.click('#btn-tourney-import-varset');
        await page.waitForSelector('.vs-var-modal [data-vt-apply]');
        await page.click('.vs-var-modal [data-vt-apply]');
        await page.waitForFunction(() => !document.querySelector('.vs-var-modal'));
        const tourneyText = await page.$eval('#tourney-entrants-text', el => el.value);
        assert.match(tourneyText, /Alex \[he\/him\]/);
        assert.match(tourneyText, /Sam \[they\/them\]/);
        assert.deepEqual(errors, []);
    } finally {
        if (browser) await browser.close();
        server.close();
        matchup.destroy();
        store.dispose();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
