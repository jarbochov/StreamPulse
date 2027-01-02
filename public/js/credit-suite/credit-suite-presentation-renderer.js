import { createClockedTextMotion } from '../clocked-text-motion.js';

function applyPose(node, pose) {
    const values = {
        opacity: String(pose.opacity),
        transform: `translate3d(${pose.x.toFixed(3)}px,${pose.y.toFixed(3)}px,0) rotate(${pose.rotation || 0}deg) scale(${pose.scale})`,
        filter: pose.blur ? `blur(${pose.blur}px)` : '',
        clipPath: pose.clipPath || '',
        visibility: pose.visible === false ? 'hidden' : ''
    };
    for (const [key, value] of Object.entries(values)) if (node.style[key] !== value) node.style[key] = value;
}

function resolveSlideBackground(sourceBg, slideBg) {
    if (!slideBg || !slideBg.mode || slideBg.mode === 'inherit') return sourceBg;
    if (slideBg.mode === 'transparent') return { ...sourceBg, type: 'transparent' };
    if (slideBg.mode === 'solid') return { ...sourceBg, type: 'solid', color1: slideBg.color1 || sourceBg.color1 };
    if (slideBg.mode === 'gradient') {
        const colors = Array.isArray(slideBg.paletteColors) && slideBg.paletteColors.length >= 2 ? slideBg.paletteColors : null;
        return {
            ...sourceBg,
            type: 'gradient',
            color1: colors ? colors[0] : (slideBg.color1 || sourceBg.color1),
            color2: colors ? colors[colors.length - 1] : (slideBg.color2 || sourceBg.color2),
            angle: slideBg.angle ?? sourceBg.angle ?? 180
        };
    }
    if (slideBg.mode === 'pattern') {
        return {
            ...sourceBg,
            type: 'pattern',
            color1: slideBg.color1 || sourceBg.color1,
            patternPreset: slideBg.patternPreset || sourceBg.patternPreset || 'starfield',
            patternScale: slideBg.patternScale ?? sourceBg.patternScale ?? 100,
            patternMotion: slideBg.patternMotion || sourceBg.patternMotion || 'drift',
            patternSpeed: slideBg.patternSpeed ?? sourceBg.patternSpeed ?? 0.5,
            patternOpacity: slideBg.patternOpacity ?? sourceBg.patternOpacity ?? 0.65,
            patternColor: slideBg.patternColor || sourceBg.patternColor,
            patternColor2: slideBg.patternColor2 || sourceBg.patternColor2,
            patternPalette: slideBg.patternPalette || sourceBg.patternPalette || 'dual',
            patternCustomColors: Array.isArray(slideBg.patternCustomColors) && slideBg.patternCustomColors.length
                ? slideBg.patternCustomColors
                : (sourceBg.patternCustomColors || [])
        };
    }
    if (slideBg.mode === 'image' || slideBg.mode === 'video') {
        return {
            ...sourceBg,
            type: slideBg.mode,
            mediaUrl: slideBg.mediaUrl || '',
            mediaFit: slideBg.mediaFit || 'cover',
            mediaOpacity: slideBg.mediaOpacity ?? 1,
            mediaBlur: slideBg.mediaBlur ?? 0,
            mediaAutoplay: slideBg.mediaAutoplay !== false,
            mediaLoop: slideBg.mediaLoop !== false,
            mediaMuted: slideBg.mediaMuted !== false,
            mediaVolume: slideBg.mediaVolume ?? 80
        };
    }
    return sourceBg;
}

export function createCreditPresentationRenderer(mount, options, createScene) {
    const engine = window.StreamPulseCreditSuiteEngine;
    const viewport = document.createElement('div');
    viewport.className = 'cs-presentation-viewport';
    const sharedUnderHost = document.createElement('div');
    sharedUnderHost.className = 'cs-presentation-shared-under';
    sharedUnderHost.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:1;';
    const sharedOverHost = document.createElement('div');
    sharedOverHost.className = 'cs-presentation-shared-over';
    sharedOverHost.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:40;';
    viewport.append(sharedUnderHost, sharedOverHost);
    mount.replaceChildren(viewport);
    let project, solved, current = null, outgoing = null, bed = null, snapshot = null;
    const sharedMounts = new Map();
    let variables = options.variables || {}, raf = 0, wake = 0, magicRaf = 0, magicTimer = 0, destroyed = false, anchor = 0, speed = 1;
    let playing = false, exportTime = 0, previewId = '', exportIndex = -1, exportSolved = null;
    let layoutPreview = true;
    const scenes = () => [bed, outgoing, current].filter(Boolean);
    const cancel = () => {
        if (raf) cancelAnimationFrame(raf);
        if (magicRaf) cancelAnimationFrame(magicRaf);
        clearTimeout(wake);
        clearTimeout(magicTimer);
        raf = wake = magicRaf = magicTimer = 0;
    };
    const now = () => performance.now();
    const time = () => snapshot ? snapshot.cueElapsedSec + (playing ? (now() - anchor) / 1000 * speed : 0) : 0;
    const blankFrame = p => engine.evaluateCueFrame(p, '', 0);

    function prepareNativeElements(elements, stepIndex = 0) {
        const muted = Boolean(options.muteOutput || options.deterministic);
        const resolve = typeof engine.resolveElementStepState === 'function'
            ? el => engine.resolveElementStepState(el, stepIndex)
            : el => el;
        return (elements || []).map(raw => {
            const resolved = resolve(raw);
            return muted
                ? { ...resolved, video: { ...resolved.video, sound: false, muted: true } }
                : resolved;
        });
    }

    function buildScene(source, cueId, beds = false, initialStepIndex = 0) {
        let lastFrame = null;
        const block = source.blocks.find(item => item.id === cueId);
        const cue = block?.cue;
        const host = document.createElement('div');
        host.className = 'cs-presentation-scene';
        host.style.zIndex = '10';
        viewport.insertBefore(host, sharedOverHost);
        const resolvedBg = beds
            ? { ...source.background, type: 'transparent' }
            : resolveSlideBackground(source.background, cue?.background);
        const sceneProject = {
            ...source,
            blocks: beds ? [] : source.blocks.filter(item => item.id === cueId),
            tracks: source.tracks.map(track => ({ ...track, clips: track.clips.filter(clip =>
                beds ? clip.cueMedia?.scope === 'bed' : clip.cueMedia?.scope !== 'bed' && clip.anchorBlockId === cueId) })),
            background: resolvedBg
        };
        const scene = createScene(host, {
            ...options, externalClock: true, interactive: !beds && options.interactive,
            mediaAuthorityClipId: !beds && options.onMediaEnded && cue?.advance === 'media' ? cue.mediaClipId : '',
            isNumberVisible: prefix => {
                if (!prefix.includes(':element:')) return true;
                const id = prefix.split(':element:')[1];
                return Boolean(lastFrame?.items.find(item => item.id === id)?.pose.visible);
            },
            onSolved: () => {}, onTimeUpdate: () => {}, onStateChange: () => {},
            frameProvider: (t, p) => lastFrame = cueId ? engine.evaluateCueFrame(p, cueId, t) : blankFrame(p)
        });
        scene.setProject(sceneProject, { variables });
        // Multi-stop gradient palette support (3..8 stops) for both slide override and deck default
        const effectivePalette = (!beds && cue?.background?.mode === 'gradient' && Array.isArray(cue.background.paletteColors) && cue.background.paletteColors.length >= 3)
            ? { colors: cue.background.paletteColors, angle: cue.background.angle ?? 180 }
            : (!beds && (!cue?.background?.mode || cue.background.mode === 'inherit') && source.background?.type === 'gradient' && Array.isArray(source.background.paletteColors) && source.background.paletteColors.length >= 3)
                ? { colors: source.background.paletteColors, angle: source.background.angle ?? 180 }
                : null;
        if (effectivePalette) {
            const bgNode = host.querySelector('.cs-bg-layer');
            if (bgNode) {
                bgNode.style.background = `linear-gradient(${effectivePalette.angle}deg, ${effectivePalette.colors.join(', ')})`;
            }
        }
        const composite = block?.composite;
        const nativeCanvas = block?.nativeCanvas;
        const legacyStage = host.firstElementChild;
        if (!beds && nativeCanvas?.replacesLegacy === true) {
            host.querySelectorAll('.cs-card-layer').forEach(node => { node.style.display = 'none'; });
        }
        const entry = {
            scene, host, cueId, source, legacyStage, lastCutoutMask: '',
            activeStepIndex: initialStepIndex,
            magicMoveActive: false,
            setFrame: frame => { lastFrame = frame; },
            textMotions: new Map(), info: cueId ? engine.cueInfo(source, block) : null,
            ratio: composite ? (host.querySelector('.cs-composite-canvas')?.clientWidth || composite.canvasWidth) / composite.canvasWidth : 1,
            items: new Map([...host.querySelectorAll('[data-composite-id]')].map(node => [node.dataset.compositeId, node]))
        };
        if (!beds && nativeCanvas?.elements.length) {
            if (!window.StreamPulseOverlayRuntime) throw new Error('Native presentation renderer is unavailable.');
            const root = document.createElement('div');
            root.className = 'cs-presentation-native';
            root.style.cssText = 'position:absolute;inset:0;pointer-events:none;';
            host.append(root);
            const muted = Boolean(options.muteOutput || options.deterministic);
            entry.native = window.StreamPulseOverlayRuntime.create({
                root, managed: true, deterministic: Boolean(options.deterministic), muteOutput: muted,
                isHidden: () => !playing && !options.deterministic
            });
            entry.native.setStatus(options.getNativeStatus?.() || {});
            entry.native.setOverlay({
                id: `${source.id}-${cueId}`, name: source.name,
                canvas: { ...source.canvas, background: 'transparent' },
                elements: prepareNativeElements(nativeCanvas.elements, initialStepIndex)
            });
        }
        if (options.onMediaEnded && cue?.advance === 'media' && cue.mediaClipId) {
            const video = cue.mediaClipId.startsWith('native:')
                ? entry.native?.getNode(cue.mediaClipId.slice(7))?.querySelector('video')
                : host.querySelector(`[data-clip-id="${CSS.escape(cue.mediaClipId)}"] video.cs-clip-media-el`);
            entry.reportEnded = () => {
                if (current !== entry || !playing || video.loop || !snapshot?.programRevision) return;
                options.onMediaEnded({ projectId: source.id, cueId, clipId: cue.mediaClipId, programRevision: snapshot.programRevision });
            };
            video?.addEventListener('ended', entry.reportEnded);
            entry.video = video;
        }
        refreshTextMotions(entry);
        return entry;
    }

    function refreshTextMotions(entry) {
        const p = entry.scene.getProject(), block = p.blocks[0];
        entry.textMotions = new Map((block?.composite?.elements || []).filter(element => {
            const numbers = element.numberAnim || block.style.numberAnim || p.theme.numberAnim;
            return element.type !== 'number' && element.textAnimation && element.textAnimation.type !== 'none'
                && !(numbers?.enabled && window.OverlayShared?.parseFormattedNumber(element.text).hasNumber);
        }).map(element => [
            element.id, createClockedTextMotion(entry.host.querySelector(`[data-composite-id="${CSS.escape(element.id)}"] .cs-composite-text`), element.textAnimation)
        ]).filter(([, value]) => value));
    }

    function drop(entry) {
        entry?.textMotions?.forEach(motion => motion.destroy());
        entry?.native?.destroy();
        entry?.scene.destroy();
        entry?.host.remove();
    }

    function dropSharedAll() {
        sharedMounts.forEach(entry => {
            entry.runtime?.destroy();
            entry.host?.remove();
        });
        sharedMounts.clear();
    }

    function syncSharedLayers(source, cueId) {
        const active = (source && cueId && typeof engine.activeSharedLayers === 'function')
            ? engine.activeSharedLayers(source, cueId)
            : [];
        const activeIds = new Set(active.map(item => item.id));
        for (const [id, mounted] of sharedMounts.entries()) {
            if (!activeIds.has(id)) {
                mounted.runtime?.destroy();
                mounted.host?.remove();
                sharedMounts.delete(id);
            }
        }
        if (!active.length || !window.StreamPulseOverlayRuntime) return;
        const muted = Boolean(options.muteOutput || options.deterministic);
        for (const layer of active) {
            const placement = layer.shared?.placement === 'over' ? 'over' : 'under';
            const cleanLayer = { ...layer };
            delete cleanLayer.shared;
            const signature = JSON.stringify({ layer: cleanLayer, canvas: source.canvas, muted });
            const existing = sharedMounts.get(layer.id);
            if (existing && existing.signature === signature && existing.placement === placement) {
                existing.runtime?.refreshVisibility();
                continue;
            }
            if (existing) {
                existing.runtime?.destroy();
                existing.host?.remove();
                sharedMounts.delete(layer.id);
            }
            const host = document.createElement('div');
            host.className = 'cs-presentation-shared-layer';
            host.dataset.sharedLayerId = layer.id;
            host.style.cssText = 'position:absolute;inset:0;pointer-events:none;';
            (placement === 'over' ? sharedOverHost : sharedUnderHost).append(host);
            const runtime = window.StreamPulseOverlayRuntime.create({
                root: host, managed: true, deterministic: Boolean(options.deterministic), muteOutput: muted,
                isHidden: () => !playing && !options.deterministic
            });
            runtime.setStatus(options.getNativeStatus?.() || {});
            const prepared = muted
                ? { ...cleanLayer, video: { ...cleanLayer.video, sound: false, muted: true } }
                : cleanLayer;
            const overlayId = `${source.id}-shared-${layer.id}`;
            runtime.setOverlay({
                id: overlayId,
                name: `${source.name} (Shared)`,
                canvas: { ...source.canvas, background: 'transparent' },
                elements: [prepared]
            });
            sharedMounts.set(layer.id, { runtime, host, signature, placement, overlayId });
        }
    }

    function setBed(source) {
        const signature = JSON.stringify(source.tracks.map(track => ({ ...track, clips: track.clips.filter(clip => clip.cueMedia?.scope === 'bed') })));
        if (bed?.signature === signature) return;
        drop(bed); bed = null;
        if (source.tracks.some(track => track.clips.some(clip => clip.cueMedia?.scope === 'bed'))) {
            bed = buildScene(source, '', true); bed.signature = signature;
        }
    }

    function startCrossSlideMagicMove(fromEntry, toEntry) {
        if (options.deterministic || document.hidden || !fromEntry?.native || !toEntry?.native) return false;
        const fromBlock = fromEntry.source.blocks.find(b => b.id === fromEntry.cueId);
        const toBlock = toEntry.source.blocks.find(b => b.id === toEntry.cueId);
        const fromEls = prepareNativeElements(fromBlock?.nativeCanvas?.elements || [], fromEntry.activeStepIndex || 0);
        const toEls = prepareNativeElements(toBlock?.nativeCanvas?.elements || [], toEntry.activeStepIndex || 0);
        const fromByMorph = new Map();
        for (const el of fromEls) {
            if (el.morphId && el.visible !== false) fromByMorph.set(el.morphId, el);
        }
        if (!fromByMorph.size) return false;
        const matched = toEls.filter(el => el.morphId && el.visible !== false && fromByMorph.has(el.morphId));
        if (!matched.length) return false;

        const durationMs = Math.max(240, Math.round((toEntry.info?.transition?.durationSec || 0.6) * 1000));
        const easing = toEntry.info?.transition?.easing || 'quint-out';

        // Hide matched elements on outgoing slide so they hand off seamlessly to incoming slide
        for (const el of matched) {
            const oldEl = fromByMorph.get(el.morphId);
            const oldNode = oldEl && fromEntry.native.getNode(oldEl.id);
            if (oldNode) oldNode.style.visibility = 'hidden';
        }

        // Seed incoming slide with matched elements positioned at their outgoing geometry/styles
        const seedElements = toEls.map(el => {
            if (el.morphId && fromByMorph.has(el.morphId)) {
                const prev = fromByMorph.get(el.morphId);
                return {
                    ...el,
                    x: prev.x,
                    y: prev.y,
                    width: prev.width,
                    height: prev.height,
                    style: { ...(el.style || {}), ...(prev.style || {}) }
                };
            }
            return { ...el, style: { ...(el.style || {}), opacity: 0 } };
        });

        toEntry.magicMoveActive = true;
        toEntry.host.style.zIndex = '15';
        toEntry.host.style.visibility = '';
        applyPose(toEntry.host, { opacity: 1, x: 0, y: 0, scale: 1, rotation: 0, blur: 0, clipPath: '', visible: true });
        toEntry.native.setOverlay({
            id: `${toEntry.source.id}-${toEntry.cueId}`,
            name: toEntry.source.name,
            canvas: { ...toEntry.source.canvas, background: 'transparent' },
            elements: seedElements
        });

        magicRaf = requestAnimationFrame(() => {
            magicRaf = 0;
            if (destroyed || current !== toEntry) return;
            toEntry.native.morphElements(toEls, { durationMs, easing });
        });
        magicTimer = setTimeout(() => {
            magicTimer = 0;
            toEntry.magicMoveActive = false;
            toEntry.host.style.zIndex = '10';
        }, durationMs + 48);
        return true;
    }

    function completedStepFor(entry, builds, cueTime) {
        if (!entry?.info?.builds?.length) return 0;
        const done = entry.info.builds.filter(b => Number.isFinite(builds?.[b]) && builds[b] <= cueTime + 0.001);
        return done.at(-1) || 0;
    }

    function applyStepStateIfChanged(entry, targetStep, animate = true) {
        if (!entry?.native || entry.activeStepIndex === targetStep) return;
        const block = entry.source.blocks.find(b => b.id === entry.cueId);
        const rawElements = block?.nativeCanvas?.elements || [];
        const prevStep = entry.activeStepIndex;
        entry.activeStepIndex = targetStep;
        const hasAnyStepStates = rawElements.some(el => el?.stepStates && Object.keys(el.stepStates).length > 0);
        if (!hasAnyStepStates) return;
        const resolvedElements = prepareNativeElements(rawElements, targetStep);
        const stepDef = (block?.cue?.steps || []).find(s => s.index === (targetStep > prevStep ? targetStep : prevStep));
        const durationMs = (!animate || options.deterministic || document.hidden) ? 0 : (stepDef?.transitionMs ?? 420);
        const easing = stepDef?.transitionEasing || 'quint-out';
        if (typeof entry.native.morphElements === 'function') {
            entry.native.morphElements(resolvedElements, { durationMs, easing });
        } else {
            entry.native.setOverlay({
                id: `${entry.source.id}-${entry.cueId}`, name: entry.source.name,
                canvas: { ...entry.source.canvas, background: 'transparent' },
                elements: resolvedElements
            });
        }
    }

    function install(next, source, oldSource) {
        cancel();
        const seekVideo = snapshot && next.programRevision === snapshot.programRevision &&
            next.mediaSeekRevision !== undefined && next.mediaSeekRevision !== snapshot.mediaSeekRevision;
        snapshot = { cueElapsedSec: 0, programTimeSec: 0, entranceSec: 0, ...next };
        speed = next.speedRate || speed;
        playing = next.playing === true;
        anchor = now();
        if (!next.cueId) {
            drop(current); drop(outgoing); drop(bed); current = outgoing = bed = null;
            dropSharedAll();
            viewport.style.visibility = 'hidden';
            options.onStateChange?.(false);
            return;
        }
        viewport.style.visibility = '';
        let switchedSlide = false;
        const initialCueTime = Math.max(0, (snapshot.cueElapsedSec || 0) - (snapshot.entranceSec || 0));
        if (!current || current.cueId !== next.cueId || current.source !== source) {
            switchedSlide = Boolean(current && current.cueId !== next.cueId);
            drop(outgoing); outgoing = null;
            if (current?.cueId === next.outgoingCueId) outgoing = current;
            else { drop(current); if (next.outgoingCueId && oldSource) outgoing = buildScene(oldSource, next.outgoingCueId); }
            const block = source.blocks.find(b => b.id === next.cueId);
            const tmpInfo = block ? engine.cueInfo(source, block) : null;
            const initStep = tmpInfo?.builds?.filter(b => Number.isFinite(next.buildTimes?.[b]) && next.buildTimes[b] <= initialCueTime + 0.001).at(-1) || 0;
            current = buildScene(source, next.cueId, false, initStep);
        }
        if (next.outgoingCueId && !outgoing && oldSource) outgoing = buildScene(oldSource, next.outgoingCueId);
        if (!next.outgoingCueId) { drop(outgoing); outgoing = null; }
        syncSharedLayers(source, next.cueId);
        setBed(source);
        scenes().forEach(entry => entry.native?.refreshVisibility());
        if (switchedSlide && outgoing && current) {
            startCrossSlideMagicMove(outgoing, current);
        }
        options.onStateChange?.(playing);
        draw();
        if (seekVideo && current.video) {
            const clip = current.lastFrame?.activeClips.find(item => item.clip.id === current.info.block.cue.mediaClipId);
            if (clip) { try { current.video.currentTime = clip.mediaTime; } catch {} }
        }
        if (playing && current.video?.ended) current.reportEnded?.();
    }

    function render(entry, cueTime, builds, exitTime) {
        const frame = engine.evaluateCueFrame(entry.scene.getProject(), entry.cueId, cueTime, builds, {
            exitTime, programTimeSec: snapshot.programTimeSec + Math.max(0, time() - snapshot.cueElapsedSec)
        });
        entry.lastFrame = frame;
        entry.setFrame(frame);
        if (entry.speed !== speed) { entry.speed = speed; entry.scene.setSpeedRate(speed); }
        entry.scene.renderExternal(frame, playing && !document.hidden);

        const targetStep = completedStepFor(entry, builds, cueTime);
        applyStepStateIfChanged(entry, targetStep, !options.deterministic);

        const cutoutEntries = [];
        for (const item of frame.items) {
            if (item.id.startsWith('native:')) {
                const element = entry.source.blocks.find(block => block.id === entry.cueId)?.nativeCanvas?.elements.find(element => `native:${element.id}` === item.id);
                const node = element && entry.native?.getNode(element.id);
                if (element?.type === 'cutout') cutoutEntries.push([element.id, item.pose.visible !== false]);
                if (!node) continue;
                if (node._spMorphing) continue;
                const pose = item.pose;
                node.style.translate = `${pose.x.toFixed(3)}px ${pose.y.toFixed(3)}px`;
                node.style.rotate = `${pose.rotation || 0}deg`;
                node.style.scale = String(pose.scale);
                node.style.opacity = String(pose.opacity * (node._presentationBaseOpacity ?? 1));
                node.style.visibility = pose.visible === false ? 'hidden' : '';
                const wipe = pose.clipPath && !/^inset\(0(?:\.0+)?(?:%|px)? 0(?:\.0+)?(?:%|px)? 0(?:\.0+)?(?:%|px)? 0(?:\.0+)?(?:%|px)?\)$/.test(pose.clipPath);
                node.style.clipPath = wipe ? pose.clipPath : node._presentationBaseClip || '';
                node.style.filter = [node._presentationBaseFilter, pose.blur ? `blur(${pose.blur}px)` : ''].filter(Boolean).join(' ');
                continue;
            }
            const node = entry.items.get(item.id);
            if (!node) continue;
            const element = entry.scene.getProject().blocks[0]?.composite?.elements.find(element => element.id === item.id);
            const ratio = entry.ratio;
            applyPose(node, { ...item.pose, x: item.pose.x * ratio, y: item.pose.y * ratio, opacity: item.pose.opacity * (element?.opacity ?? 1) });
            const textMotion = entry.textMotions.get(item.id);
            if (textMotion) {
                const track = entry.info.tracks.find(track => track.id === item.id);
                const t = item.pose.localTime - track.motion.enter.durationSec - track.motion.enter.delaySec;
                textMotion.seek(t);
                frame.needsAnimation ||= item.pose.visible && textMotion.active(t);
                if (item.pose.visible && t < (element.textAnimation.delay || 0)) {
                    const at = cueTime + element.textAnimation.delay - t;
                    frame.nextWakeSec = frame.nextWakeSec === null ? at : Math.min(frame.nextWakeSec, at);
                }
            }
        }
        if (entry.native && cutoutEntries.length) {
            const maskUrl = entry.native.setCutoutStates(cutoutEntries);
            if (entry.legacyStage && entry.lastCutoutMask !== maskUrl) {
                entry.lastCutoutMask = maskUrl;
                if (maskUrl) {
                    entry.legacyStage.style.setProperty('-webkit-mask-image', maskUrl);
                    entry.legacyStage.style.setProperty('-webkit-mask-size', '100% 100%');
                    entry.legacyStage.style.setProperty('-webkit-mask-repeat', 'no-repeat');
                    entry.legacyStage.style.setProperty('mask-image', maskUrl);
                    entry.legacyStage.style.setProperty('mask-size', '100% 100%');
                    entry.legacyStage.style.setProperty('mask-repeat', 'no-repeat');
                } else {
                    entry.legacyStage.style.removeProperty('-webkit-mask-image');
                    entry.legacyStage.style.removeProperty('mask-image');
                }
            }
        }
        return frame;
    }

    function draw() {
        raf = wake = 0;
        if (destroyed || !snapshot?.cueId || !current || document.hidden && !options.deterministic) return;
        const elapsed = time(), cueTime = Math.max(0, elapsed - snapshot.entranceSec);
        const info = current.info;
        const reverse = snapshot.direction === 'backward';
        const direction = reverse ? ({ left: 'right', right: 'left', up: 'down', down: 'up' })[info.transition.direction] : info.transition.direction;
        const transitionDuration = info.transition.durationSec;
        const exitSec = snapshot.exitSec || 0;
        const progressAt = t => transitionDuration ? Math.max(0, Math.min(1, (t - info.transition.delaySec) / transitionDuration)) : 1;
        const entering = current.magicMoveActive || elapsed >= exitSec;
        current.host.style.visibility = entering ? '' : 'hidden';
        let frame;
        if (entering) {
            if (!current.magicMoveActive) {
                applyPose(current.host, engine.evaluateEffect(info.transition, progressAt(elapsed - exitSec), { width: project.canvas.width, height: project.canvas.height, direction }));
            }
            frame = render(current, cueTime, snapshot.buildTimes || {});
        } else frame = engine.evaluateCueFrame(current.scene.getProject(), current.cueId, cueTime, snapshot.buildTimes || {});
        let moving = elapsed < snapshot.entranceSec || frame.needsAnimation;
        if (outgoing) {
            if (elapsed >= exitSec) { drop(outgoing); outgoing = null; }
            else {
                const oldInfo = outgoing.info;
                const oldDirection = ({ left: 'right', right: 'left', up: 'down', down: 'up' })[direction];
                applyPose(outgoing.host, engine.evaluateEffect(info.transition, progressAt(elapsed), { exiting: true, direction: oldDirection, width: project.canvas.width, height: project.canvas.height }));
                render(outgoing, snapshot.outgoingTimeSec + elapsed - snapshot.cueElapsedSec, snapshot.outgoingBuildTimes || {}, elapsed);
                moving ||= elapsed < oldInfo.exitDurationSec;
            }
        }
        if (bed) {
            const bedProject = bed.scene.getProject();
            const fake = { ...bedProject, blocks: [{ ...current.source.blocks.find(block => block.id === current.cueId), composite: undefined }] };
            const bedFrame = engine.evaluateCueFrame(fake, current.cueId, cueTime, {}, { programTimeSec: snapshot.programTimeSec + elapsed - snapshot.cueElapsedSec });
            bedFrame.activeCards = [];
            bed.lastFrame = bedFrame;
            bed.scene.renderExternal(bedFrame, playing);
            moving ||= bedFrame.needsAnimation;
            if (bedFrame.nextWakeSec !== null) frame.nextWakeSec = frame.nextWakeSec === null ? bedFrame.nextWakeSec : Math.min(frame.nextWakeSec, bedFrame.nextWakeSec);
        }
        options.onTimeUpdate?.({ ...frame, cueId: current.cueId, durationSec: frame.durationSec });
        if (!playing || options.deterministic) return;
        if (moving) raf = requestAnimationFrame(draw);
        else if (frame.nextWakeSec !== null) wake = setTimeout(draw, Math.max(1, (frame.nextWakeSec - cueTime) / speed * 1000));
    }

    function previewCue(id, { allBuilds = true, stepIndex = null } = {}) {
        const block = project?.blocks.find(block => block.id === id && block.enabled !== false && block.type !== 'spacer');
        if (!block) return;
        previewId = id;
        layoutPreview = allBuilds && stepIndex === null;
        const info = engine.cueInfo(project, block);
        let builds = {};
        if (stepIndex !== null) {
            for (const b of info.builds) if (b <= stepIndex) builds[b] = 0;
        } else if (allBuilds) {
            builds = Object.fromEntries(info.builds.map(b => [b, 0]));
        }
        install({
            cueId: id,
            cueElapsedSec: (allBuilds || stepIndex !== null) ? info.transition.delaySec + info.transition.durationSec + Math.max(0, ...info.tracks.map(track => track.endSec)) : 0,
            entranceSec: info.transition.delaySec + info.transition.durationSec,
            programTimeSec: 0, buildTimes: builds, playing: false, speedRate: speed, direction: 'forward'
        }, project);
    }

    function previewStep(stepIndex = 0, { animate = true } = {}) {
        if (!current || !snapshot) return;
        const info = current.info;
        const builds = {};
        for (const b of info.builds) if (b <= stepIndex) builds[b] = 0;
        snapshot.buildTimes = builds;
        applyStepStateIfChanged(current, stepIndex, animate);
        cancel();
        draw();
    }

    function play() {
        if (!snapshot?.cueId || layoutPreview) previewCue(previewId || project.blocks[0]?.id, { allBuilds: false });
        if (!snapshot?.cueId) return;
        const elapsed = time();
        snapshot.programTimeSec += elapsed - snapshot.cueElapsedSec; snapshot.cueElapsedSec = elapsed;
        anchor = now(); playing = true;
        scenes().forEach(entry => entry.native?.refreshVisibility());
        options.onStateChange?.(true); cancel(); draw();
    }
    function pause() {
        if (snapshot) { const elapsed = time(); snapshot.programTimeSec += elapsed - snapshot.cueElapsedSec; snapshot.cueElapsedSec = elapsed; }
        playing = false; cancel();
        scenes().forEach(entry => { entry.scene.pause(); entry.native?.refreshVisibility(); });
        options.onStateChange?.(false);
    }
    function seek(value) {
        if (!project) return;
        if (!snapshot?.cueId) previewCue(previewId || project.blocks[0]?.id);
        if (!snapshot?.cueId) return;
        layoutPreview = false;
        snapshot.cueElapsedSec = snapshot.entranceSec + Math.max(0, Number(value) || 0);
        anchor = now(); cancel(); draw();
    }
    function refitAll(force = false) {
        scenes().forEach(entry => {
            entry.scene.refit();
            entry.native?.refit?.(force);
        });
        sharedMounts.forEach(entry => entry.runtime?.refit?.(force));
    }
    function setProject(next, opts = {}) {
        project = engine.normalizeProject(next);
        exportSolved = null;
        if (opts.variables) variables = opts.variables;
        options.ensureProjectFonts?.(project, variables, () => { if (!destroyed) refitAll(true); });
        solved = engine.solvePresentation(project);
        viewport.style.width = `${project.canvas.width}px`; viewport.style.height = `${project.canvas.height}px`;
        const selected = project.blocks.find(block => block.id === previewId && block.enabled && block.type !== 'spacer')
            || project.blocks.find(block => block.enabled && block.type !== 'spacer');
        if (selected) previewCue(selected.id);
        else install({ cueId: '', playing: false }, project);
        options.onSolved?.(solved);
    }
    function setVariables(values) {
        variables = values;
        scenes().forEach(entry => {
            entry.native?.setStatus(options.getNativeStatus?.() || {});
            entry.native?.tick();
            entry.textMotions.forEach(motion => motion.destroy());
            entry.scene.setVariables(values);
            entry.items = new Map([...entry.host.querySelectorAll('[data-composite-id]')].map(node => [node.dataset.compositeId, node]));
            refreshTextMotions(entry);
        });
        sharedMounts.forEach(entry => {
            entry.runtime?.setStatus(options.getNativeStatus?.() || {});
            entry.runtime?.tick();
        });
        cancel(); draw();
    }
    function visibility() {
        cancel();
        if (document.hidden) scenes().forEach(entry => entry.scene.pause());
        else draw();
    }
    document.addEventListener('visibilitychange', visibility);
    return {
        viewport, setProject, setVariables, play, pause, seek,
        handleNativeEvent(type, data) {
            if (type === 'alert' && current?.host.style.visibility === 'hidden') return;
            current?.native?.handleEvent(type, data);
            sharedMounts.forEach(entry => {
                if (type === 'custom-overlay-video' && data && entry.overlayId) {
                    entry.runtime?.handleEvent(type, { ...data, id: entry.overlayId });
                } else {
                    entry.runtime?.handleEvent(type, data);
                }
            });
        },
        previewCue,
        previewStep,
        restartPreview() { previewCue(previewId || project.blocks[0]?.id, { allBuilds: false }); play(); },
        getPreviewState: () => ({ cueId: snapshot?.cueId || '', layout: layoutPreview, playing, timeSec: Math.max(0, time() - (snapshot?.entranceSec || 0)), buildTimes: snapshot?.buildTimes || {} }),
        previewBuild(previous = false) {
            if (layoutPreview) previewCue(previewId, { allBuilds: false });
            if (!snapshot || !current) return;
            const builds = engine.cueInfo(current.source, current.source.blocks.find(block => block.id === current.cueId)).builds;
            const completed = builds.filter(id => Number.isFinite(snapshot.buildTimes[id]));
            if (previous) delete snapshot.buildTimes[completed.at(-1)];
            else { const next = builds.find(id => !completed.includes(id)); if (next) snapshot.buildTimes[next] = Math.max(0, time() - snapshot.entranceSec); }
            cancel(); draw();
        },
        applyCueSnapshot(next, program) {
            layoutPreview = false;
            if (!program?.project) { if (!next.cueId) install(next, project); return; }
            project = program.project; solved = engine.solvePresentation(project);
            viewport.style.width = `${project.canvas.width}px`; viewport.style.height = `${project.canvas.height}px`;
            const delay = next.playing ? Math.max(0, Date.now() - next.serverTimeMs) / 1000 * (next.speedRate || 1) : 0;
            install({ ...next, cueElapsedSec: next.cueElapsedSec + delay, programTimeSec: next.programTimeSec + delay }, program.project, program.outgoingProject);
        },
        reportMediaEnded() { if (current?.video?.ended) current.reportEnded?.(); },
        isPlaying: () => playing,
        getTime: () => Math.max(0, time() - (snapshot?.entranceSec || 0)),
        getProject: () => project, getSolved: () => solved,
        setSpeedRate(rate) { const active = playing; pause(); speed = Math.max(0.25, Math.min(4, Number(rate) || 1)); if (active) play(); },
        async seekAsync(value) {
            exportTime = Number(value) || 0;
            const timeline = exportSolved ||= engine.exportPresentationFrames(project);
            const found = timeline.segments.findIndex(segment => exportTime >= segment.startSec && exportTime < segment.endSec);
            const index = found < 0 && exportTime >= timeline.totalDurationSec ? timeline.segments.length - 1 : Math.max(0, found);
            const segment = timeline.segments[index];
            if (!segment) return;
            const previous = timeline.segments[index - 1];
            const block = segment.block;
            const buildTimes = (entry, local) => {
                if (!entry.buildEvents) return entry.buildTimes;
                const result = {};
                for (const event of entry.buildEvents) if (event.timeSec <= local) {
                    if (event.action === 'build') result[event.buildIndex] = event.timeSec;
                    else for (const build of entry.info.builds) if (build >= event.buildIndex) delete result[build];
                }
                return result;
            };
            const builds = buildTimes(segment, exportTime - segment.startSec - segment.entranceSec);
            if (index !== exportIndex) { drop(current); drop(outgoing); current = outgoing = null; exportIndex = index; }
            install({ cueId: block.id, cueElapsedSec: exportTime - segment.startSec, exitSec: segment.exitSec, entranceSec: segment.entranceSec, buildTimes: builds,
                outgoingCueId: previous && exportTime - segment.startSec < segment.exitSec ? previous.blockId : '',
                outgoingTimeSec: previous ? previous.dwellSec + Math.max(0, exportTime - segment.startSec) : 0,
                outgoingBuildTimes: previous ? buildTimes(previous, previous.dwellSec) : {},
                programTimeSec: exportTime, playing: false,
                direction: previous && project.blocks.indexOf(block) < project.blocks.indexOf(previous.block) ? 'backward' : 'forward' }, project, project);
            await Promise.all(scenes().map(entry => Promise.all([entry.scene.ensureFontsReady(), entry.native?.waitForMediaReady()])));
            draw();
            await Promise.all(scenes().filter(entry => entry.lastFrame).map(entry => Promise.all([
                entry.scene.seekAsync(entry.lastFrame.timeSec, entry.lastFrame),
                entry.native?.seekMedia(entry.lastFrame.timeSec)
            ])));
            return { timeSec: exportTime, durationSec: timeline.totalDurationSec };
        },
        async ensureFontsReady() {
            if (project && options.ensureProjectFonts) {
                try { await options.ensureProjectFonts(project, variables); } catch {}
            }
            await Promise.all(scenes().map(entry => Promise.all([entry.scene.ensureFontsReady(), entry.native?.waitForMediaReady()])));
            if (document.fonts?.ready) {
                try { await document.fonts.ready; } catch {}
            }
            refitAll(true);
        },
        preloadAudioReady: opts => Promise.all(scenes().map(entry => entry.scene.preloadAudioReady(opts))),
        preloadAllMedia: opts => Promise.all(scenes().map(entry => entry.scene.preloadAllMedia(opts))),
        refit: (force = false) => refitAll(force),
        remeasureAndResolve: () => scenes().forEach(entry => entry.scene.remeasureAndResolve()),
        updateAudioMix: (...args) => scenes().forEach(entry => entry.scene.updateAudioMix(...args)),
        listStaticBlocks: () => project.blocks.filter(block => block.enabled && block.type !== 'spacer').map(block => ({ id: block.id, title: block.title })),
        async prepareStaticBlock(id) {
            previewCue(id);
            await Promise.all(scenes().map(entry => Promise.all([entry.scene.ensureFontsReady(), entry.native?.waitForMediaReady()])));
            return project.canvas;
        },
        async prepareStaticSheet() { throw new Error('Choose individual presentation slides for still export.'); },
        getDiagnostics: () => ({ scenes: scenes().length, rafActive: Boolean(raf), wakeScheduled: Boolean(wake), cueId: snapshot?.cueId }),
        destroy() { destroyed = true; cancel(); document.removeEventListener('visibilitychange', visibility); scenes().forEach(drop); dropSharedAll(); viewport.remove(); }
    };
}
