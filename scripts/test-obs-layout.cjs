const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { computeAspectCrop, computeAnchoredTransform, sceneItemScreenRect, rectToObsTransformPatch, computeBorderScreenRects, computeNativeObsCropPatch, evalPathPoint, evalEasing } = require('../shared/obs-layout.cjs');
const createObsLayoutService = require('../server/services/obs-layout');
const createObsLayoutRoutes = require('../server/routes/obs-layout');

test('OBS Layout math computes exact aspect crops and 9-point anchored resize transforms', () => {
    // 1920x1080 -> 4:3 keeps 1080 height and crops width to 1440
    const crop43 = computeAspectCrop(1920, 1080, { ratio: '4:3', panX: 0, panY: 0, zoom: 1 });
    assert.equal(crop43.outW, 1440);
    assert.equal(crop43.outH, 1080);
    assert.ok(Math.abs(crop43.uvLeft - 0.125) < 0.001);
    assert.ok(Math.abs(crop43.uvRight - 0.875) < 0.001);

    // 1920x1080 -> 1:1 with panX=+100 shifts crop all the way to right edge
    const crop11Right = computeAspectCrop(1920, 1080, { ratio: '1:1', panX: 100, panY: 0, zoom: 1 });
    assert.equal(crop11Right.outW, 1080);
    assert.equal(crop11Right.outH, 1080);
    assert.ok(Math.abs(crop11Right.uvRight - 1.0) < 0.001);

    // Lock-Width + Top-Right anchor: width stays 800, height grows from 450 to 600, top-right corner (1800, 100) stays pinned
    const txTR = {
        positionX: 1000, positionY: 100, scaleX: 800 / 1920, scaleY: 450 / 1080,
        sourceWidth: 1920, sourceHeight: 1080, alignment: 5, boundsType: 'OBS_BOUNDS_NONE'
    };
    const anchored = computeAnchoredTransform(txTR, 1440, 1080, { resizeMode: 'lock-width', anchor: 'tr' });
    assert.ok(Math.abs(anchored.nextRect.width - 800) < 0.1);
    assert.ok(Math.abs(anchored.nextRect.height - 600) < 0.1);
    assert.ok(Math.abs((anchored.nextRect.left + anchored.nextRect.width) - 1800) < 0.1, 'right edge stays pinned at 1800');
    assert.ok(Math.abs(anchored.nextRect.top - 100) < 0.1, 'top edge stays pinned at 100');

    // Lock-Height + Center anchor: height stays 450, width shrinks from 800 to 600, center (1400, 325) stays pinned
    const centered = computeAnchoredTransform(txTR, 1440, 1080, { resizeMode: 'lock-height', anchor: 'c' });
    assert.ok(Math.abs(centered.nextRect.height - 450) < 0.1);
    assert.ok(Math.abs(centered.nextRect.width - 600) < 0.1);
    assert.ok(Math.abs((centered.nextRect.left + centered.nextRect.width / 2) - 1400) < 0.1);
    assert.ok(Math.abs((centered.nextRect.top + centered.nextRect.height / 2) - 325) < 0.1);

    const rect = sceneItemScreenRect(txTR);
    assert.equal(rect.left, 1000);
    assert.equal(rect.top, 100);

    // Bounded items (OBS_BOUNDS_SCALE_INNER) must use boundsWidth/boundsHeight even when obs-websocket reports raw tx.width/height
    const boundedRect = sceneItemScreenRect({
        positionX: 0, positionY: 0, alignment: 5,
        sourceWidth: 640, sourceHeight: 480, width: 640, height: 480, scaleX: 1, scaleY: 1,
        boundsType: 'OBS_BOUNDS_SCALE_INNER', boundsWidth: 1920, boundsHeight: 1080
    });
    assert.equal(boundedRect.width, 1920);
    assert.equal(boundedRect.height, 1080);
});

test('OBS Layout & Aspect Studio enforces opt-in gate, generates Lua script, morphs aspect, and applies saved layouts', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-obs-layout-'));
    let enabled = false;
    const obsCalls = [];
    const mockObs = {
        getStatus: () => ({ enabled: true, connected: true }),
        callRequest: async (type, data) => {
            obsCalls.push({ type, data });
            if (type === 'GetVideoSettings') return { baseWidth: 1920, baseHeight: 1080 };
            if (type === 'GetSceneList') return { currentProgramSceneName: 'Main', scenes: [{ sceneName: 'Main' }] };
            if (type === 'GetSceneItemList') {
                return {
                    sceneItems: [{
                        sceneItemId: 11, sceneItemIndex: 0, sourceName: 'Facecam', inputKind: 'macos-avcapture',
                        sceneItemEnabled: true, sceneItemLocked: false,
                        sceneItemTransform: {
                            positionX: 1000, positionY: 100, scaleX: 0.5, scaleY: 0.5,
                            sourceWidth: 1920, sourceHeight: 1080, alignment: 5, boundsType: 'OBS_BOUNDS_NONE'
                        }
                    }]
                };
            }
            if (type === 'GetSceneItemTransform') {
                return {
                    sceneItemTransform: {
                        positionX: 1000, positionY: 100, scaleX: 0.5, scaleY: 0.5,
                        sourceWidth: 1920, sourceHeight: 1080, alignment: 5, boundsType: 'OBS_BOUNDS_NONE'
                    }
                };
            }
            if (type === 'GetSourceFilterList') {
                return { filters: [{ filterName: 'StreamPulse Aspect', filterKind: 'streampulse_aspect_filter' }] };
            }
            return {};
        }
    };

    const service = createObsLayoutService({ dataDir: dir });
    const route = createObsLayoutRoutes({
        obsLayoutService: service,
        obsService: mockObs,
        isObsLayoutEnabled: () => enabled
    });
    const server = http.createServer(async (req, res) => {
        const u = new URL(req.url, 'http://127.0.0.1');
        if (!await route(req, res, u, u.pathname)) { res.writeHead(404); res.end(); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(async () => {
        await new Promise(resolve => server.close(resolve));
        fs.rmSync(dir, { recursive: true, force: true });
    });
    const base = `http://127.0.0.1:${server.address().port}`;

    // Lua script is generated on disk & downloadable
    assert.ok(fs.existsSync(service.getState().luaScriptPath));
    const luaRes = await fetch(`${base}/api/obs-layout/lua`);
    assert.equal(luaRes.status, 200);
    assert.ok((await luaRes.text()).includes('streampulse_aspect_filter'));

    // Opt-in disabled -> interactive endpoints return 403
    assert.equal((await fetch(`${base}/api/obs-layout/scenes`)).status, 403);
    assert.equal((await fetch(`${base}/api/obs-layout/aspect`, {
        method: 'POST', body: JSON.stringify({ sourceName: 'Facecam', ratio: '4:3' })
    })).status, 403);

    // Enable module -> scenes & aspect morph work
    enabled = true;
    const scenesRes = await (await fetch(`${base}/api/obs-layout/scenes`)).json();
    assert.deepEqual(scenesRes.scenes, ['Main']);

    const morphRes = await (await fetch(`${base}/api/obs-layout/aspect`, {
        method: 'POST',
        body: JSON.stringify({ sourceName: 'Facecam', sceneName: 'Main', ratio: '4:3', resizeMode: 'lock-width', anchor: 'tr', durationMs: 0 })
    })).json();
    assert.equal(morphRes.ok, true);
    assert.equal(morphRes.aspect.ratio, '4:3');
    assert.ok(obsCalls.some(c => c.type === 'SetSceneItemTransform' && c.data.sceneItemId === 11));

    // Save and apply a Layout Preset
    const savedLayout = await (await fetch(`${base}/api/obs-layout/layouts`, {
        method: 'POST',
        body: JSON.stringify({
            name: 'Retro 4:3',
            sceneName: 'Main',
            durationMs: 0,
            items: [{ sourceName: 'Facecam', visible: true, transform: { positionX: 900, positionY: 120, scaleX: 0.5, scaleY: 0.5 } }]
        })
    })).json();
    assert.equal(savedLayout.ok, true);
    obsCalls.length = 0;

    const applyRes = await (await fetch(`${base}/api/obs-layout/layouts/apply?id=${savedLayout.layout.id}`)).json();
    assert.equal(applyRes.ok, true);
    assert.equal(applyRes.itemsAnimated, 1);
    assert.ok(obsCalls.some(c => c.type === 'SetSceneItemTransform' && c.data.sceneItemTransform.positionX === 900));
});

test('Border screen rects, native OBS crop fallback, and movement path evaluation are accurate', () => {
    const txFacecam = {
        positionX: 524.5, positionY: 230, alignment: 5, boundsAlignment: 0,
        sourceWidth: 2430, sourceHeight: 1590, scaleX: 1, scaleY: 1,
        boundsType: 'OBS_BOUNDS_SCALE_TO_HEIGHT', boundsWidth: 940, boundsHeight: 546
    };
    const prof = {
        placement: 'outside', pad: 255, autoScale: true, baseWidth: 1920, baseHeight: 1080,
        inner: { enabled: true, thickness: 24, gap: 0 }, outer: { enabled: true, thickness: 2, gap: 0 }, seamOverlap: 1
    };
    const bRects = computeBorderScreenRects(txFacecam, prof);
    assert.equal(bRects.baseW, 1920);
    assert.equal(bRects.baseH, 1080);
    assert.equal(bRects.pad, 255);
    assert.ok(bRects.borderOuterRect.left > 640 && bRects.borderOuterRect.left < 670);
    assert.ok(bRects.contentRect.width < bRects.borderOuterRect.width);

    const nativeCrop = computeNativeObsCropPatch(2430, 1590, { ratio: '4:3' }, 255);
    assert.equal(nativeCrop.cropLeft, 495);
    assert.equal(nativeCrop.cropRight, 495);
    assert.equal(nativeCrop.effW, 1440);
    assert.equal(nativeCrop.effH, 1080);

    const arcMid = evalPathPoint(0, 500, 1000, 500, 0.5, { pathType: 'arc-up', pathCurve: 0.3 });
    assert.ok(arcMid.y < 500, 'arc-up bends upward at midpoint');
    const customMid = evalPathPoint(0, 0, 1000, 0, 0.5, { pathType: 'custom', controlPoint: { x: 500, y: 400 } });
    assert.equal(customMid.x, 500);
    assert.equal(customMid.y, 200);
    assert.equal(evalEasing(0, 'ease-in-out'), 0);
    assert.equal(evalEasing(1, 'overshoot'), 1);
    // Multi-waypoint De Casteljau cubic curve
    const wpMid = evalPathPoint(0, 0, 1000, 0, 0.5, { pathType: 'custom', waypoints: [{ x: 250, y: 400 }, { x: 750, y: 400 }] });
    assert.equal(wpMid.x, 500);
    assert.equal(wpMid.y, 300);
});

test('cropped nested scenes round-trip without uncropping, scaling or losing flips and rotation', () => {
    for (const scaleX of [0.5, -0.5]) {
        const tx = {
            sourceWidth: 1920, sourceHeight: 1080, width: 960, height: 540,
            cropLeft: 420, cropRight: 420, cropTop: 40, cropBottom: 40,
            positionX: 500, positionY: 200, alignment: 5, scaleX, scaleY: 0.5,
            boundsType: 'OBS_BOUNDS_NONE', rotation: 30
        };
        const rect = sceneItemScreenRect(tx);
        assert.equal(rect.width, 540);
        assert.equal(rect.height, 500);
        const patch = rectToObsTransformPatch(tx, { ...rect, rotation: tx.rotation });
        assert.equal(patch.scaleX, scaleX);
        assert.equal(patch.scaleY, 0.5);
        assert.equal(patch.rotation, 30);
        assert.equal(patch.positionX, 500);
    }
});

test('source states isolate item identities, persist masks, cycle and toggle actual OBS state', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-source-states-'));
    const items = [11, 12].map(sceneItemId => ({
        sceneItemId, sourceName: 'Shared Camera', sceneItemEnabled: true,
        sceneItemTransform: {
            sourceWidth: 1920, sourceHeight: 1080, positionX: 0, positionY: 0, alignment: 5,
            boundsAlignment: 0, boundsType: 'OBS_BOUNDS_NONE', scaleX: -0.5, scaleY: 0.5,
            cropLeft: 100, cropRight: 100, cropTop: 0, cropBottom: 0, rotation: 0
        }
    }));
    let connected = true;
    const calls = [];
    const mockObs = {
        getStatus: () => ({ connected }),
        async callRequest(type, data) {
            calls.push({ type, data });
            if (type === 'GetSceneItemList') return { sceneItems: items };
            const item = items.find(i => i.sceneItemId === data?.sceneItemId);
            if (type === 'GetSceneItemTransform') return { sceneItemTransform: { ...item.sceneItemTransform } };
            if (type === 'GetSceneItemEnabled') return { sceneItemEnabled: item.sceneItemEnabled };
            if (type === 'SetSceneItemTransform') Object.assign(item.sceneItemTransform, data.sceneItemTransform);
            if (type === 'SetSceneItemEnabled') item.sceneItemEnabled = data.sceneItemEnabled;
            return {};
        }
    };
    const service = createObsLayoutService({ dataDir: dir });
    const route = createObsLayoutRoutes({ obsLayoutService: service, obsService: mockObs, isObsLayoutEnabled: () => true });
    const server = http.createServer(async (req, res) => {
        const u = new URL(req.url, 'http://fixture');
        await route(req, res, u, u.pathname);
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(async () => { await new Promise(resolve => server.close(resolve)); fs.rmSync(dir, { recursive: true, force: true }); });
    const base = `http://127.0.0.1:${server.address().port}/api/obs-layout`;
    const request = async (endpoint, body, method = 'POST') => {
        const response = await fetch(base + endpoint, body === undefined ? undefined : { method, body: JSON.stringify(body) });
        const result = await response.json();
        assert.equal(response.status, 200, JSON.stringify(result));
        return result;
    };
    const a = (await request('/source-states', { name: 'Corner', sceneName: 'Main', sceneItemId: 11,
        sourceName: 'Shared Camera', transform: { positionX: 100, scaleX: -0.5, sourceWidth: 1920, cropLeft: 400 },
        applyMask: { transform: true, crop: false, visible: false }, durationMs: 0 })).sourceState;
    const b = (await request('/source-states', { ...a, id: undefined, name: 'Large', transform: { positionX: 300 } })).sourceState;
    const other = (await request('/source-states', { ...a, id: undefined, sceneItemId: 12, name: 'Other', transform: { positionY: 500 } })).sourceState;
    await request(`/source-states/apply?id=${a.id}`);
    assert.equal(items[0].sceneItemTransform.positionX, 100);
    assert.equal(items[0].sceneItemTransform.cropLeft, 100);
    assert.equal(items[1].sceneItemTransform.positionX, 0);
    assert.ok(!calls.some(c => c.type.startsWith('SetSourceFilter') || c.type === 'CreateSourceFilter'));
    assert.ok(!('sourceWidth' in a.transform));
    const aspectConflict = await fetch(`${base}/aspect`, {
        method: 'POST', body: JSON.stringify({ sourceName: 'Shared Camera', sceneName: 'Main', ratio: '1:1' })
    });
    assert.equal(aspectConflict.status, 409);
    assert.equal(service.getState().sources['Shared Camera'], undefined, 'crop replacement must fail before changing saved aspect');
    const cropOnly = (await request('/source-states', { ...a, id: undefined, name: 'Tight crop',
        applyMask: { transform: false, crop: true, visible: false },
        transform: { positionX: 999, scaleX: 4, cropLeft: 220, cropRight: 220 } })).sourceState;
    await request(`/source-states/apply?id=${cropOnly.id}`);
    assert.equal(items[0].sceneItemTransform.positionX, 100);
    assert.equal(items[0].sceneItemTransform.scaleX, -0.5);
    assert.equal(items[0].sceneItemTransform.cropLeft, 220);
    await request(`/source-states/${cropOnly.id}`, {}, 'DELETE');
    assert.deepEqual((await request('/source-states/status')).items[0].activeStateIds, [a.id]);
    items[0].sceneItemTransform.positionX = 180;
    assert.equal((await request('/source-states/status')).items[0].status, 'modified');
    await request(`/source-states/cycle?id=${a.id}&dir=next`);
    assert.equal(items[0].sceneItemTransform.positionX, 100);
    await request(`/source-states/cycle?id=${a.id}&dir=next`);
    assert.equal(items[0].sceneItemTransform.positionX, 300);
    await request(`/source-states/toggle?a=${a.id}&b=${b.id}`);
    assert.equal(items[0].sceneItemTransform.positionX, 100);
    await request('/source-states/reorder', { ids: [other.id, b.id, a.id] });
    const reloaded = createObsLayoutService({ dataDir: dir });
    assert.deepEqual(reloaded.getState().sourceStates.map(s => s.id), [other.id, b.id, a.id]);
    const badToggle = await fetch(`${base}/source-states/toggle?a=${a.id}&b=${other.id}`);
    assert.equal(badToggle.status, 400);
    items[0].sourceName = 'Renamed in OBS';
    assert.equal((await request('/source-states/status')).items.find(i => i.sceneItemId === 11).status, 'unavailable');
    assert.equal((await fetch(`${base}/source-states/apply?id=${a.id}`)).status, 400);
    await request(`/source-states/${a.id}`, { sourceName: 'Renamed in OBS' }, 'PATCH');
    await request(`/source-states/apply?id=${a.id}`);
    const repaired = (await request('/source-states/status')).items.filter(i => i.sceneItemId === 11);
    assert.deepEqual(repaired.find(i => i.sourceName === 'Renamed in OBS').activeStateIds, [a.id]);
    assert.equal(repaired.find(i => i.sourceName === 'Shared Camera').status, 'unavailable', 'stale bindings must not hide a repaired binding sharing the item ID');
    connected = false;
    assert.equal((await request('/source-states/status')).items[0].status, 'unavailable');
});

test('group child source states validate container membership and do not target another occurrence', async () => {
    const { resolveTarget } = require('../server/services/obs-layout-targets');
    const obs = { async callRequest(type, data) {
        if (type === 'GetSceneItemList') return { sceneItems: [{ sourceName: 'Cameras', sceneItemId: 10, isGroup: true }] };
        assert.equal(type, 'GetGroupSceneItemList');
        assert.equal(data.sceneName, 'Cameras');
        return { sceneItems: [{ sourceName: 'Camera', sceneItemId: 20 }, { sourceName: 'Camera', sceneItemId: 21 }] };
    } };
    assert.equal((await resolveTarget(obs, { sceneName: 'Main', containerName: 'Cameras', sourceName: 'Camera', sceneItemId: 21 })).sceneItemId, 21);
    await assert.rejects(resolveTarget(obs, { sceneName: 'Main', containerName: 'Other Group', sourceName: 'Camera', sceneItemId: 21 }), /no longer/);
    await assert.rejects(resolveTarget(obs, { sceneName: 'Main', containerName: 'Cameras', sourceName: 'Camera' }), /ambiguous/);
});

test('failed OBS writes are reported and motion ownership is released', async () => {
    const createMotion = require('../server/services/obs-layout-motion');
    const target = { sceneName: 'Main', sceneItemId: 1, sourceName: 'Camera', to: { positionX: 50 } };
    const engine = createMotion({ obsService: { async callRequest(type) {
        if (type === 'GetSceneItemTransform') return { sceneItemTransform: { positionX: 0 } };
        if (type === 'GetSceneItemEnabled') return { sceneItemEnabled: true };
        throw new Error('fictional OBS failure');
    } } });
    await assert.rejects(engine.animate([target], { durationMs: 0, itemLocal: true }), /fictional OBS failure/);
    assert.equal(engine.isActive(target), false);
});

test('item motion permits concurrency and supersedes only the same item from live geometry', async () => {
    const createMotion = require('../server/services/obs-layout-motion');
    const values = new Map([[1, 0], [2, 0]]);
    const engine = createMotion({ obsService: {
        async callRequest(type, data) {
            if (type === 'GetSceneItemTransform') return { sceneItemTransform: { positionX: values.get(data.sceneItemId), positionY: 0 } };
            if (type === 'GetSceneItemEnabled') return { sceneItemEnabled: true };
            if (type === 'SetSceneItemTransform') values.set(data.sceneItemId, data.sceneItemTransform.positionX);
            return {};
        }
    } });
    const entry = (id, x) => ({ sceneName: 'Main', sceneItemId: id, sourceName: `Source ${id}`, to: { positionX: x } });
    const first = engine.animate([entry(1, 200)], { durationMs: 140, itemLocal: true });
    const other = engine.animate([entry(2, 400)], { durationMs: 140, itemLocal: true });
    await new Promise(resolve => setTimeout(resolve, 40));
    assert.ok(values.get(1) > 0);
    const replacement = engine.animate([entry(1, 700)], { durationMs: 80, itemLocal: true });
    assert.equal((await first).cancelled, true);
    await Promise.all([other, replacement]);
    assert.equal(values.get(1), 700);
    assert.equal(values.get(2), 400);
    assert.equal(engine.isActive(entry(1)), false);
});

test('motion batches concurrent writes and cancellation wakes a delayed item', async () => {
    const createMotion = require('../server/services/obs-layout-motion');
    const batches = [];
    const obsService = {
        async callRequest(type) {
            if (type === 'GetSceneItemTransform') return { sceneItemTransform: { positionX: 0 } };
            if (type === 'GetSceneItemEnabled') return { sceneItemEnabled: true };
            throw new Error('writes must be batched');
        },
        async callRequestBatch(requests) {
            batches.push(requests);
            return requests.map(() => ({ requestStatus: { result: true } }));
        }
    };
    const engine = createMotion({ obsService });
    const target = id => ({ sceneName: 'Main', sceneItemId: id, sourceName: `Source ${id}`, to: { positionX: 100 } });
    await engine.animate([target(1), target(2)], { durationMs: 0, itemLocal: true });
    assert.equal(batches.length, 1);
    assert.equal(batches[0].length, 2);
    const delayed = engine.animate([{ ...target(1), motion: { delayMs: 2000 } }], { durationMs: 100, itemLocal: true });
    await new Promise(resolve => setTimeout(resolve, 10));
    const next = engine.animate([target(1)], { durationMs: 0, itemLocal: true });
    const completed = await Promise.race([
        Promise.all([delayed, next]),
        new Promise((_, reject) => {
            const timer = setTimeout(() => reject(new Error('superseding a delayed item must not wait for its delay')), 500);
            timer.unref();
        })
    ]);
    assert.equal(completed[0].cancelled, true);
    assert.equal(completed[1].cancelled, false);
});

test('real Layout Studio keeps previews local and live-syncs cropped layer edits', { timeout: 30000 }, async t => {
    const puppeteer = require('puppeteer');
    const { createStaticRouter } = require('../server/static-router');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-layout-browser-'));
    const service = createObsLayoutService({ dataDir: dir });
    const tx = {
        positionX: 100, positionY: 100, sourceWidth: 1920, sourceHeight: 1080,
        width: 960, height: 540, scaleX: -0.5, scaleY: 0.5, rotation: 30,
        boundsType: 'OBS_BOUNDS_NONE', alignment: 5, boundsAlignment: 0,
        cropLeft: 420, cropRight: 420, cropTop: 0, cropBottom: 0
    };
    const sources = [11, 12].map(sceneItemId => ({
        sceneItemId, sceneItemIndex: sceneItemId - 11, sourceName: 'Fictional Nested Scene', inputKind: 'scene',
        sceneItemEnabled: true, sceneItemLocked: false, sceneItemTransform: { ...tx }
    }));
    const { sourceState } = service.saveSourceState({
        name: 'Large', sceneName: 'Main', sceneItemId: 11, sourceName: sources[0].sourceName,
        transform: { ...tx, positionX: 800, scaleX: -0.75, scaleY: 0.75 }, durationMs: 0, transitionType: 'cut'
    });
    for (const [id, positionX] of [['scene-from', 100], ['scene-to', 800]]) service.saveLayout({
        id, name: id, sceneName: 'Main', durationMs: 450, transitionType: 'move', pathType: 'custom',
        items: [{ sceneItemId: 11, sourceName: sources[0].sourceName, visible: true, transform: { ...tx, positionX }, motion: { pathType: 'custom', waypoints: [{ x: 500, y: 450 }] } }]
    });
    const writes = [];
    let obsReadDelay = 0;
    let rejectNextTransform = false;
    let transformReply = null, transformReceived = null, releaseTransform = null;
    const obs = {
        getStatus: () => ({ connected: true }),
        async callRequest(type, data) {
            if (type === 'GetSceneList') return { scenes: [{ sceneName: 'Main' }], currentProgramSceneName: 'Main' };
            if (type === 'GetVideoSettings') return { baseWidth: 1920, baseHeight: 1080 };
            if (type === 'GetSceneItemList') return { sceneItems: sources };
            if (type === 'GetSourceFilterList') return { filters: [] };
            const item = sources.find(item => item.sceneItemId === data?.sceneItemId);
            if (type === 'GetSceneItemTransform' || type === 'GetSceneItemEnabled') {
                if (obsReadDelay) await new Promise(resolve => setTimeout(resolve, obsReadDelay));
                return type === 'GetSceneItemTransform' ? { sceneItemTransform: { ...item.sceneItemTransform } } : { sceneItemEnabled: item.sceneItemEnabled };
            }
            if (type.startsWith('Set') || type.startsWith('Create')) writes.push({ type, data });
            if (type === 'SetSceneItemTransform') {
                if (rejectNextTransform) { rejectNextTransform = false; throw new Error('Fictional OBS write failure'); }
                Object.assign(item.sceneItemTransform, data.sceneItemTransform);
                if (transformReply) {
                    const reply = transformReply;
                    transformReply = null;
                    transformReceived();
                    await reply;
                }
            }
            if (type === 'SetSceneItemEnabled') item.sceneItemEnabled = data.sceneItemEnabled;
            if (type === 'SetSceneItemIndex') {
                sources.splice(sources.indexOf(item), 1);
                sources.splice(data.sceneItemIndex, 0, item);
                sources.forEach((source, index) => { source.sceneItemIndex = index; });
            }
            return {};
        }
    };
    const route = createObsLayoutRoutes({ obsLayoutService: service, obsService: obs, isObsLayoutEnabled: () => true });
    const rootDir = path.resolve(__dirname, '..');
    const router = createStaticRouter({ rootDir, publicDir: path.join(rootDir, 'public') });
    let helperChecks = 0;
    let activeLiveWrites = 0, peakLiveWrites = 0;
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://fixture');
        if (obsReadDelay && url.pathname === '/api/obs-layout/transform') {
            activeLiveWrites++;
            peakLiveWrites = Math.max(peakLiveWrites, activeLiveWrites);
            res.once('finish', () => { activeLiveWrites--; });
        }
        if (url.pathname === '/api/obs-layout/source-states/status' && url.searchParams.get('checkHelper') === '1') helperChecks++;
        if (await route(req, res, url, url.pathname)) return;
        if (url.pathname.startsWith('/api/')) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{}'); return; }
        if (!router.handleRequest(req, res)) { res.writeHead(404); res.end(); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    let browser;
    t.after(async () => {
        releaseTransform?.();
        await service.dispose?.();
        await browser?.close();
        await new Promise(resolve => server.close(resolve));
        fs.rmSync(dir, { recursive: true, force: true });
    });
    browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setRequestInterception(true);
    page.on('request', request => new URL(request.url()).hostname === '127.0.0.1' ? request.continue() : request.abort());
    await page.evaluateOnNewDocument(() => {
        const request = window.requestAnimationFrame.bind(window);
        const cancel = window.cancelAnimationFrame.bind(window);
        window.__layoutRafs = new Set();
        window.requestAnimationFrame = callback => {
            const id = request(time => { window.__layoutRafs.delete(id); callback(time); });
            window.__layoutRafs.add(id);
            return id;
        };
        window.cancelAnimationFrame = id => { window.__layoutRafs.delete(id); cancel(id); };
    });
    await page.setViewport({ width: 1500, height: 1000 });
    await page.goto(`http://127.0.0.1:${server.address().port}/tools/obs-layout.html`);
    await page.waitForSelector('[data-layer-id="11"]');
    await page.click('[data-layer-id="11"]');
    assert.equal(await page.$eval('#ol-w', input => input.value), '540', 'stage dimensions use native crop, not uncropped OBS width');
    await page.click('#ol-state-browse');
    assert.equal(await page.$eval('[data-left-tab="states"]', button => button.getAttribute('aria-selected')), 'true', 'states have a first-class, directly reachable view');
    assert.equal(await page.$('.ol-inspector-sticky #ol-state-list'), null, 'the inspector no longer duplicates the state library');
    await page.click('#ol-state-capture');
    await page.type('#ol-state-name', 'Cropped Corner');
    await page.select('#ol-state-pathType', 'custom');
    await page.click('#ol-state-waypoint-add');
    await page.$eval('[data-coordinate="x"]', input => { input.value = '500'; input.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.$eval('[data-coordinate="y"]', input => { input.value = '250'; input.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.click('#ol-state-save');
    await page.waitForFunction(() => document.getElementById('ol-state-save').textContent === 'Saved');
    const captured = service.getState().sourceStates.find(s => s.name === 'Cropped Corner');
    assert.equal(captured.transform.scaleX, -0.5);
    assert.equal(captured.transform.cropLeft, 420);
    assert.equal(captured.transform.rotation, 30);
    assert.equal(captured.sceneItemId, 11);
    assert.equal(captured.transform.sourceWidth, undefined);
    assert.equal(captured.pathType, 'custom');
    assert.deepEqual(captured.waypoints, [{ x: 500, y: 250 }]);
    assert.equal(writes.length, 0, 'capture must not apply to OBS');

    await page.click('[data-left-tab="layouts"]');
    await page.type('#ol-layout-name', 'Cropped Scene Layout');
    await page.click('#ol-btn-save-layout');
    await page.waitForFunction(() => document.getElementById('ol-layout-name').value === '');
    const layout = service.getState().layouts.find(l => l.name === 'Cropped Scene Layout');
    assert.deepEqual(layout.items.map(item => item.sceneItemId), [11, 12]);
    assert.equal(layout.items[0].transform.scaleX, -0.5);
    assert.equal(layout.items[0].transform.alignment, 5);
    assert.equal(layout.items[0].transform.cropLeft, 420);
    await page.click('[data-preview-layout="scene-to"]');
    await page.select('#ol-motion-from-select', 'scene-from');
    await page.$eval('#ol-motion-scrub', input => { input.value = '25'; input.dispatchEvent(new Event('input', { bubbles: true })); });
    assert.notEqual(await page.$('.ol-path-svg[data-motion-owner="layout"]'), null, 'scene layouts use the same path renderer');
    await page.evaluate(() => { window.__scenePreviewBox = document.querySelector('.ol-item-box[data-id="11"]'); });
    await page.$eval('#ol-motion-scrub', input => { input.value = '75'; input.dispatchEvent(new Event('input', { bubbles: true })); });
    assert.equal(await page.evaluate(() => window.__scenePreviewBox === document.querySelector('.ol-item-box[data-id="11"]')), true, 'scene scrubbing updates geometry without remounting all source boxes');
    assert.equal(await page.evaluate(() => {
        const button = document.getElementById('ol-btn-play-preview');
        button.click();
        const playing = button.textContent === 'Pause';
        button.click();
        return playing && button.textContent === 'Play';
    }), true, 'the shared scene playback controller supports immediate, explicit pause');
    await page.waitForFunction(() => window.__layoutRafs.size === 0);
    assert.equal(writes.length, 0, 'shared scene preview remains off air');
    await page.click('#ol-btn-exit-path');

    await page.click('[data-left-tab="states"]');
    await page.click('#ol-live-sync');
    const row = `#ol-state-list [data-state-row="${sourceState.id}"]`;
    await page.click(`${row} [data-state-action="preview"]`);
    await page.waitForSelector('#ol-state-motion-bar:not([hidden])');
    await page.select('#ol-state-from', captured.id);
    await page.click('#ol-state-swap');
    assert.equal(await page.$eval('#ol-state-to', input => input.value), captured.id, 'Swap makes the previous From state editable');
    assert.equal(await page.$eval('#ol-state-from', input => input.value), sourceState.id);
    await page.click('#ol-state-swap');
    assert.equal(await page.$eval('#ol-state-to', input => input.value), sourceState.id, 'Swap can restore the original incoming motion');
    await page.select('#ol-state-transitionType', 'move');
    await page.$eval('#ol-state-durationMs', input => { input.value = '450'; input.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.select('#ol-state-pathType', 'custom');
    await page.click('#ol-state-waypoint-add');
    await page.waitForSelector('[data-motion-owner="state"][data-cp-index="0"]');
    await page.evaluate(() => { window.__statePreviewBox = document.querySelector('.ol-item-box[data-id="11"]'); });
    const waypoint = await (await page.$('[data-motion-owner="state"][data-cp-index="0"]')).boundingBox();
    await page.mouse.move(waypoint.x + waypoint.width / 2, waypoint.y + waypoint.height / 2);
    await page.mouse.down();
    await page.mouse.move(waypoint.x + waypoint.width / 2 + 25, waypoint.y + waypoint.height / 2 + 35, { steps: 6 });
    await page.mouse.up();
    assert.equal(await page.evaluate(() => window.__statePreviewBox === document.querySelector('.ol-item-box[data-id="11"]')), true, 'dragging a bend updates only the shared path layer, not the canvas DOM');
    await page.$eval('#ol-state-scrub', input => { input.value = '50'; input.dispatchEvent(new Event('input', { bubbles: true })); });
    assert.equal(await page.evaluate(() => {
        const canvas = document.getElementById('ol-canvas');
        const scale = canvas.getBoundingClientRect().width / 1920;
        const box = canvas.querySelector('[data-id="11"]');
        const curve = canvas.querySelector('.ol-path-svg[data-motion-owner="state"] .ol-curve-hit');
        const point = curve.points.getItem(20);
        return Math.abs((parseFloat(box.style.left) + parseFloat(box.style.width) / 2) / scale - point.x) < 1;
    }), true, 'scrubbed motion follows the displayed curve, including anchor-to-center projection');
    assert.equal(await page.evaluate(() => {
        const button = document.getElementById('ol-state-play');
        button.click();
        const playing = button.textContent === 'Pause';
        button.click();
        return playing && button.textContent === 'Play';
    }), true, 'state playback uses the same explicit pause behavior');
    await page.waitForFunction(() => window.__layoutRafs.size === 0);
    await page.select('#ol-state-transitionType', 'fade');
    assert.equal(await page.$eval('#ol-state-fade-warning', node => node.hidden), false, 'missing helper is explained before live Fade');
    await page.click('#ol-state-helper-check');
    await page.waitForFunction(() => !document.getElementById('ol-state-helper-check').disabled);
    assert.equal(helperChecks, 1, 'Check helper requests a fresh acknowledged capability check');
    assert.equal(await page.$eval('#ol-state-fade-reason', node => node.textContent.startsWith('Checking')), false, 'manual checks finish with a confirmed result, not a stale pending status');
    await page.$eval('#ol-state-scrub', input => { input.value = '25'; input.dispatchEvent(new Event('input', { bubbles: true })); });
    const fadeOut = await page.$eval('.ol-item-box[data-id="11"]', node => ({ left: node.style.left, opacity: Number(node.style.opacity) }));
    await page.$eval('#ol-state-scrub', input => { input.value = '75'; input.dispatchEvent(new Event('input', { bubbles: true })); });
    const fadeIn = await page.$eval('.ol-item-box[data-id="11"]', node => ({ left: node.style.left, opacity: Number(node.style.opacity) }));
    assert.equal(fadeOut.opacity, 0.5);
    assert.equal(fadeIn.opacity, 0.5);
    assert.notEqual(fadeOut.left, fadeIn.left, 'Fade swaps the pose only while fully hidden');
    assert.equal(writes.length, 0, 'preview must remain local even with Live Sync enabled');
    page.once('dialog', dialog => dialog.dismiss());
    await page.click('[data-left-tab="layers"]');
    assert.equal(await page.$eval('[data-left-tab="states"]', node => node.getAttribute('aria-selected')), 'true', 'unsaved motion cannot be silently discarded by switching views');
    page.once('dialog', dialog => dialog.accept());
    await page.click('#ol-state-cancel');
    await page.click(`${row} [data-state-action="preview"]`);
    assert.deepEqual(errors, [], 'editor interaction has no browser errors');
    await page.waitForFunction(selector => !document.querySelector(selector)?.disabled, {}, `${row} [data-state-action="apply"]`);
    await page.click(`${row} [data-state-action="apply"]`);
    await page.waitForSelector('#ol-confirm-modal:not([hidden])');
    assert.equal(writes.length, 0, 'apply still requires explicit confirmation');
    await page.click('#ol-confirm-ok');
    await page.waitForFunction(() => document.getElementById('ol-notice').textContent.startsWith('Applied "Large"'));
    assert.equal(sources[0].sceneItemTransform.positionX, 800);
    assert.equal(sources[1].sceneItemTransform.positionX, 100, 'other occurrence of the same nested scene stays unchanged');
    await page.click('#ol-state-cancel');
    await page.click('#ol-live-sync');
    await page.$eval('#ol-x', input => { input.value = '150'; input.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.waitForSelector('#ol-pending-bar:not([hidden])');
    await page.click('[data-left-tab="layers"]');
    assert.equal(await page.$('[data-act="up"], [data-act="down"]'), null, 'layer order has no arrow buttons');
    const grip = await page.$('[data-layer-id="11"] [data-layer-grip]');
    const handleBounds = await grip.boundingBox();
    const targetBounds = await (await page.$('[data-layer-id="12"]')).boundingBox();
    await page.mouse.move(handleBounds.x + handleBounds.width / 2, handleBounds.y + handleBounds.height / 2);
    await page.mouse.down();
    await page.mouse.move(targetBounds.x + 30, targetBounds.y + 3, { steps: 6 });
    await page.mouse.up();
    await page.waitForFunction(() => document.getElementById('ol-notice').textContent === 'Layer order updated in OBS.');
    assert.equal(writes.filter(write => write.type === 'SetSceneItemIndex').length, 1, 'a drag makes one final OBS order write');
    assert.equal(sources.at(-1).sceneItemId, 11, 'visual top maps to the highest OBS index');
    assert.equal(await page.$eval('#ol-x', input => input.value), '150', 'reordering preserves staged geometry');
    assert.equal(await page.$eval('#ol-pending-bar', bar => bar.hidden), false, 'reordering does not discard the staged draft');
    await page.waitForFunction(() => window.__layoutRafs.size === 0);
    await page.setViewport({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'mobile has no horizontal page overflow');
    await page.click('[data-left-tab="states"]');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'compact states also fit mobile');
    await page.click(`${row} [data-state-action="preview"]`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'the inline motion editor and timeline fit mobile');
    await page.waitForFunction(() => window.__layoutRafs.size === 0);
    await page.click('#ol-state-cancel');
    await page.setViewport({ width: 1500, height: 1000 });
    await page.click('[data-left-tab="layers"]');
    await page.click('#ol-live-sync');
    await page.click('#ol-snap-edges');
    await page.$eval('.ol-item-box[data-id="11"]', node => node.scrollIntoView({ block: 'center' }));
    const liveBox = await (await page.$('.ol-item-box[data-id="11"]')).boundingBox();
    const liveWrites = writes.length;
    obsReadDelay = 35;
    await page.mouse.move(liveBox.x + liveBox.width / 2, liveBox.y + liveBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(liveBox.x + liveBox.width / 2 + 100, liveBox.y + liveBox.height / 2 + 65, { steps: 30 });
    assert.ok(writes.length > liveWrites, 'Live Sync must update OBS during a drag even when OBS reads take longer than the throttle interval');
    await page.mouse.up();
    await page.waitForNetworkIdle({ idleTime: 100 });
    assert.ok(writes.length > liveWrites, 'normal stage dragging with Live Sync must write to OBS');
    assert.ok(Math.abs(sources.find(item => item.sceneItemId === 11).sceneItemTransform.positionX - Number(await page.$eval('#ol-x', input => input.value))) <= 0.5, 'OBS receives the final dragged position');
    const synced = sources.find(item => item.sceneItemId === 11).sceneItemTransform;
    const finalX = synced.positionX;
    const resizeHandle = await (await page.$('.ol-item-box[data-id="11"] [data-h="se"]')).boundingBox();
    const resizeWrites = writes.length;
    await page.mouse.move(resizeHandle.x + resizeHandle.width / 2, resizeHandle.y + resizeHandle.height / 2);
    await page.mouse.down();
    await page.mouse.move(resizeHandle.x + resizeHandle.width / 2 + 60, resizeHandle.y + resizeHandle.height / 2 + 35, { steps: 24 });
    assert.ok(writes.length > resizeWrites, 'resizing also updates OBS before the pointer is released');
    await page.mouse.up();
    await page.waitForNetworkIdle({ idleTime: 100 });
    assert.ok(Math.abs(Math.abs(synced.scaleX) * 1080 - Number(await page.$eval('#ol-w', input => input.value))) <= 0.5, 'the final resize reaches OBS without losing native crop or the horizontal flip');
    assert.equal(synced.cropLeft, 420);
    assert.ok(synced.scaleX < 0);
    assert.equal(peakLiveWrites, 1, 'coalesced updates never overlap HTTP writes for the dragged item');
    await page.$eval('#ol-rot', input => { input.value = '45'; input.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.waitForNetworkIdle({ idleTime: 100 });
    assert.ok(Math.abs(synced.positionX - finalX) <= 0.5, 'later edits cannot replay a stale drag position');
    assert.equal(synced.rotation, 45);
    rejectNextTransform = true;
    await page.$eval('#ol-x', input => { input.value = '600'; input.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.waitForFunction(() => document.getElementById('ol-notice').textContent.includes('Fictional OBS write failure'));
    assert.equal(await page.$eval('#ol-pending-bar', node => node.hidden), false, 'failed live writes remain visibly staged');
    await page.$eval('#ol-x', input => { input.value = '650'; input.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.waitForNetworkIdle({ idleTime: 100 });
    assert.equal(synced.positionX, 650, 'the live queue recovers after an OBS write fails');
    assert.equal(await page.$eval('#ol-pending-bar', node => node.hidden), true);
    assert.equal(sources.find(item => item.sceneItemId === 12).sceneItemTransform.positionX, 100, 'live edits never change a duplicate occurrence');
    transformReply = new Promise(resolve => { releaseTransform = resolve; });
    const received = new Promise(resolve => { transformReceived = resolve; });
    await page.$eval('#ol-rot', input => { input.value = '90'; input.dispatchEvent(new Event('change', { bubbles: true })); });
    await received;
    await page.click('#ol-live-sync');
    await page.$eval('#ol-rot', input => { input.value = '45'; input.dispatchEvent(new Event('change', { bubbles: true })); });
    releaseTransform();
    await page.waitForNetworkIdle({ idleTime: 100 });
    assert.equal(synced.rotation, 90, 'an already submitted write can finish after disabling Live Sync');
    assert.equal(await page.$eval('#ol-rot', input => input.value), '45', 'its acknowledgement never overwrites newer staged edits');
    assert.equal(await page.$eval('#ol-pending-bar', node => node.hidden), false);
    await page.click('#ol-live-sync');
    await page.$eval('#ol-x', input => { input.value = '700'; input.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.waitForNetworkIdle({ idleTime: 100 });
    assert.equal(synced.rotation, 45, 'resuming Live Sync preserves the newer staged rotation');
    assert.equal(synced.positionX, 700);
    assert.deepEqual(errors, []);
});
