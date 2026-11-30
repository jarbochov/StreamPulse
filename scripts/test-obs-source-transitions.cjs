const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Readable } = require('node:stream');
const createLayout = require('../server/services/obs-layout');
const createMotion = require('../server/services/obs-layout-motion');
const createRoutes = require('../server/routes/obs-layout-states');
const { normalizeSourceState } = require('../server/services/obs-source-states');

const target = { sceneName: 'Fixture', containerName: 'Fixture', sourceName: 'Camera', sceneItemId: 7 };
const state = (id, x, extra = {}) => ({
    ...target, id, name: id, transform: { positionX: x, scaleX: -0.5, cropLeft: 21, boundsWidth: 0, boundsHeight: 0 },
    transitionType: 'cut', ...extra
});

function fixture(t) {
    const dir = path.join(process.cwd(), `.obs-transition-fixture-${crypto.randomBytes(6).toString('hex')}`);
    fs.mkdirSync(dir);
    const service = createLayout({ dataDir: dir });
    t.after(async () => {
        service.dispose();
        await new Promise(resolve => setImmediate(resolve));
        fs.rmSync(dir, { recursive: true, force: true });
    });
    let pose = { positionX: 0, scaleX: -0.5, cropLeft: 21, boundsWidth: 0, boundsHeight: 0 };
    let visible = true;
    const writes = [], reads = [], fades = [];
    let onWrite = () => {};
    let onRead = async () => {};
    const obs = {
        async callRequest(type, data) {
            reads.push(type);
            await onRead(type);
            if (type === 'GetSceneItemList') return { sceneItems: [{ ...target, sourceUuid: 'fixture', sceneItemEnabled: visible }] };
            if (type === 'GetSceneItemTransform') return { sceneItemTransform: { ...pose } };
            if (type === 'GetSceneItemEnabled') return { sceneItemEnabled: visible };
            if (type === 'SetSceneItemTransform') {
                writes.push({ ...data.sceneItemTransform });
                Object.assign(pose, data.sceneItemTransform);
                onWrite(pose);
            }
            if (type === 'SetSceneItemEnabled') visible = data.sceneItemEnabled;
            return {};
        }
    };
    const motionEngine = createMotion({
        obsService: obs,
        itemFade: async (entry, options) => { fades.push({ entry, options }); return { cancelled: false }; }
    });
    const routes = createRoutes({ obsLayoutService: service, obsService: obs, motionEngine, isObsReady: () => true });
    async function request(endpoint, body, method = body === undefined ? 'GET' : 'POST') {
        const url = new URL(`/api/obs-layout/source-states/${endpoint}`, 'http://fixture');
        const req = Readable.from(body === undefined ? [] : [JSON.stringify(body)]);
        req.method = method;
        let response;
        const res = { writeHead() {}, end(data) { response = JSON.parse(data); } };
        assert.equal(await routes(req, res, url, url.pathname), true);
        return response;
    }
    return { dir, service, motionEngine, writes, reads, fades, request, setPose: value => { pose = { ...pose, ...value }; },
        getPose: () => ({ ...pose }), onWrite: callback => { onWrite = callback; }, onRead: callback => { onRead = callback; } };
}

test('rules normalize, validate targets, persist forward references and clean up deletion and rebind', t => {
    const f = fixture(t), s = f.service;
    const a = s.saveSourceState(state('a', 0)).sourceState;
    assert.deepEqual(a.transitions, []);
    const b = s.saveSourceState(state('b', 100, { durationMs: 120, transitions: [{ fromStateId: 'a', durationMs: 9000 }] })).sourceState;
    assert.equal(b.transitions[0].durationMs, 3000);
    assert.equal(b.transitions[0].transitionType, 'cut');
    assert.equal(b.transitions[0].pathCurve, b.pathCurve);
    assert.equal('boundsWidth' in b.transform, false);
    assert.equal(b.transform.scaleX, -0.5);
    s.saveSourceState(state('other', 0, { sourceName: 'Other' }));
    for (const transitions of [
        [{ fromStateId: 'b' }], [{ fromStateId: 'missing' }], [{ fromStateId: 'other' }],
        [{ fromStateId: 'a' }, { fromStateId: 'a' }]
    ]) assert.throws(() => s.saveSourceState({ transitions }, 'b'), /origin|unique/i);
    assert.throws(() => s.saveSourceState({ sourceName: 'Rebound', transitions: [{ fromStateId: 'other' }] }, 'b'), /origin/i);
    s.reload();
    assert.equal(s.getState().sourceStates.find(item => item.id === 'b').transitions[0].fromStateId, 'a');
    s.saveSourceState({ sourceName: 'Rebound' }, 'a');
    assert.deepEqual(s.getState().sourceStates.find(item => item.id === 'b').transitions, []);
    s.saveSourceState({ sourceName: 'Camera' }, 'a');
    s.saveSourceState({ transitions: [{ fromStateId: 'a' }] }, 'b');
    s.saveSourceState({ sourceName: 'Rebound', transitions: s.getState().sourceStates.find(item => item.id === 'b').transitions }, 'b');
    assert.deepEqual(s.getState().sourceStates.find(item => item.id === 'b').transitions, []);
    s.saveSourceState({ sourceName: 'Camera' }, 'b');
    s.saveSourceState({ transitions: [{ fromStateId: 'a' }] }, 'b');
    s.deleteSourceState('a');
    assert.deepEqual(s.getState().sourceStates.find(item => item.id === 'b').transitions, []);

    const file = path.join(f.dir, 'obs-layout.json');
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    saved.sourceStates = [
        state('forward', 50, { transitions: [{ fromStateId: 'later' }, { fromStateId: 'orphan' }, { fromStateId: 'other' }] }),
        state('later', 20), state('other', 30, { sceneItemId: 8 })
    ];
    fs.writeFileSync(file, JSON.stringify(saved));
    s.reload();
    const loaded = s.getState().sourceStates;
    assert.equal(loaded.length, 3);
    assert.deepEqual(loaded[0].transitions.map(rule => rule.fromStateId), ['later']);
});

test('rules remain bounded and a Fade rule requests helper capability', t => {
    const many = Array.from({ length: 499 }, (_, index) => ({ fromStateId: `s${index}` }));
    assert.equal(normalizeSourceState(state('destination', 0, { transitions: many })).transitions.length, 499);
    assert.throws(() => normalizeSourceState(state('destination', 0, { transitions: [...many, { fromStateId: 'extra' }] })), /limit/);
    const f = fixture(t);
    f.service.saveSourceState(state('a', 0));
    f.service.saveSourceState(state('b', 100, { transitions: [{ fromStateId: 'a', transitionType: 'fade' }] }));
    assert.match(f.service.getItemFadeCapability().reason, /Checking native item Fade helper/);
});

test('selected rule drives native Fade with its own full animation options', async t => {
    const f = fixture(t);
    f.service.saveSourceState(state('a', 0));
    f.service.saveSourceState(state('b', 100, { transitions: [{
        fromStateId: 'a', transitionType: 'fade', durationMs: 120, easing: 'linear',
        pathType: 'direct', pathCurve: 0.6, waypoints: [{ x: 10, y: 20 }]
    }] }));
    assert.equal((await f.request('apply?id=b')).animation.mode, 'transition');
    assert.equal(f.fades.length, 1);
    assert.equal(f.fades[0].options.durationMs, 120);
    assert.equal(f.fades[0].options.transitionType, 'fade');
    assert.deepEqual(f.fades[0].entry.motion.waypoints, [{ x: 10, y: 20 }]);
});

test('apply selects unique observed origins, falls back on ambiguity, supports forced default, cycle, toggle and draft', async t => {
    const f = fixture(t), s = f.service;
    s.saveSourceState(state('a', 0));
    s.saveSourceState(state('b', 100, { transitions: [{ fromStateId: 'a', transitionType: 'move', durationMs: 40 }] }));
    assert.deepEqual((await f.request('apply?id=b')).animation, { mode: 'transition', fromStateId: 'a' });
    assert.ok(f.writes.length > 1, 'override Move is used instead of the destination Cut');
    assert.equal(f.getPose().positionX, 100);
    assert.deepEqual((await f.request('apply?id=a')).animation, { mode: 'default', fromStateId: null });
    s.saveSourceState({ transitions: [{ fromStateId: 'b', durationMs: 0 }] }, 'a');
    f.setPose({ positionX: 100 });
    assert.deepEqual((await f.request('apply?id=a')).animation, { mode: 'transition', fromStateId: 'b' });
    s.saveSourceState({ transitions: [] }, 'a');
    f.reads.length = 0;
    await f.request('apply?id=a');
    assert.equal(f.reads.includes('GetSceneItemTransform'), false, 'default Cut avoids transform read');
    f.setPose({ positionX: 40 });
    assert.equal((await f.request('apply?id=b')).animation.mode, 'default');
    f.setPose({ positionX: 0 });
    assert.equal((await f.request('apply?id=b&animation=default')).animation.mode, 'default');
    f.setPose({ positionX: 0 });
    assert.equal((await f.request('cycle?id=a')).animation.mode, 'transition');
    f.setPose({ positionX: 0 });
    assert.equal((await f.request('toggle?a=a&b=b', { animation: 'default' })).animation.mode, 'default');
    s.saveSourceState(state('duplicate', 0));
    f.setPose({ positionX: 0 });
    assert.equal((await f.request('apply?id=b')).animation.mode, 'default');
    s.deleteSourceState('duplicate');
    f.setPose({ positionX: 0 });
    const draft = { ...s.getState().sourceStates.find(item => item.id === 'b'), transform: { positionX: 150 } };
    assert.equal((await f.request('apply', { draft })).animation.mode, 'transition');
    assert.equal(s.getState().sourceStates.find(item => item.id === 'b').transform.positionX, 100);
    await assert.rejects(f.request('apply', { draft: { ...draft, transitions: [{ fromStateId: 'b' }] } }), /different|origin/i);
    await assert.rejects(f.request('apply?id=b&animation=invalid'), /animation/);
    assert.ok(f.writes.every(tx => !('boundsWidth' in tx) && !('boundsHeight' in tx)));
    assert.equal(f.getPose().scaleX, -0.5);
    assert.equal(f.getPose().cropLeft, 21);
});

test('interruption retargets from native in-flight geometry with destination default', async t => {
    const f = fixture(t), s = f.service;
    s.saveSourceState(state('a', 0));
    s.saveSourceState(state('b', 100, { transitionType: 'move', durationMs: 350 }));
    s.saveSourceState(state('c', 200, { transitionType: 'move', durationMs: 100, transitions: [{ fromStateId: 'a', transitionType: 'cut' }] }));
    let ready;
    const moved = new Promise(resolve => { ready = resolve; });
    f.onWrite(pose => { if (pose.positionX > 2 && pose.positionX < 98) ready(); });
    const first = f.request('apply?id=b');
    await moved;
    const before = f.getPose().positionX;
    const count = f.writes.length;
    const second = f.request('apply?id=c');
    assert.equal((await first).cancelled, true);
    const result = await second;
    assert.deepEqual(result.animation, { mode: 'default', fromStateId: null });
    assert.ok(Math.abs(f.writes[count].positionX - before) < 3, 'retarget begins at the observed in-flight pose');
    assert.equal(f.getPose().positionX, 200);
});

test('cancellation during origin read returns the draft response without releasing the newer motion', async t => {
    const f = fixture(t), s = f.service;
    s.saveSourceState(state('a', 0));
    const b = s.saveSourceState(state('b', 100, { transitions: [{ fromStateId: 'a' }] })).sourceState;
    s.saveSourceState(state('c', 50, { transitionType: 'move', durationMs: 200 }));
    let releaseRead, readStarted, writeStarted;
    const blockedRead = new Promise(resolve => { releaseRead = resolve; });
    const reading = new Promise(resolve => { readStarted = resolve; });
    const writing = new Promise(resolve => { writeStarted = resolve; });
    let block = true;
    f.onRead(async type => {
        if (type !== 'GetSceneItemTransform' || !block) return;
        block = false;
        readStarted();
        await blockedRead;
    });
    f.onWrite(() => writeStarted());
    const first = f.request('apply', { draft: b });
    await reading;
    const second = f.request('apply?id=c');
    await writing;
    releaseRead();
    assert.deepEqual(await first, {
        ok: true, applied: null, cancelled: true, draft: true,
        animation: { mode: 'default', fromStateId: null }
    });
    assert.equal(f.motionEngine.isActive(target), true);
    assert.equal((await second).cancelled, false);
    assert.equal(f.getPose().positionX, 50);
});
