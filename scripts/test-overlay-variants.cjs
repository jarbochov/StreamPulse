const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { test } = require('node:test');
const { WebSocketServer } = require('ws');
const puppeteer = require('puppeteer');
const { createOverlayService, normalizeCustomOverlay } = require('../server/services/overlays');
const { createOverlayRoutes } = require('../server/routes/overlays');
const createObsLayoutService = require('../server/services/obs-layout');
const createObsLayoutRoutes = require('../server/routes/obs-layout');
const { createStaticRouter } = require('../server/static-router');

test('overlay variants normalize unlimited named variants, region guides, and orthogonal variantStates', () => {
    const overlay = normalizeCustomOverlay({
        id: 'bottom-bar',
        canvas: { width: 1920, height: 150, background: 'transparent' },
        pages: {
            enabled: true,
            mode: 'auto',
            cycleSeconds: 10,
            items: [
                { id: 'donate', name: 'Donate' },
                { id: 'schedule', name: 'Schedule' }
            ]
        },
        variants: {
            enabled: true,
            transitionMs: 380,
            transitionEasing: 'smooth',
            items: [
                { id: 'full', name: 'Full', guide: { anchor: 'bottom', width: 1920, height: 150 } },
                { id: 'compact', name: 'Compact', guide: { anchor: 'bottom', width: 1920, height: 90 } },
                { id: 'mini', name: 'Mini', guide: { anchor: 'custom', x: 100, y: 80, width: 800, height: 70 } }
            ]
        },
        elements: [
            {
                id: 'bar-bg', type: 'shape', page: '*', x: 0, y: 0, width: 1920, height: 150,
                variantStates: { compact: { y: 60, height: 90 }, mini: { x: 100, y: 80, width: 800, height: 70 } }
            },
            {
                id: 'donate-text', type: 'text', page: 'donate', x: 40, y: 20, width: 600, height: 110,
                style: { fontSize: 42, padding: 16 },
                variantStates: { compact: { y: 72, height: 66, fontSize: 28, padding: 8, visible: true } }
            },
            {
                id: 'sub-label', type: 'text', page: 'schedule', x: 40, y: 100, width: 400, height: 30,
                variantStates: { compact: { visible: false } }
            }
        ]
    });

    assert.equal(overlay.variants.enabled, true);
    assert.equal(overlay.variants.transitionMs, 380);
    assert.equal(overlay.variants.items.length, 3);
    assert.deepEqual(overlay.variants.items[1].guide, { anchor: 'bottom', x: 0, y: 60, width: 1920, height: 90 });
    assert.deepEqual(overlay.variants.items[2].guide, { anchor: 'custom', x: 100, y: 80, width: 800, height: 70 });
    assert.deepEqual(overlay.elements[0].variantStates.compact, { y: 60, height: 90 });
    assert.deepEqual(overlay.elements[1].variantStates.compact, { y: 72, height: 66, fontSize: 28, padding: 8, visible: true });
    assert.deepEqual(overlay.elements[2].variantStates.compact, { visible: false });
});

test('POST/GET /api/custom-overlays/:id/variant switches variants orthogonally to page rotation and broadcasts timing', async t => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-variants-api-'));
    const broadcasts = [];
    const service = createOverlayService({
        dataDir,
        log: () => {},
        broadcastToOverlays: (type, data) => broadcasts.push({ type, ...data })
    });
    const overlay = normalizeCustomOverlay({
        id: 'bar',
        canvas: { width: 1920, height: 150, background: 'transparent' },
        pages: { enabled: true, mode: 'manual', items: [{ id: 'p1', name: 'One' }, { id: 'p2', name: 'Two' }] },
        variants: {
            enabled: true,
            transitionMs: 380,
            transitionEasing: 'smooth',
            items: [{ id: 'full', name: 'Full' }, { id: 'compact', name: 'Compact' }]
        },
        elements: [{ id: 'bg', type: 'shape', page: '*', x: 0, y: 0, width: 1920, height: 150, variantStates: { compact: { y: 60, height: 90 } } }]
    });
    service.setCustomOverlays({ bar: overlay });
    service.start();
    const handleRoutes = createOverlayRoutes({ overlayService: service, getCustomOverlays: () => service.getCustomOverlays() });
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (await handleRoutes(req, res, url, url.pathname)) return;
        res.writeHead(404).end();
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(async () => {
        service.stop();
        await new Promise(resolve => server.close(resolve));
        fs.rmSync(dataDir, { recursive: true, force: true });
    });

    const base = `http://127.0.0.1:${server.address().port}`;
    // Initial GET snapshot
    const s0 = await (await fetch(`${base}/api/custom-overlays/bar/variant`)).json();
    assert.equal(s0.variant, 'full');
    assert.equal(s0.enabled, true);

    // Switch via POST with custom duration
    const s1 = await (await fetch(`${base}/api/custom-overlays/bar/variant`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ variant: 'compact', transitionMs: 240 })
    })).json();
    assert.equal(s1.variant, 'compact');
    const lastBcast = broadcasts.findLast(b => b.type === 'custom-overlay-variant');
    assert.equal(lastBcast.variant, 'compact');
    assert.equal(lastBcast.transition.durationMs, 240);

    // Switch page — variant must stay on 'compact'
    await fetch(`${base}/api/custom-overlays/bar/page`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'next' })
    });
    assert.equal(service.pageSnapshot(overlay).page, 'p2');
    assert.equal(service.variantSnapshot(overlay).variant, 'compact');

    // Companion-friendly GET toggle switches back to 'full'
    const s2 = await (await fetch(`${base}/api/custom-overlays/bar/variant?variant=toggle`)).json();
    assert.equal(s2.variant, 'full');
});

test('OBS Layout overlayVariants binding persists across saves and triggers variant switch on layout apply', async t => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-obs-var-'));
    const broadcasts = [];
    const overlayService = createOverlayService({
        dataDir,
        log: () => {},
        broadcastToOverlays: (type, data) => broadcasts.push({ type, ...data })
    });
    const overlay = normalizeCustomOverlay({
        id: 'bottom-bar',
        canvas: { width: 1920, height: 150 },
        variants: { enabled: true, transitionMs: 380, items: [{ id: 'full', name: 'Full' }, { id: 'compact', name: 'Compact' }] },
        elements: [{ id: 'bg', type: 'shape', page: '*', x: 0, y: 0, width: 1920, height: 150, variantStates: { compact: { y: 60, height: 90 } } }]
    });
    overlayService.setCustomOverlays({ 'bottom-bar': overlay });

    const obsLayoutService = createObsLayoutService({ dataDir, broadcastToOverlays: () => {} });
    obsLayoutService.saveLayout({
        id: 'little-bar',
        name: 'Little Bottom Bar',
        sceneName: 'Main',
        durationMs: 420,
        easing: 'ease-out',
        overlayVariants: [{ overlayId: 'bottom-bar', variantId: 'compact' }],
        items: []
    });
    // Updating layout without overlayVariants preserves existing bindings
    obsLayoutService.saveLayout({
        id: 'little-bar',
        name: 'Little Bottom Bar',
        sceneName: 'Main',
        durationMs: 420,
        easing: 'ease-out',
        items: []
    });
    const saved = obsLayoutService.getState().layouts.find(l => l.id === 'little-bar');
    assert.deepEqual(saved.overlayVariants, [{ overlayId: 'bottom-bar', variantId: 'compact' }]);

    const mockObs = {
        getStatus: () => ({ connected: true }),
        callRequest: async () => ({})
    };
    const handleObsRoutes = createObsLayoutRoutes({
        obsLayoutService,
        obsService: mockObs,
        overlayService,
        getObsConfig: () => ({ leadMs: 120, overlayOffsetMs: 40 }),
        isObsLayoutEnabled: () => true,
        isLoopbackRequest: () => true
    });
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (await handleObsRoutes(req, res, url, url.pathname)) return;
        res.writeHead(404).end();
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(async () => {
        overlayService.stop();
        await new Promise(resolve => server.close(resolve));
        fs.rmSync(dataDir, { recursive: true, force: true });
    });

    const base = `http://127.0.0.1:${server.address().port}`;
    const res = await fetch(`${base}/api/obs-layout/layouts/apply?id=little-bar`);
    assert.equal(res.status, 200);
    assert.equal(overlayService.variantSnapshot(overlay).variant, 'compact');
    const bcast = broadcasts.findLast(b => b.type === 'custom-overlay-variant');
    assert.equal(bcast.transition.durationMs, 420);
    assert.equal(bcast.transition.easing, 'cubic-out');
    assert.equal(bcast.transition.startAt - bcast.transition.serverNow, 160);
});

test('live overlay runtime morphs variant geometry inside fixed canvas while pages rotate', async t => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-var-live-'));
    const clients = new Set();
    const broadcast = (type, data) => {
        const payload = JSON.stringify({ type, data });
        for (const ws of clients) if (ws.readyState === 1) ws.send(payload);
    };
    const service = createOverlayService({ dataDir, log: () => {}, broadcastToOverlays: broadcast });
    const overlay = normalizeCustomOverlay({
        id: 'live-bar',
        canvas: { width: 1920, height: 150, background: 'transparent' },
        pages: {
            enabled: true,
            mode: 'manual',
            items: [{ id: 'p1', name: 'Donate' }, { id: 'p2', name: 'Schedule' }]
        },
        variants: {
            enabled: true,
            transitionMs: 60,
            transitionEasing: 'smooth',
            items: [{ id: 'full', name: 'Full' }, { id: 'compact', name: 'Compact' }]
        },
        elements: [
            {
                id: 'bar-bg', type: 'shape', page: '*', x: 0, y: 0, width: 1920, height: 150,
                style: { background: '#111827' },
                variantStates: { compact: { y: 60, height: 90 } }
            },
            {
                id: 'p1-title', type: 'text', page: 'p1', content: 'Donate Now', x: 40, y: 30, width: 500, height: 80,
                style: { fontSize: 40, color: '#ffffff' },
                variantStates: { compact: { y: 74, height: 56, fontSize: 24 } }
            },
            {
                id: 'p2-title', type: 'text', page: 'p2', content: 'Up Next', x: 40, y: 30, width: 500, height: 80,
                style: { fontSize: 40, color: '#ffffff' },
                variantStates: { compact: { y: 74, height: 56, fontSize: 24 } }
            }
        ]
    });
    service.setCustomOverlays({ 'live-bar': overlay });
    service.start();
    const handleRoutes = createOverlayRoutes({ overlayService: service, getCustomOverlays: () => service.getCustomOverlays() });
    const rootDir = path.resolve(__dirname, '..');
    const router = createStaticRouter({ rootDir, publicDir: path.join(rootDir, 'public') });
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (url.pathname === '/api/status') {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ stream: {}, goals: {}, ssn: {} }));
            return;
        }
        if (await handleRoutes(req, res, url, url.pathname)) return;
        if (router.handleRequest(req, res)) return;
        res.writeHead(404).end();
    });
    const wss = new WebSocketServer({ server });
    wss.on('connection', ws => {
        clients.add(ws);
        ws.on('close', () => clients.delete(ws));
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
    t.after(async () => {
        await browser.close();
        wss.close();
        service.stop();
        await new Promise(resolve => server.close(resolve));
        fs.rmSync(dataDir, { recursive: true, force: true });
    });

    const page = await browser.newPage();
    await page.setViewport({ width: 1920, height: 150 });
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/custom-overlay.html?id=live-bar`, { waitUntil: 'networkidle0' });
    await page.waitForSelector('[data-element-id="bar-bg"]');

    const before = await page.evaluate(() => {
        const bg = document.querySelector('[data-element-id="bar-bg"]');
        const title = document.querySelector('[data-element-id="p1-title"]');
        return { bgTop: bg.style.top, bgHeight: bg.style.height, titleFont: title.style.fontSize };
    });
    assert.equal(before.bgTop, '0px');
    assert.equal(before.bgHeight, '150px');
    assert.equal(before.titleFont, '40px');

    // Switch to compact variant over WebSocket
    service.setOverlayVariant('live-bar', 'compact', { transitionMs: 50 });
    await page.waitForFunction(() => document.querySelector('[data-element-id="bar-bg"]')?.style.height === '90px');
    const afterCompact = await page.evaluate(() => {
        const bg = document.querySelector('[data-element-id="bar-bg"]');
        const title = document.querySelector('[data-element-id="p1-title"]');
        return { bgTop: bg.style.top, bgHeight: bg.style.height, titleFont: title.style.fontSize };
    });
    assert.equal(afterCompact.bgTop, '60px');
    assert.equal(afterCompact.bgHeight, '90px');
    assert.equal(afterCompact.titleFont, '24px');

    // Rotate to page 2 while staying in compact variant
    service.movePage(overlay, 'next');
    await page.waitForSelector('[data-element-id="p2-title"]');
    const afterPage2 = await page.evaluate(() => {
        const bg = document.querySelector('[data-element-id="bar-bg"]');
        const title = document.querySelector('[data-element-id="p2-title"]');
        return { bgHeight: bg.style.height, titleTop: title.style.top, titleFont: title.style.fontSize };
    });
    assert.equal(afterPage2.bgHeight, '90px');
    assert.equal(afterPage2.titleTop, '74px');
    assert.equal(afterPage2.titleFont, '24px');
    assert.deepEqual(errors, []);
});
