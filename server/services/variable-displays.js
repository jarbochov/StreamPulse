const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { normalizeDisplay } = require('../../shared/variable-displays.cjs');
const { pickNextCarouselIndex } = require('../../shared/display-carousel.cjs');
const { normalizeDisplayTheme } = require('../../shared/display-themes.cjs');
const { normalizeDisplaySpeakerBadge } = require('../../shared/display-speaker-badge.cjs');
const { normalizeBadge } = require('./display-badges');
const { scheduleRows } = require('../../shared/display-schedule.cjs');
const createDisplayLiveControls = require('./display-live-controls');

module.exports = function createVariableDisplays({ dataDir, onChange = () => {}, getDependencies = () => [], getScheduleRundown = () => null, getVariables, getTimers }) {
    const sourceControls = createDisplayLiveControls({ getVariables, getTimers, getScheduleRundown });
    const file = path.join(dataDir, 'variable-displays.json');
    const themesFile = path.join(dataDir, 'display-themes.json');
    const bingoFile = path.join(dataDir, 'bingo-state.json');
    const checklistFile = path.join(dataDir, 'checklist-state.json');
    const broadcastFile = path.join(dataDir, 'display-broadcast-state.json');
    let displays = [];
    let themes = [];
    let defaultThemeId = '';
    let bingoState = {};
    let checklistState = {};
    let broadcastState = {};
    const carouselState = {};
    let revision = Date.now();
    let assetSearchCache = { revision: -1, entries: [] };
    const copy = value => globalThis.structuredClone(value);
    const csvAssetName = source => {
        if (source?.mode !== 'library') return '';
        try { return decodeURIComponent(String(source.path || '').replace(/^\/custom-overlay-assets\//, '')); }
        catch { return ''; }
    };
    const emitState = () => ({
        displays: copy(displays),
        themes: copy(themes),
        defaultThemeId,
        bingoState: copy(bingoState),
        checklistState: copy(checklistState),
        carouselState: copy(carouselState),
        broadcastState: copy(broadcastState),
        revision
    });
    const allDependencies = id => {
        const external = getDependencies(id) || [];
        const internal = displays
            .filter(d => d && d.id !== id && d.kind === 'carousel' && d.carousel?.sourceMode === 'set' && d.carousel?.cardMode === 'badge' && d.carousel?.badgeDisplayId === id)
            .map(d => ({ kind: 'display', id: d.id, label: `Carousel: ${d.name || d.id}` }));
        return [...external, ...internal];
    };
    const normalize = (input, id) => {
        const display = normalizeDisplay(input, id);
        if (display.kind === 'badge') display.badge = normalizeBadge(input.badge);
        return display;
    };
    function reload() {
        let raw;
        try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { raw = []; }
        displays = (Array.isArray(raw) ? raw : []).slice(0, 100).flatMap(input => {
            try { return [normalize(input)]; } catch { return []; }
        });
        try {
            const rawThemes = JSON.parse(fs.readFileSync(themesFile, 'utf8'));
            const list = Array.isArray(rawThemes) ? rawThemes : (Array.isArray(rawThemes?.themes) ? rawThemes.themes : []);
            themes = list.slice(0, 50).flatMap(item => {
                try {
                    const t = normalizeDisplayTheme(item);
                    return t.id ? [t] : [];
                } catch { return []; }
            });
            const defId = String(rawThemes?.defaultThemeId || '').trim();
            defaultThemeId = themes.some(t => t.id === defId) ? defId : '';
        } catch {
            themes = [];
            defaultThemeId = '';
        }
        try {
            const rawBingo = JSON.parse(fs.readFileSync(bingoFile, 'utf8'));
            bingoState = rawBingo && typeof rawBingo === 'object' && !Array.isArray(rawBingo) ? rawBingo : {};
        } catch { bingoState = {}; }
        try {
            const rawChecklist = JSON.parse(fs.readFileSync(checklistFile, 'utf8'));
            checklistState = rawChecklist && typeof rawChecklist === 'object' && !Array.isArray(rawChecklist) ? rawChecklist : {};
        } catch { checklistState = {}; }
        try {
            const rawBroadcast = JSON.parse(fs.readFileSync(broadcastFile, 'utf8'));
            broadcastState = rawBroadcast && typeof rawBroadcast === 'object' && !Array.isArray(rawBroadcast) ? rawBroadcast : {};
        } catch { broadcastState = {}; }
        revision = Date.now();
    }
    function persist(next) {
        fs.mkdirSync(dataDir, { recursive: true });
        fs.writeFileSync(`${file}.tmp`, JSON.stringify(next, null, 2));
        fs.renameSync(`${file}.tmp`, file);
        displays = next;
        revision = Math.max(Date.now(), revision + 1);
        onChange(emitState());
    }
    function persistThemes(nextThemes, nextDefault = defaultThemeId) {
        const cleanDefault = nextThemes.some(t => t.id === nextDefault) ? nextDefault : '';
        fs.mkdirSync(dataDir, { recursive: true });
        fs.writeFileSync(`${themesFile}.tmp`, JSON.stringify({ defaultThemeId: cleanDefault, themes: nextThemes }, null, 2));
        fs.renameSync(`${themesFile}.tmp`, themesFile);
        themes = nextThemes;
        defaultThemeId = cleanDefault;
        revision = Math.max(Date.now(), revision + 1);
        onChange(emitState());
    }
    function persistBingo(next) {
        fs.mkdirSync(dataDir, { recursive: true });
        fs.writeFileSync(`${bingoFile}.tmp`, JSON.stringify(next, null, 2));
        fs.renameSync(`${bingoFile}.tmp`, bingoFile);
        bingoState = next;
        revision = Math.max(Date.now(), revision + 1);
        onChange(emitState());
    }
    function persistChecklist(next) {
        fs.mkdirSync(dataDir, { recursive: true });
        fs.writeFileSync(`${checklistFile}.tmp`, JSON.stringify(next, null, 2));
        fs.renameSync(`${checklistFile}.tmp`, checklistFile);
        checklistState = next;
        revision = Math.max(Date.now(), revision + 1);
        onChange(emitState());
    }
    function persistBroadcast(next) {
        fs.mkdirSync(dataDir, { recursive: true });
        fs.writeFileSync(`${broadcastFile}.tmp`, JSON.stringify(next, null, 2));
        fs.renameSync(`${broadcastFile}.tmp`, broadcastFile);
        broadcastState = next;
        revision = Math.max(Date.now(), revision + 1);
        onChange(emitState());
    }
    reload();
    function getAssetSearchEntries() {
        if (assetSearchCache.revision !== revision) {
            const entries = [
                ...displays.map(display => ({
                    id: `display:${display.id}`,
                    name: `Display: ${display.name || display.id}`,
                    display,
                    text: JSON.stringify(display)
                })),
                ...themes.map(theme => ({
                    id: `display-theme:${theme.id}`,
                    name: `Display Theme: ${theme.name || theme.id}`,
                    theme,
                    text: JSON.stringify(theme)
                }))
            ];
            assetSearchCache = { revision, entries };
        }
        return assetSearchCache.entries;
    }

    return {
        csvAssetUsers(name) {
            return displays.filter(display => display.kind === 'table' && display.table?.sourceMode === 'csv'
                && csvAssetName(display.table.csv) === name)
                .map(display => ({ id: display.id, name: display.name }));
        },
        assetUsers(name, family, matcher) {
            if (!name) return [];
            const users = [];
            for (const entry of getAssetSearchEntries()) {
                const isCsv = entry.display?.kind === 'table'
                    && entry.display.table?.sourceMode === 'csv'
                    && csvAssetName(entry.display.table.csv) === name;
                const matched = isCsv || (typeof matcher === 'function' && matcher(entry.text, name, family));
                if (matched) users.push({ id: entry.id, name: entry.name });
            }
            return users;
        },
        renameCsvAsset(oldName, newName) {
            const newUrl = `/custom-overlay-assets/${encodeURIComponent(newName)}`;
            let changed = false;
            const next = displays.map(display => {
                if (display.kind !== 'table' || display.table?.sourceMode !== 'csv'
                    || csvAssetName(display.table.csv) !== oldName) return display;
                changed = true;
                return { ...display, table: { ...display.table, csv: { ...display.table.csv, path: newUrl } } };
            });
            if (changed) persist(next);
            return changed;
        },
        rewriteAssetReferences(oldName, newName, oldFamily, newFamily, rewriter) {
            if (!oldName || !newName) return false;
            const newUrl = `/custom-overlay-assets/${encodeURIComponent(newName)}`;
            let displaysChanged = false;
            const nextDisplays = displays.map(display => {
                let updated = display;
                if (display.kind === 'table' && display.table?.sourceMode === 'csv'
                    && csvAssetName(display.table.csv) === oldName) {
                    updated = { ...display, table: { ...display.table, csv: { ...display.table.csv, path: newUrl } } };
                    displaysChanged = true;
                }
                if (typeof rewriter === 'function') {
                    const before = JSON.stringify(updated);
                    const after = rewriter(before, oldName, newName, oldFamily, newFamily);
                    if (after !== before) {
                        updated = JSON.parse(after);
                        displaysChanged = true;
                    }
                }
                return updated;
            });
            let themesChanged = false;
            const nextThemes = themes.map(theme => {
                if (typeof rewriter !== 'function') return theme;
                const before = JSON.stringify(theme);
                const after = rewriter(before, oldName, newName, oldFamily, newFamily);
                if (after === before) return theme;
                themesChanged = true;
                return JSON.parse(after);
            });
            if (displaysChanged) persist(nextDisplays);
            if (themesChanged) persistThemes(nextThemes, defaultThemeId);
            return displaysChanged || themesChanged;
        },
        reload,
        getState: () => emitState(),
        getRevision: () => revision,
        get(id) { return copy(displays.find(display => display.id === id) || null); },
        updateManualTableRow(id, rowId, patch = {}) {
            const display = displays.find(item => item.id === id && item.kind === 'table' && item.table?.sourceMode === 'manual');
            if (!display) throw new Error('Manual table not found');
            const row = display.table.manualRows.find(item => item.id === rowId);
            if (!row) throw new Error('Table row not found');
            if (patch.enabled === undefined && patch.field === undefined) throw new Error('Specify a field and value or an enabled state');
            const nextRow = { ...row, values: { ...row.values } };
            if (patch.enabled !== undefined) {
                if (![true, false, 1, 0, 'true', 'false', '1', '0'].includes(patch.enabled)) throw new Error('Invalid enabled state');
                nextRow.enabled = [true, 1, 'true', '1'].includes(patch.enabled);
            }
            if (patch.field !== undefined) {
                if (!display.table.columns.some(column => column.key === patch.field)) throw new Error('Table column not found');
                if (patch.value === undefined || patch.value === null || typeof patch.value === 'object') throw new Error('Table cell value is required');
                nextRow.values[patch.field] = String(patch.value ?? '').slice(0, 2000);
            }
            const updated = { ...display, table: { ...display.table, manualRows: display.table.manualRows.map(item => item.id === rowId ? nextRow : item) } };
            persist(displays.map(item => item.id === id ? updated : item));
            return copy(updated);
        },
        listThemes() { return { themes: copy(themes), defaultThemeId }; },
        getTheme(id) { return copy(themes.find(t => t.id === id) || null); },
        saveTheme(input, id = '') {
            const resolvedId = String(id || input?.id || '').trim() || `theme-${randomUUID().slice(0, 8)}`;
            const theme = normalizeDisplayTheme(input, resolvedId);
            if (!theme.id) throw new Error('Invalid theme ID');
            const exists = themes.some(t => t.id === theme.id);
            if (!exists && themes.length >= 50) throw new Error('Shared themes limit reached (50)');
            const next = exists
                ? themes.map(t => (t.id === theme.id ? theme : t))
                : [...themes, theme];
            const nextDefault = input?.setAsDefault === true ? theme.id : defaultThemeId;
            persistThemes(next, nextDefault);
            return { theme: copy(theme), themes: copy(themes), defaultThemeId };
        },
        setDefaultTheme(themeId = '') {
            const clean = String(themeId || '').trim();
            if (clean && !themes.some(t => t.id === clean)) throw new Error('Theme not found');
            persistThemes(themes, clean);
            return { defaultThemeId, themes: copy(themes) };
        },
        deleteTheme(id) {
            if (!themes.some(t => t.id === id)) throw new Error('Theme not found');
            const nextThemes = themes.filter(t => t.id !== id);
            const nextDefault = defaultThemeId === id ? '' : defaultThemeId;
            // Clear themeId on any displays referencing the deleted theme
            const hadRefs = displays.some(d => d.themeId === id);
            if (hadRefs) {
                const nextDisplays = displays.map(d => (d.themeId === id ? { ...d, themeId: '', themeOverrides: [] } : d));
                fs.mkdirSync(dataDir, { recursive: true });
                fs.writeFileSync(`${file}.tmp`, JSON.stringify(nextDisplays, null, 2));
                fs.renameSync(`${file}.tmp`, file);
                displays = nextDisplays;
            }
            persistThemes(nextThemes, nextDefault);
            return { ok: true, themes: copy(themes), defaultThemeId };
        },
        updateSpeakerBadge(id, patch = {}) {
            const existing = displays.find(d => d.id === id && d.kind === 'speaker-badge');
            if (!existing) throw new Error('Speaker badge display not found');
            const cur = existing.speakerBadge || normalizeDisplaySpeakerBadge({});
            const nextSb = normalizeDisplaySpeakerBadge({
                ...cur,
                layout: patch.layout ?? cur.layout,
                profile: {
                    ...cur.profile,
                    ...(patch.profile || {}),
                    ...(patch.name !== undefined ? { name: patch.name } : {}),
                    ...(patch.handle !== undefined ? { handle: patch.handle } : {}),
                    ...(patch.pronouns !== undefined ? { pronouns: patch.pronouns } : {}),
                    ...(patch.location !== undefined ? { location: patch.location } : {}),
                    ...(patch.statusTag !== undefined ? { statusTag: patch.statusTag } : {}),
                    ...(patch.avatar !== undefined ? { avatar: patch.avatar } : {})
                },
                audio: {
                    ...cur.audio,
                    ...(patch.audio || {}),
                    ...(patch.inputName !== undefined ? { inputName: patch.inputName } : {}),
                    ...(patch.thresholdDb !== undefined ? { thresholdDb: patch.thresholdDb } : {}),
                    ...(patch.holdMs !== undefined ? { holdMs: patch.holdMs } : {})
                },
                visibility: {
                    ...cur.visibility,
                    ...(patch.visibility || {}),
                    ...(patch.showAvatar !== undefined ? { showAvatar: patch.showAvatar } : {}),
                    ...(patch.showHandle !== undefined ? { showHandle: patch.showHandle } : {}),
                    ...(patch.showPronouns !== undefined ? { showPronouns: patch.showPronouns } : {}),
                    ...(patch.showLocation !== undefined ? { showLocation: patch.showLocation } : {}),
                    ...(patch.showStatus !== undefined ? { showStatus: patch.showStatus } : {}),
                    ...(patch.showEq !== undefined ? { showEq: patch.showEq } : {})
                },
                effects: { ...cur.effects, ...(patch.effects || {}) },
                style: { ...cur.style, ...(patch.style || {}) }
            });
            const updated = normalize({ ...existing, speakerBadge: nextSb }, existing.id);
            persist([...displays.filter(d => d.id !== existing.id), updated]);
            return copy(updated);
        },
        getBingoState(id) {
            const cur = bingoState[id] || { stamped: [], order: [] };
            return copy({ stamped: Array.isArray(cur.stamped) ? cur.stamped : [], order: Array.isArray(cur.order) ? cur.order : [] });
        },
        toggleBingoCell(id, cellIndex, forceState = undefined) {
            const display = displays.find(d => d.id === id && d.kind === 'bingo');
            if (!display) throw new Error('Bingo display not found');
            const maxCells = (display.bingo?.size || 5) ** 2;
            const cell = Number(cellIndex);
            if (!Number.isInteger(cell) || cell < 0 || cell >= maxCells) throw new Error('Invalid bingo cell index');
            const cur = this.getBingoState(id);
            const set = new Set(cur.stamped);
            const nextOn = forceState !== undefined ? Boolean(forceState) : !set.has(cell);
            if (nextOn) set.add(cell);
            else set.delete(cell);
            const updated = { ...cur, stamped: [...set].sort((a, b) => a - b) };
            persistBingo({ ...bingoState, [id]: updated });
            return copy(updated);
        },
        shuffleBingo(id, poolLength = 0) {
            const display = displays.find(d => d.id === id && d.kind === 'bingo');
            if (!display) throw new Error('Bingo display not found');
            const len = Math.max(1, Number(poolLength) || (display.bingo?.items?.length || 25));
            const order = Array.from({ length: len }, (_, i) => i);
            for (let i = order.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [order[i], order[j]] = [order[j], order[i]];
            }
            const updated = { stamped: [], order };
            persistBingo({ ...bingoState, [id]: updated });
            return copy(updated);
        },
        resetBingo(id) {
            const display = displays.find(d => d.id === id && d.kind === 'bingo');
            if (!display) throw new Error('Bingo display not found');
            const cur = this.getBingoState(id);
            const updated = { ...cur, stamped: [] };
            persistBingo({ ...bingoState, [id]: updated });
            return copy(updated);
        },
        getChecklistState(id) {
            const cur = checklistState[id] || { checked: [] };
            return copy({ checked: Array.isArray(cur.checked) ? cur.checked : [] });
        },
        toggleChecklistItem(id, itemIndex, forceState = undefined) {
            const display = displays.find(d => d.id === id && d.kind === 'checklist');
            if (!display) throw new Error('Checklist display not found');
            const idx = Number(itemIndex);
            if (!Number.isInteger(idx) || idx < 0 || idx >= 60) throw new Error('Invalid checklist item index');
            const cur = this.getChecklistState(id);
            const set = new Set(cur.checked);
            const nextOn = forceState !== undefined ? Boolean(forceState) : !set.has(idx);
            if (nextOn) set.add(idx);
            else set.delete(idx);
            const updated = { checked: [...set].sort((a, b) => a - b) };
            persistChecklist({ ...checklistState, [id]: updated });
            return copy(updated);
        },
        checkNextChecklistItem(id, totalOverride = 0) {
            const display = displays.find(d => d.id === id && d.kind === 'checklist');
            if (!display) throw new Error('Checklist display not found');
            const total = Math.max(1, Number(totalOverride) || (display.checklist?.items?.length || 40));
            const cur = this.getChecklistState(id);
            const set = new Set(cur.checked);
            for (let i = 0; i < total; i++) {
                if (!set.has(i)) {
                    set.add(i);
                    break;
                }
            }
            const updated = { checked: [...set].sort((a, b) => a - b) };
            persistChecklist({ ...checklistState, [id]: updated });
            return copy(updated);
        },
        resetChecklist(id) {
            const display = displays.find(d => d.id === id && d.kind === 'checklist');
            if (!display) throw new Error('Checklist display not found');
            const updated = { checked: [] };
            persistChecklist({ ...checklistState, [id]: updated });
            return copy(updated);
        },
        getCarouselState(id) {
            const cur = carouselState[id] || { index: 0, paused: false };
            return copy({ index: Number(cur.index) || 0, paused: Boolean(cur.paused) });
        },
        stepCarousel(id, delta = 1, slideCount = 0) {
            const display = displays.find(d => d.id === id && d.kind === 'carousel');
            if (!display) throw new Error('Carousel display not found');
            const rundown = display.carousel?.sourceMode === 'schedule' && !slideCount ? getScheduleRundown() : null;
            const scheduleCount = rundown ? Math.min(display.carousel.scheduleMaxItems || 30, scheduleRows(rundown, {}, display.carousel.scheduleRange, display.carousel.scheduleIncludeBreaks).length) : 0;
            const slides = display.carousel?.sourceMode === 'custom' && Array.isArray(display.carousel?.slides) && display.carousel.slides.length
                ? display.carousel.slides
                : Math.max(1, Number(slideCount) || scheduleCount || 1);
            const cur = this.getCarouselState(id);
            const orderMode = display.carousel?.orderMode || 'sequential';
            const nextIndex = pickNextCarouselIndex(slides, cur.index, orderMode, delta);
            carouselState[id] = { index: nextIndex, paused: cur.paused };
            revision = Math.max(Date.now(), revision + 1);
            onChange(emitState());
            return copy(carouselState[id]);
        },
        gotoCarousel(id, index = 0) {
            const display = displays.find(d => d.id === id && d.kind === 'carousel');
            if (!display) throw new Error('Carousel display not found');
            const cur = this.getCarouselState(id);
            const idx = Math.max(0, Math.floor(Number(index) || 0));
            carouselState[id] = { index: idx, paused: cur.paused };
            revision = Math.max(Date.now(), revision + 1);
            onChange(emitState());
            return copy(carouselState[id]);
        },
        setCarouselPaused(id, forcePaused = undefined) {
            const display = displays.find(d => d.id === id && d.kind === 'carousel');
            if (!display) throw new Error('Carousel display not found');
            const cur = this.getCarouselState(id);
            const nextPaused = forcePaused !== undefined ? Boolean(forcePaused) : !cur.paused;
            carouselState[id] = { index: cur.index, paused: nextPaused };
            revision = Math.max(Date.now(), revision + 1);
            onChange(emitState());
            return copy(carouselState[id]);
        },
        getLiveState(id, options = {}) {
            const display = displays.find(d => d.id === id);
            if (!display) throw new Error('Display not found');
            if (sourceControls.supports(display.kind)) return copy(sourceControls.getState(display, options));
            const cur = broadcastState[id] && typeof broadcastState[id] === 'object' ? broadcastState[id] : {};
            if (display.kind === 'lower-third' || display.kind === 'quote-card') {
                return copy({ visible: cur.visible !== false, index: Math.max(0, Number(cur.index) || 0), shownAt: Number(cur.shownAt) || 0, override: cur.override || null });
            }
            if (display.kind === 'status-bug') {
                return copy({ visible: cur.visible !== false, index: Math.max(0, Number(cur.index) || 0) });
            }
            if (display.kind === 'score-bug') {
                const sb = display.scoreBug || {};
                return copy({
                    scoreA: cur.scoreA != null ? Number(cur.scoreA) : (Number(sb.sideA?.score) || 0),
                    scoreB: cur.scoreB != null ? Number(cur.scoreB) : (Number(sb.sideB?.score) || 0),
                    seriesA: cur.seriesA != null ? Number(cur.seriesA) : (Number(sb.sideA?.series) || 0),
                    seriesB: cur.seriesB != null ? Number(cur.seriesB) : (Number(sb.sideB?.series) || 0),
                    swapped: Boolean(cur.swapped),
                    roundLabel: cur.roundLabel != null ? String(cur.roundLabel) : String(sb.roundLabel || '')
                });
            }
            if (display.kind === 'splits') {
                return copy({
                    activeIndex: Math.max(0, Number(cur.activeIndex) || 0),
                    times: Array.isArray(cur.times) ? cur.times : [],
                    startedAt: Number(cur.startedAt) || 0
                });
            }
            if (display.kind === 'timeline') {
                return copy({
                    activeIndex: Math.max(0, Number(cur.activeIndex) || 0),
                    completed: Array.isArray(cur.completed) ? cur.completed : [],
                    startedAt: Number(cur.startedAt) || 0
                });
            }
            if (display.kind === 'comparison') {
                const cmp = display.comparison || {};
                return copy({
                    leftEntryId: String(cur.leftEntryId ?? cmp.leftEntryId ?? ''),
                    rightEntryId: String(cur.rightEntryId ?? cmp.rightEntryId ?? '')
                });
            }
            if (display.kind === 'clock') {
                const clk = display.clock || {};
                return copy({
                    visible: cur.visible !== false,
                    mode: String(cur.mode || clk.mode || 'digital'),
                    timeZone: String(cur.timeZone || clk.timeZone || 'local'),
                    hour12: cur.hour12 !== undefined ? Boolean(cur.hour12) : clk.hour12 !== false,
                    showSeconds: cur.showSeconds !== undefined ? Boolean(cur.showSeconds) : clk.showSeconds !== false
                });
            }
            return copy(cur);
        },
        applyLiveAction(id, action, payload = {}) {
            const display = displays.find(d => d.id === id);
            if (!display) throw new Error('Display not found');
            const act = String(action || '').trim().toLowerCase();
            if (sourceControls.supports(display.kind)) return copy(sourceControls.apply(display, act, payload));
            const cur = this.getLiveState(id);
            let next = { ...cur };

            if (display.kind === 'lower-third' || display.kind === 'quote-card') {
                const cfg = display.kind === 'lower-third' ? display.lowerThird : display.quoteCard;
                const list = cfg?.cues || [];
                const rundown = cfg?.sourceMode === 'schedule' ? getScheduleRundown() : null;
                const count = Math.max(1, Number(payload.count) || (rundown ? scheduleRows(rundown, {}, cfg.scheduleRange, cfg.scheduleIncludeBreaks).length : list.length) || 1);
                if (act === 'show') { next.visible = true; next.shownAt = Date.now(); }
                else if (act === 'hide') { next.visible = false; }
                else if (act === 'toggle') { next.visible = !cur.visible; if (next.visible) next.shownAt = Date.now(); }
                else if (act === 'next') { next.index = (cur.index + 1) % count; next.visible = true; next.shownAt = Date.now(); next.override = null; }
                else if (act === 'prev') { next.index = (cur.index - 1 + count) % count; next.visible = true; next.shownAt = Date.now(); next.override = null; }
                else if (act === 'cue') {
                    if (payload.index != null && payload.index !== '') {
                        next.index = Math.max(0, Math.min(count - 1, Math.floor(Number(payload.index) || 0)));
                        next.override = null;
                    }
                    if (payload.headline || payload.quote) {
                        next.override = {
                            headline: String(payload.headline || '').slice(0, 160),
                            kicker: String(payload.kicker || '').slice(0, 140),
                            tag: String(payload.tag || '').slice(0, 32),
                            quote: String(payload.quote || '').slice(0, 500),
                            author: String(payload.author || '').slice(0, 120),
                            role: String(payload.role || '').slice(0, 120),
                            category: String(payload.category || '').slice(0, 48)
                        };
                    }
                    next.visible = payload.visible !== undefined ? Boolean(payload.visible) : true;
                    next.shownAt = Date.now();
                } else {
                    throw new Error(`Unsupported action "${act}" for ${display.kind}`);
                }
            } else if (display.kind === 'status-bug') {
                const list = display.statusBug?.states || [];
                const count = Math.max(1, list.length);
                if (act === 'show') next.visible = true;
                else if (act === 'hide') next.visible = false;
                else if (act === 'toggle') next.visible = !cur.visible;
                else if (act === 'next') { next.index = (cur.index + 1) % count; next.visible = true; }
                else if (act === 'prev') { next.index = (cur.index - 1 + count) % count; next.visible = true; }
                else if (act === 'state') {
                    if (payload.id) {
                        const found = list.findIndex(s => s.id === String(payload.id));
                        if (found >= 0) next.index = found;
                    } else if (payload.index != null && payload.index !== '') {
                        next.index = Math.max(0, Math.min(count - 1, Math.floor(Number(payload.index) || 0)));
                    }
                    next.visible = true;
                } else {
                    throw new Error(`Unsupported action "${act}" for status-bug`);
                }
            } else if (display.kind === 'score-bug') {
                const side = String(payload.side || 'a').toLowerCase() === 'b' ? 'B' : 'A';
                if (act === 'score') {
                    const key = `score${side}`;
                    if (payload.value != null && payload.value !== '') next[key] = Math.round(Number(payload.value) || 0);
                    else next[key] = Math.round((Number(cur[key]) || 0) + (Number(payload.delta ?? 1) || 0));
                } else if (act === 'series') {
                    const key = `series${side}`;
                    const maxPip = Math.max(1, Math.ceil((Number(display.scoreBug?.bestOf) || 5) / 2));
                    if (payload.value != null && payload.value !== '') next[key] = Math.max(0, Math.min(maxPip, Math.round(Number(payload.value) || 0)));
                    else next[key] = Math.max(0, Math.min(maxPip, Math.round((Number(cur[key]) || 0) + (Number(payload.delta ?? 1) || 0))));
                } else if (act === 'swap') {
                    next.swapped = !cur.swapped;
                } else if (act === 'round') {
                    next.roundLabel = String(payload.label ?? payload.value ?? '').slice(0, 40);
                } else if (act === 'reset') {
                    next = { scoreA: 0, scoreB: 0, seriesA: 0, seriesB: 0, swapped: false, roundLabel: display.scoreBug?.roundLabel || 'MATCH 1' };
                } else {
                    throw new Error(`Unsupported action "${act}" for score-bug`);
                }
            } else if (display.kind === 'splits') {
                const segs = display.splits?.segments || [];
                const times = [...(cur.times || [])];
                if (act === 'split') {
                    const idx = cur.activeIndex;
                    if (idx < segs.length) {
                        const elapsed = payload.elapsedMs != null && payload.elapsedMs !== ''
                            ? Math.max(0, Math.round(Number(payload.elapsedMs) || 0))
                            : (cur.startedAt ? Math.max(0, Date.now() - cur.startedAt) : (segs[idx]?.pbMs || 0));
                        times[idx] = elapsed;
                        next.times = times;
                        next.activeIndex = idx + 1;
                        if (!next.startedAt) next.startedAt = Date.now();
                    }
                } else if (act === 'skip') {
                    if (cur.activeIndex < segs.length) {
                        times[cur.activeIndex] = null;
                        next.times = times;
                        next.activeIndex = cur.activeIndex + 1;
                    }
                } else if (act === 'undo') {
                    if (cur.activeIndex > 0) {
                        next.activeIndex = cur.activeIndex - 1;
                        times.length = next.activeIndex;
                        next.times = times;
                    }
                } else if (act === 'start') {
                    next.startedAt = Date.now();
                } else if (act === 'reset') {
                    next = { activeIndex: 0, times: [], startedAt: 0 };
                } else {
                    throw new Error(`Unsupported action "${act}" for splits`);
                }
            } else if (display.kind === 'timeline') {
                const count = Math.max(1, Number(payload.count) || (display.timeline?.segments?.length || 1));
                const done = new Set(cur.completed || []);
                if (act === 'next') {
                    done.add(cur.activeIndex);
                    next.activeIndex = Math.min(count - 1, cur.activeIndex + 1);
                    next.completed = [...done].sort((a, b) => a - b);
                    next.startedAt = Date.now();
                } else if (act === 'prev') {
                    next.activeIndex = Math.max(0, cur.activeIndex - 1);
                    done.delete(next.activeIndex);
                    next.completed = [...done].sort((a, b) => a - b);
                    next.startedAt = Date.now();
                } else if (act === 'jump') {
                    const idx = Math.max(0, Math.min(count - 1, Math.floor(Number(payload.index) || 0)));
                    next.activeIndex = idx;
                    next.completed = Array.from({ length: idx }, (_, i) => i);
                    next.startedAt = Date.now();
                } else if (act === 'complete') {
                    done.add(cur.activeIndex);
                    next.completed = [...done].sort((a, b) => a - b);
                } else if (act === 'reset') {
                    next = { activeIndex: 0, completed: [], startedAt: 0 };
                } else {
                    throw new Error(`Unsupported action "${act}" for timeline`);
                }
            } else if (display.kind === 'comparison') {
                if (act === 'left') next.leftEntryId = String(payload.entry ?? payload.value ?? '').slice(0, 80);
                else if (act === 'right') next.rightEntryId = String(payload.entry ?? payload.value ?? '').slice(0, 80);
                else if (act === 'swap') {
                    next.leftEntryId = cur.rightEntryId;
                    next.rightEntryId = cur.leftEntryId;
                } else {
                    throw new Error(`Unsupported action "${act}" for comparison`);
                }
            } else if (display.kind === 'clock') {
                if (act === 'show') next.visible = true;
                else if (act === 'hide') next.visible = false;
                else if (act === 'toggle') next.visible = !cur.visible;
                else if (act === 'mode' && ['digital', 'analog', 'analog-digital'].includes(String(payload.mode || payload.value))) {
                    next.mode = String(payload.mode || payload.value);
                } else if (act === 'tz' && (payload.tz || payload.timeZone || payload.value)) {
                    next.timeZone = String(payload.tz || payload.timeZone || payload.value).slice(0, 64);
                } else if (act === 'hour12') {
                    const v = payload.value ?? payload.hour12;
                    next.hour12 = v !== undefined ? (v === true || v === '1' || v === 'true') : !cur.hour12;
                } else if (act === 'seconds') {
                    const v = payload.value ?? payload.showSeconds;
                    next.showSeconds = v !== undefined ? (v === true || v === '1' || v === 'true') : !cur.showSeconds;
                } else {
                    throw new Error(`Unsupported action "${act}" for clock`);
                }
            } else {
                throw new Error(`Live actions not supported for display kind "${display.kind}"`);
            }

            persistBroadcast({ ...broadcastState, [id]: next });
            return copy(next);
        },
        dependencies(id) {
            if (!displays.some(display => display.id === id)) throw new Error('Display not found');
            return copy(allDependencies(id));
        },
        save(input, id = input.id || randomUUID()) {
            const display = normalize(input, id);
            const NO_CATALOG_KINDS = new Set([
                'counter', 'meter', 'ticker', 'bingo', 'checklist', 'carousel', 'countdown', 'speaker-badge',
                'lower-third', 'quote-card', 'status-bug', 'leaderboard', 'score-bug', 'kpi-strip', 'splits', 'timeline', 'comparison', 'clock'
            ]);
            const needsCatalog = (display.kind === 'counter' && display.counter?.sourceMode === 'set')
                || (display.kind === 'meter' && display.meter?.sourceMode === 'set')
                || (display.kind === 'ticker' && display.ticker?.sourceMode === 'set')
                || (display.kind === 'bingo' && display.bingo?.sourceMode === 'set')
                || (display.kind === 'checklist' && display.checklist?.sourceMode === 'set')
                || (display.kind === 'carousel' && display.carousel?.sourceMode === 'set')
                || (!NO_CATALOG_KINDS.has(display.kind) && !(display.kind === 'table' && ['schedule', 'manual', 'csv'].includes(display.table?.sourceMode)));
            if (!display.id || (needsCatalog && !display.catalogId)) throw new Error('Choose an item catalog and a display ID');
            if (display.id !== id) throw new Error('Invalid display ID');
            if (!displays.some(item => item.id === display.id) && displays.length >= 100) throw new Error('Display library is full');
            persist([...displays.filter(item => item.id !== display.id), display]);
            return copy(display);
        },
        remove(id) {
            if (!displays.some(display => display.id === id)) throw new Error('Display not found');
            const dependencies = allDependencies(id);
            if (dependencies.length) {
                const error = new Error(`Display is in use: ${dependencies.map(item => item.label).join('; ')}. Remove or replace these placements first.`);
                error.dependencies = copy(dependencies);
                error.statusCode = 409;
                throw error;
            }
            persist(displays.filter(display => display.id !== id));
            if (Object.prototype.hasOwnProperty.call(bingoState, id)) {
                const nextBingo = { ...bingoState };
                delete nextBingo[id];
                persistBingo(nextBingo);
            }
            if (Object.prototype.hasOwnProperty.call(checklistState, id)) {
                const nextChecklist = { ...checklistState };
                delete nextChecklist[id];
                persistChecklist(nextChecklist);
            }
            if (Object.prototype.hasOwnProperty.call(broadcastState, id)) {
                const nextBroadcast = { ...broadcastState };
                delete nextBroadcast[id];
                persistBroadcast(nextBroadcast);
            }
            delete carouselState[id];
        },
        reset() { persist([]); }
    };
};
