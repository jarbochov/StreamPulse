const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { performance } = require('node:perf_hooks');
const { spawnSync } = require('node:child_process');
const createBridge = require('../server/services/obs-layout-fades');
const buildFadeLua = require('../server/services/obs-layout-fade-lua');
const createMotion = require('../server/services/obs-layout-motion');
const createLayout = require('../server/services/obs-layout');
const createStateRoutes = require('../server/routes/obs-layout-states');
const createLayoutRoutes = require('../server/routes/obs-layout');
const { normalizeSourceState } = require('../server/services/obs-source-states');

const target = { sceneName: 'Fictional Stage', containerName: 'Fictional Stage', sourceName: 'Demo Camera', sourceUuid: 'demo-source-uuid', sceneItemId: 11 };
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const fixtureDirs = new Set();
after(() => {
    for (const dir of fixtureDirs) fs.rmSync(dir, { recursive: true, force: true });
});
function fixture() {
    const dir = fs.mkdtempSync(path.join(process.cwd(), '.obs-fade-test-'));
    fixtureDirs.add(dir);
    return dir;
}
function mockObs() {
    const writes = [];
    return {
        writes, getStatus: () => ({ connected: true }),
        async callRequest(type, data) {
            if (type === 'GetSceneItemList') return { sceneItems: [{ ...target, sceneItemEnabled: true }] };
            if (type === 'GetSceneItemTransform') return { sceneItemTransform: { positionX: 10, cropLeft: 21, cropTop: 13 } };
            if (type === 'GetSceneItemEnabled') return { sceneItemEnabled: true };
            writes.push({ type, data });
            return {};
        }
    };
}
function helperFixture(t, { onCommand, capabilities = {}, ...options } = {}) {
    const responsePath = path.join(fixture(t), 'response.json');
    let bridge;
    const publications = [];
    const reply = (snapshot, results = [], overrides = {}) => fs.writeFileSync(responsePath, JSON.stringify({
        ...snapshot, helperId: 'fictional-helper-instance', probe: snapshot.probe, available: true, reason: '', results, ...overrides
    }));
    bridge = createBridge({
        responsePath, timeoutMs: 120, commandTimeoutMs: 180, ...options,
        publish() {
            const snapshot = bridge.snapshot();
            if (!snapshot) return;
            publications.push(snapshot);
            if (snapshot.probe) reply(snapshot, [], capabilities);
            if (snapshot.commands.length) onCommand?.(snapshot, reply, responsePath);
        }
    });
    t.after(() => bridge.dispose());
    return { bridge, publications, responsePath, reply };
}

test('independent source states persist Fade without enabling Move+Fade', () => {
    const raw = { ...target, name: 'Fictional Closeup', transitionType: 'fade', transform: { positionX: 125, cropLeft: 5 } };
    assert.equal(normalizeSourceState(raw).transitionType, 'fade');
    assert.equal(normalizeSourceState({ ...raw, transitionType: 'move-fade' }).transitionType, 'move');
});

test('directional bridge gates old helpers and publishes target and phase settings before completion callbacks', async t => {
    const old = helperFixture(t);
    const layoutMorph = { order: 'move-aspect', aspectDurationMs: 600, aspect: { ratio: '16:9', anchor: 'c' } };
    await assert.rejects(old.bridge.animate({ ...target, to: {} }, { layoutMorph }, () => true), /updated OBS Lua helper/);
    assert.equal(old.bridge.snapshot(), undefined);
    let started = false, finished = false;
    const { bridge, publications } = helperFixture(t, { capabilities: { layoutMorph: true }, onCommand(snapshot, reply) {
        assert.equal(started, true);
        reply(snapshot, snapshot.commands.map(cmd => ({ id: cmd.id, cancelled: true, aspect: { ratio: 'custom', customW: 1400, customH: 1080 } })));
    } });
    const result = await bridge.animate({ ...target, to: { positionX: 50 }, targetVisible: true }, {
        durationMs: 300, easing: 'ease-in-out', pathType: 'elbow-vh',
        layoutMorph: { ...layoutMorph, onStart() { started = true; }, onFinish(result) {
            finished = true; assert.equal(result.aspect.customW, 1400);
        } }
    }, () => true);
    assert.equal(result.cancelled, true);
    assert.equal(finished, true);
    const command = publications.find(snapshot => snapshot.commands.length).commands[0];
    assert.equal(command.mode, 'layout_morph');
    assert.equal(command.order, 'move-aspect');
    assert.equal(command.durationMs, 300);
    assert.equal(command.aspectDurationMs, 600);
    assert.equal(command.aspect.targetRatio, 16 / 9);
    assert.equal(command.pathType, 'elbow-vh');
    assert.equal(bridge.snapshot(), undefined);
});

test('a visibility change after directional preflight still applies Aspect before native Show', async () => {
    const obs = mockObs(), events = [];
    const call = obs.callRequest;
    obs.callRequest = async (type, data) => {
        if (type === 'GetSceneItemEnabled') return { sceneItemEnabled: false };
        if (type === 'SetSceneItemEnabled') events.push('show');
        return call(type, data);
    };
    const engine = createMotion({ obsService: obs, itemFade() { assert.fail('hidden entrance must not start directional movement'); } });
    await engine.animate([{ ...target, targetVisible: true, to: { positionX: 100 },
        layoutMorph: { onVisibilityChange() { events.push('aspect'); } } }], { layoutRecall: true });
    assert.deepEqual(events, ['aspect', 'show']);
});

test('direction API preserves independent reverse rules and recalls preflight before changes with cancellation fencing', async t => {
    const service = createLayout({ dataDir: fixture(t) }), obs = mockObs();
    t.after(() => service.dispose());
    const request = obs.callRequest;
    obs.callRequest = async (type, data) => type === 'GetSourceFilterList'
        ? { filters: [{ filterName: 'StreamPulse Aspect', filterKind: 'streampulse_aspect_filter', filterEnabled: true }] }
        : request(type, data);
    const item = { ...target, visible: true, transform: { positionX: 100 }, aspect: { ratio: '16:9', anchor: 'c' } };
    const origin = service.saveLayout({ id: 'origin', sceneName: target.sceneName, pathType: 'elbow-hv', items: [{ ...item, aspect: { ratio: '1:1' } }] }).layout;
    const dest = service.saveLayout({ id: 'dest', sceneName: target.sceneName, durationMs: 300, pathType: 'direct', items: [item] }).layout;
    service.setActiveLayoutForScene(target.sceneName, origin.id);
    service.setSourceAspect(target.sourceName, { ratio: '1:1' });
    let helperAvailable = true, manualEdit = false;
    const nativeCalls = [];
    const route = createLayoutRoutes({ obsService: obs, isObsLayoutEnabled: () => true, obsLayoutService: {
        ...service,
        getItemFadeCapability: async () => ({ available: true, layoutMorph: helperAvailable }),
        animateItemFade: async (entry, options) => {
            nativeCalls.push({ entry, options });
            options.layoutMorph.onStart();
            if (manualEdit) service.setSourceAspect(target.sourceName, { ratio: '16:9', zoom: 2 });
            options.layoutMorph.onFinish({ cancelled: true, aspect: { ratio: 'custom', customW: 1400, customH: 1080 } });
            return { cancelled: true };
        }
    } });
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://fixture');
        await route(req, res, url, url.pathname);
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    const base = `http://127.0.0.1:${server.address().port}/api/obs-layout`;
    const forward = await fetch(`${base}/layouts/transition`, { method: 'POST', body: JSON.stringify({
        id: dest.id, fromLayoutId: origin.id, order: 'aspect-move', aspectDurationMs: 200
    }) });
    assert.equal(forward.status, 200);
    assert.equal((await fetch(`${base}/layouts/transition?id=origin&fromLayoutId=dest&order=move-aspect&aspectDurationMs=600`)).status, 200);
    assert.equal(service.getState().layouts.find(l => l.id === dest.id).transitions[0].order, 'aspect-move');
    assert.equal(service.getState().layouts.find(l => l.id === origin.id).transitions[0].order, 'move-aspect');
    assert.deepEqual(obs.writes, [], 'editing rules must not mutate OBS');
    assert.equal((await fetch(`${base}/layouts/transition?id=dest&fromLayoutId=dest&order=together`)).status, 400);
    assert.equal((await fetch(`${base}/layouts/apply?id=dest`)).status, 200);
    assert.equal(nativeCalls.length, 1);
    assert.equal(nativeCalls[0].options.layoutMorph.order, 'aspect-move');
    assert.equal(nativeCalls[0].options.pathType, 'direct');
    assert.ok(!nativeCalls[0].entry.motion?.pathType, 'explicit direction must not inherit reverse elbow');
    assert.equal(service.getState().sources[target.sourceName].customW, 1400, 'interruption persists the actual partial Aspect');
    assert.equal(service.getState().activeLayoutsByScene[target.sceneName].id, origin.id);
    manualEdit = true;
    await fetch(`${base}/layouts/apply?id=dest`);
    assert.equal(service.getState().sources[target.sourceName].zoom, 2, 'old job cannot overwrite a newer manual Aspect request');
    helperAvailable = false;
    const before = JSON.stringify(service.getState().sources), writes = obs.writes.length;
    const rejected = await fetch(`${base}/layouts/apply?id=dest`);
    assert.equal(rejected.status, 400);
    assert.match((await rejected.json()).error, /updated streampulse-aspect/);
    assert.equal(obs.writes.length, writes);
    assert.equal(JSON.stringify(service.getState().sources), before);
    assert.equal((await fetch(`${base}/layouts/transition?id=dest&fromLayoutId=origin&remove=1`)).status, 200);
    assert.equal((await fetch(`${base}/layouts/apply?id=dest&durationMs=0`)).status, 200, 'default behavior does not require the new helper');
    assert.equal(nativeCalls.length, 2);
});

test('layout visibility uses native Show/Hide without moving outgoing items or fading shared sources', async () => {
    const obs = mockObs();
    let enabled = true;
    const request = obs.callRequest.bind(obs);
    obs.callRequest = async (type, data) => {
        if (type === 'GetSceneItemEnabled') return { sceneItemEnabled: enabled };
        if (type === 'SetSceneItemEnabled') enabled = data.sceneItemEnabled;
        return request(type, data);
    };
    const engine = createMotion({ obsService: obs });
    const entry = { ...target, targetVisible: false, to: { positionX: 400, scaleX: 0.5 } };
    await engine.animate([entry], { layoutRecall: true, transitionType: 'move', durationMs: 40 });
    assert.deepEqual(obs.writes.map(write => write.type), ['SetSceneItemEnabled'], 'hide must start in place, not move/fade first');
    obs.writes.length = 0;
    await engine.animate([entry], { layoutRecall: true, transitionType: 'move-fade', durationMs: 40 });
    assert.deepEqual(obs.writes, [], 'an already-hidden item must not animate or touch a shared source filter');
    await engine.animate([{ ...entry, targetVisible: true }], { layoutRecall: true, transitionType: 'move', durationMs: 40 });
    assert.deepEqual(obs.writes.map(write => write.type), ['SetSceneItemTransform', 'SetSceneItemEnabled']);
    assert.deepEqual(obs.writes[0].data.sceneItemTransform, entry.to, 'set the destination while hidden before native Show starts');
});

test('layout recalls hide omitted previous items by physical identity, leaving unmanaged siblings alone', async t => {
    const service = createLayout({ dataDir: fixture(t) });
    t.after(() => service.dispose());
    const obs = mockObs();
    const request = obs.callRequest.bind(obs);
    let outgoingReadAt, outgoingHiddenAt;
    obs.callRequest = async (type, data) => {
        if (type === 'GetSceneItemEnabled' && data.sceneItemId === 11) outgoingReadAt = performance.now();
        if (type === 'SetSceneItemEnabled' && data.sceneItemId === 11 && !data.sceneItemEnabled) outgoingHiddenAt = performance.now();
        return type === 'GetSceneItemList' ? { sceneItems: [
            { ...target, sceneItemEnabled: true },
            { ...target, sceneItemId: 12, sceneItemEnabled: true },
            { ...target, sceneItemId: 13, sourceName: 'Unmanaged Demo Layer', sceneItemEnabled: true }
        ] } : request(type, data);
    };
    const origin = service.saveLayout({
        name: 'Fictional Two Camera', sceneName: target.sceneName,
        items: [target, { ...target, sceneItemId: 12 }, { ...target, sceneItemId: 99 }, {
            ...target, containerName: 'Deleted Fictional Group', sceneItemId: 88
        }].map(item => ({
            ...item, visible: true, transform: { positionX: 10 }, motion: { pathType: 'arc-up', delayMs: 1000 }
        }))
    }).layout;
    const destination = service.saveLayout({
        name: 'Fictional Single Camera', sceneName: target.sceneName, durationMs: 0,
        items: [{ ...target, sceneItemId: 12, visible: true, transform: { positionX: 100 } }]
    }).layout;
    service.setActiveLayoutForScene(target.sceneName, origin.id);
    const route = createLayoutRoutes({ obsLayoutService: service, obsService: obs, isObsLayoutEnabled: () => true });
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://fixture');
        await route(req, res, url, url.pathname);
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/obs-layout/layouts/apply?id=${destination.id}`);
    assert.equal(response.status, 200);
    assert.ok(outgoingHiddenAt - outgoingReadAt < 900, 'omitted outgoing items must not inherit the previous entrance delay');
    assert.deepEqual(obs.writes.filter(write => write.type === 'SetSceneItemEnabled' && !write.data.sceneItemEnabled)
        .map(write => write.data.sceneItemId), [11], 'hide only the omitted physical item, not another use of the same source');
    assert.ok(obs.writes.every(write => write.data.sceneItemId !== 13), 'items never managed by the previous layout remain untouched');
    assert.ok(obs.writes.every(write => ![88, 99].includes(write.data.sceneItemId)), 'deleted outgoing items and groups are safely ignored');
    assert.ok(obs.writes.every(write => !write.type.includes('SourceFilter')), 'native Hide must not create source-global fades');
    assert.deepEqual(service.getState().layouts.find(layout => layout.id === destination.id).items.map(item => item.sceneItemId), [12], 'recalls must not rewrite saved layouts');
});

test('a delayed native layout entrance stays hidden and cancels without stale movement or visibility writes', async () => {
    const obs = mockObs();
    const request = obs.callRequest.bind(obs);
    obs.callRequest = async (type, data) => type === 'GetSceneItemEnabled'
        ? { sceneItemEnabled: false } : request(type, data);
    const engine = createMotion({ obsService: obs });
    const pending = engine.animate([{
        ...target, targetVisible: true, to: { positionX: 400 }, motion: { delayMs: 1000 }
    }], { layoutRecall: true, transitionType: 'move', durationMs: 450 });
    await delay(5);
    assert.deepEqual(obs.writes, [], 'an incoming source must stay disabled during its saved entrance delay');
    const cancelled = engine.animate([{ ...target, targetVisible: false, to: {} }], { layoutRecall: true });
    assert.equal((await pending).cancelled, true);
    assert.equal((await cancelled).cancelled, false);
    assert.deepEqual(obs.writes, [], 'superseding a delayed entrance must not reveal or move the item later');
    assert.equal(engine.isActive(target), false);
});

test('canvas-edge visibility rules dispatch item-local motion only for visibility changes', async () => {
    const calls = [];
    let visible = false;
    const obs = mockObs();
    const request = obs.callRequest.bind(obs);
    obs.callRequest = async (type, data) => type === 'GetSceneItemEnabled' ? { sceneItemEnabled: visible } : request(type, data);
    const engine = createMotion({ obsService: obs, itemFade: async (entry, options) => { calls.push({ entry, options }); return { cancelled: false }; } });
    const visibilityTransition = { scope: 'layout', showKind: 'canvas_slide', showDir: 'right', showDurationMs: 650, showEasing: 'ease-out', hideKind: 'slide_transition', hideDir: 'down', hideDurationMs: 250 };
    const entry = { ...target, visibilityTransition, targetVisible: true, to: { positionX: 400 } };
    await engine.animate([entry], { durationMs: 0 });
    assert.equal(calls[0].options.visibilityMotion.mode, 'canvas_slide');
    assert.equal(calls[0].options.visibilityMotion.direction, 'left', 'show directions describe movement; edge direction describes the starting canvas edge');
    assert.equal(calls[0].options.durationMs, 650, 'visibility duration is independent of normal layout movement');
    assert.equal(obs.writes.length, 0, 'Lua owns canvas-edge motion; no shared filters or per-frame HTTP writes');
    visible = true;
    await engine.animate([{ ...entry, targetVisible: false }], { durationMs: 0 });
    assert.equal(calls[1].options.visibilityMotion.mode, 'native_visibility', 'mixed native/canvas configurations retain the selected native effect');
    assert.equal(calls[1].options.visibilityMotion.nativeKind, 'slide_transition');
    await engine.animate([entry], { durationMs: 0 });
    assert.equal(calls.length, 2, 'items visible in both layouts move normally without replaying entrances');
    assert.ok(obs.writes.some(write => write.type === 'SetSceneItemTransform'));
});

test('layout API persists canvas-edge options, forwards item identity and rejects a missing helper before mutation', async t => {
    const service = createLayout({ dataDir: fixture(t) });
    t.after(() => service.dispose());
    const commands = [];
    let available = true;
    const apiService = {
        ...service,
        getItemFadeCapability: async () => ({ available, reason: 'Fictional helper is unavailable' }),
        animateItemFade: async (entry, options) => { commands.push({ entry, options }); return { cancelled: false }; }
    };
    const obs = mockObs();
    const route = createLayoutRoutes({ obsLayoutService: apiService, obsService: obs, isObsLayoutEnabled: () => true });
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://fixture');
        await route(req, res, url, url.pathname);
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    const base = `http://127.0.0.1:${server.address().port}/api/obs-layout`;
    const definition = {
        id: 'edge-layout', name: 'Fictional Edge Layout', sceneName: target.sceneName,
        items: [{ ...target, visible: false, transform: { positionX: 400 }, itemTransition: {
            scope: 'layout', showKind: 'canvas_slide', showDir: 'right', showDurationMs: 650, showEasing: 'linear',
            hideKind: 'canvas_slide', hideDir: 'right', hideDurationMs: 350, hideEasing: 'ease-in'
        } }]
    };
    const saved = await (await fetch(base + '/layouts', { method: 'POST', body: JSON.stringify(definition) })).json();
    assert.equal(saved.layout.items[0].itemTransition.hideEasing, 'ease-in');
    const applied = await (await fetch(base + '/layouts/apply?id=edge-layout')).json();
    assert.equal(applied.applied, 'edge-layout');
    assert.equal(commands[0].entry.sourceUuid, target.sourceUuid);
    assert.equal(commands[0].options.visibilityMotion.mode, 'canvas_slide');
    assert.equal(commands[0].options.durationMs, 350);
    assert.deepEqual(service.getState().itemTransitions, {}, 'edge layout application never permanently changes native scene transition rules');
    const eye = await fetch(base + '/transform', { method: 'POST', body: JSON.stringify({
        ...target, visible: false, visibilityLayoutId: definition.id
    }) });
    assert.equal(eye.status, 200);
    assert.equal(commands[1].options.visibilityMotion.mode, 'canvas_slide', 'the layer eye uses the saved canvas-edge rule too');
    assert.equal(commands[1].entry.sceneItemId, target.sceneItemId);
    assert.deepEqual(commands[1].entry.to, {}, 'the eye preserves current native geometry instead of applying the layout pose');
    available = false;
    const rejected = await fetch(base + '/layouts/apply', { method: 'POST', body: JSON.stringify({ id: definition.id }) });
    assert.equal(rejected.status, 400);
    assert.match((await rejected.json()).error, /updated OBS Lua helper/);
    assert.equal(commands.length, 2);
    assert.equal(obs.writes.length, 0, 'missing helper fails before native transforms or global filters are touched');
    const unavailableEye = await fetch(base + '/transform', { method: 'POST', body: JSON.stringify({
        ...target, visible: false, visibilityLayoutId: definition.id
    }) });
    assert.equal(unavailableEye.status, 400);
    assert.equal(commands.length, 2);
    assert.equal(obs.writes.length, 0, 'a failed animated eye toggle never falls back to instant visibility');
    const shared = await fetch(base + '/item-transition', { method: 'POST', body: JSON.stringify({
        sceneName: definition.sceneName, sourceName: target.sourceName, ...definition.items[0].itemTransition
    }) });
    assert.equal(shared.status, 400, 'canvas-edge options cannot become native scene-wide rules');
    assert.match((await shared.json()).error, /layout itemTransition/);
    assert.deepEqual(service.getState().itemTransitions, {});
});

test('missing or stale helper rejects Fade before OBS writes; Move and Cut stay dependency-free', async t => {
    const obs = mockObs();
    const responsePath = path.join(fixture(t), 'response.json');
    fs.writeFileSync(responsePath, JSON.stringify({ available: true, session: 'stale-other-server', probe: 'old' }));
    const bridge = createBridge({ responsePath, timeoutMs: 50, publish() {} });
    t.after(() => bridge.dispose());
    const engine = createMotion({ obsService: obs, itemFade: bridge.animate, beforeItemMotion: bridge.beforeMotion });
    await assert.rejects(engine.animate([{ ...target, to: { positionX: 99 } }], { itemLocal: true, transitionType: 'fade', durationMs: 100 }), /acknowledge|reload/i);
    assert.equal(obs.writes.length, 0);
    assert.equal(engine.isActive(target), false);
    for (const transitionType of ['move', 'cut']) {
        await engine.animate([{ ...target, to: { positionX: 99 } }], { itemLocal: true, transitionType, durationMs: 0 });
    }
    assert.equal(obs.writes.filter(write => write.type === 'SetSceneItemTransform').length, 2);
    assert.ok(obs.writes.every(write => !write.type.includes('SourceFilter')));
});

test('acknowledged bridge passes only selected patch, stable identity and item visibility; cleans completed mailbox', async t => {
    const { bridge, publications, responsePath } = helperFixture(t, {
        onCommand(snapshot, reply) { reply(snapshot, snapshot.commands.map(command => ({ id: command.id }))); }
    });
    const obs = mockObs();
    const engine = createMotion({ obsService: obs, itemFade: bridge.animate, beforeItemMotion: bridge.beforeMotion });
    const result = await engine.animate([{ ...target, to: { positionX: 99, sourceWidth: 1920 } }], { itemLocal: true, transitionType: 'fade', durationMs: 450 });
    assert.equal(result.cancelled, false);
    assert.deepEqual(obs.writes, [], 'all fade mutations belong to native item helper, never WebSocket opacity filters');
    const command = publications.find(snapshot => snapshot.commands.length).commands[0];
    assert.deepEqual(command.transform, { positionX: 99 });
    assert.equal(command.applyVisibility, false);
    assert.equal(command.sourceUuid, target.sourceUuid);
    assert.equal(command.helperId, 'fictional-helper-instance');
    assert.equal(bridge.snapshot(), undefined);
    assert.equal(fs.existsSync(`${responsePath}.slot-${command.slot}.json`), false);
    assert.equal(engine.isActive(target), false);
});

test('Fade requires a stable UUID and never substitutes another transition', async t => {
    const { bridge } = helperFixture(t);
    await assert.rejects(bridge.animate({ ...target, sourceUuid: undefined, to: {} }, {}, () => true), /stable source UUID/);
    assert.equal(bridge.snapshot(), undefined);
});

test('superseding a Fade waits for item-local recovery before Move mutates the same physical group child', async t => {
    let started;
    const ready = new Promise(resolve => { started = resolve; });
    let recoveryFinished = false;
    const { bridge } = helperFixture(t, {
        onCommand(snapshot, reply) {
            const command = snapshot.commands[0];
            started();
            if (command.cancel) {
                recoveryFinished = true;
                reply(snapshot, [{ id: command.id, cancelled: true }]);
            }
        }
    });
    const obs = mockObs();
    const callRequest = obs.callRequest;
    obs.callRequest = async (type, data) => {
        if (type.startsWith('Set')) assert.equal(recoveryFinished, true);
        return callRequest(type, data);
    };
    const engine = createMotion({ obsService: obs, itemFade: bridge.animate, beforeItemMotion: bridge.beforeMotion });
    const child = { ...target, containerName: 'Shared Fictional Group' };
    const first = engine.animate([{ ...child, to: { positionX: 50 } }], { itemLocal: true, transitionType: 'fade', durationMs: 450 });
    await ready;
    const second = engine.animate([{ ...child, sceneName: 'Another Fictional Scene', to: { positionX: 125 } }], { itemLocal: true, transitionType: 'cut' });
    assert.equal((await first).cancelled, true);
    assert.equal((await second).cancelled, false);
    assert.equal(obs.writes.length, 1);
    assert.equal(obs.writes[0].data.sceneItemTransform.positionX, 125);
});

test('lost helper acknowledgement fences this item, not siblings, until durable recovery acknowledgement', async t => {
    const { bridge, publications, responsePath } = helperFixture(t, { timeoutMs: 50, commandTimeoutMs: 60 });
    const obs = mockObs();
    const engine = createMotion({ obsService: obs, itemFade: bridge.animate, beforeItemMotion: bridge.beforeMotion });
    await assert.rejects(engine.animate([{ ...target, to: { positionX: 55 } }], { itemLocal: true, transitionType: 'fade' }), /acknowledge/);
    const snapshot = publications.find(item => item.commands.length);
    const command = snapshot.commands[0];
    await assert.rejects(engine.animate([{ ...target, to: { positionX: 99 } }], { itemLocal: true, transitionType: 'cut' }), /confirmed Fade recovery/);
    assert.equal(obs.writes.length, 0);
    await engine.animate([{ ...target, sceneItemId: 12, to: { positionX: 99 } }], { itemLocal: true, transitionType: 'cut' });
    assert.equal(obs.writes.length, 1, 'a sibling using the same source remains independent');
    fs.writeFileSync(`${responsePath}.slot-${command.slot}.json`, JSON.stringify({
        id: command.id, session: snapshot.session, helperId: command.helperId, cancelled: true
    }));
    await engine.animate([{ ...target, to: { positionX: 100 } }], { itemLocal: true, transitionType: 'cut' });
    assert.equal(obs.writes.length, 2);
    assert.equal(bridge.snapshot(), undefined);
});

test('bridge bounds concurrent commands and slots, then releases all completed work', async t => {
    let started;
    const allStarted = new Promise(resolve => { started = resolve; });
    const { bridge, reply } = helperFixture(t, {
        onCommand(snapshot) { if (snapshot.commands.length === 32) started(); }
    });
    const pending = Array.from({ length: 32 }, (_, index) => bridge.animate({
        ...target, sceneItemId: index, to: { positionX: index }
    }, { durationMs: 450 }, () => true));
    await allStarted;
    await assert.rejects(bridge.animate({ ...target, sceneItemId: 99, to: {} }, {}, () => true), /maximum 32/);
    const snapshot = bridge.snapshot();
    assert.equal(new Set(snapshot.commands.map(command => command.slot)).size, 32);
    reply(snapshot, snapshot.commands.map(command => ({ id: command.id })));
    await Promise.all(pending);
    assert.equal(bridge.snapshot(), undefined);
});

test('server restart preserves item recovery fences until the helper confirms no temporary native transitions remain', async t => {
    const responsePath = path.join(fixture(t), 'response.json');
    const old = { ...target, id: 'a'.repeat(32), session: 'prior-fictional-session', helperId: 'prior-fictional-helper', slot: 3 };
    let available = false;
    let bridge;
    bridge = createBridge({
        responsePath, previous: { itemFadeRecovery: [old] }, timeoutMs: 50,
        publish() {
            const snapshot = bridge.snapshot();
            if (!available || !snapshot?.probe) return;
            fs.writeFileSync(responsePath, JSON.stringify({
                ...snapshot, helperId: 'reloaded-fictional-helper', available: true, reason: '', results: []
            }));
            for (const recovery of snapshot.recoveries) fs.writeFileSync(`${responsePath}.slot-${recovery.slot}.json`, JSON.stringify({
                ...recovery, cancelled: true, recoveryFailed: false
            }));
        }
    });
    t.after(() => bridge.dispose());
    await bridge.beforeMotion({ ...target, sceneItemId: 12 });
    await assert.rejects(bridge.beforeMotion(target), /unfinished Fade from before StreamPulse restarted/);
    assert.equal(bridge.journal().pending.length, 1);
    available = true;
    await bridge.beforeMotion(target);
    assert.equal(bridge.journal().pending.length, 0);
    assert.equal(bridge.recoverySnapshot(), undefined);
});

test('disposal resolves pending capability probes and leaves no running polling timer', async t => {
    const bridge = createBridge({ responsePath: path.join(fixture(t), 'missing.json'), timeoutMs: 500, publish() {} });
    const pending = bridge.capability();
    bridge.dispose();
    assert.equal((await pending).available, false);
    assert.equal((await bridge.capability()).available, false);
    await delay(30);
});

test('polling status never blocks or probes without configured Fade, and caches readiness and misses', async t => {
    let publications = 0;
    let respond = false;
    const responsePath = path.join(fixture(t), 'missing.json');
    const bridge = createBridge({
        responsePath, timeoutMs: 50, publish() {
            publications++;
            const snapshot = bridge.snapshot();
            if (respond && snapshot?.probe) fs.writeFileSync(responsePath, JSON.stringify({
                ...snapshot, helperId: 'refreshed-fictional-helper', available: true, reason: '', results: []
            }));
        }
    });
    t.after(() => bridge.dispose());
    for (let i = 0; i < 20; i++) assert.equal(bridge.status().available, false);
    assert.equal(publications, 0);
    assert.equal(bridge.status({ configured: true }).available, false);
    await bridge.capability();
    const afterMiss = publications;
    for (let i = 0; i < 20; i++) assert.equal(bridge.status({ configured: true }).available, false);
    assert.equal(publications, afterMiss, 'cached misses do not repeatedly probe on Companion polls');
    respond = true;
    assert.equal((await bridge.capability(true)).available, true, 'explicit refresh bypasses the cached miss');
    const fixtureWithHelper = helperFixture(t);
    await fixtureWithHelper.bridge.capability();
    const afterReady = fixtureWithHelper.publications.length;
    for (let i = 0; i < 20; i++) assert.equal(fixtureWithHelper.bridge.status({ configured: true }).available, true);
    assert.equal(fixtureWithHelper.publications.length, afterReady);
});

test('source-state status exposes the capability contract and installed Lua includes native lifecycle cleanup', async t => {
    const service = createLayout({ dataDir: fixture(t) });
    t.after(() => service.dispose());
    service.saveSourceState({ ...target, name: 'Fictional State', transitionType: 'fade', transform: { positionX: 99 } });
    const route = createStateRoutes({
        obsLayoutService: service, obsService: mockObs(), motionEngine: { isActive: () => false }, isObsReady: () => false
    });
    let result;
    const res = { writeHead() {}, end(text) { result = JSON.parse(text); } };
    const url = new URL('http://fictional.invalid/api/obs-layout/source-states/status');
    await route({ method: 'GET' }, res, url, url.pathname);
    assert.deepEqual(Object.keys(result.capabilities.itemFade).sort(), ['available', 'reason']);
    assert.equal(result.capabilities.itemFade.available, false);
    assert.match(result.capabilities.itemFade.reason, /OBS WebSocket.*reload/);
    const lua = service.regenerateLuaScript();
    assert.match(lua, /function script_unload\(\)/);
    assert.match(lua, /obs\.obs_sceneitem_set_transition\(job.item/);
    assert.doesNotMatch(lua, /color_filter_v2|StreamPulse Fade"/);
    const manifest = JSON.parse(fs.readFileSync(service.getState().manifestPath, 'utf8'));
    assert.equal(manifest.itemFade, undefined, 'no bridge command or idle bridge timer without an on-demand request');
});

test('explicit checkHelper=1 awaits fresh readiness without saved Fade states; ordinary polls stay nonblocking and report checking', async t => {
    const dir = fixture(t);
    const service = createLayout({ dataDir: dir });
    t.after(() => service.dispose());
    const route = createStateRoutes({
        obsLayoutService: service, obsService: mockObs(), motionEngine: { isActive: () => false }, isObsReady: () => true
    });
    const request = query => {
        let payload;
        let statusCode;
        const url = new URL(`http://fictional.invalid/api/obs-layout/source-states/status${query}`);
        const done = route({ method: 'GET' }, {
            writeHead(code) { statusCode = code; }, end(text) { payload = JSON.parse(text); }
        }, url, url.pathname);
        return { done, payload: () => payload, statusCode: () => statusCode };
    };
    const before = request('');
    await before.done;
    assert.equal(before.statusCode(), 200);
    assert.equal(before.payload().capabilities.itemFade.available, false);
    assert.equal(JSON.parse(fs.readFileSync(service.getState().manifestPath, 'utf8')).itemFade, undefined);
    const fresh = request('?checkHelper=1');
    const snapshot = JSON.parse(fs.readFileSync(service.getState().manifestPath, 'utf8')).itemFade;
    assert.ok(snapshot.probe);
    assert.equal(fresh.payload(), undefined, 'explicit refresh must wait for an acknowledged capability');
    const during = request('');
    await during.done;
    assert.match(during.payload().capabilities.itemFade.reason, /^Checking native item Fade helper readiness\./);
    fs.writeFileSync(path.join(dir, 'obs-layout', 'item-fade-response.json'), JSON.stringify({
        ...snapshot, helperId: 'refreshed-fictional-helper', available: true, reason: '', results: []
    }));
    await fresh.done;
    assert.equal(fresh.statusCode(), 200);
    assert.deepEqual(fresh.payload().capabilities.itemFade, { available: true, reason: '' });
    const afterRefresh = request('');
    await afterRefresh.done;
    assert.equal(afterRefresh.payload().capabilities.itemFade.available, true);
    assert.equal(JSON.parse(fs.readFileSync(service.getState().manifestPath, 'utf8')).itemFade, undefined);
});

const luaMock = String.raw`
local clock = 1000000
local canvas_width, canvas_height = 1920, 1080
local native_refs, mutations, files, registry, timers = {}, {}, {}, {}, {}
local fail_crop, fail_create = false, false
local obs = {}
obslua = obs
obs.os_gettime_ns = function() return clock * 1000000 end
os.time = function() return math.floor(clock / 1000) end
local function copy(t) local r = {} for k,v in pairs(t) do r[k] = type(v) == "table" and copy(v) or v end return r end
local function ref(t) if t then t.refs = t.refs + 1 assert(t.refs > 0) end return t end
local function release(t) if t then t.refs = t.refs - 1 assert(t.refs >= 0, "double release: " .. (t.name or "data")) end end
local function source(name, uuid) local s={name=name, uuid=uuid, refs=1} table.insert(native_refs,s) return s end
local camera = source("Demo Camera", "demo-source-uuid")
local root = source("Fictional Stage", "root")
local other = source("Another Fictional Scene", "other")
local group = source("Shared Fictional Group", "group")
local sources = {[root.name]=root,[other.name]=other,[camera.name]=camera,[group.name]=group}
local function item(id, src, sc, visible)
    local show, hide = source("User Show " .. id, "show"..id), source("User Hide "..id, "hide"..id)
    local it = {id=id, src=src, scene=sc, refs=1, visible=visible, show=show, hide=hide, show_ms=733, hide_ms=822,
        info={pos={x=10,y=20},scale={x=1,y=1},bounds={x=100,y=100}, rot=0, crop_to_bounds=true},
        crop={left=21,right=22,top=13,bottom=14}}
    it.original_show, it.original_hide = show, hide
    return it
end
root.scene={items={}} other.scene={items={}} group.scene={items={}}
local primary=item(11,camera,root.scene,true)
local sibling=item(12,camera,root.scene,true)
local other_item=item(11,camera,other.scene,true)
local group_a=item(31,group,root.scene,true) group_a.is_group=true
local group_b=item(32,group,other.scene,true) group_b.is_group=true
local child=item(9,camera,group.scene,true)
root.scene.items={primary,sibling,group_a} other.scene.items={other_item,group_b} group.scene.items={child}
obs.obs_get_source_by_name=function(name) return ref(sources[name]) end
obs.obs_source_get_uuid=function(s) return s.uuid end
obs.obs_source_get_name=function(s) return s.name end
obs.obs_source_get_ref=ref obs.obs_source_release=release
obs.obs_source_create_private=function(kind,name)
    assert(kind=="fade_transition" or kind=="cut_transition", "only native item transitions may be created")
    if fail_create then return nil end
    return source(name, name)
end
obs.obs_scene_from_source=function(s) return s.scene end
obs.obs_group_from_source=obs.obs_scene_from_source
obs.obs_scene_enum_items=function(sc) assert(sc) return sc.items end
obs.sceneitem_list_release=function() end
obs.obs_sceneitem_group_get_scene=function(it) return it.src.scene end
obs.obs_sceneitem_is_group=function(it) return it.is_group==true end
obs.obs_sceneitem_get_id=function(it) return it.id end
obs.obs_sceneitem_get_source=function(it) return it.src end
obs.obs_sceneitem_get_scene=function(it) return it.scene end
obs.obs_sceneitem_addref=ref obs.obs_sceneitem_release=release
obs.obs_sceneitem_get_transition=function(it,show) return it[show and "show" or "hide"] end
obs.obs_sceneitem_set_transition=function(it,show,tr)
    local key=show and "show" or "hide"
    release(it[key]) it[key]=ref(tr)
    table.insert(mutations,{"transition",it,show,tr})
end
obs.obs_sceneitem_get_transition_duration=function(it,show) return it[show and "show_ms" or "hide_ms"] end
obs.obs_sceneitem_set_transition_duration=function(it,show,ms) it[show and "show_ms" or "hide_ms"]=ms end
obs.obs_sceneitem_visible=function(it) return it.visible end
obs.obs_sceneitem_set_visible=function(it,visible)
    local tr=it[visible and "show" or "hide"]
    if tr then tr.started=clock tr.ms=it[visible and "show_ms" or "hide_ms"] end
    it.visible=visible table.insert(mutations,{"visible",it,visible})
end
obs.obs_sceneitem_locked=function(it) return it.locked==true end
obs.obs_transform_info=function() return {} end
obs.obs_sceneitem_get_info2=function(it,info) for k,v in pairs(copy(it.info)) do info[k]=v end end
obs.obs_sceneitem_set_info2=function(it,info) it.info=copy(info) table.insert(mutations,{"pose",it,it.visible}) end
obs.obs_sceneitem_crop=function() return {} end
obs.obs_sceneitem_get_crop=function(it,crop) for k,v in pairs(it.crop) do crop[k]=v end end
obs.obs_sceneitem_set_crop=function(it,crop)
    if fail_crop then fail_crop=false error("fixture crop failure") end
    it.crop=copy(crop)
end
obs.matrix4=function() return {} end
obs.obs_video_info=function() return {} end
obs.obs_get_video_info=function(video) video.base_width=canvas_width video.base_height=canvas_height return true end
obs.obs_sceneitem_get_box_transform=function(it,matrix)
    local info=it.info
    local w=(640-it.crop.left-it.crop.right)*info.scale.x
    local h=(480-it.crop.top-it.crop.bottom)*info.scale.y
    if info.bounds_type==1 then w=info.bounds.x h=info.bounds.y end
    local angle=(info.rot or 0)*math.pi/180
    matrix.x={x=w*math.cos(angle),y=w*math.sin(angle)}
    matrix.y={x=-h*math.sin(angle),y=h*math.cos(angle)}
    matrix.t={x=info.pos.x,y=info.pos.y}
end
obs.obs_transition_force_stop=function(tr) tr.started=nil end
obs.obs_transition_get_time=function(tr) return tr.started and math.min(1,(clock-tr.started)/math.max(1,tr.ms)) or 1 end
obs.timer_add=function(fn,ms) timers[fn]=ms end
obs.timer_remove=function(fn) timers[fn]=nil end
obs.OBS_BOUNDS_NONE=0 obs.OBS_BOUNDS_SCALE_INNER=1
obs.obs_data_create=function() return {} end
obs.obs_data_create_from_json=function(raw) return registry[raw] end
obs.obs_data_get_obj=function(data,key) return data[key] end
obs.obs_data_get_array=obs.obs_data_get_obj
obs.obs_data_has_user_value=function(data,key) return data[key]~=nil end
obs.obs_data_get_bool=function(data,key) return data[key]==true end
obs.obs_data_get_string=function(data,key) return data[key] or "" end
obs.obs_data_get_int=function(data,key) return data[key] or 0 end
obs.obs_data_get_double=obs.obs_data_get_int
obs.obs_data_set_bool=function(data,key,value) data[key]=value end
obs.obs_data_set_string=obs.obs_data_set_bool obs.obs_data_set_int=obs.obs_data_set_bool
obs.obs_data_set_double=obs.obs_data_set_bool obs.obs_data_set_obj=obs.obs_data_set_bool
obs.obs_data_release=function() end
obs.obs_data_array_count=function(data) return #data end
obs.obs_data_array_item=function(data,index) return data[index+1] end
obs.obs_data_array_create=function() return {} end
obs.obs_data_array_push_back=function(data,row) table.insert(data,row) end
obs.obs_data_array_release=function() end
obs.obs_data_set_array=obs.obs_data_set_bool
obs.obs_data_get_json=function(data) local id=tostring(data) registry[id]=data return id end
io.open=function(file,mode)
    if mode=="rb" and not files[file] then return nil end
    return {write=function(self,text) files[file]=text end,read=function() return files[file] end,close=function() end}
end
os.rename=function(from,to) files[to]=files[from] files[from]=nil return true end
`;

const luaLifecycleTests = String.raw`
local revision=0
local function command(id,it,opts)
    opts=opts or {}
    return {id=id,slot=opts.slot or 0,sceneName=opts.sceneName or root.name,containerName=opts.containerName or root.name,
        sceneItemId=it.id,sourceName=it.src.name,sourceUuid=opts.uuid or it.src.uuid,transform=opts.patch or {positionX=125},
        durationMs=opts.duration or 400,applyVisibility=opts.visible~=nil,targetVisible=opts.visible,
        expiresAt=clock+10000,cancel=opts.cancel==true,mode=opts.mode,easing=opts.easing,direction=opts.direction,nativeKind=opts.nativeKind,
        aspect=opts.aspect,order=opts.order,aspectDurationMs=opts.aspectDurationMs,pathType=opts.pathType,pathCurve=opts.pathCurve,waypoints=opts.waypoints}
end
local function send(cmds,opts)
    opts=opts or {}
    revision=revision+1
    local raw='"itemFade":manifest'..revision
    registry[raw]={itemFade={protocol=1,helperVersion="item-fade-2",session=opts.session or "session-one",
        helperId=opts.helperId or fade_helper_id,expiresAt=clock+12000,probe="p"..revision,commands=cmds,recoveries=opts.recoveries}}
    fade_manifest(raw)
end
local function tick(ms) clock=clock+ms fade_tick() end
local function restored(it)
    assert(it.show==it.original_show and it.hide==it.original_hide,"original transition object identity changed")
    assert(it.show_ms==733 and it.hide_ms==822,"original transition duration changed")
    assert(it.original_show.refs==1 and it.original_hide.refs==1,"original transition reference leaked")
    assert(it.refs==1,"scene item reference leaked")
end
local function no_jobs()
    assert(next(fade_jobs)==nil,"unfinished native job")
    assert(next(timers)==nil,"idle native timer")
    assert(root.refs==1 and other.refs==1 and group.refs==1,"container source reference leaked")
    for _,s in ipairs(native_refs) do
        if string.find(s.name,"StreamPulse Item Fade",1,true) then assert(s.refs==0,"private fade leaked") end
    end
end
-- Visible -> visible: only this item hides, pose changes while hidden, then it shows.
local before=#mutations
send({command("swap",primary)})
assert(not primary.visible and primary.info.pos.x==10)
assert(sibling.visible and sibling.info.pos.x==10 and other_item.visible)
tick(199) assert(primary.info.pos.x==10)
tick(1) assert(primary.info.pos.x==125 and primary.visible)
assert(primary.crop.left==21 and primary.crop.top==13 and primary.info.crop_to_bounds)
tick(200) restored(primary) no_jobs()
for i=before+1,#mutations do local row=mutations[i] if row[1]=="pose" then assert(row[2]==primary and row[3]==false,"pose changed while visible") end end
-- Separate physical siblings of a shared source fade concurrently and independently.
send({command("siblings-a",primary,{slot=0}),command("siblings-b",sibling,{slot=1,patch={positionX=333,cropLeft=6}})})
tick(200) tick(200)
assert(primary.info.pos.x==125 and sibling.info.pos.x==333 and sibling.crop.left==6 and primary.crop.left==21)
restored(primary) restored(sibling) no_jobs()
-- A shared group child reached through another root still has one physical owner.
send({command("group-one",child,{containerName=group.name})})
send({command("group-two",child,{sceneName=other.name,containerName=group.name,slot=1})})
assert(string.find(fade_results[#fade_results].error,"physical scene item",1,true))
assert(fade_jobs["group-one"] and not fade_jobs["group-two"])
tick(200) tick(200) restored(child) no_jobs()
-- Visible -> hidden waits one full duration before applying the hidden target pose.
send({command("exit",primary,{visible=false,patch={positionX=500}})})
tick(399) assert(primary.info.pos.x==125)
tick(1) assert(not primary.visible and primary.info.pos.x==500) restored(primary) no_jobs()
-- Hidden -> visible positions first, then fades in for the full duration.
send({command("enter",primary,{visible=true,patch={positionX=600}})})
assert(primary.visible and primary.info.pos.x==600)
tick(399) assert(next(fade_jobs))
tick(1) restored(primary) no_jobs()
-- Hidden -> hidden does not show the item, even with no visibility override.
primary.visible=false
send({command("stay-hidden",primary,{patch={positionX=700}})})
assert(not primary.visible and primary.info.pos.x==700) restored(primary) no_jobs()
primary.visible=true
-- Cancellation rolls back pose, crop, visibility and both original transitions.
send({command("cancel-me",primary,{patch={positionX=800,cropLeft=2}})})
tick(200) assert(primary.info.pos.x==800)
local cancel=command("cancel-me",primary,{cancel=true})
send({cancel})
assert(primary.visible and primary.info.pos.x==700 and primary.crop.left==21)
restored(primary) no_jobs()
send({command("cancel-hidden",primary)})
tick(50)
send({command("cancel-hidden",primary,{cancel=true})})
assert(primary.visible and primary.info.pos.x==700)
restored(primary) no_jobs()
-- Cancellation before acceptance cannot mutate anything.
before=#mutations send({command("cancel-before",primary,{cancel=true})})
assert(#mutations==before) no_jobs()
-- No silent fallback when required APIs or native transition construction are missing.
fade_api_checked=false
local old=obs.obs_sceneitem_set_transition
obs.obs_sceneitem_set_transition=nil
before=#mutations send({command("unsupported",primary)})
assert(#mutations==before and not fade_available)
obs.obs_sceneitem_set_transition=old fade_api_checked=false
send({}) fail_create=true before=#mutations
send({command("create-failure",primary)})
fail_create=false assert(#mutations==before) restored(primary) no_jobs()
primary.original_show.started=clock primary.original_show.ms=400
before=#mutations send({command("user-transition-running",primary)})
assert(#mutations==before and primary.original_show.started==clock)
primary.original_show.started=nil
restored(primary) no_jobs()
primary.locked=true
before=#mutations send({command("locked-item",primary)})
assert(#mutations==before)
primary.locked=false
restored(primary) no_jobs()
-- Failure at the hidden pose swap restores all native item state and references.
send({command("patch-error",primary,{patch={positionX=900}})})
fail_crop=true tick(200)
assert(primary.visible and primary.info.pos.x==700 and primary.crop.left==21)
assert(string.find(fade_results[#fade_results].error,"fixture crop failure",1,true))
restored(primary) no_jobs()
-- The original item, not a renamed/replaced object, is restored on identity loss.
send({command("rename",primary)})
camera.name="Renamed Demo Camera" tick(10)
camera.name="Demo Camera"
assert(primary.visible and primary.info.pos.x==700) restored(primary) no_jobs()
before=#mutations send({command("bad-uuid",primary,{uuid="reused-source-name-with-new-uuid"})})
assert(#mutations==before) no_jobs()
-- Expired leases and server restarts recover even if the JS process vanished.
send({command("expire",primary)})
tick(12000) assert(primary.visible and primary.info.pos.x==700) restored(primary) no_jobs()
send({command("restart",primary)})
send({}, {session="session-two"})
assert(primary.visible and primary.info.pos.x==700) restored(primary) no_jobs()
send({command("server-disappeared",primary)},{session="session-two"})
fade_manifest('{"revision":123}')
assert(primary.visible and primary.info.pos.x==700) restored(primary) no_jobs()
-- A removed item cannot redirect a pending command to an ID-reused replacement.
send({command("removed",primary)},{session="session-two"})
local detached=primary
obs.obs_sceneitem_set_transition(detached,true,nil)
obs.obs_sceneitem_set_transition(detached,false,nil)
detached.scene=nil
release(detached)
primary=item(11,camera,root.scene,true)
root.scene.items[1]=primary
tick(10)
assert(primary.info.pos.x==10 and primary.visible and detached.refs==0)
assert(detached.original_show.refs==0 and detached.original_hide.refs==0)
restored(primary) no_jobs()
-- Bounded completion history never replays an old acknowledged-but-not-yet-removed command.
primary.visible=false sibling.visible=false
local held=command("retained-completion",primary,{patch={positionX=700}})
send({held},{session="session-two"})
local poses=0
for _,row in ipairs(mutations) do if row[1]=="pose" and row[2]==primary then poses=poses+1 end end
for i=1,100 do send({held,command("bounded-"..i,sibling,{slot=1})},{session="session-two"}) end
local after_poses=0
for _,row in ipairs(mutations) do if row[1]=="pose" and row[2]==primary then after_poses=after_poses+1 end end
assert(poses==after_poses,"completion replayed after cache eviction")
assert(#fade_results<=64 and fade_count(fade_seen)<=96,"unbounded completion cache")
primary.visible=true sibling.visible=true
restored(primary) restored(sibling) no_jobs()
-- A reloaded helper can acknowledge a journalled command it never received, without mutating OBS.
before=#mutations
local recovery={id="prior-unreceived",session="prior-server",helperId="prior-helper",slot=7,
    containerName=root.name,sceneItemId=primary.id}
send({}, {session="session-two",recoveries={recovery}})
assert(#mutations==before)
local recovered=registry[files["fictional-fade-response.json.slot-7.json"]]
assert(recovered.id==recovery.id and recovered.session==recovery.session and recovered.helperId==recovery.helperId)
-- A duplicate loaded helper is never selected by a command intended for another instance.
before=#mutations send({command("not-this-helper",primary)},{session="session-two",helperId="other-helper"})
assert(#mutations==before) no_jobs()
-- Canvas-edge slides preserve saved geometry and native transitions, including rotated/flipped items.
primary.visible=false primary.info.pos={x=100,y=80} primary.info.rot=30 primary.info.scale.x=-1
local crop_before=copy(primary.crop)
send({command("edge-show",primary,{mode="canvas_slide",direction="left",easing="linear",visible=true,patch={positionX=500,positionY=200}})})
assert(primary.visible,"entrance must enable only after positioning offscreen")
local box={} obs.obs_sceneitem_get_box_transform(primary,box)
local right=box.t.x+math.max(0,box.x.x)+math.max(0,box.y.x)
assert(right<=-1.9,"rotated/flipped item was not fully outside the left canvas edge")
local start_x=primary.info.pos.x
tick(200)
assert(primary.info.pos.x>start_x and primary.info.pos.x<500,"entrance did not interpolate native position")
tick(200)
assert(primary.visible and primary.info.pos.x==500 and primary.info.pos.y==200,"entrance missed exact saved pose")
assert(primary.info.rot==30 and primary.info.scale.x==-1 and primary.crop.left==crop_before.left,"entrance lost crop/flip/rotation")
restored(primary) no_jobs()
primary.visible=false canvas_width=3840 canvas_height=2160
send({command("edge-4k",primary,{mode="canvas_slide",direction="right",easing="linear",visible=true,patch={positionX=500}})})
local large_box={} obs.obs_sceneitem_get_box_transform(primary,large_box)
assert(large_box.t.x+math.min(0,large_box.x.x)+math.min(0,large_box.y.x)>=3841.9,"4K entrance did not start beyond the actual canvas")
tick(400) restored(primary) no_jobs()
primary.visible=false canvas_width=1080 canvas_height=1920
send({command("edge-vertical",primary,{mode="canvas_slide",direction="down",visible=true,duration=0,patch={positionX=300,positionY=600}})})
assert(primary.visible and primary.info.pos.y==600,"zero-duration vertical entrance did not reach its exact pose")
restored(primary) no_jobs()
canvas_width=1920 canvas_height=1080
send({command("edge-hide",primary,{mode="canvas_slide",direction="right",easing="linear",visible=false,patch={positionX=700}})})
tick(200)
assert(primary.visible and primary.info.pos.x>300,"exit hid the source before leaving the canvas")
tick(200)
assert(not primary.visible and primary.info.pos.x==700,"exit must restore the saved pose while hidden")
restored(primary) no_jobs()
local interrupted=command("edge-interrupt",primary,{mode="canvas_slide",direction="down",visible=true,patch={positionX=500}})
send({interrupted}) tick(100)
local mid_x,mid_y=primary.info.pos.x,primary.info.pos.y
interrupted.cancel=true send({interrupted})
assert(primary.visible and primary.info.pos.x==mid_x and primary.info.pos.y==mid_y,"interruption jumped back instead of retaining the native in-flight pose")
restored(primary) no_jobs()
send({command("native-none-hide",primary,{mode="native_visibility",nativeKind="none",visible=false,patch={positionX=275}})})
assert(not primary.visible and primary.info.pos.x==275,"mixed None hide must complete immediately")
restored(primary) no_jobs()
send({command("native-none-show",primary,{mode="native_visibility",nativeKind="none",visible=true,patch={positionX=300}})})
assert(primary.visible and primary.info.pos.x==300,"mixed None show must not wait on a Cut transition clock")
restored(primary) no_jobs()
primary.info.rot=0 primary.info.scale.x=1
local before_unload=primary.info.pos.x
send({command("unload",primary)},{session="session-two"})
fade_unload()
assert(primary.visible and primary.info.pos.x==before_unload) restored(primary) no_jobs()
assert(not fade_available)
print("Lua native Fade and canvas-edge lifecycle fixtures passed")
fade_api_checked=false
-- Directional aspect / placement jobs use one native clock and never hide a visible item.
local function close(a,b) assert(math.abs(a-b)<0.001,tostring(a).." ~= "..tostring(b)) end
local function setup_morph()
    primary.info={pos={x=400,y=300},scale={x=0.5,y=0.5},bounds={x=0,y=0},rot=0,alignment=0,bounds_type=0,crop_to_bounds=false}
    primary.crop={left=0,right=0,top=0,bottom=0}
    primary.visible=true
    local data={base_w=1920,base_h=1080,cur_w=1080,cur_h=1080,cur_ratio=1,cur_pan_x=0,cur_pan_y=0,cur_zoom=1,
        cur_cl=0,cur_cr=0,cur_ct=0,cur_cb=0,cur_rot_steps=0,cur_flip_h=0,cur_flip_v=0}
    morph_filters[camera.name]=data
    obs.obs_source_get_width=function() return data.cur_w+38 end
    obs.obs_source_get_height=function() return data.cur_h+38 end
    return data
end
local aspect={targetRatio=16/9,anchor="c",zoom=1}
local patch={positionX=1000,positionY=600,scaleX=0.4,scaleY=0.4,alignment=0,boundsType="OBS_BOUNDS_NONE"}
local function morph_command(id,order,extra)
    local cmd=command(id,primary,{mode="layout_morph",order=order,aspect=aspect,aspectDurationMs=200,
        duration=300,easing="linear",pathType="direct",patch=patch})
    for k,v in pairs(extra or {}) do cmd[k]=v end
    return cmd
end
local data=setup_morph()
send({morph_command("aspect-first","aspect-move")})
assert(next(fade_jobs),"native morph failed to start: "..tostring((fade_results[#fade_results] or {}).error))
tick(100) close(primary.info.pos.x,400) close(data.cur_ratio,1+(16/9-1)/2) assert(primary.visible)
tick(100) close(primary.info.pos.x,400) close(data.cur_ratio,16/9)
tick(150) close(primary.info.pos.x,700) close(data.cur_ratio,16/9)
tick(150) close(primary.info.pos.x,1000) close(primary.info.scale.x,0.4) no_jobs() restored(primary)
data=setup_morph()
send({morph_command("move-first","move-aspect")})
tick(150) close(primary.info.pos.x,700) close(data.cur_ratio,1)
tick(150) close(primary.info.pos.x,1000) close(data.cur_ratio,1)
tick(100) close(primary.info.pos.x,1000) close(data.cur_ratio,1+(16/9-1)/2)
tick(100) no_jobs() restored(primary) close(data.cur_ratio,16/9)
data=setup_morph()
send({morph_command("combined","together",{durationMs=200})})
tick(100)
close(primary.info.pos.x,700)
close((data.cur_w+38)*primary.info.scale.x,(1118*0.5+1958*0.4)/2)
tick(100) no_jobs() restored(primary)
-- Non-center OBS alignment is compensated around the selected Aspect Anchor.
data=setup_morph()
primary.info.alignment=5 primary.info.pos={x=100,y=100}
patch.alignment=5
send({morph_command("pinned","aspect-move")})
local pin_x=100+1118*0.5/2
tick(100) close(primary.info.pos.x+(data.cur_w+38)*primary.info.scale.x/2,pin_x)
local cancelled=morph_command("pinned","aspect-move") cancelled.cancel=true
send({cancelled})
no_jobs() restored(primary) assert(next(morph_jobs)==nil,"cancelled Aspect ownership leaked")
local held=data.cur_ratio
assert(held>1 and held<16/9)
assert(fade_results[#fade_results].aspect.ratio=="custom","cancellation must report its actual aspect for persistence")
assert(morph_hold_filter(data,camera.name,{targetRatio=16/9,zoom=1}),"old manifest restarted an interrupted morph")
close(data.cur_ratio,held)
assert(not morph_hold_filter(data,camera.name,{targetRatio=1,zoom=1}),"new Aspect request remained frozen")
assert(morph_frozen[camera.name]==nil)
send({morph_command("retarget","aspect-move",{aspect={targetRatio=1,anchor="c",zoom=1}})})
close(data.cur_ratio,held)
tick(200) close(data.cur_ratio,1)
tick(300) no_jobs() restored(primary)
assert(morph_frozen[camera.name]==nil,"completed morph retained a freeze")
data=setup_morph()
primary.info.alignment=5 primary.info.scale.x=-0.5 primary.info.pos={x=100,y=100}
patch.scaleX=-0.4 patch.alignment=5
send({morph_command("flipped-pin","aspect-move")})
local flipped_pin=100-1118*0.5/2
tick(100) close(primary.info.pos.x-(data.cur_w+38)*math.abs(primary.info.scale.x)/2,flipped_pin)
tick(400) no_jobs() restored(primary)
close(primary.info.pos.x,1000) close(primary.info.scale.x,-0.4)
patch.scaleX=0.4
data=setup_morph()
send({morph_command("zero","aspect-move",{durationMs=0,aspectDurationMs=0})})
no_jobs() restored(primary) close(primary.info.pos.x,1000)
data=setup_morph()
send({morph_command("removed-filter","move-aspect")})
morph_filters[camera.name]=nil
tick(20) no_jobs() restored(primary)
assert(fade_results[#fade_results].error,"filter removal must fail, not finish a partial layout")
assert(next(morph_frozen)==nil,"removed filter retained frozen state")
print("Lua directional aspect sequencing, pinning and cleanup fixtures passed")
`;

test('generated Lua executes native item-local lifecycle against isolated OBS API fixtures', t => {
    const embeddedRuntime = '/Applications/OBS.app/Contents/Frameworks/obs-scripting.dylib';
    const lua = buildFadeLua({ responsePath: 'fictional-fade-response.json' });
    const service = createLayout({ dataDir: fixture(t) });
    t.after(() => service.dispose());
    const dimensionsLua = service.regenerateLuaScript().match(/local last_dimension_probe = ""[\s\S]*?\nend\n\nlocal function reload_manifest/)[0]
        .replace(/\n\nlocal function reload_manifest$/, '');
    const nativeProbe = process.platform === 'darwin' && fs.existsSync(embeddedRuntime) ? `
package.cpath = package.cpath .. ";/Applications/OBS.app/Contents/PlugIns/?.so"
local native = require("obslua")
local required = ${lua.match(/local required = (\{[\s\S]*?\n    \})/)[1]}
for _,name in ipairs(required) do
    local value = native[name]
    local meta = type(value) == "table" and getmetatable(value) or nil
    -- sceneitem_list_release is injected by the OBS script host, not the SWIG module.
    if name ~= "sceneitem_list_release" then
        assert(type(value) == "function" or (meta and type(meta.__call) == "function"), "Installed OBS Lua API missing: " .. name)
    end
    for _,name in ipairs({"obs_source_get_filter_by_name", "obs_filter_get_target", "obs_source_get_base_width", "obs_source_get_base_height"}) do
        assert(type(native[name]) == "function", "Installed OBS Lua API missing: " .. name)
    end
end
local info = native.obs_transform_info()
info.pos.x = 123
info.crop_to_bounds = true
assert(info.pos.x == 123 and info.crop_to_bounds == true)
local crop = native.obs_sceneitem_crop()
crop.left = 27
assert(crop.left == 27)
local native_json = native.obs_data_create_from_json('{"name":"Fictional Camera","visible":false}')
assert(native.obs_data_get_string(native_json, "name") == "Fictional Camera")
assert(native.obs_data_get_bool(native_json, "visible") == false)
native.obs_data_release(native_json)
print("Installed OBS Lua bindings verified without initializing OBS, loading scenes, or connecting WebSocket")
` : '';
    const dimensionTests = String.raw`
local dimension_filter=source("Fictional Aspect Filter", "filter")
local dimension_target={width=1920,height=1080}
obs.obs_source_get_filter_by_name=function(parent,name)
    if parent==camera and name==dimension_filter.name then return ref(dimension_filter) end
end
obs.obs_filter_get_target=function(filter) return filter==dimension_filter and dimension_target or nil end
obs.obs_source_get_base_width=function(target) return target.width end
obs.obs_source_get_base_height=function(target) return target.height end
local dimraw='"dimensionProbe":one'
registry[dimraw]={dimensionProbe={id="probe-one",sourceName=camera.name,filterName=dimension_filter.name}}
answer_dimension_probe(dimraw)
local dimreply=registry[files[DIMENSION_RESPONSE_PATH]]
assert(dimreply.id=="probe-one" and dimreply.width==1920 and dimreply.height==1080)
assert(camera.refs==1 and dimension_filter.refs==1,"dimension probe leaked source references")
local missing='"dimensionProbe":missing'
registry[missing]={dimensionProbe={id="probe-two",sourceName=camera.name,filterName="Missing"}}
answer_dimension_probe(missing)
dimreply=registry[files[DIMENSION_RESPONSE_PATH]]
assert(dimreply.id=="probe-two" and dimreply.width==0 and dimreply.error~="")
assert(camera.refs==1 and dimension_filter.refs==1,"missing-filter probe leaked source references")
`;
    const script = `${nativeProbe}\n${luaMock}\n${lua}\nlocal DIMENSION_RESPONSE_PATH = "fictional-dimensions.json"\n${dimensionsLua}\n${dimensionTests}\n${luaLifecycleTests}`;
    const scriptPath = path.join(fixture(t), 'native-fixtures.lua');
    fs.writeFileSync(scriptPath, script);
    const processOptions = { encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'pipe'] };
    const command = nativeProbe ? { error: { code: 'ENOENT' } } : spawnSync('lua', [scriptPath], processOptions);
    let result = command;
    if (command.error?.code === 'ENOENT') {
        if (process.platform !== 'darwin' || !fs.existsSync(embeddedRuntime)) {
            t.skip('Lua interpreter or installed OBS embedded Lua runtime is needed for executable Lua fixtures');
            return;
        }
        const python = String.raw`
import ctypes, sys
base = '/Applications/OBS.app/Contents/Frameworks/'
for name in ['libobs.framework/Versions/A/libobs', 'obs-frontend-api.dylib', 'obs-scripting.dylib']:
    lib = ctypes.CDLL(base + name, mode=ctypes.RTLD_GLOBAL)
lib.luaL_newstate.restype = ctypes.c_void_p
lib.luaL_openlibs.argtypes = [ctypes.c_void_p]
lib.luaL_loadbuffer.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_size_t, ctypes.c_char_p]
lib.lua_pcall.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_int]
lib.lua_tolstring.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_void_p]
lib.lua_tolstring.restype = ctypes.c_char_p
lib.lua_close.argtypes = [ctypes.c_void_p]
state = lib.luaL_newstate()
lib.luaL_openlibs(state)
with open(sys.argv[1], 'rb') as source:
    code = source.read()
rc = lib.luaL_loadbuffer(state, code, len(code), b'isolated-item-fade-fixtures')
if rc == 0:
    rc = lib.lua_pcall(state, 0, 0, 0)
if rc:
    print(lib.lua_tolstring(state, -1, None).decode(), file=sys.stderr)
lib.lua_close(state)
sys.exit(1 if rc else 0)
`;
        result = spawnSync('python3', ['-c', python, scriptPath], {
            ...processOptions,
            env: {
                ...process.env,
                DYLD_LIBRARY_PATH: path.dirname(embeddedRuntime), DYLD_FRAMEWORK_PATH: path.dirname(embeddedRuntime)
            }
        });
    }
    assert.equal(result.status, 0, `${result.error || ''}\n${result.stdout}\n${result.stderr}`);
});
