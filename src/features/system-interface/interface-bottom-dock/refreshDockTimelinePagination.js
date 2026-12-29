/**
 * Rebuild dock pagination after any dock timeline subset changes (gallery entity, era, etc.).
 */

import { syncStoryTimelineIfActive } from '../../story/story-mode/StoryTimelineView.js?v=9';
import {
    isDialogueTheaterDockActive,
    isDialogueTheaterModeMounted,
} from '../../dialogue-theater/dialogue-theater-mode/dialogueTheaterDockTimeline.js?v=13';

export function refreshDockTimelinePagination() {
    const slide = window.standaloneEventSlide;
    const pagination = window.standaloneDockPagination;
    const fullDock = window.eventManager?.getDockTimelineEvents?.() ?? [];
    const curated = pagination?.getDockEvents?.() ?? fullDock;
    const theaterEntries = isDialogueTheaterDockActive();
    const theaterMounted = isDialogueTheaterModeMounted();
    const subsetActive = !theaterEntries && curated.length < fullDock.length;
    const perPage = pagination?.eventsPerPage || 10;

    // Theater entry strip rebuilds fresh pseudo-events each pass — never treat that
    // as "open entry left the subset" or the info panel closes while browsing.
    if (
        slide
        && !theaterEntries
        && Number.isFinite(slide.currentEventIndex)
        && slide.currentEventIndex >= 0
        && subsetActive
    ) {
        const openEvent = slide.allEvents?.[slide.currentEventIndex];
        if (openEvent && !curated.includes(openEvent)) {
            slide.hideEventSlide?.();
        }
    }

    if (pagination?.resetToFirstPage) {
        pagination.resetToFirstPage({ skipTimelinePan: !subsetActive });
    } else if (pagination?.goToPage) {
        pagination.goToPage(1, { skipSound: true, force: true });
    } else if (slide?.updatePaginationUI) {
        slide.updatePaginationUI({ animate: false, syncSlider: true });
    }

    if (window.newsTickerService && pagination?.getDockEvents) {
        const page = pagination.getCurrentPage?.() || 1;
        const events = pagination.getDockEvents();
        const start = (page - 1) * perPage;
        window.newsTickerService.updateTicker(events.slice(start, start + perPage));
    }

    // Theater / Intel hide the globe — skip marker + Story timeline sync while those
    // modes own the dock. Rebuilding globe markers on every Intel entity pick was a
    // major hitch before the UI could respond.
    const intelOpen = !!document.getElementById('atlasGalleryHost');
    if (!theaterMounted && !intelOpen) {
        window.globeEventMarkerManager?.refreshEventMarkers?.(true);
        window.globeController?.map2dLite?.syncMarkers?.({ mode: 'pageTurn' });

        syncStoryTimelineIfActive({
            preservePan: false,
            scrollToPage: pagination?.getCurrentPage?.() || 1,
            eventsPerPage: perPage,
        });
    }

    window.dispatchEvent(
        new CustomEvent('atlas-dock-timeline-page-changed', {
            detail: { page: pagination?.getCurrentPage?.() || 1 },
        }),
    );
}
