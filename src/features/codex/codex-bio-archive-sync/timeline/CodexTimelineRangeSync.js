/**
 * Portrait dimming from entry lifetime ranges; cord/page gating stays separate.
 */

import { api } from '../../codex-canvas/core/codexCanvasApi.js';
import { s } from '../../codex-canvas/core/canvasSession.js';
import { refreshCodexTimelineGatePageActive } from './codexBioConnectionDockTimeline.js?v=cf5';
import { syncCodexTimelineRangeCordDom, syncCodexFilterCordDom, resetCodexFilterCordSyncSignature } from '../../codex-nodes/filters/CodexFilterCordSync.js?v=cf5';
import { codexFiltersActive } from '../../codex-nodes/filters/CodexNodeFilterMatch.js?v=cf5';
import { redrawCodexEdges } from '../../codex-node-drawing/redraw/CodexEdgeRedraw.js?v=cf5';
import {
    applyCodexEntryLifetimeNodeClassesNow,
    resetCodexEntryLifetimeVisualState,
} from './CodexEntryLifetimeSync.js?v=cf5';
import { applyCodexFactionPortraitLooksNow, resetCodexFactionPortraitLookState } from './CodexFactionPortraitLookSync.js?v=cf5';
import { beginCodexBulkNodeState, endCodexBulkNodeState } from '../../codex-nodes/filters/CodexBulkNodeState.js?v=cf5';

/** @type {number} */
let timelineVisualRefreshRaf = 0;

function applyCodexTimelineRangeVisualRefreshNow() {
    if (!s.root) return;
    beginCodexBulkNodeState();
    try {
        refreshCodexTimelineGatePageActive(s.codexAllNodes, s.codexEdges);
        s.codexTimelineRangeInactiveNodeIds = new Set();
        applyCodexEntryLifetimeNodeClassesNow();
        applyCodexFactionPortraitLooksNow();
        if (codexFiltersActive()) {
            resetCodexFilterCordSyncSignature();
            if (!syncCodexFilterCordDom({
                skipPackets: false,
                syncElbowsNow: true,
                forceSecondary: true,
            })) {
                redrawCodexEdges({ force: true });
            }
            return;
        }
        if (!syncCodexTimelineRangeCordDom()) {
            redrawCodexEdges({ force: true });
        }
    } finally {
        endCodexBulkNodeState();
    }
}

export function applyCodexTimelineRangeNodeClasses() {
    if (!s.root) return;
    if (timelineVisualRefreshRaf) cancelAnimationFrame(timelineVisualRefreshRaf);
    timelineVisualRefreshRaf = requestAnimationFrame(() => {
        timelineVisualRefreshRaf = 0;
        applyCodexEntryLifetimeNodeClassesNow();
        applyCodexFactionPortraitLooksNow();
    });
}

export function applyCodexTimelineRangeVisualRefresh() {
    if (!s.root) return;
    if (timelineVisualRefreshRaf) {
        cancelAnimationFrame(timelineVisualRefreshRaf);
        timelineVisualRefreshRaf = 0;
    }
    applyCodexTimelineRangeVisualRefreshNow();
}

export function resetCodexTimelineRangeVisualState() {
    resetCodexEntryLifetimeVisualState();
    resetCodexFactionPortraitLookState();
}

api.applyCodexTimelineRangeVisualRefresh = applyCodexTimelineRangeVisualRefresh;
api.applyCodexTimelineRangeNodeClasses = applyCodexTimelineRangeNodeClasses;
