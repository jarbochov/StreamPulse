/* global StreamPulseFit, requestAnimationFrame, dispatchEvent */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

test('overlay text fitting shrinks only wrapped text that overflows, and stops watching on cleanup', async t => {
    let puppeteer;
    try { puppeteer = require('puppeteer'); } catch { return t.skip('puppeteer is not installed'); }
    const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
    t.after(() => browser.close());
    const page = await browser.newPage();
    await page.setContent(`<style>
        .box { width: 200px; height: 50px; overflow: hidden; display: flex; flex-direction: column; justify-content: center; }
        .box span { font: calc(20px * var(--fit, 1))/1.2 sans-serif; overflow-wrap: anywhere; }
    </style>
    <div class="box" id="short"><span>Juno</span></div>
    <div class="box" id="long"><span>Bartholomew Featherstonehaugh of the Wintermarsh Lighthouse</span></div>`);
    await page.addScriptTag({ path: path.join(__dirname, '..', 'public', 'js', 'overlay-fit.js') });
    const result = await page.evaluate(async () => {
        const boxes = ['short', 'long'].map(id => document.getElementById(id));
        const run = () => StreamPulseFit.fit(boxes.map(box => ({ box, text: box.children })));
        const scale = box => box.firstElementChild.style.getPropertyValue('--fit');
        run();
        const [short, long] = boxes.map(scale);
        const box = boxes[1].getBoundingClientRect();
        const text = boxes[1].firstElementChild.getBoundingClientRect();
        const inside = text.top >= box.top - 1.5 && text.bottom <= box.bottom + 1.5;

        boxes[1].firstElementChild.textContent = 'Ash';
        run();
        const restored = scale(boxes[1]);

        const frames = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
        let runs = 0;
        const stop = StreamPulseFit.watch(() => { runs++; });
        dispatchEvent(new Event('resize'));
        dispatchEvent(new Event('resize'));
        await frames();
        const coalesced = runs;
        stop();
        dispatchEvent(new Event('resize'));
        await frames();
        return { short, long: Number(long), inside, restored, coalesced, afterStop: runs };
    });
    assert.equal(result.short, '');
    assert.ok(result.long >= 0.4 && result.long < 1, `long text scale ${result.long}`);
    assert.equal(result.inside, true);
    assert.equal(result.restored, '');
    assert.equal(result.coalesced, 1);
    assert.equal(result.afterStop, 1);
});
