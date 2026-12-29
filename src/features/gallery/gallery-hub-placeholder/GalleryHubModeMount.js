/**
 * Gallery hub — source media library (novels, webtoon, stories, comics, cinematics).
 */

import {
    mountGalleryMediaHub,
    unmountGalleryMediaHub,
} from '../gallery-hub/mountGalleryMediaHub.js?v=10';

export async function mountGalleryHubMode() {
    await mountGalleryMediaHub();
}

export async function unmountGalleryHubMode() {
    unmountGalleryMediaHub();
}
