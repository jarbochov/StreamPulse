'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { normalizeCustomOverlay } = require('../server/services/overlays');

const badgeSource = fs.readFileSync(path.join(__dirname, '../public/js/displays/badge-model.js'), 'utf8').replace(/^export /gm, '').replace('function defaultImageGroupConfig(', 'function badgeDefaults(');
const stateSource = badgeSource + fs.readFileSync(path.join(__dirname, '../public/js/editor/editor-state.js'), 'utf8').replace(/^export \{[^\n]*from[^\n]*\n/gm, '').replace(/^import[^\n]*\n/gm, '').replace(/^export /gm, '');
const mainSource = fs.readFileSync(path.join(__dirname, '../public/js/editor/editor-main.js'), 'utf8');
const saveSource = mainSource.slice(mainSource.indexOf('function applyServerOverlay('), mainSource.indexOf('// ---- OBS WebSocket Bridge')).replace(/^export /gm, '');

test('Asset Library uploads cannot select a new picker target or overwrite a newer upload', async () => {
    const source = mainSource.slice(mainSource.indexOf("    $('asset-upload')?.addEventListener"), mainSource.indexOf("    assetGrid?.addEventListener"));
    const picks = [];
    const pending = [];
    let handler;
    const context = vm.createContext({
        picks,
        $: () => ({ addEventListener: (_type, callback) => { handler = callback; } }),
        uploadAsset: () => new Promise(resolve => pending.push(resolve)),
        toast() {},
        renderCanvas() {},
        renderProperties() {},
        changed() {}
    });
    vm.runInContext(`
        const el = { id: 'pattern', type: 'pattern' };
        const state = { overlay: { elements: [el] } };
        let pickerTarget = el.id, pickerSession = 1;
        let pickerOnPick = url => picks.push(['first', url]);
        const assetDialog = { close() { pickerSession++; pickerOnPick = null; } };
        const TEXT_TYPES = new Set();
        globalThis.selectNewPicker = () => { pickerSession++; pickerOnPick = url => picks.push(['second', url]); };
        globalThis.currentState = state;
    ` + source, context);
    const event = () => ({ target: { files: [{}], value: '' } });
    let first = handler(event());
    context.selectNewPicker();
    pending.shift()('stale.png');
    await first;
    assert.deepEqual(picks, [], 'old uploads cannot invoke the newly opened tile callback');

    first = handler(event());
    const second = handler(event());
    const oldResolve = pending.shift();
    pending.shift()('newer.png');
    await second;
    oldResolve('older.png');
    await first;
    assert.deepEqual(picks.map(pick => Array.from(pick)), [['second', 'newer.png']], 'latest upload wins within the same picker');

    context.selectNewPicker();
    const removed = handler(event());
    context.currentState.overlay = { elements: [] };
    pending.shift()('removed.png');
    await removed;
    assert.equal(picks.length, 1, 'uploads for removed documents are not selected');
});

function fixture(isNew = false) {
    const controls = new Map();
    const toasts = [];
    const obsSyncs = [];
    const urls = [];
    const context = vm.createContext({
        URLSearchParams, setTimeout, clearTimeout,
        location: { search: '?id=fixture' },
        window: {},
        localStorage: { getItem: () => null },
        document: {
            getElementById(id) {
                if (!controls.has(id)) controls.set(id, {});
                return controls.get(id);
            }
        },
        history: { replaceState: (state, title, url) => urls.push(url) },
        renderAll() {},
        syncObsState: page => obsSyncs.push(page),
        toasts
    });
    vm.runInContext(stateSource + saveSource + `
        toast = (...args) => toasts.push(args);
        state.overlay = normalizeLoaded({
            id: 'fixture', name: 'Fixture', revision: 1, updatedAt: 'before',
            canvas: { width: 640, height: 360, background: 'transparent' },
            pages: defaultPages(),
            elements: [{ id: 'shape', type: 'shape', page: 'page-1', x: 100, y: 20, width: 100, height: 50, zIndex: 0, style: {} }]
        });
        ensureCurPage();
        state.selectedIds = new Set(['shape']);
        state.savedSnapshot = snapshot();
        pushHistory();
        state.obs.connected = true;
        state.obs.sceneSyncEnabled = true;
        state.obs.syncOnSave = true;
        globalThis.editor = { state, save, snapshot, changed };
    `, context);
    context.editor.state.isNew = isNew;
    return { context, controls, toasts, obsSyncs, urls, ...context.editor };
}

test('save preserves edits made during HTTP or response parsing, acknowledges metadata and keeps dirty state', async () => {
    for (const isNew of [false, true]) {
        for (const heldPhase of ['http', 'json']) {
            const editor = fixture(isNew);
            let release;
            let submitted;
            const held = new Promise(resolve => { release = resolve; });
            editor.context.fetch = async (url, options) => {
                if (!options?.method) return { json: async () => [] };
                submitted = JSON.parse(options.body);
                if (heldPhase === 'http') await held;
                return {
                    ok: true,
                    json: async () => {
                        if (heldPhase === 'json') await held;
                        return { ...submitted, revision: 2, updatedAt: 'saved-fixture-time' };
                    }
                };
            };
            const saving = editor.save();
            await new Promise(resolve => setImmediate(resolve));
            assert.equal(submitted.elements[0].x, 100);
            assert.equal(editor.controls.get('save').disabled, true);
            editor.state.overlay.elements[0].x = 250;
            editor.state.overlay.name = 'Edited after submit';
            editor.changed(true);
            release();
            await saving;
            assert.equal(editor.state.overlay.elements[0].x, 250);
            assert.equal(editor.state.overlay.name, 'Edited after submit');
            assert.equal(editor.state.overlay.revision, 2);
            assert.equal(editor.state.overlay.updatedAt, 'saved-fixture-time');
            assert.equal(editor.state.overlay.id, submitted.id);
            assert.equal(editor.state.dirty, true);
            assert.equal(editor.state.saving, false);
            assert.equal(editor.state.isNew, false);
            assert.equal(editor.state.selectedIds.has('shape'), true);
            assert.equal(editor.controls.get('save').disabled, false);
            assert.match(editor.toasts.at(-1)[0], /Newer edits are still unsaved/);
            assert.equal(editor.obsSyncs.length, 0, 'the saved draft must not push newer unsaved edits to OBS');
            if (isNew) assert.equal(editor.urls[0], `?id=${submitted.id}`);

            editor.context.fetch = async (url, options) => ({
                ok: true,
                json: async () => ({ ...JSON.parse(options.body), revision: 3, updatedAt: 'next-fixture-time' })
            });
            await editor.save();
            assert.equal(editor.state.overlay.elements[0].x, 250);
            assert.equal(editor.state.overlay.revision, 3);
            assert.equal(editor.state.dirty, false);
            assert.equal(editor.obsSyncs.length, 1);
        }
    }
});

test('save with no newer edits still applies normalized server content and clears dirty state', async () => {
    const editor = fixture();
    editor.state.overlay.elements[0].x = 125;
    editor.changed(true);
    editor.context.fetch = async (url, options) => {
        const submitted = JSON.parse(options.body);
        submitted.elements[0].x = 126;
        return { ok: true, json: async () => ({ ...submitted, revision: 2 }) };
    };
    await editor.save();
    assert.equal(editor.state.overlay.elements[0].x, 126);
    assert.equal(editor.state.dirty, false);
    assert.equal(editor.state.savedSnapshot, editor.snapshot());
    assert.equal(editor.obsSyncs.length, 1);
});

function variantFixture(elements) {
    const editor = fixture();
    editor.context.seed = JSON.stringify({
        id: 'fixture', name: 'Fixture', canvas: { width: 640, height: 360, background: 'transparent' },
        pages: { enabled: true, kind: 'states', items: [{ id: 'page-1', name: 'One' }, { id: 'page-2', name: 'Two' }] },
        variants: { enabled: true, items: [{ id: 'full', name: 'Full' }, { id: 'compact', name: 'Compact' }] },
        elements
    });
    vm.runInContext(`
        state.overlay = normalizeLoaded(JSON.parse(seed));
        state.curPage = 'page-2';
        state.curVariant = 'compact';
        ensureCurPage();
        globalThis.working = id => state.overlay.elements.find(el => el.id === id);
        globalThis.saved = () => JSON.parse(JSON.stringify(serializeOverlayForSave().elements));
        globalThis.show = (page, variant) => {
            syncWorkingStateForCurrentPage();
            state.curPage = page;
            state.curVariant = variant;
            projectPageState();
        };
    `, editor.context);
    const { saved } = editor.context;
    editor.context.saved = () => JSON.parse(JSON.stringify(saved()));
    return editor;
}

test('editing under a layout variant keeps page overrides out of the base state', () => {
    const box = { type: 'shape', x: 0, y: 0, width: 100, height: 50, zIndex: 0 };
    const { context } = variantFixture([
        {
            ...box, id: 'shared', page: '*', style: { background: '#111111', color: '#aaaaaa' },
            pageStates: { 'page-2': { style: { background: '#222222', borderStyle: 'dashed' } } },
            variantStates: { compact: { y: 40 } }
        },
        { ...box, id: 'local', page: 'page-2', style: { background: '#333333' } }
    ]);
    const pick = id => context.saved().find(el => el.id === id);

    let shared = pick('shared');
    assert.equal(shared.style.background, '#111111', 'an unedited save leaves the base color alone');
    assert.equal(shared.style.borderStyle, undefined, 'page-only style keys do not leak into the base');
    assert.deepEqual(shared.pageStates['page-2'], { style: { background: '#222222', borderStyle: 'dashed' } });
    assert.equal(shared.y, 0);
    assert.deepEqual(shared.variantStates, { compact: { y: 40 } });

    context.working('shared').style.color = '#bbbbbb';
    context.working('local').style.background = '#444444';
    shared = pick('shared');
    assert.equal(shared.style.color, '#aaaaaa');
    assert.equal(shared.pageStates['page-2'].style.color, '#bbbbbb');
    assert.equal(pick('local').style.background, '#444444');

    context.working('shared').style.color = '#aaaaaa';
    assert.equal('color' in pick('shared').pageStates['page-2'].style, false, 'returning to the base value drops the override');

    context.show('page-1', 'full');
    assert.equal(context.working('shared').style.background, '#111111');
    assert.equal(context.working('shared').style.borderStyle, undefined);
});

test('cutout settings and cleared styles survive while a layout variant is selected', () => {
    const cutout = { type: 'cutout', x: 0, y: 0, width: 100, height: 50, zIndex: 0, style: {}, cutout: { shape: 'rectangle', feather: 2 } };
    const { context } = variantFixture([
        { ...cutout, id: 'shared', page: '*' },
        { ...cutout, id: 'local', page: 'page-2', style: { shadow: { enabled: true, blur: 8 } } }
    ]);
    for (const id of ['shared', 'local']) Object.assign(context.working(id).cutout, { shape: 'ellipse', feather: 12 });
    delete context.working('local').style.shadow;

    const [shared, local] = context.saved();
    assert.deepEqual(shared.cutout, { shape: 'rectangle', feather: 2 });
    assert.deepEqual(shared.pageStates['page-2'], { feather: 12, cutoutShape: 'ellipse' });
    assert.deepEqual(local.cutout, { shape: 'ellipse', feather: 12 });
    assert.equal(local.style.shadow, undefined, 'a cleared style stays cleared');

    context.show('page-2', 'full');
    assert.equal(context.working('shared').cutout.feather, 12);
    assert.equal(context.working('local').style.shadow, undefined);
});

test('styles cleared on a page and text sizes in a variant survive a save and reload', () => {
    const shared = {
        id: 'shared', type: 'text', page: '*', x: 0, y: 0, width: 100, height: 50, zIndex: 0,
        style: { background: '#111111', fontFamily: 'Inter', fontSize: 40, padding: 10, textShadow: { blur: 12, color: '#000000' } }
    };
    const reload = saved => normalizeCustomOverlay({
        id: 'fixture', pages: { enabled: true, items: [{ id: 'page-1' }, { id: 'page-2' }] },
        variants: { enabled: true, items: [{ id: 'full' }, { id: 'compact' }] }, elements: saved
    }).elements;
    const { context } = variantFixture(reload([shared]));

    context.show('page-2', 'full');
    delete context.working('shared').style.textShadow;
    context.working('shared').style.background = '';
    context.working('shared').style.fontFamily = '';
    context.show('page-2', 'compact');
    assert.equal(context.working('shared').style.textShadow, undefined, 'the cleared style stays cleared before saving');
    Object.assign(context.working('shared').style, { fontSize: 320, padding: 150.5 });

    const [el] = reload(context.saved());
    assert.equal(el.style.background, '#111111');
    assert.equal(el.style.textShadow.blur, 12);
    const page = el.pageStates['page-2'].style;
    assert.equal(page.background, 'transparent');
    assert.equal(page.fontFamily, 'sans-serif');
    assert.equal(page.textShadow.blur, 0);
    assert.deepEqual(el.variantStates, { compact: { fontSize: 320, padding: 150.5 } });

    const again = variantFixture([el]).context;
    again.show('page-2', 'full');
    assert.equal(again.working('shared').style.textShadow.blur, 0);
    assert.equal(again.working('shared').style.fontSize, 40);
    again.show('page-1', 'full');
    assert.equal(again.working('shared').style.background, '#111111');
    assert.deepEqual(reload(again.saved()), [el], 'a second save changes nothing');
});

const handlerSource = (id, next) => mainSource.slice(mainSource.indexOf(`    $('${id}')?.addEventListener`), mainSource.indexOf(next, mainSource.indexOf(`    $('${id}')?.addEventListener`)));

test('restoring a revision brings back variants and variable set behavior, and undo reverts them', async () => {
    const editor = fixture();
    const { context } = editor;
    let handler;
    editor.controls.set('revision-list', { addEventListener: (_type, callback) => { handler = callback; } });
    vm.runInContext(`{ const revisionDialog = null; ${handlerSource('revision-list', '    // Add Element Dropdown Menu')} }
        globalThis.undoEdit = undo;`, context);
    const revision = {
        ...JSON.parse(editor.snapshot()),
        variants: { enabled: true, items: [{ id: 'full', name: 'Full' }, { id: 'compact', name: 'Compact' }] },
        variableSetRotations: [{ setId: 'guests', seconds: 9 }],
        variableSetFollow: { guests: 'page-1' },
        variableSetTransitions: { guests: { type: 'fade' } }
    };
    context.fetch = async () => ({ ok: true, json: async () => revision });
    await handler({ target: { closest: () => ({ dataset: { rev: '3' } }) } });

    const restored = JSON.parse(editor.snapshot());
    assert.deepEqual(restored.variants.items, revision.variants.items);
    for (const key of ['variableSetRotations', 'variableSetFollow', 'variableSetTransitions']) assert.deepEqual(restored[key], revision[key]);

    context.undoEdit();
    const undone = JSON.parse(editor.snapshot());
    assert.equal(undone.variants.enabled, false);
    assert.deepEqual(undone.variableSetRotations, []);
    assert.deepEqual(undone.variableSetFollow, {});
    assert.deepEqual(undone.variableSetTransitions, {});
});

test('a failed preset delete reports the error and keeps the preset list', async () => {
    let handler;
    const toasts = [];
    let reloads = 0;
    const context = vm.createContext({
        $: () => ({ addEventListener: (_type, callback) => { handler = callback; } }),
        window: { StreamPulse: { confirm: async () => true } },
        userPresets: [{ id: 'mine', name: 'Mine' }],
        loadUserPresets: async () => { reloads++; },
        renderPresets() {},
        toast: (...args) => toasts.push(args)
    });
    vm.runInContext(handlerSource('preset-grid', "    $('preset-save-cancel')"), context);
    const event = { target: { closest: () => ({ dataset: { delPreset: 'mine' } }) } };
    for (const fetch of [
        async () => ({ ok: false, json: async () => ({ error: 'Preset is locked' }) }),
        async () => { throw new Error('Preset is locked'); }
    ]) {
        context.fetch = fetch;
        await handler(event);
        assert.deepEqual(toasts.pop()?.slice(0, 2), ['Preset is locked', 'error']);
        assert.equal(reloads, 0);
    }
    context.fetch = async () => ({ ok: true, json: async () => ({}) });
    await handler(event);
    assert.equal(reloads, 1);
});
