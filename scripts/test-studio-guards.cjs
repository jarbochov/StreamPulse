const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const puppeteer = require('puppeteer');
const { createStaticRouter } = require('../server/static-router');
const { createObsBordersService } = require('../server/services/obs-borders');
const { createObsBordersRoutes } = require('../server/routes/obs-borders');
const { createObsPatternsService } = require('../server/services/obs-patterns');
const { createObsPatternsRoutes } = require('../server/routes/obs-patterns');
const { createTierListService } = require('../server/services/tier-list');
const { createTierListRoutes } = require('../server/routes/tier-list');

async function launch(t, createRoute) {
    const dataDir = fs.mkdtempSync(path.join(__dirname, 'tmp-studio-guards-'));
    const route = createRoute(dataDir);
    const router = createStaticRouter({ rootDir: path.join(__dirname, '..') });
    const failures = new Set();
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (failures.has(url.pathname)) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            return res.end('{"error":"Fictional outage"}');
        }
        if (await route(req, res, url)) return;
        if (url.pathname.startsWith('/api/')) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            return res.end('{}');
        }
        router.handleRequest(req, res);
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
    t.after(async () => {
        await browser.close();
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
        fs.rmSync(dataDir, { recursive: true, force: true });
    });
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 1000 });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    return { page, errors, failures, origin: `http://127.0.0.1:${server.address().port}` };
}

const studios = [
    { name: 'OBS Borders', url: '/tools/obs-borders.html#designer', prefix: 'ob', edit: 'ob-inner-spread-num', route: dataDir => {
        const handle = createObsBordersRoutes({ obsBordersService: createObsBordersService({ dataDir }), isLoopbackRequest: () => true });
        return (req, res, url) => handle(req, res, url, url.pathname);
    } },
    { name: 'OBS Patterns', url: '/tools/obs-patterns.html#designer', prefix: 'op', edit: 'op-flt-blur', route: dataDir => {
        const handle = createObsPatternsRoutes({ obsPatternsService: createObsPatternsService({ dataDir }), isLoopbackRequest: () => true });
        return (req, res, url) => handle(req, res, url, url.pathname);
    } }
];

for (const studio of studios) {
    test(`${studio.name}: switching profiles or leaving confirms only when there are unsaved changes`, async t => {
        const { page, errors, origin } = await launch(t, studio.route);
        const select = `#${studio.prefix}-profile-select`;
        const current = () => page.$eval(select, el => el.value);
        const leavingIsBlocked = () => page.evaluate(() => {
            const event = new window.Event('beforeunload', { cancelable: true });
            window.dispatchEvent(event);
            return event.defaultPrevented;
        });
        await page.goto(origin + studio.url);
        await page.waitForFunction(sel => document.querySelector(sel)?.options.length > 1, {}, select);
        const ids = await page.$$eval(`${select} option`, options => options.map(option => option.value));
        for (const id of [...ids.slice(1), ids[0]]) {
            await page.select(select, id);
            await new Promise(resolve => setTimeout(resolve, 60));
            assert.equal(await page.$('dialog.sp-dialog'), null, `untouched profile prompted before switching to ${id}`);
        }
        assert.equal(await leavingIsBlocked(), false);

        await page.$eval(`#${studio.edit}`, el => {
            el.value = String(Number(el.value) + 3);
            el.dispatchEvent(new window.Event('input', { bubbles: true }));
            el.dispatchEvent(new window.Event('change', { bubbles: true }));
        });
        assert.equal(await leavingIsBlocked(), true);
        const edited = await page.$eval(`#${studio.edit}`, el => el.value);
        await page.select(select, ids[1]);
        await (await page.waitForSelector('dialog.sp-dialog .btn:first-child')).click();
        await page.waitForFunction(() => !document.querySelector('dialog.sp-dialog'));
        assert.equal(await current(), ids[0], 'cancel restores the selected profile');
        assert.equal(await page.$eval(`#${studio.edit}`, el => el.value), edited, 'cancel keeps the edits');

        await page.select(select, ids[1]);
        await (await page.waitForSelector('dialog.sp-dialog .btn-danger')).click();
        await page.waitForFunction(() => !document.querySelector('dialog.sp-dialog'));
        assert.equal(await current(), ids[1]);
        assert.equal(await leavingIsBlocked(), false, 'discarding clears the unsaved state');
        assert.deepEqual(errors, []);
    });
}

test('Tier List: a failed move shows the error and puts the card back', async t => {
    let service, item;
    const { page, errors, failures, origin } = await launch(t, dataDir => {
        service = createTierListService({ dataDir, log: () => {} });
        item = service.addItem({ name: 'Fictional Quest' });
        service.moveItem({ itemId: item.id, toTier: 'tier-s', toIndex: 0 });
        const handle = createTierListRoutes({ tierListService: service });
        return (req, res, url) => handle(req, res, url.pathname);
    });
    await page.goto(`${origin}/tools/tier-list.html`);
    const inTier = `.tier-content[data-tier-id="tier-s"] .item-card[data-item-id="${item.id}"]`;
    await page.waitForSelector(inTier);
    failures.add('/api/tier-list/move');
    await page.evaluate(selector => {
        const pool = document.getElementById('unranked-pool'), card = document.querySelector(selector), from = card.parentElement;
        pool.append(card);
        window.Sortable.get(pool).options.onEnd({ item: card, from, to: pool, newIndex: 0, newDraggableIndex: 0 });
    }, inTier);
    await page.waitForFunction(() => document.body.innerText.includes('Fictional outage'));
    await page.waitForSelector(inTier);
    assert.equal(service.getState().items[0].tierId, 'tier-s');
    assert.deepEqual(errors, []);
});

test('Tier List: tier grips reorder from the keyboard', async t => {
    let service;
    const { page, errors, origin } = await launch(t, dataDir => {
        service = createTierListService({ dataDir, log: () => {} });
        const handle = createTierListRoutes({ tierListService: service });
        return (req, res, url) => handle(req, res, url.pathname);
    });
    await page.goto(`${origin}/tools/tier-list.html`);
    await page.waitForSelector('.tier-grip');
    const before = service.getState().tiers.map(tier => tier.id);
    await page.focus('.tier-grip');
    await page.keyboard.press('ArrowDown');
    await page.waitForFunction(first => document.querySelector('.tier-content')?.dataset.tierId !== first, {}, before[0]);
    assert.deepEqual(service.getState().tiers.slice(0, 2).map(tier => tier.id), [before[1], before[0]]);
    assert.deepEqual(errors, []);
});
