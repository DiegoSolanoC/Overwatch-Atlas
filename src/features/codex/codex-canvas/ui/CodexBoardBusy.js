/** Shared Codex board busy chip for mode switches and viewport settle. */
import { s } from '../core/canvasSession.js';

/**
 * @param {boolean} busy
 * @param {string} [label]
 */
export function setCodexBoardBusy(busy, label = '') {
    if (!s.root) return;
    let el = s.root.querySelector('.codex-mode-switch-busy');
    if (busy) {
        if (!el) {
            el = document.createElement('div');
            el.className = 'codex-mode-switch-busy';
            el.setAttribute('role', 'status');
            el.setAttribute('aria-live', 'polite');
            const spinner = document.createElement('span');
            spinner.className = 'codex-mode-switch-busy__spinner';
            spinner.setAttribute('aria-hidden', 'true');
            const text = document.createElement('span');
            text.className = 'codex-mode-switch-busy__label';
            el.appendChild(spinner);
            el.appendChild(text);
            s.root.appendChild(el);
        }
        const text = el.querySelector('.codex-mode-switch-busy__label');
        if (text) text.textContent = label;
        el.hidden = false;
        s.root.classList.add('codex--mode-switching');
        s.root.setAttribute('aria-busy', 'true');
        return;
    }
    if (el) el.hidden = true;
    s.root.classList.remove('codex--mode-switching');
    s.root.removeAttribute('aria-busy');
}
