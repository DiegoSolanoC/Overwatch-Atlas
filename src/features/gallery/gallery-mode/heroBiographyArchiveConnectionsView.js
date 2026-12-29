/**
 * Render bio-archive connections in the Gallery connections panel (read-only).
 */

import { normalizeBioBiographyCategory } from './bioBiographyCategories.js';
import { refreshGalleryConnectionPortraitLooks } from './heroBiographyConnectionPortraitLooks.js';

function isAtlasGalleryOpen() {
    return !!document.getElementById('atlasGalleryHost');
}

const INTEL_CONN_CHIP_SELECTOR =
    'button.event-slide-filter-token-chip[data-hero-open], '
    + 'button.event-slide-filter-token-chip[data-faction-open], '
    + 'button.event-slide-filter-token-chip[data-npc-open], '
    + 'img.event-slide-filter-token-img--clickable-hero[data-hero-open], '
    + 'img.event-slide-filter-token-img--clickable-faction[data-faction-open], '
    + 'img.event-slide-filter-token-img--clickable-npc[data-npc-open]';

/**
 * @param {Element} el
 * @returns {{ kind: 'heroes'|'factions'|'npcs', name: string } | null}
 */
function intelTargetFromConnectionChip(el) {
    if (el.hasAttribute('data-hero-open')) {
        const name = decodeURIComponent(el.getAttribute('data-hero-open') || '').trim();
        return name ? { kind: 'heroes', name } : null;
    }
    if (el.hasAttribute('data-faction-open')) {
        const name = decodeURIComponent(el.getAttribute('data-faction-open') || '').trim();
        return name ? { kind: 'factions', name } : null;
    }
    if (el.hasAttribute('data-npc-open')) {
        const name = decodeURIComponent(el.getAttribute('data-npc-open') || '').trim();
        return name ? { kind: 'npcs', name } : null;
    }
    return null;
}

/**
 * @param {Element} el
 */
function openIntelPageFromConnectionChip(el) {
    const target = intelTargetFromConnectionChip(el);
    if (!target) return;
    void import('./openBioEntityInGallery.js').then((mod) => {
        void mod.focusBioEntityInOpenGallery(target.kind, target.name);
    });
}

/**
 * Intel-mode connection chips open that entity's Intel page.
 * Capture runs before the shared archive-slide chip handler.
 * @param {HTMLElement} container
 */
function wireIntelConnectionChipNav(container) {
    if (!container || container.dataset.intelConnChipNav === '1') return;
    container.dataset.intelConnChipNav = '1';

    container.addEventListener('click', (e) => {
        if (!isAtlasGalleryOpen()) return;
        const el = e.target instanceof Element ? e.target.closest(INTEL_CONN_CHIP_SELECTOR) : null;
        if (!el || !container.contains(el)) return;
        e.preventDefault();
        e.stopPropagation();
        openIntelPageFromConnectionChip(el);
    }, true);

    container.addEventListener('keydown', (e) => {
        if (!isAtlasGalleryOpen()) return;
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const t = e.target;
        if (!(t instanceof Element) || !container.contains(t)) return;
        if (!t.matches(INTEL_CONN_CHIP_SELECTOR)) return;
        e.preventDefault();
        e.stopPropagation();
        openIntelPageFromConnectionChip(t);
    }, true);
}

/**
 * @param {import('./bioBiographyCategories.js').BioBiographyArchiveCategory} category
 * @param {object | null} entry
 * @returns {string}
 */
export function buildHeroBiographyConnectionsHtml(entry, category = 'heroes') {
    const createHtml =
        typeof window !== 'undefined' && window.__SlideBioConnections?.createBioConnectionsSlideHtml;
    if (!createHtml || !entry) return '';
    const arch = normalizeBioBiographyCategory(category);
    if (arch === 'locations') return '';
    return createHtml(entry, arch) || '';
}

/**
 * @param {HTMLElement} container
 * @param {object | null} entry
 * @param {import('./bioBiographyCategories.js').BioBiographyArchiveCategory} [category]
 */
export function renderHeroBiographyConnectionsView(container, entry, category = 'heroes') {
    if (!container) return;

    const inner = buildHeroBiographyConnectionsHtml(entry, category);
    if (!inner) {
        container.replaceChildren();
        return;
    }

    const wrap = document.createElement('div');
    wrap.className = 'event-slide-bio-connections gallery-mode__archive-connections-inner';
    wrap.innerHTML = inner;
    container.replaceChildren(wrap);

    const wire = window.__SlideBioConnections?.wireStoryFilterSectionBioArchiveNav;
    if (typeof wire === 'function') wire(container);
    wireIntelConnectionChipNav(container);

    const paintBg = window.__BioChipPortraitBackground?.paintBioChipPortraitBackgrounds;
    if (typeof paintBg === 'function') void paintBg(container);

    void refreshGalleryConnectionPortraitLooks();
}

/**
 * @param {HTMLElement | null} container
 */
export function clearHeroBiographyConnectionsView(container) {
    container?.replaceChildren();
}
