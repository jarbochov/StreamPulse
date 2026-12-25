'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

let shared;
function getShared() {
    if (shared) return shared;
    const sandbox = {
        document: { addEventListener() {}, documentElement: { classList: { toggle() {} } }, getElementById: () => null },
        location: { href: 'http://localhost/' }, navigator: {}
    };
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../../public/js/overlay-shared.js'), 'utf8'), sandbox);
    shared = sandbox.OverlayShared;
    return shared;
}

function createCreditVariableResolver(payload = {}, live = {}) {
    const overlay = getShared();
    const variables = Array.isArray(payload.variables) ? payload.variables : Object.values(payload.variables || {});
    const sets = Array.isArray(payload.sets) ? payload.sets : Object.values(payload.sets || {});
    const legacyValues = { ...(payload.values || {}) };
    for (const s of sets) {
        if (!s?.id) continue;
        const roster = Array.isArray(s.roster) ? s.roster : (Array.isArray(s.entries) ? s.entries : []);
        const slot0 = s.slots?.[0];
        const activeId = typeof slot0 === 'string' ? slot0 : (slot0?.entryId || s.activeEntry || '');
        const entry = roster.find(e => e.id === activeId) || roster[0];
        if (entry?.values) {
            for (const [k, val] of Object.entries(entry.values)) {
                legacyValues[`set.${s.id}.${k}`] = val;
            }
        }
        if (entry?.label) legacyValues[`set.${s.id}.label`] = entry.label;
    }
    const status = {
        ...live,
        customVars: variables.map(variable => variable.name ? variable : { ...variable, name: variable.key }),
        variableSets: sets,
        modules: {
            ...live.modules,
            variableSets: payload.variableSetsEnabled !== false,
            variableSettings: payload.variableSettingsEnabled !== false
        }
    };
    return value => {
        const compact = /^var:([a-z0-9_.-]+)(?:\|(.*))?$/i.exec(String(value ?? ''));
        const text = compact
            ? `{{var.${compact[1].replace(/^var\./, '')}${compact[2] === undefined ? '' : `|${compact[2]}`}}}`
            : String(value ?? '');
        if (/\|(?:lighten|darken|alpha|opacity|hue|saturate|desaturate|mix|contrast)(?::|\||\}\})/i.test(text)) {
            return overlay.resolveColorToken(text, status, {});
        }
        const legacy = text.replace(/\{\{\s*(set\.[^|}]+)(?:\|([^}]*))?\s*\}\}/g,
            (_, key, fallback = '') => String(legacyValues[key] ?? fallback));
        const expanded = overlay.expandVariables(legacy, status, {}, false);
        if (expanded !== '' || !compact || compact[2] !== undefined) return expanded;
        const fallbackVal = legacyValues[compact[1]] ?? legacyValues[`var.${compact[1]}`];
        return fallbackVal !== undefined && fallbackVal !== null ? String(fallbackVal) : '';
    };
}

module.exports = { createCreditVariableResolver };
