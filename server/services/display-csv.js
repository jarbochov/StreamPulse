const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { parseCsvRows } = require('./variable-set-import');

const MAX_BYTES = 512 * 1024;
const MAX_ROWS = 2000;
const MAX_COLUMNS = 100;

async function readDisplayCsv({ mode, sourcePath, headers = true, assetsDir, ifNoneMatch = '' }) {
    let target;
    if (mode === 'library') {
        let name;
        try { name = decodeURIComponent(String(sourcePath || '').replace(/^\/custom-overlay-assets\//, '')); }
        catch { throw new Error('Invalid library file'); }
        if (!name || name.includes('/') || name.includes('\\') || !assetsDir) throw new Error('Invalid library file');
        const root = await fs.realpath(assetsDir);
        target = await fs.realpath(path.join(root, name));
        if (path.dirname(target) !== root) throw new Error('Invalid library file');
    } else if (mode === 'file') {
        const requested = String(sourcePath || '').trim();
        target = requested.startsWith('~/') ? path.join(os.homedir(), requested.slice(2)) : requested;
        if (!path.isAbsolute(target)) throw new Error('Use an absolute CSV file path');
    } else throw new Error('Choose a CSV source');
    if (path.extname(target).toLowerCase() !== '.csv') throw new Error('Choose a .csv file');
    const handle = await fs.open(target, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
    let stat, text;
    try {
        stat = await handle.stat();
        if (!stat.isFile()) throw new Error('That is not a file');
        if (stat.size > MAX_BYTES) throw new Error('CSV file is larger than 512 KB');
        const etag = `"${createHash('sha256').update(JSON.stringify([stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs, headers])).digest('hex')}"`;
        if (ifNoneMatch === etag) return { notModified: true, etag };
        const buffer = Buffer.alloc(MAX_BYTES + 1);
        let length = 0;
        while (length < buffer.length) {
            const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length);
            if (!bytesRead) break;
            length += bytesRead;
        }
        if (length > MAX_BYTES) throw new Error('CSV file is larger than 512 KB');
        const after = await handle.stat();
        if (after.size !== stat.size || after.mtimeMs !== stat.mtimeMs || after.ctimeMs !== stat.ctimeMs) throw new Error('CSV changed while being read; retrying');
        text = buffer.toString('utf8', 0, length);
    } finally {
        await handle.close();
    }
    const rows = parseCsvRows(text, { strict: true });
    const first = rows[0] || [];
    const rawWidth = rows.reduce((max, row) => Math.max(max, row.length), 0);
    const width = Math.min(MAX_COLUMNS, rawWidth);
    const seen = new Map();
    const fields = Array.from({ length: width }, (_, index) => {
        const name = headers ? String(first[index] || '').trim() || `Column ${index + 1}` : `Column ${index + 1}`;
        const count = (seen.get(name) || 0) + 1;
        seen.set(name, count);
        const hash = createHash('sha256').update(name).digest('hex').slice(0, 20);
        return { key: `csv_${hash}_${count}`, label: count > 1 ? `${name} (${count})` : name, type: 'text' };
    });
    const data = (headers ? rows.slice(1) : rows).slice(0, MAX_ROWS).map((row, index) => ({
        id: `row_${index + 1}`,
        enabled: true,
        values: Object.fromEntries(fields.map((field, column) => [field.key, String(row[column] ?? '').slice(0, 2000)]))
    }));
    const etag = `"${createHash('sha256').update(JSON.stringify([stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs, headers])).digest('hex')}"`;
    return { name: path.basename(target), mtimeMs: Math.floor(stat.mtimeMs), fields, rows: data, truncated: rows.length - (headers ? 1 : 0) > MAX_ROWS || rawWidth > MAX_COLUMNS, etag };
}

module.exports = { readDisplayCsv, MAX_BYTES, MAX_ROWS, MAX_COLUMNS };
