/**
 * Codex-owned connection topology + metadata.
 *
 * A connection exists between A and B when the graph has a path from A to B using
 * only junction (“break”) hops — no other portrait/faction/npc node in between.
 * Metadata (direction, ranges, showInCodex, pruned) lives in the codex JSON
 * `connections` array; archives no longer store connection rows.
 * Relationship wording is shared: saving it on one character writes the swapped
 * directions onto the other character's row.
 */

import { findCodexNodeIdForBioEntity } from '../codex-edge-cords/topology/CodexBioEntityMatching.js';
import { normalizeBioNameLoose } from '../codex-edge-cords/topology/CodexGraphPrimitives.js';
import {
    bioConnectionRowHasNarrativeText,
    bioConnectionRowIsDisplayable,
    bioConnectionRowIsPruned,
} from '../../system-interface/interface-shared/bio-archive/bioArchiveConnectionRows.js';
import {
    mirrorBioConnectionRange,
    normalizeBioArchiveConnectionRow,
    syncLegacyReasoningFieldsFromRanges,
} from '../../system-interface/interface-shared/bio-archive/bioArchiveConnectionRanges.js';

/**
 * @param {string} kind
 */
export function archForConnKind(kind) {
    const k = String(kind || 'hero').toLowerCase();
    if (k === 'faction') return 'factions';
    if (k === 'npc') return 'npcs';
    return 'heroes';
}

/**
 * @param {{ fromId: string, toId: string }[]} edges
 */
function buildUndirectedAdjacency(edges) {
    /** @type {Map<string, Set<string>>} */
    const adj = new Map();
    for (const e of edges || []) {
        if (!e?.fromId || !e?.toId) continue;
        if (!adj.has(e.fromId)) adj.set(e.fromId, new Set());
        if (!adj.has(e.toId)) adj.set(e.toId, new Set());
        adj.get(e.fromId).add(e.toId);
        adj.get(e.toId).add(e.fromId);
    }
    return adj;
}

/**
 * @param {Map<string, object>} byId
 * @param {string} id
 */
function codexNodeIsJunction(byId, id) {
    return byId.get(id)?.kind === 'junction';
}

/**
 * @param {Map<string, object>} byId
 * @param {string} id
 */
function codexNodeIsBioEntity(byId, id) {
    const k = byId.get(id)?.kind;
    return k === 'hero' || k === 'faction' || k === 'npc';
}

/**
 * @param {object} node
 * @returns {{ arch: string, kind: string, name: string } | null}
 */
export function nodeToBioEntity(node) {
    if (!node || !node.kind) return null;
    if (node.kind === 'junction' || node.kind === 'country') return null;
    if (node.kind === 'hero') {
        const name = String(node.heroName || '').trim();
        return name ? { arch: 'heroes', kind: 'hero', name } : null;
    }
    if (node.kind === 'npc') {
        const name = String(node.npcName || '').trim();
        return name ? { arch: 'npcs', kind: 'npc', name } : null;
    }
    if (node.kind === 'faction') {
        const name = String(node.factionDisplay || node.factionFilename || '').trim();
        return name ? { arch: 'factions', kind: 'faction', name } : null;
    }
    return null;
}

/**
 * @param {string} subjectKind
 * @param {string} subjectName
 * @param {string} linkedKind
 * @param {string} linkedName
 */
export function codexConnectionSubjectLinkedKey(subjectKind, subjectName, linkedKind, linkedName) {
    const sk = String(subjectKind || 'hero').toLowerCase();
    const lk = String(linkedKind || 'hero').toLowerCase();
    const sn = normalizeBioNameLoose(subjectName);
    const ln = normalizeBioNameLoose(linkedName);
    return `${sk}\0${sn}\0${lk}\0${ln}`;
}

/** @type {object[]|null} */
let pairFlagCacheRows = null;
/** @type {Map<string, { pruned: boolean, hideInCodex: boolean, hideInIntel: boolean }>|null} */
let pairFlagCache = null;

export function invalidateCodexConnectionPairFlagCache() {
    pairFlagCacheRows = null;
    pairFlagCache = null;
}

/**
 * @param {object[]|null|undefined} metaRows
 * @returns {Map<string, { pruned: boolean, hideInCodex: boolean, hideInIntel: boolean }>}
 */
function ensureCodexConnectionPairFlagCache(metaRows) {
    const rows = metaRows || [];
    if (pairFlagCache && pairFlagCacheRows === rows) return pairFlagCache;

    /** @type {Map<string, { pruned: boolean, hideInCodex: boolean, hideInIntel: boolean }>} */
    const map = new Map();
    for (let i = 0; i < rows.length; i += 1) {
        const row = rows[i];
        if (!row) continue;
        const sk = String(row.subjectKind || 'hero').toLowerCase();
        const sn = String(row.subjectName != null ? row.subjectName : '').trim();
        const lk = String(row.linkedKind || row.kind || 'hero').toLowerCase();
        const ln = String(row.linkedName != null ? row.linkedName : row.name || '').trim();
        if (!sn || !ln) continue;
        const key = codexConnectionSubjectLinkedKey(sk, sn, lk, ln);
        const prev = map.get(key) || { pruned: false, hideInCodex: false, hideInIntel: false };
        if (row.pruned === true) prev.pruned = true;
        if (row.hideInCodex === true) prev.hideInCodex = true;
        if (row.hideInIntel === true) prev.hideInIntel = true;
        map.set(key, prev);
    }
    pairFlagCacheRows = rows;
    pairFlagCache = map;
    return map;
}

/**
 * @param {string} subjectKind
 * @param {string} subjectName
 * @param {string} linkedKind
 * @param {string} linkedName
 * @param {object[]|null|undefined} metaRows
 */
function codexConnectionPairFlags(subjectKind, subjectName, linkedKind, linkedName, metaRows) {
    const cache = ensureCodexConnectionPairFlagCache(metaRows);
    const forward = cache.get(
        codexConnectionSubjectLinkedKey(subjectKind, subjectName, linkedKind, linkedName),
    );
    const reverse = cache.get(
        codexConnectionSubjectLinkedKey(linkedKind, linkedName, subjectKind, subjectName),
    );
    return {
        pruned: !!(forward?.pruned || reverse?.pruned),
        hideInCodex: !!(forward?.hideInCodex || reverse?.hideInCodex),
        hideInIntel: !!(forward?.hideInIntel || reverse?.hideInIntel),
    };
}

/**
 * Bio entities junction-bridged to the subject (no other bio node between).
 * @param {string} subjectKind
 * @param {string} subjectName
 * @param {object[]} nodes
 * @param {{ fromId: string, toId: string }[]} edges
 * @returns {{ kind: string, name: string }[]}
 */
export function listJunctionBridgedLinkedEntitiesForSubject(subjectKind, subjectName, nodes, edges) {
    const seedId = findCodexNodeIdForBioEntity(subjectKind, subjectName, nodes || []);
    if (!seedId) return [];

    const byId = new Map();
    for (const n of nodes || []) {
        if (n?.id) byId.set(n.id, n);
    }

    const adj = buildUndirectedAdjacency(edges);
    const seen = new Set([seedId]);
    const queue = [seedId];
    /** @type {Map<string, { kind: string, name: string }>} */
    const linked = new Map();

    while (queue.length) {
        const cur = queue.shift();
        for (const nb of adj.get(cur) || []) {
            if (seen.has(nb)) continue;
            if (codexNodeIsBioEntity(byId, nb)) {
                if (nb !== seedId) {
                    const ent = nodeToBioEntity(byId.get(nb));
                    if (ent) {
                        const key = `${ent.kind}:${normalizeBioNameLoose(ent.name)}`;
                        if (!linked.has(key)) linked.set(key, { kind: ent.kind, name: ent.name });
                    }
                }
                continue;
            }
            if (codexNodeIsJunction(byId, nb)) {
                seen.add(nb);
                queue.push(nb);
            }
        }
    }

    return [...linked.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * @param {object} row
 * @param {string} subjectKind
 * @param {string} subjectName
 */
function metaRowMatchesSubject(row, subjectKind, subjectName) {
    if (!row) return false;
    const sk = String(row.subjectKind || subjectKind || 'hero').toLowerCase();
    const wantSk = String(subjectKind || 'hero').toLowerCase();
    if (sk !== wantSk) return false;
    const sn = String(row.subjectName != null ? row.subjectName : subjectName).trim();
    const wantSn = String(subjectName || '').trim();
    return normalizeBioNameLoose(sn) === normalizeBioNameLoose(wantSn);
}

/**
 * @param {object} row
 */
export function normalizeCodexConnectionMetaRow(row, subjectKind, subjectName) {
    const base = normalizeBioArchiveConnectionRow(
        {
            kind: row?.kind,
            name: row?.name,
            reasoningSubjectToLinked: row?.reasoningSubjectToLinked,
            reasoningLinkedToSubject: row?.reasoningLinkedToSubject,
            reasoning: row?.reasoning,
            thisEntryLane: row?.thisEntryLane,
            showInCodex: row?.showInCodex,
            hideInCodex: row?.hideInCodex,
            hideInIntel: row?.hideInIntel,
            pruned: row?.pruned,
            ranges: row?.ranges,
        },
        (s) => String(s == null ? '' : s).trim(),
    );
    if (!base) return null;
    return {
        ...base,
        subjectKind: String(subjectKind || 'hero').toLowerCase(),
        subjectName: String(subjectName || '').trim(),
        linkedKind: base.kind,
        linkedName: base.name,
    };
}

/**
 * Display + edit rows for one archive subject, derived from codex graph + stored meta.
 * @param {string} subjectKind
 * @param {string} subjectName
 * @param {object[]} nodes
 * @param {{ fromId: string, toId: string }[]} edges
 * @param {object[]} metaRows
 * @param {{ forEdit?: boolean }} [opts]
 * @returns {object[]}
 */
export function resolveCodexConnectionsForSubject(subjectKind, subjectName, nodes, edges, metaRows, opts = {}) {
    const forEdit = opts.forEdit === true;
    const sk = String(subjectKind || 'hero').toLowerCase();
    const sn = String(subjectName || '').trim();
    if (!sn) return [];

    const linkedFromGraph = listJunctionBridgedLinkedEntitiesForSubject(sk, sn, nodes, edges);
    /** @type {Map<string, object>} */
    const metaByLinked = new Map();
    for (const row of metaRows || []) {
        if (!metaRowMatchesSubject(row, sk, sn)) continue;
        const lk = String(row.linkedKind || row.kind || 'hero').toLowerCase();
        const ln = String(row.linkedName != null ? row.linkedName : row.name || '').trim();
        if (!ln) continue;
        metaByLinked.set(codexConnectionSubjectLinkedKey(sk, sn, lk, ln), row);
    }

    /** @type {object[]} */
    const out = [];
    const seen = new Set();

    for (let i = 0; i < linkedFromGraph.length; i += 1) {
        const { kind, name } = linkedFromGraph[i];
        const key = codexConnectionSubjectLinkedKey(sk, sn, kind, name);
        if (seen.has(key)) continue;
        seen.add(key);

        const stored = metaByLinked.get(key);
        const effectivelyPruned = isCodexConnectionPairPruned(sk, sn, kind, name, metaRows);
        const effectivelyHiddenInIntel = isCodexConnectionPairHiddenInIntel(
            sk,
            sn,
            kind,
            name,
            metaRows,
        );
        const row = stored
            ? {
                kind: String(stored.linkedKind || stored.kind || kind).toLowerCase(),
                name: String(stored.linkedName != null ? stored.linkedName : stored.name || name).trim(),
                reasoningSubjectToLinked: stored.reasoningSubjectToLinked ?? '',
                reasoningLinkedToSubject: stored.reasoningLinkedToSubject ?? '',
                thisEntryLane: stored.thisEntryLane ?? 'A',
                showInCodex: stored.showInCodex === true,
                hideInCodex: stored.hideInCodex === true,
                hideInIntel: effectivelyHiddenInIntel,
                pruned: effectivelyPruned,
                ranges: Array.isArray(stored.ranges) ? stored.ranges : undefined,
            }
            : {
                kind,
                name,
                reasoningSubjectToLinked: '',
                reasoningLinkedToSubject: '',
                thisEntryLane: 'A',
                pruned: effectivelyPruned,
                hideInIntel: effectivelyHiddenInIntel,
            };

        const shared = borrowSharedNarrativeFromReverse(row, sk, sn, metaRows, !!stored);
        if (!forEdit && effectivelyPruned) continue;
        if (!forEdit && !bioConnectionRowIsDisplayable(shared)) continue;
        out.push(shared);
    }

    for (const row of metaRows || []) {
        if (!metaRowMatchesSubject(row, sk, sn)) continue;
        if (!bioConnectionRowHasNarrativeText(row) && !(Array.isArray(row.ranges) && row.ranges.length)) {
            continue;
        }
        const lk = String(row.linkedKind || row.kind || 'hero').toLowerCase();
        const ln = String(row.linkedName != null ? row.linkedName : row.name || '').trim();
        if (!ln) continue;
        const key = codexConnectionSubjectLinkedKey(sk, sn, lk, ln);
        if (seen.has(key)) continue;
        const effectivelyPruned = isCodexConnectionPairPruned(sk, sn, lk, ln, metaRows);
        const effectivelyHiddenInIntel = isCodexConnectionPairHiddenInIntel(sk, sn, lk, ln, metaRows);
        if (!forEdit && effectivelyPruned) continue;
        seen.add(key);
        const nextRow = {
            kind: lk,
            name: ln,
            reasoningSubjectToLinked: row.reasoningSubjectToLinked ?? '',
            reasoningLinkedToSubject: row.reasoningLinkedToSubject ?? '',
            thisEntryLane: row.thisEntryLane ?? 'A',
            showInCodex: row.showInCodex === true,
            hideInCodex: row.hideInCodex === true,
            hideInIntel: effectivelyHiddenInIntel,
            pruned: effectivelyPruned,
            ranges: Array.isArray(row.ranges) ? row.ranges : undefined,
        };
        if (!forEdit && !bioConnectionRowIsDisplayable(nextRow)) continue;
        out.push(nextRow);
    }

    return out;
}

/**
 * @param {object[]} rows
 * @param {string} subjectKind
 * @param {string} subjectName
 * @param {string} linkedKind
 * @param {string} linkedName
 * @returns {number}
 */
function findCodexMetaRowIndex(rows, subjectKind, subjectName, linkedKind, linkedName) {
    const key = codexConnectionSubjectLinkedKey(subjectKind, subjectName, linkedKind, linkedName);
    for (let i = 0; i < (rows || []).length; i += 1) {
        const row = rows[i];
        if (!metaRowMatchesSubject(row, subjectKind, subjectName)) continue;
        const lk = String(row.linkedKind || row.kind || 'hero').toLowerCase();
        const ln = String(row.linkedName != null ? row.linkedName : row.name || '').trim();
        if (codexConnectionSubjectLinkedKey(subjectKind, subjectName, lk, ln) === key) return i;
    }
    return -1;
}

/**
 * Faction ↔ hero/npc uses one relationship line. Hero ↔ hero keeps both directions.
 * @param {string} kindA
 * @param {string} kindB
 */
function isFactionHeroNpcMixedPair(kindA, kindB) {
    const a = String(kindA || 'hero').toLowerCase();
    const b = String(kindB || 'hero').toLowerCase();
    if (a === b) return false;
    const faction = a === 'faction' || b === 'faction';
    const person = a === 'hero' || a === 'npc' || b === 'hero' || b === 'npc';
    return faction && person;
}

/**
 * Swap directional wording so the other character's editor shows the same lines
 * on the matching arrows.
 * @param {object} sourceRow
 * @param {string} reverseSubjectKind character the mirrored row belongs to
 * @param {string} reverseLinkedKind the other character, as seen from that row
 */
function buildMirroredNarrative(sourceRow, reverseSubjectKind, reverseLinkedKind) {
    let toLinked = String(sourceRow?.reasoningLinkedToSubject || '').trim();
    let toSubject = String(sourceRow?.reasoningSubjectToLinked || '').trim();
    let ranges = (Array.isArray(sourceRow?.ranges) ? sourceRow.ranges : [])
        .map((range) => mirrorBioConnectionRange(range))
        .filter((range) => range && String(range.startEvent || '').trim());

    if (isFactionHeroNpcMixedPair(reverseSubjectKind, reverseLinkedKind)) {
        const reverseIsFaction = String(reverseSubjectKind || '').toLowerCase() === 'faction';
        if (reverseIsFaction) {
            const text = (toLinked || toSubject).trim();
            toLinked = text;
            toSubject = '';
            ranges = ranges.map((range) => ({
                ...range,
                reasoningSubjectToLinked: String(
                    range.reasoningSubjectToLinked || range.reasoningLinkedToSubject || '',
                ).trim(),
                reasoningLinkedToSubject: '',
            }));
        } else {
            const text = (toSubject || toLinked).trim();
            toSubject = text;
            toLinked = '';
            ranges = ranges.map((range) => ({
                ...range,
                reasoningLinkedToSubject: String(
                    range.reasoningLinkedToSubject || range.reasoningSubjectToLinked || '',
                ).trim(),
                reasoningSubjectToLinked: '',
            }));
        }
    }

    const lane = isFactionHeroNpcMixedPair(reverseSubjectKind, reverseLinkedKind)
        ? (String(reverseSubjectKind || '').toLowerCase() === 'faction' ? 'A' : 'B')
        : (String(sourceRow?.thisEntryLane || 'A').toUpperCase() === 'B' ? 'B' : 'A');

    /** @type {Record<string, unknown>} */
    const out = {
        reasoningSubjectToLinked: toLinked,
        reasoningLinkedToSubject: toSubject,
        thisEntryLane: lane,
    };
    if (ranges.length) {
        out.ranges = ranges;
        syncLegacyReasoningFieldsFromRanges(out);
    }
    return out;
}

/**
 * Connection exists on both characters, but wording may have been saved on only one.
 * Fill an empty row from the other character's line, with directions swapped.
 * @param {object} row
 * @param {string} subjectKind
 * @param {string} subjectName
 * @param {object[]} metaRows
 * @param {boolean} hadStored
 */
function borrowSharedNarrativeFromReverse(row, subjectKind, subjectName, metaRows, hadStored) {
    if (!row || bioConnectionRowHasNarrativeText(row)) return row;
    const linkedKind = String(row.kind || 'hero').toLowerCase();
    const linkedName = String(row.name || '').trim();
    if (!linkedName) return row;
    const idx = findCodexMetaRowIndex(metaRows, linkedKind, linkedName, subjectKind, subjectName);
    if (idx < 0) return row;
    const rev = metaRows[idx];
    if (!bioConnectionRowHasNarrativeText(rev)) return row;
    const narrative = buildMirroredNarrative(rev, subjectKind, linkedKind);
    const next = {
        ...row,
        reasoningSubjectToLinked: narrative.reasoningSubjectToLinked ?? '',
        reasoningLinkedToSubject: narrative.reasoningLinkedToSubject ?? '',
    };
    if (!hadStored) next.thisEntryLane = narrative.thisEntryLane;
    if (Array.isArray(narrative.ranges) && narrative.ranges.length) next.ranges = narrative.ranges;
    return next;
}

/**
 * Write this character's relationship text onto the other character's row.
 * @param {object[]} rows
 * @param {string} subjectKind
 * @param {string} subjectName
 * @param {object} sourceRow
 */
function mirrorCodexConnectionNarrativeOnReverseSubject(rows, subjectKind, subjectName, sourceRow) {
    const sk = String(subjectKind || 'hero').toLowerCase();
    const sn = String(subjectName || '').trim();
    const rsk = String(sourceRow?.linkedKind || sourceRow?.kind || 'hero').toLowerCase();
    const rsn = String(sourceRow?.linkedName || sourceRow?.name || '').trim();
    if (!sn || !rsn) return;
    if (
        codexConnectionSubjectLinkedKey(sk, sn, rsk, rsn)
        === codexConnectionSubjectLinkedKey(rsk, rsn, sk, sn)
    ) {
        return;
    }

    const narrative = buildMirroredNarrative(sourceRow, rsk, sk);
    const hasText = bioConnectionRowHasNarrativeText(narrative);
    const idx = findCodexMetaRowIndex(rows, rsk, rsn, sk, sn);

    if (idx >= 0) {
        const prev = rows[idx];
        const nextRow = {
            ...prev,
            reasoningSubjectToLinked: narrative.reasoningSubjectToLinked ?? '',
            reasoningLinkedToSubject: narrative.reasoningLinkedToSubject ?? '',
        };
        if (Array.isArray(narrative.ranges) && narrative.ranges.length) nextRow.ranges = narrative.ranges;
        else delete nextRow.ranges;
        rows[idx] = nextRow;
        return;
    }

    if (!hasText) return;

    const mirror = normalizeCodexConnectionMetaRow(
        {
            kind: sk,
            name: sn,
            reasoningSubjectToLinked: narrative.reasoningSubjectToLinked,
            reasoningLinkedToSubject: narrative.reasoningLinkedToSubject,
            thisEntryLane: narrative.thisEntryLane,
            ranges: narrative.ranges,
        },
        rsk,
        rsn,
    );
    if (mirror) rows.push(mirror);
}

/**
 * Keep prune state symmetric — a connection belongs to both archive entries.
 * @param {object[]} rows
 * @param {string} subjectKind
 * @param {string} subjectName
 * @param {string} linkedKind
 * @param {string} linkedName
 * @param {boolean} pruned
 */
function mirrorCodexConnectionPruneOnReverseSubject(rows, subjectKind, subjectName, linkedKind, linkedName, pruned) {
    const rsk = String(linkedKind || 'hero').toLowerCase();
    const rsn = String(linkedName || '').trim();
    const sk = String(subjectKind || 'hero').toLowerCase();
    const sn = String(subjectName || '').trim();
    if (!rsn || !sn) return;

    const revKey = codexConnectionSubjectLinkedKey(rsk, rsn, sk, sn);
    let idx = -1;
    for (let i = 0; i < (rows || []).length; i += 1) {
        const row = rows[i];
        if (!metaRowMatchesSubject(row, rsk, rsn)) continue;
        const lk = String(row.linkedKind || row.kind || 'hero').toLowerCase();
        const ln = String(row.linkedName != null ? row.linkedName : row.name || '').trim();
        if (codexConnectionSubjectLinkedKey(rsk, rsn, lk, ln) === revKey) {
            idx = i;
            break;
        }
    }

    if (pruned) {
        if (idx >= 0) {
            rows[idx] = { ...rows[idx], pruned: true };
            return;
        }
        const mirror = normalizeCodexConnectionMetaRow(
            {
                kind: sk,
                name: sn,
                pruned: true,
                thisEntryLane: 'A',
            },
            rsk,
            rsn,
        );
        if (mirror) rows.push(mirror);
        return;
    }

    if (idx >= 0 && rows[idx].pruned === true) {
        const nextRow = { ...rows[idx] };
        delete nextRow.pruned;
        rows[idx] = nextRow;
    }
}

/**
 * Replace stored meta rows for one subject with editor output; keep other subjects' rows.
 * @param {object[]} metaRows
 * @param {string} subjectKind
 * @param {string} subjectName
 * @param {object[]} editorRows
 * @param {object[]} nodes
 * @param {{ fromId: string, toId: string }[]} edges
 */
export function mergeCodexConnectionMetaForSubject(metaRows, subjectKind, subjectName, editorRows, nodes, edges) {
    const sk = String(subjectKind || 'hero').toLowerCase();
    const sn = String(subjectName || '').trim();
    const allowed = new Set(
        listJunctionBridgedLinkedEntitiesForSubject(sk, sn, nodes, edges).map(
            (e) => codexConnectionSubjectLinkedKey(sk, sn, e.kind, e.name),
        ),
    );

    const kept = (metaRows || []).filter((r) => !metaRowMatchesSubject(r, sk, sn));
    const next = [...kept];
    /** @type {Set<string>} */
    const editorPairKeys = new Set();

    for (const raw of editorRows || []) {
        const normalized = normalizeCodexConnectionMetaRow(raw, sk, sn);
        if (!normalized || !normalized.linkedName) continue;
        const pairKey = codexConnectionSubjectLinkedKey(
            sk,
            sn,
            normalized.linkedKind,
            normalized.linkedName,
        );
        if (!allowed.has(pairKey) && !bioConnectionRowHasNarrativeText(normalized)) {
            if (!(Array.isArray(normalized.ranges) && normalized.ranges.length)) continue;
        }
        editorPairKeys.add(pairKey);
        next.push(normalized);
        mirrorCodexConnectionPruneOnReverseSubject(
            next,
            sk,
            sn,
            normalized.linkedKind,
            normalized.linkedName,
            normalized.pruned === true,
        );
        mirrorCodexConnectionHideOnReverseSubject(
            next,
            sk,
            sn,
            normalized.linkedKind,
            normalized.linkedName,
            normalized.hideInCodex === true,
        );
        mirrorCodexConnectionHideInIntelOnReverseSubject(
            next,
            sk,
            sn,
            normalized.linkedKind,
            normalized.linkedName,
            normalized.hideInIntel === true,
        );
        mirrorCodexConnectionNarrativeOnReverseSubject(next, sk, sn, normalized);
    }

    for (const row of metaRows || []) {
        if (!metaRowMatchesSubject(row, sk, sn) || row.pruned !== true) continue;
        const lk = String(row.linkedKind || row.kind || 'hero').toLowerCase();
        const ln = String(row.linkedName != null ? row.linkedName : row.name || '').trim();
        if (!ln) continue;
        const pairKey = codexConnectionSubjectLinkedKey(sk, sn, lk, ln);
        if (!allowed.has(pairKey) || editorPairKeys.has(pairKey)) continue;
        const normalized = normalizeCodexConnectionMetaRow(row, sk, sn);
        if (!normalized) continue;
        next.push(normalized);
        mirrorCodexConnectionPruneOnReverseSubject(
            next,
            sk,
            sn,
            normalized.linkedKind,
            normalized.linkedName,
            true,
        );
    }

    for (const row of metaRows || []) {
        if (!metaRowMatchesSubject(row, sk, sn) || row.hideInCodex !== true) continue;
        const lk = String(row.linkedKind || row.kind || 'hero').toLowerCase();
        const ln = String(row.linkedName != null ? row.linkedName : row.name || '').trim();
        if (!ln) continue;
        const pairKey = codexConnectionSubjectLinkedKey(sk, sn, lk, ln);
        if (!allowed.has(pairKey) || editorPairKeys.has(pairKey)) continue;
        const normalized = normalizeCodexConnectionMetaRow(row, sk, sn);
        if (!normalized) continue;
        next.push(normalized);
        mirrorCodexConnectionHideOnReverseSubject(
            next,
            sk,
            sn,
            normalized.linkedKind,
            normalized.linkedName,
            true,
        );
    }

    for (const row of metaRows || []) {
        if (!metaRowMatchesSubject(row, sk, sn) || row.hideInIntel !== true) continue;
        const lk = String(row.linkedKind || row.kind || 'hero').toLowerCase();
        const ln = String(row.linkedName != null ? row.linkedName : row.name || '').trim();
        if (!ln) continue;
        const pairKey = codexConnectionSubjectLinkedKey(sk, sn, lk, ln);
        if (!allowed.has(pairKey) || editorPairKeys.has(pairKey)) continue;
        const normalized = normalizeCodexConnectionMetaRow(row, sk, sn);
        if (!normalized) continue;
        next.push(normalized);
        mirrorCodexConnectionHideInIntelOnReverseSubject(
            next,
            sk,
            sn,
            normalized.linkedKind,
            normalized.linkedName,
            true,
        );
    }

    return next;
}

/**
 * @param {object[]} rows
 * @param {string} subjectKind
 * @param {string} subjectName
 * @param {string} linkedKind
 * @param {string} linkedName
 * @param {'hideInCodex'|'hideInIntel'} flag
 * @param {boolean} hidden
 */
function mirrorCodexConnectionFlagOnReverseSubject(
    rows,
    subjectKind,
    subjectName,
    linkedKind,
    linkedName,
    flag,
    hidden,
) {
    const rsk = String(linkedKind || 'hero').toLowerCase();
    const rsn = String(linkedName || '').trim();
    const sk = String(subjectKind || 'hero').toLowerCase();
    const sn = String(subjectName || '').trim();
    if (!rsn || !sn || (flag !== 'hideInCodex' && flag !== 'hideInIntel')) return;

    const revKey = codexConnectionSubjectLinkedKey(rsk, rsn, sk, sn);
    let idx = -1;
    for (let i = 0; i < (rows || []).length; i += 1) {
        const row = rows[i];
        if (!metaRowMatchesSubject(row, rsk, rsn)) continue;
        const lk = String(row.linkedKind || row.kind || 'hero').toLowerCase();
        const ln = String(row.linkedName != null ? row.linkedName : row.name || '').trim();
        if (codexConnectionSubjectLinkedKey(rsk, rsn, lk, ln) === revKey) {
            idx = i;
            break;
        }
    }

    if (hidden) {
        if (idx >= 0) {
            rows[idx] = { ...rows[idx], [flag]: true };
            return;
        }
        const mirror = normalizeCodexConnectionMetaRow(
            {
                kind: sk,
                name: sn,
                [flag]: true,
                thisEntryLane: 'A',
            },
            rsk,
            rsn,
        );
        if (mirror) rows.push(mirror);
        return;
    }

    if (idx >= 0 && rows[idx][flag] === true) {
        const nextRow = { ...rows[idx] };
        delete nextRow[flag];
        rows[idx] = nextRow;
    }
}

/**
 * Keep hide-in-codex state symmetric — a connection belongs to both archive entries.
 * @param {object[]} rows
 * @param {string} subjectKind
 * @param {string} subjectName
 * @param {string} linkedKind
 * @param {string} linkedName
 * @param {boolean} hidden
 */
function mirrorCodexConnectionHideOnReverseSubject(rows, subjectKind, subjectName, linkedKind, linkedName, hidden) {
    mirrorCodexConnectionFlagOnReverseSubject(
        rows,
        subjectKind,
        subjectName,
        linkedKind,
        linkedName,
        'hideInCodex',
        hidden,
    );
}

/**
 * Keep hide-in-intel state symmetric — independent of Codex cord visibility.
 * @param {object[]} rows
 * @param {string} subjectKind
 * @param {string} subjectName
 * @param {string} linkedKind
 * @param {string} linkedName
 * @param {boolean} hidden
 */
function mirrorCodexConnectionHideInIntelOnReverseSubject(
    rows,
    subjectKind,
    subjectName,
    linkedKind,
    linkedName,
    hidden,
) {
    mirrorCodexConnectionFlagOnReverseSubject(
        rows,
        subjectKind,
        subjectName,
        linkedKind,
        linkedName,
        'hideInIntel',
        hidden,
    );
}

/**
 * @param {string} subjectKind
 * @param {string} subjectName
 * @param {string} linkedKind
 * @param {string} linkedName
 * @param {object[]} metaRows
 * @param {'hideInCodex'|'hideInIntel'} flag
 */
function isCodexConnectionPairFlagged(subjectKind, subjectName, linkedKind, linkedName, metaRows, flag) {
    const flags = codexConnectionPairFlags(subjectKind, subjectName, linkedKind, linkedName, metaRows);
    return flags[flag] === true;
}

/**
 * @param {string} subjectKind
 * @param {string} subjectName
 * @param {string} linkedKind
 * @param {string} linkedName
 * @param {object[]} metaRows
 */
export function isCodexConnectionPairHiddenInCodex(subjectKind, subjectName, linkedKind, linkedName, metaRows) {
    return isCodexConnectionPairFlagged(
        subjectKind,
        subjectName,
        linkedKind,
        linkedName,
        metaRows,
        'hideInCodex',
    );
}

/**
 * @param {string} subjectKind
 * @param {string} subjectName
 * @param {string} linkedKind
 * @param {string} linkedName
 * @param {object[]} metaRows
 */
export function isCodexConnectionPairHiddenInIntel(subjectKind, subjectName, linkedKind, linkedName, metaRows) {
    return isCodexConnectionPairFlagged(
        subjectKind,
        subjectName,
        linkedKind,
        linkedName,
        metaRows,
        'hideInIntel',
    );
}

/**
 * @param {string} subjectKind
 * @param {string} subjectName
 * @param {string} linkedKind
 * @param {string} linkedName
 * @param {object[]} metaRows
 */
export function isCodexConnectionPairPruned(subjectKind, subjectName, linkedKind, linkedName, metaRows) {
    return codexConnectionPairFlags(subjectKind, subjectName, linkedKind, linkedName, metaRows).pruned;
}

/**
 * @param {object[]} metaRows
 */
export function normalizeCodexConnectionMetaList(metaRows) {
    if (!Array.isArray(metaRows)) return [];
    const out = [];
    for (let i = 0; i < metaRows.length; i += 1) {
        const r = metaRows[i];
        if (!r) continue;
        const sk = String(r.subjectKind || 'hero').toLowerCase();
        const sn = String(r.subjectName || '').trim();
        const normalized = normalizeCodexConnectionMetaRow(r, sk, sn);
        if (normalized) out.push(normalized);
    }
    return out;
}
