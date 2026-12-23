/**
 * Wire Story / Details jump buttons under the event-slide close cluster.
 *
 * Story mode panes:
 *   `#eventSlideStorySection` — description
 *   `#eventSlideDetails` — commentary, locations, sources, …
 *
 * Theatre mode remaps the same buttons to Info / Dialogue|Chatter anchors
 * inside `#dialogueTheaterEditHost`.
 *
 * An end spacer lets a jumped section pin flush to the top. It stays at 0
 * until that jump, so short entries do not grow a viewport of empty scroll.
 */

const SECTION_JUMP_IDS = ['eventSlideJumpStory', 'eventSlideJumpCommentary', 'eventSlideJumpDetails'];
const PIN_SPACER_ID = 'eventSlideScrollPinSpacer';

/** @type {ResizeObserver | null} */
let pinSpacerObserver = null;
/** Section currently pinned to the top of the scrollport, or null at rest. */
let pinnedSection = null;

/**
 * @param {HTMLElement} host
 */
function ensurePinSpacer(host) {
  let spacer = document.getElementById(PIN_SPACER_ID);
  const theaterMode = document.getElementById('eventSlide')?.classList.contains(
    'event-slide--dialogue-theater',
  );

  // Theater content is short (esp. chatter) — a full-viewport spacer makes leftover
  // scrollTop look like an empty panel. Keep spacer for story Details pinning only.
  if (theaterMode) {
    if (spacer) {
      spacer.style.height = '0px';
      spacer.hidden = true;
    }
    return;
  }

  if (!spacer) {
    spacer = document.createElement('div');
    spacer.id = PIN_SPACER_ID;
    spacer.className = 'event-slide-scroll-pin-spacer';
    spacer.setAttribute('aria-hidden', 'true');
    host.appendChild(spacer);
  } else if (spacer.parentElement !== host) {
    host.appendChild(spacer);
  }
  spacer.hidden = false;

  const spacerHeight = spacer.offsetHeight;
  const contentHeight = Math.max(0, host.scrollHeight - spacerHeight);
  let next = 0;
  if (pinnedSection) {
    const pane = resolveSectionPane(pinnedSection);
    if (pane && host.contains(pane) && !pane.hasAttribute('hidden')) {
      const paneTop = Math.max(0, Math.round(offsetTopInHost(pane, host)));
      next = Math.max(0, paneTop + host.clientHeight - contentHeight);
    }
  }
  next = Math.max(0, Math.round(next));
  if (Math.abs(spacer.offsetHeight - next) > 1) {
    spacer.style.height = `${next}px`;
  }

  const maxScroll = Math.max(0, host.scrollHeight - host.clientHeight);
  if (host.scrollTop > maxScroll + 1) host.scrollTop = maxScroll;
}

/**
 * Drop pin room and return the info scrollport to the top of the entry.
 * A leftover viewport spacer is what leaves a collapsed-dock panel looking empty.
 */
export function resetEventSlideInfoScroll() {
  pinnedSection = null;
  const host = document.getElementById('eventSlideScrollable');
  if (!host) return;
  host.scrollTop = 0;
  ensurePinSpacer(host);
  host.scrollTop = 0;
}

/**
 * @param {HTMLElement} host
 */
function ensurePinSpacerObserver(host) {
  ensurePinSpacer(host);
  if (pinSpacerObserver || typeof ResizeObserver === 'undefined') return;
  pinSpacerObserver = new ResizeObserver(() => {
    const scrollable = document.getElementById('eventSlideScrollable');
    if (scrollable) ensurePinSpacer(scrollable);
  });
  pinSpacerObserver.observe(host);
}

/**
 * @param {'story' | 'details' | 'commentary' | 'theater-info' | 'theater-lines'} section
 * @returns {HTMLElement | null}
 */
function resolveSectionPane(section) {
  if (section === 'commentary') {
    return document.getElementById('eventSlideCommentaryPane');
  }
  if (section === 'story') {
    return (
      document.getElementById('eventSlideStorySection') ||
      document.getElementById('eventSlideText')
    );
  }
  if (section === 'details') {
    return document.getElementById('eventSlideDetails');
  }
  if (section === 'theater-info') {
    return document.getElementById('dialogueTheaterInfoSection');
  }
  if (section === 'theater-lines') {
    return document.getElementById('dialogueTheaterLinesSection');
  }
  return null;
}

/**
 * Offset of `el`’s border-top relative to `host`’s padding box.
 * @param {HTMLElement} el
 * @param {HTMLElement} host
 * @returns {number}
 */
function offsetTopInHost(el, host) {
  if (el === host) return 0;
  if (el.parentElement === host) return el.offsetTop;

  let top = 0;
  let node = el;
  while (node && node !== host) {
    top += node.offsetTop;
    const next = node.offsetParent;
    if (!next || next === host) {
      if (next === host) return top;
      break;
    }
    if (!host.contains(next)) break;
    node = next;
  }

  return host.scrollTop + (el.getBoundingClientRect().top - host.getBoundingClientRect().top);
}

/**
 * Remap jump button labels/targets for story vs bio archive vs Dialogue Theater.
 * @param {'story' | 'bio' | 'theater'} mode
 * @param {{ isChatter?: boolean }} [opts]
 */
export function syncEventSlideSectionJumpsMode(mode, opts = {}) {
  const storyBtn = document.getElementById('eventSlideJumpStory');
  const detailsBtn = document.getElementById('eventSlideJumpDetails');
  if (!storyBtn || !detailsBtn) return;

  if (mode === 'theater') {
    if (opts.isChatter) {
      storyBtn.hidden = true;
      storyBtn.setAttribute('aria-hidden', 'true');
      detailsBtn.hidden = false;
      detailsBtn.removeAttribute('aria-hidden');
      detailsBtn.textContent = 'Chatter';
      detailsBtn.setAttribute('data-event-section', 'theater-lines');
    } else {
      storyBtn.hidden = false;
      storyBtn.removeAttribute('aria-hidden');
      detailsBtn.hidden = false;
      detailsBtn.removeAttribute('aria-hidden');
      storyBtn.textContent = 'Info';
      storyBtn.setAttribute('data-event-section', 'theater-info');
      detailsBtn.textContent = 'Dialogue';
      detailsBtn.setAttribute('data-event-section', 'theater-lines');
    }
  } else if (mode === 'bio') {
    // Match Gallery: Intel (description) + Connections (list/canvas).
    storyBtn.hidden = false;
    detailsBtn.hidden = false;
    storyBtn.removeAttribute('aria-hidden');
    detailsBtn.removeAttribute('aria-hidden');
    storyBtn.textContent = 'Intel';
    storyBtn.setAttribute('data-event-section', 'story');
    detailsBtn.textContent = 'Connections';
    detailsBtn.setAttribute('data-event-section', 'details');
  } else {
    storyBtn.hidden = false;
    detailsBtn.hidden = false;
    storyBtn.removeAttribute('aria-hidden');
    detailsBtn.removeAttribute('aria-hidden');
    storyBtn.textContent = 'Story';
    storyBtn.setAttribute('data-event-section', 'story');
    detailsBtn.textContent = 'Details';
    detailsBtn.setAttribute('data-event-section', 'details');
  }

  syncCommentarySectionJump();

  for (const id of SECTION_JUMP_IDS) {
    document.getElementById(id)?.classList.remove('is-active');
    document.getElementById(id)?.removeAttribute('aria-current');
  }
}

/**
 * Commentary jump is only offered in story mode when that pane has entries.
 */
export function syncCommentarySectionJump() {
  const btn = document.getElementById('eventSlideJumpCommentary');
  const pane = document.getElementById('eventSlideCommentaryPane');
  if (!btn) return;
  const slide = document.getElementById('eventSlide');
  const storyMode = !slide?.classList.contains('event-slide--dialogue-theater')
    && !slide?.classList.contains('event-slide--bio-archive');
  const show = storyMode && !!pane && !pane.hasAttribute('hidden');
  btn.hidden = !show;
  btn.setAttribute('aria-hidden', show ? 'false' : 'true');
  if (!show) {
    btn.classList.remove('is-active');
    btn.removeAttribute('aria-current');
  }
}

/**
 * Pane headings under the scrollport (Story/Details ↔ Intel/Connections).
 * @param {'story' | 'bio' | 'theater'} mode
 */
export function syncEventSlidePaneHeadingsMode(mode) {
  const storyHeading = document.getElementById('eventSlideStoryHeading');
  const detailsHeading = document.getElementById('eventSlideDetailsHeading');
  if (mode === 'bio') {
    if (storyHeading) storyHeading.textContent = 'Intel';
    if (detailsHeading) detailsHeading.textContent = 'Connections';
    return;
  }
  if (storyHeading) storyHeading.textContent = 'Story';
  if (detailsHeading) detailsHeading.textContent = 'Details';
}

/**
 * @param {string} section
 */
export function scrollEventSlideSectionIntoView(section) {
  const host = document.getElementById('eventSlideScrollable');
  const pane = resolveSectionPane(section);
  if (!host || !pane || !host.contains(pane)) return;

  ensurePinSpacerObserver(host);

  if (section === 'story' && pane.id === 'eventSlideStorySection') {
    pinnedSection = null;
    ensurePinSpacer(host);
    host.scrollTo({ top: 0, behavior: 'auto' });
    return;
  }

  pinnedSection = section === 'theater-info' || section === 'theater-lines' ? null : section;
  ensurePinSpacer(host);

  const top = Math.max(0, Math.round(offsetTopInHost(pane, host)));
  host.scrollTo({ top, behavior: 'auto' });
}

/**
 * @param {string} activeBtnId
 */
function setActiveJumpButton(activeBtnId) {
  for (const id of SECTION_JUMP_IDS) {
    const btn = document.getElementById(id);
    if (!btn) continue;
    const isActive = id === activeBtnId;
    btn.classList.toggle('is-active', isActive);
    if (isActive) btn.setAttribute('aria-current', 'true');
    else btn.removeAttribute('aria-current');
  }
}

/**
 * Bind click handlers once. Safe to call multiple times.
 */
export function wireEventSlideSectionJumps() {
  const host = document.getElementById('eventSlideScrollable');
  if (host) ensurePinSpacerObserver(host);

  for (const id of SECTION_JUMP_IDS) {
    const btn = document.getElementById(id);
    if (!btn || btn.dataset.sectionJumpBound === '1') continue;
    btn.dataset.sectionJumpBound = '1';

    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const section = btn.getAttribute('data-event-section');
      if (
        section !== 'story' &&
        section !== 'commentary' &&
        section !== 'details' &&
        section !== 'theater-info' &&
        section !== 'theater-lines'
      ) {
        return;
      }
      setActiveJumpButton(id);
      scrollEventSlideSectionIntoView(section);
    });
  }
}
