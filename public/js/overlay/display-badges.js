import { getDisplayRows } from '../../../shared/display-table.cjs';
import { resolveDisplayOwner } from '../../../shared/display-source.cjs';
import numericBindings from '../../../shared/numeric-bindings.cjs';
import { renderImageGroupStrip } from './media.js';
import { applyBorderEffects, decorationStyle } from './styles.js';
import { applyMediaFilter } from './filters.js';
import { resolveStyleVariables } from './variables.js';
import { applyBadgeTransitions, captureBadgeSnapshot } from './badge-transitions.js';
import { cleanupNode } from './lifecycle.js';

export function renderSavedBadge(host, element, status, definition, options = {}) {
    const binding = element.display || {};
    const badge = definition.badge || {};
    if (!options.skipSignature) {
        const sets = status.variableSets || [];
        const relevantSet = sets.find(s => s && s.id === definition.catalogId) || null;
        const ownerSet = binding.setId ? (sets.find(s => s && s.id === binding.setId) || null) : null;
        const savedSourceId = badge.imageGroup?.memberSource?.mode === 'linked' ? badge.imageGroup.memberSource.setId : '';
        const savedSourceSet = savedSourceId ? (sets.find(s => s && s.id === savedSourceId) || null) : null;
        const refTargetIds = new Set((relevantSet?.fields || []).filter(f => f && f.type === 'ref' && f.targetSet).map(f => f.targetSet));
        const refSets = refTargetIds.size ? sets.filter(s => s && refTargetIds.has(s.id)) : null;
        const signature = JSON.stringify([badge, definition.catalogId, binding, element.style, element.width, element.height, relevantSet, ownerSet, savedSourceSet, refSets, status.modules?.variableSets]);
        if (host._badgeSignature === signature && host.querySelector('.sp-variable-display')) return true;
        host._badgeSignature = signature;
    }
    if (!host._badgePrevSnapshot) {
        captureBadgeSnapshot(host, badge.imageGroup?.transition);
    }
    for (const child of host.querySelectorAll(':scope > .sp-variable-display')) cleanupNode(child);
    const node = document.createElement('div');
    node.className = 'sp-variable-display sp-saved-badge';
    node.style.cssText = 'position:relative;width:100%;height:100%;min-width:0;min-height:0;box-sizing:border-box;';
    host.replaceChildren(node);
    if (status.modules?.variableSets === false) {
        const { hasExiting } = applyBadgeTransitions(host, null, badge.imageGroup?.transition);
        return hasExiting;
    }
    let imageGroup = { ...badge.imageGroup, enabled: true, setId: definition.catalogId, filterMode: 'all' };
    let resolvedStatus = status;
    if (binding.tracker) {
        const { set, entry } = resolveDisplayOwner(status.variableSets, binding);
        const field = set?.fields?.find(field => field.key === binding.tracker && field.type === 'checklist' && field.targetSet === definition.catalogId);
        if (!entry || !field) {
            const { hasExiting } = applyBadgeTransitions(host, null, badge.imageGroup?.transition);
            return hasExiting;
        }
        imageGroup = { ...imageGroup, filterMode: 'checklist', showMode: binding.showMode,
            linkedSource: { setId: set.id, selector: `entry:${entry.id}`, fields: [field.key] } };
    } else {
        const { set, entries } = getDisplayRows(status.variableSets || [], definition, binding);
        if (!set) {
            const { hasExiting } = applyBadgeTransitions(host, null, badge.imageGroup?.transition);
            return hasExiting;
        }
        const previewRoster = entries.map(entry => (entry && entry.enabled === false ? { ...entry, enabled: true } : entry));
        const previewSet = { ...set, id: '__saved_badge', roster: previewRoster };
        imageGroup = { ...imageGroup, setId: previewSet.id, filterMode: 'all', onlySelected: false };
        resolvedStatus = { ...status, variableSets: [...(status.variableSets || []), previewSet] };
    }
    const visual = numericBindings.resolveNumericElement({
        ...element, type: 'image', imageGroup,
        style: badge.style || {},
        mediaFilter: badge.mediaFilter || {}
    }, resolvedStatus);
    const style = resolveStyleVariables(visual.style, resolvedStatus, {}) || visual.style;
    Object.assign(node.style, {
        background: style.background || 'transparent', borderRadius: `${style.borderRadius || 0}px`,
        padding: `${style.padding || 0}px`, fontFamily: style.fontFamily || 'sans-serif',
        fontSize: `${style.fontSize || 20}px`, fontWeight: style.fontWeight || '400',
        color: style.color || '#ffffff', opacity: style.opacity ?? 1,
        lineHeight: style.lineHeight || 1.2, letterSpacing: `${style.letterSpacing || 0}px`
    });
    const decoration = decorationStyle(style, 'image');
    if (decoration && typeof decoration === 'object') Object.assign(node.style, decoration);
    applyBorderEffects(node, style, visual);
    const rendered = renderImageGroupStrip(node, visual, resolvedStatus);
    applyMediaFilter(node, visual);
    const { hasExiting } = applyBadgeTransitions(host, rendered ? node : null, badge.imageGroup?.transition);
    return rendered || hasExiting;
}
