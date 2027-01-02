const assert = require('node:assert/strict');
const http = require('node:http');
const { test } = require('node:test');
const { createOverlayRoutes } = require('../server/routes/overlays');
const { duplicateRandomizerPreset } = require('../server/services/overlays');

test('randomizer scale stays URL-only and Companion inherits Studio settings', async t => {
    const broadcasts = [];
    let presets = [{ id: 'p1', name: 'Dinner', choices: ['Pizza', 'Sushi'], eliminated: [] }];
    let randomizerStatus = {
        lastMode: 'wheel',
        lastDuration: 6,
        lastWinner: '',
        lastPreset: null,
        remaining: 2,
        removed: 0,
        elimination: false,
        at: null
    };
    const handler = createOverlayRoutes({
        broadcastToOverlays: (type, payload) => broadcasts.push({ type, payload }),
        loadRandomizerButtonPresets: () => [{ id: 'games', phrases: ['Pick a game', 'Choose one'] }],
        loadRandomizerPresets: () => presets,
        saveRandomizerPresets: (next) => { presets = next; return true; },
        overlayService: {
            getRandomizerStatus: () => randomizerStatus,
            setRandomizerStatus: (next) => { randomizerStatus = { ...randomizerStatus, ...next }; }
        }
    });
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://localhost');
        if (!await handler(req, res, url, url.pathname)) {
            res.writeHead(404);
            res.end();
        }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    const origin = `http://127.0.0.1:${server.address().port}`;

    const invalidState = await fetch(`${origin}/api/randomizer/state`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
    });
    assert.equal(invalidState.status, 400);

    const studioState = {
        preset: 'studio-state',
        choices: ['State Harbor', 'State Meadow'],
        mode: 'wheel',
        suspense: 'normal',
        duration: 7,
        autohide: 15,
        showButton: true,
        buttonPreset: 'chaos',
        buttonPhrases: ['Persisted Studio phrase']
    };
    const stateSaved = await fetch(`${origin}/api/randomizer/state`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(studioState)
    });
    assert.equal(stateSaved.status, 200);

    const restored = await fetch(`${origin}/api/randomizer/spin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inheritStudioSettings: true })
    });
    assert.equal(restored.status, 200);
    assert.equal(broadcasts[0].payload.mode, 'wheel');
    assert.equal(broadcasts[0].payload.duration, 7);
    assert.equal(broadcasts[0].payload.autohide, 15);
    assert.equal(broadcasts[0].payload.showButton, true);
    assert.deepEqual(broadcasts[0].payload.buttonPhrases, ['Persisted Studio phrase']);

    const studioSettings = {
        preset: 'studio-choice',
        choices: ['Fictional Harbor', 'Fictional Meadow'],
        mode: 'deck',
        suspense: 'tricky',
        duration: 10,
        autohide: 0,
        showButton: true,
        buttonPreset: 'chaos',
        buttonPhrases: ['Studio phrase'],
        winnerHeader: 'Studio title',
        winnerSub: 'Studio phrase'
    };
    const withoutQuery = await fetch(`${origin}/api/randomizer/spin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...studioSettings, scale: '2' })
    });
    assert.equal(withoutQuery.status, 200);
    assert.equal(broadcasts[1].type, 'randomizer-spin');
    assert.equal(broadcasts[1].payload.duration, 10);
    assert.equal(broadcasts[1].payload.autohide, 0, 'zero keeps the winner visible indefinitely');
    assert.equal(broadcasts[1].payload.mode, 'deck');
    assert.equal(broadcasts[1].payload.scale, '');

    const inherited = await fetch(`${origin}/api/randomizer/spin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inheritStudioSettings: true })
    });
    assert.equal(inherited.status, 200);
    assert.equal(broadcasts[2].payload.duration, 10);
    assert.equal(broadcasts[2].payload.autohide, 0);
    assert.equal(broadcasts[2].payload.showButton, true, 'an inherited Companion spin retains Studio button visibility');
    assert.deepEqual(broadcasts[2].payload.buttonPhrases, ['Studio phrase']);
    assert.equal(broadcasts[2].payload.scale, '');
    assert.equal(broadcasts[2].payload.preset, 'studio-choice');

    const withQuery = await fetch(`${origin}/api/randomizer/spin?scale=1.25`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            inheritStudioSettings: true,
            buttonPreset: 'games',
            showButton: false,
            mode: 'wheel'
        })
    });
    assert.equal(withQuery.status, 200);
    assert.equal(broadcasts[3].payload.scale, '1.25');
    assert.equal(broadcasts[3].payload.showButton, false);
    assert.equal(broadcasts[3].payload.mode, 'wheel');
    assert.deepEqual(broadcasts[3].payload.buttonPhrases, ['Pick a game', 'Choose one']);

    const staticButton = await fetch(`${origin}/api/randomizer/spin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            inheritStudioSettings: true,
            buttonPreset: 'static',
            buttonText: 'Spin now'
        })
    });
    assert.equal(staticButton.status, 200);
    assert.equal(broadcasts[4].payload.buttonPreset, 'static');
    assert.equal(broadcasts[4].payload.buttonText, 'Spin now');

    const statusRes = await fetch(`${origin}/api/randomizer/status`);
    assert.equal(statusRes.status, 200);
    const statusJson = await statusRes.json();
    assert.equal(statusJson.presetCount, 1);
    assert.equal(statusJson.hasStudioState, true);
    assert.equal(statusJson.studioPreset, 'studio-choice');
    assert.equal(statusJson.lastMode, 'deck');

    const triggerRes = await fetch(`${origin}/api/randomizer/trigger?inheritStudioSettings=true&buttonText=Go`);
    assert.equal(triggerRes.status, 200);
    assert.equal(broadcasts[5].type, 'randomizer-spin');
    assert.equal(broadcasts[5].payload.preset, 'studio-choice');
    assert.equal(broadcasts[5].payload.buttonText, 'Go');

    const elimOut = await fetch(`${origin}/api/randomizer/presets/p1/eliminated?choice=Pizza&out=1`);
    assert.equal(elimOut.status, 200);
    const elimOutJson = await elimOut.json();
    assert.deepEqual(elimOutJson.preset.eliminated, ['Pizza']);

    const elimIn = await fetch(`${origin}/api/randomizer/presets/p1/eliminated?choice=Pizza&out=0`);
    assert.equal(elimIn.status, 200);
    const elimInJson = await elimIn.json();
    assert.deepEqual(elimInJson.preset.eliminated, []);
});

test('randomizer preset POST deletes remove the requested preset', async t => {
    const stores = Object.fromEntries(['', 'Button', 'Quote'].map(kind => [kind, [{ id: 'keep' }, { id: 'drop' }]]));
    const deps = { broadcastToOverlays() {}, overlayService: {} };
    for (const kind of Object.keys(stores)) {
        deps[`loadRandomizer${kind}Presets`] = () => stores[kind];
        deps[`saveRandomizer${kind}Presets`] = next => { stores[kind] = next; return true; };
    }
    const handler = createOverlayRoutes(deps);
    const server = http.createServer((req, res) => {
        const url = new URL(req.url, 'http://localhost');
        return handler(req, res, url, url.pathname);
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    for (const [kind, route] of [['', 'presets'], ['Button', 'button-presets'], ['Quote', 'quote-presets']]) {
        const response = await fetch(`http://127.0.0.1:${server.address().port}/api/randomizer/${route}/delete`, { method: 'POST', body: JSON.stringify({ id: 'drop' }) });
        assert.equal(response.status, 200);
        assert.deepEqual(stores[kind], [{ id: 'keep' }], route);
    }
});

test('duplicating a randomizer preset keeps settings and starts with clean history', async t => {
    const source = {
        id: 'harbor', name: 'Harbor Night', choices: ['Pier', 'Dock'], weightMode: 'momentum',
        weights: { Pier: 4, Dock: 1 }, weightSettings: { step: 3, max: 30, base: 2 }, eliminationMode: true, historyLimit: 25,
        winnerHeader: 'Ahoy', eliminated: ['Dock'], spinHistory: [{ winner: 'Dock', at: 1 }],
        choiceStats: { Pier: { picks: 2, unpickedSpins: 5, effectiveWeight: 9 } }
    };
    let presets = [source, { id: 'last', name: 'Last', choices: ['A'] }];
    let canSave = true;
    const original = globalThis.structuredClone(source);
    const handler = createOverlayRoutes({
        broadcastToOverlays: () => {},
        loadRandomizerPresets: () => globalThis.structuredClone(presets),
        saveRandomizerPresets: next => { if (canSave) presets = next; return canSave; },
        overlayService: { duplicateRandomizerPreset }
    });
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://localhost');
        if (!await handler(req, res, url, url.pathname)) {
            res.writeHead(404);
            res.end();
        }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    const duplicate = async (id, method) => {
        const res = await fetch(`http://127.0.0.1:${server.address().port}/api/randomizer/presets/${id}/duplicate`, { method });
        return { status: res.status, body: await res.json() };
    };

    const first = await duplicate('harbor', 'POST');
    assert.equal(first.status, 200);
    const copy = first.body.preset;
    assert.equal(copy.name, 'Harbor Night (Copy)');
    for (const key of ['choices', 'weightMode', 'weights', 'weightSettings', 'eliminationMode', 'historyLimit', 'winnerHeader']) {
        assert.deepEqual(copy[key], source[key], key);
    }
    assert.deepEqual([copy.eliminated, copy.spinHistory, copy.choiceStats], [[], [], {}]);
    assert.deepEqual(presets[0], original);
    assert.deepEqual(presets.map(p => p.id), ['harbor', copy.id, 'last']);

    const second = await duplicate(copy.id, 'GET');
    assert.equal(second.body.preset.name, 'Harbor Night (Copy 2)');
    assert.equal(new Set(presets.map(p => p.id)).size, 4);

    assert.equal((await duplicate('missing', 'GET')).status, 404);
    canSave = false;
    assert.equal((await duplicate('harbor', 'POST')).status, 500);
});
