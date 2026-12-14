'use strict';

const { resolveDisplayOwner } = require('./display-source.cjs');

const CHECKLIST_THEMES = ['modern', 'esports', 'sports', 'arcade', 'minimal', 'cozy'];
const CHECKLIST_CHECK_STYLES = ['check', 'box', 'circle', 'dot'];
const CHECKLIST_SOURCE_MODES = ['custom', 'set', 'variables'];
const CHECKLIST_ROW_SCOPES = ['all', 'active', 'slots', 'group', 'group-slots'];

const CHECKLIST_THEME_PRESETS = {
    modern: {
        label: 'Modern Glass',
        background: '#0f172ad9',
        itemBackground: '#1e293b99',
        doneBackground: '#22c55e1f',
        activeBackground: '#38bdf826',
        accentColor: '#38bdf8',
        doneColor: '#22c55e',
        textColor: '#f8fafc',
        doneTextColor: '#94a3b8',
        borderColor: '#ffffff24',
        borderWidth: 1,
        radius: 12,
        padding: 14
    },
    esports: {
        label: 'Esports Broadcast',
        background: '#090d16eb',
        itemBackground: '#111827cc',
        doneBackground: '#22c55e1a',
        activeBackground: '#38bdf829',
        accentColor: '#38bdf8',
        doneColor: '#fbbf24',
        textColor: '#ffffff',
        doneTextColor: '#94a3b8',
        borderColor: '#38bdf844',
        borderWidth: 1,
        radius: 4,
        padding: 14
    },
    sports: {
        label: 'Broadcast Sports',
        background: '#0d1a33f0',
        itemBackground: '#162749cc',
        doneBackground: '#22c55e22',
        activeBackground: '#f59e0b29',
        accentColor: '#f59e0b',
        doneColor: '#22c55e',
        textColor: '#f8fafc',
        doneTextColor: '#cbd5e1',
        borderColor: '#f59e0b55',
        borderWidth: 1,
        radius: 6,
        padding: 13
    },
    arcade: {
        label: 'Retro Arcade',
        background: '#120824f2',
        itemBackground: '#1f103bcc',
        doneBackground: '#22d3ee1f',
        activeBackground: '#e879f92b',
        accentColor: '#e879f9',
        doneColor: '#22d3ee',
        textColor: '#fef08a',
        doneTextColor: '#a78bfa',
        borderColor: '#e879f9cc',
        borderWidth: 2,
        radius: 3,
        padding: 14
    },
    minimal: {
        label: 'Minimal HUD',
        background: '#00000000',
        itemBackground: '#00000033',
        doneBackground: '#0000001f',
        activeBackground: '#ffffff1a',
        accentColor: '#f8fafc',
        doneColor: '#4ade80',
        textColor: '#ffffff',
        doneTextColor: '#cbd5e1',
        borderColor: '#ffffff33',
        borderWidth: 0,
        radius: 6,
        padding: 8
    },
    cozy: {
        label: 'Cozy Quest',
        background: '#1c1124e8',
        itemBackground: '#2a1a36bf',
        doneBackground: '#34d39922',
        activeBackground: '#fb718529',
        accentColor: '#fb7185',
        doneColor: '#34d399',
        textColor: '#fff1f2',
        doneTextColor: '#c4b5fd',
        borderColor: '#fb718544',
        borderWidth: 1,
        radius: 16,
        padding: 14
    }
};

const DEFAULT_CHECKLIST_ITEMS = [
    'Warm up match',
    'Reach rank milestone',
    'Community custom games',
    'Raid a fellow streamer'
];

const VAR_TOKEN_RE = /^(?:\{\{[a-z0-9_.:-]{1,80}\}\}|@[a-z0-9_-]{1,60})$/i;
const cleanKey = value => String(value || '').replace(/[^a-z0-9_-]/gi, '_').slice(0, 60);
const cleanVarName = value => String(value || '').replace(/[^a-z0-9_.-]/gi, '').slice(0, 80);
const cleanText = (value, limit = 80) => String(value ?? '').trim().slice(0, limit);
const bound = (value, fallback, min, max) => (
    Number.isFinite(Number(value)) && value !== '' && value != null
        ? Math.min(max, Math.max(min, Number(value)))
        : fallback
);
const cleanColor = (value, fallback) => {
    const str = String(value || '').trim();
    if (/^#[a-f0-9]{6}(?:[a-f0-9]{2})?$/i.test(str) || VAR_TOKEN_RE.test(str)) return str;
    return fallback;
};

function isTruthyValue(val) {
    if (val === true) return true;
    if (val === false || val == null || val === '') return false;
    if (typeof val === 'number') return Number.isFinite(val) && val > 0;
    const str = String(val).trim().toLowerCase();
    if (!str || str === 'false' || str === '0' || str === 'off' || str === 'no' || str === 'null' || str === 'undefined') {
        return false;
    }
    if (str === 'true' || str === '1' || str === 'on' || str === 'yes') return true;
    const num = Number(str);
    if (Number.isFinite(num)) return num > 0;
    return true;
}

function defaultDisplayChecklist() {
    return {
        sourceMode: 'custom',
        items: [...DEFAULT_CHECKLIST_ITEMS],
        variables: [],
        labelField: '$label',
        doneField: '',
        rowScope: 'all',
        title: 'OBJECTIVES',
        showHeader: true,
        showProgressBar: true,
        showCounter: true,
        strikeDone: true,
        highlightActive: true,
        hideCompleted: false,
        checkStyle: 'check',
        animate: true,
        theme: 'modern',
        background: '#0f172ad9',
        itemBackground: '#1e293b99',
        doneBackground: '#22c55e1f',
        activeBackground: '#38bdf826',
        accentColor: '#38bdf8',
        doneColor: '#22c55e',
        textColor: '#f8fafc',
        doneTextColor: '#94a3b8',
        borderColor: '#ffffff24',
        borderWidth: 1,
        radius: 12,
        padding: 14,
        itemGap: 8,
        fontSize: 14,
        fontFamily: 'sans-serif'
    };
}

function normalizeDisplayChecklist(input = {}) {
    const def = defaultDisplayChecklist();
    const rawItems = Array.isArray(input.items)
        ? input.items
        : (typeof input.items === 'string' ? input.items.split(/\r?\n/) : def.items);
    const items = rawItems
        .map(s => String(s ?? '').trim().slice(0, 120))
        .filter(Boolean)
        .slice(0, 40);

    const seenVars = new Set();
    const variables = (Array.isArray(input.variables) ? input.variables : [])
        .flatMap(entry => {
            const raw = typeof entry === 'string' ? entry : (entry?.name || '');
            const name = cleanVarName(raw);
            if (!name || seenVars.has(name)) return [];
            seenVars.add(name);
            return [name];
        })
        .slice(0, 40);

    const rawLabelField = String(input.labelField || '$label').trim();
    const labelField = rawLabelField === '$label' ? '$label' : (cleanKey(rawLabelField) || '$label');

    return {
        sourceMode: CHECKLIST_SOURCE_MODES.includes(input.sourceMode) ? input.sourceMode : def.sourceMode,
        items: items.length ? items : [...DEFAULT_CHECKLIST_ITEMS],
        variables,
        labelField,
        doneField: cleanKey(input.doneField),
        rowScope: CHECKLIST_ROW_SCOPES.includes(input.rowScope) ? input.rowScope : def.rowScope,
        title: cleanText(input.title ?? def.title, 48),
        showHeader: input.showHeader !== false,
        showProgressBar: input.showProgressBar !== false,
        showCounter: input.showCounter !== false,
        strikeDone: input.strikeDone !== false,
        highlightActive: input.highlightActive !== false,
        hideCompleted: input.hideCompleted === true,
        checkStyle: CHECKLIST_CHECK_STYLES.includes(input.checkStyle) ? input.checkStyle : def.checkStyle,
        animate: input.animate !== false,
        theme: CHECKLIST_THEMES.includes(input.theme) ? input.theme : def.theme,
        background: cleanColor(input.background, def.background),
        itemBackground: cleanColor(input.itemBackground, def.itemBackground),
        doneBackground: cleanColor(input.doneBackground, def.doneBackground),
        activeBackground: cleanColor(input.activeBackground, def.activeBackground),
        accentColor: cleanColor(input.accentColor, def.accentColor),
        doneColor: cleanColor(input.doneColor, def.doneColor),
        textColor: cleanColor(input.textColor, def.textColor),
        doneTextColor: cleanColor(input.doneTextColor, def.doneTextColor),
        borderColor: cleanColor(input.borderColor, def.borderColor),
        borderWidth: bound(input.borderWidth, def.borderWidth, 0, 6),
        radius: Math.round(bound(input.radius, def.radius, 0, 32)),
        padding: Math.round(bound(input.padding, def.padding, 0, 40)),
        itemGap: Math.round(bound(input.itemGap, def.itemGap, 0, 24)),
        fontSize: Math.round(bound(input.fontSize, def.fontSize, 9, 42)),
        fontFamily: cleanText(input.fontFamily, 120).replace(/[;<>]/g, '') || def.fontFamily
    };
}

function resolveChecklistItems(definition, binding = {}, status = {}, savedState = null) {
    const cfg = normalizeDisplayChecklist(definition?.checklist);
    const customVars = Array.isArray(status.customVars)
        ? status.customVars
        : (Array.isArray(status.variables) ? status.variables : []);
    const sets = Array.isArray(status.variableSets)
        ? status.variableSets
        : (Array.isArray(status.sets) ? status.sets : []);

    const state = savedState || status?.checklistState?.[definition?.id] || { checked: [] };
    const checkedSet = new Set(
        Array.isArray(state.checked)
            ? state.checked.map(Number).filter(n => Number.isInteger(n) && n >= 0)
            : []
    );

    const rawList = [];

    if (cfg.sourceMode === 'variables') {
        const varMap = new Map(customVars.map(v => [v.name, v]));
        cfg.variables.forEach((varName, index) => {
            const found = varMap.get(varName);
            rawList.push({
                index,
                label: found?.label || varName,
                done: found ? isTruthyValue(found.value) : false,
                variableName: varName
            });
        });
    } else if (cfg.sourceMode === 'set') {
        const targetSetId = binding?.setId || definition?.catalogId || '';
        const setObj = sets.find(s => s.id === targetSetId);
        if (setObj) {
            const scope = binding?.rows || cfg.rowScope || 'all';
            let entries = [];
            if (scope === 'active') {
                const owner = resolveDisplayOwner(sets, { ...binding, setId: setObj.id }).entry;
                entries = owner ? [owner] : [];
            } else if (scope === 'slots' || scope === 'group-slots') {
                const ids = setObj.slotsCount > 0 ? (setObj.slots || []) : [setObj.activeEntry];
                entries = [...new Set(ids)]
                    .map(id => (setObj.roster || []).find(entry => entry.id === id))
                    .filter(entry => entry && (scope !== 'group-slots' || entry.inGroup !== false));
            } else {
                entries = (setObj.roster || []).filter(entry => entry.enabled !== false && (scope !== 'group' || entry.inGroup !== false));
            }
            entries.slice(0, 40).forEach((entry, index) => {
                const label = cfg.labelField === '$label'
                    ? (entry.label || entry.id)
                    : String(entry.values?.[cfg.labelField] ?? entry.label ?? entry.id);
                const done = cfg.doneField
                    ? isTruthyValue(entry.values?.[cfg.doneField])
                    : checkedSet.has(index);
                rawList.push({
                    index,
                    label,
                    done,
                    entry
                });
            });
        }
    } else {
        cfg.items.forEach((label, index) => {
            rawList.push({
                index,
                label,
                done: checkedSet.has(index)
            });
        });
    }

    let firstUncheckedAssigned = false;
    const items = rawList.map(item => {
        const active = !item.done && !firstUncheckedAssigned;
        if (active) firstUncheckedAssigned = true;
        const out = {
            index: item.index,
            label: item.label,
            done: item.done,
            active
        };
        if (item.entry) out.entry = item.entry;
        if (item.variableName) out.variableName = item.variableName;
        return out;
    });

    const totalCount = items.length;
    const doneCount = items.reduce((acc, item) => acc + (item.done ? 1 : 0), 0);
    const percent = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

    return {
        title: cfg.title,
        items,
        doneCount,
        totalCount,
        percent
    };
}

module.exports = {
    CHECKLIST_THEMES,
    CHECKLIST_CHECK_STYLES,
    CHECKLIST_THEME_PRESETS,
    DEFAULT_CHECKLIST_ITEMS,
    defaultDisplayChecklist,
    normalizeDisplayChecklist,
    resolveChecklistItems
};
