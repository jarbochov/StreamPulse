// Shared Admin Token Unlock helper for remote/Docker/reverse-proxy OBS & System controls
(function() {
    if (window.StreamPulseAdminAuth) return;

    let activePrompt = null;

    function isAuthError(status, data) {
        if (status !== 403) return false;
        if (data && data.code === 'ADMIN_AUTH_REQUIRED') return true;
        return /loopback|admin token/i.test(String(data?.error || ''));
    }

    async function getStatus() {
        const res = await fetch('/api/auth/admin/status', { cache: 'no-store' });
        if (!res.ok) return { configured: false, authorized: false, obsAuthorized: false, method: 'none', allowPrivateLanObsControl: false };
        return await res.json();
    }

    async function login(token) {
        const res = await fetch('/api/auth/admin', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: String(token || '').trim() })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { status: res.status });
        }
        window.dispatchEvent(new CustomEvent('streampulse:admin-auth-changed', { detail: data }));
        return data;
    }

    async function logout() {
        await fetch('/api/auth/admin/logout', { method: 'POST' });
        const st = await getStatus().catch(() => ({ authorized: false, obsAuthorized: false, method: 'none' }));
        window.dispatchEvent(new CustomEvent('streampulse:admin-auth-changed', { detail: st }));
        return st;
    }

    function ensureModalStyles() {
        if (document.getElementById('sp-admin-auth-styles')) return;
        const style = document.createElement('style');
        style.id = 'sp-admin-auth-styles';
        style.textContent = `
            .sp-auth-backdrop { position: fixed; inset: 0; z-index: 9999; display: flex; align-items: center; justify-content: center; background: rgba(7, 10, 18, 0.72); backdrop-filter: blur(4px); padding: 16px; }
            .sp-auth-dialog { width: 100%; max-width: 440px; background: var(--bg-card, #161b22); color: var(--text, #e6edf3); border: 1px solid var(--border, #30363d); border-radius: 12px; box-shadow: 0 20px 50px rgba(0, 0, 0, 0.5); padding: 20px 22px; font-family: inherit; }
            .sp-auth-head { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; }
            .sp-auth-icon { width: 34px; height: 34px; border-radius: 8px; display: inline-flex; align-items: center; justify-content: center; background: color-mix(in srgb, var(--accent, #58a6ff) 14%, transparent); color: var(--accent, #58a6ff); flex: none; }
            .sp-auth-title { margin: 0; font-size: 1rem; font-weight: 700; }
            .sp-auth-desc { margin: 0 0 14px; font-size: 0.84rem; color: var(--text-muted, #8b949e); line-height: 1.5; }
            .sp-auth-field { display: flex; flex-direction: column; gap: 6px; margin-bottom: 12px; }
            .sp-auth-field label { font-size: 0.78rem; font-weight: 600; color: var(--text-muted, #8b949e); text-transform: uppercase; letter-spacing: 0.05em; }
            .sp-auth-field input { width: 100%; box-sizing: border-box; padding: 9px 11px; border-radius: 7px; border: 1px solid var(--border, #30363d); background: var(--bg-inset, #0d1117); color: var(--text, #e6edf3); font: inherit; font-size: 0.9rem; }
            .sp-auth-field input:focus { outline: 2px solid var(--accent, #58a6ff); outline-offset: 1px; }
            .sp-auth-error { margin: 0 0 12px; padding: 8px 10px; border-radius: 7px; font-size: 0.8rem; color: #f85149; background: rgba(248, 81, 73, 0.12); border: 1px solid rgba(248, 81, 73, 0.35); }
            .sp-auth-hint { margin: 0 0 14px; padding: 8px 10px; border-radius: 7px; font-size: 0.78rem; color: var(--text-muted, #8b949e); background: var(--bg-inset, #0d1117); border: 1px solid var(--border, #30363d); line-height: 1.45; }
            .sp-auth-actions { display: flex; justify-content: flex-end; gap: 8px; }
            .sp-auth-btn { padding: 8px 14px; border-radius: 7px; font: 600 0.84rem inherit; cursor: pointer; border: 1px solid var(--border, #30363d); background: var(--bg-raised, #21262d); color: var(--text, #e6edf3); }
            .sp-auth-btn-primary { background: var(--accent, #58a6ff); border-color: var(--accent, #58a6ff); color: #ffffff; }
            .sp-auth-btn:disabled { opacity: 0.6; cursor: wait; }
        `;
        document.head.appendChild(style);
    }

    function promptUnlock({ reason = '' } = {}) {
        if (activePrompt) return activePrompt;
        activePrompt = (async () => {
            ensureModalStyles();
            const status = await getStatus().catch(() => ({ configured: true }));
            return await new Promise(resolve => {
                const backdrop = document.createElement('div');
                backdrop.className = 'sp-auth-backdrop';
                backdrop.setAttribute('role', 'dialog');
                backdrop.setAttribute('aria-modal', 'true');
                backdrop.setAttribute('aria-labelledby', 'sp-auth-dialog-title');

                const descText = reason || 'Enter your StreamPulse Admin Token to authorize remote OBS studio and system controls in this browser.';
                const unconfiguredNote = status.configured
                    ? ''
                    : '<div class="sp-auth-hint">No <code>security.admin_token</code> is configured yet on this server. Add <code>"security": { "admin_token": "your-secret" }</code> to <code>config.json</code> (or set <code>STREAMPULSE_ADMIN_TOKEN</code>) and restart, then sign in here.</div>';

                backdrop.innerHTML = `
                    <form class="sp-auth-dialog">
                        <div class="sp-auth-head">
                            <span class="sp-auth-icon" aria-hidden="true">
                                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
                            </span>
                            <h3 id="sp-auth-dialog-title" class="sp-auth-title">Unlock Remote OBS &amp; Admin Controls</h3>
                        </div>
                        <p class="sp-auth-desc"></p>
                        ${unconfiguredNote}
                        <div class="sp-auth-field">
                            <label for="sp-auth-token-input">Admin Token</label>
                            <input id="sp-auth-token-input" type="password" autocomplete="current-password" placeholder="Paste admin_token from config.json" ${status.configured ? 'required' : ''}>
                        </div>
                        <div class="sp-auth-error" hidden></div>
                        <div class="sp-auth-actions">
                            <button type="button" class="sp-auth-btn" data-sp-auth-cancel>Cancel</button>
                            <button type="submit" class="sp-auth-btn sp-auth-btn-primary" ${status.configured ? '' : 'disabled'}>Unlock Browser</button>
                        </div>
                    </form>
                `;
                backdrop.querySelector('.sp-auth-desc').textContent = descText;
                document.body.appendChild(backdrop);

                const form = backdrop.querySelector('form');
                const input = backdrop.querySelector('#sp-auth-token-input');
                const errBox = backdrop.querySelector('.sp-auth-error');
                const submitBtn = backdrop.querySelector('button[type="submit"]');
                const close = ok => {
                    document.removeEventListener('keydown', onKey);
                    backdrop.remove();
                    resolve(ok);
                };
                const onKey = e => { if (e.key === 'Escape') close(false); };
                document.addEventListener('keydown', onKey);
                backdrop.addEventListener('click', e => { if (e.target === backdrop) close(false); });
                backdrop.querySelector('[data-sp-auth-cancel]')?.addEventListener('click', () => close(false));

                form.addEventListener('submit', async e => {
                    e.preventDefault();
                    errBox.hidden = true;
                    const token = String(input.value || '').trim();
                    if (!token) {
                        errBox.textContent = 'Enter your admin token.';
                        errBox.hidden = false;
                        return;
                    }
                    submitBtn.disabled = true;
                    submitBtn.textContent = 'Unlocking…';
                    try {
                        await login(token);
                        close(true);
                    } catch (err) {
                        errBox.textContent = err.message || 'Authentication failed.';
                        errBox.hidden = false;
                        submitBtn.disabled = false;
                        submitBtn.textContent = 'Unlock Browser';
                        input.select();
                    }
                });

                setTimeout(() => input?.focus(), 0);
            });
        })().finally(() => {
            activePrompt = null;
        });
        return activePrompt;
    }

    async function fetchWithAuthRetry(url, opts = {}) {
        let res = await fetch(url, opts);
        if (res.status === 403) {
            const clone = res.clone();
            const data = await clone.json().catch(() => ({}));
            if (isAuthError(res.status, data)) {
                const unlocked = await promptUnlock({ reason: data.error });
                if (unlocked) {
                    res = await fetch(url, opts);
                }
            }
        }
        return res;
    }

    window.StreamPulseAdminAuth = {
        isAuthError,
        getStatus,
        login,
        logout,
        promptUnlock,
        fetchWithAuthRetry
    };
})();
