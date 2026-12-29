/**
 * Dialogue Theater dock strip — filtered conversations/chatters as pagination thumbs.
 *
 * Character select: dock shows chatters for one role at a time (Tank / Damage / Support).
 * Dialogue list with 1–2 characters: dock shows the curated interactions.
 * Dialogue list with no characters: keep the story timeline in the dock.
 *
 * Events stay lightweight (id/name only); scene + character renders hydrate lazily
 * for the visible page so filter refreshes stay cheap.
 */

import {
    sceneImageUrl,
    loadDialogueTheaterAssets,
    getCachedDialogueTheaterAssets,
} from '../data/loadDialogueTheaterAssets.js';
import { dialogueTheaterDataService } from '../data/DialogueTheaterDataService.js';
import {
    getConversationIdleRenderPair,
    usesSoloSpeakerPreview,
} from '../dialogue-theater-stage/dialogueTheaterRenderHelpers.js';
import { isChatterEntry } from '../data/dialogueTheaterEntryType.js';
import { openDialogueTheaterInfoPanel } from '../dialogue-theater-info-panel/DialogueTheaterInfoPanel.js';
import { refreshDockTimelinePagination } from '../../system-interface/interface-bottom-dock/refreshDockTimelinePagination.js?v=dt11';
import { alignTheaterRenderSlot } from '../dialogue-theater-stage/alignTheaterRenderSlot.js';
import {
    buildHeroBiographyRoleGroups,
    HERO_BIOGRAPHY_SUBROLE_ROWS,
} from '../../gallery/gallery-mode/heroBiographyRoleLayout.js';
import { HERO_ROLE_ICON_BASE, heroRoleColor } from '../../shared/hero-role-select/heroRoleIcons.js';
import { resolveManifestHeroId } from '../../system-interface/interface-filter-menu/buttons/filterKeyMapping.js';

export const DIALOGUE_THEATER_DOCK_KIND = 'dialogue-theater';

/** @typedef {'' | 'active' | 'removed'} DialogueTheaterDockStatusFilter */
/** @typedef {'' | 'Overwatch' | 'Classic'} DialogueTheaterDockEraPairFilter */

/** @type {DialogueTheaterDockStatusFilter} */
let dockStatusFilter = '';

/** @type {DialogueTheaterDockEraPairFilter} */
let dockEraPairFilter = '';

/** @type {string} */
let dockFilterOptionId = 'theater-role-all';

/** @type {'All' | 'Tank' | 'Damage' | 'Support'} */
let dockRoleFilter = 'All';

/** @type {Record<'Tank' | 'Damage' | 'Support', string[]>} */
let heroIdsByRole = { Tank: [], Damage: [], Support: [] };

/** @type {boolean} */
let roleMapReady = false;

const ERAS_ICON_BASE = 'src/assets/images/Icons/Eras%20Icons/';
const THEATER_ROLE_ORDER = Object.freeze(['Tank', 'Damage', 'Support']);

/**
 * Theater dock Eras menu — All / Overwatch / Classic / Active / Removed.
 * @type {readonly {
 *   id: string,
 *   label: string,
 *   iconPath: string,
 *   labelColor: string,
 *   status: DialogueTheaterDockStatusFilter,
 *   eraPair: DialogueTheaterDockEraPairFilter,
 * }[]}
 */
export const DIALOGUE_THEATER_DOCK_STATUS_OPTIONS = Object.freeze([
    {
        id: 'theater-all',
        label: 'All Entries',
        iconPath: `${ERAS_ICON_BASE}The%20Complete%20Timeline.png`,
        labelColor: '#f0f0f0',
        status: '',
        eraPair: '',
    },
    {
        id: 'theater-overwatch',
        label: 'Overwatch',
        iconPath: `${ERAS_ICON_BASE}The%20Golden%20Age.png`,
        labelColor: '#ff9800',
        status: '',
        eraPair: 'Overwatch',
    },
    {
        id: 'theater-classic',
        label: 'Classic',
        iconPath: `${ERAS_ICON_BASE}Classic.png`,
        labelColor: '#42a5f5',
        status: '',
        eraPair: 'Classic',
    },
    {
        id: 'theater-active',
        label: 'Active',
        iconPath: `${ERAS_ICON_BASE}Active.png`,
        labelColor: '#4caf50',
        status: 'active',
        eraPair: '',
    },
    {
        id: 'theater-removed',
        label: 'Removed',
        iconPath: `${ERAS_ICON_BASE}Removed.png`,
        labelColor: '#e53935',
        status: 'removed',
        eraPair: '',
    },
]);

/**
 * Theater character-select Eras menu — one role at a time.
 * @type {readonly {
 *   id: string,
 *   label: string,
 *   iconPath: string,
 *   labelColor: string,
 *   role: 'All' | 'Tank' | 'Damage' | 'Support',
 * }[]}
 */
export const DIALOGUE_THEATER_DOCK_ROLE_OPTIONS = Object.freeze([
    {
        id: 'theater-role-all',
        label: 'All',
        iconPath: `${ERAS_ICON_BASE}The%20Complete%20Timeline.png`,
        labelColor: '#f0f0f0',
        role: 'All',
    },
    {
        id: 'theater-role-tank',
        label: 'Tank',
        iconPath: `${HERO_ROLE_ICON_BASE}Tank.png`,
        labelColor: heroRoleColor('Tank'),
        role: 'Tank',
    },
    {
        id: 'theater-role-damage',
        label: 'Damage',
        iconPath: `${HERO_ROLE_ICON_BASE}Damage.png`,
        labelColor: heroRoleColor('Damage'),
        role: 'Damage',
    },
    {
        id: 'theater-role-support',
        label: 'Support',
        iconPath: `${HERO_ROLE_ICON_BASE}Support.png`,
        labelColor: heroRoleColor('Support'),
        role: 'Support',
    },
]);


/** @type {import('../data/loadDialogueTheaterAssets.js').DialogueTheaterAssets|null} */
let dockAssets = null;

/** @type {object[]|null} */
let cachedDockEvents = null;

/** @type {ReturnType<typeof setTimeout>|null} */
let dockRefreshTimer = null;

/** @type {Promise<void>|null} */
let dockAssetsRepaintWait = null;

/** @type {boolean} */
let dockAssetsLoadAttempted = false;

/**
 * Renders catalog for dock thumbs. Prefer this module's dockAssets, then the
 * shared Theater asset cache loaded by the list/stage.
 * @returns {Record<string, string[]>|null}
 */
function getDockRendersMap() {
    const fromDock = dockAssets?.renders;
    if (fromDock && Object.keys(fromDock).length) return fromDock;
    const cached = getCachedDialogueTheaterAssets();
    const fromCache = cached?.renders;
    if (fromCache && Object.keys(fromCache).length) {
        dockAssets = cached;
        return fromCache;
    }
    if (dockAssetsLoadAttempted) return fromDock || fromCache || {};
    return null;
}

function requestDockRendersThenRepaint() {
    if (dockAssetsRepaintWait) return;
    dockAssetsRepaintWait = ensureDialogueTheaterDockAssets()
        .then((assets) => {
            visualCache.clear();
            invalidateDialogueTheaterDockEventsCache();
            const hasRenders = !!(assets?.renders && Object.keys(assets.renders).length);
            if (hasRenders && isDialogueTheaterModeMounted()) {
                refreshDockTimelinePagination();
            }
        })
        .finally(() => {
            dockAssetsRepaintWait = null;
        });
}

/**
 * @typedef {{
 *   image: string,
 *   imagePath: string,
 *   _dialogueTheaterScene: string,
 *   _dialogueTheaterLeft: string,
 *   _dialogueTheaterRight: string,
 *   _dialogueTheaterSolo: boolean,
 * }} DialogueTheaterDockVisuals
 */

/** @type {Map<string, DialogueTheaterDockVisuals>} */
const visualCache = new Map();


/**
 * Theater mode UI is mounted (list host present). Globe chrome stays hidden.
 * @returns {boolean}
 */
export function isDialogueTheaterModeMounted() {
    return (
        document.body.classList.contains('dialogue-theater-mode-active')
        && !!document.getElementById('dialogueTheaterListHost')
    );
}

/**
 * True when the dock should show theater entries instead of the story timeline.
 * @returns {boolean}
 */
export function isDialogueTheaterDockActive() {
    if (!isDialogueTheaterModeMounted()) return false;
    const probe =
        typeof window !== 'undefined'
            ? window.__isDialogueTheaterDockEntryStripActive
            : null;
    if (typeof probe === 'function') return !!probe();
    return false;
}

/**
 * Character-select chatter dock — Eras menu shows role icons.
 * @returns {boolean}
 */
export function isDialogueTheaterChatterDockActive() {
    if (!isDialogueTheaterModeMounted()) return false;
    const probe =
        typeof window !== 'undefined'
            ? window.__isDialogueTheaterChatterDockActive
            : null;
    if (typeof probe === 'function') return !!probe();
    return false;
}

/**
 * @returns {typeof DIALOGUE_THEATER_DOCK_STATUS_OPTIONS | typeof DIALOGUE_THEATER_DOCK_ROLE_OPTIONS}
 */
export function getDialogueTheaterDockMenuOptions() {
    return isDialogueTheaterChatterDockActive()
        ? DIALOGUE_THEATER_DOCK_ROLE_OPTIONS
        : DIALOGUE_THEATER_DOCK_STATUS_OPTIONS;
}

/**
 * @returns {'All' | 'Tank' | 'Damage' | 'Support'}
 */
export function getDialogueTheaterDockRoleFilter() {
    return dockRoleFilter;
}

/**
 * @param {'All' | 'Tank' | 'Damage' | 'Support' | string} [role]
 * @returns {string[]}
 */
export function getDialogueTheaterDockHeroIdsForRole(role = dockRoleFilter) {
    if (!role || role === 'All') {
        return THEATER_ROLE_ORDER.flatMap((key) => heroIdsByRole[key] || []);
    }
    const key = THEATER_ROLE_ORDER.includes(role) ? role : dockRoleFilter;
    if (!key || key === 'All') {
        return THEATER_ROLE_ORDER.flatMap((entry) => heroIdsByRole[entry] || []);
    }
    return heroIdsByRole[key] || [];
}

export function isDialogueTheaterDockRoleMapReady() {
    return roleMapReady;
}

/**
 * @returns {DialogueTheaterDockStatusFilter}
 */
export function getDialogueTheaterDockStatusFilter() {
    return dockStatusFilter;
}

/**
 * @returns {DialogueTheaterDockEraPairFilter}
 */
export function getDialogueTheaterDockEraPairFilter() {
    return dockEraPairFilter;
}

/**
 * @param {string | null | undefined} optionId
 */
export function getDialogueTheaterDockStatusOption(optionId) {
    const id = String(optionId || '').trim();
    const options = getDialogueTheaterDockMenuOptions();
    if (id === 'theater-both') {
        return options[0];
    }
    return options.find((o) => o.id === id) || options[0];
}

/**
 * @param {DialogueTheaterDockStatusFilter} status
 */
export function setDialogueTheaterDockStatusFilter(status) {
    const next = status === 'active' || status === 'removed' ? status : '';
    const optionId =
        next === 'active' ? 'theater-active'
            : next === 'removed' ? 'theater-removed'
                : 'theater-all';
    setDialogueTheaterDockStatusFromOptionId(optionId);
}

/**
 * @param {string} optionId
 */
export function setDialogueTheaterDockStatusFromOptionId(optionId) {
    const id = String(optionId || '').trim();
    const roleOpt = DIALOGUE_THEATER_DOCK_ROLE_OPTIONS.find((o) => o.id === id);
    if (roleOpt) {
        if (dockRoleFilter === roleOpt.role && dockFilterOptionId === roleOpt.id) return;
        dockRoleFilter = roleOpt.role;
        dockFilterOptionId = roleOpt.id;
        invalidateDialogueTheaterDockEventsCache();
        return;
    }

    const opt =
        DIALOGUE_THEATER_DOCK_STATUS_OPTIONS.find((o) => o.id === id)
        || DIALOGUE_THEATER_DOCK_STATUS_OPTIONS[0];
    const nextId = opt.id;
    const nextStatus = opt.status;
    const nextEra = opt.eraPair;
    if (
        nextId === dockFilterOptionId
        && nextStatus === dockStatusFilter
        && nextEra === dockEraPairFilter
    ) {
        return;
    }
    dockFilterOptionId = nextId;
    dockStatusFilter = nextStatus;
    dockEraPairFilter = nextEra;
    invalidateDialogueTheaterDockEventsCache();
}

/**
 * Keep Eras-menu ids aligned with chatter dock vs dialogue-list dock.
 */
export function syncDialogueTheaterDockFilterForView() {
    if (isDialogueTheaterChatterDockActive()) {
        const roleOpt =
            DIALOGUE_THEATER_DOCK_ROLE_OPTIONS.find((o) => o.role === dockRoleFilter)
            || DIALOGUE_THEATER_DOCK_ROLE_OPTIONS[0];
        if (dockFilterOptionId !== roleOpt.id) {
            dockFilterOptionId = roleOpt.id;
            invalidateDialogueTheaterDockEventsCache();
        }
        return;
    }
    if (DIALOGUE_THEATER_DOCK_ROLE_OPTIONS.some((o) => o.id === dockFilterOptionId)) {
        dockFilterOptionId = 'theater-all';
        dockStatusFilter = '';
        dockEraPairFilter = '';
        invalidateDialogueTheaterDockEventsCache();
    }
}

/**
 * Active Eras-menu option id for the current theater dock filter.
 * @returns {string}
 */
export function getDialogueTheaterDockStatusOptionId() {
    if (isDialogueTheaterChatterDockActive()) {
        const roleOpt =
            DIALOGUE_THEATER_DOCK_ROLE_OPTIONS.find((o) => o.role === dockRoleFilter)
            || DIALOGUE_THEATER_DOCK_ROLE_OPTIONS[0];
        return roleOpt.id;
    }
    if (DIALOGUE_THEATER_DOCK_ROLE_OPTIONS.some((o) => o.id === dockFilterOptionId)) {
        return 'theater-all';
    }
    return dockFilterOptionId || 'theater-all';
}

/**
 * @param {unknown} event
 * @returns {boolean}
 */
export function isDialogueTheaterDockEvent(event) {
    return !!(event && typeof event === 'object' && event._atlasDockKind === DIALOGUE_THEATER_DOCK_KIND);
}

/**
 * @param {unknown} event
 * @returns {string}
 */
export function getDialogueTheaterConversationIdFromDockEvent(event) {
    if (!isDialogueTheaterDockEvent(event)) return '';
    return String(event._dialogueTheaterConversationId || event.id || '').trim();
}

/**
 * Lightweight stub — no scene/render resolution (that happens per visible thumb).
 * @param {import('../data/DialogueTheaterDataService.js').DialogueConversation} row
 * @param {number} index
 */
function conversationToDockEventStub(row, index) {
    const name = String(row?.name || 'Untitled').trim() || 'Untitled';
    const kindLabel = isChatterEntry(row) ? 'Chatter' : 'Dialogue';
    return {
        id: row.id,
        name,
        image: '',
        imagePath: '',
        description: `${kindLabel} · ${name}`,
        eraName: '',
        _atlasDockKind: DIALOGUE_THEATER_DOCK_KIND,
        _dialogueTheaterConversationId: row.id,
        _dialogueTheaterIndex: index,
        _dialogueTheaterStatus: row.status,
        _dialogueTheaterRole: isChatterEntry(row) ? resolveDockChatterRole(row) : '',
        _dialogueTheaterVisualReady: false,
        _dialogueTheaterScene: '',
        _dialogueTheaterLeft: '',
        _dialogueTheaterRight: '',
        _dialogueTheaterSolo: false,
    };
}

/**
 * @param {import('../data/DialogueTheaterDataService.js').DialogueConversation} row
 * @returns {'' | 'Tank' | 'Damage' | 'Support'}
 */
function resolveDockChatterRole(row) {
    const fs = typeof window !== 'undefined' ? window.FilterService : null;
    const heroes = Array.isArray(fs?.heroes) ? fs.heroes : [];
    const fromName = resolveManifestHeroId(row?.name, heroes);
    const lineHero = row?.lines?.find((line) => String(line?.hero || '').trim())?.hero;
    const heroId = fromName || resolveManifestHeroId(lineHero, heroes) || '';
    if (heroId) {
        for (const role of THEATER_ROLE_ORDER) {
            if ((heroIdsByRole[role] || []).includes(heroId)) return role;
        }
    }
    if (dockRoleFilter === 'Tank' || dockRoleFilter === 'Damage' || dockRoleFilter === 'Support') {
        return dockRoleFilter;
    }
    return '';
}

/**
 * @param {object|null|undefined} event
 * @returns {string}
 */
export function getDialogueTheaterDockRoleColorForEvent(event) {
    if (!isDialogueTheaterDockEvent(event)) return '';
    const role = String(event._dialogueTheaterRole || '').trim()
        || resolveDockChatterRole({
            name: event.name,
            lines: [],
        });
    return heroRoleColor(role);
}

/**
 * Role color line under the theater chatter dock slider.
 * @param {object[]|null|undefined} events
 * @param {number} eventsPerPage
 * @param {number} totalPages
 * @returns {string}
 */
export function buildDialogueTheaterChatterDockRoleStripe(events, eventsPerPage, totalPages) {
    const list = Array.isArray(events) ? events : [];
    const E = Math.max(1, Number(eventsPerPage) || 10);
    const T = Math.max(1, Number(totalPages) || 1);
    const N = list.length;
    const neutral = 'rgba(255, 255, 255, 0.32)';
    if (N === 0) return `linear-gradient(to right, ${neutral}, ${neutral})`;
    const parts = [];
    for (let p = 0; p < T; p += 1) {
        const onPage = Math.min(E, Math.max(0, N - p * E));
        const pageLeft = (p / T) * 100;
        const pageRight = ((p + 1) / T) * 100;
        const pageW = pageRight - pageLeft;
        if (onPage <= 0) {
            parts.push(`${neutral} ${pageLeft}%`, `${neutral} ${pageRight}%`);
            continue;
        }
        for (let e = 0; e < onPage; e += 1) {
            const color = getDialogueTheaterDockRoleColorForEvent(list[p * E + e]) || neutral;
            const segLeft = pageLeft + (e / onPage) * pageW;
            const segRight = pageLeft + ((e + 1) / onPage) * pageW;
            parts.push(`${color} ${segLeft}%`, `${color} ${segRight}%`);
        }
    }
    return `linear-gradient(to right, ${parts.join(', ')})`;
}

/**
 * Paint the role color line on a theater chatter dock thumb.
 * @param {HTMLElement|null|undefined} btn
 * @param {object|null|undefined} event
 */
export function applyDialogueTheaterDockRoleAccent(btn, event) {
    if (!(btn instanceof HTMLElement)) return;
    const color = getDialogueTheaterDockRoleColorForEvent(event);
    const role = String(event?._dialogueTheaterRole || '').trim();
    btn.classList.toggle('event-number-btn--theater-role', Boolean(color));
    if (color) {
        btn.style.setProperty('--theater-role-color', color);
        if (role) btn.dataset.theaterRole = role;
    } else {
        btn.style.removeProperty('--theater-role-color');
        delete btn.dataset.theaterRole;
    }
}

/**
 * Resolve scene + character renders for one dock event (cached by conversation id).
 * @param {object} event
 * @returns {object}
 */
export function hydrateDialogueTheaterDockEventVisuals(event) {
    if (!isDialogueTheaterDockEvent(event)) return event;
    if (event._dialogueTheaterVisualReady) return event;

    const id = getDialogueTheaterConversationIdFromDockEvent(event);
    if (!id) {
        event._dialogueTheaterVisualReady = true;
        return event;
    }

    const cached = visualCache.get(id);
    if (cached) {
        Object.assign(event, cached);
        event._dialogueTheaterVisualReady = true;
        return event;
    }

    const row = dialogueTheaterDataService.getConversationById(id);
    let scene = '';
    let left = '';
    let right = '';
    let solo = false;
    const rendersMap = getDockRendersMap();
    if (row) {
        if (row.scene) {
            try {
                scene = sceneImageUrl(row.scene) || '';
            } catch {
                scene = '';
            }
        }
        if (rendersMap) {
            const pair = getConversationIdleRenderPair(row, rendersMap);
            left = pair.left || '';
            right = pair.right || '';
        }
        solo = usesSoloSpeakerPreview(row);
    }

    const image = scene || left || right || '';
    /** @type {DialogueTheaterDockVisuals} */
    const payload = {
        image,
        imagePath: image,
        _dialogueTheaterScene: scene,
        _dialogueTheaterLeft: left,
        _dialogueTheaterRight: right,
        _dialogueTheaterSolo: solo,
    };
    Object.assign(event, payload);
    // Do not cache a scene-only thumb while the renders catalog is still missing.
    if (!rendersMap) {
        event._dialogueTheaterVisualReady = false;
        requestDockRendersThenRepaint();
        return event;
    }
    visualCache.set(id, payload);
    event._dialogueTheaterVisualReady = true;
    return event;
}

/**
 * @param {HTMLImageElement|null|undefined} img
 * @param {string} src
 */
function setTheaterLayerImgSrc(img, src) {
    if (!(img instanceof HTMLImageElement)) return;
    const next = String(src || '').trim();
    const slot = img.closest('.event-number-btn__theater-render-slot');
    if (!next) {
        img.removeAttribute('src');
        img.hidden = true;
        if (slot instanceof HTMLElement) slot.hidden = true;
        return;
    }
    img.hidden = false;
    if (slot instanceof HTMLElement) slot.hidden = false;
    if (img.getAttribute('src') !== next) {
        img.src = next;
    }
    alignTheaterRenderSlot(img);
}

/**
 * Paint scene + left/right character renders into a dock thumb wrap (list-card layout).
 * @param {HTMLElement|null|undefined} imgWrap
 * @param {object} event
 * @returns {boolean} true when theater media was applied
 */
export function applyDialogueTheaterDockThumbMedia(imgWrap, event) {
    if (!(imgWrap instanceof HTMLElement) || !isDialogueTheaterDockEvent(event)) return false;
    hydrateDialogueTheaterDockEventVisuals(event);

    imgWrap.classList.add('event-number-btn__img-wrap--theater');
    imgWrap.classList.toggle(
        'event-number-btn__img-wrap--theater-solo',
        !!event._dialogueTheaterSolo,
    );

    let layer = imgWrap.querySelector('.event-number-btn__theater-layer');
    if (!(layer instanceof HTMLElement)) {
        layer = document.createElement('div');
        layer.className = 'event-number-btn__theater-layer';
        layer.setAttribute('aria-hidden', 'true');
        layer.innerHTML = `
            <div class="event-number-btn__theater-gradient"></div>
            <span class="event-number-btn__theater-render-slot event-number-btn__theater-render-slot--left">
                <img class="event-number-btn__theater-render event-number-btn__theater-render--left" alt="" decoding="async" loading="lazy" draggable="false" hidden />
            </span>
            <span class="event-number-btn__theater-render-slot event-number-btn__theater-render-slot--right">
                <img class="event-number-btn__theater-render event-number-btn__theater-render--right" alt="" decoding="async" loading="lazy" draggable="false" hidden />
            </span>
        `;
        imgWrap.appendChild(layer);
    }

    const leftImg = layer.querySelector('.event-number-btn__theater-render--left');
    const rightImg = layer.querySelector('.event-number-btn__theater-render--right');
    setTheaterLayerImgSrc(
        leftImg instanceof HTMLImageElement ? leftImg : null,
        event._dialogueTheaterLeft || '',
    );
    setTheaterLayerImgSrc(
        rightImg instanceof HTMLImageElement ? rightImg : null,
        event._dialogueTheaterRight || '',
    );
    return true;
}

/**
 * @param {HTMLElement|null|undefined} imgWrap
 */
export function clearDialogueTheaterDockThumbMedia(imgWrap) {
    if (!(imgWrap instanceof HTMLElement)) return;
    imgWrap.classList.remove(
        'event-number-btn__img-wrap--theater',
        'event-number-btn__img-wrap--theater-solo',
    );
    imgWrap.querySelector('.event-number-btn__theater-layer')?.remove();
}

export function invalidateDialogueTheaterDockEventsCache() {
    cachedDockEvents = null;
}

export async function ensureDialogueTheaterDockAssets() {
    try {
        const next = await loadDialogueTheaterAssets();
        const prevCount = dockAssets ? Object.keys(dockAssets.renders || {}).length : 0;
        const nextCount = Object.keys(next?.renders || {}).length;
        dockAssets = next;
        // Drop stale empty visual cache once renders become available.
        if (nextCount > prevCount || !prevCount) {
            visualCache.clear();
            invalidateDialogueTheaterDockEventsCache();
        }
    } catch {
        if (!dockAssets) {
            dockAssets = { scenes: [], voicelines: [], renders: {} };
        }
    }
    dockAssetsLoadAttempted = true;
    return dockAssets;
}

/**
 * Load Tank / Damage / Support hero ids for the chatter dock.
 * @returns {Promise<void>}
 */
export async function ensureDialogueTheaterDockRoleMap() {
    const fs = typeof window !== 'undefined' ? window.FilterService : null;
    const heroes = Array.isArray(fs?.heroes) ? fs.heroes : [];
    try {
        const groups = await buildHeroBiographyRoleGroups(heroes);
        for (const role of THEATER_ROLE_ORDER) {
            const ids = [];
            const layout = HERO_BIOGRAPHY_SUBROLE_ROWS[role];
            for (const sub of [...layout.top, ...layout.bottom]) {
                const chips = groups?.[role]?.[sub];
                if (Array.isArray(chips)) ids.push(...chips);
            }
            heroIdsByRole[role] = ids;
        }
        roleMapReady = true;
        invalidateDialogueTheaterDockEventsCache();
    } catch {
        if (!roleMapReady) {
            heroIdsByRole = { Tank: [], Damage: [], Support: [] };
        }
    }
}

/**
 * @returns {object[]}
 */
export function getDialogueTheaterDockEvents() {
    if (!isDialogueTheaterDockActive()) return [];
    if (cachedDockEvents) return cachedDockEvents;

    const getter =
        typeof window !== 'undefined'
            ? window.__getDialogueTheaterFilteredConversationsForDock
            : null;
    if (typeof getter !== 'function') {
        cachedDockEvents = [];
        return cachedDockEvents;
    }
    const rows = getter({});
    cachedDockEvents = (Array.isArray(rows) ? rows : []).map((row, index) =>
        conversationToDockEventStub(row, index),
    );
    return cachedDockEvents;
}

/**
 * @param {object} event
 * @returns {boolean}
 */
export function openDialogueTheaterFromDockEvent(event) {
    const id = getDialogueTheaterConversationIdFromDockEvent(event);
    if (!id) return false;
    void openDialogueTheaterInfoPanel(id);
    return true;
}

function notifyDialogueTheaterDockModeChanged() {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(
        new CustomEvent('atlas-dialogue-theater-dock-mode', {
            detail: {
                active: isDialogueTheaterDockActive(),
                mounted: isDialogueTheaterModeMounted(),
            },
        }),
    );
}

function runDialogueTheaterDockPaginationRefresh() {
    // Must run while theater is mounted even when the strip falls back to the
    // story timeline (cleared search / left chatters) so the dock restores.
    if (!isDialogueTheaterModeMounted()) return;
    invalidateDialogueTheaterDockEventsCache();
    const needsAssets = isDialogueTheaterDockActive();
    const finish = () => {
        invalidateDialogueTheaterDockEventsCache();
        refreshDockTimelinePagination();
        notifyDialogueTheaterDockModeChanged();
    };
    if (needsAssets) {
        void Promise.all([
            ensureDialogueTheaterDockAssets(),
            ensureDialogueTheaterDockRoleMap(),
        ]).finally(finish);
    } else {
        finish();
    }
}

export function refreshDialogueTheaterDockPagination() {
    if (dockRefreshTimer != null) {
        clearTimeout(dockRefreshTimer);
        dockRefreshTimer = null;
    }
    runDialogueTheaterDockPaginationRefresh();
}

/**
 * Debounced refresh for list filter typing / mode toggles.
 * @param {number} [delayMs=120]
 */
export function scheduleDialogueTheaterDockPaginationRefresh(delayMs = 120) {
    if (!isDialogueTheaterModeMounted()) return;
    if (dockRefreshTimer != null) clearTimeout(dockRefreshTimer);
    dockRefreshTimer = setTimeout(() => {
        dockRefreshTimer = null;
        runDialogueTheaterDockPaginationRefresh();
    }, delayMs);
}

export function clearDialogueTheaterDockState() {
    if (dockRefreshTimer != null) {
        clearTimeout(dockRefreshTimer);
        dockRefreshTimer = null;
    }
    dockStatusFilter = '';
    dockEraPairFilter = '';
    dockFilterOptionId = 'theater-role-all';
    dockRoleFilter = 'All';
    heroIdsByRole = { Tank: [], Damage: [], Support: [] };
    roleMapReady = false;
    dockAssets = null;
    dockAssetsRepaintWait = null;
    dockAssetsLoadAttempted = false;
    visualCache.clear();
    invalidateDialogueTheaterDockEventsCache();
}
