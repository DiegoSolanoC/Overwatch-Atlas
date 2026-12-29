/** CodexToolbarPrefs — Codex toolbar slice. */
import { api } from '../../../codex-canvas/core/codexCanvasApi.js';
import { s } from '../../../codex-canvas/core/canvasSession.js';
import {
    CODEX_DEBUG_UI_PREF_KEY,
    CODEX_DEBUG_UI_PREF_KEY_LEGACY,
    CODEX_ANGLES_PREF_KEY,
    CODEX_BREAKS_PREF_KEY,
    CODEX_PACKET_ANIM_PREF_KEY,
    CODEX_MODE_PREF_KEY
} from '../../../codex-canvas/core/canvasConstants.js';
import {
    CODEX_VISUAL_DEFAULTS,
    CODEX_VISUAL_PREFS_KEY,
    normalizeCodexVisualPrefs
} from '../../../codex-controls-ui/camera/viewport/CodexCanvasTuning.js';
import { redrawCodexEdges } from '../../../codex-node-drawing/redraw/CodexEdgeRedraw.js?v=cf9';
import {
    fillMissingCodexViewNodesChunked,
    scheduleUpdateCodexVirtualScroll,
    updateCodexVirtualScroll
} from '../../../codex-node-drawing/virtual-scroll/CodexVirtualScroll.js?v=cf9';
import { applyCodexModeDockToggles } from '../../stage/CodexDockToggles.js';
import { setCodexBoardBusy } from '../../../codex-canvas/ui/CodexBoardBusy.js';

/** Root/mode last applied by syncCodexModeClass. Callers set s.codexMode before syncing. */
let lastSyncedCodexRoot = null;
let lastSyncedCodexMode = null;
let codexModeSwitchGeneration = 0;

function yieldCodexModeSwitchPaint() {
    return new Promise((resolve) => {
        requestAnimationFrame(() => {
            requestAnimationFrame(() => resolve());
        });
    });
}

function setCodexModeSwitchBusy(busy, label) {
    setCodexBoardBusy(busy, label);
}

function loadCodexVisualPrefs() {
    try {
        const raw = JSON.parse(localStorage.getItem(CODEX_VISUAL_PREFS_KEY) || 'null');
        s.codexVisualPrefs = normalizeCodexVisualPrefs(raw);
    } catch (_) {
        s.codexVisualPrefs = { ...CODEX_VISUAL_DEFAULTS };
    }
}

function persistCodexVisualPrefs() {
    try {
        localStorage.setItem(CODEX_VISUAL_PREFS_KEY, JSON.stringify(s.codexVisualPrefs));
    } catch (_) {
        /* ignore */
    }
}

function readCodexOverlayPref(key, fallbackKey) {
    try {
        let raw = localStorage.getItem(key);
        if (raw == null && fallbackKey) raw = localStorage.getItem(fallbackKey);
        if (raw === '0') return false;
        if (raw === '1') return true;
    } catch (_) {
        /* keep default */
    }
    return null;
}

function loadCodexDebugUiPref() {
    const legacy = readCodexOverlayPref(CODEX_DEBUG_UI_PREF_KEY, CODEX_DEBUG_UI_PREF_KEY_LEGACY);
    const angles = readCodexOverlayPref(CODEX_ANGLES_PREF_KEY, null);
    const breaks = readCodexOverlayPref(CODEX_BREAKS_PREF_KEY, null);
    s.codexAnglesVisible = angles == null ? legacy === true : angles;
    s.codexBreaksVisible = breaks == null ? legacy === true : breaks;
    s.codexDebugUiVisible = s.codexAnglesVisible || s.codexBreaksVisible;
}

function loadCodexPacketAnimPref() {
    try {
        const raw = localStorage.getItem(CODEX_PACKET_ANIM_PREF_KEY);
        if (raw === '0') s.codexPacketAnimEnabled = false;
        else if (raw === '1') s.codexPacketAnimEnabled = true;
    } catch (_) {
        /* keep default */
    }
}

function persistCodexPacketAnimPref() {
    try {
        localStorage.setItem(CODEX_PACKET_ANIM_PREF_KEY, s.codexPacketAnimEnabled ? '1' : '0');
    } catch (_) {
        /* ignore */
    }
}

function loadCodexModePref() {
    s.codexMode = 'view';
}

/** View-mode defaults on every Codex open (packets on, debug info off). */
export function resetCodexOpenSessionDefaults() {
    s.codexMode = 'view';
    s.codexPacketAnimEnabled = true;
    s.codexDebugUiVisible = false;
    s.codexAnglesVisible = false;
    s.codexBreaksVisible = false;
}

function persistCodexDebugUiPref() {
    try {
        localStorage.setItem(CODEX_ANGLES_PREF_KEY, s.codexAnglesVisible ? '1' : '0');
        localStorage.setItem(CODEX_BREAKS_PREF_KEY, s.codexBreaksVisible ? '1' : '0');
        localStorage.setItem(CODEX_DEBUG_UI_PREF_KEY, (s.codexAnglesVisible || s.codexBreaksVisible) ? '1' : '0');
    } catch (_) {
        /* ignore */
    }
}

function persistCodexModePref() {
    try {
        localStorage.setItem(CODEX_MODE_PREF_KEY, s.codexMode);
    } catch (_) {
        /* ignore */
    }
}

function syncCodexDebugUiClass() {
    if (!s.root) return;
    s.codexDebugUiVisible = !!(s.codexAnglesVisible || s.codexBreaksVisible);
    s.root.classList.toggle('codex--angles-hidden', !s.codexAnglesVisible);
    s.root.classList.toggle('codex--breaks-hidden', !s.codexBreaksVisible);
    s.root.classList.toggle('codex--debug-ui-hidden', !s.codexDebugUiVisible);
}

function syncCodexModeClass(opts = {}) {
    if (!s.root) return;
    if (lastSyncedCodexRoot !== s.root) {
        lastSyncedCodexRoot = s.root;
        lastSyncedCodexMode = null;
    }
    // Mode is already updated by the toggle before this runs, so compare to the last sync.
    const modeChanged = lastSyncedCodexMode !== null && lastSyncedCodexMode !== s.codexMode;
    lastSyncedCodexMode = s.codexMode;
    const deferBoard = opts.deferBoard === true;

    s.root.classList.toggle('codex--view-mode', s.codexMode === 'view');
    s.root.classList.toggle('codex--dev-mode', s.codexMode === 'dev');

    if (s.codexMode !== 'view') {
        api.clearAllCodexEdgeHoverVisual?.();
    }

    if (s.codexMode === 'view') {
        s.codexViewModeInitialRenderDone = false;
        // Edit mode unmounts off-screen nodes. View mode is a full static board and
        // does not remount on zoom, so fill those nodes before the view redraw.
        if (modeChanged && !deferBoard) {
            updateCodexVirtualScroll();
        }
        if (!deferBoard) s.codexViewBoardMountComplete = true;
        if (typeof api.clearCodexNodeCvOffscreenClasses === 'function') {
            api.clearCodexNodeCvOffscreenClasses();
        } else {
            api.syncCodexNodeDomCullFromView?.();
        }
    }

    applyCodexModeDockToggles({
        redraw: !deferBoard && modeChanged && (s.codexEdges?.length ?? 0) > 0,
    });

    // Back in Edit: cull to the viewport again. View keeps the full board.
    if (!deferBoard && modeChanged && s.codexMode === 'dev') {
        scheduleUpdateCodexVirtualScroll();
    }
}

/**
 * User-facing View/Edit switch: paint a busy chip, then remount/cull and redraw once.
 */
async function requestCodexModeSwitch() {
    if (!s.root) return;
    const generation = ++codexModeSwitchGeneration;
    const nextMode = s.codexMode;
    setCodexModeSwitchBusy(
        true,
        nextMode === 'dev' ? 'Switching to Edit…' : 'Switching to View…',
    );
    syncCodexModeClass({ deferBoard: true });
    api.updateCodexToolbar?.();
    try {
        await yieldCodexModeSwitchPaint();
        if (generation !== codexModeSwitchGeneration || !s.root) return;

        if (s.codexMode === 'view') {
            s.codexViewBoardMountComplete = false;
            await fillMissingCodexViewNodesChunked();
            if (generation !== codexModeSwitchGeneration || s.codexMode !== 'view' || !s.root) return;
            s.codexViewBoardMountComplete = true;
            if (typeof api.clearCodexNodeCvOffscreenClasses === 'function') {
                api.clearCodexNodeCvOffscreenClasses();
            }
        } else {
            // Cull first so Edit redraws only the viewport board, not every View-mode node.
            const skipAll = s.codexSkipAllEdgeRedraws;
            const skipEdge = s.codexSkipEdgeRedraw;
            s.codexSkipAllEdgeRedraws = true;
            s.codexSkipEdgeRedraw = true;
            updateCodexVirtualScroll();
            s.codexSkipAllEdgeRedraws = skipAll;
            s.codexSkipEdgeRedraw = skipEdge;
        }

        if ((s.codexEdges?.length ?? 0) > 0) {
            s.codexViewModeInitialRenderDone = false;
            redrawCodexEdges({ force: true });
        }
    } finally {
        if (generation === codexModeSwitchGeneration) {
            setCodexModeSwitchBusy(false);
        }
    }
}

function ensureCodexToolbarModeToggle(bar) {
    if (!bar) return;
    let row = bar.querySelector('.codex-toolbar__row--mode-toggle');
    if (!row) {
        row = document.createElement('div');
        row.className = 'codex-toolbar__row codex-toolbar__row--mode-toggle';
        const lbl = document.createElement('label');
        lbl.className = 'codex-toolbar__mode-toggle-label';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'codex-toolbar__mode-toggle';
        cb.title = 'Check to enable Edit Mode (edit nodes, cords, layout). Uncheck for View Mode (read-only, pan/zoom only).';
        cb.addEventListener('change', () => {
            s.codexMode = cb.checked ? 'dev' : 'view';
            persistCodexModePref();
            void requestCodexModeSwitch();
        });
        lbl.appendChild(cb);
        const span = document.createElement('span');
        span.textContent = 'Edit Mode';
        lbl.appendChild(span);
        row.appendChild(lbl);
        const firstRow = bar.querySelector('.codex-toolbar__row');
        if (firstRow) bar.insertBefore(row, firstRow);
        else bar.appendChild(row);
    }
    const cb = row.querySelector('.codex-toolbar__mode-toggle');
    if (cb) cb.checked = s.codexMode === 'dev';
}

api.loadCodexVisualPrefs = loadCodexVisualPrefs;
api.persistCodexVisualPrefs = persistCodexVisualPrefs;
api.loadCodexDebugUiPref = loadCodexDebugUiPref;
api.loadCodexPacketAnimPref = loadCodexPacketAnimPref;
api.loadCodexModePref = loadCodexModePref;
api.persistCodexDebugUiPref = persistCodexDebugUiPref;
api.persistCodexPacketAnimPref = persistCodexPacketAnimPref;
api.persistCodexModePref = persistCodexModePref;
api.syncCodexDebugUiClass = syncCodexDebugUiClass;
api.syncCodexModeClass = syncCodexModeClass;
api.requestCodexModeSwitch = requestCodexModeSwitch;
api.ensureCodexToolbarModeToggle = ensureCodexToolbarModeToggle;
api.resetCodexOpenSessionDefaults = resetCodexOpenSessionDefaults;
