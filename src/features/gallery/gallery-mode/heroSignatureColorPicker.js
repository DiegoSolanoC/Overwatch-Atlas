/**
 * Atlas-styled HSB color control for the hero signature editor.
 */

import { hexToHsb, hsbToHex, normalizeHexColor } from './heroSignatureColor.js';

/**
 * @param {{
 *   field: string,
 *   label: string,
 *   value?: string,
 *   defaultValue?: string,
 * }} opts
 * @returns {HTMLElement}
 */
export function buildHeroSignatureColorField(opts) {
    const wrap = document.createElement('div');
    wrap.className = 'hero-signature-editor__field hero-signature-color';
    wrap.dataset.colorField = opts.field;
    wrap.dataset.defaultColor = normalizeHexColor(opts.defaultValue || '#f5f5f5');
    wrap.innerHTML = `
        <span>${opts.label}</span>
        <div class="hero-signature-color__top">
            <span class="hero-signature-color__swatch" aria-hidden="true"></span>
            <input class="hero-signature-color__hex" type="text" maxlength="7" spellcheck="false" aria-label="${opts.label} hex" />
            <button type="button" class="hero-signature-editor__reset" data-reset-color="${opts.field}">Reset</button>
        </div>
        <div class="hero-signature-color__hsb">
            <div class="hero-signature-color__slider">
                <span>Hue <em data-hsb-value="h">0</em></span>
                <input type="range" min="0" max="360" step="1" data-hsb="h" />
                <button type="button" class="hero-signature-editor__reset" data-reset-hsb="h">Reset</button>
            </div>
            <div class="hero-signature-color__slider">
                <span>Saturation <em data-hsb-value="s">0</em></span>
                <input type="range" min="0" max="100" step="1" data-hsb="s" />
                <button type="button" class="hero-signature-editor__reset" data-reset-hsb="s">Reset</button>
            </div>
            <div class="hero-signature-color__slider">
                <span>Brightness <em data-hsb-value="b">0</em></span>
                <input type="range" min="0" max="100" step="1" data-hsb="b" />
                <button type="button" class="hero-signature-editor__reset" data-reset-hsb="b">Reset</button>
            </div>
        </div>
    `;
    syncHeroSignatureColorField(wrap, opts.value || wrap.dataset.defaultColor);
    return wrap;
}

/**
 * @param {HTMLElement} wrap
 * @param {string} hex
 */
export function syncHeroSignatureColorField(wrap, hex) {
    if (!(wrap instanceof HTMLElement)) return;
    const next = normalizeHexColor(hex);
    const hsb = hexToHsb(next);
    const keptHue = Number(wrap.dataset.hue);
    if ((hsb.s === 0 || hsb.b === 0) && Number.isFinite(keptHue)) {
        hsb.h = keptHue;
    }
    wrap.dataset.hue = String(hsb.h);
    paintHeroSignatureColorField(wrap, next, hsb, true);
}

/**
 * @param {EventTarget | null} target
 * @returns {{ field: string, value: string } | null}
 */
export function readHeroSignatureColorReset(target) {
    if (!(target instanceof Element)) return null;
    const btn = target.closest('[data-reset-color], [data-reset-hsb]');
    if (!(btn instanceof HTMLElement)) return null;
    const wrap = btn.closest('[data-color-field]');
    if (!(wrap instanceof HTMLElement)) return null;
    const field = wrap.dataset.colorField;
    if (!field) return null;
    const fallback = normalizeHexColor(wrap.dataset.defaultColor || '#f5f5f5');
    if (btn.dataset.resetColor) {
        syncHeroSignatureColorField(wrap, fallback);
        return { field, value: fallback };
    }
    const channel = btn.dataset.resetHsb;
    if (channel !== 'h' && channel !== 's' && channel !== 'b') return null;
    const current = hexToHsb(normalizeHexColor(wrap.querySelector('.hero-signature-color__hex')?.value || fallback));
    const base = hexToHsb(fallback);
    current[channel] = base[channel];
    const hex = hsbToHex(current.h, current.s, current.b);
    wrap.dataset.hue = String(current.h);
    syncHeroSignatureColorField(wrap, hex);
    return { field, value: hex };
}

/**
 * @param {HTMLElement} wrap
 * @param {string} hex
 * @param {{ h: number, s: number, b: number }} hsb
 * @param {boolean} writeSliders
 */
function paintHeroSignatureColorField(wrap, hex, hsb, writeSliders) {
    const swatch = wrap.querySelector('.hero-signature-color__swatch');
    const hexInput = wrap.querySelector('.hero-signature-color__hex');
    if (swatch instanceof HTMLElement) swatch.style.background = hex;
    if (hexInput instanceof HTMLInputElement && hexInput !== document.activeElement) {
        hexInput.value = hex.toUpperCase();
    }
    if (writeSliders) {
        wrap.querySelectorAll('[data-hsb]').forEach((input) => {
            if (!(input instanceof HTMLInputElement)) return;
            const key = input.dataset.hsb;
            if (key === 'h' || key === 's' || key === 'b') input.value = String(hsb[key]);
        });
    }
    wrap.querySelectorAll('[data-hsb-value]').forEach((el) => {
        const key = el.getAttribute('data-hsb-value');
        if (key === 'h' || key === 's' || key === 'b') {
            el.textContent = key === 'h' ? `${hsb[key]}°` : `${hsb[key]}%`;
        }
    });
    paintHsbTracks(wrap, hsb);
}

/**
 * @param {EventTarget | null} target
 * @returns {{ field: string, value: string } | null}
 */
export function readHeroSignatureColorEvent(target) {
    if (!(target instanceof Element)) return null;
    const wrap = target.closest('[data-color-field]');
    if (!(wrap instanceof HTMLElement)) return null;
    const field = wrap.dataset.colorField;
    if (!field) return null;

    if (target instanceof HTMLInputElement && target.classList.contains('hero-signature-color__hex')) {
        const hex = normalizeHexColor(target.value, '');
        if (!hex) return null;
        syncHeroSignatureColorField(wrap, hex);
        return { field, value: hex };
    }

    if (target instanceof HTMLInputElement && target.dataset.hsb) {
        const h = Number(wrap.querySelector('[data-hsb="h"]')?.value || 0);
        const s = Number(wrap.querySelector('[data-hsb="s"]')?.value || 0);
        const b = Number(wrap.querySelector('[data-hsb="b"]')?.value || 0);
        const hex = hsbToHex(h, s, b);
        wrap.dataset.hue = String(h);
        paintHeroSignatureColorField(wrap, hex, { h, s, b }, false);
        return { field, value: hex };
    }

    return null;
}

/**
 * @param {HTMLElement} wrap
 * @param {{ h: number, s: number, b: number }} hsb
 */
function paintHsbTracks(wrap, hsb) {
    const hue = wrap.querySelector('[data-hsb="h"]');
    const sat = wrap.querySelector('[data-hsb="s"]');
    const bri = wrap.querySelector('[data-hsb="b"]');
    if (hue instanceof HTMLElement) {
        hue.style.background = 'linear-gradient(90deg, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)';
    }
    if (sat instanceof HTMLElement) {
        const left = hsbToHex(hsb.h, 0, Math.max(hsb.b, 18));
        const right = hsbToHex(hsb.h, 100, Math.max(hsb.b, 18));
        sat.style.background = `linear-gradient(90deg, ${left}, ${right})`;
    }
    if (bri instanceof HTMLElement) {
        const right = hsbToHex(hsb.h, hsb.s, 100);
        bri.style.background = `linear-gradient(90deg, #000, ${right})`;
    }
}
