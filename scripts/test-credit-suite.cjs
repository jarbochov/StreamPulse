'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const engine = require('../shared/credit-suite-engine.cjs');
const { createCreditSuiteService } = require('../server/services/credit-suite');
const { createCreditSuiteExporter } = require('../server/services/credit-suite-exporter');
const { createCreditSuiteRoutes } = require('../server/routes/credit-suite');
const { createStaticRouter } = require('../server/static-router');

function requestRaw(port, method, reqPath, body) {
    return new Promise((resolve, reject) => {
        const payload = body !== undefined ? JSON.stringify(body) : null;
        const req = http.request({
            hostname: '127.0.0.1',
            port,
            path: reqPath,
            method,
            headers: payload ? {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(payload)
            } : {}
        }, res => {
            const chunks = [];
            res.on('data', c => chunks.push(c));
            res.on('end', () => {
                const buf = Buffer.concat(chunks);
                const text = buf.toString('utf8');
                let json = null;
                try { json = JSON.parse(text); } catch {}
                resolve({ status: res.statusCode, headers: res.headers, body: json ?? text, buffer: buf });
            });
        });
        req.on('error', reject);
        if (payload) req.write(payload);
        req.end();
    });
}

function writeAudioEditFixture(file) {
    const sampleRate = 48000;
    const samples = sampleRate * 4;
    const buffer = Buffer.alloc(44 + samples * 4);
    buffer.write('RIFF', 0);
    buffer.writeUInt32LE(buffer.length - 8, 4);
    buffer.write('WAVEfmt ', 8);
    buffer.writeUInt32LE(16, 16);
    buffer.writeUInt16LE(1, 20);
    buffer.writeUInt16LE(2, 22);
    buffer.writeUInt32LE(sampleRate, 24);
    buffer.writeUInt32LE(sampleRate * 4, 28);
    buffer.writeUInt16LE(4, 32);
    buffer.writeUInt16LE(16, 34);
    buffer.write('data', 36);
    buffer.writeUInt32LE(samples * 4, 40);
    for (let i = 0; i < samples; i++) {
        const value = Math.round(Math.sin(2 * Math.PI * 440 * i / sampleRate) * 8192);
        buffer.writeInt16LE(value, 44 + i * 4);
        buffer.writeInt16LE(value, 46 + i * 4);
    }
    fs.writeFileSync(file, buffer);
}

function audioEditProject() {
    return engine.normalizeProject({
        id: 'audio-edit-qa', name: 'Fictional Audio Editing',
        canvas: { preset: 'custom', width: 640, height: 360, fps: 30 },
        background: { type: 'solid', color1: '#101820FF' },
        theme: { headingFont: 'Arial', contentFont: 'Arial' },
        timing: { mode: 'duration', targetDurationSec: 12, leadInSec: 0, leadOutSec: 0, autoplay: false },
        blocks: [{ id: 'opening', type: 'featured', presentation: 'card', title: 'Fictional Broadcast', duration: 12 }],
        tracks: [{
            id: 'music-track', layer: 'audio', clips: [{
                id: 'music', name: 'Fictional Music', elementType: 'audio',
                startSec: 1, durationSec: 8, mediaUrl: '/custom-overlay-assets/audio-edit.wav',
                audioRate: 1.5, audioStartSec: 0.25, audioVolume: 80, audioLoop: true,
                audioFadeInSec: 0.8, audioFadeOutSec: 0.8,
                audioGainPoints: [
                    { timeSec: 0, volume: 100 }, { timeSec: 2, volume: 20, curve: 'hold' },
                    { timeSec: 4, volume: 70 }, { timeSec: 7, volume: 100 }
                ]
            }]
        }]
    });
}

function compositeProject(id = 'composite-qa') {
    return engine.normalizeProject({
        id, name: 'Fictional Composite Campaign',
        canvas: { preset: 'custom', width: 1280, height: 720, fps: 30, edgeFadeTop: 0, edgeFadeBottom: 0 },
        theme: { headingFont: 'Arial', contentFont: 'Arial', maxColumnWidth: 1200, paddingH: 40 },
        timing: { autoplay: false, leadInSec: 0, leadOutSec: 0 },
        blocks: [{
            id: 'campaign', type: 'composite', title: 'Internal Card Name', duration: 30,
            transitionIn: 'none', transitionOut: 'none', paddingTop: 0, paddingBottom: 0,
            composite: {
                canvasWidth: 1200, canvasHeight: 540,
                elements: [
                    { id: 'label', type: 'text', name: 'Campaign Label', text: 'FICTIONAL COMMUNITY', x: 25, y: 8, width: 70, height: 12, fontSize: 32, fontWeight: '400' },
                    { id: 'total', type: 'number', name: 'Campaign Total', text: '{{var.campaign.amount|number:2:comma:%24:}}', x: 25, y: 25, width: 70, height: 28, fontSize: 100 },
                    { id: 'note', type: 'text', name: 'Thank You', text: 'Together we make good things happen.', x: 25, y: 66, width: 70, height: 16, fontSize: 26 },
                    { id: 'logo', type: 'image', name: 'Fictional Logo', mediaUrl: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="100" height="100"%3E%3Ccircle cx="50" cy="50" r="44" fill="%2338bdf8"/%3E%3Cpath d="M25 55 43 73 78 30" fill="none" stroke="white" stroke-width="8"/%3E%3C/svg%3E', x: 2, y: 25, width: 18, height: 40, fit: 'contain' },
                    { id: 'icon', type: 'icon', name: 'Celebration', iconClass: 'fa-solid fa-star', x: 3, y: 6, width: 12, height: 16, fontSize: 60 },
                    { id: 'panel', type: 'shape', name: 'Footer Panel', text: 'SEE YOU NEXT TIME', x: 25, y: 87, width: 70, height: 12, fontSize: 22, bgMode: 'gradient', bgColor: '#0F172ACC', bgColor2: '#2563EBCC', radius: 16, borderWidth: 1, borderStyle: 'solid' },
                    { id: 'hidden', type: 'text', name: 'Hidden', text: 'NOT BROADCAST', enabled: false }
                ]
            }
        }]
    });
}

describe('Credit Suite — Independent Cinematic Credits Module', () => {
    let tmpDir;
    let service;
    let exporter;
    let server;
    let port;
    let transportEvents;
    let mockVarsState;

    before(async () => {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-credit-suite-'));
        transportEvents = [];

        mockVarsState = {
            variables: [
                { key: 'vip_list', label: 'VIP List', type: 'list', items: ['Alice', 'Bob', 'Charlie'] },
                { key: 'brand_heading_font', name: 'Brand Heading Font', group: 'Brand', type: 'font', value: 'ArcadeCustomFont' }
            ],
            sets: [
                {
                    id: 'crew-set',
                    label: 'Studio Crew',
                    fields: [{ key: 'name', label: 'Name' }, { key: 'role', label: 'Role' }],
                    entries: [
                        { id: 'e1', enabled: true, values: { name: 'Dana Sterling', role: 'Camera' } },
                        { id: 'e2', enabled: true, values: { name: 'Evan Cho', role: 'Lighting' } }
                    ]
                }
            ]
        };

        const mockSession = {
            subscribers: [{ displayName: 'SubOne' }, { displayName: 'SubTwo' }],
            moderators: [{ displayName: 'ModPrime' }],
            chatters: { ChatterA: 5, ChatterB: 2 }
        };

        service = createCreditSuiteService({
            dataDir: tmpDir,
            onTransport: snap => transportEvents.push(snap),
            getVariablesState: () => mockVarsState,
            getVariableStatus: () => ({ stream: { title: 'Fictional Contributors' } }),
            getSessionData: () => mockSession
        });

        let baseUrl = '';
        const testAssetsDir = path.join(tmpDir, 'custom-overlay-assets');
        fs.mkdirSync(testAssetsDir, { recursive: true });
        exporter = createCreditSuiteExporter({
            exportsDir: service.exportsDir,
            assetsDir: testAssetsDir,
            getBaseUrl: () => baseUrl
        });

        const handleCreditSuiteRoutes = createCreditSuiteRoutes({
            creditSuiteService: service,
            creditSuiteExporter: exporter
        });

        const staticRouter = createStaticRouter({
            rootDir: path.resolve(__dirname, '..'),
            publicDir: path.resolve(__dirname, '../public'),
            dataDir: tmpDir
        });

        const mockAssets = [
            {
                id: 'font-arcade',
                kind: 'font',
                name: 'ArcadeCustomFont.woff2',
                family: 'ArcadeCustomFont',
                url: '/custom-overlay-assets/ArcadeCustomFont.woff2'
            }
        ];

        server = http.createServer(async (req, res) => {
            const url = new URL(req.url, 'http://127.0.0.1');
            if (await handleCreditSuiteRoutes(req, res, url, url.pathname)) return;
            if (url.pathname === '/api/variables') {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(mockVarsState));
                return;
            }
            if (url.pathname === '/api/custom-overlays/assets') {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(mockAssets));
                return;
            }
            if (staticRouter.handleRequest(req, res)) return;
            res.writeHead(404);
            res.end('Not found');
        });

        await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
        port = server.address().port;
        baseUrl = `http://127.0.0.1:${port}`;
    });

    after(async () => {
        if (server) await new Promise(resolve => server.close(resolve));
        if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('preserves global text effects, explicit local off overrides, legacy shadows and theme bindings', () => {
        const effects = { outlineEnabled: true, outlineWidth: 2, outlineColor: '#153050AA',
            shadowEnabled: true, shadowX: -3, shadowY: 6, shadowBlur: 9, shadowColor: '#00000080' };
        const project = compositeProject('text-effects-model');
        project.theme.textEffects = effects;
        project.variableBindings = { 'theme.textEffects.outlineWidth': '{{var.width}}' };
        project.blocks[0].style.textEffects = { ...effects, shadowEnabled: false };
        project.blocks[0].composite.elements[0].textShadow = true;
        project.blocks[0].composite.elements[1].textEffects = { outlineEnabled: false, shadowEnabled: false };
        const saved = service.upsertProject(project);
        assert.deepEqual(saved.theme.textEffects, effects);
        assert.equal(saved.blocks[0].style.textEffects.shadowEnabled, false);
        assert.equal(saved.blocks[0].composite.elements[0].textShadow, true);
        assert.equal(saved.blocks[0].composite.elements[0].textEffects, undefined);
        assert.equal(saved.blocks[0].composite.elements[1].textEffects.outlineEnabled, false);
        assert.deepEqual(engine.normalizeProject(JSON.parse(JSON.stringify(saved))), saved);
        assert.equal(engine.resolveProjectVariables(saved, () => '90').theme.textEffects.outlineWidth, 12);
        const theme = service.upsertTheme({ name: 'Fictional Outlined Theme', textEffects: effects,
            variableBindings: { 'textEffects.outlineColor': '{{var.brand.outline}}' } });
        assert.deepEqual(theme.textEffects, effects);
        assert.equal(theme.variableBindings['textEffects.outlineColor'], '{{var.brand.outline}}');
        assert.equal(engine.normalizeProject({}).theme.textEffects.shadowEnabled, false);
        assert.deepEqual(engine.normalizeTextEffects({ outlineWidth: -5, shadowBlur: 900, shadowX: -900 }),
            { outlineEnabled: false, outlineWidth: 0, outlineColor: '#000000FF',
                shadowEnabled: false, shadowX: -100, shadowY: 4, shadowBlur: 100, shadowColor: '#000000BF' });
    });

    it('renders inherited text effects in live/static output and edits their global controls without idle work', async t => {
        const activeProjectId = service.getState().activeProjectId;
        const originalVariables = mockVarsState.variables;
        mockVarsState.variables = [...originalVariables, { name: 'outline', type: 'number', value: 4 }];
        const project = compositeProject('text-effects-browser');
        project.theme.textEffects = { outlineEnabled: true, outlineWidth: 2, outlineColor: '#153050FF',
            shadowEnabled: true, shadowX: -3, shadowY: 6, shadowBlur: 9, shadowColor: '#00000080' };
        project.blocks[0].composite.elements[1].textEffects = { outlineEnabled: false, shadowEnabled: false };
        project.blocks[0].composite.elements[2].textShadow = true;
        project.tracks = [{ id: 'fx-track', layer: 'above', clips: [
            { id: 'fx-text', elementType: 'text', text: 'Fictional live caption', startSec: 0, durationSec: 30 },
            { id: 'fx-icon', elementType: 'icon', textShadow: true, startSec: 0, durationSec: 30 }
        ] }];
        service.upsertProject(project, { setActive: true });
        const browser = await require('puppeteer').launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
        try {
            const page = await browser.newPage(), errors = [];
            page.setDefaultTimeout(6000);
            page.on('pageerror', error => errors.push(error.message));
            await page.setViewport({ width: 1440, height: 1000 });
            await page.goto(`http://127.0.0.1:${port}/overlays/credit-suite.html?project=${project.id}&export=1`, { waitUntil: 'networkidle0' });
            await page.waitForFunction(() => window.__creditSuiteReady);
            await page.evaluate(() => window.__creditSuiteSeek(1));
            const styles = await page.evaluate(async () => {
                const read = selector => {
                    const style = getComputedStyle(document.querySelector(selector));
                    return { stroke: style.webkitTextStrokeWidth, color: style.webkitTextStrokeColor, shadow: style.textShadow, order: style.paintOrder };
                };
                const result = {
                    inherited: read('[data-composite-id="label"] .cs-composite-text'),
                    off: read('[data-composite-id="total"] .cs-composite-text'),
                    legacy: read('[data-composite-id="note"] .cs-composite-text'),
                    clip: read('[data-clip-id="fx-text"] .cs-clip-text-body'),
                    icon: read('[data-clip-id="fx-icon"] > i')
                };
                await window.__creditSuitePrepareStaticSheet();
                result.static = read('[data-composite-id="label"] .cs-composite-text');
                return result;
            });
            assert.equal(styles.inherited.stroke, '2px');
            assert.equal(styles.inherited.order, 'stroke');
            assert.match(styles.inherited.shadow, /-3px 6px 9px/);
            assert.equal(styles.off.stroke, '0px');
            assert.equal(styles.off.shadow, 'none');
            assert.match(styles.legacy.shadow, /0px 2px 6px/);
            assert.match(styles.icon.shadow, /0px 6px 24px/);
            assert.deepEqual(styles.clip, styles.inherited);
            assert.deepEqual(styles.static, styles.inherited);
            const perf = await page.evaluate(async raw => {
                const { createCreditSuiteRenderer } = await import('/js/credit-suite/credit-suite-renderer.js');
                const mount = document.createElement('div');
                document.body.append(mount);
                const renderer = createCreditSuiteRenderer(mount, { deterministic: true });
                const dense = JSON.parse(JSON.stringify(raw));
                dense.blocks[0].composite.elements = Array.from({ length: 64 }, (_, i) => ({
                    id: `effect-${i}`, type: 'text', text: `Fictional ${i}`, x: i % 8 * 12.5, y: Math.floor(i / 8) * 12.5,
                    width: 12.5, height: 12.5, fontSize: 24
                }));
                const samples = [];
                for (const enabled of [false, true]) {
                    dense.theme.textEffects.outlineEnabled = dense.theme.textEffects.shadowEnabled = enabled;
                    const start = window.performance.now();
                    renderer.setProject(dense); renderer.seek(1);
                    await new Promise(resolve => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve)));
                    samples.push(window.performance.now() - start);
                }
                const observer = new window.MutationObserver(() => {});
                observer.observe(mount, { attributes: true, childList: true, subtree: true, characterData: true });
                for (let i = 0; i < 10; i++) renderer.setVariables({});
                const mutations = observer.takeRecords().length;
                observer.disconnect(); renderer.destroy(); mount.remove();
                return { baselineMs: samples[0], effectsMs: samples[1], mutations };
            }, project);
            assert.equal(perf.mutations, 0, 'unchanged variables do no rendering work even with 64 outlined/shadowed elements');
            t.diagnostic(`Dense 64-element paused Chromium frame setup: ${JSON.stringify(perf)}; not an OBS/GPU profile.`);
            await page.goto(`http://127.0.0.1:${port}/tools/credit-suite.html`, { waitUntil: 'networkidle0' });
            await page.click('[data-cs-insp-tab="theme"]');
            await page.waitForSelector('[data-p="theme.headingFont"]');
            await page.click('.cs-text-effects summary');
            await page.$eval('[data-te="outlineWidth"]', input => { input.focus(); input.value = '3.5'; input.dispatchEvent(new Event('input', { bubbles: true })); });
            await page.$eval('[data-te="shadowColor"][type="text"]', input => { window.__effectColorNode = input; input.focus(); input.value = '#20304099'; input.dispatchEvent(new Event('input', { bubbles: true })); });
            assert.equal(await page.evaluate(() => window.__effectColorNode === document.querySelector('[data-te="shadowColor"][type="text"]')), true, 'color editing must preserve the mounted picker/input');
            await page.click('[data-te="outlineWidth"] + .cs-variable-pick');
            await page.waitForSelector('#sp-picker[open] [data-token="var.outline"]');
            await page.click('#sp-picker [data-token="var.outline"]');
            await page.waitForFunction(() => document.querySelector('[data-te="outlineWidth"]')?.disabled);
            await page.select('[data-p="theme.headingWeight"]', '400');
            await page.click('#cs-btn-save');
            await page.waitForFunction(() => document.querySelector('#cs-dirty-pill')?.textContent.toLowerCase().includes('saved'));
            const saved = service.getProject(project.id);
            assert.equal(saved.theme.textEffects.outlineWidth, 3.5);
            assert.equal(saved.theme.textEffects.shadowColor, '#20304099');
            assert.equal(saved.variableBindings['theme.textEffects.outlineWidth'], '{{var.outline}}');
            assert.equal(saved.theme.headingWeight, '400');
            await page.reload({ waitUntil: 'networkidle0' });
            assert.equal(await page.$eval('[data-te="outlineWidth"]', input => input.value), '4');
            await page.click('[data-cs-insp-tab="selected"]');
            await page.click('[data-b-subtab="style"]');
            await page.click('.cs-text-effects summary');
            await page.select('[data-text-effects-mode]', 'custom');
            assert.equal(await page.$eval('[data-te="outlineWidth"]', input => input.value), '4', 'custom starts from the resolved inherited look');
            await page.click('[data-te="outlineEnabled"]');
            await page.click('[data-te="shadowEnabled"]');
            assert.equal(await page.$eval('[data-composite-id="label"] .cs-composite-text', node => getComputedStyle(node).textShadow), 'none');
            await page.select('[data-text-effects-mode]', 'inherit');
            assert.equal(await page.$eval('[data-composite-id="label"] .cs-composite-text', node => getComputedStyle(node).webkitTextStrokeWidth), '4px');
            await page.setViewport({ width: 800, height: 600 });
            await page.click('[data-cs-insp-tab="theme"]');
            await page.waitForSelector('[data-p="theme.headingFont"]');
            await page.click('.cs-text-effects summary');
            assert.equal(await page.$eval('[data-te="outlineWidth"]', input => input.value), '4', 'global controls remain usable in the stacked tablet layout');
            assert.deepEqual(errors, []);
        } finally {
            mockVarsState.variables = originalVariables;
            service.setActiveProject(activeProjectId);
            await browser.close();
        }
    });

    it('edits composite card alignment, distribution, group dragging, common styles and whole-card placement', async () => {
        const activeProjectId = service.getState().activeProjectId;
        const project = compositeProject('composite-arrange');
        project.blocks[0].composite.elements = [
            { id: 'one', name: 'First Label', type: 'text', text: 'First', x: 5, y: 10, width: 10, height: 10, fontSize: 24 },
            { id: 'two', name: 'Second Label', type: 'text', text: 'Second', x: 35, y: 40, width: 10, height: 10, fontSize: 30 },
            { id: 'three', name: 'Third Label', type: 'text', text: 'Third', x: 80, y: 75, width: 10, height: 10, fontSize: 36 },
            { id: 'hidden', name: 'Hidden Label', type: 'text', text: 'Hidden', x: 20, y: 20, width: 10, height: 10, fontSize: 24, enabled: false }
        ];
        service.upsertProject(project, { setActive: true });
        const browser = await require('puppeteer').launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
        try {
            const page = await browser.newPage(), errors = [];
            page.setDefaultTimeout(6000);
            page.on('pageerror', error => errors.push(error.message));
            await page.setViewport({ width: 1440, height: 1000 });
            await page.goto(`http://127.0.0.1:${port}/tools/credit-suite.html`, { waitUntil: 'networkidle0' });
            await page.click('.cs-block-row[data-block-id="campaign"]');
            await page.click('[data-b-subtab="content"]');
            await page.click('#cs-outliner-tab-layers');
            await page.click('[data-composite-multiselect="two"]');
            await page.click('[data-composite-multiselect="three"]');
            await page.click('[data-composite-tab="layout"]');
            await page.click('[data-composite-align="left"]');
            const positions = () => page.$$eval('.cs-composite-element', nodes => nodes.map(node => parseFloat(node.style.left)));
            assert.deepEqual(await positions(), [5, 5, 5]);
            await page.click('#cs-btn-undo');
            assert.deepEqual(await positions(), [5, 35, 80]);
            await page.click('[data-composite-distribute="h"]');
            assert.deepEqual(await positions(), [5, 42.5, 80]);
            await page.select('[data-composite-align-target]', 'canvas');
            await page.click('[data-composite-align="center"]');
            assert.deepEqual(await positions(), [45, 45, 45]);
            await page.click('#cs-btn-undo');
            const before = await positions();
            await page.click('[data-composite-multiselect="hidden"]');
            const box = await (await page.$('[data-composite-id="one"]')).boundingBox();
            await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
            await page.mouse.down();
            await page.mouse.move(box.x + box.width / 2 + 12, box.y + box.height / 2 + 8, { steps: 3 });
            await page.mouse.up();
            const after = await positions();
            assert.ok(after[0] > before[0]);
            assert.ok(after.every((value, i) => Math.abs(value - before[i] - (after[0] - before[0])) < 0.001), 'group drag preserves relative offsets');
            await page.click('#cs-btn-save');
            await page.waitForFunction(() => document.querySelector('#cs-dirty-pill')?.textContent.toLowerCase().includes('saved'));
            const hidden = service.getProject(project.id).blocks[0].composite.elements.find(element => element.id === 'hidden');
            assert.ok(Math.abs(hidden.x - 20 - (after[0] - before[0])) < 0.001, 'selected hidden layers move with the group without requiring a DOM node');
            await page.click('#cs-btn-undo');
            assert.deepEqual(await positions(), before);
            const cancelBox = await (await page.$('[data-composite-id="one"]')).boundingBox();
            await page.mouse.move(cancelBox.x + cancelBox.width / 2, cancelBox.y + cancelBox.height / 2);
            await page.mouse.down();
            await page.mouse.move(cancelBox.x + cancelBox.width / 2 + 10, cancelBox.y + cancelBox.height / 2 + 6);
            await page.evaluate(() => window.dispatchEvent(new window.PointerEvent('pointercancel', { pointerId: 1 })));
            await page.mouse.up();
            assert.deepEqual(await positions(), before, 'cancelling a group drag commits nothing');
            await page.click('[data-composite-tab="style"]');
            assert.equal(await page.$eval('[data-ce="fontSize"]', input => input.placeholder), 'Mixed');
            assert.equal(await page.$('[data-ce="fontSize"] + .cs-variable-pick'), null, 'bulk changes must not bind only one selected element');
            await page.$eval('[data-ce="fontSize"]', input => { input.focus(); input.value = '42'; input.dispatchEvent(new Event('input', { bubbles: true })); });
            await page.$eval('[data-composite-canvas="cardWidth"]', input => { input.closest('details').open = true; input.focus(); input.value = '50'; input.dispatchEvent(new Event('input', { bubbles: true })); });
            await page.select('[data-composite-canvas="cardAlignX"]', 'right');
            await page.select('[data-composite-canvas="cardAlignY"]', 'bottom');
            const placement = await page.$eval('[data-block-id="campaign"].cs-block', block => {
                const card = block.querySelector('.cs-block-inner'), parent = block.closest('.cs-card-layer');
                const bounds = card.getBoundingClientRect(), outer = block.getBoundingClientRect(), area = parent.getBoundingClientRect();
                const style = getComputedStyle(block), scale = outer.width / block.offsetWidth;
                return { width: card.style.width, right: card.style.marginRight, vertical: parent.style.alignItems,
                    actualRightAligned: Math.abs(bounds.right - (outer.right - parseFloat(style.paddingRight) * scale)) < 1,
                    actualWidth: Math.abs(bounds.width - (outer.width - (parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)) * scale) / 2) < 1,
                    belowMiddle: bounds.top > area.top + area.height * 0.4 };
            });
            assert.deepEqual(placement, { width: '50%', right: '0px', vertical: 'flex-end', actualRightAligned: true, actualWidth: true, belowMiddle: true });
            await page.click('#cs-insp-dup-block');
            await page.click('#cs-outliner-tab-blocks');
            await page.click('.cs-block-row:not([data-block-id="campaign"])');
            await page.click('#cs-outliner-tab-layers');
            assert.equal(await page.$$eval('[data-composite-multiselect]:checked', inputs => inputs.length), 1, 'selection does not leak to a different card with identical child IDs');
            await page.click('#cs-outliner-tab-blocks');
            await page.click('.cs-block-row[data-block-id="campaign"]');
            await page.click('#cs-btn-save');
            await page.waitForFunction(() => document.querySelector('#cs-dirty-pill')?.textContent.toLowerCase().includes('saved'));
            const saved = service.getProject(project.id);
            assert.ok(saved.blocks[0].composite.elements.every(element => element.fontSize === 42));
            assert.equal(saved.blocks[0].composite.cardAlignY, 'bottom');
            await page.reload({ waitUntil: 'networkidle0' });
            assert.equal(await page.$eval('[data-composite-tab="style"]', button => button.getAttribute('aria-selected')), 'true');
            await page.setViewport({ width: 390, height: 844 });
            assert.equal(await page.$eval('[data-composite-editor]', editor => editor.scrollWidth <= editor.clientWidth + 1), true, 'composite controls stay within narrow inspectors');
            assert.deepEqual(errors, []);
        } finally {
            service.setActiveProject(activeProjectId);
            await browser.close();
        }
    });

    it('normalizes composite card layers, preserves child bindings and exports their visible text', () => {
        const input = compositeProject();
        const card = input.blocks[0];
        card.composite.variableBindings = { canvasHeight: '{{var.height}}' };
        card.composite.elements[0].variableBindings = { fontSize: '{{var.size}}', id: '{{var.identity}}', '__proto__.polluted': '{{var.bad}}' };
        card.composite.elements[1].numberAnim = { enabled: true, mode: 'flip', durationMs: 200 };
        card.composite.elements.push({ id: 'total', type: 'unknown', x: 95, y: 99, width: 800, height: -2, mediaUrl: 'javascript:alert(1)' });
        const saved = service.upsertProject(input);
        const normalized = saved.blocks[0];
        assert.equal(normalized.type, 'composite');
        assert.equal(normalized.presentation, 'card');
        assert.equal(normalized.composite.elements[1].numberAnim.mode, 'flip');
        assert.deepEqual(normalized.composite.elements[0].variableBindings, { fontSize: '{{var.size}}' });
        assert.deepEqual(normalized.composite.variableBindings, { canvasHeight: '{{var.height}}' });
        const last = normalized.composite.elements.at(-1);
        assert.notEqual(last.id, 'total');
        assert.equal(last.type, 'text');
        assert.equal(last.width, 5);
        assert.equal(last.height, 1);
        assert.equal(last.mediaUrl, '');
        assert.equal(new Set(normalized.composite.elements.map(e => e.id)).size, normalized.composite.elements.length);
        const resolved = engine.resolveProjectVariables(saved, expression => ({
            '{{var.campaign.amount|number:2:comma:%24:}}': '$1,250.00', '{{var.size}}': '72', '{{var.height}}': '600'
        })[expression] ?? expression);
        assert.equal(resolved.blocks[0].composite.canvasHeight, 600);
        assert.equal(resolved.blocks[0].composite.elements[0].fontSize, 72);
        const text = engine.getBlockPlainText(resolved.blocks[0]);
        assert.match(text, /\$1,250\.00/);
        assert.match(text, /SEE YOU NEXT TIME/);
        assert.doesNotMatch(text, /Internal Card Name|NOT BROADCAST/);
        assert.match(engine.generateSrt(resolved), /\$1,250\.00/);
        assert.deepEqual(engine.normalizeProject(JSON.parse(JSON.stringify(saved))), saved);
        const bounded = engine.normalizeBlock({ type: 'composite', composite: { elements: Array.from({ length: 100 }, () => ({ id: 'same' })) } });
        assert.equal(bounded.composite.elements.length, 64);
        assert.equal(new Set(bounded.composite.elements.map(e => e.id)).size, 64);
    });

    it('edits composite card elements, variables, independent typography, dragging and undo in the Studio', async () => {
        const original = mockVarsState.variables;
        const activeProjectId = service.getState().activeProjectId;
        mockVarsState.variables = [...original,
            { name: 'amount', group: 'Campaign', type: 'number', value: 1250 },
            { name: 'size', type: 'number', value: 76 }
        ];
        const project = service.upsertProject(compositeProject('composite-editor'), { setActive: true });
        const puppeteer = require('puppeteer');
        const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
        try {
            const page = await browser.newPage(), errors = [];
            page.setDefaultTimeout(6000);
            page.on('pageerror', error => errors.push(error.message));
            await page.setViewport({ width: 1440, height: 900 });
            await page.goto(`http://127.0.0.1:${port}/tools/credit-suite.html`, { waitUntil: 'networkidle0' });
            await page.click('.cs-block-row[data-block-id="campaign"]');
            await page.click('[data-b-subtab="content"]');
            await page.waitForSelector('[data-composite-editor]');
            await page.click('#cs-outliner-tab-layers');
            assert.equal(await page.$$eval('.cs-composite-row', rows => rows.length), 7);
            assert.equal(await page.$eval('[data-composite-id="total"] .cs-composite-text', node => node.textContent), '$1,250.00');
            assert.equal(await page.$eval('[data-composite-id="label"]', node => getComputedStyle(node).fontWeight), '400');
            assert.equal(await page.$('[data-composite-id="hidden"]'), null);
            await page.click('[data-composite-select="total"]');
            await page.click('[data-composite-tab="style"]');
            await page.$eval('[data-ce="fontSize"]', input => { input.value = '88'; input.dispatchEvent(new Event('input', { bubbles: true })); });
            await page.click('[data-ce="fontSize"] + .cs-variable-pick');
            await page.waitForSelector('#sp-picker[open] [data-token="var.size"]');
            await page.click('#sp-picker [data-token="var.size"]');
            await page.waitForFunction(() => document.querySelector('[data-ce="fontSize"]')?.disabled);
            await page.click('[data-composite-duplicate]');
            await page.waitForFunction(() => document.querySelectorAll('.cs-composite-row').length === 8);
            await page.click('#cs-btn-undo');
            await page.waitForFunction(() => document.querySelectorAll('.cs-composite-row').length === 7);
            await page.click('#cs-btn-redo');
            await page.waitForFunction(() => document.querySelectorAll('.cs-composite-row').length === 8);
            await page.$$eval('[data-composite-select]', buttons => buttons.find(button => button.textContent.includes('copy')).click());
            await page.click('[data-composite-delete]');
            await page.waitForFunction(() => document.querySelectorAll('.cs-composite-row').length === 7);
            await page.select('[data-composite-type]', 'text');
            await page.click('[data-composite-add]');
            await page.waitForFunction(() => document.querySelector('[data-ce="text"]')?.value === 'Your text');
            await page.click('[data-composite-delete]');
            await page.click('[data-composite-select="label"]');
            const target = await page.$('[data-composite-id="label"]');
            const box = await target.boundingBox();
            await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
            await page.mouse.down();
            await page.mouse.move(box.x + box.width / 2 + 20, box.y + box.height / 2 + 15, { steps: 4 });
            await page.mouse.up();
            const resized = await page.$('[data-composite-id="label"] .cs-composite-resize');
            const corner = await resized.boundingBox();
            await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2);
            await page.mouse.down();
            await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2 + 12, { steps: 3 });
            await page.mouse.up();
            await page.$eval('.cs-composite-layers', node => node.scrollIntoView({ block: 'center' }));
            const firstGrip = await page.$('[data-element-row="label"] .cs-grip'), secondGrip = await page.$('[data-element-row="total"] .cs-grip');
            const firstBox = await firstGrip.boundingBox(), secondBox = await secondGrip.boundingBox();
            await page.mouse.move(firstBox.x + 5, firstBox.y + 5);
            await page.mouse.down();
            await page.mouse.move(firstBox.x + 5, firstBox.y + 12, { steps: 3 });
            await new Promise(resolve => setTimeout(resolve, 100));
            await page.mouse.move(secondBox.x + 5, secondBox.y + secondBox.height + 5, { steps: 8 });
            await page.mouse.up();
            await page.waitForFunction(() => document.querySelector('.cs-composite-row')?.dataset.elementRow === 'total');
            await page.click('#cs-btn-save');
            await page.waitForFunction(() => document.querySelector('#cs-dirty-pill')?.textContent.toLowerCase().includes('saved'));
            const saved = service.getProject(project.id).blocks[0].composite;
            assert.ok(saved.elements.find(e => e.id === 'label').x > 25, 'stage dragging changes the selected child rather than the parent card');
            assert.ok(saved.elements.find(e => e.id === 'label').height > 12, 'the selected element can be resized independently');
            assert.equal(saved.elements[0].id, 'total', 'grip dragging changes layer order');
            assert.equal(saved.elements.find(e => e.id === 'total').fontSize, 88, 'literal font size remains the bound setting fallback');
            assert.equal(saved.elements.find(e => e.id === 'total').variableBindings.fontSize, '{{var.size}}');
            await page.click('[data-cs-main-view="content"]');
            await page.$eval('[data-cr-element="note"]', input => { input.value = 'Fictional community, thank you.'; input.dispatchEvent(new Event('input', { bubbles: true })); });
            await page.click('#cs-btn-save');
            await page.waitForFunction(() => document.querySelector('#cs-dirty-pill')?.textContent.toLowerCase().includes('saved'));
            assert.equal(service.getProject(project.id).blocks[0].composite.elements.find(e => e.id === 'note').text, 'Fictional community, thank you.');
            await page.reload({ waitUntil: 'networkidle0' });
            assert.equal(await page.$eval('[data-cr-element="note"]', input => input.value), 'Fictional community, thank you.');
            await page.click('[data-cs-main-view="studio"]');
            await page.click('#cs-outliner-tab-blocks');
            await page.click('#cs-btn-add-block-toggle');
            await page.click('[data-add-block="composite"]');
            await page.waitForFunction(() => document.querySelectorAll('.cs-block-row').length === 2);
            await page.click('#cs-outliner-tab-layers');
            assert.equal(await page.$$eval('.cs-composite-row', rows => rows.length), 3, 'the Add menu creates a native composite with a ready-to-edit starter');
            const apiPage = await browser.newPage();
            apiPage.on('pageerror', error => errors.push(error.message));
            await apiPage.goto(`http://127.0.0.1:${port}/api.html`, { waitUntil: 'networkidle0' });
            assert.ok(await apiPage.evaluate(() => document.body.textContent.includes('Save a composite credit card')));
            assert.deepEqual(errors, []);
        } finally {
            mockVarsState.variables = original;
            service.setActiveProject(activeProjectId);
            await browser.close();
        }
    });

    it('respects composite font sizes with compact line heights, padding and animated currency', async () => {
        const project = compositeProject('composite-font-sizing');
        project.blocks[0].composite.elements = [{
            id: 'total', type: 'number', text: '$1,234.56', x: 10, y: 10, width: 80, height: 60,
            fontSize: 200, fontFamily: 'Arial', lineHeight: 0.8, padding: 16,
            numberAnim: { enabled: true, mode: 'odometer', durationMs: 200, animateOnLoad: true, flashOnChange: false, scalePulse: false }
        }];
        service.upsertProject(project);
        const puppeteer = require('puppeteer');
        const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
        try {
            const page = await browser.newPage(), errors = [];
            page.on('pageerror', error => errors.push(error.message));
            await page.goto(`http://127.0.0.1:${port}/overlays/credit-suite.html?project=${project.id}&export=1`, { waitUntil: 'networkidle0' });
            await page.waitForFunction(() => window.__creditSuiteReady);
            const result = await page.evaluate(async project => {
                const { createCreditSuiteRenderer } = await import('/js/credit-suite/credit-suite-renderer.js');
                const mount = document.createElement('div');
                document.body.append(mount);
                const renderer = createCreditSuiteRenderer(mount);
                const sample = () => {
                    const host = mount.querySelector('.cs-composite-text');
                    return {
                        actual: parseFloat(getComputedStyle(host).fontSize),
                        expected: project.blocks[0].composite.elements[0].fontSize * mount.querySelector('.cs-composite-canvas').clientWidth / 1200,
                        contained: host.scrollHeight <= host.parentElement.clientHeight + 1
                    };
                };
                const sizes = [];
                for (const size of [100, 200]) {
                    project.blocks[0].composite.elements[0].fontSize = size;
                    renderer.setProject(project);
                    renderer.seek(1);
                    sizes.push(sample());
                    renderer.play();
                    await new Promise(resolve => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve)));
                    document.fonts.dispatchEvent(new Event('loadingdone'));
                    sizes.push(sample());
                    renderer.pause();
                }
                project.blocks[0].composite.elements[0].height = 12;
                renderer.setProject(project);
                renderer.seek(1);
                const constrained = sample();
                project.blocks[0].composite.elements[0].height = 60;
                renderer.setProject(project);
                renderer.seek(1);
                sizes.push(sample());
                renderer.destroy();
                mount.remove();
                return { sizes, constrained };
            }, project);
            for (const size of result.sizes) {
                assert.ok(Math.abs(size.actual - size.expected) < 0.1, `requested font must be retained when the element has room: ${JSON.stringify(size)}`);
                assert.equal(size.contained, true);
            }
            assert.ok(result.constrained.actual < result.constrained.expected, 'shrink still reduces text that exceeds the actual element bounds');
            assert.equal(result.constrained.contained, true);
            assert.deepEqual(errors, []);
        } finally {
            await browser.close();
        }
    });

    it('renders responsive composite layers and per-element numbers without rebuilding unchanged siblings or idle work', async t => {
        const original = mockVarsState.variables;
        mockVarsState.variables = [...original, { name: 'amount', group: 'Campaign', type: 'number', value: 1250 }];
        const project = compositeProject('composite-render');
        project.theme.textEffects = { outlineEnabled: true, outlineWidth: 1, outlineColor: '#000000FF',
            shadowEnabled: true, shadowX: 0, shadowY: 2, shadowBlur: 6, shadowColor: '#000000CC' };
        const puppeteer = require('puppeteer');
        const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
        try {
            const page = await browser.newPage(), errors = [];
            page.on('pageerror', error => errors.push(error.message));
            service.upsertProject(project);
            await page.goto(`http://127.0.0.1:${port}/overlays/credit-suite.html?project=${project.id}&export=1`, { waitUntil: 'networkidle0' });
            await page.waitForFunction(() => window.__creditSuiteReady);
            await page.waitForFunction(() => document.querySelector('[data-composite-id="logo"] img')?.naturalWidth === 100);
            const result = await page.evaluate(async project => {
                const { createCreditSuiteRenderer } = await import('/js/credit-suite/credit-suite-renderer.js');
                let amount = 1250;
                const mount = document.createElement('div');
                document.body.append(mount);
                const renderer = createCreditSuiteRenderer(mount, { resolveVariable: value => value.includes('campaign.amount') ? `$${amount.toFixed(2)}` : value });
                renderer.setProject(project);
                renderer.seek(1);
                const label = mount.querySelector('[data-composite-id="label"]'), image = mount.querySelector('[data-composite-id="logo"] img');
                const observer = new window.MutationObserver(() => {});
                observer.observe(mount, { childList: true, subtree: true, attributes: true, characterData: true });
                renderer.setVariables({ unused: 1 });
                const idleMutations = observer.takeRecords().length;
                const started = window.performance.now();
                for (let i = 0; i < 10; i++) { amount++; renderer.setVariables({}); }
                const patchMs = window.performance.now() - started;
                const retainedLabel = label === mount.querySelector('[data-composite-id="label"]');
                const retainedImage = image === mount.querySelector('[data-composite-id="logo"] img');
                const total = mount.querySelector('[data-composite-id="total"] .cs-composite-text').textContent;
                const sizes = [];
                for (const [width, height] of [[1280, 720], [1920, 1080], [3840, 2160], [720, 1280]]) {
                    const variant = JSON.parse(JSON.stringify(project));
                    variant.canvas.width = width; variant.canvas.height = height;
                    variant.theme.maxColumnWidth = width;
                    renderer.setProject(variant);
                    renderer.seek(1);
                    const canvas = mount.querySelector('.cs-composite-canvas');
                    const text = mount.querySelector('[data-composite-id="label"]');
                    sizes.push({ width, canvasWidth: canvas.clientWidth, ratio: canvas.clientWidth / canvas.clientHeight,
                        left: text.offsetLeft / canvas.clientWidth, font: parseFloat(getComputedStyle(text).fontSize) / canvas.clientWidth });
                }
                const dense = JSON.parse(JSON.stringify(project));
                dense.blocks[0].composite.elements = Array.from({ length: 64 }, (_, i) => ({
                    id: `dense-${i}`, type: 'text', text: `Fictional ${i}`, x: (i % 8) * 12.5, y: Math.floor(i / 8) * 12.5, width: 12.5, height: 12.5, fontSize: 32
                }));
                renderer.setProject(dense);
                renderer.seek(1);
                const denseCount = mount.querySelectorAll('.cs-composite-element').length;
                const fitting = JSON.parse(JSON.stringify(project));
                fitting.blocks[0].composite.elements[0].fontSize = 160;
                fitting.blocks[0].composite.elements[0].text = 'Fictional supporters across the community. '.repeat(3);
                renderer.setProject(fitting);
                renderer.seek(1);
                let fitHost = mount.querySelector('[data-composite-id="label"] .cs-composite-text');
                const fittingText = {
                    reduced: parseFloat(getComputedStyle(fitHost).fontSize) < parseFloat(getComputedStyle(fitHost.parentElement).fontSize),
                    contained: fitHost.scrollHeight <= fitHost.parentElement.clientHeight + 1
                };
                fitting.blocks[0].composite.elements[0].textFit = 'wrap';
                renderer.setProject(fitting);
                renderer.seek(1);
                fitHost = mount.querySelector('[data-composite-id="label"] .cs-composite-text');
                fittingText.wrapPreservesSize = getComputedStyle(fitHost).fontSize === getComputedStyle(fitHost.parentElement).fontSize;
                const animated = JSON.parse(JSON.stringify(project));
                animated.theme.numberAnim = { enabled: true, mode: 'count', durationMs: 150, flashOnChange: false, scalePulse: false };
                animated.blocks[0].composite.elements[0].text = 'Fictional 2026';
                animated.blocks[0].composite.elements[0].numberAnim = { enabled: false };
                animated.blocks[0].composite.elements[1].numberAnim = { enabled: true, mode: 'flip', durationMs: 150, decimals: '2', thousandsSep: 'comma', flashOnChange: false, scalePulse: false };
                animated.blocks[0].composite.elements[2].text = '{{var.campaign.amount}}';
                renderer.setProject(animated);
                renderer.seek(1);
                renderer.play();
                amount = 2500;
                renderer.setVariables({});
                await new Promise(resolve => setTimeout(resolve, 200));
                const totalHost = mount.querySelector('[data-composite-id="total"] .cs-composite-text');
                const animation = {
                    totalActive: Boolean(totalHost._numAnimState),
                    inheritedActive: Boolean(mount.querySelector('[data-composite-id="note"] .cs-composite-text')._numAnimState),
                    disabledActive: Boolean(mount.querySelector('[data-composite-id="label"] [data-sp-num-anim]')),
                    target: totalHost._numAnimState?.targetValue
                };
                renderer.pause();
                animation.settledText = totalHost.textContent;
                animation.cleaned = !totalHost._numAnimState;
                observer.disconnect();
                renderer.destroy();
                mount.remove();
                return { idleMutations, patchMs, retainedLabel, retainedImage, total, sizes, denseCount, animation, fittingText };
            }, project);
            assert.equal(result.idleMutations, 0);
            assert.equal(result.retainedLabel, true);
            assert.equal(result.retainedImage, true);
            assert.equal(result.total, '$1260.00');
            assert.equal(result.denseCount, 64);
            assert.deepEqual(result.fittingText, { reduced: true, contained: true, wrapPreservesSize: true });
            assert.deepEqual(result.animation, { totalActive: true, inheritedActive: true, disabledActive: false, target: 2500, settledText: '$2,500.00', cleaned: true });
            for (const size of result.sizes) {
                assert.ok(size.canvasWidth > 0 && size.canvasWidth <= size.width);
                assert.ok(Math.abs(size.ratio - 1200 / 540) < 0.02);
                assert.ok(Math.abs(size.left - 0.25) < 0.01);
                assert.ok(Math.abs(size.font - 32 / 1200) < 0.001);
            }
            t.diagnostic(`Composite: ten live single-element patches ${result.patchMs.toFixed(1)} ms; unchanged label/image retained; 64-element bound verified.`);
            await page.evaluate(() => window.__creditSuiteSeek(1));
            const staticInfo = await page.evaluate(() => window.__creditSuitePrepareStaticBlock('campaign'));
            assert.ok(staticInfo && staticInfo.width > 0 && staticInfo.height > 0);
            assert.equal(await page.$('.cs-composite-resize'), null, 'production/export overlays never contain editing handles');
            for (const format of ['full-png', ...(exporter.getCapabilities().ffmpeg.available ? ['mp4'] : [])]) {
                const start = await requestRaw(port, 'POST', '/api/credit-suite/export', {
                    projectId: project.id, format, width: 640, height: 360, fps: 6, durationSec: 0.5, transparent: format === 'full-png', includeAudio: false
                });
                assert.equal(start.status, 202);
                let job = start.body.job;
                const deadline = Date.now() + 30000;
                while (Date.now() < deadline && ['queued', 'running'].includes(job.status)) {
                    await new Promise(resolve => setTimeout(resolve, 100));
                    job = (await requestRaw(port, 'GET', `/api/credit-suite/export/${job.id}`)).body.job;
                }
                assert.equal(job.status, 'done', `Composite ${format}: ${job.error || job.phase}`);
                const download = await requestRaw(port, 'GET', job.downloadUrl);
                assert.equal(download.status, 200);
                assert.ok(download.buffer.length > 1000);
                if (format === 'full-png') {
                    const painted = await page.evaluate(async base64 => {
                        const image = document.createElement('img');
                        image.src = `data:image/png;base64,${base64}`;
                        await image.decode();
                        const canvas = document.createElement('canvas');
                        canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
                        const context = canvas.getContext('2d');
                        context.drawImage(image, 0, 0);
                        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
                        let visible = 0, blue = 0;
                        for (let i = 0; i < pixels.length; i += 4) {
                            if (pixels[i + 3] > 0) visible++;
                            if (pixels[i + 3] > 100 && pixels[i + 2] > pixels[i] + 30) blue++;
                        }
                        return { visible, blue };
                    }, download.buffer.toString('base64'));
                    assert.ok(painted.visible > 1000 && painted.blue > 100, 'the exported PNG visibly includes composite text, logo and panel pixels');
                }
            }
            assert.deepEqual(errors, []);
        } finally {
            mockVarsState.variables = original;
            await browser.close();
        }
    });

    it('lets Stacked Section select two to four columns for a newline-delimited variable', async () => {
        const original = mockVarsState.variables;
        const activeProjectId = service.getState().activeProjectId;
        const names = ['Fictional Alpha', 'Fictional Bravo', 'Fictional Charlie', 'Fictional Delta', 'Fictional Echo', 'Fictional Foxtrot'];
        mockVarsState.variables = [...original, { name: 'people_group', type: 'text', value: names.join('\n') }];
        const project = service.upsertProject({
            id: 'section-columns', name: 'Fictional Stacked Section',
            theme: { headingFont: 'Arial', contentFont: 'Arial' },
            timing: { autoplay: false, leadInSec: 0, leadOutSec: 0 },
            blocks: [{ id: 'people', type: 'section', presentation: 'card', title: 'Fictional People', content: '{{var.people_group}}', columns: 1, duration: 10, transitionIn: 'none', transitionOut: 'none' }]
        }, { setActive: true });
        const browser = await require('puppeteer').launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
        try {
            const page = await browser.newPage(), errors = [];
            page.on('pageerror', error => errors.push(error.message));
            await page.setViewport({ width: 1440, height: 900 });
            await page.goto(`http://127.0.0.1:${port}/tools/credit-suite.html`, { waitUntil: 'networkidle0' });
            await page.click('.cs-block-row[data-block-id="people"]');
            await page.click('[data-b-subtab="content"]');
            for (const columns of [2, 3, 4]) {
                await page.select('[data-b-num="columns"]', String(columns));
                assert.equal(await page.$eval('[data-b-num="columns"]', select => select.value), String(columns), 'the Columns dropdown must not reset after selection');
                const rendered = await page.$eval('.cs-block[data-block-id="people"] .cs-roster-grid', grid => ({
                    columns: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
                    lines: [...grid.querySelectorAll('.cs-name-fit-text')].map(node => node.textContent)
                }));
                assert.equal(rendered.columns, columns);
                assert.deepEqual(rendered.lines, names);
            }
            await page.click('#cs-btn-save');
            await page.waitForFunction(() => document.getElementById('cs-dirty-pill')?.textContent.toLowerCase().includes('saved'));
            assert.equal(service.getProject(project.id).blocks[0].columns, 4);
            assert.equal(service.getProject(project.id).blocks[0].content, '{{var.people_group}}');
            await page.reload({ waitUntil: 'networkidle0' });
            await page.click('.cs-block-row[data-block-id="people"]');
            assert.equal(await page.$eval('[data-b-num="columns"]', select => select.value), '4');
            assert.deepEqual(errors, []);
        } finally {
            mockVarsState.variables = original;
            service.setActiveProject(activeProjectId);
            await browser.close();
        }
    });

    it('solves mixed Card + Crawl timelines in both speed and exact-duration modes', () => {
        const proj = engine.buildDefaultProjects()[0];
        const solvedSpeed = engine.solveTimeline(proj);
        assert.ok(solvedSpeed.segments.length >= 3, 'default project mixes opening card, crawl run, and ending card');
        assert.ok(solvedSpeed.totalDurationSec > 10);
        assert.ok(solvedSpeed.markers.some(m => m.name === 'Cast & Crew'));

        // Exact duration mode hits targetDurationSec accurately
        const exactProj = engine.normalizeProject({
            ...proj,
            timing: { ...proj.timing, mode: 'duration', targetDurationSec: 40 }
        });
        const solvedDur = engine.solveTimeline(exactProj);
        assert.ok(Math.abs(solvedDur.sequenceEndSec - 40) < 0.05, `expected ~40s, got ${solvedDur.sequenceEndSec}`);
    });

    it('auto-places sections per-column without sideways glide (and supports optional glide mode)', () => {
        // 1. Default per-section mode: block overlapping left-side clip is placed in 'right' column,
        // and the next section after side media disappears is automatically placed 'center' with vertical clearance
        const perSecProj = engine.normalizeProject({
            id: 'reflow-per-section',
            name: 'Per-Section Reflow Test',
            timing: { mode: 'speed', speedPxPerSec: 100, leadInSec: 0, leadOutSec: 0 },
            theme: { autoReflow: { enabled: true, mode: 'per-section', splitRatio: 50, gapPx: 40 } },
            blocks: [
                { id: 'b-side', type: 'section', presentation: 'crawl', title: 'Cast', content: 'A\nB\nC\nD\nE' },
                { id: 'b-next', type: 'section', presentation: 'crawl', title: 'Thanks', content: 'X\nY\nZ' }
            ],
            tracks: [
                {
                    id: 't-side',
                    name: 'Side',
                    layer: 'side',
                    visible: true,
                    clips: [
                        {
                            id: 'left-vid',
                            elementType: 'video',
                            timingMode: 'block',
                            anchorBlockId: 'b-side',
                            anchorSpanBlocks: 1,
                            x: 4,
                            y: 15,
                            width: 40,
                            height: 70,
                            pushCredits: 'auto'
                        }
                    ]
                }
            ]
        });

        const solvedPerSec = engine.solveTimeline(perSecProj);
        assert.equal(solvedPerSec.blockTimings['b-side'].zone, 'right', 'block alongside left clip is born in right column');
        assert.equal(solvedPerSec.blockTimings['b-next'].zone, 'center', 'next section after side clip returns cleanly to center');
        assert.ok(solvedPerSec.blockTimings['b-next'].clearanceTopPx > 0, 'auto-clearance prevents centered section from colliding with fading side clip');
        const midFrame = engine.evaluateFrame(solvedPerSec.blockTimings['b-side'].centerSec, solvedPerSec, perSecProj);
        assert.equal(midFrame.reflow.centerXPercent, 50, 'no jarring horizontal container shift in per-section mode');

        // 2. Optional smooth glide mode
        const glideProj = engine.normalizeProject({
            id: 'reflow-glide',
            name: 'Glide Reflow Test',
            timing: { mode: 'speed', speedPxPerSec: 100, leadInSec: 0, leadOutSec: 0 },
            theme: { autoReflow: { enabled: true, mode: 'glide', transitionSec: 1.0, splitRatio: 50, gapPx: 40 } },
            blocks: [
                { id: 'b1', type: 'section', presentation: 'crawl', title: 'Crew', content: 'A\nB\nC\nD\nE\nF\nG\nH\nI\nJ\nK\nL' }
            ],
            tracks: [
                {
                    id: 't-side',
                    name: 'Side',
                    layer: 'side',
                    visible: true,
                    clips: [
                        {
                            id: 'left-vid',
                            elementType: 'video',
                            timingMode: 'timecode',
                            startSec: 5,
                            durationSec: 5,
                            x: 4,
                            y: 15,
                            width: 40,
                            height: 70,
                            pushCredits: 'auto'
                        }
                    ]
                }
            ]
        });

        const solvedGlide = engine.solveTimeline(glideProj);
        assert.equal(engine.evaluateFrame(1.0, solvedGlide, glideProj).reflow.zone, 'center');
        assert.ok(engine.evaluateFrame(7.5, solvedGlide, glideProj).reflow.centerXPercent > 65);
        assert.equal(engine.evaluateFrame(12.0, solvedGlide, glideProj).reflow.zone, 'center');
    });

    it('keeps block-anchored side clips synced when earlier blocks are inserted', () => {
        const baseProj = engine.normalizeProject({
            id: 'anchor-test',
            blocks: [
                { id: 'intro', type: 'featured', presentation: 'card', title: 'Intro', duration: 4 },
                { id: 'cast', type: 'section', presentation: 'crawl', title: 'Cast', content: 'One\nTwo\nThree' }
            ],
            tracks: [
                {
                    id: 'side',
                    layer: 'side',
                    clips: [{ id: 'c1', timingMode: 'block', anchorBlockId: 'cast', anchorOffsetSec: 0, x: 5, width: 40 }]
                }
            ]
        });

        const s1 = engine.solveTimeline(baseProj);
        const t1 = s1.resolvedClips[0].startSec;

        // Insert a 6-second featured card before the crawl
        const shiftedProj = engine.normalizeProject({
            ...baseProj,
            blocks: [
                baseProj.blocks[0],
                { id: 'extra', type: 'featured', presentation: 'card', title: 'Extra', duration: 6 },
                baseProj.blocks[1]
            ]
        });
        const s2 = engine.solveTimeline(shiftedProj);
        const t2 = s2.resolvedClips[0].startSec;
        assert.ok(Math.abs((t2 - t1) - 6) < 0.05, `anchored clip should shift by +6s (got ${t2 - t1}s)`);
    });

    it('supports REST CRUD, Companion GET/POST transport, SRT download, and conflict-safe Data Source pulls', async () => {
        const listRes = await requestRaw(port, 'GET', '/api/credit-suite');
        assert.equal(listRes.status, 200);
        assert.ok(listRes.body.projects.length >= 2);

        const statusRes = await requestRaw(port, 'GET', '/api/credit-suite/status');
        assert.equal(statusRes.status, 200);
        assert.equal(statusRes.body.activeProjectId, 'cinematic-feature');

        // Companion GET transport triggers
        const playRes = await requestRaw(port, 'GET', '/api/credit-suite/play');
        assert.equal(playRes.status, 200);
        assert.equal(playRes.body.transport.playing, true);

        const jumpRes = await requestRaw(port, 'GET', '/api/credit-suite/jump?marker=Cast');
        assert.equal(jumpRes.status, 200);
        assert.ok(jumpRes.body.transport.timeSec > 0);

        const stopRes = await requestRaw(port, 'GET', '/api/credit-suite/stop');
        assert.equal(stopRes.status, 200);
        assert.equal(stopRes.body.transport.playing, false);
        assert.equal(stopRes.body.transport.timeSec, 0);
        assert.ok(transportEvents.length >= 3);

        // SRT download
        const srtRes = await requestRaw(port, 'GET', '/api/credit-suite/projects/cinematic-feature/srt');
        assert.equal(srtRes.status, 200);
        assert.match(String(srtRes.body), /-->/);
        assert.match(String(srtRes.body), /CAST & CREW/);

        // Data sources discovery & conflict-safe pull
        const dsRes = await requestRaw(port, 'GET', '/api/credit-suite/data-sources');
        assert.equal(dsRes.status, 200);
        assert.equal(dsRes.body.variableSets.length, 1);
        assert.equal(dsRes.body.listVariables.length, 1);

        const pullRes = await requestRaw(port, 'POST', '/api/credit-suite/data-sources/pull', {
            block: {
                type: 'roster',
                dataSource: { type: 'variable-set', sourceId: 'crew-set', field: 'name' },
                names: [
                    { id: 'n-existing', sourceKey: 'e1', name: 'Old Dana', editedName: 'Dana "Director" Sterling', checked: false }
                ]
            }
        });
        assert.equal(pullRes.status, 200);
        assert.equal(pullRes.body.count, 2);
        const dana = pullRes.body.names.find(n => n.sourceKey === 'e1');
        assert.equal(dana.checked, false, 'preserves unchecked state');
        assert.equal(dana.editedName, 'Dana "Director" Sterling', 'preserves manual edit override');
        assert.equal(pullRes.body.conflicts.length, 1, 'flags conflict when source name changed under manual edit');

        // Duplicate & delete lifecycle
        const dupRes = await requestRaw(port, 'POST', '/api/credit-suite/projects/cinematic-feature/duplicate');
        assert.equal(dupRes.status, 200);
        const copyId = dupRes.body.project.id;
        assert.notEqual(copyId, 'cinematic-feature');

        const delRes = await requestRaw(port, 'DELETE', `/api/credit-suite/projects/${encodeURIComponent(copyId)}`);
        assert.equal(delRes.status, 200);

        // Editable & deletable custom Cinema Themes CRUD + restore defaults
        const createThemeRes = await requestRaw(port, 'POST', '/api/credit-suite/themes', {
            createNew: true,
            theme: { name: 'My Noir Theme', headingFont: 'Oswald', accentColor: '#FF2A6DFF' }
        });
        assert.equal(createThemeRes.status, 200);
        const customThemeId = createThemeRes.body.theme.id;
        assert.equal(createThemeRes.body.theme.name, 'My Noir Theme');

        const updThemeRes = await requestRaw(port, 'PUT', `/api/credit-suite/themes/${encodeURIComponent(customThemeId)}`, {
            theme: { name: 'Noir v2', headingFont: 'Bebas Neue', accentColor: '#00F5D4FF' }
        });
        assert.equal(updThemeRes.status, 200);
        assert.equal(updThemeRes.body.theme.name, 'Noir v2');

        const delStarterRes = await requestRaw(port, 'DELETE', '/api/credit-suite/themes/clean-light');
        assert.equal(delStarterRes.status, 200);
        assert.equal(delStarterRes.body.themes.some(t => t.id === 'clean-light'), false);

        const resetThemesRes = await requestRaw(port, 'POST', '/api/credit-suite/themes/reset');
        assert.equal(resetThemesRes.status, 200);
        assert.equal(resetThemesRes.body.themes.some(t => t.id === 'clean-light'), true, 'restores deleted starter theme');
        assert.equal(resetThemesRes.body.themes.some(t => t.id === customThemeId), true, 'preserves custom themes on starter restore');

        const delCustomRes = await requestRaw(port, 'DELETE', `/api/credit-suite/themes/${encodeURIComponent(customThemeId)}`);
        assert.equal(delCustomRes.status, 200);
    });

    it('renders a real Full Tall PNG and a real transparent WebM VP9 Alpha video via Puppeteer + FFmpeg', async () => {
        // Create a quick 0.6s mini project for fast deterministic render verification
        const mini = service.upsertProject({
            id: 'export-smoke',
            name: 'Export Smoke',
            canvas: { preset: 'custom', width: 480, height: 270, fps: 10 },
            background: { type: 'transparent' },
            timing: { mode: 'speed', speedPxPerSec: 120, leadInSec: 0, leadOutSec: 0 },
            blocks: [
                { id: 'b-smoke', type: 'featured', presentation: 'card', title: 'CREDIT SUITE', subtitle: 'Render Test', duration: 0.6 }
            ]
        });

        // 1. Full Tall PNG export
        const pngStart = await requestRaw(port, 'POST', '/api/credit-suite/export', {
            projectId: mini.id,
            format: 'full-png',
            width: 480,
            height: 270,
            transparent: true
        });
        assert.equal(pngStart.status, 202);
        let pngJob = pngStart.body.job;
        for (let i = 0; i < 60 && (pngJob.status === 'queued' || pngJob.status === 'running'); i++) {
            await new Promise(r => setTimeout(r, 250));
            const poll = await requestRaw(port, 'GET', `/api/credit-suite/export/${encodeURIComponent(pngJob.id)}`);
            pngJob = poll.body.job;
        }
        assert.equal(pngJob.status, 'done', `PNG export failed: ${pngJob.error}`);
        assert.ok(pngJob.fileSize > 500, 'exported PNG has content');

        const pngDl = await requestRaw(port, 'GET', pngJob.downloadUrl);
        assert.equal(pngDl.status, 200);
        // PNG magic header: 89 50 4E 47
        assert.deepEqual([...pngDl.buffer.slice(0, 4)], [0x89, 0x50, 0x4e, 0x47]);

        // 2. WebM VP9 Alpha video export (if ffmpeg is installed)
        const caps = exporter.getCapabilities();
        if (caps.ffmpeg.available && caps.ffmpeg.encoders.libvpxVp9) {
            const vidStart = await requestRaw(port, 'POST', '/api/credit-suite/export', {
                projectId: mini.id,
                format: 'webm-alpha',
                width: 480,
                height: 270,
                fps: 10,
                durationSec: 0.5,
                transparent: true
            });
            assert.equal(vidStart.status, 202);
            let vidJob = vidStart.body.job;
            for (let i = 0; i < 120 && (vidJob.status === 'queued' || vidJob.status === 'running'); i++) {
                await new Promise(r => setTimeout(r, 250));
                const poll = await requestRaw(port, 'GET', `/api/credit-suite/export/${encodeURIComponent(vidJob.id)}`);
                vidJob = poll.body.job;
            }
            assert.equal(vidJob.status, 'done', `WebM alpha export failed: ${vidJob.error}`);
            assert.ok(vidJob.fileSize > 500, 'exported WebM has content');
            const vidDl = await requestRaw(port, 'GET', vidJob.downloadUrl);
            assert.equal(vidDl.status, 200);
            // EBML WebM magic header: 1A 45 DF A3
            assert.deepEqual([...vidDl.buffer.slice(0, 4)], [0x1a, 0x45, 0xdf, 0xa3]);
        }
    });

    it('honors the credit_suite_enabled module gate (403 when disabled, status stays readable)', async () => {
        let enabled = false;
        const gated = createCreditSuiteRoutes({
            creditSuiteService: service,
            creditSuiteExporter: exporter,
            isCreditSuiteEnabled: () => enabled
        });
        const gateServer = http.createServer(async (req, res) => {
            const url = new URL(req.url, 'http://127.0.0.1');
            if (await gated(req, res, url, url.pathname)) return;
            res.writeHead(404); res.end();
        });
        await new Promise(resolve => gateServer.listen(0, '127.0.0.1', resolve));
        try {
            const gp = gateServer.address().port;
            const st = await requestRaw(gp, 'GET', '/api/credit-suite/status');
            assert.equal(st.status, 200);
            assert.equal(st.body.enabled, false);
            const root = await requestRaw(gp, 'GET', '/api/credit-suite');
            assert.equal(root.body.enabled, false);
            assert.equal((await requestRaw(gp, 'GET', '/api/credit-suite/play')).status, 403);
            assert.equal((await requestRaw(gp, 'GET', '/api/credit-suite/projects/cinematic-feature')).status, 403);
            enabled = true;
            assert.equal((await requestRaw(gp, 'GET', '/api/credit-suite/projects/cinematic-feature')).status, 200);
        } finally {
            await new Promise(resolve => gateServer.close(resolve));
        }
    });

    it('preserves custom theme IDs, block uppercase inheritance, hold closing card, pattern schema, and real chatData/roster pulls', async () => {
        // 1. Custom theme preset ID survives normalizeProject + re-normalization
        const p1 = engine.normalizeProject({
            id: 'custom-theme-test',
            name: 'Custom Theme Test',
            theme: { preset: 'my-midnight-cinema' },
            background: {
                type: 'pattern',
                patternPreset: 'hexagons',
                patternPalette: 'synthwave',
                patternMotion: 'pan',
                patternPanAngle: 45,
                patternScale: 140,
                patternDensity: 1.5,
                patternInPlace: 'pulse',
                patternSpin: 'cw',
                patternColorMode: 'diagonal',
                patternColorAnim: 'cycle',
                patternVignette: 30
            },
            timing: { leadInSec: 0, leadOutSec: 1.5, endBehavior: 'hold', loop: false },
            blocks: [
                { id: 'b1', type: 'featured', presentation: 'card', title: 'FIN', duration: 3, transitionIn: 'none', transitionOut: 'fade' }
            ]
        });
        assert.equal(p1.theme.preset, 'my-midnight-cinema');
        assert.equal(p1.background.patternPreset, 'hexagons');
        assert.equal(p1.background.patternMotion, 'pan');
        assert.equal(p1.background.patternPanAngle, 45);
        assert.equal(p1.background.patternColorAnim, 'cycle');
        assert.equal(p1.background.patternVignette, 30);

        // 2. Re-normalizing block.style.uppercase preserves '' ("inherit theme") instead of flipping to false
        assert.equal(p1.blocks[0].style.uppercase, '');
        const p2 = engine.normalizeProject(p1);
        assert.equal(p2.blocks[0].style.uppercase, '');

        // 3. transitionIn: 'none' renders opacity 1 at localT === 0, and endBehavior: 'hold' keeps closing card at opacity 1 through leadOutSec
        const solved = engine.solveTimeline(p2);
        const startFrame = engine.evaluateFrame(0, solved, p2);
        assert.equal(startFrame.activeCards[0].opacity, 1);
        const lateCardFrame = engine.evaluateFrame(2.9, solved, p2);
        assert.equal(lateCardFrame.activeCards[0].opacity, 1);
        const leadOutFrame = engine.evaluateFrame(3.8, solved, p2);
        assert.equal(leadOutFrame.activeCards.length, 1);
        assert.equal(leadOutFrame.activeCards[0].opacity, 1);

        // 4. Real StreamPulse chatData (chatname, giftSubs, raids, bits, followers, chatters) & Variable Set roster + manual preservation
        const tmpDir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'streampulse-cs-qa-'));
        try {
            const qaService = createCreditSuiteService({
                dataDir: tmpDir2,
                getVariablesState: () => ({
                    variables: [{ name: 'guests', key: 'guests', type: 'list', items: ['Alice', 'Bob'] }],
                    sets: [{ id: 'crew', name: 'Crew', fields: [{ key: 'role', label: 'Role' }], roster: [{ id: 'c1', label: 'Sam', enabled: true, values: { role: 'Producer' } }] }]
                }),
                getSessionData: () => ({
                    subscribers: [{ chatname: 'SubHero' }],
                    giftSubs: [{ chatname: 'GiftChamp' }],
                    followers: [{ chatname: 'NewFollower' }],
                    raids: [{ chatname: 'RaidBoss' }],
                    bits: [{ chatname: 'CheerStar' }],
                    chatters: { moduser: { chatname: 'ModUser', mod: true } }
                })
            });
            const srcs = qaService.listDataSources();
            assert.equal(srcs.variableSets[0].count, 1);
            assert.equal(srcs.sessionCategories.find(c => c.id === 'gifters').count, 1);
            assert.equal(srcs.sessionCategories.find(c => c.id === 'moderators').count, 1);

            const pulledSet = qaService.pullDataSourceForBlock({
                type: 'roster',
                dataSource: { type: 'variable-set', sourceId: 'crew', field: '_label' },
                names: [{ id: 'manual-1', name: 'Special Guest', editedName: '', checked: true }]
            });
            assert.equal(pulledSet.names.length, 2, 'manual entries are preserved alongside refreshed set roster');
            assert.ok(pulledSet.names.some(n => n.name === 'Sam'));
            assert.ok(pulledSet.names.some(n => n.name === 'Special Guest'));

            // 5. Companion transport status & boolean query parsing
            const st = qaService.getStatus();
            assert.equal(st.state, 'paused');
            assert.equal(typeof st.remainingSec, 'number');
            assert.equal(typeof st.progressPct, 'number');
            const seekPaused = qaService.controlTransport('seek', { t: 2, play: 'false' });
            assert.equal(seekPaused.playing, false);
            assert.throws(() => qaService.controlTransport('jump', { marker: '' }), /Marker name is required/);
        } finally {
            fs.rmSync(tmpDir2, { recursive: true, force: true });
        }
    });

    it('ships modular Studio HTML/CSS/JS, Live Overlay, Nav links, Backup spec, and Operator card without raw emojis', () => {
        const root = path.resolve(__dirname, '..');
        const studioHtml = fs.readFileSync(path.join(root, 'public/tools/credit-suite.html'), 'utf8');
        const overlayHtml = fs.readFileSync(path.join(root, 'public/overlays/credit-suite.html'), 'utf8');
        const navJs = fs.readFileSync(path.join(root, 'public/js/nav.js'), 'utf8');
        const backupJs = fs.readFileSync(path.join(root, 'server/services/backup.js'), 'utf8');
        const opCardsJs = fs.readFileSync(path.join(root, 'public/js/operator/operator-live-cards.js'), 'utf8');

        assert.ok(studioHtml.includes('credit-suite-main.js'));
        assert.ok(studioHtml.includes('id="cs-timeline-grid"'));
        assert.ok(overlayHtml.includes('window.__creditSuiteSeek'));
        assert.ok(navJs.includes('/tools/credit-suite.html'));
        assert.ok(backupJs.includes('credit-suite'));
        assert.ok(opCardsJs.includes("type: 'credit-suite'"));

        // Verify strict no-emoji policy in Studio UI HTML
        assert.ok(!/[\u{1F300}-\u{1FAFF}]/u.test(studioHtml), 'credit-suite.html must not contain raw unicode emojis');
    });

    it('normalizes and deterministically evaluates inline video controls, style overrides, backdrop scrolling FX, and section-edge mascots', () => {
        const proj = engine.normalizeProject({
            id: 'fx-overrides-test',
            background: {
                type: 'image',
                mediaUrl: '/custom-overlay-assets/bg.png',
                mediaMotion: 'scroll-up',
                mediaMotionSpeed: 1.5,
                mediaTile: true,
                mediaAutoplay: true,
                mediaLoop: false,
                mediaMuted: false,
                mediaVolume: 65,
                mediaStartSec: 3,
                mediaRate: 1.25
            },
            blocks: [
                {
                    id: 'b-media',
                    type: 'media',
                    presentation: 'crawl',
                    title: 'Highlight Clip',
                    mediaKind: 'video',
                    mediaUrl: '/custom-overlay-assets/clip.mp4',
                    mediaFit: 'contain-blur',
                    mediaAutoplay: false,
                    mediaLoop: false,
                    mediaMuted: false,
                    mediaVolume: 70,
                    mediaStartSec: 4.5,
                    mediaRate: 1.5,
                    style: {
                        headingFont: 'Oswald',
                        contentFont: 'Inter',
                        headingSize: 54,
                        contentSize: 22,
                        headingWeight: '800',
                        contentWeight: '500',
                        headingColor: '#FF2A6DFF',
                        contentColor: '#E2E8F0FF',
                        subtitleColor: '#94A3B8FF',
                        maxWidth: 760,
                        opacity: 0.9,
                        bgColor: '#0F172AFF',
                        bgOpacity: 0.75,
                        bgRadius: 20,
                        bgPadding: 36,
                        borderStyle: 'neon-tube',
                        borderWidth: 3,
                        borderColor: '#FF2A6DFF',
                        borderColor2: '#38BDF8FF',
                        borderAnim: 'beam',
                        borderAnimSpeed: 2.5,
                        italic: true,
                        underline: true,
                        uppercase: false,
                        letterSpacing: 0.08,
                        textShadow: true
                    },
                    edgeAttachment: {
                        enabled: true,
                        mediaKind: 'icon',
                        iconClass: 'fa-solid fa-cat',
                        iconColor: '#F59E0BFF',
                        anchor: 'hanging-top-right',
                        anim: 'hang-swing',
                        animSpeed: 1.5,
                        size: 96,
                        offsetX: 12,
                        offsetY: -8,
                        flipX: true,
                        zLayer: 'front'
                    }
                }
            ],
            tracks: [
                {
                    id: 'trk-behind',
                    name: 'Backdrop FX',
                    layer: 'behind',
                    visible: true,
                    clips: [
                        {
                            id: 'c-scroll',
                            elementType: 'image',
                            timingMode: 'timecode',
                            startSec: 0,
                            durationSec: 10,
                            x: 10,
                            y: 10,
                            width: 30,
                            height: 30,
                            clipScrollPath: 'bottom-to-top',
                            clipScrollSpeed: 1,
                            kenBurns: 'scroll-left',
                            motionSpeed: 2,
                            motionTile: true
                        }
                    ]
                }
            ]
        });

        const blk = proj.blocks[0];
        assert.equal(blk.mediaFit, 'contain-blur');
        assert.equal(blk.mediaAutoplay, false);
        assert.equal(blk.mediaLoop, false);
        assert.equal(blk.mediaMuted, false);
        assert.equal(blk.mediaVolume, 70);
        assert.equal(blk.mediaStartSec, 4.5);
        assert.equal(blk.mediaRate, 1.5);
        assert.equal(blk.style.maxWidth, 760);
        assert.equal(blk.style.bgPadding, 36);
        assert.equal(blk.style.uppercase, false);
        assert.equal(blk.edgeAttachment.enabled, true);
        assert.equal(blk.edgeAttachment.anchor, 'hanging-top-right');

        const solved = engine.solveTimeline(proj);
        const f0 = engine.evaluateFrame(0, solved, proj);
        const f5 = engine.evaluateFrame(5, solved, proj);
        assert.ok(f5.bgMotion.tileY < f0.bgMotion.tileY, 'scroll-up tiled background advances negative Y');
        assert.ok(f5.activeClips[0].translateY < f0.activeClips[0].translateY, 'bottom-to-top clip path scrolls upward');
        assert.ok(f5.activeClips[0].tileX < f0.activeClips[0].tileX, 'scroll-left tiled clip advances negative X');

        const t0 = engine.evaluateEdgeAttachmentTransform(blk.edgeAttachment, 0);
        const t1 = engine.evaluateEdgeAttachmentTransform(blk.edgeAttachment, 0.5);
        assert.notEqual(t0, t1, 'hanging mascot animates deterministically across timestamps');
    });

    it('renders Starfield animated pattern background with visible stars and frame-to-frame motion in Puppeteer', async () => {
        service.upsertProject({
            id: 'starfield-qa',
            name: 'Starfield QA',
            canvas: { preset: '720p', width: 640, height: 360, fps: 30 },
            background: {
                type: 'pattern',
                color1: '#050712FF',
                patternPreset: 'starfield',
                patternPalette: 'galaxy',
                patternMotion: 'drift',
                patternSpeed: 1.5,
                patternDensity: 1,
                patternOpacity: 0.95
            },
            blocks: [
                {
                    id: 'sf-b1',
                    type: 'featured',
                    presentation: 'card',
                    title: 'STARFIELD QA',
                    duration: 4,
                    style: { maxWidth: 420, bgColor: '#0F172AFF', bgOpacity: 0.7, bgRadius: 16, borderStyle: 'solid', borderWidth: 2 },
                    edgeAttachment: { enabled: true, mediaKind: 'icon', iconClass: 'fa-solid fa-star', anchor: 'hanging-top-right', anim: 'hang-swing', size: 64 }
                }
            ]
        });

        const puppeteer = require('puppeteer');
        const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
        try {
            const page = await browser.newPage();
            await page.setViewport({ width: 640, height: 360, deviceScaleFactor: 1 });
            await page.goto(`http://127.0.0.1:${port}/overlays/credit-suite.html?project=starfield-qa&export=1`, { waitUntil: 'networkidle0' });
            await page.waitForFunction(() => Boolean(window.__creditSuiteReady), { timeout: 10000 });

            const metrics = await page.evaluate(async () => {
                const sampleCanvas = () => {
                    const c = document.querySelector('.cs-bg-pattern canvas');
                    if (!c) return { ok: false, nonZero: 0, hash: 0 };
                    const ctx = c.getContext('2d');
                    const data = ctx.getImageData(0, 0, c.width, c.height).data;
                    let nonZero = 0;
                    let hash = 0;
                    for (let i = 3; i < data.length; i += 4) {
                        if (data[i] > 15) {
                            nonZero++;
                            hash = (hash + ((i * 31 + data[i]) & 0xffff)) & 0xfffffff;
                        }
                    }
                    return { ok: true, nonZero, hash, w: c.width, h: c.height };
                };
                await window.__creditSuiteSeek(0.2);
                const s0 = sampleCanvas();
                await window.__creditSuiteSeek(2.2);
                const s1 = sampleCanvas();
                const mascot = document.querySelector('.cs-edge-mascot');
                return { s0, s1, hasMascot: Boolean(mascot), mascotTransform: mascot?.style.transform || '' };
            });

            assert.equal(metrics.s0.ok, true, 'starfield canvas should exist');
            assert.ok(metrics.s0.nonZero > 250, `starfield should draw hundreds of bright star pixels (got ${metrics.s0.nonZero})`);
            assert.notEqual(metrics.s0.hash, metrics.s1.hash, 'starfield pixels must animate between t=0.2s and t=2.2s');
            assert.equal(metrics.hasMascot, true, 'section edge mascot should render inside block');
            assert.match(metrics.mascotTransform, /translate3d/);
        } finally {
            await browser.close();
        }
    });

    it('synchronizes non-looping and looping videos cleanly without end ping-pong or seam jumps, and allows long video holds', () => {
        // 1. Long video card holds up to 3600s are preserved (clamped at 3600s)
        const longBlock = engine.normalizeBlock({ type: 'media', mediaKind: 'video', presentation: 'card', duration: 600 });
        assert.equal(longBlock.duration, 600);
        const clampedBlock = engine.normalizeBlock({ type: 'media', mediaKind: 'video', presentation: 'card', duration: 9999 });
        assert.equal(clampedBlock.duration, 3600);

        // 2. Non-looping video past duration holds paused at end and NEVER calls play()
        const endedAtEnd = engine.computeVideoSyncAction({
            mediaTime: 6.2,
            duration: 5.0,
            currentTime: 5.0,
            paused: true,
            ended: true,
            readyState: 4,
            loop: false,
            autoplay: true,
            playing: true
        });
        assert.equal(endedAtEnd.action, 'pause');
        assert.equal(endedAtEnd.seekTo, null);
        assert.equal(endedAtEnd.endedHold, true);

        // 3. Non-looping video scrubbed directly past end seeks once near final frame and stays paused
        const scrubbedPastEnd = engine.computeVideoSyncAction({
            mediaTime: 10.0,
            duration: 5.0,
            currentTime: 0,
            paused: true,
            ended: false,
            readyState: 4,
            loop: false,
            autoplay: true,
            playing: true
        });
        assert.equal(scrubbedPastEnd.action, 'pause');
        assert.ok(Math.abs(scrubbedPastEnd.seekTo - 4.98) < 0.01);

        // 4. Non-looping video restarted back to 0 seeks to 0 and resumes playback
        const restarted = engine.computeVideoSyncAction({
            mediaTime: 0.05,
            duration: 5.0,
            currentTime: 5.0,
            paused: true,
            ended: true,
            readyState: 4,
            loop: false,
            autoplay: true,
            playing: true
        });
        assert.equal(restarted.action, 'play');
        assert.ok(Math.abs(restarted.seekTo - 0.05) < 0.001);

        // 5. Looping video across wrap seam uses circular drift (no false seek jump)
        const loopSeam = engine.computeVideoSyncAction({
            mediaTime: 5.02,
            duration: 5.0,
            currentTime: 4.98,
            paused: false,
            ended: false,
            readyState: 4,
            loop: true,
            autoplay: true,
            playing: true
        });
        assert.equal(loopSeam.action, 'play');
        assert.equal(loopSeam.seekTo, null);

        // 6. Active seeking prevents overlapping seeks
        const whileSeeking = engine.computeVideoSyncAction({
            mediaTime: 2.5,
            duration: 5.0,
            currentTime: 0.0,
            paused: false,
            seeking: true,
            readyState: 4,
            loop: true,
            autoplay: true,
            playing: true
        });
        assert.equal(whileSeeking.action, 'noop');
        assert.equal(whileSeeking.seekTo, null);
    });

    it('surfaces per-element Style Override sub-tabs directly in Credit Suite Studio inspector for both Blocks and Clips', async () => {
        const puppeteer = require('puppeteer');
        const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
        try {
            const page = await browser.newPage();
            await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
            await page.goto(`http://127.0.0.1:${port}/tools/credit-suite.html`, { waitUntil: 'networkidle0' });
            await page.waitForSelector('.cs-insp-subtabs [data-b-subtab="style"]', { timeout: 10000 });

            // Open Block Style tab and verify style override inputs are immediately visible without any collapsed <details>
            await page.click('[data-b-subtab="style"]');
            await page.waitForSelector('[data-bs="headingFont"]', { timeout: 5000 });
            const blockStyleCheck = await page.evaluate(() => {
                const headingFont = document.querySelector('[data-bs="headingFont"]');
                const headingColor = document.querySelector('input[type="text"][data-bs="headingColor"]');
                const borderStyle = document.querySelector('[data-bs="borderStyle"]');
                const insideDetails = Boolean(headingFont?.closest('details'));
                return {
                    hasHeadingFont: Boolean(headingFont),
                    hasHeadingColor: Boolean(headingColor),
                    hasBorderStyle: Boolean(borderStyle),
                    insideDetails
                };
            });
            assert.equal(blockStyleCheck.hasHeadingFont, true);
            assert.equal(blockStyleCheck.hasHeadingColor, true);
            assert.equal(blockStyleCheck.hasBorderStyle, true);
            assert.equal(blockStyleCheck.insideDetails, false, 'Block Style overrides must be directly open in the Style tab');

            // Copy Style from Block 1 and Paste Style onto Block 2
            await page.select('[data-bs="headingFont"]', 'Oswald');
            await page.evaluate(() => {
                const inp = document.querySelector('input[type="text"][data-bs="headingColor"]');
                inp.value = '#FF3366FF';
                inp.dispatchEvent(new Event('input', { bubbles: true }));
            });
            await page.click('#cs-copy-style');
            await page.waitForSelector('#cs-paste-style:not([disabled])', { timeout: 5000 });
            const secondBlock = await page.$$('.cs-block-row[data-block-id]');
            assert.ok(secondBlock.length >= 2, 'project should have at least 2 blocks');
            await secondBlock[1].click();
            await page.waitForSelector('#cs-paste-style:not([disabled])', { timeout: 5000 });
            await page.click('#cs-paste-style');
            const pastedBlockStyle = await page.evaluate(() => ({
                headingFont: document.querySelector('[data-bs="headingFont"]')?.value || '',
                headingColor: document.querySelector('input[type="text"][data-bs="headingColor"]')?.value || ''
            }));
            assert.equal(pastedBlockStyle.headingFont, 'Oswald');
            assert.equal(pastedBlockStyle.headingColor, '#FF3366FF');

            // Switch to Side & FX Tracks tab, select a floating clip, and verify Clip Style sub-tab exposes Borders & Filters + Cross-Paste directly
            await page.click('#cs-outliner-tab-tracks');
            await page.waitForSelector('.cs-block-row[data-clip-id]', { timeout: 5000 });
            await page.click('.cs-block-row[data-clip-id]');
            await page.waitForSelector('[data-c-subtab="style"]', { timeout: 5000 });
            await page.click('[data-c-subtab="style"]');
            await page.waitForSelector('[data-c="borderStyle"]', { timeout: 5000 });
            await page.click('#cs-paste-style');
            const clipStyleCheck = await page.evaluate(() => {
                const borderStyle = document.querySelector('[data-c="borderStyle"]');
                const bright = document.querySelector('[data-c-num="filterBrightness"]');
                const copyBtn = document.querySelector('#cs-copy-style');
                return {
                    hasBorderStyle: Boolean(borderStyle),
                    hasFilterBrightness: Boolean(bright),
                    hasCopyStyle: Boolean(copyBtn),
                    insideDetails: Boolean(borderStyle?.closest('details'))
                };
            });
            assert.equal(clipStyleCheck.hasBorderStyle, true);
            assert.equal(clipStyleCheck.hasFilterBrightness, true);
            assert.equal(clipStyleCheck.hasCopyStyle, true);
            assert.equal(clipStyleCheck.insideDetails, false, 'Clip Style overrides must be directly open in the Style tab');
        } finally {
            await browser.close();
        }
    });

    it('keeps inspector sections and expanded number controls reachable by scrolling on short desktop viewports', async () => {
        service.upsertProject({
            id: 'inspector-scroll', name: 'Fictional Inspector Layout',
            timing: { autoplay: false },
            theme: { headingFont: 'Arial', contentFont: 'Arial', numberAnim: { enabled: true } },
            blocks: [{ id: 'thanks', type: 'featured', title: 'Fictional Supporters', content: 'Thanks to our fictional community.', duration: 10 }],
            tracks: [{ id: 'totals', layer: 'above', clips: [{ id: 'total', elementType: 'counter', counterValue: '$1,250.00', durationSec: 10 }] }]
        }, { setActive: true });
        const puppeteer = require('puppeteer');
        const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
        try {
            const page = await browser.newPage();
            const errors = [];
            page.on('pageerror', error => errors.push(error.message));
            await page.setViewport({ width: 1440, height: 900 });
            await page.goto(`http://127.0.0.1:${port}/tools/credit-suite.html`, { waitUntil: 'networkidle0' });
            await page.waitForSelector('.cs-number-controls > summary');
            const checkScroll = async label => {
                const reachable = async selector => page.$eval(selector, element => {
                    const rect = element.getBoundingClientRect();
                    const body = document.getElementById('cs-inspector-body').getBoundingClientRect();
                    const section = element.closest('.cs-number-controls').getBoundingClientRect();
                    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
                    return rect.width > 0 && rect.height > 0 &&
                        rect.top >= Math.max(0, body.top, section.top) &&
                        rect.bottom <= Math.min(window.innerHeight, body.bottom, section.bottom) + 1 &&
                        (hit === element || element.contains(hit));
                });
                await page.$eval('#cs-inspector-body', body => {
                    body.querySelector('.cs-number-controls').open = false;
                    body.scrollTop = body.scrollHeight;
                });
                assert.equal(await reachable('.cs-number-controls > summary'), true, `${label}: number accordion must not be clipped`);
                await page.click('.cs-number-controls > summary');
                await page.$eval('#cs-inspector-body', body => {
                    const controls = body.querySelectorAll('.cs-number-controls input, .cs-number-controls select');
                    controls[controls.length - 1].setAttribute('data-scroll-test-last', '');
                    body.scrollTop = body.scrollHeight;
                });
                assert.equal(await reachable('[data-scroll-test-last]'), true, `${label}: final expanded control must be reachable`);
                await page.$eval('#cs-inspector-body', body => {
                    body.querySelector('.cs-number-controls').open = false;
                    body.scrollTop = 0;
                });
            };
            for (const viewport of [{ width: 1440, height: 900 }, { width: 1280, height: 600 }]) {
                await page.setViewport(viewport);
                await page.click('#cs-outliner-tab-blocks');
                await page.click('[data-block-id="thanks"].cs-block-row');
                await page.click('[data-b-subtab="content"]');
                await checkScroll(`${viewport.height}px Content`);
                await page.click('[data-b-subtab="style"]');
                await checkScroll(`${viewport.height}px Style`);
                await page.click('[data-cs-insp-tab="theme"]');
                await checkScroll(`${viewport.height}px global settings`);
                await page.click('#cs-outliner-tab-tracks');
                await page.click('[data-clip-id="total"].cs-block-row');
                await checkScroll(`${viewport.height}px clip settings`);
            }
            assert.deepEqual(errors, []);
        } finally {
            await browser.close();
        }
    });

    it('validates and persists variable bindings without replacing saved fallback settings', () => {
        const project = engine.normalizeProject({
            id: 'variable-schema',
            variableBindings: { 'theme.headingSize': '{{var.size}}', 'timing.autoplay': '{{var.auto}}', '__proto__.polluted': '{{var.bad}}', 'blocks.0.id': '{{var.bad}}' },
            theme: { headingSize: 44, numberAnim: { enabled: true, mode: 'count', durationMs: 200 } },
            blocks: [{
                id: 'thanks', type: 'featured', title: 'Thanks {{var.brand.name}}', mediaUrl: '{{var.brand.image}}',
                variableBindings: { duration: '{{var.hold}}', 'style.opacity': '{{var.opacity}}', id: '{{var.bad}}' },
                duration: 12, style: { opacity: 0.8 }
            }],
            tracks: [{ id: 'media', clips: [{ id: 'photo', elementType: 'image', mediaUrl: '{{var.brand.image}}', variableBindings: { x: '{{var.x}}' } }] }]
        });
        const values = { size: '9999', auto: 'false', hold: 'nonsense', opacity: '0', x: '0', 'brand.name': '<Fictional>', 'brand.image': 'javascript:alert(1)' };
        const resolve = text => text.replace(/\{\{var\.([^}]+)\}\}/g, (_, key) => values[key] ?? '');
        const resolved = engine.resolveProjectVariables(project, resolve);
        assert.equal(resolved.theme.headingSize, 160);
        assert.equal(resolved.timing.autoplay, false);
        assert.equal(resolved.blocks[0].duration, 12);
        assert.equal(resolved.blocks[0].style.opacity, 0.05);
        assert.equal(resolved.blocks[0].title, 'Thanks <Fictional>');
        assert.equal(resolved.tracks[0].clips[0].x, 0);
        assert.equal(resolved.tracks[0].clips[0].mediaUrl, '');
        assert.equal(project.theme.headingSize, 44);
        assert.equal(project.blocks[0].mediaUrl, '{{var.brand.image}}');
        assert.deepEqual(Object.keys(project.variableBindings), ['theme.headingSize', 'timing.autoplay']);
        assert.equal(project.blocks[0].variableBindings.id, undefined);
        const saved = service.upsertProject(project);
        assert.deepEqual(saved.variableBindings, project.variableBindings);
        service.reload();
        assert.deepEqual(service.getProject(saved.id).blocks[0].variableBindings, project.blocks[0].variableBindings);
        assert.equal(service.getProject(saved.id).theme.numberAnim.mode, 'count');
    });

    it('shares the project placeholder picker and updates live text, images, numeric settings and currency animations without resetting unrelated media', async () => {
        const original = mockVarsState.variables;
        const image1 = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="40" height="40"%3E%3Crect width="40" height="40" fill="red"/%3E%3C/svg%3E';
        const image2 = image1.replace('red', 'blue');
        mockVarsState.variables = [
            ...original,
            { name: 'headline', key: 'brand.headline', group: 'Brand', type: 'text', value: 'Fictional Supporters' },
            { name: 'funds', key: 'funds', type: 'number', value: 1000 },
            { name: 'size', key: 'size', type: 'number', value: 48 },
            { name: 'hold', key: 'hold', type: 'number', value: 60 },
            { name: 'photo', key: 'photo', type: 'image', value: image1 }
        ];
        const project = service.upsertProject({
            id: 'variables-browser', name: 'Fictional Variable Credits',
            timing: { autoplay: false, leadInSec: 0, leadOutSec: 0 },
            theme: { headingFont: 'Arial', contentFont: 'Arial', numberAnim: { enabled: true, mode: 'count', durationMs: 150, flashOnChange: false, scalePulse: false } },
            blocks: [{
                id: 'supporters', type: 'featured', title: '{{var.brand.headline}}', content: 'Total {{var.funds|number:2:comma:%24:}}',
                duration: 60, variableBindings: { duration: '{{var.hold}}' }
            }],
            tracks: [{ id: 'visual', layer: 'above', clips: [
                { id: 'photo', elementType: 'image', mediaUrl: '{{var.photo}}', durationSec: 60 },
                { id: 'video', elementType: 'video', mediaUrl: '/custom-overlay-assets/fixture-video.mp4', durationSec: 60 },
                { id: 'counter', elementType: 'counter', counterValue: '{{var.funds|number:2:comma:%24:}}', durationSec: 60 }
            ] }]
        }, { setActive: true });
        const puppeteer = require('puppeteer');
        const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
        try {
            const page = await browser.newPage();
            const errors = [];
            page.on('pageerror', error => errors.push(error.message));
            await page.setViewport({ width: 1440, height: 900 });
            await page.goto(`http://127.0.0.1:${port}/tools/credit-suite.html`, { waitUntil: 'networkidle0' });
            await page.waitForFunction(() => document.querySelector('.cs-block-title')?.textContent === 'Fictional Supporters');
            await page.$eval('[data-b="title"]', field => field.select());
            await page.click('[data-b="title"] + .cs-variable-pick');
            await page.waitForSelector('#sp-picker[open] [data-token="var.brand.headline"]');
            await page.click('#sp-picker [data-token="var.brand.headline"]');
            await page.click('[data-b-subtab="style"]');
            await page.$eval('[data-bs-optnum="headingSize"]', field => {
                let ancestor = field.parentElement;
                while (ancestor) {
                    if (ancestor.tagName === 'DETAILS') ancestor.open = true;
                    ancestor = ancestor.parentElement;
                }
            });
            await page.click('[data-bs-optnum="headingSize"] + .cs-variable-pick');
            await page.waitForSelector('#sp-picker[open] [data-token="var.size"]');
            await page.click('#sp-picker [data-token="var.size"]');
            await page.waitForFunction(() => document.querySelector('[data-bs-optnum="headingSize"]')?.disabled);
            await page.click('[data-cs-insp-tab="theme"]');
            await page.click('[data-p-num="theme.headingSize"] + .cs-variable-pick');
            await page.waitForSelector('#sp-picker[open] [data-token="var.size"]');
            await page.click('#sp-picker [data-token="var.size"]');
            await page.waitForFunction(() => document.querySelector('[data-p-num="theme.headingSize"]')?.disabled);
            assert.equal(await page.$eval('[data-p-num="theme.headingSize"]', field => field.value), '48');
            await page.click('#cs-btn-save');
            await page.waitForFunction(() => document.querySelector('#cs-dirty-pill')?.textContent?.toLowerCase().includes('saved'));
            assert.equal(service.getProject(project.id).variableBindings['theme.headingSize'], '{{var.size}}');
            assert.equal(service.getProject(project.id).blocks[0].variableBindings['style.headingSize'], '{{var.size}}');
            assert.ok(await page.$('.cs-number-controls [data-na-field="mode"]'));

            const result = await page.evaluate(async ({ project, variables, image2 }) => {
                const { createCreditSuiteRenderer } = await import('/js/credit-suite/credit-suite-renderer.js');
                const { resolveCreditVariable } = await import('/js/credit-suite/credit-suite-variables.js');
                const status = { customVars: JSON.parse(JSON.stringify(variables)) };
                const mount = document.createElement('div');
                document.body.append(mount);
                const renderer = createCreditSuiteRenderer(mount, { resolveVariable: value => resolveCreditVariable(value, status) });
                window.__variableRenderer = renderer;
                window.__variableMount = mount;
                renderer.setProject(project);
                renderer.seek(1);
                renderer.play();
                const video = mount.querySelector('[data-clip-id="video"] video');
                const unchangedClip = mount.querySelector('[data-clip-id="video"]');
                const observer = new window.MutationObserver(() => {});
                observer.observe(mount, { childList: true, subtree: true, attributes: true, characterData: true });
                renderer.setVariables({ unrelated: 'ignored' });
                const unrelatedMutations = observer.takeRecords().length;
                observer.disconnect();
                status.customVars.find(item => item.name === 'funds').value = 2500;
                status.customVars.find(item => item.name === 'photo').value = image2;
                status.customVars.find(item => item.name === 'hold').value = 10;
                renderer.setVariables({});
                const data = {
                    retainedVideo: mount.querySelector('[data-clip-id="video"] video') === video,
                    retainedClip: mount.querySelector('[data-clip-id="video"]') === unchangedClip,
                    unrelatedMutations,
                    time: renderer.getTime(),
                    hold: renderer.getProject().blocks[0].duration,
                    image: mount.querySelector('[data-clip-id="photo"] img').getAttribute('src'),
                    animated: Boolean(mount.querySelector('[data-clip-id="counter"] .sp-num-anim')),
                    stillPlaying: renderer.isPlaying()
                };
                return data;
            }, { project, variables: mockVarsState.variables, image2 });
            assert.equal(result.retainedVideo, true);
            assert.equal(result.retainedClip, true);
            assert.equal(result.unrelatedMutations, 0);
            assert.equal(result.stillPlaying, true);
            assert.equal(result.time, 1);
            assert.equal(result.hold, 60);
            assert.equal(result.image, image2);
            assert.equal(result.animated, true);
            await page.waitForFunction(() => window.__variableMount.querySelector('[data-clip-id="counter"] .cs-clip-counter-val')?.textContent === '$2,500.00');
            const restarted = await page.evaluate(() => {
                const renderer = window.__variableRenderer;
                renderer.pause();
                const hosts = [...window.__variableMount.querySelectorAll('[data-sp-num-anim="1"]')];
                const noActiveAnimations = hosts.every(host => !host._numAnimState);
                renderer.seek(0);
                const duration = renderer.getProject().blocks[0].duration;
                renderer.destroy();
                return { duration, noActiveAnimations };
            });
            assert.equal(restarted.duration, 10);
            assert.equal(restarted.noActiveAnimations, true);
            const modes = await page.evaluate(async () => {
                const { createCreditSuiteRenderer } = await import('/js/credit-suite/credit-suite-renderer.js');
                const results = [];
                for (const mode of ['count', 'odometer', 'flip', 'pop', 'fade', 'scramble']) {
                    let value = '$1,000.00';
                    const project = {
                        id: `number-${mode}`, timing: { autoplay: false, leadInSec: 0, leadOutSec: 0 },
                        theme: { numberAnim: { enabled: true, mode, durationMs: 150, autoScaleDuration: false, flashOnChange: false, scalePulse: false } },
                        blocks: [{ id: 'card', type: 'featured', title: 'Fictional Campaign', content: '{{var.amount}}', duration: 10 }]
                    };
                    const mount = document.createElement('div');
                    document.body.append(mount);
                    const renderer = createCreditSuiteRenderer(mount, { resolveVariable: text => text.replace('{{var.amount}}', value) });
                    renderer.setProject(project);
                    renderer.seek(1);
                    renderer.play();
                    value = '$2,500.00';
                    renderer.setVariables({});
                    const deadline = window.performance.now() + 2000;
                    while (mount.querySelector('.cs-featured-body')?.textContent !== value && window.performance.now() < deadline) {
                        await new Promise(resolve => setTimeout(resolve, 20));
                    }
                    renderer.pause();
                    results.push({ mode, text: mount.querySelector('.cs-featured-body')?.textContent, active: [...mount.querySelectorAll('[data-sp-num-anim="1"]')].some(host => Boolean(host._numAnimState)) });
                    renderer.destroy();
                    mount.remove();
                    const staticMount = document.createElement('div');
                    document.body.append(staticMount);
                    const snapshot = createCreditSuiteRenderer(staticMount, { deterministic: true, resolveVariable: text => text.replace('{{var.amount}}', value) });
                    snapshot.setProject(project);
                    snapshot.seek(1);
                    results.push({ mode: `${mode}-export`, text: staticMount.querySelector('.cs-featured-body')?.textContent, active: Boolean(staticMount.querySelector('.sp-num-anim')) });
                    snapshot.destroy();
                    staticMount.remove();
                }
                return results;
            });
            for (const result of modes) {
                assert.equal(result.text, '$2,500.00', result.mode);
                assert.equal(result.active, false, result.mode);
            }
            await page.evaluate(async () => {
                const { createCreditSuiteRenderer } = await import('/js/credit-suite/credit-suite-renderer.js');
                const mount = document.createElement('div');
                document.body.append(mount);
                const renderer = createCreditSuiteRenderer(mount);
                renderer.setProject({
                    theme: { headingFont: 'Arial', contentFont: 'Arial', numberAnim: { enabled: true, mode: 'count', animateOnLoad: true, durationMs: 900 } },
                    timing: { autoplay: false, leadInSec: 0, leadOutSec: 0 },
                    blocks: [
                        { id: 'intro', type: 'featured', title: 'Fictional Intro', duration: 2 },
                        { id: 'total', type: 'featured', content: '$500.00', duration: 4 }
                    ]
                });
                renderer.play();
                const target = mount.querySelector('[data-block-id="total"] .cs-featured-body');
                if (target._numAnimState) throw new Error('Hidden cards must not animate numbers.');
                renderer.seek(2.5);
                if (!target._numAnimState) throw new Error('Initial number animation must start when the card appears.');
                renderer.pause();
                if (target._numAnimState) throw new Error('Pausing must cancel deferred animations.');
                renderer.destroy();
                mount.remove();
            });
            const snapshot = service.resolveProject(service.getProject(project.id));
            const snapshotTitle = snapshot.blocks[0].title;
            mockVarsState.variables.find(item => item.name === 'headline').value = 'New Live Title';
            const snapshotPage = await browser.newPage();
            snapshotPage.on('pageerror', error => errors.push(error.message));
            await snapshotPage.evaluateOnNewDocument(snapshot => { window.__creditSuiteProjectSnapshot = snapshot; }, { ...snapshot, tracks: [] });
            await snapshotPage.goto(`http://127.0.0.1:${port}/overlays/credit-suite.html?project=${project.id}&export=1`, { waitUntil: 'networkidle0' });
            await snapshotPage.waitForFunction(() => window.__creditSuiteReady);
            assert.equal(await snapshotPage.$eval('.cs-block-title', element => element.textContent), snapshotTitle);
            await snapshotPage.close();
            assert.deepEqual(errors, []);
        } finally {
            await browser.close();
            mockVarsState.variables = original;
        }
    });

    it('formats plain numeric variables and Variable Set fields through the shared picker with currency and fixed decimals', async () => {
        const originalVariables = mockVarsState.variables;
        const originalSets = mockVarsState.sets;
        const amount = { name: 'amount', group: 'Campaign', type: 'number', value: 1250 };
        const entry = { id: 'community', label: 'Fictional Community', enabled: true, values: { amount: 1250 } };
        mockVarsState.variables = [...originalVariables, amount];
        mockVarsState.sets = [...originalSets, {
            id: 'fundraising', name: 'Fictional Fundraising', slotsCount: 1, slots: [entry.id],
            fields: [{ key: 'amount', label: 'Amount', type: 'number' }], roster: [entry]
        }];
        const project = service.upsertProject({
            id: 'currency-picker', name: 'Fictional Currency Formatting',
            timing: { autoplay: false, leadInSec: 0, leadOutSec: 0 },
            theme: { headingFont: 'Arial', contentFont: 'Arial' },
            blocks: [
                { id: 'variable-total', type: 'featured', title: 'Fictional Campaign', content: '{{var.campaign.amount}}', duration: 10 },
                { id: 'set-total', type: 'featured', title: 'Fictional Set Campaign', content: '{{var.fundraising_1_amount}}', duration: 10 }
            ]
        }, { setActive: true });
        const puppeteer = require('puppeteer');
        const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
        try {
            const page = await browser.newPage();
            const errors = [];
            page.on('pageerror', error => errors.push(error.message));
            await page.setViewport({ width: 1440, height: 900 });
            await page.goto(`http://127.0.0.1:${port}/tools/credit-suite.html`, { waitUntil: 'networkidle0' });
            for (const [id, key, suffix] of [
                ['variable-total', 'var.campaign.amount', ''],
                ['set-total', 'var.fundraising_1_amount', ' USD']
            ]) {
                await page.click(`.cs-block-row[data-block-id="${id}"]`);
                await page.click('[data-b-subtab="content"]');
                await page.$eval('[data-b="content"]', field => field.select());
                await page.click('[data-b="content"] + .cs-variable-pick');
                await page.waitForSelector(`#sp-picker[open] [data-number-key="${key}"]`);
                const format = `#sp-list .sp-number-format:has([data-number-key="${key}"])`;
                await page.click(`${format} > summary`);
                await page.select(`${format} [name="digits"]`, '2');
                await page.select(`${format} [name="separator"]`, 'comma');
                await page.type(`${format} [name="prefix"]`, '$');
                if (suffix) await page.type(`${format} [name="suffix"]`, suffix);
                await page.click(`${format} [data-number-key]`);
                const token = `{{${key}|number:2:comma:%24:${encodeURIComponent(suffix)}}}`;
                assert.equal(await page.$eval('[data-b="content"]', field => field.value), token);
                await page.waitForFunction((id, expected) => document.querySelector(`[data-block-id="${id}"] .cs-featured-body`)?.textContent === expected,
                    {}, id, `$1,250.00${suffix}`);
                await page.click('#cs-btn-save');
                await page.waitForFunction(() => document.getElementById('cs-dirty-pill')?.textContent.toLowerCase().includes('saved'));
                assert.equal(service.getProject(project.id).blocks.find(block => block.id === id).content, token);
            }
            assert.equal(amount.value, 1250, 'formatting must not convert the source number into currency text');
            assert.equal(entry.values.amount, 1250, 'Variable Set fields must also retain their numeric source');
            assert.equal(service.getProject(project.id).theme.numberAnim.enabled, false, 'formatting must not require animation');
            assert.match(service.generateSrt(project.id), /\$1,250\.00/);
            const live = await browser.newPage();
            live.on('pageerror', error => errors.push(error.message));
            await live.goto(`http://127.0.0.1:${port}/overlays/credit-suite.html?project=${project.id}&autoplay=0&preload=0`, { waitUntil: 'networkidle0' });
            await live.waitForFunction(() => window.__creditSuiteReady);
            assert.equal(await live.$eval('[data-block-id="variable-total"] .cs-featured-body', element => element.textContent), '$1,250.00');
            assert.equal(await live.$eval('[data-block-id="set-total"] .cs-featured-body', element => element.textContent), '$1,250.00 USD');
            amount.value = -42.5;
            entry.values.amount = 0;
            await live.reload({ waitUntil: 'networkidle0' });
            await live.waitForFunction(() => window.__creditSuiteReady);
            assert.equal(await live.$eval('[data-block-id="variable-total"] .cs-featured-body', element => element.textContent), '$-42.50');
            assert.equal(await live.$eval('[data-block-id="set-total"] .cs-featured-body', element => element.textContent), '$0.00 USD');
            assert.deepEqual(errors, []);
        } finally {
            await browser.close();
            mockVarsState.variables = originalVariables;
            mockVarsState.sets = originalSets;
        }
    });

    it('captures variable playback settings until restart and resolves grouped text in SRT', () => {
        const original = mockVarsState.variables;
        try {
            mockVarsState.variables = [
                { name: 'hold', type: 'number', value: 20 },
                { name: 'label', group: 'Brand', type: 'template', value: '{{stream.title}}' }
            ];
            const project = service.upsertProject({
                id: 'capture-variables', timing: { autoplay: false, leadInSec: 0, leadOutSec: 0 },
                blocks: [{ id: 'card', type: 'featured', title: '{{var.brand.label}}', duration: 20, variableBindings: { duration: '{{var.hold}}' } }]
            });
            assert.equal(service.controlTransport('restart', { projectId: project.id }).durationSec, 20);
            mockVarsState.variables[0].value = 10;
            assert.equal(service.getTransportSnapshot().durationSec, 20);
            assert.match(service.generateSrt(project.id), /Fictional Contributors/i);
            assert.equal(service.controlTransport('restart').durationSec, 10);
            service.controlTransport('seek', { t: 10, play: false });
            mockVarsState.variables[0].value = 15;
            assert.equal(service.controlTransport('play').durationSec, 15);
            assert.equal(service.controlTransport('stop').timeSec, 0);
            const audioProject = audioEditProject();
            audioProject.tracks[0].clips[0].variableBindings = { audioStartSec: '{{var.trim}}' };
            assert.throws(() => engine.editAudioTrack(audioProject, engine.solveTimeline(audioProject), { trackId: 'music-track', action: 'split', timeSec: 3 }), /Unlink variable-bound/);
        } finally {
            service.controlTransport('stop');
            mockVarsState.variables = original;
        }
    });

    it('streams video asset uploads directly to disk with a 1 GB video cap and 100 MB standard cap', async () => {
        const { createOverlayRoutes } = require('../server/routes/overlays');
        const assetsDir = path.join(tmpDir, 'streamed-assets');
        fs.mkdirSync(assetsDir, { recursive: true });
        const handleOverlay = createOverlayRoutes({ customOverlayAssetsDir: assetsDir });
        const uploadServer = http.createServer(async (req, res) => {
            const url = new URL(req.url, 'http://127.0.0.1');
            if (await handleOverlay(req, res, url, url.pathname)) return;
            res.writeHead(404);
            res.end();
        });
        await new Promise(resolve => uploadServer.listen(0, '127.0.0.1', resolve));
        const uPort = uploadServer.address().port;

        const sendUpload = (method, reqPath, headers, bodyBuf, { headersOnly = false } = {}) => new Promise((resolve, reject) => {
            const req = http.request({ hostname: '127.0.0.1', port: uPort, path: reqPath, method, headers }, res => {
                const chunks = [];
                res.on('data', c => chunks.push(c));
                res.on('end', () => {
                    const text = Buffer.concat(chunks).toString('utf8');
                    let json = null;
                    try { json = JSON.parse(text); } catch {}
                    if (headersOnly) req.destroy();
                    resolve({ status: res.statusCode, body: json ?? text });
                });
            });
            req.on('error', err => {
                if (headersOnly && err.code === 'ECONNRESET') return;
                reject(err);
            });
            if (headersOnly) {
                req.flushHeaders();
            } else {
                if (bodyBuf) req.write(bodyBuf);
                req.end();
            }
        });

        try {
            // 1. Streamed POST video upload
            const payload = Buffer.from('FAKE-MP4-BYTES-0123456789'.repeat(64));
            const postRes = await sendUpload('POST', '/api/custom-overlays/assets', {
                'Content-Type': 'video/mp4',
                'X-Asset-Name': 'long-outro.mp4',
                'Content-Length': String(payload.length)
            }, payload);
            assert.equal(postRes.status, 201);
            assert.equal(postRes.body.size, payload.length);
            const savedPath = path.join(assetsDir, postRes.body.name);
            assert.deepEqual(fs.readFileSync(savedPath), payload);

            // 2. Streamed PUT video overwrite
            const payload2 = Buffer.from('UPDATED-MP4-CONTENT-9876543210'.repeat(16));
            const putRes = await sendUpload('PUT', `/api/custom-overlays/assets/${encodeURIComponent(postRes.body.name)}`, {
                'Content-Type': 'video/mp4',
                'Content-Length': String(payload2.length)
            }, payload2);
            assert.equal(putRes.status, 200);
            assert.equal(putRes.body.size, payload2.length);
            assert.deepEqual(fs.readFileSync(savedPath), payload2);

            // 3. Oversize non-video rejected at 100 MB without leaving temp files
            const bigImgRes = await sendUpload('POST', '/api/custom-overlays/assets', {
                'Content-Type': 'image/png',
                'X-Asset-Name': 'huge.png',
                'Content-Length': String(101 * 1024 * 1024)
            }, null, { headersOnly: true });
            assert.equal(bigImgRes.status, 413);
            assert.match(String(bigImgRes.body.error || ''), /100 MB/);

            // 4. Oversize video rejected above 1 GB without leaving temp files
            const hugeVidRes = await sendUpload('POST', '/api/custom-overlays/assets', {
                'Content-Type': 'video/mp4',
                'X-Asset-Name': 'giant.mp4',
                'Content-Length': String(1025 * 1024 * 1024)
            }, null, { headersOnly: true });
            assert.equal(hugeVidRes.status, 413);
            assert.match(String(hugeVidRes.body.error || ''), /1 GB/);

            // Zero leftover .upload-*.tmp files
            const leftovers = fs.readdirSync(assetsDir).filter(f => f.startsWith('.upload-'));
            assert.deepEqual(leftovers, []);
        } finally {
            await new Promise(resolve => uploadServer.close(resolve));
        }
    });

    it('lets per-block Max Width and Media Width break out past the default 1180px column up to full canvas width', async () => {
        service.upsertProject({
            id: 'wide-block-qa',
            name: 'Wide Block QA',
            canvas: { preset: '1080p', width: 1920, height: 1080, fps: 30 },
            theme: { maxColumnWidth: 1180, paddingH: 96 },
            timing: { mode: 'speed', speedPxPerSec: 100, leadInSec: 0, leadOutSec: 0 },
            blocks: [
                {
                    id: 'wb-card',
                    type: 'role-split',
                    presentation: 'card',
                    title: 'WIDE ROLE SPLIT',
                    duration: 4,
                    rows: [{ id: 'r1', role: 'Director', name: 'Alex Rivera', checked: true }],
                    style: { maxWidth: 1650 }
                },
                {
                    id: 'wb-media',
                    type: 'media',
                    presentation: 'card',
                    title: '',
                    duration: 4,
                    mediaKind: 'image',
                    mediaUrl: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="16" height="9"><rect width="16" height="9" fill="%23334155"/></svg>',
                    mediaWidth: 1920,
                    mediaHeight: 600
                }
            ]
        });

        const puppeteer = require('puppeteer');
        const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
        try {
            const page = await browser.newPage();
            await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
            await page.goto(`http://127.0.0.1:${port}/overlays/credit-suite.html?project=wide-block-qa&export=1`, { waitUntil: 'networkidle0' });
            await page.waitForFunction(() => Boolean(window.__creditSuiteReady), { timeout: 10000 });

            const widths = await page.evaluate(async () => {
                await window.__creditSuiteSeek(1.5);
                const roleTable = document.querySelector('[data-block-id="wb-card"] .cs-role-table');
                const roleW = roleTable ? Math.round(roleTable.getBoundingClientRect().width) : 0;

                await window.__creditSuiteSeek(5.5);
                const mediaFrame = document.querySelector('[data-block-id="wb-media"] .cs-inline-media-frame');
                const mediaW = mediaFrame ? Math.round(mediaFrame.getBoundingClientRect().width) : 0;

                return { roleW, mediaW };
            });

            assert.ok(widths.roleW >= 1640, `Role-Split with maxWidth=1650 should render at ~1650px (got ${widths.roleW}px)`);
            assert.ok(widths.mediaW >= 1910, `Media block with mediaWidth=1920 should render full-bleed ~1920px (got ${widths.mediaW}px)`);
        } finally {
            await browser.close();
        }
    });

    it('uses project-wide Asset Library fonts, Font Variables, and removes hidden width caps across media/split-row/static sheets', async () => {
        const freshDefault = engine.normalizeProject({ name: 'Spacious Default QA' });
        assert.equal(freshDefault.theme.maxColumnWidth, 1440, 'default sequence column width should be 1440px');
        assert.equal(freshDefault.theme.paddingH, 64, 'default sequence horizontal padding should be 64px');

        const wideSvg = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="1600" height="900" fill="%2338bdf8"/></svg>';
        service.upsertProject({
            id: 'fonts-and-widths-qa',
            name: 'Fonts & Widths QA',
            canvas: { preset: '1080p', width: 1920, height: 1080, fps: 30 },
            theme: {
                headingFont: 'var:brand_heading_font',
                contentFont: 'Teko',
                maxColumnWidth: 1600,
                paddingH: 40
            },
            timing: { mode: 'speed', speedPxPerSec: 120, leadInSec: 0, leadOutSec: 0 },
            blocks: [
                {
                    id: 'fw-role',
                    type: 'role-split',
                    presentation: 'card',
                    title: 'CUSTOM FONT HEADING',
                    duration: 3,
                    rows: [{ id: 'r1', role: 'Lead', name: 'Alex Rivera', checked: true }]
                },
                {
                    id: 'fw-media-auto',
                    type: 'media',
                    presentation: 'card',
                    title: '',
                    duration: 3,
                    mediaKind: 'image',
                    mediaUrl: wideSvg,
                    mediaWidth: 1600,
                    mediaHeight: 0,
                    style: { bgColor: '#0F172AFF', bgOpacity: 0.75, bgPadding: 28 }
                },
                {
                    id: 'fw-split',
                    type: 'split-row',
                    presentation: 'card',
                    title: 'WIDE SPLIT ROW',
                    content: 'Paired media expands cleanly past old 1040px sub-cap.',
                    duration: 3,
                    mediaKind: 'image',
                    mediaUrl: wideSvg,
                    mediaWidth: 900,
                    mediaHeight: 0
                },
                {
                    id: 'fw-para',
                    type: 'paragraph',
                    presentation: 'card',
                    title: 'WIDE PARAGRAPH',
                    content: 'Paragraph block fills the active column width without the old 920px hardcoded cap.',
                    duration: 3
                }
            ]
        });

        const puppeteer = require('puppeteer');
        const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
        try {
            // 1. Studio font picker verification
            const studioPage = await browser.newPage();
            const studioErrors = [];
            studioPage.on('pageerror', err => studioErrors.push(err.message));
            await studioPage.setViewport({ width: 1440, height: 900 });
            await studioPage.goto(`http://127.0.0.1:${port}/tools/credit-suite.html`, { waitUntil: 'networkidle0' });
            await studioPage.waitForSelector('[data-cs-insp-tab="theme"]', { timeout: 6000 });
            await studioPage.click('[data-cs-insp-tab="theme"]');
            await studioPage.waitForSelector('select[data-p="theme.headingFont"]', { timeout: 6000 });

            const pickerState = await studioPage.evaluate(() => {
                const sel = document.querySelector('select[data-p="theme.headingFont"]');
                const groups = [...sel.querySelectorAll('optgroup')].map(g => ({
                    label: g.label,
                    values: [...g.querySelectorAll('option')].map(o => o.value)
                }));
                const manageLink = document.querySelector('a[href="/assets.html"][target="_blank"]');
                return { groups, hasManageLink: Boolean(manageLink) };
            });

            assert.equal(studioErrors.length, 0, `Studio should have zero pageerrors: ${studioErrors.join('; ')}`);
            assert.equal(pickerState.hasManageLink, true, 'Typography section should link to /assets.html with native target="_blank"');
            const uploadedGrp = pickerState.groups.find(g => /Uploaded Fonts/i.test(g.label));
            const varGrp = pickerState.groups.find(g => /Font Variables/i.test(g.label));
            const googleGrp = pickerState.groups.find(g => /Google Fonts/i.test(g.label));
            assert.ok(uploadedGrp?.values.includes('ArcadeCustomFont'), 'Uploaded Asset Library font must appear in picker');
            assert.ok(varGrp?.values.includes('var:brand_heading_font'), 'Font variable must appear in picker');
            assert.ok(googleGrp?.values.includes('Teko') && googleGrp?.values.includes('Cinzel'), 'Full project-wide Google Fonts + Credit Suite fonts must appear');
            await studioPage.close();

            // 2. Live/Export Overlay font resolution + zero width caps + static sheet verification
            const ovPage = await browser.newPage();
            const ovErrors = [];
            ovPage.on('pageerror', err => ovErrors.push(err.message));
            await ovPage.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
            await ovPage.goto(`http://127.0.0.1:${port}/overlays/credit-suite.html?project=fonts-and-widths-qa&export=1`, { waitUntil: 'networkidle0' });
            await ovPage.waitForFunction(() => Boolean(window.__creditSuiteReady), { timeout: 10000 });

            const overlayCheck = await ovPage.evaluate(async () => {
                await window.__creditSuiteSeek(1.2);
                const vp = document.querySelector('.cs-viewport');
                const headingVar = vp ? getComputedStyle(vp).getPropertyValue('--cs-heading-font').trim() : '';
                const assetStyle = document.getElementById('asset-font-faces')?.textContent || document.getElementById('cs-asset-font-faces')?.textContent || '';
                const googleHref = document.getElementById('cs-google-fonts')?.href || '';
                const roleW = Math.round(document.querySelector('[data-block-id="fw-role"] .cs-role-table')?.getBoundingClientRect().width || 0);

                await window.__creditSuiteSeek(4.2);
                const mediaFrame = document.querySelector('[data-block-id="fw-media-auto"] .cs-inline-media-frame');
                const mediaImg = mediaFrame?.querySelector('img');
                const mediaW = Math.round(mediaFrame?.getBoundingClientRect().width || 0);
                const mediaImgH = Math.round(mediaImg?.getBoundingClientRect().height || 0);

                await window.__creditSuiteSeek(7.2);
                const splitMediaW = Math.round(document.querySelector('[data-block-id="fw-split"] .cs-split-media')?.getBoundingClientRect().width || 0);
                const splitRowW = Math.round(document.querySelector('[data-block-id="fw-split"] .cs-split-row')?.getBoundingClientRect().width || 0);

                await window.__creditSuiteSeek(10.2);
                const paraW = Math.round(document.querySelector('[data-block-id="fw-para"] .cs-paragraph-body')?.getBoundingClientRect().width || 0);

                await window.__creditSuitePrepareStaticSheet();
                const staticMediaW = Math.round(document.querySelector('[data-block-id="fw-media-auto"] .cs-inline-media-frame')?.getBoundingClientRect().width || 0);

                return { headingVar, assetStyle, googleHref, roleW, mediaW, mediaImgH, splitMediaW, splitRowW, paraW, staticMediaW };
            });

            assert.equal(ovErrors.length, 0, `Overlay should have zero pageerrors: ${ovErrors.join('; ')}`);
            assert.match(overlayCheck.headingVar, /ArcadeCustomFont/, `var:brand_heading_font should resolve to ArcadeCustomFont (got ${overlayCheck.headingVar})`);
            assert.match(overlayCheck.assetStyle, /@font-face[\s\S]*ArcadeCustomFont/, 'Uploaded Asset Library font @font-face must be injected');
            assert.ok(!overlayCheck.googleHref.includes('ArcadeCustomFont'), `Uploaded Asset Library font must NOT be requested from Google Fonts (href: ${overlayCheck.googleHref})`);
            assert.ok(overlayCheck.googleHref.includes('Teko'), `Google Font Teko should be requested (href: ${overlayCheck.googleHref})`);
            assert.ok(overlayCheck.roleW >= 1480, `Role-Split should fill 1600px column without old 1040px CSS cap (got ${overlayCheck.roleW}px)`);
            assert.ok(overlayCheck.mediaW >= 1580, `Auto-height media with card padding should render at ~1600px (got ${overlayCheck.mediaW}px)`);
            assert.ok(overlayCheck.mediaImgH >= 850, `Auto-height 16:9 media at 1600px wide should scale proportionally ~900px tall (got ${overlayCheck.mediaImgH}px)`);
            assert.ok(overlayCheck.splitMediaW >= 880, `Split-row mediaWidth=900 should render ~900px wide (got ${overlayCheck.splitMediaW}px)`);
            assert.ok(overlayCheck.splitRowW >= 1300, `Split-row should expand past old 1040px CSS cap (got ${overlayCheck.splitRowW}px)`);
            assert.ok(overlayCheck.paraW >= 1480, `Paragraph should fill 1600px column without old 920px CSS cap (got ${overlayCheck.paraW}px)`);
            assert.ok(overlayCheck.staticMediaW >= 1580, `Static sheet export should preserve full 1600px media width (got ${overlayCheck.staticMediaW}px)`);
            await ovPage.close();
        } finally {
            await browser.close();
        }
    });

    it('stays completely idle with zero disk I/O when disabled and enforces export authorization', async () => {
        const disabledDir = fs.mkdtempSync(path.join(os.tmpdir(), 'streampulse-cs-disabled-'));
        try {
            let enabledFlag = false;
            const lazyService = createCreditSuiteService({
                dataDir: disabledDir,
                isEnabled: () => enabledFlag
            });
            assert.equal(lazyService.isLoaded(), false, 'Disabled service must not load projects on startup');
            assert.equal(fs.existsSync(lazyService.statePath), false, 'Disabled service must not create projects.json on disk');

            const guardedRoutes = createCreditSuiteRoutes({
                creditSuiteService: lazyService,
                creditSuiteExporter: { getCapabilities: () => ({ ffmpeg: { available: false }, formats: {} }), startExport: () => ({ id: 'x' }) },
                isCreditSuiteEnabled: () => enabledFlag,
                isAuthorizedExportRequest: () => false
            });

            const runReq = (method, rawUrl, body = null) => new Promise((resolve, reject) => {
                const { Readable } = require('stream');
                const req = new Readable({ read() {} });
                req.method = method;
                req.url = rawUrl;
                req.headers = { 'content-type': 'application/json' };
                if (body) req.push(JSON.stringify(body));
                req.push(null);
                let statusCode = 200;
                let out = '';
                const res = {
                    writeHead(code) { statusCode = code; },
                    end(chunk) { if (chunk) out += chunk; resolve({ status: statusCode, json: out ? JSON.parse(out) : null }); }
                };
                const parsedUrl = new URL(rawUrl, 'http://127.0.0.1');
                Promise.resolve(guardedRoutes(req, res, parsedUrl, parsedUrl.pathname)).catch(reject);
            });

            const disabledStatus = await runReq('GET', '/api/credit-suite/status');
            assert.equal(disabledStatus.status, 200);
            assert.equal(disabledStatus.json.enabled, false);
            assert.equal(disabledStatus.json.state, 'disabled');
            assert.equal(lazyService.isLoaded(), false, 'Disabled status poll must not trigger lazy disk load');
            assert.equal(fs.existsSync(lazyService.statePath), false, 'Disabled status poll must not create disk files');

            const blockedPlay = await runReq('POST', '/api/credit-suite/play');
            assert.equal(blockedPlay.status, 403, 'Control routes must return 403 while disabled');

            // Enable module -> unauthorized export must be rejected with 403
            enabledFlag = true;
            const unauthExport = await runReq('POST', '/api/credit-suite/export', { format: 'mp4' });
            assert.equal(unauthExport.status, 403, 'Unauthorized export request must be rejected with 403');
        } finally {
            fs.rmSync(disabledDir, { recursive: true, force: true });
        }
    });

    it('audio editing preserves source position, fades and volume points through splits, trims and repeated cuts', () => {
        const original = audioEditProject();
        const before = JSON.stringify(original);
        const solved = engine.solveTimeline(original);
        for (const cut of [1.2, 4, 8.6]) {
            const result = engine.editAudioTrack(original, solved, { trackId: 'music-track', clipId: 'music', action: 'split', timeSec: cut });
            const project = engine.normalizeProject({ ...original, tracks: [{ ...original.tracks[0], clips: result.clips }] });
            const edited = engine.solveTimeline(project);
            assert.equal(result.clips.length, 2);
            for (let t = 1.005; t < 8.999; t += 0.037) {
                const a = engine.evaluateFrame(t, solved, original).activeAudio[0];
                const b = engine.evaluateFrame(t, edited, project).activeAudio[0];
                assert.ok(Math.abs(a.gain - b.gain) < 1e-6, `split at ${cut} must preserve gain at ${t}`);
                assert.ok(Math.abs(a.mediaTime - b.mediaTime) < 1e-6, 'source position must include playback rate and original in-point');
            }
        }
        const trimmed = engine.sliceAudioClip(original.tracks[0].clips[0], 8, 2, 6, 3);
        assert.equal(trimmed.audioStartSec, 3.25);
        assert.equal(trimmed.audioFadeOffsetSec, 2);
        assert.equal(trimmed.audioFadeDurationSec, 8);
        const trimmedAgain = engine.sliceAudioClip(trimmed, 4, 0.5, 3, 3.5);
        assert.equal(trimmedAgain.audioStartSec, 4);
        assert.equal(trimmedAgain.audioFadeOffsetSec, 2.5);
        assert.equal(trimmedAgain.audioFadeDurationSec, 8);
        const points = engine.normalizeAudioPoints([{ timeSec: 3, volume: 40 }, { timeSec: 1, volume: 30 }, { timeSec: 1, volume: 0, curve: 'hold' }, { timeSec: NaN, volume: 100 }]);
        assert.deepEqual(points, [{ timeSec: 1, volume: 0, curve: 'hold' }, { timeSec: 3, volume: 40, curve: 'linear' }]);
        assert.equal(engine.evaluateAudioAutomation(points, 2.999), 0);
        assert.equal(engine.evaluateAudioAutomation(points, 3), 0.4);
        const dense = Array.from({ length: 64 }, (_, i) => ({ timeSec: 1 + i / 10, volume: i % 2 ? 10 : 90, curve: 'linear' }));
        const denseCut = engine.sliceAudioClip({ ...original.tracks[0].clips[0], audioGainPoints: dense }, 10, 0.5, 9.5, 0.5);
        assert.equal(denseCut.audioGainPoints.length, 64, 'cut boundaries must not silently drop dense automation points');
        assert.equal(JSON.stringify(original), before, 'editing helpers must never mutate the original or its shared arrays');
    });

    it('audio editing deletes ranges with optional track-only ripple and validates edits without moving visuals or other audio', () => {
        const project = audioEditProject();
        const baseClip = project.tracks[0].clips[0];
        project.tracks[0].clips.push(engine.normalizeClip({ ...baseClip, id: 'later', startSec: 11, durationSec: 1 }));
        project.tracks[0].clips.push(engine.normalizeClip({ ...baseClip, id: 'disabled', enabled: false, timingMode: 'block', anchorBlockId: 'opening', anchorOffsetSec: 8 }));
        project.tracks.push(engine.normalizeTrack({ id: 'visual', layer: 'side', clips: [{ id: 'picture', startSec: 11, durationSec: 1 }] }));
        project.tracks.push(engine.normalizeTrack({ id: 'sfx', layer: 'audio', clips: [{ id: 'stinger', audioRole: 'sfx', timingMode: 'block', anchorBlockId: 'opening', anchorOffsetSec: 8 }] }));
        const before = JSON.stringify(project);
        const solved = engine.solveTimeline(project);
        const edit = extra => engine.editAudioTrack(project, solved, { trackId: 'music-track', clipId: 'music', action: 'delete', fromSec: 2, toSec: 4, ...extra });
        const gap = edit({});
        assert.equal(gap.clips[0].durationSec, 2);
        assert.equal(gap.clips[1].startSec, 5);
        assert.equal(gap.clips[1].audioStartSec, 6.25);
        assert.equal(gap.clips.find(c => c.id === 'later').startSec, 11);
        const ripple = edit({ ripple: true });
        assert.equal(ripple.clips[1].startSec, 3, 'ripple splices the right source portion immediately after the left');
        assert.equal(ripple.clips.find(c => c.id === 'later').startSec, 9);
        assert.equal(ripple.clips.find(c => c.id === 'disabled').startSec, 6, 'disabled block-anchored audio also keeps its correct relative timing');
        assert.equal(JSON.stringify(project), before);
        const mixed = JSON.parse(before);
        mixed.tracks[0].layer = 'side';
        mixed.tracks[0].clips.push(engine.normalizeClip({ id: 'mixed-visual', elementType: 'image', startSec: 11, durationSec: 1 }));
        const mixedEdit = engine.editAudioTrack(mixed, engine.solveTimeline(mixed), {
            trackId: 'music-track', clipId: 'music', action: 'delete', fromSec: 2, toSec: 4, ripple: true
        });
        assert.equal(mixedEdit.clips.find(c => c.id === 'mixed-visual').startSec, 11, 'visual clips on a mixed track must not ripple with audio');
        assert.equal(mixedEdit.clips.find(c => c.id === 'later').startSec, 9);
        assert.throws(() => edit({ fromSec: -1 }), /range/);
        assert.throws(() => edit({ fromSec: 0.005, toSec: 4 }), /fragment/);
        assert.throws(() => edit({ toSec: 9 }), /range/);
        assert.throws(() => engine.editAudioTrack(project, solved, { trackId: 'music-track', clipId: 'music', action: 'split', timeSec: 1 }), /playhead/);
        project.tracks[0].locked = true;
        assert.throws(() => edit({}), /Unlock/);
        project.tracks[0].locked = false;
        project.tracks[0].clips = Array.from({ length: 100 }, (_, i) => ({ ...baseClip, id: i ? `other-${i}` : 'music' }));
        assert.throws(() => engine.editAudioTrack(project, engine.solveTimeline(project), { trackId: 'music-track', clipId: 'music', action: 'split', timeSec: 2 }), /100 clips/);
        const short = engine.normalizeClip({ elementType: 'audio', durationSec: 0.01 });
        assert.equal(short.durationSec, 0.01);
    });

    it('audio editing exports sample-level gain ramps, hard cuts and preserved fades with live-engine parity', t => {
        const caps = exporter.getCapabilities().ffmpeg;
        if (!caps.available) { t.skip('FFmpeg is unavailable'); return; }
        const wav = path.join(tmpDir, 'custom-overlay-assets', 'audio-edit.wav');
        writeAudioEditFixture(wav);
        const clip = engine.normalizeClip({
            id: 'rendered-audio', elementType: 'audio', durationSec: 2, mediaUrl: '/custom-overlay-assets/audio-edit.wav',
            audioVolume: 80, audioLoop: true, audioRate: 1.5, audioStartSec: 0.2,
            audioFadeInSec: 0.5, audioFadeOutSec: 0.5, audioFadeOffsetSec: 0.2, audioFadeDurationSec: 2.5,
            audioGainPoints: [
                { timeSec: 0, volume: 100, curve: 'hold' }, { timeSec: 0.5, volume: 0, curve: 'hold' },
                { timeSec: 1, volume: 25 }, { timeSec: 1.5, volume: 100 }
            ]
        });
        const args = exporter.buildFfmpegArgs('mp4', 15, path.join(tmpDir, 'gain-check.mp4'), { audioClips: [clip], durationSec: 3 });
        const filter = args[args.indexOf('-filter_complex') + 1];
        const { spawnSync } = require('node:child_process');
        const decoded = spawnSync(caps.path, [
            '-v', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=16x16:d=3',
            '-stream_loop', '-1', '-i', wav, '-filter_complex', filter,
            '-map', '[aout]', '-f', 'f32le', '-acodec', 'pcm_f32le', '-'
        ], { maxBuffer: 8 * 1024 * 1024 });
        assert.equal(decoded.status, 0, decoded.stderr?.toString());
        const project = engine.normalizeProject({ ...audioEditProject(), tracks: [{ id: 'rendered', layer: 'audio', clips: [clip] }] });
        const solved = engine.solveTimeline(project);
        for (const time of [0.1, 0.35, 0.49, 0.51, 0.9, 1.01, 1.25, 1.7, 1.85, 2.25, 2.75]) {
            let squares = 0;
            const from = Math.round((time - 0.005) * 48000);
            const to = Math.round((time + 0.005) * 48000);
            for (let sample = from; sample < to; sample++) squares += decoded.stdout.readFloatLE(sample * 8) ** 2;
            const rms = Math.sqrt(squares / (to - from));
            const gain = engine.evaluateFrame(time, solved, project).activeAudio[0]?.gain || 0;
            assert.ok(Math.abs(rms - (0.25 / Math.sqrt(2)) * gain) < 0.01, `exported RMS at ${time}s (${rms}) must match live gain ${gain}`);
        }
        for (const [format, codec] of [['mp4', 'aac'], ['webm-alpha', 'libopus'], ['prores-alpha', 'pcm_s16le']]) {
            const result = exporter.buildFfmpegArgs(format, 30, path.join(tmpDir, 'out'), { audioClips: [clip], durationSec: 2 });
            assert.equal(result[result.indexOf('-c:a') + 1], codec);
            assert.match(result[result.indexOf('-filter_complex') + 1], /aeval/);
        }
    });

    it('audio editing works through real Studio controls, waveform gestures, undo, persistence and live OBS playback', async () => {
        writeAudioEditFixture(path.join(tmpDir, 'custom-overlay-assets', 'audio-edit.wav'));
        const fixture = audioEditProject();
        Object.assign(fixture.tracks[0].clips[0], { durationSec: 6, audioGainPoints: [], audioFadeInSec: 0, audioFadeOutSec: 0 });
        service.upsertProject(fixture, { setActive: true });
        const puppeteer = require('puppeteer');
        const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
        try {
            const page = await browser.newPage();
            const errors = [];
            page.on('pageerror', error => errors.push(error.message));
            const instrument = () => {
                window.__editAudioNodes = [];
                const create = document.createElement;
                document.createElement = function (tag, ...args) {
                    const element = create.call(this, tag, ...args);
                    if (String(tag).toLowerCase() === 'audio') window.__editAudioNodes.push(element);
                    return element;
                };
                const raf = window.requestAnimationFrame;
                window.__editRafRequests = 0;
                window.requestAnimationFrame = function (callback) {
                    window.__editRafRequests++;
                    return raf.call(this, callback);
                };
            };
            await page.evaluateOnNewDocument(instrument);
            await page.setViewport({ width: 1440, height: 900 });
            await page.goto(`http://127.0.0.1:${port}/tools/credit-suite.html#timing-timeline`, { waitUntil: 'networkidle0' });
            await page.waitForSelector('[data-tl-clip="music"]');
            await page.click('[data-tl-clip="music"]');
            await page.waitForSelector('[data-audio-edit="split"]');
            await page.evaluate(() => {
                for (let i = 0; i < 4; i++) document.getElementById('cs-btn-step-fwd').click();
            });
            await page.click('[data-audio-edit="split"]');
            const save = async () => {
                await page.click('#cs-btn-save');
                await page.waitForFunction(() => document.getElementById('cs-dirty-pill')?.textContent === 'Saved');
                return (await requestRaw(port, 'GET', `/api/credit-suite/projects/${fixture.id}`)).body.project;
            };
            let saved = await save();
            assert.equal(saved.tracks[0].clips.length, 2);
            const rightId = saved.tracks[0].clips[1].id;
            assert.equal(saved.tracks[0].clips[1].audioStartSec, 4.75);
            assert.equal(saved.tracks[0].clips[1].startSec, 4);
            await page.evaluate(() => document.getElementById('cs-btn-step-fwd').click());
            await page.click('.cs-audio-points summary');
            await page.click('[data-audio-add-point]');
            await page.waitForSelector('[data-audio-point-row="1"]');
            await page.evaluate(() => {
                const input = document.querySelector('[data-audio-point-row="1"] [data-point-field="volume"]');
                input.focus();
                input.value = '25';
                input.dispatchEvent(new Event('change', { bubbles: true }));
            });
            await page.select('[data-audio-point-row="1"] [data-point-field="curve"]', 'hold');
            await page.evaluate(() => {
                const input = document.querySelector('[data-audio-point-row="1"] [data-point-field="timeSec"]');
                input.focus();
                input.value = '1.25';
                input.dispatchEvent(new Event('change', { bubbles: true }));
            });
            saved = await save();
            assert.deepEqual(saved.tracks[0].clips[1].audioGainPoints[1], { timeSec: 1.25, volume: 25, curve: 'hold' }, 'consecutive numeric edits must not discard the previous field change');
            await page.evaluate(() => {
                window.__editScene = document.getElementById('cs-stage-scaler').firstElementChild;
                window.__editAudioCount = window.__editAudioNodes.length;
            });
            const handle = await page.$(`[data-tl-clip="${rightId}"] [data-audio-point="1"]`);
            const box = await handle.boundingBox();
            await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
            await page.mouse.down();
            await page.mouse.move(box.x + box.width / 2 + 4, box.y + box.height / 2 - 8, { steps: 4 });
            await page.mouse.up();
            assert.equal(await page.evaluate(() =>
                window.__editScene === document.getElementById('cs-stage-scaler').firstElementChild
                && window.__editAudioCount === window.__editAudioNodes.length), true, 'volume gestures must not rebuild the stage or recreate audio');
            saved = await save();
            assert.ok(saved.tracks[0].clips[1].audioGainPoints[1].volume > 40);
            await page.click('#cs-btn-undo');
            let undo = await save();
            assert.equal(undo.tracks[0].clips[1].audioGainPoints[1].volume, 25, 'one Undo reverses the complete point gesture');
            await page.click('#cs-btn-redo');
            saved = await save();
            assert.ok(saved.tracks[0].clips[1].audioGainPoints[1].volume > 40);
            await page.reload({ waitUntil: 'networkidle0' });
            await page.click(`[data-tl-clip="${rightId}"]`);
            await page.waitForSelector('[data-audio-point-row="1"]');
            const persisted = await page.$eval('[data-audio-point-row="1"] [data-point-field="volume"]', input => Number(input.value));
            assert.equal(persisted, saved.tracks[0].clips[1].audioGainPoints[1].volume);
            await page.evaluate(() => { window.__editRafRequests = 0; });
            await new Promise(resolve => setTimeout(resolve, 250));
            assert.ok(await page.evaluate(() => window.__editRafRequests < 3), 'paused editor must not add an animation loop for envelopes');
            const live = await browser.newPage();
            live.on('pageerror', error => errors.push(error.message));
            await live.evaluateOnNewDocument(instrument);
            await live.goto(`http://127.0.0.1:${port}/overlays/credit-suite.html?project=${fixture.id}&autoplay=0`, { waitUntil: 'networkidle0' });
            await live.waitForFunction(() => window.__creditSuiteReady && window.__creditSuiteAudioReady);
            const audible = await live.evaluate(() => {
                const frame = window.__creditSuiteSeek(6);
                const meta = window.__creditSuiteGetMeta();
                return {
                    gain: frame.activeAudio[0].gain,
                    actualGain: window.__editAudioNodes[1].volume,
                    points: meta.audioClips[1].audioGainPoints,
                    offset: meta.audioClips[1].audioStartSec
                };
            });
            assert.ok(Math.abs(audible.gain - audible.actualGain) < 0.005);
            assert.deepEqual(audible.points, saved.tracks[0].clips[1].audioGainPoints);
            assert.equal(audible.offset, 4.75);
            await live.close();
            await page.bringToFront();
            await page.click('[data-tl-clip="music"]');
            const setRange = async () => page.evaluate(() => {
                document.getElementById('cs-audio-range-in').value = '1';
                document.getElementById('cs-audio-range-out').value = '2';
            });
            await setRange();
            await page.click('[data-audio-edit="delete"]');
            let cut = await save();
            assert.deepEqual(cut.tracks[0].clips.map(clip => clip.startSec), [1, 3, 4], 'Delete leaves a silent gap and does not move later music');
            await page.click('#cs-btn-undo');
            await setRange();
            await page.click('[data-audio-edit="ripple"]');
            cut = await save();
            assert.deepEqual(cut.tracks[0].clips.map(clip => clip.startSec), [1, 2, 3], 'Ripple Delete closes the gap on this audio track');
            assert.deepEqual(cut.blocks, fixture.blocks, 'credit blocks must remain unchanged');
            await page.click(`[data-tl-clip="${rightId}"]`);
            await page.$eval('[data-c-num="audioFadeInSec"]', input => {
                input.value = '0.5';
                input.dispatchEvent(new Event('change', { bubbles: true }));
            });
            cut = await save();
            const trim = await page.$(`[data-tl-clip="${rightId}"] [data-clip-trim="left"]`);
            const trimBox = await trim.boundingBox();
            const pps = await page.$eval('#cs-timeline-zoom', input => Number(input.value));
            await page.evaluate(() => { window.__editScene = document.getElementById('cs-stage-scaler').firstElementChild; });
            await page.mouse.move(trimBox.x + 5, trimBox.y + 5);
            await page.mouse.down();
            await page.mouse.move(trimBox.x + 5 + pps * 0.5, trimBox.y + 5, { steps: 3 });
            assert.equal(await page.evaluate(() => window.__editScene === document.getElementById('cs-stage-scaler').firstElementChild), true, 'trimming must preview geometry without rebuilding the scene per pointer event');
            await page.mouse.up();
            const trimmed = await save();
            assert.equal(trimmed.tracks[0].clips.at(-1).startSec, 3.5);
            assert.equal(trimmed.tracks[0].clips.at(-1).durationSec, 2.5);
            assert.equal(trimmed.tracks[0].clips.at(-1).audioStartSec, 5.5, 'left edge trim must advance source offset at the clip playback rate');
            await page.click('[data-audio-reset-fades]');
            const reapplied = await save();
            const gainAt = project => engine.evaluateFrame(3.6, engine.solveTimeline(project), project).activeAudio[0].gain;
            assert.ok(gainAt(reapplied) < gainAt(trimmed) * 0.3, 'reapplying fades must audibly move the fade-in back to the new clip edge');
            await page.click('#cs-btn-undo');
            assert.deepEqual((await save()).tracks[0].clips, trimmed.tracks[0].clips, 'reapplying fades must have its own undo step');
            await page.click('#cs-btn-undo');
            undo = await save();
            assert.deepEqual(undo.tracks[0].clips, cut.tracks[0].clips, 'one Undo restores the entire trim');
            const cancelHandle = await page.$(`[data-tl-clip="${rightId}"] [data-clip-trim="left"]`);
            const cancelBox = await cancelHandle.boundingBox();
            await page.mouse.move(cancelBox.x + 5, cancelBox.y + 5);
            await page.mouse.down();
            await page.mouse.move(cancelBox.x + 12, cancelBox.y + 5);
            await page.evaluate(() => window.dispatchEvent(new window.PointerEvent('pointercancel', { pointerId: 1 })));
            await page.mouse.up();
            assert.equal(await page.$eval('#cs-dirty-pill', element => element.textContent), 'Saved', 'cancelled trim must not dirty or mutate the project');
            await page.setViewport({ width: 390, height: 844 });
            await page.waitForSelector('[data-audio-edit="split"]');
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, 'new audio controls must not leak page width on mobile');
            await page.evaluate(() => window.dispatchEvent(new window.PageTransitionEvent('pagehide')));
            assert.equal(await page.evaluate(() => window.__editAudioNodes.every(audio => audio.paused)), true);
            await page.goto(`http://127.0.0.1:${port}/docs.html#credit-suite`, { waitUntil: 'networkidle0' });
            assert.match(await page.$eval('#credit-suite + .card', element => element.textContent), /Music Editing & Manual Volume Dips/);
            await page.goto(`http://127.0.0.1:${port}/api.html`, { waitUntil: 'networkidle0' });
            await page.type('#search', 'credit-suite');
            await page.click('#expand-all');
            assert.match(await page.$eval('#endpoints', element => element.innerText), /audioGainPoints/);
            assert.deepEqual(errors, [], 'Studio, live overlay and in-app documentation must have zero pageerrors');
        } finally {
            await browser.close();
        }
    });

    it('audio editing muxes large automated mixes through the actual export job and cleans temporary filters', async t => {
        const caps = exporter.getCapabilities().ffmpeg;
        if (!caps.available || !caps.encoders.libx264) { t.skip('H.264 FFmpeg encoder is unavailable'); return; }
        writeAudioEditFixture(path.join(tmpDir, 'custom-overlay-assets', 'audio-edit.wav'));
        const project = audioEditProject();
        project.id = 'large-audio-edit-qa';
        const source = project.tracks[0].clips[0];
        const points = Array.from({ length: 64 }, (_, i) => ({ timeSec: i / 20, volume: i % 2 ? 10 : 80, curve: 'linear' }));
        project.tracks[0].clips = Array.from({ length: 24 }, (_, i) => ({
            ...source, id: `automated-${i}`, startSec: 0, durationSec: 0.5, audioVolume: 5,
            audioGainPoints: points
        }));
        const args = exporter.buildFfmpegArgs('mp4', 1, path.join(tmpDir, 'large-graph.mp4'), {
            audioClips: project.tracks[0].clips, durationSec: 0.5
        });
        assert.ok(args[args.indexOf('-filter_complex') + 1].length > 50000, 'fixture must exercise the oversized filter-script fallback');
        service.upsertProject(project);
        const job = exporter.startExport(project, { format: 'mp4', fps: 1, scale: 0.5, durationSec: 0.5 });
        const deadline = Date.now() + 45000;
        let current = job;
        while (['queued', 'running'].includes(current.status) && Date.now() < deadline) {
            await new Promise(resolve => setTimeout(resolve, 150));
            current = exporter.getJob(job.id);
        }
        assert.equal(current.status, 'done', current.error || current.phase);
        const info = exporter.getJobFile(job.id);
        assert.ok(fs.statSync(info.filePath).size > 1000);
        assert.equal(fs.readdirSync(service.exportsDir).some(file => file.startsWith('.audio-')), false, 'large filter script must be removed after export');
    });

    it('supports background music, block-synced timed SFX, FFmpeg audio muxing, and adding cards in Proofread tab', async () => {
        // 1. Engine audio normalization, non-pushing reflow, block-synced SFX duration, & envelope math
        const audioProj = engine.normalizeProject({
            id: 'audio-sfx-qa',
            name: 'Audio & SFX QA',
            theme: { headingFont: 'Arial', contentFont: 'Arial' },
            canvas: { preset: '720p', width: 640, height: 360, fps: 15 },
            timing: { mode: 'speed', speedPxPerSec: 120, leadInSec: 0, leadOutSec: 0 },
            blocks: [
                { id: 'a-card-1', type: 'featured', presentation: 'card', title: 'OPENING', duration: 2 },
                { id: 'a-card-2', type: 'featured', presentation: 'card', title: 'FINALE', duration: 2 }
            ],
            tracks: [
                {
                    id: 'trk-audio',
                    name: 'Music & SFX',
                    layer: 'audio',
                    visible: true,
                    clips: [
                        {
                            id: 'bgm-1',
                            elementType: 'audio',
                            name: 'Theme Song',
                            audioRole: 'music',
                            mediaUrl: '/custom-overlay-assets/test-tone.wav',
                            timingMode: 'timecode',
                            startSec: 0,
                            durationSec: 4,
                            audioVolume: 80,
                            audioFadeInSec: 0.5,
                            audioFadeOutSec: 0.5,
                            audioLoop: true
                        },
                        {
                            id: 'sfx-1',
                            elementType: 'audio',
                            name: 'Finale Chime',
                            audioRole: 'sfx',
                            mediaUrl: '/custom-overlay-assets/test-tone.wav',
                            timingMode: 'block',
                            anchorBlockId: 'a-card-2',
                            anchorOffsetSec: 0.1,
                            durationSec: 0.8,
                            audioVolume: 90,
                            audioFadeInSec: 0,
                            audioFadeOutSec: 0
                        }
                    ]
                }
            ]
        });

        const solved = engine.solveTimeline(audioProj);
        const bgmRc = solved.resolvedClips.find(r => r.clip.id === 'bgm-1');
        const sfxRc = solved.resolvedClips.find(r => r.clip.id === 'sfx-1');
        assert.equal(bgmRc.pushTargetZone, 'none', 'Audio clips must never trigger Auto-Reflow');
        assert.equal(sfxRc.pushTargetZone, 'none', 'SFX clips must never trigger Auto-Reflow');
        assert.ok(Math.abs(sfxRc.startSec - 2.1) < 0.05, `Block-synced SFX should start at 2.1s (got ${sfxRc.startSec})`);
        assert.ok(Math.abs(sfxRc.durationSec - 0.8) < 0.05, `Block-synced SFX should keep its 0.8s duration (got ${sfxRc.durationSec})`);

        const fFadeIn = engine.evaluateFrame(0.25, solved, audioProj);
        assert.equal(fFadeIn.activeClips.length, 0, 'Audio clips must not appear in visual activeClips');
        assert.equal(fFadeIn.activeAudio.length, 1);
        assert.ok(Math.abs(fFadeIn.activeAudio[0].gain - 0.4) < 0.02, `Halfway through 0.5s fade-in at 80% vol should be ~0.4 (got ${fFadeIn.activeAudio[0].gain})`);

        const fBoth = engine.evaluateFrame(2.3, solved, audioProj);
        assert.equal(fBoth.activeAudio.length, 2, 'Both music bed and SFX should be active at 2.3s');

        // 2. Write a valid tiny 1-second 48kHz stereo PCM WAV into tmpDir/custom-overlay-assets/test-tone.wav
        const wavPath = path.join(tmpDir, 'custom-overlay-assets', 'test-tone.wav');
        const sampleRate = 48000;
        const numSamples = sampleRate; // 1s
        const dataBytes = numSamples * 2 * 2; // stereo 16-bit
        const wavBuf = Buffer.alloc(44 + dataBytes);
        wavBuf.write('RIFF', 0);
        wavBuf.writeUInt32LE(36 + dataBytes, 4);
        wavBuf.write('WAVE', 8);
        wavBuf.write('fmt ', 12);
        wavBuf.writeUInt32LE(16, 16);
        wavBuf.writeUInt16LE(1, 20); // PCM
        wavBuf.writeUInt16LE(2, 22); // stereo
        wavBuf.writeUInt32LE(sampleRate, 24);
        wavBuf.writeUInt32LE(sampleRate * 4, 28);
        wavBuf.writeUInt16LE(4, 32);
        wavBuf.writeUInt16LE(16, 34);
        wavBuf.write('data', 36);
        wavBuf.writeUInt32LE(dataBytes, 40);
        for (let i = 0; i < numSamples; i++) {
            const s = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 8000);
            wavBuf.writeInt16LE(s, 44 + i * 4);
            wavBuf.writeInt16LE(s, 44 + i * 4 + 2);
        }
        fs.writeFileSync(wavPath, wavBuf);

        // Verify FFmpeg args builder constructs filter_complex & codec mapping
        const ffArgs = exporter.buildFfmpegArgs('mp4', 15, path.join(tmpDir, 'out.mp4'), {
            durationSec: 4,
            audioClips: [
                { mediaUrl: '/custom-overlay-assets/test-tone.wav', startSec: 0, durationSec: 4, audioVolume: 80, audioLoop: true, audioFadeInSec: 0.5, audioFadeOutSec: 0.5, audioRate: 1 },
                { mediaUrl: '/custom-overlay-assets/test-tone.wav', startSec: 2.1, durationSec: 0.8, audioVolume: 90, audioLoop: false, audioFadeInSec: 0, audioFadeOutSec: 0, audioRate: 1 }
            ]
        });
        assert.ok(ffArgs.includes('-filter_complex'), 'FFmpeg args must include -filter_complex when audio clips exist');
        assert.ok(ffArgs.includes('aac'), 'MP4 export with audio must encode AAC');
        const fcVal = ffArgs[ffArgs.indexOf('-filter_complex') + 1];
        assert.match(fcVal, /amix=inputs=2/, 'Two audio clips must be mixed with amix');
        assert.match(fcVal, /adelay=2100\|2100/, 'Timed SFX must be delayed to exact 2100ms offset');

        // 3. Real MP4 export with audio muxed (if FFmpeg is available)
        service.upsertProject(audioProj);
        const caps = exporter.getCapabilities();
        if (caps.ffmpeg.available && caps.ffmpeg.encoders.libx264) {
            const expRes = await requestRaw(port, 'POST', '/api/credit-suite/export', {
                projectId: 'audio-sfx-qa',
                format: 'mp4',
                fps: 15,
                width: 320,
                height: 180,
                durationSec: 1.5,
                includeAudio: true
            });
            assert.equal(expRes.status, 202);
            const jobId = expRes.body.job.id;
            let job = expRes.body.job;
            const deadline = Date.now() + 45000;
            while (Date.now() < deadline && (job.status === 'queued' || job.status === 'running')) {
                await new Promise(r => setTimeout(r, 200));
                const poll = await requestRaw(port, 'GET', `/api/credit-suite/export/${encodeURIComponent(jobId)}`);
                job = poll.body.job;
            }
            assert.equal(job.status, 'done', `MP4+Audio export failed: ${job.error || job.phase}`);
            const info = exporter.getJobFile(jobId);
            assert.ok(info && fs.existsSync(info.filePath) && fs.statSync(info.filePath).size > 1000);
            // Inspect container streams via ffmpeg -i (exits non-zero with no output file; stderr lists streams)
            const { spawnSync } = require('node:child_process');
            const probe = spawnSync(caps.ffmpeg.path, ['-i', info.filePath], { encoding: 'utf8' });
            assert.match(probe.stderr || '', /Audio: aac/i, `Exported MP4 must contain muxed AAC audio stream (stderr: ${(probe.stderr || '').slice(-400)})`);
        }

        // 4. Live Overlay audio pre-buffering + Studio UI checks
        const puppeteer = require('puppeteer');
        const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox', '--autoplay-policy=no-user-gesture-required'] });
        try {
            // Verify live overlay pre-buffers audio before autoplay starts with zero pageerrors
            const livePage = await browser.newPage();
            const liveErrors = [];
            livePage.on('pageerror', err => liveErrors.push(err.message));
            await livePage.setViewport({ width: 640, height: 360 });
            await livePage.goto(`http://127.0.0.1:${port}/overlays/credit-suite.html?project=audio-sfx-qa`, { waitUntil: 'networkidle0' });
            try {
                await livePage.waitForFunction(() => Boolean(window.__creditSuiteReady && window.__creditSuiteAudioReady), { timeout: 35000 });
            } catch (error) {
                const state = await livePage.evaluate(() => ({
                    ready: window.__creditSuiteReady,
                    audioReady: window.__creditSuiteAudioReady,
                    fonts: document.fonts.status,
                    visibility: getComputedStyle(document.getElementById('cs-overlay-root')).visibility,
                    media: [...document.querySelectorAll('audio')].map(a => ({ readyState: a.readyState, networkState: a.networkState, error: a.error?.code, src: a.currentSrc }))
                }));
                throw new Error(`Credit Suite overlay did not become ready: ${JSON.stringify({ state, liveErrors })}`, { cause: error });
            }
            const liveVis = await livePage.evaluate(() => getComputedStyle(document.getElementById('cs-overlay-root')).visibility);
            assert.equal(liveVis, 'visible', 'Overlay root must become visible once full media preload finishes');
            await new Promise(r => setTimeout(r, 350));
            assert.equal(liveErrors.length, 0, `Live overlay with audio should have zero pageerrors: ${liveErrors.join('; ')}`);
            await livePage.close();

            const page = await browser.newPage();
            const errors = [];
            page.on('pageerror', err => errors.push(err.message));
            await page.setViewport({ width: 1440, height: 900 });
            await page.goto(`http://127.0.0.1:${port}/tools/credit-suite.html#timing-timeline`, { waitUntil: 'networkidle0' });
            await page.waitForSelector('#cs-tl-add-audio', { timeout: 6000 });

            // Click "+ Music / SFX" -> opens dedicated Audio Clip Inspector
            await page.click('#cs-tl-add-audio');
            await page.waitForSelector('#cs-match-credits-to-song', { timeout: 5000 });
            const audioInsp = await page.evaluate(() => ({
                hasRoleSel: Boolean(document.querySelector('select[data-c="audioRole"]')),
                hasFitSongBtn: Boolean(document.querySelector('#cs-match-credits-to-song')),
                hasAudioLibBtn: Boolean(document.querySelector('#cs-pick-audio-asset')),
                hasNoSpatialGizmo: !document.querySelector('#cs-active-gizmo')
            }));
            assert.equal(audioInsp.hasRoleSel, true);
            assert.equal(audioInsp.hasFitSongBtn, true);
            assert.equal(audioInsp.hasAudioLibBtn, true);
            assert.equal(audioInsp.hasNoSpatialGizmo, true, 'Audio clips must not render a canvas spatial gizmo');

            // Switch to Content & Proofread tab -> add a new Featured Card & toggle Card/Crawl
            await page.click('[data-cs-main-view="content"]');
            await page.waitForSelector('#cs-cr-add-toggle', { timeout: 5000 });
            const beforeCount = await page.evaluate(() => document.querySelectorAll('#cs-content-blocks-list [data-cr-block]').length);
            await page.click('#cs-cr-add-toggle');
            await page.waitForSelector('[data-cr-new-block="featured"]', { timeout: 4000 });
            await page.click('[data-cr-new-block="featured"]');

            const afterProofread = await page.evaluate(() => {
                const cards = [...document.querySelectorAll('#cs-content-blocks-list [data-cr-block]')];
                const last = cards[cards.length - 1];
                const toggleBtn = last?.querySelector('[data-cr-toggle-pres]');
                return {
                    count: cards.length,
                    lastModeBefore: toggleBtn?.textContent.trim() || ''
                };
            });
            assert.equal(afterProofread.count, beforeCount + 1, 'Adding Featured Card in Proofread tab should append a new block');
            assert.equal(afterProofread.lastModeBefore, 'Card');

            // Toggle Card -> Crawl right inside Proofread header
            await page.evaluate(() => {
                const cards = [...document.querySelectorAll('#cs-content-blocks-list [data-cr-block]')];
                cards[cards.length - 1]?.querySelector('[data-cr-toggle-pres]')?.click();
            });
            const lastModeAfter = await page.evaluate(() => {
                const cards = [...document.querySelectorAll('#cs-content-blocks-list [data-cr-block]')];
                return cards[cards.length - 1]?.querySelector('[data-cr-toggle-pres]')?.textContent.trim() || '';
            });
            assert.equal(lastModeAfter, 'Crawl', 'Clicking Card/Crawl chip in Proofread tab should toggle block presentation');
            assert.equal(errors.length, 0, `Zero pageerrors expected, got: ${errors.join('; ')}`);
        } finally {
            await browser.close();
        }
    });

    it('shows and edits roster Live Placeholder variables with resolved entries in Content & Proofread (#credits-content)', async () => {
        const activeProjectId = service.getState().activeProjectId;
        const originalVariables = mockVarsState.variables;
        mockVarsState.variables = [
            ...originalVariables,
            { name: 'donors_list', type: 'text', value: 'Alice\nBob\nCharlie' },
            { name: 'donors_alt', type: 'text', value: 'Dana, Evan' }
        ];
        const proj = engine.normalizeProject({
            id: 'proofread-placeholder-roster',
            name: 'Proofread Placeholder Roster QA',
            theme: { headingFont: 'Arial', contentFont: 'Arial' },
            blocks: [
                {
                    id: 'donors-roster',
                    type: 'roster',
                    presentation: 'crawl',
                    title: 'Donors',
                    dataSource: { type: 'placeholder', expression: '{{var.donors_list}}' },
                    names: []
                }
            ]
        });
        service.upsertProject(proj, { setActive: true });

        const puppeteer = require('puppeteer');
        const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
        try {
            const page = await browser.newPage();
            const errors = [];
            page.on('pageerror', err => errors.push(err.message));
            await page.setViewport({ width: 1280, height: 800 });
            await page.goto(`http://127.0.0.1:${port}/tools/credit-suite.html#credits-content`, { waitUntil: 'networkidle0' });
            await page.waitForSelector('[data-cr-ds-expr="donors-roster"]', { timeout: 6000 });
            await page.waitForFunction(() => {
                const chips = [...document.querySelectorAll('[data-cr-ds-preview="donors-roster"] .cs-cr-ds-chip')];
                return chips.length === 3;
            }, { timeout: 6000 });

            const initial = await page.evaluate(() => ({
                expr: document.querySelector('[data-cr-ds-expr="donors-roster"]')?.value || '',
                hasPickBtn: Boolean(document.querySelector('[data-cr-ds-pick="donors-roster"]')),
                hasManualAddBtn: Boolean(document.querySelector('[data-cr-add-name="donors-roster"]')),
                chips: [...document.querySelectorAll('[data-cr-ds-preview="donors-roster"] .cs-cr-ds-chip')].map(el => el.textContent.trim()),
                stats: document.getElementById('cs-content-stats')?.textContent || ''
            }));
            assert.equal(initial.expr, '{{var.donors_list}}');
            assert.equal(initial.hasPickBtn, true);
            assert.equal(initial.hasManualAddBtn, false);
            assert.deepEqual(initial.chips, ['Alice', 'Bob', 'Charlie']);
            assert.match(initial.stats, /3 credited entries/);

            await page.evaluate(() => {
                const input = document.querySelector('[data-cr-ds-expr="donors-roster"]');
                input.value = '{{var.donors_alt}}';
                input.dispatchEvent(new Event('input', { bubbles: true }));
            });
            await page.waitForFunction(() => {
                const chips = [...document.querySelectorAll('[data-cr-ds-preview="donors-roster"] .cs-cr-ds-chip')].map(el => el.textContent.trim());
                return chips.length === 2 && chips[0] === 'Dana' && chips[1] === 'Evan';
            }, { timeout: 6000 });

            const updatedStats = await page.evaluate(() => document.getElementById('cs-content-stats')?.textContent || '');
            assert.match(updatedStats, /2 credited entries/);
            assert.equal(errors.length, 0, `Zero pageerrors expected, got: ${errors.join('; ')}`);
        } finally {
            await browser.close();
            mockVarsState.variables = originalVariables;
            if (activeProjectId) service.setActiveProject(activeProjectId);
        }
    });
});
