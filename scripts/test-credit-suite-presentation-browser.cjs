'use strict';
const { before, after, describe, it } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const WebSocket = require('ws');
const { createOverlayWsServer } = require('../server/ws');
const engine = require('../shared/credit-suite-engine.cjs');
const { normalizeDisplay } = require('../shared/variable-displays.cjs');
const { createCreditSuiteService } = require('../server/services/credit-suite');
const { createCreditSuiteRoutes } = require('../server/routes/credit-suite');
const { createCreditSuiteExporter } = require('../server/services/credit-suite-exporter');
const { createStaticRouter } = require('../server/static-router');

describe('Presentation Studio and live output', () => {
    let browser, server, sockets, service, exporter, dir, base, project;
    const presets = [];
    const display = normalizeDisplay({ id: 'fixture-countdown', name: 'Fictional Countdown', kind: 'countdown',
        countdown: { previewDurationSec: 600 } });
    const errors = [];
    const send = (type, data) => sockets?.clients.forEach(socket => { if (socket.readyState === 1) socket.send(JSON.stringify({ type, data })); });
    const request = async (endpoint, body) => {
        const response = await fetch(`${base}/api/credit-suite/${endpoint}`, body === undefined ? {} : {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
        });
        const data = await response.json();
        assert.ok(response.ok, JSON.stringify(data));
        return data;
    };
    async function page(url, viewport = { width: 1440, height: 1000 }, advanced = true) {
        const p = await browser.newPage();
        await p.setViewport(viewport);
        await p.evaluateOnNewDocument(value => window.localStorage.setItem('streampulse.credit-suite.advanced-timing', String(value)), advanced);
        p.on('pageerror', error => errors.push(error.message));
        p.on('console', message => { if (message.type() === 'error' && /\[Credit ?Suite/.test(message.text())) errors.push(message.text()); });
        await p.goto(`${base}${url}`, { waitUntil: 'networkidle0' });
        if (url.startsWith('/tools/credit-suite.html')) {
            await p.click('[data-cs-main-view="studio"]');
            await p.click('#cs-outliner-tab-blocks');
        }
        return p;
    }
    before(async () => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-presentation-browser-'));
        service = createCreditSuiteService({ dataDir: dir, onChange: data => send('credit-suite-update', data), onTransport: data => send('credit-suite-transport', data) });
        project = service.upsertProject({
            id: 'presentation-qa', mode: 'presentation', name: 'Fictional Broadcast',
            canvas: { width: 1280, height: 720 },
            theme: { headingFont: 'Arial', contentFont: 'Arial' },
            background: { type: 'solid', color1: '#102030FF' },
            presentation: { transition: { type: 'slide', durationSec: .2, direction: 'right' } },
            blocks: [
                { id: 'opening', type: 'composite', title: 'Welcome', composite: { elements: [
                    { id: 'title', type: 'text', text: 'FICTIONAL BROADCAST', x: 10, y: 10, width: 80, height: 20, motion: { enter: { type: 'fade', durationSec: .2 } } },
                    { id: 'amount', type: 'number', text: '$1,250.00', x: 10, y: 40, width: 80, height: 30, motion: { startMode: 'build', enter: { type: 'wipe', durationSec: .2 } } }
                ] } },
                { id: 'closing', type: 'featured', title: 'Thank you', content: 'Fictional Studio' }
            ]
        }, { setActive: true });
        exporter = createCreditSuiteExporter({ exportsDir: service.exportsDir, assetsDir: path.join(dir, 'custom-overlay-assets'), getBaseUrl: () => base });
        const routes = createCreditSuiteRoutes({ creditSuiteService: service, creditSuiteExporter: exporter });
        const staticRouter = createStaticRouter({ rootDir: path.resolve(__dirname, '..'), publicDir: path.resolve(__dirname, '../public'), dataDir: dir, customOverlayAssetsDir: path.join(dir, 'custom-overlay-assets') });
        server = http.createServer(async (req, res) => {
            const url = new URL(req.url, 'http://127.0.0.1');
            if (await routes(req, res, url, url.pathname)) return;
            if (url.pathname === '/operator-card-fixture') {
                res.setHeader('Content-Type', 'text/html');
                res.end('<!doctype html><link rel="stylesheet" href="/css/operator.css"><div id="toast"></div><section class="op-board-card"><main id="card"></main></section>');
                return;
            }
            if (url.pathname === '/api/variables' || url.pathname === '/api/custom-overlays/assets') {
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify(url.pathname.endsWith('assets')
                    ? { assets: [] }
                    : { variables: [{ name: 'hostName', key: 'hostName', value: 'Alex Rivera' }], sets: [] }));
                return;
            }
            if (url.pathname === '/api/status' || url.pathname === '/api/variable-displays') {
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify(url.pathname === '/api/status'
                    ? { customVars: [{ name: 'hostName', key: 'hostName', value: 'Alex Rivera' }], modules: { variableSets: false }, variableDisplaysRevision: 1 }
                    : { displays: [display], revision: 1 }));
                return;
            }
            if (url.pathname === '/api/overlay-presets') {
                res.setHeader('Content-Type', 'application/json');
                if (req.method === 'POST') {
                    let body = '';
                    for await (const chunk of req) body += chunk;
                    const preset = JSON.parse(body); presets.push(preset);
                    res.end(JSON.stringify(preset));
                } else res.end(JSON.stringify(presets));
                return;
            }
            if (staticRouter.handleRequest(req, res)) return;
            res.writeHead(404); res.end();
        });
        sockets = createOverlayWsServer({
            server, log: () => {},
            onCreditSuiteMessage: (socket, message) => {
                if (message.type === 'credit-suite-media-source') service.registerCueMediaSource(socket, message.data);
                else service.completeCueMediaFromSource(socket, message.data);
            },
            onCreditSuiteDisconnect: socket => service.removeCueMediaSource(socket)
        }).getWss();
        await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
        base = `http://127.0.0.1:${server.address().port}`;
        const puppeteer = await import('puppeteer');
        browser = await puppeteer.default.launch({ headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
    });
    after(async () => {
        exporter?.cancelAll();
        await browser?.close();
        service?.dispose();
        sockets?.clients.forEach(socket => socket.terminate());
        await new Promise(resolve => sockets ? sockets.close(resolve) : resolve());
        await new Promise(resolve => server ? server.close(resolve) : resolve());
        if (dir) fs.rmSync(dir, { recursive: true, force: true });
    });
    it('renders captured native slide layers and reveals them on the live cue', { timeout: 30000 }, async () => {
        const demo = service.upsertProject({
            id: 'native-live-qa', name: 'Fictional Native', mode: 'presentation',
            canvas: { width: 1280, height: 720 },
            presentation: { transition: { type: 'none' } },
            blocks: [{ id: 'slide', type: 'featured', title: 'Legacy', nativeCanvas: { elements: [
                { id: 'label', type: 'text', content: 'Native first', x: 50, y: 50, width: 400, height: 100,
                    mediaFilter: { brightness: 70 },
                    motion: { startMode: 'build', buildIndex: 1, enter: { type: 'none' } } },
                { id: 'display', type: 'data-display', x: 50, y: 180, width: 400, height: 120,
                    display: { displayId: 'fixture-countdown' } }
            ] } }]
        });
        await request('cues/clear-all', { projectId: demo.id });
        const p = await page(`/overlays/credit-suite.html?project=${demo.id}`);
        await request('cues/take', { projectId: demo.id, cueId: 'slide' });
        await p.waitForSelector('[data-element-id="label"]');
        await p.waitForSelector('[data-element-id="display"] .sp-variable-display');
        assert.equal(await p.$eval('[data-element-id="label"]', el => getComputedStyle(el).visibility), 'hidden');
        await request('cues/builds/next', { projectId: demo.id });
        await p.waitForFunction(() => getComputedStyle(document.querySelector('[data-element-id="label"]')).visibility === 'visible');
        assert.match(await p.$eval('[data-element-id="label"]', el => el.style.filter), /brightness\(70%\)/);
        demo.blocks[0].nativeCanvas.elements[0].content = 'Edited while on air';
        service.upsertProject(demo);
        assert.match(await p.$eval('[data-element-id="label"]', el => el.textContent), /Native first/);
        await request('cues/update', { projectId: demo.id });
        await p.waitForFunction(() => document.querySelector('[data-element-id="label"]')?.textContent.includes('Edited while on air'));
        await request('cues/clear-all', { projectId: demo.id });
        await p.close(); assert.deepEqual(errors, []);
    });
    it('edits and saves native layers from the separate presentation workspace', { timeout: 30000 }, async () => {
        const demo = service.upsertProject({ ...project, id: 'native-studio-qa', name: 'Fictional Native Studio' });
        await request('cues/take', { projectId: project.id, cueId: 'opening' });
        const p = await page(`/tools/presentation-studio.html?project=${demo.id}&slide=opening&mode=edit`);
        await p.waitForFunction(() => document.querySelector('#presentation-slides .ps-slide-item.selected')?.dataset.slideId === 'opening');
        await p.waitForFunction(() => document.querySelector('#presentation-on-air')?.textContent.includes('Other presentation on air'));
        assert.equal(await p.$('.presentation-live-controls'), null, 'Redundant Edit Mode bottom live bar should be removed');
        await p.click('#mode-live');
        await p.waitForSelector('#ps-live-next-slide:not([disabled])');
        await p.click('#ps-live-next-slide');
        await p.waitForFunction(() => document.querySelector('#presentation-error')?.textContent.includes('not on air'));
        assert.equal(service.getTransportSnapshot().projectId, project.id);
        await p.click('#mode-edit');
        await request('cues/take', { projectId: demo.id, cueId: 'opening' });
        await p.waitForFunction(() => document.querySelector('#presentation-on-air')?.textContent.startsWith('On air:'));
        await p.waitForFunction(() => document.querySelector('#ps-topbar-transport')?.hidden === false);
        await p.click('#add-element');
        await p.waitForSelector('#add-menu.open [data-add="data-display"]');
        await p.click('#add-menu [data-add="data-display"]');
        await p.waitForSelector('#properties [data-inspector-panel]');
        await p.click('[data-act="preset"]');
        await p.waitForSelector('dialog[open] [name="name"]');
        await p.type('dialog[open] [name="name"]', 'Fictional Preset');
        await p.click('dialog[open] button[type="submit"]');
        await p.waitForFunction(() => !document.querySelector('dialog[open]'));
        await p.waitForFunction(async () => (await (await fetch('/api/overlay-presets')).json()).length > 0);
        await p.click('#add-element');
        await p.waitForSelector('#add-menu.open #add-preset');
        await p.click('#add-preset');
        await p.waitForSelector('dialog[open] [name="id"]');
        await p.select('dialog[open] [name="id"]', presets[0].id);
        await p.click('dialog[open] button[type="submit"]');
        await p.waitForFunction(() => !document.querySelector('dialog[open]'));
        await p.click('#save');
        await p.waitForFunction(() => document.querySelector('#dirty')?.hidden);
        const saved = service.getProject(demo.id).blocks.find(block => block.id === 'opening');
        assert.equal(saved.composite.elements[0].text, 'FICTIONAL BROADCAST');
        assert.equal(saved.nativeCanvas.elements[0].type, 'data-display');
        assert.equal(saved.nativeCanvas.elements.length, 2);
        const timerCounts = await p.evaluate(async () => {
            const { createCreditSuiteVariableFeed } = await import('/js/credit-suite/credit-suite-variables.js');
            const original = window.setInterval, originalFetch = window.fetch, originalExtras = window.OverlayShared.loadLiveExtras;
            let count = 0, requests = 0;
            window.setInterval = (...args) => { count++; return original(...args); };
            try {
                const test = element => {
                    count = 0;
                    const feed = createCreditSuiteVariableFeed({ getProject: () => ({ blocks: [{ nativeCanvas: { elements: [element] } }] }) });
                    feed.configure(); feed.destroy();
                    return count;
                };
                const intervals = [test({ type: 'text', content: 'Static' }), test({ type: 'data-display', display: { displayId: 'live' } })];
                window.fetch = async () => { requests++; return { ok: true, json: async () => ({}) }; };
                window.OverlayShared.loadLiveExtras = async () => {};
                const feed = createCreditSuiteVariableFeed({ getProject: () => ({ blocks: [{ nativeCanvas: { elements: [{ type: 'data-display' }] } }] }) });
                feed.configure();
                await feed.refresh();
                requests = 0;
                await feed.handleMessage({ type: 'variable-displays-update', data: {} });
                feed.destroy();
                return [...intervals, requests];
            } finally { window.setInterval = original; window.fetch = originalFetch; window.OverlayShared.loadLiveExtras = originalExtras; }
        });
        assert.deepEqual(timerCounts, [0, 1, 1]);
        await p.close(); assert.deepEqual(errors, []);
    });
    it('keeps Operator presentation selection stable and guards off-air controls', { timeout: 45000 }, async () => {
        const demo = service.upsertProject({ ...project, id: 'operator-deck-qa', name: 'Fictional Operator Deck' });
        const other = service.upsertProject({ ...project, id: 'operator-other-qa', name: 'Fictional Other Deck' });
        await request('cues/clear-all', { projectId: demo.id });
        await request('cues/take', { projectId: other.id, cueId: 'opening' });
        const p = await page('/operator-card-fixture', { width: 390, height: 844 });
        await p.evaluate(async id => {
            await import('/js/operator/operator-live-cards.js');
            const registry = await import('/js/operator/operator-registry.js');
            const card = { id: 'test-card', config: { projectId: id } };
            const root = document.querySelector('#card'), def = registry.getCardType('credit-suite');
            window.operatorCard = { root, def, card };
            def.mount(root, card);
        }, demo.id);
        await p.waitForSelector('[data-cs-cue-choice]');
        assert.match(await p.$eval('.op-presentation-status', node => node.textContent), /Other Presentation On Air/);
        assert.equal(await p.$eval('[data-cs-cue="next"]', node => node.disabled), true);
        assert.equal(await p.$eval('[data-cs-cue="resume"]', node => node.disabled), true);
        await p.select('[data-cs-cue-choice]', 'closing');
        await p.$eval('[data-cs-layers]', node => { node.open = true; });
        await p.type('[data-cs-layer-name]', 'Fictional lower third');
        await p.$eval('[data-cs-layer-name]', node => { node.setSelectionRange(5, 5); });
        await request('cues/clear', { projectId: other.id });
        await request('cues/take', { projectId: other.id, cueId: 'closing' });
        await p.evaluate(() => window.operatorCard.def.onSocket(window.operatorCard.root, window.operatorCard.card, 'credit-suite-transport'));
        await p.waitForFunction(() => document.querySelector('.op-presentation-status')?.textContent.includes('Thank you'));
        assert.equal(await p.$eval('[data-cs-cue-choice]', node => node.value), 'closing');
        assert.equal(await p.$eval('[data-cs-layers]', node => node.open), true);
        assert.deepEqual(await p.$eval('[data-cs-layer-name]', node => [node.value, node === document.activeElement, node.selectionStart]),
            ['Fictional lower third', true, 5]);
        await p.evaluate(() => {
            const { root, def, card } = window.operatorCard;
            def.unmount(root); root.innerHTML = ''; def.mount(root, card);
        });
        await p.waitForSelector('[data-cs-cue-choice]');
        assert.equal(await p.$eval('[data-cs-cue-choice]', node => node.value), 'closing', 'selection survives remount');
        assert.equal(await p.$eval('[data-cs-layers]', node => node.open), true, 'expanded controls survive remount');
        await request('cues/clear', { projectId: other.id });
        await p.click('[data-cs-cue="take"]');
        await p.waitForFunction(() => document.querySelector('.op-presentation-status')?.textContent.includes('On Air') &&
            !document.querySelector('.op-presentation-status')?.textContent.includes('Other Presentation'));
        assert.equal(service.getTransportSnapshot().projectId, demo.id);
        assert.equal(service.getTransportSnapshot().cueId, 'closing');
        const clockExamples = await p.evaluate(async () => {
            const { creditPresentationClock } = await import('/js/operator/operator-credit-presentation.js');
            const base = { playing: true, serverTimeMs: 1000, entranceSec: 2, cueElapsedSec: 1, timeSec: 10, speedRate: 1 };
            return [
                creditPresentationClock({ ...base, manualHold: true }, 4000),
                creditPresentationClock({ ...base, remainingSec: 5 }, 4000),
                creditPresentationClock({ ...base, playing: false, waitingForMedia: true }, 4000)
            ];
        });
        assert.deepEqual(clockExamples, ['Manual hold · 12s', '3.0s remaining', 'Waiting for video · 10s']);
        await p.waitForFunction(() => /Manual hold · [1-9]/.test(document.querySelector('[data-cs-clock]')?.textContent));
        await p.$eval('.op-board-card', node => node.classList.add('is-collapsed'));
        const stoppedClock = await p.$eval('[data-cs-clock]', node => node.textContent);
        await new Promise(resolve => setTimeout(resolve, 1200));
        assert.equal(await p.$eval('[data-cs-clock]', node => node.textContent), stoppedClock, 'collapsed cards must stop their clock');
        await p.$eval('.op-board-card', node => node.classList.remove('is-collapsed'));
        await request('cues/clear', { projectId: demo.id });
        await request('cues/take', { projectId: other.id, cueId: 'opening' });
        await request('cues/layers/take', { layer: 'Other Layer', projectId: other.id, cueId: 'opening', placement: 'above' });
        const revision = service.getGraphicLayers().layers[0].transport.programRevision;
        await p.$eval('[data-cs-more]', node => { node.open = true; });
        await p.click('[data-cs-cue="clear-all"]');
        await p.waitForFunction(() => document.querySelector('#toast').textContent.includes('not on air'));
        assert.equal(service.getTransportSnapshot().projectId, other.id, 'stale clear must not affect another project');
        assert.equal(service.getGraphicLayers().layers.length, 1, 'stale clear must not clear independent layers');
        await p.evaluate(() => window.operatorCard.def.onSocket(window.operatorCard.root, window.operatorCard.card, 'credit-suite-transport'));
        await p.waitForSelector('[data-cs-layer-options="Other Layer"]');
        await p.$eval('[data-cs-layers]', node => { node.open = true; });
        await p.$eval('[data-cs-layer-options="Other Layer"]', node => { node.open = true; });
        await p.click('[data-cs-layer-action="restart"][data-cs-layer-id="Other Layer"]');
        await p.waitForFunction(async before => {
            const result = await fetch('/api/credit-suite/cues/layers').then(response => response.json());
            return result.layers[0]?.transport.programRevision > before;
        }, {}, revision);
        assert.equal(service.getGraphicLayers().layers[0].transport.projectId, other.id, 'layer actions keep their own project');
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
        await p.evaluate(() => window.operatorCard.def.unmount(window.operatorCard.root));
        await request('cues/clear-all', { projectId: other.id });
        await p.close(); assert.deepEqual(errors, []);
    });
    it('keeps held static graphics idle without active RAF or wake timers', { timeout: 30000 }, async () => {
        const p = await page(`/overlays/credit-suite.html?project=${project.id}`);
        const result = await p.evaluate(async source => {
            const { createCreditSuiteRenderer } = await import('/js/credit-suite/credit-suite-renderer.js');
            const host = document.createElement('div'); document.body.append(host);
            const renderer = createCreditSuiteRenderer(host);
            renderer.setProject(source);
            renderer.previewCue('closing');
            renderer.play();
            await new Promise(resolve => setTimeout(resolve, 350));
            const diagnostics = renderer.getDiagnostics();
            renderer.destroy(); host.remove();
            return diagnostics;
        }, project);
        assert.equal(result.rafActive, false);
        assert.equal(result.wakeScheduled, false);
        assert.equal(result.scenes, 1);
        await p.close();
        assert.deepEqual(errors, []);
    });
    it('rejects untimed video and SRT, and reconstructs deterministic slide and build checkpoints', { timeout: 30000 }, async () => {
        let response = await fetch(`${base}/api/credit-suite/projects/${project.id}/srt`);
        assert.equal(response.status, 400);
        response = await fetch(`${base}/api/credit-suite/export`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId: project.id, format: 'mp4' }) });
        assert.equal(response.status, 400);
        const timed = engine.normalizeProject(project);
        timed.blocks.forEach(block => { block.cue.exportDurationSec = 2; });
        timed.blocks[0].cue.exportBuildTimes = [.5];
        service.upsertProject(timed);
        const p = await page(`/overlays/credit-suite.html?project=${project.id}&export=1`);
        await p.waitForFunction(() => window.__creditSuiteReady);
        await p.evaluate(() => window.__creditSuiteSeek(.3));
        assert.equal(await p.$eval('[data-composite-id="amount"]', node => node.style.visibility), 'hidden');
        await p.evaluate(() => window.__creditSuiteSeek(1.2));
        assert.equal(await p.$eval('[data-composite-id="amount"]', node => node.style.visibility), '');
        await p.evaluate(() => window.__creditSuiteSeek(2.3));
        assert.deepEqual(await p.$$eval('.cs-card-layer.active', nodes => nodes.filter(node =>
            getComputedStyle(node.closest('.cs-presentation-scene')).visibility !== 'hidden').map(node => node.dataset.blockId)), ['opening']);
        await p.evaluate(() => window.__creditSuiteSeek(2.5));
        assert.equal(await p.$eval('.cs-card-layer.active', node => node.dataset.blockId), 'closing');
        await p.evaluate(() => window.__creditSuiteSeek(2.3));
        assert.deepEqual(await p.$$eval('.cs-card-layer.active', nodes => nodes.filter(node =>
            getComputedStyle(node.closest('.cs-presentation-scene')).visibility !== 'hidden').map(node => node.dataset.blockId)), ['opening'], 'backward seeking must reconstruct the outgoing slide');
        assert.ok((await request(`projects/${project.id}`)).project);
        await p.close();
        assert.deepEqual(errors, []);
    });
    it('follows paused credits without autoplay and switches between live credits and a presentation', { timeout: 30000 }, async () => {
        const credits = service.upsertProject({ id: 'monitor-credits-qa', name: 'Fictional Monitor Credits',
            timing: { autoplay: true, leadInSec: 0 },
            blocks: [{ id: 'cast', type: 'section', presentation: 'crawl', title: 'Cast', content: 'One\nTwo\nThree' }]
        }, { setActive: true });
        service.setActiveProject(credits.id);
        const p = await page('/overlays/credit-suite.html?mute=1&follow=1&preload=0');
        await p.waitForFunction(() => window.__creditSuiteReady && document.querySelector('.cs-crawl-run.active'));
        const paused = await p.$eval('.cs-crawl-run.active', node => node.style.transform);
        await new Promise(resolve => setTimeout(resolve, 300));
        assert.equal(await p.$eval('.cs-crawl-run.active', node => node.style.transform), paused, 'opening a monitor must not autoplay paused credits');
        service.controlTransport('play', { projectId: credits.id });
        await p.waitForFunction(before => document.querySelector('.cs-crawl-run.active')?.style.transform !== before, {}, paused);
        await request('cues/take', { projectId: project.id, cueId: 'opening' });
        await p.waitForFunction(() => document.querySelector('.cs-presentation-viewport .cs-card-layer.active')?.dataset.blockId === 'opening');
        service.controlTransport('stop', { projectId: credits.id });
        await p.waitForFunction(() => document.querySelector('.cs-crawl-run.active') && !document.querySelector('.cs-presentation-viewport'));
        await p.close(); assert.deepEqual(errors, []);
    });
    it('excludes credits from the presentation monitor while keeping independent graphic layers', { timeout: 30000 }, async () => {
        const credits = service.upsertProject({ id: 'monitor-excluded-credits-qa', name: 'Fictional Excluded Credits',
            blocks: [{ id: 'cast', type: 'section', presentation: 'crawl', title: 'Cast', content: 'One\nTwo' }]
        }, { setActive: true });
        service.setActiveProject(credits.id);
        service.controlTransport('play', { projectId: credits.id });
        const p = await page('/overlays/credit-suite.html?mute=1&follow=1&presentation=1&preload=0');
        await p.waitForFunction(() => window.__creditSuiteReady);
        assert.equal(await p.$('.cs-crawl-run'), null, 'the presentation monitor must not instantiate the credits renderer');
        assert.equal(await p.$eval('#cs-main-layer', node => getComputedStyle(node).visibility), 'hidden');
        send('credit-suite-update', { type: 'active-changed', activeProjectId: credits.id, projects: [credits] });
        await request('cues/layers/take', { layer: 'Fictional Graphic', projectId: project.id, cueId: 'closing', placement: 'above' });
        await p.waitForFunction(() => document.querySelector('.cs-output-layer .cs-card-layer.active[data-block-id="closing"]'));
        assert.equal(await p.$('.cs-crawl-run'), null);
        await request('cues/take', { projectId: project.id, cueId: 'opening' });
        await p.waitForFunction(() => document.querySelector('#cs-main-layer .cs-card-layer.active[data-block-id="opening"]'));
        service.controlTransport('stop', { projectId: credits.id });
        await p.waitForFunction(() => getComputedStyle(document.querySelector('#cs-main-layer')).visibility === 'hidden');
        assert.ok(await p.$('.cs-output-layer .cs-card-layer.active[data-block-id="closing"]'));
        await request('cues/layers/clear', { layer: 'Fictional Graphic' });
        await p.close(); assert.deepEqual(errors, []);
    });
    it('advances after real video playback only from the designated output', { timeout: 30000 }, async t => {
        const caps = exporter.getCapabilities().ffmpeg;
        if (!caps.available || !caps.encoders.libx264) return t.skip('FFmpeg with H.264 is required');
        const assets = path.join(dir, 'custom-overlay-assets');
        fs.mkdirSync(assets, { recursive: true });
        execFileSync(caps.path, ['-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=320x180:r=24',
            '-t', '2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', path.join(assets, 'media-authority-qa.mp4')]);
        const demo = service.upsertProject({ ...project, id: 'media-authority-qa',
            blocks: [{ ...project.blocks[0], cue: { advance: 'media', mediaClipId: 'film' } }, project.blocks[1]],
            tracks: [{ id: 'video', layer: 'above', clips: [{ id: 'film', elementType: 'video', anchorBlockId: 'opening',
                x: 0, y: 0, width: 100, height: 100, mediaUrl: '/custom-overlay-assets/media-authority-qa.mp4',
                videoLoop: false, videoAutoplay: true, cueMedia: { continueOnHold: true } }] }]
        });
        const monitor = await page(`/overlays/credit-suite.html?project=${demo.id}&preload=0`);
        await request('cues/take', { projectId: demo.id, cueId: 'opening' });
        await monitor.waitForSelector('#cs-main-layer video.cs-clip-media-el');
        await monitor.$eval('#cs-main-layer video.cs-clip-media-el', video => video.dispatchEvent(new Event('ended')));
        assert.equal(service.getTransportSnapshot().cueId, 'opening');
        await monitor.close();
        const authority = await page(`/overlays/credit-suite.html?project=${demo.id}&mediaAuthority=1&preload=0`);
        await authority.bringToFront();
        await request('cues/restart', { projectId: demo.id });
        await authority.waitForFunction(() => {
            const video = document.querySelector('#cs-main-layer video.cs-clip-media-el');
            return video && !video.paused && video.currentTime > .15;
        });
        await request('cues/pause', { projectId: demo.id });
        await authority.waitForFunction(() => document.querySelector('#cs-main-layer video.cs-clip-media-el')?.paused);
        const pausedTime = await authority.$eval('#cs-main-layer video.cs-clip-media-el', video => video.currentTime);
        await new Promise(resolve => setTimeout(resolve, 250));
        assert.ok(Math.abs((await authority.$eval('#cs-main-layer video.cs-clip-media-el', video => video.currentTime)) - pausedTime) < .05);
        assert.equal(service.getTransportSnapshot().cueId, 'opening');
        await request('seek', { projectId: demo.id, t: 1 });
        await authority.waitForFunction(() => Math.abs(document.querySelector('#cs-main-layer video.cs-clip-media-el')?.currentTime - 1) < .1);
        await request('cues/resume', { projectId: demo.id });
        await authority.waitForFunction(() => document.querySelector('#cs-main-layer .cs-card-layer.active[data-block-id="closing"]'));
        assert.equal(service.getTransportSnapshot().cueId, 'closing');
        await request('cues/take', { projectId: demo.id, cueId: 'opening' });
        await authority.waitForFunction(() => document.querySelector('#cs-main-layer video.cs-clip-media-el')?.currentTime > .15);
        await authority.reload({ waitUntil: 'networkidle0' });
        await authority.waitForFunction(() => document.querySelector('#cs-main-layer .cs-card-layer.active[data-block-id="closing"]'));
        assert.equal(service.getTransportSnapshot().cueId, 'closing');
        await authority.close();
        await request('cues/clear-all', { projectId: demo.id });
        assert.deepEqual(errors, []);
    });
    it('lets the live monitor advance video only after an active designated output leaves', { timeout: 30000 }, async t => {
        const caps = exporter.getCapabilities().ffmpeg;
        if (!caps.available || !caps.encoders.libx264) return t.skip('FFmpeg with H.264 is required');
        const assets = path.join(dir, 'custom-overlay-assets');
        fs.mkdirSync(assets, { recursive: true });
        execFileSync(caps.path, ['-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=320x180:r=24',
            '-t', '2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', path.join(assets, 'monitor-authority-qa.mp4')]);
        const demo = service.upsertProject({ ...project, id: 'monitor-authority-qa',
            blocks: [{ ...project.blocks[0], cue: { advance: 'media', mediaClipId: 'film' } }, project.blocks[1]],
            tracks: [{ id: 'video', layer: 'above', clips: [{ id: 'film', elementType: 'video', anchorBlockId: 'opening',
                mediaUrl: '/custom-overlay-assets/monitor-authority-qa.mp4', videoLoop: false, videoAutoplay: true,
                cueMedia: { continueOnHold: true } }] }]
        });
        const studio = await page(`/tools/presentation-studio.html?project=${demo.id}&mode=live`);
        await studio.bringToFront();
        const frameElement = await studio.waitForSelector('.ps-live-viewport iframe');
        const monitor = await frameElement.contentFrame();
        await monitor.waitForFunction(() => window.__creditSuiteReady);
        await request('cues/take', { projectId: demo.id, cueId: 'opening' });
        const output = new WebSocket(base.replace('http:', 'ws:'));
        await new Promise((resolve, reject) => {
            output.on('open', () => output.send(JSON.stringify({ type: 'credit-suite-media-source',
                data: { kind: 'output', projectId: demo.id, visible: true } })));
            output.on('message', raw => {
                const message = JSON.parse(raw);
                if (message.type === 'credit-suite-media-authority' && message.data.active) resolve();
            });
            output.on('error', reject);
        });
        await monitor.waitForFunction(() => document.querySelector('#cs-main-layer video.cs-clip-media-el')?.ended);
        assert.equal(service.getTransportSnapshot().cueId, 'opening');
        output.close();
        await monitor.waitForFunction(() => document.querySelector('#cs-main-layer .cs-card-layer.active[data-block-id="closing"]'));
        assert.equal(service.getTransportSnapshot().cueId, 'closing');
        await request('cues/take', { projectId: demo.id, cueId: 'opening' });
        await monitor.waitForFunction(async () => (await (await fetch('/api/credit-suite/cues/status')).json()).transport.cueId === 'opening', { polling: 100 });
        await monitor.waitForFunction(async () => (await (await fetch('/api/credit-suite/cues/status')).json()).transport.cueId === 'closing', { polling: 100 });
        await studio.close();
        await request('cues/clear-all', { projectId: demo.id });
        assert.deepEqual(errors, []);
    });
    it('holds a video-finished slide when the designated media fails to load', { timeout: 30000 }, async () => {
        const demo = service.upsertProject({ ...project, id: 'media-failure-qa',
            blocks: [{ ...project.blocks[0], cue: { advance: 'media', mediaClipId: 'missing' } }, project.blocks[1]],
            tracks: [{ id: 'video', layer: 'above', clips: [{ id: 'missing', elementType: 'video', anchorBlockId: 'opening',
                mediaUrl: '/custom-overlay-assets/fictional-missing-video.mp4', videoLoop: false, videoAutoplay: true,
                cueMedia: { continueOnHold: true } }] }]
        });
        const authority = await page(`/overlays/credit-suite.html?project=${demo.id}&mediaAuthority=1&preload=0`);
        await authority.bringToFront();
        await request('cues/take', { projectId: demo.id, cueId: 'opening' });
        await authority.waitForFunction(() => document.querySelector('#cs-main-layer video.cs-clip-media-el')?.error);
        await new Promise(resolve => setTimeout(resolve, 300));
        assert.equal(service.getTransportSnapshot().cueId, 'opening');
        assert.equal(service.getTransportSnapshot().waitingForMedia, true);
        await authority.close();
        await request('cues/clear-all', { projectId: demo.id });
        assert.deepEqual(errors, []);
    });
    it('switches an unpinned scrolling overlay to the captured presentation without reacting to unrelated saves', { timeout: 30000 }, async () => {
        const credits = service.upsertProject({ id: 'legacy-qa', name: 'Fictional Scrolling Credits', blocks: [
            { id: 'legacy', type: 'featured', title: 'LEGACY CREDITS', presentation: 'card', duration: 2 }
        ] }, { setActive: true });
        service.setActiveProject(credits.id);
        const p = await page('/overlays/credit-suite.html');
        await p.waitForFunction(() => window.__creditSuiteReady);
        assert.equal(await p.$('.cs-presentation-viewport'), null);
        await request('cues/take', { projectId: project.id, cueId: 'opening' });
        await p.waitForFunction(() => document.querySelector('.cs-presentation-viewport .cs-card-layer.active')?.dataset.blockId === 'opening');
        service.upsertProject({ ...credits, name: 'Saved Off Air' }, { setActive: false });
        await p.waitForFunction(() => document.querySelector('[data-composite-id="title"]')?.textContent.includes('FICTIONAL'));
        const studio = await page('/tools/credit-suite.html');
        await studio.select('#cs-project-select', credits.id);
        assert.equal(service.getTransportSnapshot().cueId, 'opening', 'opening scrolling credits must not clear an on-air presentation');
        await studio.close(); await p.close();
        await request('cues/clear', { projectId: project.id });
        assert.deepEqual(errors, []);
    });
    it('seeks shared whole-text, word, character, typing and matrix animations deterministically without private animation clocks', { timeout: 30000 }, async () => {
        const p = await page(`/overlays/credit-suite.html?project=${project.id}`);
        const result = await p.evaluate(async () => {
            const { createClockedTextMotion } = await import('/js/clocked-text-motion.js');
            const failures = [];
            for (const type of window.OverlayShared.TEXT_ANIM_TYPES.filter(type => type !== 'none')) {
                const node = document.createElement('div'); node.textContent = 'Fictional studio text'; document.body.append(node);
                const motion = createClockedTextMotion(node, { type, mode: 'once', speed: 1, delay: .1, intensity: 50 });
                if (!motion) failures.push(`${type}: missing motion`);
                else {
                    motion.seek(.2); const first = node.textContent;
                    motion.seek(.8); motion.seek(.2);
                    if (node.textContent !== first) failures.push(`${type}: nondeterministic seek`);
                    if (node.getAnimations({ subtree: true }).some(animation => animation.playState === 'running')) failures.push(`${type}: independent running animation`);
                    if (motion.active(100)) failures.push(`${type}: once never finishes`);
                    motion.destroy();
                }
                node.remove();
            }
            return { failures, count: window.OverlayShared.TEXT_ANIM_TYPES.length };
        });
        assert.ok(result.count > 10);
        assert.deepEqual(result.failures, []);
        await p.close();
        assert.deepEqual(errors, []);
    });
    it('converts legacy slides in Presentation Studio, manages decks/slides/cues, and renders native layers + cutouts in export mode', { timeout: 60000 }, async () => {
        const studioProject = service.upsertProject({
            ...project,
            id: 'presentation-studio-qa',
            name: 'Fictional Studio Deck',
            background: { type: 'solid', color: '#112233' },
            blocks: [
                { ...project.blocks[0], cue: { advance: 'hold', dwellSec: 6, exportDurationSec: 4, exportBuildTimes: [1] } },
                { ...project.blocks[1], cue: { advance: 'hold', dwellSec: 6, exportDurationSec: 4 } }
            ]
        });
        const p = await page(`/tools/presentation-studio.html?project=${studioProject.id}&slide=opening&mode=edit`, { width: 1440, height: 900 }, false);
        await p.waitForSelector('#legacy-banner:not([hidden])');
        await p.click('#convert-legacy');
        await p.waitForFunction(() => document.querySelector('#legacy-banner').hidden === true);
        await p.$eval('[data-cue="title"]', node => {
            node.value = 'Converted Opening';
            node.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await p.click('#save');
        await p.waitForFunction(() => document.querySelector('#dirty').hidden === true);

        const afterConvert = (await request(`projects/${studioProject.id}`)).project;
        const convertedSlide = afterConvert.blocks.find(b => b.id === 'opening');
        assert.equal(convertedSlide.title, 'Converted Opening');
        assert.equal(convertedSlide.nativeCanvas.replacesLegacy, true);
        assert.ok(convertedSlide.nativeCanvas.elements.length >= 2);

        // Expand the collapsible Timing & Motion drawer, verify Active Step vs All Steps scoping, stagger steps, and preview
        await p.click('[data-tl-toggle]');
        await p.waitForFunction(() => document.querySelectorAll('#presentation-timeline [data-tl-item]').length === 1);
        await p.click('[data-tl-scope="all"]');
        await p.waitForFunction(() => document.querySelectorAll('#presentation-timeline [data-tl-item]').length >= 2);
        await p.click('[data-tl-stagger-builds]');
        await p.waitForFunction(() => !document.querySelector('[data-tl-build-next]')?.disabled);
        await p.click('[data-tl-play]');
        await p.waitForFunction(() => document.querySelector('.presentation-studio')?.classList.contains('is-timeline-preview'));
        await p.click('[data-tl-build-next]');
        await p.click('[data-tl-edit]');
        await p.waitForFunction(() => !document.querySelector('.presentation-studio')?.classList.contains('is-timeline-preview'));
        await p.click('[data-tl-clear-builds]');
        await p.waitForFunction(() => document.querySelector('[data-tl-build-next]')?.disabled === true);

        // Verify left-rail slide creation, duplication, and reveals on a non-first slide
        await p.click('#new-slide');
        await p.waitForFunction(() => document.querySelectorAll('#presentation-slides .ps-slide-item').length === 3);
        await p.click('#add-element');
        await p.waitForSelector('#add-menu.open [data-add="text"]');
        await p.click('#add-menu [data-add="text"]');
        await p.click('#add-element');
        await p.waitForSelector('#add-menu.open [data-add="shape"]');
        await p.click('#add-menu [data-add="shape"]');
        await p.click('[data-tl-stagger-builds]');
        await p.click('[data-tl-play]');
        await p.waitForFunction(() => {
            const nodes = [...document.querySelectorAll('#timeline-preview .cs-presentation-native [data-element-id]')];
            return nodes.length === 2 && nodes.every(n => n.style.visibility === 'hidden');
        });
        await p.click('[data-tl-build-next]');
        await p.waitForFunction(() => {
            const host = document.querySelector('#timeline-preview');
            const hostRect = host?.getBoundingClientRect();
            const nodes = [...document.querySelectorAll('#timeline-preview .cs-presentation-native [data-element-id]')];
            const firstRect = nodes[0]?.getBoundingClientRect();
            const firstPos = nodes[0] ? getComputedStyle(nodes[0]).position : '';
            return hostRect && hostRect.width > 100 && hostRect.height > 100
                && nodes.length === 2
                && firstPos === 'absolute'
                && nodes[0].style.visibility !== 'hidden'
                && firstRect && firstRect.width > 10 && firstRect.height > 10
                && nodes[1].style.visibility === 'hidden';
        });
        await p.click('[data-tl-zoom-in]');
        await p.click('[data-tl-zoom-in]');
        await p.click('[data-tl-zoom-in]');
        const tlBounded = await p.evaluate(() => {
            const tl = document.querySelector('#presentation-timeline')?.getBoundingClientRect();
            return Boolean(tl && tl.height >= 80 && tl.width <= window.innerWidth && tl.bottom <= window.innerHeight + 2);
        });
        assert.equal(tlBounded, true, 'Timeline zoom must stay bounded inside viewport');
        await p.click('[data-tl-zoom-fit]');
        await p.click('[data-tl-edit]');
        await p.click('#add-element');
        await p.waitForSelector('#add-menu.open [data-add="image"]');
        await p.click('#add-menu [data-add="image"]');
        await p.waitForSelector('#properties #open-assets');
        await p.click('#properties #open-assets');
        await p.waitForFunction(() => Boolean(document.querySelector('#asset-dialog')?.open));
        const hasStandardPicker = await p.evaluate(() => Boolean(
            document.querySelector('#asset-dialog #asset-search')
            && document.querySelector('#asset-dialog #asset-grid')
            && document.querySelector('#asset-dialog #asset-upload')
            && document.querySelector('#asset-dialog #asset-igdb-btn')
        ));
        assert.equal(hasStandardPicker, true, 'Presentation Studio should use the standard visual asset picker dialog');
        await p.click('#asset-close');
        await p.click('#presentation-slides .ps-slide-item.selected .ps-slide-dup');
        await p.waitForFunction(() => document.querySelectorAll('#presentation-slides .ps-slide-item').length === 4);
        await p.close();

        // Add a native cutout layer to verify cutout masking + deterministic export rendering
        const withCutout = (await request(`projects/${studioProject.id}`)).project;
        const slide0 = withCutout.blocks.find(b => b.id === 'opening');
        slide0.nativeCanvas.elements.push({
            id: 'cut-1', type: 'cutout', name: 'Camera Hole', x: 100, y: 100, width: 320, height: 180,
            visible: true, style: { borderRadius: 16 }
        });
        service.upsertProject(withCutout);

        const exp = await page(`/overlays/credit-suite.html?project=${studioProject.id}&export=1`);
        await exp.waitForFunction(() => window.__creditSuiteReady);
        await exp.evaluate(() => window.__creditSuiteSeek(1.5));
        const exportCheck = await exp.evaluate(() => {
            const legacy = document.querySelector('.cs-presentation-scene .cs-card-layer');
            const nativeNodes = document.querySelectorAll('.cs-presentation-native [data-element-id]');
            const stage = document.querySelector('.cs-presentation-scene > div');
            return {
                legacyHidden: !legacy || legacy.style.display === 'none',
                nativeCount: nativeNodes.length,
                hasMask: Boolean(stage && (stage.style.maskImage || stage.style.webkitMaskImage))
            };
        });
        assert.equal(exportCheck.legacyHidden, true, 'replacesLegacy must hide legacy card DOM');
        assert.ok(exportCheck.nativeCount >= 2, 'deterministic export must render native layers');
        assert.equal(exportCheck.hasMask, true, 'native cutout must mask slide background');
        await exp.close();
        assert.deepEqual(errors, []);
    });
    it('supports step morph states, show-control actions, slide templates, broadcast live switcher, and synced teleprompter', { timeout: 60000 }, async () => {
        const deckProj = service.upsertProject({
            ...project,
            id: 'ps-broadcast-qa',
            name: 'Broadcast Keynote QA',
            blocks: [{
                id: 's1',
                type: 'composite',
                title: 'Opening',
                cue: {
                    advance: 'hold',
                    notes: 'Welcome viewers to the keynote.',
                    background: { mode: 'gradient', color1: '#0b1024', color2: '#1e3a8a', angle: 135 },
                    steps: [{
                        index: 1,
                        name: 'Highlight',
                        notes: 'Highlight key stat now.',
                        transitionMs: 320,
                        actions: [{ id: 'a1', name: 'Sample Action', type: 'companion', when: 'enter-forward', config: { location: '1/0/0', pressType: 'press' } }]
                    }]
                },
                nativeCanvas: {
                    replacesLegacy: true,
                    elements: [{
                        id: 'title-1', type: 'text', name: 'Headline', morphId: 'hero-title',
                        x: 120, y: 300, width: 1000, height: 120, content: 'Keynote Title',
                        style: { fontSize: 64, color: '#ffffff' },
                        stepStates: { '1': { y: 120, style: { fontSize: 48, color: '#38bdf8' } } }
                    }]
                }
            }]
        });
        const p = await page(`/tools/presentation-studio.html?project=${deckProj.id}&slide=s1&mode=edit`, { width: 1440, height: 900 }, false);
        await p.waitForSelector('.ps-slide-item .ps-thumb-frame');
        await p.waitForSelector('#presentation-step-bar [data-step-select="1"]');
        await p.click('#presentation-step-bar [data-step-select="1"]');
        // Verify Timing & Motion drawer scopes to Active Step and shows morphing layer on Step 1
        const tlExpanded = await p.$eval('#presentation-timeline [data-tl-toggle]', el => el.getAttribute('aria-expanded') === 'true');
        if (!tlExpanded) await p.click('#presentation-timeline [data-tl-toggle]');
        await p.waitForSelector('#presentation-timeline [data-tl-scope="step"]');
        await p.click('#presentation-timeline [data-tl-scope="step"]');
        await p.waitForSelector('#presentation-timeline [data-tl-morph="title-1"]');
        await p.click('#presentation-timeline [data-tl-scope="all"]');
        await p.waitForSelector('#presentation-timeline [data-tl-item]');
        await p.click('#presentation-timeline [data-tl-scope="step"]');
        await p.click('#presentation-timeline [data-tl-toggle]');
        // Verify Deck Settings & Defaults modal opens, toggles contextual Direction field, and preserves deck background
        await p.click('#deck-menu-btn');
        await p.waitForSelector('#deck-menu-wrap.open #deck-settings');
        await p.click('#deck-settings');
        await p.waitForSelector('#ps-deck-settings-dialog[open]');
        await p.select('#ps-deck-settings-dialog [data-ds-field="transType"]', 'fade');
        const dirHiddenForFade = await p.$eval('#ps-deck-settings-dialog [data-ds-dir="trans"]', el => el.hidden);
        assert.equal(dirHiddenForFade, true, 'Direction should hide when transition effect is Fade');
        await p.select('#ps-deck-settings-dialog [data-ds-field="endBehavior"]', 'loop');
        await p.click('#ps-ds-save');
        await p.waitForFunction(() => !document.querySelector('#ps-deck-settings-dialog')?.open);
        assert.equal(service.getProject(deckProj.id).presentation.endBehavior, 'loop');
        // Verify Step Settings -> Configure Step Actions opens the Step's actions modal cleanly
        await p.waitForSelector('#presentation-step-bar [data-step-select="1"]');
        await p.click('#presentation-step-bar [data-step-select="1"]');
        await p.click('#ps-step-settings-btn');
        await p.waitForSelector('#ps-step-open-actions');
        await p.click('#ps-step-open-actions');
        await p.waitForSelector('#ps-actions-dialog[open]');
        await p.click('#ps-act-close');
        // Verify Background tab -> Image -> Asset Library picker opens without any layer selected
        await p.click('[data-cue-tab="bg"]');
        await p.select('[data-bg-field="mode"]', 'image');
        await p.waitForSelector('[data-bg-pick-asset="image"]');
        await p.click('[data-bg-pick-asset="image"]');
        await p.waitForFunction(() => Boolean(document.querySelector('#asset-dialog')?.open));
        await p.click('#asset-close');
        await p.select('[data-bg-field="mode"]', 'inherit');
        await p.click('[data-bg-open-deck-default]');
        await p.waitForSelector('#ps-deck-bg-dialog[open]');
        await p.click('#ps-deck-bg-cancel');
        // Verify Notes sub-tab -> Full Notes Editor Modal + Placeholder Picker
        await p.click('[data-cue-tab="notes"]');
        await p.waitForSelector('#ps-notes-expand-btn');
        await p.click('#ps-notes-expand-btn');
        await p.waitForSelector('#ps-notes-dialog[open]');
        await p.click('[data-notes-insert="[PAUSE] "]');
        const notesAfterPause = await p.$eval('#ps-notes-editor', el => el.value);
        assert.ok(notesAfterPause.includes('[PAUSE] ') && !notesAfterPause.includes('{{[PAUSE]'), 'Cue buttons must insert literal [PAUSE] without curly braces');
        await p.click('#ps-notes-pick-var');
        await p.waitForSelector('#sp-picker[open]');
        await p.click('#sp-close');
        await p.waitForFunction(() => !document.querySelector('#sp-picker')?.open);
        await p.click('#ps-notes-done');
        await p.waitForFunction(() => !document.querySelector('#ps-notes-dialog')?.open);
        await p.click('[data-cue-tab="cue"]');
        await p.click('#new-slide-template');
        await p.waitForSelector('#ps-template-dialog[open]');
        await p.click('[data-tpl-use="tpl-lower-third"]');
        await p.waitForFunction(() => document.querySelectorAll('#presentation-slides .ps-slide-item').length === 2);

        // Verify Manage Deck menu: Duplicate, Rename, and Delete the duplicate deck
        const beforeDecks = await p.$$eval('#presentation-project option', opts => opts.length);
        await p.click('#deck-menu-btn');
        await p.waitForSelector('#deck-menu-wrap.open #duplicate-presentation');
        await p.click('#duplicate-presentation');
        await p.waitForFunction(n => document.querySelectorAll('#presentation-project option').length === n + 1, {}, beforeDecks);
        await p.click('#deck-menu-btn');
        await p.click('#rename-presentation');
        await p.waitForSelector('.cs-studio-dialog [name="name"]');
        await p.$eval('.cs-studio-dialog [name="name"]', el => { el.value = 'Renamed QA Deck'; });
        await p.click('.cs-studio-dialog [type="submit"]');
        await p.waitForFunction(() => document.querySelector('#presentation-project')?.selectedOptions[0]?.textContent === 'Renamed QA Deck');
        await p.click('#deck-menu-btn');
        await p.click('#delete-presentation');
        await p.waitForSelector('.cs-studio-dialog [type="submit"]');
        await p.click('.cs-studio-dialog [type="submit"]');
        await p.waitForFunction(n => document.querySelectorAll('#presentation-project option').length === n, {}, beforeDecks);
        await p.select('#presentation-project', deckProj.id);
        await p.waitForFunction(() => document.querySelector('#presentation-project')?.value === 'ps-broadcast-qa');

        // Switch to Broadcast Live Mode, take slide 1, toggle arm/disarm, verify synced Teleprompter
        await p.click('#mode-live');
        await p.waitForSelector('#ps-live-smart-next');
        await p.click('#ps-live-arm-btn');
        await p.waitForFunction(() => document.querySelector('#ps-live-arm-label')?.textContent === 'Actions Disarmed');
        await p.click('#presentation-slides .ps-slide-item[data-slide-id="s1"] .ps-slide-take');
        await p.waitForFunction(() => document.querySelector('#ps-live-pill')?.textContent === 'ON AIR');
        await p.click('#ps-live-smart-next');
        await p.waitForFunction(() => document.querySelector('#ps-live-meta')?.textContent.includes('Highlight'));

        const notes = await page(`/overlays/presentation-notes.html?project=${deckProj.id}`, { width: 1280, height: 760 });
        await notes.waitForFunction(() => document.querySelector('#pn-slide-title')?.textContent === 'Opening');
        assert.equal(await notes.$eval('#pn-step-notes-body', node => node.textContent), '[PAUSE] Highlight key stat now.');
        assert.ok(await notes.$('#pn-step-notes-body .pn-cue-tag'), 'Teleprompter should highlight [PAUSE] cue tag');
        const beforePx = await notes.$eval('#pn-slide-notes-body .pn-script-line', el => parseFloat(getComputedStyle(el).fontSize));
        await notes.click('#pn-size-up');
        await notes.click('#pn-size-up');
        const afterPx = await notes.$eval('#pn-slide-notes-body .pn-script-line', el => parseFloat(getComputedStyle(el).fontSize));
        assert.equal(afterPx, beforePx + 8, 'Teleprompter A+ button must resize script text immediately');
        await notes.click('#pn-lh-up');
        assert.equal(await notes.$eval('#pn-lh-val', el => el.textContent), '1.50');
        await notes.click('#pn-width-up');
        assert.equal(await notes.$eval('#pn-width-val', el => el.textContent), '1000px');
        await notes.click('#pn-speed-up');
        assert.equal(await notes.$eval('#pn-speed-val', el => el.textContent), '45');
        await notes.click('#pn-flip-h');
        assert.equal(await notes.$eval('#pn-app', node => node.classList.contains('pn-mirror-h')), true);
        await notes.close();
        await request('cues/clear-all', { projectId: deckProj.id });
        await p.close();
        assert.deepEqual(errors, []);
    });
    it('excludes presentation mode from Credits Studio and redirects legacy presentation hashes to Presentation Studio', { timeout: 30000 }, async () => {
        service.upsertProject({ id: 'credits-only-qa', name: 'Fictional Credits Only', mode: 'credits' });
        const p = await page('/tools/credit-suite.html', { width: 1280, height: 800 });
        assert.equal(await p.$('[data-cs-project-mode="presentation"]'), null);
        assert.equal(await p.$('#cs-btn-presentation-copy'), null);
        assert.equal(await p.$('[data-cs-main-view="live"]'), null);
        const options = await p.$$eval('#cs-project-select option', nodes => nodes.map(n => n.value));
        assert.ok(options.includes('credits-only-qa'));
        assert.equal(options.includes(project.id), false, 'Credits Studio must not list presentation projects');
        // Verify Credit Design hides the multi-track timeline dock while Timing & Timeline shows it
        assert.equal(await p.$eval('.cs-timeline-dock', el => el.hidden), true, 'Credit Design must hide timeline dock');
        await p.click('[data-cs-main-view="timing"]');
        await p.waitForFunction(() => document.querySelector('.cs-timeline-dock')?.hidden === false);
        assert.equal(await p.$eval('.cs-timeline-dock', el => getComputedStyle(el).display !== 'none'), true, 'Timing & Timeline must show timeline dock');
        await p.click('[data-cs-main-view="studio"]');
        await p.waitForFunction(() => document.querySelector('.cs-timeline-dock')?.hidden === true);
        await p.goto(`${base}/tools/credit-suite.html#presentation`);
        await p.waitForFunction(() => window.location.pathname === '/tools/presentation-studio.html');
        assert.equal(new URL(p.url()).pathname, '/tools/presentation-studio.html');
        await p.close();
        assert.deepEqual(errors, []);
    });
    it('renders a short actual MP4 with a looped project music bed and decodable non-silent audio', { timeout: 45000 }, async context => {
        const caps = exporter.getCapabilities().ffmpeg;
        if (!caps.available || !caps.encoders.libx264) { context.skip('FFmpeg H.264 unavailable'); return; }
        const assetDir = path.join(dir, 'custom-overlay-assets');
        fs.mkdirSync(assetDir, { recursive: true });
        const samples = 24000, wave = Buffer.alloc(44 + samples * 2);
        wave.write('RIFF', 0); wave.writeUInt32LE(wave.length - 8, 4); wave.write('WAVEfmt ', 8);
        wave.writeUInt32LE(16, 16); wave.writeUInt16LE(1, 20); wave.writeUInt16LE(1, 22);
        wave.writeUInt32LE(24000, 24); wave.writeUInt32LE(48000, 28); wave.writeUInt16LE(2, 32); wave.writeUInt16LE(16, 34);
        wave.write('data', 36); wave.writeUInt32LE(samples * 2, 40);
        for (let i = 0; i < samples; i++) wave.writeInt16LE(Math.round(Math.sin(i / 24000 * Math.PI * 880) * 4000), 44 + i * 2);
        fs.writeFileSync(path.join(assetDir, 'fictional-tone.wav'), wave);
        const source = engine.normalizeProject({
            id: 'presentation-export-smoke', mode: 'presentation', name: 'Fictional Export',
            canvas: { width: 320, height: 240, fps: 24 }, theme: { headingFont: 'Arial', contentFont: 'Arial' },
            presentation: { transition: { type: 'fade', durationSec: .1 } },
            blocks: ['One', 'Two'].map((title, index) => ({ id: `slide-${index}`, type: 'featured', title, cue: { advance: 'auto', dwellSec: .4 } })),
            tracks: [{ id: 'bed', layer: 'audio', clips: [{ id: 'tone', elementType: 'audio', mediaUrl: '/custom-overlay-assets/fictional-tone.wav',
                durationSec: .25, audioLoop: true, audioFadeInSec: .02, audioFadeOutSec: .02, cueMedia: { scope: 'bed', continueOnHold: true } }] }]
        });
        service.upsertProject(source);
        const job = exporter.startExport(source, { format: 'mp4', includeAudio: true, width: 320, height: 240, fps: 24 });
        try {
            const deadline = Date.now() + 35000;
            while (['queued', 'running'].includes(exporter.getJob(job.id).status) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 100));
            const finished = exporter.getJob(job.id);
            assert.equal(finished.status, 'done', finished.error || finished.phase);
            const file = exporter.getJobFile(job.id);
            assert.ok(fs.statSync(file.filePath).size > 1000);
            const pcm = execFileSync(caps.path, ['-v', 'error', '-i', file.filePath, '-map', '0:a:0', '-f', 's16le', '-'], { timeout: 5000 });
            assert.ok(pcm.length > 1000 && pcm.some(value => value !== 0), 'export must contain audible decoded PCM');
        } finally { exporter.cancelJob(job.id); }
        assert.deepEqual(errors, []);
    });
    it('matches Edit Canvas, Timing & Motion playback, and Live Output for textFit, placeholders, and Step 1 playback', { timeout: 30000 }, async () => {
        const parityDeck = service.upsertProject({
            id: 'parity-qa', mode: 'presentation', name: 'Fictional Parity',
            canvas: { width: 1280, height: 720 },
            background: { type: 'solid', color1: '#0b0e18FF' },
            presentation: { transition: { type: 'none', durationSec: 0 } },
            blocks: [{
                id: 'slide-parity', type: 'composite', title: 'Parity Slide',
                cue: { advance: 'hold', dwellSec: 8, exportDurationSec: 8, steps: [{ index: 1, name: 'Step 1', transitionMs: 120 }] },
                nativeCanvas: {
                    version: 1, replacesLegacy: true,
                    elements: [
                        { id: 'fit-fill', type: 'text', name: 'Fill', x: 80, y: 60, width: 520, height: 90, content: 'FILL BOX', textFit: 'fit',
                            style: { fontFamily: 'sans-serif', fontSize: 32, fontWeight: '700', color: '#38bdf8', textAlign: 'center', verticalAlign: 'middle', lineHeight: 1.2, padding: 8 } },
                        { id: 'fit-shrink', type: 'text', name: 'Shrink', x: 640, y: 60, width: 560, height: 90,
                            content: 'Long headline text that must shrink to fit inside the bounding box cleanly without clipping', textFit: 'shrink',
                            style: { fontFamily: 'sans-serif', fontSize: 56, fontWeight: '600', color: '#ffffff', textAlign: 'left', verticalAlign: 'middle', lineHeight: 1.2, padding: 8 } },
                        { id: 'var-text', type: 'text', name: 'Var', x: 80, y: 200, width: 600, height: 80, content: 'Host: {{var.hostName}}',
                            style: { fontFamily: 'sans-serif', fontSize: 36, fontWeight: '600', color: '#4ade80', textAlign: 'left', verticalAlign: 'middle', lineHeight: 1.2, padding: 8 } },
                        { id: 'morph-text', type: 'text', name: 'Morph', x: 80, y: 340, width: 800, height: 90, content: 'Morph Target',
                            style: { fontFamily: 'sans-serif', fontSize: 40, fontWeight: '700', color: '#e879f9', textAlign: 'left', verticalAlign: 'middle', lineHeight: 1.2, padding: 8 },
                            stepStates: { '1': { x: 320, y: 420, width: 600, height: 110, style: { fontSize: 54 } } } }
                    ]
                }
            }]
        });
        const p = await browser.newPage();
        await p.setViewport({ width: 1440, height: 960 });
        await p.evaluateOnNewDocument(() => {
            window.localStorage.setItem('streampulse.presentation-studio.timeline-open', 'true');
            window.localStorage.setItem('streampulse.presentation-studio.mode', 'edit');
        });
        p.on('pageerror', err => errors.push(err.message));
        await p.goto(`${base}/tools/presentation-studio.html?project=${parityDeck.id}&slide=slide-parity`, { waitUntil: 'networkidle0' });
        await p.waitForFunction(() => document.querySelector('#canvas [data-id="var-text"]')?.textContent.includes('Alex Rivera'));

        const readMetrics = (targetPage, rootSel, itemSel, idAttr) => targetPage.evaluate((rSel, iSel, attr) => {
            const root = document.querySelector(rSel);
            const rRect = root.getBoundingClientRect();
            const sx = rRect.width / 1280, sy = rRect.height / 720;
            const out = {};
            root.querySelectorAll(iSel).forEach(node => {
                const cs = getComputedStyle(node);
                const rect = node.getBoundingClientRect();
                out[node.getAttribute(attr)] = {
                    text: node.textContent.trim(),
                    fontSize: parseFloat(cs.fontSize),
                    x: Math.round((rect.left - rRect.left) / sx),
                    y: Math.round((rect.top - rRect.top) / sy),
                    w: Math.round(rect.width / sx),
                    h: Math.round(rect.height / sy)
                };
            });
            return out;
        }, rootSel, itemSel, idAttr);

        const editM = await readMetrics(p, '#canvas', '.canvas-element[data-id]', 'data-id');
        assert.ok(editM['fit-fill'].fontSize > 32 && editM['fit-fill'].fontSize < 120, `expected fitted fill font size, got ${editM['fit-fill'].fontSize}`);
        assert.ok(editM['fit-shrink'].fontSize < 56, `expected shrunk font size, got ${editM['fit-shrink'].fontSize}`);

        // Play cues from Base in Timing & Motion
        await p.click('[data-tl-play]');
        await p.waitForFunction(() => !document.querySelector('#timeline-preview')?.hidden && document.querySelector('#timeline-preview [data-element-id="fit-fill"]'));
        const playM = await readMetrics(p, '#timeline-preview .cs-presentation-viewport', '.overlay-element[data-element-id]', 'data-element-id');
        for (const id of ['fit-fill', 'fit-shrink', 'var-text', 'morph-text']) {
            assert.equal(playM[id].text, editM[id].text, `Play text mismatch for ${id}`);
            assert.equal(playM[id].fontSize, editM[id].fontSize, `Play fontSize mismatch for ${id}`);
            assert.ok(Math.abs(playM[id].x - editM[id].x) <= 1 && Math.abs(playM[id].y - editM[id].y) <= 1, `Play position mismatch for ${id}`);
        }

        // Switch to Step 1 in Edit Mode, then click Play: Base playback must still start from canonical Base geometry
        await p.click('[data-tl-edit]');
        await p.evaluate(() => {
            const btn = [...document.querySelectorAll('.ps-step-pill')].find(b => /Step 1/i.test(b.textContent || ''));
            btn?.click();
        });
        await p.waitForFunction(() => document.querySelector('#canvas [data-id="morph-text"]')?.style.left === '320px');
        await p.click('[data-tl-play]');
        await p.waitForFunction(() => !document.querySelector('#timeline-preview')?.hidden);
        const playFromStep1 = await readMetrics(p, '#timeline-preview .cs-presentation-viewport', '.overlay-element[data-element-id]', 'data-element-id');
        assert.equal(playFromStep1['morph-text'].x, 80, 'Timeline Play from Step 1 must start from canonical Base x=80');
        assert.equal(playFromStep1['morph-text'].fontSize, 40, 'Timeline Play from Step 1 must start from canonical Base fontSize=40');

        // Verify Live Output parity as well
        const live = await page(`/overlays/credit-suite.html?project=${parityDeck.id}`, { width: 1280, height: 720 });
        await request('cues/take', { projectId: parityDeck.id, cueId: 'slide-parity' });
        await live.waitForFunction(() => document.querySelector('.overlay-element[data-element-id="var-text"]')?.textContent.includes('Alex Rivera'));
        const liveM = await readMetrics(live, '.cs-presentation-viewport', '.overlay-element[data-element-id]', 'data-element-id');
        for (const id of ['fit-fill', 'fit-shrink', 'var-text', 'morph-text']) {
            assert.equal(liveM[id].text, editM[id].text, `Live text mismatch for ${id}`);
            assert.equal(liveM[id].fontSize, editM[id].fontSize, `Live fontSize mismatch for ${id}`);
            assert.ok(Math.abs(liveM[id].x - editM[id].x) <= 1 && Math.abs(liveM[id].y - editM[id].y) <= 1, `Live position mismatch for ${id}`);
        }

        await request('cues/clear-all', { projectId: parityDeck.id });
        await live.close();
        await p.close();
        assert.deepEqual(errors, []);
    });
    it('browses all slides, edits titles and base/step notes in Teleprompter Browse & Edit mode, and live-syncs without disrupting OBS', { timeout: 30000 }, async () => {
        const scriptDeck = service.upsertProject({
            id: 'teleprompter-browse-qa', mode: 'presentation', name: 'Fictional Script Deck',
            canvas: { width: 1280, height: 720 },
            presentation: { transition: { type: 'none', durationSec: 0 } },
            blocks: [
                {
                    id: 'tp-s1', type: 'composite', title: 'Intro Segment',
                    cue: {
                        advance: 'hold', dwellSec: 8, exportDurationSec: 8,
                        notes: '## Opening\nWelcome {{var.hostName}}!',
                        steps: [{ index: 1, name: 'Big Reveal', notes: 'Step 1 initial note.' }]
                    },
                    nativeCanvas: { version: 1, replacesLegacy: true, elements: [
                        { id: 'tp-txt1', type: 'text', name: 'Headline', x: 80, y: 100, width: 800, height: 100, content: 'Intro Slide',
                            motion: { startMode: 'at', atSec: 0, enter: { type: 'none' } },
                            stepStates: { '1': { y: 160 } } }
                    ] }
                },
                {
                    id: 'tp-s2', type: 'composite', title: 'Closing Q&A',
                    cue: { advance: 'hold', dwellSec: 8, exportDurationSec: 8, notes: 'Wrap up and thank chat.' },
                    nativeCanvas: { version: 1, replacesLegacy: true, elements: [
                        { id: 'tp-txt2', type: 'text', name: 'Outro', x: 80, y: 100, width: 800, height: 100, content: 'Thanks!' }
                    ] }
                }
            ]
        });

        await request('cues/take', { projectId: scriptDeck.id, cueId: 'tp-s1' });
        await request('cues/builds/next', { projectId: scriptDeck.id });
        const beforeProgram = service.getCueProgram();

        // Live Sync teleprompter tab watching on-air slide 1 / Step 1
        const liveTp = await page(`/overlays/presentation-notes.html?project=${scriptDeck.id}&mode=live`, { width: 1280, height: 760 });
        await liveTp.waitForFunction(() => document.querySelector('#pn-slide-title')?.textContent === 'Intro Segment');
        assert.equal(await liveTp.$eval('#pn-step-notes-body', el => el.textContent.trim()), 'Step 1 initial note.');

        // Second Teleprompter tab in Browse & Edit mode
        const browseTp = await page(`/overlays/presentation-notes.html?project=${scriptDeck.id}&mode=browse`, { width: 1400, height: 860 });
        await browseTp.waitForFunction(() => document.querySelectorAll('#pn-slide-list .pn-slide-card').length === 2);
        assert.equal(await browseTp.$eval('#pn-sidebar', el => el.hidden), false, 'Browse mode must show slide sidebar');
        assert.ok((await browseTp.$eval('#pn-open-studio', el => el.getAttribute('href'))).includes('project=teleprompter-browse-qa&slide=tp-s1'));

        // Navigate privately to Slide 2 without changing live output
        await browseTp.click('#pn-slide-list .pn-slide-card[data-slide-id="tp-s2"]');
        await browseTp.waitForFunction(() => document.querySelector('#pn-slide-title')?.textContent === 'Closing Q&A');
        assert.equal(await liveTp.$eval('#pn-slide-title', el => el.textContent), 'Intro Segment', 'Browsing Slide 2 must stay private off-air');

        // Navigate back to Slide 1, edit title + base script + Step 1 script, and save
        await browseTp.click('#pn-browse-prev');
        await browseTp.waitForFunction(() => document.querySelector('#pn-slide-title')?.textContent === 'Intro Segment');
        await browseTp.click('#pn-edit-toggle');
        await browseTp.waitForFunction(() => document.querySelector('#pn-editor-panel')?.hidden === false);
        await browseTp.evaluate(() => {
            const title = document.querySelector('#pn-edit-title');
            title.value = 'Intro Segment Revised';
            title.dispatchEvent(new Event('input', { bubbles: true }));
            const ta = document.querySelector('#pn-edit-textarea');
            ta.value = '## Opening\nLive edited for {{var.hostName}} [PAUSE]';
            ta.dispatchEvent(new Event('input', { bubbles: true }));
        });
        assert.ok(await browseTp.$eval('#pn-edit-preview', el => el.textContent.includes('Alex Rivera')), 'Editor preview must resolve live placeholders');

        // Switch scope tab to Step 1 and edit step notes
        await browseTp.evaluate(() => {
            const btn = [...document.querySelectorAll('#pn-edit-scope-tabs button')].find(b => /Big Reveal/i.test(b.textContent || ''));
            btn?.click();
        });
        await browseTp.evaluate(() => {
            const ta = document.querySelector('#pn-edit-textarea');
            ta.value = '[LOOK AT CAM] Step 1 edited live from Teleprompter!';
            ta.dispatchEvent(new Event('input', { bubbles: true }));
        });

        await browseTp.click('#pn-edit-save');
        await browseTp.waitForFunction(() => document.querySelector('#pn-browse-banner')?.textContent.includes('synced'));

        // Live Sync teleprompter tab receives the updated title, base notes, and Step 1 notes immediately without bumping programRevision
        await liveTp.waitForFunction(() => document.querySelector('#pn-slide-title')?.textContent === 'Intro Segment Revised');
        assert.ok(await liveTp.$eval('#pn-slide-notes-body', el => el.textContent.includes('Live edited for Alex Rivera')));
        assert.ok(await liveTp.$eval('#pn-step-notes-body', el => el.textContent.includes('Step 1 edited live from Teleprompter!')));
        assert.equal(service.getCueProgram().programRevision, beforeProgram.programRevision, 'Live programRevision must remain unchanged after note save');

        // Verify unsaved-changes guard banner when switching slides while dirty
        await browseTp.evaluate(() => {
            const ta = document.querySelector('#pn-edit-textarea');
            ta.value = 'Unsaved temp edit';
            ta.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await browseTp.click('#pn-slide-list .pn-slide-card[data-slide-id="tp-s2"]');
        await browseTp.waitForFunction(() => document.querySelector('#pn-browse-banner')?.textContent.includes('unsaved script changes'));
        await browseTp.evaluate(() => {
            const discard = [...document.querySelectorAll('#pn-browse-banner button')].find(b => b.textContent === 'Discard');
            discard?.click();
        });
        await browseTp.waitForFunction(() => document.querySelector('#pn-slide-title')?.textContent === 'Closing Q&A' || document.querySelector('#pn-edit-title')?.value === 'Closing Q&A');

        // Close editor and verify Slide 2 shows cleanly
        await browseTp.click('#pn-edit-done');
        await browseTp.waitForFunction(() => document.querySelector('#pn-editor-panel')?.hidden === true);
        assert.equal(await browseTp.$eval('#pn-slide-title', el => el.textContent), 'Closing Q&A');

        await request('cues/clear-all', { projectId: scriptDeck.id });
        await browseTp.close();
        await liveTp.close();
        assert.deepEqual(errors, []);
    });

    it('renders compact upper-left Dashboard + Pages quick switcher nav in both Credits Studio and Presentation Studio', { timeout: 30000 }, async () => {
        for (const pathUrl of ['/tools/credit-suite.html', '/tools/presentation-studio.html']) {
            const p = await page(pathUrl, { width: 1440, height: 900 });
            const info = await p.evaluate(() => {
                const back = document.querySelector('a.back[href="/dashboard.html"]');
                const trigger = document.getElementById('nav-palette-trigger');
                const mainNav = document.getElementById('main-nav');
                return {
                    hasBack: !!back && !!back.querySelector('svg'),
                    backText: back ? back.textContent.trim() : '',
                    hasTrigger: !!trigger && !!trigger.querySelector('svg'),
                    triggerText: trigger ? trigger.textContent.trim() : '',
                    hasLegacyMainNav: !!mainNav
                };
            });
            assert.equal(info.hasBack, true, `${pathUrl} must render a Dashboard back link with arrow SVG`);
            assert.equal(info.backText, 'Dashboard');
            assert.equal(info.hasTrigger, true, `${pathUrl} must render #nav-palette-trigger with search SVG`);
            assert.equal(info.triggerText, 'Pages');
            assert.equal(info.hasLegacyMainNav, false, `${pathUrl} must use compact topbar nav instead of legacy #main-nav`);

            await p.click('#nav-palette-trigger');
            await p.waitForFunction(() => document.getElementById('nav-palette-backdrop')?.classList.contains('open'));
            await p.keyboard.press('Escape');
            await p.waitForFunction(() => !document.getElementById('nav-palette-backdrop')?.classList.contains('open'));
            await p.close();
        }
        assert.deepEqual(errors, []);
    });
});
