/**
 * Suppress portrait/cord transitions while many Codex nodes change state at once
 * (filter chips, Clear, AND/OR, dock page turns).
 */

import { s } from '../../codex-canvas/core/canvasSession.js';

/** @type {number} */
let bulkStateDepth = 0;
/** @type {number} */
let bulkStateClearRaf = 0;

export function beginCodexBulkNodeState() {
    if (!s.root) return;
    bulkStateDepth += 1;
    s.root.classList.add('codex--bulk-state');
}

export function endCodexBulkNodeState() {
    if (!s.root) return;
    bulkStateDepth = Math.max(0, bulkStateDepth - 1);
    if (bulkStateDepth > 0) return;
    if (bulkStateClearRaf) cancelAnimationFrame(bulkStateClearRaf);
    bulkStateClearRaf = requestAnimationFrame(() => {
        bulkStateClearRaf = requestAnimationFrame(() => {
            bulkStateClearRaf = 0;
            if (bulkStateDepth === 0) s.root?.classList.remove('codex--bulk-state');
        });
    });
}
