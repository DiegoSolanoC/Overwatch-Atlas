/**
 * Load and save hero Intel title signatures.
 * localhost writes src/data/gallery/hero-signatures.json; other hosts keep a local copy.
 */

import { FILES } from '../../../data/registry.js';
import {
    cloneHeroSignature,
    defaultHeroSignature,
    isDefaultHeroSignature,
    normalizeHeroSignature,
} from './heroSignatureModel.js?v=14';

const STORAGE_KEY = 'atlas-hero-signatures';

/** @type {Record<string, import('./heroSignatureModel.js').HeroSignature> | null} */
let cache = null;

/** @type {Promise<Record<string, import('./heroSignatureModel.js').HeroSignature>> | null} */
let loadPromise = null;

function isLocalAtlasHost() {
    const host = window.location.hostname || '';
    return host === 'localhost' || host === '127.0.0.1';
}

/**
 * @param {unknown} raw
 * @returns {Record<string, import('./heroSignatureModel.js').HeroSignature>}
 */
function normalizeHeroMap(raw) {
    const src = raw && typeof raw === 'object' ? raw.heroes || raw : {};
    /** @type {Record<string, import('./heroSignatureModel.js').HeroSignature>} */
    const heroes = {};
    if (!src || typeof src !== 'object') return heroes;
    for (const [key, value] of Object.entries(src)) {
        const id = String(key || '').trim();
        if (!id) continue;
        const signature = normalizeHeroSignature(value);
        if (!isDefaultHeroSignature(signature)) heroes[id] = signature;
    }
    return heroes;
}

function readLocalMap() {
    try {
        return normalizeHeroMap(JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'));
    } catch {
        return {};
    }
}

/**
 * @param {Record<string, import('./heroSignatureModel.js').HeroSignature>} heroes
 */
function writeLocalMap(heroes) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ heroes }));
    } catch (err) {
        console.warn('[gallery] Could not store hero signatures locally:', err);
    }
}

/**
 * @returns {Promise<Record<string, import('./heroSignatureModel.js').HeroSignature>>}
 */
export async function loadHeroSignatures() {
    if (cache) return cache;
    if (loadPromise) return loadPromise;
    loadPromise = (async () => {
        let fileMap = {};
        try {
            const urls = isLocalAtlasHost()
                ? ['/api/hero-signatures', FILES.gallery.heroSignatures]
                : [FILES.gallery.heroSignatures];
            for (const url of urls) {
                const res = await fetch(url, { cache: 'no-store' });
                if (!res.ok) continue;
                fileMap = normalizeHeroMap(await res.json());
                break;
            }
        } catch (err) {
            console.warn('[gallery] Could not load hero signatures:', err);
        }
        cache = { ...fileMap, ...readLocalMap() };
        return cache;
    })();
    try {
        return await loadPromise;
    } finally {
        loadPromise = null;
    }
}

/**
 * @param {string} heroKey
 * @returns {Promise<import('./heroSignatureModel.js').HeroSignature>}
 */
export async function getHeroSignature(heroKey) {
    const heroes = await loadHeroSignatures();
    const id = String(heroKey || '').trim();
    return cloneHeroSignature(heroes[id] || defaultHeroSignature());
}

/**
 * Return a loaded signature without waiting on the network.
 * @param {string} heroKey
 * @returns {import('./heroSignatureModel.js').HeroSignature | null}
 */
export function getCachedHeroSignature(heroKey) {
    if (!cache) return null;
    const id = String(heroKey || '').trim();
    return cloneHeroSignature(cache[id] || defaultHeroSignature());
}

/**
 * @param {string} heroKey
 * @param {import('./heroSignatureModel.js').HeroSignature} signature
 * @returns {Promise<boolean>}
 */
export async function saveHeroSignature(heroKey, signature) {
    const id = String(heroKey || '').trim();
    if (!id) return false;
    const heroes = { ...(await loadHeroSignatures()) };
    const next = normalizeHeroSignature(signature);
    if (isDefaultHeroSignature(next)) delete heroes[id];
    else heroes[id] = next;
    cache = heroes;
    writeLocalMap(heroes);

    if (!isLocalAtlasHost()) return true;
    try {
        const res = await fetch('/api/hero-signatures', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ heroes }),
        });
        if (!res.ok) {
            console.warn('[gallery] Hero signature save failed:', res.status);
            return false;
        }
        return true;
    } catch (err) {
        console.warn('[gallery] Hero signature save failed:', err);
        return false;
    }
}
