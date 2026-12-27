/**
 * Shared stamp library for hero Intel signatures.
 * localhost writes src/data/gallery/hero-stamp-library.json; other hosts keep a local copy.
 */

import { FILES } from '../../../data/registry.js';
import { normalizeHeroStampLibraryItem } from './heroSignatureModel.js?v=12';

const STORAGE_KEY = 'atlas-hero-stamp-library';

/** @type {import('./heroSignatureModel.js').HeroStampLibraryItem[] | null} */
let cache = null;

/** @type {Promise<import('./heroSignatureModel.js').HeroStampLibraryItem[]> | null} */
let loadPromise = null;

function isLocalAtlasHost() {
    const host = window.location.hostname || '';
    return host === 'localhost' || host === '127.0.0.1';
}

/**
 * @param {unknown} raw
 * @returns {import('./heroSignatureModel.js').HeroStampLibraryItem[]}
 */
function normalizeLibrary(raw) {
    const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? raw.stamps : [];
    if (!Array.isArray(list)) return [];
    /** @type {import('./heroSignatureModel.js').HeroStampLibraryItem[]} */
    const stamps = [];
    const seen = new Set();
    for (const item of list) {
        const stamp = normalizeHeroStampLibraryItem(item);
        if (!stamp || seen.has(stamp.id)) continue;
        seen.add(stamp.id);
        stamps.push(stamp);
    }
    return stamps;
}

function readLocalLibrary() {
    try {
        return normalizeLibrary(JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'));
    } catch {
        return [];
    }
}

/**
 * @param {import('./heroSignatureModel.js').HeroStampLibraryItem[]} stamps
 */
function writeLocalLibrary(stamps) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ stamps }));
    } catch (err) {
        console.warn('[gallery] Could not store stamp library locally:', err);
    }
}

/**
 * @returns {Promise<import('./heroSignatureModel.js').HeroStampLibraryItem[]>}
 */
export async function loadHeroStampLibrary() {
    if (cache) return cache;
    if (loadPromise) return loadPromise;
    loadPromise = (async () => {
        let fileList = [];
        try {
            const urls = isLocalAtlasHost()
                ? ['/api/hero-stamp-library', FILES.gallery.heroStampLibrary]
                : [FILES.gallery.heroStampLibrary];
            for (const url of urls) {
                const res = await fetch(url, { cache: 'no-store' });
                if (!res.ok) continue;
                fileList = normalizeLibrary(await res.json());
                break;
            }
        } catch (err) {
            console.warn('[gallery] Could not load stamp library:', err);
        }
        const local = readLocalLibrary();
        cache = local.length ? local : fileList;
        return cache;
    })();
    try {
        return await loadPromise;
    } finally {
        loadPromise = null;
    }
}

/**
 * @param {import('./heroSignatureModel.js').HeroStampLibraryItem[]} stamps
 * @returns {Promise<boolean>}
 */
export async function saveHeroStampLibrary(stamps) {
    const next = normalizeLibrary(stamps);
    cache = next;
    writeLocalLibrary(next);
    if (!isLocalAtlasHost()) return true;
    try {
        const res = await fetch('/api/hero-stamp-library', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ stamps: next }),
        });
        if (!res.ok) {
            console.warn('[gallery] Stamp library save failed:', res.status);
            return false;
        }
        return true;
    } catch (err) {
        console.warn('[gallery] Stamp library save failed:', err);
        return false;
    }
}
