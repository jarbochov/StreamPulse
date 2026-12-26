'use strict';

function toCsvCell(val) {
    const s = String(val ?? '');
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function parseCsvRows(text, { strict = false } = {}) {
    const rows = [];
    let row = [];
    let cell = '';
    let inQuotes = false;
    let closedQuote = false;
    const clean = String(text || '').replace(/^\uFEFF/, '');
    for (let i = 0; i < clean.length; i++) {
        const ch = clean[i];
        if (inQuotes) {
            if (ch === '"') {
                if (clean[i + 1] === '"') { cell += '"'; i++; }
                else { inQuotes = false; closedQuote = true; }
            } else {
                cell += ch;
            }
        } else if (ch === '"') {
            if (strict && (cell || closedQuote)) throw new Error('CSV contains an invalid quoted field');
            inQuotes = true;
        } else if (ch === ',') {
            row.push(cell);
            cell = '';
            closedQuote = false;
        } else if (ch === '\r' || ch === '\n') {
            if (ch === '\r' && clean[i + 1] === '\n') i++;
            row.push(cell);
            if (row.some(c => c.trim() !== '')) rows.push(row);
            row = [];
            cell = '';
            closedQuote = false;
        } else {
            if (strict && closedQuote) throw new Error('CSV contains text after a closing quote');
            cell += ch;
        }
    }
    if (strict && inQuotes) throw new Error('CSV contains an unterminated quoted field');
    row.push(cell);
    if (row.some(c => c.trim() !== '')) rows.push(row);
    return rows;
}

function parseCsvTable(csvText) {
    const rows = parseCsvRows(csvText);
    if (rows.length < 2) throw new Error('CSV must include a header row and at least one data row');
    const seen = new Map();
    const headers = rows[0].map((raw, idx) => {
        const base = String(raw || '').trim() || `Column ${idx + 1}`;
        const count = seen.get(base) || 0;
        seen.set(base, count + 1);
        return count === 0 ? base : `${base} (${count + 1})`;
    });
    const records = rows.slice(1).map(dataRow => {
        const rec = {};
        for (let c = 0; c < headers.length; c++) {
            rec[headers[c]] = dataRow[c] ?? '';
        }
        return rec;
    });
    return { format: 'csv', headers, rows: records };
}

function extractJsonArray(raw) {
    let parsed = raw;
    if (typeof raw === 'string') {
        try {
            parsed = JSON.parse(raw.replace(/^\uFEFF/, ''));
        } catch {
            throw new Error('Import JSON is not valid JSON');
        }
    }
    if (Array.isArray(parsed)) return parsed;
    if (parsed && typeof parsed === 'object') {
        if (Array.isArray(parsed.roster)) return parsed.roster;
        if (Array.isArray(parsed.set?.roster)) return parsed.set.roster;
        if (Array.isArray(parsed.entries)) return parsed.entries;
        if (Array.isArray(parsed.items)) return parsed.items;
        if (Array.isArray(parsed.volunteers)) return parsed.volunteers;
        if (Array.isArray(parsed.data)) return parsed.data;
    }
    throw new Error('JSON must be an array of records or an object containing roster/entries');
}

function parseJsonTable(raw) {
    const list = extractJsonArray(raw);
    if (!list.length) throw new Error('JSON contains no roster entries to import');
    const headerSet = new Set();
    const records = [];
    for (const item of list) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
        const flat = {};
        if (item.values && typeof item.values === 'object' && !Array.isArray(item.values)) {
            if (item.id !== undefined) flat.id = item.id;
            if (item.label !== undefined) flat.label = item.label;
            if (item.enabled !== undefined) flat.enabled = item.enabled;
            if (item.inGroup !== undefined) flat.inGroup = item.inGroup;
            for (const [k, v] of Object.entries(item.values)) {
                flat[k] = v;
            }
        } else {
            for (const [k, v] of Object.entries(item)) {
                if (k === 'values') continue;
                flat[k] = v;
            }
        }
        for (const key of Object.keys(flat)) headerSet.add(key);
        records.push(flat);
    }
    if (!records.length) throw new Error('JSON contains no valid object entries');
    return { format: 'json', headers: [...headerSet], rows: records };
}

function parseBoolCell(raw) {
    if (typeof raw === 'boolean') return raw;
    const s = String(raw ?? '').trim().toLowerCase();
    if (['true', '1', 'yes', 'y', 'on'].includes(s)) return true;
    if (['false', '0', 'no', 'n', 'off'].includes(s)) return false;
    return null;
}

function normSlug(value) {
    return String(value || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 64);
}

function suggestColumnMap(headers, setObj) {
    const fields = Array.isArray(setObj?.fields) ? setObj.fields : [];
    const claimed = new Set();
    const map = {};

    const claim = (header, target) => {
        map[header] = target;
        if (target) claimed.add(target);
    };

    // Pass 1: exact structural & field key/label matches
    for (const h of headers) {
        const lower = h.trim().toLowerCase();
        const slug = normSlug(h);
        if (lower === 'id' || lower === 'entry_id' || lower === 'entry id') {
            const extField = fields.find(f => ['volunteer_id', 'external_id', 'ext_id'].includes(f.key));
            if (lower === 'id' && extField && !claimed.has(extField.key)) {
                claim(h, extField.key);
            } else if (!claimed.has('__id')) {
                claim(h, '__id');
            }
            continue;
        }
        if (lower === 'label' && !claimed.has('__label')) { claim(h, '__label'); continue; }
        if (lower === 'enabled' && !claimed.has('__enabled')) { claim(h, '__enabled'); continue; }
        if ((lower === 'ingroup' || lower === 'in_group' || lower === 'in group') && !claimed.has('__inGroup')) {
            claim(h, '__inGroup');
            continue;
        }
        const match = fields.find(f =>
            !claimed.has(f.key) && (
                f.key.toLowerCase() === lower ||
                String(f.label || '').trim().toLowerCase() === lower ||
                slug === f.key.toLowerCase()
            )
        );
        if (match) claim(h, match.key);
    }

    // Pass 2: friendly aliases (e.g. 4S7P Volunteer CSV headers)
    for (const h of headers) {
        if (map[h]) continue;
        const lower = h.trim().toLowerCase();
        const slug = normSlug(h);

        if (['display name', 'display_name', 'screen name', 'screen_name', 'preferred name'].includes(lower)) {
            if (!claimed.has('__label')) { claim(h, '__label'); continue; }
            const nameField = fields.find(f => !claimed.has(f.key) && ['name', 'display_name', 'username'].includes(f.key.toLowerCase()));
            if (nameField) { claim(h, nameField.key); continue; }
        }
        if (['full name', 'full_name', 'name', 'title'].includes(lower)) {
            const exact = fields.find(f => !claimed.has(f.key) && (f.key.toLowerCase() === slug || f.key.toLowerCase() === 'name' || f.key.toLowerCase() === 'title'));
            if (exact) { claim(h, exact.key); continue; }
            if (!claimed.has('__label')) { claim(h, '__label'); continue; }
        }
        if (['photo url', 'photo_url', 'avatar url', 'avatar_url', 'avatar', 'photo', 'image url', 'image_url', 'picture'].includes(lower)) {
            const imgField = fields.find(f => !claimed.has(f.key) && f.type === 'image');
            if (imgField) { claim(h, imgField.key); continue; }
        }
        if (lower.includes('pronoun')) {
            const pField = fields.find(f => !claimed.has(f.key) && (f.key.toLowerCase().includes('pronoun') || String(f.label || '').toLowerCase().includes('pronoun')));
            if (pField) { claim(h, pField.key); continue; }
        }
        if (['twitch', 'handle', 'social', 'socials', 'twitter', 'bluesky', 'discord'].includes(lower)) {
            const sField = fields.find(f => !claimed.has(f.key) && (f.key.toLowerCase().includes(lower) || String(f.label || '').toLowerCase().includes(lower)));
            if (sField) { claim(h, sField.key); continue; }
        }
        map[h] = '';
    }

    return map;
}

function coerceImportedFieldValue(field, rawValue) {
    if (rawValue === null || rawValue === undefined) return '';
    if (!field) return typeof rawValue === 'object' ? JSON.stringify(rawValue) : String(rawValue);
    if (field.type === 'toggle') {
        const parsed = parseBoolCell(rawValue);
        return parsed === null ? '' : String(parsed);
    }
    if (field.type === 'ref_list') {
        if (Array.isArray(rawValue)) return rawValue.map(v => String(v ?? '').trim()).filter(Boolean);
        const s = String(rawValue).trim();
        if (!s) return [];
        if (s.startsWith('[')) {
            try {
                const arr = JSON.parse(s);
                if (Array.isArray(arr)) return arr.map(v => String(v ?? '').trim()).filter(Boolean);
            } catch { /* fall back to comma split */ }
        }
        return s.split(',').map(v => v.trim()).filter(Boolean);
    }
    if (field.type === 'checklist') {
        if (rawValue && typeof rawValue === 'object' && !Array.isArray(rawValue)) return rawValue;
        const s = String(rawValue).trim();
        if (!s) return {};
        if (s.startsWith('{')) {
            try {
                const obj = JSON.parse(s);
                if (obj && typeof obj === 'object' && !Array.isArray(obj)) return obj;
            } catch { /* fall back */ }
        }
        return {};
    }
    if (typeof rawValue === 'object') return JSON.stringify(rawValue);
    return String(rawValue);
}

function isBlankValue(val) {
    if (val === undefined || val === null) return true;
    if (typeof val === 'string') return val.trim() === '';
    if (Array.isArray(val)) return val.length === 0;
    if (typeof val === 'object') return Object.keys(val).length === 0;
    return false;
}

function valuesEqual(a, b) {
    return JSON.stringify(a ?? '') === JSON.stringify(b ?? '');
}

function planRosterImport(setObj, table, options = {}) {
    const fields = Array.isArray(setObj?.fields) ? setObj.fields : [];
    const fieldByKey = new Map(fields.map(f => [f.key, f]));
    const allowedTargets = new Set(['__id', '__label', '__enabled', '__inGroup', ...fields.map(f => f.key)]);
    const mode = options.replace === true || options.mode === 'replace' ? 'replace' : 'merge';
    const overwriteBlanks = Boolean(options.overwriteBlanks);
    const matchBy = options.matchBy && (['auto', 'id', 'label'].includes(options.matchBy) || fieldByKey.has(options.matchBy))
        ? options.matchBy
        : 'auto';

    const suggestedMap = suggestColumnMap(table.headers, setObj);
    const activeMap = {};
    if (options.columnMap && typeof options.columnMap === 'object') {
        for (const h of table.headers) {
            const target = String(options.columnMap[h] ?? '').trim();
            activeMap[h] = allowedTargets.has(target) ? target : '';
        }
    } else {
        Object.assign(activeMap, suggestedMap);
    }

    const mappedHeaders = table.headers.filter(h => Boolean(activeMap[h]));
    if (!mappedHeaders.length) {
        throw new Error('No columns are mapped to fields in this Variable Set');
    }

    const existing = mode === 'replace'
        ? []
        : (setObj.roster || []).map(entry => ({
            ...entry,
            values: { ...(entry.values || {}) }
        }));

    const byId = new Map();
    const byLabel = new Map();
    const byField = new Map();
    const indexEntry = (entry, idx) => {
        byId.set(entry.id, idx);
        const lblKey = String(entry.label || '').trim().toLowerCase();
        if (lblKey && !byLabel.has(lblKey)) byLabel.set(lblKey, idx);
        if (matchBy !== 'auto' && matchBy !== 'id' && matchBy !== 'label') {
            const fVal = String(entry.values?.[matchBy] ?? '').trim().toLowerCase();
            if (fVal && !byField.has(fVal)) byField.set(fVal, idx);
        }
    };
    existing.forEach(indexEntry);

    const firstKey = fields[0]?.key || 'name';
    const preview = [];
    const warnings = [];
    const unmapped = table.headers.filter(h => !activeMap[h]);
    if (unmapped.length) {
        warnings.push(`Ignored ${unmapped.length} unmapped column${unmapped.length === 1 ? '' : 's'}: ${unmapped.slice(0, 6).join(', ')}${unmapped.length > 6 ? '…' : ''}`);
    }

    let added = 0;
    let updated = 0;
    let unchanged = 0;
    let skipped = 0;

    for (const record of table.rows) {
        let idVal = '';
        let labelVal = '';
        let enabledVal = null;
        let inGroupVal = null;
        const incomingValues = {};
        const incomingProvided = new Set();

        for (const header of mappedHeaders) {
            const target = activeMap[header];
            const rawCell = record[header];
            if (target === '__id') {
                idVal = String(rawCell ?? '').trim();
            } else if (target === '__label') {
                labelVal = String(rawCell ?? '').trim();
            } else if (target === '__enabled') {
                const parsed = parseBoolCell(rawCell);
                if (parsed !== null) enabledVal = parsed;
            } else if (target === '__inGroup') {
                const parsed = parseBoolCell(rawCell);
                if (parsed !== null) inGroupVal = parsed;
            } else if (fieldByKey.has(target)) {
                const coerced = coerceImportedFieldValue(fieldByKey.get(target), rawCell);
                incomingValues[target] = coerced;
                incomingProvided.add(target);
            }
        }

        const firstFieldText = typeof incomingValues[firstKey] === 'string' ? incomingValues[firstKey].trim() : '';
        const derivedLabel = labelVal || firstFieldText || idVal;
        const hasAnyData = Boolean(derivedLabel) || Object.values(incomingValues).some(v => !isBlankValue(v));
        if (!hasAnyData) {
            skipped++;
            if (preview.length < 50) preview.push({ action: 'skip', id: '', label: '(empty row)', changedFields: [] });
            continue;
        }

        const normIdCandidate = normSlug(idVal);
        const normLabelCandidate = normSlug(derivedLabel);
        let matchIdx = -1;
        if (matchBy === 'id') {
            if (normIdCandidate && byId.has(normIdCandidate)) matchIdx = byId.get(normIdCandidate);
            else if (!normIdCandidate && normLabelCandidate && byId.has(normLabelCandidate)) matchIdx = byId.get(normLabelCandidate);
        } else if (matchBy === 'label') {
            const lblKey = derivedLabel.trim().toLowerCase();
            if (lblKey && byLabel.has(lblKey)) matchIdx = byLabel.get(lblKey);
        } else if (matchBy !== 'auto') {
            const fVal = String(incomingValues[matchBy] ?? '').trim().toLowerCase();
            if (fVal && byField.has(fVal)) matchIdx = byField.get(fVal);
        } else {
            // 'auto': explicit ID -> label-derived ID -> case-insensitive label
            if (normIdCandidate && byId.has(normIdCandidate)) matchIdx = byId.get(normIdCandidate);
            else if (normLabelCandidate && byId.has(normLabelCandidate)) matchIdx = byId.get(normLabelCandidate);
            else {
                const lblKey = derivedLabel.trim().toLowerCase();
                if (lblKey && byLabel.has(lblKey)) matchIdx = byLabel.get(lblKey);
            }
        }

        if (matchIdx >= 0) {
            const current = existing[matchIdx];
            const nextValues = { ...(current.values || {}) };
            const changedFields = [];
            let nextLabel = current.label;
            let nextEnabled = current.enabled;
            let nextInGroup = current.inGroup;

            if (labelVal && labelVal !== current.label) {
                nextLabel = labelVal;
                changedFields.push('label');
            } else if (!labelVal && !current.label && derivedLabel) {
                nextLabel = derivedLabel;
                changedFields.push('label');
            }
            if (enabledVal !== null && Boolean(current.enabled !== false) !== enabledVal) {
                nextEnabled = enabledVal;
                changedFields.push('enabled');
            }
            if (inGroupVal !== null && Boolean(current.inGroup !== false) !== inGroupVal) {
                nextInGroup = inGroupVal;
                changedFields.push('inGroup');
            }

            for (const key of incomingProvided) {
                const val = incomingValues[key];
                if (isBlankValue(val) && !overwriteBlanks) continue;
                if (!valuesEqual(current.values?.[key], val)) {
                    nextValues[key] = val;
                    changedFields.push(key);
                }
            }

            if (changedFields.length) {
                existing[matchIdx] = {
                    ...current,
                    label: nextLabel,
                    ...(nextEnabled !== undefined ? { enabled: nextEnabled } : {}),
                    ...(nextInGroup !== undefined ? { inGroup: nextInGroup } : {}),
                    values: nextValues
                };
                indexEntry(existing[matchIdx], matchIdx);
                updated++;
                if (preview.length < 50) {
                    preview.push({ action: 'update', id: current.id, label: nextLabel, changedFields });
                }
            } else {
                unchanged++;
                if (preview.length < 50) {
                    preview.push({ action: 'unchanged', id: current.id, label: current.label, changedFields: [] });
                }
            }
        } else {
            let entryId = normIdCandidate || normLabelCandidate || normSlug(`entry_${existing.length + 1}`);
            if (byId.has(entryId)) {
                let n = 2;
                while (byId.has(`${entryId}_${n}`)) n++;
                entryId = `${entryId}_${n}`;
            }
            const nextValues = {};
            for (const key of incomingProvided) {
                if (!isBlankValue(incomingValues[key]) || overwriteBlanks) {
                    nextValues[key] = incomingValues[key];
                }
            }
            const newEntry = {
                id: entryId,
                label: derivedLabel || entryId,
                ...(enabledVal !== null ? { enabled: enabledVal } : {}),
                ...(inGroupVal !== null ? { inGroup: inGroupVal } : {}),
                values: nextValues
            };
            const newIdx = existing.length;
            existing.push(newEntry);
            indexEntry(newEntry, newIdx);
            added++;
            if (preview.length < 50) {
                preview.push({ action: 'add', id: newEntry.id, label: newEntry.label, changedFields: Object.keys(nextValues) });
            }
        }
    }

    const removed = mode === 'replace'
        ? Math.max(0, (setObj.roster || []).filter(old => !byId.has(old.id)).length)
        : 0;

    return {
        nextRoster: existing,
        summary: {
            imported: added + updated,
            added,
            updated,
            unchanged,
            skipped,
            removed,
            total: existing.length
        },
        preview,
        warnings,
        headers: table.headers,
        columnMap: activeMap,
        suggestedMap
    };
}

function exportSetCsv(setObj) {
    const headers = ['id', 'label', ...(setObj.fields || []).map(f => f.key)];
    const lines = [headers.map(toCsvCell).join(',')];
    for (const entry of setObj.roster || []) {
        const cells = [
            entry.id,
            entry.label,
            ...(setObj.fields || []).map(f => {
                const v = entry.values?.[f.key] ?? '';
                return (v && typeof v === 'object') ? JSON.stringify(v) : v;
            })
        ];
        lines.push(cells.map(toCsvCell).join(','));
    }
    return `${lines.join('\r\n')}\r\n`;
}

function exportSetJson(setObj) {
    return {
        version: 1,
        exportedAt: new Date().toISOString(),
        set: {
            id: setObj.id,
            name: setObj.name,
            slotsCount: setObj.slotsCount || 0,
            slotNames: setObj.slotNames || [],
            fields: setObj.fields || [],
            roster: setObj.roster || []
        }
    };
}

module.exports = {
    toCsvCell,
    parseCsvRows,
    parseCsvTable,
    parseJsonTable,
    suggestColumnMap,
    planRosterImport,
    exportSetCsv,
    exportSetJson
};
