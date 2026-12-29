/**
 * Story timeline view — year markers and event previews on a pannable track.
 */

import { buildStoryTimelineYearLayout } from './StoryTimelineYears.js?v=1';
import {
    buildStoryTimelineEventLayout,
    TIMELINE_CARD_SLOT_PX,
} from './StoryTimelineEventLayout.js?v=1';
import { createEventItem } from '../../system-interface/interface-left-panel/event-system/render/createEventItem.js';
import { setupEventManagerImageLazyLoading, flushVisibleLazyPreviewImages } from '../../system-interface/interface-left-panel/event-system/render/eventManagerImageLazyLoad.js';
import { computeOverlapIndexSet } from '../../system-interface/interface-left-panel/event-system/render/overlapDetection.js';
import {
    filterEventsByStandaloneActiveFilters,
    isEventManagerSearchActive,
    getFilteredEventsFromList,
} from '../../system-interface/interface-left-panel/coordinator/search/filterEvents.js';
import { refreshStoryArchiveEraTintIfActive } from './StoryArchiveEraTint.js';
import {
    applyDockEraTimelineFilter,
    isDockEraFilterActive,
} from '../../system-interface/interface-bottom-dock/dockEraTimelineFilter.js';
import {
    buildTimelineEraLineGradient,
    getEraStripeColorHexForEvent,
    hexColorToRgbCsv,
} from '../../system-interface/interface-shared/hover-badge/eraHoverPreviewTheme.js';

const TRACK_PADDING_PX = 80;
const DOCK_EVENTS_PER_PAGE = 10;
const TIMELINE_CARD_BATCH_SIZE = 8;
/** Extra track space kept mounted on each side of the viewport. */
const TIMELINE_CARD_WINDOW_MARGIN_PX = 720;
/** How far connector stems tuck under the main era bar (masks rounded caps). */
const CONNECTOR_LINE_OVERLAP_PX = 10;
/** How far a stem slides under the near edge of its thumbnail, not through the art. */
const CONNECTOR_THUMB_TUCK_PX = 14;
/** Keep the top and bottom card edges inside the timeline viewport. */
const TIMELINE_CARD_EDGE_INSET_PX = 12;
const TIMELINE_STEM_GAP_ABOVE_PX = 28;
const TIMELINE_STEM_GAP_BELOW_PX = 96;
const TIMELINE_CARD_MIN_HEIGHT_PX = 340;
const TIMELINE_THUMB_MIN_PX = 200;
const TIMELINE_THUMB_MAX_PX = 248;

/** @type {(() => void) | null} */
let panTeardown = null;

/** @type {(() => void) | null} */
let resizeTeardown = null;

/** @type {(() => void) | null} */
let connectorStemTeardown = null;

/**
 * Extend each connector stem from the main line to just under the near edge of its preview thumb.
 *
 * @param {HTMLElement} track
 */
function isPortraitVerticalTimeline() {
    return typeof window !== 'undefined'
        && window.matchMedia('(max-width: 768px) and (orientation: portrait)').matches;
}

/**
 * Keep both card rows inside the horizontal timeline viewport.
 * The old fixed track height plus the upward dock shift clipped the top row
 * against the search bar.
 *
 * @param {HTMLElement} track
 * @param {HTMLElement | null} [viewport]
 */
function fitHorizontalTimelineTrack(track, viewport = null) {
    const host = viewport || track.parentElement;
    const eventsWrap = track.querySelector('#storyTimelineEvents');
    const vertical = !!track.closest('.story-timeline-view--vertical')
        || track.classList.contains('story-timeline-view__track--vertical');

    if (vertical) {
        track.style.removeProperty('--story-timeline-line-y');
        eventsWrap?.style.removeProperty('--story-timeline-card-min-height');
        eventsWrap?.style.removeProperty('--em-visual-min');
        eventsWrap?.style.removeProperty('--em-visual-max');
        return;
    }
    if (!host) return;

    const height = host.clientHeight;
    if (height <= 0) return;

    const applyCardScale = (scale) => {
        if (!eventsWrap) return;
        eventsWrap.style.setProperty(
            '--story-timeline-card-min-height',
            `${Math.round(TIMELINE_CARD_MIN_HEIGHT_PX * scale)}px`,
        );
        eventsWrap.style.setProperty('--em-visual-min', `${Math.round(TIMELINE_THUMB_MIN_PX * scale)}px`);
        eventsWrap.style.setProperty('--em-visual-max', `${Math.round(TIMELINE_THUMB_MAX_PX * scale)}px`);
    };

    const measureCardHeight = () => {
        const card = eventsWrap?.querySelector('.story-timeline-event__card');
        return card?.offsetHeight || TIMELINE_CARD_MIN_HEIGHT_PX;
    };

    applyCardScale(1);
    let cardHeight = measureCardHeight();
    const gaps = TIMELINE_STEM_GAP_ABOVE_PX + TIMELINE_STEM_GAP_BELOW_PX;
    const inset = TIMELINE_CARD_EDGE_INSET_PX * 2;
    const needed = cardHeight * 2 + gaps + inset;
    if (needed > height) {
        const scale = Math.max(0.62, (height - gaps - inset) / (cardHeight * 2));
        applyCardScale(scale);
        cardHeight = measureCardHeight();
    }

    const aboveNeed = cardHeight + TIMELINE_STEM_GAP_ABOVE_PX + TIMELINE_CARD_EDGE_INSET_PX;
    const belowNeed = cardHeight + TIMELINE_STEM_GAP_BELOW_PX + TIMELINE_CARD_EDGE_INSET_PX;
    const minLine = aboveNeed;
    const maxLine = height - belowNeed;
    let lineY = height / 2;
    if (minLine <= maxLine) {
        lineY = Math.min(maxLine, Math.max(minLine, lineY));
    } else {
        lineY = Math.max(TIMELINE_CARD_EDGE_INSET_PX, minLine);
    }
    track.style.setProperty('--story-timeline-line-y', `${Math.round(lineY)}px`);
}

const YEAR_STEM_HALF_PX = 3;
const YEAR_STEM_CLEARANCE_PX = 10;
const YEAR_LABEL_GAP_PX = 14;
const YEAR_LABEL_FALLBACK_HALF_PX = 52;

/**
 * @param {number} x
 * @param {number} half
 * @param {number} stemX
 */
function yearLabelHitsStem(x, half, stemX) {
    return Math.abs(x - stemX) < half + YEAR_STEM_HALF_PX + YEAR_STEM_CLEARANCE_PX;
}

/**
 * Slide a year label off any downward event stem it would cover.
 * Prefer the side that stays clear of nearby labels and stems.
 *
 * @param {HTMLElement} track
 */
function nudgeTimelineYearLabels(track) {
    const vertical = !!track.closest('.story-timeline-view--vertical')
        || track.classList.contains('story-timeline-view__track--vertical');
    if (vertical) return;

    const markers = [...track.querySelectorAll('.story-timeline-year')];
    if (!markers.length) return;

    const stemXs = [...track.querySelectorAll('.story-timeline-connector--below')]
        .map((connector) => parseFloat(connector.style.left))
        .filter((x) => Number.isFinite(x))
        .sort((a, b) => a - b);
    const trackWidth = track.offsetWidth || 0;

    const items = markers.map((el) => {
        const baseX = parseFloat(el.dataset.baseX || el.style.left) || 0;
        const label = el.querySelector('.story-timeline-year__label');
        const half = Math.max(
            YEAR_LABEL_FALLBACK_HALF_PX,
            ((label instanceof HTMLElement ? label.offsetWidth : 0) || 0) / 2,
        );
        return { el, baseX, x: baseX, half };
    }).sort((a, b) => a.baseX - b.baseX);

    const clearOfStems = (x, half) => !stemXs.some((stemX) => yearLabelHitsStem(x, half, stemX));

    const clampX = (x, half) => {
        if (trackWidth <= 0) return x;
        const minX = half + 4;
        const maxX = Math.max(minX, trackWidth - half - 4);
        return Math.min(maxX, Math.max(minX, x));
    };

    for (let pass = 0; pass < 4; pass += 1) {
        for (let i = 0; i < items.length; i += 1) {
            const item = items[i];
            let nextX = item.baseX;
            const hits = stemXs.filter((stemX) => yearLabelHitsStem(nextX, item.half, stemX));
            if (hits.length) {
                const leftStem = hits[0];
                const rightStem = hits[hits.length - 1];
                const leftX = leftStem - (item.half + YEAR_STEM_HALF_PX + YEAR_STEM_CLEARANCE_PX);
                const rightX = rightStem + (item.half + YEAR_STEM_HALF_PX + YEAR_STEM_CLEARANCE_PX);
                const prev = items[i - 1];
                const next = items[i + 1];
                const leftRoom = prev ? leftX - (prev.x + prev.half + YEAR_LABEL_GAP_PX) : leftX;
                const rightRoom = next ? (next.baseX - next.half - YEAR_LABEL_GAP_PX) - rightX : (trackWidth - rightX);
                const leftOk = clearOfStems(leftX, item.half) && leftRoom >= 0;
                const rightOk = clearOfStems(rightX, item.half) && rightRoom >= 0;
                if (leftOk && rightOk) {
                    nextX = Math.abs(leftX - item.baseX) <= Math.abs(rightX - item.baseX) ? leftX : rightX;
                    if (leftRoom > rightRoom + 24) nextX = leftX;
                    else if (rightRoom > leftRoom + 24) nextX = rightX;
                } else if (leftOk) {
                    nextX = leftX;
                } else if (rightOk) {
                    nextX = rightX;
                } else {
                    nextX = leftRoom >= rightRoom ? leftX : rightX;
                }
            }

            if (i > 0) {
                const prev = items[i - 1];
                const minX = prev.x + prev.half + item.half + YEAR_LABEL_GAP_PX;
                if (nextX < minX) nextX = minX;
            }
            item.x = clampX(nextX, item.half);
            item.el.style.left = `${Math.round(item.x)}px`;
        }
    }
}

function syncTimelineConnectorStems(track) {
    const viewport = track.parentElement;
    fitHorizontalTimelineTrack(track, viewport);

    const line = track.querySelector('.story-timeline-view__line');
    if (!line) return;

    const lineRect = line.getBoundingClientRect();
    const vertical = track.closest('.story-timeline-view--vertical');

    for (const connector of track.querySelectorAll('.story-timeline-connector')) {
        const index = connector.dataset.index;
        if (!index) continue;

        const slot = track.querySelector(`.story-timeline-event[data-index="${index}"]`);
        const thumbShell = slot?.querySelector('.event-item__thumb-shell');
        if (!slot || !thumbShell) {
            connector.style.removeProperty('height');
            continue;
        }

        const thumbRect = thumbShell.getBoundingClientRect();
        const isAbove = connector.classList.contains('story-timeline-connector--above');

        if (vertical) {
            /*
             * Vertical branches are pure CSS (gutter matches event offset).
             * Clear any leftover inline geometry from earlier measure attempts.
             */
            connector.style.removeProperty('left');
            connector.style.removeProperty('right');
            connector.style.removeProperty('width');
            connector.style.marginLeft = '0';
            connector.style.marginTop = '0';
            connector.style.height = '7px';
            connector.style.opacity = '1';
            continue;
        }

        const targetY = isAbove
            ? thumbRect.bottom - CONNECTOR_THUMB_TUCK_PX
            : thumbRect.top + CONNECTOR_THUMB_TUCK_PX;
        const span = isAbove
            ? lineRect.top - targetY
            : targetY - lineRect.bottom;

        connector.style.marginTop = isAbove
            ? `${CONNECTOR_LINE_OVERLAP_PX}px`
            : `-${CONNECTOR_LINE_OVERLAP_PX}px`;
        connector.style.marginLeft = '0';
        connector.style.height = `${Math.max(6, Math.round(span + CONNECTOR_LINE_OVERLAP_PX))}px`;
        connector.style.width = '';
        connector.style.opacity = span > 0 ? '1' : '0';
    }

    nudgeTimelineYearLabels(track);
}

/**
 * @param {HTMLElement} track
 */
function scheduleTimelineConnectorStemSync(track) {
    requestAnimationFrame(() => {
        syncTimelineConnectorStems(track);
    });
}

/**
 * @param {HTMLElement} track
 * @param {HTMLElement | null} [viewport]
 */
function ensureConnectorStemSync(track, viewport = null) {
    if (typeof connectorStemTeardown === 'function') {
        connectorStemTeardown();
        connectorStemTeardown = null;
    }

    scheduleTimelineConnectorStemSync(track);

    const ac = new AbortController();
    const { signal } = ac;

    const resizeObserver = new ResizeObserver(() => {
        syncTimelineConnectorStems(track);
    });
    resizeObserver.observe(track);
    if (viewport) {
        resizeObserver.observe(viewport);
    }

    track.addEventListener('load', () => {
        scheduleTimelineConnectorStemSync(track);
    }, { capture: true, signal });

    connectorStemTeardown = () => {
        ac.abort();
        resizeObserver.disconnect();
        connectorStemTeardown = null;
    };
}

/**
 * @param {HTMLElement} viewport
 * @param {HTMLElement} track
 * @returns {{ start: number, end: number }}
 */
function visibleTimelineWindow(viewport, track) {
    const vertical = !!track.closest('.story-timeline-view--vertical')
        || track.classList.contains('story-timeline-view__track--vertical');
    const offset = readTrackPanOffset(track) || 0;
    const size = vertical ? viewport.clientHeight : viewport.clientWidth;
    return {
        start: -offset - TIMELINE_CARD_WINDOW_MARGIN_PX,
        end: -offset + size + TIMELINE_CARD_WINDOW_MARGIN_PX,
    };
}

/**
 * @param {StoryTimelineRenderState} state
 * @param {{ index: number, x: number }} pos
 * @returns {boolean}
 */
function mountTimelineCard(state, pos) {
    const event = state.events[pos.index];
    const sourceIndex = state.sourceIndices[pos.index];
    if (!event || sourceIndex == null) return false;

    const slot = state.slots.get(sourceIndex);
    if (!slot || slot.querySelector('.story-timeline-event__card')) {
        state.mounted.add(sourceIndex);
        return false;
    }

    const renderService = window.EventRenderService;
    if (!renderService?.eventManager) return false;

    const card = createEventItem(renderService, event, sourceIndex, state.allEvents, {
        hasOverlap: state.overlapSet.has(sourceIndex),
    });
    card.classList.add('story-timeline-event__card');
    slot.append(card);
    state.mounted.add(sourceIndex);
    return true;
}

/**
 * @param {StoryTimelineRenderState} state
 * @param {number} sourceIndex
 */
function unmountTimelineCard(state, sourceIndex) {
    const slot = state.slots.get(sourceIndex);
    slot?.querySelector('.story-timeline-event__card')?.remove();
    state.mounted.delete(sourceIndex);
}

/**
 * Mount cards near the viewport and drop cards that have scrolled far away.
 * @param {boolean} [immediate]
 */
function syncVisibleTimelineCards(immediate = false) {
    const state = timelineRenderState;
    if (!state || state.generation !== timelineRenderGeneration) return;

    const run = () => {
        if (!timelineRenderState || timelineRenderState.generation !== timelineRenderGeneration) return;
        const current = timelineRenderState;
        const windowRange = visibleTimelineWindow(current.viewport, current.track);
        let mountedNow = 0;

        for (const pos of current.positions) {
            const sourceIndex = current.sourceIndices[pos.index];
            if (sourceIndex == null) continue;
            const visible = pos.x >= windowRange.start && pos.x <= windowRange.end;
            if (visible) {
                if (mountTimelineCard(current, pos)) mountedNow += 1;
            } else if (current.mounted.has(sourceIndex)) {
                unmountTimelineCard(current, sourceIndex);
            }
        }

        if (mountedNow > 0) {
            setupEventManagerImageLazyLoading(window.EventRenderService, current.viewport);
            flushVisibleLazyPreviewImages(current.viewport, 240);
            scheduleTimelineConnectorStemSync(current.track);
        } else {
            flushVisibleLazyPreviewImages(current.viewport, 240);
        }
    };

    if (immediate) {
        run();
        return;
    }
    if (panSideEffectsRaf) return;
    panSideEffectsRaf = requestAnimationFrame(() => {
        panSideEffectsRaf = 0;
        run();
    });
}

/** @type {{ scrollToStart: () => void, scrollToDockPage: (page: number, perPage?: number) => void, scrollToDockSliderProgress: (progress: number) => void, scrollToProgress: (progress: number) => void, scrollToOffset: (offset: number) => number } | null} */
let panApi = null;

/** Layout snapshot for pan math before / without DOM cards. */
/** @type {{ sourceIndices: number[], positions: { index: number, x: number }[], sourceIndexToX: Map<number, number> } | null} */
let timelinePanLayoutCache = null;

/** @type {number} */
let timelineRenderGeneration = 0;

/** @type {number} */
let panSideEffectsRaf = 0;

/**
 * @typedef {{
 *   track: HTMLElement,
 *   viewport: HTMLElement,
 *   events: unknown[],
 *   sourceIndices: number[],
 *   allEvents: unknown[],
 *   positions: { index: number, x: number, side: string }[],
 *   overlapSet: Set<number>,
 *   mounted: Set<number>,
 *   slots: Map<number, HTMLElement>,
 *   fingerprint: string,
 *   generation: number,
 * }} StoryTimelineRenderState
 */

/** @type {StoryTimelineRenderState | null} */
let timelineRenderState = null;

/**
 * @returns {{
 *   dockEvents: unknown[],
 *   allEvents: unknown[],
 *   eventsPerPage: number,
 *   totalPages: number,
 * }}
 */
function getDockPaginationContext() {
    const eventsPerPage = window.standaloneDockPagination?.eventsPerPage ?? DOCK_EVENTS_PER_PAGE;
    const dockEvents = getCuratedDockTimelineEvents();
    const allEvents = window.eventManager?.dataService?.getEvents?.()
        ?? window.eventManager?.events
        ?? [];
    const totalPages = Math.max(1, Math.ceil(dockEvents.length / eventsPerPage));
    return {
        dockEvents,
        allEvents: Array.isArray(allEvents) ? allEvents : [],
        eventsPerPage,
        totalPages,
    };
}

/**
 * @param {number} sourceIndex
 * @returns {number|null}
 */
function findLayoutXForSourceIndex(sourceIndex) {
    if (!timelinePanLayoutCache) return null;
    const x = timelinePanLayoutCache.sourceIndexToX.get(sourceIndex);
    return x != null ? x : null;
}

/**
 * @param {unknown[]} allEvents
 * @returns {Map<unknown, number>}
 */
function buildEventIndexMap(allEvents) {
    const map = new Map();
    if (!Array.isArray(allEvents)) return map;
    for (let i = 0; i < allEvents.length; i += 1) {
        map.set(allEvents[i], i);
    }
    return map;
}

/**
 * @param {unknown[]} events
 * @param {number[]} sourceIndices
 * @param {boolean} filterActive
 * @param {boolean} vertical
 * @returns {string}
 */
function buildTimelineFingerprint(events, sourceIndices, filterActive, vertical) {
    const variants = window.eventManager?.eventItemVariantIndices;
    const unsaved = window.eventManager?.unsavedEventIndices;
    const parts = [
        vertical ? 'v' : 'h',
        filterActive ? 'f' : 'a',
        String(events.length),
    ];
    for (let i = 0; i < events.length; i += 1) {
        const event = events[i];
        const sourceIndex = sourceIndices[i];
        const row = event && typeof event === 'object' ? event : {};
        const variant = variants && typeof variants.get === 'function'
            ? (variants.get(sourceIndex) ?? 0)
            : 0;
        parts.push([
            sourceIndex,
            row.name || '',
            row.image || '',
            row.yearStart ?? '',
            row.yearEnd ?? '',
            row.eraName || '',
            variant,
            unsaved && typeof unsaved.has === 'function' && unsaved.has(sourceIndex) ? 1 : 0,
        ].join(':'));
    }
    return parts.join('|');
}

/**
 * First story-list index on a dock page that exists on the visible timeline track.
 *
 * @param {number} page1Based
 * @param {number} [eventsPerPage]
 * @returns {number|null}
 */
function getFirstVisibleSourceIndexOnPage(page1Based, eventsPerPage = DOCK_EVENTS_PER_PAGE) {
    const ctx = getDockPaginationContext();
    const perPage = eventsPerPage || ctx.eventsPerPage;
    const page = Math.min(Math.max(1, page1Based | 0), ctx.totalPages);
    const start = (page - 1) * perPage;
    const pageSlice = ctx.dockEvents.slice(start, start + perPage);
    const { sourceIndices, filterActive } = getStoryTimelineEventSet();
    const visible = filterActive ? new Set(sourceIndices) : null;

    const indexByEvent = buildEventIndexMap(ctx.allEvents);
    for (const event of pageSlice) {
        const idx = indexByEvent.has(event) ? indexByEvent.get(event) : -1;
        if (idx < 0) continue;
        if (visible && !visible.has(idx)) continue;
        if (findLayoutXForSourceIndex(idx) != null || timelinePanLayoutCache == null) {
            return idx;
        }
    }
    return null;
}

/**
 * @param {number} x
 * @param {HTMLElement} viewport
 * @param {number} [cardWidth]
 * @returns {number}
 */
function panOffsetToCenterX(x, viewport, cardWidth = TIMELINE_CARD_SLOT_PX) {
    const viewportCenter = viewport.clientWidth / 2;
    return viewportCenter - x - cardWidth / 2;
}

/**
 * @param {number} sourceIndex
 * @param {HTMLElement} viewport
 * @param {HTMLElement} track
 * @returns {number|null}
 */
function computePanOffsetForSourceIndex(sourceIndex, viewport, track) {
    const vertical = !!track.closest('.story-timeline-view--vertical')
        || track.classList.contains('story-timeline-view__track--vertical');
    const slot = track.querySelector(`.story-timeline-event[data-index="${sourceIndex}"]`);
    if (slot) {
        const coord = parseFloat(vertical ? slot.style.top : slot.style.left) || 0;
        if (vertical) {
            /* style.top is the stem/thumb anchor after vertical thumb alignment */
            return Math.round(viewport.clientHeight / 2 - coord);
        }
        return panOffsetToCenterX(coord, viewport, TIMELINE_CARD_SLOT_PX);
    }
    const layoutX = findLayoutXForSourceIndex(sourceIndex);
    if (layoutX != null) {
        if (vertical) {
            return Math.round(viewport.clientHeight / 2 - layoutX);
        }
        return panOffsetToCenterX(layoutX, viewport, TIMELINE_CARD_SLOT_PX);
    }
    return null;
}

/**
 * Story timeline follows the same Search bar as the list, including free-text.
 * @param {{
 *   searchQuery?: string,
 *   searchHeroFilters?: string[],
 *   searchFactionFilters?: string[],
 *   searchNpcFilters?: string[],
 *   searchCountryFilters?: string[],
 *   searchUnmatchedFilterTokens?: string[],
 * } | undefined} em
 */
function eventManagerSearchActive(em) {
    return isEventManagerSearchActive(em);
}

/**
 * Dock timeline after era (and gallery biography) curation — matches pagination thumbs/slider.
 * @returns {unknown[]}
 */
function getCuratedDockTimelineEvents() {
    const em = window.eventManager;
    const base = em?.getDockTimelineEvents?.() ?? [];
    return applyDockEraTimelineFilter(Array.isArray(base) ? base : []);
}

/**
 * @returns {boolean}
 */
function storyTimelineFilterActive() {
    if (isDockEraFilterActive()) return true;
    const activeFilters = window.standaloneActiveFilters;
    if (activeFilters?.size > 0) return true;
    return eventManagerSearchActive(window.eventManager);
}

/**
 * Visible timeline events — full story list, or only entries matching active filters.
 * Filter selection uses the same `shouldEventBeLocked` pass as the dock timeline.
 *
 * @returns {{
 *   events: unknown[],
 *   sourceIndices: number[],
 *   allEvents: unknown[],
 *   filterActive: boolean,
 * }}
 */
function getStoryTimelineEventSet() {
    const em = window.eventManager;
    if (!em?.dataService) {
        return { events: [], sourceIndices: [], allEvents: [], filterActive: false };
    }
    if (em.dataService.getArchiveSource?.() !== 'story') {
        return { events: [], sourceIndices: [], allEvents: [], filterActive: false };
    }

    const allEvents = em.dataService.getEvents?.() ?? em.events;
    if (!Array.isArray(allEvents)) {
        return { events: [], sourceIndices: [], allEvents: [], filterActive: false };
    }

    const fullDock = em.getDockTimelineEvents?.() ?? allEvents;
    let events = allEvents;
    let filterActive = false;

    if (isDockEraFilterActive()) {
        events = applyDockEraTimelineFilter(Array.isArray(fullDock) ? fullDock : []);
        filterActive = true;
    }

    const activeFilters = window.standaloneActiveFilters;
    if (activeFilters?.size > 0) {
        events = filterEventsByStandaloneActiveFilters(events, activeFilters);
        filterActive = true;
    }

    if (eventManagerSearchActive(em)) {
        const searchFiltered = new Set(getFilteredEventsFromList(em, allEvents));
        events = events.filter((event) => searchFiltered.has(event));
        filterActive = true;
    }

    const sourceIndices = [];
    const resolvedEvents = [];
    const indexByEvent = buildEventIndexMap(allEvents);
    for (const event of events) {
        const sourceIndex = indexByEvent.has(event) ? indexByEvent.get(event) : -1;
        if (sourceIndex === -1) continue;
        resolvedEvents.push(event);
        sourceIndices.push(sourceIndex);
    }

    return {
        events: resolvedEvents,
        sourceIndices,
        allEvents,
        filterActive,
    };
}

function isStoryTimelineViewActive() {
    const panel = document.getElementById('eventsManagePanel');
    return !!panel?.classList.contains('story-viewer-panel-embedded--timeline-view')
        && window.eventManager?.dataService?.getArchiveSource?.() === 'story';
}

export { isStoryTimelineViewActive };

/**
 * @param {HTMLElement} track
 */
function readTrackPanOffset(track) {
    const transform = track.style.transform || '';
    const vertical = track.closest('.story-timeline-view--vertical');
    if (vertical) {
        const matchY = transform.match(/translate3d\([^,]+,\s*(-?\d+(?:\.\d+)?)px/);
        return matchY ? parseFloat(matchY[1]) : null;
    }
    const match = transform.match(/translate3d\((-?\d+(?:\.\d+)?)px/);
    return match ? parseFloat(match[1]) : null;
}

/**
 * @param {HTMLElement} layer
 * @returns {HTMLElement}
 */
function ensureTimelineViewport(layer) {
    let viewport = layer.querySelector('.story-timeline-view__viewport');
    if (viewport) return viewport;

    viewport = document.createElement('div');
    viewport.className = 'story-timeline-view__viewport';
    viewport.id = 'storyTimelineViewport';

    const track = document.createElement('div');
    track.className = 'story-timeline-view__track';
    track.id = 'storyTimelineTrack';
    viewport.appendChild(track);

    layer.replaceChildren(viewport);
    return viewport;
}

/**
 * @param {HTMLElement} track
 * @param {ReturnType<typeof buildStoryTimelineYearLayout>} layout
 * @param {number} trackWidth
 * @param {unknown[]} events
 * @param {number[]} sourceIndices
 * @param {unknown[]} allEvents
 * @param {ReturnType<typeof buildStoryTimelineEventLayout>} eventLayout
 * @param {HTMLElement} viewport
 * @param {boolean} filterActive
 * @param {(() => void) | undefined} onReady
 */
function renderTimelineTrack(track, layout, trackWidth, events, sourceIndices, allEvents, eventLayout, viewport, filterActive, onReady) {
    const vertical = isPortraitVerticalTimeline();
    track.replaceChildren();
    track.classList.toggle('story-timeline-view__track--filtered', filterActive);
    track.classList.toggle('story-timeline-view__track--vertical', vertical);
    if (vertical) {
        track.style.width = '100%';
        track.style.height = `${trackWidth}px`;
        track.style.minHeight = `${trackWidth}px`;
    } else {
        track.style.width = `${trackWidth}px`;
        track.style.height = '';
        track.style.minHeight = '';
    }

    const line = document.createElement('div');
    line.className = 'story-timeline-view__line';
    line.setAttribute('aria-hidden', 'true');
    const eraGradient = buildTimelineEraLineGradient(events, eventLayout.positions, trackWidth);
    if (eraGradient) {
        /* Horizontal gradient maps along the long axis; vertical flips via CSS rotate. */
        line.style.background = eraGradient;
        if (vertical) {
            line.style.background = eraGradient.replace(/to right/gi, 'to bottom');
        }
    }
    track.appendChild(line);

    const connectorsWrap = document.createElement('div');
    connectorsWrap.className = 'story-timeline-view__connectors';
    connectorsWrap.setAttribute('aria-hidden', 'true');
    track.appendChild(connectorsWrap);

    const markersWrap = document.createElement('div');
    markersWrap.className = 'story-timeline-view__markers';
    track.appendChild(markersWrap);

    for (const marker of layout.markers) {
        const el = document.createElement('div');
        const yearSide = marker.side === 'left' || marker.side === 'right'
            ? marker.side
            : 'right';
        el.className = `story-timeline-year story-timeline-year--${marker.role} story-timeline-year--${yearSide}`;
        el.dataset.year = String(marker.year);
        el.dataset.side = yearSide;
        el.dataset.baseX = String(marker.x);
        if (vertical) {
            el.style.top = `${marker.x}px`;
            el.style.left = '';
            el.style.right = '';
        } else {
            el.style.left = `${marker.x}px`;
            el.style.top = '';
        }

        const label = document.createElement('span');
        label.className = 'story-timeline-year__label';
        label.textContent = String(marker.year);

        el.append(label);
        markersWrap.appendChild(el);
    }

    const eventsWrap = document.createElement('div');
    eventsWrap.className = 'story-timeline-view__events';
    eventsWrap.id = 'storyTimelineEvents';
    track.appendChild(eventsWrap);

    const renderService = window.EventRenderService;
    const positions = eventLayout.positions;

    if (!renderService?.eventManager || positions.length === 0) {
        onReady?.();
        return;
    }

    const overlapSet = computeOverlapIndexSet(allEvents, allEvents, null);
    const generation = timelineRenderGeneration;
    /** @type {Map<number, HTMLElement>} */
    const slots = new Map();

    for (const pos of positions) {
        const event = events[pos.index];
        const sourceIndex = sourceIndices[pos.index];
        if (!event || sourceIndex == null) continue;

        const slot = document.createElement('div');
        slot.className = `story-timeline-event story-timeline-event--${pos.side}`;
        if (vertical) {
            slot.style.top = `${pos.x}px`;
            slot.style.left = '';
        } else {
            slot.style.left = `${pos.x}px`;
            slot.style.top = '';
        }
        slot.dataset.index = String(sourceIndex);
        slot.dataset.anchorYear = String(pos.anchorYear);
        eventsWrap.appendChild(slot);
        slots.set(sourceIndex, slot);

        const connector = document.createElement('span');
        connector.className = `story-timeline-connector story-timeline-connector--${pos.side}`;
        connector.dataset.index = String(sourceIndex);
        if (vertical) {
            connector.style.top = `${pos.x}px`;
            connector.style.left = '';
        } else {
            connector.style.left = `${pos.x}px`;
            connector.style.top = '';
        }
        connector.style.setProperty('--stem-phase', String((pos.index % 7) * 0.21));
        const eraHex = getEraStripeColorHexForEvent(event);
        const eraRgb = hexColorToRgbCsv(eraHex);
        connector.style.setProperty('--stem-era-rgb', eraRgb);
        connector.style.backgroundColor = `rgba(${eraRgb}, 0.92)`;
        connector.style.boxShadow = `0 0 10px rgba(${eraRgb}, 0.5)`;
        connectorsWrap.appendChild(connector);
    }

    timelineRenderState = {
        track,
        viewport,
        events,
        sourceIndices,
        allEvents,
        positions,
        overlapSet,
        mounted: new Set(),
        slots,
        fingerprint: buildTimelineFingerprint(events, sourceIndices, filterActive, vertical),
        generation,
    };

    onReady?.();
    ensureConnectorStemSync(track, viewport);
    syncVisibleTimelineCards(true);

    let batchIndex = 0;
    const mountRemainingVisibleBatch = () => {
        if (generation !== timelineRenderGeneration || !timelineRenderState) return;
        const windowRange = visibleTimelineWindow(viewport, track);
        let mountedNow = 0;
        for (; batchIndex < positions.length && mountedNow < TIMELINE_CARD_BATCH_SIZE; batchIndex += 1) {
            const pos = positions[batchIndex];
            if (pos.x < windowRange.start || pos.x > windowRange.end) continue;
            if (mountTimelineCard(timelineRenderState, pos)) mountedNow += 1;
        }
        if (mountedNow > 0) {
            setupEventManagerImageLazyLoading(renderService, viewport);
            flushVisibleLazyPreviewImages(viewport, 240);
            scheduleTimelineConnectorStemSync(track);
        }
        if (batchIndex < positions.length) {
            requestAnimationFrame(mountRemainingVisibleBatch);
        }
    };
    requestAnimationFrame(mountRemainingVisibleBatch);
}

/**
 * @typedef {'start'|'offset'|'page'|'progress'|'dockProgress'} StoryTimelinePanMode
 * @typedef {{ mode?: StoryTimelinePanMode, offset?: number|null, page?: number, eventsPerPage?: number, scrollToProgress?: number, scrollToDockProgress?: number }} StoryTimelinePanConfig
 */

/**
 * @param {HTMLElement} viewport
 * @param {HTMLElement} track
 * @param {StoryTimelinePanConfig} [panConfig]
 */
function attachPanHandlers(viewport, track, panConfig = {}) {
    const vertical = !!track.closest('.story-timeline-view--vertical')
        || track.classList.contains('story-timeline-view__track--vertical');
    let offsetX = 0;
    let dragging = false;
    let startX = 0;
    let startOffset = 0;
    let velocityPxPerMs = 0;
    let lastClient = 0;
    let lastMoveTime = 0;
    let momentumRaf = 0;
    /** @type {{ t: number, x: number }[]} */
    const panSamples = [];
    const ac = new AbortController();
    const { signal } = ac;

    function viewSize() {
        return vertical ? viewport.clientHeight : viewport.clientWidth;
    }

    function trackSize() {
        return vertical ? track.offsetHeight : track.offsetWidth;
    }

    function trackFitsInViewport() {
        return trackSize() <= viewSize();
    }

    function centeredTrackOffset() {
        return Math.max(0, (viewSize() - trackSize()) / 2);
    }

    /**
     * @param {number} next
     */
    function clampOffset(next) {
        if (trackFitsInViewport()) {
            return centeredTrackOffset();
        }
        const maxOffset = 0;
        const minOffset = viewSize() - trackSize();
        return Math.max(minOffset, Math.min(maxOffset, next));
    }

    function stopMomentum() {
        if (momentumRaf) {
            cancelAnimationFrame(momentumRaf);
            momentumRaf = 0;
        }
    }

    /**
     * @param {number} next
     * @returns {number} clamped offset actually applied
     */
    function applyOffset(next) {
        const clamped = clampOffset(next);
        offsetX = clamped;
        track.style.transform = vertical
            ? `translate3d(0, ${offsetX}px, 0)`
            : `translate3d(${offsetX}px, 0, 0)`;

        let progress = 0;
        if (!trackFitsInViewport()) {
            const minOffset = viewSize() - trackSize();
            if (minOffset < 0) {
                progress = Math.max(0, Math.min(1, offsetX / minOffset));
            }
        }
        viewport.dispatchEvent(new CustomEvent('story-timeline-pan', {
            bubbles: true,
            detail: { progress },
        }));
        syncVisibleTimelineCards();
        return clamped;
    }

    /**
     * Coast after a fling so vertical (and horizontal) scrubbing keeps momentum.
     * @param {number} releaseVelocityPxPerMs
     */
    function startMomentum(releaseVelocityPxPerMs) {
        stopMomentum();
        let v = releaseVelocityPxPerMs;
        if (!Number.isFinite(v) || Math.abs(v) < 0.04) return;
        v = Math.max(-4.5, Math.min(4.5, v));

        let prev = performance.now();
        const tick = (now) => {
            const dt = Math.min(34, Math.max(0, now - prev));
            prev = now;
            /* A near-zero first frame used to look like a bound hit and killed the coast. */
            if (dt < 1) {
                momentumRaf = requestAnimationFrame(tick);
                return;
            }
            /* Gentle friction so a flick keeps traveling instead of stopping dead. */
            v *= Math.pow(0.982, dt / 16.67);
            if (Math.abs(v) < 0.018) {
                momentumRaf = 0;
                return;
            }
            const before = offsetX;
            const intended = before + v * dt;
            const after = applyOffset(intended);
            if (Math.abs(after - before) < 0.01 && Math.abs(intended - before) >= 0.01) {
                /* Hit a bound — drop residual velocity */
                momentumRaf = 0;
                return;
            }
            momentumRaf = requestAnimationFrame(tick);
        };
        momentumRaf = requestAnimationFrame(tick);
    }

    /**
     * @param {number} now
     * @param {number} client
     */
    function recordPanSample(now, client) {
        panSamples.push({ t: now, x: client });
        while (panSamples.length > 2 && now - panSamples[0].t > 140) {
            panSamples.shift();
        }
    }

    /**
     * Release speed from the last stretch of the drag, not only the final pointer event.
     * @param {number} now
     * @returns {number}
     */
    function releasePanVelocity(now) {
        if (panSamples.length < 2) return velocityPxPerMs;
        const newest = panSamples[panSamples.length - 1];
        const idleMs = now - newest.t;
        if (idleMs > 200) return 0;
        let oldest = panSamples[0];
        for (const sample of panSamples) {
            if (newest.t - sample.t <= 110) {
                oldest = sample;
                break;
            }
        }
        const dt = newest.t - oldest.t;
        let windowVelocity = dt < 12 ? velocityPxPerMs : (newest.x - oldest.x) / dt;
        if (
            Number.isFinite(velocityPxPerMs)
            && Math.sign(velocityPxPerMs) === Math.sign(windowVelocity)
            && Math.abs(velocityPxPerMs) > Math.abs(windowVelocity)
        ) {
            windowVelocity = velocityPxPerMs;
        }
        if (idleMs > 48) {
            windowVelocity *= Math.pow(0.94, idleMs / 16.67);
        }
        return windowVelocity;
    }

    signal.addEventListener('abort', stopMomentum);

    /**
     * @param {HTMLElement | null} slot
     */
    function panOffsetForSlot(slot) {
        if (!slot) return 0;
        const coord = parseFloat(vertical ? slot.style.top : slot.style.left) || 0;
        if (vertical) {
            return Math.round(viewSize() / 2 - coord);
        }
        const cardExtent = slot.offsetWidth || TIMELINE_CARD_SLOT_PX;
        return panOffsetToCenterX(coord, viewport, cardExtent);
    }

    /**
     * @param {number} sourceIndex
     * @returns {number|null}
     */
    function panOffsetForSourceIndex(sourceIndex) {
        return computePanOffsetForSourceIndex(sourceIndex, viewport, track);
    }

    /**
     * @param {number} page1Based
     * @param {number} eventsPerPage
     * @returns {number|null}
     */
    function panOffsetForPageFirstEvent(page1Based, eventsPerPage = DOCK_EVENTS_PER_PAGE) {
        const sourceIndex = getFirstVisibleSourceIndexOnPage(page1Based, eventsPerPage);
        if (sourceIndex == null) return null;
        return panOffsetForSourceIndex(sourceIndex);
    }

    /** @type {Array<number|null> | null} */
    let dockSliderPageOffsets = null;
    let dockSliderPageOffsetKey = '';

    /**
     * @param {number} page1Based
     * @param {number} eventsPerPage
     * @returns {number|null}
     */
    function cachedDockSliderPageOffset(page1Based, eventsPerPage) {
        const { totalPages } = getDockPaginationContext();
        const key = `${eventsPerPage}:${totalPages}:${viewSize()}`;
        if (!dockSliderPageOffsets || dockSliderPageOffsetKey !== key) {
            dockSliderPageOffsets = [];
            for (let page = 1; page <= totalPages; page += 1) {
                dockSliderPageOffsets[page] = panOffsetForPageFirstEvent(page, eventsPerPage);
            }
            dockSliderPageOffsetKey = key;
        }
        const page = Math.min(Math.max(1, page1Based | 0), totalPages);
        return dockSliderPageOffsets[page] ?? null;
    }

    function scrollToTimelineStart() {
        if (trackFitsInViewport()) {
            applyOffset(centeredTrackOffset());
            return;
        }
        const first = track.querySelector('.story-timeline-event');
        applyOffset(panOffsetForSlot(first));
    }

    /**
     * @param {number} progress 0 = timeline start, 1 = timeline end
     */
    function scrollToProgress(progress) {
        const t = Math.max(0, Math.min(1, Number(progress) || 0));
        if (trackFitsInViewport()) {
            applyOffset(centeredTrackOffset());
            return;
        }
        const minOffset = viewSize() - trackSize();
        applyOffset(minOffset * t);
    }

    /**
     * @param {number} page1Based
     * @param {number} eventsPerPage
     */
    function scrollToDockPage(page1Based, eventsPerPage = DOCK_EVENTS_PER_PAGE) {
        const { totalPages } = getDockPaginationContext();
        if (totalPages <= 1) {
            scrollToTimelineStart();
            return;
        }
        const page = Math.min(Math.max(1, page1Based | 0), totalPages);
        const offset = panOffsetForPageFirstEvent(page, eventsPerPage);
        if (offset != null) {
            applyOffset(offset);
            return;
        }
        scrollToProgress((page - 0.5) / totalPages);
    }

    /**
     * Map dock slider progress (0..1) to pan between page anchor events.
     *
     * @param {number} progress
     */
    function scrollToDockSliderProgress(progress) {
        const { totalPages, eventsPerPage } = getDockPaginationContext();
        if (totalPages <= 1) {
            scrollToTimelineStart();
            return;
        }

        const t = Math.max(0, Math.min(1, Number(progress) || 0));
        const fractionalPage = t * totalPages;
        const pageLow = Math.min(totalPages - 1, Math.max(0, Math.floor(fractionalPage)));
        const frac = fractionalPage - pageLow;

        const offsetLow = cachedDockSliderPageOffset(pageLow + 1, eventsPerPage);
        const offsetHigh = pageLow + 1 < totalPages
            ? cachedDockSliderPageOffset(pageLow + 2, eventsPerPage)
            : cachedDockSliderPageOffset(totalPages, eventsPerPage);

        if (offsetLow != null && offsetHigh != null) {
            applyOffset(offsetLow + (offsetHigh - offsetLow) * frac);
            return;
        }
        if (offsetLow != null) {
            applyOffset(offsetLow);
            return;
        }
        scrollToProgress(t);
    }

    function applyPanConfig() {
        const mode = panConfig.mode || 'start';
        if (mode === 'dockProgress' && Number.isFinite(panConfig.scrollToDockProgress)) {
            scrollToDockSliderProgress(/** @type {number} */ (panConfig.scrollToDockProgress));
            return;
        }
        if (mode === 'progress' && Number.isFinite(panConfig.scrollToProgress)) {
            scrollToProgress(/** @type {number} */ (panConfig.scrollToProgress));
            return;
        }
        if (mode === 'offset' && Number.isFinite(panConfig.offset)) {
            applyOffset(/** @type {number} */ (panConfig.offset));
            return;
        }
        if (mode === 'page' && panConfig.page) {
            scrollToDockPage(panConfig.page, panConfig.eventsPerPage ?? DOCK_EVENTS_PER_PAGE);
            return;
        }
        scrollToTimelineStart();
    }

    let dragMoved = false;
    let startedOnCard = false;
    const CARD_PAN_THRESHOLD_PX = vertical ? 8 : 0;

    viewport.addEventListener('pointerdown', (event) => {
        const rightButton = event.button === 2;
        if (event.button !== 0 && !rightButton) return;
        const onCard = event.target instanceof Element
            && !!event.target.closest('.event-item, .story-timeline-event');
        /* Horizontal left-click keeps card taps free of pan.
           Right-click pans even from a card. Vertical still allows drag-from-card. */
        if (onCard && !vertical && !rightButton) return;
        if (rightButton) event.preventDefault();
        stopMomentum();
        dragging = true;
        dragMoved = false;
        startedOnCard = onCard && !rightButton;
        startX = vertical ? event.clientY : event.clientX;
        startOffset = offsetX;
        lastClient = startX;
        lastMoveTime = performance.now();
        velocityPxPerMs = 0;
        panSamples.length = 0;
        recordPanSample(lastMoveTime, startX);
        viewport.setPointerCapture(event.pointerId);
        viewport.classList.add('story-timeline-view__viewport--dragging');
    }, { signal });

    viewport.addEventListener('contextmenu', (event) => {
        event.preventDefault();
    }, { signal });

    viewport.addEventListener('pointermove', (event) => {
        if (!dragging) return;
        const client = vertical ? event.clientY : event.clientX;
        const now = performance.now();
        const sampleDt = now - lastMoveTime;
        if (sampleDt > 0) {
            const instant = (client - lastClient) / Math.min(sampleDt, 48);
            velocityPxPerMs = velocityPxPerMs * 0.45 + instant * 0.55;
        }
        lastClient = client;
        lastMoveTime = now;
        recordPanSample(now, client);
        const delta = client - startX;
        if (startedOnCard && Math.abs(delta) < CARD_PAN_THRESHOLD_PX) return;
        if (Math.abs(delta) >= CARD_PAN_THRESHOLD_PX) dragMoved = true;
        applyOffset(startOffset + delta);
    }, { signal });

    /**
     * @param {PointerEvent} event
     */
    const endDrag = (event) => {
        if (!dragging) return;
        const now = performance.now();
        const client = vertical ? event.clientY : event.clientX;
        if (Number.isFinite(client)) {
            const lastSample = panSamples[panSamples.length - 1];
            if (!lastSample || lastSample.x !== client) {
                recordPanSample(now, client);
            }
            if (Math.abs(client - startX) >= CARD_PAN_THRESHOLD_PX) dragMoved = true;
        }
        dragging = false;
        viewport.classList.remove('story-timeline-view__viewport--dragging');
        try {
            viewport.releasePointerCapture(event.pointerId);
        } catch (_) { /* ignore */ }
        /* Swallow synthetic click after a real pan so cards don't open mid-scroll. */
        if (startedOnCard && dragMoved && event.target instanceof Element) {
            const card = event.target.closest('.event-item, .story-timeline-event');
            if (card) {
                const blockClick = (clickEvent) => {
                    clickEvent.preventDefault();
                    clickEvent.stopPropagation();
                    card.removeEventListener('click', blockClick, true);
                };
                card.addEventListener('click', blockClick, true);
                window.setTimeout(() => card.removeEventListener('click', blockClick, true), 0);
            }
        }
        if (dragMoved) {
            startMomentum(releasePanVelocity(now));
        }
        dragMoved = false;
        startedOnCard = false;
        velocityPxPerMs = 0;
        panSamples.length = 0;
    };

    viewport.addEventListener('pointerup', endDrag, { signal });
    viewport.addEventListener('pointercancel', endDrag, { signal });
    viewport.addEventListener('lostpointercapture', endDrag, { signal });

    applyPanConfig();

    panApi = {
        scrollToStart: scrollToTimelineStart,
        scrollToDockPage,
        scrollToDockSliderProgress,
        scrollToProgress,
        scrollToOffset: applyOffset,
    };

    return () => {
        ac.abort();
        panApi = null;
        track.style.removeProperty('transform');
        track.style.removeProperty('width');
        track.style.removeProperty('height');
        track.style.removeProperty('min-height');
    };
}

function ensureResizeListener() {
    if (resizeTeardown) return;

    const ac = new AbortController();
    window.addEventListener('resize', () => {
        if (isStoryTimelineViewActive()) {
            refreshStoryTimelineView({ preservePan: true });
        }
    }, { signal: ac.signal });

    resizeTeardown = () => {
        ac.abort();
        resizeTeardown = null;
    };
}

/** Slider range matches dock `#eventPageSlider` (see pageSliderMath.js). */
const DOCK_SLIDER_RESOLUTION = 10000;

/** @returns {number} Normalized 0..1 position from the dock page slider. */
export function getStoryTimelineProgressFromDockSlider() {
    const dockPage = window.standaloneDockPagination?.getCurrentPage?.() ?? 1;
    if (dockPage <= 1) return 0;

    const slider = document.getElementById('eventPageSlider');
    if (!slider) return 0;
    const value = Number(slider.value);
    if (!Number.isFinite(value)) return 0;
    return Math.max(0, Math.min(1, value / DOCK_SLIDER_RESOLUTION));
}

/**
 * Pan the story timeline to a normalized position along the scrollable track.
 *
 * @param {number} progress 0 = start, 1 = end
 */
export function scrollStoryTimelineToProgress(progress) {
    if (!isStoryTimelineViewActive()) return;

    if (panApi) {
        panApi.scrollToProgress(progress);
        return;
    }

    refreshStoryTimelineView({
        scrollToProgress: progress,
    });
}

/**
 * @param {number} page1Based
 * @param {number} [eventsPerPage]
 */
export function scrollStoryTimelineToDockPage(page1Based, eventsPerPage = DOCK_EVENTS_PER_PAGE) {
    if (!isStoryTimelineViewActive()) return;

    if (panApi) {
        panApi.scrollToDockPage(page1Based, eventsPerPage);
        return;
    }

    refreshStoryTimelineView({
        scrollToPage: page1Based,
        eventsPerPage,
    });
}

/**
 * Pan timeline from dock slider progress (0 = page 1 anchor, 1 = last page anchor).
 *
 * @param {number} progress
 */
export function scrollStoryTimelineToDockSliderProgress(progress) {
    if (!isStoryTimelineViewActive()) return;

    if (panApi) {
        panApi.scrollToDockSliderProgress(progress);
        return;
    }

    refreshStoryTimelineView({
        scrollToDockProgress: progress,
    });
}

export function syncStoryTimelineIfActive(options = {}) {
    if (!isStoryTimelineViewActive()) return;
    refreshStoryTimelineView({
        preservePan: options.preservePan ?? !storyTimelineFilterActive(),
        scrollToPage: options.scrollToPage,
        eventsPerPage: options.eventsPerPage,
        scrollToProgress: options.scrollToProgress,
        scrollToDockProgress: options.scrollToDockProgress,
    });
}

/**
 * @param {{ preservePan?: boolean, scrollToPage?: number, eventsPerPage?: number, scrollToProgress?: number, scrollToDockProgress?: number }} [options]
 */
export function refreshStoryTimelineView(options = {}) {
    const layer = document.getElementById('storyTimelineView');
    if (!layer) return;

    layer.classList.toggle('story-timeline-view--vertical', isPortraitVerticalTimeline());

    const viewport = layer.querySelector('.story-timeline-view__viewport');
    const existingTrack = viewport?.querySelector('.story-timeline-view__track');
    const savedOffset = options.preservePan && existingTrack
        ? readTrackPanOffset(existingTrack)
        : null;

    const { events, sourceIndices, allEvents, filterActive } = getStoryTimelineEventSet();
    const vertical = isPortraitVerticalTimeline();
    const fingerprint = buildTimelineFingerprint(events, sourceIndices, filterActive, vertical);

    if (
        timelineRenderState
        && timelineRenderState.fingerprint === fingerprint
        && existingTrack
        && existingTrack.querySelector('.story-timeline-event')
        && panApi
    ) {
        if (options.scrollToDockProgress != null && Number.isFinite(options.scrollToDockProgress)) {
            panApi.scrollToDockSliderProgress(options.scrollToDockProgress);
        } else if (options.scrollToPage) {
            panApi.scrollToDockPage(options.scrollToPage, options.eventsPerPage ?? DOCK_EVENTS_PER_PAGE);
        } else if (options.scrollToProgress != null && Number.isFinite(options.scrollToProgress)) {
            panApi.scrollToProgress(options.scrollToProgress);
        } else if (savedOffset != null && Number.isFinite(savedOffset)) {
            panApi.scrollToOffset(savedOffset);
        }
        syncVisibleTimelineCards(true);
        refreshStoryArchiveEraTintIfActive();
        return;
    }

    timelineRenderGeneration += 1;
    timelineRenderState = null;

    if (typeof panTeardown === 'function') {
        panTeardown();
        panTeardown = null;
    }

    const nextViewport = ensureTimelineViewport(layer);
    const track = nextViewport.querySelector('.story-timeline-view__track');
    if (!track) return;

    /* Portrait vertical: denser packing — desktop gap (300) leaves huge empty stem runs. */
    const eventLayout = buildStoryTimelineEventLayout(events, TRACK_PADDING_PX, vertical
        ? { minEventGapPx: 200, edgeBleedPx: 96, eraBoundaryExtraPx: 40 }
        : {});
    const sourceIndexToX = new Map();
    for (const pos of eventLayout.positions) {
        const sourceIndex = sourceIndices[pos.index];
        if (sourceIndex != null) sourceIndexToX.set(sourceIndex, pos.x);
    }
    timelinePanLayoutCache = {
        sourceIndices,
        positions: eventLayout.positions.map((p) => ({ index: p.index, x: p.x })),
        sourceIndexToX,
    };
    const layout = buildStoryTimelineYearLayout(events, eventLayout);

    if (!events.length) {
        timelinePanLayoutCache = null;
        if (typeof connectorStemTeardown === 'function') {
            connectorStemTeardown();
        }
        track.replaceChildren();
        track.classList.toggle('story-timeline-view__track--filtered', filterActive);
        const empty = document.createElement('p');
        empty.className = 'story-timeline-view__empty';
        empty.textContent = filterActive
            ? 'No story events match the active filters.'
            : 'No timeline years found in story events.';
        track.appendChild(empty);
        return;
    }

    if (!eventLayout.positions.length) {
        if (typeof connectorStemTeardown === 'function') {
            connectorStemTeardown();
        }
        track.replaceChildren();
        track.classList.toggle('story-timeline-view__track--filtered', filterActive);
        const empty = document.createElement('p');
        empty.className = 'story-timeline-view__empty';
        empty.textContent = filterActive
            ? 'No story events match the active filters.'
            : 'No timeline years found in story events.';
        track.appendChild(empty);
        return;
    }

    renderTimelineTrack(
        track,
        layout,
        eventLayout.trackWidth,
        events,
        sourceIndices,
        allEvents,
        eventLayout,
        nextViewport,
        filterActive,
        () => {
            /** @type {StoryTimelinePanConfig} */
            let panConfig = { mode: 'start' };
            if (options.scrollToDockProgress != null && Number.isFinite(options.scrollToDockProgress)) {
                panConfig = {
                    mode: 'dockProgress',
                    scrollToDockProgress: options.scrollToDockProgress,
                };
            } else if (options.scrollToPage) {
                panConfig = {
                    mode: 'page',
                    page: options.scrollToPage,
                    eventsPerPage: options.eventsPerPage ?? DOCK_EVENTS_PER_PAGE,
                };
            } else if (options.scrollToProgress != null && Number.isFinite(options.scrollToProgress)) {
                panConfig = {
                    mode: 'progress',
                    scrollToProgress: options.scrollToProgress,
                };
            } else if (savedOffset != null && Number.isFinite(savedOffset)) {
                panConfig = { mode: 'offset', offset: savedOffset };
            }

            panTeardown = attachPanHandlers(nextViewport, track, panConfig);
            ensureResizeListener();
            refreshStoryArchiveEraTintIfActive();
        },
    );
}

export function teardownStoryTimelineView() {
    if (typeof panTeardown === 'function') {
        panTeardown();
        panTeardown = null;
    }
    if (typeof connectorStemTeardown === 'function') {
        connectorStemTeardown();
    }
    if (typeof resizeTeardown === 'function') {
        resizeTeardown();
        resizeTeardown = null;
    }
    panApi = null;
    timelinePanLayoutCache = null;
    timelineRenderState = null;
    timelineRenderGeneration += 1;
    if (panSideEffectsRaf) {
        cancelAnimationFrame(panSideEffectsRaf);
        panSideEffectsRaf = 0;
    }
}

if (typeof window !== 'undefined') {
    window.scrollStoryTimelineToDockPage = scrollStoryTimelineToDockPage;
    window.scrollStoryTimelineToDockSliderProgress = scrollStoryTimelineToDockSliderProgress;
    window.scrollStoryTimelineToProgress = scrollStoryTimelineToProgress;
}
