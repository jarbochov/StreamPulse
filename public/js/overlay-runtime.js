(function() {
    const activeElements = new Map();
    const mountedRoots = new WeakSet();
    function createOverlayRuntime(options = {}) {
    const managed = options.managed === true;
    const deterministic = options.deterministic === true;
    const params = new URLSearchParams(managed ? '' : location.search);
    const overlayId = managed ? String(options.id || '') : params.get('id');
    const root = managed ? options.root : options.root || document.getElementById('overlay-root');
    if ((!managed && !overlayId) || !root) return null;
    if (mountedRoots.has(root)) throw new Error('Overlay runtime root is already mounted');
    mountedRoots.add(root);
    const runtimeId = Symbol('overlay-runtime');
    const addedSceneClass = managed && !root.classList.contains('sp-overlay-scene');
    if (addedSceneClass) root.classList.add('sp-overlay-scene');
    const isHidden = () => Boolean(options.isHidden?.() || (window.StreamPulseIdle?.isHidden ? window.StreamPulseIdle.isHidden() : document.hidden));
    let liveStatus = {};
    let rundownStale = false;
    const randomTimers = new Map();
    const randomIndexes = new Map();
    let currentOverlay = null;
    // Multipage overlays: one shared live page, unless the URL pins a page with ?page= (id, name or 1-based number).
    const pageParam = (params.get('page') || '').trim().toLowerCase();
    let currentPage = '';
    const variantParam = (params.get('variant') || '').trim().toLowerCase();
    let currentVariant = '';
    function pagesOn(overlay) { return !!overlay?.pages?.enabled; }
    function variantsOn(overlay) { return !!overlay?.variants?.enabled; }
    function resolvePage(overlay, key) {
        const items = overlay?.pages?.items || [];
        const k = String(key || '').trim().toLowerCase();
        const hit = items.find(item => item.id === k || item.name.toLowerCase() === k) || (/^\d+$/.test(k) ? items[Number(k) - 1] : null);
        return hit ? hit.id : '';
    }
    function resolveVariant(overlay, key) {
        const items = overlay?.variants?.items || [];
        const k = String(key || '').trim().toLowerCase();
        const hit = items.find(item => item.id.toLowerCase() === k || item.name.toLowerCase() === k) || (/^\d+$/.test(k) ? items[Number(k) - 1] : null);
        return hit ? hit.id : '';
    }
    function applyVariantOverrides(element, variantId = currentVariant, overlay = currentOverlay) {
        if (!element || !variantsOn(overlay)) return element;
        const baseVarId = overlay?.variants?.items?.[0]?.id;
        if (!variantId || variantId === baseVarId) return element;
        const ovr = element.variantStates?.[variantId];
        if (!ovr || typeof ovr !== 'object') return element;
        const next = {
            ...element,
            style: { ...(element.style || {}) }
        };
        if (Number.isFinite(ovr.x)) next.x = ovr.x;
        if (Number.isFinite(ovr.y)) next.y = ovr.y;
        if (Number.isFinite(ovr.width)) next.width = ovr.width;
        if (Number.isFinite(ovr.height)) next.height = ovr.height;
        if (typeof ovr.visible === 'boolean') next.visible = ovr.visible;
        if (Number.isFinite(ovr.opacity)) next.style.opacity = ovr.opacity;
        if (Number.isFinite(ovr.rotate)) next.style.rotate = ovr.rotate;
        if (Number.isFinite(ovr.borderRadius)) next.style.borderRadius = ovr.borderRadius;
        if (ovr.textFit) next.textFit = ovr.textFit;
        if (Number.isFinite(ovr.fontSize)) next.style.fontSize = ovr.fontSize;
        if (Number.isFinite(ovr.padding)) next.style.padding = ovr.padding;
        return next;
    }
    function effectiveElementForPage(element, pageId = currentPage, overlay = currentOverlay, variantId = currentVariant) {
        let out = element;
        if (out && pagesOn(overlay) && out.page === '*') {
            const baseId = overlay?.pages?.items?.[0]?.id;
            if (pageId && pageId !== baseId) {
                const ovr = out.pageStates?.[pageId];
                if (ovr && typeof ovr === 'object') {
                    const next = {
                        ...out,
                        style: {
                            ...(out.style || {}),
                            ...(ovr.style && typeof ovr.style === 'object' ? ovr.style : {})
                        }
                    };
                    if (Number.isFinite(ovr.x)) next.x = ovr.x;
                    if (Number.isFinite(ovr.y)) next.y = ovr.y;
                    if (Number.isFinite(ovr.width)) next.width = ovr.width;
                    if (Number.isFinite(ovr.height)) next.height = ovr.height;
                    if (typeof ovr.visible === 'boolean') next.visible = ovr.visible;
                    if (Number.isFinite(ovr.opacity)) next.style.opacity = ovr.opacity;
                    if (Number.isFinite(ovr.rotate)) next.style.rotate = ovr.rotate;
                    if (Number.isFinite(ovr.borderRadius)) next.style.borderRadius = ovr.borderRadius;
                    if (ovr.textFit) next.textFit = ovr.textFit;
                    if (out.type === 'cutout' && (Number.isFinite(ovr.feather) || ovr.cutoutShape)) {
                        next.cutout = {
                            ...(out.cutout || {}),
                            ...(Number.isFinite(ovr.feather) ? { feather: ovr.feather } : {}),
                            ...(ovr.cutoutShape ? { shape: ovr.cutoutShape } : {})
                        };
                    }
                    out = next;
                }
            }
        }
        return applyVariantOverrides(out, variantId, overlay);
    }
    function mediaContentSig(element) {
        const { x, y, width, height, visible, pageStates, variantStates, _baseState, style, ...rest } = element || {};
        const { opacity, rotate, borderRadius, borderWidth, borderColor, borderStyle, borderPlacement, borderGlow, shadow, innerShadow, background, padding, blur, ...restStyle } = style || {};
        return JSON.stringify({ ...rest, style: restStyle });
    }
    function pageElements(overlay, pageId = currentPage, { includeHiddenShared = false, includeHiddenAll = false, variantId = currentVariant } = {}) {
        return (overlay.elements || [])
            .filter(item => !pagesOn(overlay) || item.page === '*' || item.page === pageId)
            .map(item => effectiveElementForPage(item, pageId, overlay, variantId))
            .filter(item => item.visible !== false || includeHiddenAll || (includeHiddenShared && item.page === '*'));
    }
    const shared = window.OverlayShared;
    const loadGoogleFont = shared.loadGoogleFont;

    // Slideshows survive live-data re-renders (a new song would otherwise restart them): the node is reused while its settings are unchanged.
    const slideshows = new Map();
    let slideshowsKept = new Set();
    const cutoutStates = new Map();
    const speakerStates = new Map();
    function speakerState(element) {
        const input = String(element.speakerBadge?.audio?.inputName || 'Mic/Aux').toLowerCase();
        let state = speakerStates.get(element.id);
        if (state && state.input !== input) {
            clearTimeout(state.timer);
            speakerStates.delete(element.id);
            state = null;
        }
        if (!state) {
            state = { input, speaking: false, timer: null };
            speakerStates.set(element.id, state);
        }
        return state;
    }
    const elementNodes = new Map();
    let elementNodesKept = new Set();
    function stopSlideshows(ids) {
        for (const [id, entry] of [...slideshows]) if (!ids || ids.has(id)) { entry.handle.stop(); slideshows.delete(id); }
    }

    function stopRandomTimers() {
        for (const timer of randomTimers.values()) clearInterval(timer);
        randomTimers.clear();
    }

    function setRandomText(node, element) {
        const pool = shared.elementItems(element, liveStatus);
        const items = pool.length ? pool : [element.content || ''];
        const config = element.random || {};
        let index = randomIndexes.get(element.id) || 0;
        const value = expandInlineText(config.mode === 'order' ? items[index % items.length] : items[Math.floor(Math.random() * items.length)]);
        randomIndexes.set(element.id, config.mode === 'order' ? index + 1 : index);
        if (node._textAnimHandle?.stop) { try { node._textAnimHandle.stop(); } catch {} node._textAnimHandle = null; }
        node._textAnimWrap = null;
        node._textAnimSig = '';
        node.querySelectorAll(':scope > .overlay-marquee-track').forEach(el => el.remove());
        node._textNode = null;
        if (config.typewriter) {
            node.classList.add('overlay-typewriter');
            const typed = document.createElement('span');
            typed.className = 'overlay-caret';
            node.replaceChildren(typed);
            let position = 0;
            const speed = Math.max(10, Number(config.typewriterSpeed) || 110);
            if (node._typeTimer) clearInterval(node._typeTimer);
            node._typeTimer = setInterval(() => {
                if (isHidden()) return;
                typed.textContent = value.slice(0, ++position);
                if (position >= value.length) {
                    clearInterval(node._typeTimer);
                    node._typeTimer = null;
                }
            }, speed);
        } else {
            if (node._typeTimer) { clearInterval(node._typeTimer); node._typeTimer = null; }
            node.classList.remove('overlay-typewriter');
            setNodeText(node, value);
        }
        if (config.marquee) {
            node.classList.add('overlay-marquee');
            node.style.setProperty('--marquee-duration', `${Math.max(10, Number(config.marqueeSpeed) || 60)}s`);
            shared.wrapMarquee(node);
        } else {
            node.classList.remove('overlay-marquee');
        }
    }

    function resolveCycleLines(element) {
        const raw = String(shared.elementContent(element) || '');
        const skipEmpty = element.cycle?.skipEmpty !== false;
        return raw.split(/\r?\n/).map(line => {
            if (!skipEmpty) return expandInlineText(line);
            const tokens = [...line.matchAll(/\{\{([^{}]+)\}\}/g)];
            if (tokens.length) {
                const anyPopulated = tokens.some(m => expandVariables(m[0]).trim() !== '');
                if (!anyPopulated) return '';
            }
            return expandInlineText(line);
        }).filter(text => text.trim() !== '');
    }

    function setCycleNode(node, element) {
        if (node._cycleHandle) {
            const resetIndex = Boolean(node._pendingCycleReset);
            node._pendingCycleReset = false;
            node._cycleHandle.update(element, { resetIndex });
            return;
        }
        shared.mountTextCycle(node, element, {
            expand: expandInlineText,
            getIndex: id => randomIndexes.get(id) || 0,
            setIndex: (id, idx) => randomIndexes.set(id, idx)
        });
    }

    const varRotEngine = shared.createVarRotationEngine({
        getOverlay: () => currentOverlay,
        getSets: () => liveStatus.variableSets || [],
        getNodes: () => elementNodes,
        onResetCycle: el => randomIndexes.delete(el.id),
        onRender: overlay => render(overlay)
    });
    const clearVarRotTimers = () => varRotEngine.dispose();
    const setupVarRotations = overlay => varRotEngine.setup(overlay);
    const usesVarSets = overlay => Boolean(
        overlay?.variableSetRotations?.length
        || Object.values(overlay?.variableSetFollow || {}).some(Boolean)
        || (overlay?.elements || []).some(el => el.imageGroup?.enabled || el.type === 'data-display' || el.source?.mode === 'variable')
    );
    const variableSourceSig = (overlay, status) => (overlay?.elements || [])
        .filter(el => el.source?.mode === 'variable' && el.source?.variable)
        .map(el => {
            const v = (status?.customVars || []).find(item => item.name === el.source.variable);
            return `${el.source.variable}:${v ? String(v.value ?? '') : ''}`;
        }).join('\0');
    const triggerPageVarRotations = pageId => varRotEngine.triggerPage(pageId);
    const effectiveStatus = () => varRotEngine.effectiveStatus(liveStatus);
    let pendingTimerDisplayRefresh = false;
    function refreshTimerDisplays() {
        if (!currentOverlay) return;
        if (isHidden()) {
            pendingTimerDisplayRefresh = true;
            return;
        }
        pendingTimerDisplayRefresh = false;
        const status = effectiveStatus();
        for (const element of pageElements(currentOverlay)) {
            if (element.type !== 'data-display') continue;
            const definition = status.variableDisplays?.find(display => display.id === element.display?.displayId);
            if (definition?.kind !== 'countdown') continue;
            const node = elementNodes.get(element.id);
            if (node?.isConnected) shared.renderVariableDisplay(node, element, status);
        }
    }
    function currentTimerSnapshots(now) {
        const data = liveStatus.timerData;
        const drift = Math.max(0, now - (data?.fetchedAt || now));
        return Object.fromEntries(Object.entries(data?.timers || {}).map(([id, timer]) => {
            if (timer.state !== 'running') return [id, timer];
            return [id, timer.kind === 'countdown'
                ? { ...timer, remainingMs: Math.max(0, (timer.remainingMs || 0) - drift) }
                : { ...timer, elapsedMs: (timer.elapsedMs || 0) + drift }];
        }));
    }

    function syncImageNode(node, element) {
        if (element.imageGroup?.enabled && shared.renderImageGroupStrip) {
            const hasItems = shared.renderImageGroupStrip(node, element, effectiveStatus(), { preview: params.get('preview') === 'true' });
            node.classList.toggle('sp-empty-media', !hasItems);
            return;
        }
        if (node._igResizeFrame || node.querySelector('.sp-image-group')) {
            shared.cleanupMedia(node);
            node.replaceChildren();
        }
        const src = String(expandVariables(element.src || '') || '').trim();
        let media = node.querySelector(':scope > img');
        if (!src) {
            if (media) media.remove();
            node.classList.add('sp-empty-media');
            return;
        }
        node.classList.remove('sp-empty-media');
        if (!media) {
            node.replaceChildren();
            media = document.createElement('img');
            media.draggable = false;
            media.decoding = 'async';
            media.style.width = '100%';
            media.style.height = '100%';
            media.onerror = () => { media.style.visibility = 'hidden'; };
            media.onload = () => { media.style.visibility = ''; };
            node.appendChild(media);
        }
        if (!src.startsWith('data:')) media.crossOrigin = 'anonymous';
        else media.removeAttribute('crossorigin');
        if (media.getAttribute('src') !== src) {
            media.style.visibility = '';
            media.src = src;
        }
        if (shared.syncBlurFillMedia) {
            shared.syncBlurFillMedia(node, {
                media,
                kind: 'img',
                src,
                fit: element.style?.objectFit || 'cover',
                focusX: element.style?.focusX ?? 50,
                focusY: element.style?.focusY ?? 50,
                blurFill: element.style?.blurFill,
                crossOrigin: !src.startsWith('data:') ? 'anonymous' : '',
                skipShadowOnMedia: true
            });
        } else {
            media.style.objectFit = element.style?.objectFit || 'cover';
            media.style.objectPosition = `${element.style?.focusX ?? 50}% ${element.style?.focusY ?? 50}%`;
        }
    }

    function variableContext() {
        return { overlayName: liveStatus.overlayName };
    }

    function expandAlertText(payload) {
        if (!payload) return payload;
        const out = { ...payload };
        for (const k of ['title', 'message']) if (typeof out[k] === 'string' && out[k].includes('{{')) out[k] = expandVariables(out[k]);
        return out;
    }

    function expandVariables(value, extraCtx = null) {
        const ctx = extraCtx ? { ...variableContext(), ...extraCtx } : variableContext();
        return shared.expandVariables(value, effectiveStatus(), ctx);
    }

    function expandInlineText(value) {
        return expandVariables(value, { inlineIcons: true });
    }

    function renderMarkdown(source, element) {
        return shared.renderMarkdown(expandInlineText(source), element);
    }

    function applyElementStyle(node, element) {
        if (shared.resolveNumericElement) element = shared.resolveNumericElement(element, effectiveStatus());
        const rawStyle = element.style || {};
        const style = shared.resolveStyleVariables
            ? shared.resolveStyleVariables(rawStyle, effectiveStatus(), variableContext())
            : rawStyle;
        loadGoogleFont(style.fontFamily);
        Object.assign(node.style, {
            left: `${element.x || 0}px`,
            top: `${element.y || 0}px`,
            width: `${element.width || 400}px`,
            height: `${element.height || 100}px`,
            zIndex: element.zIndex || 0,
            opacity: element.type === 'alert' ? 1 : style.opacity ?? 1,
            background: (element.type === 'alert' || element.type === 'speaker-badge') ? 'transparent' : (style.background || 'transparent'),
            borderRadius: (element.type === 'alert' || element.type === 'speaker-badge') ? '0px' : (shared.resolveBorderRadius ? shared.resolveBorderRadius(style, element) : `${style.borderRadius || 0}px`),
            padding: (element.type === 'alert' || element.type === 'speaker-badge') ? '0px' : `${style.padding || 0}px`,
            fontFamily: style.fontFamily || 'sans-serif',
            fontSize: `${style.fontSize || 32}px`,
            fontWeight: style.fontWeight || '400',
            color: style.color || '#fff',
            textAlign: style.textAlign || 'left',
            lineHeight: style.lineHeight || 1.2,
            letterSpacing: `${style.letterSpacing || 0}px`,
            display: (style.verticalAlign || 'top') === 'top' ? 'block' : 'flex',
            alignItems: style.verticalAlign === 'middle' ? 'center' : style.verticalAlign === 'bottom' ? 'flex-end' : 'flex-start',
            justifyContent: style.textAlign === 'center' ? 'center' : style.textAlign === 'right' ? 'flex-end' : 'flex-start'
        });
        if (managed) node._presentationBaseOpacity = Number(node.style.opacity);
        if (element.type === 'alert' || element.type === 'speaker-badge') {
            node.style.border = '0';
            node.style.outline = 'none';
            node.style.boxShadow = 'none';
            node.style.backdropFilter = 'none';
            node.style.webkitBackdropFilter = 'none';
            if (node._borderRing) { node._borderRing.remove(); node._borderRing = null; }
            if (node._borderFxRing) { node._borderFxRing.remove(); node._borderFxRing = null; }
            if (node._innerGlowRing) { node._innerGlowRing.remove(); node._innerGlowRing = null; }
            if (node._borderObserver) { node._borderObserver.disconnect(); node._borderObserver = null; }
        } else {
            Object.assign(node.style, shared.decorationStyle(style, element.type));
            shared.applyBorderEffects(node, style, element);
        }
        Object.assign(node.style, shared.textEffectStyle(style, element.type));
        if (shared.applyTextAnimation) shared.applyTextAnimation(node, style, element.type);
        Object.assign(node.style, shared.shadowClipStyle(element));
        if (element.type === 'shape' || element.type === 'cutout') {
            const sh = element.type === 'cutout' ? (element.cutout?.shape || 'rectangle') : style.shape;
            if (sh === 'circle') node.style.borderRadius = '50%';
            if (sh === 'pill') node.style.borderRadius = '999px';
            if (sh === 'line' && element.type === 'shape') { node.style.height = `${Math.max(1, style.borderWidth || 4)}px`; node.style.border = '0'; }
        }
        if (element.type === 'game-list' || element.type === 'slideshow' || element.type === 'pattern' || element.type === 'procedural-pattern' || element.type === 'poll') node.style.display = 'block';
        if (element.type === 'pattern' || element.type === 'procedural-pattern') {
            const blend = element.pattern?.blendMode || 'normal';
            const hasFill = shared.hasBoxFill ? shared.hasBoxFill(style) : false;
            node.style.mixBlendMode = (!hasFill && blend !== 'normal') ? blend : '';
            const wrap = node.querySelector(':scope > .sp-pattern-wrap');
            if (wrap) wrap.style.mixBlendMode = (hasFill && blend !== 'normal') ? blend : '';
        } else {
            node.style.mixBlendMode = '';
        }
        if (element.type === 'markdown') {
            node.style.setProperty('--hs', (element.headingScale ?? 100) / 100);
            node.classList.toggle('md-right', style.textAlign === 'right');
            const cols = element.columns > 1 ? Number(element.columns) : 0;
            node.classList.toggle('md-cols', !!cols);
            node.dataset.span = element.headingSpan ?? 6;
            if (cols) node.style.display = 'block';
        }
        if (element.type === 'image' || element.type === 'video') {
            const media = node.querySelector(':scope > img, :scope > video');
            if (media && shared.syncBlurFillMedia) {
                shared.syncBlurFillMedia(node, {
                    media,
                    kind: element.type,
                    src: media.getAttribute('src') || expandVariables(element.src || ''),
                    fit: style.objectFit || 'cover',
                    focusX: style.focusX ?? 50,
                    focusY: style.focusY ?? 50,
                    blurFill: style.blurFill,
                    crossOrigin: media.crossOrigin || '',
                    skipShadowOnMedia: true
                });
            }
        }
        node.style.transform = style.rotate ? `rotate(${style.rotate}deg)` : '';
    }

    const tickingNodes = [];
    const alertNodes = [];
    const activeAlerts = new Set();
    let alertPreviewManual = null;

    function isAlertPreview(element) {
        if (alertPreviewManual !== null) return alertPreviewManual;
        return (params.get('preview') === 'true' && (params.get('alert') === 'true' || element.alert?.showOnPreview === true));
    }

    let lastAlert = null;

    function showAlertPreview(node, element) {
        if (!isAlertPreview(element) || node._alertPreviewHandle || [...activeAlerts].some(entry => entry.node === node)) return;
        let ended = false;
        const handle = shared.playAlert(node, element, { ...shared.alertSample(element), animIn: 'none', animOut: 'none', durationMs: 3600000 }, {
            sound: false,
            onEnd: () => { ended = true; node._alertPreviewHandle = null; }
        });
        if (!ended) node._alertPreviewHandle = handle;
    }

    function alertMatches(element, payload) {
        if (!payload) return false;
        const mode = element.alert?.alertMode || (element.alert?.triggers?.length ? 'selected' : 'all');
        const only = element.alert?.triggers || [];
        if (mode === 'selected') {
            return only.length > 0 && only.includes(payload.trigger);
        }
        return true;
    }

    function registerAlertNode(node, element) {
        node._alertSig = JSON.stringify(element);
        alertNodes.push({ node, element });
        if (lastAlert && Date.now() < lastAlert.expiresAt && alertMatches(element, lastAlert.payload) && ![...activeAlerts].some(e => e.node === node)) {
            if (node._alertPreviewHandle) {
                node._alertPreviewHandle.stop();
                node._alertPreviewHandle = null;
            }
            const entry = { node, handle: null, stopping: false };
            activeAlerts.add(entry);
            entry.handle = shared.playAlert(node, element, expandAlertText(lastAlert.payload), {
                onEnd: () => {
                    activeAlerts.delete(entry);
                    if (!entry.stopping) showAlertPreview(node, element);
                }
            });
            return;
        }
        showAlertPreview(node, element);
    }

    function showAlert(payload) {
        if (managed && isHidden()) return;
        if (payload) {
            lastAlert = { payload, expiresAt: Date.now() + Math.max(5000, Number(payload.durationMs) || 10000) };
        }
        for (const { node, element } of alertNodes) {
            if (managed && node.style.visibility === 'hidden') continue;
            if (!alertMatches(element, payload)) continue;
            if (node._alertPreviewHandle) {
                node._alertPreviewHandle.stop();
                node._alertPreviewHandle = null;
            }
            // Register before playAlert: an implementation may complete synchronously.
            const entry = { node, handle: null, stopping: false };
            activeAlerts.add(entry);
            entry.handle = shared.playAlert(node, element, expandAlertText(payload), {
                sound: !options.muteOutput,
                onEnd: () => {
                    activeAlerts.delete(entry);
                    if (!entry.stopping) showAlertPreview(node, element);
                }
            });
        }
    }

    function stopAlerts(nodes) {
        if (!nodes) lastAlert = null;
        for (const entry of [...activeAlerts]) {
            if (nodes && !nodes.has(entry.node)) continue;
            entry.stopping = true;
            activeAlerts.delete(entry);
            entry.handle?.stop();
        }
        for (const node of nodes || alertNodes.map(item => item.node)) {
            if (node._alertPreviewHandle) {
                node._alertPreviewHandle.stop();
                node._alertPreviewHandle = null;
            }
        }
    }

    function setNodeText(node, text, element = null) {
        const str = String(text ?? '');
        node._rawText = str;
        if (element?.type === 'text' && element.numberAnim?.enabled && shared.applyNumberAnimation) {
            if (node._textAnimHandle?.stop) { try { node._textAnimHandle.stop(); } catch {} node._textAnimHandle = null; }
            if (node._textAnimWrap) { node._textAnimWrap.remove(); node._textAnimWrap = null; node._textAnimSig = ''; }
            shared.applyNumberAnimation(node, str, element.numberAnim);
            return;
        }
        if (node._numAnimState || node._numAnimWrap) {
            shared.cleanupNumberAnimation?.(node);
        }
        if (node._textAnimWrap) {
            if (node._textNode) node._textNode.nodeValue = '';
            if (shared.applyTextAnimation && node._lastTextAnimStyle) {
                shared.applyTextAnimation(node, node._lastTextAnimStyle, node._lastTextAnimType);
            }
            return;
        }
        if (shared.renderInlineText) {
            shared.renderInlineText(node, str);
        } else if (!node.firstElementChild) {
            if (node.textContent !== str) node.textContent = str;
        } else {
            let tn = node._textNode;
            if (!tn || tn.parentNode !== node) {
                tn = [...node.childNodes].find(c => c.nodeType === 3);
                if (!tn) {
                    tn = document.createTextNode('');
                    node.insertBefore(tn, node.firstChild);
                }
                node._textNode = tn;
            }
            if (tn.nodeValue !== str) tn.nodeValue = str;
        }
        if (shared.applyTextAnimation && node._lastTextAnimStyle?.textAnimation?.type && node._lastTextAnimStyle.textAnimation.type !== 'none') {
            shared.applyTextAnimation(node, node._lastTextAnimStyle, node._lastTextAnimType);
        }
    }

    function tickPlaceholders() {
        if (isHidden() || !tickingNodes.length) return;
        for (const { node, element } of tickingNodes) {
            let changed = false;
            if (element.type === 'poll') {
                const pollSig = JSON.stringify([liveStatus.poll, element.poll]);
                if (node._pollSig !== pollSig) {
                    node._pollSig = pollSig;
                    window.PollWidget.render(node, element, window.PollWidget.resolvePoll ? window.PollWidget.resolvePoll(liveStatus, element.poll) : liveStatus.poll, { preview: params.get('preview') === 'true' });
                    changed = true;
                }
            } else if (element.type === 'progress') {
                const progSig = JSON.stringify([
                    expandVariables(String(element.content || '')),
                    expandVariables(String(element.progress?.current || '')),
                    expandVariables(String(element.progress?.max || '')),
                    expandVariables(String(element.progress?.label || ''))
                ]);
                if (node._progSig !== progSig) {
                    node._progSig = progSig;
                    shared.renderProgress(node, element, expandVariables);
                    changed = true;
                }
            } else if (element.type === 'markdown') {
                const nextHtml = renderMarkdown(shared.elementContent(element), element);
                if (node._mdHtml !== nextHtml) {
                    node._mdHtml = nextHtml;
                    node.innerHTML = nextHtml;
                    shared.applyMediaFilter(node, element);
                    changed = true;
                }
            } else {
                const nextText = expandInlineText(shared.elementContent(element) || '');
                if (node._lastTickText !== nextText) {
                    node._lastTickText = nextText;
                    setNodeText(node, nextText, element);
                    changed = true;
                }
            }
            if (changed && element.textFit && element.textFit !== 'none') shared.fitText(node, element);
        }
    }

    const fitNodes = [];
    function registerFitNode(node, element) {
        const existing = fitNodes.find(entry => entry.node === node);
        if (existing) existing.element = element;
        else fitNodes.push({ node, element });
    }
    function refit(force = false) {
        for (const { node, element } of fitNodes) {
            const probe = element.type === 'random-text' ? shared.elementItems(element, liveStatus).map(expandVariables).reduce((a, b) => (b.length > a.length ? b : a), '') : null;
            shared.fitText(node, shared.resolveNumericElement ? shared.resolveNumericElement(element, effectiveStatus()) : element, probe, { force });
        }
    }
    const handleFontsLoaded = () => refit(true);
    if (document.fonts) document.fonts.addEventListener('loadingdone', handleFontsLoaded);

    // A re-render mid-transition replaces every node and makes the animation jump, so it waits until the switch finishes.
    let transitioning = false, pendingRender = null;
    // Embedded widgets (music, goals, timers) keep their iframe across re-renders so they do not reload and flash.
    const embeds = new Map();
    let embedsKept = new Set();

    function playVideoElement(video) {
        if (!video || video.tagName !== 'VIDEO') return;
        video._playbackWanted = true;
        const request = video._playRequest = (video._playRequest || 0) + 1;
        if (isHidden()) {
            video._pausedByHidden = true;
            return;
        }
        delete video._pausedByHidden;
        const promise = video.play();
        if (promise && promise.catch) {
            promise.catch(() => {
                if (request !== video._playRequest || !video.isConnected || isHidden()) return;
                if (!video.muted) {
                    video.dataset.audioPending = 'true';
                    video.muted = true;
                    video.play().catch(() => {});
                    showAudioUnlockNotice();
                }
            });
        }
    }

    function initializeVideoElement(video) {
        if (!video || video._playbackInitialized) return;
        video._playbackInitialized = true;
        video._playbackWanted = video.autoplay;
        if (video.autoplay) playVideoElement(video);
    }

    let audioNoticeEl = null;
    function showAudioUnlockNotice() {
        if (audioNoticeEl || window.obsstudio || navigator.userAgent.includes('OBS/') || params.get('preview') !== 'true') return;
        audioNoticeEl = document.createElement('div');
        audioNoticeEl.id = 'audio-unlock-notice';
        audioNoticeEl.setAttribute('role', 'button');
        audioNoticeEl.setAttribute('aria-label', 'Click anywhere to enable audio');
        audioNoticeEl.style.cssText = 'position:fixed;bottom:14px;left:14px;z-index:99999;background:rgba(18,20,32,0.88);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);color:#fff;border:1px solid rgba(255,255,255,0.18);border-radius:24px;padding:8px 14px;font:600 12px/1 sans-serif;display:flex;align-items:center;gap:8px;cursor:pointer;box-shadow:0 4px 16px rgba(0,0,0,0.45);transition:opacity 0.2s;pointer-events:auto;user-select:none;';
        audioNoticeEl.innerHTML = '<svg style="width:14px;height:14px;flex:none;fill:currentColor" viewBox="0 0 24 24"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"/></svg><span>Click to enable audio</span>';
        document.body.appendChild(audioNoticeEl);
    }

    function removeAudioUnlockNotice() {
        if (audioNoticeEl) {
            audioNoticeEl.remove();
            audioNoticeEl = null;
        }
    }

    function unlockMediaAudio() {
        removeAudioUnlockNotice();
        root.querySelectorAll('video[data-audio-pending="true"]').forEach(video => {
            video.muted = false;
            delete video.dataset.audioPending;
            if (video.paused && video._playbackWanted) playVideoElement(video);
        });
        root.querySelectorAll('iframe[data-audio-pending="true"]').forEach(frame => {
            delete frame.dataset.audioPending;
            try {
                const vol = Number(frame.dataset.targetVolume);
                frame._ytMuted = false;
                frame.contentWindow?.postMessage(JSON.stringify({ event: 'command', func: 'unMute', args: [] }), '*');
                frame.contentWindow?.postMessage(JSON.stringify({ event: 'command', func: 'setVolume', args: [Number.isFinite(vol) ? vol : 100] }), '*');
            } catch {}
        });
    }
    ['click', 'touchstart', 'keydown'].forEach(evt => {
        window.addEventListener(evt, unlockMediaAudio, { passive: true, capture: true });
    });

    function ensureLayers() {
        let masked = root.querySelector(':scope > [data-overlay-layer="masked"]');
        let top = root.querySelector(':scope > [data-overlay-layer="top"]');
        if (!masked) {
            masked = document.createElement('div');
            masked.dataset.overlayLayer = 'masked';
            if (!managed) masked.id = 'overlay-masked-layer';
            masked.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;';
            root.appendChild(masked);
        }
        if (!top) {
            top = document.createElement('div');
            top.dataset.overlayLayer = 'top';
            if (!managed) top.id = 'overlay-top-layer';
            top.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;';
            root.appendChild(top);
        }
        return { masked, top };
    }

    function updateCutoutMask(overrideCutouts = null) {
        if (!currentOverlay) return;
        const canW = Number(currentOverlay.canvas?.width) || 1920;
        const canH = Number(currentOverlay.canvas?.height) || 1080;
        const cutouts = overrideCutouts || pageElements(currentOverlay).filter(el => el.type === 'cutout' && (cutoutStates.has(el.id) ? cutoutStates.get(el.id) : el.visible !== false));
        const { masked } = ensureLayers();
        const svg = root.querySelector('#overlay-cutout-svg');
        if (svg) svg.remove();
        if (!cutouts.length) {
            masked._lastMaskUrl = '';
            masked.style.removeProperty('-webkit-mask-image');
            masked.style.removeProperty('-webkit-mask-size');
            masked.style.removeProperty('-webkit-mask-repeat');
            masked.style.removeProperty('-webkit-mask-position');
            masked.style.removeProperty('-webkit-mask');
            masked.style.removeProperty('mask-image');
            masked.style.removeProperty('mask-size');
            masked.style.removeProperty('mask-repeat');
            masked.style.removeProperty('mask-position');
            masked.style.removeProperty('mask');
            return;
        }
        const hasFeather = cutouts.some(el => Number(el.cutout?.feather) > 0);
        let svgXml = '';

        if (!hasFeather) {
            // Fast single-pass vector path with fill-rule="evenodd".
            // Renders in a single hardware-accelerated pass without requiring offscreen mask buffers.
            const holePaths = cutouts.map(el => {
                const shape = el.cutout?.shape || 'rectangle';
                const x = Math.round(Number(el.x) || 0);
                const y = Math.round(Number(el.y) || 0);
                const w = Math.round(Number(el.width) || 0);
                const h = Math.round(Number(el.height) || 0);
                if (shape === 'circle') {
                    const cx = Math.round(x + w / 2);
                    const cy = Math.round(y + h / 2);
                    const rx = Math.round(w / 2);
                    const ry = Math.round(h / 2);
                    return `M ${cx - rx} ${cy} A ${rx} ${ry} 0 1 1 ${cx + rx} ${cy} A ${rx} ${ry} 0 1 1 ${cx - rx} ${cy} Z`;
                }
                const rad = Math.round(Math.max(0, Number(el.style?.borderRadius) || 0));
                const r = Math.max(0, Math.min(Math.min(w, h) / 2, shape === 'pill' ? Math.min(w, h) / 2 : rad));
                if (r <= 0) {
                    return `M ${x} ${y} H ${x + w} V ${y + h} H ${x} Z`;
                }
                return `M ${x + r} ${y} H ${x + w - r} A ${r} ${r} 0 0 1 ${x + w} ${y + r} V ${y + h - r} A ${r} ${r} 0 0 1 ${x + w - r} ${y + h} H ${x + r} A ${r} ${r} 0 0 1 ${x} ${y + h - r} V ${y + r} A ${r} ${r} 0 0 1 ${x + r} ${y} Z`;
            }).join(' ');

            svgXml = `<svg xmlns="http://www.w3.org/2000/svg" width="${canW}" height="${canH}" viewBox="0 0 ${canW} ${canH}"><path fill="white" fill-rule="evenodd" d="M 0 0 H ${canW} V ${canH} H 0 Z ${holePaths}"/></svg>`;
        } else {
            const filters = [];
            const shapes = cutouts.map(el => {
                const shape = el.cutout?.shape || 'rectangle';
                const feather = Math.round(Math.max(0, Math.min(100, Number(el.cutout?.feather) || 0)));
                let filterAttr = '';
                if (feather > 0) {
                    const filterId = `cutout-feather-${el.id}`;
                    filters.push(`<filter id="${filterId}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${feather / 2}"/></filter>`);
                    filterAttr = `filter="url(#${filterId})"`;
                }
                const x = Math.round(Number(el.x) || 0);
                const y = Math.round(Number(el.y) || 0);
                const w = Math.round(Number(el.width) || 0);
                const h = Math.round(Number(el.height) || 0);
                if (shape === 'circle') {
                    const cx = Math.round(x + w / 2);
                    const cy = Math.round(y + h / 2);
                    const rx = Math.round(w / 2);
                    const ry = Math.round(h / 2);
                    return `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="black" ${filterAttr}/>`;
                }
                if (shape === 'pill') {
                    const rx = Math.round(Math.min(w, h) / 2);
                    return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" ry="${rx}" fill="black" ${filterAttr}/>`;
                }
                const rad = Math.round(Math.max(0, Number(el.style?.borderRadius) || 0));
                return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rad}" ry="${rad}" fill="black" ${filterAttr}/>`;
            });
            svgXml = `<svg xmlns="http://www.w3.org/2000/svg" width="${canW}" height="${canH}" viewBox="0 0 ${canW} ${canH}"><defs>${filters.join('')}<mask id="m"><rect width="100%" height="100%" fill="white"/>${shapes.join('')}</mask></defs><rect width="100%" height="100%" fill="white" mask="url(#m)"/></svg>`;
        }

        const maskDataUrl = `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgXml)}")`;
        if (masked._lastMaskUrl === maskDataUrl) return;
        masked._lastMaskUrl = maskDataUrl;
        masked.style.setProperty('-webkit-mask-image', maskDataUrl);
        masked.style.setProperty('-webkit-mask-size', '100% 100%');
        masked.style.setProperty('-webkit-mask-repeat', 'no-repeat');
        masked.style.setProperty('-webkit-mask-position', '0 0');
        masked.style.setProperty('mask-image', maskDataUrl);
        masked.style.setProperty('mask-size', '100% 100%');
        masked.style.setProperty('mask-repeat', 'no-repeat');
        masked.style.setProperty('mask-position', '0 0');
    }

    function render(overlay) {
        if (closing) return;
        activeElements.set(runtimeId, overlay.elements);
        shared.pruneSourceCaches([...activeElements.values()].flat());
        if (transitioning) { pendingRender = overlay; return; }
        fitNodes.length = 0;
        currentOverlay = overlay;
        const speakerIds = new Set(overlay.elements.filter(element => element.type === 'speaker-badge').map(element => element.id));
        for (const [id, state] of speakerStates) if (!speakerIds.has(id)) {
            clearTimeout(state.timer);
            speakerStates.delete(id);
        }
        stopRandomTimers();
        slideshowsKept = new Set();
        embedsKept = new Set();
        elementNodesKept = new Set();
        tickingNodes.length = 0;
        alertNodes.length = 0;
        if (!managed) document.title = `StreamPulse — ${overlay.name}`;
        root.style.width = `${overlay.canvas.width}px`;
        root.style.height = `${overlay.canvas.height}px`;
        root.style.background = 'transparent';
        if (pagesOn(overlay) && !(overlay.pages.items || []).some(item => item.id === currentPage && item.enabled !== false)) currentPage = (overlay.pages.items.find(item => item.enabled !== false) || overlay.pages.items[0]).id;

        const { masked, top } = ensureLayers();
        if (overlay.canvas.gradient?.enabled && typeof shared.gradientStyle === 'function') {
            Object.assign(masked.style, shared.gradientStyle(overlay.canvas.gradient));
        } else {
            masked.style.background = overlay.canvas.background || 'transparent';
            masked.style.backgroundSize = '';
            masked.style.animation = '';
        }
        updateCutoutMask();

        const activeCutouts = pageElements(overlay).filter(el => el.type === 'cutout' && (cutoutStates.has(el.id) ? cutoutStates.get(el.id) : el.visible !== false));
        const maxCutoutZ = activeCutouts.length ? Math.max(...activeCutouts.map(c => Number(c.zIndex) || 0)) : -Infinity;

        const built = pageElements(overlay).map(element => {
            const existing = managed && (elementNodes.get(element.id) || embeds.get(element.id)?.node || slideshows.get(element.id)?.node);
            if (existing) {
                existing.style.filter = existing._presentationBaseFilter || '';
                existing.style.clipPath = existing._presentationBaseClip || '';
            }
            const node = buildNode(element);
            if (managed) {
                node._presentationBaseFilter = node.style.filter;
                node._presentationBaseClip = node.style.clipPath;
            }
            return node;
        });
        built.forEach(node => {
            node._layer = (node._isTopLayer || Number(node.style.zIndex || 0) > maxCutoutZ) ? 'top' : 'masked';
        });

        // Embeds on trigger pages stay loaded (hidden) so they already listen when the page takes over.
        if (pagesOn(overlay)) {
            const trig = new Set(overlay.pages.items.filter(item => item.trigger).map(item => item.id));
            for (const element of overlay.elements || []) {
                if (element.type !== 'embed' || element.visible === false || !trig.has(element.page) || element.page === currentPage) continue;
                const node = buildNode(element);
                node._layer = (node._isTopLayer || Number(node.style.zIndex || 0) > maxCutoutZ) ? 'top' : 'masked';
                node.style.visibility = 'hidden'; node.style.pointerEvents = 'none';
                built.push(node);
            }
        }

        [...masked.children, ...top.children].forEach(child => {
            if (!built.includes(child)) {
                stopAlerts(new Set([child]));
                shared.cleanupNode(child);
                child.remove();
            }
        });
        built.forEach(node => {
            const parent = node._layer === 'top' ? top : masked;
            if (node.parentNode !== parent) parent.appendChild(node);
        });
        built.forEach(node => {
            const v = node.querySelector(':scope > video');
            if (v) initializeVideoElement(v);
        });
        stopSlideshows(new Set([...slideshows.keys()].filter(id => !slideshowsKept.has(id))));
        for (const id of [...embeds.keys()]) if (!embedsKept.has(id)) embeds.delete(id);
        for (const id of [...elementNodes.keys()]) if (!elementNodesKept.has(id)) {
            const oldNode = elementNodes.get(id);
            if (oldNode) {
                shared.cleanupNode(oldNode);
                oldNode.remove();
            }
            elementNodes.delete(id);
        }
        updateCutoutMask();
        refit();
        if (!managed) checkViewportFit(overlay);
    }

    function buildNode(element) {
        const rawElement = element;
        if (shared.resolveNumericElement) element = shared.resolveNumericElement(element, effectiveStatus());
        if (element.type === 'pattern' || element.type === 'procedural-pattern') {
            const existing = slideshows.get(element.id);
            if (existing) {
                slideshowsKept.add(element.id);
                existing.node.dataset.pg = element.page || '';
                applyElementStyle(existing.node, element);
                existing.handle?.update?.(element, { preview: params.get('preview') === 'true', expand: expandVariables });
                shared.applyMediaFilter(existing.node, element);
                return existing.node;
            }
        }
        if (element.type === 'slideshow') {
            const sig = mediaContentSig(element);
            const existing = slideshows.get(element.id);
            if (existing && existing.sig === sig) {
                slideshowsKept.add(element.id);
                existing.node.dataset.pg = element.page || '';
                applyElementStyle(existing.node, element);
                shared.applyMediaFilter(existing.node, element);
                return existing.node;
            }
        }
        const embedSig = element.type === 'embed'
            ? `${mediaContentSig(element)}|${shared.embedUrl(expandVariables(element.src || ''), { serverPort: liveStatus?.serverPort })}`
            : element.type === 'video'
                ? `${mediaContentSig(element)}|${expandVariables(element.src || '')}`
                : '';
        if (embedSig) {
            const existing = embeds.get(element.id);
            if (existing && existing.sig === embedSig) {
                embedsKept.add(element.id);
                existing.node.dataset.pg = element.page || '';
                applyElementStyle(existing.node, element);
                shared.applyMediaFilter(existing.node, element);
                return existing.node;
            }
        }
        const existingNode = elementNodes.get(element.id);
        if (existingNode && existingNode._elementType === element.type) {
            elementNodesKept.add(element.id);
            if (element.type === 'alert') {
                if (existingNode._alertSig === JSON.stringify(element)) {
                    registerAlertNode(existingNode, element);
                    return existingNode;
                }
                stopAlerts(new Set([existingNode]));
            }
            existingNode.dataset.pg = element.page || '';
            applyElementStyle(existingNode, element);

            if (element.type === 'image') {
                syncImageNode(existingNode, element);
            } else if (element.type === 'icon') {
                shared.renderIcon(existingNode, expandVariables(element.content), element.style || {});
            } else if (element.type === 'qr') {
                const img = existingNode.querySelector(':scope > img');
                const targetSrc = shared.qrUrl(expandVariables(element.src || ''), element.qr);
                if (img && img.getAttribute('src') !== targetSrc) img.src = targetSrc;
            } else if (element.type === 'markdown') {
                const nextHtml = renderMarkdown(shared.elementContent(element), element);
                if (existingNode._mdHtml !== nextHtml) {
                    existingNode._mdHtml = nextHtml;
                    existingNode.innerHTML = nextHtml;
                }
            } else if (element.type === 'random-text') {
                const randSig = JSON.stringify({
                    items: shared.elementItems(element, liveStatus),
                    content: element.content,
                    random: element.random
                });
                if (existingNode._randomSig !== randSig) {
                    existingNode._randomSig = randSig;
                    setRandomText(existingNode, element);
                    const interval = Math.max(1, Number(element.random?.intervalSeconds) || 5) * 1000;
                    clearInterval(randomTimers.get(element.id));
                    randomTimers.set(element.id, setInterval(() => {
                        if (!isHidden()) setRandomText(existingNode, element);
                    }, interval));
                }
            } else if (element.type === 'game-list') {
                shared.renderGameList(existingNode, element, liveStatus.gamePlan);
            } else if (element.type === 'data-display') {
                shared.renderVariableDisplay(existingNode, element, effectiveStatus());
            } else if (element.type === 'speaker-badge') {
                const st = speakerState(element);
                shared.renderSpeakerBadge(existingNode, element, { preview: params.get('preview') === 'true', speaking: Boolean(st?.speaking), status: effectiveStatus() });
            } else if (element.type === 'poll') {
                window.PollWidget.render(existingNode, element, window.PollWidget.resolvePoll ? window.PollWidget.resolvePoll(liveStatus, element.poll) : liveStatus.poll, { preview: params.get('preview') === 'true' });
            } else if (element.type === 'progress') {
                shared.renderProgress(existingNode, element, expandVariables);
            } else if (element.type === 'alert') {
                shared.prepareAlertNode(existingNode, element);
                registerAlertNode(existingNode, element);
            } else if (element.type === 'shape') {
                existingNode.setAttribute('aria-hidden', 'true');
            } else if (element.type === 'cutout') {
                existingNode.setAttribute('aria-hidden', 'true');
                existingNode.style.pointerEvents = 'none';
                existingNode.style.background = 'transparent';
                shared.applyBorderEffects(existingNode, element.style || {}, element);
                existingNode._isTopLayer = true;
            } else if (element.type === 'text' && element.cycle?.enabled) {
                setCycleNode(existingNode, element);
            } else {
                if (existingNode._cycleHandle?.stop) {
                    try { existingNode._cycleHandle.stop(); } catch {}
                    existingNode._cycleHandle = null;
                    existingNode.replaceChildren();
                }
                setNodeText(existingNode, expandInlineText(shared.elementContent(element) || ''), element);
            }

            const tickSource = element.type === 'progress' ? `${element.content} ${element.progress?.label}` : shared.elementContent(element);
            if (element.type === 'poll' || (['text', 'markdown', 'progress'].includes(element.type) && shared.hasTicking(tickSource))) tickingNodes.push({ node: existingNode, element });
            if (element.textFit && element.textFit !== 'none') registerFitNode(existingNode, rawElement);
            shared.applyMediaFilter(existingNode, element);
            return existingNode;
        }

        {
            const node = document.createElement('div');
            node._elementType = element.type;
            if (element.id && !['slideshow', 'pattern', 'procedural-pattern', 'video', 'embed'].includes(element.type)) {
                elementNodes.set(element.id, node);
                elementNodesKept.add(element.id);
            }
            node.dataset.pg = element.page || '';
            node.dataset.elementId = element.id || '';
            node.className = `overlay-element overlay-${element.type}`;
            applyElementStyle(node, element);
            if (element.type === 'video') {
                const yt = shared.parseYouTubeUrl(expandVariables(element.src || ''));
                if (yt) {
                    const frame = document.createElement('iframe');
                    const v = element.video || {};
                    const auto = v.autoplay !== false;
                    const hasSound = Boolean(v.sound === true || (v.sound !== false && v.muted === false));
                    frame.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
                    frame.referrerPolicy = 'strict-origin-when-cross-origin';
                    frame.style.cssText = 'width:100%;height:100%;border:0;';
                    frame.src = shared.embedUrl(expandVariables(element.src || ''), { autoplay: auto, loop: v.loop !== false, sound: hasSound });
                    frame._ytPlaying = auto;
                    frame._ytMuted = !hasSound;
                    const volume = Math.max(0, Math.min(100, Number.isFinite(Number(v.volume)) ? Number(v.volume) : 100));
                    frame.dataset.hasSound = hasSound ? 'true' : 'false';
                    frame.dataset.targetVolume = String(volume);
                    const isObs = Boolean(window.obsstudio || (navigator.userAgent && navigator.userAgent.includes('OBS/')));
                    if (hasSound && !isObs) {
                        frame.dataset.audioPending = 'true';
                        showAudioUnlockNotice();
                    }
                    frame.addEventListener('load', () => {
                        try {
                            frame.contentWindow?.postMessage(JSON.stringify({ event: 'listening' }), '*');
                            if (!frame._ytMuted && (isObs || !frame.dataset.audioPending)) {
                                frame.contentWindow?.postMessage(JSON.stringify({ event: 'command', func: 'unMute', args: [] }), '*');
                                frame.contentWindow?.postMessage(JSON.stringify({ event: 'command', func: 'setVolume', args: [volume] }), '*');
                            } else {
                                frame.contentWindow?.postMessage(JSON.stringify({ event: 'command', func: 'mute', args: [] }), '*');
                            }
                        } catch {}
                    });
                    node.appendChild(frame);
                } else {
                    const media = document.createElement('video');
                    media.src = expandVariables(element.src || '');
                    const v = element.video || {};
                    const auto = v.autoplay !== false;
                    const hasSound = Boolean(v.sound === true || (v.sound !== false && v.muted === false));
                    const volume = Math.max(0, Math.min(1, (Number.isFinite(Number(v.volume)) ? Number(v.volume) : 100) / 100));
                    media.autoplay = auto;
                    if (!auto) media.preload = 'auto';
                    media.loop = v.loop !== false;
                    media.playsInline = true;
                    media.dataset.hasSound = hasSound ? 'true' : 'false';
                    media.dataset.targetVolume = String(volume);
                    media.muted = !hasSound;
                    media.volume = volume;
                    media.addEventListener('play', () => {
                        if (!media.paused) media._playbackWanted = true;
                    });
                    media.addEventListener('pause', () => {
                        if (media.paused && !media._pausedByHidden) {
                            media._playbackWanted = false;
                            media._playRequest = (media._playRequest || 0) + 1;
                        }
                    });
                    media.draggable = false;
                    media.style.width = '100%';
                    media.style.height = '100%';
                    node.appendChild(media);
                    if (shared.syncBlurFillMedia) {
                        shared.syncBlurFillMedia(node, {
                            media,
                            kind: 'video',
                            src: media.getAttribute('src') || '',
                            fit: element.style?.objectFit || 'cover',
                            focusX: element.style?.focusX ?? 50,
                            focusY: element.style?.focusY ?? 50,
                            blurFill: element.style?.blurFill,
                            skipShadowOnMedia: true
                        });
                    } else {
                        media.style.objectFit = element.style?.objectFit || 'cover';
                        media.style.objectPosition = `${element.style?.focusX ?? 50}% ${element.style?.focusY ?? 50}%`;
                    }
                }
            } else if (element.type === 'image') {
                syncImageNode(node, element);
            } else if (element.type === 'icon') {
                shared.renderIcon(node, expandVariables(element.content), element.style || {});
            } else if (element.type === 'qr') {
                const img = document.createElement('img');
                img.src = shared.qrUrl(expandVariables(element.src || ''), element.qr);
                img.draggable = false;
                img.style.cssText = 'width:100%;height:100%;object-fit:contain;display:block;';
                node.appendChild(img);
            } else if (element.type === 'embed') {
                const frame = document.createElement('iframe');
                const rawUrl = expandVariables(element.src || '');
                const isYt = Boolean(shared.parseYouTubeUrl && shared.parseYouTubeUrl(rawUrl));
                const v = element.video || {};
                const auto = v.autoplay !== false;
                const hasSound = Boolean(v.sound === true || (v.sound !== false && v.muted === false));
                frame.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
                const resolvedUrl = shared.embedUrl(rawUrl, {
                    ...(isYt ? { autoplay: auto, loop: v.loop !== false, sound: hasSound } : {}),
                    serverPort: liveStatus?.serverPort
                }) || 'about:blank';
                if (isYt) {
                    frame.referrerPolicy = 'strict-origin-when-cross-origin';
                    frame._ytPlaying = auto;
                    frame._ytMuted = !hasSound;
                    const volume = Math.max(0, Math.min(100, Number.isFinite(Number(v.volume)) ? Number(v.volume) : 100));
                    frame.dataset.hasSound = hasSound ? 'true' : 'false';
                    frame.dataset.targetVolume = String(volume);
                    const isObs = Boolean(window.obsstudio || (navigator.userAgent && navigator.userAgent.includes('OBS/')));
                    if (hasSound && !isObs) {
                        frame.dataset.audioPending = 'true';
                        showAudioUnlockNotice();
                    }
                    frame.addEventListener('load', () => {
                        try {
                            frame.contentWindow?.postMessage(JSON.stringify({ event: 'listening' }), '*');
                            if (!frame._ytMuted && (isObs || !frame.dataset.audioPending)) {
                                frame.contentWindow?.postMessage(JSON.stringify({ event: 'command', func: 'unMute', args: [] }), '*');
                                frame.contentWindow?.postMessage(JSON.stringify({ event: 'command', func: 'setVolume', args: [volume] }), '*');
                            } else {
                                frame.contentWindow?.postMessage(JSON.stringify({ event: 'command', func: 'mute', args: [] }), '*');
                            }
                        } catch {}
                    });
                } else {
                    let sameHost = false;
                    try {
                        const resolvedParsed = new URL(resolvedUrl, location.href);
                        sameHost = resolvedParsed.origin === location.origin || resolvedParsed.hostname === location.hostname;
                    } catch { /* invalid URL stays sandboxed */ }
                    frame.sandbox = 'allow-forms allow-popups allow-scripts allow-presentation' + (sameHost ? ' allow-same-origin' : '');
                    frame.referrerPolicy = 'no-referrer';
                }
                frame.style.cssText = 'width:100%;height:100%;border:0;';
                frame.src = resolvedUrl;
                node.appendChild(frame);
            } else if (element.type === 'markdown') {
                node.innerHTML = renderMarkdown(shared.elementContent(element), element);
            } else if (element.type === 'random-text') {
                node._randomSig = JSON.stringify({
                    items: shared.elementItems(element, liveStatus),
                    content: element.content,
                    random: element.random
                });
                setRandomText(node, element);
                const interval = Math.max(1, Number(element.random?.intervalSeconds) || 5) * 1000;
                clearInterval(randomTimers.get(element.id));
                randomTimers.set(element.id, setInterval(() => {
                    if (!isHidden()) setRandomText(node, element);
                }, interval));
            } else if (element.type === 'slideshow') {
                slideshows.get(element.id)?.handle.stop();
                slideshows.set(element.id, { sig: mediaContentSig(element), node, handle: shared.mountSlideshow(node, element, { onState: state => reportSlideshow(element.id, state) }) });
                slideshowsKept.add(element.id);
            } else if (element.type === 'pattern' || element.type === 'procedural-pattern') {
                slideshows.get(element.id)?.handle.stop();
                const sig = `${mediaContentSig(element)}|${expandVariables(element.src || '')}`;
                slideshows.set(element.id, { sig, node, handle: shared.mountPattern(node, element, { preview: params.get('preview') === 'true', expand: expandVariables }) });
                slideshowsKept.add(element.id);
            } else if (element.type === 'game-list') {
                shared.renderGameList(node, element, liveStatus.gamePlan);
            } else if (element.type === 'data-display') {
                shared.renderVariableDisplay(node, element, effectiveStatus());
            } else if (element.type === 'speaker-badge') {
                const st = speakerState(element);
                shared.renderSpeakerBadge(node, element, { preview: params.get('preview') === 'true', speaking: Boolean(st?.speaking), status: effectiveStatus() });
            } else if (element.type === 'poll') {
                window.PollWidget.render(node, element, window.PollWidget.resolvePoll ? window.PollWidget.resolvePoll(liveStatus, element.poll) : liveStatus.poll, { preview: params.get('preview') === 'true' });
            } else if (element.type === 'progress') {
                shared.renderProgress(node, element, expandVariables);
            } else if (element.type === 'alert') {
                shared.prepareAlertNode(node, element);
                registerAlertNode(node, element);
            } else if (element.type === 'shape') {
                node.setAttribute('aria-hidden', 'true');
            } else if (element.type === 'cutout') {
                node.setAttribute('aria-hidden', 'true');
                node.style.pointerEvents = 'none';
                node.style.background = 'transparent';
                shared.applyBorderEffects(node, element.style || {}, element);
                node._isTopLayer = true;
            } else if (element.type === 'text' && element.cycle?.enabled) {
                setCycleNode(node, element);
            } else {
                setNodeText(node, expandInlineText(shared.elementContent(element) || ''), element);
            }
            const tickSource = element.type === 'progress' ? `${element.content} ${element.progress?.label}` : shared.elementContent(element);
            if (element.type === 'poll' || (['text', 'markdown', 'progress'].includes(element.type) && shared.hasTicking(tickSource))) tickingNodes.push({ node, element });
            if (element.textFit && element.textFit !== 'none') registerFitNode(node, rawElement);
            if (embedSig) { embeds.set(element.id, { sig: embedSig, node }); embedsKept.add(element.id); }
            shared.applyMediaFilter(node, element);
            return node;
        }
    }

    const Motion = window.StreamPulseMotion;
    const MORPH_EASINGS = new Proxy({}, { get: (_, name) => Motion.toCss(String(name)) });
    const evalMorphEase = (name, t) => Motion.evaluate(name, t);

    // Smoothly morphs all mounted elements on the active page between layout variants (orthogonal to page rotation).
    let variantSwitchTimer = null;
    let variantSwitchRaf = 0;
    let variantCutoutRaf = 0;
    let variantDelayTimer = null;
    let pageDelayTimer = null;
    let variantMessageGeneration = 0;
    const exitingVariantNodes = new Map();
    const variantStyledNodes = new Set();

    function mountedNode(id) {
        return [elementNodes.get(id), embeds.get(id)?.node, slideshows.get(id)?.node].find(node => node?.isConnected) || null;
    }

    function clearVariantTransition(node) {
        node.style.transition = '';
        node.style.willChange = '';
        variantStyledNodes.delete(node);
    }

    function restoreExitingNode(id, node) {
        exitingVariantNodes.delete(id);
        clearVariantTransition(node);
        node.style.pointerEvents = node._elementType === 'cutout' ? 'none' : '';
    }

    function removeExitedNode(id, node) {
        exitingVariantNodes.delete(id);
        variantStyledNodes.delete(node);
        stopAlerts(new Set([node]));
        if (slideshows.get(id)?.node === node) stopSlideshows(new Set([id]));
        if (embeds.get(id)?.node === node) embeds.delete(id);
        if (elementNodes.get(id) === node) {
            elementNodes.delete(id);
            clearInterval(randomTimers.get(id));
            randomTimers.delete(id);
        }
        for (const list of [fitNodes, tickingNodes, alertNodes]) {
            for (let i = list.length - 1; i >= 0; i--) if (list[i].node === node) list.splice(i, 1);
        }
        shared.cleanupNode(node);
        node.remove();
    }

    function switchVariant(nextVariantId, transitionOverride = null) {
        if (!currentOverlay || !variantsOn(currentOverlay) || !nextVariantId || nextVariantId === currentVariant) return;
        const previousVariant = currentVariant;
        clearTimeout(variantSwitchTimer);
        variantSwitchTimer = null;
        if (variantSwitchRaf) { cancelAnimationFrame(variantSwitchRaf); variantSwitchRaf = 0; }
        if (variantCutoutRaf) { cancelAnimationFrame(variantCutoutRaf); variantCutoutRaf = 0; }

        const beforeMap = new Map();
        for (const el of pageElements(currentOverlay, currentPage, { includeHiddenAll: true, variantId: previousVariant })) {
            beforeMap.set(el.id, el);
        }
        currentVariant = nextVariantId;
        const afterList = pageElements(currentOverlay, currentPage, { includeHiddenAll: true, variantId: currentVariant });
        const ms = transitionOverride?.durationMs !== undefined && Number.isFinite(Number(transitionOverride.durationMs))
            ? Math.max(0, Math.min(5000, Math.round(Number(transitionOverride.durationMs))))
            : (currentOverlay.variants?.transitionMs ?? 380);
        const easeKey = transitionOverride?.easing || currentOverlay.variants?.transitionEasing || 'smooth';
        const cssEase = MORPH_EASINGS[easeKey] || MORPH_EASINGS.smooth;
        if (ms <= 0 || isHidden()) {
            for (const [id, node] of [...exitingVariantNodes]) restoreExitingNode(id, node);
            for (const node of [...variantStyledNodes]) clearVariantTransition(node);
            render(currentOverlay);
            return;
        }

        const { masked, top } = ensureLayers();
        const activeCutouts = afterList.filter(el => el.type === 'cutout' && (cutoutStates.has(el.id) ? cutoutStates.get(el.id) : el.visible !== false));
        const maxCutoutZ = activeCutouts.length ? Math.max(...activeCutouts.map(c => Number(c.zIndex) || 0)) : -Infinity;
        const morphed = [];
        const entering = [];
        const exiting = [];

        for (const afterEl of afterList) {
            const prevEl = beforeMap.get(afterEl.id);
            const wasVis = prevEl ? prevEl.visible !== false : false;
            const nowVis = afterEl.visible !== false;
            if (!wasVis && !nowVis) continue;
            if (wasVis && !nowVis) {
                const node = mountedNode(afterEl.id);
                if (node) exitingVariantNodes.set(afterEl.id, node);
                continue;
            }
            const leaving = exitingVariantNodes.get(afterEl.id);
            const resumeOpacity = leaving?.isConnected ? getComputedStyle(leaving).opacity : '0';
            if (leaving) restoreExitingNode(afterEl.id, leaving);
            const node = buildNode(afterEl);
            if (leaving && leaving !== node) removeExitedNode(afterEl.id, leaving);
            variantStyledNodes.add(node);
            node._layer = (node._isTopLayer || Number(node.style.zIndex || 0) > maxCutoutZ) ? 'top' : 'masked';
            const parent = node._layer === 'top' ? top : masked;
            if (node.parentNode !== parent) parent.appendChild(node);
            if (!wasVis && nowVis) {
                const video = node.querySelector(':scope > video');
                if (video) initializeVideoElement(video);
                applyElementStyle(node, afterEl);
                let targetFitted = null;
                if (afterEl.textFit && afterEl.textFit !== 'none' && shared.fitText) {
                    const probe = afterEl.type === 'random-text'
                        ? shared.elementItems(afterEl, liveStatus).map(expandVariables).reduce((a, b) => (b.length > a.length ? b : a), '')
                        : null;
                    shared.fitText(node, shared.resolveNumericElement ? shared.resolveNumericElement(afterEl, effectiveStatus()) : afterEl, probe, { force: true });
                    targetFitted = node._fittedFontSize || null;
                }
                node.style.visibility = '';
                node.style.opacity = resumeOpacity;
                node.style.willChange = 'opacity';
                entering.push({ node, afterEl, targetFitted });
            } else if (prevEl) {
                const isAutoFit = Boolean(((afterEl.textFit && afterEl.textFit !== 'none') || (prevEl.textFit && prevEl.textFit !== 'none')) && shared.fitText);
                let prevFitted = Number(prevEl.style?.fontSize) || 32;
                let targetFitted = null;
                if (isAutoFit) {
                    const afterProbe = afterEl.type === 'random-text'
                        ? shared.elementItems(afterEl, liveStatus).map(expandVariables).reduce((a, b) => (b.length > a.length ? b : a), '')
                        : null;
                    if (afterEl.textFit && afterEl.textFit !== 'none') {
                        applyElementStyle(node, afterEl);
                        shared.fitText(node, shared.resolveNumericElement ? shared.resolveNumericElement(afterEl, effectiveStatus()) : afterEl, afterProbe, { force: true });
                        targetFitted = node._fittedFontSize || Number(afterEl.style?.fontSize) || 32;
                    }
                    applyElementStyle(node, prevEl);
                    if (prevEl.textFit && prevEl.textFit !== 'none') {
                        shared.fitText(node, shared.resolveNumericElement ? shared.resolveNumericElement(prevEl, effectiveStatus()) : prevEl, afterProbe, { force: true });
                        prevFitted = node._fittedFontSize || prevFitted;
                    }
                    node.style.fontSize = `${prevFitted}px`;
                } else {
                    applyElementStyle(node, prevEl);
                }
                node.style.visibility = '';
                node.style.opacity = String(prevEl.style?.opacity ?? 1);
                node.style.willChange = 'left, top, width, height, transform, opacity, border-radius, font-size, padding';
                morphed.push({ node, prevEl, afterEl, targetFitted });
            }
        }

        // Includes nodes still fading out from an interrupted switch.
        for (const [id, node] of exitingVariantNodes) {
            node.style.transition = `opacity ${ms}ms ${cssEase}`;
            node.style.willChange = 'opacity';
            variantStyledNodes.add(node);
            exiting.push({ node, id });
        }

        const propList = ['left', 'top', 'width', 'height', 'transform', 'opacity', 'border-radius', 'font-size', 'padding'];
        const transitionCss = propList.map(p => `${p} ${ms}ms ${cssEase}`).join(', ');
        const hasCutout = activeCutouts.length > 0 || [...beforeMap.values()].some(e => e.type === 'cutout');

        variantSwitchRaf = requestAnimationFrame(() => {
            variantSwitchRaf = 0;
            for (const { node, afterEl } of morphed) {
                node.style.transition = transitionCss;
                applyElementStyle(node, afterEl);
                node.style.opacity = String(afterEl.style?.opacity ?? 1);
            }
            for (const { node, afterEl } of entering) {
                node.style.transition = `opacity ${ms}ms ${cssEase}`;
                node.style.opacity = String(afterEl.style?.opacity ?? 1);
            }
            for (const { node } of exiting) {
                node.style.opacity = '0';
                node.style.pointerEvents = 'none';
            }
            if (hasCutout) {
                const startT = performance.now();
                const pumpCutout = now => {
                    updateCutoutMask();
                    if (now - startT < ms + 40) variantCutoutRaf = requestAnimationFrame(pumpCutout);
                    else variantCutoutRaf = 0;
                };
                variantCutoutRaf = requestAnimationFrame(pumpCutout);
            }
        });

        variantSwitchTimer = setTimeout(() => {
            variantSwitchTimer = null;
            if (variantCutoutRaf) { cancelAnimationFrame(variantCutoutRaf); variantCutoutRaf = 0; }
            for (const { node, afterEl } of [...morphed, ...entering]) {
                clearVariantTransition(node);
                if (afterEl.textFit && afterEl.textFit !== 'none' && shared.fitText) {
                    const probe = afterEl.type === 'random-text'
                        ? shared.elementItems(afterEl, liveStatus).map(expandVariables).reduce((a, b) => (b.length > a.length ? b : a), '')
                        : null;
                    shared.fitText(node, shared.resolveNumericElement ? shared.resolveNumericElement(afterEl, effectiveStatus()) : afterEl, probe);
                }
            }
            // A render or page switch may have shown an exiting element again and reused its node.
            const visibleIds = new Set(pageElements(currentOverlay).map(el => el.id));
            for (const { node, id } of exiting) {
                if (visibleIds.has(id) && mountedNode(id) === node) restoreExitingNode(id, node);
                else removeExitedNode(id, node);
            }
            variantStyledNodes.clear();
            updateCutoutMask();
        }, ms + 32);
    }

    let morphElementsTimer = null;
    let morphElementsRaf = 0;
    let morphCutoutRaf = 0;
    const morphExitingNodes = new Map();
    const morphStyledNodes = new Set();

    function clearMorphTransition(node) {
        node.style.transition = '';
        node.style.willChange = '';
        delete node._spMorphing;
        morphStyledNodes.delete(node);
    }

    function morphElements(nextElements, { durationMs = 420, easing = 'quint-out' } = {}) {
        if (!managed || closing || !currentOverlay || !Array.isArray(nextElements)) return;
        clearTimeout(morphElementsTimer);
        morphElementsTimer = null;
        if (morphElementsRaf) { cancelAnimationFrame(morphElementsRaf); morphElementsRaf = 0; }
        if (morphCutoutRaf) { cancelAnimationFrame(morphCutoutRaf); morphCutoutRaf = 0; }

        const prevList = Array.isArray(currentOverlay.elements) ? currentOverlay.elements : [];
        const beforeMap = new Map(prevList.map(el => [el.id, el]));
        currentOverlay = { ...currentOverlay, elements: nextElements };

        const ms = Number.isFinite(Number(durationMs)) ? Math.max(0, Math.min(5000, Math.round(Number(durationMs)))) : 420;
        const cssEase = MORPH_EASINGS[easing] || MORPH_EASINGS['quint-out'] || MORPH_EASINGS.smooth;
        if (ms <= 0 || deterministic || isHidden()) {
            for (const [id, node] of [...morphExitingNodes]) {
                morphExitingNodes.delete(id);
                clearMorphTransition(node);
                removeExitedNode(id, node);
            }
            for (const node of [...morphStyledNodes]) clearMorphTransition(node);
            render(currentOverlay);
            return;
        }

        const { masked, top } = ensureLayers();
        const activeCutouts = nextElements.filter(el => el.type === 'cutout' && (cutoutStates.has(el.id) ? cutoutStates.get(el.id) : el.visible !== false));
        const maxCutoutZ = activeCutouts.length ? Math.max(...activeCutouts.map(c => Number(c.zIndex) || 0)) : -Infinity;
        const morphed = [];
        const entering = [];
        const exiting = [];

        for (const afterEl of nextElements) {
            const prevEl = beforeMap.get(afterEl.id);
            const wasVis = prevEl ? prevEl.visible !== false : false;
            const nowVis = afterEl.visible !== false;
            if (!wasVis && !nowVis) continue;
            if (wasVis && !nowVis) {
                const node = mountedNode(afterEl.id);
                if (node) morphExitingNodes.set(afterEl.id, node);
                continue;
            }
            const leaving = morphExitingNodes.get(afterEl.id);
            const resumeOpacity = leaving?.isConnected ? getComputedStyle(leaving).opacity : '0';
            if (leaving) {
                morphExitingNodes.delete(afterEl.id);
                clearMorphTransition(leaving);
            }
            const node = buildNode(afterEl);
            if (leaving && leaving !== node) removeExitedNode(afterEl.id, leaving);
            morphStyledNodes.add(node);
            node._spMorphing = true;
            node._layer = (node._isTopLayer || Number(node.style.zIndex || 0) > maxCutoutZ) ? 'top' : 'masked';
            const parent = node._layer === 'top' ? top : masked;
            if (node.parentNode !== parent) parent.appendChild(node);
            if (!wasVis && nowVis) {
                const video = node.querySelector(':scope > video');
                if (video) initializeVideoElement(video);
                applyElementStyle(node, afterEl);
                let targetFitted = null;
                if (afterEl.textFit && afterEl.textFit !== 'none' && shared.fitText) {
                    const probe = afterEl.type === 'random-text'
                        ? shared.elementItems(afterEl, liveStatus).map(expandVariables).reduce((a, b) => (b.length > a.length ? b : a), '')
                        : null;
                    shared.fitText(node, shared.resolveNumericElement ? shared.resolveNumericElement(afterEl, effectiveStatus()) : afterEl, probe, { force: true });
                    targetFitted = node._fittedFontSize || null;
                }
                node.style.visibility = '';
                node.style.opacity = resumeOpacity;
                node.style.willChange = 'opacity';
                entering.push({ node, afterEl, targetFitted });
            } else if (prevEl) {
                const isAutoFit = Boolean(((afterEl.textFit && afterEl.textFit !== 'none') || (prevEl.textFit && prevEl.textFit !== 'none')) && shared.fitText);
                let prevFitted = Number(prevEl.style?.fontSize) || 32;
                let targetFitted = null;
                if (isAutoFit) {
                    const afterProbe = afterEl.type === 'random-text'
                        ? shared.elementItems(afterEl, liveStatus).map(expandVariables).reduce((a, b) => (b.length > a.length ? b : a), '')
                        : null;
                    if (afterEl.textFit && afterEl.textFit !== 'none') {
                        applyElementStyle(node, afterEl);
                        shared.fitText(node, shared.resolveNumericElement ? shared.resolveNumericElement(afterEl, effectiveStatus()) : afterEl, afterProbe, { force: true });
                        targetFitted = node._fittedFontSize || Number(afterEl.style?.fontSize) || 32;
                    }
                    applyElementStyle(node, prevEl);
                    if (prevEl.textFit && prevEl.textFit !== 'none') {
                        shared.fitText(node, shared.resolveNumericElement ? shared.resolveNumericElement(prevEl, effectiveStatus()) : prevEl, afterProbe, { force: true });
                        prevFitted = node._fittedFontSize || prevFitted;
                    }
                    node.style.fontSize = `${prevFitted}px`;
                } else {
                    applyElementStyle(node, prevEl);
                }
                node.style.visibility = '';
                node.style.opacity = String(prevEl.style?.opacity ?? 1);
                node.style.willChange = 'left, top, width, height, transform, opacity, border-radius, font-size, padding';
                morphed.push({ node, prevEl, afterEl, targetFitted });
            }
        }

        for (const [id, node] of morphExitingNodes) {
            node._spMorphing = true;
            node.style.transition = `opacity ${ms}ms ${cssEase}`;
            node.style.willChange = 'opacity';
            morphStyledNodes.add(node);
            exiting.push({ node, id });
        }

        const propList = [
            'left', 'top', 'width', 'height', 'transform', 'opacity', 'border-radius',
            'font-size', 'padding', 'color', 'background-color', 'border-color', 'box-shadow', 'filter'
        ];
        const transitionCss = propList.map(p => `${p} ${ms}ms ${cssEase}`).join(', ');
        const hasCutout = activeCutouts.length > 0 || prevList.some(e => e.type === 'cutout');

        morphElementsRaf = requestAnimationFrame(() => {
            morphElementsRaf = 0;
            for (const { node, afterEl, targetFitted } of morphed) {
                node.style.transition = transitionCss;
                applyElementStyle(node, afterEl);
                if (targetFitted != null) node.style.fontSize = `${targetFitted}px`;
                node.style.opacity = String(afterEl.style?.opacity ?? 1);
                node._presentationBaseOpacity = Number(afterEl.style?.opacity ?? 1);
                node._presentationBaseFilter = node.style.filter;
            }
            for (const { node, afterEl } of entering) {
                node.style.transition = `opacity ${ms}ms ${cssEase}`;
                node.style.opacity = String(afterEl.style?.opacity ?? 1);
                node._presentationBaseOpacity = Number(afterEl.style?.opacity ?? 1);
            }
            for (const { node } of exiting) {
                node.style.opacity = '0';
                node.style.pointerEvents = 'none';
            }
            if (hasCutout) {
                const startT = performance.now();
                const pumpCutout = now => {
                    updateCutoutMask();
                    if (now - startT < ms + 40) morphCutoutRaf = requestAnimationFrame(pumpCutout);
                    else morphCutoutRaf = 0;
                };
                morphCutoutRaf = requestAnimationFrame(pumpCutout);
            }
        });

        morphElementsTimer = setTimeout(() => {
            morphElementsTimer = null;
            if (morphCutoutRaf) { cancelAnimationFrame(morphCutoutRaf); morphCutoutRaf = 0; }
            for (const { node, afterEl } of [...morphed, ...entering]) {
                clearMorphTransition(node);
                if (afterEl.textFit && afterEl.textFit !== 'none' && shared.fitText) {
                    const probe = afterEl.type === 'random-text'
                        ? shared.elementItems(afterEl, liveStatus).map(expandVariables).reduce((a, b) => (b.length > a.length ? b : a), '')
                        : null;
                    shared.fitText(node, shared.resolveNumericElement ? shared.resolveNumericElement(afterEl, effectiveStatus()) : afterEl, probe);
                }
            }
            const visibleIds = new Set(nextElements.filter(el => el.visible !== false).map(el => el.id));
            for (const { node, id } of exiting) {
                morphExitingNodes.delete(id);
                if (visibleIds.has(id) && mountedNode(id) === node) clearMorphTransition(node);
                else removeExitedNode(id, node);
            }
            morphStyledNodes.clear();
            updateCutoutMask();
        }, ms + 32);
    }

    // Swaps only the page's own elements, so shared elements keep running through the transition.
    let pageSwitchTimer = null;
    let cutoutMorphRaf = 0;
    let cancelPageSwitch = null;
    let pageSwitchGeneration = 0;
    let pageSwitchRaf = 0;
    function switchPage(nextId) {
        if (!currentOverlay || !pagesOn(currentOverlay) || nextId === currentPage || !nextId) return;
        if (cancelPageSwitch) {
            const finishPrevious = cancelPageSwitch;
            cancelPageSwitch = null;
            clearTimeout(pageSwitchTimer);
            pageSwitchTimer = null;
            finishPrevious();
        }
        if (pageSwitchRaf) { cancelAnimationFrame(pageSwitchRaf); pageSwitchRaf = 0; }
        const generation = ++pageSwitchGeneration;
        const pages = currentOverlay.pages;
        const previous = currentPage;
        const beforeShared = new Map();
        const beforeCutouts = new Map();
        for (const el of pageElements(currentOverlay, previous, { includeHiddenShared: true })) {
            if (el.page === '*') beforeShared.set(el.id, el);
            if (el.type === 'cutout' && (cutoutStates.has(el.id) ? cutoutStates.get(el.id) : el.visible !== false)) {
                beforeCutouts.set(el.id, el);
            }
        }

        currentPage = nextId;
        if (!isHidden()) shared.refreshCsvTables(liveStatus, pageElements(currentOverlay), currentOverlay.elements).then(changed => {
            if (changed && currentOverlay) render(currentOverlay);
        });
        triggerPageVarRotations(nextId);
        const { masked, top } = ensureLayers();
        const activeCutouts = pageElements(currentOverlay).filter(el => el.type === 'cutout' && (cutoutStates.has(el.id) ? cutoutStates.get(el.id) : el.visible !== false));
        const maxCutoutZ = activeCutouts.length ? Math.max(...activeCutouts.map(c => Number(c.zIndex) || 0)) : -Infinity;

        const allNodes = [...masked.children, ...top.children];
        const outgoing = allNodes.filter(node => node.dataset.pg && node.dataset.pg !== '*' && node.dataset.pg === previous);
        const gone = new Set(outgoing);
        stopAlerts(gone);
        const prune = list => {
            for (let i = list.length - 1; i >= 0; i--) {
                if (gone.has(list[i].node)) {
                    if (list[i].node._alertPreviewHandle) {
                        list[i].node._alertPreviewHandle.stop();
                        list[i].node._alertPreviewHandle = null;
                    }
                    list.splice(i, 1);
                }
            }
        };
        [fitNodes, tickingNodes, alertNodes].forEach(prune);
        const prevTrigger = !!currentOverlay.pages.items.find(item => item.id === previous)?.trigger;
        for (const element of currentOverlay.elements || []) if (element.page === previous && element.page !== '*' && !(prevTrigger && element.type === 'embed')) embeds.delete(element.id);
        for (const element of currentOverlay.elements || []) if (element.page === previous && element.page !== '*') elementNodes.delete(element.id);
        stopSlideshows(new Set((currentOverlay.elements || []).filter(element => element.page === previous && element.page !== '*').map(element => element.id)));
        for (const element of currentOverlay.elements || []) {
            if (element.page !== previous || element.page === '*') continue;
            clearInterval(randomTimers.get(element.id));
            randomTimers.delete(element.id);
        }
        const isStates = pages.kind ? pages.kind === 'states' : pages.transition === 'morph';
        const kind = isStates ? pages.transition : (pages.transition === 'fade' || pages.transition === 'slide' ? pages.transition : 'none');
        const ms = !kind || kind === 'none' ? 0 : pages.transitionMs;
        const isMorph = kind === 'morph' || (!kind && pages.kind === 'states');
        const enterExit = pages.enterExit || 'fade';
        const easeName = pages.transitionEasing || 'smooth';
        const cssEase = MORPH_EASINGS[easeName] || MORPH_EASINGS.smooth;
        const items = pages.items || [];
        const prevIdx = items.findIndex(item => item.id === previous);
        const nextIdx = items.findIndex(item => item.id === nextId);
        const isBackward = prevIdx !== -1 && nextIdx !== -1 && nextIdx < prevIdx && !(pages.mode === 'auto' && prevIdx === items.length - 1 && nextIdx === 0);
        const flipDir = { left: 'right', right: 'left', up: 'down', down: 'up' };
        const effectiveDirection = isBackward ? (flipDir[pages.transitionDirection] || 'right') : (pages.transitionDirection || 'left');
        const sign = { left: [1, 0], right: [-1, 0], up: [0, 1], down: [0, -1] }[effectiveDirection] || [1, 0];
        const distance = pages.transitionDistance || 120;
        const slideVars = (node, k = kind) => { if (k === 'slide') { node.style.setProperty('--pg-x', `${sign[0] * distance}px`); node.style.setProperty('--pg-y', `${sign[1] * distance}px`); } };
        clearTimeout(pageSwitchTimer);
        if (cutoutMorphRaf) { cancelAnimationFrame(cutoutMorphRaf); cutoutMorphRaf = 0; }
        transitioning = ms > 0;
        outgoing.forEach(node => { if (ms) node.style.pointerEvents = 'none'; });

        // Handle shared elements (el.page === '*') that may have per-state overrides on the target state
        const morphedShared = [];
        const incoming = [];
        const afterSharedElements = pageElements(currentOverlay, currentPage, { includeHiddenShared: true }).filter(el => el.page === '*');
        for (const afterEl of afterSharedElements) {
            const prevEl = beforeShared.get(afterEl.id);
            const wasVis = prevEl ? prevEl.visible !== false : true;
            const nowVis = afterEl.visible !== false;
            if (!wasVis && !nowVis) continue;
            const node = buildNode(afterEl);
            node._layer = (node._isTopLayer || Number(node.style.zIndex || 0) > maxCutoutZ) ? 'top' : 'masked';
            const parent = node._layer === 'top' ? top : masked;
            if (node.parentNode !== parent) parent.appendChild(node);
            const v = node.querySelector(':scope > video');
            if (v) {
                initializeVideoElement(v);
                if (nowVis && v._pausedByState) {
                    delete v._pausedByState;
                    playVideoElement(v);
                }
            }
            if (ms > 0 && isMorph && prevEl) {
                if (wasVis && !nowVis) {
                    // Shared element is DISAPPEARING on this state: play exit animation
                    const ghost = node.cloneNode(true);
                    ghost._isGhost = true;
                    applyElementStyle(ghost, prevEl);
                    ghost.style.opacity = String(wasVis ? (prevEl.style?.opacity ?? 1) : 0);
                    ghost.style.pointerEvents = 'none';
                    parent.appendChild(ghost);
                    node.style.visibility = 'hidden';
                    node.style.pointerEvents = 'none';
                    outgoing.push(ghost);
                } else if (!wasVis && nowVis) {
                    // Shared element is APPEARING on this state: play enter animation
                    applyElementStyle(node, afterEl);
                    node.style.visibility = 'hidden';
                    if (ms) node.style.willChange = 'transform, opacity';
                    incoming.push(node);
                } else {
                    const isAutoFit = ((afterEl.textFit && afterEl.textFit !== 'none') || (prevEl.textFit && prevEl.textFit !== 'none')) && shared.fitText;
                    let prevFitted = Number(prevEl.style?.fontSize) || 32;
                    let targetFitted = Number(afterEl.style?.fontSize) || 32;
                    if (isAutoFit) {
                        targetFitted = node._fittedFontSize || targetFitted;
                        shared.fitText(node, shared.resolveNumericElement ? shared.resolveNumericElement(prevEl, effectiveStatus()) : prevEl);
                        prevFitted = node._fittedFontSize || prevFitted;
                    }
                    // Set initial before-state styles so browser can transition to afterEl
                    applyElementStyle(node, prevEl);
                    if (isAutoFit) node.style.fontSize = `${prevFitted}px`;
                    node.style.visibility = '';
                    node.style.opacity = String(wasVis ? (prevEl.style?.opacity ?? 1) : 0);
                    node.style.willChange = 'left, top, width, height, transform, opacity, border-radius, font-size';
                    morphedShared.push({ node, prevEl, afterEl, wasVis, nowVis, targetFitted: isAutoFit ? targetFitted : null });
                }
            } else if (ms > 0 && !isMorph && prevEl) {
                const isSpatialMove = (
                    prevEl.x !== afterEl.x || prevEl.y !== afterEl.y ||
                    prevEl.width !== afterEl.width || prevEl.height !== afterEl.height ||
                    (prevEl.style?.rotate || 0) !== (afterEl.style?.rotate || 0)
                );
                if (isSpatialMove) {
                    // Element moved position/size: dissolve/slide out previous representation, dissolve/slide in new
                    const ghost = node.cloneNode(true);
                    ghost._isGhost = true;
                    applyElementStyle(ghost, prevEl);
                    ghost.style.opacity = String(wasVis ? (prevEl.style?.opacity ?? 1) : 0);
                    ghost.style.pointerEvents = 'none';
                    parent.appendChild(ghost);
                    outgoing.push(ghost);

                    applyElementStyle(node, afterEl);
                    node.style.visibility = 'hidden';
                    if (ms) node.style.willChange = 'transform, opacity';
                    incoming.push(node);
                } else {
                    // Element stayed in place: crossfade styling in place without moving
                    if (wasVis && nowVis) {
                        node.style.transition = `opacity ${ms}ms ${cssEase}, color ${ms}ms ${cssEase}, background-color ${ms}ms ${cssEase}, border-color ${ms}ms ${cssEase}`;
                        applyElementStyle(node, afterEl);
                    } else if (!nowVis) {
                        outgoing.push(node);
                    } else {
                        applyElementStyle(node, afterEl);
                        incoming.push(node);
                    }
                }
            } else if (!nowVis) {
                node.remove();
            } else {
                node.style.visibility = '';
                node.style.pointerEvents = afterEl.type === 'cutout' ? 'none' : '';
            }
        }

        // Build and lay the new page out first, then start the animation on the next frame, so fitting text
        // and decoding images do not stutter the first frames.
        incoming.push(...pageElements(currentOverlay).filter(element => element.page === currentPage).map(buildNode));
        incoming.forEach(node => {
            node._layer = (node._isTopLayer || Number(node.style.zIndex || 0) > maxCutoutZ) ? 'top' : 'masked';
            if (ms) { node.style.visibility = 'hidden'; node.style.willChange = 'transform, opacity'; }
            const parent = node._layer === 'top' ? top : masked;
            if (node.parentNode !== parent) parent.appendChild(node);
            const v = node.querySelector(':scope > video');
            if (v) initializeVideoElement(v);
        });
        outgoing.forEach(node => { if (ms) node.style.willChange = 'transform, opacity'; });
        const morphedNodesSet = new Set(morphedShared.map(m => m.node));
        for (const { node, element } of fitNodes) {
            if (morphedNodesSet.has(node)) continue;
            const probe = element.type === 'random-text' ? shared.elementItems(element, liveStatus).map(expandVariables).reduce((a, b) => (b.length > a.length ? b : a), '') : null;
            shared.fitText(node, shared.resolveNumericElement ? shared.resolveNumericElement(element, effectiveStatus()) : element, probe);
        }
        if (!ms || !isMorph) updateCutoutMask();

        let finished = false;
        const finish = () => {
            if (finished) return;
            finished = true;
            if (cancelPageSwitch === finish) cancelPageSwitch = null;
            clearTimeout(pageSwitchTimer);
            pageSwitchTimer = null;
            if (cutoutMorphRaf) { cancelAnimationFrame(cutoutMorphRaf); cutoutMorphRaf = 0; }
            outgoing.forEach(node => {
                if (node._isGhost) {
                    node.remove();
                } else if (prevTrigger && node.classList.contains('overlay-embed')) {
                    node.style.animation = ''; node.style.willChange = ''; node.style.visibility = 'hidden'; node.style.pointerEvents = 'none';
                } else {
                    if (node.dataset.elementId) elementNodes.delete(node.dataset.elementId);
                    shared.cleanupNode(node);
                    node.remove();
                }
            });
            incoming.forEach(node => { node.style.animation = ''; node.style.willChange = ''; node.style.visibility = ''; node.style.pointerEvents = ''; });
            morphedShared.forEach(({ node, afterEl, nowVis }) => {
                node.style.transition = '';
                node.style.willChange = '';
                if (!nowVis) {
                    const v = node.querySelector(':scope > video');
                    if (v && !v.paused) {
                        v._pausedByState = true;
                        v._playRequest = (v._playRequest || 0) + 1;
                        v.pause();
                    }
                    node.style.visibility = 'hidden';
                    node.style.pointerEvents = 'none';
                } else {
                    node.style.visibility = '';
                    node.style.opacity = String(afterEl.style?.opacity ?? 1);
                    node.style.pointerEvents = afterEl.type === 'cutout' ? 'none' : '';
                }
            });
            refit();
            updateCutoutMask();
            transitioning = false;
            if (pendingRender) { const next = pendingRender; pendingRender = null; render(next); }
        };
        cancelPageSwitch = finish;
        if (!ms) { finish(); return; }
        const animKind = kind === 'morph' ? enterExit : kind;
        if (animKind === 'none') {
            incoming.forEach(node => { node.style.visibility = ''; });
            outgoing.forEach(node => {
                if (node._isGhost) node.remove();
                else node.style.visibility = 'hidden';
            });
        }
        // Fresh embeds are blank until loaded, so hold the switch briefly (max 2s) until they have painted.
        const loading = animKind === 'none' ? [] : incoming.flatMap(node => [...node.querySelectorAll('iframe')]).filter(frame => {
            try { return frame.contentDocument?.readyState !== 'complete' || frame.contentWindow.location.href === 'about:blank'; } catch { return true; }
        });
        const ready = loading.length ? Promise.race([Promise.all(loading.map(frame => new Promise(done => frame.addEventListener('load', done, { once: true })))), new Promise(done => setTimeout(done, 2000))]) : Promise.resolve();
        ready.then(() => {
            if (generation !== pageSwitchGeneration) return;
            pageSwitchRaf = requestAnimationFrame(() => {
                pageSwitchRaf = requestAnimationFrame(() => {
            pageSwitchRaf = 0;
            if (generation !== pageSwitchGeneration) return;
            if (animKind !== 'none') {
                incoming.forEach(node => { slideVars(node, animKind); node.style.visibility = ''; node.style.animation = `pg-${animKind}-in ${ms}ms ${cssEase} both`; });
                outgoing.forEach(node => { slideVars(node, animKind); node.style.animation = `pg-${animKind}-out ${ms}ms ${cssEase} both`; });
            }
            morphedShared.forEach(({ node, afterEl, nowVis, targetFitted }) => {
                const morphProps = [
                    'left', 'top', 'width', 'height', 'transform', 'opacity',
                    'border-radius', 'border-width', 'border-color',
                    'background-color', 'color', 'font-size', 'letter-spacing', 'line-height', 'padding',
                    'box-shadow', 'text-shadow', 'filter', 'backdrop-filter', '-webkit-backdrop-filter',
                    '-webkit-text-stroke-width', '-webkit-text-stroke-color'
                ];
                node.style.transition = morphProps.map(p => `${p} ${ms}ms ${cssEase}`).join(', ');
                applyElementStyle(node, afterEl);
                if (targetFitted != null) {
                    node.style.fontSize = `${targetFitted}px`;
                }
                if (afterEl.type === 'progress') {
                    shared.renderProgress(node, afterEl, expandVariables);
                } else if (afterEl.type === 'icon') {
                    shared.renderIcon(node, expandVariables(afterEl.content), afterEl.style || {});
                }
                node.style.opacity = String(nowVis ? (afterEl.style?.opacity ?? 1) : 0);
                if (!nowVis) node.style.pointerEvents = 'none';
            });

            // 60fps SVG cutout mask interpolation during active morph transitions
            const afterCutouts = new Map();
            for (const c of activeCutouts) afterCutouts.set(c.id, c);
            const allCutoutIds = new Set([...beforeCutouts.keys(), ...afterCutouts.keys()]);
            if (isMorph && allCutoutIds.size > 0) {
                const startTime = performance.now();
                const tickCutoutMorph = now => {
                    const rawT = Math.min(1, (now - startTime) / ms);
                    const k = evalMorphEase(easeName, rawT);
                    const interp = [];
                    for (const cid of allCutoutIds) {
                        const b = beforeCutouts.get(cid);
                        const a = afterCutouts.get(cid);
                        if (b && a) {
                            interp.push({
                                ...a,
                                x: b.x + (a.x - b.x) * k,
                                y: b.y + (a.y - b.y) * k,
                                width: Math.max(0, b.width + (a.width - b.width) * k),
                                height: Math.max(0, b.height + (a.height - b.height) * k),
                                style: { ...(a.style || {}), borderRadius: (b.style?.borderRadius || 0) + ((a.style?.borderRadius || 0) - (b.style?.borderRadius || 0)) * k },
                                cutout: { ...(a.cutout || {}), feather: (b.cutout?.feather || 0) + ((a.cutout?.feather || 0) - (b.cutout?.feather || 0)) * k }
                            });
                        } else if (a && !b) {
                            const cx = a.x + a.width / 2, cy = a.y + a.height / 2;
                            const w = a.width * k, h = a.height * k;
                            if (w >= 1 && h >= 1) interp.push({ ...a, x: cx - w / 2, y: cy - h / 2, width: w, height: h });
                        } else if (b && !a) {
                            const inv = Math.max(0, 1 - k);
                            const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
                            const w = b.width * inv, h = b.height * inv;
                            if (w >= 1 && h >= 1) interp.push({ ...b, x: cx - w / 2, y: cy - h / 2, width: w, height: h });
                        }
                    }
                    updateCutoutMask(interp);
                    if (rawT < 1) cutoutMorphRaf = requestAnimationFrame(tickCutoutMorph);
                    else cutoutMorphRaf = 0;
                };
                cutoutMorphRaf = requestAnimationFrame(tickCutoutMorph);
            } else {
                updateCutoutMask();
            }

            pageSwitchTimer = setTimeout(finish, ms + 35);
                });
            });
        });
    }

    async function load() {
        const response = await fetch(`/api/custom-overlays/${encodeURIComponent(overlayId)}`, { cache: 'no-store' });
        if (!response.ok) throw new Error('Overlay not found');
        const overlay = await response.json();
        liveStatus.overlayName = overlay.name;
        currentOverlay = overlay;
        const initialPageGeneration = pageSwitchGeneration;

        if (pagesOn(overlay)) {
            currentPage = resolvePage(overlay, pageParam) || (overlay.pages.items.find(item => item.enabled !== false) || overlay.pages.items[0])?.id;
        }

        // Render immediately on initial frame so cutouts, media, and layout display with zero latency.
        render(overlay);

        // Concurrently fetch assets, fonts, status, variables, and live extras in the background.
        (async () => {
            shared.loadAssetFonts?.().catch(() => null);
            const needVars = usesVarSets(overlay);
            const statusResponse = await fetch('/api/status', { cache: 'no-store' }).catch(() => null);
            try {
                if (statusResponse?.ok) liveStatus = { ...liveStatus, ...(await statusResponse.json()) };
            } catch {}
            if (needVars) {
                const varsData = await fetch('/api/variables', { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)).catch(() => null);
                if (varsData) {
                    liveStatus = { ...liveStatus, customVars: varsData.variables || liveStatus.customVars,
                        variableSets: varsData.variableSetsEnabled === false ? [] : varsData.sets || [],
                        modules: typeof varsData.variableSetsEnabled === 'boolean' ? { ...liveStatus.modules, variableSets: varsData.variableSetsEnabled } : liveStatus.modules };
                    if (overlay.elements?.some(el => el.source?.mode === 'variable')) render(overlay);
                } else if (!Array.isArray(liveStatus.variableSets)) {
                    liveStatus = { ...liveStatus, variableSets: [] };
                }
                if (liveStatus.modules?.variableSets !== false) setupVarRotations(overlay);
            }
            await shared.loadLiveExtras(liveStatus, overlay.elements);
            await shared.refreshCsvTables(liveStatus, pageElements(overlay), overlay.elements);
            await shared.refreshTextSources(overlay.elements);
            if (variantsOn(overlay)) {
                const pinnedVar = variantParam ? resolveVariant(overlay, variantParam) : '';
                if (pinnedVar) {
                    currentVariant = pinnedVar;
                } else {
                    currentVariant = overlay.variants.items[0]?.id || 'default';
                    const messageGeneration = variantMessageGeneration;
                    try {
                        const vState = await (await fetch(`/api/custom-overlays/${encodeURIComponent(overlayId)}/variant`, { cache: 'no-store' })).json();
                        const resolved = resolveVariant(overlay, vState?.variant);
                        if (resolved && messageGeneration === variantMessageGeneration) {
                            clearTimeout(variantDelayTimer);
                            currentVariant = resolved;
                        }
                    } catch {}
                }
            } else {
                currentVariant = '';
            }
            if (pagesOn(overlay) && !pageParam) {
                try {
                    const state = await (await fetch(`/api/custom-overlays/${encodeURIComponent(overlayId)}/page`, { cache: 'no-store' })).json();
                    liveStatus = { ...liveStatus, goalReached: state.goalReached || null };
                    const activePage = resolvePage(overlay, state.page);
                    if (initialPageGeneration === pageSwitchGeneration && activePage && activePage !== currentPage) {
                        switchPage(activePage);
                        return;
                    }
                } catch {}
            }
            if (currentOverlay === overlay) {
                render(overlay);
            }
        })().catch(() => null);

        return overlay;
    }

    async function refreshStatus() {
        if (isHidden()) return;
        try {
            const response = await fetch('/api/status', { cache: 'no-store' });
            if (!response.ok) return;
            const before = shared.variableSnapshot(effectiveStatus(), variableContext());
            liveStatus = { ...liveStatus, ...(await response.json()) };
            await shared.loadLiveExtras(liveStatus, currentOverlay?.elements);
            refreshTimerDisplays();
            // Re-rendering restarts typewriters, videos and embeds, so only do it when a placeholder value changed.
            if (currentOverlay && shared.variableSnapshot(effectiveStatus(), variableContext()) !== before) render(currentOverlay);
        } catch {}
    }

    function handleVideoControl(act, targetId, timeSec = null) {
        const videoNodes = root.querySelectorAll('.overlay-video, .overlay-embed');
        videoNodes.forEach(node => {
            if (targetId && targetId !== 'all' && node.dataset.elementId !== targetId) return;
            const video = node.querySelector('video');
            if (video) {
                if (act === 'play') {
                    playVideoElement(video);
                } else if (act === 'pause') {
                    video._playbackWanted = false;
                    delete video._pausedByHidden;
                    video._playRequest = (video._playRequest || 0) + 1;
                    video.pause();
                } else if (act === 'toggle') {
                    if (video.paused && !video._pausedByHidden) playVideoElement(video);
                    else {
                        video._playbackWanted = false;
                        delete video._pausedByHidden;
                        video._playRequest = (video._playRequest || 0) + 1;
                        video.pause();
                    }
                } else if (act === 'restart') {
                    video.currentTime = 0;
                    playVideoElement(video);
                } else if (act === 'stop') {
                    video._playbackWanted = false;
                    delete video._pausedByHidden;
                    video._playRequest = (video._playRequest || 0) + 1;
                    video.pause();
                    video.currentTime = 0;
                } else if (act === 'seek') {
                    const target = Number(timeSec);
                    if (Number.isFinite(target)) {
                        const max = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : target;
                        try { video.currentTime = Math.max(0, Math.min(max, target)); } catch {}
                    }
                } else if (act === 'mute') {
                    video.muted = true;
                    delete video.dataset.audioPending;
                } else if (act === 'unmute') {
                    video.muted = false;
                    delete video.dataset.audioPending;
                } else if (act === 'toggle-mute') {
                    video.muted = !video.muted;
                    delete video.dataset.audioPending;
                }
                return;
            }
            const iframe = node.querySelector('iframe');
            if (iframe && iframe.contentWindow) {
                try {
                    const postCmd = (func, args = []) => {
                        iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args }), '*');
                    };
                    if (act === 'play') {
                        iframe._ytPlaying = true;
                        postCmd('playVideo');
                    } else if (act === 'pause') {
                        iframe._ytPlaying = false;
                        postCmd('pauseVideo');
                    } else if (act === 'toggle') {
                        const playing = iframe._ytPlaying !== false;
                        iframe._ytPlaying = !playing;
                        postCmd(playing ? 'pauseVideo' : 'playVideo');
                    } else if (act === 'stop' || act === 'restart') {
                        iframe._ytPlaying = act === 'restart';
                        postCmd('seekTo', [0, true]);
                        if (act === 'stop') postCmd('pauseVideo');
                        else postCmd('playVideo');
                    } else if (act === 'seek') {
                        const target = Number(timeSec);
                        if (Number.isFinite(target)) postCmd('seekTo', [Math.max(0, target), true]);
                    } else if (act === 'mute') {
                        iframe._ytMuted = true;
                        delete iframe.dataset.audioPending;
                        postCmd('mute');
                    } else if (act === 'unmute') {
                        iframe._ytMuted = false;
                        delete iframe.dataset.audioPending;
                        postCmd('unMute');
                    } else if (act === 'toggle-mute') {
                        const muted = iframe._ytMuted !== false;
                        iframe._ytMuted = !muted;
                        delete iframe.dataset.audioPending;
                        postCmd(muted ? 'unMute' : 'mute');
                    }
                } catch {}
            }
        });
    }

    const handlePlayerMessage = event => {
        try {
            const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
            if (data?.event === 'onStateChange' || data?.info?.playerState !== undefined) {
                const state = data?.info?.playerState !== undefined ? data.info.playerState : data.info;
                const iframes = root.querySelectorAll('.overlay-video iframe, .overlay-embed iframe');
                for (const iframe of iframes) {
                    if (iframe.contentWindow === event.source) {
                        if (state === 1) iframe._ytPlaying = true;
                        else if (state === 2) iframe._ytPlaying = false;
                        else if (state === 0) {
                            iframe._ytPlaying = false;
                            const elId = iframe.closest('.overlay-element')?.dataset.elementId;
                            const el = (currentOverlay?.elements || []).find(e => e.id === elId);
                            if (el?.video?.loop !== false) {
                                iframe.contentWindow?.postMessage(JSON.stringify({ event: 'command', func: 'seekTo', args: [0, true] }), '*');
                                iframe.contentWindow?.postMessage(JSON.stringify({ event: 'command', func: 'playVideo', args: [] }), '*');
                                iframe._ytPlaying = true;
                            }
                        }
                    }
                }
            }
        } catch {}
    };
    window.addEventListener('message', handlePlayerMessage);

    function handleCutoutControl(act, targetId) {
        for (const element of currentOverlay?.elements || []) {
            if (element.type !== 'cutout') continue;
            if (targetId && targetId !== 'all' && element.id !== targetId) continue;
            const cur = cutoutStates.has(element.id) ? cutoutStates.get(element.id) : (element.visible !== false);
            if (act === 'toggle') cutoutStates.set(element.id, !cur);
            else if (act === 'show') cutoutStates.set(element.id, true);
            else if (act === 'hide') cutoutStates.set(element.id, false);
        }
        updateCutoutMask();
    }

    let liveSocket = null;
    let closing = false;
    function reportSlideshow(elementId, state) {
        if (liveSocket && liveSocket.readyState === WebSocket.OPEN) liveSocket.send(JSON.stringify({ type: 'slideshow-state', id: overlayId, element: elementId, ...state }));
    }

    function handleObsAudioMeter(data) {
        const inputName = String(data.input || '').toLowerCase();
        const db = Number(data.db ?? -100);
        for (const element of currentOverlay?.elements || []) {
            if (element.type !== 'speaker-badge') continue;
            const targetInput = String(element.speakerBadge?.audio?.inputName || 'Mic/Aux').toLowerCase();
            if (targetInput !== inputName) continue;

            const threshold = Number(element.speakerBadge?.audio?.thresholdDb ?? -36);
            const holdMs = Math.max(50, Number(element.speakerBadge?.audio?.holdMs ?? 280));
            const isAbove = db >= threshold;

            const st = speakerState(element);

            const node = elementNodes.get(element.id);
            if (!node) continue;

            if (isAbove) {
                if (st.timer) { clearTimeout(st.timer); st.timer = null; }
                if (!st.speaking) {
                    st.speaking = true;
                    if (shared.renderSpeakerBadge) {
                        shared.renderSpeakerBadge(node, element, { preview: false, speaking: true, rms: data.rms, status: effectiveStatus() });
                    }
                }
            }
            if (st.speaking && !st.timer) {
                st.timer = setTimeout(() => {
                    st.speaking = false;
                    st.timer = null;
                    const current = currentOverlay?.elements.find(item => item.id === element.id && item.type === 'speaker-badge');
                    const currentNode = elementNodes.get(element.id);
                    if (current && currentNode && speakerStates.get(element.id) === st && shared.renderSpeakerBadge) {
                        shared.renderSpeakerBadge(currentNode, current, { preview: false, speaking: false, rms: 0, status: effectiveStatus() });
                    }
                }, holdMs);
            }
        }
    }

    function connect() {
        const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
        const socket = new WebSocket(`${protocol}//${location.host}`);
        liveSocket = socket;
        socket.addEventListener('open', () => {
            // Re-sync overlay state and live status after reconnect so OBS browser source stays fresh
            refreshStatus();
            load().catch(() => {});
        });
        socket.addEventListener('message', event => {
            try {
                if (typeof event.data === 'string' && (event.data.startsWith('{"type":"update"') || event.data.startsWith('{"type":"snapshot"'))) return;
                const message = JSON.parse(event.data);
                if (message.type === 'alert') showAlert(message.data);
                else if (message.type === 'alert-skip' || message.type === 'alert-clear') stopAlerts();
                else if (message.type === 'poll-update') {
                    liveStatus.poll = message.data;
                    tickPlaceholders();
                }
                else if (message.type === 'subathon-poll-update') {
                    liveStatus.subathon = { ...(liveStatus.subathon || {}), poll: message.data };
                    tickPlaceholders();
                }
                else if (message.type === 'timers-snapshot' && message.data?.timers) {
                    liveStatus = { ...liveStatus, timerData: { fetchedAt: Date.now(), timers: message.data.timers } };
                    refreshTimerDisplays();
                }
                else if (message.type === 'timer-update' && message.data?.timer?.id) {
                    const now = Date.now();
                    const timers = { ...currentTimerSnapshots(now), [message.data.timer.id]: message.data.timer };
                    liveStatus = { ...liveStatus, timerData: { fetchedAt: now, timers } };
                    refreshTimerDisplays();
                }
                else if (message.type === 'timer-delete' && message.data?.id) {
                    const now = Date.now();
                    const timers = currentTimerSnapshots(now);
                    delete timers[message.data.id];
                    liveStatus = { ...liveStatus, timerData: { fetchedAt: now, timers } };
                    refreshTimerDisplays();
                }
                else if (message.type === 'custom-overlay-page' && message.data?.id === overlayId) {
                    const prevGoalReached = JSON.stringify(liveStatus.goalReached || null);
                    const nextGoalReached = message.data.goalReached || null;
                    const goalReachedChanged = JSON.stringify(nextGoalReached) !== prevGoalReached;
                    if (goalReachedChanged) liveStatus = { ...liveStatus, goalReached: nextGoalReached };
                    if (!resolvePage(currentOverlay, pageParam)) {
                        const nextPage = resolvePage(currentOverlay, message.data.page);
                        const startIn = Number(message.data.transition?.startAt) - Number(message.data.transition?.serverNow);
                        const applyPage = () => {
                            if (nextPage !== currentPage) switchPage(nextPage);
                            else if (goalReachedChanged && currentOverlay) render(currentOverlay);
                        };
                        clearTimeout(pageDelayTimer);
                        if (startIn > 0 && startIn <= 1500) pageDelayTimer = setTimeout(applyPage, startIn);
                        else applyPage();
                    } else if (goalReachedChanged && currentOverlay) {
                        render(currentOverlay);
                    }
                }
                else if (message.type === 'custom-overlay-variant' && message.data?.id === overlayId) {
                    if (currentOverlay && variantsOn(currentOverlay) && !resolveVariant(currentOverlay, variantParam)) {
                        variantMessageGeneration++;
                        clearTimeout(variantDelayTimer);
                        const nextVar = resolveVariant(currentOverlay, message.data.variant);
                        if (nextVar && nextVar !== currentVariant) {
                            const startIn = Number(message.data.transition?.startAt) - Number(message.data.transition?.serverNow);
                            const applyVar = () => switchVariant(nextVar, message.data.transition || null);
                            if (startIn > 0 && startIn <= 1500) variantDelayTimer = setTimeout(applyVar, startIn);
                            else applyVar();
                        }
                    }
                }
                else if (message.type === 'custom-overlay-slideshow' && message.data?.id === overlayId) {
                    for (const [id, entry] of slideshows) if (!message.data.element || message.data.element === id) entry.handle.control(message.data.action);
                }
                else if (message.type === 'custom-overlay-video' && message.data?.id === overlayId) {
                    handleVideoControl(message.data.action, message.data.element, message.data.timeSec);
                }
                else if (message.type === 'custom-overlay-cutout' && message.data?.id === overlayId) {
                    handleCutoutControl(message.data.action, message.data.element);
                }
                else if (message.type === 'obs-audio-meter' && message.data?.input) {
                    handleObsAudioMeter(message.data);
                }
                else if (message.type === 'external-update' && message.data?.key) {
                    const before = shared.variableSnapshot(liveStatus, variableContext());
                    const external = { ...(liveStatus.external || {}) };
                    if (message.data.value === null) delete external[message.data.key];
                    else external[message.data.key] = message.data.value;
                    liveStatus = { ...liveStatus, external };
                    if (currentOverlay && shared.variableSnapshot(liveStatus, variableContext()) !== before) render(currentOverlay);
                }
                else if (message.type === 'schedule-feed-update' && message.data) {
                    liveStatus = { ...liveStatus, scheduleFeed: message.data };
                    if (currentOverlay) render(currentOverlay);
                }
                else if (message.type === 'schedule-rundown-update' && currentOverlay) {
                    if (message.data?.enabled === false) {
                        liveStatus = { ...liveStatus, modules: { ...liveStatus.modules, ontime: false }, scheduleRundown: null };
                        void shared.loadScheduleRundown?.(liveStatus, currentOverlay.elements, true);
                    }
                    if (isHidden()) { rundownStale = true; return; }
                    const targetStatus = liveStatus;
                    shared.loadScheduleRundown?.(targetStatus, currentOverlay.elements, true).then(() => {
                        if (liveStatus.modules?.ontime === false) return;
                        liveStatus = { ...liveStatus, scheduleRundown: targetStatus.scheduleRundown };
                        if (currentOverlay) render(currentOverlay);
                    });
                }
                else if (message.type === 'ontime-update' && message.data?.enabled === true && liveStatus.modules?.ontime === false) {
                    liveStatus = { ...liveStatus, modules: { ...liveStatus.modules, ontime: true } };
                    if (isHidden()) { rundownStale = true; return; }
                    if (currentOverlay) shared.loadScheduleRundown?.(liveStatus, currentOverlay.elements, true).then(() => render(currentOverlay));
                }
                else if (message.type === 'variable-displays-update' && message.data) {
                    shared.setDisplayLibrary(message.data);
                    liveStatus.variableDisplays = message.data.displays;
                    liveStatus.variableDisplaysRevision = message.data.revision;
                    if (currentOverlay) {
                        render(currentOverlay);
                        if (currentOverlay.elements?.some(el => el.type === 'data-display' && message.data.displays?.some(display => display.id === el.display?.displayId && display.kind === 'countdown'))) {
                            shared.loadLiveExtras(liveStatus, currentOverlay.elements).then(refreshTimerDisplays);
                        }
                    }
                }
                else if (message.type === 'variables-update' && message.data) {
                    const before = shared.variableSnapshot(effectiveStatus(), variableContext());
                    const numericNames = variables => (variables || []).filter(variable => ['number', 'counter'].includes(variable.type)).map(variable => variable.name).join('\0');
                    const numericBefore = numericNames(liveStatus.customVars);
                    const varSrcBefore = variableSourceSig(currentOverlay, liveStatus);
                    liveStatus = {
                        ...liveStatus,
                        customVars: message.data.variables || [],
                        variableSets: message.data.variableSetsEnabled === false ? undefined : Array.isArray(message.data.sets) ? message.data.sets : liveStatus.variableSets,
                        modules: typeof message.data.variableSetsEnabled === 'boolean' ? { ...liveStatus.modules, variableSets: message.data.variableSetsEnabled } : liveStatus.modules
                    };
                    varRotEngine.recompute();
                    if (message.data.rotated && varRotEngine.serverRotated(message.data.rotated)) return;
                    if (currentOverlay && (shared.variableSnapshot(effectiveStatus(), variableContext()) !== before || numericNames(liveStatus.customVars) !== numericBefore || variableSourceSig(currentOverlay, liveStatus) !== varSrcBefore)) render(currentOverlay);
                }
                else if (message.type === 'custom-overlay-update' && message.data?.id === overlayId) {
                    if (message.data.overlay) {
                        if (pagesOn(message.data.overlay) && pageParam) currentPage = resolvePage(message.data.overlay, pageParam) || currentPage;
                        liveStatus.overlayName = message.data.overlay.name;
                        if (usesVarSets(message.data.overlay) && !liveStatus.variableSets && liveStatus.modules?.variableSets !== false) {
                            fetch('/api/variables', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(d => {
                                if (d) liveStatus = { ...liveStatus, variableSets: d.sets || [] };
                                setupVarRotations(message.data.overlay);
                            }).catch(() => null);
                        } else {
                            setupVarRotations(message.data.overlay);
                        }
                        Promise.all([shared.refreshTextSources(message.data.overlay.elements), shared.loadLiveExtras(liveStatus, message.data.overlay.elements)]).then(() => shared.refreshCsvTables(liveStatus, pageElements(message.data.overlay), message.data.overlay.elements)).finally(() => render(message.data.overlay));
                    }
                    else { clearVarRotTimers(); stopAlerts(); root.replaceChildren(); }
                }
            } catch {}
        });
        socket.addEventListener('close', () => {
            if (!closing) {
                clearTimeout(reconnectTimer);
                reconnectTimer = setTimeout(connect, 2000);
            }
        });
    }

    let reconnectTimer = 0;
    if (!managed) load().catch(error => {
        root.textContent = error.message;
        root.style.color = '#f85149';
    });
    const textSourceTimer = managed ? null : setInterval(async () => {
        if (isHidden()) return;
        if (currentOverlay && await shared.refreshTextSources(currentOverlay.elements)) render(currentOverlay);
        if (currentOverlay && await shared.refreshCsvTables(liveStatus, pageElements(currentOverlay), currentOverlay.elements)) render(currentOverlay);
    }, 3000);
    const statusPollTimer = managed ? null : setInterval(refreshStatus, 5000);
    const placeholderTickTimer = managed ? null : setInterval(tickPlaceholders, 1000);

    const handleVisibilityChange = () => {
        if (isHidden()) {
            root.querySelectorAll('video').forEach(v => {
                if (!v.paused) {
                    v._pausedByHidden = true;
                    v._playRequest = (v._playRequest || 0) + 1;
                    v.pause();
                }
            });
        } else {
            if (!managed) refreshStatus();
            if (!managed && rundownStale && currentOverlay) {
                rundownStale = false;
                const targetStatus = liveStatus;
                shared.loadScheduleRundown?.(targetStatus, currentOverlay.elements, true).then(() => {
                    liveStatus = { ...liveStatus, scheduleRundown: targetStatus.scheduleRundown };
                    if (currentOverlay) render(currentOverlay);
                });
            }
            if (pendingTimerDisplayRefresh) refreshTimerDisplays();
            tickPlaceholders();
            root.querySelectorAll('video').forEach(v => {
                if (v._pausedByHidden) {
                    delete v._pausedByHidden;
                    playVideoElement(v);
                }
            });
            if (!managed && currentOverlay && shared.refreshTextSources) {
                shared.refreshTextSources(currentOverlay.elements).then(changed => {
                    if (changed && currentOverlay) render(currentOverlay);
                });
            }
            if (!managed && currentOverlay) shared.refreshCsvTables(liveStatus, pageElements(currentOverlay), currentOverlay.elements).then(changed => {
                if (changed && currentOverlay) render(currentOverlay);
            });
        }
    };
    let unsubscribeVisibility;
    if (window.StreamPulseIdle) unsubscribeVisibility = window.StreamPulseIdle.onChange(handleVisibilityChange);
    else document.addEventListener('visibilitychange', handleVisibilityChange);

    if (!managed) connect();

    let fitInitialized = false;
    let fitMode = false;
    const BACKDROP_MODES = ['checker', 'dark', 'transparent'];
    let backdropIndex = 0;

    function toggleAlertPreview() {
        if (!alertNodes.length) return;
        const current = alertNodes.some(item => !!item.node._alertPreviewHandle);
        alertPreviewManual = !current;
        for (const { node, element } of alertNodes) {
            if (alertPreviewManual) {
                showAlertPreview(node, element);
            } else {
                if (node._alertPreviewHandle) {
                    node._alertPreviewHandle.stop();
                    node._alertPreviewHandle = null;
                }
            }
        }
        updatePreviewToolbar();
    }

    function cycleBackdrop() {
        backdropIndex = (backdropIndex + 1) % BACKDROP_MODES.length;
        applyBackdropMode();
    }

    function applyBackdropMode() {
        if (window.obsstudio) return;
        const mode = BACKDROP_MODES[backdropIndex];
        document.body.classList.remove('bd-dark', 'bd-transparent');
        if (mode === 'dark') document.body.classList.add('bd-dark');
        else if (mode === 'transparent') document.body.classList.add('bd-transparent');
        updatePreviewToolbar();
    }

    function checkViewportFit(overlay) {
        if (!overlay?.canvas) return;
        const isPreview = params.get('preview') === 'true' || params.get('fit') === '1' || params.get('scale') === 'fit';
        if (!isPreview) return;

        if (!fitInitialized) {
            fitInitialized = true;
            fitMode = true;
            if (!window.obsstudio && params.get('preview') === 'true') {
                document.body.classList.add('is-preview');
            }

            window.addEventListener('resize', () => {
                if (fitMode && currentOverlay) applyFit(currentOverlay);
            });

            window.addEventListener('keydown', (e) => {
                if (e.target.closest('input, textarea')) return;
                if (e.key === 'f' || e.key === 'F') {
                    fitMode = !fitMode;
                    if (currentOverlay) applyFit(currentOverlay);
                } else if (e.key === 'a' || e.key === 'A') {
                    toggleAlertPreview();
                } else if (e.key === 'b' || e.key === 'B') {
                    cycleBackdrop();
                }
            });
        }

        applyFit(overlay);
    }

    function applyFit(overlay) {
        if (!fitMode) {
            root.style.transform = '';
            root.style.transformOrigin = '';
            root.style.boxShadow = '';
            document.body.style.justifyContent = 'flex-start';
            document.body.style.alignItems = 'flex-start';
            updatePreviewToolbar();
            return;
        }

        const canW = Number(overlay.canvas.width) || 1920;
        const canH = Number(overlay.canvas.height) || 1080;
        const pad = 24;
        const scale = Math.min(1, (window.innerWidth - pad) / canW, (window.innerHeight - pad) / canH);

        root.style.transform = `scale(${scale})`;
        root.style.transformOrigin = 'center center';
        root.style.boxShadow = scale < 0.999 ? '0 0 0 1px rgba(255,255,255,0.18), 0 12px 48px rgba(0,0,0,0.6)' : '';
        document.body.style.justifyContent = 'center';
        document.body.style.alignItems = 'center';

        updatePreviewToolbar();
    }

    function getOrCreatePreviewToolbar() {
        if (window.obsstudio) return null; // Never display controls inside OBS
        let bar = document.getElementById('preview-toolbar');
        if (!bar) {
            bar = document.createElement('div');
            bar.id = 'preview-toolbar';
            bar.style.cssText = 'position:fixed;bottom:14px;right:14px;z-index:999999;display:flex;align-items:center;gap:8px;user-select:none;';
            document.body.appendChild(bar);
        }
        return bar;
    }

    function createPillButton(id) {
        const btn = document.createElement('button');
        btn.id = id;
        btn.style.cssText = 'background:rgba(15,23,42,0.85);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);color:#f0f6fc;border:1px solid rgba(255,255,255,0.2);border-radius:999px;padding:5px 13px;font:600 11px system-ui,-apple-system,sans-serif;cursor:pointer;box-shadow:0 4px 16px rgba(0,0,0,0.5);opacity:0.8;transition:opacity 0.15s ease,transform 0.1s ease;display:inline-flex;align-items:center;';
        btn.onmouseenter = () => { btn.style.opacity = '1'; btn.style.transform = 'scale(1.04)'; };
        btn.onmouseleave = () => { btn.style.opacity = '0.8'; btn.style.transform = ''; };
        return btn;
    }

    function updatePreviewToolbar() {
        if (window.obsstudio) return;
        const bar = getOrCreatePreviewToolbar();
        if (!bar) return;

        let fitBtn = document.getElementById('preview-fit-pill');
        if (!fitBtn) {
            fitBtn = createPillButton('preview-fit-pill');
            fitBtn.onclick = () => {
                fitMode = !fitMode;
                if (currentOverlay) applyFit(currentOverlay);
            };
            bar.appendChild(fitBtn);
        }

        const canW = Number(currentOverlay?.canvas?.width) || 1920;
        const canH = Number(currentOverlay?.canvas?.height) || 1080;
        const pad = 24;
        const scale = Math.min(1, (window.innerWidth - pad) / canW, (window.innerHeight - pad) / canH);
        const fitLabel = !fitMode ? '100% (Press F)' : (scale < 0.999 ? `Fit: ${Math.round(scale * 100)}% (Press F)` : '100% (Press F)');
        fitBtn.innerHTML = `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-1px;margin-right:5px;"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>${fitLabel}`;
        fitBtn.style.borderColor = fitMode ? 'rgba(56,189,248,0.5)' : 'rgba(255,255,255,0.2)';

        let alertBtn = document.getElementById('preview-alert-pill');
        if (alertNodes.length > 0) {
            if (!alertBtn) {
                alertBtn = createPillButton('preview-alert-pill');
                alertBtn.onclick = () => toggleAlertPreview();
                bar.appendChild(alertBtn);
            }
            const anyActive = alertNodes.some(item => !!item.node._alertPreviewHandle);
            alertBtn.innerHTML = `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-1px;margin-right:5px;"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path></svg>Alert: ${anyActive ? 'Shown' : 'Hidden'} (Press A)`;
            alertBtn.style.borderColor = anyActive ? 'rgba(56,189,248,0.6)' : 'rgba(255,255,255,0.2)';
            alertBtn.style.color = anyActive ? '#38bdf8' : '#f0f6fc';
        } else if (alertBtn) {
            alertBtn.remove();
        }

        let bdBtn = document.getElementById('preview-backdrop-pill');
        if (!bdBtn) {
            bdBtn = createPillButton('preview-backdrop-pill');
            bdBtn.onclick = () => cycleBackdrop();
            bar.appendChild(bdBtn);
        }
        const bdMode = BACKDROP_MODES[backdropIndex];
        const bdLabel = bdMode === 'checker' ? 'Backdrop: Checker (Press B)' : bdMode === 'dark' ? 'Backdrop: Dark (Press B)' : 'Backdrop: Clear (Press B)';
        bdBtn.innerHTML = `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-1px;margin-right:5px;"><polygon points="12 2 2 7 12 12 22 7 12 2"></polygon><polyline points="2 17 12 22 22 17"></polyline><polyline points="2 12 12 17 22 12"></polyline></svg>${bdLabel}`;
    }

    // Tear everything down on close so Safari doesn't unload live videos, iframes and timers all at once.
    function destroy() {
        if (closing) return;
        closing = true;
        clearTimeout(reconnectTimer);
        clearInterval(textSourceTimer);
        clearInterval(statusPollTimer);
        clearInterval(placeholderTickTimer);
        clearTimeout(pageSwitchTimer);
        if (pageSwitchRaf) cancelAnimationFrame(pageSwitchRaf);
        if (cutoutMorphRaf) cancelAnimationFrame(cutoutMorphRaf);
        clearTimeout(pageDelayTimer);
        clearTimeout(variantDelayTimer);
        clearTimeout(variantSwitchTimer);
        cancelAnimationFrame(variantSwitchRaf);
        cancelAnimationFrame(variantCutoutRaf);
        clearTimeout(morphElementsTimer);
        cancelAnimationFrame(morphElementsRaf);
        cancelAnimationFrame(morphCutoutRaf);
        for (const timer of randomTimers.values()) clearInterval(timer);
        randomTimers.clear();
        for (const state of speakerStates.values()) clearTimeout(state.timer);
        speakerStates.clear();
        clearVarRotTimers();
        stopSlideshows();
        stopAlerts();
        activeElements.delete(runtimeId);
        shared.pruneSourceCaches([...activeElements.values()].flat());
        removeAudioUnlockNotice();
        document.fonts?.removeEventListener('loadingdone', handleFontsLoaded);
        unsubscribeVisibility?.();
        document.removeEventListener('visibilitychange', handleVisibilityChange);
        window.removeEventListener('message', handlePlayerMessage);
        ['click', 'touchstart', 'keydown'].forEach(evt => window.removeEventListener(evt, unlockMediaAudio, true));
        window.removeEventListener('pagehide', destroy);
        for (const node of elementNodes.values()) shared.cleanupNode(node);
        try { liveSocket?.close(); } catch {}
        root.querySelectorAll('video, audio').forEach(media => { try { media.pause(); media.removeAttribute('src'); media.load(); } catch {} });
        root.querySelectorAll('iframe').forEach(frame => { frame.src = 'about:blank'; });
        root.replaceChildren();
        if (addedSceneClass) root.classList.remove('sp-overlay-scene');
        elementNodes.clear();
        embeds.clear();
        cutoutStates.clear();
        randomIndexes.clear();
        fitNodes.length = 0;
        tickingNodes.length = 0;
        alertNodes.length = 0;
        currentOverlay = pendingRender = null;
        liveStatus = {};
        mountedRoots.delete(root);
    }
    window.addEventListener('pagehide', destroy);

    return {
        setOverlay(overlay) {
            if (!managed || closing) return;
            if (!overlay?.canvas || !Array.isArray(overlay.elements)) throw new TypeError('Overlay canvas and elements are required');
            currentOverlay = overlay;
            liveStatus = { ...liveStatus, overlayName: overlay.name || '' };
            if (!deterministic) setupVarRotations(overlay);
            render(overlay);
        },
        morphElements,
        setStatus(status) {
            if (!managed || closing) return;
            liveStatus = { ...status, overlayName: currentOverlay?.name || '' };
            if (!deterministic) varRotEngine.recompute();
            if (currentOverlay) render(currentOverlay);
        },
        tick() {
            if (!closing) {
                tickPlaceholders();
                refreshTimerDisplays();
            }
        },
        refit(force = false) {
            if (!closing) refit(force);
        },
        getNode(id) {
            return closing ? null : elementNodes.get(id) || embeds.get(id)?.node || slideshows.get(id)?.node || null;
        },
        setCutoutStates(entries) {
            if (!managed || closing || !currentOverlay) return '';
            let dirty = false;
            for (const [id, visible] of entries) {
                const next = Boolean(visible);
                if (cutoutStates.get(id) !== next) {
                    cutoutStates.set(id, next);
                    dirty = true;
                }
            }
            if (dirty) updateCutoutMask();
            return ensureLayers().masked._lastMaskUrl || '';
        },
        getCutoutMaskUrl() {
            if (!managed || closing) return '';
            return ensureLayers().masked._lastMaskUrl || '';
        },
        async waitForMediaReady() {
            if (closing) return;
            try { await document.fonts?.ready; } catch {}
            const imgs = [...root.querySelectorAll('img')].filter(img => img.src && !img.complete);
            if (!imgs.length) return;
            await Promise.race([
                Promise.all(imgs.map(img => new Promise(done => {
                    img.addEventListener('load', done, { once: true });
                    img.addEventListener('error', done, { once: true });
                }))),
                new Promise(done => setTimeout(done, 2500))
            ]);
        },
        async seekMedia(timeSec) {
            if (closing) return;
            const videos = [...root.querySelectorAll('video')];
            await Promise.all(videos.map(video => new Promise(done => {
                try {
                    video.pause();
                    if (!Number.isFinite(video.duration) || video.duration <= 0) return done();
                    const t = video.loop ? (Math.max(0, timeSec) % video.duration) : Math.min(video.duration, Math.max(0, timeSec));
                    if (Math.abs(video.currentTime - t) < 0.02) return done();
                    const timer = setTimeout(done, 800);
                    video.addEventListener('seeked', () => { clearTimeout(timer); done(); }, { once: true });
                    video.currentTime = t;
                } catch { done(); }
            })));
        },
        refreshVisibility() {
            if (!closing) handleVisibilityChange();
        },
        handleEvent(type, data) {
            if (!managed || closing) return;
            if (type === 'alert') showAlert(data);
            else if (type === 'alert-skip' || type === 'alert-clear') stopAlerts();
            else if (type === 'obs-audio-meter' && data?.input) handleObsAudioMeter(data);
            else if (type === 'custom-overlay-video' && (!data?.id || data.id === currentOverlay?.id)) handleVideoControl(data.action, data.element, data.timeSec);
            else if (type === 'custom-overlay-cutout' && (!data?.id || data.id === currentOverlay?.id)) handleCutoutControl(data.action, data.element);
            else if (type === 'poll-update') { liveStatus.poll = data; tickPlaceholders(); }
            else if (type === 'subathon-poll-update') { liveStatus.subathon = { ...(liveStatus.subathon || {}), poll: data }; tickPlaceholders(); }
            else if (type === 'timers-snapshot' && data?.timers) {
                liveStatus = { ...liveStatus, timerData: { fetchedAt: Date.now(), timers: data.timers } };
                refreshTimerDisplays();
            } else if (type === 'timer-update' && data?.timer?.id) {
                const now = Date.now();
                liveStatus = { ...liveStatus, timerData: { fetchedAt: now, timers: { ...currentTimerSnapshots(now), [data.timer.id]: data.timer } } };
                refreshTimerDisplays();
            } else if (type === 'timer-delete' && data?.id) {
                const now = Date.now(), timers = currentTimerSnapshots(now);
                delete timers[data.id];
                liveStatus = { ...liveStatus, timerData: { fetchedAt: now, timers } };
                refreshTimerDisplays();
            }
        },
        destroy
    };
    }

    window.StreamPulseOverlayRuntime = { create: createOverlayRuntime };
    createOverlayRuntime();
})();
