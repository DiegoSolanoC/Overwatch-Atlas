/** Chunked edit-mode remount after pan/zoom, with a busy chip and no input lock. */
import { s } from '../../../codex-canvas/core/canvasSession.js';
import { api } from '../../../codex-canvas/core/codexCanvasApi.js';
import { setCodexBoardBusy } from '../../../codex-canvas/ui/CodexBoardBusy.js';
import { updateCodexVirtualScrollChunked } from '../../../codex-node-drawing/virtual-scroll/CodexVirtualScroll.js?v=cf9';
import {
    redrawCodexEdges,
    syncCodexEditEdgeLayerToViewport,
} from '../../../codex-node-drawing/redraw/CodexEdgeRedraw.js?v=cf9';
import { hydrateCodexPortraitImagesInViewport } from '../../../codex-node-drawing/lazy-images/CodexImageLazyLoad.js';
import { applyCodexCordPacketAnimPref } from '../../../codex-node-drawing/packets/CodexCordPacketAnimation.js';

let settleGeneration = 0;

export function cancelCodexEditViewportSettle() {
    settleGeneration += 1;
    if (s.backgroundPanPointerId == null) {
        setCodexBoardBusy(false);
    }
}

/**
 * @param {{ delayMs?: number }} [opts]
 */
export function scheduleCodexEditViewportSettle(opts = {}) {
    const delayMs = Math.max(0, Number(opts.delayMs) || 0);
    const generation = ++settleGeneration;
    if (s.codexZoomDebounceTimer) {
        clearTimeout(s.codexZoomDebounceTimer);
        s.codexZoomDebounceTimer = null;
    }
    s.codexSkipAllEdgeRedraws = true;
    s.codexSkipEdgeRedraw = true;
    setCodexBoardBusy(true, 'Updating board…');

    const run = () => {
        s.codexZoomDebounceTimer = null;
        void settleCodexEditViewport(generation);
    };
    if (delayMs > 0) {
        s.codexZoomDebounceTimer = setTimeout(run, delayMs);
    } else {
        run();
    }
}

/**
 * @param {number} generation
 */
async function settleCodexEditViewport(generation) {
    try {
        await new Promise((resolve) => requestAnimationFrame(() => resolve()));
        if (generation !== settleGeneration || !s.root || s.codexMode === 'view') return;
        if (s.backgroundPanPointerId != null) return;

        await updateCodexVirtualScrollChunked({
            shouldContinue: () => (
                generation === settleGeneration
                && !!s.root
                && s.codexMode !== 'view'
                && s.backgroundPanPointerId == null
            ),
        });
        if (generation !== settleGeneration || !s.root || s.backgroundPanPointerId != null) return;

        api.syncCodexNodeDomCullFromView?.();
        hydrateCodexPortraitImagesInViewport(s.root);
        if (!syncCodexEditEdgeLayerToViewport()) {
            redrawCodexEdges();
        }
        applyCodexCordPacketAnimPref();
    } finally {
        if (generation === settleGeneration) {
            s.codexSkipAllEdgeRedraws = false;
            s.codexSkipEdgeRedraw = false;
            setCodexBoardBusy(false);
        }
    }
}
