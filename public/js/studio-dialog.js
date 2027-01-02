export function openStudioDialog({ title, content, accept = 'Continue', onOpen = null }) {
    return new Promise(resolve => {
        const dialog = document.createElement('dialog');
        dialog.className = 'cs-studio-dialog';
        const form = document.createElement('form');
        form.method = 'dialog';
        const heading = document.createElement('h2');
        heading.textContent = title;
        const body = document.createElement('div');
        body.innerHTML = content;
        const actions = document.createElement('div');
        actions.className = 'cs-dialog-actions';
        const cancel = document.createElement('button');
        cancel.type = 'button'; cancel.className = 'cs-btn'; cancel.textContent = 'Cancel';
        cancel.addEventListener('click', () => dialog.close());
        const submit = document.createElement('button');
        submit.type = 'submit'; submit.className = 'cs-btn cs-btn-primary'; submit.textContent = accept;
        actions.append(cancel, submit); form.append(heading, body, actions); dialog.append(form);
        let result = null;
        form.addEventListener('submit', event => { event.preventDefault(); result = Object.fromEntries(new FormData(form)); dialog.close(); });
        dialog.addEventListener('close', () => { dialog.remove(); resolve(result); }, { once: true });
        document.body.append(dialog); dialog.showModal();
        if (typeof onOpen === 'function') onOpen(dialog, { close: () => dialog.close() });
    });
}
