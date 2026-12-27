/**
 * In-memory store for Dialogue Theater conversation entries.
 * Persists to localStorage and, on the dev server, src/data/dialogue-theater/conversations.json.
 */

import { FILES } from '../../../data/registry.js';
import { fetchJsonWithTimeout } from '../../system-interface/interface-left-panel/event-system/data/fetchWithTimeout.js';
import { updateStatus } from '../../universal-features/atlas-mode-runtime/statusFeed.js';
import {
    buildBlankConversationRecord,
    buildBlankChatterRecord,
    normalizeConversationRecord,
} from './dialogueTheaterConversationSchema.js';
import {
    DIALOGUE_THEATER_ENTRY_CHATTER,
    DIALOGUE_THEATER_ENTRY_DIALOGUE,
    isChatterEntry,
} from './dialogueTheaterEntryType.js';
import { nextConversationNumber, isNumberedConversationName, isUnknownDialogueHero } from './dialogueTheaterConversationValidation.js';
import {
    applyHeroicRendersToConversations,
    loadDialogueTheaterAssets,
    loadDialogueTheaterHeroes,
    shouldUpgradeDialogueLineRender,
} from './loadDialogueTheaterAssets.js';
import { resolveManifestHeroId } from '../../system-interface/interface-filter-menu/buttons/filterKeyMapping.js';
import { DIALOGUE_THEATER_RETIRED_WORKING_TAGS } from '../dialogue-theater-list/dialogueTheaterEraFilter.js';
import {
    buildDialogueTheaterBundleStamp,
    buildDialogueTheaterBundleStampFromSerialized,
    clearDialogueTheaterBundleStamp,
    readStoredDialogueTheaterBundleStamp,
    writeDialogueTheaterBundleStamp,
} from './dialogueTheaterBundleStamp.js';

export const DIALOGUE_THEATER_LOCALSTORAGE_KEY = 'dialogueTheaterConversations';
export const DIALOGUE_THEATER_DELETED_IDS_KEY = 'dialogueTheaterDeletedConversationIds';
export const DIALOGUE_THEATER_NAME_RESET_KEY = 'dialogueTheaterNameResetAt';
export const DIALOGUE_THEATER_TAGS_RESET_KEY = 'dialogueTheaterTagsResetAt';
const FILE_URL = FILES.dialogueTheater.conversations;
const RETIRED_WORKING_TAGS = new Set(DIALOGUE_THEATER_RETIRED_WORKING_TAGS);
const EXPORT_FILENAME = 'dialogue-theater-export.json';

/**
 * @param {unknown} err
 * @returns {boolean}
 */
function isQuotaExceededError(err) {
    if (!err || typeof err !== 'object') return false;
    const e = /** @type {{ name?: string, code?: number }} */ (err);
    return (
        e.name === 'QuotaExceededError'
        || e.name === 'NS_ERROR_DOM_QUOTA_REACHED'
        || e.code === 22
        || e.code === 1014
    );
}

/**
 * Escape hatch: `?resetDialogue=1` drops cached theater conversations and reloads from the bundle.
 * @returns {boolean}
 */
function consumeResetDialogueUrlParam() {
    if (typeof window === 'undefined') return false;
    try {
        const params = new URLSearchParams(window.location.search);
        if (params.get('resetDialogue') !== '1') return false;
        localStorage.removeItem(DIALOGUE_THEATER_LOCALSTORAGE_KEY);
        localStorage.removeItem(DIALOGUE_THEATER_DELETED_IDS_KEY);
        localStorage.removeItem(DIALOGUE_THEATER_NAME_RESET_KEY);
        localStorage.removeItem(DIALOGUE_THEATER_TAGS_RESET_KEY);
        clearDialogueTheaterBundleStamp();
        params.delete('resetDialogue');
        const nextSearch = params.toString();
        const nextUrl =
            window.location.pathname + (nextSearch ? `?${nextSearch}` : '') + window.location.hash;
        window.history.replaceState(null, '', nextUrl);
        return true;
    } catch (_) {
        return false;
    }
}

/** @typedef {{ id: string, entryType?: 'dialogue'|'chatter', name: string, status: 'active'|'removed', eraName: string, tags: string[], mapChoices?: string[], skinChoices?: string[], eventChoices?: string[], scene: string, lines: DialogueLine[], paths?: DialoguePath[], selectedPathId?: string }} DialogueConversation */
/** @typedef {{ id: string, hero: string, voice: string, voicePrefix?: string, subtitles: string, modernVoice?: string, modernSubtitles?: string, render: string, era?: 'Overwatch'|'Classic', status?: 'active'|'removed', mirror?: boolean, disclaimer?: string, partnerMode?: 'or'|'and'|'vague'|'hybrid', partners?: string[], partnerFocus?: string, partnerStackOrder?: string[], partnerFixed?: string[], partnerOrPools?: string[][] }} DialogueLine */
/** @typedef {{ id: string, label: string, lineIds: string[], segments?: { asker?: string, job?: string, reactor?: string, epilogue?: string } }} DialoguePath */

class DialogueTheaterDataService {
    constructor() {
        /** @type {DialogueConversation[]} */
        this.conversations = [];
        this.isDirty = false;
        /** @type {Set<string>} */
        this.unsavedConversationIds = new Set();
        /** Bumps when a row is edited again, so a slow save cannot clear a newer edit. */
        this.unsavedEpoch = new Map();
        /** @type {Set<string>} */
        this.deletedConversationIds = new Set();
        /** @type {Record<string, unknown>} */
        this.fileMeta = {};
    }

    loadDeletedConversationIds() {
        try {
            const raw = localStorage.getItem(DIALOGUE_THEATER_DELETED_IDS_KEY);
            if (!raw) return;
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
                this.deletedConversationIds = new Set(parsed.map((id) => String(id || '').trim()).filter(Boolean));
            }
        } catch (err) {
            console.warn('DialogueTheaterDataService: deleted-id parse failed:', err);
        }
    }

    persistDeletedConversationIds() {
        localStorage.setItem(
            DIALOGUE_THEATER_DELETED_IDS_KEY,
            JSON.stringify([...this.deletedConversationIds]),
        );
    }

    /** @param {string} id */
    markConversationDeleted(id) {
        if (!id) return;
        this.deletedConversationIds.add(id);
        this.persistDeletedConversationIds();
    }

    /** @param {string} id */
    markConversationUnsaved(id) {
        if (!id) return;
        this.unsavedConversationIds.add(id);
        this.unsavedEpoch.set(id, (this.unsavedEpoch.get(id) || 0) + 1);
        this.isDirty = true;
    }

    /** @returns {string[]} */
    getDirtyConversationIds() {
        return [...this.unsavedConversationIds, ...this.deletedConversationIds];
    }

    clearUnsavedMarkers() {
        this.unsavedConversationIds.clear();
        this.isDirty = false;
    }

    /** @param {string} id */
    isConversationUnsaved(id) {
        return this.unsavedConversationIds.has(id);
    }

    /** @returns {boolean} */
    canPersistToRepo() {
        try {
            const proto = window.location.protocol;
            if (proto !== 'http:' && proto !== 'https:') return false;
            const host = window.location.hostname || '';
            const isLoopbackHost = host === 'localhost' || host === '127.0.0.1';
            const isDevServerPort = String(window.location.port || '') === '8000';
            return isLoopbackHost || isDevServerPort;
        } catch (_) {
            return false;
        }
    }

    /**
     * @param {unknown} raw
     * @returns {DialogueConversation|null}
     */
    normalizeConversation(raw) {
        return normalizeConversationRecord(raw);
    }

    /**
     * Prefer the row with more paths/lines; when equal, prefer the local copy (b).
     * @param {import('./DialogueTheaterDataService.js').DialogueConversation} a
     * @param {import('./DialogueTheaterDataService.js').DialogueConversation} b
     */
    pickRicherConversationRow(a, b) {
        const score = (row) => {
            const pathCount = Array.isArray(row.paths) ? row.paths.length : 0;
            const lineCount = Array.isArray(row.lines) ? row.lines.length : 0;
            return pathCount * 10000 + lineCount;
        };
        const scoreA = score(a);
        const scoreB = score(b);
        if (scoreB > scoreA) return b;
        if (scoreA > scoreB) return a;
        return b;
    }

    /**
     * @param {import('./DialogueTheaterDataService.js').DialogueConversation[]} fileRows
     * @param {import('./DialogueTheaterDataService.js').DialogueConversation[]} localRows
     * @param {{ applyFileNames?: boolean }} [options]
     */
    overlayFileLineRenders(fileRow, pickedRow) {
        const fileLinesById = new Map(
            (Array.isArray(fileRow?.lines) ? fileRow.lines : []).map((line) => [line.id, line]),
        );
        const lines = (Array.isArray(pickedRow?.lines) ? pickedRow.lines : []).map((line) => {
            const fileLine = fileLinesById.get(line.id);
            if (!fileLine) return line;
            let next = line;
            if (shouldUpgradeDialogueLineRender(line.render, fileLine.render)) {
                next = { ...next, render: fileLine.render };
            }
            const filePrefix = String(fileLine.voicePrefix || '').trim();
            const fileVoice = String(fileLine.voice || '').trim();
            if (filePrefix && filePrefix !== fileVoice) {
                next = { ...next, voicePrefix: filePrefix };
            }
            // Repo voice wins for shared line ids so MatchTalk/script repairs beat stale localStorage
            // (e.g. wiki-wrong Mei_-_Na!.ogg after a Save that rewrote the file).
            if (fileVoice && fileVoice !== String(line.voice || '').trim()) {
                next = { ...next, voice: fileLine.voice };
            }
            return next;
        });
        return { ...pickedRow, lines };
    }

    mergeConversationRows(fileRows, localRows, options = {}) {
        const applyFileNames = Boolean(options.applyFileNames);
        const applyFileTags = Boolean(options.applyFileTags);
        const localById = new Map(localRows.map((row) => [row.id, row]));
        const fileIds = new Set(fileRows.map((row) => row.id));
        const merged = fileRows
            .filter((fileRow) => !this.deletedConversationIds.has(fileRow.id))
            .map((fileRow) => {
                const localRow = localById.get(fileRow.id);
                if (!localRow) return fileRow;

                const filePaths = Array.isArray(fileRow.paths) ? fileRow.paths : [];
                const localPaths = Array.isArray(localRow.paths) ? localRow.paths : [];
                const localEra = String(localRow.eraName || '').trim();
                const fileEra = String(fileRow.eraName || '').trim();
                // Finalized YouTube batches: file wins so untagging + line fixes beat stale localStorage.
                const retireLocalWorkingTag =
                    RETIRED_WORKING_TAGS.has(localEra) && !RETIRED_WORKING_TAGS.has(fileEra);
                const fileLines = Array.isArray(fileRow.lines) ? fileRow.lines : [];
                const localLines = Array.isArray(localRow.lines) ? localRow.lines : [];
                const fileLineCount = fileLines.length;
                const localLineCount = localLines.length;
                const localLineIds = new Set(localLines.map((line) => line.id).filter(Boolean));
                const fileLineIds = new Set(fileLines.map((line) => line.id).filter(Boolean));
                const localOnlyLineIds = localLines.filter((line) => line?.id && !fileLineIds.has(line.id));
                const fileOnlyLineIds = fileLines.filter((line) => line?.id && !localLineIds.has(line.id));
                // Local is a strict subset of file line ids → intentional trim (removed Baptiste/Brigitte/etc).
                const localIsStrictLineSubset =
                    localLineCount > 0 &&
                    localLineCount < fileLineCount &&
                    localOnlyLineIds.length === 0 &&
                    fileOnlyLineIds.length > 0;
                // Script rebuilds that both add and replace lines (not a pure trim).
                const fileRebuildsLines =
                    fileOnlyLineIds.length > 0 && localOnlyLineIds.length > 0;

                let picked;
                if (retireLocalWorkingTag || fileRebuildsLines) {
                    picked = {
                        ...fileRow,
                        selectedPathId:
                            fileRow.selectedPathId ||
                            (filePaths[0] && filePaths[0].id) ||
                            '',
                    };
                } else if (localIsStrictLineSubset) {
                    // Keep the user's trimmed line list; don't let pickRicher resurrect removed lines.
                    picked = {
                        ...localRow,
                        selectedPathId: localRow.selectedPathId || '',
                    };
                } else {
                    picked = this.pickRicherConversationRow(fileRow, localRow);

                    if (localPaths.length > 0 && filePaths.length > 0) {
                        const fileIntroducesLines = filePaths.some((pathRow) =>
                            (Array.isArray(pathRow.lineIds) ? pathRow.lineIds : []).some(
                                (lineId) => lineId && !localLineIds.has(lineId),
                            ),
                        );
                        const localHasUnknown = localLines.some((line) =>
                            isUnknownDialogueHero(line?.hero),
                        );
                        const fileHasUnknown = fileLines.some((line) =>
                            isUnknownDialogueHero(line?.hero),
                        );
                        // Script repairs that split/rebuild multipaths (new line ids, Unknown cleanup).
                        if (fileIntroducesLines || (localHasUnknown && !fileHasUnknown)) {
                            picked = {
                                ...fileRow,
                                selectedPathId:
                                    fileRow.selectedPathId ||
                                    (filePaths[0] && filePaths[0].id) ||
                                    '',
                            };
                        } else {
                            const pathIds = new Set(localPaths.map((pathRow) => pathRow.id));
                            picked = {
                                ...picked,
                                lines: localRow.lines,
                                paths: localPaths,
                                selectedPathId:
                                    localRow.selectedPathId && pathIds.has(localRow.selectedPathId)
                                        ? localRow.selectedPathId
                                        : localPaths[0]?.id || '',
                            };
                        }
                    } else if (localPaths.length > 0) {
                        // Saved local route edits win over the bundled file (manual path/line tuning).
                        const pathIds = new Set(localPaths.map((pathRow) => pathRow.id));
                        picked = {
                            ...picked,
                            lines: localRow.lines,
                            paths: localPaths,
                            selectedPathId:
                                localRow.selectedPathId && pathIds.has(localRow.selectedPathId)
                                    ? localRow.selectedPathId
                                    : localPaths[0]?.id || '',
                        };
                    } else if (filePaths.length > 0) {
                        // Wiki/script repairs in the repo file replace a flat local copy.
                        const pathIds = new Set(filePaths.map((pathRow) => pathRow.id));
                        picked = {
                            ...picked,
                            lines: fileRow.lines,
                            paths: filePaths,
                            selectedPathId:
                                localRow.selectedPathId && pathIds.has(localRow.selectedPathId)
                                    ? localRow.selectedPathId
                                    : fileRow.selectedPathId || filePaths[0]?.id || '',
                        };
                    }
                }
                let withRenders = this.overlayFileLineRenders(fileRow, picked);
                // Keep shipped entryType (dialogue vs chatter) authoritative.
                if (fileRow.entryType) {
                    withRenders = { ...withRenders, entryType: fileRow.entryType };
                }
                // Tags live on the shipped file after the multi-tag migration; clear legacy eraName.
                if (applyFileTags) {
                    const fileMapChoices = Array.isArray(fileRow.mapChoices)
                        ? fileRow.mapChoices.map((entry) => String(entry || '').trim()).filter(Boolean)
                        : [];
                    const fileSkinChoices = Array.isArray(fileRow.skinChoices)
                        ? fileRow.skinChoices.map((entry) => String(entry || '').trim()).filter(Boolean)
                        : [];
                    const fileEventChoices = Array.isArray(fileRow.eventChoices)
                        ? fileRow.eventChoices.map((entry) => String(entry || '').trim()).filter(Boolean)
                        : [];
                    withRenders = {
                        ...withRenders,
                        tags: Array.isArray(fileRow.tags) ? [...fileRow.tags] : [],
                        eraName: '',
                        mapChoices: fileMapChoices,
                        skinChoices: fileSkinChoices,
                        eventChoices: fileEventChoices,
                    };
                    if (fileMapChoices.length === 0) {
                        delete withRenders.mapChoices;
                    }
                    if (fileSkinChoices.length === 0) {
                        delete withRenders.skinChoices;
                    }
                    if (fileEventChoices.length === 0) {
                        delete withRenders.eventChoices;
                    }
                } else {
                    withRenders = { ...withRenders, eraName: '' };
                }
                if (applyFileNames) {
                    return { ...withRenders, name: fileRow.name };
                }
                // Prefer a real title over numbered review placeholders from either side.
                // Repo/script custom names beat stale numbered localStorage; in-progress
                // local naming beats numbered placeholders still sitting in the file.
                const fileName = String(fileRow.name || '').trim();
                const localName = String(localRow.name || '').trim();
                const fileNumbered = isNumberedConversationName(fileName);
                const localNumbered = isNumberedConversationName(localName);
                if (!fileNumbered && localNumbered) {
                    return { ...withRenders, name: fileName };
                }
                if (fileNumbered && !localNumbered && localName) {
                    return { ...withRenders, name: localName };
                }
                return withRenders;
            });
        merged.push(...localRows.filter((row) => !fileIds.has(row.id)));
        return merged;
    }

    async applyHeroicRenderUpgrades() {
        const assets = await loadDialogueTheaterAssets();
        return applyHeroicRendersToConversations(this.conversations, assets.renders || {});
    }

    /**
     * Map skin/display hero spellings to manifest roster ids on every line (and hero path labels).
     * @param {string[]} manifestHeroes
     * @returns {number}
     */
    canonicalizeConversationLineHeroes(manifestHeroes) {
        let updated = 0;

        for (const conversation of this.conversations) {
            for (const line of conversation.lines || []) {
                const current = String(line?.hero || '').trim();
                if (!current || current === 'Unknown') continue;
                const canonical = resolveManifestHeroId(current, manifestHeroes);
                if (!canonical || canonical === current) continue;
                line.hero = canonical;
                updated += 1;
            }

            for (const pathRow of conversation.paths || []) {
                const label = String(pathRow?.label || '').trim();
                if (!label) continue;
                const canonical = resolveManifestHeroId(label, manifestHeroes);
                if (!canonical || canonical === label) continue;
                pathRow.label = canonical;
                updated += 1;
            }
        }

        return updated;
    }

    /** @param {unknown[]} list */
    normalizeConversations(list) {
        if (!Array.isArray(list)) return [];
        const out = [];
        const seen = new Set();
        for (let i = 0; i < list.length; i += 1) {
            const row = this.normalizeConversation(list[i]);
            if (!row || seen.has(row.id)) continue;
            seen.add(row.id);
            out.push(row);
        }
        return out;
    }

    async load() {
        updateStatus('Dialogue Theater: loading conversations…', 'info');
        const forcedReset = consumeResetDialogueUrlParam();
        this.loadDeletedConversationIds();

        let fileRows = null;
        /** @type {{ nameResetAt?: string, tagsResetAt?: string, purgedConversationIds?: string[], purgedConversationNames?: string[], purgedLineCores?: string[] }} */
        let fileMeta = {};
        try {
            const data = await fetchJsonWithTimeout(FILE_URL);
            if (data && Array.isArray(data.conversations)) {
                fileRows = data.conversations;
                fileMeta = data._meta && typeof data._meta === 'object' ? data._meta : {};
                this.fileMeta = { ...fileMeta };
            } else {
                fileRows = [];
                this.fileMeta = {};
            }
        } catch (err) {
            console.warn('DialogueTheaterDataService: bundled file fetch failed:', err);
            fileRows = [];
            this.fileMeta = {};
        }

        const purgedIds = new Set(
            (Array.isArray(fileMeta.purgedConversationIds) ? fileMeta.purgedConversationIds : [])
                .map((id) => String(id || '').trim())
                .filter(Boolean),
        );
        for (const id of purgedIds) {
            this.deletedConversationIds.add(id);
        }

        const purgedNames = new Set(
            (Array.isArray(fileMeta.purgedConversationNames) ? fileMeta.purgedConversationNames : [])
                .map((name) => String(name || '').trim())
                .filter(Boolean),
        );
        const purgedLineCores = new Set(
            (Array.isArray(fileMeta.purgedLineCores) ? fileMeta.purgedLineCores : [])
                .map((core) => String(core || '').trim().toLowerCase())
                .filter(Boolean),
        );

        /**
         * Drop local-only drafts that scripts moved out of Dialogues (into chatter).
         * @param {import('./DialogueTheaterDataService.js').DialogueConversation} row
         */
        const isPurgedLocalDraft = (row) => {
            if (!row) return true;
            if (purgedIds.has(row.id)) return true;
            const name = String(row.name || '').trim();
            if (name && purgedNames.has(name)) return true;
            if (purgedLineCores.size === 0) return false;
            // Solo dialogue whose every line matches a purged core (moved to chatter).
            if (row.entryType === 'chatter') return false;
            const lines = Array.isArray(row.lines) ? row.lines : [];
            if (lines.length === 0) return false;
            const heroes = new Set(lines.map((l) => String(l?.hero || '').trim()).filter(Boolean));
            if (heroes.size !== 1) return false;
            return lines.every((line) => {
                const core = String(line?.subtitles || '')
                    .toLowerCase()
                    .normalize('NFD')
                    .replace(/\p{M}/gu, '')
                    .replace(/\*+/g, ' ')
                    .replace(/\([^)]*\)/g, ' ')
                    .replace(/[''`´']/g, '')
                    .replace(/[^a-z0-9]+/g, '');
                return core && purgedLineCores.has(core);
            });
        };

        const fileResetAt = String(fileMeta.nameResetAt || '').trim();
        const seenResetAt = localStorage.getItem(DIALOGUE_THEATER_NAME_RESET_KEY) || '';
        const applyFileNames = Boolean(fileResetAt && fileResetAt !== seenResetAt);

        const fileTagsResetAt = String(fileMeta.tagsResetAt || '').trim();
        const seenTagsResetAt = localStorage.getItem(DIALOGUE_THEATER_TAGS_RESET_KEY) || '';
        const applyFileTags = Boolean(fileTagsResetAt && fileTagsResetAt !== seenTagsResetAt);

        const fileNormalized = this.normalizeConversations(fileRows || []);
        let localNormalized = [];
        try {
            const saved = localStorage.getItem(DIALOGUE_THEATER_LOCALSTORAGE_KEY);
            if (saved) {
                const parsed = JSON.parse(saved);
                if (Array.isArray(parsed)) {
                    localNormalized = this.normalizeConversations(parsed).filter(
                        (row) => !isPurgedLocalDraft(row),
                    );
                }
            }
        } catch (err) {
            console.warn('DialogueTheaterDataService: localStorage parse failed:', err);
        }

        if (fileNormalized.length === 0 && localNormalized.length === 0) {
            this.conversations = [];
            this.clearUnsavedMarkers();
            updateStatus('Dialogue Theater: no conversations found — starting empty', 'warning');
            return;
        }

        // Always fingerprint the loaded file contents (not a possibly-stale _meta stamp),
        // so imports that grow conversations.json force a cache refresh.
        const fileStamp = buildDialogueTheaterBundleStamp(fileNormalized);
        const storedStamp = readStoredDialogueTheaterBundleStamp();
        const stampMismatch = Boolean(fileStamp && fileStamp !== storedStamp);
        // Shipped/pulled conversations.json is source of truth after a push/deploy/pull.
        // Keep only local-only drafts (ids not in the file).
        const preferShippedFile =
            forcedReset || (fileNormalized.length > 0 && stampMismatch);

        /** @type {DialogueConversation[]} */
        let localOnlyDrafts = [];
        let mirroredFullFile = false;

        if (fileNormalized.length === 0) {
            this.conversations = localNormalized;
        } else if (localNormalized.length === 0 || preferShippedFile) {
            const fileIds = new Set(fileNormalized.map((row) => row.id));
            localOnlyDrafts = preferShippedFile
                ? localNormalized.filter((row) => !fileIds.has(row.id) && !isPurgedLocalDraft(row))
                : [];
            this.conversations = [...fileNormalized, ...localOnlyDrafts];
            mirroredFullFile = localOnlyDrafts.length === 0;
        } else {
            /** Bundled file wins on id unless local has saved route data; keep local-only drafts. */
            this.conversations = this.mergeConversationRows(
                fileNormalized,
                localNormalized.filter((row) => !isPurgedLocalDraft(row)),
                {
                    applyFileNames,
                    applyFileTags,
                },
            );
        }

        const manifestHeroes = await loadDialogueTheaterHeroes();
        const heroRenames = this.canonicalizeConversationLineHeroes(manifestHeroes);
        if (heroRenames > 0) {
            updateStatus(
                `Dialogue Theater: normalized ${heroRenames} line hero name(s) to roster ids`,
                'info',
            );
        }

        const heroicUpgrades = await this.applyHeroicRenderUpgrades();

        // Full theater JSON (~5MB+) exceeds localStorage quota. When we loaded the
        // bundled file as source of truth, drop the cache instead of rewriting it.
        if (mirroredFullFile) {
            try {
                localStorage.removeItem(DIALOGUE_THEATER_LOCALSTORAGE_KEY);
            } catch (_) { /* ignore */ }
        } else {
            this.persistLocalStorageOnly();
        }
        if (fileStamp) writeDialogueTheaterBundleStamp(fileStamp);

        if (applyFileNames) {
            localStorage.setItem(DIALOGUE_THEATER_NAME_RESET_KEY, fileResetAt);
            updateStatus(
                `Dialogue Theater: reset ${this.conversations.length} conversation title(s) to numbered review placeholders`,
                'info',
            );
        }

        if (applyFileTags) {
            localStorage.setItem(DIALOGUE_THEATER_TAGS_RESET_KEY, fileTagsResetAt);
            updateStatus(
                `Dialogue Theater: reset conversation tags to the multi-tag scheme (Overwatch + extras)`,
                'info',
            );
        }

        this.clearUnsavedMarkers();
        let loadSource = 'file + local drafts';
        if (fileNormalized.length === 0) loadSource = 'localStorage';
        else if (localNormalized.length === 0) loadSource = 'bundled file';
        else if (preferShippedFile) {
            loadSource = stampMismatch
                ? 'bundled file (deploy/push refresh)'
                : 'bundled file (reset)';
        }
        const heroicNote =
            heroicUpgrades > 0 ? ` — upgraded ${heroicUpgrades} line render(s) to Heroic` : '';
        updateStatus(
            `Dialogue Theater: loaded ${this.conversations.length} conversation(s) (${loadSource})${heroicNote}`,
            'success',
        );
    }

    /**
     * Sync in-memory conversations to localStorage without touching the repo file.
     * @returns {boolean} false when quota blocked the write
     */
    persistLocalStorageOnly() {
        this.conversations = this.normalizeConversations(this.conversations);
        try {
            localStorage.setItem(
                DIALOGUE_THEATER_LOCALSTORAGE_KEY,
                JSON.stringify(this.conversations),
            );
            return true;
        } catch (err) {
            if (!isQuotaExceededError(err)) throw err;
            console.warn(
                'Dialogue Theater: localStorage quota exceeded — clearing cache; bundled conversations.json remains source of truth',
            );
            try {
                localStorage.removeItem(DIALOGUE_THEATER_LOCALSTORAGE_KEY);
            } catch (_) { /* ignore */ }
            return false;
        }
    }

    /**
     * Write only dirty rows. A full-corpus stringify of conversations.json
     * (~7MB) on the main thread was hitching every entry save, commentary or not.
     * @param {{ silent?: boolean }} [opts]
     * @returns {Promise<void>}
     */
    saveDirtyPatch(opts = {}) {
        const upserts = [];
        /** @type {Map<string, number>} */
        const epochs = new Map();
        for (const id of this.unsavedConversationIds) {
            const row = this.getConversationById(id);
            if (!row) continue;
            upserts.push(row);
            epochs.set(id, this.unsavedEpoch.get(id) || 0);
        }
        const removeIds = [...this.deletedConversationIds];
        if (!upserts.length && !removeIds.length) {
            this.clearUnsavedMarkers();
            return Promise.resolve();
        }

        try {
            localStorage.removeItem(DIALOGUE_THEATER_LOCALSTORAGE_KEY);
        } catch (_) { /* ignore */ }

        if (!this.canPersistToRepo()) {
            if (!opts.silent) {
                updateStatus(
                    `Could not write conversations.json (dev API unavailable). Use Export or run the local server.`,
                    'warning',
                );
            }
            return Promise.reject(new Error('dev API unavailable'));
        }

        const apiUrl =
            typeof window.resolveDevApiUrl === 'function'
                ? window.resolveDevApiUrl('api/dialogue-theater')
                : '/api/dialogue-theater';
        let body = '';
        try {
            body = JSON.stringify({ patch: true, upserts, removeIds });
        } catch (err) {
            console.warn('DialogueTheaterDataService: patch serialize failed:', err);
            return Promise.reject(err);
        }

        return fetch(apiUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
        })
            .then((res) => {
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                for (const id of removeIds) this.deletedConversationIds.delete(id);
                this.persistDeletedConversationIds();
                for (const [id, epoch] of epochs) {
                    if ((this.unsavedEpoch.get(id) || 0) === epoch) {
                        this.unsavedConversationIds.delete(id);
                    }
                }
                this.isDirty = this.unsavedConversationIds.size > 0 || this.deletedConversationIds.size > 0;
                if (!opts.silent) {
                    const n = upserts.length + removeIds.length;
                    updateStatus(
                        `Saved ${n} theater entr${n === 1 ? 'y' : 'ies'} to src/data`,
                        'success',
                    );
                }
            })
            .catch((err) => {
                console.warn('DialogueTheaterDataService: patch save failed:', err);
                if (!opts.silent) {
                    updateStatus(
                        `Save failed — edits are still unsaved. Is the local server running? (${err?.message || err})`,
                        'warning',
                    );
                }
                throw err;
            });
    }

    /**
     * @param {{ silent?: boolean, skipNormalize?: boolean, patch?: boolean }} [opts]
     * @returns {Promise<void>}
     */
    save(opts = {}) {
        // Both the entry Save and the mode Save persist dirty rows only.
        if (opts.patch) {
            return this.saveDirtyPatch(opts);
        }

        // Rows are already normalized on updateConversation / import; skip a full
        // pass unless callers ask for it (toolbar Save still normalizes once).
        if (!opts.skipNormalize) {
            this.conversations = this.normalizeConversations(this.conversations);
        }

        // Full theater JSON (~6MB) exceeds localStorage — never attempt a full dump.
        try {
            localStorage.removeItem(DIALOGUE_THEATER_LOCALSTORAGE_KEY);
        } catch (_) { /* ignore */ }

        let serialized = '';
        try {
            serialized = JSON.stringify(this.conversations);
        } catch (err) {
            console.warn('DialogueTheaterDataService: serialize failed:', err);
            serialized = '';
        }

        const savedStamp = serialized
            ? buildDialogueTheaterBundleStampFromSerialized(serialized, this.conversations.length)
            : buildDialogueTheaterBundleStamp(this.conversations);
        if (savedStamp) writeDialogueTheaterBundleStamp(savedStamp);
        this.deletedConversationIds.clear();
        this.persistDeletedConversationIds();

        if (!this.canPersistToRepo()) {
            if (!opts.silent) {
                updateStatus(
                    `Could not write conversations.json (dev API unavailable). Use Export or run the local server.`,
                    'warning',
                );
            }
            return Promise.reject(new Error('dev API unavailable'));
        }

        const apiUrl =
            typeof window.resolveDevApiUrl === 'function'
                ? window.resolveDevApiUrl('api/dialogue-theater')
                : '/api/dialogue-theater';
        let metaJson = '{}';
        try {
            metaJson = JSON.stringify(
                this.fileMeta && typeof this.fileMeta === 'object' ? this.fileMeta : {},
            );
        } catch (_) {
            metaJson = '{}';
        }
        // Reuse the conversations serialization — avoid a second 4MB stringify.
        const body = `{"conversations":${serialized || '[]'},"_meta":${metaJson},"replace":true}`;

        return fetch(apiUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
        })
            .then((res) => {
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                this.clearUnsavedMarkers();
                if (!opts.silent) {
                    updateStatus(
                        `Saved ${this.conversations.length} conversation(s) to src/data`,
                        'success',
                    );
                }
            })
            .catch((err) => {
                console.warn('DialogueTheaterDataService: dev API save failed:', err);
                if (!opts.silent) {
                    updateStatus(
                        `Save failed — edits are still unsaved. Is the local server running? (${err?.message || err})`,
                        'warning',
                    );
                }
                throw err;
            });
    }

    /** @returns {DialogueConversation} */
    addBlankConversation() {
        const row = buildBlankConversationRecord();
        row.name = String(nextConversationNumber(this.conversations));
        this.conversations.push(row);
        this.markConversationUnsaved(row.id);
        return row;
    }

    /**
     * @param {string} [heroName]
     * @returns {DialogueConversation}
     */
    addBlankChatter(heroName = '') {
        const hero = String(heroName || '').trim() || 'Unknown';
        let row = buildBlankChatterRecord(hero);
        if (this.conversations.some((c) => c.id === row.id)) {
            row = {
                ...buildBlankChatterRecord(hero),
                id: `${row.id}-${Date.now().toString(36)}`,
            };
        }
        this.conversations.push(row);
        this.markConversationUnsaved(row.id);
        return row;
    }

    /**
     * @param {'dialogue'|'chatter'} [entryType]
     * @returns {DialogueConversation[]}
     */
    getConversationsByEntryType(entryType = DIALOGUE_THEATER_ENTRY_DIALOGUE) {
        const wantChatter = entryType === DIALOGUE_THEATER_ENTRY_CHATTER;
        return this.conversations.filter((row) =>
            wantChatter ? isChatterEntry(row) : !isChatterEntry(row),
        );
    }

    /** @returns {DialogueConversation[]} */
    getAllConversations() {
        return this.conversations.slice();
    }

    /**
     * @param {string} id
     * @param {Partial<DialogueConversation>} patch
     */
    updateConversation(id, patch) {
        const idx = this.conversations.findIndex((c) => c.id === id);
        if (idx < 0) return;
        const merged = this.normalizeConversation({
            ...this.conversations[idx],
            ...patch,
            id,
        });
        if (!merged) return;
        this.conversations[idx] = merged;
        this.markConversationUnsaved(id);
    }

    /**
     * @param {string} id
     * @param {string} name
     */
    updateConversationName(id, name) {
        this.updateConversation(id, { name });
    }

    /**
     * @param {string} id
     * @returns {DialogueConversation|null}
     */
    getConversationById(id) {
        return this.conversations.find((c) => c.id === id) || null;
    }

    /**
     * @param {string} id
     * @param {string} title
     * @deprecated Use updateConversationName
     */
    updateConversationTitle(id, title) {
        this.updateConversationName(id, title);
    }

    /**
     * @param {string} id
     * @returns {boolean}
     */
    removeConversation(id) {
        const before = this.conversations.length;
        this.conversations = this.conversations.filter((c) => c.id !== id);
        if (this.conversations.length === before) return false;
        this.unsavedConversationIds.delete(id);
        this.markConversationDeleted(id);
        this.isDirty = true;
        return true;
    }

    exportConversations() {
        const dataStr = JSON.stringify({ conversations: this.conversations }, null, 2);
        const dataBlob = new Blob([dataStr], { type: 'application/json' });
        const url = URL.createObjectURL(dataBlob);
        const link = document.createElement('a');
        link.href = url;
        link.download = EXPORT_FILENAME;
        link.click();
        URL.revokeObjectURL(url);
        updateStatus(
            `Exported ${this.conversations.length} conversation(s) (${EXPORT_FILENAME})`,
            'success',
        );
    }

    /**
     * @param {File} file
     */
    importConversations(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = (e) => {
                try {
                    const data = JSON.parse(String(e.target?.result || ''));
                    const list = Array.isArray(data?.conversations) ? data.conversations : null;
                    if (!list) {
                        throw new Error('Invalid file format: expected { conversations: [...] }');
                    }
                    this.conversations = this.normalizeConversations(list);
                    this.deletedConversationIds.clear();
                    this.persistDeletedConversationIds();
                    this.save();
                    updateStatus(`Imported ${this.conversations.length} conversation(s)`, 'success');
                    resolve({ success: true, count: this.conversations.length });
                } catch (error) {
                    console.error('DialogueTheaterDataService: import failed:', error);
                    updateStatus(`Import failed: ${error.message || error}`, 'error');
                    reject(error);
                }
            };
            reader.onerror = () => reject(new Error('Failed to read file'));
            reader.readAsText(file);
        });
    }
}

export const dialogueTheaterDataService = new DialogueTheaterDataService();

if (typeof window !== 'undefined') {
    window.dialogueTheaterDataService = dialogueTheaterDataService;
}
