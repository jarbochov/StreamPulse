const caches = new WeakMap();
const cacheToken = Symbol('csv-cache-token');
const sourceKey = source => JSON.stringify([source?.mode, source?.path, source?.headers !== false]);

function cacheFor(status) {
    const token = status[cacheToken] ||= {};
    let cache = caches.get(token);
    if (!cache) { cache = { entries: new Map(), generation: 0 }; caches.set(token, cache); }
    return cache;
}

export async function refreshCsvTables(status, elements, retainedElements = elements) {
    const cache = cacheFor(status);
    const generation = ++cache.generation;
    const definitions = (elements || []).filter(element => element.type === 'data-display')
        .map(element => status.variableDisplays?.find(display => display.id === element.display?.displayId))
        .filter(display => display?.kind === 'table' && display.table?.sourceMode === 'csv' && display.table.csv?.path);
    const retained = new Set((retainedElements || []).filter(element => element.type === 'data-display')
        .map(element => status.variableDisplays?.find(display => display.id === element.display?.displayId))
        .filter(display => display?.kind === 'table' && display.table?.sourceMode === 'csv' && display.table.csv?.path)
        .map(display => sourceKey(display.table.csv)));
    const next = {};
    await Promise.all(definitions.map(async display => {
        const source = display.table.csv;
        const key = sourceKey(source);
        let entry = cache.entries.get(key);
        if (!entry) {
            entry = { data: null, error: '', signature: '', etag: '', pending: null };
            cache.entries.set(key, entry);
        }
        if (!entry.pending) {
            const query = new URLSearchParams({ mode: source.mode, path: source.path, headers: source.headers === false ? '0' : '1' });
            entry.pending = fetch(`/api/variable-displays/csv-source?${query}`, { cache: 'no-store', headers: entry.etag ? { 'If-None-Match': entry.etag } : {} }).then(async response => {
                if (response.status === 304 && entry.data) { entry.error = ''; return; }
                const data = await response.json().catch(() => ({}));
                if (!response.ok) throw new Error(data.error || 'Could not read CSV');
                Object.defineProperty(data, '_csvSourceKey', { value: key });
                const signature = JSON.stringify(data);
                if (signature !== entry.signature) { entry.data = data; entry.signature = signature; }
                entry.etag = response.headers.get('etag') || '';
                entry.error = '';
            }).catch(error => {
                entry.error = error.message || 'Could not read CSV';
            }).finally(() => { entry.pending = null; });
        }
        await entry.pending;
        const current = status.variableDisplays?.find(item => item.id === display.id);
        if (current?.table?.sourceMode === 'csv' && sourceKey(current.table.csv) === key && entry.data) next[display.id] = entry.data;
    }));
    if (generation !== cache.generation) return false;
    for (const key of cache.entries.keys()) if (!retained.has(key)) cache.entries.delete(key);
    const previous = status.csvTables || {};
    const changed = Object.keys(previous).length !== Object.keys(next).length
        || Object.keys(next).some(id => previous[id] !== next[id]);
    status.csvTables = next;
    return changed;
}

export function csvSourceError(source, status) {
    return status ? cacheFor(status).entries.get(sourceKey(source))?.error || '' : '';
}
