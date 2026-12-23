async function resolveTarget(obsService, target, cache = new Map()) {
    const root = target.sceneName;
    const container = target.containerName || root;
    const list = async (name, group) => {
        const key = `${group}:${name}`;
        if (!cache.has(key)) cache.set(key, obsService.callRequest(group ? 'GetGroupSceneItemList' : 'GetSceneItemList', { sceneName: name }));
        return (await cache.get(key))?.sceneItems || [];
    };
    let items = await list(root, false);
    if (container !== root) {
        const visited = new Set([root]);
        const find = async (entries, depth = 0) => {
            if (depth > 12) return null;
            for (const entry of entries) {
                if (!entry.isGroup || visited.has(entry.sourceName)) continue;
                visited.add(entry.sourceName);
                const children = await list(entry.sourceName, true);
                if (entry.sourceName === container) return children;
                const found = await find(children, depth + 1);
                if (found) return found;
            }
            return null;
        };
        items = await find(items);
        if (!items) throw Object.assign(new Error('Saved group is no longer in this scene. Rebind this state.'), { code: 'OBS_TARGET_MISSING' });
    }
    const hasSourceName = typeof target.sourceName === 'string' && target.sourceName.trim() !== '';
    const hasSceneItemId = Number.isInteger(target.sceneItemId);
    if (!hasSourceName && !hasSceneItemId) {
        throw new Error('Provide a source name or scene item ID to resolve the target.');
    }
    const matches = items.filter(item => (!hasSourceName || item.sourceName === target.sourceName)
        && (target.sceneItemId == null || item.sceneItemId === target.sceneItemId));
    if (matches.length !== 1) {
        throw Object.assign(new Error('Scene item is missing or ambiguous. Rebind this state to the intended item.'), {
            code: matches.length ? 'OBS_TARGET_AMBIGUOUS' : 'OBS_TARGET_MISSING'
        });
    }
    return matches[0];
}

async function findSourceInScene(obsService, sceneName, sourceName, cache = new Map()) {
    const list = async (name, group) => {
        const key = `${group}:${name}`;
        if (!cache.has(key)) cache.set(key, obsService.callRequest(group ? 'GetGroupSceneItemList' : 'GetSceneItemList', { sceneName: name }));
        return (await cache.get(key))?.sceneItems || [];
    };
    const visited = new Set([sceneName]);
    const walk = async (containerName, entries, depth = 0) => {
        if (depth > 12) return null;
        for (const entry of entries) {
            if (entry.sourceName === sourceName && !entry.isGroup) {
                return { sceneName, containerName, sourceName, sceneItemId: entry.sceneItemId };
            }
        }
        for (const entry of entries) {
            if (!entry.isGroup || visited.has(entry.sourceName)) continue;
            visited.add(entry.sourceName);
            const children = await list(entry.sourceName, true).catch(() => []);
            const found = await walk(entry.sourceName, children, depth + 1);
            if (found) return found;
        }
        return null;
    };
    const rootItems = await list(sceneName, false).catch(() => []);
    return walk(sceneName, rootItems, 0);
}

module.exports = { resolveTarget, findSourceInScene };
