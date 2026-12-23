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
    const status = {
        ...live,
        customVars: variables.map(variable => variable.name ? variable : { ...variable, name: variable.key }),
        variableSets: payload.sets || [],
        modules: { ...live.modules, variableSets: payload.variableSetsEnabled !== false }
    };
    return value => {
        const compact = /^var:([a-z0-9_.-]+)(?:\|(.*))?$/i.exec(value);
        const text = compact ? `{{var.${compact[1].replace(/^var\./, '')}${compact[2] === undefined ? '' : `|${compact[2]}`}}}` : value;
        if (/\|(?:lighten|darken|alpha|opacity|hue|saturate|desaturate|mix|contrast)(?::|\||\}\})/i.test(text)) {
            return overlay.resolveColorToken(text, status, {});
        }
        if (compact) {
            const variable = variables.find(item => (item.key || overlay.variableKey(item)) === compact[1]);
            const found = payload.values?.[compact[1]] ?? variable?.value;
            if (found !== undefined && found !== null && found !== '') return String(found);
        }
        return overlay.expandVariables(text, status, {}, false);
    };
}

module.exports = { createCreditVariableResolver };
