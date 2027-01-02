'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
    BADGE_TRANSITION_MODES,
    defaultBadgeTransition,
    normalizeBadgeTransition,
    resolveBadgeExitMode,
    badgeTransitionCssEasing
} = require('../shared/badge-transitions.cjs');
const { normalizeDisplay } = require('../shared/variable-displays.cjs');
const { parseCssColorRgba, pickAutoContrastTextColor } = require('../shared/color-contrast.cjs');

test('normalizeBadgeTransition clamps bounds, validates enums, and resolves mirror exits', () => {
    const def = defaultBadgeTransition();
    assert.equal(def.enabled, false);
    assert.equal(def.enter, 'pop');
    assert.equal(def.exit, 'match');
    assert.equal(def.reflow, true);
    assert.equal(def.animateOnLoad, false);

    const norm = normalizeBadgeTransition({
        enabled: true,
        enter: 'slide-up',
        exit: 'match',
        durationMs: 99999,
        exitDurationMs: 20,
        staggerMs: 999,
        easing: 'spring',
        reflow: true,
        animateOnLoad: true
    });
    assert.equal(norm.enabled, true);
    assert.equal(norm.enter, 'slide-up');
    assert.equal(norm.exit, 'match');
    assert.equal(norm.durationMs, 3000);
    assert.equal(norm.exitDurationMs, 100);
    assert.equal(norm.staggerMs, 400);
    assert.equal(norm.easing, 'spring');
    assert.equal(norm.animateOnLoad, true);
    assert.equal(resolveBadgeExitMode(norm), 'slide-down');
    assert.equal(resolveBadgeExitMode({ enter: 'slide-left', exit: 'match' }), 'slide-right');
    assert.equal(resolveBadgeExitMode({ enter: 'pop', exit: 'fade' }), 'fade');
    assert.match(badgeTransitionCssEasing('spring'), /^cubic-bezier/);
});

test('normalizeDisplay preserves badge.imageGroup.transition cleanly', () => {
    const d = normalizeDisplay({
        id: 'party-badges',
        name: 'Party Badges',
        kind: 'badge',
        catalogId: 'party',
        badge: {
            imageGroup: {
                enabled: true,
                rowScope: 'group',
                transition: {
                    enabled: true,
                    enter: 'flip',
                    exit: 'fade',
                    durationMs: 420,
                    exitDurationMs: 260,
                    staggerMs: 60,
                    easing: 'spring',
                    reflow: true,
                    animateOnLoad: false
                }
            }
        }
    });
    assert.equal(d.badge.imageGroup.transition.enabled, true);
    assert.equal(d.badge.imageGroup.transition.enter, 'flip');
    assert.equal(d.badge.imageGroup.transition.exit, 'fade');
    assert.equal(d.badge.imageGroup.transition.durationMs, 420);
    assert.equal(d.badge.imageGroup.transition.staggerMs, 60);
});

test('shared color-contrast helper handles hex, rgb, hsl, named colors, gradients, and transparency', () => {
    assert.deepEqual(parseCssColorRgba('#fff'), { r: 255, g: 255, b: 255, a: 1 });
    assert.equal(parseCssColorRgba('transparent'), null);
    assert.equal(pickAutoContrastTextColor('transparent', '#ffffff'), null);
    assert.equal(pickAutoContrastTextColor('rgba(255,255,255,0.1)', '#ffffff'), null);
    assert.equal(pickAutoContrastTextColor('#b0d388', '#ffffff'), '#0f172a');
    assert.equal(pickAutoContrastTextColor('#00c7fc', '#ffffff'), '#0f172a');
    assert.equal(pickAutoContrastTextColor('#005e36', '#ffffff'), '#ffffff');
    assert.equal(pickAutoContrastTextColor('#151b54', '#0f172a'), '#f8fafc');
    assert.equal(pickAutoContrastTextColor('hsl(55, 95%, 65%)', '#ffffff'), '#0f172a');
    assert.equal(pickAutoContrastTextColor('gold', '#ffffff'), '#0f172a');
    assert.equal(pickAutoContrastTextColor({ enabled: true, from: '#fef08a', to: '#bae6fd' }, '#ffffff'), '#0f172a');
    assert.equal(pickAutoContrastTextColor({ enabled: true, from: '#0f172a', to: '#1e1b4b' }, '#0f172a'), '#f8fafc');
});

test('Browser runtime animates badge enter, exit ghosts, FLIP reflow, last-item exit, and clean teardown with 0 pageerrors', async () => {
    let puppeteer;
    try {
        puppeteer = require('puppeteer');
    } catch {
        return;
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

        await page.setContent('<!doctype html><html><body><div id="host" style="position:relative;width:640px;height:200px;"></div></body></html>');
        await page.addScriptTag({ content: bundleCode });

        const result = await page.evaluate(async (modes) => {
            const shared = window.OverlayShared;
            const host = document.getElementById('host');

            const makeStatus = (entries) => ({
                variableDisplays: [{
                    id: 'b1',
                    kind: 'badge',
                    name: 'Team Badges',
                    catalogId: 'team',
                    badge: {
                        imageGroup: {
                            enabled: true,
                            layout: 'row',
                            showAvatar: false,
                            showLabels: true,
                            cardFrame: true,
                            fields: [{ key: 'name', role: 'title' }],
                            transition: {
                                enabled: true,
                                enter: 'pop',
                                exit: 'slide-down',
                                durationMs: 180,
                                exitDurationMs: 180,
                                staggerMs: 20,
                                easing: 'ease-out',
                                reflow: true,
                                animateOnLoad: false
                            }
                        },
                        style: { fontSize: 18, color: '#ffffff' }
                    }
                }],
                variableSets: [{
                    id: 'team',
                    name: 'Team',
                    fields: [{ key: 'name', label: 'Name', type: 'text' }],
                    roster: entries
                }]
            });

            const alice = { id: 'alice', label: 'Alice', enabled: true, inGroup: true, values: { name: 'Alice' } };
            const bob = { id: 'bob', label: 'Bob', enabled: true, inGroup: true, values: { name: 'Bob' } };
            const charlie = { id: 'charlie', label: 'Charlie', enabled: true, inGroup: true, values: { name: 'Charlie' } };
            const elem = { type: 'data-display', display: { displayId: 'b1' }, width: 640, height: 200 };

            // 1. Initial mount with 3 members
            shared.renderVariableDisplay(host, elem, makeStatus([alice, bob, charlie]));
            const initCount = host.querySelectorAll('.sp-image-group-item').length;

            // 2. Remove Bob -> Bob exits as ghost in .sp-badge-exit-layer while Charlie FLIP-reflows left
            shared.renderVariableDisplay(host, elem, makeStatus([alice, charlie]));
            const exitGhostCount = host.querySelectorAll('.sp-badge-exit-layer .sp-badge-exit-ghost').length;
            const liveAfterRemove = host.querySelectorAll('.sp-saved-badge .sp-image-group-item').length;
            const activeAnimsDuringRemove = host._badgeTransState?.animations?.size || 0;

            // Wait for exit animation to complete and self-clean
            await new Promise(r => setTimeout(r, 340));
            const exitLayerAfterFinish = host.querySelectorAll('.sp-badge-exit-layer').length;

            // 3. Re-add Bob -> enters cleanly
            shared.renderVariableDisplay(host, elem, makeStatus([alice, bob, charlie]));
            const liveAfterAdd = host.querySelectorAll('.sp-saved-badge .sp-image-group-item').length;
            const activeAnimsDuringAdd = host._badgeTransState?.animations?.size || 0;
            await new Promise(r => setTimeout(r, 300));

            // 4. Hide ALL remaining members -> last-item exit ghosts still animate out cleanly
            const renderedOnEmpty = shared.renderVariableDisplay(host, elem, makeStatus([]));
            const emptyExitGhosts = host.querySelectorAll('.sp-badge-exit-layer .sp-badge-exit-ghost').length;
            await new Promise(r => setTimeout(r, 380));
            const emptyExitLayerAfter = host.querySelectorAll('.sp-badge-exit-layer').length;

            // 5. Verify cleanupNode disposes cleanly
            shared.cleanupNode(host);
            const stateAfterCleanup = host._badgeTransState;

            return {
                modesCount: modes.length,
                initCount,
                exitGhostCount,
                liveAfterRemove,
                activeAnimsDuringRemove,
                exitLayerAfterFinish,
                liveAfterAdd,
                activeAnimsDuringAdd,
                renderedOnEmpty,
                emptyExitGhosts,
                emptyExitLayerAfter,
                stateAfterCleanup
            };
        }, BADGE_TRANSITION_MODES);

        assert.deepEqual(errors, []);
        assert.equal(result.initCount, 3);
        assert.equal(result.exitGhostCount, 1);
        assert.equal(result.liveAfterRemove, 2);
        assert.ok(result.activeAnimsDuringRemove >= 1, 'Expected active WAAPI animations for exit/reflow');
        assert.equal(result.exitLayerAfterFinish, 0, 'Exit layer should clean up after animations finish');
        assert.equal(result.liveAfterAdd, 3);
        assert.ok(result.activeAnimsDuringAdd >= 1, 'Expected active WAAPI animation on enter');
        assert.equal(result.renderedOnEmpty, true, 'Should keep host alive while last badges animate out');
        assert.equal(result.emptyExitGhosts, 3, 'All 3 removed badges should animate out');
        assert.equal(result.emptyExitLayerAfter, 0, 'Exit layer should clean up after full hide');
        assert.equal(result.stateAfterCleanup, null);

        // 6. Verify Fit Vertical natively grows fonts & avatars in a tall box + applies badge-wide & per-field textShadow
        const fitResult = await page.evaluate(async () => {
            const shared = window.OverlayShared;
            const host = document.createElement('div');
            host.style.cssText = 'position:relative;width:420px;height:480px;';
            document.body.appendChild(host);
            const status = {
                variableDisplays: [{
                    id: 'b-fit',
                    kind: 'badge',
                    name: 'Vertical Fit Badge',
                    catalogId: 'team',
                    badge: {
                        imageGroup: {
                            enabled: true,
                            layout: 'column',
                            autoScale: true,
                            autoScaleMode: 'vertical',
                            showAvatar: false,
                            showLabels: true,
                            cardFrame: true,
                            cardWidthMode: 'full',
                            fields: [
                                { key: 'name', role: 'title', textShadow: 'inherit' },
                                { key: 'tag', role: 'subtitle', textShadow: 'hard' }
                            ]
                        },
                        style: {
                            fontSize: 16,
                            color: '#ffffff',
                            textShadow: { blur: 8, x: 0, y: 2, color: 'rgba(0, 0, 0, 0.78)' }
                        }
                    }
                }],
                variableSets: [{
                    id: 'team',
                    name: 'Team',
                    fields: [{ key: 'name', type: 'text' }, { key: 'tag', type: 'text' }],
                    roster: [
                        { id: 'a', label: 'Alice', enabled: true, inGroup: true, values: { name: 'Alice', tag: 'Host' } },
                        { id: 'b', label: 'Bob', enabled: true, inGroup: true, values: { name: 'Bob', tag: 'Co-Host' } }
                    ]
                }]
            };
            shared.renderVariableDisplay(host, { type: 'data-display', display: { displayId: 'b-fit' }, width: 420, height: 480 }, status);
            await new Promise(r => window.requestAnimationFrame(() => window.requestAnimationFrame(r)));
            const fields = [...host.querySelectorAll('.sp-image-group-field')];
            const firstFontPx = parseFloat(getComputedStyle(fields[0]).fontSize) || 0;
            const firstShadow = fields[0]?.style.textShadow || '';
            const secondShadow = fields[1]?.style.textShadow || '';
            shared.cleanupNode(host);
            host.remove();
            return { firstFontPx, firstShadow, secondShadow };
        });
        assert.ok(fitResult.firstFontPx > 20, `Expected Fit Vertical to grow 16px base font cleanly, got ${fitResult.firstFontPx}px`);
        assert.match(fitResult.firstShadow, /8px/, 'Expected badge-wide textShadow on inheriting field');
        assert.match(fitResult.secondShadow, /3px 3px 2px/, 'Expected per-field hard textShadow override');

        // 7. Auto-Contrast text color + Fit & Fill wrapping fixed-width cards (12 members in 640x360 and 1920x1080)
        const prodFitContrast = await page.evaluate(async () => {
            const shared = window.OverlayShared;
            const members = [
                { id: 'm1', label: 'jarbochov', enabled: true, inGroup: true, values: { handle: 'jarbochov', pronoun: 'he/him', color: '#005e36' } },
                { id: 'm2', label: 'abookwitch', enabled: true, inGroup: true, values: { handle: 'abookwitch', pronoun: 'she/her', color: '#b0d388' } },
                { id: 'm3', label: 'gidget3am', enabled: true, inGroup: true, values: { handle: 'gidget3am', pronoun: 'she/her', color: '#00c7fc' } },
                { id: 'm4', label: 'mcboat', enabled: true, inGroup: true, values: { handle: 'McBoat', pronoun: 'he/him', color: '#151b54' } },
                { id: 'm5', label: 'ned', enabled: true, inGroup: true, values: { handle: 'TheRealNedRyerson', pronoun: 'he/him', color: '#41cf86' } },
                { id: 'm6', label: 'stitches', enabled: true, inGroup: true, values: { handle: 'springheeledstitches', pronoun: 'she/her', color: '#3b82f6' } },
                { id: 'm7', label: 'p7', enabled: true, inGroup: true, values: { handle: 'SilverMarquis', pronoun: 'she/her', color: '#961452' } },
                { id: 'm8', label: 'p8', enabled: true, inGroup: true, values: { handle: 'HagSpice', pronoun: 'they/them', color: '#ff5cce' } },
                { id: 'm9', label: 'p9', enabled: true, inGroup: true, values: { handle: 'BibliaLex', pronoun: 'she/her', color: '#2c1376' } },
                { id: 'm10', label: 'p10', enabled: true, inGroup: true, values: { handle: 'BaggerSchmackle', pronoun: 'he/him', color: '#b51a00' } },
                { id: 'm11', label: 'p11', enabled: true, inGroup: true, values: { handle: 'PJTheMusical', pronoun: 'they/them', color: '#791a3e' } },
                { id: 'm12', label: 'p12', enabled: true, inGroup: true, values: { handle: 'SirChadlyOC', pronoun: 'he/him', color: '#3b82f6' } }
            ];
            const makeStatus = (autoTextContrast = true) => ({
                variableDisplays: [{
                    id: 'b-prod',
                    kind: 'badge',
                    name: 'Peoples',
                    catalogId: 'people',
                    badge: {
                        imageGroup: {
                            enabled: true,
                            layout: 'cards',
                            wrap: true,
                            columns: 0,
                            autoScale: true,
                            autoScaleMode: 'fit',
                            autoTextContrast,
                            showAvatar: true,
                            fallbackMode: 'initials',
                            size: 112,
                            showLabels: true,
                            labelPosition: 'right',
                            textWrap: 'wrap',
                            cardWidthMode: 'fixed',
                            cardWidth: 280,
                            cardBg: '@color',
                            avatarBg: 'transparent',
                            cardPaddingX: 12,
                            cardPaddingY: 10,
                            gap: 12,
                            fields: [
                                { key: 'handle', role: 'title', fontSize: 46, color: '' },
                                { key: 'pronoun', role: 'subtitle', color: '' }
                            ]
                        },
                        style: { fontSize: 20, color: '#ffffff' }
                    }
                }],
                variableSets: [{
                    id: 'people',
                    name: 'People',
                    fields: [
                        { key: 'handle', type: 'text' },
                        { key: 'pronoun', type: 'text' },
                        { key: 'image', type: 'image' },
                        { key: 'color', type: 'color' }
                    ],
                    roster: members
                }]
            });

            // Small 640x360 container: must pack & shrink cards cleanly below 280px width without clipping
            const hostSm = document.createElement('div');
            hostSm.style.cssText = 'position:relative;width:640px;height:360px;';
            document.body.appendChild(hostSm);
            shared.renderVariableDisplay(hostSm, { type: 'data-display', display: { displayId: 'b-prod' }, width: 640, height: 360 }, makeStatus(true));
            await new Promise(r => window.requestAnimationFrame(() => window.requestAnimationFrame(r)));
            const cardsSm = [...hostSm.querySelectorAll('.sp-image-group-item')];
            const cardWidthsSm = cardsSm.map(c => c.getBoundingClientRect().width);
            const cardRightsSm = cardsSm.map(c => c.getBoundingClientRect().right - hostSm.getBoundingClientRect().left);
            const cardBottomsSm = cardsSm.map(c => c.getBoundingClientRect().bottom - hostSm.getBoundingClientRect().top);
            const darkBgTextColor = getComputedStyle(cardsSm[0].querySelector('.sp-image-group-label')).color;
            const lightBgTextColor = getComputedStyle(cardsSm[1].querySelector('.sp-image-group-label')).color;
            const cyanBgTextColor = getComputedStyle(cardsSm[2].querySelector('.sp-image-group-label')).color;
            const lightInitialsColor = getComputedStyle(cardsSm[1].querySelector('.sp-image-group-initials')).color;
            const firstCardFlexDir = getComputedStyle(cardsSm[0]).flexDirection;
            shared.cleanupNode(hostSm);
            hostSm.remove();

            // Large 1920x1080 container: must GROW cards above 280px base width to fill container
            const hostLg = document.createElement('div');
            hostLg.style.cssText = 'position:relative;width:1920px;height:1080px;';
            document.body.appendChild(hostLg);
            shared.renderVariableDisplay(hostLg, { type: 'data-display', display: { displayId: 'b-prod' }, width: 1920, height: 1080 }, makeStatus(true));
            await new Promise(r => window.requestAnimationFrame(() => window.requestAnimationFrame(r)));
            const cardsLg = [...hostLg.querySelectorAll('.sp-image-group-item')];
            const firstWidthLg = cardsLg[0]?.getBoundingClientRect().width || 0;
            const firstHeightLg = cardsLg[0]?.getBoundingClientRect().height || 0;
            const maxBottomLg = Math.max(...cardsLg.map(c => c.getBoundingClientRect().bottom - hostLg.getBoundingClientRect().top));
            shared.cleanupNode(hostLg);
            hostLg.remove();

            // Disabled autoTextContrast keeps white text on light #b0d388 card
            const hostOff = document.createElement('div');
            hostOff.style.cssText = 'position:relative;width:640px;height:360px;';
            document.body.appendChild(hostOff);
            shared.renderVariableDisplay(hostOff, { type: 'data-display', display: { displayId: 'b-prod' }, width: 640, height: 360 }, makeStatus(false));
            await new Promise(r => window.requestAnimationFrame(() => window.requestAnimationFrame(r)));
            const lightBgContrastOff = getComputedStyle(hostOff.querySelectorAll('.sp-image-group-item')[1].querySelector('.sp-image-group-label')).color;
            shared.cleanupNode(hostOff);
            hostOff.remove();

            return {
                cardWidthSm: cardWidthsSm[0],
                maxRightSm: Math.max(...cardRightsSm),
                maxBottomSm: Math.max(...cardBottomsSm),
                darkBgTextColor,
                lightBgTextColor,
                cyanBgTextColor,
                lightInitialsColor,
                firstCardFlexDir,
                firstWidthLg,
                firstHeightLg,
                maxBottomLg,
                lightBgContrastOff
            };
        });
        assert.ok(prodFitContrast.cardWidthSm < 260, `Expected 12 fixed-280px cards in 640x360 to pack into 3+ columns (<260px wide), got ${prodFitContrast.cardWidthSm}`);
        assert.ok(prodFitContrast.maxRightSm <= 642, `Expected cards inside 640px width, got maxRight=${prodFitContrast.maxRightSm}`);
        assert.ok(prodFitContrast.maxBottomSm <= 362, `Expected cards inside 360px height, got maxBottom=${prodFitContrast.maxBottomSm}`);
        assert.equal(prodFitContrast.firstCardFlexDir, 'row', 'Expected horizontal card flexDirection to stay row when Fit & Fill stretches height');
        assert.ok(prodFitContrast.firstWidthLg > 360, `Expected Fit & Fill in 1920x1080 to grow cards beyond 280px fixed width, got ${prodFitContrast.firstWidthLg}`);
        assert.ok(prodFitContrast.maxBottomLg > 850 && prodFitContrast.maxBottomLg <= 1082, `Expected 1920x1080 Fit & Fill to fill container height, got ${prodFitContrast.maxBottomLg}`);
        assert.equal(prodFitContrast.darkBgTextColor, 'rgb(255, 255, 255)', 'Expected white text on dark #005e36 card');
        assert.equal(prodFitContrast.lightBgTextColor, 'rgb(15, 23, 42)', 'Expected dark auto-contrast text on light #b0d388 card');
        assert.equal(prodFitContrast.cyanBgTextColor, 'rgb(15, 23, 42)', 'Expected dark auto-contrast text on bright #00c7fc card');
        assert.equal(prodFitContrast.lightInitialsColor, 'rgb(15, 23, 42)', 'Expected dark auto-contrast initials on transparent avatar over light #b0d388 card');
        assert.equal(prodFitContrast.lightBgContrastOff, 'rgb(255, 255, 255)', 'Expected explicit opt-out autoTextContrast:false to keep white text');

        // 8. Per-field textWrap: 'fit' (shrink 1 line) and 'fit-fill' (grow + shrink 1 line), standalone with autoScaleMode: 'off'
        const textFitRes = await page.evaluate(async () => {
            const shared = window.OverlayShared;
            const runCase = async (textWrap, baseFontSize) => {
                const host = document.createElement('div');
                host.style.cssText = 'position:relative;width:640px;height:360px;';
                document.body.appendChild(host);
                const status = {
                    variableDisplays: [{
                        id: `b-tfit-${textWrap}`,
                        kind: 'badge',
                        name: 'Text Fit Test',
                        catalogId: 'people',
                        badge: {
                            imageGroup: {
                                enabled: true,
                                layout: 'cards',
                                wrap: true,
                                autoScale: false,
                                autoScaleMode: 'off',
                                showAvatar: true,
                                fallbackMode: 'initials',
                                size: 72,
                                showLabels: true,
                                labelPosition: 'right',
                                textWrap,
                                cardWidthMode: 'fixed',
                                cardWidth: 260,
                                cardBg: '#1e293b',
                                fields: [
                                    { key: 'handle', role: 'title', fontSize: baseFontSize },
                                    { key: 'pronoun', role: 'subtitle' }
                                ]
                            },
                            style: { fontSize: 16, color: '#ffffff' }
                        }
                    }],
                    variableSets: [{
                        id: 'people',
                        name: 'People',
                        fields: [{ key: 'handle', type: 'text' }, { key: 'pronoun', type: 'text' }],
                        roster: [
                            { id: 'short', label: 'McBoat', enabled: true, inGroup: true, values: { handle: 'McBoat', pronoun: 'he/him' } },
                            { id: 'long', label: 'springheeledstitches', enabled: true, inGroup: true, values: { handle: 'springheeledstitches', pronoun: 'she/her' } }
                        ]
                    }]
                };
                shared.renderVariableDisplay(host, { type: 'data-display', display: { displayId: `b-tfit-${textWrap}` }, width: 640, height: 360 }, status);
                await new Promise(r => window.requestAnimationFrame(() => window.requestAnimationFrame(r)));
                const cards = [...host.querySelectorAll('.sp-image-group-item')];
                const shortLbl = cards[0].querySelector('.sp-image-group-label');
                const longLbl = cards[1].querySelector('.sp-image-group-label');
                const longMeta = cards[1].querySelector('.sp-image-group-meta');
                const out = {
                    shortFontPx: parseFloat(getComputedStyle(shortLbl).fontSize) || 0,
                    longFontPx: parseFloat(getComputedStyle(longLbl).fontSize) || 0,
                    longScrollW: longLbl.scrollWidth,
                    longBoxW: longMeta.clientWidth,
                    textOverflow: getComputedStyle(longLbl).textOverflow,
                    whiteSpace: getComputedStyle(longLbl).whiteSpace
                };
                shared.cleanupNode(host);
                host.remove();
                return out;
            };
            const shrinkFit = await runCase('fit', 40);
            const growFill = await runCase('fit-fill', 16);
            return { shrinkFit, growFill };
        });
        assert.ok(textFitRes.shrinkFit.shortFontPx >= 36, `Expected short handle to stay near 40px in fit mode, got ${textFitRes.shrinkFit.shortFontPx}`);
        assert.ok(textFitRes.shrinkFit.longFontPx < 28, `Expected long handle to shrink cleanly in fit mode, got ${textFitRes.shrinkFit.longFontPx}`);
        assert.ok(textFitRes.shrinkFit.longScrollW <= textFitRes.shrinkFit.longBoxW + 2, `Expected fitted long handle (${textFitRes.shrinkFit.longScrollW}px) to fit inside meta (${textFitRes.shrinkFit.longBoxW}px)`);
        assert.notEqual(textFitRes.shrinkFit.textOverflow, 'ellipsis', 'Expected fit mode to never use ellipsis');
        assert.equal(textFitRes.shrinkFit.whiteSpace, 'nowrap', 'Expected fit mode to stay single-line');
        assert.ok(textFitRes.growFill.shortFontPx > 22, `Expected short handle to grow above 16px in fit-fill mode, got ${textFitRes.growFill.shortFontPx}`);
        assert.ok(textFitRes.growFill.longScrollW <= textFitRes.growFill.longBoxW + 2, `Expected fit-fill long handle (${textFitRes.growFill.longScrollW}px) to fit inside meta (${textFitRes.growFill.longBoxW}px)`);
    } finally {
        await browser.close();
    }
});
