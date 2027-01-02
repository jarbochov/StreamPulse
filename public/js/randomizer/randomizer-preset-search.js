/**
 * Saved choice preset search for the Randomizer Studio.
 */

import { state, $ } from './randomizer-state.js';

let matches = [];
let activeIndex = 0;
let pickPreset = () => {};

export function filterPresets(presets, query) {
    const text = query.trim().toLowerCase();
    if (!text) return [];
    const terms = text.split(/\s+/);
    const byName = [];
    const byChoice = [];
    for (const preset of presets) {
        const name = String(preset.name || '').toLowerCase();
        if (terms.every(term => name.includes(term))) {
            byName.push({ preset, choice: '' });
            continue;
        }
        const choice = (preset.choices || []).find(c => String(c).toLowerCase().includes(text));
        if (choice) byChoice.push({ preset, choice });
    }
    return [...byName, ...byChoice];
}

function setActive(index) {
    const options = [...$('preset-search-results').querySelectorAll('[role="option"]')];
    activeIndex = index;
    options.forEach((option, i) => option.setAttribute('aria-selected', String(i === index)));
    options[index]?.scrollIntoView({ block: 'nearest' });
    if (options[index]) $('preset-search').setAttribute('aria-activedescendant', options[index].id);
    else $('preset-search').removeAttribute('aria-activedescendant');
}

export function renderPresetSearch() {
    const input = $('preset-search');
    const list = $('preset-search-results');
    if (!input || !list) return;
    const searching = Boolean(input.value.trim());
    matches = filterPresets(state.presetsList, input.value);
    list.replaceChildren(...matches.map(({ preset, choice }, index) => {
        const option = document.createElement('div');
        option.id = `preset-search-option-${index}`;
        option.className = 'preset-search-option';
        option.setAttribute('role', 'option');
        const name = document.createElement('span');
        name.textContent = preset.name;
        const detail = document.createElement('span');
        detail.className = 'preset-search-detail';
        detail.textContent = [
            preset.id === state.currentPresetId ? 'Open now' : '',
            choice ? `Includes ${choice}` : `${preset.choices?.length || 0} choices`
        ].filter(Boolean).join(' · ');
        option.append(name, detail);
        option.onclick = () => pickPreset(preset.id);
        return option;
    }));
    list.hidden = !matches.length;
    input.setAttribute('aria-expanded', String(matches.length > 0));
    $('preset-search-status').textContent = !searching
        ? ''
        : (matches.length
            ? `${matches.length} of ${state.presetsList.length} presets`
            : `No saved presets match "${input.value.trim()}"`);
    setActive(0);
}

export function clearPresetSearch() {
    if (!$('preset-search')) return;
    $('preset-search').value = '';
    renderPresetSearch();
}

export function bindPresetSearch(onPick) {
    const input = $('preset-search');
    if (!input) return;
    pickPreset = onPick;
    input.oninput = renderPresetSearch;
    input.onkeydown = event => {
        if (event.key === 'Escape') {
            clearPresetSearch();
            return;
        }
        if (!matches.length || event.isComposing) return;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            const step = event.key === 'ArrowDown' ? 1 : -1;
            setActive((activeIndex + step + matches.length) % matches.length);
        } else if (event.key === 'Enter') {
            event.preventDefault();
            pickPreset(matches[activeIndex].preset.id);
        }
    };
}
