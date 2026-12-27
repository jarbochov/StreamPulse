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
                res.end(JSON.stringify(url.pathname.endsWith('assets') ? { assets: [] } : { variables: [], sets: [] })); return;
            }
            if (url.pathname === '/api/status' || url.pathname === '/api/variable-displays') {
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify(url.pathname === '/api/status'
                    ? { modules: { variableSets: false }, variableDisplaysRevision: 1 }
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
        const p = await page(`/tools/presentation-studio.html?project=${demo.id}&slide=opening`);
        await p.waitForFunction(() => document.querySelector('#presentation-slides .ps-slide-item.selected')?.dataset.slideId === 'opening');
        await p.waitForFunction(() => document.querySelector('#presentation-on-air')?.textContent.includes('Other presentation on air'));
        await p.click('[data-command="next"]');
        await p.waitForFunction(() => document.querySelector('#presentation-error')?.textContent.includes('not on air'));
        assert.equal(service.getTransportSnapshot().projectId, project.id);
        await request('cues/take', { projectId: demo.id, cueId: 'opening' });
        await p.waitForFunction(() => document.querySelector('#presentation-on-air')?.textContent.startsWith('On air:'));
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
    it('edits linked layer defaults and per-layer overrides without taking a slide live', { timeout: 30000 }, async () => {
        const demo = service.upsertProject({
            ...project, id: 'layer-defaults-qa', name: 'Fictional Defaults',
            blocks: [{ ...project.blocks[0], composite: { ...project.blocks[0].composite,
                elements: [{ id: 'inherited', type: 'text', text: 'Example' }] } }, project.blocks[1]]
        });
        await request('cues/clear-all', { projectId: demo.id });
        const p = await page('/tools/credit-suite.html', { width: 1440, height: 900 }, false);
        await p.select('#cs-project-select', demo.id);
        await p.click('[data-block-id="opening"].cs-block-row');
        await p.click('[data-cs-main-view="timing"]');
        await p.select('[data-layer-default="enter"] [data-motion="type"]', 'fade');
        assert.equal(await p.$eval('[data-layer-default="enter"] [data-motion="durationSec"]', node => Number(node.value)), 0.6);
        await p.select('[data-layer-default="exit"] [data-motion="type"]', 'fade');
        await p.select('[data-simple-build="inherited"]', 'step:1');
        await p.click('#cs-outliner-tab-layers');
        await p.click('[data-composite-select="inherited"]');
        assert.equal(await p.$eval('[data-item-pose] [data-motion="enter.type"]', node => node.value), 'inherit');
        await p.select('[data-item-pose] [data-motion="enter.type"]', 'none');
        await p.select('[data-item-pose] [data-motion="enter.type"]', 'fade');
        assert.equal(await p.$eval('[data-item-pose] [data-motion="enter.durationSec"]', node => Number(node.value)), 0.6);
        await p.select('[data-item-pose] [data-motion="enter.type"]', 'inherit');
        await p.click('#cs-btn-save');
        await p.waitForFunction(() => document.querySelector('#cs-dirty-pill').textContent === 'Saved');
        const saved = service.getProject(demo.id);
        assert.equal(saved.presentation.layerDefaults.enter.type, 'fade');
        assert.equal(saved.presentation.layerDefaults.exit.type, 'fade');
        assert.equal(saved.blocks[0].composite.elements[0].motion.enter.type, 'inherit');
        assert.equal(engine.cueInfo(saved, saved.blocks[0]).tracks[0].motion.enter.type, 'fade');
        assert.equal(service.getTransportSnapshot().cueId, '');
        const overlay = await page(`/overlays/credit-suite.html?project=${demo.id}`);
        await overlay.waitForFunction(() => window.__creditSuiteReady);
        await request('cues/take', { projectId: demo.id, cueId: 'opening' });
        await overlay.waitForFunction(() => document.querySelector('[data-composite-id="inherited"]'));
        await request('cues/builds/next', { projectId: demo.id });
        await overlay.waitForFunction(() => {
            const opacity = Number(document.querySelector('[data-composite-id="inherited"]')?.style.opacity);
            return opacity > 0 && opacity < 0.99;
        });
        await overlay.waitForFunction(() => Number(document.querySelector('[data-composite-id="inherited"]')?.style.opacity) > 0.99);
        await request('cues/next', { projectId: demo.id });
        await overlay.waitForFunction(() => {
            const opacity = Number(document.querySelector('[data-composite-id="inherited"]')?.style.opacity);
            return opacity > 0 && opacity < 0.99;
        });
        await request('cues/clear-all', { projectId: demo.id });
        await overlay.close(); await p.close(); assert.deepEqual(errors, []);
    });
    it('removes selected slide layers by keyboard or icon without deleting the slide', { timeout: 30000 }, async () => {
        const demo = service.upsertProject({
            ...project, id: 'delete-layers-qa', name: 'Fictional Layers',
            blocks: [{ ...project.blocks[0], composite: { ...project.blocks[0].composite, elements: [
                { id: 'first', type: 'text', name: 'First', text: 'First' },
                { id: 'second', type: 'text', name: 'Second', text: 'Second' },
                { id: 'third', type: 'text', name: 'Third', text: 'Third' }
            ] } }, project.blocks[1]]
        });
        const p = await page('/tools/credit-suite.html');
        await p.select('#cs-project-select', demo.id);
        await p.click('[data-block-id="opening"].cs-block-row');
        await p.click('#cs-outliner-tab-layers');
        await p.click('[data-composite-select="first"]');
        await p.focus('[data-ce="name"]');
        await p.keyboard.press('Backspace');
        assert.ok(await p.$('[data-element-row="first"]'), 'typing must not remove a layer');
        await p.click('[data-composite-select="first"]');
        await p.keyboard.press('Backspace');
        assert.equal(await p.$('[data-element-row="first"]'), null);
        assert.ok(await p.$('[data-element-row="second"]'), 'other layers remain');
        await p.keyboard.down('Control'); await p.keyboard.press('z'); await p.keyboard.up('Control');
        assert.ok(await p.$('[data-element-row="first"]'), 'layer removal is undoable');
        await p.click('[data-cs-main-view="timing"]');
        await p.click('[data-track-select="first"]');
        await p.keyboard.press('Backspace');
        assert.equal(await p.$('[data-track-select="first"]'), null, 'timing selection removes the layer');
        await p.keyboard.down('Control'); await p.keyboard.press('z'); await p.keyboard.up('Control');
        await p.click('[data-cs-main-view="studio"]');
        await p.click('[data-composite-remove="second"]');
        assert.equal(await p.$('[data-element-row="second"]'), null);
        await p.click('[data-composite-select="first"]');
        await p.keyboard.down('Shift'); await p.click('[data-composite-select="third"]'); await p.keyboard.up('Shift');
        await p.keyboard.press('Delete');
        assert.equal(await p.$('[data-element-row="first"]'), null);
        assert.equal(await p.$('[data-element-row="third"]'), null);
        await p.click('#cs-outliner-tab-blocks');
        assert.ok(await p.$('[data-block-id="opening"].cs-block-row'), 'deleting layers must not remove their slide');
        await p.click('[data-block-id="opening"].cs-block-row');
        await p.keyboard.press('Backspace');
        assert.equal(await p.$('[data-block-id="opening"].cs-block-row'), null, 'explicit slide selection keeps slide deletion');
        await p.close(); assert.deepEqual(errors, []);
    });
    it('edits individual grouped layers and synchronizes the preset library', { timeout: 30000 }, async () => {
        const demo = service.upsertProject({
            ...project, id: 'grouped-layers-qa', name: 'Fictional Groups',
            blocks: [{ ...project.blocks[0], composite: { ...project.blocks[0].composite,
                elements: project.blocks[0].composite.elements.map(item => ({ ...item, groupId: 'group-qa', groupName: 'Fictional Group' })) } }]
        });
        const p = await page('/tools/credit-suite.html');
        await p.select('#cs-project-select', demo.id);
        await p.click('[data-block-id="opening"].cs-block-row');
        await p.click('#cs-outliner-tab-layers');
        await p.click('[data-composite-select="amount"]');
        assert.equal(await p.$eval('[data-ce="name"]', node => node.value), 'number');
        assert.equal(await p.$eval('[data-composite-select="title"]', node => node.getAttribute('aria-pressed')), 'false');
        await p.click('[data-composite-select-group="group-qa"]');
        assert.deepEqual(await p.$$eval('[data-composite-select]', nodes => nodes.map(node => node.getAttribute('aria-pressed'))), ['true', 'true']);
        await p.click('[data-composite-select="title"]');
        await p.click('#cs-stage-scaler [data-composite-id="amount"]');
        assert.deepEqual(await p.$$eval('[data-composite-select]', nodes => nodes.map(node => node.getAttribute('aria-pressed'))), ['true', 'true']);
        await p.click('[data-preset-details] summary');
        const preset = service.createCompositePreset({ name: 'Shared QA', composite: demo.blocks[0].composite });
        await p.waitForFunction(id => [...document.querySelector('[data-preset-select]').options].some(option => option.value === id), {}, preset.id);
        assert.equal(await p.$eval('[data-preset-details]', node => node.open), true);
        service.deleteCompositePreset(preset.id);
        await p.waitForFunction(id => ![...document.querySelector('[data-preset-select]').options].some(option => option.value === id), {}, preset.id);
        await p.close(); assert.deepEqual(errors, []);
    });
    it('exposes delayed reveal timing and rewinds local reveals without taking anything live', { timeout: 30000 }, async () => {
        const demo = service.upsertProject({
            ...project, id: 'delayed-reveals-qa', name: 'Fictional Delays',
            blocks: [{ ...project.blocks[0], composite: { ...project.blocks[0].composite, elements: [
                { id: 'first', type: 'text', text: 'First', motion: { startMode: 'build', buildIndex: 1, enter: { type: 'none' } } },
                { id: 'second', type: 'text', text: 'Second', motion: { startMode: 'build', buildIndex: 2, delaySec: 1, enter: { type: 'none' } } },
                { id: 'third', type: 'text', text: 'Third', motion: { startMode: 'build', buildIndex: 3, delaySec: 1.75, enter: { type: 'none' } } }
            ] } }]
        });
        await request('cues/clear-all', { projectId: demo.id });
        const p = await page('/tools/credit-suite.html', { width: 1440, height: 900 }, false);
        await p.select('#cs-project-select', demo.id);
        await p.click('[data-block-id="opening"].cs-block-row');
        await p.click('[data-cs-main-view="timing"]');
        assert.match(await p.$eval('[data-simple-build="second"] option:checked', node => node.textContent), /step 2, \+1s/);
        assert.match(await p.$eval('[data-simple-build="third"] option:checked', node => node.textContent), /step 3, \+1.75s/);
        await p.click('[data-reveals-immediate]');
        assert.equal(await p.$eval('[data-simple-build="second"]', node => node.value), 'step:2');
        await p.click('#cs-btn-save');
        await p.waitForFunction(() => document.querySelector('#cs-dirty-pill').textContent === 'Saved');
        const saved = (await request(`projects/${demo.id}`)).project;
        assert.deepEqual(saved.blocks[0].composite.elements.map(item => item.motion.delaySec), [0, 0, 0]);
        await p.click('[data-preview-run]');
        const visible = id => p.$eval(`#cs-stage-scaler [data-composite-id="${id}"]`, node => getComputedStyle(node).visibility !== 'hidden');
        await p.click('[data-preview-build]');
        await p.waitForFunction(() => getComputedStyle(document.querySelector('#cs-stage-scaler [data-composite-id="first"]')).visibility !== 'hidden');
        assert.equal(await visible('second'), false);
        await p.click('[data-preview-build]');
        await p.waitForFunction(() => getComputedStyle(document.querySelector('#cs-stage-scaler [data-composite-id="second"]')).visibility !== 'hidden');
        assert.equal(await visible('third'), false);
        await p.click('[data-preview-build-back]');
        assert.equal(await visible('second'), false);
        await p.click('[data-preview-build]');
        await p.waitForFunction(() => getComputedStyle(document.querySelector('#cs-stage-scaler [data-composite-id="second"]')).visibility !== 'hidden');
        assert.equal(service.getTransportSnapshot().cueId, '');
        await p.close(); assert.deepEqual(errors, []);
    });
    it('sets reveal steps simply and separates selected slide from combined on-air output', { timeout: 30000 }, async () => {
        const demo = service.upsertProject({ ...project, id: 'simple-reveals-qa', name: 'Fictional Reveals' });
        await request('cues/clear-all', { projectId: demo.id });
        const p = await page('/tools/credit-suite.html', { width: 1440, height: 900 }, false);
        await p.bringToFront();
        await p.select('#cs-project-select', demo.id);
        await p.click('[data-block-id="opening"].cs-block-row');
        await p.click('[data-cs-main-view="timing"]');
        assert.equal(await p.$eval('.cs-presentation-timeline', node => node.classList.contains('cs-simple-builds')), true);
        await p.select('[data-simple-build="title"]', 'step:1');
        await p.select('[data-simple-build="amount"]', 'step:2');
        assert.equal(service.getTransportSnapshot().cueId, '', 'editing reveals must not take a slide live');
        await p.click('#cs-btn-save');
        await p.waitForFunction(() => document.querySelector('#cs-dirty-pill').textContent === 'Saved');
        const saved = (await request(`projects/${demo.id}`)).project;
        assert.deepEqual(saved.blocks[0].composite.elements.map(item => item.motion.buildIndex), [1, 2]);
        assert.ok(saved.blocks[0].composite.elements.every(item => item.motion.startMode === 'build'));
        await p.click('[data-cs-main-view="live"]');
        await p.waitForFunction(() => document.querySelector('.cs-program-monitor iframe').contentWindow.location.pathname === '/overlays/credit-suite.html');
        assert.equal(await p.$eval('.cs-program-monitor iframe', node => node.contentWindow.location.search), '?mute=1&follow=1&presentation=1&monitorAuthority=1&preload=0');
        await p.click('[data-cue-action="take"]');
        await p.waitForFunction(() => document.querySelector('.cs-program-monitor iframe').contentDocument?.querySelector('.cs-card-layer.active[data-block-id="opening"]'));
        await p.waitForFunction(() => document.querySelector('[data-cue-clock]')?.textContent.includes('Use Next Reveal for the first step'));
        assert.equal(await p.$eval('.cs-program-monitor iframe', frame => frame.contentDocument.querySelector('[data-composite-id="title"]').style.visibility), 'hidden');
        await p.click('[data-cue-action="builds/next"]');
        await p.waitForFunction(() => document.querySelector('.cs-program-monitor iframe').contentDocument?.querySelector('[data-composite-id="title"]')?.style.visibility !== 'hidden');
        await p.click('[data-block-id="closing"].cs-block-row');
        assert.equal(service.getTransportSnapshot().cueId, 'opening', 'selecting another slide must not change the on-air cue');
        await p.click('.cs-graphics-controls summary');
        await p.type('[data-layer-name]', 'Fictional lower third');
        await p.click('[data-layer-take]');
        await p.waitForFunction(() => document.querySelector('.cs-program-monitor iframe').contentDocument?.querySelector('.cs-output-layer .cs-card-layer.active[data-block-id="closing"]'));
        assert.equal(service.getTransportSnapshot().cueId, 'opening');
        await p.click('[data-cs-main-view="studio"]');
        await p.waitForFunction(() => document.querySelector('.cs-program-monitor iframe').contentWindow.location.href === 'about:blank');
        await request('cues/clear-all', { projectId: demo.id });
        await p.select('#cs-project-select', project.id);
        await p.close(); assert.deepEqual(errors, []);
    });
    it('separates design, timing, content and live views and remembers the chosen view', { timeout: 30000 }, async () => {
        const p = await page('/tools/credit-suite.html', { width: 1280, height: 720 });
        await p.bringToFront();
        assert.equal(await p.$eval('.cs-presentation-timeline', node => node.hidden), true);
        assert.equal(await p.$eval('.cs-live-bar', node => node.hidden), true);
        await p.click('.cs-preview-options summary');
        for (const backdrop of ['dark', 'light', 'checker']) {
            await p.click(`[data-cs-backdrop="${backdrop}"]`);
            assert.equal(await p.$eval('#cs-stage-frame', (node, value) => node.classList.contains(`backdrop-${value}`), backdrop), true);
            assert.equal(await p.$eval(`[data-cs-backdrop="${backdrop}"]`, node => node.getAttribute('aria-pressed')), 'true');
        }
        await p.click('.cs-preview-options summary');
        const expandedPreview = await p.$eval('.cs-stage-canvas-area', node => node.clientHeight);
        await p.click('[data-cs-main-view="timing"]');
        assert.equal(await p.$eval('.cs-presentation-timeline', node => node.hidden), false);
        assert.equal(await p.$eval('.cs-live-bar', node => node.hidden), true);
        assert.ok(expandedPreview > await p.$eval('.cs-stage-canvas-area', node => node.clientHeight) + 150);
        await p.reload({ waitUntil: 'networkidle0' });
        assert.equal(await p.$eval('.cs-presentation-timeline', node => node.hidden), false);
        assert.equal(await p.$eval('[data-cs-main-view="timing"]', node => node.getAttribute('aria-selected')), 'true');
        await p.click('[data-cs-main-view="live"]');
        assert.equal(await p.$eval('.cs-presentation-timeline', node => node.hidden), true);
        assert.equal(await p.$eval('.cs-live-bar', node => node.hidden), false);
        assert.equal(await p.$eval('#cs-outliner-tab-layers', node => node.hidden), true);
        assert.equal(await p.$eval('#cs-outliner-tab-tracks', node => node.hidden), true);
        assert.equal(await p.$eval('#cs-outliner-add-bar', node => node.hidden), true);
        await p.click('[data-cs-main-view="studio"]');
        assert.equal(await p.$eval('#cs-outliner-tab-layers', node => node.hidden), false);
        await p.click('[data-cs-main-view="content"]');
        assert.equal(await p.$eval('#cs-content-view', node => getComputedStyle(node).display !== 'none'), true);
        await p.close(); assert.deepEqual(errors, []);
    });
    it('opens and navigates linkable workspace tabs without changing the live transport', { timeout: 30000 }, async () => {
        const credits = service.upsertProject({ id: 'linked-credits-qa', name: 'Fictional Linked Credits' }, { setActive: true });
        service.setActiveProject(credits.id);
        const before = service.getTransportSnapshot();
        const p = await browser.newPage();
        p.setDefaultTimeout(5000);
        p.on('pageerror', error => errors.push(error.message));
        await p.goto(`${base}/tools/credit-suite.html#live-operation`, { waitUntil: 'networkidle0' });
        await p.waitForFunction(() => document.querySelector('[data-cs-main-view="live"]').getAttribute('aria-selected') === 'true');
        assert.equal(await p.$eval('[data-cs-project-mode="presentation"]', node => node.getAttribute('aria-selected')), 'true');
        assert.equal(await p.$eval('[data-cs-main-view="timing"]', node => node.getAttribute('href')), '#timing-builds');
        await p.click('[data-cs-main-view="timing"]');
        assert.equal(new URL(p.url()).hash, '#timing-builds');
        await p.click('[data-cs-project-mode="presentation"]');
        assert.equal(new URL(p.url()).hash, '#timing-builds');
        await p.evaluate(() => window.history.back());
        await p.waitForFunction(() => document.querySelector('[data-cs-main-view="live"]').getAttribute('aria-selected') === 'true');
        await p.click('[data-cs-project-mode="credits"]');
        assert.equal(new URL(p.url()).hash, '#credit-design');
        await p.click('[data-cs-main-view="content"]');
        assert.equal(new URL(p.url()).hash, '#credits-content');
        const after = service.getTransportSnapshot();
        assert.equal(after.projectId, before.projectId);
        assert.equal(after.seq, before.seq, 'opening studio links must not activate another live project');
        await p.click('[data-cs-project-mode="presentation"]');
        await p.select('#cs-project-select', project.id);
        service.setActiveProject(project.id);
        await p.close(); assert.deepEqual(errors, []);
    });
    it('edits slide layers in the left rail without moving element properties out of the inspector', { timeout: 30000 }, async () => {
        const p = await page('/tools/credit-suite.html');
        await p.click('[data-block-id="opening"].cs-block-row');
        await p.click('#cs-outliner-tab-layers');
        assert.equal(await p.$eval('#cs-outliner-tab-layers', node => node.getAttribute('aria-selected')), 'true');
        assert.equal(await p.$eval('[data-composite-select="title"]', node => node.closest('#cs-slide-deck-panel') !== null), true);
        assert.equal(await p.$eval('[data-composite-select="title"]', node => node.closest('#cs-inspector-panel') !== null), false);
        await p.click('[data-composite-select="amount"]');
        await p.click('[data-composite-tab="content"]');
        assert.equal(await p.$eval('[data-ce="name"]', node => node.value), 'number');
        await p.click('[data-composite-enabled="amount"]');
        assert.equal(await p.$eval('[data-composite-enabled="amount"]', node => node.getAttribute('aria-pressed')), 'false');
        await p.select('[data-composite-type]', 'text');
        await p.click('[data-composite-add]');
        assert.equal(await p.$eval('[data-ce="text"]', node => node.value), 'Your text');
        await p.click('#cs-outliner-tab-blocks');
        assert.ok(await p.$('[data-block-id="opening"].cs-block-row'));
        await p.close(); assert.deepEqual(errors, []);
    });
    it('zooms out beyond the fitted slide duration while preserving ruler and drag timing', { timeout: 30000 }, async () => {
        const p = await page('/tools/credit-suite.html');
        await p.click('[data-block-id="opening"].cs-block-row');
        await p.click('[data-cs-main-view="timing"]');
        await p.click('[data-zoom-fit]');
        const fitted = await p.$eval('[data-cue-ruler]', node => Number(node.getAttribute('aria-valuemax')));
        await p.$eval('[data-timeline-zoom]', node => {
            node.value = '5';
            node.dispatchEvent(new Event('input', { bubbles: true }));
            node.dispatchEvent(new Event('change', { bubbles: true }));
        });
        const ruler = await p.$eval('[data-cue-ruler]', node => {
            const rect = node.getBoundingClientRect();
            return { x: rect.x, y: rect.y, width: rect.width, duration: Number(node.getAttribute('aria-valuemax')) };
        });
        assert.ok(ruler.duration >= fitted * 10);
        await p.mouse.click(ruler.x + ruler.width / 2, ruler.y + 10);
        assert.ok(await p.$eval('[data-preview-time]', (node, seconds) => Math.abs(Number(node.value) - seconds / 2) < .2, ruler.duration));
        const bar = await p.$eval('[data-timing-item="title"]', node => ({ x: node.getBoundingClientRect().x + 2, y: node.getBoundingClientRect().y + 10 }));
        await p.mouse.move(bar.x, bar.y); await p.mouse.down();
        await p.mouse.move(bar.x + ruler.width * .1, bar.y, { steps: 4 }); await p.mouse.up();
        assert.ok(await p.$eval('[data-timing-item="title"] [data-start-handle]', (node, seconds) =>
            Math.abs(Number(node.getAttribute('aria-valuenow')) - seconds * .1) < .2, ruler.duration));
        await p.click('[data-zoom-fit]');
        await p.close(); assert.deepEqual(errors, []);
    });
    it('separates preview selection from program, reconstructs builds on reconnect, pauses and clears', { timeout: 45000 }, async () => {
        const studio = await page('/tools/credit-suite.html');
        const overlay = await page(`/overlays/credit-suite.html?project=${project.id}`);
        await overlay.waitForFunction(() => window.__creditSuiteReady);
        assert.equal(await overlay.$eval('.cs-presentation-viewport', node => node.style.visibility), 'hidden');
        await studio.bringToFront();
        await studio.click('[data-cs-main-view="live"]');
        await studio.click('[data-cue-action="take"]');
        await overlay.bringToFront();
        await overlay.waitForFunction(() => document.querySelector('.cs-card-layer.active')?.dataset.blockId === 'opening');
        await overlay.waitForFunction(() => Number(document.querySelector('[data-composite-id="title"]').style.opacity) > .99);
        assert.equal(await overlay.$eval('[data-composite-id="amount"]', node => node.style.visibility), 'hidden');
        await studio.bringToFront();
        await studio.click('[data-block-id="closing"].cs-block-row');
        assert.equal(service.getTransportSnapshot().cueId, 'opening');
        await studio.click('[data-cue-action="builds/next"]');
        await overlay.bringToFront();
        await overlay.waitForFunction(() => document.querySelector('[data-composite-id="amount"]')?.style.visibility !== 'hidden');
        assert.equal(service.getTransportSnapshot().cueId, 'opening');
        await overlay.reload({ waitUntil: 'networkidle0' });
        await overlay.waitForFunction(() => window.__creditSuiteReady);
        assert.equal(await overlay.$eval('[data-composite-id="amount"]', node => node.style.visibility), '');
        await request('cues/pause', { projectId: project.id });
        const beforeTime = service.getTransportSnapshot().timeSec;
        await new Promise(resolve => setTimeout(resolve, 70));
        assert.equal(service.getTransportSnapshot().timeSec, beforeTime);
        await studio.bringToFront();
        await studio.$eval('[data-cue-action="restart"]', node => node.closest('details').open = true);
        await studio.click('[data-cue-action="restart"]');
        assert.equal(service.getTransportSnapshot().cueId, 'opening', 'Restart Cue must not take the locally selected closing slide');
        await request('cues/clear', { projectId: project.id });
        await overlay.bringToFront();
        await overlay.waitForFunction(() => document.querySelector('.cs-presentation-viewport')?.style.visibility === 'hidden');
        await studio.close(); await overlay.close();
        assert.deepEqual(errors, []);
    });
    it('composes independent layers, changes their stacking, and restores them on reconnect', { timeout: 45000 }, async () => {
        await request('cues/take', { projectId: project.id, cueId: 'opening' });
        const overlay = await page(`/overlays/credit-suite.html?project=${project.id}`);
        await overlay.waitForFunction(() => window.__creditSuiteReady);
        await request('cues/layers/take', { layer: 'Photo', projectId: project.id, cueId: 'closing', placement: 'below', background: 'transparent' });
        await request('cues/layers/take', { layer: 'Name', projectId: project.id, cueId: 'opening', placement: 'above', background: 'transparent' });
        await overlay.waitForFunction(() => document.querySelectorAll('.cs-output-layer .cs-card-layer.active').length === 2);
        assert.deepEqual(await overlay.$$eval('.cs-output-layer', nodes => nodes.map(node => node.style.zIndex)), ['-1', '1']);
        await request('cues/layers/placement', { layer: 'Photo', placement: 'above' });
        await overlay.waitForFunction(() => [...document.querySelectorAll('.cs-output-layer')].every(node => node.style.zIndex === '1'));
        assert.equal(service.getTransportSnapshot().cueId, 'opening');
        await overlay.reload({ waitUntil: 'networkidle0' });
        await overlay.waitForFunction(() => document.querySelectorAll('.cs-output-layer .cs-card-layer.active').length === 2);
        await request('cues/layers/clear', { layer: 'Photo' });
        await overlay.waitForFunction(() => document.querySelectorAll('.cs-output-layer').length === 1);
        await request('cues/clear', { projectId: project.id });
        assert.equal(service.getGraphicLayers().layers.length, 1);
        await request('cues/layers/clear-all');
        await overlay.waitForFunction(() => document.querySelectorAll('.cs-output-layer').length === 0);
        await overlay.close();
        assert.deepEqual(errors, []);
    });
    it('plays entrances from the main Play Slide button, resumes pauses, resets builds and edits the visible timeline', { timeout: 30000 }, async () => {
        const p = await page('/tools/credit-suite.html', { width: 1440, height: 900 });
        await p.bringToFront();
        await p.click('[data-block-id="opening"].cs-block-row');
        await p.click('[data-cs-main-view="timing"]');
        const firstFrame = await p.evaluate(() => {
            document.getElementById('cs-btn-play').click();
            return { opacity: Number(document.querySelector('[data-composite-id="title"]').style.opacity),
                build: document.querySelector('[data-composite-id="amount"]').style.visibility };
        });
        assert.ok(firstFrame.opacity < .1, 'main Play must start the entrance, not resume the completed layout pose');
        assert.equal(firstFrame.build, 'hidden');
        await p.waitForFunction(() => Number(document.querySelector('[data-composite-id="title"]').style.opacity) > .99);
        await p.waitForFunction(() => Number(document.querySelector('[data-preview-time]').value) >= .3);
        await p.click('#cs-btn-play');
        const paused = await p.$eval('[data-preview-time]', node => Number(node.value));
        await new Promise(resolve => setTimeout(resolve, 180));
        assert.equal(await p.$eval('[data-preview-time]', node => Number(node.value)), paused);
        await p.click('#cs-btn-play');
        await p.waitForFunction(t => Number(document.querySelector('[data-preview-time]').value) > t, {}, paused);
        await p.click('[data-preview-build]');
        await p.waitForFunction(() => document.querySelector('[data-composite-id="amount"]').style.visibility !== 'hidden');
        await p.click('#cs-btn-restart');
        assert.equal(await p.$eval('[data-composite-id="amount"]', node => node.style.visibility), 'hidden', 'Restart must clear manual checkpoints');
        await p.click('[data-preview-reset]');
        assert.equal(await p.$eval('[data-composite-id="amount"]', node => node.style.visibility), '');
        const bounds = await p.$eval('.cs-presentation-timeline', node => ({ top: node.getBoundingClientRect().top, bottom: node.getBoundingClientRect().bottom, height: node.clientHeight }));
        assert.ok(bounds.top > 0 && bounds.bottom <= 901 && bounds.height >= 230, 'timeline dock must remain visible and independently scrollable');
        const ruler = await p.$eval('[data-cue-ruler]', node => ({ x: node.getBoundingClientRect().x, y: node.getBoundingClientRect().y, width: node.clientWidth }));
        await p.mouse.click(ruler.x + ruler.width / 2, ruler.y + 10);
        assert.ok(await p.$eval('[data-preview-time]', node => Number(node.value) >= 2.4));
        assert.ok(await p.$eval('.cs-cue-ruler .cs-cue-playhead', node => !node.hidden && parseFloat(node.style.transform.slice(11)) > 0));
        const bar = await p.$eval('[data-timing-item="title"]', node => ({ x: node.getBoundingClientRect().x, y: node.getBoundingClientRect().y }));
        await p.mouse.move(bar.x + 4, bar.y + 10); await p.mouse.down();
        await p.mouse.move(bar.x + 4 + ruler.width / 5, bar.y + 10, { steps: 4 }); await p.mouse.up();
        assert.ok(await p.$eval('[data-timing-item="title"] [data-start-handle]', node => Number(node.getAttribute('aria-valuenow')) >= .95));
        await p.focus('[data-timing-item="title"] [data-duration-handle]');
        await p.keyboard.press('ArrowRight');
        const times = await p.$eval('[data-timing-item="title"]', node => node.closest('.cs-cue-row').querySelector('.cs-cue-timing-value').textContent.split('-').map(parseFloat));
        assert.ok(Math.abs(times[1] - times[0] - .3) < .02, 'duration handle must change the effect duration');
        await p.select('[data-stagger-trigger]', 'build');
        await p.$eval('[data-stagger-interval]', node => { node.value = '.4'; node.dispatchEvent(new Event('change', { bubbles: true })); });
        await p.click('[data-stagger]');
        assert.equal(await p.$$eval('.cs-cue-item-name small', nodes => nodes.every(node => node.textContent.includes('Build 1'))), true);
        const starts = await p.$$eval('[data-start-handle]', nodes => nodes.map(node => Number(node.getAttribute('aria-valuenow'))));
        assert.deepEqual(starts, [0, .4]);
        const program = service.getTransportSnapshot();
        assert.equal(program.cueId, '', 'preview playback, scrubbing and timing edits must not take output live');
        await p.setViewport({ width: 1280, height: 650 });
        await p.evaluate(() => new Promise(resolve => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve))));
        assert.ok(await p.$eval('.cs-presentation-timeline', node => node.getBoundingClientRect().height >= 200));
        assert.ok(await p.$eval('#cs-stage-frame', node => {
            const frame = node.getBoundingClientRect(), area = node.parentElement.getBoundingClientRect();
            return frame.height > 0 && frame.top >= area.top && frame.bottom <= area.bottom;
        }), 'short-screen previews must fit their available space rather than enforce a clipping minimum');
        await p.setViewport({ width: 390, height: 844 });
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
        assert.equal(await p.evaluate(() => document.querySelector('.cs-presentation-timeline').getBoundingClientRect().bottom <= document.querySelector('.cs-inspector').getBoundingClientRect().top), true);
        await p.close();
        assert.deepEqual(errors, []);
    });
    it('resizes the preview/timeline split, zooms and scrubs accurately, and restores workspace preferences', { timeout: 30000 }, async () => {
        const dense = service.upsertProject({ ...project, id: 'scaling-qa', name: 'Fictional Dense Timeline',
            blocks: [{ ...project.blocks[0], composite: { ...project.blocks[0].composite, elements: Array.from({ length: 32 }, (_, index) => ({
                id: `scale-${index}`, name: `Fictional item ${index + 1}`, type: 'text', text: `Item ${index + 1}`,
                x: index % 8 * 12, y: Math.floor(index / 8) * 23, width: 11, height: 20,
                motion: { startMode: 'at', atSec: index * .2, enter: { type: 'fade', durationSec: .2 } }
            })) } }]
        });
        const p = await page('/tools/credit-suite.html', { width: 1440, height: 900 });
        await p.bringToFront(); await p.select('#cs-project-select', dense.id);
        await p.click('[data-cs-main-view="timing"]');
        await p.waitForSelector('[data-timing-item="scale-0"]');
        const before = await p.evaluate(() => {
            window.__scalingSceneNode = document.querySelector('[data-composite-id="scale-0"]');
            return { height: document.querySelector('.cs-presentation-timeline').clientHeight,
                preview: document.querySelector('#cs-stage-frame').clientHeight,
                rows: document.querySelector('.cs-cue-timeline-scroll').clientHeight,
                bar: document.querySelector('[data-timing-item="scale-0"]').getBoundingClientRect().width };
        });
        const divider = await p.$eval('.cs-presentation-divider', node => ({ x: node.getBoundingClientRect().x + 80, y: node.getBoundingClientRect().y + 10 }));
        await p.mouse.move(divider.x, divider.y); await p.mouse.down();
        await p.mouse.move(divider.x, divider.y - 120, { steps: 6 }); await p.mouse.up();
        const resized = await p.$eval('.cs-presentation-timeline', node => node.clientHeight);
        assert.ok(Math.abs(resized - before.height - 120) <= 2);
        assert.ok(await p.$eval('#cs-stage-frame', (node, height) => node.clientHeight < height - 20, before.preview));
        assert.ok(await p.$eval('.cs-cue-timeline-scroll', (node, height) => node.clientHeight >= height + 115, before.rows));
        await p.click('[data-zoom-in]'); await p.click('[data-zoom-in]');
        assert.match(await p.$eval('[data-zoom-value]', node => node.textContent), /^200%/);
        assert.ok(await p.$eval('[data-timing-item="scale-0"]', (node, width) => Math.abs(node.getBoundingClientRect().width - width * 2) < 2, before.bar));
        assert.equal(await p.evaluate(() => window.__scalingSceneNode === document.querySelector('[data-composite-id="scale-0"]')), true, 'scaling must not rebuild scene/media nodes');
        assert.equal(await p.$eval('#cs-dirty-pill', node => node.textContent), 'Saved', 'workspace changes must not edit the project');
        await p.$eval('.cs-cue-timeline-scroll', node => node.scrollLeft = 200);
        const axis = await p.$eval('[data-cue-ruler]', node => ({ x: node.getBoundingClientRect().x, y: node.getBoundingClientRect().y, width: node.clientWidth, duration: Number(node.getAttribute('aria-valuemax')) }));
        await p.mouse.click(axis.x + axis.width / 2, axis.y + 10);
        assert.ok(await p.$eval('[data-preview-time]', (node, duration) => Math.abs(Number(node.value) - duration / 2) < .11, axis.duration), 'zoomed, horizontally scrolled ruler must retain correct cue times');
        await p.$eval('.cs-cue-timeline-scroll', node => node.scrollTop = 150);
        const bar = await p.$eval('[data-timing-item="scale-6"]', node => ({ x: node.getBoundingClientRect().x + 5, y: node.getBoundingClientRect().y + 10 }));
        await p.mouse.move(bar.x, bar.y); await p.mouse.down();
        await p.mouse.move(bar.x + axis.width / axis.duration * .3, bar.y, { steps: 4 }); await p.mouse.up();
        assert.ok(await p.$eval('[data-timing-item="scale-6"] [data-start-handle]', node => Math.abs(Number(node.getAttribute('aria-valuenow')) - 1.5) < .02), 'dragging must use the zoomed scale, not the fitted scale');
        await p.click('#cs-btn-save');
        await p.waitForFunction(() => document.querySelector('#cs-dirty-pill').textContent === 'Saved');
        await p.reload({ waitUntil: 'networkidle0' });
        assert.match(await p.$eval('[data-zoom-value]', node => node.textContent), /^200%/);
        assert.ok(Math.abs(await p.$eval('.cs-presentation-timeline', node => node.clientHeight) - resized) <= 2);
        await p.focus('.cs-presentation-divider'); await p.keyboard.press('ArrowDown');
        assert.ok(Math.abs(await p.$eval('.cs-presentation-timeline', node => node.clientHeight) - resized + 20) <= 2);
        await p.click('[data-zoom-fit]');
        assert.match(await p.$eval('[data-zoom-value]', node => node.textContent), /^100%/);
        assert.equal(await p.$eval('.cs-cue-timeline-scroll', node => node.scrollLeft), 0);
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
        await p.click('.cs-presentation-divider', { count: 2 });
        assert.ok(Math.abs(await p.$eval('.cs-presentation-timeline', node => node.clientHeight) - before.height) <= 2);
        await p.setViewport({ width: 390, height: 844 });
        await p.waitForFunction(() => document.querySelector('.cs-presentation-divider').getBoundingClientRect().top >= document.querySelector('.cs-presentation-timeline').getBoundingClientRect().bottom - 1);
        const mobileHeight = await p.$eval('.cs-presentation-timeline', node => node.clientHeight);
        await p.focus('.cs-presentation-divider'); await p.keyboard.press('ArrowDown');
        assert.equal(await p.$eval('.cs-presentation-timeline', node => node.clientHeight), mobileHeight + 20);
        await p.click('[data-zoom-fit]');
        assert.ok(await p.$eval('.cs-cue-timeline-scroll', node => node.scrollWidth <= node.clientWidth + 1), 'Fit must show the whole time range on a narrow phone, not leave a fixed desktop-width grid');
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
        assert.equal(service.getTransportSnapshot().cueId, '', 'workspace scaling must never take output live');
        await p.setViewport({ width: 1440, height: 900 });
        await p.select('#cs-project-select', project.id);
        await p.close();
        assert.deepEqual(errors, []);
    });
    it('sets successive click builds atomically, previews each reveal and drives the same slide live', { timeout: 30000 }, async () => {
        const clicks = service.upsertProject({ ...project, id: 'click-builds-qa', name: 'Fictional Click Builds',
            presentation: { transition: { type: 'none' } },
            blocks: [{ ...project.blocks[0], cue: { advance: 'auto', dwellSec: 8, exportBuildTimes: [1] },
                composite: { ...project.blocks[0].composite, elements: [
                    ...project.blocks[0].composite.elements,
                    { ...project.blocks[0].composite.elements[0], id: 'third', name: 'Third item', text: 'THIRD ITEM', y: 75,
                        motion: { enter: { type: 'zoom', durationSec: .1, easing: 'ease-in' } } },
                    { ...project.blocks[0].composite.elements[0], id: 'disabled', enabled: false, motion: { startMode: 'build', buildIndex: 60 } }
                ] } }, project.blocks[1]]
        });
        const p = await page('/tools/credit-suite.html', { width: 1280, height: 720 });
        await p.bringToFront(); await p.select('#cs-project-select', clicks.id);
        await p.click('[data-cs-main-view="timing"]');
        await p.waitForSelector('[data-timing-item="third"]');
        await p.select('[data-stagger-trigger]', 'sequence');
        assert.equal(await p.$eval('[data-stagger-interval-label]', node => node.hidden), true);
        await p.$eval('[data-stagger-build]', node => { node.value = '63'; node.dispatchEvent(new Event('change', { bubbles: true })); });
        await p.click('[data-stagger]');
        assert.match(await p.$eval('[data-timing-error]', node => node.textContent), /1 to 62/);
        assert.equal(await p.$eval('#cs-dirty-pill', node => node.textContent), 'Saved', 'invalid groups must not partially change a slide');
        await p.$eval('[data-stagger-build]', node => { node.value = '1'; node.dispatchEvent(new Event('change', { bubbles: true })); });
        await p.click('[data-stagger]');
        await p.waitForSelector('dialog[open]');
        await p.click('dialog button[type="button"]');
        await p.waitForSelector('dialog', { hidden: true });
        assert.equal(await p.$eval('[data-cue="advance"]', node => node.value), 'auto');
        assert.equal(await p.$eval('#cs-dirty-pill', node => node.textContent), 'Saved');
        await p.click('[data-stagger]');
        await p.waitForSelector('dialog[open]'); await p.click('dialog button[type="submit"]');
        await p.waitForFunction(() => document.querySelectorAll('.cs-cue-entrance.manual').length === 3);
        assert.equal(await p.$eval('[data-cue="advance"]', node => node.value), 'hold');
        assert.deepEqual(await p.$$eval('.cs-cue-item-name small', nodes => nodes.map(node => node.textContent.match(/Build (\d+)/)[1])), ['1', '2', '3']);
        await p.click('#cs-btn-undo');
        assert.equal(await p.$eval('[data-cue="advance"]', node => node.value), 'auto', 'the hold and timing changes must undo together');
        assert.equal(await p.$$eval('.cs-cue-entrance.manual', nodes => nodes.length), 2, 'undo must restore the third item inheriting the preceding build');
        await p.click('#cs-btn-redo');
        await p.click('#cs-btn-play');
        await p.waitForFunction(() => [...document.querySelectorAll('[data-composite-id]')].every(node => node.style.visibility === 'hidden'));
        const ids = ['title', 'amount', 'third'];
        for (let index = 0; index < ids.length; index++) {
            await p.click('[data-preview-build]');
            await p.waitForFunction(id => Number(document.querySelector(`[data-composite-id="${id}"]`).style.opacity) > .99, {}, ids[index]);
            assert.deepEqual(await p.$$eval('[data-composite-id]', nodes => nodes.filter(node => node.style.visibility !== 'hidden').map(node => node.dataset.compositeId)), ids.slice(0, index + 1));
            assert.match(await p.$eval('[data-preview-clock]', node => node.textContent), new RegExp(`Reveals ${index + 1}/3`));
        }
        assert.equal(await p.$eval('[data-preview-build]', node => node.disabled), true);
        await p.click('[data-preview-build-back]');
        assert.equal(await p.$eval('[data-composite-id="third"]', node => node.style.visibility), 'hidden');
        assert.equal(await p.$eval('[data-composite-id="amount"]', node => node.style.visibility), '');
        assert.equal(service.getTransportSnapshot().cueId, '', 'preview reveals must not take output live');
        await p.click('[data-cs-main-view="live"]');
        await p.click('[data-cue-action="take"]');
        await p.waitForFunction(() => document.querySelector('[data-cue-action="builds/next"]')?.disabled === false);
        const saved = (await request(`projects/${clicks.id}`)).project;
        const elements = saved.blocks[0].composite.elements;
        assert.equal(elements.find(item => item.id === 'disabled').motion.buildIndex, 60);
        assert.equal(elements.find(item => item.id === 'disabled').enabled, false);
        assert.deepEqual(elements.find(item => item.id === 'third').motion.enter, clicks.blocks[0].composite.elements.find(item => item.id === 'third').motion.enter, 'preset must preserve entrance appearance and duration');
        const overlay = await page(`/overlays/credit-suite.html?project=${clicks.id}`);
        await overlay.waitForFunction(() => window.__creditSuiteReady);
        await overlay.waitForFunction(() => document.querySelector('.cs-card-layer.active')?.dataset.blockId === 'opening');
        await p.bringToFront();
        await p.evaluate(() => { window.__liveBuildButton = document.querySelector('[data-cue-action="builds/next"]'); });
        for (let index = 0; index < ids.length; index++) {
            await p.bringToFront();
            await p.waitForFunction(() => document.querySelector('[data-cue-action="builds/next"]')?.getBoundingClientRect().width > 0);
            await p.click('[data-cue-action="builds/next"]');
            await overlay.bringToFront();
            await overlay.waitForFunction(id => Number(document.querySelector(`[data-composite-id="${id}"]`).style.opacity) > .99, {}, ids[index]);
            assert.deepEqual(await overlay.$$eval('[data-composite-id]', nodes => nodes.filter(node => node.style.visibility !== 'hidden').map(node => node.dataset.compositeId)), ids.slice(0, index + 1));
            assert.equal(service.getTransportSnapshot().cueId, 'opening', 'revealing items must never advance the slide');
            await p.bringToFront();
            await p.waitForFunction(count => document.querySelector('[data-cue-clock]')?.textContent.includes(`Reveals ${count}/3`), {}, index + 1);
            assert.equal(await p.evaluate(() => window.__liveBuildButton === document.querySelector('[data-cue-action="builds/next"]')), true, 'transport updates must not replace live build buttons or interrupt clicks');
        }
        await request('cues/clear', { projectId: clicks.id });
        await overlay.close(); await p.bringToFront();
        await p.click('[data-cs-main-view="timing"]');
        await p.click('[data-track-select="title"]');
        await p.keyboard.down('Shift'); await p.click('[data-track-select="third"]'); await p.keyboard.up('Shift');
        await p.select('[data-stagger-order]', 'reverse');
        await p.$eval('[data-stagger-build]', node => { node.value = '7'; node.dispatchEvent(new Event('change', { bubbles: true })); });
        await p.click('[data-stagger]'); await p.click('#cs-btn-save');
        await p.waitForFunction(() => document.querySelector('#cs-dirty-pill').textContent === 'Saved');
        const subset = (await request(`projects/${clicks.id}`)).project.blocks[0].composite.elements;
        assert.equal(subset.find(item => item.id === 'third').motion.buildIndex, 7);
        assert.equal(subset.find(item => item.id === 'title').motion.buildIndex, 8);
        assert.equal(subset.find(item => item.id === 'amount').motion.buildIndex, 2, 'selected-only setup must leave other items unchanged');
        await p.select('#cs-project-select', project.id); await p.close();
        assert.deepEqual(errors, []);
    });
    it('keeps laptop controls reachable and shares compact preview options across project modes', { timeout: 30000 }, async () => {
        service.upsertProject({ id: 'compact-credits-qa', name: 'Fictional Compact Credits' });
        const p = await page('/tools/credit-suite.html', { width: 1280, height: 720 });
        await p.bringToFront(); await p.select('#cs-project-select', project.id);
        await p.click('[data-cs-main-view="timing"]');
        for (const viewport of [{ width: 1280, height: 720 }, { width: 1366, height: 768 }]) {
            await p.setViewport(viewport);
            await p.evaluate(() => new Promise(resolve => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve))));
            assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
            assert.ok(await p.$eval('.cs-stage-canvas-area', node => node.clientHeight >= 240), 'laptop chrome must leave useful preview space with both panels shown');
            assert.ok(await p.$eval('.cs-preview-options summary', node => node.getBoundingClientRect().width > 0), 'preview options must remain reachable');
            assert.ok(await p.$eval('.cs-presentation-timeline', node => node.getBoundingClientRect().bottom <= window.innerHeight + 1));
            assert.ok(await p.$eval('.cs-cue-timeline-scroll', node => node.clientHeight >= 70), 'timeline tracks must remain independently scrollable');
        }
        await p.focus('.cs-preview-options summary'); await p.keyboard.press('Space');
        assert.equal(await p.$eval('.cs-preview-options', node => node.open), true, 'Space must open the focused preview menu rather than play the slide');
        assert.equal(await p.$eval('#cs-timecode', node => node.textContent), 'Layout');
        await p.select('#cs-playback-speed', '1.5');
        assert.ok(await p.$eval('.cs-preview-options > div', node => {
            const r = node.getBoundingClientRect();
            return r.x >= 0 && r.y >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight;
        }), 'secondary controls must not be clipped by the workspace');
        await p.click('[data-cs-backdrop="dark"]');
        assert.equal(await p.$eval('#cs-stage-frame', node => node.classList.contains('backdrop-dark')), true);
        assert.equal(await p.$eval('.cs-preview-options', node => node.open), true);
        await p.click('.cs-preview-options summary');
        const before = await p.$eval('.cs-stage-col', node => {
            window.__compactSceneNode = document.querySelector('[data-composite-id="title"]'); return node.clientWidth;
        });
        await p.click('[data-cs-panel="deck"]'); await p.click('[data-cs-panel="inspector"]');
        assert.ok(await p.$eval('.cs-stage-col', (node, width) => node.clientWidth >= width + 515, before));
        assert.equal(await p.evaluate(() => window.__compactSceneNode === document.querySelector('[data-composite-id="title"]')), true);
        assert.equal(await p.$eval('#cs-dirty-pill', node => node.textContent), 'Saved');
        await p.reload({ waitUntil: 'networkidle0' });
        assert.deepEqual(await p.$$eval('[data-cs-panel="deck"], [data-cs-panel="inspector"]', nodes => nodes.map(node => node.getAttribute('aria-expanded'))), ['false', 'false']);
        assert.ok(await p.$eval('.cs-stage-col', node => node.clientWidth >= window.innerWidth - 2));
        await p.click('[data-cs-project-mode="credits"]');
        await p.waitForFunction(() => document.querySelector('[data-cs-project-mode="credits"]').getAttribute('aria-selected') === 'true');
        assert.equal(await p.$eval('.cs-workspace-panels', node => node.hidden), true);
        assert.equal(await p.$eval('#cs-btn-guides', node => Boolean(node.closest('.cs-preview-options'))), true);
        await p.click('.cs-preview-options summary');
        assert.equal(await p.$eval('#cs-btn-step-back', node => node.getBoundingClientRect().width > 0), true);
        await p.click('.cs-preview-options summary');
        await p.click('[data-cs-project-mode="presentation"]');
        await p.waitForSelector('.cs-preview-options');
        assert.deepEqual(await p.$$eval('[data-cs-panel="deck"], [data-cs-panel="inspector"]', nodes => nodes.map(node => node.getAttribute('aria-expanded'))), ['false', 'false']);
        await p.click('[data-cs-panel="deck"]'); await p.click('[data-cs-panel="inspector"]');
        await p.setViewport({ width: 390, height: 844 });
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
        assert.equal(await p.evaluate(() => document.querySelector('.cs-presentation-timeline').getBoundingClientRect().bottom <= document.querySelector('.cs-inspector').getBoundingClientRect().top), true);
        assert.ok(!service.getTransportSnapshot().cueId, 'workspace preferences and library changes must not take a slide live');
        await p.close(); assert.deepEqual(errors, []);
    });
    it('separates project libraries, creates in the chosen mode and preserves captured output while switching modes', { timeout: 75000 }, async () => {
        const credits = service.upsertProject({ id: 'library-credits', name: 'Fictional Credits Library' });
        const p = await page('/tools/credit-suite.html');
        await p.bringToFront();
        await request('cues/take', { projectId: project.id, cueId: 'opening' });
        await p.click('[data-cs-project-mode="credits"]');
        await p.waitForFunction(() => document.querySelector('[data-cs-project-mode="credits"]').getAttribute('aria-selected') === 'true');
        await p.select('#cs-project-select', credits.id);
        assert.equal(await p.$eval('#cs-btn-presentation-copy', node => node.hidden), false);
        assert.equal(await p.$$eval('#cs-project-select option', nodes => nodes.some(node => node.value === 'presentation-qa')), false);
        await p.click('[data-cs-project-mode="presentation"]');
        await p.waitForFunction(() => document.querySelector('#cs-project-select').value === 'presentation-qa');
        assert.equal(await p.$$eval('#cs-project-select option', nodes => nodes.some(node => node.value === 'library-credits')), false);
        await p.click('#cs-btn-new');
        assert.equal(await p.$eval('dialog h2', node => node.textContent), 'New Presentation');
        await p.$eval('dialog input[name="name"]', node => node.value = 'Fictional New Deck');
        await p.click('dialog button[type="submit"]');
        await p.waitForFunction(() => document.querySelector('#cs-project-select option:checked')?.textContent === 'Fictional New Deck');
        const createdId = await p.$eval('#cs-project-select', node => node.value);
        assert.equal((await request(`projects/${createdId}`)).project.mode, 'presentation');
        assert.equal((await request(`projects/${createdId}`)).project.background.type, 'transparent');
        await p.click('#cs-btn-add-block-toggle');
        await p.click('[data-add-block="lower-third"]');
        await p.waitForSelector('[data-composite-id="name"]');
        await p.click('#cs-btn-save');
        await p.waitForFunction(() => document.querySelector('#cs-dirty-pill').textContent === 'Saved');
        const created = (await request(`projects/${createdId}`)).project;
        const lower = created.blocks.find(block => block.title === 'Lower Third');
        assert.ok(lower && lower.type === 'composite');
        assert.equal(lower.composite.elements.find(element => element.id === 'name').text, 'Alex Morgan');
        assert.ok(lower.composite.elements.find(element => element.id === 'panel').y >= 70);
        await request('cues/layers/take', { layer: 'Lower Third', projectId: createdId, cueId: lower.id, placement: 'above', background: 'transparent' });
        const output = await page(`/overlays/credit-suite.html?project=${createdId}`);
        await output.bringToFront();
        await output.waitForFunction(() => Number(document.querySelector('.cs-output-layer [data-composite-id="panel"]')?.style.opacity) > .99);
        await new Promise(resolve => setTimeout(resolve, 700));
        const pixels = await output.evaluate(() => {
            const stage = document.querySelector('#cs-stage-scaler').getBoundingClientRect();
            const panel = document.querySelector('.cs-output-layer [data-composite-id="panel"]').getBoundingClientRect();
            return { empty: [stage.left + stage.width * .8, stage.top + stage.height * .2],
                panel: [panel.left + panel.width * .15, panel.top + panel.height * .15] };
        });
        const png = require('pngjs').PNG.sync.read(Buffer.from(await output.screenshot({ omitBackground: true })));
        const alpha = ([x, y]) => png.data[(Math.floor(y) * png.width + Math.floor(x)) * 4 + 3];
        assert.equal(alpha(pixels.empty), 0, 'outside the lower-third panel must remain transparent');
        assert.ok(alpha(pixels.panel) > 0, 'the lower-third panel must be visible');
        await output.close();
        await request('cues/layers/clear', { layer: 'Lower Third' });
        await p.bringToFront();
        await p.click('#cs-btn-add-block-toggle'); await p.click('[data-add-block="photo-graphic"]');
        await p.waitForSelector('[data-composite-id="photo"]');
        await p.click('#cs-btn-add-block-toggle'); await p.click('[data-add-block="fullscreen-video"]');
        await p.waitForSelector('[data-c="mediaUrl"]');
        const caps = exporter.getCapabilities().ffmpeg;
        if (caps.available && caps.encoders.libx264) {
            const assets = path.join(dir, 'custom-overlay-assets');
            fs.mkdirSync(assets, { recursive: true });
            execFileSync(caps.path, ['-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=320x180:r=24',
                '-t', '2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', path.join(assets, 'fictional-video.mp4')]);
            await p.$eval('[data-c="mediaUrl"]', node => {
                node.value = '/custom-overlay-assets/fictional-video.mp4';
                node.dispatchEvent(new Event('input', { bubbles: true }));
                node.dispatchEvent(new Event('change', { bubbles: true }));
            });
        }
        await p.click('#cs-btn-save');
        await p.waitForFunction(() => document.querySelector('#cs-dirty-pill').textContent === 'Saved');
        const withMedia = (await request(`projects/${createdId}`)).project;
        const videoCue = withMedia.blocks.find(block => block.title === 'Fullscreen Video');
        const videoClip = withMedia.tracks.flatMap(track => track.clips).find(clip => clip.anchorBlockId === videoCue.id);
        assert.deepEqual([videoClip.x, videoClip.y, videoClip.width, videoClip.height], [0, 0, 100, 100]);
        assert.equal(videoClip.borderRadius, 0);
        assert.equal(videoClip.shadow, false);
        assert.equal(videoClip.cueMedia.continueOnHold, true);
        if (caps.available && caps.encoders.libx264) {
            assert.equal(videoClip.mediaUrl, '/custom-overlay-assets/fictional-video.mp4');
            videoClip.videoMuted = false;
            service.upsertProject(withMedia);
            await request('cues/layers/take', { layer: 'Video', projectId: createdId, cueId: videoCue.id, placement: 'above' });
            const videoOutput = await page(`/overlays/credit-suite.html?project=${createdId}`);
            await videoOutput.bringToFront();
            await videoOutput.waitForFunction(() => document.querySelector('.cs-output-layer video')?.readyState >= 2);
            assert.equal(await videoOutput.$eval('.cs-output-layer video', node => node.muted), false);
            const mutedMonitor = await page(`/overlays/credit-suite.html?project=${createdId}&mute=1`);
            await mutedMonitor.waitForFunction(() => Boolean(document.querySelector('.cs-output-layer video')));
            assert.equal(await mutedMonitor.$eval('.cs-output-layer video', node => node.muted), true);
            await mutedMonitor.close();
            await videoOutput.bringToFront();
            const sizes = await videoOutput.evaluate(() => {
                const stage = document.querySelector('#cs-stage-scaler').getBoundingClientRect();
                const video = document.querySelector('.cs-output-layer .cs-track-clip').getBoundingClientRect();
                return { stage: [stage.width, stage.height], video: [video.width, video.height] };
            });
            assert.ok(Math.abs(sizes.stage[0] - sizes.video[0]) < 2 && Math.abs(sizes.stage[1] - sizes.video[1]) < 2);
            await videoOutput.close();
            await request('cues/layers/clear', { layer: 'Video' });
            await p.bringToFront();
        }
        assert.equal(service.getTransportSnapshot().cueId, 'opening');
        await p.click('[data-cs-project-mode="credits"]');
        await p.waitForFunction(() => document.querySelector('#cs-project-select').value === 'library-credits');
        assert.equal(service.getTransportSnapshot().cueId, 'opening');
        await request('cues/clear', { projectId: project.id });
        await p.click('[data-cs-project-mode="presentation"]');
        await p.waitForFunction(() => document.querySelector('[data-cs-project-mode="presentation"]').getAttribute('aria-selected') === 'true');
        await p.select('#cs-project-select', project.id);
        await p.close(); service.setActiveProject(project.id);
        assert.deepEqual(errors, []);
    });
    it('keeps held static graphics idle, offers editable paths and shared text effects, and wraps mobile controls', { timeout: 30000 }, async () => {
        const p = await page('/tools/credit-suite.html');
        p.setDefaultTimeout(5000);
        await p.select('#cs-project-select', project.id);
        await p.click('[data-block-id="opening"].cs-block-row');
        await p.click('[data-cs-main-view="timing"]');
        await p.click('[data-track-select="title"]');
        await p.select('[data-motion="enter.type"]', 'path');
        await p.waitForSelector('[data-motion-path] svg');
        assert.equal(await p.$$eval('[data-motion-path] circle', nodes => nodes.length), 4);
        await p.$eval('[data-motion-path] button', node => node.click());
        await p.waitForSelector('[data-stage-path-point="3"]');
        const handle = await p.$('[data-stage-path-point="3"]');
        await handle.evaluate(node => node.focus());
        await p.keyboard.press('ArrowRight');
        await p.waitForFunction(() => Number(document.querySelector('[data-motion-path] [data-point="3"]')?.getAttribute('cx')) === 1);
        const pathBox = await p.$eval('.cs-motion-path-overlay', node => node.getAttribute('viewBox'));
        await p.focus('.cs-presentation-divider'); await p.keyboard.press('End');
        await p.waitForFunction(previous => document.querySelector('.cs-motion-path-overlay')?.getAttribute('viewBox') !== previous, {}, pathBox);
        assert.ok(await p.$eval('.cs-motion-path-overlay', node => Math.abs(node.viewBox.baseVal.width - node.clientWidth) <= 1 && Math.abs(node.viewBox.baseVal.height - node.clientHeight) <= 1), 'resizing must keep path handles aligned to the scaled stage');
        await p.click('.cs-presentation-divider', { count: 2 });
        assert.ok(await p.$('[data-text-motion="type"]'));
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
        await p.setViewport({ width: 390, height: 844 });
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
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
    it('selects the only video for video-finished slides and requires a choice for multiple videos', { timeout: 30000 }, async () => {
        const video = { id: 'film', elementType: 'video', anchorBlockId: 'opening', mediaUrl: '/fictional.mp4' };
        const single = service.upsertProject({ ...project, id: 'one-video-qa',
            tracks: [{ id: 'video', clips: [video] }] });
        const multiple = service.upsertProject({ ...project, id: 'multiple-videos-qa',
            tracks: [{ id: 'video', clips: [video, { ...video, id: 'film-two' }] }] });
        const p = await page('/tools/credit-suite.html');
        await p.select('#cs-project-select', single.id);
        await p.click('[data-block-id="opening"].cs-block-row');
        await p.click('[data-cs-main-view="timing"]');
        await p.select('[data-cue="advance"]', 'media');
        assert.equal(await p.$eval('[data-cue="mediaClipId"]', node => node.value), 'film');
        await p.click('#cs-btn-save');
        await p.waitForFunction(() => document.querySelector('#cs-dirty-pill').textContent === 'Saved');
        assert.equal((await request(`projects/${single.id}`)).project.blocks[0].cue.mediaClipId, 'film');
        await p.select('#cs-project-select', multiple.id);
        await p.click('[data-block-id="opening"].cs-block-row');
        await p.select('[data-cue="advance"]', 'media');
        assert.equal(await p.$eval('[data-cue="mediaClipId"]', node => node.value), '');
        assert.equal(await p.$eval('[data-cue="mediaClipId"]', node => node.getAttribute('aria-invalid')), 'true');
        assert.match(await p.$eval('[data-cue="mediaClipId"]', node => node.closest('section').querySelector('[role="alert"]').textContent), /Choose a video/);
        await p.select('[data-cue="mediaClipId"]', 'film-two');
        assert.equal(await p.$eval('[data-cue="mediaClipId"]', node => node.value), 'film-two');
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
        const studio = await page('/tools/credit-suite.html');
        await studio.bringToFront();
        await studio.select('#cs-project-select', demo.id);
        await studio.click('[data-cs-main-view="live"]');
        const frameElement = await studio.waitForSelector('.cs-program-monitor iframe');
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
        await studio.click('[data-cs-project-mode="credits"]');
        await studio.waitForFunction(() => document.querySelector('[data-cs-project-mode="credits"]').getAttribute('aria-selected') === 'true');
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
        const p = await page(`/tools/presentation-studio.html?project=${studioProject.id}&slide=opening`, { width: 1440, height: 900 }, false);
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

        // Verify Slide Timeline renders converted layer tracks, assigns 1-by-1 reveals, steps through reveals, and clears reveals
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
    it('excludes presentation mode from Credits Studio and redirects legacy presentation hashes to Presentation Studio', { timeout: 30000 }, async () => {
        service.upsertProject({ id: 'credits-only-qa', name: 'Fictional Credits Only', mode: 'credits' });
        const p = await page('/tools/credit-suite.html', { width: 1280, height: 800 });
        assert.equal(await p.$('[data-cs-project-mode="presentation"]'), null);
        assert.equal(await p.$('#cs-btn-presentation-copy'), null);
        assert.equal(await p.$('[data-cs-main-view="live"]'), null);
        const options = await p.$$eval('#cs-project-select option', nodes => nodes.map(n => n.value));
        assert.ok(options.includes('credits-only-qa'));
        assert.equal(options.includes(project.id), false, 'Credits Studio must not list presentation projects');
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
});
