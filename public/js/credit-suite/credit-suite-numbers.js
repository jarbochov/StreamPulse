class NumberHistory extends Map {
    set(key, value) {
        if (!this.has(key) && this.size >= 4096) this.delete(this.keys().next().value);
        return super.set(key, value);
    }
}

export function createCreditNumberReadouts() {
    const history = new NumberHistory();
    const pending = new Map();
    function cleanup(root) {
        root.querySelectorAll('[data-sp-num-anim="1"]').forEach(host => window.OverlayShared?.cleanupNumberAnimation?.(host));
        for (const [key, entry] of pending) {
            if (entry.scope === root || root.contains(entry.scope)) pending.delete(key);
        }
    }
    function settle(root) {
        root.querySelectorAll('[data-sp-num-anim="1"]').forEach(host => {
            const state = host._numAnimState;
            const text = state?.lastTargetText || host._rawText || host.textContent;
            const targetValue = state?.targetValue;
            const key = host.dataset.csNumKey;
            window.OverlayShared?.cleanupNumberAnimation?.(host);
            host.textContent = text;
            if (key && Number.isFinite(targetValue)) {
                history.set(key, { text, value: targetValue });
            }
        });
    }
    function applyScope(scope, cfg, prefix, animate, firstAppearance = false) {
        const shared = window.OverlayShared;
        [...scope.querySelectorAll('div, span, p')].filter(el => !el.childElementCount && el.textContent.trim()).forEach((el, index) => {
            const text = el.textContent;
            const parsed = shared.parseFormattedNumber(text);
            if (!parsed.hasNumber) return;
            const key = `${prefix}:${index}`;
            el.dataset.csNumKey = key;
            if (animate) {
                shared.applyNumberAnimation(el, text, cfg, { historyMap: history, key });
            } else {
                el.textContent = shared.formatAnimatedNumber(parsed.value, parsed, cfg).full;
                if (firstAppearance) history.delete(key);
                else history.set(key, { text: el.textContent, value: parsed.value });
            }
        });
    }
    function activate(isVisible) {
        for (const [key, entry] of pending) {
            if (!entry.scope.isConnected) pending.delete(key);
            else if (isVisible(key)) {
                pending.delete(key);
                applyScope(entry.scope, entry.cfg, key, true);
            }
        }
    }
    function apply(root, project, { playing, deterministic, isVisible }) {
        const shared = window.OverlayShared;
        if (!shared?.parseFormattedNumber) return;
        const configureScope = (scope, cfg, prefix) => {
            pending.delete(prefix);
            if (!cfg?.enabled) return;
            const visible = isVisible(prefix);
            const firstAppearance = !deterministic && !visible && cfg.animateOnLoad;
            applyScope(scope, cfg, prefix, !deterministic && playing && visible, firstAppearance);
            if (firstAppearance) pending.set(prefix, { scope, cfg });
        };
        const blockById = new Map(project.blocks.map(block => [block.id, block]));
        const clipById = new Map(project.tracks.flatMap(track => track.clips).map(clip => [clip.id, clip]));
        const blocks = root.matches?.('.cs-block') ? [root] : root.querySelectorAll('.cs-block');
        for (const el of blocks) {
            const block = blockById.get(el.dataset.blockId);
            const cfg = block?.style?.numberAnim || project.theme.numberAnim;
            if (block?.type === 'composite') {
                const byId = new Map(block.composite.elements.map(element => [element.id, element]));
                for (const child of el.querySelectorAll('.cs-composite-element')) {
                    if (child.dataset.csRetainedNumberScope) {
                        delete child.dataset.csRetainedNumberScope;
                        continue;
                    }
                    configureScope(child, byId.get(child.dataset.compositeId)?.numberAnim || cfg, `block:${block.id}:element:${child.dataset.compositeId}`);
                }
            } else configureScope(el, cfg, `block:${el.dataset.blockId}`);
        }
        const clips = root.matches?.('.cs-track-clip') ? [root] : root.querySelectorAll('.cs-track-clip');
        for (const el of clips) {
            configureScope(el, clipById.get(el.dataset.clipId)?.numberAnim || project.theme.numberAnim, `clip:${el.dataset.clipId}`);
        }
    }
    return { apply, activate, cleanup, settle, clear: () => { history.clear(); pending.clear(); } };
}
