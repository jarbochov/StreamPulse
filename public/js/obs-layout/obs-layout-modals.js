const $ = id => document.getElementById(id);

export function esc(str) {
    return String(str ?? '').replace(/[&<>"']/g, ch => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
}

export function showNotice(msg) {
    const el = $('ol-notice');
    if (!el) return;
    el.textContent = msg;
    const text = String(msg).toLowerCase();
    const cls = /error|failed|could not|cannot|unavailable/.test(text)
        ? 'is-error'
        : (/staged|warning|local|preview|pending|unchanged|locked/.test(text)
            ? 'is-warning'
            : (/applied|saved|synced|updated|restored|discarded|created|switched|placed|deleted|removed|swapped|recalled/.test(text) ? 'is-success' : ''));
    const status = $('ol-context-status');
    if (status) {
        status.classList.remove('is-error', 'is-warning', 'is-success');
        if (cls) status.classList.add(cls);
    }
    const tabNotice = $('ol-tab-notice');
    const tabText = $('ol-tab-notice-text');
    if (tabNotice && tabText) {
        tabText.textContent = msg;
        tabNotice.classList.remove('is-error', 'is-warning', 'is-success');
        if (cls) tabNotice.classList.add(cls);
        const stageVisible = !$('ol-pane-stage')?.hidden;
        tabNotice.hidden = stageVisible || !msg;
    }
}

export function createLayoutModals({ onNotice = showNotice, onDeleteLayout } = {}) {
    let pendingDeleteLayoutId = null;
    let pendingConfirmAction = null;
    let confirmReturnFocus = null;

    async function runConfirmedAction(action, payload) {
        try { await action?.(payload); }
        catch (error) { onNotice(`OBS apply error: ${error.message}. Your staged edits have not been discarded.`); }
    }

    function openDeleteLayoutModal(layout) {
        if (!layout) return;
        pendingDeleteLayoutId = layout.id;
        const modal = $('ol-delete-modal');
        const title = $('ol-delete-modal-title');
        const desc = $('ol-delete-modal-desc');
        if (title) title.textContent = `Delete "${layout.name}"?`;
        if (desc) {
            const sceneInfo = layout.sceneName ? ` in scene "${layout.sceneName}"` : '';
            desc.textContent = `Permanently delete saved layout "${layout.name}"${sceneInfo}? Its saved positions, custom motion paths, and any Bitfocus Companion trigger using its ID will be removed.`;
        }
        if (modal) modal.hidden = false;
        $('ol-delete-cancel')?.focus();
    }

    function closeDeleteLayoutModal() {
        pendingDeleteLayoutId = null;
        const modal = $('ol-delete-modal');
        if (modal) modal.hidden = true;
    }

    function openConfirmModal({
        title,
        desc,
        lines = [],
        okLabel = 'Confirm & Apply',
        danger = false,
        checkboxLabel = '',
        checkboxDefault = false,
        alwaysPrompt = false,
        onConfirm
    }) {
        const mustPrompt = Boolean(danger || checkboxLabel || alwaysPrompt);
        if (!mustPrompt && ($('ol-live-sync')?.checked || !$('ol-confirm-apply')?.checked)) {
            void runConfirmedAction(onConfirm, { checked: false });
            return;
        }
        confirmReturnFocus = document.activeElement;
        pendingConfirmAction = onConfirm || null;
        const modal = $('ol-confirm-modal');
        const card = modal?.querySelector('.ol-modal');
        const head = modal?.querySelector('.ol-modal-head');
        if (card) card.classList.toggle('is-confirm', !danger);
        if (head) head.classList.toggle('is-confirm', !danger);
        if ($('ol-confirm-modal-title')) $('ol-confirm-modal-title').textContent = title || 'Confirm Changes to OBS?';
        if ($('ol-confirm-modal-desc')) $('ol-confirm-modal-desc').textContent = desc || 'Review the changes below before applying to live OBS.';
        const okBtn = $('ol-confirm-ok');
        if (okBtn) {
            okBtn.textContent = okLabel;
            okBtn.classList.toggle('btn-danger', Boolean(danger));
            okBtn.classList.toggle('btn-primary', !danger);
        }
        const ul = $('ol-confirm-modal-list');
        if (ul) {
            ul.innerHTML = lines.map(l => `<li>${esc(l)}</li>`).join('');
            ul.hidden = lines.length === 0;
        }
        const cbWrap = $('ol-confirm-checkbox-wrap');
        const cb = $('ol-confirm-checkbox');
        const cbLabel = $('ol-confirm-checkbox-label');
        if (cbWrap && cb && cbLabel) {
            cbWrap.hidden = !checkboxLabel;
            cbLabel.textContent = checkboxLabel || '';
            cb.checked = Boolean(checkboxDefault);
        }
        if (modal) modal.hidden = false;
        if ($('ol-pane-stage')) $('ol-pane-stage').inert = true;
        if ($('ol-pane-slots')) $('ol-pane-slots').inert = true;
        if ($('ol-pane-setup')) $('ol-pane-setup').inert = true;
        (danger ? $('ol-confirm-cancel') : $('ol-confirm-ok'))?.focus();
    }

    function closeConfirmModal() {
        pendingConfirmAction = null;
        const modal = $('ol-confirm-modal');
        if (modal) modal.hidden = true;
        if ($('ol-pane-stage')) $('ol-pane-stage').inert = false;
        if ($('ol-pane-slots')) $('ol-pane-slots').inert = false;
        if ($('ol-pane-setup')) $('ol-pane-setup').inert = false;
        if (confirmReturnFocus?.isConnected) confirmReturnFocus.focus();
        confirmReturnFocus = null;
    }

    function bindModalEvents() {
        $('ol-confirm-cancel')?.addEventListener('click', () => closeConfirmModal());
        $('ol-confirm-modal')?.addEventListener('click', e => {
            if (e.target === $('ol-confirm-modal')) closeConfirmModal();
        });
        $('ol-confirm-ok')?.addEventListener('click', async () => {
            const fn = pendingConfirmAction;
            const checked = Boolean($('ol-confirm-checkbox')?.checked && !$('ol-confirm-checkbox-wrap')?.hidden);
            closeConfirmModal();
            await runConfirmedAction(fn, { checked });
        });
        $('ol-delete-cancel')?.addEventListener('click', () => closeDeleteLayoutModal());
        $('ol-delete-modal')?.addEventListener('click', e => {
            if (e.target === $('ol-delete-modal')) closeDeleteLayoutModal();
        });
        $('ol-delete-confirm')?.addEventListener('click', async () => {
            const id = pendingDeleteLayoutId;
            if (!id) return;
            closeDeleteLayoutModal();
            await onDeleteLayout?.(id);
        });
    }

    function dismissTopModal() {
        if (pendingDeleteLayoutId) { closeDeleteLayoutModal(); return true; }
        if (pendingConfirmAction) { closeConfirmModal(); return true; }
        return false;
    }

    return {
        openConfirmModal,
        closeConfirmModal,
        openDeleteLayoutModal,
        closeDeleteLayoutModal,
        dismissTopModal,
        bindModalEvents
    };
}
