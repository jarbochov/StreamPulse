import { api, esc, toast } from './variables-state.js';

const MAP_STORAGE_PREFIX = 'sp_varset_import_map_';
const SVG_CLEAR = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
const SVG_UPLOAD = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>';

function loadSavedColumnMap(setId) {
    try {
        const raw = localStorage.getItem(`${MAP_STORAGE_PREFIX}${setId}`);
        const parsed = raw ? JSON.parse(raw) : null;
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
}

function saveColumnMap(setId, columnMap) {
    try {
        localStorage.setItem(`${MAP_STORAGE_PREFIX}${setId}`, JSON.stringify(columnMap || {}));
    } catch { /* ignore storage quota */ }
}

function detectFormat(fileName, content) {
    const lower = String(fileName || '').toLowerCase();
    if (lower.endsWith('.json')) return 'json';
    if (lower.endsWith('.csv')) return 'csv';
    const trimmed = String(content || '').trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) return 'json';
    return 'csv';
}

export function openRosterImportModal(setObj, onImported) {
    if (!setObj?.id) return;
    const fields = Array.isArray(setObj.fields) ? setObj.fields : [];
    const targetOptions = [
        { value: '', label: '— Ignore column —' },
        { value: '__label', label: 'Entry Label (Display Name)' },
        { value: '__id', label: 'Entry ID (Stable Slug)' },
        { value: '__enabled', label: 'Enabled (true / false)' },
        { value: '__inGroup', label: 'In Group (true / false)' },
        ...fields.map(f => ({ value: f.key, label: `${f.label || f.key} (${f.type})` }))
    ];
    const matchOptions = [
        { value: 'auto', label: 'Auto (ID, then Label)' },
        { value: 'id', label: 'Entry ID only' },
        { value: 'label', label: 'Entry Label (case-insensitive)' },
        ...fields.map(f => ({ value: f.key, label: `Field: ${f.label || f.key}` }))
    ];

    const backdrop = document.createElement('div');
    backdrop.className = 'vp-backdrop';
    backdrop.innerHTML = `
        <div class="vp-modal vp-import-modal" role="dialog" aria-label="Import Roster into ${esc(setObj.name)}">
            <div class="vp-modal-head">
                <div>
                    <strong>Import Roster — ${esc(setObj.name)}</strong>
                    <div class="muted" style="font-size:.76rem;">Merge or replace entries from CSV or JSON with column mapping and live diff preview.</div>
                </div>
                <button type="button" class="b sm" data-vp-close aria-label="Close">${SVG_CLEAR}</button>
            </div>
            <div class="vp-modal-body vp-import-body">
                <div class="vp-import-dropzone" data-imp-dropzone>
                    <input type="file" accept=".csv,.json,text/csv,application/json" data-imp-file hidden>
                    <div class="vp-import-drop-inner">
                        ${SVG_UPLOAD}
                        <div>
                            <strong data-imp-file-label>Drop a CSV or JSON file here, or choose a file</strong>
                            <div class="muted" style="font-size:.75rem;">Supports Volunteer CSV exports, StreamPulse JSON exports, or any JSON array of objects.</div>
                        </div>
                        <div style="display:flex; gap:.4rem; flex-wrap:wrap;">
                            <button type="button" class="b sm primary" data-imp-pick>Choose File</button>
                            <button type="button" class="b sm" data-imp-toggle-paste>Paste Text</button>
                        </div>
                    </div>
                </div>
                <div class="vp-import-paste-wrap" data-imp-paste-wrap hidden>
                    <textarea class="vp-import-textarea" data-imp-paste-text rows="5" placeholder="Paste CSV (with header row) or JSON array here..."></textarea>
                    <div style="display:flex; justify-content:flex-end; margin-top:.35rem;">
                        <button type="button" class="b sm primary" data-imp-parse-paste>Analyze Pasted Data</button>
                    </div>
                </div>

                <div class="vp-import-error" data-imp-error role="alert" hidden></div>

                <div class="vp-import-stage" data-imp-stage hidden>
                    <div class="vp-import-controls">
                        <label class="vp-import-field">
                            <span>Import Mode</span>
                            <select data-imp-mode>
                                <option value="merge" selected>Merge (keep existing entries &amp; unmapped fields)</option>
                                <option value="replace">Replace entire roster</option>
                            </select>
                        </label>
                        <label class="vp-import-field">
                            <span>Match Existing Entries By</span>
                            <select data-imp-match>
                                ${matchOptions.map(opt => `<option value="${esc(opt.value)}">${esc(opt.label)}</option>`).join('')}
                            </select>
                        </label>
                    </div>
                    <label class="vp-import-check">
                        <input type="checkbox" data-imp-overwrite-blanks>
                        <span>Overwrite existing field values when imported cells are blank</span>
                    </label>

                    <div class="vp-import-section">
                        <div class="vp-import-section-head">
                            <span>Column Mapping</span>
                            <button type="button" class="b sm" data-imp-reset-map>Auto-Map</button>
                        </div>
                        <div class="vp-import-map-grid" data-imp-map-grid></div>
                    </div>

                    <div class="vp-import-section">
                        <div class="vp-import-section-head">
                            <span>Preview</span>
                            <div class="vp-import-pills" data-imp-summary></div>
                        </div>
                        <div class="vp-import-warnings" data-imp-warnings hidden></div>
                        <div class="vp-import-preview-list" data-imp-preview></div>
                    </div>
                </div>
            </div>
            <div class="vp-modal-foot">
                <button type="button" class="b sm" data-vp-close>Cancel</button>
                <button type="button" class="b sm primary" data-imp-submit disabled>Import Roster</button>
            </div>
        </div>
    `;

    const close = () => {
        document.removeEventListener('keydown', onKey, true);
        backdrop.remove();
    };
    function onKey(e) {
        if (e.key === 'Escape') {
            e.stopPropagation();
            close();
        }
    }
    document.addEventListener('keydown', onKey, true);
    backdrop.addEventListener('click', e => {
        if (e.target === backdrop || e.target.closest('[data-vp-close]')) close();
    });
    document.body.appendChild(backdrop);

    const $ = sel => backdrop.querySelector(sel);
    const fileInput = $('[data-imp-file]');
    const dropzone = $('[data-imp-dropzone]');
    const fileLabel = $('[data-imp-file-label]');
    const pasteWrap = $('[data-imp-paste-wrap]');
    const pasteText = $('[data-imp-paste-text]');
    const errorEl = $('[data-imp-error]');
    const stageEl = $('[data-imp-stage]');
    const modeSelect = $('[data-imp-mode]');
    const matchSelect = $('[data-imp-match]');
    const overwriteCheck = $('[data-imp-overwrite-blanks]');
    const mapGrid = $('[data-imp-map-grid]');
    const summaryEl = $('[data-imp-summary]');
    const warningsEl = $('[data-imp-warnings]');
    const previewEl = $('[data-imp-preview]');
    const submitBtn = $('[data-imp-submit]');

    let rawContent = '';
    let format = 'csv';
    let headers = [];
    let columnMap = {};
    let suggestedMap = {};
    let previewSeq = 0;
    let submitting = false;

    const showError = msg => {
        if (!msg) {
            errorEl.hidden = true;
            errorEl.textContent = '';
            return;
        }
        errorEl.hidden = false;
        errorEl.textContent = msg;
    };

    const renderMapGrid = () => {
        const optsHtml = selected => targetOptions
            .map(o => `<option value="${esc(o.value)}"${o.value === selected ? ' selected' : ''}>${esc(o.label)}</option>`)
            .join('');
        mapGrid.innerHTML = headers.map(h => `
            <div class="vp-import-map-row">
                <code class="vp-import-src-col">${esc(h)}</code>
                <span class="muted" aria-hidden="true">→</span>
                <select data-imp-col="${esc(h)}" aria-label="Map column ${esc(h)}">${optsHtml(columnMap[h] || '')}</select>
            </div>
        `).join('');
    };

    const renderPreview = data => {
        const pills = [
            `<span class="badge badge-now">+${data.added} added</span>`,
            `<span class="badge">${data.updated} updated</span>`,
            `<span class="badge">${data.unchanged} unchanged</span>`
        ];
        if (data.removed > 0) pills.push(`<span class="badge badge-danger">-${data.removed} removed</span>`);
        if (data.skipped > 0) pills.push(`<span class="badge">${data.skipped} skipped</span>`);
        summaryEl.innerHTML = pills.join('');

        if (Array.isArray(data.warnings) && data.warnings.length) {
            warningsEl.hidden = false;
            warningsEl.innerHTML = data.warnings.map(w => `<div>${esc(w)}</div>`).join('');
        } else {
            warningsEl.hidden = true;
            warningsEl.innerHTML = '';
        }

        const rows = Array.isArray(data.preview) ? data.preview : [];
        if (!rows.length) {
            previewEl.innerHTML = '<div class="muted" style="padding:.5rem;">No rows to preview.</div>';
        } else {
            const actionLabels = { add: 'Add', update: 'Update', unchanged: 'No change', skip: 'Skip' };
            previewEl.innerHTML = rows.map(r => `
                <div class="vp-import-prev-row is-${esc(r.action)}">
                    <span class="vp-import-prev-tag is-${esc(r.action)}">${esc(actionLabels[r.action] || r.action)}</span>
                    <span class="vp-import-prev-label">${esc(r.label || r.id)}</span>
                    ${r.changedFields?.length ? `<span class="vp-import-prev-fields">${esc(r.changedFields.join(', '))}</span>` : ''}
                </div>
            `).join('');
        }
        submitBtn.disabled = submitting || (data.added === 0 && data.updated === 0 && data.removed === 0);
        submitBtn.textContent = modeSelect.value === 'replace'
            ? `Replace Roster (${data.total} ${data.total === 1 ? 'entry' : 'entries'})`
            : `Import Changes (${data.added + data.updated})`;
    };

    const buildRequestBody = dryRun => ({
        format,
        ...(format === 'json' ? { json: rawContent } : { csv: rawContent }),
        mode: modeSelect.value,
        matchBy: matchSelect.value,
        overwriteBlanks: overwriteCheck.checked,
        ...(Object.keys(columnMap).length ? { columnMap } : {}),
        dryRun
    });

    const runPreview = async ({ applySavedMap = false } = {}) => {
        if (!rawContent.trim()) return;
        const seq = ++previewSeq;
        showError('');
        submitBtn.disabled = true;
        try {
            const data = await api(
                `/api/variables/sets/${encodeURIComponent(setObj.id)}/import`,
                'POST',
                buildRequestBody(true)
            );
            if (seq !== previewSeq) return;
            headers = data.headers || [];
            suggestedMap = data.suggestedMap || {};
            if (applySavedMap) {
                const saved = loadSavedColumnMap(setObj.id);
                const validTargets = new Set(targetOptions.map(o => o.value));
                const merged = {};
                let usedSaved = false;
                for (const h of headers) {
                    if (Object.prototype.hasOwnProperty.call(saved, h) && validTargets.has(saved[h])) {
                        merged[h] = saved[h];
                        usedSaved = true;
                    } else {
                        merged[h] = suggestedMap[h] || '';
                    }
                }
                columnMap = merged;
                stageEl.hidden = false;
                renderMapGrid();
                if (usedSaved && JSON.stringify(columnMap) !== JSON.stringify(data.columnMap || {})) {
                    await runPreview({ applySavedMap: false });
                    return;
                }
            } else {
                columnMap = data.columnMap || columnMap;
                stageEl.hidden = false;
                if (!mapGrid.childElementCount) renderMapGrid();
            }
            renderPreview(data);
        } catch (err) {
            if (seq !== previewSeq) return;
            showError(err.message);
            submitBtn.disabled = true;
        }
    };

    const loadSource = async (name, text) => {
        rawContent = String(text || '');
        if (!rawContent.trim()) {
            showError('Selected source is empty.');
            return;
        }
        format = detectFormat(name, rawContent);
        headers = [];
        columnMap = {};
        suggestedMap = {};
        mapGrid.innerHTML = '';
        fileLabel.textContent = `${name} (${format.toUpperCase()})`;
        await runPreview({ applySavedMap: true });
    };

    $('[data-imp-pick]').addEventListener('click', () => fileInput.click());
    $('[data-imp-toggle-paste]').addEventListener('click', () => {
        pasteWrap.hidden = !pasteWrap.hidden;
        if (!pasteWrap.hidden) pasteText.focus();
    });
    $('[data-imp-parse-paste]').addEventListener('click', async () => {
        await loadSource('Pasted data', pasteText.value);
        if (!stageEl.hidden) pasteWrap.hidden = true;
    });
    fileInput.addEventListener('change', async () => {
        const file = fileInput.files?.[0];
        fileInput.value = '';
        if (!file) return;
        const text = await file.text();
        await loadSource(file.name, text);
    });
    dropzone.addEventListener('dragover', e => {
        e.preventDefault();
        dropzone.classList.add('is-dragover');
    });
    dropzone.addEventListener('dragleave', e => {
        if (!dropzone.contains(e.relatedTarget)) dropzone.classList.remove('is-dragover');
    });
    dropzone.addEventListener('drop', async e => {
        e.preventDefault();
        dropzone.classList.remove('is-dragover');
        const file = e.dataTransfer?.files?.[0];
        if (!file) return;
        const text = await file.text();
        await loadSource(file.name, text);
    });

    modeSelect.addEventListener('change', () => void runPreview());
    matchSelect.addEventListener('change', () => void runPreview());
    overwriteCheck.addEventListener('change', () => void runPreview());
    mapGrid.addEventListener('change', e => {
        const sel = e.target.closest('select[data-imp-col]');
        if (!sel) return;
        columnMap[sel.dataset.impCol] = sel.value;
        void runPreview();
    });
    $('[data-imp-reset-map]').addEventListener('click', () => {
        columnMap = { ...suggestedMap };
        renderMapGrid();
        void runPreview();
    });

    submitBtn.addEventListener('click', async () => {
        if (submitting || !rawContent.trim()) return;
        submitting = true;
        submitBtn.disabled = true;
        showError('');
        try {
            const data = await api(
                `/api/variables/sets/${encodeURIComponent(setObj.id)}/import`,
                'POST',
                buildRequestBody(false)
            );
            saveColumnMap(setObj.id, columnMap);
            const parts = [];
            if (data.added) parts.push(`${data.added} added`);
            if (data.updated) parts.push(`${data.updated} updated`);
            if (data.removed) parts.push(`${data.removed} removed`);
            toast(`Roster imported${parts.length ? `: ${parts.join(', ')}` : ''}`, 'success');
            close();
            if (typeof onImported === 'function') await onImported(data);
        } catch (err) {
            showError(err.message);
            submitting = false;
            submitBtn.disabled = false;
        }
    });
}
