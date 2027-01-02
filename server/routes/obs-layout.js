const { readRequestBody, sendJson, sendError } = require('./helpers');
const {
    computeAspectCrop,
    computeAnchoredTransform,
    sceneItemScreenRect,
    computeBorderScreenRects,
    computeNativeObsCropPatch
} = require('../../shared/obs-layout.cjs');
const createLayoutMotion = require('../services/obs-layout-motion');
const createSourceStateRoutes = require('./obs-layout-states');
const createSourceSlotRoutes = require('./obs-layout-slots');
const createCropResetRoutes = require('./obs-layout-crop-reset');
const { writableTransform, normalizeBrowserSize } = require('../../shared/obs-layout-state.cjs');
const { computeSceneItemScale } = require('../../shared/obs-border-transform.cjs');
const { resolveTarget } = require('../services/obs-layout-targets');
const { isSceneScanFailure } = require('../services/obs-scene-scan');
const { isAudioOnlyInputKind } = require('../services/obs-source-types');
const { slotTransform } = require('../services/obs-source-slots');
const { detectBlackBars, computeBorderAutoCropInset } = require('../services/obs-auto-crop');

const CYCLE_ORDER = ['native', '16:9', '4:3', '1:1', '9:16'];

module.exports = function createObsLayoutRoutes({
    obsLayoutService,
    obsService = null,
    obsBordersService = null,
    overlayService = null,
    getObsConfig = () => ({}),
    isObsLayoutEnabled = () => false,
    isLoopbackRequest = () => true
} = {}) {
    const motionEngine = createLayoutMotion({
        obsService, itemFade: obsLayoutService.animateItemFade, beforeItemMotion: obsLayoutService.beforeItemMotion
    });
    const sourceStateRoutes = createSourceStateRoutes({
        obsLayoutService,
        obsService,
        obsBordersService,
        motionEngine,
        isObsReady,
        ensureAndPokeAspectFilter
    });
    const sourceSlotRoutes = createSourceSlotRoutes({ obsLayoutService, obsService, obsBordersService, isObsReady });
    const lastAppliedLayoutByScene = new Map();
    let layoutRecallSequence = 0;
    const committedRecallByScene = new Map();
    const nativeDimsBySource = new Map();
    const framingLocks = new Map();

    async function lockFraming(sourceName) {
        const previous = framingLocks.get(sourceName) || Promise.resolve();
        let release;
        const next = new Promise(resolve => { release = resolve; });
        framingLocks.set(sourceName, next);
        await previous;
        return () => {
            if (framingLocks.get(sourceName) === next) framingLocks.delete(sourceName);
            release();
        };
    }

    async function applyBrowserSize(sourceName, rawSize) {
        const name = String(sourceName || '').trim();
        const size = normalizeBrowserSize(rawSize);
        if (!name || !size) return false;
        await obsService.callRequest('SetInputSettings', {
            inputName: name,
            inputSettings: { width: size.width, height: size.height },
            overlay: true
        });
        return true;
    }

    function resolveNativeSourceDims(sourceName, curBaseW, curBaseH, prevCfg = null, hadAspectFilter = false) {
        const bw = Math.max(2, Math.round(Number(curBaseW) || 1920));
        const bh = Math.max(2, Math.round(Number(curBaseH) || 1080));
        const prevCl = Number(prevCfg?.cropLeft) || 0;
        const prevCr = Number(prevCfg?.cropRight) || 0;
        const prevCt = Number(prevCfg?.cropTop) || 0;
        const prevCb = Number(prevCfg?.cropBottom) || 0;
        const prevRot = Number(prevCfg?.rotation) || 0;
        const prevQuarter = prevRot === 90 || prevRot === 270;
        const isNativeRatio = !prevCfg?.ratio || prevCfg.ratio === 'native';
        if (!hadAspectFilter || (isNativeRatio && !prevCl && !prevCr && !prevCt && !prevCb && !prevQuarter)) {
            if (sourceName) nativeDimsBySource.set(sourceName, { w: bw, h: bh });
            return { w: bw, h: bh };
        }
        if (isNativeRatio) {
            const rawW = prevQuarter ? bh : bw;
            const rawH = prevQuarter ? bw : bh;
            const w = rawW + prevCl + prevCr;
            const h = rawH + prevCt + prevCb;
            if (sourceName) nativeDimsBySource.set(sourceName, { w, h });
            return { w, h };
        }
        const cached = sourceName ? nativeDimsBySource.get(sourceName) : null;
        if (cached) return cached;
        return prevQuarter ? { w: bh, h: bw } : { w: bw, h: bh };
    }

    function isObsReady() {
        return Boolean(obsService && typeof obsService.callRequest === 'function' && obsService.getStatus().connected);
    }

    function reverseMotionSpec(motion, fallbackPathType = 'direct') {
        const pt = motion?.pathType || fallbackPathType || 'direct';
        let revPt = pt;
        if (pt === 'elbow-hv') revPt = 'elbow-vh';
        else if (pt === 'elbow-vh') revPt = 'elbow-hv';
        const wps = Array.isArray(motion?.waypoints) && motion.waypoints.length
            ? [...motion.waypoints].reverse().map(p => ({ x: Number(p.x), y: Number(p.y) }))
            : [];
        return {
            transitionType: motion?.transitionType || null,
            pathType: revPt,
            pathCurve: motion?.pathCurve ?? null,
            waypoints: wps,
            delayMs: Number(motion?.delayMs) || 0
        };
    }

    async function animateTransforms(entries, options = {}) {
        return motionEngine.animate(entries, options);
    }

    async function inspectSourceFilters(sourceName) {
        if (!isObsReady() || !sourceName) {
            return { filters: [], hasBorderFilter: false, hasAspectFilter: false, aspectFilterName: null };
        }
        try {
            const fl = await obsService.callRequest('GetSourceFilterList', { sourceName });
            const filters = Array.isArray(fl?.filters) ? fl.filters : [];
            const borderF = filters.find(f => (f.filterKind === 'streampulse_border_filter' || f.filterName === 'StreamPulse Border') && f.filterEnabled !== false);
            const aspectF = filters.find(f => (f.filterKind === 'streampulse_aspect_filter' || f.filterName === 'StreamPulse Aspect') && f.filterEnabled !== false);
            return {
                filters,
                hasBorderFilter: Boolean(borderF),
                hasAspectFilter: Boolean(aspectF),
                aspectFilterName: aspectF?.filterName || null
            };
        } catch {
            return { filters: [], hasBorderFilter: false, hasAspectFilter: false, aspectFilterName: null };
        }
    }

    async function ensureAndPokeAspectFilter(sourceName) {
        if (!isObsReady() || !sourceName) return { attached: false, hasBorderFilter: false };
        const info = await inspectSourceFilters(sourceName);
        if (info.hasAspectFilter) {
            try {
                await obsService.callRequest('SetSourceFilterSettings', {
                    sourceName,
                    filterName: info.aspectFilterName || 'StreamPulse Aspect',
                    filterSettings: { sync_revision: Date.now() },
                    overlay: true
                });
                return { attached: true, hasBorderFilter: info.hasBorderFilter };
            } catch { /* fall through */ }
        }
        // Try auto-attaching StreamPulse Aspect if streampulse-aspect.lua is loaded in OBS
        try {
            await obsService.callRequest('CreateSourceFilter', {
                sourceName,
                filterName: 'StreamPulse Aspect',
                filterKind: 'streampulse_aspect_filter',
                filterSettings: { sync_revision: Date.now() }
            });
            const borderIdx = info.filters.findIndex(f => f.filterKind === 'streampulse_border_filter' || f.filterName === 'StreamPulse Border');
            if (borderIdx >= 0) {
                await obsService.callRequest('SetSourceFilterIndex', {
                    sourceName,
                    filterName: 'StreamPulse Aspect',
                    filterIndex: Math.max(0, borderIdx)
                }).catch(() => {});
            }
            return { attached: true, hasBorderFilter: info.hasBorderFilter };
        } catch {
            return { attached: false, hasBorderFilter: info.hasBorderFilter };
        }
    }

    // A Slot wrapped in Frame scenes is framed on its wrappers: the wrapper's Border sits
    // downstream of Aspect there, and the wrapper item is the box placed in program scenes.
    function sceneItemReader() {
        const lists = new Map();
        return (sceneName, group = false) => {
            const key = JSON.stringify([sceneName, group]);
            if (!lists.has(key)) lists.set(key, obsService.callRequest(group ? 'GetGroupSceneItemList' : 'GetSceneItemList', { sceneName }));
            return lists.get(key);
        };
    }

    async function resolveFrameWrappers(sourceName, readItems = sceneItemReader()) {
        const slotScenes = new Set((obsLayoutService.getState().sourceSlots || []).map(s => s.slotScene));
        if (!isObsReady() || !slotScenes.has(sourceName)) return [];
        const sceneNames = ((await obsService.callRequest('GetSceneList'))?.scenes || []).map(s => s.sceneName);
        const children = new Map();
        for (const sceneName of sceneNames) {
            if (slotScenes.has(sceneName)) continue;
            const items = (await readItems(sceneName))?.sceneItems || [];
            children.set(sceneName, items.map(item => item.sourceName));
        }
        const nested = new Set([...children.values()].flat().filter(name => children.has(name)));
        return [...children].filter(([sceneName, kids]) => kids.length === 1 && kids[0] === sourceName
            && (sceneName.startsWith('Frame: ') || nested.has(sceneName))).map(([sceneName]) => sceneName);
    }

    async function findSourceItemsAcrossScenes(sourceName, sceneNameFilter = '', readItems = sceneItemReader()) {
        const scenes = sceneNameFilter
            ? [sceneNameFilter]
            : ((await obsService.callRequest('GetSceneList'))?.scenes || []).map(s => s.sceneName);
        const found = [];
        const visitedGroups = new Set();
        for (const sceneName of scenes) {
            let entries = [];
            try {
                entries = (await readItems(sceneName))?.sceneItems || [];
            } catch (error) {
                if (isSceneScanFailure(error)) throw error;
                continue;
            }
            for (const item of entries) {
                if (item.sourceName === sourceName) {
                    found.push({ sceneName, containerName: sceneName, item });
                }
                if (item.isGroup && item.sourceName && !visitedGroups.has(item.sourceName)) {
                    visitedGroups.add(item.sourceName);
                    try {
                        const groupItems = (await readItems(item.sourceName, true))?.sceneItems || [];
                        for (const gItem of groupItems) {
                            if (gItem.sourceName === sourceName) {
                                found.push({ sceneName, containerName: item.sourceName, item: gItem });
                            }
                        }
                    } catch (error) {
                        if (isSceneScanFailure(error)) throw error;
                    }
                }
            }
        }
        return found;
    }

    async function assertNoNativeCrop(sourceName, sceneNameFilter, message, readItems, knownMatches = null) {
        const matches = knownMatches || await findSourceItemsAcrossScenes(sourceName, sceneNameFilter, readItems);
        for (const { containerName, item } of matches) {
            const tx = (await obsService.callRequest('GetSceneItemTransform', { sceneName: containerName, sceneItemId: item.sceneItemId }))?.sceneItemTransform;
            if (['cropLeft', 'cropRight', 'cropTop', 'cropBottom'].some(key => Number(tx?.[key]) > 0)) {
                throw Object.assign(new Error(message), { statusCode: 409 });
            }
        }
    }

    const cropResetRoutes = createCropResetRoutes({
        obsLayoutService,
        obsService,
        obsBordersService,
        isObsReady,
        lockFraming,
        resolveFrameWrappers,
        findSourceItemsAcrossScenes,
        resolveNativeSourceDims,
        computeAspectCrop,
        computeAnchoredTransform,
        computeBorderScreenRects,
        animateTransforms,
        slotTransform
    });

    // Moves any framing saved on the Slot itself to wrappers that have none, then resets the
    // Slot to native so content is never cropped twice.
    async function migrateSlotFraming(slotScene, wrappers) {
        const sources = obsLayoutService.getState().sources || {};
        const slotCfg = sources[slotScene];
        const isNeutral = cfg => !cfg || ((cfg.ratio || 'native') === 'native' && (Number(cfg.zoom) || 1) === 1
            && !cfg.rotation && !cfg.flipH && !cfg.flipV
            && !['cropLeft', 'cropRight', 'cropTop', 'cropBottom'].some(key => Number(cfg[key]) > 0));
        if (isNeutral(slotCfg)) return;
        for (const wrapper of wrappers) {
            if (isNeutral(sources[wrapper])) obsLayoutService.setSourceAspect(wrapper, { ...slotCfg });
        }
        obsLayoutService.setSourceAspect(slotScene, {
            ratio: 'native', zoom: 1, panX: 0, panY: 0, rotation: 0, flipH: false, flipV: false,
            cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0
        });
        const info = await inspectSourceFilters(slotScene);
        if (info.hasAspectFilter) {
            await obsService.callRequest('SetSourceFilterSettings', {
                sourceName: slotScene,
                filterName: info.aspectFilterName || 'StreamPulse Aspect',
                filterSettings: { sync_revision: Date.now() },
                overlay: true
            }).catch(() => {});
        }
    }

    const handler = async function handleObsLayoutRoutes(req, res, url, pathname) {
        if (!pathname.startsWith('/api/obs-layout')) return false;

        try {
            // GET /api/obs-layout — state + enabled/OBS connection flags + active layout per scene
            if (pathname === '/api/obs-layout' && req.method === 'GET') {
                const st = obsLayoutService.getState();
                const currentProgramScene = String(obsService?.getStatus?.()?.currentProgramScene || '').trim();
                const activeLayoutsByScene = st.activeLayoutsByScene || {};
                const activeLayout = currentProgramScene ? (activeLayoutsByScene[currentProgramScene] || null) : null;
                sendJson(res, {
                    ...st,
                    enabled: isObsLayoutEnabled(),
                    obsConnected: isObsReady(),
                    currentProgramScene,
                    activeLayout,
                    activeLayoutsByScene
                });
                return true;
            }

            // GET /api/obs-layout/status — Companion summary
            if (pathname === '/api/obs-layout/status' && req.method === 'GET') {
                const st = obsLayoutService.getState();
                const currentProgramScene = String(obsService?.getStatus?.()?.currentProgramScene || '').trim();
                const activeLayoutsByScene = st.activeLayoutsByScene || {};
                const activeLayout = currentProgramScene ? (activeLayoutsByScene[currentProgramScene] || null) : null;
                sendJson(res, {
                    enabled: isObsLayoutEnabled(),
                    obsConnected: isObsReady(),
                    configuredSources: Object.keys(st.sources || {}).length,
                    layoutsCount: (st.layouts || []).length,
                    sourceSlotsCount: (st.sourceSlots || []).length,
                    sourcePoolsCount: (st.sourcePools || []).length,
                    currentProgramScene,
                    activeLayout,
                    activeLayoutsByScene,
                    revision: st.revision
                });
                return true;
            }

            // GET /api/obs-layout/lua — download streampulse-aspect.lua
            if (pathname === '/api/obs-layout/lua' && req.method === 'GET') {
                const lua = obsLayoutService.regenerateLuaScript();
                const download = url.searchParams.get('download') === '1' || url.searchParams.get('download') === 'true';
                res.writeHead(200, {
                    'Content-Type': 'text/x-lua; charset=utf-8',
                    'Cache-Control': 'no-store',
                    ...(download ? { 'Content-Disposition': 'attachment; filename="streampulse-aspect.lua"' } : {})
                });
                res.end(lua);
                return true;
            }

            // Gate all interactive & mutation endpoints behind opt-in config flag
            if (!isObsLayoutEnabled()) {
                sendError(res, 'OBS Layout & Aspect Studio is disabled in System Config', 403);
                return true;
            }
            if (await sourceStateRoutes(req, res, url, pathname)) return true;
            if (await sourceSlotRoutes(req, res, url, pathname)) return true;
            if (await cropResetRoutes(req, res, url, pathname)) return true;

            // GET /api/obs-layout/scenes — list live OBS scenes + canvas dimensions
            if (pathname === '/api/obs-layout/scenes' && req.method === 'GET') {
                if (!isObsReady()) {
                    sendError(res, 'OBS WebSocket is not connected', 503);
                    return true;
                }
                const [sl, vs] = await Promise.all([
                    obsService.callRequest('GetSceneList'),
                    obsService.callRequest('GetVideoSettings').catch(() => ({}))
                ]);
                const scenes = (sl?.scenes || []).map(s => s.sceneName).filter(Boolean).reverse();
                sendJson(res, {
                    currentProgramScene: sl?.currentProgramSceneName || scenes[0] || '',
                    scenes,
                    baseWidth: Number(vs?.baseWidth) || 1920,
                    baseHeight: Number(vs?.baseHeight) || 1080
                });
                return true;
            }

            // GET /api/obs-layout/scene?name=... — full scene item transforms + border pad metadata
            if (pathname === '/api/obs-layout/scene' && req.method === 'GET') {
                if (!isObsReady()) {
                    sendError(res, 'OBS WebSocket is not connected', 503);
                    return true;
                }
                const sceneName = String(url.searchParams.get('name') || '').trim();
                if (!sceneName) throw new Error('Missing scene name');
                const [itemRes, vs, sceneRes] = await Promise.all([
                    obsService.callRequest('GetSceneItemList', { sceneName }),
                    obsService.callRequest('GetVideoSettings').catch(() => ({})),
                    obsService.callRequest('GetSceneList').catch(() => ({ scenes: [] }))
                ]);
                const rawItems = Array.isArray(itemRes?.sceneItems) ? itemRes.sceneItems : [];
                const sceneNames = new Set((sceneRes?.scenes || []).map(scene => scene.sceneName).filter(Boolean));
                const borderManifest = obsBordersService ? obsBordersService.syncResolvedManifest() : null;
                const layoutState = obsLayoutService.getState();

                const items = [];
                for (const it of rawItems) {
                    if (!it.isGroup && isAudioOnlyInputKind(it.inputKind || it.unversionedInputKind)) continue;
                    const sourceName = String(it.sourceName || '').trim();
                    const sceneItemId = it.sceneItemId;
                    let tx = it.sceneItemTransform || null;
                    if (!tx) {
                        try {
                            const txRes = await obsService.callRequest('GetSceneItemTransform', { sceneName, sceneItemId });
                            tx = txRes?.sceneItemTransform || null;
                        } catch { tx = null; }
                    }
                    if (!tx) continue;
                    const rect = sceneItemScreenRect(tx);
                    const filterInfo = await inspectSourceFilters(sourceName);
                    const inputKind = it.inputKind || (it.isGroup ? 'group' : sceneNames.has(sourceName) ? 'scene' : '');
                    const slotByScene = (layoutState.sourceSlots || []).find(s => s.slotScene === sourceName) || null;
                    let wrappedSlotId = null;
                    if (!slotByScene && inputKind === 'scene' && (layoutState.sourceSlots || []).length) {
                        try {
                            const nested = await obsService.callRequest('GetSceneItemList', { sceneName: sourceName });
                            const nestedItems = Array.isArray(nested?.sceneItems) ? nested.sceneItems : [];
                            if (nestedItems.length === 1) {
                                const wrapped = (layoutState.sourceSlots || []).find(s => s.slotScene === nestedItems[0].sourceName);
                                if (wrapped) wrappedSlotId = wrapped.id;
                            }
                        } catch { /* ignore unreadable nested scene */ }
                    }
                    const resolvedSlot = slotByScene || (wrappedSlotId ? (layoutState.sourceSlots || []).find(s => s.id === wrappedSlotId) : null);
                    const slotActiveSource = resolvedSlot?.selectedSource || null;
                    const slotActiveFilters = slotActiveSource ? await inspectSourceFilters(slotActiveSource) : null;
                    let borderPad = 0;
                    let borderReach = 0;
                    let borderOuterRect = null;
                    let contentRect = null;
                    let curBaseW = Number(tx.sourceWidth) || 1920;
                    let curBaseH = Number(tx.sourceHeight) || 1080;
                    if (filterInfo.hasBorderFilter && obsBordersService && borderManifest) {
                        const prof = obsBordersService.resolveManifestProfileForSource(borderManifest, sourceName, sceneName);
                        if (prof) {
                            const bRects = computeBorderScreenRects(tx, prof);
                            if (bRects) {
                                borderPad = bRects.pad;
                                borderReach = bRects.reach;
                                borderOuterRect = bRects.borderOuterRect;
                                contentRect = bRects.contentRect;
                                curBaseW = bRects.baseW;
                                curBaseH = bRects.baseH;
                            }
                        }
                    }
                    const savedAspectCfg = layoutState.sources?.[sourceName] || null;
                    const nativeDims = resolveNativeSourceDims(sourceName, curBaseW, curBaseH, savedAspectCfg, filterInfo.hasAspectFilter);
                    items.push({
                        containerName: sceneName,
                        sceneItemId,
                        sceneItemIndex: it.sceneItemIndex,
                        sourceName,
                        inputKind,
                        slotId: slotByScene ? slotByScene.id : null,
                        wrappedSlotId,
                        slotActiveSource,
                        slotActiveHasAspectFilter: Boolean(slotActiveFilters?.hasAspectFilter),
                        isGroup: Boolean(it.isGroup),
                        visible: it.sceneItemEnabled !== false,
                        locked: Boolean(it.sceneItemLocked),
                        transform: tx,
                        rect,
                        nativeWidth: nativeDims.w,
                        nativeHeight: nativeDims.h,
                        hasBorderFilter: filterInfo.hasBorderFilter,
                        hasAspectFilter: filterInfo.hasAspectFilter,
                        borderPad,
                        borderReach,
                        borderOuterRect,
                        contentRect,
                        aspect: savedAspectCfg,
                        itemTransition: layoutState.itemTransitions?.[`${sceneName}::${sourceName}`] || null
                    });
                }

                sendJson(res, {
                    sceneName,
                    baseWidth: Number(vs?.baseWidth) || 1920,
                    baseHeight: Number(vs?.baseHeight) || 1080,
                    items
                });
                return true;
            }

            // GET /api/obs-layout/screenshot?scene=... — single on-demand backdrop snapshot
            if (pathname === '/api/obs-layout/screenshot' && req.method === 'GET') {
                if (!isObsReady()) {
                    sendError(res, 'OBS WebSocket is not connected', 503);
                    return true;
                }
                const sourceName = String(url.searchParams.get('scene') || url.searchParams.get('source') || '').trim();
                if (!sourceName) throw new Error('Missing scene parameter');
                const shot = await obsService.callRequest('GetSourceScreenshot', {
                    sourceName,
                    imageFormat: 'jpg',
                    imageWidth: 960,
                    imageHeight: 540,
                    imageCompressionQuality: 70
                });
                sendJson(res, { imageData: shot?.imageData || '' });
                return true;
            }

            // POST /api/obs-layout/transform — live-sync transform / visibility / lock to OBS
            if (pathname === '/api/obs-layout/transform' && req.method === 'POST') {
                if (!isLoopbackRequest(req)) {
                    sendJson(res, { error: 'Modifying OBS transforms requires a local loopback connection or admin token.', code: 'ADMIN_AUTH_REQUIRED' }, 403);
                    return true;
                }
                if (!isObsReady()) {
                    sendError(res, 'OBS WebSocket is not connected', 503);
                    return true;
                }
                const body = JSON.parse(await readRequestBody(req, 32 * 1024) || '{}');
                const sceneName = String(body.sceneName || '').trim();
                const containerName = String(body.containerName || sceneName).trim();
                const sceneItemId = Number(body.sceneItemId);
                if (!sceneName || !Number.isFinite(sceneItemId)) throw new Error('Missing sceneName or sceneItemId');

                const browserSize = normalizeBrowserSize(body.browserSize);
                if (browserSize) {
                    const requestedSourceName = String(body.sourceName || '').trim();
                    const resolvedTarget = await resolveTarget(obsService, {
                        sceneName, containerName, sceneItemId,
                        ...(requestedSourceName ? { sourceName: requestedSourceName } : {})
                    });
                    const targetSourceName = String(resolvedTarget?.sourceName || '').trim();
                    if (!targetSourceName) throw new Error('Missing sourceName for browser resolution update');
                    await applyBrowserSize(targetSourceName, browserSize);
                }

                if (body.transform || typeof body.visible === 'boolean') {
                    let visibilityTransition = null, sourceUuid;
                    if (body.visibilityLayoutId && typeof body.visible === 'boolean') {
                        const layout = obsLayoutService.getState().layouts.find(candidate => candidate.id === body.visibilityLayoutId && candidate.sceneName === sceneName);
                        if (!layout) throw new Error('The selected visibility-animation layout is unavailable. Select a layout in Motion.');
                        const cache = new Map();
                        const target = await resolveTarget(obsService, { sceneName, containerName, sceneItemId, sourceName: body.sourceName }, cache);
                        const matches = layout.items.filter(saved => saved.sourceName === target.sourceName
                            && (saved.sceneItemId == null || (saved.sceneItemId === sceneItemId && (saved.containerName || sceneName) === containerName)));
                        if (matches.length !== 1) throw new Error('The selected layout does not identify this exact layer unambiguously.');
                        const saved = matches[0];
                        if (saved.sceneItemId == null) {
                            const identity = await resolveTarget(obsService, { ...saved, sceneName }, cache);
                            if (identity.sceneItemId !== sceneItemId || (saved.containerName || sceneName) !== containerName) throw new Error('The saved animation targets another layer.');
                        }
                        visibilityTransition = saved.itemTransition;
                        if (![visibilityTransition?.showKind, visibilityTransition?.hideKind].includes('canvas_slide')) throw new Error('This layout no longer has canvas-edge animations for the layer. Refresh its Motion settings.');
                        if (containerName !== sceneName) throw new Error('Canvas-edge slides require a top-level item. Animate the group itself or select the nested scene.');
                        sourceUuid = target.sourceUuid;
                        if (!sourceUuid) throw new Error('Canvas-edge slides require stable OBS source UUIDs.');
                        const capability = await obsLayoutService.getItemFadeCapability({ checkHelper: true });
                        if (!capability.available) throw new Error(`Canvas-edge animations require the updated OBS Lua helper. ${capability.reason}`);
                    }
                    const result = await animateTransforms([{
                        sceneName, containerName, sceneItemId, sourceName: body.sourceName,
                        sourceUuid, visibilityTransition,
                        to: writableTransform(body.transform),
                        targetVisible: body.visible
                    }], { durationMs: 0, transitionType: visibilityTransition ? 'move' : 'cut', itemLocal: true });
                    if (result.cancelled) {
                        sendError(res, 'This OBS edit was superseded by another operation; it was not fully applied.', 409);
                        return true;
                    }
                }
                if (typeof body.locked === 'boolean') {
                    await obsService.callRequest('SetSceneItemLocked', {
                        sceneName: containerName,
                        sceneItemId,
                        sceneItemLocked: body.locked
                    });
                }
                if (Number.isInteger(body.sceneItemIndex) && body.sceneItemIndex >= 0) {
                    await obsService.callRequest('SetSceneItemIndex', {
                        sceneName: containerName,
                        sceneItemId,
                        sceneItemIndex: body.sceneItemIndex
                    });
                }
                sendJson(res, { ok: true });
                return true;
            }

            // POST /api/obs-layout/aspect/attach — attach StreamPulse Aspect filter upstream of Border
            if (pathname === '/api/obs-layout/aspect/attach' && req.method === 'POST') {
                if (!isLoopbackRequest(req)) {
                    sendJson(res, { error: 'Attaching OBS filters requires a local loopback connection or admin token.', code: 'ADMIN_AUTH_REQUIRED' }, 403);
                    return true;
                }
                if (!isObsReady()) {
                    sendError(res, 'OBS WebSocket is not connected', 503);
                    return true;
                }
                const body = JSON.parse(await readRequestBody(req, 16 * 1024) || '{}');
                const sourceName = String(body.sourceName || '').trim();
                if (!sourceName) throw new Error('Missing sourceName');
                const fl = await obsService.callRequest('GetSourceFilterList', { sourceName });
                const filters = Array.isArray(fl?.filters) ? fl.filters : [];
                let existing = filters.find(f => f.filterKind === 'streampulse_aspect_filter' || f.filterName === 'StreamPulse Aspect');
                if (!existing) {
                    await obsService.callRequest('CreateSourceFilter', {
                        sourceName,
                        filterName: 'StreamPulse Aspect',
                        filterKind: 'streampulse_aspect_filter',
                        filterSettings: { sync_revision: Date.now() }
                    });
                    existing = { filterName: 'StreamPulse Aspect' };
                }
                // Place Aspect filter ABOVE StreamPulse Border so borders always wrap the cropped shape
                const borderIdx = filters.findIndex(f => f.filterKind === 'streampulse_border_filter' || f.filterName === 'StreamPulse Border');
                if (borderIdx >= 0) {
                    await obsService.callRequest('SetSourceFilterIndex', {
                        sourceName,
                        filterName: existing.filterName,
                        filterIndex: Math.max(0, borderIdx)
                    }).catch(() => {});
                }
                sendJson(res, { ok: true, sourceName, filterName: existing.filterName });
                return true;
            }

            // GET|POST /api/obs-layout/aspect — set or cycle aspect ratio + animate anchored OBS transforms
            if (pathname === '/api/obs-layout/aspect' && (req.method === 'GET' || req.method === 'POST')) {
                const body = req.method === 'POST' ? JSON.parse(await readRequestBody(req, 32 * 1024) || '{}') : {};
                const requestedSource = String(url.searchParams.get('source') ?? body.sourceName ?? body.source ?? '').trim();
                if (!requestedSource) throw new Error('Missing sourceName');
                const readItems = sceneItemReader();
                const aspectWrappers = await resolveFrameWrappers(requestedSource, readItems);
                const aspectTargets = aspectWrappers.length ? aspectWrappers : [requestedSource];
                const aspectSaveOnly = body.saveOnly === true || url.searchParams.get('saveOnly') === '1';
                const aspectMatches = new Map();
                if (isObsReady() && !aspectSaveOnly) {
                    const sceneFilter = String(url.searchParams.get('scene') ?? body.sceneName ?? '').trim();
                    for (const target of aspectTargets) {
                        const matches = await findSourceItemsAcrossScenes(target, sceneFilter, readItems);
                        aspectMatches.set(target, matches);
                        if (body.replaceCrop !== true && url.searchParams.get('replaceCrop') !== '1') {
                            await assertNoNativeCrop(target, sceneFilter, 'This item has a native OBS crop. Applying Aspect replaces that crop; explicitly confirm replaceCrop to continue.', readItems, matches);
                        }
                    }
                }
                if (aspectWrappers.length) await migrateSlotFraming(requestedSource, aspectWrappers);
                const aspectResults = [];
                for (const sourceName of aspectTargets) {
                const action = String(url.searchParams.get('action') ?? body.action ?? 'set');
                const curCfg = obsLayoutService.getState().sources?.[sourceName] || { ratio: 'native' };
                let ratio = url.searchParams.get('ratio') ?? body.ratio ?? curCfg.ratio;
                if (action === 'cycle') {
                    const idx = CYCLE_ORDER.indexOf(curCfg.ratio || 'native');
                    ratio = CYCLE_ORDER[(idx + 1) % CYCLE_ORDER.length];
                }
                const patch = {
                    ratio,
                    ...(url.searchParams.has('customW') || body.customW !== undefined ? { customW: Number(url.searchParams.get('customW') ?? body.customW) } : {}),
                    ...(url.searchParams.has('customH') || body.customH !== undefined ? { customH: Number(url.searchParams.get('customH') ?? body.customH) } : {}),
                    ...(url.searchParams.has('cropLeft') || body.cropLeft !== undefined ? { cropLeft: Number(url.searchParams.get('cropLeft') ?? body.cropLeft) } : {}),
                    ...(url.searchParams.has('cropRight') || body.cropRight !== undefined ? { cropRight: Number(url.searchParams.get('cropRight') ?? body.cropRight) } : {}),
                    ...(url.searchParams.has('cropTop') || body.cropTop !== undefined ? { cropTop: Number(url.searchParams.get('cropTop') ?? body.cropTop) } : {}),
                    ...(url.searchParams.has('cropBottom') || body.cropBottom !== undefined ? { cropBottom: Number(url.searchParams.get('cropBottom') ?? body.cropBottom) } : {}),
                    ...(url.searchParams.has('rotation') || body.rotation !== undefined ? { rotation: Number(url.searchParams.get('rotation') ?? body.rotation) } : {}),
                    ...(url.searchParams.has('flipH') || body.flipH !== undefined ? { flipH: url.searchParams.has('flipH') ? (url.searchParams.get('flipH') === '1' || url.searchParams.get('flipH') === 'true') : Boolean(body.flipH) } : {}),
                    ...(url.searchParams.has('flipV') || body.flipV !== undefined ? { flipV: url.searchParams.has('flipV') ? (url.searchParams.get('flipV') === '1' || url.searchParams.get('flipV') === 'true') : Boolean(body.flipV) } : {}),
                    ...(url.searchParams.has('panX') || body.panX !== undefined ? { panX: Number(url.searchParams.get('panX') ?? body.panX) } : {}),
                    ...(url.searchParams.has('panY') || body.panY !== undefined ? { panY: Number(url.searchParams.get('panY') ?? body.panY) } : {}),
                    ...(url.searchParams.has('zoom') || body.zoom !== undefined ? { zoom: Number(url.searchParams.get('zoom') ?? body.zoom) } : {}),
                    ...(url.searchParams.has('resizeMode') || body.resizeMode !== undefined ? { resizeMode: url.searchParams.get('resizeMode') ?? body.resizeMode } : {}),
                    ...(url.searchParams.has('anchor') || body.anchor !== undefined ? { anchor: url.searchParams.get('anchor') ?? body.anchor } : {}),
                    ...(url.searchParams.has('durationMs') || body.durationMs !== undefined ? { durationMs: Number(url.searchParams.get('durationMs') ?? body.durationMs) } : {})
                };
                if (ratio === 'custom') {
                    const width = Number(patch.customW ?? curCfg.customW ?? 16);
                    const height = Number(patch.customH ?? curCfg.customH ?? 9);
                    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || width > 8192
                        || height < 1 || height > 8192 || width / height < 0.1) {
                        throw Object.assign(new Error('Custom width and height must be 1–8192, with width / height at least 0.1.'), { statusCode: 400 });
                    }
                }

                const transitionType = String(url.searchParams.get('transitionType') ?? body.transitionType ?? 'move');
                const pathType = String(url.searchParams.get('pathType') ?? body.pathType ?? 'direct');
                const easing = String(url.searchParams.get('easing') ?? body.easing ?? 'ease-in-out');
                const saveOnly = aspectSaveOnly;
                const prevFilterInfo = !saveOnly && isObsReady() ? await inspectSourceFilters(sourceName) : { hasAspectFilter: false };
                const hadAspectFilter = Boolean(prevFilterInfo.hasAspectFilter);
                const nextResizeMode = patch.resizeMode ?? curCfg.resizeMode;
                if (!saveOnly && isObsReady() && nextResizeMode === 'fit-slot') {
                    // Same as framing recall: fix the box before the aspect changes the content.
                    const slotScenes = new Set((obsLayoutService.getState().sourceSlots || []).map(s => s.slotScene));
                    const matches = aspectMatches.get(sourceName) || [];
                    const boxEntries = [];
                    for (const { sceneName, containerName, item } of matches) {
                        if (slotScenes.has(sceneName)) continue;
                        const tx = (await obsService.callRequest('GetSceneItemTransform', { sceneName: containerName, sceneItemId: item.sceneItemId }))?.sceneItemTransform;
                        if (!tx) continue;
                        const { patch: boxPatch } = computeAnchoredTransform(tx, 1, 1, { resizeMode: 'fit-slot', anchor: patch.anchor ?? curCfg.anchor ?? 'c' });
                        boxEntries.push({ sceneName, containerName, sceneItemId: item.sceneItemId, sourceName, from: tx, to: boxPatch });
                    }
                    if (boxEntries.length) await animateTransforms(boxEntries, { durationMs: 0, transitionType: 'move', pathType: 'direct' });
                }
                const saved = obsLayoutService.setSourceAspect(sourceName, patch);
                let aspectMode = 'saved-only';
                let filterAttached = false;
                let hasBorderFilter = false;
                if (!saveOnly && isObsReady()) {
                    const fState = await ensureAndPokeAspectFilter(sourceName);
                    filterAttached = fState.attached;
                    hasBorderFilter = fState.hasBorderFilter;
                    aspectMode = filterAttached ? 'gpu-filter' : 'native-crop';

                    const borderManifest = hasBorderFilter && obsBordersService ? obsBordersService.syncResolvedManifest() : null;
                    const slotSceneNames = new Set((obsLayoutService.getState().sourceSlots || []).map(s => s.slotScene));
                    const matches = aspectMatches.get(sourceName) || [];
                    const animEntries = [];
                    for (const { sceneName: sc, containerName, item: it } of matches) {
                        try {
                            if (slotSceneNames.has(sc)) continue;
                            const txRes = await obsService.callRequest('GetSceneItemTransform', { sceneName: containerName, sceneItemId: it.sceneItemId });
                            const curTx = txRes?.sceneItemTransform;
                            if (!curTx) continue;
                            let borderPad = 0;
                            let curBaseW = curTx.sourceWidth || 1920;
                            let curBaseH = curTx.sourceHeight || 1080;
                            if (hasBorderFilter && obsBordersService && borderManifest) {
                                const prof = obsBordersService.resolveManifestProfileForSource(borderManifest, sourceName, sc);
                                const bRects = prof ? computeBorderScreenRects(curTx, prof) : null;
                                if (bRects) {
                                    borderPad = bRects.pad;
                                    curBaseW = bRects.baseW;
                                    curBaseH = bRects.baseH;
                                }
                            }
                            const origDims = resolveNativeSourceDims(sourceName, curBaseW, curBaseH, curCfg, hadAspectFilter);
                            let anchored;
                            if (filterAttached) {
                                const crop = computeAspectCrop(origDims.w, origDims.h, saved.aspect);
                                anchored = computeAnchoredTransform(curTx, crop.outW + borderPad * 2, crop.outH + borderPad * 2, {
                                    resizeMode: saved.aspect.resizeMode,
                                    anchor: saved.aspect.anchor
                                });
                                anchored.patch.cropLeft = 0;
                                anchored.patch.cropRight = 0;
                                anchored.patch.cropTop = 0;
                                anchored.patch.cropBottom = 0;
                            } else {
                                const nativeCrop = computeNativeObsCropPatch(curTx.sourceWidth || 1920, curTx.sourceHeight || 1080, saved.aspect, borderPad);
                                anchored = computeAnchoredTransform(curTx, nativeCrop.effW, nativeCrop.effH, {
                                    resizeMode: saved.aspect.resizeMode,
                                    anchor: saved.aspect.anchor
                                });
                                anchored.patch.cropLeft = nativeCrop.cropLeft;
                                anchored.patch.cropRight = nativeCrop.cropRight;
                                anchored.patch.cropTop = nativeCrop.cropTop;
                                anchored.patch.cropBottom = nativeCrop.cropBottom;
                            }
                            animEntries.push({
                                sceneName: sc,
                                containerName,
                                sceneItemId: it.sceneItemId,
                                sourceName,
                                from: curTx,
                                to: anchored.patch
                            });
                        } catch { /* ignore */ }
                    }
                    await animateTransforms(animEntries, {
                        durationMs: saved.aspect.durationMs,
                        transitionType,
                        pathType,
                        easing
                    });
                }

                aspectResults.push({ mode: aspectMode, filterAttached, hasBorderFilter, ...saved });
                }
                sendJson(res, {
                    ok: true,
                    ...aspectResults[0],
                    ...(aspectWrappers.length ? { redirectedFrom: requestedSource, targets: aspectResults.map(r => ({ sourceName: r.sourceName, mode: r.mode, aspect: r.aspect })) } : {}),
                    state: obsLayoutService.getState()
                });
                return true;
            }

            // GET|POST /api/obs-layout/framing-presets — list or save global / per-source framing & TATE presets
            if (pathname === '/api/obs-layout/framing-presets' && req.method === 'GET') {
                const filterSource = String(url.searchParams.get('source') ?? url.searchParams.get('sourceName') ?? '').trim();
                const all = obsLayoutService.getState().framingPresets || [];
                const framingPresets = filterSource ? all.filter(p => !p.sourceName || p.sourceName === filterSource) : all;
                sendJson(res, { framingPresets });
                return true;
            }
            if (pathname === '/api/obs-layout/framing-presets' && req.method === 'POST') {
                const body = JSON.parse(await readRequestBody(req, 32 * 1024) || '{}');
                const saved = obsLayoutService.saveFramingPreset(body, body.id || '');
                sendJson(res, { ok: true, ...saved });
                return true;
            }
            const delFpMatch = pathname.match(/^\/api\/obs-layout\/framing-presets\/([a-z0-9_-]{1,60})$/i);
            if (delFpMatch && req.method === 'DELETE') {
                sendJson(res, { ok: true, state: obsLayoutService.deleteFramingPreset(delFpMatch[1]) });
                return true;
            }

            // GET|POST /api/obs-layout/framing-presets/apply — recall a framing preset on its default source or any target sourceName
            if (pathname === '/api/obs-layout/framing-presets/apply' && (req.method === 'GET' || req.method === 'POST')) {
                const body = req.method === 'POST' ? JSON.parse(await readRequestBody(req, 16 * 1024) || '{}') : {};
                const id = String(url.searchParams.get('id') ?? body.id ?? '').trim();
                const qSource = String(url.searchParams.get('source') ?? body.sourceName ?? body.source ?? '').trim();
                const qName = String(url.searchParams.get('name') ?? body.name ?? '').trim();
                const allPresets = obsLayoutService.getState().framingPresets || [];
                const preset = id
                    ? allPresets.find(p => p.id === id)
                    : (allPresets.find(p => (!qSource || !p.sourceName || p.sourceName === qSource) && p.name.toLowerCase() === qName.toLowerCase())
                        || allPresets.find(p => p.name.toLowerCase() === qName.toLowerCase()));
                if (!preset) {
                    sendError(res, 'Framing preset not found', 404);
                    return true;
                }
                const requestedTarget = qSource || preset.sourceName;
                if (!requestedTarget) {
                    sendError(res, 'Specify a target sourceName to apply this global framing preset', 400);
                    return true;
                }
                const presetWrappers = await resolveFrameWrappers(requestedTarget);
                const presetTargets = presetWrappers.length ? presetWrappers : [requestedTarget];
                if (isObsReady() && body.replaceCrop !== true && url.searchParams.get('replaceCrop') !== '1') {
                    for (const target of presetTargets) {
                        await assertNoNativeCrop(target, '', 'This item has a native OBS crop. Applying a framing preset replaces that crop; explicitly confirm replaceCrop to continue.');
                    }
                }
                if (presetWrappers.length) await migrateSlotFraming(requestedTarget, presetWrappers);
                const presetResults = [];
                for (const targetSource of presetTargets) {
                const unlock = await lockFraming(targetSource);
                try {
                const prevCfg = obsLayoutService.getState().sources?.[targetSource] || { ratio: 'native' };
                const durationMs = url.searchParams.has('durationMs') || body.durationMs !== undefined
                    ? Number(url.searchParams.get('durationMs') ?? body.durationMs)
                    : (preset.durationMs ?? prevCfg.durationMs);
                // A preset recalls its own resize mode and pin; the source's last-used values are only fallbacks.
                const resizeMode = url.searchParams.has('resizeMode') || body.resizeMode !== undefined
                    ? String(url.searchParams.get('resizeMode') ?? body.resizeMode)
                    : (preset.resizeMode || prevCfg.resizeMode || 'trim-edges');
                const anchor = url.searchParams.has('anchor') || body.anchor !== undefined
                    ? String(url.searchParams.get('anchor') ?? body.anchor)
                    : (preset.anchor || prevCfg.anchor || 'c');
                const patch = {
                    ratio: preset.ratio,
                    customW: preset.customW,
                    customH: preset.customH,
                    cropLeft: preset.cropLeft,
                    cropRight: preset.cropRight,
                    cropTop: preset.cropTop,
                    cropBottom: preset.cropBottom,
                    rotation: preset.rotation || 0,
                    flipH: Boolean(preset.flipH),
                    flipV: Boolean(preset.flipV),
                    panX: preset.panX,
                    panY: preset.panY,
                    zoom: preset.zoom,
                    resizeMode,
                    anchor,
                    durationMs
                };
                const prevFilterInfo = isObsReady() ? await inspectSourceFilters(targetSource) : { hasAspectFilter: false };
                const hadAspectFilter = Boolean(prevFilterInfo.hasAspectFilter);
                const targetItems = [];
                if (isObsReady()) {
                    const matches = await findSourceItemsAcrossScenes(targetSource);
                    for (const { sceneName: sc, containerName, item: it } of matches) {
                        const txRes = await obsService.callRequest('GetSceneItemTransform', { sceneName: containerName, sceneItemId: it.sceneItemId });
                        const curTx = txRes?.sceneItemTransform;
                        if (!curTx) throw new Error('OBS did not return a scene item transform');
                        if (body.replaceCrop !== true && url.searchParams.get('replaceCrop') !== '1'
                            && ['cropLeft', 'cropRight', 'cropTop', 'cropBottom'].some(key => Number(curTx[key]) > 0)) {
                            throw Object.assign(new Error('This item has a native OBS crop. Applying a framing preset replaces that crop; explicitly confirm replaceCrop to continue.'), { statusCode: 409 });
                        }
                        targetItems.push({ sceneName: sc, containerName, item: it, transform: curTx });
                    }
                }
                if (targetItems.length && hadAspectFilter && resizeMode !== 'fit-slot' && prevCfg.ratio && prevCfg.ratio !== 'native') {
                    try {
                        const dimensions = await obsLayoutService.getNativeFilterDimensions(targetSource, prevFilterInfo.aspectFilterName || 'StreamPulse Aspect');
                        nativeDimsBySource.set(targetSource, dimensions);
                    } catch (error) {
                        throw Object.assign(error, { statusCode: 503 });
                    }
                    for (const target of targetItems) {
                        const result = await obsService.callRequest('GetSceneItemTransform', { sceneName: target.containerName, sceneItemId: target.item.sceneItemId });
                        if (!result?.sceneItemTransform) throw new Error('OBS did not return a scene item transform');
                        target.transform = result.sceneItemTransform;
                        if (body.replaceCrop !== true && url.searchParams.get('replaceCrop') !== '1'
                            && ['cropLeft', 'cropRight', 'cropTop', 'cropBottom'].some(key => Number(target.transform[key]) > 0)) {
                            throw Object.assign(new Error('This item has a native OBS crop. Applying a framing preset replaces that crop; explicitly confirm replaceCrop to continue.'), { statusCode: 409 });
                        }
                    }
                }
                if (isObsReady() && resizeMode === 'fit-slot' && targetItems.length) {
                    // Lock each item's current on-screen rect as a native inner-bounds box before the
                    // aspect changes, so unbounded (scale-only) items never resize with their content.
                    const slotScenes = new Set((obsLayoutService.getState().sourceSlots || []).map(s => s.slotScene));
                    const boxEntries = [];
                    for (const target of targetItems) {
                        if (slotScenes.has(target.sceneName)) continue;
                        const { patch: boxPatch } = computeAnchoredTransform(target.transform, 1, 1, { resizeMode, anchor });
                        boxEntries.push({ sceneName: target.sceneName, containerName: target.containerName, sceneItemId: target.item.sceneItemId, sourceName: targetSource, from: target.transform, to: boxPatch });
                        target.transform = { ...target.transform, ...boxPatch };
                    }
                    if (boxEntries.length) await animateTransforms(boxEntries, { durationMs: 0, transitionType: 'move', pathType: 'direct' });
                }
                const saved = obsLayoutService.setSourceAspect(targetSource, patch);
                let mode = 'saved-only';
                let filterAttached = false;
                let hasBorderFilter = false;
                if (isObsReady()) {
                    const fState = await ensureAndPokeAspectFilter(targetSource);
                    filterAttached = fState.attached;
                    hasBorderFilter = fState.hasBorderFilter;
                    mode = filterAttached ? 'gpu-filter' : 'native-crop';
                    const borderManifest = hasBorderFilter && obsBordersService ? obsBordersService.syncResolvedManifest() : null;
                    const slotSceneNames = new Set((obsLayoutService.getState().sourceSlots || []).map(s => s.slotScene));
                    const animEntries = [];
                    for (const { sceneName: sc, containerName, item: it, transform: curTx } of targetItems) {
                        if (slotSceneNames.has(sc)) continue;
                        let borderPad = 0;
                        let curBaseW = curTx.sourceWidth || 1920;
                        let curBaseH = curTx.sourceHeight || 1080;
                        if (hasBorderFilter && obsBordersService && borderManifest) {
                            const prof = obsBordersService.resolveManifestProfileForSource(borderManifest, targetSource, sc);
                            const bRects = prof ? computeBorderScreenRects(curTx, prof) : null;
                            if (bRects) {
                                borderPad = bRects.pad;
                                curBaseW = bRects.baseW;
                                curBaseH = bRects.baseH;
                            }
                        }
                        const origDims = resolveNativeSourceDims(targetSource, curBaseW, curBaseH, prevCfg, hadAspectFilter);
                        let anchored;
                        if (filterAttached) {
                            const crop = computeAspectCrop(origDims.w, origDims.h, saved.aspect);
                            anchored = computeAnchoredTransform(curTx, crop.outW + borderPad * 2, crop.outH + borderPad * 2, {
                                resizeMode: saved.aspect.resizeMode,
                                anchor: saved.aspect.anchor
                            });
                            anchored.patch.cropLeft = 0;
                            anchored.patch.cropRight = 0;
                            anchored.patch.cropTop = 0;
                            anchored.patch.cropBottom = 0;
                        } else {
                            const nativeCrop = computeNativeObsCropPatch(curTx.sourceWidth || 1920, curTx.sourceHeight || 1080, saved.aspect, borderPad);
                            anchored = computeAnchoredTransform(curTx, nativeCrop.effW, nativeCrop.effH, {
                                resizeMode: saved.aspect.resizeMode,
                                anchor: saved.aspect.anchor
                            });
                            anchored.patch.cropLeft = nativeCrop.cropLeft;
                            anchored.patch.cropRight = nativeCrop.cropRight;
                            anchored.patch.cropTop = nativeCrop.cropTop;
                            anchored.patch.cropBottom = nativeCrop.cropBottom;
                        }
                        animEntries.push({ sceneName: sc, containerName, sceneItemId: it.sceneItemId, sourceName: targetSource, from: curTx, to: anchored.patch });
                    }
                    await animateTransforms(animEntries, { durationMs: saved.aspect.durationMs, transitionType: 'move', pathType: 'direct', easing: 'ease-in-out' });
                    if (filterAttached && animEntries.length && resizeMode !== 'fit-slot') await new Promise(resolve => setTimeout(resolve, 400));
                }
                presetResults.push({ targetSource, mode, filterAttached, hasBorderFilter, ...saved });
                } finally {
                    unlock();
                }
                }
                sendJson(res, {
                    ok: true,
                    preset,
                    ...presetResults[0],
                    ...(presetWrappers.length ? { redirectedFrom: requestedTarget, targets: presetResults.map(r => ({ sourceName: r.targetSource, mode: r.mode, aspect: r.aspect })) } : {}),
                    state: obsLayoutService.getState()
                });
                return true;
            }

            // GET|POST /api/obs-layout/auto-crop — detect asymmetric black bars from live OBS frame and trim inward via StreamPulse Aspect (or slot/placement fallback)
            if (pathname === '/api/obs-layout/auto-crop' && (req.method === 'GET' || req.method === 'POST')) {
                if (!isObsReady()) {
                    sendError(res, 'OBS WebSocket is not connected', 503);
                    return true;
                }
                const body = req.method === 'POST' ? JSON.parse(await readRequestBody(req, 16 * 1024) || '{}') : {};
                const layoutState = obsLayoutService.getState();
                const reqSlotId = String(url.searchParams.get('slotId') ?? body.slotId ?? '').trim();
                let sourceName = String(url.searchParams.get('source') ?? body.sourceName ?? body.source ?? '').trim();
                if (!sourceName && reqSlotId) {
                    const targetSlot = (layoutState.sourceSlots || []).find(s => s.id === reqSlotId);
                    if (!targetSlot) throw Object.assign(new Error(`Source slot "${reqSlotId}" not found`), { statusCode: 404 });
                    if (!targetSlot.selectedSource) throw Object.assign(new Error(`Source slot "${targetSlot.name}" has no active input to auto-crop`), { statusCode: 400 });
                    sourceName = targetSlot.slotScene;
                }
                if (!sourceName) throw new Error('Missing sourceName or slotId');
                const sceneName = String(url.searchParams.get('scene') ?? body.sceneName ?? '').trim();
                const rawSceneItemId = body.sceneItemId ?? url.searchParams.get('sceneItemId');
                const sceneItemId = rawSceneItemId !== undefined && rawSceneItemId !== null && rawSceneItemId !== '' && Number.isInteger(Number(rawSceneItemId))
                    ? Number(rawSceneItemId)
                    : null;
                const reqMode = String(url.searchParams.get('mode') ?? body.mode ?? 'auto').toLowerCase();
                const threshold = Number(url.searchParams.get('threshold') ?? body.threshold ?? 16);
                const margin = Number(url.searchParams.get('margin') ?? body.margin ?? 0);
                const evenPixels = (url.searchParams.get('evenPixels') ?? body.evenPixels) !== false && url.searchParams.get('evenPixels') !== '0';
                const dryRun = body.dryRun === true || url.searchParams.get('dryRun') === '1' || url.searchParams.get('dryRun') === 'true';
                const resetFirst = body.resetFirst === true || url.searchParams.get('resetFirst') === '1' || url.searchParams.get('resetFirst') === 'true';
                const savePresetName = String(url.searchParams.get('savePreset') ?? body.savePreset ?? '').trim();

                // Detect if sourceName is a Slot: scene or a reusable Frame: wrapper scene wrapping a Slot: scene
                const allSlots = layoutState.sourceSlots || [];
                const slotSceneNames = new Set(allSlots.map(s => s.slotScene));
                let effectiveSourceName = sourceName;
                let wrappedSlot = allSlots.find(s => s.slotScene === effectiveSourceName) || null;
                if (wrappedSlot && reqMode !== 'slot' && reqMode !== 'placement') {
                    const slotWrappers = await resolveFrameWrappers(effectiveSourceName);
                    if (slotWrappers.length) effectiveSourceName = slotWrappers[0];
                }
                if (!wrappedSlot && allSlots.length) {
                    const nested = await obsService.callRequest('GetSceneItemList', { sceneName: effectiveSourceName }).catch(error => {
                        if (isSceneScanFailure(error)) throw error;
                        return null;
                    });
                    const nestedItems = Array.isArray(nested?.sceneItems) ? nested.sceneItems : [];
                    if (nestedItems.length === 1) {
                        wrappedSlot = allSlots.find(s => s.slotScene === nestedItems[0].sourceName) || null;
                    }
                }
                if (wrappedSlot && !wrappedSlot.selectedSource) {
                    throw new Error(`Slot "${wrappedSlot.name}" is currently empty (${wrappedSlot.emptyMode === 'standby' ? 'Standby' : 'Hidden'}). Select an active input before auto-cropping.`);
                }
                const isFrameWrapper = Boolean(wrappedSlot && effectiveSourceName !== wrappedSlot.slotScene);

                // Inspect filters on effectiveSourceName first to determine whether StreamPulse Aspect GPU crop is available
                const srcFl = await obsService.callRequest('GetSourceFilterList', { sourceName: effectiveSourceName }).catch(() => ({ filters: [] }));
                const srcFilters = Array.isArray(srcFl?.filters) ? srcFl.filters : [];
                const srcHadAspectFilter = srcFilters.some(f => (f.filterKind === 'streampulse_aspect_filter' || f.filterName === 'StreamPulse Aspect') && f.filterEnabled !== false);
                let srcAspectAttached = srcHadAspectFilter;
                if (!dryRun && reqMode !== 'slot' && reqMode !== 'placement' && !srcAspectAttached) {
                    const fState = await ensureAndPokeAspectFilter(effectiveSourceName);
                    srcAspectAttached = Boolean(fState.attached);
                }

                // For Frame:/Slot: wrappers:
                // - If GPU Aspect is available (or requested), keep crop target on Frame:/Slot: itself so StreamPulse Border hugs the trimmed shape
                //   without Slot's Fill mode zooming the inner source back up. On a Frame: wrapper, scan the unbordered upstream Slot: scene directly!
                // - If Aspect Lua is not loaded (or mode === 'slot'), unwrap to slot.selectedSource and update slot framing cleanly.
                const useSlotFallback = Boolean(wrappedSlot && (reqMode === 'slot' || (!srcAspectAttached && reqMode !== 'gpu' && reqMode !== 'placement')));
                const targetSourceName = useSlotFallback ? wrappedSlot.selectedSource : effectiveSourceName;
                const scanUpstreamSlot = Boolean(isFrameWrapper && !useSlotFallback);
                const screenshotSourceName = scanUpstreamSlot ? wrappedSlot.slotScene : targetSourceName;

                const fl = targetSourceName === effectiveSourceName
                    ? { filters: srcFilters }
                    : await obsService.callRequest('GetSourceFilterList', { sourceName: targetSourceName }).catch(() => ({ filters: [] }));
                const filters = Array.isArray(fl?.filters) ? fl.filters : [];
                const hadAspectFilter = targetSourceName === effectiveSourceName
                    ? srcHadAspectFilter
                    : filters.some(f => (f.filterKind === 'streampulse_aspect_filter' || f.filterName === 'StreamPulse Aspect') && f.filterEnabled !== false);
                const borderFilter = filters.find(f => (f.filterKind === 'streampulse_border_filter' || f.filterName === 'StreamPulse Border') && f.filterEnabled !== false);
                const hasBorderFilter = Boolean(borderFilter);

                const matchedItems = [];
                const lookupScenes = useSlotFallback
                    ? [wrappedSlot.slotScene]
                    : sceneName
                        ? [sceneName]
                        : ((await obsService.callRequest('GetSceneList').catch(() => ({ scenes: [] })))?.scenes || []).map(s => s.sceneName);
                for (const sc of lookupScenes.slice(0, 30)) {
                    if (!useSlotFallback && slotSceneNames.has(sc)) continue;
                    const il = await obsService.callRequest('GetSceneItemList', { sceneName: sc }).catch(error => {
                        if (isSceneScanFailure(error)) throw error;
                        return { sceneItems: [] };
                    });
                    for (const found of (il?.sceneItems || [])) {
                        if (found.sourceName !== targetSourceName) continue;
                        if (!useSlotFallback && sceneItemId != null && found.sceneItemId !== sceneItemId) continue;
                        const tx = found.sceneItemTransform || (await obsService.callRequest('GetSceneItemTransform', { sceneName: sc, sceneItemId: found.sceneItemId }).catch(() => null))?.sceneItemTransform;
                        if (tx && Number(tx.sourceWidth) > 0 && Number(tx.sourceHeight) > 0) {
                            matchedItems.push({ sceneName: sc, sceneItemId: found.sceneItemId, transform: tx });
                        }
                    }
                }
                const matchedItemTx = matchedItems[0] || null;

                // Resolve StreamPulse Border pad & inward stroke/glow/icon reach on targetSourceName
                let borderPad = 0;
                let innerInset = 0;
                let cornerRadius = 0;
                let unpaddedW = Number(matchedItemTx?.transform?.sourceWidth) || 0;
                let unpaddedH = Number(matchedItemTx?.transform?.sourceHeight) || 0;
                const borderManifest = hasBorderFilter && obsBordersService ? obsBordersService.syncResolvedManifest() : null;
                const resolveProfileForScene = (sc) => {
                    if (!hasBorderFilter || !borderManifest) return null;
                    let prof = obsBordersService
                        ? obsBordersService.resolveManifestProfileForSource(borderManifest, targetSourceName, sc)
                        : null;
                    if (!prof && borderManifest.profiles) {
                        const manualPid = String(borderFilter?.filterSettings?.profile_id || '').trim();
                        if (manualPid && manualPid !== 'auto' && borderManifest.profiles[manualPid]) {
                            prof = borderManifest.profiles[manualPid];
                        }
                    }
                    return prof;
                };
                const resolveBorderMetrics = (tx) => {
                    borderPad = 0;
                    innerInset = 0;
                    cornerRadius = 0;
                    unpaddedW = Number(tx?.sourceWidth) || 0;
                    unpaddedH = Number(tx?.sourceHeight) || 0;
                    if (!hasBorderFilter) return;
                    const prof = resolveProfileForScene(matchedItemTx?.sceneName || sceneName);
                    if (prof) {
                        const bRects = tx ? computeBorderScreenRects(tx, prof) : null;
                        if (bRects) {
                            borderPad = bRects.pad;
                            unpaddedW = bRects.baseW;
                            unpaddedH = bRects.baseH;
                        } else {
                            const rawP = String(prof.placement || 'outside').toLowerCase();
                            borderPad = (rawP === 'inside' || rawP === 'inset') ? 0 : Math.ceil(Number(prof.pad) || 0);
                            if (unpaddedW > borderPad * 2) unpaddedW -= borderPad * 2;
                            if (unpaddedH > borderPad * 2) unpaddedH -= borderPad * 2;
                        }
                        const txScale = tx ? computeSceneItemScale(tx) : 1;
                        const insetInfo = computeBorderAutoCropInset(prof, unpaddedW || 1920, unpaddedH || 1080, txScale);
                        innerInset = insetInfo.innerInset;
                        cornerRadius = insetInfo.cornerRadius;
                    } else {
                        innerInset = 48;
                    }
                };
                resolveBorderMetrics(matchedItemTx?.transform || null);

                const existingAspect = layoutState.sources?.[targetSourceName] || { ratio: 'native', cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 };
                let additiveBase = { cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 };

                // When scanning the upstream Slot: scene of a Frame:, it is always full uncropped & unbordered (no reset needed!)
                const hasExistingTrim = Boolean(
                    existingAspect.cropLeft || existingAspect.cropRight || existingAspect.cropTop || existingAspect.cropBottom
                    || (existingAspect.ratio && existingAspect.ratio !== 'native')
                    || (Number(existingAspect.zoom) && Number(existingAspect.zoom) !== 1)
                );
                if (!scanUpstreamSlot && hadAspectFilter && !dryRun && resetFirst && hasExistingTrim) {
                    obsLayoutService.setSourceAspect(targetSourceName, {
                        ratio: 'native', zoom: 1, panX: 0, panY: 0,
                        cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0, durationMs: 0
                    });
                    await ensureAndPokeAspectFilter(targetSourceName);
                    await new Promise(r => setTimeout(r, 80));
                    for (const entry of matchedItems) {
                        const refreshed = await obsService.callRequest('GetSceneItemTransform', {
                            sceneName: entry.sceneName,
                            sceneItemId: entry.sceneItemId
                        }).catch(() => null);
                        if (refreshed?.sceneItemTransform) entry.transform = refreshed.sceneItemTransform;
                    }
                    resolveBorderMetrics(matchedItemTx?.transform || null);
                } else if (!scanUpstreamSlot && hadAspectFilter && !resetFirst) {
                    additiveBase = {
                        cropLeft: Number(existingAspect.cropLeft) || 0,
                        cropRight: Number(existingAspect.cropRight) || 0,
                        cropTop: Number(existingAspect.cropTop) || 0,
                        cropBottom: Number(existingAspect.cropBottom) || 0
                    };
                }

                const shot = await obsService.callRequest('GetSourceScreenshot', {
                    sourceName: screenshotSourceName,
                    imageFormat: 'png',
                    imageWidth: 960
                });
                if (!shot?.imageData) {
                    throw new Error(`OBS did not return a screenshot for "${screenshotSourceName}"`);
                }

                let measureW = unpaddedW;
                let measureH = unpaddedH;
                if (scanUpstreamSlot) {
                    let canvasW = unpaddedW;
                    let canvasH = unpaddedH;
                    if (!canvasW || !canvasH) {
                        const video = await obsService.callRequest('GetVideoSettings').catch(() => null);
                        canvasW = Number(video?.baseWidth) || Number(wrappedSlot.width) || 1920;
                        canvasH = Number(video?.baseHeight) || Number(wrappedSlot.height) || 1080;
                    }
                    measureW = canvasW;
                    measureH = canvasH;
                }

                const detected = detectBlackBars(shot.imageData, {
                    sourceWidth: measureW,
                    sourceHeight: measureH,
                    borderPad: scanUpstreamSlot ? 0 : borderPad,
                    innerInset: scanUpstreamSlot ? 0 : innerInset,
                    cornerRadius: scanUpstreamSlot ? 0 : cornerRadius,
                    threshold,
                    margin,
                    evenPixels
                });

                // Unmap detected output bars back to pre-rotation/pre-flip source pixels when GPU filter already rotated/flipped the scanned image
                const rotSteps = (!scanUpstreamSlot && hadAspectFilter)
                    ? (((Math.round((Number(existingAspect.rotation) || 0) / 90) % 4) + 4) % 4)
                    : 0;
                const activeFlipH = Boolean(!scanUpstreamSlot && hadAspectFilter && existingAspect.flipH);
                const activeFlipV = Boolean(!scanUpstreamSlot && hadAspectFilter && existingAspect.flipV);
                const l1 = activeFlipH ? detected.cropRight : detected.cropLeft;
                const r1 = activeFlipH ? detected.cropLeft : detected.cropRight;
                const t1 = activeFlipV ? detected.cropBottom : detected.cropTop;
                const b1 = activeFlipV ? detected.cropTop : detected.cropBottom;
                let mappedDetected;
                if (rotSteps === 1) {
                    mappedDetected = { cropLeft: t1, cropRight: b1, cropTop: r1, cropBottom: l1 };
                } else if (rotSteps === 2) {
                    mappedDetected = { cropLeft: r1, cropRight: l1, cropTop: b1, cropBottom: t1 };
                } else if (rotSteps === 3) {
                    mappedDetected = { cropLeft: b1, cropRight: t1, cropTop: l1, cropBottom: r1 };
                } else {
                    mappedDetected = { cropLeft: l1, cropRight: r1, cropTop: t1, cropBottom: b1 };
                }

                const finalCrop = {
                    cropLeft: additiveBase.cropLeft + mappedDetected.cropLeft,
                    cropRight: additiveBase.cropRight + mappedDetected.cropRight,
                    cropTop: additiveBase.cropTop + mappedDetected.cropTop,
                    cropBottom: additiveBase.cropBottom + mappedDetected.cropBottom
                };
                const rawMeasuredW = measureW || detected.sourceWidth;
                const rawMeasuredH = measureH || detected.sourceHeight;
                const preRotVisibleW = (rotSteps === 1 || rotSteps === 3) ? rawMeasuredH : rawMeasuredW;
                const preRotVisibleH = (rotSteps === 1 || rotSteps === 3) ? rawMeasuredW : rawMeasuredH;
                const totalW = preRotVisibleW + additiveBase.cropLeft + additiveBase.cropRight;
                const totalH = preRotVisibleH + additiveBase.cropTop + additiveBase.cropBottom;
                const activeWidth = Math.max(2, totalW - finalCrop.cropLeft - finalCrop.cropRight);
                const activeHeight = Math.max(2, totalH - finalCrop.cropTop - finalCrop.cropBottom);
                if (targetSourceName && totalW >= 2 && totalH >= 2) {
                    nativeDimsBySource.set(targetSourceName, { w: totalW, h: totalH });
                }

                let filterAttached = Boolean(targetSourceName === effectiveSourceName ? srcAspectAttached : hadAspectFilter);
                let effectiveMode;
                if (dryRun) {
                    effectiveMode = reqMode === 'gpu' ? 'gpu'
                        : reqMode === 'placement' ? 'placement'
                            : reqMode === 'slot' ? 'slot'
                                : (filterAttached ? 'gpu' : (useSlotFallback ? 'slot' : 'placement'));
                } else if (useSlotFallback) {
                    effectiveMode = 'slot';
                } else if (reqMode === 'placement') {
                    effectiveMode = 'placement';
                } else {
                    effectiveMode = (filterAttached || reqMode === 'gpu') ? 'gpu' : 'placement';
                }

                let appliedAspect = null;
                let savedPreset = null;
                let nextState = obsLayoutService.getState();
                const effectiveResizeMode = existingAspect.resizeMode || 'trim-edges';

                if (!dryRun && effectiveMode === 'gpu') {
                    if (effectiveResizeMode === 'fit-slot' && matchedItems.length) {
                        const boxEntries = [];
                        for (const entry of matchedItems) {
                            const { patch: boxPatch } = computeAnchoredTransform(entry.transform, 1, 1, {
                                resizeMode: 'fit-slot',
                                anchor: existingAspect.anchor || 'c'
                            });
                            boxEntries.push({ sceneName: entry.sceneName, sceneItemId: entry.sceneItemId, sourceName: targetSourceName, from: entry.transform, to: boxPatch });
                            entry.transform = { ...entry.transform, ...boxPatch };
                        }
                        if (boxEntries.length) await animateTransforms(boxEntries, { durationMs: 0, transitionType: 'move', pathType: 'direct' });
                    }
                    const saved = obsLayoutService.setSourceAspect(targetSourceName, {
                        ratio: 'native',
                        ...finalCrop,
                        panX: 0,
                        panY: 0,
                        zoom: 1,
                        resizeMode: effectiveResizeMode,
                        durationMs: body.durationMs !== undefined ? Number(body.durationMs) : (existingAspect.durationMs ?? 250)
                    });
                    appliedAspect = saved.aspect;
                    nextState = saved.state;
                    await ensureAndPokeAspectFilter(targetSourceName);
                    if (matchedItems.length) {
                        const crop = computeAspectCrop(totalW, totalH, saved.aspect);
                        const animEntries = matchedItems.map(entry => {
                            let itemPad = borderPad;
                            if (hasBorderFilter) {
                                const prof = resolveProfileForScene(entry.sceneName);
                                const bRects = prof ? computeBorderScreenRects(entry.transform, prof) : null;
                                if (bRects) itemPad = bRects.pad;
                            }
                            const anchored = computeAnchoredTransform(entry.transform, crop.outW + itemPad * 2, crop.outH + itemPad * 2, {
                                resizeMode: saved.aspect.resizeMode,
                                anchor: saved.aspect.anchor
                            });
                            anchored.patch.cropLeft = 0;
                            anchored.patch.cropRight = 0;
                            anchored.patch.cropTop = 0;
                            anchored.patch.cropBottom = 0;
                            return {
                                sceneName: entry.sceneName,
                                sceneItemId: entry.sceneItemId,
                                sourceName: targetSourceName,
                                from: entry.transform,
                                to: anchored.patch
                            };
                        });
                        await animateTransforms(animEntries, { durationMs: saved.aspect.durationMs, transitionType: 'move', pathType: 'direct', easing: 'ease-in-out' });
                    }
                } else if (!dryRun && effectiveMode === 'slot' && wrappedSlot) {
                    const updatedSources = wrappedSlot.sources.map(s => (
                        s.sourceName === targetSourceName ? { ...s, ...finalCrop } : s
                    ));
                    const slotRes = obsLayoutService.saveSourceSlot({ ...wrappedSlot, sources: updatedSources }, wrappedSlot.id);
                    nextState = slotRes.state;
                    const updatedSrc = slotRes.sourceSlot.sources.find(s => s.sourceName === targetSourceName);
                    if (matchedItemTx && updatedSrc) {
                        await obsService.callRequest('SetSceneItemTransform', {
                            sceneName: wrappedSlot.slotScene,
                            sceneItemId: matchedItemTx.sceneItemId,
                            sceneItemTransform: slotTransform(slotRes.sourceSlot, updatedSrc)
                        });
                    }
                } else if (!dryRun && effectiveMode === 'placement' && matchedItemTx) {
                    const effW = Math.max(2, (Number(matchedItemTx.transform.sourceWidth) || totalW) - finalCrop.cropLeft - finalCrop.cropRight);
                    const effH = Math.max(2, (Number(matchedItemTx.transform.sourceHeight) || totalH) - finalCrop.cropTop - finalCrop.cropBottom);
                    const anchored = computeAnchoredTransform(matchedItemTx.transform, effW, effH, {
                        resizeMode: 'trim-edges',
                        anchor: existingAspect.anchor || 'c'
                    });
                    await obsService.callRequest('SetSceneItemTransform', {
                        sceneName: matchedItemTx.sceneName,
                        sceneItemId: matchedItemTx.sceneItemId,
                        sceneItemTransform: { ...anchored.patch, ...finalCrop }
                    });
                }

                if (savePresetName) {
                    const presetRes = obsLayoutService.saveFramingPreset({
                        sourceName: targetSourceName,
                        name: savePresetName,
                        ratio: 'native',
                        ...finalCrop,
                        rotation: existingAspect.rotation || 0,
                        flipH: Boolean(existingAspect.flipH),
                        flipV: Boolean(existingAspect.flipV),
                        panX: 0,
                        panY: 0,
                        zoom: 1,
                        resizeMode: effectiveResizeMode
                    });
                    savedPreset = presetRes.preset;
                    nextState = presetRes.state;
                }

                sendJson(res, {
                    ok: true,
                    sourceName,
                    resolvedSourceName: targetSourceName,
                    scannedSourceName: screenshotSourceName,
                    slotId: wrappedSlot ? wrappedSlot.id : null,
                    slotName: wrappedSlot ? wrappedSlot.name : null,
                    mode: effectiveMode,
                    dryRun,
                    filterAttached,
                    hasBorderFilter,
                    borderPad,
                    innerInset,
                    ...finalCrop,
                    activeWidth,
                    activeHeight,
                    sourceWidth: totalW,
                    sourceHeight: totalH,
                    detectedBars: (finalCrop.cropLeft + finalCrop.cropRight + finalCrop.cropTop + finalCrop.cropBottom) > 0,
                    aspect: appliedAspect,
                    preset: savedPreset,
                    state: nextState
                });
                return true;
            }

            // GET /api/obs-layout/transition-kinds — list installed OBS transition kinds
            if (pathname === '/api/obs-layout/transition-kinds' && req.method === 'GET') {
                const defaults = ['fade_transition', 'slide_transition', 'swipe_transition', 'fade_to_color_transition', 'wipe_transition', 'cut_transition'];
                if (!isObsReady()) {
                    sendJson(res, { kinds: defaults, fromObs: false });
                    return true;
                }
                const tk = await obsService.callRequest('GetTransitionKindList').catch(() => null);
                const kinds = Array.isArray(tk?.transitionKinds) && tk.transitionKinds.length ? tk.transitionKinds : defaults;
                sendJson(res, { kinds, fromObs: Boolean(tk?.transitionKinds) });
                return true;
            }

            // GET|POST /api/obs-layout/item-transition — set native OBS Show / Hide transition on a scene layer
            if (pathname === '/api/obs-layout/item-transition' && (req.method === 'GET' || req.method === 'POST')) {
                const body = req.method === 'POST' ? JSON.parse(await readRequestBody(req, 16 * 1024) || '{}') : {};
                const sceneName = String(url.searchParams.get('scene') ?? body.sceneName ?? '').trim();
                const sourceName = String(url.searchParams.get('source') ?? body.sourceName ?? '').trim();
                if (!sceneName || !sourceName) throw new Error('Missing sceneName or sourceName');
                const saved = obsLayoutService.setItemTransition(sceneName, sourceName, {
                    scope: url.searchParams.get('scope') ?? body.scope,
                    showKind: url.searchParams.get('showKind') ?? body.showKind,
                    showDurationMs: url.searchParams.has('showDurationMs') ? Number(url.searchParams.get('showDurationMs')) : body.showDurationMs,
                    showDir: url.searchParams.get('showDir') ?? body.showDir,
                    hideKind: url.searchParams.get('hideKind') ?? body.hideKind,
                    hideDurationMs: url.searchParams.has('hideDurationMs') ? Number(url.searchParams.get('hideDurationMs')) : body.hideDurationMs,
                    hideDir: url.searchParams.get('hideDir') ?? body.hideDir
                });
                sendJson(res, { ok: true, ...saved });
                return true;
            }

            if (pathname === '/api/obs-layout/layouts/transition' && ['GET', 'POST'].includes(req.method)) {
                const body = req.method === 'POST' ? JSON.parse(await readRequestBody(req, 16 * 1024) || '{}') : {};
                const value = name => url.searchParams.get(name) ?? body[name];
                const layouts = obsLayoutService.getState().layouts;
                const layout = layouts.find(item => item.id === value('id'));
                if (!layout) throw Object.assign(new Error('Destination layout not found'), { statusCode: 404 });
                const fromLayoutId = value('fromLayoutId');
                if (!layouts.some(item => item.id === fromLayoutId && item.id !== layout.id && item.sceneName === layout.sceneName)) {
                    throw new Error('Transition origin must be another saved layout in the same scene');
                }
                const rawAspectDur = value('aspectDurationMs');
                const aspectDurationMs = rawAspectDur === '' ? undefined : rawAspectDur;
                const transitions = (layout.transitions || []).filter(rule => rule.fromLayoutId !== fromLayoutId);
                if (![true, '1', 'true'].includes(value('remove'))) transitions.push({
                    fromLayoutId, order: value('order'), aspectDurationMs
                });
                const saved = obsLayoutService.saveLayout({ ...layout, transitions });
                sendJson(res, { ok: true, ...saved });
                return true;
            }
            // POST /api/obs-layout/layouts — save a multi-element Scene Layout Preset
            if (pathname === '/api/obs-layout/layouts' && req.method === 'POST') {
                const body = JSON.parse(await readRequestBody(req, 128 * 1024) || '{}');
                if (Object.prototype.hasOwnProperty.call(body, 'slotSelections')) {
                    if (!Array.isArray(body.slotSelections)) throw new Error('Layout slot selections must be an array');
                    sourceSlotRoutes.validateSlotSelections(body.slotSelections);
                }
                if (Object.prototype.hasOwnProperty.call(body, 'items')) {
                    if (!Array.isArray(body.items)) throw new Error('Layout items must be an array');
                    if (body.items.some(item => !item || typeof item.sourceName !== 'string' || !item.sourceName.trim())) {
                        throw new Error('Every layout item must include a source name');
                    }
                    if (body.items.length && !String(body.sceneName || '').trim()) {
                        throw new Error('A layout with scene items must include a scene name');
                    }
                }
                sendJson(res, { ok: true, ...obsLayoutService.saveLayout(body) });
                return true;
            }

            // POST /api/obs-layout/layouts/:id/overlay-variants — update overlay variant bindings for a layout
            const ovVarMatch = pathname.match(/^\/api\/obs-layout\/layouts\/([a-z0-9_-]{1,60})\/overlay-variants$/i);
            if (ovVarMatch && req.method === 'POST') {
                const body = JSON.parse(await readRequestBody(req, 32 * 1024) || '{}');
                if (!Array.isArray(body.overlayVariants)) {
                    sendError(res, 'overlayVariants must be an array', 400);
                    return true;
                }
                sendJson(res, { ok: true, ...obsLayoutService.setLayoutOverlayVariants(ovVarMatch[1], body.overlayVariants) });
                return true;
            }

            // DELETE /api/obs-layout/layouts/:id
            const delMatch = pathname.match(/^\/api\/obs-layout\/layouts\/([a-z0-9_-]{1,60})$/i);
            if (delMatch && req.method === 'DELETE') {
                sendJson(res, { ok: true, state: obsLayoutService.deleteLayout(delMatch[1]) });
                return true;
            }

            // GET|POST /api/obs-layout/layouts/apply?id=... — smoothly morph all items in a saved layout
            if (pathname === '/api/obs-layout/layouts/apply' && (req.method === 'GET' || req.method === 'POST')) {
                const body = req.method === 'POST' ? JSON.parse(await readRequestBody(req, 16 * 1024) || '{}') : {};
                const id = String(url.searchParams.get('id') ?? body.id ?? '').trim();
                const layout = (obsLayoutService.getState().layouts || []).find(l => l.id === id);
                if (!layout) {
                    sendError(res, 'Layout preset not found', 404);
                    return true;
                }
                if (!isObsReady()) {
                    sendError(res, 'OBS WebSocket is not connected', 503);
                    return true;
                }
                const recallSequence = ++layoutRecallSequence;
                const isSuperseded = () => (committedRecallByScene.get(layout.sceneName) || 0) > recallSequence;
                const durationMs = url.searchParams.has('durationMs') ? Number(url.searchParams.get('durationMs')) : (body.durationMs ?? layout.durationMs);
                const transitionType = String(url.searchParams.get('transitionType') ?? body.transitionType ?? layout.transitionType ?? 'move');
                const pathType = String(url.searchParams.get('pathType') ?? body.pathType ?? layout.pathType ?? 'direct');
                const pathCurve = url.searchParams.has('pathCurve') ? Number(url.searchParams.get('pathCurve')) : (body.pathCurve ?? layout.pathCurve ?? 0.28);
                const pathControlPoint = body.pathControlPoint ?? layout.pathControlPoint ?? null;
                const easing = String(url.searchParams.get('easing') ?? body.easing ?? layout.easing ?? 'ease-in-out');
                const prevLayoutId = obsLayoutService.getState().activeLayoutsByScene?.[layout.sceneName]?.id || lastAppliedLayoutByScene.get(layout.sceneName) || null;
                const prevLayout = prevLayoutId && prevLayoutId !== layout.id
                    ? (obsLayoutService.getState().layouts || []).find(l => l.id === prevLayoutId && l.sceneName === layout.sceneName)
                    : null;
                const direction = prevLayout ? layout.transitions?.find(rule => rule.fromLayoutId === prevLayout.id) : null;
                const previousAspects = obsLayoutService.getState().sources || {};
                const reverseReturn = url.searchParams.get('reverseReturn') !== '0' && body.reverseReturn !== false;
                const skipSlotsParam = url.searchParams.get('skipSlots') === '1'
                    || url.searchParams.get('recallSlots') === '0'
                    || body.skipSlots === true
                    || body.recallSlots === false;
                const shouldRecallSlots = !skipSlotsParam && layout.recallSlots !== false && (layout.slotSelections || []).length > 0;
                const animEntries = [];
                const tokens = [];
                const cache = new Map();
                const sendRecallResult = cancelled => sendJson(res, {
                    ok: true,
                    applied: cancelled ? null : layout.id,
                    cancelled,
                    itemsAnimated: animEntries.length,
                    transitionType,
                    pathType,
                    durationMs,
                    activeLayoutsByScene: obsLayoutService.getState().activeLayoutsByScene || {}
                });
                try {
                const resolved = [];
                for (const savedItem of layout.items) {
                    const match = await resolveTarget(obsService, { ...savedItem, sceneName: layout.sceneName }, cache);
                    resolved.push({ savedItem, match });
                }
                const itemKey = (item, id = item.sceneItemId) => JSON.stringify([item.containerName || layout.sceneName, id]);
                const resolvedKeys = new Set(resolved.map(({ savedItem, match }) => itemKey(savedItem, match.sceneItemId)));
                for (const previousItem of prevLayout?.items || []) {
                    if (previousItem.sceneItemId != null && resolvedKeys.has(itemKey(previousItem))) continue;
                    let match;
                    try {
                        match = await resolveTarget(obsService, { ...previousItem, sceneName: layout.sceneName }, cache);
                    } catch (error) {
                        if (error.code === 'OBS_TARGET_MISSING') continue;
                        throw error;
                    }
                    const key = itemKey(previousItem, match.sceneItemId);
                    if (resolvedKeys.has(key)) continue;
                    resolvedKeys.add(key);
                    resolved.push({
                        savedItem: {
                            ...previousItem, visible: false, transform: null, aspect: null, browserSize: null, motion: null
                        },
                        match,
                        omitted: true
                    });
                }
                const morphSources = new Set();
                for (const entry of resolved) {
                    const { savedItem, match } = entry;
                    if (!direction || !savedItem.aspect || savedItem.visible === false || match.sceneItemEnabled === false) continue;
                    if (!savedItem.transform && typeof savedItem.visible !== 'boolean') continue;
                    if (!['move', 'cut'].includes(savedItem.motion?.transitionType || transitionType)) {
                        throw new Error('Directional Aspect / Move sequencing requires Move or Cut, not Fade or Move + Fade');
                    }
                    if (!match.sourceUuid) throw new Error('Directional sequencing requires stable OBS source UUIDs. Update OBS.');
                    if (morphSources.has(savedItem.sourceName)) throw new Error('Directional sequencing needs a separate Aspect-filtered wrapper for each occurrence of a shared source');
                    morphSources.add(savedItem.sourceName);
                    if (morphSources.size > 32) throw new Error('Directional sequencing supports at most 32 Aspect sources at once');
                    const filters = await inspectSourceFilters(savedItem.sourceName);
                    if (!filters.hasAspectFilter) throw new Error('Attach StreamPulse Aspect to each participating source before saving a directional transition');
                    entry.layoutMorph = { ...direction, aspect: savedItem.aspect };
                }
                if (morphSources.size) {
                    const capability = await obsLayoutService.getItemFadeCapability({ checkHelper: true });
                    if (!capability.available || !capability.layoutMorph) throw new Error('Directional sequencing requires the updated streampulse-aspect.lua. Download it from this StreamPulse installation and reload it in OBS Tools → Scripts.');
                }
                let needsEdgeHelper = false;
                for (const { savedItem, match } of resolved) {
                    if (![savedItem.itemTransition?.showKind, savedItem.itemTransition?.hideKind].includes('canvas_slide')) continue;
                    if ((savedItem.containerName || layout.sceneName) !== layout.sceneName) {
                        throw new Error('Canvas-edge slides require a top-level item. Animate the group itself or select the nested scene.');
                    }
                    if ((match.sceneItemEnabled !== false) !== savedItem.visible) {
                        if (!match.sourceUuid) throw new Error('Canvas-edge slides require stable OBS source UUIDs. Update OBS before applying this layout.');
                        needsEdgeHelper = true;
                    }
                }
                if (needsEdgeHelper) {
                    const capability = await obsLayoutService.getItemFadeCapability({ checkHelper: true });
                    if (!capability.available) throw new Error(`Canvas-edge animations require the updated OBS Lua helper. ${capability.reason}`);
                }
                if (shouldRecallSlots && !isSuperseded()) {
                    await sourceSlotRoutes.selectSlotSources(layout.slotSelections, { skipAudio: true });
                    await sourceSlotRoutes.applyAudioMutePlan(obsLayoutService.getState().sourceSlots || [], { currentScene: layout.sceneName });
                }
                // Claim the scene only once validation passed, so a failing recall never cancels an older valid one.
                if (isSuperseded()) {
                    sendRecallResult(true);
                    return true;
                }
                committedRecallByScene.set(layout.sceneName, recallSequence);
                for (const reservedItem of resolved) {
                    reservedItem.token = reservedItem.savedItem.sceneItemId == null
                        ? null
                        : motionEngine.reserve({ ...reservedItem.savedItem, sceneName: layout.sceneName });
                    if (reservedItem.token) tokens.push(reservedItem.token);
                }
                for (const reservedItem of resolved) {
                    const { savedItem, omitted } = reservedItem;
                    let { token } = reservedItem;
                    const { match } = reservedItem;
                    const entryTarget = { ...savedItem, sceneName: layout.sceneName, sceneItemId: match.sceneItemId };
                    if (!token && isSuperseded()) continue;
                    if (!token) { token = motionEngine.reserve(entryTarget); tokens.push(token); }
                    if (token.cancelled) continue;
                    let startedAspect = null;
                    const fromVisible = match.sceneItemEnabled !== false;
                    const targetVisible = typeof savedItem.visible === 'boolean' ? savedItem.visible : fromVisible;
                    const visibilityTransition = savedItem.itemTransition?.scope === 'layout' ? savedItem.itemTransition : null;
                    const hasCanvasSlide = visibilityTransition && [visibilityTransition.showKind, visibilityTransition.hideKind].includes('canvas_slide');
                    if (savedItem.itemTransition && savedItem.itemTransition.scope === 'layout' && !hasCanvasSlide && fromVisible !== targetVisible) {
                        obsLayoutService.setItemTransition(layout.sceneName, savedItem.sourceName, savedItem.itemTransition);
                    }
                    if (savedItem.aspect && !reservedItem.layoutMorph) {
                        obsLayoutService.setSourceAspect(savedItem.sourceName, { ...savedItem.aspect, durationMs });
                        await ensureAndPokeAspectFilter(savedItem.sourceName);
                    }
                    if (savedItem.browserSize) {
                        await applyBrowserSize(savedItem.sourceName, savedItem.browserSize);
                    }
                    if (savedItem.transform || typeof savedItem.visible === 'boolean') {
                        animEntries.push({
                            token,
                            containerName: savedItem.containerName || layout.sceneName,
                            sceneName: layout.sceneName,
                            sceneItemId: match.sceneItemId,
                            sourceName: savedItem.sourceName,
                            sourceUuid: match.sourceUuid,
                            visibilityTransition: hasCanvasSlide ? visibilityTransition : null,
                            ...(reservedItem.layoutMorph ? {
                                layoutMorph: {
                                    ...reservedItem.layoutMorph,
                                    onVisibilityChange: async () => {
                                        obsLayoutService.setSourceAspect(savedItem.sourceName, { ...savedItem.aspect, durationMs: 0 });
                                        await ensureAndPokeAspectFilter(savedItem.sourceName);
                                    },
                                    onStart: () => {
                                        const result = obsLayoutService.setSourceAspect(savedItem.sourceName, {
                                            ...savedItem.aspect, durationMs: direction.aspectDurationMs
                                        });
                                        startedAspect = JSON.stringify(result.aspect);
                                    },
                                    onFinish: result => {
                                        if ((result.cancelled || result.error) && startedAspect
                                            && JSON.stringify(obsLayoutService.getState().sources[savedItem.sourceName]) === startedAspect) {
                                            const fallback = previousAspects[savedItem.sourceName] || { ratio: 'native', durationMs: 0 };
                                            const nextAspect = !result.error && result.cancelled && result.aspect
                                                ? { ...(previousAspects[savedItem.sourceName] || savedItem.aspect), ...result.aspect }
                                                : fallback;
                                            obsLayoutService.setSourceAspect(savedItem.sourceName, nextAspect);
                                        }
                                    }
                                }
                            } : {}),
                            fromVisible: match.sceneItemEnabled !== false,
                            targetVisible: typeof savedItem.visible === 'boolean' ? savedItem.visible : (match.sceneItemEnabled !== false),
                            to: savedItem.transform || {},
                            motion: (() => {
                                if (omitted) return null;
                                const hasOwn = Boolean(savedItem.motion?.pathType || (Array.isArray(savedItem.motion?.waypoints) && savedItem.motion.waypoints.length));
                                if (hasOwn) return savedItem.motion;
                                if (reverseReturn && prevLayout && !direction) {
                                    const prevItem = (prevLayout.items || []).find(pi => pi.sourceName === savedItem.sourceName);
                                    const prevHasMotion = Boolean(prevItem?.motion?.pathType || (Array.isArray(prevItem?.motion?.waypoints) && prevItem.motion.waypoints.length) || (prevLayout.pathType && prevLayout.pathType !== 'direct'));
                                    if (prevHasMotion) {
                                        return reverseMotionSpec(prevItem?.motion, prevLayout.pathType);
                                    }
                                }
                                return savedItem.motion || null;
                            })()
                        });
                    }
                }
                // Trigger bound Custom Overlay layout variants in lockstep with OBS motion timing
                if (!isSuperseded() && overlayService?.setOverlayVariant && Array.isArray(layout.overlayVariants) && layout.overlayVariants.length) {
                    const obsCfg = typeof getObsConfig === 'function' ? (getObsConfig() || {}) : {};
                    const leadMs = Math.max(50, Math.min(500, Math.round(Number(obsCfg.leadMs ?? 120) || 120)));
                    const overlayOffsetMs = Math.max(-1000, Math.min(1000, Math.round(Number(obsCfg.overlayOffsetMs ?? 0) || 0)));
                    const serverNow = Date.now();
                    const startAt = serverNow + leadMs + overlayOffsetMs;
                    const obsEasingMap = { 'ease-in-out': 'cubic-in-out', 'ease-out': 'cubic-out', 'ease-in': 'cubic-in', linear: 'linear' };
                    const mappedEasing = obsEasingMap[easing] || 'smooth';
                    for (const binding of layout.overlayVariants) {
                        const ms = binding.transitionMs !== undefined && binding.transitionMs !== null
                            ? binding.transitionMs
                            : durationMs;
                        try {
                            overlayService.setOverlayVariant(binding.overlayId, binding.variantId, {
                                transitionMs: ms,
                                easing: mappedEasing,
                                startAt,
                                serverNow
                            });
                        } catch { /* non-fatal if overlay was deleted or disabled */ }
                    }
                }
                const result = await animateTransforms(animEntries, {
                    layoutRecall: true,
                    durationMs,
                    transitionType,
                    pathType,
                    pathCurve,
                    pathControlPoint,
                    easing
                });
                const cancelled = Boolean(result.cancelled) || isSuperseded();
                if (!cancelled) {
                    lastAppliedLayoutByScene.set(layout.sceneName, layout.id);
                    obsLayoutService.setActiveLayoutForScene(layout.sceneName, layout.id);
                }
                sendRecallResult(cancelled);
                } finally {
                    for (const token of tokens) motionEngine.release(token);
                }
                return true;
            }

            sendError(res, 'Not found', 404);
        } catch (error) {
            sendError(res, error, error?.statusCode || 400);
        }
        return true;
    };
    handler.syncSlotAudioForScene = async (sceneName = '') => {
        if (!isObsReady()) return [];
        const st = obsLayoutService.getState();
        const slots = st.sourceSlots || [];
        const pools = st.sourcePools || [];
        const sceneAudioRules = st.sceneAudioRules || [];
        const hasSceneMutes = slots.some(sl => Array.isArray(sl.mutedScenes) && sl.mutedScenes.length > 0);
        const hasExclusiveAudio = sourceSlotRoutes.hasPendingExclusiveRestores()
            || pools.some(p => Array.isArray(p.exclusiveAudioSources) && p.exclusiveAudioSources.length > 0);
        const hasSceneAudioRules = sourceSlotRoutes.hasPendingSceneRuleRestores()
            || sceneAudioRules.some(r => r && r.enabled !== false);
        if (!hasSceneMutes && !hasExclusiveAudio && !hasSceneAudioRules) return [];
        return sourceSlotRoutes.applyAudioMutePlan(slots, { currentScene: sceneName });
    };
    handler.handleInputMuteChange = async (eventData = {}) => {
        if (!isObsLayoutEnabled() || !isObsReady()) return [];
        return sourceSlotRoutes.handleInputMuteChange(eventData);
    };
    return handler;
};
