const fs = require('node:fs');
const crypto = require('node:crypto');
const { writableTransform } = require('../../shared/obs-layout-state.cjs');
const { normalizeAspectConfig, resolveTargetRatio } = require('../../shared/obs-layout.cjs');

const PROTOCOL = 1;
const HELPER_VERSION = 'item-fade-2';
const HELP = 'Download and reload streampulse-aspect.lua in OBS Tools → Scripts, using this StreamPulse installation’s shared data folder.';

module.exports = function createItemFadeBridge({ responsePath, publish, previous = null, now = Date.now, timeoutMs = 1800, commandTimeoutMs = 12000 } = {}) {
    const session = crypto.randomBytes(16).toString('hex');
    const commands = new Map();
    const recoveries = new Map();
    let probe = null;
    let timer = null;
    let cached = null;
    let disposed = false;
    let probing = null;
    let helperId = '';
    const waiters = new Set();
    const unavailable = reason => ({ available: false, reason });
    const snapshot = () => ({
        protocol: PROTOCOL, helperVersion: HELPER_VERSION, session,
        probe: probe?.id || '', helperId: commands.size ? helperId : '', expiresAt: now() + 12000,
        commands: [...commands.values()].map(entry => entry.command), recoveries: [...recoveries.values()]
    });
    const emit = () => publish?.();
    const key = entry => JSON.stringify([entry.containerName || entry.sceneName, entry.sceneItemId]);
    const slotPath = command => `${responsePath}.slot-${command.slot}.json`;
    const readResult = (command, response) => {
        const result = response?.results?.find(item => item.id === command.id);
        if (result) return result;
        try {
            const file = slotPath(command);
            if (fs.statSync(file).size > 16 * 1024) return undefined;
            const ack = JSON.parse(fs.readFileSync(file, 'utf8'));
            if (ack.id === command.id && ack.session === (command.session || session) && ack.helperId === command.helperId) return ack;
        } catch { /* No durable completion acknowledgement yet. */ }
        return undefined;
    };
    const forget = command => {
        commands.delete(command.id);
        recoveries.delete(command.id);
        try { fs.unlinkSync(slotPath(command)); } catch { /* Already removed. */ }
    };
    const oldCommands = [
        ...(Array.isArray(previous?.itemFadeRecovery) ? previous.itemFadeRecovery : []),
        ...(Array.isArray(previous?.itemFade?.commands) ? previous.itemFade.commands.map(command => ({
            ...command, session: previous.itemFade.session
        })) : [])
    ];
    for (const command of oldCommands.slice(0, 64)) {
        if (recoveries.size >= 32) break;
        if (!command || typeof command.id !== 'string' || !/^[a-f0-9]{24,64}$/i.test(command.id)
            || typeof command.session !== 'string' || !command.helperId
            || !Number.isInteger(command.slot) || command.slot < 0 || command.slot >= 32) continue;
        const ack = readResult(command, null);
        if (ack && !ack.recoveryFailed) continue;
        recoveries.set(command.id, {
            id: command.id, session: command.session, helperId: command.helperId, slot: command.slot,
            sceneName: command.sceneName, containerName: command.containerName, sceneItemId: command.sceneItemId,
            sourceUuid: command.sourceUuid
        });
    }
    const read = () => {
        try {
            if (!responsePath || fs.statSync(responsePath).size > 128 * 1024) return null;
            const result = JSON.parse(fs.readFileSync(responsePath, 'utf8'));
            return result.protocol === PROTOCOL && result.helperVersion === HELPER_VERSION && result.session === session
                && (!commands.size || result.helperId === helperId) ? result : null;
        } catch { return null; }
    };
    function stopIdleTimer() {
        if (waiters.size || !timer) return;
        clearInterval(timer);
        timer = null;
    }
    function poll() {
        const response = read();
        for (const waiter of [...waiters]) {
            try { waiter(response); } catch (error) { waiter.fail(error); }
        }
        stopIdleTimer();
    }
    function waitFor(select, duration) {
        return new Promise((resolve, reject) => {
            const deadline = now() + duration;
            const finish = (error, value) => {
                waiters.delete(waiter);
                stopIdleTimer();
                if (error) reject(error); else resolve(value);
            };
            const waiter = response => {
                const result = select(response);
                if (result !== undefined) finish(null, result);
                else if (disposed || now() >= deadline) finish(new Error(disposed ? 'Item Fade helper was shut down' : `Item Fade helper did not acknowledge the request. ${HELP}`));
            };
            waiter.fail = error => finish(error);
            waiters.add(waiter);
            if (!timer) timer = setInterval(poll, 25);
            poll();
        });
    }
    async function capability(force = false) {
        if (disposed || !responsePath) return unavailable(`Item Fade requires a local shared data folder. ${HELP}`);
        if (!force && cached && now() - cached.at < 1000) return cached.value;
        if (probing) return probing;
        probing = (async () => {
            probe = { id: crypto.randomBytes(12).toString('hex') };
            const id = probe.id;
            try {
                emit();
                const result = await waitFor(response => response?.probe === id ? response : undefined, timeoutMs);
                helperId = result.helperId || '';
                const value = result.available === true && helperId ? { available: true, reason: '', ...(result.layoutMorph === true ? { layoutMorph: true } : {}) }
                    : unavailable(`${result.reason || 'This OBS Lua runtime does not support native item Fade.'} ${HELP}`);
                cached = { at: now(), value };
                return value;
            } catch (error) {
                const value = unavailable(error.message);
                cached = { at: now(), value };
                return value;
            } finally {
                probe = null;
                probing = null;
                emit();
            }
        })();
        return probing;
    }
    async function animate(entry, options, current) {
        const cap = await capability(true);
        if (!cap.available) throw new Error(cap.reason);
        if (options.layoutMorph && !cap.layoutMorph) throw new Error(`Directional layout transitions require the updated OBS Lua helper. ${HELP}`);
        if (!current()) return { cancelled: true };
        if (!entry.sourceUuid) throw new Error('OBS did not expose a stable source UUID for this item. Update OBS before using Item Fade.');
        if (commands.size + recoveries.size >= 32) throw new Error('Too many concurrent or recovering Item Fade commands (maximum 32)');
        const id = crypto.randomBytes(16).toString('hex');
        const usedSlots = new Set([
            ...[...commands.values()].map(item => item.command.slot), ...[...recoveries.values()].map(item => item.slot)
        ]);
        let slot = 0;
        while (usedSlots.has(slot)) slot++;
        const command = {
            id, slot, helperId, sceneName: entry.sceneName, containerName: entry.containerName || entry.sceneName,
            sceneItemId: entry.sceneItemId, sourceName: entry.sourceName, sourceUuid: entry.sourceUuid,
            transform: writableTransform(entry.to),
            applyVisibility: typeof entry.targetVisible === 'boolean',
            targetVisible: entry.targetVisible === true,
            durationMs: Math.max(0, Math.min(3000, Number(options.durationMs) || 0)),
            expiresAt: now() + 10000, cancel: false
        };
        if (options.visibilityMotion) Object.assign(command, options.visibilityMotion);
        if (options.layoutMorph) {
            const aspect = normalizeAspectConfig(options.layoutMorph.aspect);
            Object.assign(command, {
                mode: 'layout_morph', order: options.layoutMorph.order,
                aspectDurationMs: Math.max(0, Math.min(3000, Number(options.layoutMorph.aspectDurationMs) || 0)),
                aspect: { ...aspect, targetRatio: aspect.ratio === 'native' ? 0 : resolveTargetRatio(aspect) },
                easing: options.easing || 'ease-in-out',
                pathType: entry.motion?.pathType || options.pathType || 'direct',
                pathCurve: entry.motion?.pathCurve ?? options.pathCurve ?? 0.28,
                waypoints: entry.motion?.waypoints?.length ? entry.motion.waypoints
                    : options.pathControlPoint ? [options.pathControlPoint] : []
            });
        }
        const pending = { command, key: key(entry), uncertain: false };
        commands.set(id, pending);
        let cancelled = false;
        let sent = false;
        let acknowledged = false;
        let finished = false;
        const finishMorph = res => {
            if (finished) return;
            finished = true;
            options.layoutMorph?.onFinish?.(res);
        };
        try {
            options.layoutMorph?.onStart?.();
            emit();
            sent = true;
            const result = await waitFor(response => {
                if (!current() && !command.cancel) {
                    cancelled = command.cancel = true;
                    emit();
                }
                return readResult(command, response);
            }, commandTimeoutMs);
            acknowledged = result.recoveryFailed !== true;
            finishMorph(result);
            if (result.error) throw new Error(result.error);
            if (!acknowledged) throw new Error('OBS could not restore the original item transitions. Reload the helper and verify the item in OBS before retrying.');
            return { cancelled: cancelled || result.cancelled === true || !current() };
        } catch (error) {
            cached = null;
            let recoveredResult = null;
            // Keep the command until its lease expires if the helper disappeared.
            // A new engine owner waits for recovery before touching this physical item.
            if (sent && !acknowledged) {
                command.cancel = true;
                try {
                    emit();
                    const result = await waitFor(response => readResult(command, response), timeoutMs);
                    recoveredResult = result;
                    acknowledged = result.recoveryFailed !== true;
                } catch { /* Keep this physical item fenced until restoration is acknowledged. */ }
            }
            finishMorph(recoveredResult || { error: error?.message || 'Layout morph failed' });
            pending.uncertain = sent && !acknowledged;
            throw error;
        } finally {
            if (!pending.uncertain) forget(command);
            emit();
        }
    }
    return {
        snapshot: () => probe || commands.size ? snapshot() : undefined,
        recoverySnapshot: () => recoveries.size ? [...recoveries.values()] : undefined,
        journal: () => ({
            pending: [
                ...recoveries.values(),
                ...[...commands.values()].map(({ command }) => ({
                    id: command.id, session, helperId: command.helperId, slot: command.slot,
                    sceneName: command.sceneName, containerName: command.containerName,
                    sceneItemId: command.sceneItemId, sourceUuid: command.sourceUuid
                }))
            ]
        }),
        capability, animate,
        status({ configured = false } = {}) {
            const age = cached ? now() - cached.at : Infinity;
            const refreshAfter = cached?.value.available ? 10000 : 30000;
            if (configured && !disposed && !probing && age >= refreshAfter) void capability(true).catch(() => {});
            if (probing) return unavailable(`Checking native item Fade helper readiness. ${HELP}`);
            if (cached && age < refreshAfter + 5000) return cached.value;
            return unavailable(configured
                ? `Checking native item Fade helper readiness. ${HELP}`
                : `Save a Fade state to check native item Fade helper readiness. ${HELP}`);
        },
        async beforeMotion(entry) {
            for (const recovery of recoveries.values()) {
                if (key(recovery) !== key(entry)) continue;
                try {
                    let ack = readResult(recovery, null);
                    if (!ack) {
                        const cap = await capability(true);
                        if (!cap.available) throw new Error(cap.reason);
                        ack = await waitFor(() => readResult(recovery, null), timeoutMs);
                    }
                    if (ack.recoveryFailed) throw new Error(ack.error || 'OBS could not restore the original transitions');
                    forget(recovery);
                    emit();
                } catch (error) {
                    throw new Error(`This item has an unfinished Fade from before StreamPulse restarted; no new state was applied. Reload the existing OBS Lua helper and verify its original Show/Hide transitions. ${error.message}`);
                }
            }
            for (const pending of commands.values()) {
                if (!pending.uncertain || pending.key !== key(entry)) continue;
                try {
                    emit();
                    const ack = await waitFor(response => readResult(pending.command, response), timeoutMs);
                    if (ack.recoveryFailed) throw new Error(ack.error || 'OBS could not restore the original transitions');
                    forget(pending.command);
                    emit();
                } catch (error) {
                    throw new Error(`This item is waiting for confirmed Fade recovery; no new state was applied. Reload the existing OBS Lua helper and verify its original Show/Hide transitions. ${error.message}`);
                }
            }
        },
        dispose() {
            disposed = true;
            probe = null;
            for (const { command } of commands.values()) command.cancel = true;
            emit();
            poll();
            if (timer) clearInterval(timer);
            timer = null;
        }
    };
};

module.exports.PROTOCOL = PROTOCOL;
module.exports.HELPER_VERSION = HELPER_VERSION;
