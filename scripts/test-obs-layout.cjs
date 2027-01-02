const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { computeAspectCrop, computeAnchoredTransform, sceneItemScreenRect, rectToObsTransformPatch, computeBorderScreenRects, computeNativeObsCropPatch, evalPathPoint, evalEasing } = require('../shared/obs-layout.cjs');
const createObsLayoutService = require('../server/services/obs-layout');
const createObsLayoutRoutes = require('../server/routes/obs-layout');

test('all positional alignments preserve rotated cropped, flipped and bounded scene-item corners', async () => {
    const source = fs.readFileSync(path.join(__dirname, '../public/js/obs-layout/obs-layout-geometry.js'), 'utf8');
    const { positionalAlignmentPatch } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
    const corner = (tx, rect, x, y) => {
        let ax = tx.alignment & 1 ? 0 : tx.alignment & 2 ? 1 : 0.5;
        let ay = tx.alignment & 4 ? 0 : tx.alignment & 8 ? 1 : 0.5;
        if (tx.boundsType === 'OBS_BOUNDS_NONE') {
            if (tx.scaleX < 0) ax = 1 - ax;
            if (tx.scaleY < 0) ay = 1 - ay;
        }
        const r = tx.rotation * Math.PI / 180, dx = (x - ax) * rect.width, dy = (y - ay) * rect.height;
        return [tx.positionX + dx * Math.cos(r) - dy * Math.sin(r), tx.positionY + dx * Math.sin(r) + dy * Math.cos(r)];
    };
    for (const rotation of [0, 30, 90, 270]) for (const bounds of [false, true]) {
        const transform = { sourceWidth: 1920, sourceHeight: 1080, cropLeft: 130, cropRight: 50, cropTop: 20,
            scaleX: -0.5, scaleY: 0.6, rotation, alignment: 5, positionX: 123, positionY: 234,
            boundsType: bounds ? 'OBS_BOUNDS_SCALE_INNER' : 'OBS_BOUNDS_NONE', boundsWidth: 700, boundsHeight: 500 };
        const rect = sceneItemScreenRect(transform);
        for (const alignment of [0, 1, 2, 4, 5, 6, 8, 9, 10]) {
            const patch = positionalAlignmentPatch({ transform, rect }, alignment);
            for (const [x, y] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
                const before = corner(transform, rect, x, y), after = corner({ ...transform, ...patch }, patch.rect, x, y);
                assert.ok(before.every((v, i) => Math.abs(v - after[i]) < 1e-8), `${rotation}/${bounds}/${alignment} shifted a corner`);
            }
        }
    }
});

test('directional preview follows separate native phase clocks and saved Aspect dimensions', async () => {
    const geometry = fs.readFileSync(path.join(__dirname, '../public/js/obs-layout/obs-layout-geometry.js'), 'utf8');
    const uri = `data:text/javascript;base64,${Buffer.from(geometry).toString('base64')}`;
    const source = fs.readFileSync(path.join(__dirname, '../public/js/obs-layout/obs-layout-direction-preview.js'), 'utf8').replace("'./obs-layout-geometry.js'", JSON.stringify(uri));
    const { createDirectionalPreview } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
    const { getSavedItemTargetRect } = await import(uri);
    const item = { nativeWidth: 1920, nativeHeight: 1080, borderPad: 19, transform: { sourceWidth: 1118, sourceHeight: 1118 } };
    const from = { aspect: { ratio: '1:1', anchor: 'c' }, transform: { alignment: 0, positionX: 400, positionY: 300, scaleX: 0.5, scaleY: 0.5 } };
    const to = { aspect: { ratio: '16:9', anchor: 'c' }, transform: { alignment: 0, positionX: 1000, positionY: 600, scaleX: 0.4, scaleY: 0.4 } };
    const start = getSavedItemTargetRect(item, from), end = getSavedItemTargetRect(item, to);
    assert.equal(end.width, 1958 * 0.4, 'target uses saved wide Aspect, not current square GPU output');
    const center = sample => sample.left + sample.width / 2;
    for (const order of ['aspect-move', 'move-aspect', 'together']) {
        const plan = createDirectionalPreview({ item, from, to, start, end,
            rule: { order, aspectDurationMs: 200 }, moveMs: 300, easing: 'linear', path: { pathType: 'direct' } });
        assert.equal(plan.duration, order === 'together' ? 300 : 500);
        if (order === 'aspect-move') {
            assert.equal(center(plan.sample(100)), 400);
            assert.equal(center(plan.sample(200)), 400);
            assert.equal(center(plan.sample(350)), 700);
        } else if (order === 'move-aspect') {
            assert.equal(center(plan.sample(150)), 700);
            assert.equal(center(plan.sample(400)), 1000);
            assert.ok(plan.sample(300).width < end.width);
        }
        const final = plan.sample(plan.duration);
        for (const key of ['left', 'top', 'width', 'height']) assert.ok(Math.abs(final[key] - end[key]) < 1e-8);
    }
});

test('layout directions validate, survive recapture and reload, and prune deleted origins', t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-layout-directions-'));
    const service = createObsLayoutService({ dataDir: dir });
    t.after(() => { service.dispose(); fs.rmSync(dir, { recursive: true, force: true }); });
    const a = service.saveLayout({ id: 'a', name: 'A', sceneName: 'Main', items: [] }).layout;
    const b = service.saveLayout({ id: 'b', name: 'B', sceneName: 'Main', items: [] }).layout;
    service.saveLayout({ id: 'other', sceneName: 'Other', items: [] });
    const forward = { fromLayoutId: a.id, order: 'aspect-move', aspectDurationMs: 200 };
    const reverse = { fromLayoutId: b.id, order: 'move-aspect', aspectDurationMs: 600 };
    service.saveLayout({ ...b, transitions: [forward] });
    service.saveLayout({ ...a, transitions: [reverse] });
    service.saveLayout({ ...b, transitions: undefined, name: 'Recaptured B' });
    assert.deepEqual(service.getState().layouts.find(l => l.id === b.id).transitions, [forward]);
    for (const transitions of [[{ ...forward, fromLayoutId: b.id }], [{ ...forward, fromLayoutId: 'other' }],
        [{ ...forward, fromLayoutId: 'missing' }], [forward, forward], [{ ...forward, order: 'invalid' }],
        [{ ...forward, aspectDurationMs: -1 }], [{ ...forward, aspectDurationMs: 3001 }]]) {
        assert.throws(() => service.saveLayout({ ...b, transitions }));
    }
    const reloaded = createObsLayoutService({ dataDir: dir });
    assert.deepEqual(reloaded.getState().layouts.find(l => l.id === a.id).transitions, [reverse]);
    reloaded.dispose();
    const storedPath = path.join(dir, 'obs-layout.json');
    const stored = JSON.parse(fs.readFileSync(storedPath, 'utf8'));
    stored.layouts.find(l => l.id === b.id).transitions.push({ ...forward, order: 'invalid' }, { ...forward, fromLayoutId: 'other' });
    fs.writeFileSync(storedPath, JSON.stringify(stored));
    const repaired = createObsLayoutService({ dataDir: dir });
    assert.deepEqual(repaired.getState().layouts.find(l => l.id === b.id).transitions, [forward], 'bad stored rules must not discard valid layouts');
    repaired.dispose();
    service.saveLayout({ ...a, sceneName: 'Other', transitions: undefined });
    assert.deepEqual(service.getState().layouts.find(l => l.id === b.id).transitions, [], 'moving an origin prunes old scene routes');
    service.saveLayout({ ...a, transitions: [] });
    service.saveLayout({ ...b, transitions: [forward] });
    service.deleteLayout(a.id);
    assert.deepEqual(service.getState().layouts.find(l => l.id === b.id).transitions, []);
});

test('crop reset targets exactly one GPU source, scene placement or slot input', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-crop-reset-'));
    const service = createObsLayoutService({ dataDir: dir });
    const originalAspect = service.setSourceAspect('Frame A', {
        ratio: '4:3', zoom: 1.25, panX: 4, rotation: 90, cropLeft: 12, cropRight: 8, durationMs: 180
    }).aspect;
    service.setSourceAspect('Other', { cropLeft: 9 });
    service.saveSourceSlot({
        id: 'camera-slot', name: 'Camera', slotScene: 'Slot: Camera', width: 1920, height: 1080,
        selectedSource: 'Camera A', sources: [
            { sourceName: 'Camera A', cropLeft: 12, cropTop: 5, zoom: 1.2 },
            { sourceName: 'Camera B', cropLeft: 16 }
        ]
    });
    const transforms = {
        'Main:1': { cropLeft: 10, cropRight: 4, cropTop: 2, cropBottom: 0, positionX: 100 },
        'Main:2': { cropLeft: 33, cropRight: 0, cropTop: 0, cropBottom: 0, positionX: 200 },
        'Slot: Camera:4': { cropLeft: 12, cropTop: 5, cropRight: 0, cropBottom: 0, scaleX: 0.5 },
        'Inner Group:7': { cropLeft: 6, cropRight: 0, cropTop: 0, cropBottom: 0, rotation: 90 }
    };
    const items = {
        Main: [{ sceneItemId: 1, sourceName: 'Frame A' }, { sceneItemId: 2, sourceName: 'Frame A' }, { sourceName: 'Outer Group', isGroup: true }],
        'Outer Group': [{ sourceName: 'Inner Group', isGroup: true }],
        'Inner Group': [{ sceneItemId: 7, sourceName: 'Grouped' }],
        'Slot: Camera': [{ sceneItemId: 4, sourceName: 'Camera A' }]
    };
    let failPoke = false;
    let changeSlotDuringWrite = false;
    const obsService = {
        getStatus: () => ({ connected: true }),
        async callRequest(type, params) {
            if (type === 'GetSceneItemList' || type === 'GetGroupSceneItemList') return { sceneItems: items[params.sceneName] || [] };
            if (type === 'GetSceneItemTransform') return { sceneItemTransform: { ...transforms[`${params.sceneName}:${params.sceneItemId}`] } };
            if (type === 'SetSceneItemTransform') {
                Object.assign(transforms[`${params.sceneName}:${params.sceneItemId}`], params.sceneItemTransform);
                if (changeSlotDuringWrite && params.sceneName === 'Slot: Camera') {
                    changeSlotDuringWrite = false;
                    const latest = service.getState().sourceSlots[0];
                    latest.sources[0].cropLeft = 25;
                    service.saveSourceSlot(latest, latest.id);
                }
                return {};
            }
            if (type === 'GetSourceFilterList') return { filters: params.sourceName === 'Frame A'
                ? [{ filterName: 'StreamPulse Aspect', filterKind: 'streampulse_aspect_filter', filterEnabled: true }] : [] };
            if (type === 'SetSourceFilterSettings' && failPoke) throw new Error('OBS rejected filter update');
            return {};
        }
    };
    const handler = createObsLayoutRoutes({ obsLayoutService: service, obsService, isObsLayoutEnabled: () => true });
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (!(await handler(req, res, url, url.pathname))) { res.writeHead(404); res.end(); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}/api/obs-layout/crop/reset`;
    const post = async body => {
        const response = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        return { status: response.status, data: await response.json() };
    };
    try {
        const gpu = await post({ mode: 'gpu', sourceName: 'Frame A' });
        assert.equal(gpu.data.ok, true);
        assert.deepEqual(gpu.data.aspect, { ...originalAspect, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 });
        assert.equal(service.getState().sources.Other.cropLeft, 9);
        assert.equal(transforms['Main:1'].cropLeft, 10);
        service.setSourceAspect('Frame A', { cropLeft: 21 });
        failPoke = true;
        assert.notEqual((await post({ mode: 'gpu', sourceName: 'Frame A' })).status, 200);
        assert.equal(service.getState().sources['Frame A'].cropLeft, 21, 'failed filter update restores settings');
        failPoke = false;
        assert.equal((await post({ mode: 'gpu', sourceName: 'Other' })).status, 409);

        assert.notEqual((await post({ mode: 'placement', sceneName: 'Main', sceneItemId: 1, sourceName: 'Wrong' })).status, 200);
        const placement = await post({ mode: 'placement', sceneName: 'Main', sceneItemId: 1, sourceName: 'Frame A' });
        assert.equal(placement.data.ok, true);
        assert.deepEqual(transforms['Main:1'], { cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0, positionX: 100 });
        assert.equal(transforms['Main:2'].cropLeft, 33);
        assert.equal(service.getState().sources['Frame A'].cropLeft, 21);
        assert.equal((await post({ mode: 'placement', sceneName: 'Main', containerName: 'Inner Group', sceneItemId: 7, sourceName: 'Grouped' })).status, 200);
        assert.deepEqual(transforms['Inner Group:7'], { cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0, rotation: 90 });
        assert.notEqual((await post({ mode: 'placement', sceneName: 'Other', containerName: 'Inner Group', sceneItemId: 7, sourceName: 'Grouped' })).status, 200);

        assert.notEqual((await post({ mode: 'slot', slotId: 'camera-slot', sourceName: 'Camera B' })).status, 200);
        changeSlotDuringWrite = true;
        assert.equal((await post({ mode: 'slot', slotId: 'camera-slot', sourceName: 'Camera A' })).status, 409);
        assert.equal(service.getState().sourceSlots[0].sources[0].cropLeft, 25);
        assert.equal(transforms['Slot: Camera:4'].cropLeft, 12);
        items['Slot: Camera'].push({ sceneItemId: 5, sourceName: 'Camera A' });
        assert.notEqual((await post({ mode: 'slot', slotId: 'camera-slot', sourceName: 'Camera A' })).status, 200);
        assert.equal(transforms['Slot: Camera:4'].cropLeft, 12);
        items['Slot: Camera'].pop();
        const saveSlot = service.saveSourceSlot.bind(service);
        let failSave = true;
        service.saveSourceSlot = (...args) => {
            const result = saveSlot(...args);
            if (failSave) { failSave = false; throw new Error('Save failed'); }
            return result;
        };
        assert.notEqual((await post({ mode: 'slot', slotId: 'camera-slot', sourceName: 'Camera A' })).status, 200);
        assert.equal(service.getState().sourceSlots[0].sources[0].cropLeft, 25);
        assert.equal(transforms['Slot: Camera:4'].cropLeft, 12);
        service.saveSourceSlot = saveSlot;
        const slot = await fetch(`${base}?mode=slot&slotId=camera-slot&sourceName=Camera%20A`).then(r => r.json());
        assert.equal(slot.ok, true);
        assert.deepEqual(transforms['Slot: Camera:4'], { cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0, scaleX: 0.5 });
        const stored = service.getState().sourceSlots[0];
        assert.equal(stored.sources[0].cropLeft, 0);
        assert.equal(stored.sources[0].zoom, 1.2);
        assert.equal(stored.sources[1].cropLeft, 16);
        assert.equal(stored.selectedSource, 'Camera A');

        // Auto mode: undoes Auto-Crop on a Source Slot's Frame: wrapper & restores native dimensions + framing
        service.saveSourceSlot({
            id: 'game-slot', name: 'Game 1', slotScene: 'Slot: Game 1', width: 1920, height: 1080,
            selectedSource: 'RetroTINK', sources: [{ sourceName: 'RetroTINK', cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 }]
        });
        service.setSourceAspect('Frame: Game 1', {
            ratio: 'native', cropLeft: 240, cropRight: 240, cropTop: 0, cropBottom: 0, zoom: 1.15, panX: 12, durationMs: 0
        });
        items['Frame: Game 1'] = [{ sceneItemId: 10, sourceName: 'Slot: Game 1' }];
        items['Slot: Game 1'] = [{ sceneItemId: 11, sourceName: 'RetroTINK' }];
        items.Main.push({ sceneItemId: 12, sourceName: 'Frame: Game 1' });
        transforms['Main:12'] = {
            sourceWidth: 1440, sourceHeight: 1080,
            scaleX: 0.5, scaleY: 0.5,
            positionX: 960, positionY: 540,
            alignment: 0, boundsType: 'OBS_BOUNDS_NONE', boundsWidth: 0, boundsHeight: 0,
            cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0
        };
        const origGetFilter = obsService.callRequest.bind(obsService);
        let frameGpuAvailable = true;
        let failInputReset = false;
        obsService.callRequest = async (type, params) => {
            if (type === 'GetSceneList') return { scenes: Object.keys(items).map(sceneName => ({ sceneName })) };
            if (type === 'GetSourceFilterList' && params.sourceName === 'Frame: Game 1') {
                return { filters: frameGpuAvailable ? [{ filterName: 'StreamPulse Aspect', filterKind: 'streampulse_aspect_filter', filterEnabled: true }] : [] };
            }
            if (type === 'SetSceneItemTransform' && params.sceneName === 'Slot: Game 1' && failInputReset) throw new Error('OBS rejected input reset');
            return origGetFilter(type, params);
        };
        const autoSlot = await post({ mode: 'auto', slotId: 'game-slot', restoreNative: true });
        assert.equal(autoSlot.status, 200);
        assert.equal(autoSlot.data.ok, true);
        assert.ok(autoSlot.data.resetTargets.some(t => t.kind === 'gpu' && t.sourceName === 'Frame: Game 1'));
        const restoredFrameAspect = service.getState().sources['Frame: Game 1'];
        assert.equal(restoredFrameAspect.cropLeft, 0);
        assert.equal(restoredFrameAspect.cropRight, 0);
        assert.equal(restoredFrameAspect.zoom, 1);
        assert.equal(restoredFrameAspect.panX, 0);
        assert.equal(restoredFrameAspect.ratio, 'native');

        service.setSourceAspect('Slot: Game 1', { ratio: 'native', cropLeft: 0 });
        service.setSourceAspect('Frame: Game 1', { cropLeft: 120, cropRight: 80 });
        const gpuSlot = await post({ mode: 'gpu', sourceName: 'Slot: Game 1' });
        assert.equal(gpuSlot.status, 200, 'a neutral Slot record must not hide its cropped Frame wrapper');
        assert.equal(service.getState().sources['Frame: Game 1'].cropLeft, 0);
        assert.equal(service.getState().sources['Frame: Game 1'].cropRight, 0);
        assert.equal(service.getState().sources.Other.cropLeft, 9);

        frameGpuAvailable = false;
        const gameSlot = service.getState().sourceSlots.find(s => s.id === 'game-slot');
        service.saveSourceSlot({ ...gameSlot, sources: [{ ...gameSlot.sources[0], cropLeft: 80, cropRight: 40, zoom: 1.2 }] }, gameSlot.id);
        transforms['Slot: Game 1:11'] = { cropLeft: 80, cropRight: 40, cropTop: 0, cropBottom: 0 };
        failInputReset = true;
        const rejected = await post({ mode: 'auto', sourceName: 'Frame: Game 1' });
        assert.notEqual(rejected.status, 200, 'OBS failures must not be reported as a successful crop reset');
        assert.equal(service.getState().sourceSlots.find(s => s.id === 'game-slot').sources[0].cropLeft, 80);
        failInputReset = false;
        const fallback = await fetch(`${base}?mode=auto&sourceName=${encodeURIComponent('Frame: Game 1')}`).then(r => r.json());
        assert.equal(fallback.ok, true);
        assert.ok(fallback.resetTargets.some(t => t.kind === 'slot' && t.sourceName === 'RetroTINK'));
        assert.equal(service.getState().sourceSlots.find(s => s.id === 'game-slot').sources[0].cropLeft, 0);
        assert.equal(transforms['Slot: Game 1:11'].cropLeft, 0);
        const currentGameSlot = service.getState().sourceSlots.find(s => s.id === 'game-slot');
        service.saveSourceSlot({ ...currentGameSlot, sources: [{ ...currentGameSlot.sources[0], cropLeft: 24, zoom: 1.4, panX: 6 }] }, currentGameSlot.id);
        transforms['Slot: Game 1:11'].cropLeft = 24;
        const slotAlias = await post({ mode: 'auto', sourceName: 'Slot: Game 1', restoreNative: false });
        assert.equal(slotAlias.status, 200);
        const input = service.getState().sourceSlots.find(s => s.id === 'game-slot').sources[0];
        assert.equal(input.cropLeft, 0);
        assert.equal(input.zoom, 1.4, 'crop-only reset must preserve intentional zoom and pan');
        assert.equal(input.panX, 6);
        assert.equal(transforms['Slot: Game 1:11'].cropLeft, 0);
    } finally {
        await new Promise(resolve => server.close(resolve));
        service.dispose();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('source slots normalize 4K and 1080p inputs to one fixed outer frame', () => {
    const { normalizeSourceSlot, slotTransform } = require('../server/services/obs-source-slots');
    const slot = normalizeSourceSlot({
        name: 'Camera Slot', sceneName: 'Main', slotScene: 'Camera Holder', sceneItemId: 11,
        width: 1920, height: 1080, selectedSource: '4K Camera',
        sources: [
            { sourceName: '4K Camera', fit: 'fill', zoom: 1 },
            { sourceName: '1080p Camera', fit: 'fill', zoom: 1 }
        ]
    });
    assert.equal(slot.sources.length, 2);
    assert.equal(slot.selectedSource, '4K Camera');
    for (const source of slot.sources) {
        assert.deepEqual(slotTransform(slot, source), {
            positionX: 960, positionY: 540, alignment: 0, boundsAlignment: 0,
            boundsType: 'OBS_BOUNDS_SCALE_OUTER', boundsWidth: 1920, boundsHeight: 1080,
            cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0
        });
    }
    assert.equal(slotTransform(slot, { ...slot.sources[0], fit: 'fit' }).boundsType, 'OBS_BOUNDS_SCALE_INNER');
    assert.equal(slotTransform(slot, { ...slot.sources[0], fit: 'stretch' }).boundsType, 'OBS_BOUNDS_STRETCH');
    assert.throws(() => normalizeSourceSlot({ ...slot, standbySource: slot.slotScene }), /itself/);
});

test('layout snapshots retain source slot selections', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-layout-slot-'));
    try {
        const service = createObsLayoutService({ dataDir: dir });
        const result = service.saveLayout({
            id: 'slot-layout', name: 'Camera A', sceneName: 'Main', items: [],
            slotSelections: [
                { slotId: 'slot-camera', sourceName: '4K Camera' },
                { slotId: 'slot-hidden', sourceName: '' },
                { slotId: 'slot-standby', sourceName: '', emptyMode: 'standby' }
            ]
        });

        assert.deepEqual(result.layout.slotSelections, [
            { slotId: 'slot-camera', sourceName: '4K Camera' },
            { slotId: 'slot-hidden', sourceName: '' },
            { slotId: 'slot-standby', sourceName: '', emptyMode: 'standby' }
        ]);
        service.reload();
        assert.deepEqual(service.getState().layouts[0].slotSelections, result.layout.slotSelections);
        service.dispose();
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('source slot source selection survives a synchronous UI rerender', () => {
    const source = fs.readFileSync(path.join(__dirname, '../public/js/obs-layout/obs-layout-slots.js'), 'utf8');
    assert.ok(source.indexOf('const sourceName = event.target.value;')
        < source.indexOf('busy = true; render();', source.indexOf("listen($('ol-slot-selected')")),
    'capture the requested source before rebuilding the active-source dropdown');
});

test('Stage draws the fitted image separately from its bounding box, and the border follows the image', async () => {
    const source = fs.readFileSync(path.join(__dirname, '../public/js/obs-layout/obs-layout-geometry.js'), 'utf8');
    const { computeContentRect, computeScaledBorderBoxes } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
    const box = { left: 100, top: 50, width: 960, height: 540 };
    const item = { rect: box, transform: { sourceWidth: 1440, sourceHeight: 1080, boundsType: 'OBS_BOUNDS_SCALE_INNER', boundsWidth: 960, boundsHeight: 540, boundsAlignment: 0 } };
    assert.deepEqual(computeContentRect(item), { left: 220, top: 50, width: 720, height: 540 }, '4:3 is pillarboxed and centered');
    item.transform.boundsAlignment = 5;
    assert.deepEqual(computeContentRect(item), { left: 100, top: 50, width: 720, height: 540 }, 'top-left pin aligns the image');
    item.transform.boundsAlignment = 10;
    assert.equal(computeContentRect(item).left, 340, 'bottom-right pin aligns the image right');
    assert.equal(computeContentRect({ rect: box, transform: { ...item.transform, sourceWidth: 1920 } }), null, 'matching aspect needs no separate image box');
    assert.equal(computeContentRect({ rect: box, transform: { sourceWidth: 1440, sourceHeight: 1080, scaleX: 1, scaleY: 1 } }), null, 'unbounded items have no separate image box');

    item.transform.boundsAlignment = 0;
    Object.assign(item, { hasBorderFilter: true, _borderBaseRect: box,
        borderOuterRect: { left: 210, top: 40, width: 740, height: 560 }, contentRect: { left: 220, top: 50, width: 720, height: 540 } });
    const wider = computeScaledBorderBoxes(item, { left: 100, top: 50, width: 1200, height: 540 });
    assert.deepEqual(wider.outer, { left: 330, top: 40, width: 740, height: 560 }, 'widening the box re-centers the border without stretching it');
});

test('resize snapping puts the visible border of a fitted box exactly on the target edge', async () => {
    const source = fs.readFileSync(path.join(__dirname, '../public/js/obs-layout/obs-layout-geometry.js'), 'utf8');
    const { computeResizeSnapRect, getEffectiveSnapBox } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
    const box = { left: 100, top: 50, width: 960, height: 540 };
    const frame = { sceneItemId: 1, visible: true, hasBorderFilter: true, _borderBaseRect: box,
        borderOuterRect: { left: 90, top: 40, width: 980, height: 560 }, contentRect: { ...box },
        transform: { sourceWidth: 1920, sourceHeight: 1080, boundsType: 'OBS_BOUNDS_SCALE_INNER', boundsWidth: 960, boundsHeight: 540, boundsAlignment: 0 } };
    const strip = { sceneItemId: 2, visible: true, rect: { left: 0, top: 700, width: 1920, height: 130 }, transform: {} };
    const items = [frame, strip];
    const snap = (rect, mode, proportional) => computeResizeSnapRect({ rect, mode, item: frame, enabled: true, items, baseWidth: 1920, baseHeight: 1080, isVisible: () => true, proportional });

    // Growing the box taller re-centers the image, so its border moves half as fast as the handle.
    const tall = snap({ ...box, height: 735 }, 's');
    assert.deepEqual(tall.guides, [{ axis: 'h', pos: 700 }]);
    assert.ok(Math.abs(getEffectiveSnapBox(frame, tall.rect).bottom - 700) < 0.05, 'visible border lands on the strip');
    assert.ok(Math.abs(tall.rect.height - 740) < 0.05);

    const scaled = snap({ ...box, width: 960 * 1.19, height: 540 * 1.19 }, 'se', true);
    const edge = getEffectiveSnapBox(frame, scaled.rect);
    assert.equal(scaled.guides.length, 1, 'aspect-locked resize snaps a single axis');
    assert.ok(Math.abs(edge[scaled.guides[0].axis === 'v' ? 'right' : 'bottom'] - scaled.guides[0].pos) < 0.05);
    assert.ok(Math.abs(scaled.rect.width / scaled.rect.height - 960 / 540) < 1e-6, 'aspect is kept');

    const plain = { sceneItemId: 3, visible: true, transform: {} };
    const free = computeResizeSnapRect({ rect: { left: 0, top: 0, width: 300, height: 695 }, mode: 's', item: plain, enabled: true, items: [plain, strip], baseWidth: 1920, baseHeight: 1080, isVisible: () => true });
    assert.equal(free.rect.height, 700, 'unbordered items still snap their edge directly');
});

test('manual canvas edits snap pixels without changing unedited sizes or opposite resize edges', async () => {
    const source = fs.readFileSync(path.join(__dirname, '../public/js/obs-layout/obs-layout-pixels.js'), 'utf8');
    const { snapCanvasRect, resizeRectProportionally, snapProportionalRect } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
    const rect = { left: -12.6, top: 22.4, width: 311.75, height: 99.7, rotation: 30 };
    assert.deepEqual(snapCanvasRect(rect), { ...rect, left: -13, top: 22 });
    const resized = snapCanvasRect(rect, 'nw');
    assert.deepEqual(resized, { left: -13, top: 22, width: 312, height: 100, rotation: 30 });
    assert.equal(resized.left + resized.width, Math.round(rect.left + rect.width));
    assert.equal(resized.top + resized.height, Math.round(rect.top + rect.height));
    assert.deepEqual(snapCanvasRect(rect, 'e'), { ...rect, left: -13, width: 312 }, 'one-axis resize leaves the other axis untouched');
    assert.deepEqual(snapCanvasRect({ left: 20.4, top: -0.2, width: 2, height: 2 }, 'nw'),
        { left: 6, top: -14, width: 16, height: 16 }, 'minimum size retains the opposite edges, including off-canvas placement');
    assert.equal(rect.left, -12.6, 'saved or preview rectangles are not modified');

    // Proportional resize locks aspect across corners and edges while pinning opposite edges
    const orig16x9 = { left: 100, top: 200, width: 640, height: 360 };
    const seRaw = resizeRectProportionally(orig16x9, 160, 20, 'se');
    const seSnapped = snapProportionalRect(orig16x9, seRaw, 'se');
    assert.deepEqual(seSnapped, { left: 100, top: 200, width: 800, height: 450 });
    const nwRaw = resizeRectProportionally(orig16x9, -160, -20, 'nw');
    const nwSnapped = snapProportionalRect(orig16x9, nwRaw, 'nw');
    assert.equal(nwSnapped.left + nwSnapped.width, 740, 'nw proportional resize anchors right edge');
    assert.equal(nwSnapped.top + nwSnapped.height, 560, 'nw proportional resize anchors bottom edge');
    assert.equal(nwSnapped.width, 800);
    assert.equal(nwSnapped.height, 450);
    const eRaw = resizeRectProportionally(orig16x9, 160, 0, 'e');
    const eSnapped = snapProportionalRect(orig16x9, eRaw, 'e');
    assert.equal(eSnapped.left, 100, 'east proportional resize anchors left edge');
    assert.equal(eSnapped.width, 800);
    assert.equal(eSnapped.height, 450);
    assert.equal(eSnapped.top, 155, 'east proportional resize stays vertically centered');
});

test('native zero bounds are not replayed in OBS write requests', () => {
    const { writableTransform } = require('../shared/obs-layout-state.cjs');
    assert.deepEqual(writableTransform({
        boundsType: 'OBS_BOUNDS_NONE', boundsWidth: 0, boundsHeight: 0,
        positionX: 120, scaleX: -0.5, cropLeft: 420
    }), { positionX: 120, scaleX: -0.5, boundsType: 'OBS_BOUNDS_NONE', cropLeft: 420 });
    assert.deepEqual(writableTransform({
        boundsType: 'OBS_BOUNDS_SCALE_INNER', boundsWidth: 480, boundsHeight: 270
    }), { boundsType: 'OBS_BOUNDS_SCALE_INNER', boundsWidth: 480, boundsHeight: 270 });
});

test('OBS Layout sync settles each snapshot and accepts an immediate follow-up after acknowledgement', async () => {
    const source = fs.readFileSync(path.join(__dirname, '../public/js/obs-layout/obs-layout-live-sync.js'), 'utf8');
    const { createLiveTransformSync } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
    const sent = [], acknowledged = [];
    let releaseFirst;
    const firstWrite = new Promise(resolve => { releaseFirst = resolve; });
    const sync = createLiveTransformSync({
        send: async (_item, snapshot) => {
            sent.push(snapshot.id);
            if (snapshot.id === 1) await firstWrite;
        },
        acknowledge: (_item, snapshot) => acknowledged.push(snapshot.id),
        fail: () => assert.fail('Unexpected sync failure')
    });
    const item = {};
    const first = sync(item, { id: 1 });
    const superseded = sync(item, { id: 2 });
    const latest = sync(item, { id: 3 });
    assert.deepEqual(await superseded, { cancelled: true });
    releaseFirst();
    assert.deepEqual(await first, { applied: true });
    assert.deepEqual(await latest, { applied: true });
    assert.deepEqual(await sync(item, { id: 4 }), { applied: true });
    assert.deepEqual(sent, [1, 3, 4]);
    assert.deepEqual(acknowledged, [1, 3, 4]);
});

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

    for (const [anchor, boundsAlignment] of Object.entries({ tl: 5, tc: 4, tr: 6, ml: 1, c: 0, mr: 2, bl: 9, bc: 8, br: 10 })) {
        const fit = computeAnchoredTransform(txTR, 1440, 1080, { resizeMode: 'fit-slot', anchor });
        assert.deepEqual(fit.patch, {
            positionX: 1000, positionY: 100, boundsType: 'OBS_BOUNDS_SCALE_INNER', boundsAlignment,
            boundsWidth: 800, boundsHeight: 450
        }, `${anchor} pins the image inside a fixed box`);
    }
    const flipped = { sourceWidth: 1920, sourceHeight: 1080, scaleX: -0.5, scaleY: 0.5, positionX: 123, positionY: 456, alignment: 5, boundsType: 'OBS_BOUNDS_NONE' };
    const flippedFit = computeAnchoredTransform(flipped, 1440, 1080, { resizeMode: 'fit-slot', anchor: 'br' });
    assert.deepEqual([flippedFit.patch.boundsWidth, flippedFit.patch.boundsHeight], [960, 540]);
    assert.deepEqual([flippedFit.patch.positionX, flippedFit.patch.positionY], [-837, 456], 'positive bounds retain the flipped image placement');
    assert.equal('scaleX' in flippedFit.patch, false, 'fit does not explicitly change the flip');
});

test('OBS Layout & Aspect Studio enforces opt-in gate, generates Lua script, morphs aspect, and applies saved layouts', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-obs-layout-'));
    let enabled = false;
    let failSceneScan = false;
    const obsCalls = [];
    const mockObs = {
        getStatus: () => ({ enabled: true, connected: true }),
        callRequest: async (type, data) => {
            obsCalls.push({ type, data });
            if (type === 'GetVideoSettings') return { baseWidth: 1920, baseHeight: 1080 };
            if (type === 'GetSceneList') return { currentProgramSceneName: 'Main', scenes: [{ sceneName: 'Main' }] };
            if (type === 'GetSceneItemList') {
                if (failSceneScan) throw Object.assign(new Error('OBS scene scan paused after a timeout; wait for OBS or reconnect'), { code: 'OBS_SCENE_SCAN_STALLED', statusCode: 503 });
                return {
                    sceneItems: [{
                        sceneItemId: 10, sceneItemIndex: 0, sourceName: 'Fictional Mic', inputKind: 'coreaudio_input_capture',
                        sceneItemTransform: { sourceWidth: 0, sourceHeight: 0 }
                    }, {
                        sceneItemId: 11, sceneItemIndex: 1, sourceName: 'Facecam', inputKind: 'macos-avcapture',
                        sceneItemEnabled: true, sceneItemLocked: false,
                        sceneItemTransform: {
                            positionX: 1000, positionY: 100, scaleX: 0.5, scaleY: 0.5,
                            sourceWidth: 1920, sourceHeight: 1080, alignment: 5, boundsType: 'OBS_BOUNDS_NONE'
                        }
                    }, ...[
                        ['Fictional Background', 'streampulse_pattern_source', 1920, 1080],
                        ['Audio Visualizer', 'audio_visualizer_source', 640, 480],
                        ['Disconnected Camera', 'macos-avcapture', 0, 0]
                    ].map(([sourceName, inputKind, sourceWidth, sourceHeight], index) => ({
                        sceneItemId: 12 + index, sceneItemIndex: 2 + index, sourceName, inputKind,
                        sceneItemTransform: { sourceWidth, sourceHeight }
                    }))]
                };
            }
            if (type === 'GetInputList') return { inputs: [
                { inputName: 'Fictional Mic', inputKind: 'coreaudio_input_capture' },
                { inputName: 'Fictional Background', inputKind: 'streampulse_pattern_source' },
                { inputName: 'Browser', inputKind: 'browser_source' }
            ] };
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
    const visualScene = await (await fetch(`${base}/api/obs-layout/scene?name=Main`)).json();
    assert.deepEqual(visualScene.items.map(item => item.sourceName), [
        'Facecam', 'Fictional Background', 'Audio Visualizer', 'Disconnected Camera'
    ]);
    assert.equal(visualScene.items[0].sceneItemIndex, 1, 'retain native stacking indices across omitted audio items');
    assert.ok(!obsCalls.some(call => call.type === 'GetSourceFilterList' && call.data.sourceName === 'Fictional Mic'),
        'audio-only inputs require no visual filter inspection');
    const catalog = await (await fetch(`${base}/api/obs-layout/source-slots/obs-catalog`)).json();
    assert.deepEqual(catalog.audioInputs, ['Fictional Mic']);
    assert.equal(catalog.inputs.find(input => input.inputName === 'Fictional Background').isAudio, false);

    failSceneScan = true;
    const blocked = await fetch(`${base}/api/obs-layout/aspect`, {
        method: 'POST', body: JSON.stringify({ sourceName: 'Facecam', sceneName: 'Main', ratio: '4:3' })
    });
    assert.equal(blocked.status, 503);
    assert.equal(service.getState().sources.Facecam, undefined, 'failed scene scans must not mutate saved framing');
    const confirmedBlocked = await fetch(`${base}/api/obs-layout/aspect`, {
        method: 'POST', body: JSON.stringify({ sourceName: 'Facecam', sceneName: 'Main', ratio: '4:3', replaceCrop: true })
    });
    assert.equal(confirmedBlocked.status, 503);
    assert.equal(service.getState().sources.Facecam, undefined, 'confirmed crop replacement must also fail before saving');
    failSceneScan = false;
    const beforeMorph = obsCalls.length;
    const morphRes = await (await fetch(`${base}/api/obs-layout/aspect`, {
        method: 'POST',
        body: JSON.stringify({ sourceName: 'Facecam', sceneName: 'Main', ratio: '4:3', resizeMode: 'lock-width', anchor: 'tr', durationMs: 0 })
    })).json();
    assert.equal(morphRes.ok, true);
    assert.equal(morphRes.aspect.ratio, '4:3');
    assert.equal(obsCalls.slice(beforeMorph).filter(c => c.type === 'GetSceneItemList').length, 1, 'one aspect change reads each scene only once');
    assert.ok(obsCalls.some(c => c.type === 'SetSceneItemTransform' && c.data.sceneItemId === 11));

    const customRes = await (await fetch(`${base}/api/obs-layout/aspect?source=Facecam&scene=Main&ratio=custom&customW=3840&customH=2160&durationMs=0`)).json();
    assert.equal(customRes.ok, true);
    assert.equal(customRes.aspect.customW, 3840);
    assert.equal(customRes.aspect.customH, 2160);
    const manifest = JSON.parse(fs.readFileSync(service.getState().manifestPath, 'utf8'));
    assert.equal(manifest.sources.Facecam.targetRatio, 1.777778);
    const retro = await (await fetch(`${base}/api/obs-layout/aspect`, {
        method: 'POST', body: JSON.stringify({ sourceName: 'Facecam', sceneName: 'Main', ratio: 'custom', customW: 320, customH: 240, durationMs: 0 })
    })).json();
    assert.equal(retro.aspect.customW, 320);
    assert.equal(JSON.parse(fs.readFileSync(service.getState().manifestPath, 'utf8')).sources.Facecam.targetRatio, 1.333333);
    const invalid = await fetch(`${base}/api/obs-layout/aspect`, {
        method: 'POST', body: JSON.stringify({ sourceName: 'Facecam', ratio: 'custom', customW: 1, customH: 100 })
    });
    assert.equal(invalid.status, 400);
    assert.equal(service.getState().sources.Facecam.customW, 320, 'invalid custom dimensions must not mutate saved settings');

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

test('instant live edits write directly without transform or visibility reads', async () => {
    const calls = [];
    const engine = require('../server/services/obs-layout-motion')({
        obsService: { async callRequest(type, data) {
            assert.ok(type.startsWith('Set'), 'instant edits must not wait on OBS reads');
            calls.push({ type, data });
        } }
    });
    const result = await engine.animate([{
        sceneName: 'Main', containerName: 'Camera Group', sceneItemId: 7,
        to: { positionX: 120, cropLeft: 40, scaleX: -0.5 }, targetVisible: false
    }], { transitionType: 'cut', durationMs: 0, itemLocal: true });
    assert.equal(result.cancelled, false);
    assert.deepEqual(calls, [
        { type: 'SetSceneItemTransform', data: { sceneName: 'Camera Group', sceneItemId: 7, sceneItemTransform: { positionX: 120, scaleX: -0.5, cropLeft: 40 } } },
        { type: 'SetSceneItemEnabled', data: { sceneName: 'Camera Group', sceneItemId: 7, sceneItemEnabled: false } }
    ]);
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
        boundsType: 'OBS_BOUNDS_NONE', boundsWidth: 0, boundsHeight: 0, alignment: 5, boundsAlignment: 0,
        cropLeft: 420, cropRight: 420, cropTop: 0, cropBottom: 0
    };
    const sources = [11, 12].map(sceneItemId => ({
        sceneItemId, sceneItemIndex: sceneItemId - 11, sourceName: 'Fictional Nested Scene', sourceUuid: 'fictional-nested-uuid', inputKind: 'scene',
        sceneItemEnabled: true, sceneItemLocked: false, sceneItemTransform: { ...tx }
    }));
    const otherSources = sources.map(item => ({ ...item, sceneItemTransform: { ...item.sceneItemTransform, positionX: 333 } }));
    const { sourceState } = service.saveSourceState({
        name: 'Large', sceneName: 'Main', sceneItemId: 11, sourceName: sources[0].sourceName,
        transform: { ...tx, positionX: 800, scaleX: -0.75, scaleY: 0.75 }, durationMs: 0, transitionType: 'cut'
    });
    const { sourceState: otherSceneState } = service.saveSourceState({
        name: 'Other scene corner', sceneName: 'Other', sceneItemId: 11, sourceName: sources[0].sourceName,
        transform: { ...tx }, durationMs: 0, transitionType: 'cut'
    });
    for (const [id, positionX] of [['scene-from', 100], ['scene-to', 800]]) service.saveLayout({
        id, name: id, sceneName: 'Main', durationMs: 450, transitionType: 'move', pathType: 'custom',
        items: [{ sceneItemId: 11, sourceName: sources[0].sourceName, visible: true, transform: { ...tx, positionX }, motion: { pathType: 'custom', waypoints: [{ x: 500, y: 450 }] } }]
    });
    for (const [index, sceneItemId] of [[0, 90], [2, 91]]) sources.splice(index, 0, {
        sceneItemId, sourceName: `Fictional Microphone ${sceneItemId}`, inputKind: 'coreaudio_input_capture',
        sceneItemEnabled: true, sceneItemTransform: { sourceWidth: 0, sourceHeight: 0 }
    });
    sources.forEach((source, index) => { source.sceneItemIndex = index; });
    const writes = [];
    let obsReadDelay = 0;
    let sceneReadDelay = 0;
    let rejectNextScene = false;
    let screenshotDelay = null, screenshotReceived = null, releaseScreenshot = null;
    const screenshot = sceneName => `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080"><rect width="1920" height="1080" fill="${sceneName === 'Main' ? '#123456' : '#654321'}"/></svg>`).toString('base64')}`;
    let rejectNextTransform = false;
    let transformReply = null, transformReceived = null, releaseTransform = null;
    const obs = {
        getStatus: () => ({ connected: true }),
        async callRequest(type, data) {
            if (type === 'GetSceneList') return { scenes: [{ sceneName: 'Main' }, { sceneName: 'Other' }], currentProgramSceneName: 'Main' };
            if (type === 'GetVideoSettings') return { baseWidth: 1920, baseHeight: 1080 };
            if (type === 'GetSourceScreenshot') {
                if (data.sourceName === 'Other' && screenshotDelay) { screenshotReceived(); await screenshotDelay; }
                return { imageData: screenshot(data.sourceName) };
            }
            if (type === 'GetSceneItemList') {
                if (rejectNextScene && data.sceneName === 'Other') { rejectNextScene = false; throw new Error('Fictional scene unavailable'); }
                if (sceneReadDelay && data.sceneName === 'Other') await new Promise(resolve => setTimeout(resolve, sceneReadDelay));
                return { sceneItems: data.sceneName === 'Other' ? otherSources : sources };
            }
            if (type === 'GetSourceFilterList') return { filters: [] };
            const item = (data?.sceneName === 'Other' ? otherSources : sources).find(item => item.sceneItemId === data?.sceneItemId);
            if (type === 'GetSceneItemTransform' || type === 'GetSceneItemEnabled') {
                if (obsReadDelay) await new Promise(resolve => setTimeout(resolve, obsReadDelay));
                return type === 'GetSceneItemTransform' ? { sceneItemTransform: { ...item.sceneItemTransform } } : { sceneItemEnabled: item.sceneItemEnabled };
            }
            if (type.startsWith('Set') || type.startsWith('Create')) writes.push({ type, data });
            if (type === 'SetSceneItemTransform') {
                if (rejectNextTransform) { rejectNextTransform = false; throw new Error('Fictional OBS write failure'); }
                for (const key of ['boundsWidth', 'boundsHeight']) {
                    if (data.sceneItemTransform[key] !== undefined && data.sceneItemTransform[key] < 1) {
                        throw new Error(`${key} must be at least 1, as required by OBS`);
                    }
                }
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
    const visibilityCommands = [];
    let visibilityHelperAvailable = false;
    const browserService = {
        ...service,
        getItemFadeCapability: async () => ({ available: visibilityHelperAvailable, reason: 'Fictional helper is unavailable' }),
        animateItemFade: async (entry, options, current) => {
            if (!options.visibilityMotion) return service.animateItemFade(entry, options, current);
            visibilityCommands.push({ entry, options });
            sources.find(item => item.sceneItemId === entry.sceneItemId).sceneItemEnabled = entry.targetVisible;
            return { cancelled: false };
        }
    };
    const route = createObsLayoutRoutes({ obsLayoutService: browserService, obsService: obs, isObsLayoutEnabled: () => true });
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
        releaseScreenshot?.();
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
    await page.evaluate(() => {
        for (const selector of ['#ol-left-layers', '.ol-inspector-sticky']) {
            const filler = document.createElement('div');
            filler.className = 'fixture-scroll-content';
            filler.style.height = '1800px';
            filler.style.flexShrink = '0';
            document.querySelector(selector).appendChild(filler);
        }
    });
    for (const width of [1500, 1100, 390]) {
        await page.setViewport({ width, height: 800 });
        await page.evaluate(() => window.scrollTo(0, 1000));
        await page.waitForFunction(() => window.scrollY >= 990);
        const before = await page.evaluate(() => ({
            scroll: window.scrollY,
            stage: document.querySelector('.ol-stage-panel').getBoundingClientRect().top
        }));
        await page.mouse.move(width - 30, 750);
        await page.mouse.wheel({ deltaY: 220 });
        await page.waitForFunction(y => window.scrollY > y + 100, {}, before.scroll);
        const after = await page.evaluate(() => {
            const stage = document.querySelector('.ol-stage-panel').getBoundingClientRect();
            const canvas = document.querySelector('#ol-canvas').getBoundingClientRect();
            const wrap = document.querySelector('#ol-stage-wrap').getBoundingClientRect();
            return { top: stage.top, canvasTop: canvas.top, canvasBottom: canvas.bottom, wrapBottom: wrap.bottom,
                wrapLeft: wrap.left, canvasLeft: canvas.left, wrapRight: wrap.right, canvasRight: canvas.right,
                viewportWidth: document.documentElement.clientWidth, pageWidth: document.documentElement.scrollWidth };
        });
        assert.ok(Math.abs(after.top - before.stage) < 2, `stage must remain pinned while scrolling at ${width}px: ${before.stage} → ${after.top}`);
        assert.ok(after.canvasTop >= 0 && after.canvasBottom <= 800 && after.canvasBottom <= after.wrapBottom + 1,
            `canvas must fit visibly inside its pinned stage at ${width}px`);
        assert.ok(after.canvasLeft >= after.wrapLeft - 1 && after.canvasRight <= after.wrapRight + 1,
            `canvas must not be clipped horizontally at ${width}px`);
        assert.ok(after.pageWidth <= after.viewportWidth, `stage must not introduce horizontal page overflow at ${width}px`);
        await page.mouse.move(30, 750);
        await page.mouse.wheel({ deltaY: 220 });
        await new Promise(resolve => setTimeout(resolve, 100));
        const leftStageTop = await page.$eval('.ol-stage-panel', node => node.getBoundingClientRect().top);
        assert.ok(Math.abs(leftStageTop - after.top) < 2, `stage must remain pinned while scrolling the left side at ${width}px`);
    }
    await page.evaluate(() => {
        document.querySelector('#ol-pending-bar').hidden = false;
        document.querySelector('#ol-preview-focus-bar').hidden = false;
        document.querySelector('#ol-state-motion-bar').hidden = false;
    });
    // Let ResizeObserver fit the canvas after the stage controls become visible.
    await page.evaluate(() => new Promise(resolve => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve))));
    await page.waitForFunction(() => document.querySelector('#ol-canvas').getBoundingClientRect().height > 0);
    const mobileStage = await page.evaluate(() => {
        const panel = document.querySelector('.ol-stage-panel');
        const canvas = document.querySelector('#ol-canvas').getBoundingClientRect();
        return { canvasTop: canvas.top, canvasBottom: canvas.bottom, panelBottom: panel.getBoundingClientRect().bottom };
    });
    assert.ok(mobileStage.canvasTop >= 0 && mobileStage.canvasBottom <= Math.min(800, mobileStage.panelBottom),
        `mobile canvas must remain visible alongside active stage controls: ${JSON.stringify(mobileStage)}`);
    await page.setViewport({ width: 390, height: 600 });
    await page.waitForFunction(() => document.querySelector('.ol-stage-panel').getBoundingClientRect().height <= 361);
    const shortStage = await page.$eval('.ol-stage-panel', panel => ({
        height: panel.getBoundingClientRect().height,
        scrollHeight: panel.scrollHeight,
        clientHeight: panel.clientHeight
    }));
    assert.ok(shortStage.height <= 361, 'pinned stage must leave room for controls on a short phone');
    if (shortStage.scrollHeight > shortStage.clientHeight) {
        await page.$eval('.ol-stage-panel', panel => { panel.scrollTop = panel.scrollHeight; });
        assert.ok(await page.$eval('.ol-stage-panel', panel => panel.scrollTop > 0),
            'overflowing stage controls must remain reachable by scrolling the panel');
    }
    await page.evaluate(() => {
        document.querySelector('#ol-pending-bar').hidden = true;
        document.querySelector('#ol-preview-focus-bar').hidden = true;
        document.querySelector('#ol-state-motion-bar').hidden = true;
        document.querySelectorAll('.fixture-scroll-content').forEach(node => node.remove());
        window.scrollTo(0, 0);
    });
    await page.setViewport({ width: 1500, height: 1000 });
    assert.equal(await page.$('[data-layer-id="90"], [data-layer-id="91"], .ol-item-box[data-id="90"], .ol-item-box[data-id="91"]'), null,
        'audio-only sources must not appear in visual layers or on the canvas');
    await page.setViewport({ width: 1440, height: 1000 });
    assert.equal(await page.evaluate(() => {
        const centers = [...document.querySelectorAll('.ol-canvas-toolbar .ol-check, .ol-canvas-toolbar .btn, #ol-scene-select, #ol-readout')].map(element => {
            const rect = element.getBoundingClientRect();
            return rect.top + rect.height / 2;
        });
        return Math.max(...centers) - Math.min(...centers) < 1;
    }), true, 'scene actions and all canvas options fit on a single desktop toolbar row');
    await page.setViewport({ width: 1500, height: 1000 });
    await page.click('[data-layer-id="11"]');
    assert.equal(await page.$eval('#ol-w', input => input.value), '540', 'stage dimensions use native crop, not uncropped OBS width');
    await page.click('[data-insp-tab="aspect"]');
    assert.equal(await page.$eval('#ol-custom-ratio-fields', node => node.hidden), true);
    await page.click('[data-ratio="custom"]');
    assert.equal(await page.$eval('#ol-custom-ratio-fields', node => node.hidden), false);
    assert.equal(writes.length, 0, 'choosing Custom must not immediately change OBS');
    await page.$eval('#ol-custom-w', input => { input.value = '3840'; });
    await page.$eval('#ol-custom-h', input => { input.value = '2160'; });
    await page.$eval('#ol-crop-left', input => { input.value = '100'; });
    await page.$eval('#ol-crop-right', input => { input.value = '200'; });
    await page.$eval('#ol-crop-top', input => { input.value = '10'; });
    await page.$eval('#ol-crop-bottom', input => { input.value = '20'; });
    await page.click('#ol-btn-apply-crop');
    await page.waitForSelector('#ol-pending-bar:not([hidden])');
    assert.equal(writes.length, 0, 'crop must remain staged when Live Sync is off');
    assert.equal(await page.$eval('#ol-w', input => input.value), '810', 'crop updates the stage without changing scale');
    await page.click('#ol-btn-apply-aspect');
    assert.match(await page.$eval('#ol-notice', node => node.textContent), /Apply or discard staged scene edits/);
    assert.equal(writes.length, 0, 'aspect changes must not discard staged crop');
    assert.equal(await page.$eval('#ol-pending-bar', node => node.hidden), false);
    await page.click('#ol-btn-discard-pending');
    assert.equal(await page.$eval('#ol-w', input => input.value), '540');
    for (const [side, value] of [['left', 100], ['right', 200], ['top', 10], ['bottom', 20]]) {
        await page.$eval(`#ol-crop-${side}`, (input, next) => { input.value = String(next); }, value);
    }
    await page.click('#ol-btn-apply-crop');
    await page.click('#ol-btn-apply-pending');
    await page.waitForSelector('#ol-confirm-modal:not([hidden])');
    await page.click('#ol-confirm-ok');
    await page.waitForFunction(() => document.getElementById('ol-pending-bar').hidden);
    assert.equal(sources.find(item => item.sceneItemId === 11).sceneItemTransform.cropLeft, 100);
    assert.equal(sources.find(item => item.sceneItemId === 11).sceneItemTransform.scaleX, -0.5, 'pixel crop must preserve signed placement scale');
    assert.equal(sources.find(item => item.sceneItemId === 12).sceneItemTransform.cropLeft, 420, 'another use of the same source must remain unchanged');
    for (const [side, value] of [['left', 420], ['right', 420], ['top', 0], ['bottom', 0]]) {
        await page.$eval(`#ol-crop-${side}`, (input, next) => { input.value = String(next); }, value);
    }
    await page.click('#ol-btn-apply-crop');
    await page.click('#ol-btn-apply-pending');
    await page.waitForSelector('#ol-confirm-modal:not([hidden])');
    await page.click('#ol-confirm-ok');
    await page.waitForFunction(() => document.getElementById('ol-pending-bar').hidden);
    writes.length = 0;
    await page.click('[data-ratio="custom"]');
    await page.$eval('#ol-custom-w', input => { input.value = '3840'; });
    await page.$eval('#ol-custom-h', input => { input.value = '2160'; });
    await page.evaluate(() => {
        const original = window.fetch;
        const confirm = window.StreamPulse.confirm;
        window.__restoreAspectFixture = () => { window.fetch = original; window.StreamPulse.confirm = confirm; };
        window.StreamPulse.confirm = async () => true;
        window.fetch = (url, options) => {
            if (url === '/api/obs-layout/aspect') {
                window.__customAspect = JSON.parse(options.body);
                return Promise.resolve(new window.Response(JSON.stringify({ ok: true, mode: 'gpu-filter', state: {} }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
            }
            return original(url, options);
        };
    });
    await page.click('#ol-btn-apply-aspect');
    await page.waitForFunction(() => window.__customAspect);
    const aspectRequest = await page.evaluate(() => window.__customAspect);
    assert.equal(aspectRequest.ratio, 'custom');
    assert.equal(aspectRequest.customW, 3840);
    assert.equal(aspectRequest.customH, 2160);
    assert.equal(aspectRequest.replaceCrop, true, 'existing native crop requires explicit confirmation');
    await page.waitForNetworkIdle({ idleTime: 100 });
    await page.evaluate(() => window.__restoreAspectFixture());
    await page.click('[data-insp-tab="transform"]');
    assert.equal(await page.$('.ol-distance-guides'), null, 'disabled distance guides allocate no overlay');
    await page.click('#ol-show-distances');
    await page.waitForSelector('.ol-distance-guides:not([hidden])');
    const navOverlay = await page.evaluate(() => {
        const layer = document.querySelector('.ol-item-box.is-selected');
        const previousStyle = layer.getAttribute('style');
        Object.assign(layer.style, { left: '0', top: '0', width: '100%', height: '100%', transform: 'none' });
        const stage = document.querySelector('.ol-canvas').getBoundingClientRect();
        let result = { overlapped: false, above: false };
        try {
            for (const menu of document.querySelectorAll('.nav .dropdown > .dropdown-menu')) {
                const dropdown = menu.parentElement;
                dropdown.classList.add('open');
                const rect = menu.getBoundingClientRect();
                const left = Math.max(stage.left, rect.left), right = Math.min(stage.right, rect.right);
                const top = Math.max(stage.top, rect.top), bottom = Math.min(stage.bottom, rect.bottom);
                if (right - left > 4 && bottom - top > 4) {
                    result = { overlapped: true, above: menu.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2)) };
                    dropdown.classList.remove('open');
                    break;
                }
                dropdown.classList.remove('open');
            }
        } finally {
            if (previousStyle === null) layer.removeAttribute('style');
            else layer.setAttribute('style', previousStyle);
        }
        return result;
    });
    assert.equal(navOverlay.overlapped, true, 'navigation fixture must overlap the canvas');
    assert.equal(navOverlay.above, true, 'navigation menus must remain clickable above selected canvas layers and guides');
    const readDistances = () => page.$$eval('.ol-distance-label', labels => Object.fromEntries(labels.map(label => [label.dataset.edge, Number(label.dataset.distance)])));
    const measured = await readDistances();
    const renderedDistances = await page.evaluate(() => {
        const canvas = document.getElementById('ol-canvas').getBoundingClientRect();
        const source = document.querySelector('.ol-item-box[data-id="11"]').getBoundingClientRect();
        const scale = canvas.width / 1920;
        return { left: (source.left - canvas.left) / scale, top: (source.top - canvas.top) / scale,
            right: (canvas.right - source.right) / scale, bottom: (canvas.bottom - source.bottom) / scale };
    });
    const previewPixel = await page.$eval('#ol-canvas', canvas => 1920 / canvas.getBoundingClientRect().width);
    for (const side of Object.keys(renderedDistances)) assert.ok(Math.abs(measured[side] - renderedDistances[side]) < previewPixel, `${side}: measured ${measured[side]}, rendered ${renderedDistances[side]}; canvas sizing may round by one preview pixel`);
    const offscreenDistances = await page.evaluate(async () => {
        const { measureCanvasDistances } = await import('/js/obs-layout/obs-layout-distances.js');
        const values = measureCanvasDistances({ left: -80, top: 1040, width: 200, height: 100 }, 1920, 1080);
        return { left: values.left, top: values.top, right: values.right, bottom: values.bottom };
    });
    assert.deepEqual(offscreenDistances, { left: -80, top: 1040, right: 1800, bottom: -60 }, 'off-canvas distances remain signed instead of clamping to zero');
    assert.equal(writes.length, 0, 'distance guides never write to OBS');
    await page.waitForFunction(() => window.__layoutRafs.size === 0);
    const nativeBeforeFocus = JSON.stringify(sources);
    await page.click('[data-preview-toggle="12"]');
    assert.equal(await page.$('.ol-item-box[data-id="12"]'), null, 'preview hiding removes only local layer geometry');
    assert.notEqual(await page.$('.ol-item-box[data-id="11"]'), null);
    await page.click('[data-preview-toggle="11"]');
    await page.waitForFunction(() => document.querySelector('.ol-distance-guides')?.hidden);
    await page.click('[data-preview-toggle="11"]');
    await page.waitForSelector('.ol-distance-guides:not([hidden])');
    await page.select('#ol-scene-select', 'Other');
    await page.waitForSelector('.ol-item-box[data-id="12"]');
    await page.select('#ol-scene-select', 'Main');
    await page.waitForFunction(() => !document.querySelector('.ol-item-box[data-id="12"]'));
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-layer-id="11"]');
    assert.equal(await page.$eval('#ol-show-distances', input => input.checked), true, 'distance preference survives reload');
    assert.equal(await page.$('.ol-item-box[data-id="12"]'), null, 'preview preferences persist per scene without leaking across scenes');
    await page.click('[data-layer-id="11"]');
    await page.click('#ol-preview-show-all');
    await page.click('#ol-live-sync');
    await page.click('#ol-preview-focus-selected');
    assert.equal(await page.$('.ol-item-box[data-id="12"]'), null, 'Focus selected isolates one local layer');
    await page.click('[data-preview-toggle="12"]');
    assert.notEqual(await page.$('.ol-item-box[data-id="12"]'), null, 'showing another layer adds it to the focus view');
    assert.equal(writes.length, 0, 'preview hide/focus never writes to OBS, even with Live Sync enabled');
    assert.equal(JSON.stringify(sources), nativeBeforeFocus);
    await page.click('#ol-live-sync');
    const stageGeometry = () => page.evaluate(() => Object.fromEntries(['ol-stage-wrap', 'ol-canvas'].map(id => {
        const rect = document.getElementById(id).getBoundingClientRect();
        return [id, { left: rect.left + window.scrollX, top: rect.top + window.scrollY, width: rect.width, height: rect.height }];
    })));
    const switchBrowserTab = async tab => {
        await page.$eval(`[data-left-tab="${tab}"]`, button => button.click());
        await page.evaluate(() => new Promise(resolve => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve))));
    };
    for (const width of [1500, 1100, 390]) {
        await page.setViewport({ width, height: 1000 });
        await switchBrowserTab('layers');
        const originalGeometry = await stageGeometry();
        for (const tab of ['states', 'layouts', 'history', 'layers']) {
            await switchBrowserTab(tab);
            if (tab === 'states') {
                await page.$eval(`[data-state-row="${sourceState.id}"] [data-state-action="edit"]`, button => button.click());
                await page.evaluate(() => new Promise(resolve => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve))));
            }
            const geometry = await stageGeometry();
            for (const id of Object.keys(geometry)) for (const key of Object.keys(geometry[id])) {
                assert.ok(Math.abs(geometry[id][key] - originalGeometry[id][key]) < 1, `${width}px ${tab}: ${id} ${key} shifted from ${originalGeometry[id][key]} to ${geometry[id][key]}`);
            }
        }
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${width}px: stable tabs do not cause horizontal overflow`);
        assert.equal(await page.evaluate(() => {
            const canvas = document.getElementById('ol-canvas').getBoundingClientRect();
            return [...document.querySelectorAll('.ol-distance-label')].every(label => {
                const bounds = label.getBoundingClientRect();
                return bounds.left >= canvas.left && bounds.right <= canvas.right && bounds.top >= canvas.top && bounds.bottom <= canvas.bottom;
            });
        }), true, `${width}px: distance labels stay within the scaled canvas`);
    }
    await page.setViewport({ width: 1500, height: 1000 });
    await page.click('#ol-state-browse');
    assert.equal(await page.$eval('[data-left-tab="states"]', button => button.getAttribute('aria-selected')), 'true', 'states have a first-class, directly reachable view');
    assert.equal(await page.$('.ol-inspector-sticky #ol-state-list'), null, 'the inspector no longer duplicates the state library');
    await page.click('[data-state-scope="all"]');
    assert.notEqual(await page.$(`[data-state-row="${sourceState.id}"]`), null);
    assert.equal(await page.$(`[data-state-row="${otherSceneState.id}"]`), null, 'All scene sources excludes states belonging to another scene, even for identical item IDs and source names');
    await page.select('#ol-scene-select', 'Other');
    await page.waitForFunction(() => !document.querySelector('.ol-workspace').inert);
    assert.notEqual(await page.$(`[data-state-row="${otherSceneState.id}"]`), null);
    assert.equal(await page.$(`[data-state-row="${sourceState.id}"]`), null, 'changing scenes removes the previous scene states');
    await page.click('[data-state-scope="selected"]');
    await page.click('[data-left-tab="layers"]');
    await page.click('[data-layer-id="11"]');
    await page.click('[data-left-tab="states"]');
    assert.notEqual(await page.$(`[data-state-row="${otherSceneState.id}"]`), null);
    await page.select('#ol-scene-select', 'Main');
    await page.waitForFunction(() => !document.querySelector('.ol-workspace').inert);
    assert.equal(await page.$(`[data-state-row="${otherSceneState.id}"]`), null, 'This source also respects the selected scene');
    sceneReadDelay = 120;
    await page.select('#ol-scene-select', 'Other');
    assert.equal(await page.$(`[data-state-row="${sourceState.id}"]`), null, 'old scene states disappear immediately while the next scene loads');
    await page.select('#ol-scene-select', 'Main');
    await page.waitForFunction(() => !document.querySelector('.ol-workspace').inert);
    await new Promise(resolve => setTimeout(resolve, 180));
    assert.notEqual(await page.$(`[data-state-row="${sourceState.id}"]`), null, 'a late response cannot restore an older scene selection');
    assert.equal(await page.$(`[data-state-row="${otherSceneState.id}"]`), null);
    assert.equal(await page.$eval('#ol-x', input => input.value), '-440', 'late scene data cannot replace the selected flipped scene geometry');
    sceneReadDelay = 0;
    rejectNextScene = true;
    await page.select('#ol-scene-select', 'Other');
    await page.waitForFunction(() => document.getElementById('ol-notice').textContent.includes('Fictional scene unavailable'));
    assert.equal(await page.$eval('#ol-scene-select', select => select.value), 'Main', 'failed scene loading restores the actual loaded scene selection');
    assert.notEqual(await page.$(`[data-state-row="${sourceState.id}"]`), null);
    assert.equal(await page.$(`[data-state-row="${otherSceneState.id}"]`), null);
    await page.click('#ol-show-backdrop');
    await page.waitForSelector('.ol-backdrop-img');
    screenshotDelay = new Promise(resolve => { releaseScreenshot = resolve; });
    const screenshotRequested = new Promise(resolve => { screenshotReceived = resolve; });
    await page.select('#ol-scene-select', 'Other');
    await screenshotRequested;
    assert.equal(await page.$('.ol-backdrop-img'), null, 'a scene change clears the previous scene screenshot while its replacement loads');
    await page.select('#ol-scene-select', 'Main');
    await page.waitForFunction(src => document.querySelector('.ol-backdrop-img')?.src === src, {}, screenshot('Main'));
    releaseScreenshot();
    await page.waitForNetworkIdle({ idleTime: 100 });
    assert.equal(await page.$eval('.ol-backdrop-img', image => image.src), screenshot('Main'), 'a late screenshot cannot show another scene behind the selected scene states');
    await page.click('#ol-show-backdrop');
    assert.equal(writes.length, 0, 'browsing scene-scoped states never writes to OBS');
    await page.click('#ol-state-capture');
    await page.type('#ol-state-create-name', 'Cropped Corner');
    await page.click('#ol-state-create-save');
    await page.waitForFunction(() => document.getElementById('ol-state-dialog-title').textContent === 'Cropped Corner');
    assert.ok(service.getState().sourceStates.some(state => state.name === 'Cropped Corner'), 'creation is named and saved entirely in the left list');
    await page.click('#ol-state-tab-animation');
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
    await page.click('[data-insp-tab="motion"]');
    await page.select('#ol-tr-scope', 'layout');
    await page.select('#ol-tr-target-layout', layout.id);
    await page.select('#ol-show-tr-kind', 'canvas_slide');
    await page.select('#ol-hide-tr-kind', 'canvas_slide');
    await page.select('#ol-show-tr-easing', 'linear');
    await page.$eval('#ol-show-tr-dur', input => { input.value = '80'; input.dispatchEvent(new Event('input', { bubbles: true })); });
    assert.match(await page.$eval('#ol-show-tr-kind', select => select.selectedOptions[0].textContent), /from canvas edge/, 'canvas-edge options explicitly distinguish whole-item movement');
    assert.match(await page.$eval('#ol-show-tr-kind [value="slide_transition"]', option => option.textContent), /within source \(OBS\)/, 'existing native Slide retains an explicit distinct label');
    assert.equal(await page.$eval('#ol-show-tr-dir-wrap', element => element.hidden), false);
    assert.equal(await page.$eval('#ol-btn-test-showhide', element => element.hidden), true, 'canvas-edge controls expose local previews instead of the native live toggle');
    const geometryBeforeEntrance = JSON.stringify(sources);
    await page.click('#ol-btn-apply-showhide');
    await page.waitForNetworkIdle({ idleTime: 100 });
    assert.match(await page.$eval('#ol-notice', node => node.textContent), /^Saved canvas-edge/, 'saving reports whether the layout animation was persisted');
    const savedEntrance = service.getState().layouts.find(saved => saved.id === layout.id);
    assert.equal(savedEntrance.items[0].itemTransition.showKind, 'canvas_slide');
    assert.equal(savedEntrance.items[0].itemTransition.showEasing, 'linear');
    assert.equal(savedEntrance.items[1].itemTransition, null, 'saving an entrance does not assign it to another occurrence of the same source');
    assert.deepEqual(service.getState().itemTransitions, {}, 'saving a layout entrance does not rewrite global native OBS transition rules');
    await page.click('#ol-btn-preview-show-edge');
    await page.waitForSelector('#ol-layout-visibility-preview-bar:not([hidden])');
    await page.evaluate(() => { window.__entranceBox = document.querySelector('.ol-item-box[data-id="11"]'); });
    await page.waitForFunction(() => window.__layoutRafs.size === 0);
    assert.equal(await page.evaluate(() => window.__entranceBox === document.querySelector('.ol-item-box[data-id="11"]')), true, 'entrance playback updates the existing box without rebuilding the stage each frame');
    assert.equal(JSON.stringify(sources), geometryBeforeEntrance);
    assert.equal(writes.length, 0, 'saving and previewing canvas-edge animations never changes live OBS');
    await page.click('#ol-btn-exit-visibility-preview');
    await page.click(`[data-update-layout="${layout.id}"]`);
    await page.waitForFunction(() => document.getElementById('ol-notice').textContent.startsWith('Updated layout'));
    assert.equal(service.getState().layouts.find(saved => saved.id === layout.id).items[0].itemTransition.showKind, 'canvas_slide', 'updating layout positions preserves its saved entrance settings');
    await page.select('#ol-show-tr-kind', 'slide_transition');
    await page.select('#ol-hide-tr-kind', 'none');
    await page.click('#ol-btn-apply-showhide');
    await page.waitForNetworkIdle({ idleTime: 100 });
    assert.equal(service.getState().layouts.find(saved => saved.id === layout.id).items[0].itemTransition.showKind, 'slide_transition', 'a canvas-edge rule can be replaced with a native effect in the same layout');
    assert.equal(service.getState().layouts.find(saved => saved.id === layout.id).items[1].itemTransition, null, 'native layout rules also preserve physical item identity');
    assert.deepEqual(service.getState().itemTransitions, {}, 'saving a replacement native rule stays layout-local until Apply');
    assert.equal(writes.length, 0, 'changing saved animation types does not change OBS');
    await page.click('[data-insp-tab="transform"]');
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
    await page.click(`${row} [data-state-action="edit"]`);
    await page.click('#ol-state-tab-pose');
    await page.click('#ol-state-aspect-section summary');
    await page.click('#ol-state-mask-aspect');
    await page.select('#ol-state-aspect-ratio', 'custom');
    assert.equal(await page.$eval('#ol-state-custom-w-wrap', node => node.hidden), false, 'custom Source States expose their ratio dimensions');
    await page.$eval('#ol-state-custom-w', input => { input.value = '320'; input.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.$eval('#ol-state-custom-h', input => { input.value = '240'; input.dispatchEvent(new Event('input', { bubbles: true })); });
    assert.equal(await page.$eval('#ol-state-save', node => node.disabled), false);
    await page.$eval('#ol-state-custom-w', input => { input.value = '16'; input.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.$eval('#ol-state-custom-h', input => { input.value = '9'; input.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.select('#ol-state-aspect-ratio', 'native');
    await page.click('#ol-state-mask-aspect');
    assert.equal(await page.$eval('#ol-state-motion-bar', node => node.hidden), true, 'selection never starts playback or exposes preview controls');
    assert.notEqual(await page.$(`${row} .ol-state-select[data-state-action="apply"]`), null, 'state names provide a direct saved-state trigger, separate from the edit pencil');
    await page.click('[data-state-scope="all"]');
    assert.equal(await page.$eval('[data-state-scope="all"]', node => node.getAttribute('aria-pressed')), 'true', 'scope uses explicit segmented buttons');
    await page.click('[data-state-scope="selected"]');
    await page.click('#ol-state-tab-animation');
    await page.click('#ol-state-routes summary');
    await page.select('#ol-state-route-from', captured.id);
    await page.click('#ol-state-route-add');
    assert.match(await page.$eval('#ol-state-animation-title', node => node.textContent), /Cropped Corner.*Large/, 'specific transition identifies its direction');
    await page.click(`[data-route-remove="${captured.id}"]`);
    assert.equal(await page.$eval('#ol-state-save', node => node.disabled), true, 'removing an unsaved override returns to the unchanged default');
    await page.click('#ol-state-route-add');
    await page.select('#ol-state-transitionType', 'move');
    await page.$eval('#ol-state-durationMs', input => { input.value = '450'; input.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.select('#ol-state-pathType', 'custom');
    await page.click('#ol-state-waypoint-add');
    await page.click('#ol-state-path-edit');
    assert.equal(await page.$eval('#ol-state-from', node => node.disabled), true, 'a route preview uses its actual configured origin, not a second destination picker');
    await page.waitForSelector('[data-motion-owner="state"][data-cp-index="0"]');
    await page.evaluate(() => { window.__statePreviewBox = document.querySelector('.ol-item-box[data-id="11"]'); });
    const waypoint = await (await page.$('[data-motion-owner="state"][data-cp-index="0"]')).boundingBox();
    await page.mouse.move(waypoint.x + waypoint.width / 2, waypoint.y + waypoint.height / 2);
    await page.mouse.down();
    await page.mouse.move(waypoint.x + waypoint.width / 2 + 25, waypoint.y + waypoint.height / 2 + 35, { steps: 6 });
    await page.mouse.up();
    assert.equal(await page.evaluate(() => window.__statePreviewBox === document.querySelector('.ol-item-box[data-id="11"]')), true, 'dragging a bend updates only the shared path layer, not the canvas DOM');
    const distancesBeforeScrub = await readDistances();
    await page.evaluate(() => { window.__distanceLabel = document.querySelector('.ol-distance-label'); });
    await page.$eval('#ol-state-scrub', input => { input.value = '50'; input.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.waitForFunction(() => window.__layoutRafs.size === 0);
    assert.notDeepEqual(await readDistances(), distancesBeforeScrub, 'distance readouts follow the preview pose rather than the unchanged live source');
    assert.equal(await page.evaluate(() => window.__distanceLabel === document.querySelector('.ol-distance-label')), true, 'preview distance updates reuse the same bounded overlay nodes');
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
    await page.click('#ol-state-save');
    await page.waitForFunction(() => document.getElementById('ol-state-save').textContent === 'Saved');
    const withRoute = service.getState().sourceStates.find(state => state.id === sourceState.id);
    assert.equal(withRoute.transitionType, 'cut', 'editing a route preserves the default entrance animation');
    assert.equal(withRoute.transitions[0].fromStateId, captured.id);
    assert.equal(withRoute.transitions[0].pathType, 'custom');
    assert.equal(withRoute.transitions[0].waypoints.length, 1);
    await page.click('#ol-state-animation-default');
    assert.equal(await page.$eval('#ol-state-transitionType', input => input.value), 'cut', 'default and specific animations have distinct editors');
    await page.click('#ol-state-preview-motion');
    await page.select('#ol-state-from', captured.id);
    assert.equal(await page.$eval('#ol-state-save', node => node.disabled), true, 'choosing a preview origin never creates or edits a saved transition');
    await page.click(`[data-route-select="${captured.id}"]`);
    if (process.env.SP_LAYOUT_ARTIFACTS) await page.screenshot({ path: path.join(process.env.SP_LAYOUT_ARTIFACTS, 'obs-states-animation-desktop.png'), fullPage: true });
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
    await page.click('#ol-state-exit-preview');
    assert.equal(await page.$eval('#ol-state-motion-bar', node => node.hidden), true, 'Exit preview dismisses the local-only banner');
    assert.equal(await page.$eval('#ol-state-save-status', node => node.hidden), false, 'dismissing preview preserves unsaved state edits');
    assert.equal(await page.$('.ol-path-svg[data-motion-owner="state"]'), null, 'dismissed preview removes its path layer');
    await page.click('#ol-state-tab-pose');
    assert.equal(await page.$eval('#ol-state-motion-bar', node => node.hidden), true, 'pose editing does not carry an animation toolbar');
    assert.equal(await page.$eval('#ol-state-save-status', node => node.hidden), false, 'switching back to pose preserves animation edits');
    await page.click('[data-left-tab="layers"]');
    await page.waitForSelector('dialog.sp-dialog');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('dialog.sp-dialog'));
    assert.equal(await page.$eval('#ol-state-save-status', node => node.hidden), false, 'Escape closes only the dialog, not the editor behind it');
    assert.equal(await page.$eval('[data-left-tab="states"]', node => node.getAttribute('aria-selected')), 'true', 'unsaved motion cannot be silently discarded by switching views');
    await page.click('#ol-state-cancel');
    await (await page.waitForSelector('dialog.sp-dialog .btn-danger')).click();
    await page.click(`${row} [data-state-action="edit"]`);
    await page.click('#ol-state-tab-animation');
    await page.click('#ol-state-preview-motion');
    await page.$eval('#ol-state-scrub', input => { input.value = '0'; input.dispatchEvent(new Event('input', { bubbles: true })); });
    assert.deepEqual(errors, [], 'editor interaction has no browser errors');
    await page.waitForFunction(() => !document.getElementById('ol-state-apply').disabled);
    await page.click('#ol-live-sync');
    await page.click('#ol-state-apply');
    await page.waitForSelector('#ol-confirm-modal:not([hidden])');
    assert.equal(writes.length, 0, 'apply still requires explicit confirmation');
    await page.click('#ol-confirm-ok');
    await page.waitForFunction(() => document.getElementById('ol-notice').textContent.startsWith('Applied "Large"'));
    assert.equal(sources.find(item => item.sceneItemId === 11).sceneItemTransform.positionX, 800);
    assert.equal(await page.$eval('#ol-state-motion-bar', node => node.hidden), true, 'Apply exits local preview instead of masking the live result');
    assert.equal(await page.evaluate(() => {
        const canvas = document.getElementById('ol-canvas');
        return Math.abs(parseFloat(canvas.querySelector('[data-id="11"]').style.left) * 1920 / canvas.getBoundingClientRect().width - (-10)) < 1;
    }), true, 'Apply displays the applied item rather than the other state being edited');
    assert.equal(sources.find(item => item.sceneItemId === 12).sceneItemTransform.positionX, 100, 'other occurrence of the same nested scene stays unchanged');
    await page.exposeFunction('fixtureNativeX', () => sources.find(item => item.sceneItemId === 11).sceneItemTransform.positionX);
    await page.click('#ol-live-sync');
    await page.click(`#ol-state-list [data-state-row="${captured.id}"] .ol-state-select`);
    await page.waitForFunction(async () => await window.fixtureNativeX() < 790);
    await page.click(`${row} .ol-state-select`);
    await page.waitForFunction(() => document.getElementById('ol-notice').textContent.startsWith('Applied "Large"'));
    await page.waitForNetworkIdle({ idleTime: 100 });
    assert.equal(sources.find(item => item.sceneItemId === 11).sceneItemTransform.positionX, 800, 'a direct state click can interrupt and retarget in-flight movement');
    assert.match(await page.$eval('#ol-notice', node => node.textContent), /Default entrance/, 'interruption uses the live pose and cannot be overwritten by an older cancellation notice');
    await page.click('#ol-live-sync');
    await page.click('#ol-state-cancel');
    await page.$eval('#ol-x', input => { input.value = '150'; input.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.waitForSelector('#ol-pending-bar:not([hidden])');
    await page.click(`${row} .ol-state-select`);
    await page.waitForSelector('#ol-confirm-modal:not([hidden])');
    await page.click('#ol-confirm-ok');
    await page.waitForNetworkIdle({ idleTime: 100 });
    assert.equal(await page.$eval('#ol-x', input => input.value), '150', 'quick state application preserves the separate staged scene draft');
    assert.equal(await page.evaluate(() => {
        const canvas = document.getElementById('ol-canvas');
        return Math.abs(parseFloat(canvas.querySelector('[data-id="11"]').style.left) * 1920 / canvas.getBoundingClientRect().width - (-10)) < 1;
    }), true, 'the applied native pose remains visible even when the scene has a different staged pose');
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
    assert.equal(writes.find(write => write.type === 'SetSceneItemIndex').data.sceneItemIndex, 3,
        'drag targets use native indices, not the filtered visual layer count');
    assert.equal(sources.at(-1).sceneItemId, 11, 'visual top maps to the highest OBS index');
    assert.equal(await page.$eval('#ol-x', input => input.value), '150', 'reordering preserves staged geometry');
    assert.equal(await page.$eval('#ol-pending-bar', bar => bar.hidden), false, 'reordering does not discard the staged draft');
    await page.waitForFunction(() => window.__layoutRafs.size === 0);
    await page.setViewport({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'mobile has no horizontal page overflow');
    await page.click('[data-left-tab="states"]');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'compact states also fit mobile');
    await page.click('.ol-inspector-sticky [data-mobile-panel-toggle]');
    assert.equal(await page.$eval('.ol-inspector-sticky [data-mobile-panel-toggle]', button => button.getAttribute('aria-expanded')), 'false', 'mobile inspector can collapse');
    assert.equal(await page.$eval('.ol-inspector-sticky [data-mobile-panel-toggle]', button => getComputedStyle(button).display), 'flex', 'collapsed inspector keeps its expand control visible');
    await page.click('.ol-inspector-sticky [data-mobile-panel-toggle]');
    assert.equal(await page.$eval('.ol-inspector-sticky [data-mobile-panel-toggle]', button => button.getAttribute('aria-expanded')), 'true', 'mobile inspector expands again');
    await page.click(`${row} [data-state-action="edit"]`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'the inline motion editor and timeline fit mobile');
    if (process.env.SP_LAYOUT_ARTIFACTS) await page.screenshot({ path: path.join(process.env.SP_LAYOUT_ARTIFACTS, 'obs-states-animation-mobile.png'), fullPage: true });
    await page.waitForFunction(() => window.__layoutRafs.size === 0);
    await page.click('#ol-state-cancel');
    await page.setViewport({ width: 1500, height: 1000 });
    await page.click('[data-left-tab="layers"]');
    await page.click('#ol-live-sync');
    await page.click('#ol-snap-edges');
    await page.$eval('.ol-item-box[data-id="11"]', node => node.scrollIntoView({ block: 'center' }));
    const liveBox = await (await page.$('.ol-item-box[data-id="11"]')).boundingBox();
    const distanceBeforeDrag = (await readDistances()).left;
    const liveWrites = writes.length;
    obsReadDelay = 35;
    await page.mouse.move(liveBox.x + liveBox.width / 2, liveBox.y + liveBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(liveBox.x + liveBox.width / 2 + 100, liveBox.y + liveBox.height / 2 + 65, { steps: 30 });
    assert.ok(writes.length > liveWrites, 'Live Sync must update OBS during a drag even when OBS reads take longer than the throttle interval');
    await page.mouse.up();
    await page.waitForNetworkIdle({ idleTime: 100 });
    assert.ok(writes.length > liveWrites, 'normal stage dragging with Live Sync must write to OBS');
    assert.notEqual((await readDistances()).left, distanceBeforeDrag, 'distances follow source dragging');
    assert.ok(Math.abs(sceneItemScreenRect(sources.find(item => item.sceneItemId === 11).sceneItemTransform).left - Number(await page.$eval('#ol-x', input => input.value))) <= 0.5, 'OBS receives the final dragged position');
    const synced = sources.find(item => item.sceneItemId === 11).sceneItemTransform;
    assert.equal(Number.isInteger(synced.positionX) && Number.isInteger(synced.positionY), true, 'manual dragging writes whole canvas pixels, not fractional preview pixels');
    const finalX = sceneItemScreenRect(synced).left;
    assert.equal(await page.$eval('#ol-lock-aspect', el => el.getAttribute('aria-pressed')), 'true', 'aspect lock defaults to ON');
    const ratioBeforeResize = Number(await page.$eval('#ol-w', i => i.value)) / Number(await page.$eval('#ol-h', i => i.value));
    const resizeHandle = await (await page.$('.ol-item-box[data-id="11"] [data-h="e"]')).boundingBox();
    const resizeWrites = writes.length;
    await page.mouse.move(resizeHandle.x + resizeHandle.width / 2, resizeHandle.y + resizeHandle.height / 2);
    await page.mouse.down();
    await page.mouse.move(resizeHandle.x + resizeHandle.width / 2 + 60, resizeHandle.y + resizeHandle.height / 2 + 35, { steps: 24 });
    assert.ok(writes.length > resizeWrites, 'resizing also updates OBS before the pointer is released');
    await page.mouse.up();
    await page.waitForNetworkIdle({ idleTime: 100 });
    const ratioAfterResize = Number(await page.$eval('#ol-w', i => i.value)) / Number(await page.$eval('#ol-h', i => i.value));
    assert.ok(Math.abs(ratioAfterResize - ratioBeforeResize) < 0.03, 'dragging a resize handle preserves aspect proportions while locked');
    assert.ok(Math.abs(Math.abs(synced.scaleX) * 1080 - Number(await page.$eval('#ol-w', input => input.value))) <= 0.5, 'the final resize reaches OBS without losing native crop or the horizontal flip');
    assert.ok(Math.abs(Math.abs(synced.scaleX) * 1080 - Math.round(Math.abs(synced.scaleX) * 1080)) < 1e-9, 'manual resize retains a whole-pixel native width without rounding its scale ratio');
    assert.equal(synced.cropLeft, 420);
    assert.ok(synced.scaleX < 0);
    assert.equal(peakLiveWrites, 1, 'coalesced updates never overlap HTTP writes for the dragged item');
    await page.$eval('#ol-rot', input => { input.value = '45'; input.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.waitForNetworkIdle({ idleTime: 100 });
    assert.ok(Math.abs(sceneItemScreenRect(synced).left - finalX) <= 0.5, 'later edits cannot replay a stale drag position');
    assert.equal(synced.rotation, 45);
    rejectNextTransform = true;
    await page.$eval('#ol-x', input => { input.value = '600.4'; input.dispatchEvent(new Event('change', { bubbles: true })); });
    assert.equal(await page.$eval('#ol-x', input => input.value), '600', 'fractional numeric placement is rounded before staging or syncing');
    await page.waitForFunction(() => document.getElementById('ol-notice').textContent.includes('Fictional OBS write failure'));
    assert.equal(await page.$eval('#ol-pending-bar', node => node.hidden), false, 'failed live writes remain visibly staged');
    assert.match(await page.$eval('#ol-pending-label', node => node.textContent), /OBS rejected the edit: Fictional OBS write failure/, 'the pending banner shows why OBS rejected the move');
    await page.$eval('#ol-x', input => { input.value = '650'; input.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.waitForNetworkIdle({ idleTime: 100 });
    assert.equal(sceneItemScreenRect(synced).left, 650, 'the live queue recovers after an OBS write fails');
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
    assert.equal(sceneItemScreenRect(synced).left, 700);
    await page.click('#ol-live-sync');
    await page.$eval('#ol-x', input => { input.value = '750'; input.dispatchEvent(new Event('change', { bubbles: true })); });
    const beforeConfirmation = writes.length;
    await page.click('#ol-btn-apply-pending');
    await page.waitForSelector('#ol-confirm-modal:not([hidden])');
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.$eval('#ol-x', input => input.value), '750', 'confirmation blocks background pose shortcuts');
    assert.equal(writes.length, beforeConfirmation);
    await page.click('#ol-confirm-cancel');
    assert.equal(writes.length, beforeConfirmation, 'Cancel never applies a staged pose');
    await page.click('#ol-live-sync');
    assert.equal(await page.$eval('#ol-confirm-apply', input => input.disabled), true);
    rejectNextTransform = true;
    await page.click('#ol-btn-apply-pending');
    await page.waitForFunction(() => document.getElementById('ol-notice').textContent.includes('1 failed'));
    assert.equal(await page.$eval('#ol-confirm-modal', node => node.hidden), true, 'Live Sync bypasses confirmation for Apply');
    assert.equal(sceneItemScreenRect(synced).left, 700, 'failed confirmation cannot claim the reviewed pose was applied');
    assert.equal(await page.$eval('#ol-pending-bar', node => node.hidden), false, 'failed staged Apply preserves its draft');
    await page.click('#ol-live-sync');
    await page.click('#ol-btn-apply-pending');
    await page.click('#ol-confirm-ok');
    await page.waitForFunction(() => document.getElementById('ol-notice').textContent === 'Applied 1 source change to OBS.');
    assert.equal(sceneItemScreenRect(synced).left, 750);
    assert.equal(await page.$eval('#ol-pending-bar', node => node.hidden), true);
    await page.click('#ol-confirm-apply');
    await page.$eval('#ol-x', input => { input.value = '800'; input.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.click('#ol-btn-apply-pending');
    await page.waitForNetworkIdle({ idleTime: 100 });
    assert.equal(await page.$eval('#ol-confirm-modal', node => node.hidden), true, 'explicit Apply skips the modal only when Confirm Apply is unchecked');
    assert.equal(sceneItemScreenRect(synced).left, 800);
    const beforeUndo = writes.length;
    await page.click('#ol-btn-undo');
    assert.equal(writes.length, beforeUndo, 'Undo cannot bypass Live Sync-off staging');
    assert.equal(await page.$eval('#ol-pending-bar', node => node.hidden), false);

    await page.click('#ol-confirm-apply');
    await page.click('#ol-state-browse');
    await page.click('#ol-state-capture');
    await page.type('#ol-state-create-name', 'Draft target');
    await page.click('#ol-state-create-save');
    await page.waitForFunction(() => !document.getElementById('ol-state-apply').disabled);
    const stateCount = service.getState().sourceStates.length;
    const beforeStateEdit = writes.length;
    const poseX = await page.$eval('#ol-state-pose-x', input => Number(input.value));
    await page.select('#ol-state-transitionType', 'cut');
    await page.$eval('#ol-state-pose-x', input => { input.value = Number(input.value) + 30.4; input.dispatchEvent(new Event('change', { bubbles: true })); });
    assert.equal(await page.$eval('#ol-state-pose-x', input => Number(input.value)), poseX + 30, 'Source State numeric placement uses the same whole-pixel grid');
    assert.equal(writes.length, beforeStateEdit, 'Source State target edits stay local with Live Sync off');
    await page.click('#ol-state-apply');
    await page.waitForSelector('#ol-confirm-modal:not([hidden])');
    await page.click('#ol-confirm-cancel');
    assert.equal(writes.length, beforeStateEdit, 'Cancel cannot apply an unsaved Source State target');
    await page.click('#ol-state-apply');
    await page.click('#ol-confirm-ok');
    await page.waitForFunction(() => document.getElementById('ol-notice').textContent.startsWith('Applied "Draft target"'));
    assert.equal(sceneItemScreenRect(synced).left, poseX + 30);
    assert.equal(service.getState().sourceStates.length, stateCount, 'Apply never silently saves a draft');
    await page.click('#ol-live-sync');
    await page.click('#ol-state-edit-pose');
    const poseHandle = await (await page.$('[data-state-pose-handle="ne"]')).boundingBox();
    const poseWidth = await page.$eval('#ol-state-pose-w', input => Number(input.value));
    await page.mouse.move(poseHandle.x + poseHandle.width / 2, poseHandle.y + poseHandle.height / 2);
    await page.mouse.down();
    await page.mouse.move(poseHandle.x + poseHandle.width / 2 + 25, poseHandle.y + poseHandle.height / 2, { steps: 8 });
    await page.mouse.up();
    await page.waitForNetworkIdle({ idleTime: 100 });
    assert.ok(Number(await page.$eval('#ol-state-pose-w', input => input.value)) > poseWidth, 'Source State resize gestures reach target editing using its visible corner');
    assert.ok(Math.abs(Math.abs(synced.scaleX) * 1080 - Math.round(Math.abs(synced.scaleX) * 1080)) < 1e-9, 'Source State resize also writes a whole-pixel native width');
    assert.equal(await page.$eval('#ol-confirm-modal', node => node.hidden), true, 'Source State live editing never confirms');
    assert.ok(synced.scaleX < 0);
    assert.equal(synced.cropLeft, 420);
    await page.click('#ol-state-visible');
    await page.waitForNetworkIdle({ idleTime: 100 });
    assert.equal(sources.find(item => item.sceneItemId === 11).sceneItemEnabled, false, 'live target visibility edits affect only the selected scene item');
    assert.equal(sources.find(item => item.sceneItemId === 12).sceneItemEnabled, true);
    assert.notEqual(await (await page.$('[data-state-pose-handle="e"]')).boundingBox(), null, 'a hidden target remains editable as a local ghost');
    await page.click('#ol-state-visible');
    await page.waitForNetworkIdle({ idleTime: 100 });
    assert.equal(sources.find(item => item.sceneItemId === 11).sceneItemEnabled, true);
    const beforeStatePreview = writes.length;
    await page.click('#ol-state-tab-animation');
    await page.click('#ol-state-preview-motion');
    await page.$eval('#ol-state-scrub', input => { input.value = '50'; input.dispatchEvent(new Event('input', { bubbles: true })); });
    assert.equal(writes.length, beforeStatePreview, 'Source State scrubbing remains local');
    visibilityHelperAvailable = true;
    const eyeLayout = service.getState().layouts.find(saved => saved.id === layout.id);
    service.saveLayout({ ...eyeLayout, items: eyeLayout.items.map(saved => saved.sceneItemId === 11 ? {
        ...saved, itemTransition: { scope: 'layout', showKind: 'canvas_slide', hideKind: 'canvas_slide', showDurationMs: 300, hideDurationMs: 300 }
    } : saved) });
    page.once('dialog', dialog => dialog.accept());
    await page.reload();
    await page.waitForSelector('[data-layer-id="11"]');
    await page.click('[data-left-tab="layers"]');
    await page.click('[data-insp-tab="motion"]');
    await page.select('#ol-tr-scope', 'layout');
    await page.select('#ol-tr-target-layout', layout.id);
    const beforeEyePose = JSON.stringify(sources.map(item => item.sceneItemTransform));
    const eyeSelector = '[data-layer-id="11"] [data-act="vis"]';
    await page.click(eyeSelector);
    await page.waitForNetworkIdle({ idleTime: 100 });
    assert.equal(visibilityCommands.length, 1, 'clicking the actual StreamPulse layer eye dispatches the saved animation');
    assert.equal(visibilityCommands[0].options.visibilityMotion.mode, 'canvas_slide');
    assert.equal(sources.find(item => item.sceneItemId === 11).sceneItemEnabled, false);
    assert.equal(sources.find(item => item.sceneItemId === 12).sceneItemEnabled, true, 'the other occurrence is untouched');
    await page.click(eyeSelector);
    await page.waitForNetworkIdle({ idleTime: 100 });
    assert.equal(visibilityCommands.length, 2);
    assert.equal(sources.find(item => item.sceneItemId === 11).sceneItemEnabled, true);
    assert.equal(JSON.stringify(sources.map(item => item.sceneItemTransform)), beforeEyePose, 'eye animations never snap to a saved layout position');
    visibilityHelperAvailable = false;
    await page.click(eyeSelector);
    await page.waitForNetworkIdle({ idleTime: 100 });
    assert.match(await page.$eval('#ol-notice', node => node.textContent), /updated OBS Lua helper/);
    assert.equal(await page.$eval(eyeSelector, button => button.classList.contains('is-active')), true, 'a rejected toggle restores the eye rather than silently pretending it succeeded');
    assert.equal(sources.find(item => item.sceneItemId === 11).sceneItemEnabled, true);
    assert.equal(visibilityCommands.length, 2);
    await page.click('[data-layer-id="11"]');
    await page.click('[data-insp-tab="transform"]');
    if (await page.$eval('#ol-live-sync', input => input.checked)) await page.click('#ol-live-sync');
    const boxRect = () => page.$eval('.ol-item-box[data-id="11"]', box => {
        const r = box.getBoundingClientRect(), canvas = box.parentElement.getBoundingClientRect();
        return [r.x - canvas.x, r.y - canvas.y, r.width, r.height];
    });
    const originalBox = await boxRect(), beforeAlignment = writes.length;
    const oldAlignment = await page.$eval('#ol-positional-alignment', input => input.value);
    const nextAlignment = oldAlignment === '0' ? '10' : '0';
    assert.equal(await page.$$eval('#ol-positional-alignment option', options => options.length), 9);
    await page.select('#ol-positional-alignment', nextAlignment);
    const alignedBox = await boxRect();
    assert.ok(alignedBox.every((v, i) => Math.abs(v - originalBox[i]) < 0.02),
        `changing native alignment preserves the rotated picture: ${JSON.stringify({ originalBox, alignedBox, oldAlignment, nextAlignment })}`);
    assert.equal(writes.length, beforeAlignment, 'staged alignment must not change OBS');
    await page.click('#ol-btn-undo');
    assert.equal(await page.$eval('#ol-positional-alignment', input => input.value), oldAlignment);
    await page.click('#ol-live-sync');
    await page.select('#ol-positional-alignment', nextAlignment);
    await page.waitForNetworkIdle({ idleTime: 100 });
    assert.equal(sources.find(item => item.sceneItemId === 11).sceneItemTransform.alignment, Number(nextAlignment));
    assert.ok((await boxRect()).every((v, i) => Math.abs(v - originalBox[i]) < 1), 'Live Sync preserves the rotated picture too');
    await page.click('[data-insp-tab="motion"]');
    await page.select('#ol-motion-from-select', 'scene-from');
    await page.select('#ol-motion-target-select', 'scene-to');
    await page.select('#ol-direction-order', 'aspect-move');
    await page.$eval('#ol-direction-aspect-duration', input => { input.value = '250'; input.dispatchEvent(new Event('change', { bubbles: true })); });
    const beforeDirection = writes.length;
    await page.click('#ol-direction-save');
    await page.waitForNetworkIdle({ idleTime: 100 });
    assert.equal(service.getState().layouts.find(l => l.id === 'scene-to').transitions[0].order, 'aspect-move');
    assert.equal(writes.length, beforeDirection, 'saving a direction never recalls a layout');
    await page.select('#ol-motion-from-select', 'scene-to');
    await page.select('#ol-motion-target-select', 'scene-from');
    await page.select('#ol-direction-order', 'move-aspect');
    await page.click('#ol-direction-save');
    await page.waitForNetworkIdle({ idleTime: 100 });
    assert.equal(service.getState().layouts.find(l => l.id === 'scene-from').transitions[0].order, 'move-aspect');
    assert.equal(service.getState().layouts.find(l => l.id === 'scene-to').transitions[0].order, 'aspect-move');
    for (const id of ['scene-from', 'scene-to']) {
        const saved = service.getState().layouts.find(l => l.id === id);
        service.saveLayout({ ...saved, items: saved.items.map(item => ({ ...item,
            aspect: { ratio: id === 'scene-from' ? '1:1' : '16:9', anchor: 'c' } })) });
    }
    await page.reload();
    await page.waitForSelector('[data-layer-id="11"]');
    await page.click('[data-insp-tab="motion"]');
    await page.select('#ol-motion-from-select', 'scene-from');
    await page.select('#ol-motion-target-select', 'scene-to');
    const savedTo = service.getState().layouts.find(l => l.id === 'scene-to');
    const total = savedTo.durationMs + 250 + (savedTo.items[0].motion?.delayMs || 0);
    const scrub = pct => page.$eval('#ol-motion-scrub', (input, value) => {
        input.value = String(value); input.dispatchEvent(new Event('input', { bubbles: true }));
    }, pct);
    const localCenter = () => boxRect().then(([x, y, w, h]) => [x + w / 2, y + h / 2]);
    const beforePhasePreview = writes.length;
    await scrub(0);
    const startCenter = await localCenter();
    const startWidth = (await boxRect())[2];
    await scrub(((savedTo.items[0].motion?.delayMs || 0) + 125) / total * 100);
    assert.match(await page.$eval('#ol-motion-scrub-time', el => el.textContent), new RegExp(`/ ${total}ms$`));
    assert.ok((await localCenter()).every((v, i) => Math.abs(v - startCenter[i]) < 0.1), 'aspect-first scrub holds its rotated world anchor before movement');
    assert.ok(Math.abs((await boxRect())[2] - startWidth) > 1, 'aspect phase changes shape rather than being a no-op');
    assert.equal(writes.length, beforePhasePreview, 'directional phase previews never write to OBS');
    assert.deepEqual(errors, []);
});

test('source pools and global slots resolve swap/exclusive/allow conflicts and linked audio plans', () => {
    const {
        normalizeSourcePool,
        normalizeSourceSlot,
        resolveSlotSelectionPlan,
        computeAudioMutePlan
    } = require('../server/services/obs-source-slots');

    const pool = normalizeSourcePool({
        id: 'pool-cams',
        name: 'Cameras',
        conflictMode: 'swap',
        sources: [
            { sourceName: 'Facecam', audioSources: ['Facecam Mic'], audioMode: 'follow' },
            { sourceName: 'Overhead', audioSources: ['Overhead Mic'], audioMode: 'follow' },
            { sourceName: 'Wide', audioSources: ['Desk Mic'], audioMode: 'always-on' }
        ]
    });

    const mainSlot = normalizeSourceSlot({
        id: 'slot-main', name: 'Main Cam', slotScene: 'Slot: Main Cam',
        poolId: pool.id, selectedSource: 'Facecam', sources: pool.sources
    });
    const pipSlot = normalizeSourceSlot({
        id: 'slot-pip', name: 'PiP Cam', slotScene: 'Slot: PiP Cam',
        poolId: pool.id, selectedSource: 'Overhead', sources: pool.sources
    });

    // Swap mode: assigning Overhead to Main moves Main's Facecam to PiP
    const swapPlan = resolveSlotSelectionPlan([mainSlot, pipSlot], 'slot-main', 'Overhead', { pools: [pool] });
    assert.deepEqual(swapPlan, [
        { slotId: 'slot-main', sourceName: 'Overhead' },
        { slotId: 'slot-pip', sourceName: 'Facecam' }
    ]);

    // Exclusive mode: assigning Overhead to Main clears PiP
    const exclusivePool = { ...pool, conflictMode: 'exclusive' };
    const exclusivePlan = resolveSlotSelectionPlan([mainSlot, pipSlot], 'slot-main', 'Overhead', { pools: [exclusivePool] });
    assert.deepEqual(exclusivePlan, [
        { slotId: 'slot-main', sourceName: 'Overhead' },
        { slotId: 'slot-pip', sourceName: '' }
    ]);

    // Allow duplicate mode: only updates target slot
    const allowPool = { ...pool, conflictMode: 'allow' };
    const allowPlan = resolveSlotSelectionPlan([mainSlot, pipSlot], 'slot-main', 'Overhead', { pools: [allowPool] });
    assert.deepEqual(allowPlan, [{ slotId: 'slot-main', sourceName: 'Overhead' }]);

    // Audio plan: active follow audio unmuted, inactive follow audio muted, always-on untouched
    const clearedPip = { ...pipSlot, selectedSource: '' };
    const mainWide = { ...mainSlot, selectedSource: 'Wide' };
    const audioPlan = computeAudioMutePlan([mainWide, clearedPip]);
    assert.deepEqual(
        audioPlan.sort((a, b) => a.inputName.localeCompare(b.inputName)),
        [
            { inputName: 'Facecam Mic', muted: true },
            { inputName: 'Overhead Mic', muted: true }
        ]
    );
    const activeBoth = computeAudioMutePlan([mainSlot, pipSlot]);
    assert.deepEqual(
        activeBoth.sort((a, b) => a.inputName.localeCompare(b.inputName)),
        [
            { inputName: 'Facecam Mic', muted: false },
            { inputName: 'Overhead Mic', muted: false }
        ]
    );
});

test('source slot provisioning reuses slot/profile frames across scenes and runs swap + audio on select', async () => {
    const http = require('http');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-slot-provision-'));
    const obsLayoutService = createObsLayoutService({ dataDir: dir });
    const scenes = new Map([['Gameplay', []], ['Fullscreen', []], ['Talk Show', []]]);
    const mutes = new Map();
    const filters = new Map();
    let nextItemId = 100;
    const borderNudges = [];

    const obsService = {
        getStatus: () => ({ connected: true }),
        async callRequest(type, params = {}) {
            if (type === 'GetSceneList') return { scenes: [...scenes.keys()].map(sceneName => ({ sceneName })) };
            if (type === 'GetInputList') return { inputs: [{ inputName: 'Cam A', inputKind: 'av_capture_input_v2' }, { inputName: 'Cam B', inputKind: 'av_capture_input_v2' }, { inputName: 'Mic A', inputKind: 'coreaudio_input_capture' }, { inputName: 'Mic B', inputKind: 'coreaudio_input_capture' }] };
            if (type === 'CreateScene') {
                if (!scenes.has(params.sceneName)) scenes.set(params.sceneName, []);
                return {};
            }
            if (type === 'RemoveScene') {
                scenes.delete(params.sceneName);
                return {};
            }
            if (type === 'GetSceneItemList') return { sceneItems: scenes.get(params.sceneName) || [] };
            if (type === 'CreateSceneItem') {
                const list = scenes.get(params.sceneName) || [];
                const item = { sceneItemId: nextItemId++, sourceName: params.sourceName, sceneItemEnabled: params.sceneItemEnabled !== false };
                list.push(item);
                scenes.set(params.sceneName, list);
                return { sceneItemId: item.sceneItemId };
            }
            if (type === 'RemoveSceneItem') {
                scenes.set(params.sceneName, scenes.get(params.sceneName).filter(item => item.sceneItemId !== params.sceneItemId));
                return {};
            }
            if (type === 'SetSceneItemTransform') {
                const list = scenes.get(params.sceneName) || [];
                const target = list.find(i => i.sceneItemId === params.sceneItemId);
                if (target) target.sceneItemTransform = { ...(target.sceneItemTransform || {}), ...(params.sceneItemTransform || {}) };
                return {};
            }
            if (type === 'SetSceneItemEnabled') {
                const list = scenes.get(params.sceneName) || [];
                const target = list.find(i => i.sceneItemId === params.sceneItemId);
                if (target) target.sceneItemEnabled = Boolean(params.sceneItemEnabled);
                return {};
            }
            if (type === 'SetInputMute') {
                mutes.set(params.inputName, Boolean(params.inputMuted));
                return {};
            }
            if (type === 'GetSourceFilterList') return { filters: filters.get(params.sourceName) || [] };
            if (type === 'CreateSourceFilter') {
                const list = filters.get(params.sourceName) || [];
                list.push({ filterName: params.filterName, filterKind: params.filterKind, filterEnabled: true });
                filters.set(params.sourceName, list);
                return {};
            }
            if (type === 'SetSourceFilterSettings' && params.filterName === 'StreamPulse Border') {
                borderNudges.push({ sourceName: params.sourceName, sync_revision: params.filterSettings?.sync_revision });
                return {};
            }
            return {};
        }
    };
    const assignments = new Map();
    const obsBordersService = {
        getState: () => ({ assignments: Object.fromEntries([...assignments].map(([name, id]) => [name, { defaultProfileId: id }])) }),
        setSourceAssignment: ({ sourceName, profileId }) => assignments.set(sourceName, profileId),
        clearSourceAssignment: (sourceName) => assignments.delete(sourceName),
        syncSlotPresentations: () => {}
    };
    const handler = createObsLayoutRoutes({ obsLayoutService, obsService, obsBordersService, isObsLayoutEnabled: () => true });
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (!(await handler(req, res, url, url.pathname))) { res.writeHead(404); res.end(); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        // 1. Create a pool with linked audio + swap rule
        const poolRes = await fetch(`${base}/api/obs-layout/source-pools`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                id: 'pool-cams', name: 'Cameras', conflictMode: 'swap',
                sources: [
                    { sourceName: 'Cam A', audioSources: ['Mic A'], audioMode: 'follow' },
                    { sourceName: 'Cam B', audioSources: ['Mic B'], audioMode: 'follow' }
                ]
            })
        }).then(r => r.json());
        assert.equal(poolRes.ok, true);

        // 2. Provision two global slots from the pool, placing Slot 1 bare in Fullscreen
        const s1 = await fetch(`${base}/api/obs-layout/source-slots/provision`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: 'slot-1', name: 'Main Cam', poolId: 'pool-cams', selectedSource: 'Cam A', placeInScene: 'Fullscreen', placementMode: 'bare' })
        }).then(r => r.json());
        assert.equal(s1.ok, true);
        assert.equal(s1.obsProvision.created, true);
        assert.equal(scenes.has('--- StreamPulse ---'), false, 'provisioning must not create a separator scene');
        assert.equal(scenes.has('Slot: Main Cam'), true);
        assert.equal(scenes.get('Fullscreen').some(i => i.sourceName === 'Slot: Main Cam'), true);

        const s2 = await fetch(`${base}/api/obs-layout/source-slots/provision`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: 'slot-2', name: 'PiP Cam', poolId: 'pool-cams', selectedSource: 'Cam B' })
        }).then(r => r.json());
        assert.equal(s2.ok, true);

        const legacyFrame = 'Frame: Main Cam (Gameplay)';
        const legacyItems = [{ sceneItemId: 99, sourceName: 'Slot: Main Cam', sceneItemEnabled: true }];
        scenes.set(legacyFrame, legacyItems.map(item => ({ ...item })));
        assignments.set(legacyFrame, 'neon');

        // 3. Reuse one slot/profile frame across scenes without changing existing placements.
        const placed = await fetch(`${base}/api/obs-layout/source-slots/place`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ slotId: 'slot-1', sceneName: 'Gameplay', mode: 'bordered', borderProfileId: 'neon' })
        }).then(r => r.json());
        assert.equal(placed.ok, true);
        const sharedFrame = placed.placement.placedSourceName;
        assert.equal(scenes.has('--- StreamPulse ---'), false, 'placing a frame must not create a separator scene');
        assert.match(sharedFrame, /^Frame: Main Cam \[neon\] \(sp-[a-f0-9]{12}\)$/);
        assert.equal(placed.placement.borderApplied, true);
        assert.equal(assignments.get(sharedFrame), 'neon');
        assert.equal(assignments.has('Slot: Main Cam'), false, 'global slot itself remains borderless for Fullscreen');
        const hostPlacement = scenes.get('Gameplay')?.find(item => item.sourceName === sharedFrame);
        assert.ok(hostPlacement, 'placed frame should exist in Gameplay');
        assert.equal(hostPlacement.sceneItemTransform.boundsType, 'OBS_BOUNDS_SCALE_INNER');
        assert.equal(hostPlacement.sceneItemTransform.boundsWidth, 1920);
        assert.equal(hostPlacement.sceneItemTransform.boundsHeight, 1080);
        assert.deepEqual(scenes.get(legacyFrame), legacyItems, 'legacy scene-local wrappers are not modified');

        hostPlacement.sceneItemTransform.positionX = 400;
        hostPlacement.sceneItemTransform.boundsWidth = 640;
        hostPlacement.sceneItemEnabled = false;
        const place = async (sceneName, borderProfileId, slotId = 'slot-1') => fetch(`${base}/api/obs-layout/source-slots/place`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ slotId, sceneName, mode: 'bordered', borderProfileId })
        }).then(r => r.json());
        const reused = await place('Talk Show', 'neon');
        assert.equal(reused.ok, true);
        assert.equal(reused.placement.placedSourceName, sharedFrame);
        assert.equal(reused.placement.wrapperCreated, false);
        assert.equal(scenes.get(sharedFrame).length, 1, 'shared frame contains the slot only once');
        assert.equal(scenes.get('Talk Show').find(i => i.sourceName === sharedFrame).sceneItemTransform.boundsWidth, 1920);
        const repeated = await place('Gameplay', 'neon');
        assert.equal(repeated.placement.alreadyPlaced, true);
        assert.equal(scenes.get('Gameplay').filter(i => i.sourceName === sharedFrame).length, 1);
        assert.equal(hostPlacement.sceneItemTransform.positionX, 400, 'reusing a frame preserves host position');
        assert.equal(hostPlacement.sceneItemTransform.boundsWidth, 640, 'reusing a frame preserves host size');
        assert.equal(hostPlacement.sceneItemEnabled, false, 'reusing a frame preserves host visibility');
        const differentBorder = await place('Talk Show', 'minimal');
        assert.equal(differentBorder.ok, true);
        assert.notEqual(differentBorder.placement.placedSourceName, sharedFrame);
        const differentSlot = await place('Gameplay', 'neon', 'slot-2');
        assert.equal(differentSlot.ok, true);
        assert.notEqual(differentSlot.placement.placedSourceName, sharedFrame, 'different slots never share a frame');
        assert.equal(assignments.get(sharedFrame), 'neon');
        const sceneCount = scenes.size;
        // An inspector border change must not let a later placement overwrite that shared frame.
        assignments.set(sharedFrame, 'minimal');
        const afterBorderEdit = await place('Gameplay', 'neon');
        assert.equal(afterBorderEdit.ok, true);
        assert.notEqual(afterBorderEdit.placement.placedSourceName, sharedFrame);
        assert.equal(assignments.get(sharedFrame), 'minimal');
        assert.equal(scenes.size, sceneCount + 1);
        assert.equal((await place('Talk Show', 'neon')).placement.placedSourceName, afterBorderEdit.placement.placedSourceName);

        // 4. Selecting Cam B on Slot 1 swaps Cam A onto Slot 2 and keeps both linked mics unmuted
        const swapped = await fetch(`${base}/api/obs-layout/source-slots/select`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: 'slot-1', sourceName: 'Cam B' })
        }).then(r => r.json());
        assert.equal(swapped.ok, true);
        assert.equal(swapped.sourceSlot.selectedSource, 'Cam B');
        assert.equal(swapped.state.sourceSlots.find(s => s.id === 'slot-2').selectedSource, 'Cam A');
        assert.equal(mutes.get('Mic A'), false);
        assert.equal(mutes.get('Mic B'), false);

        // 5. Setting Show/Hide switch transition on Slot 1 syncs OBS itemTransitions for every source in the slot
        const trRes = await fetch(`${base}/api/obs-layout/source-slots/transition`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                id: 'slot-1',
                showKind: 'fade_transition',
                showDurationMs: 350,
                hideKind: 'slide_transition',
                hideDurationMs: 250,
                hideDir: 'left'
            })
        }).then(r => r.json());
        assert.equal(trRes.ok, true);
        assert.equal(trRes.transition.showKind, 'fade_transition');
        assert.equal(trRes.transition.hideKind, 'slide_transition');
        assert.equal(trRes.state.itemTransitions['Slot: Main Cam::Cam A'].showKind, 'fade_transition');
        assert.equal(trRes.state.itemTransitions['Slot: Main Cam::Cam A'].showDurationMs, 350);
        assert.equal(trRes.state.itemTransitions['Slot: Main Cam::Cam B'].hideKind, 'slide_transition');
        assert.equal(trRes.state.itemTransitions['Slot: Main Cam::Cam B'].hideDir, 'left');

        // 6. GET /source-slots/cycle advances active input and GET /select supports `source` alias
        const cyc1 = await fetch(`${base}/api/obs-layout/source-slots/cycle?id=slot-1&dir=next`).then(r => r.json());
        assert.equal(cyc1.ok, true);
        assert.equal(cyc1.sourceSlot.selectedSource, 'Cam A');
        assert.equal(cyc1.state.sourceSlots.find(s => s.id === 'slot-2').selectedSource, 'Cam B');

        const cycHidden = await fetch(`${base}/api/obs-layout/source-slots/cycle?id=slot-1&dir=prev&includeHidden=1`).then(r => r.json());
        assert.equal(cycHidden.ok, true);
        assert.equal(cycHidden.sourceSlot.selectedSource, '');

        const selAlias = await fetch(`${base}/api/obs-layout/source-slots/select?id=slot-1&source=${encodeURIComponent('Cam A')}`).then(r => r.json());
        assert.equal(selAlias.ok, true);
        assert.equal(selAlias.sourceSlot.selectedSource, 'Cam A');

        // 7. GET /source-slots/obs-catalog reports live sync status, placements (bare + bordered), and audio mutes
        const cat = await fetch(`${base}/api/obs-layout/source-slots/obs-catalog`).then(r => r.json());
        assert.equal(cat.connected, true);
        assert.equal(cat.slotSync['slot-1'].status, 'in_sync');
        assert.equal(cat.slotSync['slot-1'].placements.some(p => p.sceneName === 'Fullscreen' && p.mode === 'bare'), true);
        assert.equal(cat.slotSync['slot-1'].placements.some(p => p.sceneName === 'Gameplay' && p.mode === 'bordered'), true);

        const hostsBefore = JSON.stringify(['Gameplay', 'Talk Show', 'Fullscreen'].map(name => scenes.get(name)));
        const savedStandby = await fetch(`${base}/api/obs-layout/source-slots`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: 'slot-1', standbySource: 'Cam B', standbyFit: 'stretch', syncObs: true })
        }).then(r => r.json());
        assert.equal(savedStandby.ok, true, JSON.stringify(savedStandby));
        assert.equal(savedStandby.sourceSlot.sources.length, 2, 'pool sources survive partial slot edits');
        const standby = await fetch(`${base}/api/obs-layout/source-slots/select?id=slot-1&sourceName=&emptyMode=standby`).then(r => r.json());
        assert.equal(standby.ok, true);
        assert.equal(standby.sourceSlot.selectedSource, '');
        assert.equal(standby.sourceSlot.emptyMode, 'standby');
        assert.equal(mutes.get('Mic A'), true);
        assert.equal(mutes.get('Mic B'), false, 'other active slots retain Follow audio');
        const standbyItems = scenes.get('Slot: Main Cam');
        assert.equal(standbyItems.find(item => item.sourceName === 'Cam B').sceneItemEnabled, true);
        assert.equal(standbyItems.find(item => item.sourceName === 'Cam B').sceneItemTransform.boundsType, 'OBS_BOUNDS_STRETCH');
        assert.equal(standbyItems.find(item => item.sourceName === 'Cam A').sceneItemEnabled, false);
        const standbyCatalog = await fetch(`${base}/api/obs-layout/source-slots/obs-catalog`).then(r => r.json());
        assert.equal(standbyCatalog.slotSync['slot-1'].status, 'in_sync');
        const standbyPreset = obsLayoutService.saveSourceSlotPreset({ name: 'Holding', captureCurrent: true });
        assert.deepEqual(standbyPreset.preset.assignments.find(entry => entry.slotId === 'slot-1'), {
            slotId: 'slot-1', sourceName: '', emptyMode: 'standby'
        });
        obsLayoutService.reload();
        assert.equal(obsLayoutService.getState().sourceSlots.find(slot => slot.id === 'slot-1').emptyMode, 'standby');

        const hidden = await fetch(`${base}/api/obs-layout/source-slots/select?id=slot-1&sourceName=`).then(r => r.json());
        assert.equal(hidden.ok, true);
        assert.equal(hidden.sourceSlot.emptyMode, 'hidden');
        assert.ok(scenes.get('Slot: Main Cam').every(item => item.sceneItemEnabled === false));
        const restoredPreset = await fetch(`${base}/api/obs-layout/source-slot-presets/apply?id=${standbyPreset.preset.id}`).then(r => r.json());
        assert.equal(restoredPreset.ok, true);
        assert.equal(restoredPreset.state.sourceSlots.find(slot => slot.id === 'slot-1').emptyMode, 'standby');
        const swappedStandby = await fetch(`${base}/api/obs-layout/source-slots/swap?slotA=slot-1&slotB=slot-2`).then(r => r.json());
        assert.equal(swappedStandby.ok, true);
        assert.equal(swappedStandby.state.sourceSlots.find(slot => slot.id === 'slot-1').selectedSource, 'Cam B');
        assert.equal(swappedStandby.state.sourceSlots.find(slot => slot.id === 'slot-2').emptyMode, 'standby');
        assert.equal(swappedStandby.state.sourceSlots.find(slot => slot.id === 'slot-2').standbySource, '', 'placeholder configuration stays per slot when modes swap');
        const swapBack = await fetch(`${base}/api/obs-layout/source-slots/swap?slotA=slot-1&slotB=slot-2`).then(r => r.json());
        assert.equal(swapBack.ok, true);
        assert.equal(swapBack.state.sourceSlots.find(slot => slot.id === 'slot-1').emptyMode, 'standby');
        const restored = await fetch(`${base}/api/obs-layout/source-slots/select?id=slot-1&source=Cam%20A`).then(r => r.json());
        assert.equal(restored.ok, true);
        assert.equal(restored.sourceSlot.emptyMode, 'hidden');
        assert.equal(mutes.get('Mic A'), false);
        assert.equal(JSON.stringify(['Gameplay', 'Talk Show', 'Fullscreen'].map(name => scenes.get(name))), hostsBefore,
            'empty modes must not change host placement visibility, transforms or filters');
        scenes.set('Fictional Holding Scene', []);
        const custom = await fetch(`${base}/api/obs-layout/source-slots`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: 'slot-1', selectedSource: '', emptyMode: 'standby', standbySource: 'Fictional Holding Scene', syncObs: true })
        }).then(r => r.json());
        assert.equal(custom.ok, true);
        assert.equal(custom.sourceSlot.sources.length, 2, 'standby scenes must not become normal pool inputs');
        assert.equal(custom.state.itemTransitions['Slot: Main Cam::Fictional Holding Scene'].showKind, 'fade_transition');
        assert.equal(scenes.get('Slot: Main Cam').find(item => item.sourceName === 'Fictional Holding Scene').sceneItemEnabled, true);
        const defaultFill = await fetch(`${base}/api/obs-layout/source-slots`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: 'slot-1', standbySource: '', syncObs: true })
        }).then(r => r.json());
        assert.equal(defaultFill.ok, true);
        assert.equal(defaultFill.sourceSlot.emptyMode, 'standby');
        assert.equal(defaultFill.state.itemTransitions['Slot: Main Cam::Fictional Holding Scene'], undefined);
        assert.ok(scenes.get('Slot: Main Cam').every(item => item.sceneItemEnabled === false));
        assert.equal(scenes.get('Slot: Main Cam').some(item => item.sourceName === 'Fictional Holding Scene'), false);

        // 8. Cycle supports includeStandby separately from includeHidden, and Standby does not collide with Hidden
        const cycStandby = await fetch(`${base}/api/obs-layout/source-slots/cycle?id=slot-1&dir=next&includeHidden=1&includeStandby=1`).then(r => r.json());
        assert.equal(cycStandby.ok, true);
        assert.equal(cycStandby.sourceSlot.selectedSource, 'Cam A', 'cycling next from Standby wraps cleanly to first input');
        const cycToStandby = await fetch(`${base}/api/obs-layout/source-slots/cycle?id=slot-1&dir=prev&includeHidden=1&includeStandby=1`).then(r => r.json());
        assert.equal(cycToStandby.ok, true);
        assert.equal(cycToStandby.sourceSlot.selectedSource, '');
        assert.equal(cycToStandby.sourceSlot.emptyMode, 'standby');
        const cycToHidden = await fetch(`${base}/api/obs-layout/source-slots/cycle?id=slot-1&dir=prev&includeHidden=1&includeStandby=1`).then(r => r.json());
        assert.equal(cycToHidden.ok, true);
        assert.equal(cycToHidden.sourceSlot.selectedSource, '');
        assert.equal(cycToHidden.sourceSlot.emptyMode, 'hidden');
        assert.ok(borderNudges.some(n => n.sourceName === sharedFrame && Number.isFinite(n.sync_revision)), 'entering Hidden nudges StreamPulse Border immediately');

        // 9. DELETE with deleteObsScenes=1 clears orphaned Border Studio assignments on removed Frame scenes
        const deletedFrameNames = [...scenes.keys()].filter(name => name.startsWith('Frame: '));
        assert.ok(deletedFrameNames.length >= 1, 'expected at least one Frame wrapper before delete');
        const delRes = await fetch(`${base}/api/obs-layout/source-slots/slot-1?deleteObsScenes=1`, { method: 'DELETE' }).then(r => r.json());
        assert.equal(delRes.ok, true);
        assert.ok(delRes.obsDeletedScenes.includes(deletedFrameNames[0]));
        assert.equal(assignments.has(deletedFrameNames[0]), false, 'deleted Frame wrapper border assignment is cleared');
    } finally {
        server.close();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('framing recalls preserve each fit box and protect native crops', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-framing-'));
    const svc = createObsLayoutService({ dataDir: dir });
    const sourceName = 'Fixture Camera';
    svc.setSourceAspect(sourceName, { ratio: 'native', resizeMode: 'fit-slot', anchor: 'tl', durationMs: 0 });
    const wide = svc.saveFramingPreset({ sourceName, name: 'Wide', ratio: '16:9' }).preset;
    const narrow = svc.saveFramingPreset({ sourceName, name: 'Narrow', ratio: '4:3' }).preset;
    const makeTx = (width, height) => ({
        sourceWidth: 1920, sourceHeight: 1080, positionX: 10, positionY: 20,
        scaleX: 1, scaleY: 1, alignment: 5, boundsType: 'OBS_BOUNDS_SCALE_INNER',
        boundsAlignment: 0, boundsWidth: width, boundsHeight: height,
        cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0
    });
    const scenes = { A: makeTx(960, 540), B: makeTx(640, 360) };
    const writes = [];
    const calls = [];
    const obsService = {
        getStatus: () => ({ connected: true }),
        async callRequest(type, params = {}) {
            calls.push({ type, params });
            if (type === 'GetSourceFilterList') return { filters: [{ filterName: 'StreamPulse Aspect', filterKind: 'streampulse_aspect_filter' }] };
            if (type === 'GetSceneList') return { scenes: Object.keys(scenes).map(sceneName => ({ sceneName })) };
            if (type === 'GetSceneItemList') return { sceneItems: [{ sceneItemId: 1, sourceName }] };
            if (type === 'GetSceneItemTransform') return { sceneItemTransform: { ...scenes[params.sceneName] } };
            if (type === 'GetSceneItemEnabled') return { sceneItemEnabled: true };
            if (type === 'SetSceneItemTransform') {
                writes.push(params);
                Object.assign(scenes[params.sceneName], params.sceneItemTransform);
            }
            return {};
        }
    };
    let handler = createObsLayoutRoutes({ obsLayoutService: svc, obsService, isObsLayoutEnabled: () => true });
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (!(await handler(req, res, url, url.pathname))) { res.writeHead(404); res.end(); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const probeTimer = setInterval(() => {
        const manifest = JSON.parse(fs.readFileSync(svc.getState().manifestPath, 'utf8'));
        if (manifest.dimensionProbe) {
            assert.equal(manifest.dimensionProbe.sourceName, sourceName);
            assert.equal(manifest.dimensionProbe.filterName, 'StreamPulse Aspect');
            fs.writeFileSync(path.join(dir, 'obs-layout', 'native-dimensions-response.json'),
                JSON.stringify({ id: manifest.dimensionProbe.id, width: 1920, height: 1080 }));
        }
    }, 10);
    const apply = (id, extra = {}) => fetch(`${base}/api/obs-layout/framing-presets/apply`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, ...extra })
    });
    try {
        scenes.B.cropLeft = 30;
        const before = svc.getState().sources[sourceName];
        const blocked = await apply(narrow.id);
        assert.equal(blocked.status, 409);
        assert.deepEqual(svc.getState().sources[sourceName], before, 'crop conflict must not alter saved filter settings');
        assert.equal(writes.length, 0, 'crop conflict must not modify any placement');
        const confirmed = await fetch(`${base}/api/obs-layout/framing-presets/apply`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: narrow.id, replaceCrop: true })
        });
        assert.equal(confirmed.status, 200);
        assert.equal(scenes.B.cropLeft, 0, 'confirmation permits crop replacement');
        for (const preset of [narrow, wide, narrow, wide]) {
            const result = await apply(preset.id);
            assert.equal(result.status, 200);
            const size = computeAspectCrop(1920, 1080, svc.getState().sources[sourceName]);
            for (const tx of Object.values(scenes)) Object.assign(tx, { sourceWidth: size.outW, sourceHeight: size.outH });
            assert.deepEqual([scenes.A.boundsWidth, scenes.A.boundsHeight], [960, 540], 'fit keeps the box fixed at every ratio');
            assert.deepEqual([scenes.B.boundsWidth, scenes.B.boundsHeight], [640, 360]);
            assert.equal(scenes.A.boundsType, 'OBS_BOUNDS_SCALE_INNER');
            assert.equal(scenes.A.boundsAlignment, 5, 'top-left pins the fitted content, not the box');
        }
        assert.deepEqual([scenes.A.boundsWidth, scenes.A.boundsHeight], [960, 540]);
        assert.deepEqual([scenes.B.boundsWidth, scenes.B.boundsHeight], [640, 360], 'shared sources need independent fit boxes');
        svc.reload();
        handler = createObsLayoutRoutes({ obsLayoutService: svc, obsService, isObsLayoutEnabled: () => true });
        assert.equal((await apply(narrow.id)).status, 200);
        for (const tx of Object.values(scenes)) tx.sourceWidth = 1440;
        assert.equal((await apply(wide.id)).status, 200);
        assert.deepEqual([scenes.A.boundsWidth, scenes.A.boundsHeight], [960, 540], 'fit box survives server restart');
        assert.deepEqual([scenes.B.boundsWidth, scenes.B.boundsHeight], [640, 360]);
        assert.equal(scenes.A.positionX, 10, 'top-left anchor remains pinned');
        assert.equal(scenes.A.positionY, 20, 'top-left anchor remains pinned');
        Object.assign(scenes.A, { boundsWidth: 800, boundsHeight: 600 });
        assert.equal((await apply(narrow.id)).status, 200);
        assert.deepEqual([scenes.A.boundsWidth, scenes.A.boundsHeight], [800, 600], 'manual box resize becomes the new fit box');

        // The preset's own Fit Inside wins over the source's last-used mode, and an unbounded
        // (scale-only) item gets its current on-screen rect locked as a box before the filter changes.
        svc.setSourceAspect(sourceName, { ratio: '16:9', resizeMode: 'trim-edges', anchor: 'c', durationMs: 0 });
        Object.assign(scenes.A, {
            sourceWidth: 1920, sourceHeight: 1080, boundsType: 'OBS_BOUNDS_NONE', boundsWidth: 0, boundsHeight: 0,
            positionX: 10, positionY: 20, scaleX: 0.5, scaleY: 0.5
        });
        calls.length = 0;
        assert.equal((await apply(narrow.id)).status, 200);
        assert.equal(svc.getState().sources[sourceName].resizeMode, 'fit-slot');
        assert.deepEqual([scenes.A.boundsType, scenes.A.boundsWidth, scenes.A.boundsHeight], ['OBS_BOUNDS_SCALE_INNER', 960, 540],
            'an unbounded item keeps its on-screen size as the fit box');
        assert.equal(scenes.A.boundsAlignment, 5, 'the preset pin is used, not the source’s last pin');
        const firstBox = calls.findIndex(c => c.type === 'SetSceneItemTransform' && c.params.sceneName === 'A');
        const firstPoke = calls.findIndex(c => c.type === 'SetSourceFilterSettings');
        assert.ok(firstBox >= 0 && firstPoke > firstBox, 'box is fixed before the aspect filter changes the content');

        svc.setSourceAspect(sourceName, { ratio: '4:3', resizeMode: 'trim-edges', anchor: 'tl', durationMs: 0 });
        for (const tx of Object.values(scenes)) Object.assign(tx, {
            sourceWidth: 1440, sourceHeight: 1080, boundsType: 'OBS_BOUNDS_NONE',
            positionX: 10, positionY: 20, scaleX: 0.5, scaleY: 0.5
        });
        svc.reload();
        handler = createObsLayoutRoutes({ obsLayoutService: svc, obsService, isObsLayoutEnabled: () => true });
        assert.equal((await apply(wide.id, { resizeMode: 'trim-edges' })).status, 200);
        for (const tx of Object.values(scenes)) {
            tx.sourceWidth = 1920;
            assert.deepEqual([sceneItemScreenRect(tx).width, sceneItemScreenRect(tx).height], [960, 540],
                'cold recall uses the helper’s unfiltered dimensions rather than the previous crop');
            assert.deepEqual([tx.positionX, tx.positionY], [10, 20]);
        }
        clearInterval(probeTimer);
        svc.setSourceAspect(sourceName, { ratio: '4:3' });
        const beforeMissingHelper = svc.getState().sources[sourceName];
        const writesBeforeMissingHelper = writes.length;
        const missingHelper = await apply(wide.id, { resizeMode: 'trim-edges' });
        assert.equal(missingHelper.status, 503);
        assert.deepEqual(svc.getState().sources[sourceName], beforeMissingHelper);
        assert.equal(writes.length, writesBeforeMissingHelper);
        assert.equal(JSON.parse(fs.readFileSync(svc.getState().manifestPath, 'utf8')).dimensionProbe, undefined);
    } finally {
        clearInterval(probeTimer);
        server.close();
        svc.dispose();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('framing on a Slot inside Frame wrappers redirects to the wrappers and never crops twice', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-framing-wrap-'));
    const svc = createObsLayoutService({ dataDir: dir });
    const slotScene = 'Slot: Cam';
    const frame = 'Frame: Cam (Main)';
    svc.saveSourceSlot({
        id: 'slot-cam', name: 'Cam', slotScene, width: 1920, height: 1080, selectedSource: 'Webcam',
        sources: [{ sourceName: 'Webcam', fit: 'cover', zoom: 1, panX: 0, panY: 0, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 }]
    }, 'slot-cam');
    svc.setSourceAspect(slotScene, { ratio: '1:1', resizeMode: 'trim-edges', durationMs: 0 });
    const preset = svc.saveFramingPreset({ sourceName: slotScene, name: '4:3', ratio: '4:3', resizeMode: 'fit-slot', anchor: 'c', durationMs: 0 }).preset;
    const items = {
        Main: [{ sceneItemId: 7, sourceName: frame, tx: { sourceWidth: 1920, sourceHeight: 1080, positionX: 100, positionY: 50, scaleX: 0.5, scaleY: 0.5, alignment: 5,
            boundsType: 'OBS_BOUNDS_NONE', boundsWidth: 467.5, boundsHeight: 274, boundsAlignment: 0, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 } }],
        [frame]: [{ sceneItemId: 1, sourceName: slotScene, tx: { sourceWidth: 1920, sourceHeight: 1080, positionX: 0, positionY: 0, scaleX: 1, scaleY: 1, alignment: 5,
            boundsType: 'OBS_BOUNDS_NONE', boundsWidth: 0, boundsHeight: 0, boundsAlignment: 0, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 } }],
        [slotScene]: [{ sceneItemId: 3, sourceName: 'Webcam', tx: { sourceWidth: 1920, sourceHeight: 1080, positionX: 960, positionY: 540, scaleX: 1, scaleY: 1, alignment: 0,
            boundsType: 'OBS_BOUNDS_SCALE_OUTER', boundsWidth: 1920, boundsHeight: 1080, boundsAlignment: 0, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 } }]
    };
    const filtered = new Set([slotScene]);
    const writes = [];
    const obsService = {
        getStatus: () => ({ connected: true }),
        async callRequest(type, params = {}) {
            if (type === 'GetSourceFilterList') return { filters: filtered.has(params.sourceName) ? [{ filterName: 'StreamPulse Aspect', filterKind: 'streampulse_aspect_filter' }] : [] };
            if (type === 'CreateSourceFilter') { filtered.add(params.sourceName); return {}; }
            if (type === 'GetSceneList') return { scenes: Object.keys(items).map(sceneName => ({ sceneName })) };
            if (type === 'GetSceneItemList') return { sceneItems: (items[params.sceneName] || []).map(({ sceneItemId, sourceName }) => ({ sceneItemId, sourceName })) };
            const item = (items[params.sceneName] || []).find(entry => entry.sceneItemId === params.sceneItemId);
            if (type === 'GetSceneItemTransform') return { sceneItemTransform: { ...item.tx } };
            if (type === 'GetSceneItemEnabled') return { sceneItemEnabled: true };
            if (type === 'SetSceneItemTransform') { writes.push(params); Object.assign(item.tx, params.sceneItemTransform); }
            return {};
        }
    };
    const handler = createObsLayoutRoutes({ obsLayoutService: svc, obsService, isObsLayoutEnabled: () => true });
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (!(await handler(req, res, url, url.pathname))) { res.writeHead(404); res.end(); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
        const res = await fetch(`http://127.0.0.1:${server.address().port}/api/obs-layout/framing-presets/apply`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: preset.id })
        });
        const body = await res.json();
        assert.equal(res.status, 200, JSON.stringify(body));
        assert.equal(body.redirectedFrom, slotScene);
        assert.equal(body.targetSource, frame);
        assert.equal(svc.getState().sources[frame].ratio, '4:3', 'the wrapper carries the framing');
        assert.equal(svc.getState().sources[slotScene].ratio, 'native', 'the Slot is reset so content is not cropped twice');
        assert.ok(filtered.has(frame), 'Aspect is attached to the wrapper');
        assert.deepEqual([items.Main[0].tx.boundsType, items.Main[0].tx.boundsWidth, items.Main[0].tx.boundsHeight], ['OBS_BOUNDS_SCALE_INNER', 960, 540],
            'the box is the wrapper placement as seen, not its leftover bounds size');
        assert.ok(!writes.some(w => w.sceneName === frame || w.sceneName === slotScene), 'wrapper and slot internals are untouched');
    } finally {
        server.close();
        svc.dispose();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('Auto-crop black bars, upstream GPU per-edge crop, and per-source Framing Presets work end-to-end', async () => {
    const zlib = require('zlib');
    const { detectBlackBars } = require('../server/services/obs-auto-crop');
    const { computeAspectCrop } = require('../shared/obs-layout.cjs');

    // Helper: build a valid 24-bit BMP with asymmetric black bars and off-center content
    function makeBmp(w, h, activeRect) {
        const stride = Math.ceil((w * 3) / 4) * 4;
        const size = 54 + stride * h;
        const buf = Buffer.alloc(size);
        buf[0] = 0x42; buf[1] = 0x4d;
        buf.writeUInt32LE(size, 2);
        buf.writeUInt32LE(54, 10);
        buf.writeUInt32LE(40, 14);
        buf.writeInt32LE(w, 18);
        buf.writeInt32LE(-h, 22); // top-down
        buf.writeUInt16LE(1, 26);
        buf.writeUInt16LE(24, 28);
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const inside = activeRect && x >= activeRect.left && x <= activeRect.right && y >= activeRect.top && y <= activeRect.bottom;
                const val = inside ? 180 : 4; // low-level analog noise (4 < threshold 16)
                const off = 54 + y * stride + x * 3;
                buf[off] = val; buf[off + 1] = val; buf[off + 2] = val;
            }
        }
        // Inject a stray bright hot pixel in the black bar to confirm noise resilience
        if (activeRect) {
            const hot = 54 + 2 * stride + 2 * 3;
            buf[hot] = 255; buf[hot + 1] = 255; buf[hot + 2] = 255;
        }
        return buf;
    }

    // Helper: build a valid 8-bit RGB PNG with Paeth/None filter
    function crc32(buf) {
        let c = 0xffffffff;
        for (let i = 0; i < buf.length; i++) {
            c ^= buf[i];
            for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
        }
        return (c ^ 0xffffffff) >>> 0;
    }
    function pngChunk(type, data) {
        const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
        const tb = Buffer.from(type, 'ascii');
        const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([tb, data])), 0);
        return Buffer.concat([len, tb, data, crc]);
    }
    function makePng(w, h, activeRect) {
        const ihdr = Buffer.alloc(13);
        ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
        ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
        const raw = Buffer.alloc((w * 3 + 1) * h);
        for (let y = 0; y < h; y++) {
            const rowOff = y * (w * 3 + 1);
            raw[rowOff] = 0;
            for (let x = 0; x < w; x++) {
                const inside = activeRect && x >= activeRect.left && x <= activeRect.right && y >= activeRect.top && y <= activeRect.bottom;
                const val = inside ? 200 : 2;
                const p = rowOff + 1 + x * 3;
                raw[p] = val; raw[p + 1] = val; raw[p + 2] = val;
            }
        }
        return Buffer.concat([
            Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
            pngChunk('IHDR', ihdr),
            pngChunk('IDAT', zlib.deflateSync(raw)),
            pngChunk('IEND', Buffer.alloc(0))
        ]);
    }

    // 1. Asymmetric RetroTINK frame detection (BMP & PNG)
    const bmp = makeBmp(192, 108, { left: 24, right: 165, top: 6, bottom: 103 });
    const detBmp = detectBlackBars(bmp, { sourceWidth: 1920, sourceHeight: 1080, threshold: 16, evenPixels: true });
    assert.equal(detBmp.cropLeft, 240);
    assert.equal(detBmp.cropRight, 260);
    assert.equal(detBmp.cropTop, 60);
    assert.equal(detBmp.cropBottom, 40);
    assert.equal(detBmp.detectedBars, true);

    const png = makePng(192, 108, { left: 20, right: 171, top: 4, bottom: 105 });
    const detPng = detectBlackBars(`data:image/png;base64,${png.toString('base64')}`, { sourceWidth: 1920, sourceHeight: 1080 });
    assert.equal(detPng.cropLeft, 200);
    assert.equal(detPng.cropRight, 200);
    assert.equal(detPng.cropTop, 40);
    assert.equal(detPng.cropBottom, 20);

    // Pure black frame throws cleanly instead of collapsing the source
    assert.throws(() => detectBlackBars(makeBmp(64, 36, null)), /completely black/i);

    // 2. computeAspectCrop trims asymmetric edges before ratio/zoom/pan
    const cropped = computeAspectCrop(1920, 1080, { ratio: 'native', cropLeft: 240, cropRight: 260, cropTop: 60, cropBottom: 40 });
    assert.equal(cropped.outW, 1420);
    assert.equal(cropped.outH, 980);
    assert.ok(Math.abs(cropped.uvLeft - 240 / 1920) < 1e-6);
    assert.ok(Math.abs(cropped.uvRight - (1920 - 260) / 1920) < 1e-6);
    assert.ok(Math.abs(cropped.uvTop - 60 / 1080) < 1e-6);
    assert.ok(Math.abs(cropped.uvBottom - (1080 - 40) / 1080) < 1e-6);

    // 3. End-to-end HTTP routes: auto-crop + savePreset + framing-presets recall + Lua manifest
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-autocrop-'));
    const svc = createObsLayoutService({ dataDir: dir });
    const lua = fs.readFileSync(svc.getState().luaScriptPath, 'utf8');
    assert.match(lua, /cropLeft/);
    assert.match(lua, /cur_cl/);
    assert.match(lua, /eff_w/);

    const tx = {
        sourceWidth: 1920, sourceHeight: 1080, positionX: 100, positionY: 50,
        scaleX: 0.5, scaleY: 0.5, boundsType: 'OBS_BOUNDS_NONE', alignment: 5,
        cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0
    };
    const obsService = {
        getStatus: () => ({ connected: true }),
        async callRequest(type, params = {}) {
            if (type === 'GetSceneList') return { scenes: [{ sceneName: 'Retro' }] };
            if (type === 'GetSceneItemList') return { sceneItems: [{ sceneItemId: 1, sourceName: 'RetroTINK 4K', sceneItemTransform: tx }] };
            if (type === 'GetSceneItemTransform') return { sceneItemTransform: tx };
            if (type === 'GetSourceFilterList') return { filters: [{ filterName: 'StreamPulse Aspect', filterKind: 'streampulse_aspect_filter', filterEnabled: true }] };
            if (type === 'GetSourceScreenshot') return { imageData: `data:image/png;base64,${png.toString('base64')}` };
            if (type === 'SetSceneItemTransform') { Object.assign(tx, params.sceneItemTransform || {}); return {}; }
            return {};
        }
    };
    const handler = createObsLayoutRoutes({ obsLayoutService: svc, obsService, isObsLayoutEnabled: () => true });
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (!(await handler(req, res, url, url.pathname))) { res.writeHead(404); res.end(); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        const acRes = await fetch(`${base}/api/obs-layout/auto-crop`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sourceName: 'RetroTINK 4K', savePreset: 'Sega Saturn' })
        }).then(r => r.json());
        assert.equal(acRes.ok, true);
        assert.equal(acRes.mode, 'gpu');
        assert.equal(acRes.cropLeft, 200);
        assert.equal(acRes.cropRight, 200);
        assert.equal(acRes.cropTop, 40);
        assert.equal(acRes.cropBottom, 20);
        assert.equal(acRes.preset.name, 'Sega Saturn');
        assert.equal(acRes.preset.sourceName, 'RetroTINK 4K');

        const manifest = JSON.parse(fs.readFileSync(svc.getState().manifestPath, 'utf8'));
        assert.equal(manifest.sources['RetroTINK 4K'].cropLeft, 200);
        assert.equal(manifest.sources['RetroTINK 4K'].cropTop, 40);

        const listRes = await fetch(`${base}/api/obs-layout/framing-presets?source=${encodeURIComponent('RetroTINK 4K')}`).then(r => r.json());
        assert.equal(listRes.framingPresets.length, 1);

        const applyRes = await fetch(`${base}/api/obs-layout/framing-presets/apply?source=${encodeURIComponent('RetroTINK 4K')}&name=${encodeURIComponent('Sega Saturn')}`).then(r => r.json());
        assert.equal(applyRes.ok, true);
        assert.equal(applyRes.preset.name, 'Sega Saturn');

        const delFp = await fetch(`${base}/api/obs-layout/framing-presets/${encodeURIComponent(acRes.preset.id)}`, { method: 'DELETE' }).then(r => r.json());
        assert.equal(delFp.ok, true);
        assert.equal(delFp.state.framingPresets.length, 0);
    } finally {
        server.close();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('Auto-crop works cleanly on direct bordered sources and Frame/Slot wrapper scenes', async () => {
    const { detectBlackBars, computeBorderAutoCropInset } = require('../server/services/obs-auto-crop');

    // Helper: build a 24-bit BMP with optional bright outer border ring, inner stroke, corner badges, and active content rect
    function makeBorderedBmp(w, h, { pad = 0, innerRing = 0, cornerBox = 0, activeRect = null } = {}) {
        const stride = Math.ceil((w * 3) / 4) * 4;
        const buf = Buffer.alloc(54 + stride * h);
        buf[0] = 0x42; buf[1] = 0x4d;
        buf.writeUInt32LE(buf.length, 2);
        buf.writeUInt32LE(54, 10);
        buf.writeUInt32LE(40, 14);
        buf.writeInt32LE(w, 18);
        buf.writeInt32LE(-h, 22);
        buf.writeUInt16LE(1, 26);
        buf.writeUInt16LE(24, 28);
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                let val = 3; // dark black bar
                // Bright outer border ring around the padded canvas
                if (pad > 0 && (x < pad || x >= w - pad || y < pad || y >= h - pad)) {
                    val = 240;
                }
                // Bright inner stroke reaching inward from the content edge
                if (innerRing > 0 && x >= pad && x < w - pad && y >= pad && y < h - pad) {
                    const dx = Math.min(x - pad, (w - pad - 1) - x);
                    const dy = Math.min(y - pad, (h - pad - 1) - y);
                    if (dx < innerRing || dy < innerRing) val = 230;
                }
                // Bright corner icons/ornaments inside the corners
                if (cornerBox > 0 && x >= pad && x < w - pad && y >= pad && y < h - pad) {
                    const nearL = (x - pad) < cornerBox;
                    const nearR = ((w - pad - 1) - x) < cornerBox;
                    const nearT = (y - pad) < cornerBox;
                    const nearB = ((h - pad - 1) - y) < cornerBox;
                    if ((nearL || nearR) && (nearT || nearB)) val = 250;
                }
                // Active video region (in padded screenshot coordinates)
                if (activeRect && x >= activeRect.left && x <= activeRect.right && y >= activeRect.top && y <= activeRect.bottom) {
                    val = 190;
                }
                const off = 54 + y * stride + x * 3;
                buf[off] = val; buf[off + 1] = val; buf[off + 2] = val;
            }
        }
        return buf;
    }

    // 1. Unit test: computeBorderAutoCropInset across outside / center / inside + inner glow
    const outInset = computeBorderAutoCropInset({
        placement: 'outside', seamOverlap: 2,
        inner: { enabled: true, thickness: 12, gap: 0 },
        outer: { enabled: true, thickness: 4, gap: 2 },
        cornerRadius: 24
    }, 1920, 1080, 1);
    assert.ok(outInset.innerInset >= 6 && outInset.innerInset <= 12, 'outside placement uses tight seam-overlap inset');
    assert.equal(outInset.cornerRadius, 24);

    const insideInset = computeBorderAutoCropInset({
        placement: 'inside',
        inner: { enabled: true, thickness: 16, gap: 4 },
        outer: { enabled: true, thickness: 4, gap: 2 },
        glow: { enabled: true, inner: true, blur: 20 }
    }, 1920, 1080, 1);
    assert.ok(insideInset.innerInset >= 56, 'inside placement with inner glow skips full inward stroke + glow');

    // 2. Unit test: detectBlackBars ignores outer bright border, inner stroke, and corner badges; returns 0 on bar-free bottom edge
    // Content 400x200 + 20px borderPad on all sides => 440x240 padded image
    // Active video inside content: left bar 40px, right bar 60px, top bar 20px, bottom bar 0px (reaches bottom content edge!)
    const borderedBmp = makeBorderedBmp(440, 240, {
        pad: 20,
        innerRing: 6,
        cornerBox: 30,
        activeRect: { left: 20 + 40, right: 20 + 400 - 1 - 60, top: 20 + 20, bottom: 20 + 200 - 1 }
    });
    const detBordered = detectBlackBars(borderedBmp, {
        sourceWidth: 400,
        sourceHeight: 200,
        borderPad: 20,
        innerInset: 8,
        threshold: 16,
        evenPixels: true
    });
    assert.equal(detBordered.cropLeft, 40, 'detects left black bar inside bright border');
    assert.equal(detBordered.cropRight, 60, 'detects right black bar inside bright border');
    assert.equal(detBordered.cropTop, 20, 'detects top black bar inside bright border');
    assert.equal(detBordered.cropBottom, 0, 'edge reaching inner border boundary reports 0 crop');

    // 3. Route test: Direct source with StreamPulse Border + Frame/Slot wrapper unwrapping (GPU and slot-fallback)
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-autocrop-frames-'));
    const svc = createObsLayoutService({ dataDir: dir });
    svc.saveSourceSlot({
        id: 'slot-retro',
        name: 'Retro Console',
        slotScene: 'Slot: Retro Console',
        width: 1920,
        height: 1080,
        selectedSource: 'RetroTINK 4K',
        sources: [{ sourceName: 'RetroTINK 4K', fit: 'fit', zoom: 1, panX: 0, panY: 0, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 }]
    }, 'slot-retro');

    // Direct bordered source: 1920x1080 content + 48px borderPad => 2016x1176 OBS sourceWidth/sourceHeight
    // Screenshot scaled 4x down: 504x294 (pad=12px in screenshot, active bars L:200 R:200 T:40 B:20 in native 1920x1080)
    const directBorderedShot = makeBorderedBmp(504, 294, {
        pad: 12,
        innerRing: 1,
        activeRect: { left: 12 + 50, right: 504 - 12 - 1 - 50, top: 12 + 10, bottom: 294 - 12 - 1 - 5 }
    });
    // Raw unbordered RetroTINK shot (480x270 => 4x downscale of 1920x1080, bars L:240 R:200 T:60 B:40)
    const rawRetroShot = makeBorderedBmp(480, 270, {
        pad: 0,
        activeRect: { left: 60, right: 480 - 1 - 50, top: 15, bottom: 270 - 1 - 10 }
    });

    const directTx = {
        sourceWidth: 2016, sourceHeight: 1176, positionX: 100, positionY: 50,
        scaleX: 0.5, scaleY: 0.5, boundsType: 'OBS_BOUNDS_NONE', alignment: 5,
        cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0
    };
    const retroSlotTx = {
        sourceWidth: 1920, sourceHeight: 1080, positionX: 960, positionY: 540,
        scaleX: 1, scaleY: 1, boundsType: 'OBS_BOUNDS_SCALE_INNER', boundsWidth: 1920, boundsHeight: 1080, alignment: 0,
        cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0
    };
    const frameTx = {
        sourceWidth: 2016, sourceHeight: 1176, positionX: 200, positionY: 100,
        scaleX: 0.6, scaleY: 0.6, boundsType: 'OBS_BOUNDS_NONE', alignment: 5,
        cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0
    };

    let allowCreateAspectFilter = true;
    const filtersBySource = {
        'Bordered Cam': [{ filterName: 'StreamPulse Border', filterKind: 'streampulse_border_filter', filterEnabled: true }],
        'Frame: Retro Console [neon] (sp-1234567890ab)': [{ filterName: 'StreamPulse Border', filterKind: 'streampulse_border_filter', filterEnabled: true }],
        'RetroTINK 4K': []
    };
    const screenshotCalls = [];
    const filterCreates = [];
    const slotTransformWrites = [];
    const neonProfile = {
        id: 'neon', placement: 'outside', pad: 48, seamOverlap: 1, autoScale: true, baseWidth: 1920, baseHeight: 1080,
        inner: { enabled: true, thickness: 12, gap: 0 },
        outer: { enabled: true, thickness: 2, gap: 0 },
        cornerRadius: 16
    };
    const obsBordersService = {
        syncResolvedManifest: () => ({ profiles: { neon: neonProfile } }),
        resolveManifestProfileForSource: (_m, src) => (src === 'Bordered Cam' || src.startsWith('Frame: ') ? neonProfile : null)
    };
    const obsService = {
        getStatus: () => ({ connected: true }),
        async callRequest(type, params = {}) {
            if (type === 'GetSceneList') {
                return { scenes: [{ sceneName: 'Main' }, { sceneName: 'Frame: Retro Console [neon] (sp-1234567890ab)' }, { sceneName: 'Slot: Retro Console' }] };
            }
            if (type === 'GetSceneItemList') {
                if (params.sceneName === 'Main') {
                    return {
                        sceneItems: [
                            { sceneItemId: 1, sourceName: 'Bordered Cam', sceneItemTransform: directTx },
                            { sceneItemId: 2, sourceName: 'Frame: Retro Console [neon] (sp-1234567890ab)', sceneItemTransform: frameTx }
                        ]
                    };
                }
                if (params.sceneName === 'Frame: Retro Console [neon] (sp-1234567890ab)') {
                    return { sceneItems: [{ sceneItemId: 10, sourceName: 'Slot: Retro Console', sceneItemTransform: { sourceWidth: 1920, sourceHeight: 1080 } }] };
                }
                if (params.sceneName === 'Slot: Retro Console') {
                    return { sceneItems: [{ sceneItemId: 20, sourceName: 'RetroTINK 4K', sceneItemTransform: retroSlotTx }] };
                }
                return { sceneItems: [] };
            }
            if (type === 'GetSceneItemTransform') {
                if (params.sceneName === 'Slot: Retro Console') return { sceneItemTransform: retroSlotTx };
                if (params.sceneItemId === 1) return { sceneItemTransform: directTx };
                return { sceneItemTransform: frameTx };
            }
            if (type === 'GetSourceFilterList') {
                return { filters: filtersBySource[params.sourceName] || [] };
            }
            if (type === 'CreateSourceFilter') {
                if (!allowCreateAspectFilter) throw new Error('streampulse-aspect.lua not loaded');
                filterCreates.push(params);
                filtersBySource[params.sourceName] = [
                    ...(filtersBySource[params.sourceName] || []),
                    { filterName: params.filterName, filterKind: params.filterKind, filterEnabled: true }
                ];
                return {};
            }
            if (type === 'GetSourceScreenshot') {
                screenshotCalls.push(params.sourceName);
                if (params.sourceName === 'Bordered Cam') {
                    return { imageData: `data:image/bmp;base64,${directBorderedShot.toString('base64')}` };
                }
                if (params.sourceName === 'RetroTINK 4K' || params.sourceName === 'Slot: Retro Console') {
                    return { imageData: `data:image/bmp;base64,${rawRetroShot.toString('base64')}` };
                }
                throw new Error(`Unexpected screenshot of wrapper scene: ${params.sourceName}`);
            }
            if (type === 'SetSceneItemTransform') {
                if (params.sceneName === 'Slot: Retro Console') {
                    slotTransformWrites.push(params.sceneItemTransform);
                    Object.assign(retroSlotTx, params.sceneItemTransform || {});
                } else if (params.sceneItemId === 1) {
                    Object.assign(directTx, params.sceneItemTransform || {});
                } else if (params.sceneItemId === 2) {
                    Object.assign(frameTx, params.sceneItemTransform || {});
                }
                return {};
            }
            return {};
        }
    };

    const handler = createObsLayoutRoutes({ obsLayoutService: svc, obsService, obsBordersService, isObsLayoutEnabled: () => true });
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (!(await handler(req, res, url, url.pathname))) { res.writeHead(404); res.end(); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        // 3a. Direct bordered source: skips 48px outer border, auto-attaches StreamPulse Aspect above StreamPulse Border, trims inward with ZERO zoom
        const origDirectScaleX = directTx.scaleX;
        const borderedRes = await fetch(`${base}/api/obs-layout/auto-crop`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sourceName: 'Bordered Cam', sceneName: 'Main', sceneItemId: 1 })
        }).then(r => r.json());
        assert.equal(borderedRes.ok, true);
        assert.equal(borderedRes.hasBorderFilter, true);
        assert.equal(borderedRes.borderPad, 48);
        assert.equal(borderedRes.mode, 'gpu', 'auto-attaches StreamPulse Aspect upstream of StreamPulse Border');
        assert.equal(borderedRes.filterAttached, true);
        assert.ok(filterCreates.some(c => c.sourceName === 'Bordered Cam' && c.filterKind === 'streampulse_aspect_filter'));
        assert.equal(borderedRes.cropLeft, 200);
        assert.equal(borderedRes.cropRight, 200);
        assert.equal(borderedRes.cropTop, 40);
        assert.equal(borderedRes.cropBottom, 20);
        assert.equal(borderedRes.sourceWidth, 1920);
        assert.equal(borderedRes.sourceHeight, 1080);
        assert.ok(Math.abs(directTx.scaleX - origDirectScaleX) < 1e-5, 'trim-edges keeps exact 1:1 visual scale (zero zoom)');
        // Center anchor ('c') stays pinned while trimming L:200, R:200, T:40, B:20 => center shifts left by 200*0.5, top by 30*0.5
        assert.equal(directTx.positionX, 200, 'center anchor stays pinned horizontally on symmetric L/R trim');
        assert.equal(directTx.positionY, 65, 'center anchor stays pinned vertically (re-centers asymmetric T:40/B:20)');

        // 3b. Frame wrapper scene without Aspect Lua loaded => unwraps to RetroTINK 4K and updates slot framing cleanly
        allowCreateAspectFilter = false;
        const frameSlotRes = await fetch(`${base}/api/obs-layout/auto-crop`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sourceName: 'Frame: Retro Console [neon] (sp-1234567890ab)', sceneName: 'Main', sceneItemId: 2 })
        }).then(r => r.json());
        assert.equal(frameSlotRes.ok, true);
        assert.equal(frameSlotRes.resolvedSourceName, 'RetroTINK 4K', 'unwraps Frame -> Slot -> active input');
        assert.equal(frameSlotRes.slotId, 'slot-retro');
        assert.equal(frameSlotRes.mode, 'slot', 'falls back to slot input framing when Aspect Lua is not loaded');
        assert.equal(frameSlotRes.cropLeft, 240);
        assert.equal(frameSlotRes.cropRight, 200);
        assert.equal(frameSlotRes.cropTop, 60);
        assert.equal(frameSlotRes.cropBottom, 40);
        assert.equal(screenshotCalls.includes('Frame: Retro Console [neon] (sp-1234567890ab)'), false, 'never screenshots the bordered Frame scene');
        assert.equal(slotTransformWrites.at(-1).cropLeft, 240, 'writes slot crop inside Slot scene without clipping Frame border');

        // 3c. Frame wrapper scene WITH Aspect Lua loaded => scans unbordered upstream Slot: scene and trims Frame: itself so StreamPulse Border hugs the custom aspect without slot zoom
        allowCreateAspectFilter = true;
        const origFrameScaleX = frameTx.scaleX;
        const frameGpuRes = await fetch(`${base}/api/obs-layout/auto-crop`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sourceName: 'Frame: Retro Console [neon] (sp-1234567890ab)', sceneName: 'Main', sceneItemId: 2, savePreset: 'SNES 4:3' })
        }).then(r => r.json());
        assert.equal(frameGpuRes.ok, true);
        assert.equal(frameGpuRes.resolvedSourceName, 'Frame: Retro Console [neon] (sp-1234567890ab)');
        assert.equal(frameGpuRes.scannedSourceName, 'Slot: Retro Console', 'scans unbordered upstream Slot scene');
        assert.equal(frameGpuRes.mode, 'gpu');
        assert.equal(frameGpuRes.cropLeft, 240);
        assert.equal(frameGpuRes.cropRight, 200);
        assert.equal(frameGpuRes.preset.sourceName, 'Frame: Retro Console [neon] (sp-1234567890ab)');
        assert.ok(Math.abs(frameTx.scaleX - origFrameScaleX) < 1e-5, 'Frame trim-edges keeps exact 1:1 visual scale (zero zoom)');
        // Center anchor ('c') stays pinned on asymmetric L:240, R:200 => total trim 440, half = 220 * 0.6 = 132
        assert.ok(Math.abs(frameTx.positionX - (200 + 220 * 0.6)) < 0.1, 'Frame center anchor stays pinned while trimming L:240/R:200');

        // 3d. Repeated manual trims & reset via POST /api/obs-layout/aspect respect Anchor Pin & never zoom
        frameTx.sourceWidth = 1480 + 96;
        frameTx.sourceHeight = 980 + 96;
        const tweakRes = await fetch(`${base}/api/obs-layout/aspect`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                sourceName: 'Frame: Retro Console [neon] (sp-1234567890ab)',
                sceneName: 'Main',
                ratio: 'native',
                cropLeft: 300,
                cropRight: 200,
                cropTop: 60,
                cropBottom: 40,
                anchor: 'c',
                resizeMode: 'trim-edges',
                durationMs: 0
            })
        }).then(r => r.json());
        assert.equal(tweakRes.ok, true);
        assert.ok(Math.abs(frameTx.scaleX - origFrameScaleX) < 1e-5, 'tweaking manual crop keeps 1:1 visual scale (no zoom)');
        assert.ok(Math.abs(frameTx.positionX - (200 + 250 * 0.6)) < 0.1, 'center anchor stays pinned after tweaking cropLeft 240 -> 300');

        // Reset back to 0 restores exact original position & scale
        frameTx.sourceWidth = 1420 + 96;
        frameTx.sourceHeight = 980 + 96;
        await fetch(`${base}/api/obs-layout/aspect`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                sourceName: 'Frame: Retro Console [neon] (sp-1234567890ab)',
                sceneName: 'Main',
                ratio: 'native',
                cropLeft: 0,
                cropRight: 0,
                cropTop: 0,
                cropBottom: 0,
                anchor: 'c',
                resizeMode: 'trim-edges',
                durationMs: 0
            })
        }).then(r => r.json());
        assert.ok(Math.abs(frameTx.positionX - 200) < 0.1, 'resetting crop restores exact original positionX');
        assert.ok(Math.abs(frameTx.positionY - 100) < 0.1, 'resetting crop restores exact original positionY');

        // 3e. Bounded item (OBS_BOUNDS_SCALE_INNER) respects Top-Left ('tl') and Bottom-Right ('br') Anchor Pins at 1:1 scale
        const { computeAnchoredTransform } = require('../shared/obs-layout.cjs');
        const boundedTl = computeAnchoredTransform({
            sourceWidth: 1920, sourceHeight: 1080,
            positionX: 100, positionY: 50, alignment: 5,
            boundsType: 'OBS_BOUNDS_SCALE_INNER', boundsAlignment: 0,
            boundsWidth: 960, boundsHeight: 540,
            cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0
        }, 1620, 1080, { resizeMode: 'trim-edges', anchor: 'tl' });
        assert.equal(boundedTl.patch.boundsWidth, 810, 'bounded item shrinks boundsWidth to 1620*0.5 (no zoom)');
        assert.equal(boundedTl.patch.boundsHeight, 540, 'bounded item keeps height 1080*0.5');
        assert.equal(boundedTl.patch.positionX, 100, 'Top-Left anchor stays pinned at x=100');

        const boundedBr = computeAnchoredTransform({
            sourceWidth: 1920, sourceHeight: 1080,
            positionX: 100, positionY: 50, alignment: 5,
            boundsType: 'OBS_BOUNDS_SCALE_INNER', boundsAlignment: 0,
            boundsWidth: 960, boundsHeight: 540,
            cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0
        }, 1620, 1000, { resizeMode: 'trim-edges', anchor: 'br' });
        assert.equal(boundedBr.patch.boundsWidth, 810);
        assert.equal(boundedBr.patch.boundsHeight, 500);
        assert.equal(boundedBr.patch.positionX, 250, 'Bottom-Right anchor stays pinned at right=1060 (250+810)');
        assert.equal(boundedBr.patch.positionY, 90, 'Bottom-Right anchor stays pinned at bottom=590 (90+500)');

        // 3f. Empty/Hidden slot returns a clear 400 error instead of failing cryptically
        svc.setSourceSlotSelections([{ slotId: 'slot-retro', sourceName: '', emptyMode: 'hidden' }]);
        const emptyRes = await fetch(`${base}/api/obs-layout/auto-crop`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sourceName: 'Frame: Retro Console [neon] (sp-1234567890ab)' })
        });
        assert.equal(emptyRes.status, 400);
        const emptyJson = await emptyRes.json();
        assert.match(emptyJson.error, /currently empty/i);

        // 3g. Global Framing Presets with TATE 90°/180°/270° GPU rotation & Flip H/V apply to any source
        const { computeAspectCrop } = require('../shared/obs-layout.cjs');
        const tateCrop = computeAspectCrop(1920, 1080, { ratio: 'native', cropLeft: 240, cropRight: 240, rotation: 270, flipH: true });
        assert.equal(tateCrop.outW, 1080, '270° TATE swaps width and height to upright 3:4');
        assert.equal(tateCrop.outH, 1440);
        assert.equal(tateCrop.rotation, 270);
        assert.equal(tateCrop.flipH, true);
        const upsideDown = computeAspectCrop(1920, 1080, { ratio: 'native', rotation: 180, flipV: true });
        assert.equal(upsideDown.outW, 1920);
        assert.equal(upsideDown.outH, 1080);
        assert.equal(upsideDown.rotation, 180);
        assert.equal(upsideDown.flipV, true);

        const luaSrc = fs.readFileSync(svc.getState().luaScriptPath, 'utf8');
        assert.match(luaSrc, /uniform float rot_steps;/);
        assert.match(luaSrc, /uniform float flip_h;/);
        assert.match(luaSrc, /uniform float flip_v;/);

        const savedGlobal = await fetch(`${base}/api/obs-layout/framing-presets`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: 'Saturn TATE 270', ratio: 'native', cropLeft: 240, cropRight: 240, rotation: 270, flipH: true, resizeMode: 'trim-edges' })
        }).then(r => r.json());
        assert.equal(savedGlobal.ok, true);
        assert.equal(savedGlobal.preset.sourceName, '', 'global framing preset does not require a bound sourceName');
        assert.equal(savedGlobal.preset.rotation, 270);
        assert.equal(savedGlobal.preset.flipH, true);

        const missingTarget = await fetch(`${base}/api/obs-layout/framing-presets/apply`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: savedGlobal.preset.id })
        });
        assert.equal(missingTarget.status, 400, 'global preset without target sourceName returns 400');

        const appliedGlobal = await fetch(`${base}/api/obs-layout/framing-presets/apply`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: savedGlobal.preset.id, sourceName: 'Bordered Cam' })
        }).then(r => r.json());
        assert.equal(appliedGlobal.ok, true);
        assert.equal(appliedGlobal.targetSource, 'Bordered Cam');
        const aspectManifest = JSON.parse(fs.readFileSync(svc.getState().manifestPath, 'utf8'));
        assert.equal(aspectManifest.sources['Bordered Cam'].rotation, 270);
        assert.equal(aspectManifest.sources['Bordered Cam'].flipH, 1);

        // 3h. Regression checks: native crop fallback with manual crop + TATE, manifest array radii, global preset dedupe, saveOnly=1 on native crop, Lua safety
        const { computeNativeObsCropPatch } = require('../shared/obs-layout.cjs');
        const { computeBorderAutoCropInset } = require('../server/services/obs-auto-crop.js');
        const nativeTrim = computeNativeObsCropPatch(1920, 1080, { ratio: 'native', cropLeft: 120, cropRight: 80, cropTop: 20, cropBottom: 10, rotation: 270 }, 0);
        assert.equal(nativeTrim.cropLeft, 120, 'native crop fallback preserves manual edge crops on ratio:native');
        assert.equal(nativeTrim.cropRight, 80);
        assert.equal(nativeTrim.cropTop, 20);
        assert.equal(nativeTrim.cropBottom, 10);
        assert.equal(nativeTrim.effW, 1720, 'native crop fallback does not invert dimensions on 270° TATE');
        assert.equal(nativeTrim.effH, 1050);

        const insetArr = computeBorderAutoCropInset({ radius: 12, radii: [40, 0, 16, 8], placement: 'inside', stroke: { width: 6 } }, 1920, 1080, 1);
        assert.equal(insetArr.cornerRadius, 40, 'computeBorderAutoCropInset reads array manifest radii');

        const dupGlobal = svc.saveFramingPreset({ name: 'Saturn TATE 270', ratio: 'native', cropLeft: 260, cropRight: 260, rotation: 270 });
        assert.equal(dupGlobal.preset.id, savedGlobal.preset.id, 'global framing preset deduplicates by case-insensitive name');
        const aliasUpdate = svc.saveFramingPreset({ id: dupGlobal.preset.id, source: 'Bordered Cam' });
        assert.equal(aliasUpdate.preset.sourceName, 'Bordered Cam', 'saveFramingPreset respects source alias when updating by id');

        directTx.cropLeft = 30;
        const saveOnlyRes = await fetch(`${base}/api/obs-layout/aspect`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sourceName: 'Bordered Cam', saveOnly: true, resizeMode: 'fit-slot', anchor: 'tl' })
        });
        assert.equal(saveOnlyRes.status, 200, 'saveOnly=true must not 409 on natively cropped items');
        const saveOnlyJson = await saveOnlyRes.json();
        assert.equal(saveOnlyJson.aspect.resizeMode, 'fit-slot');
        assert.equal(saveOnlyJson.aspect.anchor, 'tl');
        directTx.cropLeft = 0;

        assert.match(luaSrc, /pcall\(reload_aspect_rules, nil, false\)/, 'filter_def.update reloads aspect rules immediately');
        assert.match(luaSrc, /obs\.obs_filter_get_target\(filter\) or obs\.obs_filter_get_parent\(filter\)/, 'dimension probe falls back to filter parent');
        const cancelIdx = luaSrc.indexOf('local function fade_cancel_all(');
        const timerRemoveIdx = luaSrc.indexOf('obs.timer_remove(fade_tick)', cancelIdx);
        const loopFinishIdx = luaSrc.indexOf('fade_finish(job', cancelIdx);
        assert.ok(cancelIdx >= 0 && timerRemoveIdx > cancelIdx && loopFinishIdx > timerRemoveIdx, 'fade_cancel_all removes fade_tick before calling fade_finish');
    } finally {
        server.close();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('resolveFrameWrappers ignores multi-source nested scenes containing a Slot', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-obs-wrappers-'));
    const svc = createObsLayoutService({ dataDir: dir });
    svc.saveSourceSlot({
        id: 'slot-cam', name: 'Main Cam', slotScene: 'Slot: Main Cam',
        width: 1920, height: 1080, selectedSource: 'Cam A',
        sources: [{ sourceName: 'Cam A', fit: 'fill' }]
    }, 'slot-cam');
    const obsService = {
        getStatus: () => ({ connected: true }),
        async callRequest(type, params = {}) {
            if (type === 'GetSceneList') return { scenes: [{ sceneName: 'BRB' }, { sceneName: 'Gameplay' }, { sceneName: 'Slot: Main Cam' }] };
            if (type === 'GetSceneItemList') {
                if (params.sceneName === 'BRB') return { sceneItems: [{ sceneItemId: 1, sourceName: 'Gameplay' }] };
                if (params.sceneName === 'Gameplay') return { sceneItems: [{ sceneItemId: 2, sourceName: 'Slot: Main Cam' }, { sceneItemId: 3, sourceName: 'Overlay' }] };
                if (params.sceneName === 'Slot: Main Cam') return { sceneItems: [{ sceneItemId: 4, sourceName: 'Cam A' }] };
            }
            if (type === 'GetSourceFilterList') return { filters: [] };
            return {};
        }
    };
    const handler = createObsLayoutRoutes({ obsLayoutService: svc, obsService, isObsLayoutEnabled: () => true });
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (!(await handler(req, res, url, url.pathname))) { res.writeHead(404); res.end(); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        const res = await fetch(`${base}/api/obs-layout/aspect`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sourceName: 'Slot: Main Cam', saveOnly: true, resizeMode: 'lock-width' })
        }).then(r => r.json());
        assert.equal(res.ok, true);
        assert.equal(res.sourceName, 'Slot: Main Cam', 'must NOT redirect to multi-source nested Gameplay scene');
        assert.equal(res.redirectedFrom, undefined);
    } finally {
        server.close();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('classifyObsSource groups OBS inputs and scenes cleanly for slot/pool pickers', async () => {
    const source = fs.readFileSync(path.join(__dirname, '../public/js/obs-layout/obs-layout-source-picker.js'), 'utf8');
    const { classifyObsSource } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
    assert.equal(classifyObsSource({ name: 'Facecam', inputKind: 'macos-avcapture' }).category, 'camera');
    assert.equal(classifyObsSource({ name: 'RetroTINK', inputKind: 'dshow_input' }).category, 'camera');
    assert.equal(classifyObsSource({ name: 'Game', inputKind: 'game_capture' }).category, 'display');
    assert.equal(classifyObsSource({ name: 'Monitor', inputKind: 'screen_capture' }).category, 'display');
    assert.equal(classifyObsSource({ name: 'Alerts', inputKind: 'browser_source' }).category, 'browser');
    assert.equal(classifyObsSource({ name: 'BG', inputKind: 'streampulse_pattern_source' }).category, 'media');
    assert.equal(classifyObsSource({ name: 'Outro', inputKind: 'ffmpeg_source' }).category, 'media');
    assert.equal(classifyObsSource({ name: 'Guest', isScene: true }).category, 'scene');
    assert.equal(classifyObsSource({ name: 'Mic', inputKind: 'coreaudio_input_capture', isAudio: true }).category, 'audio');
    assert.equal(classifyObsSource({ name: 'Plugin', inputKind: 'custom_fx_source' }).category, 'other');
});

test('POST /api/obs-layout/source-slots/reorder persists slot order and rejects incomplete IDs', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-obs-slot-order-'));
    const broadcasts = [];
    const svc = createObsLayoutService({
        dataDir: dir,
        broadcastToOverlays: (event, payload) => {
            if (event === 'obs-layout-update') broadcasts.push(payload.sourceSlots.map(s => s.id));
        }
    });
    svc.saveSourceSlot({ id: 'slot-a', name: 'Main Cam', slotScene: 'Slot: Main Cam', width: 1920, height: 1080, sources: [{ sourceName: 'Cam A', fit: 'fill' }] }, 'slot-a');
    svc.saveSourceSlot({ id: 'slot-b', name: 'PiP Cam', slotScene: 'Slot: PiP Cam', width: 1920, height: 1080, sources: [{ sourceName: 'Cam B', fit: 'fill' }] }, 'slot-b');
    svc.saveSourceSlot({ id: 'slot-c', name: 'Guest Cam', slotScene: 'Slot: Guest Cam', width: 1920, height: 1080, sources: [{ sourceName: 'Cam C', fit: 'fill' }] }, 'slot-c');

    const handler = createObsLayoutRoutes({ obsLayoutService: svc, obsService: { getStatus: () => ({ connected: false }) }, isObsLayoutEnabled: () => true });
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (!(await handler(req, res, url, url.pathname))) { res.writeHead(404); res.end(); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        const res = await fetch(`${base}/api/obs-layout/source-slots/reorder`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids: ['slot-c', 'slot-a', 'slot-b'] })
        });
        assert.equal(res.status, 200);
        const json = await res.json();
        assert.equal(json.ok, true);
        assert.deepEqual(json.state.sourceSlots.map(s => s.id), ['slot-c', 'slot-a', 'slot-b']);
        assert.deepEqual(broadcasts[broadcasts.length - 1], ['slot-c', 'slot-a', 'slot-b']);

        // Reload from disk to verify persistence
        const reloaded = createObsLayoutService({ dataDir: dir });
        assert.deepEqual(reloaded.getState().sourceSlots.map(s => s.id), ['slot-c', 'slot-a', 'slot-b']);

        // Reject missing, duplicate, and unknown IDs
        for (const badIds of [['slot-c', 'slot-a'], ['slot-c', 'slot-a', 'slot-a'], ['slot-c', 'slot-a', 'slot-x'], 'not-an-array']) {
            const badRes = await fetch(`${base}/api/obs-layout/source-slots/reorder`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ids: badIds })
            });
            assert.equal(badRes.status, 400);
        }
        assert.deepEqual(svc.getState().sourceSlots.map(s => s.id), ['slot-c', 'slot-a', 'slot-b']);
    } finally {
        server.close();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('Linked audio provisions into Slot scenes, toggles with active input, and supports per-scene PiP + layout mute', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-obs-slot-audio-'));
    const svc = createObsLayoutService({ dataDir: dir });
    const sceneItemsByScene = {
        Gameplay: [],
        'Just Chatting': []
    };
    let nextItemId = 10;
    let programScene = 'Gameplay';
    const muteState = {};
    const obsService = {
        getStatus: () => ({ connected: true, currentProgramScene: programScene }),
        async callRequest(type, params = {}) {
            if (type === 'GetSceneList') {
                return {
                    currentProgramSceneName: programScene,
                    scenes: Object.keys(sceneItemsByScene).map(sceneName => ({ sceneName }))
                };
            }
            if (type === 'GetInputList') {
                return {
                    inputs: [
                        { inputName: 'Switch', inputKind: 'macos-avcapture' },
                        { inputName: 'PS5', inputKind: 'macos-avcapture' },
                        { inputName: 'Switch Audio', inputKind: 'coreaudio_input_capture' },
                        { inputName: 'PS5 Audio', inputKind: 'coreaudio_input_capture' },
                        { inputName: 'Host Mic', inputKind: 'coreaudio_input_capture' },
                        { inputName: 'Desktop Audio', inputKind: 'wasapi_output_capture' }
                    ]
                };
            }
            if (type === 'GetSpecialInputs') {
                return { desktop1: 'Desktop Audio' };
            }
            if (type === 'CreateScene') {
                if (!sceneItemsByScene[params.sceneName]) sceneItemsByScene[params.sceneName] = [];
                return {};
            }
            if (type === 'GetSceneItemList') {
                return { sceneItems: (sceneItemsByScene[params.sceneName] || []).map(item => ({ ...item })) };
            }
            if (type === 'GetGroupSceneItemList') {
                return { sceneItems: (sceneItemsByScene[`group::${params.sceneName}`] || []).map(item => ({ ...item })) };
            }
            if (type === 'GetCurrentProgramScene') {
                return { currentProgramSceneName: programScene };
            }
            if (type === 'CreateSceneItem') {
                if (params.sourceName === 'Desktop Audio') throw new Error('Global audio cannot be added to scene');
                const item = {
                    sceneItemId: nextItemId++,
                    sourceName: params.sourceName,
                    sceneItemEnabled: params.sceneItemEnabled !== false,
                    sceneItemTransform: {
                        positionX: 0, positionY: 0, alignment: 5, boundsAlignment: 0,
                        boundsType: 'OBS_BOUNDS_NONE', boundsWidth: 0, boundsHeight: 0,
                        cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0
                    }
                };
                sceneItemsByScene[params.sceneName].push(item);
                return { sceneItemId: item.sceneItemId };
            }
            if (type === 'SetSceneItemTransform') {
                const list = sceneItemsByScene[params.sceneName] || [];
                const found = list.find(i => i.sceneItemId === params.sceneItemId);
                if (found) found.sceneItemTransform = { ...found.sceneItemTransform, ...params.sceneItemTransform };
                return {};
            }
            if (type === 'SetSceneItemEnabled') {
                const list = sceneItemsByScene[params.sceneName] || [];
                const found = list.find(i => i.sceneItemId === params.sceneItemId);
                if (found) found.sceneItemEnabled = Boolean(params.sceneItemEnabled);
                return {};
            }
            if (type === 'RemoveSceneItem') {
                sceneItemsByScene[params.sceneName] = (sceneItemsByScene[params.sceneName] || []).filter(i => i.sceneItemId !== params.sceneItemId);
                return {};
            }
            if (type === 'SetInputMute') {
                muteState[params.inputName] = Boolean(params.inputMuted);
                return {};
            }
            if (type === 'GetInputMute') {
                return { inputMuted: Boolean(muteState[params.inputName]) };
            }
            return {};
        }
    };

    const handler = createObsLayoutRoutes({ obsLayoutService: svc, obsService, isObsLayoutEnabled: () => true });
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (!(await handler(req, res, url, url.pathname))) { res.writeHead(404); res.end(); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        // 1. Provision slot with scene-based follow audio, always-on audio, and a Global Audio Device
        const prov = await fetch(`${base}/api/obs-layout/source-slots/provision`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                id: 'slot-game',
                name: 'Gameplay',
                slotScene: 'Slot: Gameplay',
                selectedSource: 'Switch',
                sources: [
                    { sourceName: 'Switch', fit: 'fill', audioSources: ['Switch Audio', 'Desktop Audio'], audioMode: 'follow' },
                    { sourceName: 'PS5', fit: 'fill', audioSources: ['PS5 Audio'], audioMode: 'follow' },
                    { sourceName: 'Host Mic', fit: 'fill', audioSources: ['Host Mic'], audioMode: 'always-on' }
                ]
            })
        }).then(r => r.json());
        assert.equal(prov.ok, true);
        assert.deepEqual(prov.obsProvision.skippedGlobalAudio, ['Desktop Audio']);

        const slotItems = sceneItemsByScene['Slot: Gameplay'];
        const byName = name => slotItems.find(i => i.sourceName === name);
        assert.ok(byName('Switch Audio'), 'scene-based linked audio must be provisioned inside Slot scene');
        assert.ok(byName('PS5 Audio'), 'inactive linked audio must be provisioned inside Slot scene');
        assert.equal(byName('Desktop Audio'), undefined, 'OBS global audio devices must be skipped gracefully');
        assert.equal(byName('Switch Audio').sceneItemEnabled, true, 'active source audio enabled in Slot scene');
        assert.equal(byName('PS5 Audio').sceneItemEnabled, false, 'inactive source audio disabled in Slot scene');
        assert.equal(muteState['Switch Audio'], false);
        assert.equal(muteState['PS5 Audio'], true);
        assert.equal(muteState['Desktop Audio'], false, 'global audio still unmuted via SetInputMute');

        // 2. obs-catalog reports in_sync (does not flag linked audio as extra or global audio as missing)
        const cat = await fetch(`${base}/api/obs-layout/source-slots/obs-catalog`).then(r => r.json());
        assert.equal(cat.slotSync['slot-game'].status, 'in_sync');
        assert.deepEqual(cat.slotSync['slot-game'].missingSources, []);
        assert.deepEqual(cat.slotSync['slot-game'].extraSources, []);

        // 3. Switching source to PS5 swaps audio scene item visibility + mute state
        const sel = await fetch(`${base}/api/obs-layout/source-slots/select`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: 'slot-game', sourceName: 'PS5' })
        }).then(r => r.json());
        assert.equal(sel.ok, true);
        assert.equal(byName('Switch Audio').sceneItemEnabled, false);
        assert.equal(byName('PS5 Audio').sceneItemEnabled, true);
        assert.equal(muteState['Switch Audio'], true);
        assert.equal(muteState['PS5 Audio'], false);

        // 4. Mark "Just Chatting" as PiP audio-muted scene; switching Program Scene auto-mutes & auto-unmutes
        const pipRes = await fetch(`${base}/api/obs-layout/source-slots/audio`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: 'slot-game', scene: 'Just Chatting', sceneMuted: true })
        }).then(r => r.json());
        assert.equal(pipRes.ok, true);
        assert.deepEqual(pipRes.sourceSlot.mutedScenes, ['Just Chatting']);
        assert.equal(muteState['PS5 Audio'], false, 'still unmuted while on Gameplay scene');

        programScene = 'Just Chatting';
        await handler.syncSlotAudioForScene('Just Chatting');
        assert.equal(muteState['PS5 Audio'], true, 'auto-muted when OBS switches to PiP scene Just Chatting');

        programScene = 'Gameplay';
        await handler.syncSlotAudioForScene('Gameplay');
        assert.equal(muteState['PS5 Audio'], false, 'auto-unmuted when OBS returns to Gameplay scene');

        // 4b. Nested PiP scene inside an outer Program Scene auto-mutes when enabled and unmutes when hidden
        sceneItemsByScene['Nested PiP'] = [{ sceneItemId: 901, sourceName: 'Slot: Gameplay', sceneItemEnabled: true }];
        sceneItemsByScene['Main Show'] = [{ sceneItemId: 902, sourceName: 'Nested PiP', sceneItemEnabled: true }];
        await fetch(`${base}/api/obs-layout/source-slots/audio`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: 'slot-game', scene: 'Nested PiP', sceneMuted: true })
        });
        programScene = 'Main Show';
        await handler.syncSlotAudioForScene('Main Show');
        assert.equal(muteState['PS5 Audio'], true, 'auto-muted when muted scene Nested PiP is enabled inside Main Show');
        const nestedCat = await fetch(`${base}/api/obs-layout/source-slots/obs-catalog`).then(r => r.json());
        assert.ok(nestedCat.activeProgramScenes.includes('Nested PiP'), 'obs-catalog reports enabled nested scenes in activeProgramScenes');
        // Hiding the nested PiP scene inside Main Show restores audio
        sceneItemsByScene['Main Show'][0].sceneItemEnabled = false;
        await handler.syncSlotAudioForScene('Main Show');
        assert.equal(muteState['PS5 Audio'], false, 'auto-unmuted when Nested PiP is disabled inside Main Show');
        // Nested PiP scene inside an OBS Group is also detected
        sceneItemsByScene['Main Show'] = [{ sceneItemId: 903, sourceName: 'PiP Group', isGroup: true, sceneItemEnabled: true }];
        sceneItemsByScene['group::PiP Group'] = [{ sceneItemId: 904, sourceName: 'Nested PiP', sceneItemEnabled: true }];
        await handler.syncSlotAudioForScene('Main Show');
        assert.equal(muteState['PS5 Audio'], true, 'auto-muted when Nested PiP is enabled inside an OBS Group');
        programScene = 'Gameplay';

        // 5. Saved Layout recalls per-slot audioMuted for same-scene PiP layouts
        const pipLayout = svc.saveLayout({
            name: 'Gameplay PiP',
            sceneName: 'Gameplay',
            items: [],
            slotSelections: [{ slotId: 'slot-game', sourceName: 'PS5', audioMuted: true }]
        });
        const mainLayout = svc.saveLayout({
            name: 'Gameplay Full',
            sceneName: 'Gameplay',
            items: [],
            slotSelections: [{ slotId: 'slot-game', sourceName: 'PS5', audioMuted: false }]
        });
        await fetch(`${base}/api/obs-layout/layouts/apply`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: pipLayout.layout.id })
        });
        assert.equal(muteState['PS5 Audio'], true, 'PiP Saved Layout silences slot follow audio');
        await fetch(`${base}/api/obs-layout/layouts/apply`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: mainLayout.layout.id })
        });
        assert.equal(muteState['PS5 Audio'], false, 'Main Saved Layout restores slot follow audio');
    } finally {
        server.close();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('Framing preset recall center-pins items across all scenes including OBS Groups', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-obs-group-framing-'));
    const svc = createObsLayoutService({ dataDir: dir });
    const baseTx = (posX, posY, w, h) => ({
        positionX: posX, positionY: posY, alignment: 5,
        sourceWidth: 1920, sourceHeight: 1080,
        scaleX: w / 1920, scaleY: h / 1080,
        width: w, height: h,
        boundsType: 'OBS_BOUNDS_NONE', boundsAlignment: 0, boundsWidth: 0, boundsHeight: 0,
        cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0
    });
    const transforms = {
        'Main::1': baseTx(0, 0, 1920, 1080),
        'PiP Group::2': baseTx(100, 100, 640, 360)
    };
    const obsService = {
        getStatus: () => ({ connected: true }),
        async callRequest(type, params = {}) {
            if (type === 'GetSceneList') return { scenes: [{ sceneName: 'Main' }, { sceneName: 'Other' }] };
            if (type === 'GetSceneItemList') {
                if (params.sceneName === 'Main') return { sceneItems: [{ sceneItemId: 1, sourceName: 'Console', sceneItemEnabled: true }] };
                if (params.sceneName === 'Other') return { sceneItems: [{ sceneItemId: 99, sourceName: 'PiP Group', isGroup: true, sceneItemEnabled: true }] };
            }
            if (type === 'GetGroupSceneItemList' && params.sceneName === 'PiP Group') {
                return { sceneItems: [{ sceneItemId: 2, sourceName: 'Console', sceneItemEnabled: true }] };
            }
            if (type === 'GetSceneItemTransform') {
                return { sceneItemTransform: { ...transforms[`${params.sceneName}::${params.sceneItemId}`] } };
            }
            if (type === 'GetSceneItemEnabled') return { sceneItemEnabled: true };
            if (type === 'SetSceneItemTransform') {
                const key = `${params.sceneName}::${params.sceneItemId}`;
                transforms[key] = { ...transforms[key], ...params.sceneItemTransform };
                return {};
            }
            if (type === 'GetSourceFilterList') return { filters: [{ filterName: 'StreamPulse Aspect', filterKind: 'streampulse_aspect_filter', filterEnabled: true }] };
            return {};
        }
    };
    const handler = createObsLayoutRoutes({ obsLayoutService: svc, obsService, isObsLayoutEnabled: () => true });
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (!(await handler(req, res, url, url.pathname))) { res.writeHead(404); res.end(); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        const saved = svc.saveFramingPreset({
            sourceName: 'Console',
            name: '4:3 Center Fit',
            ratio: '4:3',
            resizeMode: 'fit-slot',
            anchor: 'c',
            durationMs: 0
        });
        const res = await fetch(`${base}/api/obs-layout/framing-presets/apply`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: saved.preset.id, sourceName: 'Console' })
        }).then(r => r.json());
        assert.equal(res.ok, true);
        assert.equal(transforms['Main::1'].boundsType, 'OBS_BOUNDS_SCALE_INNER');
        assert.equal(transforms['Main::1'].boundsAlignment, 0, 'Main scene item center-pinned');
        assert.equal(transforms['PiP Group::2'].boundsType, 'OBS_BOUNDS_SCALE_INNER', 'Grouped item on Other scene locked to fit-slot');
        assert.equal(transforms['PiP Group::2'].boundsAlignment, 0, 'Grouped item on Other scene center-pinned');
        assert.equal(transforms['PiP Group::2'].boundsWidth, 640);
        assert.equal(transforms['PiP Group::2'].boundsHeight, 360);
    } finally {
        server.close();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('Active layout per scene persists across reloads and is exposed on /api/obs-layout and /api/obs-layout/status', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-obs-active-layout-'));
    const broadcasts = [];
    const svc = createObsLayoutService({
        dataDir: dir,
        broadcastToOverlays: (event, payload) => {
            if (event === 'obs-layout-update') broadcasts.push(payload.activeLayoutsByScene || {});
        }
    });
    let currentScene = 'Gameplay';
    const obsService = {
        getStatus: () => ({ connected: true, currentProgramScene: currentScene }),
        async callRequest(type) {
            if (type === 'GetSceneItemList') return { sceneItems: [] };
            return {};
        }
    };
    const handler = createObsLayoutRoutes({ obsLayoutService: svc, obsService, isObsLayoutEnabled: () => true });
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (!(await handler(req, res, url, url.pathname))) { res.writeHead(404); res.end(); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        const l1 = svc.saveLayout({ name: 'Main Full', sceneName: 'Gameplay', items: [], durationMs: 0 }).layout;
        const l2 = svc.saveLayout({ name: 'Two-Up', sceneName: 'Talk Show', items: [], durationMs: 0 }).layout;

        const apply1 = await fetch(`${base}/api/obs-layout/layouts/apply`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: l1.id })
        }).then(r => r.json());
        assert.equal(apply1.ok, true);
        assert.equal(apply1.activeLayoutsByScene.Gameplay.id, l1.id);
        assert.equal(apply1.activeLayoutsByScene.Gameplay.name, 'Main Full');

        await fetch(`${base}/api/obs-layout/layouts/apply`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: l2.id })
        });

        const status1 = await fetch(`${base}/api/obs-layout/status`).then(r => r.json());
        assert.equal(status1.currentProgramScene, 'Gameplay');
        assert.equal(status1.activeLayout.id, l1.id);
        assert.equal(status1.activeLayoutsByScene['Talk Show'].id, l2.id);

        currentScene = 'Talk Show';
        const fullState = await fetch(`${base}/api/obs-layout`).then(r => r.json());
        assert.equal(fullState.activeLayout.id, l2.id);
        assert.equal(fullState.activeLayout.name, 'Two-Up');
        assert.equal(broadcasts[broadcasts.length - 1]['Talk Show'].id, l2.id);

        // Renaming a layout updates activeLayoutsByScene.name and survives reload
        svc.saveLayout({ ...l2, name: 'Interview Split' }, l2.id);
        const reloaded = createObsLayoutService({ dataDir: dir });
        assert.equal(reloaded.getState().activeLayoutsByScene['Talk Show'].name, 'Interview Split');

        // Deleting a layout clears its activeLayoutsByScene entry
        svc.deleteLayout(l2.id);
        assert.equal(svc.getState().activeLayoutsByScene['Talk Show'], undefined);
        assert.equal(svc.getState().activeLayoutsByScene.Gameplay.id, l1.id);
    } finally {
        server.close();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('POST/GET /api/obs-layout/source-slots/select toggle=1 toggles standby/hidden and restores lastSelectedSource', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-obs-slot-toggle-'));
    const svc = createObsLayoutService({ dataDir: dir });
    const items = [
        { sceneItemId: 1, sourceName: 'Cam A', sceneItemEnabled: false, sceneItemTransform: { positionX: 960, positionY: 540, alignment: 0, boundsAlignment: 0, boundsType: 'OBS_BOUNDS_SCALE_OUTER', boundsWidth: 1920, boundsHeight: 1080, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 } },
        { sceneItemId: 2, sourceName: 'Cam B', sceneItemEnabled: true, sceneItemTransform: { positionX: 960, positionY: 540, alignment: 0, boundsAlignment: 0, boundsType: 'OBS_BOUNDS_SCALE_OUTER', boundsWidth: 1920, boundsHeight: 1080, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 } }
    ];
    svc.saveSourceSlot({
        id: 'slot-cam', name: 'Main Cam', slotScene: 'Slot: Main Cam',
        width: 1920, height: 1080, selectedSource: 'Cam B',
        sources: [{ sourceName: 'Cam A', fit: 'fill' }, { sourceName: 'Cam B', fit: 'fill' }]
    }, 'slot-cam');
    const obsService = {
        getStatus: () => ({ connected: true, currentProgramScene: 'Main' }),
        async callRequest(type, params = {}) {
            if (type === 'GetSceneItemList') return { sceneItems: items.map(i => ({ ...i })) };
            if (type === 'SetSceneItemEnabled') {
                const it = items.find(i => i.sceneItemId === params.sceneItemId);
                if (it) it.sceneItemEnabled = Boolean(params.sceneItemEnabled);
                return {};
            }
            if (type === 'SetSceneItemTransform') return {};
            return {};
        }
    };
    const handler = createObsLayoutRoutes({ obsLayoutService: svc, obsService, isObsLayoutEnabled: () => true });
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (!(await handler(req, res, url, url.pathname))) { res.writeHead(404); res.end(); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        // First toggle standby press: enters standby, remembers Cam B
        const r1 = await fetch(`${base}/api/obs-layout/source-slots/select`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: 'slot-cam', sourceName: '', emptyMode: 'standby', toggle: true })
        }).then(r => r.json());
        assert.equal(r1.ok, true);
        assert.equal(r1.sourceSlot.selectedSource, '');
        assert.equal(r1.sourceSlot.emptyMode, 'standby');
        assert.equal(r1.sourceSlot.lastSelectedSource, 'Cam B');

        // Second toggle standby press: restores Cam B
        const r2 = await fetch(`${base}/api/obs-layout/source-slots/select?id=slot-cam&sourceName=&emptyMode=standby&toggle=1`).then(r => r.json());
        assert.equal(r2.ok, true);
        assert.equal(r2.sourceSlot.selectedSource, 'Cam B');

        // Enter hidden via toggle, then press toggle standby -> switches to standby, then press toggle standby again -> restores Cam B
        const r3 = await fetch(`${base}/api/obs-layout/source-slots/select`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: 'slot-cam', sourceName: '', emptyMode: 'hidden', toggle: true })
        }).then(r => r.json());
        assert.equal(r3.sourceSlot.selectedSource, '');
        assert.equal(r3.sourceSlot.emptyMode, 'hidden');

        const r4 = await fetch(`${base}/api/obs-layout/source-slots/select`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: 'slot-cam', sourceName: '', emptyMode: 'standby', toggle: true })
        }).then(r => r.json());
        assert.equal(r4.sourceSlot.selectedSource, '');
        assert.equal(r4.sourceSlot.emptyMode, 'standby');

        const r5 = await fetch(`${base}/api/obs-layout/source-slots/select`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: 'slot-cam', sourceName: '', emptyMode: 'standby', toggle: true })
        }).then(r => r.json());
        assert.equal(r5.sourceSlot.selectedSource, 'Cam B');

        // Auto-crop by slotId rejects missing slot (404) and empty/hidden slot (400)
        const missingAuto = await fetch(`${base}/api/obs-layout/auto-crop`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ slotId: 'slot-nope' })
        });
        assert.equal(missingAuto.status, 404);
        await fetch(`${base}/api/obs-layout/source-slots/select`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: 'slot-cam', sourceName: '', emptyMode: 'hidden' })
        });
        const emptyAuto = await fetch(`${base}/api/obs-layout/auto-crop`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ slotId: 'slot-cam' })
        });
        assert.equal(emptyAuto.status, 400);
    } finally {
        server.close();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('source states copy-to-scene remaps item IDs/groups/transitions and active-scene triggers follow live Program Scene', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-obs-state-copy-'));
    const svc = createObsLayoutService({ dataDir: dir });
    let currentScene = 'Just Chatting';
    const liveItems = {
        'Just Chatting': [
            { sceneItemId: 10, sourceName: 'Facecam', sceneItemEnabled: true, sceneItemTransform: { positionX: 100, positionY: 100, scaleX: 1, scaleY: 1, sourceWidth: 1920, sourceHeight: 1080, width: 1920, height: 1080, rotation: 0, alignment: 5, boundsType: 'OBS_BOUNDS_NONE', boundsWidth: 0, boundsHeight: 0, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 } }
        ],
        'Gameplay': [
            { sceneItemId: 22, sourceName: 'Facecam', sceneItemEnabled: true, sceneItemTransform: { positionX: 100, positionY: 100, scaleX: 1, scaleY: 1, sourceWidth: 1920, sourceHeight: 1080, width: 1920, height: 1080, rotation: 0, alignment: 5, boundsType: 'OBS_BOUNDS_NONE', boundsWidth: 0, boundsHeight: 0, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 } }
        ],
        'Intermission': [
            { sceneItemId: 30, sourceName: 'Cam Group', isGroup: true, sceneItemEnabled: true, sceneItemTransform: {} }
        ]
    };
    const groupItems = {
        'Cam Group': [
            { sceneItemId: 35, sourceName: 'Facecam', sceneItemEnabled: true, sceneItemTransform: { positionX: 0, positionY: 0, scaleX: 1, scaleY: 1, sourceWidth: 1920, sourceHeight: 1080, width: 1920, height: 1080, rotation: 0, alignment: 5, boundsType: 'OBS_BOUNDS_NONE', boundsWidth: 0, boundsHeight: 0, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 } }
        ]
    };
    const allContainers = { ...liveItems, ...groupItems };
    const obsService = {
        getStatus: () => ({ connected: true, currentProgramScene: currentScene }),
        async callRequest(type, params = {}) {
            if (type === 'GetCurrentProgramScene') return { currentProgramSceneName: currentScene };
            if (type === 'GetSceneList') return { scenes: Object.keys(liveItems).map(sceneName => ({ sceneName })) };
            if (type === 'GetSceneItemList') return { sceneItems: (liveItems[params.sceneName] || []).map(i => ({ ...i })) };
            if (type === 'GetGroupSceneItemList') return { sceneItems: (groupItems[params.sceneName] || []).map(i => ({ ...i })) };
            if (type === 'GetSceneItemTransform') {
                const it = (allContainers[params.sceneName] || []).find(i => i.sceneItemId === params.sceneItemId);
                return { sceneItemTransform: { ...(it?.sceneItemTransform || {}) } };
            }
            if (type === 'GetSceneItemEnabled') {
                const it = (allContainers[params.sceneName] || []).find(i => i.sceneItemId === params.sceneItemId);
                return { sceneItemEnabled: Boolean(it?.sceneItemEnabled) };
            }
            if (type === 'GetSceneItemLocked') return { sceneItemLocked: false };
            if (type === 'SetSceneItemTransform') {
                const it = (allContainers[params.sceneName] || []).find(i => i.sceneItemId === params.sceneItemId);
                if (it) Object.assign(it.sceneItemTransform, params.sceneItemTransform);
                return {};
            }
            if (type === 'SetSceneItemEnabled') {
                const it = (allContainers[params.sceneName] || []).find(i => i.sceneItemId === params.sceneItemId);
                if (it) it.sceneItemEnabled = Boolean(params.sceneItemEnabled);
                return {};
            }
            return {};
        }
    };
    const handler = createObsLayoutRoutes({ obsLayoutService: svc, obsService, isObsLayoutEnabled: () => true });
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (!(await handler(req, res, url, url.pathname))) { res.writeHead(404); res.end(); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        // Create two states on Just Chatting with a specific transition rule between them
        const corner = await fetch(`${base}/api/obs-layout/source-states`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name: 'Corner', sceneName: 'Just Chatting', sceneItemId: 10, sourceName: 'Facecam',
                transform: { positionX: 1200, positionY: 700, scaleX: 0.3, scaleY: 0.3 }, visible: true,
                transitionType: 'cut', durationMs: 0
            })
        }).then(r => r.json());
        const full = await fetch(`${base}/api/obs-layout/source-states`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name: 'Full', sceneName: 'Just Chatting', sceneItemId: 10, sourceName: 'Facecam',
                transform: { positionX: 0, positionY: 0, scaleX: 1, scaleY: 1 }, visible: true,
                transitionType: 'cut', durationMs: 0,
                transitions: [{ fromStateId: corner.sourceState.id, transitionType: 'cut', durationMs: 0 }]
            })
        }).then(r => r.json());

        // 1. Discover matching scenes (including nested group)
        const scenesRes = await fetch(`${base}/api/obs-layout/source-states/scenes-for-source?sourceName=Facecam&excludeScene=Just%20Chatting`).then(r => r.json());
        assert.equal(scenesRes.ok, true);
        assert.deepEqual(
            scenesRes.scenes.map(s => [s.sceneName, s.containerName, s.sceneItemId]),
            [['Gameplay', 'Gameplay', 22], ['Intermission', 'Cam Group', 35]]
        );

        // 2. Copy both states to Gameplay and Intermission
        const copyRes = await fetch(`${base}/api/obs-layout/source-states/copy`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids: [corner.sourceState.id, full.sourceState.id], targetScenes: ['Gameplay', 'Intermission'] })
        }).then(r => r.json());
        assert.equal(copyRes.ok, true);
        assert.equal(copyRes.copied.length, 4);
        assert.equal(copyRes.skipped.length, 0);

        const gpCorner = copyRes.copied.find(s => s.sceneName === 'Gameplay' && s.name === 'Corner');
        const gpFull = copyRes.copied.find(s => s.sceneName === 'Gameplay' && s.name === 'Full');
        const intCorner = copyRes.copied.find(s => s.sceneName === 'Intermission' && s.name === 'Corner');
        assert.equal(gpCorner.sceneItemId, 22);
        assert.equal(intCorner.containerName, 'Cam Group');
        assert.equal(intCorner.sceneItemId, 35);
        // Specific transition rule fromStateId was remapped to Gameplay's Corner ID!
        assert.equal(gpFull.transitions[0].fromStateId, gpCorner.id);

        // Copying again without overwrite skips existing names
        const skipRes = await fetch(`${base}/api/obs-layout/source-states/copy`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids: [corner.sourceState.id], targetScenes: ['Gameplay'], overwrite: false })
        }).then(r => r.json());
        assert.equal(skipRes.copied.length, 0);
        assert.equal(skipRes.skipped.length, 1);

        // Copying with overwrite replaces matching name
        const ovRes = await fetch(`${base}/api/obs-layout/source-states/copy`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids: [corner.sourceState.id], targetScenes: ['Gameplay'], overwrite: true })
        }).then(r => r.json());
        assert.equal(ovRes.copied.length, 1);

        // 3. Status exposes currentSceneName
        currentScene = 'Gameplay';
        const statusRes = await fetch(`${base}/api/obs-layout/source-states/status`).then(r => r.json());
        assert.equal(statusRes.currentSceneName, 'Gameplay');

        // 4. Same-button active-scene apply, toggle, and cycle
        const applyActive = await fetch(`${base}/api/obs-layout/source-states/apply?source=Facecam&name=Corner&scene=active`, { method: 'POST' }).then(r => r.json());
        assert.equal(applyActive.ok, true);
        assert.equal(liveItems['Gameplay'][0].sceneItemTransform.positionX, 1200);
        assert.equal(liveItems['Just Chatting'][0].sceneItemTransform.positionX, 100);

        const toggleActive = await fetch(`${base}/api/obs-layout/source-states/toggle?source=Facecam&nameA=Corner&nameB=Full&scene=active`, { method: 'POST' }).then(r => r.json());
        assert.equal(toggleActive.ok, true);
        assert.equal(liveItems['Gameplay'][0].sceneItemTransform.positionX, 0);

        const cycleActive = await fetch(`${base}/api/obs-layout/source-states/cycle?source=Facecam&dir=next&scene=active`, { method: 'POST' }).then(r => r.json());
        assert.equal(cycleActive.ok, true);
        assert.equal(liveItems['Gameplay'][0].sceneItemTransform.positionX, 1200);

        // Apply across all scenes simultaneously
        const applyAll = await fetch(`${base}/api/obs-layout/source-states/apply?source=Facecam&name=Full&scene=all`, { method: 'POST' }).then(r => r.json());
        assert.equal(applyAll.ok, true);
        assert.equal(applyAll.count, 3);
        assert.equal(applyAll.applied.length, 3);
        assert.equal(liveItems['Just Chatting'][0].sceneItemTransform.positionX, 0);
        assert.equal(liveItems['Gameplay'][0].sceneItemTransform.positionX, 0);
        assert.equal(groupItems['Cam Group'][0].sceneItemTransform.positionX, 0);

        // Cycle across all scenes simultaneously (lockstep from live Program Scene Full -> Corner)
        const cycleAll = await fetch(`${base}/api/obs-layout/source-states/cycle?source=Facecam&dir=next&scene=all`, { method: 'POST' }).then(r => r.json());
        assert.equal(cycleAll.ok, true);
        assert.equal(cycleAll.count, 3);
        assert.equal(liveItems['Just Chatting'][0].sceneItemTransform.positionX, 1200);
        assert.equal(liveItems['Gameplay'][0].sceneItemTransform.positionX, 1200);
        assert.equal(groupItems['Cam Group'][0].sceneItemTransform.positionX, 1200);
    } finally {
        server.close();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('source pool toggle-source disables/enables input across linked slots and skips disabled inputs during cycle', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-obs-pool-disable-'));
    const svc = createObsLayoutService({ dataDir: dir });
    const items = [
        { sceneItemId: 1, sourceName: 'Cam A', sceneItemEnabled: true, sceneItemTransform: { positionX: 960, positionY: 540, alignment: 0, boundsAlignment: 0, boundsType: 'OBS_BOUNDS_SCALE_OUTER', boundsWidth: 1920, boundsHeight: 1080, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 } },
        { sceneItemId: 2, sourceName: 'Cam B', sceneItemEnabled: false, sceneItemTransform: { positionX: 960, positionY: 540, alignment: 0, boundsAlignment: 0, boundsType: 'OBS_BOUNDS_SCALE_OUTER', boundsWidth: 1920, boundsHeight: 1080, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 } },
        { sceneItemId: 3, sourceName: 'Cam C', sceneItemEnabled: false, sceneItemTransform: { positionX: 960, positionY: 540, alignment: 0, boundsAlignment: 0, boundsType: 'OBS_BOUNDS_SCALE_OUTER', boundsWidth: 1920, boundsHeight: 1080, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 } }
    ];
    svc.saveSourcePool({
        id: 'pool-cams', name: 'Cameras', conflictMode: 'swap',
        sources: [
            { sourceName: 'Cam A', fit: 'fill', zoom: 1.2 },
            { sourceName: 'Cam B', fit: 'fit', zoom: 1.5 },
            { sourceName: 'Cam C', fit: 'fill', zoom: 1 }
        ]
    }, 'pool-cams');
    svc.saveSourceSlot({
        id: 'slot-cam', name: 'Main Cam', slotScene: 'Slot: Main Cam', poolId: 'pool-cams',
        width: 1920, height: 1080, selectedSource: 'Cam A',
        sources: [
            { sourceName: 'Cam A', fit: 'fill', zoom: 1.2 },
            { sourceName: 'Cam B', fit: 'fit', zoom: 1.5 },
            { sourceName: 'Cam C', fit: 'fill', zoom: 1 }
        ]
    }, 'slot-cam');
    const obsService = {
        getStatus: () => ({ connected: true, currentProgramScene: 'Main' }),
        async callRequest(type, params = {}) {
            if (type === 'GetSceneItemList') return { sceneItems: items.map(i => ({ ...i })) };
            if (type === 'SetSceneItemEnabled') {
                const it = items.find(i => i.sceneItemId === params.sceneItemId);
                if (it) it.sceneItemEnabled = Boolean(params.sceneItemEnabled);
                return {};
            }
            if (type === 'SetSceneItemTransform') return {};
            return {};
        }
    };
    const handler = createObsLayoutRoutes({ obsLayoutService: svc, obsService, isObsLayoutEnabled: () => true });
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (!(await handler(req, res, url, url.pathname))) { res.writeHead(404); res.end(); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        // Disable Cam B via POST
        const dis = await fetch(`${base}/api/obs-layout/source-pools/toggle-source`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ poolId: 'pool-cams', sourceName: 'Cam B', mode: 'disable' })
        }).then(r => r.json());
        assert.equal(dis.ok, true);
        assert.equal(dis.disabled, true);
        assert.equal(dis.enabled, false);
        // Preserves zoom/fit on Cam B in linked slot
        const slotAfterDis = dis.state.sourceSlots.find(s => s.id === 'slot-cam');
        const camBInSlot = slotAfterDis.sources.find(s => s.sourceName === 'Cam B');
        assert.equal(camBInSlot.disabled, true);
        assert.equal(camBInSlot.zoom, 1.5);
        assert.equal(camBInSlot.fit, 'fit');

        // Cycling next from Cam A skips disabled Cam B and lands on Cam C
        const cyc = await fetch(`${base}/api/obs-layout/source-slots/cycle?id=slot-cam&dir=next`).then(r => r.json());
        assert.equal(cyc.ok, true);
        assert.equal(cyc.sourceSlot.selectedSource, 'Cam C');

        // Re-enable Cam B via GET toggle
        const en = await fetch(`${base}/api/obs-layout/source-pools/toggle-source?poolId=pool-cams&source=Cam%20B`).then(r => r.json());
        assert.equal(en.ok, true);
        assert.equal(en.disabled, false);
        assert.equal(en.enabled, true);

        // Cycling prev from Cam C now lands on re-enabled Cam B
        const cyc2 = await fetch(`${base}/api/obs-layout/source-slots/cycle?id=slot-cam&dir=prev`).then(r => r.json());
        assert.equal(cyc2.ok, true);
        assert.equal(cyc2.sourceSlot.selectedSource, 'Cam B');
    } finally {
        server.close();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('source pool mutually exclusive audio mutes excluded inputs, yields on external unmute, and supports auto-restore on PiP', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-obs-pool-excl-'));
    const svc = createObsLayoutService({ dataDir: dir });
    const muteState = { 'Elgato Audio': true, Music: false };
    const attachedSlotScenes = ['Slot: Capture'];
    const items = [
        { sceneItemId: 1, sourceName: 'Elgato', sceneItemEnabled: true, sceneItemTransform: { positionX: 960, positionY: 540, alignment: 0, boundsAlignment: 0, boundsType: 'OBS_BOUNDS_SCALE_OUTER', boundsWidth: 1920, boundsHeight: 1080, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 } }
    ];
    svc.saveSourcePool({
        id: 'pool-cap', name: 'Captures', conflictMode: 'swap',
        exclusiveAudioSources: ['Music'],
        restoreExclusiveAudio: true,
        sources: [{ sourceName: 'Elgato', fit: 'fill', audioSources: ['Elgato Audio'], audioMode: 'follow' }]
    }, 'pool-cap');
    svc.saveSourceSlot({
        id: 'slot-cap', name: 'Capture Slot', slotScene: 'Slot: Capture', poolId: 'pool-cap',
        width: 1920, height: 1080, selectedSource: 'Elgato', mutedScenes: ['Just Chatting'],
        sources: [{ sourceName: 'Elgato', fit: 'fill', audioSources: ['Elgato Audio'], audioMode: 'follow' }]
    }, 'slot-cap');
    let currentScene = 'Gameplay';
    const obsService = {
        getStatus: () => ({ connected: true, currentProgramScene: currentScene }),
        async callRequest(type, params = {}) {
            if (type === 'GetSceneList') return { scenes: [{ sceneName: 'Gameplay' }, { sceneName: 'Just Chatting' }, { sceneName: 'Intermission' }, ...attachedSlotScenes.map(sceneName => ({ sceneName }))] };
            if (type === 'GetSceneItemList') {
                if (params.sceneName === 'Slot: Capture') return { sceneItems: items.map(i => ({ ...i })) };
                if (params.sceneName === 'Gameplay') return { sceneItems: attachedSlotScenes.map((sourceName, index) => ({ sceneItemId: 10 + index, sourceName, sceneItemEnabled: true })) };
                if (params.sceneName === 'Just Chatting') return { sceneItems: [{ sceneItemId: 11, sourceName: 'Slot: Capture', sceneItemEnabled: true }] };
                return { sceneItems: [] };
            }
            if (type === 'SetSceneItemEnabled' || type === 'SetSceneItemTransform') return {};
            if (type === 'SetInputMute') {
                muteState[params.inputName] = Boolean(params.inputMuted);
                return {};
            }
            return {};
        }
    };
    const handler = createObsLayoutRoutes({ obsLayoutService: svc, obsService, isObsLayoutEnabled: () => true });
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (!(await handler(req, res, url, url.pathname))) { res.writeHead(404); res.end(); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        // 1. Selecting Elgato on Gameplay unmutes Elgato Audio and auto-mutes Music
        const sel = await fetch(`${base}/api/obs-layout/source-slots/select`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: 'slot-cap', sourceName: 'Elgato' })
        }).then(r => r.json());
        assert.equal(sel.ok, true);
        assert.equal(muteState['Elgato Audio'], false);
        assert.equal(muteState.Music, true);

        // 2. Switching to PiP scene (Just Chatting) mutes Elgato Audio and auto-restores Music
        currentScene = 'Just Chatting';
        await handler.syncSlotAudioForScene('Just Chatting');
        assert.equal(muteState['Elgato Audio'], true);
        assert.equal(muteState.Music, false);

        // 3. Back to Gameplay: Elgato Audio unmutes, Music re-mutes
        currentScene = 'Gameplay';
        await handler.syncSlotAudioForScene('Gameplay');
        assert.equal(muteState['Elgato Audio'], false);
        assert.equal(muteState.Music, true);

        // 4. External unmute of Music (e.g. from OBS or Companion) auto-mutes Capture Slot
        await new Promise(r => setTimeout(r, 950));
        muteState.Music = false;
        await handler.handleInputMuteChange({ inputName: 'Music', inputMuted: false });
        assert.equal(svc.getState().sourceSlots[0].audioMuted, true);
        assert.equal(muteState['Elgato Audio'], true);

        // 5. Companion unmute of Capture Slot via /source-slots/audio mode=unmute restores Elgato Audio & mutes Music
        const unmuteRes = await fetch(`${base}/api/obs-layout/source-slots/audio`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: 'slot-cap', mode: 'unmute' })
        }).then(r => r.json());
        assert.equal(unmuteRes.ok, true);
        assert.equal(unmuteRes.sourceSlot.audioMuted, false);
        assert.equal(muteState['Elgato Audio'], false);
        assert.equal(muteState.Music, true);

        // 6. Switching to a scene without Slot: Capture (Intermission) mutes Elgato Audio & restores Music
        currentScene = 'Intermission';
        await handler.syncSlotAudioForScene('Intermission');
        assert.equal(muteState['Elgato Audio'], true);
        assert.equal(muteState.Music, false);

        // 7. Back to Gameplay: muting Elgato Audio directly in OBS restores Music, unmuting Elgato Audio mutes Music
        currentScene = 'Gameplay';
        await handler.syncSlotAudioForScene('Gameplay');
        assert.equal(muteState['Elgato Audio'], false);
        assert.equal(muteState.Music, true);

        await new Promise(r => setTimeout(r, 950));
        muteState['Elgato Audio'] = true;
        await handler.handleInputMuteChange({ inputName: 'Elgato Audio', inputMuted: true });
        assert.equal(svc.getState().sourceSlots[0].audioMuted, true);
        assert.equal(muteState.Music, false);

        await new Promise(r => setTimeout(r, 950));
        muteState['Elgato Audio'] = false;
        await handler.handleInputMuteChange({ inputName: 'Elgato Audio', inputMuted: false });
        assert.equal(svc.getState().sourceSlots[0].audioMuted, false);
        assert.equal(muteState.Music, true);

        // 8. Temporary PiP override: unmuting Elgato Audio on PiP scene keeps Elgato unmuted & mutes Music until scene change
        currentScene = 'Just Chatting';
        await handler.syncSlotAudioForScene('Just Chatting');
        assert.equal(muteState['Elgato Audio'], true);
        assert.equal(muteState.Music, false);

        await new Promise(r => setTimeout(r, 950));
        muteState['Elgato Audio'] = false;
        await handler.handleInputMuteChange({ inputName: 'Elgato Audio', inputMuted: false });
        assert.equal(muteState['Elgato Audio'], false);
        assert.equal(muteState.Music, true);

        // Switching away and back to Just Chatting clears temporary override -> PiP mutes Elgato again
        currentScene = 'Gameplay';
        await handler.syncSlotAudioForScene('Gameplay');
        currentScene = 'Just Chatting';
        await handler.syncSlotAudioForScene('Just Chatting');
        assert.equal(muteState['Elgato Audio'], true);
        assert.equal(muteState.Music, false);

        // Deleting an active pool restores the excluded input and clears its slot reference.
        currentScene = 'Gameplay';
        await handler.syncSlotAudioForScene('Gameplay');
        assert.equal(muteState.Music, true);
        const deletedPool = await fetch(`${base}/api/obs-layout/source-pools/pool-cap`, { method: 'DELETE' }).then(r => r.json());
        assert.equal(deletedPool.ok, true);
        assert.equal(muteState.Music, false);
        assert.equal(svc.getState().sourcePools.some(pool => pool.id === 'pool-cap'), false);
        assert.equal(svc.getState().sourceSlots[0].poolId, null);

        svc.saveSourcePool({
            id: 'pool-no-restore', name: 'No Restore Pool',
            exclusiveAudioSources: ['Music'], restoreExclusiveAudio: false,
            sources: [{ sourceName: 'Elgato', audioSources: ['Elgato Audio'], audioMode: 'follow' }]
        }, 'pool-no-restore');
        svc.saveSourceSlot({
            id: 'slot-no-restore', name: 'No Restore Slot', slotScene: 'Slot: No Restore',
            poolId: 'pool-no-restore', selectedSource: 'Elgato',
            sources: [{ sourceName: 'Elgato', audioSources: ['Elgato Audio'], audioMode: 'follow' }]
        }, 'slot-no-restore');
        attachedSlotScenes.push('Slot: No Restore');
        await handler.syncSlotAudioForScene('Gameplay');
        assert.equal(muteState.Music, true);
        const deletedNoRestorePool = await fetch(`${base}/api/obs-layout/source-pools/pool-no-restore`, { method: 'DELETE' }).then(r => r.json());
        assert.equal(deletedNoRestorePool.ok, true);
        assert.equal(muteState.Music, true, 'restoreExclusiveAudio=false must not unmute when the pool is deleted');
    } finally {
        server.close();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('standalone scene audio rules mute, unmute, restore on exit, and respect enabled flag', () => {
    const { normalizeSceneAudioRule, computeAudioMutePlan } = require('../server/services/obs-source-slots');
    const rule = normalizeSceneAudioRule({
        name: 'App Capture (Safari)',
        scenes: ['App Capture', 'App Capture'],
        muteSources: ['Music'],
        unmuteSources: ['Safari Audio'],
        restoreOnExit: true
    });
    assert.deepEqual(rule.scenes, ['App Capture']);
    assert.equal(rule.enabled, true);

    const activePlan = computeAudioMutePlan([], {
        currentScene: 'App Capture',
        sceneAudioRules: [rule],
        autoMutedExclusive: new Set(),
        autoUnmutedExclusive: new Set()
    });
    assert.deepEqual(activePlan, [
        { inputName: 'Safari Audio', muted: false, sceneRule: rule.id },
        { inputName: 'Music', muted: true, exclusive: true }
    ]);

    // Unmute overrides a muted Slot Follow input
    const overridePlan = computeAudioMutePlan([{
        id: 'slot-1',
        slotScene: 'Slot: Main',
        selectedSource: 'Other',
        sources: [{ sourceName: 'Safari', audioMode: 'follow', audioSources: ['Safari Audio'] }]
    }], {
        currentScene: 'App Capture',
        sceneAudioRules: [rule],
        autoMutedExclusive: new Set(),
        autoUnmutedExclusive: new Set()
    });
    assert.deepEqual(overridePlan.find(e => e.inputName === 'Safari Audio'), {
        inputName: 'Safari Audio',
        muted: false,
        sceneRule: rule.id
    });

    // Leaving scene restores both muted Music (unmute) and auto-unmuted Safari Audio (mute)
    const exitPlan = computeAudioMutePlan([], {
        currentScene: 'Just Chatting',
        sceneAudioRules: [rule],
        autoMutedExclusive: new Set(['Music']),
        autoUnmutedExclusive: new Set(['Safari Audio'])
    });
    assert.deepEqual(exitPlan, [
        { inputName: 'Music', muted: false, exclusiveRestore: true },
        { inputName: 'Safari Audio', muted: true, sceneRuleRestore: true }
    ]);

    const disabledPlan = computeAudioMutePlan([], {
        currentScene: 'App Capture',
        sceneAudioRules: [{ ...rule, enabled: false }],
        autoMutedExclusive: new Set(['Music']),
        autoUnmutedExclusive: new Set(['Safari Audio'])
    });
    assert.deepEqual(disabledPlan, [
        { inputName: 'Music', muted: false, exclusiveRestore: true },
        { inputName: 'Safari Audio', muted: true, sceneRuleRestore: true }
    ]);

    const noRestorePlan = computeAudioMutePlan([], {
        currentScene: 'Just Chatting',
        sceneAudioRules: [{ ...rule, restoreOnExit: false }],
        pools: [{ id: 'pool-no-restore', exclusiveAudioSources: ['Pool Music'], restoreExclusiveAudio: false }],
        autoMutedExclusive: new Set(['Music', 'Pool Music']),
        autoUnmutedExclusive: new Set(['Safari Audio'])
    });
    assert.deepEqual(noRestorePlan, [], 'restoreOnExit=false and restoreExclusiveAudio=false leave prior automation effects alone');

    const activeMuteWins = computeAudioMutePlan([{
        id: 'slot-live',
        slotScene: 'Slot: Live',
        poolId: 'pool-live',
        selectedSource: 'Camera',
        sources: [{ sourceName: 'Camera', audioMode: 'follow', audioSources: ['Music'] }]
    }], {
        currentScene: 'App Capture',
        sceneAudioRules: [
            { ...rule, id: 'unmute-music', muteSources: [], unmuteSources: ['Music'] },
            { ...rule, id: 'mute-music', muteSources: ['Music'], unmuteSources: [] }
        ],
        pools: [{ id: 'pool-live', exclusiveAudioSources: ['Music'], restoreExclusiveAudio: true }],
        autoMutedExclusive: new Set(),
        autoUnmutedExclusive: new Set()
    });
    assert.deepEqual(activeMuteWins, [{ inputName: 'Music', muted: true, exclusive: true }],
        'active pool or scene-rule mute requirements override linked audio and every active unmute rule');

    const activePoolMuteWins = computeAudioMutePlan([{
        id: 'slot-live',
        slotScene: 'Slot: Live',
        poolId: 'pool-live',
        selectedSource: 'Camera',
        sources: [{ sourceName: 'Camera', audioMode: 'follow', audioSources: ['Music'] }]
    }], {
        currentScene: 'Gameplay',
        pools: [{ id: 'pool-live', exclusiveAudioSources: ['Music'], restoreExclusiveAudio: true }],
        autoMutedExclusive: new Set(),
        autoUnmutedExclusive: new Set()
    });
    assert.deepEqual(activePoolMuteWins, [{ inputName: 'Music', muted: true, exclusive: true }],
        'an active pool exclusivity rule overrides a linked slot that would otherwise unmute the same input');

    const restoreStillBlocked = computeAudioMutePlan([], {
        currentScene: 'App Capture',
        sceneAudioRules: [
            { ...rule, id: 'old-rule', scenes: ['Old Scene'], muteSources: [], unmuteSources: ['Music'] },
            { ...rule, id: 'active-mute', scenes: ['App Capture'], muteSources: ['Music'], unmuteSources: [] }
        ],
        autoMutedExclusive: new Set(),
        autoUnmutedExclusive: new Set(['Music'])
    });
    assert.deepEqual(restoreStillBlocked, [{ inputName: 'Music', muted: true, exclusive: true }],
        'an active rule mute blocks a pending restore from another rule');

    const poolRestoreStillBlocked = computeAudioMutePlan([{
        id: 'slot-live',
        slotScene: 'Slot: Live',
        poolId: 'pool-active',
        selectedSource: 'Camera',
        sources: [{ sourceName: 'Camera', audioMode: 'follow', audioSources: ['Music'] }]
    }], {
        currentScene: 'Gameplay',
        pools: [
            { id: 'pool-deleted', exclusiveAudioSources: ['Music'], restoreExclusiveAudio: true },
            { id: 'pool-active', exclusiveAudioSources: ['Music'], restoreExclusiveAudio: true }
        ],
        autoMutedExclusive: new Set(['Music']),
        autoUnmutedExclusive: new Set()
    });
    assert.deepEqual(poolRestoreStillBlocked, [{ inputName: 'Music', muted: true, exclusive: true }],
        'a restore pending for one pool cannot unmute an input still required by another active pool');
});

test('scene audio rule disable and delete restore active rule effects through the API', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-scene-audio-cleanup-'));
    const svc = createObsLayoutService({ dataDir: dir });
    const muteState = { Music: false };
    const writes = [];
    const obsService = {
        getStatus: () => ({ connected: true, currentProgramScene: 'App Capture' }),
        async callRequest(type, params = {}) {
            if (type === 'GetSceneList') return { scenes: [{ sceneName: 'App Capture' }] };
            if (type === 'GetSceneItemList') return { sceneItems: [] };
            if (type === 'SetInputMute') {
                writes.push({ ...params });
                muteState[params.inputName] = Boolean(params.inputMuted);
            }
            return {};
        }
    };
    const handler = createObsLayoutRoutes({ obsLayoutService: svc, obsService, isObsLayoutEnabled: () => true });
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (!(await handler(req, res, url, url.pathname))) { res.writeHead(404); res.end(); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        const created = await fetch(`${base}/api/obs-layout/scene-audio-rules`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                id: 'app-audio', name: 'App Capture', scenes: ['App Capture'],
                muteSources: ['Music'], unmuteSources: [], restoreOnExit: true
            })
        }).then(r => r.json());
        assert.equal(created.ok, true);
        assert.equal(muteState.Music, true);

        const disabled = await fetch(`${base}/api/obs-layout/scene-audio-rules/toggle`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: 'app-audio', mode: 'disable' })
        }).then(r => r.json());
        assert.equal(disabled.ok, true);
        assert.equal(muteState.Music, false, 'disabling restores the active rule effect');
        assert.equal(disabled.audioChanges.some(change => change.sceneRuleRestore || change.exclusiveRestore), true);

        await fetch(`${base}/api/obs-layout/scene-audio-rules/toggle`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: 'app-audio', mode: 'enable' })
        });
        assert.equal(muteState.Music, true);
        const deleted = await fetch(`${base}/api/obs-layout/scene-audio-rules?id=app-audio`, { method: 'DELETE' }).then(r => r.json());
        assert.equal(deleted.ok, true);
        assert.equal(muteState.Music, false, 'deleting restores the active rule effect');
        assert.ok(writes.some(write => write.inputName === 'Music' && write.inputMuted === false));

        const noRestore = await fetch(`${base}/api/obs-layout/scene-audio-rules`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                id: 'no-restore', name: 'No Restore', scenes: ['App Capture'],
                muteSources: ['Music'], unmuteSources: [], restoreOnExit: false
            })
        }).then(r => r.json());
        assert.equal(noRestore.ok, true);
        assert.equal(muteState.Music, true);
        writes.length = 0;
        const noRestoreDisabled = await fetch(`${base}/api/obs-layout/scene-audio-rules/toggle`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: 'no-restore', mode: 'disable' })
        }).then(r => r.json());
        assert.equal(noRestoreDisabled.ok, true);
        assert.equal(muteState.Music, true, 'restoreOnExit=false must not unmute on disable');
        assert.equal(writes.length, 0);
    } finally {
        await new Promise(resolve => server.close(resolve));
        svc.dispose();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('browser source resolution reflow: normalizeBrowserSize, transform, saved layouts, and source states', async () => {
    const http = require('http');
    const { normalizeBrowserSize, matchesState } = require('../shared/obs-layout-state.cjs');
    assert.deepEqual(normalizeBrowserSize({ width: 640.4, height: 360.6 }), { width: 640, height: 361 });
    assert.deepEqual(normalizeBrowserSize({ width: 9999, height: 1080 }), { width: 8192, height: 1080 });
    assert.equal(normalizeBrowserSize({ width: 12, height: 1080 }), null);
    assert.equal(normalizeBrowserSize(null), null);

    const sampleState = {
        applyMask: { transform: false, crop: false, visible: false, aspect: false, border: false, browserSize: true },
        transform: {},
        visible: true,
        browserSize: { width: 800, height: 120 }
    };
    assert.equal(matchesState(sampleState, {}, true, { browserSize: { width: 800, height: 120 } }), true);
    assert.equal(matchesState(sampleState, {}, true, { browserSize: { width: 801, height: 119 } }), true);
    assert.equal(matchesState(sampleState, {}, true, { browserSize: { width: 1920, height: 1080 } }), false);
    assert.equal(matchesState(sampleState, { sourceWidth: 800, sourceHeight: 120 }, true, null), true);

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-browser-reflow-'));
    const svc = createObsLayoutService({ dataDir: dir });
    const calls = [];
    const inputSettings = { 'Ticker Browser': { width: 1920, height: 1080, url: 'http://localhost:3000/overlays/display.html?id=1' } };
    const sceneItems = [{
        sceneItemId: 42,
        sourceName: 'Ticker Browser',
        inputKind: 'browser_source',
        sourceUuid: 'uuid-browser-42',
        sceneItemEnabled: true,
        sceneItemTransform: {
            positionX: 0, positionY: 0, scaleX: 1, scaleY: 1, rotation: 0, alignment: 5,
            boundsType: 'OBS_BOUNDS_NONE', boundsAlignment: 0, boundsWidth: 0, boundsHeight: 0,
            cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0,
            sourceWidth: 1920, sourceHeight: 1080, width: 1920, height: 1080
        }
    }];
    const obsService = {
        getStatus: () => ({ connected: true }),
        async callRequest(type, params = {}) {
            calls.push({ type, params });
            if (type === 'GetCurrentProgramScene') return { currentProgramSceneName: 'Main' };
            if (type === 'GetSceneItemList') return { sceneItems };
            if (type === 'GetSceneItemTransform') {
                const it = sceneItems.find(i => i.sceneItemId === params.sceneItemId);
                return { sceneItemTransform: { ...it.sceneItemTransform } };
            }
            if (type === 'GetSceneItemEnabled') {
                const it = sceneItems.find(i => i.sceneItemId === params.sceneItemId);
                return { sceneItemEnabled: it.sceneItemEnabled };
            }
            if (type === 'GetInputSettings') {
                return { inputSettings: { ...(inputSettings[params.inputName] || {}) } };
            }
            if (type === 'SetInputSettings') {
                const cur = inputSettings[params.inputName] || {};
                inputSettings[params.inputName] = params.overlay ? { ...cur, ...params.inputSettings } : { ...params.inputSettings };
                const it = sceneItems.find(i => i.sourceName === params.inputName);
                if (it && params.inputSettings?.width) it.sceneItemTransform.sourceWidth = params.inputSettings.width;
                if (it && params.inputSettings?.height) it.sceneItemTransform.sourceHeight = params.inputSettings.height;
                return {};
            }
            if (type === 'SetSceneItemTransform') {
                const it = sceneItems.find(i => i.sceneItemId === params.sceneItemId);
                if (it) Object.assign(it.sceneItemTransform, params.sceneItemTransform);
                return {};
            }
            return {};
        }
    };
    const handler = createObsLayoutRoutes({ obsLayoutService: svc, obsService, isObsLayoutEnabled: () => true });
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (!(await handler(req, res, url, url.pathname))) { res.writeHead(404); res.end(); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        // 1. Live transform with browserSize updates SetInputSettings before SetSceneItemTransform
        const txRes = await fetch(`${base}/api/obs-layout/transform`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                sceneName: 'Main', sceneItemId: 42, sourceName: 'Ticker Browser',
                browserSize: { width: 800, height: 120 },
                transform: { positionX: 100, positionY: 900, scaleX: 1, scaleY: 1, boundsType: 'OBS_BOUNDS_NONE' }
            })
        }).then(r => r.json());
        assert.equal(txRes.ok, true);
        const setIdx = calls.findIndex(c => c.type === 'SetInputSettings' && c.params.inputName === 'Ticker Browser');
        const txIdx = calls.findIndex(c => c.type === 'SetSceneItemTransform' && c.params.sceneItemId === 42);
        assert.ok(setIdx >= 0 && txIdx > setIdx, 'SetInputSettings must run before SetSceneItemTransform');
        assert.deepEqual(calls[setIdx].params, {
            inputName: 'Ticker Browser',
            inputSettings: { width: 800, height: 120 },
            overlay: true
        });
        assert.equal(inputSettings['Ticker Browser'].url, 'http://localhost:3000/overlays/display.html?id=1', 'overlay:true preserves existing URL');

        calls.length = 0;
        const unnamedBrowserSize = await fetch(`${base}/api/obs-layout/transform`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                sceneName: 'Main', containerName: 'Main', sceneItemId: 42,
                browserSize: { width: 900, height: 160 }
            })
        }).then(r => r.json());
        assert.equal(unnamedBrowserSize.ok, true, 'sceneItemId resolves the Browser Source when sourceName is omitted');
        assert.equal(inputSettings['Ticker Browser'].width, 900);
        assert.equal(inputSettings['Ticker Browser'].height, 160);

        // 2. Saved Layout persists browserSize and applies it via layouts/apply
        const savedLayout = await fetch(`${base}/api/obs-layout/layouts`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                id: 'layout-sidebar', name: 'Sidebar Mode', sceneName: 'Main', durationMs: 0, transitionType: 'cut',
                items: [{
                    sourceName: 'Ticker Browser', sceneItemId: 42, containerName: 'Main', visible: true,
                    browserSize: { width: 420, height: 960 },
                    transform: { positionX: 1480, positionY: 60, scaleX: 1, scaleY: 1, boundsType: 'OBS_BOUNDS_NONE' }
                }]
            })
        }).then(r => r.json());
        assert.equal(savedLayout.ok, true);
        assert.deepEqual(savedLayout.layout.items[0].browserSize, { width: 420, height: 960 });
        svc.reload();
        assert.deepEqual(svc.getState().layouts[0].items[0].browserSize, { width: 420, height: 960 });

        calls.length = 0;
        const applyLayout = await fetch(`${base}/api/obs-layout/layouts/apply`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: 'layout-sidebar' })
        }).then(r => r.json());
        assert.equal(applyLayout.ok, true);
        assert.equal(inputSettings['Ticker Browser'].width, 420);
        assert.equal(inputSettings['Ticker Browser'].height, 960);
        assert.equal(sceneItems[0].sceneItemTransform.positionX, 1480);

        // 3. Source State persists applyMask.browserSize + browserSize, observes via status, and applies cleanly
        const stSave = await fetch(`${base}/api/obs-layout/source-states`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name: 'Wide Banner', sceneName: 'Main', containerName: 'Main', sceneItemId: 42, sourceName: 'Ticker Browser',
                applyMask: { transform: true, crop: false, visible: false, aspect: false, border: false, browserSize: true },
                browserSize: { width: 1600, height: 140 },
                transform: { positionX: 160, positionY: 920, scaleX: 1, scaleY: 1, boundsType: 'OBS_BOUNDS_NONE' },
                durationMs: 0, transitionType: 'cut'
            })
        }).then(r => r.json());
        assert.equal(stSave.ok, true);
        assert.equal(stSave.sourceState.applyMask.browserSize, true);
        assert.deepEqual(stSave.sourceState.browserSize, { width: 1600, height: 140 });

        const statusBefore = await fetch(`${base}/api/obs-layout/source-states/status`).then(r => r.json());
        assert.equal(statusBefore.items[0].status, 'modified', 'different browserSize must not match as active');

        const stApply = await fetch(`${base}/api/obs-layout/source-states/apply`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: stSave.sourceState.id })
        }).then(r => r.json());
        assert.equal(stApply.ok, true);
        assert.equal(inputSettings['Ticker Browser'].width, 1600);
        assert.equal(inputSettings['Ticker Browser'].height, 140);

        const statusAfter = await fetch(`${base}/api/obs-layout/source-states/status`).then(r => r.json());
        assert.equal(statusAfter.items[0].status, 'active', 'matching browserSize + transform reports active');
        assert.deepEqual(statusAfter.items[0].activeStateIds, [stSave.sourceState.id]);
    } finally {
        server.close();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('hiding a bordered source slot fades border and source in lockstep before disabling child, and cancels cleanly on rapid re-show', async () => {
    const http = require('http');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-slot-hide-sync-'));
    const obsLayoutService = createObsLayoutService({ dataDir: dir });
    const { createObsBordersService } = require('../server/services/obs-borders');
    const obsBordersService = createObsBordersService({ dataDir: dir });

    obsLayoutService.saveSourceSlot({
        id: 'slot-cam',
        name: 'Main Cam',
        slotScene: 'Slot: Main Cam',
        selectedSource: 'Cam A',
        sources: [{ sourceName: 'Cam A', fit: 'fill', audioSources: ['Cam Mic'], audioMode: 'follow' }]
    });
    obsBordersService.setSourceAssignment({ sourceName: 'Frame: Main Cam [neon]', profileId: 'dual-gradient' });
    const wrapperChain = ['Frame: Main Cam [neon]', ...Array.from({ length: 14 }, (_, index) => `Frame: Nested ${index + 1}`)];
    for (let index = 0; index < wrapperChain.length; index++) {
        obsBordersService.registerFrameSlotWrapper(wrapperChain[index], wrapperChain[index + 1] || 'Slot: Main Cam');
    }
    for (let index = 1; index <= 8; index++) {
        const wrapper = `Frame: Unrelated ${index}`;
        obsBordersService.setSourceAssignment({ sourceName: wrapper, profileId: 'dual-gradient' });
        obsBordersService.registerFrameSlotWrapper(wrapper, `Slot: Unrelated ${index}`);
    }

    // Verify frameSlotWrappers survives reload
    const reloadedBorders = createObsBordersService({ dataDir: dir });
    assert.equal(reloadedBorders.getState().frameSlotWrappers['Frame: Main Cam [neon]'], 'Frame: Nested 1');

    const wrapperScenes = wrapperChain.map((wrapper, index) => [wrapper, [{
        sceneItemId: 10 + index,
        sourceName: wrapperChain[index + 1] || 'Slot: Main Cam',
        sceneItemEnabled: true,
        sceneItemTransform: {}
    }]]);
    const scenes = new Map([
        ['Slot: Main Cam', [
            { sceneItemId: 1, sourceName: 'Cam A', sceneItemEnabled: true, sceneItemTransform: { boundsType: 'OBS_BOUNDS_SCALE_OUTER', boundsWidth: 1920, boundsHeight: 1080, positionX: 0, positionY: 0 } },
            { sceneItemId: 2, sourceName: 'Cam Mic', sceneItemEnabled: true, sceneItemTransform: {} }
        ]],
        ...wrapperScenes
    ]);
    const events = [];
    const obsService = {
        getStatus: () => ({ connected: true, currentProgramScene: 'Gameplay' }),
        async callRequest(type, params = {}) {
            events.push({ type, params, t: Date.now() });
            if (type === 'GetSceneItemList') return { sceneItems: scenes.get(params.sceneName) || [] };
            if (type === 'GetSceneItemTransform') {
                const it = (scenes.get(params.sceneName) || []).find(i => i.sceneItemId === params.sceneItemId);
                return { sceneItemTransform: { ...(it?.sceneItemTransform || {}) } };
            }
            if (type === 'SetSceneItemTransform') {
                const it = (scenes.get(params.sceneName) || []).find(i => i.sceneItemId === params.sceneItemId);
                if (it) it.sceneItemTransform = { ...(it.sceneItemTransform || {}), ...(params.sceneItemTransform || {}) };
                return {};
            }
            if (type === 'SetSceneItemEnabled') {
                const it = (scenes.get(params.sceneName) || []).find(i => i.sceneItemId === params.sceneItemId);
                if (it) it.sceneItemEnabled = Boolean(params.sceneItemEnabled);
                return {};
            }
            if (type === 'SetSourceFilterSettings' || type === 'SetInputMute') return {};
            return {};
        }
    };
    const handler = createObsLayoutRoutes({ obsLayoutService, obsService, obsBordersService, isObsLayoutEnabled: () => true });
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (!(await handler(req, res, url, url.pathname))) { res.writeHead(404); res.end(); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        // 1. Hide bordered slot: border nudge + audio mute MUST happen BEFORE Cam A is disabled (~330ms later)
        const hideRes = await fetch(`${base}/api/obs-layout/source-slots/select?id=slot-cam&sourceName=`).then(r => r.json());
        assert.equal(hideRes.ok, true);
        const nudgeIdx = events.findIndex(e => e.type === 'SetSourceFilterSettings' && e.params.sourceName === 'Frame: Main Cam [neon]');
        const nudgedFrames = events.filter(e => e.type === 'SetSourceFilterSettings').map(e => e.params.sourceName);
        const muteIdx = events.findIndex(e => e.type === 'SetInputMute' && e.params.inputName === 'Cam Mic' && e.params.inputMuted === true);
        const disableCamIdx = events.findIndex(e => e.type === 'SetSceneItemEnabled' && e.params.sceneItemId === 1 && e.params.sceneItemEnabled === false);
        assert.ok(nudgeIdx >= 0, 'StreamPulse Border must be nudged on Frame wrapper');
        assert.deepEqual(nudgedFrames, ['Frame: Main Cam [neon]'], 'Hidden transition only nudges the wrapper containing the changed slot');
        assert.ok(muteIdx >= 0, 'linked follow audio must mute');
        assert.ok(disableCamIdx > nudgeIdx, 'video child must stay enabled until after StreamPulse Border starts fading');
        assert.ok(events[disableCamIdx].t - events[nudgeIdx].t >= 250, 'video child disable waits for the 300ms border fade');
        assert.equal(scenes.get('Slot: Main Cam').find(i => i.sceneItemId === 1).sceneItemEnabled, false);

        // 2. Register active borders throughout a deep wrapper chain; every affected filter is nudged.
        events.length = 0;
        for (const wrapper of wrapperChain.slice(1)) {
            obsBordersService.setSourceAssignment({ sourceName: wrapper, profileId: 'dual-gradient' });
        }
        const showRes = await fetch(`${base}/api/obs-layout/source-slots/select?id=slot-cam&sourceName=${encodeURIComponent('Cam A')}`).then(r => r.json());
        assert.equal(showRes.ok, true);
        const enableCamIdx = events.findIndex(e => e.type === 'SetSceneItemEnabled' && e.params.sceneItemId === 1 && e.params.sceneItemEnabled === true);
        const showNudgeIdx = events.findIndex(e => e.type === 'SetSourceFilterSettings' && e.params.sourceName === 'Frame: Main Cam [neon]');
        assert.deepEqual(
            events.filter(e => e.type === 'SetSourceFilterSettings').map(e => e.params.sourceName).sort(),
            wrapperChain.slice().sort(),
            'every active border wrapper containing the changed slot is nudged, regardless of chain depth'
        );
        assert.ok(enableCamIdx >= 0 && showNudgeIdx > enableCamIdx, 're-show enables video child before nudging border fade-in');

        // 3. Rapid toggle: start hiding, then re-select Cam A 60ms later -> Cam A stays enabled!
        events.length = 0;
        const hidePromise = fetch(`${base}/api/obs-layout/source-slots/select?id=slot-cam&sourceName=`).then(r => r.json());
        await new Promise(r => setTimeout(r, 60));
        const reshowRes = await fetch(`${base}/api/obs-layout/source-slots/select?id=slot-cam&sourceName=${encodeURIComponent('Cam A')}`).then(r => r.json());
        await hidePromise;
        assert.equal(reshowRes.ok, true);
        assert.equal(scenes.get('Slot: Main Cam').find(i => i.sceneItemId === 1).sceneItemEnabled, true, 'cancelled hide must never disable re-selected source');

        obsLayoutService.saveLayout({
            id: 'layout-stale-slot',
            name: 'Stale Slot',
            sceneName: 'Gameplay',
            slotSelections: [
                { slotId: 'slot-cam', sourceName: '' },
                { slotId: 'deleted-slot', sourceName: '' }
            ],
            items: []
        });
        events.length = 0;
        const staleRecall = await fetch(`${base}/api/obs-layout/layouts/apply?id=layout-stale-slot`).then(r => r.json());
        assert.equal(staleRecall.ok, undefined);
        assert.match(staleRecall.error, /missing source slot/);
        assert.equal(obsLayoutService.getState().sourceSlots.find(s => s.id === 'slot-cam').selectedSource, 'Cam A');
        assert.equal(events.some(e => e.type === 'SetSceneItemEnabled' || e.type === 'SetSourceFilterSettings'), false,
            'invalid recalled references are rejected before any slot or border writes');

        const invalidLayoutSelections = [
            [{ slotId: 'missing-slot', sourceName: '' }],
            [{ slotId: 'slot-cam', sourceName: 'Not In Slot' }],
            [{ slotId: 'slot-cam', sourceName: '' }, { slotId: 'slot-cam', sourceName: 'Cam A' }],
            [{ slotId: 'slot-cam' }]
        ];
        for (const [index, slotSelections] of invalidLayoutSelections.entries()) {
            const id = `invalid-layout-selection-${index}`;
            const response = await fetch(`${base}/api/obs-layout/layouts`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id, name: id, sceneName: 'Gameplay', slotSelections, items: [] })
            }).then(r => r.json());
            assert.equal(response.ok, undefined, `invalid slot selections should be rejected: ${JSON.stringify(slotSelections)}`);
            assert.equal(obsLayoutService.getState().layouts.some(layout => layout.id === id), false,
                'invalid layout references must not be persisted');
        }
        for (const [index, invalidBody] of [
            { sceneName: 'Gameplay', items: [{ sceneItemId: 55 }] },
            { sceneName: '', items: [{ sourceName: 'Frame: Main Cam [neon]' }] }
        ].entries()) {
            const id = `invalid-layout-item-${index}`;
            const response = await fetch(`${base}/api/obs-layout/layouts`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id, name: id, ...invalidBody })
            }).then(r => r.json());
            assert.equal(response.ok, undefined, 'structurally invalid saved-layout references should be rejected');
            assert.equal(obsLayoutService.getState().layouts.some(layout => layout.id === id), false,
                'structurally invalid saved layouts must not be persisted');
        }

        // 4. Preflight every referenced slot scene before persisting any selection or writing to OBS.
        obsLayoutService.saveSourceSlot({
            id: 'slot-other', name: 'Other Slot', slotScene: 'Slot: Other',
            selectedSource: 'Other A',
            sources: [{ sourceName: 'Other A' }, { sourceName: 'Other B' }]
        });
        scenes.set('Slot: Other', [
            { sceneItemId: 31, sourceName: 'Other A', sceneItemEnabled: true, sceneItemTransform: {} }
        ]);
        obsLayoutService.saveLayout({
            id: 'layout-missing-slot-input',
            name: 'Missing Slot Input',
            sceneName: 'Gameplay',
            slotSelections: [
                { slotId: 'slot-cam', sourceName: '' },
                { slotId: 'slot-other', sourceName: 'Other B' }
            ],
            items: []
        });
        events.length = 0;
        const missingSlotInput = await fetch(`${base}/api/obs-layout/layouts/apply?id=layout-missing-slot-input`).then(r => r.json());
        assert.match(missingSlotInput.error, /missing: Other B/);
        assert.equal(obsLayoutService.getState().sourceSlots.find(s => s.id === 'slot-cam').selectedSource, 'Cam A');
        assert.equal(events.some(e => ['SetSceneItemEnabled', 'SetSceneItemTransform', 'SetSourceFilterSettings'].includes(e.type)), false,
            'a missing scene input in a later slot must abort before earlier selections write');

        // 5. A stale scene-item reference must also abort before valid slot selections persist.
        scenes.set('Gameplay', [{
            sceneItemId: 55, sourceName: 'Frame: Main Cam [neon]', sceneItemEnabled: true, sceneItemTransform: {}
        }]);
        obsLayoutService.saveLayout({
            id: 'layout-stale-item',
            name: 'Stale Item',
            sceneName: 'Gameplay',
            slotSelections: [{ slotId: 'slot-cam', sourceName: '' }],
            items: [{ sourceName: 'Frame: Main Cam [neon]', sceneItemId: 999, containerName: 'Gameplay', visible: false }]
        });
        events.length = 0;
        const staleItem = await fetch(`${base}/api/obs-layout/layouts/apply?id=layout-stale-item`).then(r => r.json());
        assert.match(staleItem.error, /missing or ambiguous/);
        assert.equal(obsLayoutService.getState().sourceSlots.find(s => s.id === 'slot-cam').selectedSource, 'Cam A');
        assert.equal(events.some(e => ['SetSceneItemEnabled', 'SetSceneItemTransform', 'SetSourceFilterSettings'].includes(e.type)), false,
            'stale layout items must be rejected before slot selection persistence or OBS writes');

        // 6. Layout with recallSlots: false (or ?skipSlots=1) moves items without changing Source Slots or audio
        const layoutNoSlots = obsLayoutService.saveLayout({
            id: 'layout-move-only',
            name: 'Move Only',
            sceneName: 'Gameplay',
            recallSlots: false,
            slotSelections: [{ slotId: 'slot-cam', sourceName: '' }],
            items: [{
                sourceName: 'Frame: Main Cam [neon]',
                sceneItemId: 10,
                containerName: 'Gameplay',
                visible: true,
                transform: { positionX: 250, positionY: 120, scaleX: 1, scaleY: 1 }
            }],
            durationMs: 0,
            transitionType: 'cut'
        });
        assert.equal(layoutNoSlots.layout.recallSlots, false);
        scenes.set('Gameplay', [{
            sceneItemId: 10,
            sourceName: 'Frame: Main Cam [neon]',
            sceneItemEnabled: true,
            sceneItemTransform: { positionX: 0, positionY: 0, scaleX: 1, scaleY: 1, boundsType: 'OBS_BOUNDS_NONE' }
        }]);
        events.length = 0;
        const applyMoveOnly = await fetch(`${base}/api/obs-layout/layouts/apply`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: 'layout-move-only' })
        }).then(r => r.json());
        assert.equal(applyMoveOnly.ok, true);
        assert.equal(obsLayoutService.getState().sourceSlots.find(s => s.id === 'slot-cam').selectedSource, 'Cam A', 'recallSlots:false must leave Source Slot selection untouched');
        assert.equal(scenes.get('Slot: Main Cam').find(i => i.sceneItemId === 1).sceneItemEnabled, true);
        assert.equal(events.some(e => e.type === 'SetInputMute'), false, 'recallSlots:false must not rewrite slot audio mutes');

        // Also verify ?skipSlots=1 overrides a layout with recallSlots: true
        obsLayoutService.saveLayout({
            ...layoutNoSlots.layout,
            id: 'layout-with-slots',
            recallSlots: true,
            slotSelections: [{ slotId: 'slot-cam', sourceName: '' }]
        });
        const applySkipped = await fetch(`${base}/api/obs-layout/layouts/apply?id=layout-with-slots&skipSlots=1`).then(r => r.json());
        assert.equal(applySkipped.ok, true);
        assert.equal(obsLayoutService.getState().sourceSlots.find(s => s.id === 'slot-cam').selectedSource, 'Cam A', 'skipSlots=1 leaves Source Slots untouched');
    } finally {
        server.close();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
