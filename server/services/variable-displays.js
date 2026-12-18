const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { normalizeDisplay } = require('../../shared/variable-displays.cjs');
const { pickNextCarouselIndex } = require('../../shared/display-carousel.cjs');
const { normalizeBadge } = require('./display-badges');

module.exports = function createVariableDisplays({ dataDir, onChange = () => {}, getDependencies = () => [] }) {
    const file = path.join(dataDir, 'variable-displays.json');
    const bingoFile = path.join(dataDir, 'bingo-state.json');
    const checklistFile = path.join(dataDir, 'checklist-state.json');
    let displays = [];
    let bingoState = {};
    let checklistState = {};
    const carouselState = {};
    let revision = Date.now();
    const copy = value => globalThis.structuredClone(value);
    const emitState = () => ({
        displays: copy(displays),
        bingoState: copy(bingoState),
        checklistState: copy(checklistState),
        carouselState: copy(carouselState),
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
            const rawBingo = JSON.parse(fs.readFileSync(bingoFile, 'utf8'));
            bingoState = rawBingo && typeof rawBingo === 'object' && !Array.isArray(rawBingo) ? rawBingo : {};
        } catch { bingoState = {}; }
        try {
            const rawChecklist = JSON.parse(fs.readFileSync(checklistFile, 'utf8'));
            checklistState = rawChecklist && typeof rawChecklist === 'object' && !Array.isArray(rawChecklist) ? rawChecklist : {};
        } catch { checklistState = {}; }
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
    reload();
    return {
        reload,
        getState: () => emitState(),
        getRevision: () => revision,
        get(id) { return copy(displays.find(display => display.id === id) || null); },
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
            const slides = display.carousel?.sourceMode === 'custom' && Array.isArray(display.carousel?.slides) && display.carousel.slides.length
                ? display.carousel.slides
                : Math.max(1, Number(slideCount) || 1);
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
        dependencies(id) {
            if (!displays.some(display => display.id === id)) throw new Error('Display not found');
            return copy(allDependencies(id));
        },
        save(input, id = input.id || randomUUID()) {
            const display = normalize(input, id);
            const needsCatalog = (display.kind === 'counter' && display.counter?.sourceMode === 'set')
                || (display.kind === 'meter' && display.meter?.sourceMode === 'set')
                || (display.kind === 'ticker' && display.ticker?.sourceMode === 'set')
                || (display.kind === 'bingo' && display.bingo?.sourceMode === 'set')
                || (display.kind === 'checklist' && display.checklist?.sourceMode === 'set')
                || (display.kind === 'carousel' && display.carousel?.sourceMode === 'set')
                || !['counter', 'meter', 'ticker', 'bingo', 'checklist', 'carousel', 'countdown'].includes(display.kind);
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
            delete carouselState[id];
        },
        reset() { persist([]); }
    };
};
