const { writableTransform } = require('../../shared/obs-layout-state.cjs');
const { evalEasing, evalPathPoint } = require('../../shared/obs-layout.cjs');
const { performance } = require('node:perf_hooks');

module.exports = function createLayoutMotion({ obsService, itemFade = null, beforeItemMotion = null }) {
    const owners = new Map();
    const sourceOwners = new Map();
    const call = (type, data) => obsService.callRequest(type, data);
    let pendingWrites = [];
    let flushTimer = null;
    const motionKey = target => {
        const container = target.containerName || target.sceneName;
        return JSON.stringify(container === target.sceneName
            ? ['scene', target.sceneName, target.sceneItemId]
            : ['container', container, target.sceneItemId]);
    };
    function write(type, data, current) {
        if (typeof obsService.callRequestBatch !== 'function') return call(type, data);
        return new Promise((resolve, reject) => {
            pendingWrites.push({ type, data, current, resolve, reject });
            if (flushTimer) return;
            flushTimer = setTimeout(async () => {
                flushTimer = null;
                const pending = pendingWrites;
                pendingWrites = [];
                const batch = pending.filter(entry => {
                    if (entry.current()) return true;
                    entry.resolve();
                    return false;
                });
                if (!batch.length) return;
                try {
                    const results = await obsService.callRequestBatch(batch.map(entry => ({ requestType: entry.type, requestData: entry.data })));
                    batch.forEach((entry, index) => {
                        if (results[index]?.requestStatus?.result !== true) entry.reject(new Error(results[index]?.requestStatus?.comment || 'OBS batch write failed'));
                        else entry.resolve();
                    });
                } catch (error) {
                    for (const entry of batch) entry.reject(error);
                }
            }, 1);
        });
    }

    function reserve(target) {
        const key = motionKey(target);
        const previous = owners.get(key);
        if (previous) { previous.cancelled = true; previous.wake?.(); }
        const token = { key, cancelled: false, done: previous?.done || Promise.resolve() };
        owners.set(key, token);
        return token;
    }

    function release(token) {
        if (owners.get(token.key) === token) owners.delete(token.key);
    }

    async function animateItem(entry, options) {
        const token = entry.token || reserve(entry);
        const previousDone = token.done;
        let finish;
        token.done = new Promise(resolve => { finish = resolve; });
        const current = () => !token.cancelled && owners.get(token.key) === token;
        const pause = ms => new Promise(resolve => {
            const finishWait = () => { clearTimeout(timer); delete token.wake; resolve(); };
            const timer = setTimeout(finishWait, ms);
            token.wake = finishWait;
        });
        const sceneName = entry.containerName || entry.sceneName;
        const itemData = { sceneName, sceneItemId: entry.sceneItemId };
        const request = async (type, data) => {
            if (!current()) return false;
            await write(type, data, current);
            return current();
        };
        let fadeKey = null;
        let fadeTouched = false;
        try {
            await previousDone;
            if (!current()) return { cancelled: true };
            if (beforeItemMotion) await beforeItemMotion(entry);
            if (!current()) return { cancelled: true };
            const transition = entry.motion?.transitionType || options.transitionType || 'move';
            const to = writableTransform(entry.to);
            if (options.itemLocal && transition === 'cut') {
                if (Object.keys(to).length) await call('SetSceneItemTransform', { ...itemData, sceneItemTransform: to });
                if (current() && typeof entry.targetVisible === 'boolean') {
                    await call('SetSceneItemEnabled', { ...itemData, sceneItemEnabled: entry.targetVisible });
                }
                return { cancelled: !current() };
            }
            const live = await call('GetSceneItemTransform', itemData);
            if (!current()) return { cancelled: true };
            if (!live?.sceneItemTransform) throw new Error('OBS did not return a scene item transform');
            const from = live.sceneItemTransform;
            const visible = await call('GetSceneItemEnabled', itemData);
            if (!current()) return { cancelled: true };
            const fromVisible = typeof visible?.sceneItemEnabled === 'boolean' ? visible.sceneItemEnabled : entry.fromVisible !== false;
            const targetVisible = entry.targetVisible;
            if (options.layoutRecall && entry.layoutMorph && (!fromVisible || !targetVisible)) {
                await entry.layoutMorph.onVisibilityChange?.();
                if (!current()) return { cancelled: true };
            }
            const rule = entry.visibilityTransition;
            if (rule && [rule.showKind, rule.hideKind].includes('canvas_slide')
                && typeof targetVisible === 'boolean' && fromVisible !== targetVisible) {
                if (!itemFade) throw new Error('Canvas-edge slides require the updated StreamPulse OBS Lua helper.');
                const side = targetVisible ? 'show' : 'hide';
                const kind = rule[side + 'Kind'];
                const direction = rule[side + 'Dir'] || (targetVisible ? 'right' : 'left');
                const edgeDirection = targetVisible
                    ? ({ right: 'left', left: 'right', up: 'down', down: 'up' }[direction] || 'left')
                    : direction;
                const waitMs = Math.max(0, Math.min(2000, Number(entry.motion?.delayMs) || 0));
                if (waitMs) await pause(waitMs);
                if (!current()) return { cancelled: true };
                return await itemFade(entry, {
                    ...options, durationMs: rule[side + 'DurationMs'],
                    visibilityMotion: {
                        mode: kind === 'canvas_slide' ? 'canvas_slide' : 'native_visibility',
                        nativeKind: kind, direction: kind === 'canvas_slide' ? edgeDirection : direction,
                        easing: rule[side + 'Easing'] || (targetVisible ? 'ease-out' : 'ease-in')
                    }
                }, current);
            }
            if (options.layoutRecall && typeof targetVisible === 'boolean' && (!fromVisible || !targetVisible)) {
                if (!fromVisible && !targetVisible) return { cancelled: !current() };
                const waitMs = Math.max(0, Math.min(2000, Number(entry.motion?.delayMs) || 0));
                if (waitMs) await pause(waitMs);
                if (!current()) return { cancelled: true };
                // Native Hide owns the outgoing pose; position incoming items before native Show starts.
                if (targetVisible && Object.keys(to).length) {
                    await request('SetSceneItemTransform', { ...itemData, sceneItemTransform: to });
                }
                await request('SetSceneItemEnabled', { ...itemData, sceneItemEnabled: targetVisible });
                return { cancelled: !current() };
            }
            if (options.itemLocal && transition === 'fade') {
                if (!itemFade) throw new Error('Item Fade requires the current StreamPulse OBS Lua helper. Download and reload streampulse-aspect.lua in OBS Tools → Scripts.');
                return await itemFade(entry, options, current);
            }
            if (options.layoutRecall && entry.layoutMorph && fromVisible && targetVisible) {
                if (!itemFade) throw new Error('Directional layout transitions require the updated StreamPulse OBS Lua helper.');
                const waitMs = Math.max(0, Math.min(2000, Number(entry.motion?.delayMs) || 0));
                if (waitMs) await pause(waitMs);
                if (!current()) return { cancelled: true };
                return await itemFade(entry, { ...options, layoutMorph: entry.layoutMorph,
                    durationMs: transition === 'cut' ? 0 : options.durationMs }, current);
            }
            if (options.itemLocal && !['move', 'cut'].includes(transition)) {
                throw new Error(`Unsupported independent source-state transition: ${transition}`);
            }
            const duration = transition === 'cut' ? 0 : Math.max(0, Math.min(3000, Number(options.durationMs) || 0));
            const entering = targetVisible === true && !fromVisible;
            const exiting = targetVisible === false && fromVisible;
            // Source filters are global in OBS, never use them for independent item states.
            const useFade = !options.itemLocal && duration > 0 && (entering || exiting || transition === 'fade' || transition === 'move-fade');
            if (useFade) {
                fadeKey = entry.sourceName;
                if (sourceOwners.has(fadeKey)) throw new Error(`Another transition is using the shared fade filter on "${fadeKey}"`);
                sourceOwners.set(fadeKey, token);
            }
            const opacity = async value => {
                if (!current()) return;
                try {
                    await call('SetSourceFilterSettings', { sourceName: entry.sourceName, filterName: 'StreamPulse Fade', filterSettings: { opacity: value }, overlay: true });
                } catch {
                    if (!current()) return;
                    await call('CreateSourceFilter', { sourceName: entry.sourceName, filterName: 'StreamPulse Fade', filterKind: 'color_filter_v2', filterSettings: { opacity: value } });
                }
                fadeTouched = true;
            };
            if (entering) {
                if (useFade) await opacity(0);
                await request('SetSceneItemEnabled', { ...itemData, sceneItemEnabled: true });
            }
            const waitMs = Math.max(0, Math.min(2000, Number(entry.motion?.delayMs) || 0));
            if (waitMs && current()) await pause(waitMs);
            const startedAt = performance.now();
            let swapped = false;
            for (;;) {
                if (!current()) return { cancelled: true };
                const raw = duration ? Math.min(1, (performance.now() - startedAt) / duration) : 1;
                const t = raw === 1 ? 1 : evalEasing(raw, options.easing);
                if (useFade) {
                    const value = entering ? t : exiting ? 1 - t
                        : transition === 'fade' ? Math.abs(2 * t - 1) : 1 - 0.65 * Math.sin(raw * Math.PI);
                    await opacity(value);
                }
                const patch = {};
                const isFadeSwap = useFade && transition === 'fade' && !entering && !exiting;
                if (isFadeSwap) {
                    if (!swapped && raw >= 0.5) { Object.assign(patch, to); swapped = true; }
                } else {
                    for (const [key, value] of Object.entries(to)) {
                        if (key === 'positionX' || key === 'positionY') continue;
                        if (typeof value !== 'number' || ['alignment', 'boundsAlignment'].includes(key)) {
                            if (raw === 1) patch[key] = value;
                        } else {
                            const start = Number(from[key]) || 0;
                            patch[key] = raw === 1 ? value : start + (value - start) * t;
                        }
                    }
                    if (to.positionX !== undefined || to.positionY !== undefined) {
                        const x0 = Number(from.positionX) || 0, y0 = Number(from.positionY) || 0;
                        const point = raw === 1 ? { x: to.positionX ?? x0, y: to.positionY ?? y0 }
                            : evalPathPoint(x0, y0, to.positionX ?? x0, to.positionY ?? y0, t, {
                                pathType: entry.motion?.pathType || options.pathType,
                                pathCurve: entry.motion?.pathCurve ?? options.pathCurve,
                                controlPoint: options.pathControlPoint,
                                waypoints: entry.motion?.waypoints
                            });
                        if (to.positionX !== undefined) patch.positionX = point.x;
                        if (to.positionY !== undefined) patch.positionY = point.y;
                    }
                }
                if (Object.keys(patch).length) await request('SetSceneItemTransform', { ...itemData, sceneItemTransform: writableTransform(patch) });
                if (raw === 1) break;
                await pause(33);
            }
            if (typeof targetVisible === 'boolean') await request('SetSceneItemEnabled', { ...itemData, sceneItemEnabled: targetVisible });
            return { cancelled: !current() };
        } finally {
            if (fadeTouched) {
                await call('SetSourceFilterSettings', { sourceName: entry.sourceName, filterName: 'StreamPulse Fade', filterSettings: { opacity: 1 }, overlay: true }).catch(() => {});
            }
            if (fadeKey && sourceOwners.get(fadeKey) === token) sourceOwners.delete(fadeKey);
            release(token);
            finish();
        }
    }

    return {
        reserve,
        release,
        isActive: target => owners.has(motionKey(target)),
        cancel(target) {
            const token = owners.get(motionKey(target));
            if (token) { token.cancelled = true; token.wake?.(); }
        },
        async animate(entries, options = {}) {
            const results = await Promise.allSettled(entries.map(entry => animateItem(entry, options)));
            const failed = results.find(result => result.status === 'rejected');
            if (failed) throw failed.reason;
            return { cancelled: results.some(result => result.value?.cancelled) };
        }
    };
};
