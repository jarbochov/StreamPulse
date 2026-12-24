'use strict';
const { before, after, describe, it } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { WebSocketServer } = require('ws');
const engine = require('../shared/credit-suite-engine.cjs');
const { createCreditSuiteService } = require('../server/services/credit-suite');
const { createCreditSuiteRoutes } = require('../server/routes/credit-suite');
const { createCreditSuiteExporter } = require('../server/services/credit-suite-exporter');
const { createStaticRouter } = require('../server/static-router');

describe('Presentation Studio and live output', () => {
    let browser, server, sockets, service, exporter, dir, base, project;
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
    async function page(url, viewport = { width: 1440, height: 1000 }) {
        const p = await browser.newPage();
        await p.setViewport(viewport);
        p.on('pageerror', error => errors.push(error.message));
        p.on('console', message => { if (message.type() === 'error' && /\[Credit ?Suite/.test(message.text())) errors.push(message.text()); });
        await p.goto(`${base}${url}`, { waitUntil: 'networkidle0' });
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
        const staticRouter = createStaticRouter({ rootDir: path.resolve(__dirname, '..'), publicDir: path.resolve(__dirname, '../public'), dataDir: dir });
        server = http.createServer(async (req, res) => {
            const url = new URL(req.url, 'http://127.0.0.1');
            if (await routes(req, res, url, url.pathname)) return;
            if (url.pathname === '/api/variables' || url.pathname === '/api/custom-overlays/assets') {
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify(url.pathname.endsWith('assets') ? { assets: [] } : { variables: [], sets: [] })); return;
            }
            if (staticRouter.handleRequest(req, res)) return;
            res.writeHead(404); res.end();
        });
        sockets = new WebSocketServer({ server });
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
    it('separates preview selection from program, reconstructs builds on reconnect, pauses and clears', { timeout: 45000 }, async () => {
        const studio = await page('/tools/credit-suite.html');
        const overlay = await page(`/overlays/credit-suite.html?project=${project.id}`);
        await overlay.waitForFunction(() => window.__creditSuiteReady);
        assert.equal(await overlay.$eval('.cs-presentation-viewport', node => node.style.visibility), 'hidden');
        await studio.bringToFront();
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
    it('plays entrances from the main Play Slide button, resumes pauses, resets builds and edits the visible timeline', { timeout: 30000 }, async () => {
        const p = await page('/tools/credit-suite.html', { width: 1440, height: 900 });
        await p.bringToFront();
        await p.click('[data-block-id="opening"].cs-block-row');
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
        assert.equal(await p.$eval('[data-zoom-value]', node => node.textContent), '200%');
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
        assert.equal(await p.$eval('[data-zoom-value]', node => node.textContent), '200%');
        assert.ok(Math.abs(await p.$eval('.cs-presentation-timeline', node => node.clientHeight) - resized) <= 2);
        await p.focus('.cs-presentation-divider'); await p.keyboard.press('ArrowDown');
        assert.ok(Math.abs(await p.$eval('.cs-presentation-timeline', node => node.clientHeight) - resized + 20) <= 2);
        await p.click('[data-zoom-fit]');
        assert.equal(await p.$eval('[data-zoom-value]', node => node.textContent), '100%');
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
            await p.waitForFunction(count => document.querySelector('[data-cue-clock]')?.textContent.includes(`Builds ${count}/3`), {}, index + 1);
            assert.equal(await p.evaluate(() => window.__liveBuildButton === document.querySelector('[data-cue-action="builds/next"]')), true, 'transport updates must not replace live build buttons or interrupt clicks');
        }
        await request('cues/clear', { projectId: clicks.id });
        await overlay.close(); await p.bringToFront();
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
    it('keeps laptop controls reachable, persists collapsible panels and restores the scrolling-credit toolbar', { timeout: 30000 }, async () => {
        service.upsertProject({ id: 'compact-credits-qa', name: 'Fictional Compact Credits' });
        const p = await page('/tools/credit-suite.html', { width: 1280, height: 720 });
        await p.bringToFront(); await p.select('#cs-project-select', project.id);
        for (const viewport of [{ width: 1280, height: 720 }, { width: 1366, height: 768 }]) {
            await p.setViewport(viewport);
            await p.evaluate(() => new Promise(resolve => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve))));
            assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
            assert.ok(await p.$eval('.cs-stage-canvas-area', node => node.clientHeight >= 240), 'laptop chrome must leave useful preview space with both panels shown');
            assert.ok(await p.$eval('.cs-transport-bar', node => node.clientHeight < 45), 'primary preview controls must not wrap into multiple toolbar rows');
            assert.ok(await p.$eval('.cs-presentation-timeline', node => node.getBoundingClientRect().bottom <= window.innerHeight + 1));
            assert.ok(await p.$eval('.cs-cue-timeline-scroll', node => node.clientHeight >= 70), 'timeline tracks must remain independently scrollable');
        }
        await p.focus('.cs-preview-options summary'); await p.keyboard.press('Space');
        assert.equal(await p.$eval('.cs-preview-options', node => node.open), true, 'Space must open the focused preview menu rather than play the slide');
        assert.equal(await p.$eval('#cs-timecode', node => node.textContent), 'Layout');
        await p.select('#cs-playback-speed', '1.5');
        await p.click('[data-cs-backdrop="dark"]');
        assert.equal(await p.$eval('#cs-stage-frame', node => node.classList.contains('backdrop-dark')), true);
        assert.ok(await p.$eval('.cs-preview-options > div', node => {
            const r = node.getBoundingClientRect();
            return r.x >= 0 && r.y >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight;
        }), 'secondary controls must not be clipped by the workspace');
        await p.click('#cs-preview-label');
        assert.equal(await p.$eval('.cs-preview-options', node => node.open), false);
        const before = await p.$eval('.cs-stage-col', node => {
            window.__compactSceneNode = document.querySelector('[data-composite-id="title"]'); return node.clientWidth;
        });
        await p.click('[data-cs-panel="deck"]'); await p.click('[data-cs-panel="inspector"]');
        assert.ok(await p.$eval('.cs-stage-col', (node, width) => node.clientWidth >= width + 515, before));
        assert.equal(await p.evaluate(() => window.__compactSceneNode === document.querySelector('[data-composite-id="title"]')), true);
        assert.equal(await p.$eval('#cs-dirty-pill', node => node.textContent), 'Saved');
        await p.reload({ waitUntil: 'networkidle0' });
        assert.deepEqual(await p.$$eval('[data-cs-panel]', nodes => nodes.map(node => node.getAttribute('aria-expanded'))), ['false', 'false']);
        assert.ok(await p.$eval('.cs-stage-col', node => node.clientWidth >= window.innerWidth - 2));
        await p.click('[data-cs-project-mode="credits"]');
        await p.waitForFunction(() => document.querySelector('[data-cs-project-mode="credits"]').getAttribute('aria-selected') === 'true');
        assert.equal(await p.$eval('.cs-workspace-panels', node => node.hidden), true);
        assert.equal(await p.$eval('#cs-btn-guides', node => node.closest('.cs-preview-options')), null);
        assert.equal(await p.$eval('#cs-btn-step-back', node => node.getBoundingClientRect().width > 0), true);
        await p.click('[data-cs-project-mode="presentation"]');
        await p.waitForSelector('.cs-preview-options');
        assert.deepEqual(await p.$$eval('[data-cs-panel]', nodes => nodes.map(node => node.getAttribute('aria-expanded'))), ['false', 'false']);
        await p.click('[data-cs-panel="deck"]'); await p.click('[data-cs-panel="inspector"]');
        await p.setViewport({ width: 390, height: 844 });
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
        assert.equal(await p.evaluate(() => document.querySelector('.cs-presentation-timeline').getBoundingClientRect().bottom <= document.querySelector('.cs-inspector').getBoundingClientRect().top), true);
        assert.ok(!service.getTransportSnapshot().cueId, 'workspace preferences and library changes must not take a slide live');
        await p.close(); assert.deepEqual(errors, []);
    });
    it('separates project libraries, creates in the chosen mode and preserves captured output while switching modes', { timeout: 30000 }, async () => {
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
        await p.click('[data-composite-tab="motion"]');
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
        await p.evaluate(() => window.__creditSuiteSeek(2.5));
        assert.equal(await p.$eval('.cs-card-layer.active', node => node.dataset.blockId), 'closing');
        assert.ok((await request(`projects/${project.id}`)).project);
        await p.close();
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
