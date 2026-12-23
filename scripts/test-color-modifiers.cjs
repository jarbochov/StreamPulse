'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
    COLOR_MODIFIER_PRESETS,
    parseCssColorRgba,
    rgbaToHex,
    splitColorModifierChain,
    applyColorModifiers,
    isColorVarExpression
} = require('../shared/color-contrast.cjs');
const { normalizeDisplay } = require('../shared/variable-displays.cjs');
const { normalizeDisplayTheme } = require('../shared/display-themes.cjs');

test('splitColorModifierChain separates color modifiers while preserving variable fallbacks', () => {
    assert.deepEqual(splitColorModifierChain('@color|darken:35'), {
        base: '@color',
        modifiers: ['darken:35']
    });
    assert.deepEqual(splitColorModifierChain('@color|lighten:20|alpha:60'), {
        base: '@color',
        modifiers: ['lighten:20', 'alpha:60']
    });
    assert.deepEqual(splitColorModifierChain('{{var.accent|#3b82f6|darken:30|alpha:80}}'), {
        base: '{{var.accent|#3b82f6}}',
        modifiers: ['darken:30', 'alpha:80']
    });
    assert.deepEqual(splitColorModifierChain('{{var.accent|#3b82f6}}'), {
        base: '{{var.accent|#3b82f6}}',
        modifiers: []
    });
    assert.deepEqual(splitColorModifierChain('var:brand|mix:#ffffff:30'), {
        base: 'var:brand',
        modifiers: ['mix:#ffffff:30']
    });
    assert.deepEqual(splitColorModifierChain('#3b82f6|lighten:25'), {
        base: '#3b82f6',
        modifiers: ['lighten:25']
    });
});

test('applyColorModifiers computes lighten, darken, alpha, mix (including #rrggbbaa), hue, saturate, invert, contrast, and chains', () => {
    assert.equal(applyColorModifiers('#000000', 'lighten:50'), '#808080');
    assert.equal(applyColorModifiers('#ffffff', 'darken:50'), '#808080');
    assert.equal(applyColorModifiers('#3b82f6', 'alpha:50'), '#3b82f680');
    assert.equal(applyColorModifiers('#3b82f6', 'alpha:0.25'), '#3b82f640');
    assert.equal(applyColorModifiers('#000000', 'mix:#ffffff:25'), '#404040');
    // #rrggbbaa alpha-as-weight shorthand (e.g. #ffffffdd -> ~86.7% blend toward white)
    const mixAlpha = parseCssColorRgba(applyColorModifiers('#000000', 'mix:#ffffffdd'));
    assert.ok(mixAlpha.r >= 218 && mixAlpha.r <= 224, `Expected #ffffffdd mix to blend ~86.7% toward white, got r=${mixAlpha.r}`);
    // Hue rotation 180deg: red -> cyan
    assert.equal(applyColorModifiers('#ff0000', 'hue:180'), '#00ffff');
    // Desaturate 100%: red -> neutral gray
    assert.equal(applyColorModifiers('#ff0000', 'desaturate:100'), '#808080');
    // Invert
    assert.equal(applyColorModifiers('#000000', 'invert'), '#ffffff');
    // Contrast
    assert.equal(applyColorModifiers('#b0d388', 'contrast'), '#0f172a');
    assert.equal(applyColorModifiers('#151b54', 'contrast'), '#f8fafc');
    // Chain: lighten + alpha
    const chained = applyColorModifiers('#005e36', 'lighten:25|alpha:60');
    assert.match(chained, /^#[0-9a-f]{8}$/i);
    const parsedChain = parseCssColorRgba(chained);
    assert.ok(parsedChain.g > 94, 'Expected green channel to lighten');
    assert.ok(Math.abs(parsedChain.a - 0.6) < 0.02, 'Expected alpha ~0.6');
    assert.equal(rgbaToHex({ r: 15, g: 23, b: 42, a: 1 }), '#0f172a');
    assert.ok(COLOR_MODIFIER_PRESETS.length >= 8);
});

test('isColorVarExpression validates safe modifier expressions and blocks injection', () => {
    assert.equal(isColorVarExpression('@color|darken:35'), true);
    assert.equal(isColorVarExpression('@status.color|lighten:20|alpha:60'), true);
    assert.equal(isColorVarExpression('{{var.accent|lighten:25|alpha:60}}'), true);
    assert.equal(isColorVarExpression('{{var.accent|#3b82f6|darken:30}}'), true);
    assert.equal(isColorVarExpression('var:brand|mix:#ffffff:30'), true);
    assert.equal(isColorVarExpression('#3b82f6|darken:20'), true);
    assert.equal(isColorVarExpression('#3b82f6'), false);
    assert.equal(isColorVarExpression('{{var.a}}; background:url(javascript:alert(1))'), false);
    assert.equal(isColorVarExpression('@color|mix:url(evil)'), false);
});

test('Display Library schemas and Shared Themes preserve color modifier expressions cleanly', () => {
    const theme = normalizeDisplayTheme({
        name: 'Derived Brand',
        background: '{{var.brand|darken:45|alpha:90}}',
        bgGradientTo: '{{var.brand|darken:65}}',
        surface: '{{var.brand|alpha:18}}',
        borderColor: '{{var.brand|lighten:25|alpha:60}}',
        accent: '{{var.brand}}',
        color: '{{var.brand|darken:45|contrast}}'
    });
    assert.equal(theme.background, '{{var.brand|darken:45|alpha:90}}');
    assert.equal(theme.borderColor, '{{var.brand|lighten:25|alpha:60}}');
    assert.equal(theme.color, '{{var.brand|darken:45|contrast}}');

    const tbl = normalizeDisplay({
        name: 'Team Table',
        kind: 'table',
        catalogId: 'people',
        style: { background: '{{var.brand|darken:40}}', borderColor: '{{var.brand|lighten:20|alpha:50}}' },
        table: { columns: [{ key: '$label', label: 'Name' }], alternateColor: '{{var.brand|alpha:15}}' }
    });
    assert.equal(tbl.style.background, '{{var.brand|darken:40}}');
    assert.equal(tbl.table.alternateColor, '{{var.brand|alpha:15}}');

    const kpi = normalizeDisplay({
        name: 'Brand KPI',
        kind: 'kpi-strip',
        kpiStrip: {
            style: { background: '{{var.brand|darken:50}}', accent: '{{var.brand|hue:30}}' },
            items: [{ label: 'Donations', sourceType: 'variable', variable: 'donations', accent: '{{var.brand|lighten:20}}' }]
        }
    });
    assert.equal(kpi.kpiStrip.style.background, '{{var.brand|darken:50}}');
    assert.equal(kpi.kpiStrip.items[0].accent, '{{var.brand|lighten:20}}');

    const counter = normalizeDisplay({
        name: 'Brand Counter',
        kind: 'counter',
        counter: { filledColor: '{{var.brand|lighten:15}}', rowBackground: '{{var.brand|darken:50|alpha:80}}' }
    });
    assert.equal(counter.counter.filledColor, '{{var.brand|lighten:15}}');
    assert.equal(counter.counter.rowBackground, '{{var.brand|darken:50|alpha:80}}');
});

test('Browser runtime resolves color modifiers across badges, tables, and Color Placeholder Picker UI with 0 pageerrors', async () => {
    let puppeteer;
    try {
        puppeteer = require('puppeteer');
    } catch {
        return;
    }
    const overlaySharedSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'overlay-shared.js'), 'utf8');
    const pickerSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'placeholder-picker.js'), 'utf8');
    const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
    try {
        const page = await browser.newPage();
        const errors = [];
        page.on('pageerror', err => errors.push(err.message));
        await page.setContent('<!doctype html><html><head></head><body></body></html>');
        await page.addScriptTag({ content: overlaySharedSrc });
        await page.addScriptTag({ content: pickerSrc });

        const result = await page.evaluate(async () => {
            const shared = window.OverlayShared;
            const status = {
                customVars: [{ key: 'brand', name: 'brand', type: 'color', value: '#3b82f6' }],
                variableSets: [{
                    id: 'people',
                    name: 'People',
                    fields: [{ key: 'name', type: 'text' }, { key: 'color', type: 'color' }],
                    roster: [
                        { id: 'p1', label: 'Alex', enabled: true, inGroup: true, values: { name: 'Alex', color: '#005e36' } }
                    ]
                }],
                variableDisplays: [
                    {
                        id: 'badge-mod',
                        kind: 'badge',
                        name: 'Modified Badge',
                        catalogId: 'people',
                        badge: {
                            imageGroup: {
                                enabled: true,
                                layout: 'cards',
                                showAvatar: false,
                                showLabels: true,
                                cardFrame: true,
                                cardBg: '@color',
                                cardGradient: { enabled: true, from: '@color', to: '@color|darken:35', angle: 135, type: 'linear' },
                                cardBorderWidth: 2,
                                cardBorderColor: '@color|lighten:25|alpha:60',
                                fields: [{ key: 'name', role: 'title', color: '@color|contrast' }]
                            },
                            style: { fontSize: 20, color: '#ffffff' }
                        }
                    },
                    {
                        id: 'table-mod',
                        kind: 'table',
                        name: 'Modified Table',
                        catalogId: 'people',
                        style: { background: '{{var.brand|darken:40}}', color: '#ffffff', borderColor: '{{var.brand|lighten:20|alpha:50}}', borderWidth: 1, padding: 8, radius: 8, fontSize: 16, fontFamily: 'sans-serif', cellBackground: '#182338cc' },
                        table: { columns: [{ key: 'name', label: 'Name', width: 1, type: 'text', align: 'left' }], showHeader: true, rowHeight: 40, headerHeight: 36, alternateColor: '{{var.brand|alpha:20}}', rowScope: 'all' }
                    }
                ]
            };

            const member = status.variableSets[0].roster[0];
            const setObj = status.variableSets[0];
            const tokDark = shared.resolveColorToken('@color|darken:35', status, {}, member, setObj);
            const tokBorder = shared.resolveColorToken('@color|lighten:25|alpha:60', status, {}, member, setObj);
            const tokVarFallback = shared.resolveColorToken('{{var.missing|#3b82f6|darken:30}}', status, {});
            const tokHue = shared.resolveColorToken('{{var.brand|hue:180}}', status, {});
            const tokColon = shared.resolveColorToken('var:brand|alpha:40', status, {});

            // Render Badge with modified gradient + border
            const badgeHost = document.createElement('div');
            badgeHost.style.cssText = 'position:relative;width:320px;height:140px;';
            document.body.appendChild(badgeHost);
            shared.renderVariableDisplay(badgeHost, { type: 'data-display', display: { displayId: 'badge-mod' }, width: 320, height: 140 }, status);
            const card = badgeHost.querySelector('.sp-image-group-item');
            const badgeGrad = card?.style.backgroundImage || card?.style.background || '';
            const badgeBorder = card?.style.borderColor || '';

            // Render Table with modified variable colors
            const tblHost = document.createElement('div');
            tblHost.style.cssText = 'position:relative;width:320px;height:140px;';
            document.body.appendChild(tblHost);
            shared.renderVariableDisplay(tblHost, { type: 'data-display', display: { displayId: 'table-mod' }, width: 320, height: 140 }, status);
            const tblBg = tblHost.querySelector('.sp-table-frame')?.style.background || '';

            // Test Color Placeholder Picker Modifier Bar UI
            let pickedToken = '';
            let pickedRaw = null;
            window.PlaceholderPicker.open({
                filter: 'color',
                memberColorFields: [{ key: 'color', label: 'Member Color', sample: '#005e36' }],
                getStatus: () => status,
                onPick: (token, meta) => {
                    pickedToken = token;
                    pickedRaw = meta?.raw;
                }
            });
            const darkenChip = document.querySelector('#sp-color-mod [data-sp-cmod-preset="darken:30"]');
            darkenChip.click();
            const hasBeforeAfter = Boolean(document.querySelector('#sp-list .sp-color-dot.is-after'));
            const memberBtn = document.querySelector('#sp-list [data-raw-token="1"]');
            const memberBtnToken = memberBtn?.dataset.token || '';
            memberBtn.click();

            shared.cleanupNode(badgeHost);
            shared.cleanupNode(tblHost);
            badgeHost.remove();
            tblHost.remove();
            return {
                tokDark,
                tokBorder,
                tokVarFallback,
                tokHue,
                tokColon,
                badgeGrad,
                badgeBorder,
                tblBg,
                hasBeforeAfter,
                memberBtnToken,
                pickedToken,
                pickedRaw
            };
        });

        assert.deepEqual(errors, [], `Unexpected pageerrors: ${errors.join('; ')}`);
        assert.equal(result.tokDark, '#003d23');
        assert.match(result.tokBorder, /^#[0-9a-f]{8}$/i);
        assert.equal(result.tokVarFallback, '#295bac');
        assert.match(result.tokHue, /^#[0-9a-f]{6}$/i);
        assert.equal(result.tokColon, '#3b82f666');
        assert.match(result.badgeGrad, /rgb\(0, 61, 35\)/, `Expected darkened gradient stop in badge, got ${result.badgeGrad}`);
        assert.match(result.badgeBorder, /rgba\(/, `Expected translucent lightened border in badge, got ${result.badgeBorder}`);
        assert.match(result.tblBg, /rgb\(35, 78, 148\)/, `Expected darkened variable bg in table, got ${result.tblBg}`);
        assert.equal(result.hasBeforeAfter, true, 'Expected Before -> After swatch preview in Color Placeholder Picker');
        assert.equal(result.memberBtnToken, '@color|darken:30');
        assert.equal(result.pickedToken, '@color|darken:30');
        assert.equal(result.pickedRaw, true);
    } finally {
        await browser.close();
    }
});
