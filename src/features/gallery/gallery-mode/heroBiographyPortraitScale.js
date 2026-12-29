/**
 * Gallery hero portrait scale — Dialogue Theater style.
 *
 * Theater keeps proportions consistent by using matching canvas files + one
 * uniform stage scale (no per-hero opaque-bbox "normalize to Ana"). Gallery
 * does the same: CSS stage scale only, with optional authored manifest
 * multipliers (`heroBioPortraitScales`) when a specific hero needs a nudge.
 */

import { fetchPlatformManifest } from './loadHeroBiosLooks.js';

/** @type {Record<string, number> | null} */
let manifestPortraitScales = null;

const TITLE_CLEARANCE_PX = 6;
const MIN_TITLE_FIT = 0.48;
/** Lift the shared fit back toward the original stage size after clearance. */
const TITLE_FIT_BOOST = 1.16;
/**
 * Shared head line for Intel portraits. Heroic canvases match, and the
 * highest figures start about 1% down the image. Using that same line keeps
 * every hero the same size while still clearing the signature.
 */
const SHARED_HEAD_TOP_RATIO = 0.01;

/** Shared Intel portrait fit so every hero keeps the same stage size. */
let sharedTitleFit = 1;
let sharedClearanceBottom = 0;
let sharedViewportKey = '';

async function getManifestPortraitScale(heroFilterKey) {
    if (!manifestPortraitScales) {
        try {
            const manifest = await fetchPlatformManifest();
            const raw = manifest?.heroBioPortraitScales;
            manifestPortraitScales =
                raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
        } catch {
            manifestPortraitScales = {};
        }
    }
    const key = String(heroFilterKey || '').trim();
    const v = manifestPortraitScales[key];
    return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 1;
}

/**
 * @param {HTMLImageElement} img
 * @param {number} scale
 */
function applyPortraitLayoutScale(img, scale) {
    const clamped = Number.isFinite(scale) && scale > 0 ? scale : 1;
    img.style.transform = '';
    img.style.transformOrigin = '';
    img.style.height = '';
    img.style.width = '';
    img.style.maxHeight = '';
    img.style.maxWidth = '';
    img.style.objectFit = '';
    img.style.objectPosition = '';
    img.style.setProperty('--hero-bio-portrait-scale', String(clamped));
}

/** No-op — reference preload was only needed for opaque-bbox normalization. */
export function preloadHeroBiographyPortraitReference() {}

/**
 * @param {HTMLImageElement} img
 * @param {string} heroFilterKey
 */
export async function applyHeroBiographyPortraitScale(img, heroFilterKey) {
    if (!img) return;
    const manifestMul = await getManifestPortraitScale(heroFilterKey);
    applyPortraitLayoutScale(img, manifestMul);
    scheduleHeroBiographyPortraitTitleFit(img);
}

/**
 * @param {HTMLImageElement | null | undefined} img
 */
export function resetHeroBiographyPortraitScale(img) {
    if (!img) return;
    img.style.transform = '';
    img.style.transformOrigin = '';
    img.style.height = '';
    img.style.width = '';
    img.style.maxHeight = '';
    img.style.maxWidth = '';
    img.style.objectFit = '';
    img.style.objectPosition = '';
    img.style.setProperty('--hero-bio-portrait-scale', '1');
    img.style.setProperty('--hero-bio-title-fit', sharedTitleFit.toFixed(3));
}

function currentViewportKey() {
    return `${window.innerWidth}x${window.innerHeight}`;
}

function syncSharedViewport() {
    const key = currentViewportKey();
    if (key === sharedViewportKey) return;
    sharedViewportKey = key;
    sharedTitleFit = 1;
    sharedClearanceBottom = 0;
}

/**
 * @param {HTMLImageElement} img
 * @param {number} fit
 */
function applySharedTitleFit(img, fit) {
    const next = Math.max(MIN_TITLE_FIT, Math.min(1, fit));
    img.style.setProperty('--hero-bio-title-fit', next.toFixed(3));
}

/**
 * Lowest painted edge of the Intel title, including stamps and effect copies.
 * @param {HTMLElement} titleEl
 * @returns {number}
 */
function measureSignatureBottom(titleEl) {
    let bottom = titleEl.getBoundingClientRect().bottom;
    titleEl.querySelectorAll(
        '.hero-signature__stamp, .hero-signature__stamp-stroke, .hero-signature__phantom, .hero-signature__ghost',
    ).forEach((node) => {
        if (!(node instanceof HTMLElement)) return;
        const box = node.getBoundingClientRect();
        if (box.width > 0 && box.height > 0) bottom = Math.max(bottom, box.bottom);
    });
    return bottom;
}

/**
 * Shared clearance under the Intel title. Uses the tallest signature seen in
 * this viewport so every hero keeps the same portrait size.
 * @param {HTMLElement} titleEl
 * @returns {number}
 */
function measureSharedClearance(titleEl) {
    const next = measureSignatureBottom(titleEl) + TITLE_CLEARANCE_PX;
    sharedClearanceBottom = Math.max(sharedClearanceBottom, next);
    return sharedClearanceBottom;
}

/**
 * Measure the portrait at full stage size, independent of the current fit.
 * @param {HTMLImageElement} img
 * @returns {DOMRect}
 */
function measurePortraitBoxAtFullFit(img) {
    const previousFit = img.style.getPropertyValue('--hero-bio-title-fit') || '1';
    img.style.setProperty('--hero-bio-title-fit', '1');
    void img.offsetWidth;
    const box = img.getBoundingClientRect();
    img.style.setProperty('--hero-bio-title-fit', previousFit);
    return box;
}

/**
 * Fit every hero render to one shared size that clears the Intel signatures.
 * @param {HTMLImageElement | null | undefined} img
 * @param {HTMLElement | null | undefined} [titleEl]
 * @returns {boolean}
 */
export function fitHeroBiographyPortraitBelowTitle(img, titleEl = document.querySelector('.gallery-mode__hero-title')) {
    if (!(img instanceof HTMLImageElement) || !img.naturalWidth || !img.naturalHeight) return false;
    const portrait = img.closest('.gallery-mode__portrait');
    if (!(portrait instanceof HTMLElement) || portrait.classList.contains('gallery-mode__portrait--faction')) return false;
    if (!(titleEl instanceof HTMLElement) || titleEl.classList.contains('is-signature-pending')) return false;
    if (!portrait.classList.contains('is-visible')) return false;

    syncSharedViewport();
    portrait.classList.add('is-title-fit-pending');
    const previousTransition = img.style.transition;
    img.style.transition = 'none';
    const imgBox = measurePortraitBoxAtFullFit(img);
    if (imgBox.height < 2) {
        img.style.transition = previousTransition;
        return false;
    }
    const clearance = measureSharedClearance(titleEl);
    const riseAtFull = imgBox.height * (1 - SHARED_HEAD_TOP_RATIO);
    const headYAtFull = imgBox.bottom - riseAtFull;
    const allowed = imgBox.bottom - clearance;
    let needed = 1;
    if (riseAtFull > 1 && allowed > 1 && headYAtFull < clearance) {
        needed = Math.max(MIN_TITLE_FIT, Math.min(1, allowed / riseAtFull));
    }
    needed = Math.min(1, needed * TITLE_FIT_BOOST);
    sharedTitleFit = Math.min(sharedTitleFit, needed);
    applySharedTitleFit(img, sharedTitleFit);
    img.style.transition = previousTransition;
    portrait.classList.remove('is-title-fit-pending');
    return true;
}

/**
 * Apply the shared fit once the signature is ready. Keep the portrait hidden
 * until that size is in place.
 * @param {HTMLImageElement | null | undefined} img
 * @param {HTMLElement | null | undefined} [titleEl]
 */
export function scheduleHeroBiographyPortraitTitleFit(img, titleEl) {
    if (fitHeroBiographyPortraitBelowTitle(img, titleEl)) return;
    requestAnimationFrame(() => {
        if (fitHeroBiographyPortraitBelowTitle(img, titleEl)) return;
        requestAnimationFrame(() => {
            fitHeroBiographyPortraitBelowTitle(img, titleEl);
        });
    });
}

export function clearHeroBiographyPortraitScaleCache() {
    manifestPortraitScales = null;
    sharedTitleFit = 1;
    sharedClearanceBottom = 0;
    sharedViewportKey = '';
}
