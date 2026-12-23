/**

 * Extracted from the standalone-slide factory (window.standaloneEventSlide).

 * The factory's updateSourcesAndFilters method delegates here so the factory file stays

 * scannable; the heavy body lives in this single-purpose file.

 *

 * The slide parameter is the standalone-slide controller (i.e. acts as

 * the original method's `this`).

 */



import { isYouTubeSourceUrl, parseYouTubeVideoId } from '../sources/youtubeSourceUtils.js';
import { resolveEventSlideArchiveSource } from '../resolveEventSlideArchiveSource.js';

import { isPdfSourceUrl, panelPdfUrlForSource, pdfSourceKey } from '../sources/pdfSourceUtils.js';
import { isWebtoonSourceUrl, openWebtoonEpisode } from '../sources/webtoonSourceUtils.js';

import { getSourcePrimaryUrl, getSourceUrls } from '../sources/sourceUrlUtils.js';

import { renderSourceMediaPlayButtonFace } from '../sources/sourceMediaPlayButton.js?v=4';

import {

    isEventPdfOverlayActive,

    isEventYouTubeOverlayActive,

    restoreEventImageFromSourceMedia,

} from '../image-overlay/eventSourceMediaOverlay.js';

import {

    clearStoryCommentarySlideDom,

    updateStoryCommentarySlideFromEvent,

} from './slideStoryCommentary.js';



/**

 * @param {object} slide

 * @param {string} label

 * @param {'youtube'|'pdf'|'webtoon'} mediaKind

 * @param {string} mediaKey

 * @param {() => void} onPlay

 * @returns {HTMLButtonElement}

 */

function createSourceMediaPlayButton(slide, label, mediaKind, mediaKey, onPlay) {

    const playBtn = document.createElement('button');

    playBtn.type = 'button';

    playBtn.className = 'event-source-media-play';

    if (mediaKind === 'pdf') playBtn.classList.add('event-source-media-play--pdf');
    if (mediaKind === 'webtoon') playBtn.classList.add('event-source-media-play--webtoon');

    playBtn.dataset.mediaKind = mediaKind;

    playBtn.dataset.mediaKey = mediaKey;

    playBtn.dataset.mediaLabel = label;

    playBtn.setAttribute(
        'aria-label',
        mediaKind === 'webtoon' ? `Open ${label} on WEBTOON` : `View ${label} in panel`,
    );

    playBtn.setAttribute('aria-pressed', 'false');

    playBtn.title = mediaKind === 'webtoon' ? 'Open on WEBTOON' : 'View in panel';

    renderSourceMediaPlayButtonFace(playBtn, mediaKind, false);



    playBtn.addEventListener('click', (e) => {

        e.preventDefault();

        e.stopPropagation();



        const isYoutubeActive =

            mediaKind === 'youtube'

            && slide.activeYouTubeVideoId === mediaKey

            && isEventYouTubeOverlayActive();

        const isPdfActive =

            mediaKind === 'pdf'

            && pdfSourceKey(slide.activePdfSourceUrl) === mediaKey

            && isEventPdfOverlayActive();



        if (isYoutubeActive || isPdfActive) {

            restoreEventImageFromSourceMedia(slide);

            return;

        }



        onPlay();

    });

    return playBtn;

}



export async function runUpdateSourcesAndFilters(slide, event) {

            const archiveSrc = resolveEventSlideArchiveSource(slide);

            const showingDockStoryEvent = archiveSrc === 'story' && !!slide._presentationFromDockTimeline;

            if (archiveSrc !== 'story') {

                const ss = document.getElementById('eventSourcesSection');

                const fs = document.getElementById('eventFiltersSection');

                if (ss) ss.style.display = 'none';

                if (fs) fs.style.display = 'none';

                const lhEarly = window.LocationFlagHelpers;

                lhEarly?.clearStoryFilterPlacesSlideDom?.();

                clearStoryCommentarySlideDom();

                // Do not clear relevant locations here: displaySlide already filled them for bio satellites;

                // clearing would wipe Ana (relevantLocations) right after render.

                return;

            }

            updateStoryCommentarySlideFromEvent(event);

            // Update sources section

            const sourcesSection = document.getElementById('eventSourcesSection');

            const sourcesList = document.getElementById('eventSourcesList');

            if (sourcesSection && sourcesList && event) {

                if (event.sources && event.sources.length > 0) {

                    sourcesList.innerHTML = '';

                    event.sources.forEach((source) => {

                        const item = document.createElement('div');

                        const urls = getSourceUrls(source);

                        const primaryUrl = getSourcePrimaryUrl(source);

                        const hasYouTubePlay = urls.some((url) => {

                            const videoId = parseYouTubeVideoId(url);

                            return Boolean(videoId && isYouTubeSourceUrl(url));

                        });

                        const panelPdf = panelPdfUrlForSource(source);

                        const hasPdfView = Boolean(panelPdf);

                        const hasWebtoonView = !panelPdf && urls.some((url) => isWebtoonSourceUrl(url));

                        const hasMediaPlay = hasYouTubePlay || hasPdfView || hasWebtoonView;



                        item.className = hasMediaPlay

                            ? 'event-source-display-item event-source-display-item--with-play'

                            : 'event-source-display-item';



                        if (primaryUrl || source.text) {

                            if (primaryUrl) {

                                const link = document.createElement('a');

                                link.href = primaryUrl;

                                link.target = '_blank';

                                link.rel = 'noopener noreferrer';

                                link.className = 'event-source-link';

                                link.appendChild(document.createTextNode(source.text || primaryUrl));

                                link.addEventListener('click', () => {

                                    window.SoundEffectsManager?.play?.('filterConfirm');

                                });

                                item.appendChild(link);

                            } else {

                                const textSpan = document.createElement('span');

                                textSpan.className = 'event-source-text';

                                textSpan.textContent = source.text;

                                item.appendChild(textSpan);

                            }



                            if (hasMediaPlay) {

                                const playGroup = document.createElement('div');

                                playGroup.className = 'event-source-media-play-group';



                                let pdfButtonAdded = false;

                                urls.forEach((url) => {

                                    const videoId = parseYouTubeVideoId(url);

                                    if (videoId && isYouTubeSourceUrl(url)) {

                                        const label = String(source.text || 'YouTube video');

                                        playGroup.appendChild(

                                            createSourceMediaPlayButton(

                                                slide,

                                                label,

                                                'youtube',

                                                videoId,

                                                () => slide.showYouTubeOverlay?.(url),

                                            ),

                                        );

                                    }

                                    if (!panelPdf && isWebtoonSourceUrl(url)) {

                                        const label = String(source.text || 'Overwatch Undivided');

                                        playGroup.appendChild(

                                            createSourceMediaPlayButton(

                                                slide,

                                                label,

                                                'webtoon',

                                                url,

                                                () => {

                                                    if (!openWebtoonEpisode(url)) {

                                                        window.open(url, '_blank', 'noopener,noreferrer');

                                                    }

                                                },

                                            ),

                                        );

                                    }

                                    if (isPdfSourceUrl(url)) {

                                        pdfButtonAdded = true;

                                        const label = String(source.text || 'PDF document');

                                        playGroup.appendChild(

                                            createSourceMediaPlayButton(

                                                slide,

                                                label,

                                                'pdf',

                                                pdfSourceKey(url),

                                                () => slide.showPdfOverlay?.(url),

                                            ),

                                        );

                                    }

                                });

                                if (!pdfButtonAdded && panelPdf) {

                                    const label = String(source.text || 'PDF document');

                                    playGroup.appendChild(

                                        createSourceMediaPlayButton(

                                            slide,

                                            label,

                                            'pdf',

                                            pdfSourceKey(panelPdf),

                                            () => slide.showPdfOverlay?.(panelPdf),

                                        ),

                                    );

                                }



                                if (playGroup.childElementCount > 0) {

                                    item.appendChild(playGroup);

                                }

                            }

                        } else {

                            item.textContent = source.text;

                            item.className = 'event-source-text';

                        }

                        sourcesList.appendChild(item);

                    });

                    sourcesSection.style.display = 'block';

                } else {

                    sourcesSection.style.display = 'none';

                }

            }

            

            // Update filters section with icon chips (matching globe mode)

            await slide.renderEventFilters(event);

}
