'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const {
    NUMBER_ANIM_MODES,
    defaultNumberAnim,
    normalizeNumberAnim,
    parseFormattedNumber,
    formatAnimatedNumber,
    evaluateNumberEasing,
    resolveNumberDurationMs
} = require('../shared/number-anim.cjs');
const { normalizeKpiStrip } = require('../shared/display-competition.cjs');
const { normalizeDisplayCounter } = require('../shared/display-counter.cjs');
const { normalizeDisplayMeter } = require('../shared/display-meter.cjs');
const { createOverlayService } = require('../server/services/overlays');

test('parseFormattedNumber parses currency, commas, decimals, signs, and labels while ignoring times', () => {
    const usd = parseFormattedNumber('$12,450.00');
    assert.equal(usd.hasNumber, true);
    assert.equal(usd.value, 12450);
    assert.equal(usd.decimals, 2);
    assert.equal(usd.currency, '$');
    assert.equal(usd.sepStyle, 'comma');

    const labeled = parseFormattedNumber('Raised: -$1,250.50 USD');
    assert.equal(labeled.hasNumber, true);
    assert.equal(labeled.value, -1250.5);
    assert.equal(labeled.prefix, 'Raised: ');
    assert.equal(labeled.currency, '$');
    assert.equal(labeled.suffix, ' USD');
    assert.equal(labeled.signBeforeCurrency, true);

    const negAfter = parseFormattedNumber('$-45.20');
    assert.equal(negAfter.hasNumber, true);
    assert.equal(negAfter.value, -45.2);
    assert.equal(negAfter.signBeforeCurrency, false);

    const clock = parseFormattedNumber('12:34');
    assert.equal(clock.hasNumber, false);

    const plain = parseFormattedNumber('No donations yet');
    assert.equal(plain.hasNumber, false);

    const placeholderWithDigits = parseFormattedNumber('{{var.goal_1}}');
    assert.equal(placeholderWithDigits.hasNumber, false);

    const labeledPlaceholder = parseFormattedNumber('Total: ${{var.raised_2026}}');
    assert.equal(labeledPlaceholder.hasNumber, false);
});

test('formatAnimatedNumber preserves prefix/suffix/commas/decimals and honors explicit overrides', () => {
    const parsed = parseFormattedNumber('Total: $1,250.00 raised');
    const auto = formatAnimatedNumber(1500.5, parsed, normalizeNumberAnim());
    assert.equal(auto.prefix, 'Total: $');
    assert.equal(auto.numberText, '1,500.50');
    assert.equal(auto.suffix, ' raised');
    assert.equal(auto.full, 'Total: $1,500.50 raised');

    const forced = formatAnimatedNumber(1500.5, parsed, normalizeNumberAnim({ decimals: '0', thousandsSep: 'space' }));
    assert.equal(forced.full, 'Total: $1 501 raised');

    const negZero = formatAnimatedNumber(-0.001, parsed, normalizeNumberAnim({ decimals: '2' }));
    assert.equal(negZero.full, 'Total: $0.00 raised');
});

test('normalizeNumberAnim clamps bounds and validates enums', () => {
    const def = defaultNumberAnim();
    assert.equal(def.enabled, false);
    assert.equal(def.animateOnLoad, false);

    const norm = normalizeNumberAnim({
        enabled: true,
        mode: 'invalid-mode',
        durationMs: 999999,
        easing: 'expo',
        direction: 'down',
        decimals: '2',
        thousandsSep: 'comma',
        flashColor: '#00ffaa',
        flashDownColor: 'not-a-color'
    });
    assert.equal(norm.enabled, true);
    assert.equal(norm.mode, 'odometer');
    assert.equal(norm.durationMs, 15000);
    assert.equal(norm.autoScaleDuration, false);
    assert.equal(norm.easing, 'expo');
    assert.equal(norm.direction, 'down');
    assert.equal(norm.decimals, '2');
    assert.equal(norm.thousandsSep, 'comma');
    assert.equal(norm.flashColor, '#00ffaa');
    assert.equal(norm.flashDownColor, '#f43f5e');

    assert.equal(evaluateNumberEasing('ease-out', 0), 0);
    assert.equal(evaluateNumberEasing('ease-out', 1), 1);
    assert.ok(resolveNumberDurationMs({ durationMs: 1000, autoScaleDuration: true }, 10, 11) < 1000);
    assert.equal(resolveNumberDurationMs({ durationMs: 1000, autoScaleDuration: false }, 10, 11), 1000);
});

test('KPI Strip, Counter, Meter, and Custom Overlay text schemas persist numberAnim cleanly', () => {
    const kpi = normalizeKpiStrip({
        numberAnim: { enabled: true, mode: 'scramble', durationMs: 1200, flashColor: '#38bdf8' }
    });
    assert.equal(kpi.numberAnim.enabled, true);
    assert.equal(kpi.numberAnim.mode, 'scramble');
    assert.equal(kpi.numberAnim.durationMs, 1200);

    const ctr = normalizeDisplayCounter({
        style: 'number',
        numberAnim: { enabled: true, mode: 'flip', durationMs: 650 }
    });
    assert.equal(ctr.numberAnim.enabled, true);
    assert.equal(ctr.numberAnim.mode, 'flip');

    const mtr = normalizeDisplayMeter({
        numberAnim: { enabled: true, mode: 'count', durationMs: 800 }
    });
    assert.equal(mtr.numberAnim.enabled, true);
    assert.equal(mtr.numberAnim.mode, 'count');

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-numanim-'));
    try {
        const svc = createOverlayService({ dataDir: tmpDir });
        const saved = svc.normalizeCustomOverlay({
            id: 'charity-total',
            name: 'Charity Total',
            elements: [
                {
                    id: 'total-text',
                    type: 'text',
                    content: '{{donations.total}}',
                    numberAnim: { enabled: true, mode: 'odometer', durationMs: 1100, flashColor: '#22c55e' }
                },
                {
                    id: 'plain-text',
                    type: 'text',
                    content: 'Static label',
                    numberAnim: { enabled: false, mode: 'odometer' }
                }
            ]
        });
        assert.equal(saved.elements[0].numberAnim.enabled, true);
        assert.equal(saved.elements[0].numberAnim.mode, 'odometer');
        assert.equal(saved.elements[0].numberAnim.durationMs, 1100);
        assert.equal(saved.elements[1].numberAnim, undefined);
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});

test('Browser runtime animates all 5 modes plus KPI Strip, Counter, and Meter with 0 pageerrors and clean teardown', async () => {
    let puppeteer;
    try {
        puppeteer = require('puppeteer');
    } catch {
        return; // skip browser test if puppeteer is unavailable
    }

    const bundlePath = path.join(__dirname, '..', 'public', 'js', 'overlay-shared.js');
    const bundleCode = fs.readFileSync(bundlePath, 'utf8');

    const browser = await puppeteer.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox']
    });
    try {
        const page = await browser.newPage();
        await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
        const errors = [];
        page.on('pageerror', err => errors.push(err.message));

        await page.setContent('<!doctype html><html><body><div id="stage"></div></body></html>');
        await page.addScriptTag({ content: bundleCode });

        const result = await page.evaluate(async (modes) => {
            const shared = window.OverlayShared;
            const stage = document.getElementById('stage');
            const modeResults = {};

            for (const mode of modes) {
                const host = document.createElement('div');
                stage.appendChild(host);
                const cfg = { enabled: true, mode, durationMs: 220, flashOnChange: true, scalePulse: true, animateOnLoad: false };
                shared.applyNumberAnimation(host, '$1,250.00', cfg);
                const initialText = host.textContent;
                shared.applyNumberAnimation(host, '$1,500.00', cfg);
                const hadFlash = Boolean(host.querySelector('.sp-num-anim.is-flash'));
                await new Promise(r => setTimeout(r, 380));
                const finalText = host.textContent;
                shared.cleanupNode(host);
                modeResults[mode] = { initialText, finalText, hadFlash, cleaned: host._numAnimState === null };
                host.remove();
            }

            // Verify animateOnLoad: true settles cleanly
            const loadHost = document.createElement('div');
            stage.appendChild(loadHost);
            shared.applyNumberAnimation(loadHost, '$500.00', { enabled: true, mode: 'count', durationMs: 200, animateOnLoad: true });
            await new Promise(r => setTimeout(r, 320));
            const loadFinal = loadHost.textContent;
            shared.cleanupNode(loadHost);
            loadHost.remove();

            // Verify Display Library: KPI Strip, Counter (number), and Meter (both)
            const kpiHost = document.createElement('div');
            stage.appendChild(kpiHost);
            const kpiDef = {
                id: 'kpi-charity',
                kind: 'kpi-strip',
                name: 'Donation Strip',
                kpiStrip: {
                    items: [{ id: 'don', label: 'TOTAL', sourceType: 'template', valueTemplate: '{{var.total}}', prefix: '$', suffix: '' }],
                    numberAnim: { enabled: true, mode: 'odometer', durationMs: 200 }
                }
            };
            shared.renderVariableDisplay(kpiHost, { type: 'data-display', display: { displayId: 'kpi-charity' } }, {
                variableDisplays: [kpiDef],
                customVars: [{ name: 'total', value: '1,250.00' }]
            });
            const kpiInit = kpiHost.textContent;
            shared.renderVariableDisplay(kpiHost, { type: 'data-display', display: { displayId: 'kpi-charity' } }, {
                variableDisplays: [kpiDef],
                customVars: [{ name: 'total', value: '1,300.00' }]
            });
            await new Promise(r => setTimeout(r, 480));
            const kpiFinal = kpiHost.textContent;

            const ctrHost = document.createElement('div');
            stage.appendChild(ctrHost);
            const ctrDef = {
                id: 'ctr-num',
                kind: 'counter',
                name: 'Big Counter',
                counter: {
                    sourceMode: 'variables',
                    variables: [{ name: 'donors', label: 'Donors' }],
                    style: 'number',
                    readout: 'value',
                    numberAnim: { enabled: true, mode: 'flip', durationMs: 200 }
                }
            };
            shared.renderVariableDisplay(ctrHost, { type: 'data-display', display: { displayId: 'ctr-num' } }, {
                variableDisplays: [ctrDef],
                customVars: [{ name: 'donors', value: 10 }]
            });
            shared.renderVariableDisplay(ctrHost, { type: 'data-display', display: { displayId: 'ctr-num' } }, {
                variableDisplays: [ctrDef],
                customVars: [{ name: 'donors', value: 42 }]
            });
            await new Promise(r => setTimeout(r, 480));
            const ctrFinal = ctrHost.textContent;

            const mtrHost = document.createElement('div');
            stage.appendChild(mtrHost);
            const mtrDef = {
                id: 'mtr-goal',
                kind: 'meter',
                name: 'Charity Goal',
                meter: {
                    sourceMode: 'variables',
                    variables: [{ name: 'raised', label: 'Goal', cap: 100 }],
                    style: 'bar',
                    readout: 'both',
                    numberAnim: { enabled: true, mode: 'count', durationMs: 200 }
                }
            };
            shared.renderVariableDisplay(mtrHost, { type: 'data-display', display: { displayId: 'mtr-goal' } }, {
                variableDisplays: [mtrDef],
                customVars: [{ name: 'raised', value: 25, max: 100 }]
            });
            shared.renderVariableDisplay(mtrHost, { type: 'data-display', display: { displayId: 'mtr-goal' } }, {
                variableDisplays: [mtrDef],
                customVars: [{ name: 'raised', value: 75, max: 100 }]
            });
            await new Promise(r => setTimeout(r, 480));
            const mtrFinal = mtrHost.textContent;

            // Verify applyTextAnimation(..., type:'none') never injects a duplicate raw text node in front of .sp-num-anim
            const dupHost = document.createElement('div');
            stage.appendChild(dupHost);
            shared.applyNumberAnimation(dupHost, '90', { enabled: true, mode: 'odometer', durationMs: 200, animateOnLoad: false });
            shared.applyTextAnimation(dupHost, { textAnimation: { type: 'none' } }, 'text');
            const dupAfterNone = dupHost.textContent;
            const dupRawPreserved = dupHost._rawText;
            shared.applyTextAnimation(dupHost, { textAnimation: { type: 'pulse' } }, 'text');
            const dupAfterPulse = dupHost.textContent;
            shared.cleanupNode(dupHost);
            dupHost.remove();

            // Verify longer durationMs (700ms) is genuinely honored and does not finish prematurely
            const slowHost = document.createElement('div');
            stage.appendChild(slowHost);
            shared.applyNumberAnimation(slowHost, '0', { enabled: true, mode: 'odometer', durationMs: 700, animateOnLoad: false });
            shared.applyNumberAnimation(slowHost, '90', { enabled: true, mode: 'odometer', durationMs: 700, animateOnLoad: false });
            await new Promise(r => setTimeout(r, 220));
            const slowMid = slowHost._numAnimState?.currentValue ?? 90;
            await new Promise(r => setTimeout(r, 680));
            const slowEnd = slowHost.textContent;
            shared.cleanupNode(slowHost);
            slowHost.remove();

            return { modeResults, loadFinal, kpiInit, kpiFinal, ctrFinal, mtrFinal, dupAfterNone, dupRawPreserved, dupAfterPulse, slowMid, slowEnd };
        }, NUMBER_ANIM_MODES);

        assert.deepEqual(errors, []);
        assert.ok(result.slowMid < 90, `expected odometer 700ms animation to still be mid-flight at 220ms, got ${result.slowMid}`);
        assert.equal(result.slowEnd, '90');
        assert.equal(result.dupAfterNone, '90');
        assert.equal(result.dupRawPreserved, '90');
        assert.equal(result.dupAfterPulse, '90');
        for (const mode of NUMBER_ANIM_MODES) {
            assert.equal(result.modeResults[mode].initialText, '$1,250.00', `${mode} initial`);
            assert.equal(result.modeResults[mode].finalText, '$1,500.00', `${mode} final`);
            assert.equal(result.modeResults[mode].hadFlash, true, `${mode} flash`);
            assert.equal(result.modeResults[mode].cleaned, true, `${mode} cleanup`);
        }
        assert.equal(result.loadFinal, '$500.00');
        assert.match(result.kpiInit, /\$1,250\.00/);
        assert.match(result.kpiFinal, /\$1,300\.00/);
        assert.match(result.ctrFinal, /42/);
        assert.match(result.mtrFinal, /75 \/ 100/);
        assert.match(result.mtrFinal, /75%/);
    } finally {
        await browser.close();
    }
});
