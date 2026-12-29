/**
 * Virtual scrolling for Codex nodes in **dev** mode.
 * View mode keeps a full static DOM board so pan stays CSS-transform-only.
 */

import {
    computeCodexVirtualViewportBounds,
    isCodexNodeInVirtualViewport
} from '../../codex-controls-ui/camera/viewport/CodexCanvasTuning.js';
import { hydrateCodexPortraitImagesInViewport } from '../lazy-images/CodexImageLazyLoad.js';
import { syncCodexEditEdgeLayerToViewport } from '../redraw/CodexEdgeRedraw.js?v=cf9';

/** @type {CodexVirtualScrollRuntime|null} */
let _rt = null;

/** @type {number} */
let codexVirtualScrollRaf = 0;

/**
 * @typedef {object} CodexVirtualScrollRuntime
 * @property {() => HTMLElement|null} getRoot
 * @property {() => HTMLElement|null} getWorldEl
 * @property {() => object[]} getAllNodes
 * @property {() => Set<string>} getRenderedNodeIds
 * @property {() => Map<string, HTMLElement>} getNodeElementsMap
 * @property {() => 'dev'|'view'} getMode
 * @property {() => boolean} [getViewBoardMountComplete]
 * @property {() => { panX: number, panY: number, zoom: number }} getViewPanZoom
 * @property {() => { skipAll: boolean, skipEdge: boolean }} getSkipEdgeRedrawFlags
 * @property {(skipAll: boolean, skipEdge: boolean) => void} setSkipEdgeRedrawFlags
 * @property {() => boolean} getPerfDebug
 * @property {(node: object, extraOpts?: object) => void} placeLoadedCodexNodeRecord
 * @property {() => void} redrawCodexEdges
 * @property {() => void} scheduleRedrawCodexEdges
 * @property {() => void} [syncCodexTargetedSelectionDom]
 */

export function registerCodexVirtualScrollRuntime(rt) {
    _rt = rt;
}

export function unregisterCodexVirtualScrollRuntime() {
    if (codexVirtualScrollRaf) {
        cancelAnimationFrame(codexVirtualScrollRaf);
        codexVirtualScrollRaf = 0;
    }
    if (_rt) {
        clearCodexVirtualScroll();
    }
    _rt = null;
}

/**
 * @param {{ mountOnly?: boolean }} [opts] ignored — kept for call-site compatibility
 */
export function scheduleUpdateCodexVirtualScroll(opts = {}) {
    void opts;
    if (codexVirtualScrollRaf || !_rt) return;
    codexVirtualScrollRaf = requestAnimationFrame(() => {
        codexVirtualScrollRaf = 0;
        updateCodexVirtualScroll();
    });
}

function yieldCodexVirtualScrollPaint() {
    return new Promise((resolve) => {
        requestAnimationFrame(() => resolve());
    });
}

/**
 * View-mode remount in short turns so a mode switch can paint its busy state
 * and keep the page responsive while missing nodes come back.
 * @returns {Promise<number>} nodes placed
 */
export async function fillMissingCodexViewNodesChunked() {
    if (!_rt || _rt.getMode() !== 'view') return 0;
    const root = _rt.getRoot();
    const allNodes = _rt.getAllNodes();
    if (!root || !allNodes.length) return 0;

    const renderedIds = _rt.getRenderedNodeIds();
    const world = _rt.getWorldEl() || root;
    const budgetMs = 12;
    let placed = 0;
    let i = 0;

    while (i < allNodes.length) {
        if (_rt.getMode() !== 'view') break;
        const turnStart = performance.now();
        const frag = document.createDocumentFragment();
        let turnCount = 0;
        while (i < allNodes.length && turnCount < 120) {
            const node = allNodes[i++];
            if (!node?.id || renderedIds.has(node.id)) continue;
            _rt.placeLoadedCodexNodeRecord(node, { mountParent: frag });
            renderedIds.add(node.id);
            placed += 1;
            turnCount += 1;
            if (performance.now() - turnStart >= budgetMs) break;
        }
        if (frag.childNodes.length) world.appendChild(frag);
        if (i < allNodes.length) await yieldCodexVirtualScrollPaint();
    }

    if (placed > 0) hydrateCodexPortraitImagesInViewport(root);
    return placed;
}

/** Virtual Scrolling: Render only visible nodes, remove off-screen ones (dev). */
export function updateCodexVirtualScroll() {
    if (!_rt) return;
    const root = _rt.getRoot();
    const allNodes = _rt.getAllNodes();
    if (!root || !allNodes.length) return;

    const CODEX_PERFORMANCE_DEBUG = _rt.getPerfDebug();
    const startTime = performance.now();
    const renderedIds = _rt.getRenderedNodeIds();
    const nodeElements = _rt.getNodeElementsMap();

    // View mode: static full board — never cull; only fill any missing ids.
    if (_rt.getMode() === 'view') {
        let placed = 0;
        for (const node of allNodes) {
            if (renderedIds.has(node.id)) continue;
            _rt.placeLoadedCodexNodeRecord(node);
            renderedIds.add(node.id);
            placed += 1;
        }
        if (placed > 0) hydrateCodexPortraitImagesInViewport(root);
        if (CODEX_PERFORMANCE_DEBUG) {
            console.log(`[Codex Perf] View Mode fill-missing ${placed} in ${(performance.now() - startTime).toFixed(1)}ms`);
        }
        return;
    }

    const { panX, panY, zoom } = _rt.getViewPanZoom();
    const viewport = computeCodexVirtualViewportBounds(
        { clientWidth: root.clientWidth, clientHeight: root.clientHeight },
        { panX, panY, zoom }
    );

    const visibleNodeIds = new Set();
    const nodesToRender = [];

    for (const node of allNodes) {
        if (isCodexNodeInVirtualViewport(node, viewport)) {
            visibleNodeIds.add(node.id);
            if (!renderedIds.has(node.id)) {
                nodesToRender.push(node);
            }
        }
    }

    const nodesToRemove = [];
    for (const id of renderedIds) {
        if (!visibleNodeIds.has(id)) nodesToRemove.push(id);
    }

    for (const id of nodesToRemove) {
        const el = nodeElements.get(id);
        if (el) {
            el.remove();
            renderedIds.delete(id);
            nodeElements.delete(id);
        }
    }

    for (const node of nodesToRender) {
        _rt.placeLoadedCodexNodeRecord(node);
        renderedIds.add(node.id);
    }

    if (nodesToRender.length > 0) {
        hydrateCodexPortraitImagesInViewport(root);
    }

    const { skipAll, skipEdge } = _rt.getSkipEdgeRedrawFlags();
    // Unchanged mounts keep the current cords. Pan/zoom already redraw on gesture end.
    if ((nodesToRender.length > 0 || nodesToRemove.length > 0) && !skipAll && !skipEdge) {
        if (!syncCodexEditEdgeLayerToViewport()) {
            _rt.scheduleRedrawCodexEdges();
        }
    }

    if (typeof _rt.syncCodexTargetedSelectionDom === 'function') {
        _rt.syncCodexTargetedSelectionDom();
    }

    if (CODEX_PERFORMANCE_DEBUG) {
        console.log(`[Codex Perf] updateCodexVirtualScroll completed in ${(performance.now() - startTime).toFixed(2)}ms`);
    }
}

/**
 * Edit-mode viewport remount in short turns so pan/zoom can resume while nodes catch up.
 * @param {{ shouldContinue?: () => boolean }} [opts]
 * @returns {Promise<{ changed: boolean }>}
 */
export async function updateCodexVirtualScrollChunked(opts = {}) {
    const shouldContinue = typeof opts.shouldContinue === 'function' ? opts.shouldContinue : () => true;
    if (!_rt || _rt.getMode() === 'view') {
        updateCodexVirtualScroll();
        return { changed: false };
    }
    const root = _rt.getRoot();
    const allNodes = _rt.getAllNodes();
    if (!root || !allNodes.length) return { changed: false };

    const renderedIds = _rt.getRenderedNodeIds();
    const nodeElements = _rt.getNodeElementsMap();
    const { panX, panY, zoom } = _rt.getViewPanZoom();
    const viewport = computeCodexVirtualViewportBounds(
        { clientWidth: root.clientWidth, clientHeight: root.clientHeight },
        { panX, panY, zoom }
    );

    const visibleNodeIds = new Set();
    const nodesToRender = [];
    for (const node of allNodes) {
        if (isCodexNodeInVirtualViewport(node, viewport)) {
            visibleNodeIds.add(node.id);
            if (!renderedIds.has(node.id)) nodesToRender.push(node);
        }
    }

    const nodesToRemove = [];
    for (const id of renderedIds) {
        if (!visibleNodeIds.has(id)) nodesToRemove.push(id);
    }
    for (const id of nodesToRemove) {
        const el = nodeElements.get(id);
        if (el) {
            el.remove();
            renderedIds.delete(id);
            nodeElements.delete(id);
        }
    }

    const world = _rt.getWorldEl() || root;
    let i = 0;
    while (i < nodesToRender.length) {
        if (!shouldContinue()) break;
        const turnStart = performance.now();
        const frag = document.createDocumentFragment();
        let turnCount = 0;
        while (i < nodesToRender.length && turnCount < 80) {
            const node = nodesToRender[i++];
            if (!node?.id || renderedIds.has(node.id)) continue;
            _rt.placeLoadedCodexNodeRecord(node, { mountParent: frag });
            renderedIds.add(node.id);
            turnCount += 1;
            if (performance.now() - turnStart >= 12) break;
        }
        if (frag.childNodes.length) world.appendChild(frag);
        if (i < nodesToRender.length) await yieldCodexVirtualScrollPaint();
    }

    if (nodesToRender.length > 0) hydrateCodexPortraitImagesInViewport(root);
    if (typeof _rt.syncCodexTargetedSelectionDom === 'function') {
        _rt.syncCodexTargetedSelectionDom();
    }
    return { changed: nodesToRender.length > 0 || nodesToRemove.length > 0 };
}

/** Clear all rendered nodes from DOM (keeps model in `s.codexAllNodes` on the canvas). */
export function clearCodexVirtualScroll() {
    if (!_rt) return;
    _rt.getRenderedNodeIds().clear();
    _rt.getNodeElementsMap().clear();
    const world = _rt.getWorldEl();
    if (world) {
        world.querySelectorAll('.codex-node').forEach((el) => el.remove());
    }
}
