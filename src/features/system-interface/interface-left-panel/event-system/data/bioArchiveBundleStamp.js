/**
 * Fingerprint for shipped Heroes / Factions / NPCs / Locations archive JSON.
 * Injected into index.html at GitHub Pages build time; compared against localStorage
 * so a deploy replaces stale live caches instead of preferring them.
 *
 * Stamp format: `"<count>:<contentHash>"` over the events array.
 */

export const BIO_ARCHIVE_CATEGORIES = Object.freeze(['heroes', 'factions', 'npcs', 'locations']);

export const BIO_ARCHIVE_STORAGE_KEYS = Object.freeze({
    heroes: 'timelineEventsArchiveHeroes',
    factions: 'timelineEventsArchiveFactions',
    npcs: 'timelineEventsArchiveNpcs',
    locations: 'timelineEventsArchiveLocations',
});

export const BIO_ARCHIVE_STAMP_KEYS = Object.freeze({
    heroes: 'timelineEventsArchiveHeroesBundleStamp',
    factions: 'timelineEventsArchiveFactionsBundleStamp',
    npcs: 'timelineEventsArchiveNpcsBundleStamp',
    locations: 'timelineEventsArchiveLocationsBundleStamp',
});

export const BIO_ARCHIVE_STAMP_META = Object.freeze({
    heroes: 'bio-archive-heroes-stamp',
    factions: 'bio-archive-factions-stamp',
    npcs: 'bio-archive-npcs-stamp',
    locations: 'bio-archive-locations-stamp',
});

/**
 * FNV-1a 32-bit hash → 8-char hex. Deterministic in Node and browsers.
 * @param {string} str
 * @returns {string}
 */
function hashString(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i += 1) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
}

/**
 * @param {unknown[]|null|undefined} events
 * @returns {string}
 */
export function buildBioArchiveBundleStamp(events) {
    if (!Array.isArray(events) || events.length === 0) return '';
    let serialized = '';
    try {
        serialized = JSON.stringify(events);
    } catch (_) {
        serialized = '';
    }
    if (!serialized) return '';
    return `${events.length}:${hashString(serialized)}`;
}

/**
 * GitHub Pages and other static deploys.
 * @returns {boolean}
 */
export function isStaticBioArchiveDeploy() {
    if (typeof window === 'undefined') return false;
    try {
        const meta = document.querySelector('meta[name="timeline-deploy"]');
        if (meta && String(meta.getAttribute('content') || '').toLowerCase() === 'static') {
            return true;
        }
    } catch (_) {}
    const hostname = window.location.hostname || '';
    return hostname === 'github.io' || hostname.includes('github.io') || hostname === 'pages.github.com';
}

/**
 * @param {string} category
 * @returns {string}
 */
export function readBioArchiveStampFromMeta(category) {
    const metaName = BIO_ARCHIVE_STAMP_META[category];
    if (!metaName) return '';
    try {
        const meta = document.querySelector(`meta[name="${metaName}"]`);
        return meta ? String(meta.getAttribute('content') || '').trim() : '';
    } catch (_) {
        return '';
    }
}

/**
 * @param {string} category
 * @returns {string}
 */
export function readStoredBioArchiveStamp(category) {
    const key = BIO_ARCHIVE_STAMP_KEYS[category];
    if (!key) return '';
    try {
        return String(localStorage.getItem(key) || '').trim();
    } catch (_) {
        return '';
    }
}

/**
 * @param {string} category
 * @param {string} stamp
 */
export function writeBioArchiveStamp(category, stamp) {
    const key = BIO_ARCHIVE_STAMP_KEYS[category];
    if (!key || !stamp) return;
    try {
        localStorage.setItem(key, stamp);
    } catch (_) {}
}

/**
 * @param {string} category
 */
export function clearBioArchiveStamp(category) {
    const key = BIO_ARCHIVE_STAMP_KEYS[category];
    if (!key) return;
    try {
        localStorage.removeItem(key);
    } catch (_) {}
}

/**
 * Deployed stamp for this archive: build-time meta, or a hash of the fetched file.
 * @param {string} category
 * @param {unknown[]|null|undefined} fileEvents
 * @returns {string}
 */
export function deployedBioArchiveStamp(category, fileEvents) {
    return readBioArchiveStampFromMeta(category) || buildBioArchiveBundleStamp(fileEvents);
}

/**
 * True when live localStorage was derived from this exact shipped archive.
 * @param {string} category
 * @param {unknown[]|null|undefined} fileEvents
 * @returns {boolean}
 */
export function bioArchiveCacheMatchesDeploy(category, fileEvents) {
    const deployed = deployedBioArchiveStamp(category, fileEvents);
    const stored = readStoredBioArchiveStamp(category);
    return Boolean(deployed) && stored === deployed;
}

/**
 * On a static deploy, a new push must replace the saved live archive.
 * @param {string} category
 * @param {unknown[]|null|undefined} fileEvents
 * @returns {boolean}
 */
export function shouldReplaceLiveArchiveCache(category, fileEvents) {
    if (!isStaticBioArchiveDeploy()) return false;
    if (!Array.isArray(fileEvents) || fileEvents.length === 0) return false;
    return !bioArchiveCacheMatchesDeploy(category, fileEvents);
}
