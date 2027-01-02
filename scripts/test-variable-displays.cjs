const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const puppeteer = require('puppeteer');
const { WebSocketServer } = require('ws');
const { normalizeDisplay, normalizeDisplayBinding, resolveDisplayOwner } = require('../shared/variable-displays.cjs');
const { getDisplayRows, displayFieldValue } = require('../shared/display-table.cjs');
const { readDisplayCsv, MAX_BYTES } = require('../server/services/display-csv');
const { resolveShortRelatedFieldValue, resolveRelatedFieldLabel } = require('../shared/display-source.cjs');
const { normalizeDisplayCounter, resolveCounterCap, formatCounterReadout, resolveCounterRows } = require('../shared/display-counter.cjs');
const createDisplays = require('../server/services/variable-displays');
const createRoutes = require('../server/routes/variable-displays');
const { normalizeCustomOverlay } = require('../server/services/overlays');
const { createShareBundleService } = require('../server/services/share-bundle');
const { createStaticRouter } = require('../server/static-router');
const { createTimerService } = require('../server/services/timers');
const { createTimersRoutes } = require('../server/routes/timers');
const createVariablesStore = require('../server/services/variables');
const fixture = require('./fixtures/variable-display.cjs');

test('shared theme surfaces and shadows survive normalization and detachment', () => {
    const { applyDisplayTheme } = require('../shared/display-themes.cjs');
    const theme = { bgMode: 'gradient', bgGradientType: 'conic', bgGradientAngle: 0, blur: 15, shadow: 'crisp', borderStyle: 'dashed' };
    for (const kind of ['countdown', 'carousel', 'speaker-badge']) {
        const key = kind === 'speaker-badge' ? 'speakerBadge' : kind;
        const linked = applyDisplayTheme(normalizeDisplay({ id: kind, kind }), theme);
        const detached = normalizeDisplay({ ...linked, themeId: '' });
        if (kind === 'countdown') {
            assert.equal(detached.countdown.style.shadow, 'crisp');
            assert.equal(detached.countdown.style.blurOnSurface, true);
            assert.equal(detached.countdown.style.backdropBlur, 15);
            assert.equal(detached.countdown.style.bgGradientType, 'conic');
            assert.equal(detached.countdown.style.bgGradientAngle, 0);
        } else if (kind === 'carousel') {
            assert.equal(detached.carousel.cardShadow, 'crisp');
            assert.equal(detached.carousel.gradient.type, 'conic');
            assert.equal(detached.carousel.gradient.angle, 0);
        } else {
            assert.equal(detached[key].style.gradient.type, 'conic');
            assert.equal(detached[key].style.gradient.angle, 0);
            assert.equal(detached[key].style.borderStyle, 'dashed');
            assert.match(detached[key].style.shadow, /0 6px 0/);
        }
    }
    for (const [mode, expected] of [['none', 'none'], ['soft', 'subtle'], ['crisp', 'crisp'], ['glow', 'neon']]) {
        const linked = applyDisplayTheme(normalizeDisplay({ kind: 'countdown' }), { shadow: mode });
        assert.equal(normalizeDisplay(linked).countdown.style.shadow, expected);
    }
    const overridden = normalizeDisplay({ kind: 'countdown', themeOverrides: ['blur', 'shadow'], countdown: { style: { backdropBlur: 7, shadow: 'dramatic' } } });
    const result = normalizeDisplay(applyDisplayTheme(overridden, theme)).countdown.style;
    assert.equal(result.backdropBlur, 7);
    assert.equal(result.blurOnSurface, false);
    assert.equal(result.shadow, 'dramatic');
    for (const kind of ['inventory', 'table', 'speaker-badge']) {
        const linked = applyDisplayTheme(normalizeDisplay({ kind }), { fontFamily: '{{var.show_font}}' });
        const detached = normalizeDisplay({ ...linked, themeId: '' });
        const style = kind === 'speaker-badge' ? detached.speakerBadge.style : detached.style;
        assert.equal(style.fontFamily, '{{var.show_font}}', `${kind} must retain detached font bindings`);
    }
    for (const kind of ['inventory', 'table']) {
        const legacy = normalizeDisplay({ kind });
        assert.equal(legacy.style.fontWeight, undefined, 'legacy displays retain their original text styling');
        const linked = applyDisplayTheme(legacy, { ...theme, fontWeight: '700' });
        const detached = normalizeDisplay({ ...linked, themeId: '' });
        assert.equal(detached.style.bgMode, 'gradient');
        assert.equal(detached.style.bgGradientType, 'conic');
        assert.equal(detached.style.bgGradientAngle, 0);
        assert.equal(detached.style.fontWeight, '700');
        assert.equal(detached.style.blur, 15);
        assert.equal(detached.style.shadow, 'crisp');
        const overridden = normalizeDisplay({ kind, themeOverrides: ['bgMode', 'shadow'], style: { bgMode: 'solid', shadow: 'glow' } });
        const style = normalizeDisplay(applyDisplayTheme(overridden, theme)).style;
        assert.equal(style.bgMode, 'solid');
        assert.equal(style.shadow, 'glow');
    }
    for (const kind of ['counter', 'meter', 'ticker', 'bingo', 'checklist']) {
        const original = normalizeDisplay({ kind, [kind]: { theme: 'minimal' } });
        assert.equal(original[kind].bgMode, undefined);
        const detached = normalizeDisplay({ ...applyDisplayTheme(original, { ...theme, fontWeight: '700' }), themeId: '' });
        assert.equal(detached[kind].bgMode, 'gradient', kind);
        assert.equal(detached[kind].bgGradientType, 'conic', kind);
        assert.equal(detached[kind].bgGradientAngle, 0, kind);
        assert.equal(detached[kind].fontWeight, '700', kind);
        assert.equal(detached[kind].blur, 15, kind);
        assert.equal(detached[kind].shadow, 'crisp', kind);
        const local = normalizeDisplay({ kind, themeOverrides: ['bgMode', 'shadow'], [kind]: { bgMode: 'solid', shadow: 'glow' } });
        const resolved = normalizeDisplay(applyDisplayTheme(local, theme))[kind];
        assert.equal(resolved.bgMode, 'solid', kind);
        assert.equal(resolved.shadow, 'glow', kind);
    }
});

test('Ontime schedule displays select full, current and upcoming rows with custom and linked fields', () => {
    const { scheduleRows, scheduleFieldOptions, scheduleFieldValue, matchesScheduleFilters, sortScheduleRows } = require('../shared/display-schedule.cjs');
    const { normalizeDisplayTicker, resolveTickerItems } = require('../shared/display-ticker.cjs');
    const { normalizeDisplayCarousel, resolveCarouselSlides } = require('../shared/display-carousel.cjs');
    const rundown = {
        currentId: 'b',
        catalogs: [{ id: 'people', kind: 'people', setId: 'people' }],
        events: [
            { id: 'a', title: 'Past', custom: { 'Run type & notes': 'Any%' } },
            { id: 'b', title: 'Current', custom: { 'Run type & notes': 'Glitchless' }, resolvedRoles: { Player_1: { entryId: 'runner', label: 'Runner' } } },
            { id: 'break', title: 'Break', isBreak: true },
            { id: 'c', title: 'Upcoming', custom: { 'Run type & notes': 'Any%' } }
        ]
    };
    const feed = { provider: 'ontime', current: { id: 'b' } };
    const sets = [{ id: 'people', fields: [{ key: 'handle', label: 'Handle', type: 'text' }], roster: [{ id: 'runner', label: 'Runner', values: { handle: '@runner' } }] }];
    const custom = 'schedule:custom:Run%20type%20%26%20notes';
    const linked = 'schedule:role:Player_1:handle';
    assert.deepEqual(scheduleRows(rundown, feed, 'all').map(row => row.id), ['a', 'b', 'c']);
    assert.deepEqual(scheduleRows(rundown, feed, 'current-upcoming', true).map(row => row.id), ['b', 'break', 'c']);
    assert.deepEqual(scheduleRows(rundown, feed, 'current').map(row => row.id), ['b']);
    assert.ok(scheduleFieldOptions(rundown, sets).some(([key]) => key === custom));
    assert.equal(scheduleFieldValue(rundown.events[1], linked, rundown, sets), '@runner');
    assert.equal(scheduleFieldValue(rundown.events[1], custom, rundown, sets), 'Glitchless');
    assert.equal(matchesScheduleFilters(rundown.events[1], [{ field: custom, op: 'contains', value: 'glitch' }], rundown, sets), true);
    const timed = [{ id: 'later', expectedStartMs: Date.UTC(2025, 0, 1, 15) }, { id: 'missing' }, { id: 'earlier', expectedStartMs: Date.UTC(2025, 0, 1, 10) }];
    assert.deepEqual(sortScheduleRows(timed, 'schedule:standard:expectedStartMs', 'asc', rundown, sets).map(row => row.id), ['earlier', 'later', 'missing']);
    assert.deepEqual(sortScheduleRows(timed, 'schedule:standard:expectedStartMs', 'desc', rundown, sets).map(row => row.id), ['later', 'earlier', 'missing']);
    const table = normalizeDisplay({ id: 'schedule', kind: 'table', table: { sourceMode: 'schedule', maxRows: 0, columns: [{ key: custom, label: 'Category' }] } });
    assert.equal(table.table.columns[0].key, custom);
    assert.equal(table.table.maxRows, 0);
    const status = { scheduleRundown: rundown, scheduleFeed: feed, variableSets: sets };
    const ticker = normalizeDisplayTicker({ sourceMode: 'schedule', scheduleLabelField: custom });
    assert.deepEqual(resolveTickerItems({ ticker }, {}, status).map(item => item.text), ['Glitchless', 'Any%']);
    const carousel = normalizeDisplayCarousel({ sourceMode: 'schedule', scheduleRange: 'all', scheduleTitleField: linked });
    assert.equal(resolveCarouselSlides({ carousel }, {}, status).slides[1].title, '@runner');
});

test('manual tables filter and persist individual live edits without affecting other rows', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-manual-table-'));
    const service = createDisplays({ dataDir: dir });
    const route = createRoutes(service);
    const server = http.createServer(async (req, res) => {
        if (!await route(req, res, new URL(req.url, 'http://fixture.local'))) { res.writeHead(404); res.end(); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(async () => { await new Promise(resolve => server.close(resolve)); fs.rmSync(dir, { recursive: true, force: true }); });
    const table = service.save({ id: 'manual', name: 'Manual', kind: 'table', table: {
        sourceMode: 'manual', columns: [{ key: 'name', label: 'Name' }],
        manualRows: [{ id: 'a', values: { name: 'Alpha' } }, { id: 'b', values: { name: 'Beta' } }],
        memberFilters: [{ field: 'name', op: 'contains', value: 'alpha' }]
    } });
    assert.deepEqual(getDisplayRows([], table).entries.map(row => row.id), ['a']);
    assert.throws(() => normalizeDisplay({ kind: 'table', table: { sourceMode: 'manual', manualRows: [{ id: 'same' }, { id: 'same' }] } }), /unique/);
    const url = `http://127.0.0.1:${server.address().port}/api/variable-displays/manual/table/row`;
    assert.equal((await fetch(`${url}?row=a&field=name&value=`)).status, 200);
    assert.equal((await fetch(url, { method: 'POST', body: JSON.stringify({ row: 'b', enabled: false }) })).status, 200);
    assert.equal((await fetch(`${url}?row=a&enabled=invalid`)).status, 400);
    assert.equal((await fetch(`${url}?row=a`)).status, 400);
    const saved = createDisplays({ dataDir: dir }).get('manual');
    assert.equal(saved.table.manualRows[0].values.name, '');
    assert.equal(saved.table.manualRows[1].values.name, 'Beta');
    assert.equal(saved.table.manualRows[1].enabled, false);
    assert.deepEqual(getDisplayRows([], saved).entries, []);
});

test('CSV tables read headers, preserve field identities, filter and protect remote file access', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-csv-table-'));
    const file = path.join(dir, 'lineup.csv');
    fs.writeFileSync(file, 'Name,Name,,Score\r\n"Alpha, A",Other,First,2\r\nBeta,Second,Third,10\r\n');
    const read = headers => readDisplayCsv({ mode: 'file', sourcePath: file, headers });
    const data = await read(true);
    assert.deepEqual(data.fields.map(field => field.label), ['Name', 'Name (2)', 'Column 3', 'Score']);
    assert.equal(data.rows[0].values[data.fields[0].key], 'Alpha, A');
    assert.deepEqual((await read(false)).fields.map(field => field.label), ['Column 1', 'Column 2', 'Column 3', 'Column 4']);
    const service = createDisplays({ dataDir: dir });
    const table = service.save({ id: 'csv', name: 'CSV', kind: 'table', table: {
        sourceMode: 'csv', csv: { mode: 'file', path: file, headers: true },
        columns: data.fields.map(field => ({ key: field.key, label: field.label })),
        memberFilters: [{ field: data.fields[0].key, op: 'contains', value: 'a' }],
        sortKey: data.fields[3].key, sortDirection: 'desc'
    } });
    assert.deepEqual(getDisplayRows([], table, {}, data).entries.map(row => row.values[data.fields[0].key]), ['Beta', 'Alpha, A']);
    const route = createRoutes(service, { assetsDir: dir, isLoopbackRequest: () => false });
    const server = http.createServer(async (req, res) => {
        if (!await route(req, res, new URL(req.url, 'http://fixture.local'))) { res.writeHead(404); res.end(); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(async () => { await new Promise(resolve => server.close(resolve)); fs.rmSync(dir, { recursive: true, force: true }); });
    const endpoint = `http://127.0.0.1:${server.address().port}/api/variable-displays/csv-source`;
    const first = await fetch(`${endpoint}?mode=file&path=${encodeURIComponent(file)}`);
    assert.equal(first.status, 200);
    assert.equal((await fetch(`${endpoint}?mode=file&path=${encodeURIComponent(file)}`, { headers: { 'If-None-Match': first.headers.get('etag') } })).status, 304);
    assert.equal((await fetch(`${endpoint}?mode=file&path=${encodeURIComponent(path.join(dir, 'other.csv'))}`)).status, 403);
    assert.equal((await fetch(`${endpoint}?mode=library&path=${encodeURIComponent('/custom-overlay-assets/..%2Flineup.csv')}`)).status, 400);
    service.save({ ...table, id: 'library-csv', table: { ...table.table, csv: { mode: 'library', path: '/custom-overlay-assets/old%20name.csv', headers: true } } });
    assert.deepEqual(service.csvAssetUsers('old name.csv').map(item => item.id), ['library-csv']);
    assert.equal(service.renameCsvAsset('old name.csv', 'new name.csv'), true);
    assert.equal(service.get('library-csv').table.csv.path, '/custom-overlay-assets/new%20name.csv');
    assert.deepEqual(service.csvAssetUsers('old name.csv'), []);
    service.save({ ...service.get('library-csv'), table: { ...service.get('library-csv').table, csv: { mode: 'library', path: '/custom-overlay-assets/new name.csv', headers: true } } });
    assert.equal(service.csvAssetUsers('new name.csv')[0].id, 'library-csv');
    fs.writeFileSync(file, 'Score,Name\n10,Beta\n');
    assert.equal((await read(true)).fields[1].key, data.fields[0].key);
    fs.writeFileSync(file, '"unfinished');
    await assert.rejects(read(true), /unterminated/);
    fs.writeFileSync(file, '"bad"suffix\n');
    await assert.rejects(read(true), /closing quote/);
    fs.writeFileSync(file, Buffer.alloc(MAX_BYTES + 1));
    await assert.rejects(read(true), /512 KB/);
});

test('CSV standalone display refreshes and retains only its last successful source', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-csv-browser-'));
    const file = path.join(dir, 'lineup.csv');
    fs.writeFileSync(file, 'Name\nAlpha\n');
    const data = await readDisplayCsv({ mode: 'file', sourcePath: file, headers: true });
    const service = createDisplays({ dataDir: dir });
    service.save({ id: 'csv', name: 'CSV', kind: 'table', table: { sourceMode: 'csv', csv: { mode: 'file', path: file, headers: true }, columns: [{ key: data.fields[0].key, label: 'Name' }] } });
    const overlay = normalizeCustomOverlay({
        id: 'csv-fixture', canvas: { width: 1280, height: 720 },
        elements: [{ id: 'csv-table', type: 'data-display', width: 800, height: 400, display: { displayId: 'csv' } }]
    });
    const route = createRoutes(service, { assetsDir: dir, isLoopbackRequest: () => true });
    const router = createStaticRouter({ rootDir: path.resolve(__dirname, '..'), publicDir: path.resolve(__dirname, '../public') });
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://fixture.local');
        if (url.pathname.startsWith('/api/variable-displays')) await route(req, res, url);
        else if (url.pathname.startsWith('/api/')) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(url.pathname === '/api/custom-overlays/assets' ? []
                : url.pathname === '/api/custom-overlays/csv-fixture' ? overlay
                    : url.pathname === '/api/status' ? { modules: { variableSets: true }, variableDisplaysRevision: service.getRevision() } : {}));
        }
        else if (!router.handleRequest(req, res)) { res.writeHead(404); res.end(); }
    });
    const sockets = new WebSocketServer({ server });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const browser = await puppeteer.launch({ headless: true, pipe: true, args: ['--no-sandbox'] });
    t.after(async () => { await browser.close(); await new Promise(resolve => sockets.close(resolve)); await new Promise(resolve => server.close(resolve)); fs.rmSync(dir, { recursive: true, force: true }); });
    let page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const origin = `http://127.0.0.1:${server.address().port}`;
    await page.setRequestInterception(true);
    page.on('request', request => request.url().startsWith(origin) || request.url().startsWith('data:')
        ? request.continue() : request.respond({ status: 200, body: '' }));
    await page.goto(`${origin}/overlays/display.html?id=csv`);
    await page.waitForFunction(() => document.querySelector('.sp-display-table')?.textContent.includes('Alpha'));
    fs.writeFileSync(file, 'Name\nBeta\n');
    await page.waitForFunction(() => document.querySelector('.sp-display-table')?.textContent.includes('Beta'), { timeout: 8000 });
    fs.writeFileSync(file, '"unfinished');
    await new Promise(resolve => setTimeout(resolve, 3500));
    assert.match(await page.$eval('.sp-display-table', node => node.textContent), /Beta/);
    service.save({ ...service.get('csv'), table: { ...service.get('csv').table, csv: { mode: 'file', path: path.join(dir, 'missing.csv'), headers: true } } });
    for (const client of sockets.clients) client.send(JSON.stringify({ type: 'variable-displays-update', data: service.getState() }));
    await page.waitForFunction(() => !document.querySelector('.sp-display-table')?.textContent.includes('Beta'), { timeout: 8000 });
    fs.writeFileSync(file, 'Name\nAlpha\n');
    service.save({ ...service.get('csv'), table: { ...service.get('csv').table, csv: { mode: 'file', path: file, headers: true } } });
    await page.goto(`http://127.0.0.1:${server.address().port}/variable-displays.html?id=csv`);
    await page.waitForSelector('[data-bind="table.csv.path"]');
    await page.waitForFunction(() => document.querySelector('#display-preview')?.textContent.includes('Alpha'), { timeout: 8000 });
    assert.match(await page.$eval('#csv-status', node => node.textContent), /1 row/);
    await page.select('[data-bind="table.csv.mode"]', 'library');
    await page.waitForSelector('[data-csv-upload]');
    await page.select('[data-bind="table.sourceMode"]', 'manual');
    await page.waitForSelector('[data-manual-add]');
    const cacheCheck = await page.evaluate(async () => {
        const realFetch = window.fetch;
        const shared = window.OverlayShared;
        const table = { id: 'check', kind: 'table', table: { sourceMode: 'csv', csv: { mode: 'file', path: '/first.csv', headers: true } } };
        let status = { variableDisplays: [table] };
        const elements = [{ type: 'data-display', display: { displayId: 'check' } }];
        try {
            window.fetch = async () => new window.Response(JSON.stringify({ fields: [], rows: [{ id: 'good' }] }), { status: 200 });
            await shared.refreshCsvTables(status, elements);
            status = { ...status };
            window.fetch = async () => new window.Response(JSON.stringify({ error: 'unreadable' }), { status: 400 });
            await shared.refreshCsvTables(status, elements);
            const retained = status.csvTables.check?.rows[0].id;
            table.table.csv.path = '/other.csv';
            await shared.refreshCsvTables(status, elements);
            const switched = Boolean(status.csvTables.check);
            let finish;
            window.fetch = () => new Promise(resolve => { finish = resolve; });
            table.table.csv.path = '/slow.csv';
            const pending = shared.refreshCsvTables(status, elements);
            table.table.csv.path = '/new.csv';
            window.fetch = async () => new window.Response(JSON.stringify({ fields: [], rows: [{ id: 'new' }] }), { status: 200 });
            await shared.refreshCsvTables(status, elements);
            finish(new window.Response(JSON.stringify({ fields: [], rows: [{ id: 'old' }] }), { status: 200 }));
            await pending;
            return { retained, switched, latest: status.csvTables.check?.rows[0].id };
        } finally { window.fetch = realFetch; }
    });
    assert.deepEqual(cacheCheck, { retained: 'good', switched: false, latest: 'new' });
    await page.close();
    page = await browser.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.setRequestInterception(true);
    page.on('request', request => request.url().startsWith(origin) || request.url().startsWith('data:')
        ? request.continue() : request.respond({ status: 200, body: '' }));
    await page.goto(`http://127.0.0.1:${server.address().port}/custom-overlay.html?id=csv-fixture`);
    await page.waitForFunction(() => document.querySelector('.sp-display-table')?.textContent.includes('Alpha'));
    fs.writeFileSync(file, 'Name\nGamma\n');
    await page.waitForFunction(() => document.querySelector('.sp-display-table')?.textContent.includes('Gamma'), { timeout: 8000 });
    fs.writeFileSync(file, '"unfinished');
    await new Promise(resolve => setTimeout(resolve, 6000));
    assert.match(await page.$eval('.sp-display-table', node => node.textContent), /Gamma/);
    fs.writeFileSync(file, 'Name\nAlpha\n');
    await page.goto(`http://127.0.0.1:${server.address().port}/custom-overlay-editor.html?id=csv-fixture&select=csv-table`);
    await page.waitForFunction(() => document.querySelector('.sp-display-table')?.textContent.includes('Alpha'), { timeout: 10000 });
    fs.writeFileSync(file, 'Name\nEditor update\n');
    await page.waitForFunction(() => document.querySelector('.sp-display-table')?.textContent.includes('Editor update'), { timeout: 10000 });
    assert.deepEqual(errors, []);
});

test('standalone countdown autostarts only its selected timer and never restarts a running timer', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-countdown-autostart-'));
    const timers = createTimerService({ dataDir: dir });
    timers.upsertTimer({ id: 'bound', kind: 'countdown', mode: 'duration', minutes: 5 });
    timers.upsertTimer({ id: 'override', kind: 'countdown', mode: 'duration', minutes: 5 });
    const timerRoutes = createTimersRoutes({ timerService: timers });
    const router = createStaticRouter({ rootDir: path.resolve(__dirname, '..'), publicDir: path.resolve(__dirname, '../public') });
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://localhost');
        if (url.pathname === '/api/custom-overlays/assets') {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify([{ kind: 'font', family: 'Fixture Custom Font', url: '/fixture.woff2' }]));
        } else if (url.pathname === '/api/variable-displays') {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ displays: [{ id: 'countdown', kind: 'countdown', countdown: { timerId: 'bound' } }] }));
        } else if (url.pathname === '/api/variables') {
            res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{}');
        } else if (url.pathname.startsWith('/api/timers')) {
            await timerRoutes(req, res, url.pathname);
        } else if (url.pathname.startsWith('/api/')) {
            res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{}');
        } else if (!router.handleRequest(req, res)) { res.writeHead(404); res.end(); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const browser = await puppeteer.launch({ headless: 'new', pipe: true, args: ['--no-sandbox'] });
    t.after(async () => {
        await browser.close();
        await new Promise(resolve => server.close(resolve));
        timers.stopTimerTicker();
        fs.rmSync(dir, { recursive: true, force: true });
    });
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const base = `http://127.0.0.1:${server.address().port}/overlays/display.html?id=countdown`;
    await page.goto(`${base}&autostart=true&preview=1`, { waitUntil: 'networkidle2' });
    const themed = await page.evaluate(async (fixtures) => {
        const shared = window.OverlayShared;
        const theme = { id: 'theme', bgMode: 'gradient', bgGradientType: 'conic', bgGradientAngle: 0, blur: 15, shadow: 'crisp', borderStyle: 'dashed', fontWeight: '700' };
        const results = {};
        for (const kind of ['countdown', 'carousel', 'speaker-badge', 'inventory', 'table', 'counter', 'meter', 'ticker', 'bingo', 'checklist']) {
            const fixtureDisplay = kind === 'inventory' ? fixtures.display : kind === 'table' ? fixtures.table : {};
            const legacy = ['counter', 'meter', 'ticker', 'bingo', 'checklist'].includes(kind) ? { [kind]: { sourceMode: 'set', theme: 'minimal' } } : {};
            const display = shared.normalizeDisplay({ ...fixtureDisplay, ...legacy, id: kind, kind, themeId: 'theme', catalogId: fixtureDisplay.catalogId || 'equipment', countdown: { useStageColors: false } });
            const host = document.createElement('div');
            host.style.cssText = 'width:800px;height:300px';
            document.body.appendChild(host);
            shared.renderVariableDisplay(host, { display: { displayId: kind }, width: 800, height: 300 }, { variableDisplays: [display], variableSets: fixtures.sets, displayThemes: [theme] });
            await new Promise(resolve => window.requestAnimationFrame(resolve));
            const selectors = { counter: '.sp-counter-row', meter: '.sp-meter-row', ticker: '.sp-ticker-shell', bingo: '.sp-bingo-board', checklist: '.sp-checklist-card' };
            const card = host.querySelector(kind === 'countdown' ? '.sp-cd-card' : kind === 'speaker-badge' ? '.sp-sb-card' : kind === 'table' ? '.sp-table-frame' : kind === 'inventory' ? '.sp-variable-display > div' : selectors[kind] || '.sp-carousel-card');
            const bg = kind === 'countdown' ? host.querySelector('.sp-cd-bg-layer') : kind === 'carousel' ? host.querySelector('.sp-carousel-bg-layer') : card;
            results[kind] = { card: Boolean(card), shadow: card && getComputedStyle(card).boxShadow, blur: card && getComputedStyle(card).backdropFilter, background: bg && getComputedStyle(bg).backgroundImage, weight: card && getComputedStyle(card).fontWeight, headerWeight: host.querySelector('th') && getComputedStyle(host.querySelector('th')).fontWeight };
            if (kind === 'inventory' || kind === 'table') {
                display.themeId = '';
                Object.assign(display.style, { bgMode: 'transparent', borderWidth: 0, shadow: 'crisp', blur: 15, showImages: false });
                shared.renderVariableDisplay(host, { display: { displayId: kind }, width: 800, height: 300 }, { variableDisplays: [display], variableSets: fixtures.sets });
                const transparentCard = host.querySelector(kind === 'table' ? '.sp-table-frame' : '.sp-variable-display > div');
                const inner = host.querySelector(kind === 'table' ? 'thead tr' : '[data-display-item]');
                results[kind].transparent = {
                    background: getComputedStyle(transparentCard).backgroundColor,
                    shadow: getComputedStyle(transparentCard).boxShadow,
                    blur: getComputedStyle(transparentCard).backdropFilter,
                    innerBackground: getComputedStyle(inner).backgroundColor,
                    images: host.querySelectorAll('img').length
                };
            }
            if (selectors[kind]) {
                const detached = shared.normalizeDisplay({ ...shared.applyDisplayTheme(display, theme), themeId: '' });
                Object.assign(detached[kind], {
                    bgMode: 'transparent', shadow: 'crisp', blur: 15, textShadow: 'strong',
                    [kind === 'counter' || kind === 'meter' ? 'rowBorderWidth' : 'borderWidth']: 0
                });
                shared.renderVariableDisplay(host, { display: { displayId: kind }, width: 800, height: 300 }, { variableDisplays: [detached], variableSets: fixtures.sets });
                const surface = host.querySelector(selectors[kind]);
                results[kind].transparent = {
                    background: getComputedStyle(surface).backgroundColor,
                    shadow: getComputedStyle(surface).boxShadow,
                    blur: getComputedStyle(surface).backdropFilter,
                    textShadow: getComputedStyle(surface).textShadow
                };
            }
            shared.cleanupNode(host);
            host.remove();
        }
        const table = shared.normalizeDisplay({ id: 'sorted-schedule', kind: 'table', table: {
            sourceMode: 'schedule', scheduleRange: 'all', sortKey: 'schedule:standard:expectedStartMs',
            columns: [{ key: 'schedule:standard:title', label: 'Title' }]
        } });
        const host = document.createElement('div');
        document.body.appendChild(host);
        shared.renderVariableDisplay(host, { display: { displayId: table.id }, width: 800, height: 300 }, {
            variableDisplays: [table],
            scheduleRundown: { events: [{ id: 'later', title: 'Later', expectedStartMs: Date.UTC(2025, 0, 1, 15) }, { id: 'earlier', title: 'Earlier', expectedStartMs: Date.UTC(2025, 0, 1, 10) }] }
        });
        results.scheduleOrder = [...host.querySelectorAll('[data-display-row]')].map(row => row.dataset.displayRow);
        shared.cleanupNode(host);
        host.remove();
        return results;
    }, fixture);
    assert.ok(themed.countdown.card);
    assert.match(themed.countdown.background, /conic-gradient/);
    assert.match(themed.countdown.shadow, /0px 6px 0px/);
    assert.equal(themed.countdown.blur, 'blur(15px)');
    assert.ok(themed.carousel.card);
    assert.match(themed.carousel.background, /conic-gradient/);
    assert.match(themed.carousel.shadow, /0px 6px 0px/);
    assert.ok(themed['speaker-badge'].card);
    assert.match(themed['speaker-badge'].background, /conic-gradient/);
    assert.match(themed['speaker-badge'].shadow, /0px 6px 0px/);
    for (const kind of ['inventory', 'table']) {
        assert.ok(themed[kind].card, `${kind} renders`);
        assert.match(themed[kind].background, /conic-gradient/);
        assert.match(themed[kind].shadow, /0px 6px 0px/);
        assert.equal(themed[kind].blur, 'blur(15px)');
        assert.equal(themed[kind].weight, '700');
        assert.deepEqual(themed[kind].transparent, { background: 'rgba(0, 0, 0, 0)', shadow: 'none', blur: 'none', innerBackground: 'rgba(0, 0, 0, 0)', images: 0 });
    }
    for (const kind of ['counter', 'meter', 'ticker', 'bingo', 'checklist']) {
        assert.ok(themed[kind].card, `${kind} renders`);
        assert.match(themed[kind].background, /conic-gradient/, kind);
        assert.match(themed[kind].shadow, /0px 6px 0px/, kind);
        assert.equal(themed[kind].blur, 'blur(15px)', kind);
        assert.equal(themed[kind].weight, '700', kind);
        assert.equal(themed[kind].transparent.background, 'rgba(0, 0, 0, 0)', kind);
        assert.equal(themed[kind].transparent.shadow, 'none', kind);
        assert.equal(themed[kind].transparent.blur, 'none', kind);
        assert.notEqual(themed[kind].transparent.textShadow, 'none', kind);
    }
    assert.equal(themed.table.headerWeight, '700');
    assert.deepEqual(themed.scheduleOrder, ['earlier', 'later']);
    assert.equal(timers.getTimerOrThrow('bound').state, 'idle');
    await page.goto(`${base}&autostart=true&sample=1`, { waitUntil: 'networkidle2' });
    assert.equal(timers.getTimerOrThrow('bound').state, 'idle');
    await page.goto(`${base}&timer=override&autostart=true`, { waitUntil: 'networkidle2' });
    assert.equal(timers.getTimerOrThrow('bound').state, 'idle');
    assert.equal(timers.getTimerOrThrow('override').state, 'running');
    const started = timers.getTimerOrThrow('override').startedAt;
    await page.reload({ waitUntil: 'networkidle2' });
    assert.equal(timers.getTimerOrThrow('override').startedAt, started);
    timers.applyTimerControl('override', 'pause');
    await page.reload({ waitUntil: 'networkidle2' });
    assert.equal(timers.getTimerOrThrow('override').state, 'running');
    await page.goto(`${base.replace('/overlays/display.html', '/variable-displays.html')}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('button[data-builder-view="appearance"]');
    await page.click('button[data-builder-view="appearance"]');
    await page.waitForSelector('[data-cd-style="fontFamily"]');
    const families = await page.$$eval('[data-cd-style="fontFamily"] option', options => options.map(option => option.value));
    assert.ok(families.includes('Fixture Custom Font'), 'uploaded fonts must be available in the countdown picker');
    await page.select('[data-cd-style="fontFamily"]', 'Fixture Custom Font');
    assert.equal(await page.$eval('[data-cd-style="fontFamily"]', select => select.value), 'Fixture Custom Font');
    assert.deepEqual(errors, []);
});

test('displays validate ordered sections, fixed cells, type boundaries and read-only role paths', () => {
    assert.throws(() => normalizeDisplay({ kind: 'chart' }), /Unsupported/);
    assert.throws(() => normalizeDisplay({ sections: [{ items: [{ itemId: 'sword' }, { itemId: 'sword' }] }] }), /once/);
    assert.throws(() => normalizeDisplay({ layout: { mode: 'fixed' }, sections: [{ items: [{ itemId: 'a', cell: 0 }, { itemId: 'b', cell: 0 }] }] }), /same cell/);
    const flow = normalizeDisplay({ ...fixture.display, layout: { mode: 'flow' } });
    assert.deepEqual(flow.sections[0].items.map(item => item.cell), [0, 1, 2]);
    const sets = globalThis.structuredClone(fixture.sets);
    const before = globalThis.structuredClone(sets);
    assert.equal(resolveDisplayOwner(sets, fixture.binding('p1')).entry.id, 'river');
    assert.equal(resolveDisplayOwner(sets, fixture.binding('p2')).entry.id, 'sky');
    assert.equal(resolveDisplayOwner(sets, { setId: 'people', selector: 'slot:2' }).entry.id, 'sky');
    assert.equal(resolveDisplayOwner(sets, { setId: 'people', selector: 'entry:river' }).entry.id, 'river');
    assert.equal(resolveDisplayOwner(sets, { ...fixture.binding('p1'), path: ['missing'] }).entry, undefined);
    sets[2].slots = [null];
    assert.equal(resolveDisplayOwner(sets, fixture.binding('p1')).entry, undefined);
    sets[2].slots = before[2].slots;
    assert.deepEqual(sets, before, 'source resolution never changes live selections or progress');
    const overlay = normalizeCustomOverlay({ id: 'fixture', elements: [{ id: 'p1', type: 'data-display', display: fixture.binding('p1') }] });
    assert.deepEqual(overlay.elements[0].display, normalizeDisplayBinding(fixture.binding('p1')));
    assert.equal(overlay.elements[0].type, 'data-display');
    const share = createShareBundleService({ getCustomOverlays: () => ({ fixture: overlay }) });
    assert.throws(() => share.buildShareZip([{ type: 'overlay', id: 'fixture' }]), /full backup/);
});

test('display API saves atomically, persists, reloads after restore and broadcasts CRUD changes', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-displays-'));
    const changes = [];
    let dependencies = [];
    const service = createDisplays({ dataDir: dir, onChange: state => changes.push(state), getDependencies: () => dependencies });
    const route = createRoutes(service);
    const server = http.createServer(async (req, res) => {
        if (!await route(req, res, new URL(req.url, 'http://fixture.local'))) { res.writeHead(404); res.end(); }
    });

    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(async () => { await new Promise(resolve => server.close(resolve)); fs.rmSync(dir, { recursive: true, force: true }); });
    const url = `http://127.0.0.1:${server.address().port}/api/variable-displays`;
    const save = await fetch(url, { method: 'POST', body: JSON.stringify(fixture.display) });
    assert.equal(save.status, 200);
    assert.deepEqual(await save.json(), fixture.display);
    assert.deepEqual(createDisplays({ dataDir: dir }).get(fixture.display.id), fixture.display);
    const oldRevision = service.getRevision();
    const update = await fetch(`${url}/${fixture.display.id}`, { method: 'PUT', body: JSON.stringify({ ...fixture.display, name: 'Updated layout' }) });
    assert.equal((await update.json()).name, 'Updated layout');
    assert.ok(service.getRevision() > oldRevision);
    assert.equal((await (await fetch(url)).json()).displays.length, 1);
    assert.equal((await fetch(`${url}/missing`)).status, 404);
    assert.equal((await fetch(url, { method: 'POST', body: '{"catalogId":""}' })).status, 400);
    assert.equal((await fetch(url, { method: 'POST', body: '{bad}' })).status, 400);
    assert.equal((await fetch(url, { method: 'PATCH' })).status, 405);
    dependencies = [{ kind: 'overlay', id: 'show', label: 'Show / Player 1 inventory' }];
    assert.deepEqual((await (await fetch(`${url}/${fixture.display.id}/dependencies`)).json()).dependencies, dependencies);
    const blocked = await fetch(`${url}/${fixture.display.id}`, { method: 'DELETE' });
    assert.equal(blocked.status, 409);
    assert.deepEqual((await blocked.json()).dependencies, dependencies);
    assert.ok(service.get(fixture.display.id), 'referenced designs remain saved');
    dependencies = [];
    assert.equal((await fetch(`${url}/${fixture.display.id}`, { method: 'DELETE' })).status, 200);
    assert.equal(service.get(fixture.display.id), null);
    fs.writeFileSync(path.join(dir, 'variable-displays.json'), JSON.stringify([fixture.display]));
    service.reload();
    assert.equal(service.get(fixture.display.id).name, fixture.display.name);
    assert.equal(changes.length, 3);
    assert.equal(changes.at(-1).displays.length, 0);
    assert.equal(fs.existsSync(path.join(dir, 'variable-displays.json.tmp')), false);
});

test('table rows follow saved order, typed linked fields, scopes and live list assignments without changing data', () => {
    const sets = globalThis.structuredClone(fixture.sets);
    const original = globalThis.structuredClone(sets);
    const table = normalizeDisplay({ ...fixture.table, table: { ...fixture.table.table, rowOrder: ['later', 'tonight'] } });
    const rows = binding => getDisplayRows(sets, table, binding).entries.map(entry => entry.id);
    assert.deepEqual(rows({}), ['later', 'tonight']);
    assert.deepEqual(rows({ rows: 'slots' }), ['tonight']);
    assert.deepEqual(rows({ rows: 'active' }), ['tonight']);
    assert.equal(displayFieldValue(sets, sets[2], sets[2].roster[0], 'p1.$label').value, 'River Vale');
    assert.equal(displayFieldValue(sets, sets[2], sets[2].roster[0], 'duration').value, '45m');
    assert.equal(displayFieldValue(sets, sets[2], sets[2].roster[0], 'p1.missing').value, '');
    assert.deepEqual(getDisplayRows(sets, { ...table, table: { ...table.table, sortKey: 'start' } }, {}).entries.map(entry => entry.id), ['tonight', 'later']);
    assert.throws(() => normalizeDisplay({ ...table, table: { columns: [{ key: 'start' }, { key: 'start' }] } }), /unique field/);
    assert.deepEqual(sets, original, 'sorting and row selection do not mutate rosters or live slots');
    sets[2].slots = [null];
    assert.deepEqual(rows({ rows: 'active' }), []);
    assert.deepEqual(rows({ setId: 'schedule', path: ['missing'] }), []);
    sets.push({ id: 'show', slotsCount: 1, slots: ['now'], fields: [{ key: 'events', type: 'ref_list', targetSet: 'schedule' }], roster: [{ id: 'now', values: { events: ['later', 'tonight'] } }] });
    assert.deepEqual(rows({ setId: 'show', fields: ['events'] }), ['later', 'tonight']);
    assert.deepEqual(rows({ setId: 'show', fields: ['unknown'] }), []);
});

test('migrated badge sources use the same canonical binding as new display placements', () => {
    const bind = source => normalizeDisplayBinding({ displayId: 'badge', badgeSource: source });
    assert.deepEqual(bind({ setId: 'people', filterMode: 'inGroup' }), normalizeDisplayBinding({ displayId: 'badge', setId: 'people', rows: 'group' }));
    assert.equal(bind({ setId: 'people', filterMode: 'inGroup', onlySelected: true }).rows, 'group-slots');
    const linked = bind({ filterMode: 'linked', linkedSource: { setId: 'schedule', selector: 'slot:1', fields: ['p2', 'p1'] } });
    assert.equal(linked.setId, 'schedule');
    assert.deepEqual(linked.fields, ['p2', 'p1']);
    assert.equal(Object.hasOwn(linked, 'badgeSource'), false);
    const tracker = bind({ filterMode: 'checklist', linkedSource: { setId: 'people', selector: 'entry:river', fields: ['gear'] }, showMode: 'active' });
    assert.equal(tracker.tracker, 'gear');
    assert.deepEqual(getDisplayRows(fixture.sets, { catalogId: 'equipment' }, tracker).entries.map(entry => entry.id), ['sword', 'shield']);
    const sets = globalThis.structuredClone(fixture.sets);
    sets[0].roster[0].enabled = false;
    assert.deepEqual(getDisplayRows(sets, { catalogId: 'equipment' }, tracker).entries.map(entry => entry.id), ['shield']);
});

test('saved inventories render independently in production/editor and update live without iframe reloads', { timeout: 90000 }, async t => {
    const sets = globalThis.structuredClone(fixture.sets);
    let display = globalThis.structuredClone(fixture.display);
    let revision = 1;
    const overlay = normalizeCustomOverlay({
        id: 'fixture', name: 'Fictional inventory show', canvas: { width: 1280, height: 720 },
        elements: ['p1', 'p2'].map((role, index) => ({ id: role, type: 'data-display', name: role,
            x: index * 600, y: 0, width: 560, height: 360, display: fixture.binding(role) }))
    });
    const router = createStaticRouter({ rootDir: path.resolve(__dirname, '..'), publicDir: path.resolve(__dirname, '../public') });
    const server = http.createServer((req, res) => {
        const url = new URL(req.url, 'http://fixture.local');
        if (url.pathname.startsWith('/api/variable-displays') && ['POST', 'PUT'].includes(req.method)) {
            let body = '';
            req.on('data', chunk => { body += chunk; });
            req.on('end', () => {
                display = normalizeDisplay(JSON.parse(body));
                revision++;
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(display));
            });
            return;
        }
        if (url.pathname.startsWith('/api/')) {
            res.setHeader('Content-Type', 'application/json');
            const data = url.pathname === '/api/variable-displays' ? { displays: [display], revision, themes: [{ id: 'fixture-theme', name: 'Fixture theme', bgMode: 'gradient' }] }
                : url.pathname === '/api/variables' ? { sets, variables: [], variableSetsEnabled: true }
                    : url.pathname === '/api/status' ? { modules: { variableSets: true }, variableDisplaysRevision: revision }
                        : url.pathname === '/api/custom-overlays/fixture' ? overlay
                            : url.pathname.endsWith('/page') ? { page: 'page-1' } : {};
            res.end(JSON.stringify(data));
        } else if (!router.handleRequest(req, res)) { res.writeHead(404); res.end(); }
    });
    const wss = new WebSocketServer({ server });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
    t.after(async () => {
        await browser.close();
        wss.clients.forEach(socket => socket.terminate());
        await new Promise(resolve => wss.close(resolve));
        await new Promise(resolve => server.close(resolve));
    });
    const origin = `http://127.0.0.1:${server.address().port}`;
    const errors = [];
    const open = async route => {
        const page = await browser.newPage();
        await page.setViewport({ width: 1366, height: 768 });
        page.on('pageerror', error => errors.push(error.message));
        await page.setRequestInterception(true);
        page.on('request', request => request.url().startsWith(origin) || request.url().startsWith('data:')
            ? request.continue() : request.respond({ status: 200, body: '' }));
        await page.goto(origin + route);
        return page;
    };
    const runtime = await open('/custom-overlay.html?id=fixture');
    await runtime.waitForSelector('[data-display-item="sword"][data-level="2"]');
    assert.equal(await runtime.$$eval('[data-display-item="sword"]', nodes => nodes.map(node => node.dataset.level).join(',')), '2,0');
    assert.equal(await runtime.$eval('[data-display-item="boots"]', node => node.style.gridColumn), '4');
    const dimensions = await runtime.$eval('[data-display-item="sword"]', node => ({ w: node.getBoundingClientRect().width, font: parseFloat(getComputedStyle(node).fontSize) }));
    assert.ok(dimensions.w > 40 && dimensions.font > 5, 'grid and font scale into placement');
    const editor = await open('/custom-overlay-editor.html?id=fixture&select=p1');
    await editor.waitForSelector('[data-path="display.displayId"]');
    await editor.waitForSelector('[data-display-item="sword"][data-level="2"]');
    const bind = await editor.$eval('[data-path="display.path.0"]', select => select.options[select.selectedIndex].text);
    assert.match(bind, /Player 1/);
    assert.match(await editor.$eval('[data-display-source-state]', node => node.textContent), /Schedule.*Active entry.*Player 1.*Equipment.*River Vale/);
    assert.equal(await editor.$('[data-add="image-group"]'), null, 'Group Strip is not available in the editor');
    const send = (type, data) => wss.clients.forEach(socket => socket.send(JSON.stringify({ type, data })));
    await runtime.bringToFront();
    sets[1].roster[0].values.gear.sword = 1;
    send('variables-update', { sets, variables: [] });
    await runtime.waitForSelector('[data-display-item="sword"][data-level="1"]');
    await editor.bringToFront();
    await editor.waitForSelector('[data-display-item="sword"][data-level="1"]');
    assert.equal(sets[1].roster[1].values.gear.sword, undefined, 'P2 progress remains independent');
    await runtime.bringToFront();
    display.sections[0].title = 'Shared weapons';
    revision++;
    send('variable-displays-update', { displays: [display], revision });
    await runtime.waitForFunction(() => document.body.textContent.match(/Shared weapons/g)?.length === 2);
    sets[2].roster[0].values.p1 = 'sky';
    send('variables-update', { sets, variables: [] });
    await runtime.waitForFunction(() => [...document.querySelectorAll('[data-display-item="sword"]')].every(node => node.dataset.level === '0'));
    await editor.bringToFront();
    await editor.waitForFunction(() => document.querySelector('[data-display-source-state]')?.textContent.includes('Sky Meadow'));
    await runtime.bringToFront();
    sets[0].roster[0].enabled = false;
    send('variables-update', { sets, variables: [] });
    await runtime.waitForFunction(() => !document.querySelector('[data-display-item="sword"]'));
    sets[2].slots = [null];
    send('variables-update', { sets, variables: [] });
    await runtime.waitForFunction(() => !document.querySelector('.sp-variable-display'));
    assert.equal(await runtime.$('iframe'), null);
    const builder = await open('/variable-displays.html?id=fictional-inventory');
    await builder.waitForSelector('#display-preview .sp-variable-display');
    assert.equal(await builder.$eval('#dirty-state', node => node.textContent), 'Saved', 'opening an inventory does not create unsaved formatting');
    await builder.select('[data-bind="textFormats.label"]', 'short');
    assert.equal(await builder.$eval('#dirty-state', node => node.textContent), 'Unsaved changes');
    await builder.$eval('#display-name', input => { input.value = 'Updated expedition'; input.dispatchEvent(new Event('input', { bubbles: true })); });
    await builder.click('#save-display');
    await builder.waitForFunction(() => !document.querySelector('#save-display').disabled);
    assert.equal(display.name, 'Updated expedition', 'focused Builder persists the complete shared design');
    assert.equal(display.textFormats.label, 'short');
    assert.equal(await builder.$eval('#dirty-state', node => node.textContent), 'Saved', 'saving does not immediately dirty the builder');
    const controls = await builder.evaluate(() => [...document.querySelectorAll('input[type="color"]')].map(input => input.id));
    if (controls.length) {
        assert.equal(await builder.evaluate(() => {
            const input = document.querySelector('input[type="color"]');
            input.value = '#ff8844';
            input.dispatchEvent(new Event('input', { bubbles: true }));
            return input.isConnected;
        }), true, 'color controls remain mounted during native picker input');
    }
    await builder.select('#builder-theme-select', 'fixture-theme');
    await builder.evaluate(() => document.querySelector('[data-action="pure-text-style"]').click());
    await builder.waitForFunction(() => {
        const card = document.querySelector('#display-preview .sp-variable-display > div');
        return card && getComputedStyle(card).backgroundColor === 'rgba(0, 0, 0, 0)' && !card.querySelector('img');
    });
    await builder.click('#save-display');
    await builder.waitForFunction(() => !document.querySelector('#save-display').disabled);
    assert.equal(display.style.bgMode, 'transparent');
    assert.equal(display.style.showImages, false);
    assert.equal(display.style.textShadow, 'crisp');
    assert.ok(display.themeOverrides.includes('bgMode') && display.themeOverrides.includes('borderWidth'), 'text-only preset overrides the linked theme');
    for (const width of [1366, 390]) {
        await builder.setViewport({ width, height: 768 });
        assert.equal(await builder.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, `Builder fits ${width}px viewport`);
    }
    sets[2].slots = ['tonight'];
    send('variables-update', { sets, variables: [] });
    const directory = await open('/placeholders.html');
    await directory.waitForSelector('[data-copy="{{var.schedule_1_p1.field.name}}"]');
    await directory.$eval('#q', input => { input.value = 'Sky Meadow'; input.dispatchEvent(new Event('input', { bubbles: true })); });
    await directory.waitForSelector('[data-copy="{{var.schedule_1_p1.field.name}}"]');
    assert.match(await directory.$eval('[data-copy="{{var.schedule_1_p1.field.name}}"]', node => node.closest('tr').textContent), /Schedule.*Player 1.*Name/);
    assert.equal(await directory.$eval('#chat-tokens-card', node => node.hidden), true, 'unrelated chat-only tokens do not leave an empty search section');
    await directory.$eval('#q', input => { input.value = 'Schedule Player 1 Name'; input.dispatchEvent(new Event('input', { bubbles: true })); });
    await directory.waitForSelector('[data-copy="{{var.schedule_1_p1.field.name}}"]');
    await editor.bringToFront();
    await editor.evaluate(() => document.querySelector('[data-add="text"]').click());
    await editor.waitForSelector('#prop-content');
    await editor.focus('#prop-content');
    await editor.type('#prop-content', '{{Schedule Player 1 Name');
    const suggestion = '#placeholder-ac.open [data-token="var.schedule_1_p1.field.name"]';
    await editor.waitForSelector(suggestion);
    assert.match(await editor.$eval(suggestion, node => node.textContent), /Sky Meadow/);
    await editor.click(suggestion);
    assert.match(await editor.$eval('#prop-content', node => node.value), /\{\{var\.schedule_1_p1\.field\.name\}\}/, 'readable multiword autocomplete inserts the real linked token');
    assert.deepEqual(errors, []);
});


test('table library, overlay editor and production share ordered typed rows and live field updates', { timeout: 60000 }, async t => {
    const sets = globalThis.structuredClone(fixture.sets);
    let table = globalThis.structuredClone(fixture.table);
    const overlay = normalizeCustomOverlay({
        id: 'table-fixture', canvas: { width: 1280, height: 720 },
        elements: [{ id: 'schedule-table', type: 'data-display', width: 1100, height: 400, display: { displayId: table.id, rows: 'all' } }]
    });
    const router = createStaticRouter({ rootDir: path.resolve(__dirname, '..'), publicDir: path.resolve(__dirname, '../public') });
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://fixture.local');
        if (url.pathname.startsWith('/api/')) {
            if (url.pathname.startsWith('/api/variable-displays') && ['PUT', 'POST'].includes(req.method)) {
                let body = '';
                for await (const chunk of req) body += chunk;
                table = normalizeDisplay(JSON.parse(body));
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(table));
                return;
            }
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(url.pathname === '/api/variable-displays' ? { displays: [table], revision: 1 }
                : url.pathname === '/api/variables' ? { sets, variables: [], variableSetsEnabled: true }
                    : url.pathname === '/api/status' ? { modules: { variableSets: true }, variableDisplaysRevision: 1 }
                        : url.pathname === '/api/custom-overlays/table-fixture' ? overlay : {}));
        } else if (!router.handleRequest(req, res)) { res.writeHead(404); res.end(); }
    });
    const sockets = new WebSocketServer({ server });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
    t.after(async () => {
        await browser.close();
        sockets.clients.forEach(socket => socket.terminate());
        await new Promise(resolve => sockets.close(resolve));
        await new Promise(resolve => server.close(resolve));
    });
    const origin = `http://127.0.0.1:${server.address().port}`;
    const errors = [];
    const pages = [];
    for (const route of ['/custom-overlay.html?id=table-fixture', '/custom-overlay-editor.html?id=table-fixture&select=schedule-table', `/variable-displays.html?id=${table.id}`]) {
        const page = await browser.newPage();
        page.on('pageerror', error => errors.push(error.message));
        await page.setRequestInterception(true);
        page.on('request', request => request.url().startsWith(origin) || request.url().startsWith('data:')
            ? request.continue() : request.respond({ status: 200, body: '' }));
        await page.goto(origin + route);
        await page.waitForSelector('.sp-display-table [data-display-row="tonight"]');
        assert.deepEqual(await page.$$eval('.sp-display-table tbody tr', rows => rows.map(row => row.dataset.displayRow)), ['tonight', 'later']);
        assert.equal(await page.$eval('[data-display-row="tonight"] [data-display-column="p1.$label"]', cell => cell.textContent), 'River Vale');
        assert.equal(await page.$eval('[data-display-row="tonight"] [data-display-column="duration"]', cell => cell.textContent), '45m');
        pages.push(page);
    }
    sets[2].roster[0].values.duration = '50m';
    sockets.clients.forEach(socket => socket.send(JSON.stringify({ type: 'variables-update', data: { sets, variables: [] } })));
    for (const page of pages) {
        await page.bringToFront();
        await page.waitForFunction(() => document.querySelector('[data-display-row="tonight"] [data-display-column="duration"]')?.textContent === '50m');
    }
    assert.equal(await pages[0].evaluate(({ table, sets }) => {
        const host = document.createElement('div');
        host.style.cssText = 'position:fixed;top:0;left:0;width:700px;height:220px';
        document.body.append(host);
        const definition = { ...table, style: { ...table.style, fontSize: 60 }, table: { ...table.table, rowHeight: 20, headerHeight: 20 } };
        window.OverlayShared.renderVariableDisplay(host, { display: { displayId: table.id } }, { variableDisplays: [definition], variableSets: sets });
        const root = host.querySelector('.sp-display-table').getBoundingClientRect();
        const last = host.querySelector('tbody tr:last-child').getBoundingClientRect();
        host.remove();
        return last.bottom <= root.bottom + 1;
    }, { table, sets }), true, 'large fonts expand logical row heights and remain inside the scaled placement');
    const builder = pages[2];
    await builder.$eval('#table-column-editor [data-column="0"] [data-path="label"]', input => {
        input.value = 'Goes live';
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await builder.evaluate(() => {
        const dragDrop = (fromSel, toSel) => {
            const from = document.querySelector(fromSel);
            const to = document.querySelector(toSel);
            const dt = new window.DataTransfer();
            from.dispatchEvent(new window.DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
            to.dispatchEvent(new window.DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
            to.dispatchEvent(new window.DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
            from.dispatchEvent(new window.DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: dt }));
        };
        dragDrop('#table-column-editor [data-column="0"]', '#table-column-editor [data-column="1"]');
        dragDrop('.table-row-item[data-row="later"]', '.table-row-item[data-row="tonight"]');
    });
    await builder.click('#save-display');
    await builder.waitForFunction(() => document.querySelector('#dirty-state').textContent === 'Saved');
    assert.equal(table.table.columns[1].label, 'Goes live');
    assert.deepEqual(table.table.rowOrder, ['later', 'tonight']);
    await builder.reload();
    await builder.waitForSelector('.sp-display-table [data-display-row="later"]');
    assert.deepEqual(await builder.$$eval('.sp-display-table tbody tr', rows => rows.map(row => row.dataset.displayRow)), ['later', 'tonight'], 'saved row order survives reopening the designer');
    assert.equal(await builder.$eval('.sp-display-table thead th:nth-child(2)', cell => cell.textContent), 'Goes live');
    assert.deepEqual(errors, []);
});


test('saved displays offer compact cards and a persistent responsive list with the same actions', { timeout: 30000 }, async t => {
    const router = createStaticRouter({ rootDir: path.resolve(__dirname, '..'), publicDir: path.resolve(__dirname, '../public') });
    const displays = [
        { ...fixture.badge, name: 'Alpha fictional badge' },
        { ...fixture.table, name: 'Beta fictional table' }
    ];
    const server = http.createServer((req, res) => {
        const url = new URL(req.url, 'http://fixture.local');
        if (url.pathname.startsWith('/api/')) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(url.pathname === '/api/variable-displays' ? { displays, revision: 1 }
                : url.pathname === '/api/variables' ? { sets: fixture.sets, variables: [], variableSetsEnabled: true }
                    : url.pathname === '/api/status' ? { modules: { variableSets: true }, variableDisplaysRevision: 1 } : {}));
        } else if (!router.handleRequest(req, res)) { res.writeHead(404); res.end(); }
    });
    const sockets = new WebSocketServer({ server });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
    t.after(async () => {
        await browser.close();
        sockets.clients.forEach(socket => socket.terminate());
        await new Promise(resolve => sockets.close(resolve));
        await new Promise(resolve => server.close(resolve));
    });
    const origin = `http://127.0.0.1:${server.address().port}`;
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewport({ width: 1280, height: 800 });
    await page.setRequestInterception(true);
    page.on('request', request => request.url().startsWith(origin) || request.url().startsWith('data:')
        ? request.continue() : request.respond({ status: 200, body: '' }));
    await page.goto(`${origin}/variable-displays.html`);
    await page.waitForSelector('.display-list-card');
    const cardHeight = await page.$eval('.display-list-card', node => node.getBoundingClientRect().height);
    assert.ok(cardHeight < 250, `cards should be compact (${cardHeight}px)`);
    await page.click('[data-library-layout="list"]');
    assert.equal(await page.$eval('[data-library-layout="list"]', node => node.getAttribute('aria-pressed')), 'true');
    assert.ok(await page.$eval('.display-list-card', node => node.getBoundingClientRect().height) < cardHeight);
    await page.click('.display-card-menu summary');
    assert.equal(await page.$eval('.display-card-menu [data-action="duplicate"]', node => node.checkVisibility()), true);
    await page.type('#display-library-search', 'Beta');
    assert.deepEqual(await page.$$eval('.display-list-card h3', nodes => nodes.map(node => node.textContent)), ['Beta fictional table']);
    await page.reload();
    await page.waitForSelector('.display-list.is-list .display-list-card');
    assert.equal(await page.$eval('#display-library-search', node => node.value), 'Beta');
    await page.setViewport({ width: 375, height: 800 });
    const overflow = await page.evaluate(() => ({
        width: document.documentElement.scrollWidth,
        viewport: window.innerWidth,
        elements: [...document.querySelectorAll('body *')].filter(node => node.getBoundingClientRect().right > window.innerWidth + 1)
            .slice(0, 8).map(node => `${node.tagName}.${node.className}`)
    }));
    assert.ok(overflow.width <= overflow.viewport + 1, `list must fit mobile width: ${JSON.stringify(overflow)}`);
    assert.ok(await page.$('.display-list-card [data-action="edit"]'));
    await page.click('[data-library-layout="cards"]');
    assert.equal(await page.$eval('#display-list', node => node.classList.contains('is-list')), false);
    assert.deepEqual(errors, []);
});

test('badge library uses persistent active navigation and keeps placement effects out of its appearance controls', { timeout: 60000 }, async t => {
    const router = createStaticRouter({ rootDir: path.resolve(__dirname, '..'), publicDir: path.resolve(__dirname, '../public') });
    const server = http.createServer((req, res) => {
        const url = new URL(req.url, 'http://fixture.local');
        if (url.pathname.startsWith('/api/')) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(url.pathname === '/api/variable-displays' ? { displays: [fixture.badge], revision: 1 }
                : url.pathname === '/api/variables' ? { sets: fixture.sets, variables: [], variableSetsEnabled: true }
                    : url.pathname === '/api/status' ? { modules: { variableSets: true }, variableDisplaysRevision: 1 } : {}));
        } else if (!router.handleRequest(req, res)) { res.writeHead(404); res.end(); }
    });
    const sockets = new WebSocketServer({ server });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
    t.after(async () => {
        await browser.close();
        sockets.clients.forEach(socket => socket.terminate());
        await new Promise(resolve => sockets.close(resolve));
        await new Promise(resolve => server.close(resolve));
    });
    const origin = `http://127.0.0.1:${server.address().port}`;
    const page = await browser.newPage();
    await page.setViewport({ width: 1366, height: 768 });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setRequestInterception(true);
    page.on('request', request => request.url().startsWith(origin) || request.url().startsWith('data:')
        ? request.continue() : request.respond({ status: 200, body: '' }));
    await page.goto(`${origin}/variable-displays.html?id=${fixture.badge.id}`);
    await page.waitForSelector('#badge-design-controls');
    const selectedMode = () => page.evaluate(() => [...document.querySelectorAll('.tabs-nav .tab-btn.active')]
        .filter(button => ['Badge', 'Strip'].includes(button.textContent.trim())).map(button => button.textContent.trim()));
    assert.deepEqual(await selectedMode(), ['Badge'], 'shared segmented navigation visibly identifies the initial mode');
    await page.click('.preview-source-details > summary');
    await page.select('[data-source-path="setId"]', 'schedule');
    await page.click('[data-source-field][value="p1"]');
    await page.click('[data-source-field][value="p2"]');
    await page.waitForFunction(() => document.querySelectorAll('#display-preview .sp-image-group-item').length === 2);
    assert.equal(await page.$('[data-source-path="rows"]'), null, 'row selection is hidden when linked members determine the output');
    assert.match(await page.$eval('[data-display-source-state]', node => node.textContent), /Player 1.*Player 2.*2 enabled members/);
    await page.select('[data-source-path="path.0"]', 'p1');
    await page.waitForFunction(() => document.querySelectorAll('#display-preview .sp-image-group-item').length === 1);
    assert.match(await page.$eval('[data-display-source-state]', node => node.textContent), /River Vale/);
    await page.select('[data-source-path="setId"]', '');
    await page.click('.preview-source-details > summary');
    for (const width of [1280, 1320, 1366, 1512]) {
        await page.setViewport({ width, height: 768 });
        await page.$eval('#ig-zone-blueprint', node => node.scrollIntoView({ block: 'start' }));
        const workspace = await page.evaluate(() => {
            const blueprint = document.querySelector('#ig-zone-blueprint').getBoundingClientRect();
            const fields = document.querySelector('#ig-fields-list').getBoundingClientRect();
            const preview = document.querySelector('.builder-preview-column').getBoundingClientRect();
            return {
                sideBySide: blueprint.right <= fields.left + 1 && fields.right <= preview.left + 1,
                blueprintWidth: blueprint.width,
                previewWidth: preview.width,
                fieldWidth: fields.width,
                visibleFieldHeight: Math.min(fields.bottom, window.innerHeight) - Math.max(fields.top, 0),
                controlHeight: document.querySelector('.ig-field-row.is-selected select').getBoundingClientRect().height,
                fits: document.documentElement.scrollWidth <= window.innerWidth + 1
            };
        });
        assert.equal(workspace.sideBySide, true, `blueprint, fields and preview have separate columns at ${width}px`);
        assert.ok(workspace.blueprintWidth >= (width >= 1320 ? 345 : 295), `blueprint has room for its zone map (${workspace.blueprintWidth}px)`);
        assert.ok(workspace.previewWidth >= (width >= 1320 ? 395 : 315), `live preview has a readable laptop column (${workspace.previewWidth}px)`);
        assert.ok(workspace.fieldWidth >= 420, `field settings retain a readable width (${workspace.fieldWidth}px)`);
        assert.ok(workspace.visibleFieldHeight >= 320, `field settings have usable laptop height (${workspace.visibleFieldHeight}px)`);
        assert.ok(workspace.controlHeight <= 30, `laptop field controls are condensed (${workspace.controlHeight}px)`);
        assert.equal(workspace.fits, true, `badge workspace fits ${width}px without horizontal scrolling`);
    }
    await page.setViewport({ width: 1366, height: 768 });
    await page.evaluate(() => [...document.querySelectorAll('.tabs-nav .tab-btn')].find(button => button.textContent.trim() === 'Strip').click());
    assert.deepEqual(await selectedMode(), ['Strip']);
    assert.equal(await page.evaluate(() => {
        const buttons = [...document.querySelectorAll('.tabs-nav .tab-btn')].filter(button => ['Badge', 'Strip'].includes(button.textContent.trim()));
        return buttons.every(button => button.getAttribute('aria-selected') === String(button.classList.contains('active')));
    }), true, 'accessible selection matches visible selection');
    const backgrounds = await page.evaluate(() => {
        const buttons = [...document.querySelectorAll('.tabs-nav .tab-btn')].filter(button => ['Badge', 'Strip'].includes(button.textContent.trim()));
        return buttons.map(button => getComputedStyle(button).backgroundColor);
    });
    assert.notEqual(backgrounds[0], backgrounds[1], 'the active segmented button has a visibly different background');
    await page.reload();
    await page.waitForSelector('#badge-design-controls');
    assert.deepEqual(await selectedMode(), ['Strip'], 'reloading retains the designer mode');
    await page.evaluate(() => [...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Appearance').click());
    const genericEffects = await page.evaluate(() => [...document.querySelectorAll('input, select')]
        .filter(input => input.getClientRects().length)
        .flatMap(input => [...input.attributes].filter(attribute => /path|name/.test(attribute.name)).map(attribute => attribute.value))
        .filter(path => /^(?:badge\.)?(?:mediaFilter\.|style\.(?:opacity|rotation|blendMode|shadow|border|animation))/.test(path)));
    assert.deepEqual(genericEffects, [], 'outer placement effects belong to the overlay inspector, not the library');
    assert.deepEqual(await page.evaluate(({ definition, sets }) => {
        const host = document.createElement('div');
        host.style.cssText = 'width:720px;height:220px;background:rgb(17,34,51);opacity:0.4;border:5px solid red';
        document.body.append(host);
        let disconnected = false;
        host._borderObserver = { disconnect: () => { disconnected = true; } };
        const element = { width: 720, height: 220, display: { displayId: definition.id }, style: { opacity: .4 } };
        const status = { variableDisplays: [definition], variableSets: sets };
        window.OverlayShared.renderVariableDisplay(host, element, status);
        const original = host.querySelector('.sp-saved-badge');
        window.OverlayShared.renderVariableDisplay(host, element, status);
        const unchanged = original === host.querySelector('.sp-saved-badge');
        element.width = 900;
        window.OverlayShared.renderVariableDisplay(host, element, status);
        const resized = original !== host.querySelector('.sp-saved-badge');
        const result = { opacity: host.style.opacity, background: host.style.backgroundColor, border: host.style.borderWidth, disconnected, unchanged, resized };
        host._borderObserver = null;
        window.OverlayShared.cleanupNode(host);
        host.remove();
        return result;
    }, { definition: fixture.badge, sets: fixture.sets }), {
        opacity: '0.4', background: 'rgb(17, 34, 51)', border: '5px', disconnected: false, unchanged: true, resized: true
    }, 'badge rendering preserves outer placement styling and observers while invalidating size-dependent content');
    assert.deepEqual(errors, []);
});

test('counter display schema, cap resolution, and service persistence', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'streampulse-counter-displays-'));
    try {
        const service = createDisplays({ dataDir: dir });
        // Standalone counter display saves without catalogId
        const saved = service.save({
            name: 'Boss Hearts',
            kind: 'counter',
            counter: {
                sourceMode: 'variables',
                variables: [{ name: 'lives', label: 'Lives', cap: null }, { name: 'deaths', label: 'Deaths', cap: 5 }],
                style: 'hearts',
                capMode: 'auto',
                readout: 'fraction'
            }
        }, 'boss_hearts');
        assert.equal(saved.kind, 'counter');
        assert.equal(saved.counter.style, 'hearts');
        assert.equal(saved.counter.variables.length, 2);
        assert.equal(saved.catalogId, '');

        // Variable Set counter display requires catalogId
        assert.throws(() => service.save({
            name: 'Set Scores',
            kind: 'counter',
            counter: { sourceMode: 'set', valueField: 'wins', style: 'tally' }
        }, 'set_scores'), /Choose an item catalog/);

        // Cap resolution: auto uses variable max, none grows dynamically, custom overrides
        const autoCfg = normalizeDisplayCounter({ capMode: 'auto', customCap: 5 });
        const customCfg = normalizeDisplayCounter({ capMode: 'custom', customCap: 3 });
        const noneCfg = normalizeDisplayCounter({ capMode: 'none', customCap: 5 });
        assert.equal(resolveCounterCap(3, autoCfg), 3);
        assert.equal(resolveCounterCap('', autoCfg), null);
        assert.equal(resolveCounterCap(null, customCfg), 3);
        assert.equal(resolveCounterCap(10, noneCfg), null);
        assert.equal(resolveCounterCap(10, noneCfg, 4), 4);

        // Readout formatting
        assert.equal(formatCounterReadout(2, 3, 'fraction'), '2 / 3');
        assert.equal(formatCounterReadout(2, 3, 'of'), '2 of 3');
        assert.equal(formatCounterReadout(7, null, 'fraction'), '7');
        assert.equal(formatCounterReadout(2, 3, 'none'), '');

        // Row resolution: standalone variables + placement override
        const customVars = [
            { name: 'lives', type: 'counter', value: '2', max: '3', step: 1, resetValue: 3 },
            { name: 'deaths', type: 'counter', value: '7', max: '', step: 1, resetValue: 0 }
        ];
        const rows = resolveCounterRows(saved, {}, { customVars });
        assert.equal(rows.length, 2);
        assert.equal(rows[0].value, 2);
        assert.equal(rows[0].cap, 3);
        assert.equal(rows[1].value, 7);
        assert.equal(rows[1].cap, 5);

        const overrideBinding = normalizeDisplayBinding({ displayId: 'boss_hearts', variableName: 'deaths' });
        assert.equal(overrideBinding.variableName, 'deaths');
        const overrideRows = resolveCounterRows(saved, overrideBinding, { customVars });
        assert.equal(overrideRows.length, 1);
        assert.equal(overrideRows[0].variableName, 'deaths');
        assert.equal(overrideRows[0].cap, null);

        // Row resolution: Variable Set numeric field
        const setDef = normalizeDisplay({
            id: 'set_wins',
            name: 'Player Wins',
            kind: 'counter',
            catalogId: 'players',
            counter: { sourceMode: 'set', valueField: 'wins', style: 'tally', capMode: 'custom', customCap: 5 }
        });
        const setRows = resolveCounterRows(setDef, {}, {
            variableSets: [{
                id: 'players',
                name: 'Players',
                fields: [{ key: 'wins', label: 'Wins', type: 'number' }],
                roster: [
                    { id: 'p1', label: 'Nova', enabled: true, values: { wins: 3 } },
                    { id: 'p2', label: 'Echo', enabled: true, values: { wins: 5 } },
                    { id: 'p3', label: 'Bench', enabled: false, values: { wins: 1 } }
                ]
            }]
        });
        assert.equal(setRows.length, 2);
        assert.equal(setRows[0].label, 'Nova');
        assert.equal(setRows[0].value, 3);
        assert.equal(setRows[0].cap, 5);
        assert.equal(setRows[1].label, 'Echo');
        assert.equal(setRows[1].value, 5);

        // Verify Variable Set counter/number field min/max/step cap persistence & step clamping
        const createVariables = require('../server/services/variables');
        const varsSvc = createVariables({ dataDir: dir });
        const createdSet = varsSvc.upsertSet('boss_tracker', {
            name: 'Boss Tracker',
            fields: [
                { key: 'name', label: 'Boss', type: 'text' },
                { key: 'hearts', label: 'Hearts', type: 'counter', min: 0, max: 3, step: 1 }
            ],
            roster: [{ id: 'b1', label: 'Dragon', values: { name: 'Dragon', hearts: '2' } }]
        });
        const heartsField = createdSet.fields.find(f => f.key === 'hearts');
        assert.equal(heartsField.min, 0);
        assert.equal(heartsField.max, 3);
        assert.equal(heartsField.step, 1);
        const steppedUp = varsSvc.mutateEntry('boss_tracker', 'step', { entry: 'b1', field: 'hearts', delta: 5 });
        assert.equal(steppedUp.roster[0].values.hearts, '3', 'stepping respects Variable Set field max cap');
        const steppedDown = varsSvc.mutateEntry('boss_tracker', 'step', { entry: 'b1', field: 'hearts', delta: -10 });
        assert.equal(steppedDown.roster[0].values.hearts, '0', 'stepping respects Variable Set field min bound');

        // Verify select & tags standalone variables + derived tokens + cycle/toggle/clear
        varsSvc.set('phase', {
            type: 'select',
            options: [
                { value: 'Live', label: 'Live Now', color: '#22c55e', icon: 'fa-solid fa-signal' },
                { value: 'BRB', label: 'Be Right Back', color: '#f59e0b', icon: 'fa-solid fa-mug-hot' }
            ],
            value: 'Live'
        });
        assert.equal(varsSvc.values().phase, 'Live Now');
        assert.equal(varsSvc.values().phase_color, '#22c55e');
        assert.equal(varsSvc.values().phase_icon, 'fa-solid fa-signal');
        varsSvc.cycleSelect('phase', 1);
        assert.equal(varsSvc.values().phase, 'Be Right Back');
        assert.equal(varsSvc.values().phase_color, '#f59e0b');

        varsSvc.set('modifiers', {
            type: 'tags',
            options: [{ value: 'Hardcore', color: '#ef4444' }, { value: 'NoHit', label: 'No Hit', color: '#a855f7' }],
            items: ['Hardcore']
        });
        assert.equal(varsSvc.values().modifiers, 'Hardcore');
        assert.equal(varsSvc.values().modifiers_count, '1');
        varsSvc.toggleVar('modifiers', 'NoHit');
        assert.equal(varsSvc.values().modifiers, 'Hardcore, No Hit');
        assert.equal(varsSvc.values().modifiers_count, '2');
        varsSvc.clearTags('modifiers');
        assert.equal(varsSvc.values().modifiers_count, '0');

        // Verify Variable Set resetSetColumn
        varsSvc.mutateEntry('boss_tracker', 'set', { entry: 'b1', field: 'hearts', value: '3' });
        const resetRes = varsSvc.resetSetColumn('boss_tracker', 'hearts');
        assert.equal(resetRes.roster[0].values.hearts, '0');

        // Verify Bingo display persistence, toggle/shuffle/reset, and row/col/diagonal line detection
        const { detectBingoLines } = require('../shared/display-bingo.cjs');
        const bingoSaved = service.save({
            name: 'Stream Bingo',
            kind: 'bingo',
            bingo: { size: 3, freeSpace: true, stampStyle: 'dauber' }
        }, 'stream_bingo');
        assert.equal(bingoSaved.kind, 'bingo');
        service.toggleBingoCell('stream_bingo', 0, true);
        service.toggleBingoCell('stream_bingo', 8, true);
        const bState = service.getBingoState('stream_bingo');
        assert.deepEqual(bState.stamped, [0, 8]);
        // With center free space (4) + cells 0 & 8 -> main diagonal Bingo!
        const diag = detectBingoLines(3, new Set([0, 4, 8]));
        assert.equal(diag.count, 1);
        assert.equal(diag.winningCells.has(4), true);
        service.resetBingo('stream_bingo');
        assert.deepEqual(service.getBingoState('stream_bingo').stamped, []);
        const shuffled = service.shuffleBingo('stream_bingo', 9);
        assert.equal(shuffled.order.length, 9);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('counter display builder renders hearts, 5-count slashed tallies, caps, and overflow cleanly', { timeout: 60000 }, async t => {
    const sets = globalThis.structuredClone(fixture.sets);
    const variables = [
        { name: 'hearts', type: 'counter', value: '2', max: '3', step: 1, resetValue: 3 },
        { name: 'deaths', type: 'counter', value: '7', max: '', step: 1, resetValue: 0 }
    ];
    let displays = [];
    const router = createStaticRouter({ rootDir: path.resolve(__dirname, '..'), publicDir: path.resolve(__dirname, '../public') });
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://fixture.local');
        if (url.pathname.startsWith('/api/')) {
            if (url.pathname.startsWith('/api/variable-displays') && ['POST', 'PUT'].includes(req.method)) {
                let body = '';
                for await (const chunk of req) body += chunk;
                const saved = normalizeDisplay(JSON.parse(body), 'counter_1');
                displays = [saved];
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ display: saved }));
                return;
            }
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(
                url.pathname === '/api/variable-displays' ? { displays, revision: 1 }
                    : url.pathname === '/api/variables' ? { sets, variables, variableSetsEnabled: true }
                        : url.pathname === '/api/status' ? { modules: { variableSets: true, variableSettings: true }, variableDisplaysRevision: 1 }
                            : {}
            ));
        } else if (!router.handleRequest(req, res)) { res.writeHead(404); res.end(); }
    });
    const sockets = new WebSocketServer({ server });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
    t.after(async () => {
        await browser.close();
        sockets.clients.forEach(socket => socket.terminate());
        await new Promise(resolve => sockets.close(resolve));
        await new Promise(resolve => server.close(resolve));
    });
    const origin = `http://127.0.0.1:${server.address().port}`;
    const errors = [];
    const page = await browser.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.setRequestInterception(true);
    page.on('request', request => request.url().startsWith(origin) || request.url().startsWith('data:')
        ? request.continue() : request.respond({ status: 200, body: '' }));

    await page.goto(`${origin}/variable-displays.html?kind=counter`);
    await page.waitForSelector('#counter-design-controls [data-counter-style="hearts"]');

    // Switch to hearts: hearts var has value 2, max 3 -> 2 filled hearts + 1 outlined empty heart
    await page.click('[data-counter-style="hearts"]');
    await page.waitForSelector('.sp-counter-display[data-counter-style="hearts"]');
    await page.click('button[data-builder-view="appearance"]');
    await page.waitForSelector('#counter-appearance-controls [data-counter-theme="esports"]');
    await page.click('[data-counter-theme="esports"]');
    await page.waitForSelector('.sp-counter-display[data-counter-theme="esports"]');
    await page.click('[data-counter-theme="cozy"]');
    await page.waitForSelector('.sp-counter-display[data-counter-theme="cozy"]');
    await page.select('[data-surface-field="bgMode"]', 'gradient');
    await page.select('[data-surface-field="bgGradientType"]', 'conic');
    await page.$eval('[data-surface-field="bgGradientAngle"]', input => {
        input.value = '0';
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.select('[data-surface-field="fontWeight"]', '700');
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.sp-counter-row')).backgroundImage.includes('conic-gradient'));
    await page.click('button[data-builder-view="design"]');
    const heartStats = await page.evaluate(() => ({
        filled: document.querySelectorAll('.sp-counter-marker[data-marker-style="hearts"][data-marker-state="filled"]').length,
        empty: document.querySelectorAll('.sp-counter-marker[data-marker-style="hearts"][data-marker-state="empty"]').length,
        readout: document.querySelector('.sp-counter-readout')?.textContent
    }));
    assert.deepEqual(heartStats, { filled: 2, empty: 1, readout: '2 / 3' });

    // Test interactive +1 preview button: 2 -> 3 (cap reached) -> 4 (+1 overflow badge)
    await page.click('[data-counter-preview="+1"]');
    await page.click('[data-counter-preview="+1"]');
    await page.waitForSelector('.sp-counter-overflow-badge');
    assert.equal(await page.$eval('.sp-counter-overflow-badge', el => el.textContent), '+1');

    // Add uncapped 'deaths' (value 7) and switch to tally marks -> 1 slashed 5-group + 2 verticals
    await page.click('[data-counter-preview="reset"]');
    await page.select('#counter-var-select', 'deaths');
    await page.click('[data-counter-act="add-var"]');
    await page.click('[data-counter-style="tally"]');
    await page.waitForSelector('.sp-counter-display[data-counter-style="tally"]');
    const tallyStats = await page.evaluate(() => {
        const deathRow = document.querySelector('[data-counter-key="var:deaths"]');
        return {
            groups: deathRow.querySelectorAll('.sp-counter-tally-group').length,
            slashes: deathRow.querySelectorAll('.sp-tally-slash[data-marker-state="filled"]').length,
            readout: deathRow.querySelector('.sp-counter-readout')?.textContent
        };
    });
    assert.deepEqual(tallyStats, { groups: 2, slashes: 1, readout: '7' });

    // Save the display without needing a catalogId
    await page.click('#save-display');
    await page.waitForFunction(() => document.querySelector('#dirty-state')?.textContent === 'Saved');
    assert.equal(displays.length, 1);
    assert.equal(displays[0].kind, 'counter');
    assert.equal(displays[0].counter.bgGradientType, 'conic');
    assert.equal(displays[0].counter.bgGradientAngle, 0);
    assert.equal(displays[0].counter.fontWeight, '700');

    // Verify Operator Mode mini counter HTML helper
    const miniHtml = await page.evaluate(() => window.OverlayShared.renderMiniCounterHtml(2, 3, { style: 'hearts' }));
    assert.match(miniHtml, /data-marker-style="hearts"/);
    assert.match(miniHtml, /data-marker-state="empty"/);

    // Verify per-player {{member.color}} resolution from a Variable Set
    const memberColors = await page.evaluate(() => {
        const host = document.createElement('div');
        host.style.cssText = 'width:500px;height:200px';
        document.body.append(host);
        const def = {
            id: 'set_color_test',
            name: 'Player Pips',
            kind: 'counter',
            catalogId: 'players',
            counter: {
                sourceMode: 'set',
                valueField: 'wins',
                style: 'pips',
                capMode: 'custom',
                customCap: 3,
                filledColor: '@color'
            }
        };
        const status = {
            variableDisplays: [def],
            variableSets: [{
                id: 'players',
                name: 'Players',
                fields: [
                    { key: 'name', label: 'Name', type: 'text' },
                    { key: 'wins', label: 'Wins', type: 'counter', max: 3 },
                    { key: 'color', label: 'Color', type: 'color' }
                ],
                roster: [
                    { id: 'p1', label: 'Nova', enabled: true, values: { name: 'Nova', wins: 2, color: '#ef4444' } },
                    { id: 'p2', label: 'Echo', enabled: true, values: { name: 'Echo', wins: 1, color: '#3b82f6' } }
                ]
            }]
        };
        window.OverlayShared.renderVariableDisplay(host, { display: { displayId: 'set_color_test' } }, status);
        const fills = [...host.querySelectorAll('.sp-counter-row')].map(row =>
            row.querySelector('.sp-counter-marker[data-marker-state="filled"] circle')?.getAttribute('fill')
        );
        host.remove();
        return fills;
    });
    assert.deepEqual(memberColors, ['#ef4444', '#3b82f6'], 'Variable Set {{member.color}} gives each player their own pip color');

    // Verify half-hearts (2.5 / 3), custom icon style, meter display, and ticker display rendering
    const extraChecks = await page.evaluate(() => {
        const host = document.createElement('div');
        host.style.cssText = 'width:600px;height:200px';
        document.body.append(host);

        // Half-hearts: 2.5 / 3 -> 2 filled + 1 half
        const halfDef = {
            id: 'half_hearts', name: 'Half Hearts', kind: 'counter',
            counter: { sourceMode: 'variables', variables: [{ name: 'hp' }], style: 'hearts', capMode: 'custom', customCap: 3 }
        };
        window.OverlayShared.renderVariableDisplay(host, { display: { displayId: 'half_hearts' } }, {
            variableDisplays: [halfDef], customVars: [{ name: 'hp', type: 'counter', value: '2.5', max: '3' }]
        });
        const halfCounts = {
            filled: host.querySelectorAll('[data-marker-state="filled"]').length,
            half: host.querySelectorAll('[data-marker-state="half"]').length
        };

        // Meter display (HP bar + thresholds)
        const meterDef = {
            id: 'boss_hp', name: 'Boss HP', kind: 'meter',
            meter: { sourceMode: 'variables', variables: [{ name: 'boss_hp' }], style: 'bar', capMode: 'custom', customCap: 100, useThresholds: true, lowThreshold: 25, lowColor: '#ef4444' }
        };
        window.OverlayShared.renderVariableDisplay(host, { display: { displayId: 'boss_hp' } }, {
            variableDisplays: [meterDef], customVars: [{ name: 'boss_hp', type: 'number', value: '20', max: '100' }]
        });
        const meterPct = host.querySelector('.sp-meter-row')?.dataset.meterPct;

        // Ticker display
        const tickerDef = {
            id: 'news_bar', name: 'News', kind: 'ticker',
            ticker: { sourceMode: 'list', listVariable: 'headlines', badgeText: 'BREAKING', separator: 'diamond' }
        };
        window.OverlayShared.renderVariableDisplay(host, { display: { displayId: 'news_bar' } }, {
            variableDisplays: [tickerDef], customVars: [{ name: 'headlines', type: 'list', items: ['Match starts at 8 PM', 'New merch drop'] }]
        });
        const tickerBadge = host.querySelector('.sp-ticker-badge')?.textContent;
        const tickerItems = host.querySelectorAll('.sp-ticker-item').length; // duplicated seamless track -> 4

        // Bingo display (3x3 with center free space + diagonal 0,4,8 -> BINGO! banner)
        const bingoDef = {
            id: 'mini_bingo', name: 'Mini Bingo', kind: 'bingo',
            bingo: { sourceMode: 'custom', size: 3, freeSpace: true, showBingoBanner: true, bingoBannerText: 'BINGO!' }
        };
        window.OverlayShared.renderVariableDisplay(host, { display: { displayId: 'mini_bingo' } }, {
            variableDisplays: [bingoDef],
            bingoState: { mini_bingo: { stamped: [0, 8], order: [] } }
        });
        const bingoBanner = host.querySelector('.sp-bingo-banner')?.textContent;
        const bingoWinners = host.querySelectorAll('.sp-bingo-cell.is-winning').length;
        host.remove();
        return { halfCounts, meterPct, tickerBadge, tickerItems, bingoBanner, bingoWinners };
    });
    assert.deepEqual(extraChecks, {
        halfCounts: { filled: 2, half: 1 },
        meterPct: '20',
        tickerBadge: 'BREAKING',
        tickerItems: 4,
        bingoBanner: 'BINGO!',
        bingoWinners: 3
    }, 'half-hearts, meter threshold rendering, seamless duplicated news ticker, and Bingo line detection render cleanly');

    // Responsive check
    for (const width of [1366, 390]) {
        await page.setViewport({ width, height: 768 });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, `Counter builder fits ${width}px viewport`);
    }
    assert.deepEqual(errors, []);
});

test('checklist and carousel displays persist, handle live Companion/API controls, and clean up on delete', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-disp-new-'));
    const service = createDisplays({ dataDir: dir });
    const route = createRoutes(service);
    const server = http.createServer(async (req, res) => {
        if (!await route(req, res, new URL(req.url, 'http://fixture.local'))) { res.writeHead(404); res.end(); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(async () => {
        await new Promise(resolve => server.close(resolve));
        fs.rmSync(dir, { recursive: true, force: true });
    });
    const base = `http://127.0.0.1:${server.address().port}`;

    // 1. Checklist CRUD + live toggle/next/reset + persistence
    const savedCl = await (await fetch(`${base}/api/variable-displays`, {
        method: 'POST',
        body: JSON.stringify({
            id: 'run_goals',
            name: 'Run Goals',
            kind: 'checklist',
            checklist: { sourceMode: 'custom', title: 'GOALS', items: ['Boss 1', 'Boss 2', 'Final Boss'] }
        })
    })).json();
    assert.equal(savedCl.kind, 'checklist');
    assert.deepEqual(savedCl.checklist.items, ['Boss 1', 'Boss 2', 'Final Boss']);

    const next1 = await (await fetch(`${base}/api/variable-displays/run_goals/checklist/next`)).json();
    assert.deepEqual(next1.state.checked, [0]);
    const next2 = await (await fetch(`${base}/api/variable-displays/run_goals/checklist/next`)).json();
    assert.deepEqual(next2.state.checked, [0, 1]);
    const tog = await (await fetch(`${base}/api/variable-displays/run_goals/checklist/toggle?index=0&done=0`)).json();
    assert.deepEqual(tog.state.checked, [1]);

    // Survives reload from checklist-state.json
    const reloaded = createDisplays({ dataDir: dir });
    assert.deepEqual(reloaded.getChecklistState('run_goals').checked, [1]);

    const resetCl = await (await fetch(`${base}/api/variable-displays/run_goals/checklist/reset`)).json();
    assert.deepEqual(resetCl.state.checked, []);

    // Delete prunes checklist state
    await fetch(`${base}/api/variable-displays/run_goals`, { method: 'DELETE' });
    assert.deepEqual(service.getChecklistState('run_goals').checked, []);

    // 2. Carousel CRUD + live next/prev/goto/pause controls
    const savedCar = await (await fetch(`${base}/api/variable-displays`, {
        method: 'POST',
        body: JSON.stringify({
            id: 'sponsors',
            name: 'Sponsors',
            kind: 'carousel',
            carousel: {
                sourceMode: 'custom',
                layout: 'horizontal',
                slides: [
                    { title: 'Sponsor A', subtitle: 'Code STREAM', badge: 'PARTNER', image: '' },
                    { title: 'Sponsor B', subtitle: '10% Off', badge: 'DEAL', image: '' },
                    { title: 'Sponsor C', subtitle: 'New Drop', badge: 'LIVE', image: '' }
                ]
            }
        })
    })).json();
    assert.equal(savedCar.kind, 'carousel');
    assert.equal(savedCar.carousel.slides.length, 3);

    const carNext = await (await fetch(`${base}/api/variable-displays/sponsors/carousel/next`)).json();
    assert.equal(carNext.state.index, 1);
    const carPrev = await (await fetch(`${base}/api/variable-displays/sponsors/carousel/prev`)).json();
    assert.equal(carPrev.state.index, 0);
    const carGoto = await (await fetch(`${base}/api/variable-displays/sponsors/carousel/goto?index=2`)).json();
    assert.equal(carGoto.state.index, 2);
    const carPause = await (await fetch(`${base}/api/variable-displays/sponsors/carousel/pause?paused=1`)).json();
    assert.equal(carPause.state.paused, true);

    // 3. Carousel arrangements, typography, surface styling, and sequential/random/weighted rotation
    const { normalizeDisplayCarousel, pickNextCarouselIndex } = require('../shared/display-carousel.cjs');
    const imgOnly = normalizeDisplayCarousel({
        layout: 'grid',
        visibleCards: 4,
        contentOrder: 'title-sub-badge',
        badgePosition: 'top-right',
        dotsPosition: 'top-right',
        progressPosition: 'top',
        progressHeight: 6,
        accentBar: 'left',
        transition: 'blur',
        orderMode: 'weighted',
        imageFit: 'scale-down',
        imagePosition: 'top left',
        imagePadding: 10,
        imageBackground: '#00000044',
        backgroundEnd: '#1e1b4bcc',
        gradientAngle: 90,
        backdropBlur: 12,
        cardShadow: 'glow',
        fontFamily: "'Montserrat', sans-serif",
        subtitleFontFamily: "'Inter', sans-serif",
        autoScale: false,
        fontSize: 28,
        subtitleSize: 16,
        badgeSize: 12,
        titleWeight: 800,
        subtitleWeight: 400,
        titleTransform: 'uppercase',
        titleLetterSpacing: 1.5,
        textShadow: 'crisp',
        showTitle: false,
        slides: [
            { title: 'Rare', weight: 1, duration: 15, image: '/assets/a.png', accentColor: '#ff0055', gradientColors: ['#ff0055', '#38bdf8'], gradientPalette: 'neon_pulse' },
            { title: 'Heavy', weight: 99, image: '/assets/b.png', background: '#112233ee' }
        ]
    });
    assert.equal(imgOnly.layout, 'grid');
    assert.equal(imgOnly.visibleCards, 4);
    assert.equal(imgOnly.contentOrder, 'title-sub-badge');
    assert.equal(imgOnly.badgePosition, 'top-right');
    assert.equal(imgOnly.dotsPosition, 'top-right');
    assert.equal(imgOnly.progressPosition, 'top');
    assert.equal(imgOnly.progressHeight, 6);
    assert.equal(imgOnly.accentBar, 'left');
    assert.equal(imgOnly.transition, 'blur');
    assert.equal(imgOnly.orderMode, 'weighted');
    assert.equal(imgOnly.imageFit, 'scale-down');
    assert.equal(imgOnly.imagePosition, 'top left');
    assert.equal(imgOnly.imagePadding, 10);
    assert.equal(imgOnly.backgroundEnd, '#1e1b4bcc');
    assert.equal(imgOnly.backdropBlur, 12);
    assert.equal(imgOnly.cardShadow, 'glow');
    assert.equal(imgOnly.fontFamily, "'Montserrat', sans-serif");
    assert.equal(imgOnly.subtitleFontFamily, "'Inter', sans-serif");
    assert.equal(imgOnly.autoScale, false);
    assert.equal(imgOnly.titleTransform, 'uppercase');
    assert.equal(imgOnly.textShadow, 'crisp');
    assert.equal(imgOnly.showTitle, false);
    assert.equal(imgOnly.slides[0].accentColor, '#ff0055');
    assert.equal(imgOnly.slides[0].duration, 15);
    assert.deepEqual(imgOnly.slides[0].gradientColors, ['#ff0055', '#38bdf8']);
    assert.equal(imgOnly.slides[0].gradientPalette, 'neon_pulse');
    assert.equal(imgOnly.slides[1].weight, 99);
    assert.equal(imgOnly.slides[1].background, '#112233ee');
    // Random never repeats current index when > 1 slide
    for (let i = 0; i < 20; i++) {
        assert.notEqual(pickNextCarouselIndex(imgOnly.slides, 0, 'random', 1), 0);
    }
    // Weighted picks non-current weighted candidate
    assert.equal(pickNextCarouselIndex(imgOnly.slides, 0, 'weighted', 1, () => 0.5), 1);

    // 4. Carousel Visual Field Zones (blueprint) + Saved Badge Design normalization & resolution
    const { resolveCarouselSlides } = require('../shared/display-carousel.cjs');
    const bpNorm = normalizeDisplayCarousel({
        sourceMode: 'set',
        cardMode: 'blueprint',
        fieldLayout: [
            { key: 'avatar', zone: 'media', style: 'image' },
            { key: '$label', zone: 'body-main', style: 'title' },
            { key: 'score', zone: 'top-right', style: 'stat', label: 'PTS', suffix: ' pts', color: '#38bdf8' }
        ]
    });
    assert.equal(bpNorm.cardMode, 'blueprint');
    assert.equal(bpNorm.fieldLayout.length, 3);
    assert.equal(bpNorm.fieldLayout[2].zone, 'top-right');
    assert.equal(bpNorm.fieldLayout[2].style, 'stat');
    const bpResolved = resolveCarouselSlides(
        { catalogId: 'players', carousel: bpNorm },
        {},
        {
            variableSets: [{
                id: 'players',
                fields: [
                    { key: 'avatar', label: 'Avatar', type: 'image' },
                    { key: 'score', label: 'Score', type: 'number' }
                ],
                roster: [{ id: 'p1', label: 'Nova', values: { avatar: '/assets/nova.png', score: 42 } }]
            }]
        }
    );
    assert.equal(bpResolved.slides.length, 1);
    assert.equal(bpResolved.slides[0].resolvedFields.length, 3);
    assert.equal(bpResolved.slides[0].resolvedFields[2].value, '42');
    const badgeNorm = normalizeDisplayCarousel({
        sourceMode: 'set',
        cardMode: 'badge',
        badgeDisplayId: 'player_card',
        gradient: { enabled: true, type: 'radial', position: 'top', blendMode: 'stepped', spread: 120, repeat: true, animate: true, speed: 6, brightness: 75, contrast: 125, saturate: 90, colors: ['#ff0055', '#38bdf8', '#a855f7'] }
    });
    assert.equal(badgeNorm.cardMode, 'badge');
    assert.equal(badgeNorm.badgeDisplayId, 'player_card');
    assert.equal(badgeNorm.textFit, 'fit');
    assert.equal(badgeNorm.titleLines, 0);
    assert.equal(badgeNorm.subtitleLines, 0);
    assert.equal(badgeNorm.gradient.enabled, true);
    assert.equal(badgeNorm.gradient.type, 'radial');
    assert.equal(badgeNorm.gradient.position, 'top');
    assert.equal(badgeNorm.gradient.blendMode, 'stepped');
    assert.equal(badgeNorm.gradient.brightness, 75);
    assert.equal(badgeNorm.gradient.contrast, 125);
    assert.equal(badgeNorm.gradient.saturate, 90);
    assert.equal(badgeNorm.gradient.colors.length, 3);
});

test('escalating countdown display schema, multi-stage scaling, auto-trim formatting, and persistence', async () => {
    const {
        defaultCountdown,
        normalizeDisplayCountdown,
        evaluateCountdownEscalation,
        formatCountdownText
    } = require('../shared/display-countdown.cjs');

    const cfg = normalizeDisplayCountdown({
        ...defaultCountdown(),
        timerId: 'starting-soon',
        digitAnimation: 'slide-down',
        zeroText: 'WE ARE LIVE!'
    });
    assert.equal(cfg.timerId, 'starting-soon');
    assert.equal(cfg.stages.length, 3);
    assert.equal(cfg.autoTrimUnits, true);

    // Stage 1 (10:00 -> 1:00): starts at 22%, grows smoothly
    const atStart = evaluateCountdownEscalation(cfg, 600000, 600000);
    assert.equal(atStart.stageIndex, 0);
    assert.equal(atStart.sizePercent, 22);
    assert.equal(atStart.tickSound, 'none');

    // Stage 2 (1:00 -> 0:10): 35s remaining is halfway through stage 2
    const midWarn = evaluateCountdownEscalation(cfg, 35000, 600000);
    assert.equal(midWarn.stageIndex, 1);
    assert.ok(midWarn.sizePercent > 45 && midWarn.sizePercent < 55);
    assert.equal(midWarn.tickSound, 'soft-tick');

    // Stage 3 (0:10 -> 0:00): 0s hits full screen 96%
    const atZero = evaluateCountdownEscalation(cfg, 0, 600000);
    assert.equal(atZero.stageIndex, 2);
    assert.equal(atZero.sizePercent, 96);
    assert.equal(atZero.tickSound, 'beep');

    // Auto-trim leading zero units (single-number seconds under 1:00)
    assert.equal(formatCountdownText(3665000, cfg).text, '1:01:05');
    assert.equal(formatCountdownText(125000, cfg).text, '2:05');
    assert.equal(formatCountdownText(59000, cfg).text, '59');
    assert.equal(formatCountdownText(9000, cfg).text, '9');
    assert.equal(formatCountdownText(9400, { ...cfg, showTenthsUnder: 10 }).text, '9.4');
    assert.equal(formatCountdownText(9000, { ...cfg, autoTrimUnits: false }).text, '0:09');

    // Single-color mode (Clean White), 9-point anchor glide, colon style, borders & image background
    const cleanWhite = normalizeDisplayCountdown({
        ...defaultCountdown(),
        anchor: 'top-right',
        endAnchor: 'center',
        colonStyle: 'blink',
        useStageColors: false,
        style: {
            bgMode: 'image',
            bgImageUrl: '/assets/bg.png',
            bgImageFit: 'contain',
            bgImageOpacity: 85,
            textColor: '#ffffff',
            borderWidth: 4,
            borderStyle: 'double',
            borderGlow: { enabled: true, color: '#22d3ee', blur: 24, neon: true, inner: false },
            borderAnimation: { type: 'neon-flicker', speed: 3, size: 40, color2: '#f472b6' }
        }
    });
    assert.equal(cleanWhite.anchor, 'top-right');
    assert.equal(cleanWhite.endAnchor, 'center');
    assert.equal(cleanWhite.colonStyle, 'blink');
    assert.equal(cleanWhite.useStageColors, false);
    assert.equal(cleanWhite.style.bgMode, 'image');
    assert.equal(cleanWhite.style.bgImageUrl, '/assets/bg.png');
    assert.equal(cleanWhite.style.bgImageFit, 'contain');
    assert.equal(cleanWhite.style.bgImageOpacity, 85);
    assert.equal(cleanWhite.style.borderGlow.neon, true);
    assert.equal(cleanWhite.style.borderAnimation.type, 'neon-flicker');
    const singleColorAt5s = evaluateCountdownEscalation(cleanWhite, 5000, 600000);
    assert.equal(singleColorAt5s.textColor, '#ffffff');
    assert.equal(singleColorAt5s.glowIntensity, 0);
    assert.equal(singleColorAt5s.vignetteOpacity, 0);
    assert.equal(singleColorAt5s.tickSound, 'beep');

    // Persist through VariableDisplaysService without requiring a Variable Set
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-vd-countdown-'));
    try {
        const svc = createDisplays({
            dataDir: dir,
            broadcast() {},
            getCustomOverlays: () => [],
            getSets: () => []
        });
        const saved = svc.save({
            name: 'Starting Soon Hype',
            kind: 'countdown',
            countdown: { ...cfg, anchor: 'top-right', endAnchor: 'center', colonStyle: 'pulse' }
        });
        assert.equal(saved.kind, 'countdown');
        assert.equal(saved.countdown.timerId, 'starting-soon');
        assert.equal(saved.countdown.zeroText, 'WE ARE LIVE!');
        assert.equal(saved.countdown.endAnchor, 'center');
        assert.equal(saved.countdown.colonStyle, 'pulse');
        assert.equal(svc.getState().displays.length, 1);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('Shared Display Library Themes live-link, override, default, and Display Library Speaker Badges update live', () => {
    const { applyDisplayTheme, normalizeDisplayTheme } = require('../shared/display-themes.cjs');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-vd-themes-'));
    try {
        const svc = createDisplays({ dataDir: dir });
        // Regression: empty string id: '' must auto-generate a theme ID cleanly
        const { theme } = svc.saveTheme({
            id: '',
            name: 'Main Brand',
            fontFamily: "'Montserrat', sans-serif",
            bgMode: 'gradient',
            background: '#0a0f1ce6',
            bgGradientTo: '#1e1b4be6',
            bgGradientAngle: 90,
            surface: '#162036cc',
            color: '#f8fafc',
            mutedColor: '#94a3b8',
            accent: '#f43f5e',
            accentSecondary: '#38bdf8',
            borderWidth: 2,
            borderStyle: 'neon-tube',
            borderAnimation: 'rotating',
            borderGlow: true,
            radius: 16,
            setAsDefault: true
        }, '');
        assert.ok(theme.id.startsWith('theme-'));
        assert.equal(svc.listThemes().defaultThemeId, theme.id);
        assert.equal(theme.bgMode, 'gradient');
        assert.equal(theme.borderStyle, 'neon-tube');
        assert.equal(theme.borderAnimation, 'rotating');

        // Verify accurate mapping across counter, carousel, countdown, and bingo schemas
        const normTheme = normalizeDisplayTheme(theme);
        const counterDisp = applyDisplayTheme({ kind: 'counter', themeId: theme.id, counter: { rowBackground: '#000000', filledColor: '#ffffff' } }, normTheme);
        assert.equal(counterDisp.counter.rowBackground, '#0a0f1ce6');
        assert.equal(counterDisp.counter.filledColor, '#f43f5e');

        const carouselDisp = applyDisplayTheme({ kind: 'carousel', themeId: theme.id, carousel: { background: '#000000', titleColor: '#ffffff' } }, normTheme);
        assert.equal(carouselDisp.carousel.titleColor, '#f8fafc');
        assert.equal(carouselDisp.carousel.gradient.enabled, true);
        assert.equal(carouselDisp.carousel.gradient.to, '#1e1b4be6');

        const countdownDisp = applyDisplayTheme({ kind: 'countdown', themeId: theme.id, countdown: { style: { bgMode: 'solid', borderStyle: 'solid' } } }, normTheme);
        assert.equal(countdownDisp.countdown.style.bgMode, 'gradient');
        assert.equal(countdownDisp.countdown.style.borderStyle, 'neon-tube');
        assert.equal(countdownDisp.countdown.style.borderAnimation.type, 'rotating');
        const transparentCountdown = applyDisplayTheme({
            kind: 'countdown',
            countdown: { style: { bgMode: 'solid' } }
        }, { bgMode: 'transparent' });
        assert.equal(transparentCountdown.countdown.style.bgMode, 'transparent');
        const overriddenCountdown = applyDisplayTheme({
            kind: 'countdown',
            themeOverrides: ['bgMode'],
            countdown: { style: { bgMode: 'solid' } }
        }, { bgMode: 'transparent' });
        assert.equal(overriddenCountdown.countdown.style.bgMode, 'solid');

        // Guard: every registered Display Library kind must be wired into applyDisplayTheme
        const { DISPLAY_KINDS, normalizeDisplay } = require('../shared/variable-displays.cjs');
        const COMMON_STYLE_PROP = {
            'lower-third': 'lowerThird',
            'quote-card': 'quoteCard',
            'status-bug': 'statusBug',
            leaderboard: 'leaderboard',
            'score-bug': 'scoreBug',
            'kpi-strip': 'kpiStrip',
            splits: 'splits',
            timeline: 'timeline',
            comparison: 'comparison',
            clock: 'clock'
        };
        for (const kind of DISPLAY_KINDS) {
            const sample = normalizeDisplay({
                id: `theme-check-${kind}`,
                name: `Check ${kind}`,
                kind,
                themeId: theme.id,
                badge: kind === 'badge' ? { style: {} } : undefined
            });
            const themed = applyDisplayTheme(sample, normTheme);
            const target = (kind === 'inventory' || kind === 'table') ? themed.style
                : kind === 'badge' ? themed.badge?.style
                    : kind === 'countdown' ? themed.countdown?.style
                        : kind === 'speaker-badge' ? themed.speakerBadge?.style
                            : COMMON_STYLE_PROP[kind] ? themed[COMMON_STYLE_PROP[kind]]?.style
                                : themed[kind];
            assert.ok(target, `Display kind "${kind}" must expose a theme target in applyDisplayTheme`);
            assert.equal(target.fontFamily, "'Montserrat', sans-serif", `Display kind "${kind}" must inherit theme fontFamily`);
            assert.equal(target.borderStyle, 'neon-tube', `Display kind "${kind}" must inherit theme borderStyle`);
            assert.equal(target.borderGlow?.enabled, true, `Display kind "${kind}" must inherit theme borderGlow`);
            assert.equal(target.borderAnimation?.type, 'rotating', `Display kind "${kind}" must inherit theme borderAnimation`);
            if (['inventory', 'table', 'counter', 'meter', 'ticker', 'bingo', 'checklist', 'carousel'].includes(kind)) {
                const detached = normalizeDisplay({ ...themed, themeId: '', themeOverrides: [] });
                const savedStyle = kind === 'inventory' || kind === 'table' ? detached.style : detached[kind];
                assert.equal(savedStyle.borderStyle, 'neon-tube', `${kind} must retain detached border style`);
                assert.equal(savedStyle.borderGlow?.enabled, true, `${kind} must retain detached glow`);
                assert.equal(savedStyle.borderAnimation?.type, 'rotating', `${kind} must retain detached animation`);
            }
        }

        // Verify live broadcastState actions for new broadcast display kinds
        const lt = svc.save({ name: 'Main Chyron', kind: 'lower-third', themeId: theme.id });
        assert.equal(svc.applyLiveAction(lt.id, 'hide').visible, false);
        assert.equal(svc.applyLiveAction(lt.id, 'next').index, 1);
        const sbBug = svc.save({ name: 'Match HUD', kind: 'score-bug', themeId: theme.id });
        assert.equal(svc.applyLiveAction(sbBug.id, 'score', { side: 'a', delta: 2 }).scoreA, 2);
        assert.equal(svc.applyLiveAction(sbBug.id, 'swap').swapped, true);
        const tl = svc.save({ name: 'Show Rundown', kind: 'timeline', themeId: theme.id });
        assert.equal(svc.applyLiveAction(tl.id, 'next').activeIndex, 1);
        assert.equal(svc.applyLiveAction(tl.id, 'jump', { index: 2 }).activeIndex, 2);
        const sp = svc.save({ name: 'Run Splits', kind: 'splits', themeId: theme.id });
        assert.equal(svc.applyLiveAction(sp.id, 'split', { elapsedMs: 65000 }).activeIndex, 1);
        assert.equal(svc.applyLiveAction(sp.id, 'undo').activeIndex, 0);
        const clk = svc.save({ name: 'Studio Clock', kind: 'clock', themeId: theme.id });
        assert.equal(svc.applyLiveAction(clk.id, 'mode', { mode: 'analog' }).mode, 'analog');
        assert.equal(svc.applyLiveAction(clk.id, 'tz', { timeZone: 'UTC' }).timeZone, 'UTC');
        assert.equal(svc.applyLiveAction(clk.id, 'hour12', { value: false }).hour12, false);

        const sb = svc.save({
            name: 'Host Mic Badge',
            kind: 'speaker-badge',
            themeId: theme.id,
            themeOverrides: ['borderWidth'],
            speakerBadge: {
                layout: 'horizontal',
                profile: { name: 'Alex', handle: '@alex' },
                audio: { inputName: 'Shure SM7B', thresholdDb: -34 },
                style: { borderWidth: 4 }
            }
        });
        assert.equal(sb.kind, 'speaker-badge');
        assert.equal(sb.themeId, theme.id);

        const resolved = applyDisplayTheme(sb, normalizeDisplayTheme(theme));
        assert.equal(resolved.speakerBadge.style.fontFamily, "'Montserrat', sans-serif");
        assert.equal(resolved.speakerBadge.effects.activeColor, '#f43f5e');
        assert.equal(resolved.speakerBadge.style.borderWidth, 4); // respected themeOverrides

        const updated = svc.updateSpeakerBadge(sb.id, { name: 'Sam', pronouns: 'they/them', showPronouns: true, inputName: 'Guest Mic' });
        assert.equal(updated.speakerBadge.profile.name, 'Sam');
        assert.equal(updated.speakerBadge.profile.pronouns, 'they/them');
        assert.equal(updated.speakerBadge.visibility.showPronouns, true);
        assert.equal(updated.speakerBadge.audio.inputName, 'Guest Mic');

        svc.deleteTheme(theme.id);
        assert.equal(svc.listThemes().defaultThemeId, '');
        assert.equal(svc.get(sb.id).themeId, '');
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('display-source handles speaker-badge and all broadcast kinds without catalog fallthrough', async () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'public/js/displays/display-source.js'), 'utf8');
    const { displaySourceFields, displaySourceSummary } = await import(
        `data:text/javascript;base64,${Buffer.from(src).toString('base64')}`
    );
    const { normalizeDisplay } = require('../shared/variable-displays.cjs');
    const selfContained = [
        'countdown', 'speaker-badge', 'lower-third', 'quote-card', 'status-bug',
        'leaderboard', 'score-bug', 'kpi-strip', 'splits', 'timeline', 'comparison', 'clock'
    ];
    for (const kind of selfContained) {
        const def = normalizeDisplay({ id: `src-check-${kind}`, name: `Check ${kind}`, kind });
        const fields = displaySourceFields({}, [], '', kind, [], def);
        assert.deepEqual(fields, [], `${kind} should not fall through to Inventory/Table catalog source fields`);
        const summary = displaySourceSummary({}, [], def, true, []);
        assert.equal(summary.ok, true, `${kind} summary should be ready without a Variable Set catalog`);
        assert.ok(summary.chain && !summary.message.includes('design catalog is missing'), `${kind} should provide a valid source summary`);
    }
});

test('badge display preserves fallbackImage, fallbackIcon, initials options, padding, and variable backgrounds on save', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'streampulse-badge-fallbacks-'));
    try {
        const svc = createDisplays({ dataDir: dir });
        const savedPlaceholder = svc.save({
            name: 'Placeholder Badge',
            kind: 'badge',
            catalogId: 'hosts',
            badge: {
                width: 640,
                height: 240,
                imageGroup: {
                    enabled: true,
                    imageField: 'avatar',
                    fallbackMode: 'placeholder',
                    fallbackImage: '/assets/default-avatar.png',
                    avatarBg: '{{var.brand.avatar_bg}}',
                    cardBg: '{{var.brand.card_bg}}',
                    avatarPadding: 10,
                    avatarFit: 'contain',
                    cardFrame: true
                },
                style: { background: 'var:outer_bg|transparent' }
            }
        });
        assert.equal(savedPlaceholder.badge.imageGroup.fallbackMode, 'placeholder');
        assert.equal(savedPlaceholder.badge.imageGroup.fallbackImage, '/assets/default-avatar.png');
        assert.equal(savedPlaceholder.badge.imageGroup.avatarBg, '{{var.brand.avatar_bg}}');
        assert.equal(savedPlaceholder.badge.imageGroup.cardBg, '{{var.brand.card_bg}}');
        assert.equal(savedPlaceholder.badge.imageGroup.avatarPadding, 10);
        assert.equal(savedPlaceholder.badge.imageGroup.avatarFit, 'contain');

        const savedIcon = svc.save({
            name: 'Icon Badge',
            kind: 'badge',
            catalogId: 'hosts',
            badge: {
                width: 640,
                height: 240,
                imageGroup: {
                    enabled: true,
                    fallbackMode: 'icon',
                    fallbackIcon: 'fa-solid fa-crown',
                    fallbackIconSize: 60,
                    fallbackIconColor: '{{var.brand.icon_color}}',
                    avatarBg: '@team.color',
                    cardBg: '{var.card_color}',
                    cardFrame: true
                }
            }
        });
        assert.equal(savedIcon.badge.imageGroup.fallbackMode, 'icon');
        assert.equal(savedIcon.badge.imageGroup.fallbackIcon, 'fa-solid fa-crown');
        assert.equal(savedIcon.badge.imageGroup.fallbackIconSize, 60);
        assert.equal(savedIcon.badge.imageGroup.fallbackIconColor, '{{var.brand.icon_color}}');
        assert.equal(savedIcon.badge.imageGroup.avatarBg, '@team.color');
        assert.equal(savedIcon.badge.imageGroup.cardBg, '{var.card_color}');

        const savedInitials = svc.save({
            name: 'Initials Badge',
            kind: 'badge',
            catalogId: 'hosts',
            badge: {
                width: 640,
                height: 240,
                imageGroup: {
                    enabled: true,
                    fallbackMode: 'initials',
                    fallbackInitials: '@code',
                    initialsMaxChars: 3,
                    initialsSize: 44,
                    initialsFontFamily: "'Orbitron', sans-serif",
                    initialsFontWeight: '700',
                    initialsColor: '#fde047',
                    initialsLetterSpacing: 2,
                    initialsTextTransform: 'none',
                    avatarPadding: 6
                }
            }
        });
        // Reload from disk to verify persistence
        svc.reload();
        const reloadedPlaceholder = svc.get(savedPlaceholder.id);
        const reloadedIcon = svc.get(savedIcon.id);
        const reloadedInitials = svc.get(savedInitials.id);
        assert.equal(reloadedPlaceholder.badge.imageGroup.fallbackMode, 'placeholder');
        assert.equal(reloadedPlaceholder.badge.imageGroup.fallbackImage, '/assets/default-avatar.png');
        assert.equal(reloadedIcon.badge.imageGroup.fallbackMode, 'icon');
        assert.equal(reloadedIcon.badge.imageGroup.fallbackIcon, 'fa-solid fa-crown');
        assert.equal(reloadedInitials.badge.imageGroup.fallbackInitials, '@code');
        assert.equal(reloadedInitials.badge.imageGroup.initialsMaxChars, 3);
        assert.equal(reloadedInitials.badge.imageGroup.initialsFontWeight, '700');
        assert.equal(reloadedInitials.badge.imageGroup.initialsLetterSpacing, 2);
        assert.equal(reloadedInitials.badge.imageGroup.initialsTextTransform, 'none');
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('badge display renders variable-driven backgrounds (grouped, single-brace, var:, @field, @select.color) and fallback icons', async t => {
    const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
    t.after(() => browser.close());
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    try {
        await page.setContent('<!doctype html><div id="host" style="width:640px;height:240px;"></div>');
        await page.addScriptTag({ path: path.join(__dirname, '..', 'public/js/overlay-shared.js') });
        const result = await page.evaluate(() => {
            const host = document.getElementById('host');
            const sets = [{
                id: 'hosts',
                name: 'Hosts',
                fields: [
                    { key: 'name', label: 'Name', type: 'text' },
                    { key: 'avatar', label: 'Avatar', type: 'image' },
                    { key: 'color', label: 'Color', type: 'color' },
                    { key: 'team', label: 'Team', type: 'select', options: [{ value: 'red', label: 'Red Team', color: '#ef4444' }] }
                ],
                roster: [{ id: 'h1', label: 'Alex', enabled: true, values: { name: 'Alex', avatar: '', color: '#10b981', team: 'red' } }]
            }];
            const customVars = [
                { name: 'card_bg', group: 'Brand', type: 'color', value: '#224466' },
                { name: 'icon_fg', group: 'Brand', type: 'color', value: '#facc15' },
                { name: 'outer_bg', group: '', type: 'color', value: '#112233' }
            ];
            const def = {
                id: 'b_var_test',
                name: 'Var Badge',
                kind: 'badge',
                catalogId: 'hosts',
                badge: {
                    width: 640,
                    height: 240,
                    imageGroup: {
                        enabled: true,
                        showAvatar: true,
                        showLabels: true,
                        imageField: 'avatar',
                        fields: [{ key: 'name', role: 'title', slot: 'main' }],
                        fallbackMode: 'icon',
                        fallbackIcon: 'fa-solid fa-crown',
                        fallbackIconSize: 54,
                        fallbackIconColor: '{{var.brand.icon_fg}}',
                        avatarBg: '@team.color',
                        cardFrame: true,
                        cardBg: '{{var.brand.card_bg}}',
                        avatarPadding: 8
                    },
                    style: { background: 'var:outer_bg|transparent', fontSize: 20, color: '#ffffff' }
                }
            };
            const el = { id: 'el1', type: 'data-display', width: 640, height: 240, display: { displayId: 'b_var_test' } };
            window.OverlayShared.renderVariableDisplay(host, el, { variableDisplays: [def], variableSets: sets, customVars });
            const read = () => {
                const outer = host.querySelector('.sp-saved-badge');
                const card = host.querySelector('.sp-image-group-card');
                const media = host.querySelector('.sp-image-group-media');
                const iconWrap = host.querySelector('.sp-image-group-fallback-icon');
                const iconEl = iconWrap?.querySelector('i');
                return {
                    outerBg: outer ? getComputedStyle(outer).backgroundColor : '',
                    cardBg: card ? getComputedStyle(card).backgroundColor : '',
                    avatarBg: media ? getComputedStyle(media).backgroundColor : '',
                    avatarPad: media ? getComputedStyle(media).paddingTop : '',
                    iconColor: iconWrap ? getComputedStyle(iconWrap).color : '',
                    iconClass: iconEl ? iconEl.className : ''
                };
            };
            const before = read();
            // Now mutate the grouped variable live and re-render to ensure signature cache invalidates!
            const nextVars = [
                { name: 'card_bg', group: 'Brand', type: 'color', value: '#9933cc' },
                { name: 'icon_fg', group: 'Brand', type: 'color', value: '#38bdf8' },
                { name: 'outer_bg', group: '', type: 'color', value: '#112233' }
            ];
            window.OverlayShared.renderVariableDisplay(host, el, { variableDisplays: [def], variableSets: sets, customVars: nextVars });
            const after = read();
            // Also verify single-brace {var.outer_bg} & var:outer_bg token resolution directly
            const singleBrace = window.OverlayShared.resolveColorToken('{var.outer_bg}', { customVars: nextVars }, {});
            const colonToken = window.OverlayShared.resolveColorToken('var:brand.card_bg|#000', { customVars: nextVars }, {});
            const memberColor = window.OverlayShared.resolveColorToken('@color', { customVars: nextVars }, {}, sets[0].roster[0], sets[0]);
            return { before, after, singleBrace, colonToken, memberColor };
        });
        assert.equal(result.before.outerBg, 'rgb(17, 34, 51)');
        assert.equal(result.before.cardBg, 'rgb(34, 68, 102)');
        assert.equal(result.before.avatarBg, 'rgb(239, 68, 68)');
        assert.equal(result.before.avatarPad, '8px');
        assert.equal(result.before.iconColor, 'rgb(250, 204, 21)');
        assert.equal(result.before.iconClass, 'fa-solid fa-crown');
        assert.equal(result.after.cardBg, 'rgb(153, 51, 204)', 'grouped variable update busts signature cache and re-renders cardBg');
        assert.equal(result.after.iconColor, 'rgb(56, 189, 248)', 'grouped variable update busts signature cache and re-renders icon color');
        assert.equal(result.singleBrace, '#112233');
        assert.equal(result.colonToken, '#9933cc');
        assert.equal(result.memberColor, '#10b981');
        assert.deepEqual(errors, []);
    } finally {
        await page.close();
    }
});

test('set-backed display text formats preserve full data and apply per element', () => {
    const { resolveMeterRows } = require('../shared/display-meter.cjs');
    const { resolveTickerItems } = require('../shared/display-ticker.cjs');
    const { resolveBingoBoard } = require('../shared/display-bingo.cjs');
    const { resolveChecklistItems } = require('../shared/display-checklist.cjs');
    const { resolveCarouselSlides } = require('../shared/display-carousel.cjs');
    const { resolveFormattedSetToken } = require('../shared/variable-set-items.cjs');
    const set = {
        id: 'people', slotsCount: 1, slots: ['alex'], slotNames: ['Host'],
        fields: [{ key: 'name', label: 'Name', shortLabel: 'Nm', type: 'text' }, { key: 'score', label: 'Score', type: 'number' }],
        roster: [{ id: 'alex', label: 'Alexandra', values: { name: 'Alexandra', score: '5' }, shortValues: { name: 'Alex' } }]
    };
    const status = { variableSets: [set], customVars: [] };
    const definition = (kind, config, textFormats) => normalizeDisplay({ id: kind, name: kind, kind, catalogId: 'people', [kind]: config, textFormats });
    const counter = definition('counter', { sourceMode: 'set', labelField: 'name', valueField: 'score' }, { label: 'short' });
    assert.equal(resolveCounterRows(counter, {}, status)[0].label, 'Alex');
    const meter = definition('meter', { sourceMode: 'set', labelField: 'name', valueField: 'score' }, { label: 'short-field-label' });
    assert.equal(resolveMeterRows(meter, {}, status)[0].label, 'Nm');
    const ticker = definition('ticker', { sourceMode: 'set', labelField: 'name', subField: 'name' }, { label: 'short', subtitle: 'field-label' });
    assert.deepEqual([resolveTickerItems(ticker, {}, status)[0].text, resolveTickerItems(ticker, {}, status)[0].sub], ['Alex', 'Name']);
    const checklist = definition('checklist', { sourceMode: 'set', labelField: 'name' }, { label: 'short' });
    assert.equal(resolveChecklistItems(checklist, {}, status).items[0].label, 'Alex');
    const bingo = definition('bingo', { sourceMode: 'set', labelField: 'name', size: 3, freeSpace: false }, { label: 'short' });
    assert.equal(resolveBingoBoard(bingo, {}, status).cells[0].label, 'Alex');
    const carousel = definition('carousel', { sourceMode: 'set', titleField: 'name', subtitleField: 'name' }, { title: 'short', subtitle: 'short-field-label' });
    assert.deepEqual([resolveCarouselSlides(carousel, {}, status).slides[0].title, resolveCarouselSlides(carousel, {}, status).slides[0].subtitle], ['Alex', 'Nm']);
    assert.equal(resolveFormattedSetToken('var.people.1.name', status).value, 'Alex');
    assert.equal(resolveFormattedSetToken('var.people_host_name', status, true).value, 'Nm');
    assert.equal(set.roster[0].values.name, 'Alexandra');
});

test('unified Variable Set rowScope filtering supports group, out-group, slots, out-slots, disabled, and saved defaults across displays', () => {
    const { filterSetEntriesByScope, normalizeRowScope } = require('../shared/display-source.cjs');
    const { resolveBingoBoard } = require('../shared/display-bingo.cjs');
    const { resolveCarouselSlides } = require('../shared/display-carousel.cjs');
    const { resolveTickerItems } = require('../shared/display-ticker.cjs');
    const { resolveChecklistItems } = require('../shared/display-checklist.cjs');

    const sets = [{
        id: 'cast',
        name: 'Cast',
        slotsCount: 2,
        slots: ['a', 'c'],
        activeEntry: 'a',
        fields: [{ key: 'name', label: 'Name', type: 'text' }, { key: 'pts', label: 'Pts', type: 'number' }],
        roster: [
            { id: 'a', label: 'Alpha', enabled: true, inGroup: true, values: { name: 'Alpha', pts: 10 } },
            { id: 'b', label: 'Bravo', enabled: true, inGroup: true, values: { name: 'Bravo', pts: 20 } },
            { id: 'c', label: 'Charlie', enabled: true, inGroup: false, values: { name: 'Charlie', pts: 30 } },
            { id: 'd', label: 'Delta', enabled: true, inGroup: false, values: { name: 'Delta', pts: 40 } },
            { id: 'e', label: 'Echo', enabled: false, inGroup: true, values: { name: 'Echo', pts: 50 } }
        ]
    }];

    const idsOf = scope => filterSetEntriesByScope(sets[0], scope, {}, sets).map(e => e.id);
    assert.deepEqual(idsOf('all'), ['a', 'b', 'c', 'd']);
    assert.deepEqual(idsOf('group'), ['a', 'b']);
    assert.deepEqual(idsOf('out-group'), ['c', 'd']);
    assert.deepEqual(idsOf('not-group'), ['c', 'd']);
    assert.deepEqual(idsOf('slots'), ['a', 'c']);
    assert.deepEqual(idsOf('out-slots'), ['b', 'd']);
    assert.deepEqual(idsOf('group-slots'), ['a']);
    assert.deepEqual(idsOf('out-group-slots'), ['c']);
    assert.deepEqual(idsOf('active'), ['a']);
    assert.deepEqual(idsOf('disabled'), ['e']);
    assert.deepEqual(idsOf('all-including-disabled'), ['a', 'b', 'c', 'd', 'e']);
    assert.equal(normalizeRowScope('notInGroup'), 'out-group');
    assert.equal(normalizeRowScope('inGroup'), 'group');

    // Badge saved default rowScope persists & is respected when binding.rows is empty, and overridden when binding.rows is set
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'streampulse-scope-'));
    try {
        const svc = createDisplays({ dataDir: dir });
        const savedBadge = svc.save({
            name: 'In-Group Cast',
            kind: 'badge',
            catalogId: 'cast',
            badge: { width: 640, height: 220, imageGroup: { enabled: true, rowScope: 'group' } }
        });
        assert.equal(savedBadge.badge.imageGroup.rowScope, 'group');
        assert.deepEqual(getDisplayRows(sets, savedBadge, normalizeDisplayBinding({ displayId: savedBadge.id })).entries.map(e => e.id), ['a', 'b']);
        assert.deepEqual(getDisplayRows(sets, savedBadge, normalizeDisplayBinding({ displayId: savedBadge.id, rows: 'out-group' })).entries.map(e => e.id), ['c', 'd']);
        assert.deepEqual(getDisplayRows(sets, savedBadge, normalizeDisplayBinding({ displayId: savedBadge.id, rows: 'out-slots' })).entries.map(e => e.id), ['b', 'd']);

        // Table saved default rowScope persists & respects out-group
        const savedTable = svc.save({
            name: 'Bench Table',
            kind: 'table',
            catalogId: 'cast',
            table: { rowScope: 'out-group', columns: [{ key: '$label', label: 'Name', width: 1 }] }
        });
        assert.equal(savedTable.table.rowScope, 'out-group');
        assert.deepEqual(getDisplayRows(sets, savedTable, {}).entries.map(e => e.id), ['c', 'd']);

        // Counter, Ticker, Checklist, Carousel, Bingo all honor out-group & out-slots
        const counterDef = normalizeDisplay({ id: 'c1', name: 'C', kind: 'counter', catalogId: 'cast', counter: { sourceMode: 'set', valueField: 'pts', rowScope: 'out-group' } });
        assert.deepEqual(resolveCounterRows(counterDef, {}, { variableSets: sets }).map(r => r.label), ['Charlie', 'Delta']);

        const tickerDef = normalizeDisplay({ id: 't1', name: 'T', kind: 'ticker', catalogId: 'cast', ticker: { sourceMode: 'set', rowScope: 'out-slots' } });
        assert.deepEqual(resolveTickerItems(tickerDef, {}, { variableSets: sets }).map(i => i.text), ['Bravo', 'Delta']);

        const checkDef = normalizeDisplay({ id: 'k1', name: 'K', kind: 'checklist', catalogId: 'cast', checklist: { sourceMode: 'set', rowScope: 'out-group-slots' } });
        assert.deepEqual(resolveChecklistItems(checkDef, {}, { variableSets: sets }).items.map(i => i.label), ['Charlie']);

        const carDef = normalizeDisplay({ id: 'r1', name: 'R', kind: 'carousel', catalogId: 'cast', carousel: { sourceMode: 'set', rowScope: 'group-slots' } });
        assert.deepEqual(resolveCarouselSlides(carDef, {}, { variableSets: sets }).slides.map(s => s.title), ['Alpha']);

        const bingoDef = normalizeDisplay({ id: 'b1', name: 'B', kind: 'bingo', catalogId: 'cast', bingo: { sourceMode: 'set', rowScope: 'out-group', size: 3, freeSpace: false } });
        assert.equal(resolveBingoBoard(bingoDef, {}, { variableSets: sets }).poolLength, 2);

        // Broadcast kinds persist rowScope
        const lb = svc.save({ name: 'Group LB', kind: 'leaderboard', leaderboard: { setId: 'cast', rowScope: 'group', scoreField: 'pts' } });
        assert.equal(lb.leaderboard.rowScope, 'group');
        const lt = svc.save({ name: 'Out LT', kind: 'lower-third', lowerThird: { sourceMode: 'set', setId: 'cast', rowScope: 'out-group' } });
        assert.equal(lt.lowerThird.rowScope, 'out-group');
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('saved linked memberSource, related fields ($role, $parent.*, chained ref), and memberFilters work independently in Badge & Table', async t => {
    const logoSvg = 'data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2224%22%20height%3D%2224%22%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%2210%22%20fill%3D%22%2338bdf8%22%2F%3E%3C%2Fsvg%3E';
    const sets = [
        {
            id: 'teams',
            name: 'Teams',
            slotsCount: 0,
            fields: [
                { key: 'name', label: 'Team Name', type: 'text' },
                { key: 'logo', label: 'Team Logo', type: 'image' }
            ],
            roster: [
                { id: 't_blue', label: 'Blue', enabled: true, values: { name: 'Blue Falcons', logo: logoSvg } },
                { id: 't_red', label: 'Red', enabled: true, values: { name: 'Red Comets', logo: '' } }
            ]
        },
        {
            id: 'people',
            name: 'People',
            slotsCount: 0,
            fields: [
                { key: 'name', label: 'Name', shortLabel: 'Nm', type: 'text' },
                { key: 'nickname', label: 'Nickname', type: 'text' },
                { key: 'status', label: 'Status', type: 'select', options: [{ value: 'commentator', label: 'Commentator', shortLabel: 'C' }] },
                { key: 'pronouns', label: 'Pronouns', type: 'text' },
                { key: 'wins', label: 'Wins', type: 'number' },
                { key: 'team', label: 'Team', type: 'ref', targetSet: 'teams' }
            ],
            roster: [
                { id: 'erica', label: 'Erica', enabled: true, shortValues: { name: 'E' }, values: { name: 'Erica', nickname: 'Rica', status: 'commentator', pronouns: 'she/her', wins: 5, team: 't_blue' } },
                { id: 'jimmy', label: 'Jimmy', enabled: true, values: { name: 'Jimmy', pronouns: 'he/him', wins: 2, team: 't_red' } },
                { id: 'john', label: 'John', enabled: true, values: { name: 'John', pronouns: 'they/them', wins: 8, team: 't_blue' } },
                { id: 'bench', label: 'Bench', enabled: true, values: { name: 'Bench', pronouns: '', wins: 0, team: '' } }
            ]
        },
        {
            id: 'lineup',
            name: 'Lineup',
            slotsCount: 2,
            slotNames: ['Now', 'Next'],
            slots: ['run_1', 'run_2'],
            fields: [
                { key: 'game', label: 'Game', type: 'text' },
                { key: 'player_1', label: 'Player 1', shortLabel: 'P1', type: 'ref', targetSet: 'people' },
                { key: 'player_2', label: 'Player 2', type: 'ref', targetSet: 'people' },
                { key: 'host_1', label: 'Host 1', shortLabel: 'H', type: 'ref', targetSet: 'people' }
            ],
            roster: [
                { id: 'run_1', label: 'Run 1', enabled: true, values: { game: 'Magic Knight Rayearth', player_1: 'erica', player_2: 'jimmy', host_1: 'erica' } },
                { id: 'run_2', label: 'Run 2', enabled: true, values: { game: 'Chrono Trigger', player_1: 'john', player_2: '', host_1: 'jimmy' } }
            ]
        }
    ];

    // 1. Exact field selection (Player 1 only)
    const p1Only = normalizeDisplay({
        id: 'p1_badge',
        name: 'Player 1 Only',
        kind: 'badge',
        catalogId: 'people',
        badge: {
            imageGroup: {
                enabled: true,
                showAvatar: false,
                showLabels: true,
                memberSource: { mode: 'linked', setId: 'lineup', selector: 'slot:1', fields: ['player_1'], dedupe: true },
                fields: [
                    { key: 'name', role: 'title', slot: 'main' },
                    { key: '$role', role: 'badge', slot: 'trailing' },
                    { key: '$parent.game', role: 'subtitle', slot: 'main' },
                    { key: 'team.name', role: 'caption', slot: 'main' },
                    { key: 'team.logo', kind: 'image', slot: 'trailing' }
                ]
            }
        }
    });
    const p1Rows = getDisplayRows(sets, p1Only, {}).entries;
    assert.deepEqual(p1Rows.map(e => e.id), ['erica']);
    assert.equal(p1Rows[0].values.$role, 'Player 1');
    assert.equal(p1Rows[0].values['$parent.game'], 'Magic Knight Rayearth');

    // 2. Deduplication merges $role labels ('Player 1 · Host 1'), dedupe=false yields two entries
    const allRolesDedup = normalizeDisplay({
        id: 'all_cast',
        name: 'All Cast',
        kind: 'badge',
        catalogId: 'people',
        badge: {
            imageGroup: {
                enabled: true,
                memberSource: { mode: 'linked', setId: 'lineup', selector: 'slot:1', fields: [], dedupe: true }
            }
        }
    });
    const dedupEntries = getDisplayRows(sets, allRolesDedup, {}).entries;
    assert.deepEqual(dedupEntries.map(e => e.id), ['erica', 'jimmy']);
    assert.equal(dedupEntries[0].values.$role, 'Player 1 · Host 1');
    assert.equal(dedupEntries[1].values.$role, 'Player 2');

    const noDedupe = normalizeDisplay({
        ...allRolesDedup,
        badge: { imageGroup: { ...allRolesDedup.badge.imageGroup, memberSource: { mode: 'linked', setId: 'lineup', selector: 'slot:1', fields: [], dedupe: false } } }
    });
    const nonDedupEntries = getDisplayRows(sets, noDedupe, {}).entries;
    assert.equal(nonDedupEntries.length, 3);
    assert.deepEqual(nonDedupEntries.map(e => `${e.id}:${e.values.$role}`), ['erica:Player 1', 'jimmy:Player 2', 'erica:Host 1']);

    const shortBadge = normalizeDisplay({
        ...p1Only,
        id: 'short_badge',
        badge: { imageGroup: {
            ...p1Only.badge.imageGroup,
            fields: p1Only.badge.imageGroup.fields.map(field => field.key === '$role' ? { ...field, valueFormat: 'short' } : field),
            memberSource: { ...p1Only.badge.imageGroup.memberSource, fields: [], roleLabels: 'short' },
            memberFilters: [{ field: '$role', op: 'contains', value: 'Player' }]
        } }
    });
    const shortEntries = getDisplayRows(sets, shortBadge, {}).entries;
    assert.deepEqual(shortEntries.map(entry => resolveShortRelatedFieldValue(sets, sets[1], entry, '$role')), ['P1 · H', 'Player 2']);
    assert.equal(resolveShortRelatedFieldValue(sets, sets[1], shortEntries[0], 'name'), 'E');
    assert.equal(resolveShortRelatedFieldValue(sets, sets[1], shortEntries[0], 'name', 'nickname'), 'Rica');
    assert.equal(resolveShortRelatedFieldValue(sets, sets[1], shortEntries[0], 'status'), 'C');
    assert.equal(resolveShortRelatedFieldValue(sets, sets[1], shortEntries[1], 'name'), 'Jimmy');
    assert.equal(resolveShortRelatedFieldValue(sets, sets[1], shortEntries[0], '$label'), 'E');
    assert.equal(resolveShortRelatedFieldValue(sets, sets[2], sets[2].roster[0], 'player_1'), 'E');
    assert.equal(resolveRelatedFieldLabel(sets, sets[1], shortEntries[0], 'name', true), 'Nm');
    assert.equal(resolveRelatedFieldLabel(sets, sets[1], shortEntries[0], '$parent.player_1', true), 'P1');
    assert.equal(resolveRelatedFieldLabel(sets, sets[1], shortEntries[0], 'team.name', true), 'Team Name');
    const labelBadge = normalizeDisplay({
        ...p1Only,
        id: 'label_badge',
        badge: { imageGroup: {
            ...p1Only.badge.imageGroup,
            fields: [{ key: 'name', role: 'title', contentSource: 'field-label', valueFormat: 'short' }]
        } }
    });
    assert.equal(getDisplayRows(sets, allRolesDedup, {}).entries[0].values.$role, 'Player 1 · Host 1');
    const shortNonDedup = globalThis.structuredClone(shortBadge);
    shortNonDedup.badge.imageGroup.memberSource.dedupe = false;
    shortNonDedup.badge.imageGroup.memberFilters = [];
    assert.deepEqual(getDisplayRows(sets, shortNonDedup, {}).entries.map(entry => resolveShortRelatedFieldValue(sets, sets[1], entry, '$role')), ['P1', 'Player 2', 'H']);
    assert.deepEqual(getDisplayRows(sets, shortBadge, { setId: 'lineup', selector: 'slot:1', fields: ['player_1'] }).entries.map(entry => resolveShortRelatedFieldValue(sets, sets[1], entry, '$role')), ['P1']);

    const leadingBadge = normalizeDisplay({
        ...p1Only,
        id: 'leading_badge',
        badge: { imageGroup: {
            ...p1Only.badge.imageGroup, showAvatar: true, fallbackMode: 'initials', labelPosition: 'right',
            fields: [{ key: '$role', role: 'badge', slot: 'leading' }, { key: 'name', role: 'title', slot: 'main' }, { key: 'pronouns', slot: 'trailing' }]
        } }
    });

    // 3. General-purpose memberFilters (catalog field, $role, numeric gt, chained ref team.name)
    const filteredTable = normalizeDisplay({
        id: 'filtered_tbl',
        name: 'Filtered Cast Table',
        kind: 'table',
        catalogId: 'people',
        table: {
            columns: [
                { key: 'name', label: 'Name', width: 2, type: 'text', align: 'left' },
                { key: '$role', label: 'Role', width: 1, type: 'text', align: 'left' },
                { key: '$parent.game', label: 'Game', width: 2, type: 'text', align: 'left' },
                { key: 'team.name', label: 'Team', width: 1, type: 'text', align: 'left' }
            ],
            memberSource: { mode: 'linked', setId: 'lineup', selector: 'slot:1', fields: ['player_1', 'player_2', 'host_1'], dedupe: true },
            memberFilters: [
                { field: 'team.name', op: 'contains', value: 'falcon' },
                { field: 'wins', op: 'gt', value: '3' }
            ]
        }
    });
    const tblEntries = getDisplayRows(sets, filteredTable, {}).entries;
    assert.deepEqual(tblEntries.map(e => e.id), ['erica']);
    assert.equal(displayFieldValue(sets, sets[1], tblEntries[0], '$role').value, 'Player 1 · Host 1');
    assert.equal(displayFieldValue(sets, sets[1], tblEntries[0], '$parent.game').value, 'Magic Knight Rayearth');
    assert.equal(displayFieldValue(sets, sets[1], tblEntries[0], 'team.name').value, 'Blue Falcons');

    // Direct catalog filter (no linked source at all!)
    const directFiltered = normalizeDisplay({
        id: 'direct_flt',
        name: 'Direct Filtered',
        kind: 'badge',
        catalogId: 'people',
        badge: {
            imageGroup: {
                enabled: true,
                memberSource: { mode: 'catalog' },
                memberFilters: [
                    { field: 'pronouns', op: 'not_empty', value: '' },
                    { field: 'wins', op: 'gt', value: '4' }
                ]
            }
        }
    });
    assert.deepEqual(getDisplayRows(sets, directFiltered, {}).entries.map(e => e.id), ['erica', 'john']);

    // 3b. Verify full server-side displays.save() persistence preserves memberSource, memberFilters, $role, $parent.*, and dotted ref keys
    const persistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-linked-persist-'));
    t.after(() => fs.rmSync(persistDir, { recursive: true, force: true }));
    const persistSvc = createDisplays({ dataDir: persistDir });
    const savedBadgeRoundTrip = persistSvc.save({
        ...p1Only,
        badge: {
            ...p1Only.badge,
            imageGroup: {
                ...p1Only.badge.imageGroup,
                memberFilters: [{ field: '$role', op: 'contains', value: 'Player' }]
            }
        }
    });
    assert.deepEqual(savedBadgeRoundTrip.badge.imageGroup.memberSource, {
        mode: 'linked', setId: 'lineup', selector: 'slot:1', path: [], fields: ['player_1'], dedupe: true
    });
    assert.deepEqual(savedBadgeRoundTrip.badge.imageGroup.memberFilters, [{ field: '$role', op: 'contains', value: 'Player' }]);
    assert.deepEqual(savedBadgeRoundTrip.badge.imageGroup.fields.map(f => f.key), ['name', '$role', '$parent.game', 'team.name', 'team.logo']);
    assert.equal(persistSvc.save(shortBadge).badge.imageGroup.memberSource.roleLabels, 'short');
    assert.equal(persistSvc.get('short_badge').badge.imageGroup.fields.find(field => field.key === '$role').valueFormat, 'short');
    assert.equal(persistSvc.save(labelBadge).badge.imageGroup.fields[0].contentSource, 'field-label');
    assert.equal(persistSvc.save(leadingBadge).badge.imageGroup.fields[0].slot, 'leading');
    const shortTable = globalThis.structuredClone(filteredTable);
    shortTable.id = 'short_table';
    shortTable.table.memberSource.roleLabels = 'short';
    assert.equal(persistSvc.save(shortTable).table.memberSource.roleLabels, 'short');
    assert.equal(displayFieldValue(sets, sets[1], getDisplayRows(sets, shortTable, {}).entries[0], '$role').value, 'P1 · H');

    // 4. Live browser render of Badge with saved memberSource + $role + $parent.game + chained ref team.name & team.logo
    const router = createStaticRouter({ rootDir: path.resolve(__dirname, '..'), publicDir: path.resolve(__dirname, '../public') });
    const server = http.createServer((req, res) => {
        const url = new URL(req.url, 'http://localhost');
        if (url.pathname === '/api/variable-displays') {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ displays: [p1Only, filteredTable, shortBadge, shortTable, leadingBadge, labelBadge], themes: [], defaultThemeId: '' }));
        } else if (url.pathname === '/api/variables') {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ sets, variables: [] }));
        } else if (url.pathname.startsWith('/api/')) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end('{}');
        } else if (!router.handleRequest(req, res)) {
            res.writeHead(404); res.end();
        }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const browser = await puppeteer.launch({ headless: 'new', pipe: true, args: ['--no-sandbox'] });
    t.after(async () => {
        await browser.close();
        await new Promise(resolve => server.close(resolve));
    });
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    await page.evaluateOnNewDocument(() => { window.WebSocket = class extends window.EventTarget {}; });
    const origin = `http://127.0.0.1:${server.address().port}`;

    await page.goto(`${origin}/overlays/display.html?id=p1_badge`, { waitUntil: 'networkidle2' });
    await page.waitForFunction(() => document.body.textContent.includes('Erica') && document.body.textContent.includes('Player 1'));
    const badgeText = await page.evaluate(() => document.body.textContent);
    assert.match(badgeText, /Magic Knight Rayearth/, '$parent.game must render on linked badge');
    assert.match(badgeText, /Blue Falcons/, 'chained ref team.name must render on linked badge');
    assert.ok(!badgeText.includes('Jimmy'), 'Player 1-only linked badge must exclude Player 2');
    const logoImgCount = await page.$$eval('img', imgs => imgs.filter(img => img.src.startsWith('data:image/svg+xml')).length);
    assert.ok(logoImgCount >= 1, 'chained ref image field (team.logo) must render as an <img>');

    await page.goto(`${origin}/overlays/display.html?id=label_badge`, { waitUntil: 'networkidle2' });
    await page.waitForFunction(() => document.body.textContent.includes('Nm'));
    assert.ok(!(await page.evaluate(() => document.body.textContent)).includes('Erica'));

    await page.goto(`${origin}/overlays/display.html?id=filtered_tbl`, { waitUntil: 'networkidle2' });
    await page.waitForFunction(() => document.body.textContent.includes('Blue Falcons') && document.body.textContent.includes('Player 1 · Host 1'));
    const tblText = await page.evaluate(() => document.body.textContent);
    assert.ok(!tblText.includes('Jimmy'), 'memberFilters on table must filter out Red Comets / wins <= 3');

    await page.goto(`${origin}/overlays/display.html?id=short_badge`, { waitUntil: 'networkidle2' });
    await page.waitForFunction(() => document.body.textContent.includes('P1 · H') && document.body.textContent.includes('Player 2'));
    const liveUpdate = await page.evaluate(({ sourceSets, badge }) => {
        const host = document.createElement('div');
        document.body.appendChild(host);
        const element = { display: { displayId: badge.id }, style: {}, width: 800, height: 240 };
        const status = { variableSets: sourceSets, variableDisplays: [badge], modules: { variableSets: true } };
        window.OverlayShared.renderVariableDisplay(host, element, status);
        const initial = host.textContent;
        const firstNode = host.firstChild;
        window.OverlayShared.renderVariableDisplay(host, element, status);
        const reused = firstNode === host.firstChild;
        status.variableSets.find(set => set.id === 'lineup').fields.find(field => field.key === 'player_1').shortLabel = 'PX';
        window.OverlayShared.renderVariableDisplay(host, element, status);
        const updated = host.textContent;
        host.remove();
        return { initial, updated, reused };
    }, { sourceSets: sets, badge: shortBadge });
    assert.match(liveUpdate.initial, /P1 · H/);
    assert.match(liveUpdate.updated, /PX · H/);
    assert.equal(liveUpdate.reused, true);
    await page.goto(`${origin}/overlays/display.html?id=short_table`, { waitUntil: 'networkidle2' });
    await page.waitForFunction(() => document.body.textContent.includes('P1 · H'));
    await page.goto(`${origin}/overlays/display.html?id=leading_badge`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('.sp-image-group-leading');
    const positions = await page.evaluate(() => {
        const left = selector => document.querySelector(selector).getBoundingClientRect().left;
        return [left('.sp-image-group-leading'), left('.sp-image-group-avatar'), left('.sp-image-group-trailing')];
    });
    assert.ok(positions[0] < positions[1] && positions[1] < positions[2], 'Leading and trailing flank the avatar');

    // 5. Display Library builder UI renders Linked Member Source & Filter controls cleanly
    await page.goto(`${origin}/variable-displays.html?id=p1_badge`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#member-source-mode');
    assert.equal(await page.$eval('#member-source-mode', el => el.value), 'linked');
    assert.equal(await page.$eval('#ms-parent-set', el => el.value), 'lineup');
    assert.equal(await page.$eval('[data-ms-field="player_1"]', el => el.checked), true);
    assert.equal(await page.$eval('[data-ms-field="player_2"]', el => el.checked), false);
    assert.equal(await page.$eval('[data-ig-field-key="$role"] [data-ig-fprop="valueFormat"]', el => el.value), 'full');
    await page.select('[data-ig-field-key="$role"] [data-ig-fprop="valueFormat"]', 'short');
    assert.equal(await page.$eval('[data-ig-field-key="$role"] [data-ig-fprop="valueFormat"]', el => el.value), 'short');
    assert.deepEqual(errors, []);
});

async function startLiveControlRig(t) {
    const dir = fs.mkdtempSync(path.join(__dirname, '.live-controls-fixture-'));
    let wss = null;
    const broadcast = (type, data) => wss?.clients.forEach(socket => socket.readyState === 1 && socket.send(JSON.stringify({ type, data })));
    const variables = createVariablesStore({ dataDir: dir, onChange: data => broadcast('variables-update', data) });
    const timers = createTimerService({ dataDir: dir, broadcastToOverlays: broadcast });
    const displays = createDisplays({
        dataDir: dir, getVariables: () => variables, getTimers: () => timers, onChange: data => broadcast('variable-displays-update', data)
    });
    variables.set('deaths', { type: 'number', value: 2, min: 0, max: 5, step: 2, resetValue: 1 });
    variables.set('wins', { type: 'number', value: 4 });
    variables.set('title', { type: 'text', value: 'Fictional title' });
    variables.set('news', { type: 'list', items: ['First', 'Second'] });
    variables.upsertSet('teams', {
        name: 'Teams', slotsCount: 2, slotNames: ['Left', 'Right'],
        fields: [{ key: 'name', type: 'text' }, { key: 'score', type: 'number', min: 0, max: 10 }],
        roster: ['red', 'blue', 'green'].map((id, index) => ({ id, label: id.toUpperCase(), values: { name: id, score: String(index + 1) } }))
    });
    variables.upsertSet('gear', {
        name: 'Gear', fields: [{ key: 'name', type: 'text' }],
        roster: [{ id: 'sword', label: 'Sword', values: { name: 'Sword' } }, { id: 'shield', label: 'Shield', values: { name: 'Shield' } }]
    });
    variables.upsertSet('players', {
        name: 'Players', fields: [{ key: 'name', type: 'text' }, { key: 'owned', type: 'checklist', targetSet: 'gear', maxTier: 2 }],
        roster: ['alex', 'sam'].map(id => ({ id, label: id, values: { name: id, owned: { sword: 1 } } }))
    });
    variables.setActiveEntry?.('players', 'alex');
    timers.upsertTimer({ id: 'start', kind: 'countdown', mode: 'duration', minutes: 5 });
    timers.upsertTimer({ id: 'watch', kind: 'stopwatch' });
    const gearSections = [{ id: 'main', title: '', items: ['sword', 'shield'].map(itemId => ({ itemId })) }];
    for (const display of [
        { id: 'd-counter', kind: 'counter', counter: { sourceMode: 'variables', variables: [{ name: 'deaths' }, { name: 'wins' }] } },
        { id: 'd-meter', kind: 'meter', meter: { sourceMode: 'variables', variables: [{ name: 'deaths' }] } },
        { id: 'd-board', kind: 'leaderboard', leaderboard: { setId: 'teams', scoreField: 'score', maxRows: 2 } },
        { id: 'd-kpi', kind: 'kpi-strip', kpiStrip: { items: [
            { id: 'k-wins', label: 'Wins', sourceType: 'variable', variableName: 'wins' },
            { id: 'k-title', label: 'Title', sourceType: 'variable', variableName: 'title' },
            { id: 'k-time', label: 'Time', sourceType: 'timer', timerId: 'start' }
        ] } },
        { id: 'd-inv', kind: 'inventory', catalogId: 'gear', sections: gearSections },
        { id: 'd-badge', kind: 'badge', catalogId: 'teams' },
        { id: 'd-ticker', kind: 'ticker', ticker: { sourceMode: 'list', listVariable: 'news' } },
        { id: 'd-ticker-set', kind: 'ticker', catalogId: 'teams', ticker: { sourceMode: 'set', setId: 'teams' } },
        { id: 'd-count', kind: 'countdown', countdown: { timerId: 'start' } },
        { id: 'd-count-none', kind: 'countdown', countdown: {} },
        { id: 'd-count-watch', kind: 'countdown', countdown: { timerId: 'watch' } }
    ]) displays.save({ name: display.id, ...display });

    const displayRoutes = createRoutes(displays);
    const timerRoutes = createTimersRoutes({ timerService: timers });
    const router = createStaticRouter({ rootDir: path.resolve(__dirname, '..'), publicDir: path.resolve(__dirname, '../public') });
    const readBody = async req => { let body = ''; for await (const chunk of req) body += chunk; return body; };
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://fixture.local');
        if (await displayRoutes(req, res, url)) return;
        if (url.pathname.startsWith('/api/timers')) { await timerRoutes(req, res, url.pathname); return; }
        if (url.pathname.startsWith('/api/variables') && await variables.handleApi(req, res, url.pathname, readBody)) return;
        if (url.pathname.startsWith('/api/')) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(url.pathname === '/api/status' ? { modules: { variableSets: true, overlays: true, timers: true } } : {}));
        } else if (!router.handleRequest(req, res)) { res.writeHead(404); res.end(); }
    });
    wss = new WebSocketServer({ server });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(async () => {
        wss.clients.forEach(socket => socket.terminate());
        await new Promise(resolve => wss.close(resolve));
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
        timers.stopTimerTicker();
        fs.rmSync(dir, { recursive: true, force: true });
    });
    const origin = `http://127.0.0.1:${server.address().port}`;
    const live = async (id, action, params = {}, method = 'GET') => {
        const query = method === 'GET' ? `?${new URLSearchParams(params)}` : '';
        const res = await fetch(`${origin}/api/variable-displays/${id}/live${action ? `/${action}` : ''}${query}`,
            method === 'POST' ? { method, body: JSON.stringify(params) } : {});
        return { status: res.status, ...await res.json() };
    };
    return { dir, live, variables, timers, displays };
}

test('source-backed display live controls write through variables, sets and timers', { timeout: 30000 }, async t => {
    const { dir, live, variables, timers, displays } = await startLiveControlRig(t);
    const value = name => Number(variables.list().find(item => item.name === name).value);
    const entry = (setId, id) => variables.listSets().find(set => set.id === setId).roster.find(item => item.id === id);
    const fails = async (pattern, ...args) => {
        const result = await live(...args);
        assert.equal(result.status, 400, JSON.stringify(result));
        assert.match(result.error, pattern);
    };

    const stepped = await live('d-counter', 'step', { row: 'deaths' });
    assert.equal(stepped.ok, true, JSON.stringify(stepped));
    assert.equal(stepped.state.rows[0].value, 4, 'step uses the variable step when delta is omitted');
    await live('d-counter', 'step', { row: 'deaths', delta: 9 }, 'POST');
    assert.equal(value('deaths'), 5, 'the variable maximum still applies');
    await live('d-counter', 'reset', { row: 'deaths' });
    assert.equal(value('deaths'), 1);
    await fails(/Choose a row/, 'd-counter', 'step');
    await fails(/not found/, 'd-counter', 'step', { row: 'missing' });
    await fails(/must be a number/, 'd-counter', 'set', { row: 'wins', value: 'lots' });
    await fails(/Unsupported action "show"/, 'd-counter', 'show');
    await live('d-meter', 'full');
    assert.equal(value('deaths'), 5, 'a single row needs no selector');
    assert.equal((await live('d-meter', 'zero', {}, 'POST')).state.rows[0].percent, 0);

    await live('d-board', 'set', { entry: 'red', value: 99 });
    assert.equal(entry('teams', 'red').values.score, '10', 'set-field bounds clamp');
    assert.deepEqual((await live('d-board')).state.rows.map(row => [row.rank, row.id]), [[1, 'red'], [2, 'green']]);
    await live('d-board', 'step', { entry: 'blue', delta: 2 }, 'POST');
    assert.equal(entry('teams', 'blue').values.score, '4', 'entries below the visible ranks can still score');
    await live('d-board', 'reset', { all: 1 });
    assert.deepEqual(['red', 'blue', 'green'].map(id => Number(entry('teams', id).values.score)), [0, 0, 0]);

    await live('d-kpi', 'step', { delta: 3 });
    assert.equal(value('wins'), 7, 'the only writable item is the default');
    await fails(/not a Number variable/, 'd-kpi', 'step', { item: 'k-title' });
    await fails(/read-only because its source is a timer/, 'd-kpi', 'set', { item: 'Time', value: 1 });

    const owner = { owner: 'sam', item: 'sword' };
    assert.equal((await live('d-inv', 'toggle', owner)).state.items[0].level, 2);
    assert.equal((await live('d-inv', 'toggle', owner, 'POST')).state.items[0].level, 0);
    await live('d-inv', 'set', { ...owner, item: 'shield', value: 9 });
    assert.equal(entry('players', 'sam').values.owned.shield, 2);
    await live('d-inv', 'reset', { owner: 'sam' });
    assert.equal(Number(entry('players', 'sam').values.owned?.shield) || 0, 0);
    assert.equal(Number(entry('players', 'alex').values.owned.sword), 1, 'reset leaves other owners alone');

    assert.equal((await live('d-badge', 'assign', { slot: 'Right', entry: 'blue' })).state.slots[1].entry, 'blue');
    assert.equal((await live('d-badge', 'next', { slot: 2 }, 'POST')).state.slots[1].entry, 'green');
    assert.equal((await live('d-badge', 'clear', { slot: 2 })).state.slots[1].entry, '');
    await fails(/Slot must be 1\.\.2/, 'd-badge', 'next', { slot: 3 });

    await live('d-ticker', 'add', { text: 'Third' }, 'POST');
    await fails(/Headlines changed/, 'd-ticker', 'remove', { index: 0, text: 'Second' });
    assert.deepEqual((await live('d-ticker', 'remove', { index: 0 })).state.items.map(item => item.text), ['Second', 'Third']);
    await fails(/read-only/, 'd-ticker-set', 'add', { text: 'Nope' });

    const timer = () => timers.getTimer('start');
    assert.equal((await live('d-count', 'set', { seconds: 90 })).state.timer.remainingMs, 90000);
    await live('d-count', 'toggle');
    assert.equal(timer().state, 'running');
    await live('d-count', 'pause');
    assert.ok(timer().remainingMs > 85000 && timer().remainingMs <= 90000, 'toggle keeps the adjusted time');
    await live('d-count', 'add', { minutes: 1 }, 'POST');
    assert.ok(timer().remainingMs > 145000 && timer().remainingMs <= 150000);
    assert.equal((await live('d-count', 'reset')).state.timer.remainingMs, 300000);
    await fails(/Choose a time/, 'd-count', 'set');
    await fails(/No timer is bound/, 'd-count-none', 'start');
    await fails(/stopwatch/, 'd-count-watch', 'start');

    assert.equal((await live('missing')).status, 404);
    assert.equal(fs.existsSync(path.join(dir, 'broadcast-state.json')), false);
    assert.equal(displays.get('d-counter').kind, 'counter');
});
