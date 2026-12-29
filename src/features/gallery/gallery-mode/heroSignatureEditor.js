/**
 * Full-screen hero signature editor for Intel titles.
 * Group mode edits the whole name; letter mode edits selected characters.
 */

import {
    cloneHeroSignature,
    createHeroSignatureId,
    defaultHeroSignature,
    defaultHeroSignatureStyle,
    resolveHeroSignatureLetterStyle,
    resolveHeroSignatureStampStyle,
    HERO_SIGNATURE_BLENDS,
} from './heroSignatureModel.js?v=14';
import {
    refreshHeroSignatureStampMasks,
    renderHeroSignatureTitle,
} from './heroSignatureRender.js?v=52';
import { getHeroSignature, saveHeroSignature } from './heroSignatureStorage.js?v=15';
import { loadHeroStampLibrary, saveHeroStampLibrary } from './heroStampLibrary.js?v=8';
import {
    buildHeroSignatureColorField,
    readHeroSignatureColorEvent,
    readHeroSignatureColorReset,
    syncHeroSignatureColorField,
} from './heroSignatureColorPicker.js?v=4';

/** @type {HTMLElement | null} */
let editorEl = null;

/** @type {HTMLElement | null} */
let previewEl = null;

/** @type {number} */
let previewFrame = 0;

/** @type {HTMLElement | null} */
let angleGuideEl = null;

/** @type {HTMLElement | null} */
let positionGuideEl = null;

/** @type {string} */
let activeHeroKey = '';

/** @type {string} */
let activeDisplayName = '';

/** @type {import('./heroSignatureModel.js').HeroSignature} */
let draft = defaultHeroSignature();

/** @type {'group' | 'letters' | 'stamps'} */
let editMode = 'group';

/** @type {string} */
let selectedStampId = '';

/** @type {import('./heroSignatureModel.js').HeroStampLibraryItem[]} */
let stampLibrary = [];

/** @type {string} */
let editingLibraryId = '';

/** @type {{ id: string, kind: 'stamp' | 'mask', startX: number, startY: number, originX: number, originY: number } | null} */
let stampDrag = null;

/** @type {{ hostW: number, hostH: number, wordLeft: number, wordTop: number, wordW: number, wordH: number } | null} */
let stampLayoutBefore = null;

/** @type {string} */
let activeSection = 'fill';

/** @type {Set<number>} */
let selectedLetters = new Set();

/** @type {((signature: import('./heroSignatureModel.js').HeroSignature) => void) | null} */
let onSaved = null;

const SLIDER_SPECS = {
    gradientAngle: { label: 'Angle', min: 0, max: 360, step: 1, suffix: '°' },
    gradientX: { label: 'Position X', min: 0, max: 100, step: 1, suffix: '%' },
    gradientY: { label: 'Position Y', min: 0, max: 100, step: 1, suffix: '%' },
    gradientProximity: { label: 'Proximity', min: 0, max: 100, step: 1, suffix: '%' },
    strokeWidth: { label: 'Stroke width', min: 0, max: 8, step: 0.5, suffix: 'px' },
    caving: { label: 'Caving', min: 0, max: 8, step: 0.5, suffix: 'px' },
    size: { label: 'Size', min: 0.4, max: 2.2, step: 0.05, suffix: '' },
    shift: { label: 'Baseline', min: -0.6, max: 0.6, step: 0.02, suffix: '' },
    shiftX: { label: 'Horizontal', min: -0.6, max: 0.6, step: 0.02, suffix: '' },
    tracking: { label: 'Tracking', min: -0.6, max: 0.4, step: 0.01, suffix: '' },
    rotate: { label: 'Rotation', min: -45, max: 45, step: 1, suffix: '°' },
    slant: { label: 'Slant', min: -28, max: 28, step: 1, suffix: '°' },
    scanlineGap: { label: 'Line gap', min: 2, max: 16, step: 0.5, suffix: 'px' },
    scanlineThickness: { label: 'Line thickness', min: 1, max: 8, step: 0.5, suffix: 'px' },
    scanlineOpacity: { label: 'Line opacity', min: 0, max: 1, step: 0.05, suffix: '' },
    scanlineAngle: { label: 'Line angle', min: 0, max: 360, step: 1, suffix: '°' },
    glitchOffset: { label: 'Glitch offset', min: 0, max: 16, step: 0.5, suffix: 'px' },
    glitchSplit: { label: 'Glitch split', min: 10, max: 90, step: 1, suffix: '%' },
    glitchOpacity: { label: 'Glitch opacity', min: 0, max: 1, step: 0.05, suffix: '' },
    papyrusRoughness: { label: 'Roughness', min: 0, max: 8, step: 0.1, suffix: '' },
    papyrusFiber: { label: 'Fray', min: 0, max: 1, step: 0.05, suffix: '' },
    papyrusWear: { label: 'Wear', min: 0, max: 1, step: 0.05, suffix: '' },
    papyrusScale: { label: 'Tear scale', min: 0.4, max: 2.5, step: 0.05, suffix: '' },
    phantomCopies: { label: 'Copy amount', min: 1, max: 8, step: 1, suffix: '' },
    phantomOffsetX: { label: 'Offset X', min: -1.5, max: 1.5, step: 0.02, suffix: '' },
    phantomOffsetY: { label: 'Offset Y', min: -1.5, max: 1.5, step: 0.02, suffix: '' },
    phantomOpacity: { label: 'Opacity', min: 0, max: 1, step: 0.05, suffix: '' },
    phantomFade: { label: 'Fade', min: 0, max: 1, step: 0.05, suffix: '' },
    textureScale: { label: 'Scale', min: 0.04, max: 0.4, step: 0.005, suffix: '' },
    textureRotate: { label: 'Rotation', min: 0, max: 360, step: 1, suffix: '°' },
    textureX: { label: 'Position X', min: 0, max: 100, step: 1, suffix: '%' },
    textureY: { label: 'Position Y', min: 0, max: 100, step: 1, suffix: '%' },
    textureOpacity: { label: 'Opacity', min: 0, max: 1, step: 0.05, suffix: '' },
    stampSize: { label: 'Stamp size', min: 0.05, max: 12, step: 0.05, suffix: '' },
    stampRotate: { label: 'Stamp rotation', min: -180, max: 180, step: 1, suffix: '°' },
};

export function isHeroSignatureEditorOpen() {
    return Boolean(editorEl && !editorEl.hidden);
}

export function closeHeroSignatureEditor() {
    if (!editorEl) return;
    if (previewFrame) {
        cancelAnimationFrame(previewFrame);
        previewFrame = 0;
    }
    editorEl.hidden = true;
    hideAngleGuide();
    hidePositionGuide();
    document.getElementById('atlasGalleryHost')?.classList.remove('gallery-mode--signature-edit');
}

/**
 * @param {{
 *   heroKey: string,
 *   displayName: string,
 *   onSaved?: (signature: import('./heroSignatureModel.js').HeroSignature) => void,
 * }} opts
 */
export async function openHeroSignatureEditor(opts) {
    const host = document.getElementById('atlasGalleryHost');
    if (!host) return;
    activeHeroKey = String(opts.heroKey || '').trim();
    activeDisplayName = String(opts.displayName || activeHeroKey).trim();
    if (!activeHeroKey || !activeDisplayName) return;
    onSaved = typeof opts.onSaved === 'function' ? opts.onSaved : null;
    draft = await getHeroSignature(activeHeroKey);
    stampLibrary = await loadHeroStampLibrary();
    editMode = 'group';
    selectedLetters = new Set();
    selectedStampId = '';
    editingLibraryId = '';
    activeSection = 'fill';
    ensureEditor(host);
    if (!editorEl) return;
    editorEl.hidden = false;
    host.classList.add('gallery-mode--signature-edit');
    syncEditorChrome();
    renderPreview();
}

/**
 * @param {HTMLElement} host
 */
function ensureEditor(host) {
    if (editorEl && editorEl.isConnected) return;
    editorEl = document.createElement('div');
    editorEl.className = 'hero-signature-editor';
    editorEl.hidden = true;
    editorEl.setAttribute('role', 'dialog');
    editorEl.setAttribute('aria-modal', 'true');
    editorEl.setAttribute('aria-label', 'Edit hero signature');

    editorEl.innerHTML = `
        <div class="hero-signature-editor__bar">
            <button type="button" class="hero-signature-editor__btn" data-action="cancel">Back</button>
            <div class="hero-signature-editor__heading">
                <p class="hero-signature-editor__kicker">Hero signature</p>
                <h2 class="hero-signature-editor__title"></h2>
            </div>
            <div class="hero-signature-editor__bar-actions">
                <button type="button" class="hero-signature-editor__btn" data-action="reset">Reset</button>
                <button type="button" class="hero-signature-editor__btn hero-signature-editor__btn--save" data-action="save">Save</button>
            </div>
        </div>
        <div class="hero-signature-editor__preview-wrap">
            <h1 class="hero-signature-editor__preview gallery-mode__hero-title"></h1>
            <div class="hero-signature-editor__angle-guide" hidden>
                <span class="hero-signature-editor__angle-line"></span>
                <span class="hero-signature-editor__angle-readout">180°</span>
            </div>
            <div class="hero-signature-editor__position-guide" hidden>
                <span class="hero-signature-editor__position-cross"></span>
                <span class="hero-signature-editor__position-readout">50% · 50%</span>
            </div>
        </div>
        <div class="hero-signature-editor__modes" role="tablist" aria-label="Signature edit mode">
            <button type="button" class="hero-signature-editor__mode is-active" data-mode="group">Group</button>
            <button type="button" class="hero-signature-editor__mode" data-mode="letters">Letters</button>
            <button type="button" class="hero-signature-editor__mode" data-mode="stamps">Stamps</button>
        </div>
        <p class="hero-signature-editor__hint"></p>
        <div class="hero-signature-editor__controls"></div>
    `;

    previewEl = editorEl.querySelector('.hero-signature-editor__preview');
    angleGuideEl = editorEl.querySelector('.hero-signature-editor__angle-guide');
    positionGuideEl = editorEl.querySelector('.hero-signature-editor__position-guide');
    const controls = editorEl.querySelector('.hero-signature-editor__controls');
    if (controls) {
        controls.classList.add('scrollbar-custom');
        controls.appendChild(buildControls());
    }

    editorEl.addEventListener('click', onEditorClick);
    editorEl.addEventListener('input', onEditorInput);
    editorEl.addEventListener('change', onEditorInput);
    editorEl.addEventListener('pointerdown', onEditorPointerDown);
    editorEl.addEventListener('pointermove', onEditorPointerMove);
    editorEl.addEventListener('pointerup', onEditorPointerUp);
    editorEl.addEventListener('pointercancel', onEditorPointerUp);
    editorEl.addEventListener('paste', onEditorPaste);
    host.appendChild(editorEl);
}

function buildControls() {
    const wrap = document.createElement('div');
    wrap.className = 'hero-signature-editor__sections';
    const defaults = defaultHeroSignatureStyle();

    const tabs = document.createElement('div');
    tabs.className = 'hero-signature-editor__tabs';
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', 'Signature sections');
    wrap.appendChild(tabs);

    const windows = document.createElement('div');
    windows.className = 'hero-signature-editor__windows';
    wrap.appendChild(windows);

    windows.appendChild(buildSection('Fill', [
        buildSelectField('fillType', 'Fill', [
            ['solid', 'Solid'],
            ['gradient', 'Gradient'],
        ]),
        buildHeroSignatureColorField({ field: 'fill', label: 'Color', defaultValue: defaults.fill }),
        withShow(buildHeroSignatureColorField({
            field: 'fillTo',
            label: 'Gradient to',
            defaultValue: defaults.fillTo,
        }), 'gradient'),
        withShow(buildSliderField('gradientAngle'), 'gradient'),
        withShow(buildSliderField('gradientProximity'), 'gradient'),
        withShow(buildSliderField('gradientX'), 'gradient'),
        withShow(buildSliderField('gradientY'), 'gradient'),
    ]));

    windows.appendChild(buildSection('Stroke', [
        buildHeroSignatureColorField({
            field: 'strokeColor',
            label: 'Stroke',
            defaultValue: defaults.strokeColor,
        }),
        buildSliderField('strokeWidth'),
        buildSliderField('caving'),
    ]));

    windows.appendChild(buildSection('Texture', [
        buildTextureField(),
        buildSelectField('textureLoop', 'Loop', [
            ['true', 'Loop'],
            ['false', 'Single'],
        ]),
        buildSelectField(
            'textureBlend',
            'Blend',
            HERO_SIGNATURE_BLENDS.map((mode) => [mode, mode.replace('-', ' ')]),
        ),
        buildSliderField('textureOpacity'),
        withShow(buildSelectField('textureFade', 'Texture fade', [
            ['false', 'Off'],
            ['true', 'On'],
        ]), 'gradient'),
        withShow(buildSelectField('textureFadeTo', 'Faded color', [
            ['fill', 'Color'],
            ['fillTo', 'Gradient to'],
        ]), 'texture-fade'),
        buildSliderField('textureScale'),
        buildSliderField('textureRotate'),
        buildSliderField('textureX'),
        buildSliderField('textureY'),
    ]));

    windows.appendChild(buildSection('Layout', [
        buildSliderField('size'),
        buildSliderField('shift'),
        buildSliderField('shiftX'),
        buildSliderField('tracking'),
        buildSliderField('rotate'),
        buildSliderField('slant'),
    ]));

    windows.appendChild(buildStampSection());

    windows.appendChild(buildSection('Effects', [
        buildSelectField('effect', 'Effect', [
            ['none', 'None'],
            ['glitch', 'Glitch'],
            ['scanlines', 'Scanlines'],
            ['papyrus', 'Papyrus'],
            ['phantom', 'Phantom'],
        ]),
        withShow(buildSliderField('scanlineGap'), 'scanlines'),
        withShow(buildSliderField('scanlineThickness'), 'scanlines'),
        withShow(buildSliderField('scanlineOpacity'), 'scanlines'),
        withShow(buildSliderField('scanlineAngle'), 'scanlines'),
        withShow(buildHeroSignatureColorField({
            field: 'scanlineColor',
            label: 'Line color',
            defaultValue: defaults.scanlineColor,
        }), 'scanlines'),
        withShow(buildSliderField('glitchOffset'), 'glitch'),
        withShow(buildSliderField('glitchSplit'), 'glitch'),
        withShow(buildSliderField('glitchOpacity'), 'glitch'),
        withShow(buildHeroSignatureColorField({
            field: 'glitchCyan',
            label: 'Glitch cyan',
            defaultValue: defaults.glitchCyan,
        }), 'glitch'),
        withShow(buildHeroSignatureColorField({
            field: 'glitchRed',
            label: 'Glitch red',
            defaultValue: defaults.glitchRed,
        }), 'glitch'),
        withShow(buildSliderField('papyrusRoughness'), 'papyrus'),
        withShow(buildSliderField('papyrusFiber'), 'papyrus'),
        withShow(buildSliderField('papyrusWear'), 'papyrus'),
        withShow(buildSliderField('papyrusScale'), 'papyrus'),
        withShow(buildSliderField('phantomCopies'), 'phantom'),
        withShow(buildSliderField('phantomOffsetX'), 'phantom'),
        withShow(buildSliderField('phantomOffsetY'), 'phantom'),
        withShow(buildSliderField('phantomOpacity'), 'phantom'),
        withShow(buildSliderField('phantomFade'), 'phantom'),
    ]));

    const clearRow = document.createElement('div');
    clearRow.className = 'hero-signature-editor__clear-row';
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'hero-signature-editor__btn';
    clearBtn.dataset.action = 'clear-letter';
    clearBtn.textContent = 'Clear letter override';
    const clearAllBtn = document.createElement('button');
    clearAllBtn.type = 'button';
    clearAllBtn.className = 'hero-signature-editor__btn';
    clearAllBtn.dataset.action = 'clear-all-letters';
    clearAllBtn.textContent = 'Clear all letter overrides';
    clearRow.append(clearBtn, clearAllBtn);
    wrap.appendChild(clearRow);
    windows.querySelectorAll('.hero-signature-editor__section').forEach((section) => {
        if (!(section instanceof HTMLElement)) return;
        const id = section.dataset.section || '';
        const tab = document.createElement('button');
        tab.type = 'button';
        tab.className = 'hero-signature-editor__tab';
        tab.dataset.sectionTab = id;
        tab.setAttribute('role', 'tab');
        tab.textContent = section.dataset.sectionTitle || id;
        tabs.appendChild(tab);
    });
    return wrap;
}

/**
 * @param {string} title
 * @param {HTMLElement[]} fields
 * @returns {HTMLElement}
 */
function buildStampSection() {
    const section = document.createElement('section');
    section.className = 'hero-signature-editor__section';
    section.dataset.section = 'stamps';
    section.dataset.sectionTitle = 'Stamps';
    section.setAttribute('role', 'tabpanel');
    const heading = document.createElement('h3');
    heading.className = 'hero-signature-editor__section-title';
    heading.textContent = 'Stamps';
    const body = document.createElement('div');
    body.className = 'hero-signature-editor__section-body hero-signature-editor__stamp-body';
    body.innerHTML = `
        <div class="hero-signature-editor__field hero-signature-stamp-add">
            <span>Stamp</span>
            <div class="hero-signature-texture__row">
                <p class="hero-signature-stamp__hint">Choose a file or paste an image</p>
                <button type="button" class="hero-signature-editor__btn" data-stamp-action="pick">Choose</button>
            </div>
            <input class="hero-signature-stamp__file" type="file" accept="image/*" />
        </div>
        <div class="hero-signature-stamp-library" data-stamp-library></div>
        <div class="hero-signature-stamp-selected" data-stamp-selected hidden>
            <label class="hero-signature-editor__field">
                <span>Match to text</span>
                <select data-stamp-field="matchToText">
                    <option value="false">Off</option>
                    <option value="true">On</option>
                </select>
            </label>
            <label class="hero-signature-editor__field">
                <span>Behind text</span>
                <select data-stamp-field="behindText">
                    <option value="false">Off</option>
                    <option value="true">On</option>
                </select>
            </label>
            <div class="hero-signature-editor__field hero-signature-editor__slider-row">
                <span>Stamp size <em data-stamp-value="size"></em></span>
                <input type="range" min="0.05" max="12" step="0.05" data-stamp-field="size" />
                <button type="button" class="hero-signature-editor__reset" data-stamp-reset="size">Reset</button>
            </div>
            <div class="hero-signature-editor__field hero-signature-editor__slider-row">
                <span>Stamp rotation <em data-stamp-value="rotate"></em></span>
                <input type="range" min="-180" max="180" step="1" data-stamp-field="rotate" />
                <button type="button" class="hero-signature-editor__reset" data-stamp-reset="rotate">Reset</button>
            </div>
            <label class="hero-signature-editor__field">
                <span>Masked border</span>
                <select data-stamp-field="maskBorder">
                    <option value="false">Off</option>
                    <option value="true">On</option>
                </select>
            </label>
            <div class="hero-signature-stamp-mask-controls" data-stamp-mask-controls hidden>
                <div class="hero-signature-editor__field hero-signature-editor__slider-row">
                    <span>Mask size <em data-stamp-value="maskSize"></em></span>
                    <input type="range" min="0.05" max="12" step="0.05" data-stamp-field="maskSize" />
                    <button type="button" class="hero-signature-editor__reset" data-stamp-reset="maskSize">Reset</button>
                </div>
                <div class="hero-signature-editor__field hero-signature-editor__slider-row">
                    <span>Mask width <em data-stamp-value="maskScaleX"></em></span>
                    <input type="range" min="0.2" max="4" step="0.05" data-stamp-field="maskScaleX" />
                    <button type="button" class="hero-signature-editor__reset" data-stamp-reset="maskScaleX">Reset</button>
                </div>
                <div class="hero-signature-editor__field hero-signature-editor__slider-row">
                    <span>Mask height <em data-stamp-value="maskScaleY"></em></span>
                    <input type="range" min="0.2" max="4" step="0.05" data-stamp-field="maskScaleY" />
                    <button type="button" class="hero-signature-editor__reset" data-stamp-reset="maskScaleY">Reset</button>
                </div>
                <div class="hero-signature-editor__field hero-signature-editor__slider-row">
                    <span>Mask offset X <em data-stamp-value="maskOffsetX"></em></span>
                    <input type="range" min="-100" max="100" step="0.5" data-stamp-field="maskOffsetX" />
                    <button type="button" class="hero-signature-editor__reset" data-stamp-reset="maskOffsetX">Reset</button>
                </div>
                <div class="hero-signature-editor__field hero-signature-editor__slider-row">
                    <span>Mask offset Y <em data-stamp-value="maskOffsetY"></em></span>
                    <input type="range" min="-100" max="100" step="0.5" data-stamp-field="maskOffsetY" />
                    <button type="button" class="hero-signature-editor__reset" data-stamp-reset="maskOffsetY">Reset</button>
                </div>
                <div class="hero-signature-editor__field hero-signature-editor__slider-row">
                    <span>Mask rotation <em data-stamp-value="maskRotate"></em></span>
                    <input type="range" min="-180" max="180" step="1" data-stamp-field="maskRotate" />
                    <button type="button" class="hero-signature-editor__reset" data-stamp-reset="maskRotate">Reset</button>
                </div>
                <button type="button" class="hero-signature-editor__btn" data-stamp-action="apply-mask">Apply mask</button>
                <button type="button" class="hero-signature-editor__btn" data-stamp-action="edit-mask">Edit mask</button>
            </div>
            <button type="button" class="hero-signature-editor__btn" data-stamp-action="remove">Remove stamp</button>
        </div>
    `;
    section.append(heading, body);
    return section;
}

/**
 * @param {string} title
 * @param {HTMLElement[]} fields
 */
function buildTextureField() {
    const wrap = document.createElement('div');
    wrap.className = 'hero-signature-editor__field hero-signature-texture';
    wrap.innerHTML = `
        <span>Texture</span>
        <div class="hero-signature-texture__row">
            <span class="hero-signature-texture__preview" aria-hidden="true"></span>
            <p class="hero-signature-texture__hint">Choose a file or paste an image</p>
            <button type="button" class="hero-signature-editor__btn" data-texture-action="pick">Choose</button>
            <button type="button" class="hero-signature-editor__reset" data-texture-action="clear">Clear</button>
        </div>
        <input class="hero-signature-texture__file" type="file" accept="image/*" />
    `;
    return wrap;
}

/**
 * @param {string} texture
 */
function syncTextureField(texture) {
    if (!editorEl) return;
    const preview = editorEl.querySelector('.hero-signature-texture__preview');
    const hint = editorEl.querySelector('.hero-signature-texture__hint');
    if (preview instanceof HTMLElement) {
        preview.style.backgroundImage = texture ? `url("${texture}")` : '';
        preview.style.backgroundSize = texture ? 'cover' : '';
    }
    if (hint) hint.textContent = texture ? 'Texture wrap on' : 'Choose a file or paste an image';
}

/**
 * @param {File} file
 */
async function applyTextureFile(file) {
    if (!file.type.startsWith('image/')) return;
    const texture = await readFileAsDataUrl(file);
    applyDraftField('texture', texture);
    syncEditorChrome();
    renderPreview();
}

/**
 * @param {File} file
 * @returns {Promise<string>}
 */
function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
    });
}

/**
 * @param {ClipboardEvent} event
 */
function onEditorPaste(event) {
    const items = [...(event.clipboardData?.items || [])];
    const imageItem = items.find((item) => item.type.startsWith('image/'));
    const file = imageItem?.getAsFile();
    if (!file) return;
    event.preventDefault();
    if (editMode === 'stamps' || activeSection === 'stamps') {
        void addStampFromFile(file);
        return;
    }
    void applyTextureFile(file);
}

function buildSection(title, fields) {
    const section = document.createElement('section');
    section.className = 'hero-signature-editor__section';
    section.dataset.section = title.toLowerCase();
    section.dataset.sectionTitle = title;
    section.setAttribute('role', 'tabpanel');
    const heading = document.createElement('h3');
    heading.className = 'hero-signature-editor__section-title';
    heading.textContent = title;
    const body = document.createElement('div');
    body.className = 'hero-signature-editor__section-body';
    for (const field of fields) body.appendChild(field);
    section.append(heading, body);
    return section;
}

/**
 * @param {string} field
 * @param {string} label
 * @param {[string, string][]} options
 * @returns {HTMLElement}
 */
function buildSelectField(field, label, options) {
    const row = document.createElement('label');
    row.className = 'hero-signature-editor__field';
    const name = document.createElement('span');
    name.textContent = label;
    const select = document.createElement('select');
    select.dataset.field = field;
    for (const [value, text] of options) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = text;
        select.appendChild(option);
    }
    row.append(name, select);
    return row;
}

/**
 * @param {keyof typeof SLIDER_SPECS} field
 * @returns {HTMLElement}
 */
function buildSliderField(field) {
    const spec = SLIDER_SPECS[field];
    const row = document.createElement('div');
    row.className = 'hero-signature-editor__field hero-signature-editor__slider-row';
    row.innerHTML = `
        <span>${spec.label} <em data-slider-value="${field}"></em></span>
        <input type="range" min="${spec.min}" max="${spec.max}" step="${spec.step}" data-field="${field}" />
        <button type="button" class="hero-signature-editor__reset" data-reset-field="${field}">Reset</button>
    `;
    return row;
}

/**
 * @param {HTMLElement} el
 * @param {string} show
 * @returns {HTMLElement}
 */
function withShow(el, show) {
    el.dataset.show = show;
    return el;
}

function currentEditStyle() {
    if (editMode === 'stamps' && selectedStampId) {
        const stamp = draft.stamps.find((item) => item.id === selectedStampId);
        if (stamp?.matchToText) return resolveHeroSignatureStampStyle(draft, selectedStampId);
    }
    if (editMode === 'letters' && selectedLetters.size) {
        const first = Math.min(...selectedLetters);
        return resolveHeroSignatureLetterStyle(draft, first);
    }
    return { ...defaultHeroSignatureStyle(), ...draft.group };
}

function selectedStamp() {
    return draft.stamps.find((item) => item.id === selectedStampId) || null;
}

/**
 * @param {{ rebuildLibrary?: boolean, liveControl?: EventTarget | null }} [options]
 */
function syncEditorChrome(options = {}) {
    if (!editorEl) return;
    const liveControl = options.liveControl instanceof HTMLElement ? options.liveControl : null;
    const title = editorEl.querySelector('.hero-signature-editor__title');
    if (title) title.textContent = activeDisplayName;
    editorEl.querySelectorAll('.hero-signature-editor__mode').forEach((btn) => {
        btn.classList.toggle('is-active', btn.getAttribute('data-mode') === editMode);
    });
    const hint = editorEl.querySelector('.hero-signature-editor__hint');
    if (hint) {
        if (editMode === 'stamps') {
            const stamp = selectedStamp();
            hint.textContent = stamp
                ? (stamp.maskBorder && !stamp.maskApplied
                    ? 'Drag the red mask clone, resize or offset it, then apply it to cut that shape out of the letter.'
                    : stamp.matchToText
                        ? 'Drag the selected stamp to place it. Fill, stroke, texture, and effects override this stamp.'
                        : 'Drag the selected stamp to place it. Turn on Match to text to copy the letter styling.')
                : 'Click a stamp to select it, or add one from the library.';
        } else if (editMode === 'letters') {
            hint.textContent = selectedLetters.size
                ? 'Editing the selected letter. Shift-click to add more letters.'
                : 'Click a letter in the preview to edit it.';
        } else {
            hint.textContent = 'Editing the whole name. Switch to Letters to change one character.';
        }
    }
    const clearBtn = editorEl.querySelector('[data-action="clear-letter"]');
    if (clearBtn instanceof HTMLElement) {
        clearBtn.hidden = editMode !== 'letters';
    }
    const style = currentEditStyle();
    editorEl.querySelectorAll('[data-field]').forEach((field) => {
        if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement)) return;
        const key = field.dataset.field;
        if (!key || !(key in style)) return;
        if (field !== liveControl) field.value = String(style[key]);
        const spec = SLIDER_SPECS[key];
        const readout = editorEl.querySelector(`[data-slider-value="${key}"]`);
        if (spec && readout) readout.textContent = `${style[key]}${spec.suffix}`;
        const row = field.closest('.hero-signature-editor__field');
        syncShowState(row, style);
    });
    editorEl.querySelectorAll('[data-color-field]').forEach((wrap) => {
        if (!(wrap instanceof HTMLElement)) return;
        const key = wrap.dataset.colorField;
        if (!key || !(key in style)) return;
        syncHeroSignatureColorField(wrap, String(style[key]));
        syncShowState(wrap, style);
    });
    editorEl.querySelectorAll('[data-show]').forEach((row) => {
        if (row instanceof HTMLElement) syncShowState(row, style);
    });
    syncTextureField(style.texture);
    syncTextureFadeLabels(style);
    syncStampChrome(options.rebuildLibrary !== false, liveControl);
    syncSectionWindows();
}

/**
 * @param {boolean} [rebuildLibrary]
 * @param {HTMLElement | null} [liveControl]
 */
function syncStampChrome(rebuildLibrary = true, liveControl = null) {
    if (!editorEl) return;
    const libraryEl = editorEl.querySelector('[data-stamp-library]');
    if (rebuildLibrary && libraryEl instanceof HTMLElement) {
        libraryEl.replaceChildren();
        if (!stampLibrary.length) {
            const empty = document.createElement('p');
            empty.className = 'hero-signature-stamp__hint';
            empty.textContent = 'Library is empty. Add a stamp to save it here.';
            libraryEl.appendChild(empty);
        }
        for (const item of stampLibrary) {
            const card = document.createElement('div');
            card.className = 'hero-signature-stamp-card';
            if (editingLibraryId === item.id) card.classList.add('is-editing');
            const thumb = document.createElement('button');
            thumb.type = 'button';
            thumb.className = 'hero-signature-stamp-card__thumb';
            thumb.dataset.stampAction = 'place';
            thumb.dataset.libraryId = item.id;
            thumb.title = `Place ${item.name}`;
            const thumbImage = document.createElement('span');
            thumbImage.style.backgroundImage = `url("${item.image}")`;
            thumb.appendChild(thumbImage);
            const name = document.createElement('p');
            name.textContent = item.name;
            const actions = document.createElement('div');
            actions.className = 'hero-signature-stamp-card__actions';
            const editBtn = document.createElement('button');
            editBtn.type = 'button';
            editBtn.className = 'hero-signature-editor__btn';
            editBtn.dataset.stampAction = 'edit-library';
            editBtn.dataset.libraryId = item.id;
            editBtn.textContent = 'Edit';
            const deleteBtn = document.createElement('button');
            deleteBtn.type = 'button';
            deleteBtn.className = 'hero-signature-editor__btn';
            deleteBtn.dataset.stampAction = 'delete-library';
            deleteBtn.dataset.libraryId = item.id;
            deleteBtn.textContent = 'Delete';
            actions.append(editBtn, deleteBtn);
            card.append(thumb, name, actions);
            if (editingLibraryId === item.id) {
                const edit = document.createElement('div');
                edit.className = 'hero-signature-stamp-card__edit';
                const nameInput = document.createElement('input');
                nameInput.type = 'text';
                nameInput.dataset.stampLibraryName = item.id;
                nameInput.value = item.name;
                const replaceBtn = document.createElement('button');
                replaceBtn.type = 'button';
                replaceBtn.className = 'hero-signature-editor__btn';
                replaceBtn.dataset.stampAction = 'replace-library';
                replaceBtn.dataset.libraryId = item.id;
                replaceBtn.textContent = 'Replace image';
                const saveBtn = document.createElement('button');
                saveBtn.type = 'button';
                saveBtn.className = 'hero-signature-editor__btn';
                saveBtn.dataset.stampAction = 'save-library';
                saveBtn.dataset.libraryId = item.id;
                saveBtn.textContent = 'Save';
                edit.append(nameInput, replaceBtn, saveBtn);
                card.appendChild(edit);
            }
            libraryEl.appendChild(card);
        }
    }
    const selected = selectedStamp();
    const panel = editorEl.querySelector('[data-stamp-selected]');
    if (panel instanceof HTMLElement) panel.hidden = !selected;
    if (!selected) return;
    const match = editorEl.querySelector('[data-stamp-field="matchToText"]');
    if (match instanceof HTMLSelectElement && match !== liveControl) match.value = String(selected.matchToText);
    const behind = editorEl.querySelector('[data-stamp-field="behindText"]');
    if (behind instanceof HTMLSelectElement && behind !== liveControl) behind.value = String(selected.behindText);
    const size = editorEl.querySelector('[data-stamp-field="size"]');
    if (size instanceof HTMLInputElement && size !== liveControl) size.value = String(selected.size);
    const rotate = editorEl.querySelector('[data-stamp-field="rotate"]');
    if (rotate instanceof HTMLInputElement && rotate !== liveControl) rotate.value = String(selected.rotate);
    const sizeReadout = editorEl.querySelector('[data-stamp-value="size"]');
    if (sizeReadout) sizeReadout.textContent = String(selected.size);
    const rotateReadout = editorEl.querySelector('[data-stamp-value="rotate"]');
    if (rotateReadout) rotateReadout.textContent = `${selected.rotate}°`;
    const mask = editorEl.querySelector('[data-stamp-field="maskBorder"]');
    if (mask instanceof HTMLSelectElement && mask !== liveControl) mask.value = String(selected.maskBorder);
    const maskControls = editorEl.querySelector('[data-stamp-mask-controls]');
    if (maskControls instanceof HTMLElement) maskControls.hidden = !selected.maskBorder;
    for (const key of ['maskSize', 'maskScaleX', 'maskScaleY', 'maskOffsetX', 'maskOffsetY', 'maskRotate']) {
        const input = editorEl.querySelector(`[data-stamp-field="${key}"]`);
        if (input instanceof HTMLInputElement && input !== liveControl) input.value = String(selected[key]);
        const readout = editorEl.querySelector(`[data-stamp-value="${key}"]`);
        if (!readout) continue;
        readout.textContent = key === 'maskRotate'
            ? `${selected[key]}°`
            : key === 'maskSize' || key === 'maskScaleX' || key === 'maskScaleY'
                ? String(selected[key])
                : `${selected[key]}%`;
    }
    const applyBtn = editorEl.querySelector('[data-stamp-action="apply-mask"]');
    if (applyBtn instanceof HTMLElement) applyBtn.hidden = !selected.maskBorder || selected.maskApplied;
    const editBtn = editorEl.querySelector('[data-stamp-action="edit-mask"]');
    if (editBtn instanceof HTMLElement) editBtn.hidden = !selected.maskBorder || !selected.maskApplied;
}

/**
 * @param {import('./heroSignatureModel.js').HeroSignatureStyle} style
 */
function syncTextureFadeLabels(style) {
    if (!editorEl) return;
    const select = editorEl.querySelector('[data-field="textureFadeTo"]');
    if (!(select instanceof HTMLSelectElement)) return;
    const fillOption = select.querySelector('option[value="fill"]');
    const fillToOption = select.querySelector('option[value="fillTo"]');
    if (fillOption) fillOption.textContent = `Color ${style.fill}`;
    if (fillToOption) fillToOption.textContent = `Gradient to ${style.fillTo}`;
}

function syncSectionWindows() {
    if (!editorEl) return;
    editorEl.querySelectorAll('.hero-signature-editor__tab').forEach((tab) => {
        if (!(tab instanceof HTMLElement)) return;
        const active = tab.dataset.sectionTab === activeSection;
        tab.classList.toggle('is-active', active);
        tab.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    editorEl.querySelectorAll('.hero-signature-editor__section').forEach((section) => {
        if (!(section instanceof HTMLElement)) return;
        const active = section.dataset.section === activeSection;
        section.classList.toggle('is-active', active);
        section.hidden = !active;
    });
}

/**
 * @param {Element | null} row
 * @param {import('./heroSignatureModel.js').HeroSignatureStyle} style
 */
function syncShowState(row, style) {
    if (!(row instanceof HTMLElement) || !row.dataset.show) return;
    if (row.dataset.show === 'gradient') row.hidden = style.fillType !== 'gradient';
    if (row.dataset.show === 'texture-fade') {
        row.hidden = style.fillType !== 'gradient' || !style.textureFade;
    }
    if (row.dataset.show === 'scanlines') row.hidden = style.effect !== 'scanlines';
    if (row.dataset.show === 'glitch') row.hidden = style.effect !== 'glitch';
    if (row.dataset.show === 'papyrus') row.hidden = style.effect !== 'papyrus';
    if (row.dataset.show === 'phantom') row.hidden = style.effect !== 'phantom';
}

function renderPreview() {
    if (!previewEl || previewFrame) return;
    previewFrame = requestAnimationFrame(() => {
        previewFrame = 0;
        if (!previewEl) return;
        const before = stampLayoutBefore;
        stampLayoutBefore = null;
        paintEditorPreview();
        if (before && followStampsWithLayout(before)) {
            paintEditorPreview();
            syncEditorChrome({ rebuildLibrary: false });
        }
    });
}

function paintEditorPreview() {
    if (!previewEl) return;
    renderHeroSignatureTitle(previewEl, activeDisplayName, draft, {
        selectable: editMode === 'letters',
        selectedIndexes: [...selectedLetters],
        stampsEditable: true,
        selectedStampId,
    });
    previewEl.classList.toggle('is-stamp-editing', editMode === 'stamps');
}

/**
 * @param {string} key
 * @returns {boolean}
 */
function isLayoutField(key) {
    return key === 'size' || key === 'shift' || key === 'shiftX' || key === 'tracking' || key === 'rotate' || key === 'slant';
}

function captureStampLayoutFollow() {
    if (!previewEl || stampLayoutBefore || !draft.stamps.length) return;
    stampLayoutBefore = measureStampLayout(previewEl);
}

/**
 * @param {HTMLElement} host
 * @returns {{ hostW: number, hostH: number, wordLeft: number, wordTop: number, wordW: number, wordH: number } | null}
 */
function measureStampLayout(host) {
    const word = host.querySelector('.hero-signature__word');
    if (!(word instanceof HTMLElement)) return null;
    const hostBox = host.getBoundingClientRect();
    const wordBox = word.getBoundingClientRect();
    if (hostBox.width < 1 || hostBox.height < 1 || wordBox.width < 1 || wordBox.height < 1) return null;
    return {
        hostW: hostBox.width,
        hostH: hostBox.height,
        wordLeft: wordBox.left - hostBox.left,
        wordTop: wordBox.top - hostBox.top,
        wordW: wordBox.width,
        wordH: wordBox.height,
    };
}

/**
 * Keep stamps on the same spot of the word after a layout resize.
 * @param {{ hostW: number, hostH: number, wordLeft: number, wordTop: number, wordW: number, wordH: number }} before
 * @returns {boolean}
 */
function followStampsWithLayout(before) {
    if (!previewEl || !draft.stamps.length) return false;
    const after = measureStampLayout(previewEl);
    if (!after) return false;
    const sizeRatio = before.wordH > 0 ? after.wordH / before.wordH : 1;
    let changed = false;
    for (const stamp of draft.stamps) {
        const next = remapStampPoint(stamp.x, stamp.y, before, after);
        const nextMask = remapStampPoint(stamp.x + stamp.maskOffsetX, stamp.y + stamp.maskOffsetY, before, after);
        const nextSize = clampStampSize(stamp.size * sizeRatio);
        const nextMaskSize = clampStampSize(stamp.maskSize * sizeRatio);
        const nextMaskOffsetX = Math.min(100, Math.max(-100, nextMask.x - next.x));
        const nextMaskOffsetY = Math.min(100, Math.max(-100, nextMask.y - next.y));
        if (
            next.x !== stamp.x
            || next.y !== stamp.y
            || nextSize !== stamp.size
            || nextMaskSize !== stamp.maskSize
            || nextMaskOffsetX !== stamp.maskOffsetX
            || nextMaskOffsetY !== stamp.maskOffsetY
        ) {
            changed = true;
        }
        stamp.x = next.x;
        stamp.y = next.y;
        stamp.size = nextSize;
        stamp.maskSize = nextMaskSize;
        stamp.maskOffsetX = nextMaskOffsetX;
        stamp.maskOffsetY = nextMaskOffsetY;
    }
    return changed;
}

/**
 * @param {number} x
 * @param {number} y
 * @param {{ hostW: number, hostH: number, wordLeft: number, wordTop: number, wordW: number, wordH: number }} before
 * @param {{ hostW: number, hostH: number, wordLeft: number, wordTop: number, wordW: number, wordH: number }} after
 * @returns {{ x: number, y: number }}
 */
function remapStampPoint(x, y, before, after) {
    const px = (x / 100) * before.hostW;
    const py = (y / 100) * before.hostH;
    const relX = before.wordW > 0 ? (px - before.wordLeft) / before.wordW : 0.5;
    const relY = before.wordH > 0 ? (py - before.wordTop) / before.wordH : 0.5;
    const nextX = after.wordLeft + relX * after.wordW;
    const nextY = after.wordTop + relY * after.wordH;
    return {
        x: Math.min(150, Math.max(-50, (nextX / after.hostW) * 100)),
        y: Math.min(150, Math.max(-50, (nextY / after.hostH) * 100)),
    };
}

/**
 * @param {number} size
 * @returns {number}
 */
function clampStampSize(size) {
    if (!Number.isFinite(size)) return 1;
    return Math.min(12, Math.max(0.05, Math.round(size * 1000) / 1000));
}

/**
 * @param {number} angle
 */
function showAngleGuide(angle) {
    if (!(angleGuideEl instanceof HTMLElement)) return;
    angleGuideEl.hidden = false;
    const line = angleGuideEl.querySelector('.hero-signature-editor__angle-line');
    const readout = angleGuideEl.querySelector('.hero-signature-editor__angle-readout');
    if (line instanceof HTMLElement) line.style.transform = `translate(-50%, -50%) rotate(${angle}deg)`;
    if (readout) readout.textContent = `${Math.round(angle)}°`;
}

function hideAngleGuide() {
    if (angleGuideEl instanceof HTMLElement) angleGuideEl.hidden = true;
}

function hidePositionGuide() {
    if (positionGuideEl instanceof HTMLElement) positionGuideEl.hidden = true;
}

function hideGuides() {
    hideAngleGuide();
    hidePositionGuide();
}

/**
 * @param {number} x
 * @param {number} y
 */
function showPositionGuide(x, y) {
    if (!(positionGuideEl instanceof HTMLElement)) return;
    positionGuideEl.hidden = false;
    const cross = positionGuideEl.querySelector('.hero-signature-editor__position-cross');
    const readout = positionGuideEl.querySelector('.hero-signature-editor__position-readout');
    if (cross instanceof HTMLElement) {
        cross.style.left = `${x}%`;
        cross.style.top = `${y}%`;
    }
    if (readout) readout.textContent = `${Math.round(x)}% · ${Math.round(y)}%`;
}

/**
 * @param {string | undefined} field
 * @returns {boolean}
 */
function isPositionField(field) {
    return field === 'gradientX' || field === 'gradientY' || field === 'textureX' || field === 'textureY';
}

/**
 * @param {PointerEvent} event
 */
function onEditorPointerDown(event) {
    const target = event.target;
    if (target instanceof Element && target.closest('[data-mode]')) return;
    const maskEl = target instanceof Element ? target.closest('.hero-signature__stamp-mask') : null;
    if (maskEl instanceof HTMLElement && previewEl?.contains(maskEl)) {
        const id = maskEl.dataset.stampMaskId || '';
        const stamp = draft.stamps.find((item) => item.id === id);
        if (!stamp) return;
        editMode = 'stamps';
        selectedStampId = id;
        activeSection = 'stamps';
        stampDrag = {
            id,
            kind: 'mask',
            startX: event.clientX,
            startY: event.clientY,
            originX: stamp.maskOffsetX,
            originY: stamp.maskOffsetY,
        };
        maskEl.setPointerCapture?.(event.pointerId);
        syncEditorChrome();
        return;
    }
    const stampEl = target instanceof Element ? target.closest('.hero-signature__stamp') : null;
    if (stampEl instanceof HTMLElement && previewEl?.contains(stampEl)) {
        const id = stampEl.dataset.stampId || '';
        const stamp = draft.stamps.find((item) => item.id === id);
        if (!stamp) return;
        editMode = 'stamps';
        selectedStampId = id;
        activeSection = 'stamps';
        stampDrag = {
            id,
            kind: 'stamp',
            startX: event.clientX,
            startY: event.clientY,
            originX: stamp.x,
            originY: stamp.y,
        };
        stampEl.setPointerCapture?.(event.pointerId);
        previewEl.querySelectorAll('.hero-signature__stamp').forEach((node) => {
            if (node instanceof HTMLElement) node.classList.toggle('is-selected', node.dataset.stampId === id);
        });
        syncEditorChrome();
        return;
    }
    if (!(target instanceof HTMLInputElement)) return;
    if (isAngleField(target.dataset.field)) {
        showAngleGuide(Number(target.value));
        return;
    }
    if (!isPositionField(target.dataset.field)) return;
    const style = currentEditStyle();
    if (target.dataset.field === 'textureX' || target.dataset.field === 'textureY') {
        showPositionGuide(style.textureX, style.textureY);
        return;
    }
    showPositionGuide(style.gradientX, style.gradientY);
}

/**
 * @param {PointerEvent} event
 */
function onEditorPointerMove(event) {
    if (!stampDrag || !previewEl) return;
    const stamp = draft.stamps.find((item) => item.id === stampDrag.id);
    if (!stamp) return;
    const box = previewEl.getBoundingClientRect();
    if (box.width < 1 || box.height < 1) return;
    const dx = ((event.clientX - stampDrag.startX) / box.width) * 100;
    const dy = ((event.clientY - stampDrag.startY) / box.height) * 100;
    if (stampDrag.kind === 'mask') {
        stamp.maskOffsetX = Math.min(100, Math.max(-100, stampDrag.originX + dx));
        stamp.maskOffsetY = Math.min(100, Math.max(-100, stampDrag.originY + dy));
        const clone = previewEl.querySelector(`[data-stamp-mask-id="${stamp.id}"]`);
        if (clone instanceof HTMLElement) {
            clone.style.left = `${stamp.x + stamp.maskOffsetX}%`;
            clone.style.top = `${stamp.y + stamp.maskOffsetY}%`;
        }
        syncStampMaskReadouts(stamp);
        return;
    }
    stamp.x = Math.min(150, Math.max(-50, stampDrag.originX + dx));
    stamp.y = Math.min(150, Math.max(-50, stampDrag.originY + dy));
    const el = previewEl.querySelector(`[data-stamp-id="${stamp.id}"]`);
    if (el instanceof HTMLElement) {
        el.style.left = `${stamp.x}%`;
        el.style.top = `${stamp.y}%`;
    }
    const stroke = previewEl.querySelector(`[data-stamp-stroke-id="${stamp.id}"]`);
    if (stroke instanceof HTMLElement) {
        stroke.style.left = `${stamp.x}%`;
        stroke.style.top = `${stamp.y}%`;
    }
    const clone = previewEl.querySelector(`[data-stamp-mask-id="${stamp.id}"]`);
    if (clone instanceof HTMLElement) {
        clone.style.left = `${stamp.x + stamp.maskOffsetX}%`;
        clone.style.top = `${stamp.y + stamp.maskOffsetY}%`;
    }
    if (stamp.maskBorder && stamp.maskApplied) refreshHeroSignatureStampMasks(previewEl);
}

function onEditorPointerUp() {
    hideGuides();
    if (stampDrag && previewEl) refreshHeroSignatureStampMasks(previewEl);
    stampDrag = null;
}

/**
 * @param {import('./heroSignatureModel.js').HeroSignatureStamp} stamp
 */
function syncStampMaskReadouts(stamp) {
    if (!editorEl) return;
    for (const key of ['maskOffsetX', 'maskOffsetY']) {
        const input = editorEl.querySelector(`[data-stamp-field="${key}"]`);
        if (input instanceof HTMLInputElement) input.value = String(stamp[key]);
        const readout = editorEl.querySelector(`[data-stamp-value="${key}"]`);
        if (readout) readout.textContent = `${Math.round(stamp[key] * 10) / 10}%`;
    }
}

/**
 * @param {string | undefined} field
 * @returns {boolean}
 */
function isAngleField(field) {
    return field === 'gradientAngle' || field === 'scanlineAngle' || field === 'textureRotate';
}

/**
 * @param {MouseEvent} event
 */
function onEditorClick(event) {
    const target = event.target;
    if (!(target instanceof Element) || !editorEl) return;

    const sectionTab = target.closest('[data-section-tab]');
    if (sectionTab instanceof HTMLElement && sectionTab.dataset.sectionTab) {
        activeSection = sectionTab.dataset.sectionTab;
        syncSectionWindows();
        return;
    }

    const colorReset = readHeroSignatureColorReset(target);
    if (colorReset) {
        applyDraftField(colorReset.field, colorReset.value);
        syncEditorChrome();
        renderPreview();
        return;
    }

    const stampAction = target.closest('[data-stamp-action]');
    if (stampAction instanceof HTMLElement) {
        void handleStampAction(stampAction);
        return;
    }
    const stampReset = target.closest('[data-stamp-reset]');
    if (stampReset instanceof HTMLElement) {
        const stamp = selectedStamp();
        const key = stampReset.dataset.stampReset;
        if (stamp && (key === 'size' || key === 'rotate' || key === 'maskSize' || key === 'maskScaleX' || key === 'maskScaleY' || key === 'maskOffsetX' || key === 'maskOffsetY' || key === 'maskRotate')) {
            if (key === 'size') stamp.size = 1;
            else if (key === 'rotate') stamp.rotate = 0;
            else if (key === 'maskSize') stamp.maskSize = stamp.size;
            else if (key === 'maskScaleX' || key === 'maskScaleY') stamp[key] = 1;
            else if (key === 'maskRotate') stamp.maskRotate = stamp.rotate;
            else stamp[key] = 0;
            if (key.startsWith('mask')) stamp.maskApplied = false;
            syncEditorChrome();
            renderPreview();
        }
        return;
    }

    const textureAction = target.closest('[data-texture-action]');
    if (textureAction instanceof HTMLElement) {
        const action = textureAction.dataset.textureAction;
        if (action === 'pick') {
            editorEl.querySelector('.hero-signature-texture__file')?.click();
            return;
        }
        if (action === 'clear') {
            applyDraftField('texture', '');
            syncEditorChrome();
            renderPreview();
            return;
        }
    }

    const resetField = target.closest('[data-reset-field]');
    if (resetField instanceof HTMLElement) {
        const key = resetField.dataset.resetField;
        const defaults = defaultHeroSignatureStyle();
        if (key && key in defaults) {
            if (isLayoutField(key)) captureStampLayoutFollow();
            applyDraftField(key, defaults[key]);
            syncEditorChrome();
            renderPreview();
        }
        return;
    }

    const actionBtn = target.closest('[data-action]');
    if (actionBtn instanceof HTMLElement) {
        const action = actionBtn.dataset.action;
        if (action === 'cancel') {
            closeHeroSignatureEditor();
            return;
        }
        if (action === 'reset') {
            draft = defaultHeroSignature();
            selectedLetters = new Set();
            selectedStampId = '';
            syncEditorChrome();
            renderPreview();
            return;
        }
        if (action === 'save') {
            void saveDraft();
            return;
        }
        if (action === 'clear-letter') {
            for (const index of selectedLetters) delete draft.letters[String(index)];
            syncEditorChrome();
            renderPreview();
            return;
        }
        if (action === 'clear-all-letters') {
            draft.letters = {};
            syncEditorChrome();
            renderPreview();
            return;
        }
    }

    const modeBtn = target.closest('[data-mode]');
    if (modeBtn instanceof HTMLElement) {
        editMode = modeBtn.dataset.mode === 'letters' || modeBtn.dataset.mode === 'stamps'
            ? modeBtn.dataset.mode
            : 'group';
        if (editMode === 'group') selectedLetters = new Set();
        if (editMode !== 'stamps') selectedStampId = '';
        if (editMode === 'stamps') activeSection = 'stamps';
        syncEditorChrome();
        renderPreview();
        return;
    }

    const previewWrap = editorEl.querySelector('.hero-signature-editor__preview-wrap');
    if (editMode === 'letters' && previewEl && previewWrap?.contains(target)) {
        const letter = pickSignatureLetterAtPoint(previewEl, event.clientX, event.clientY);
        if (!(letter instanceof HTMLElement)) return;
        const index = Number(letter.dataset.index);
        if (!Number.isInteger(index)) return;
        if (event.shiftKey) {
            if (selectedLetters.has(index)) selectedLetters.delete(index);
            else selectedLetters.add(index);
        } else {
            selectedLetters = new Set([index]);
        }
        syncEditorChrome();
        renderPreview();
    }
}

/**
 * @param {HTMLElement} preview
 * @param {number} clientX
 * @param {number} clientY
 * @returns {HTMLElement | null}
 */
function pickSignatureLetterAtPoint(preview, clientX, clientY) {
    const letters = [...preview.querySelectorAll('.hero-signature__letter')];
    /** @type {{ letter: HTMLElement, distance: number, inside: boolean } | null} */
    let bestInside = null;
    /** @type {{ letter: HTMLElement, distance: number, inside: boolean } | null} */
    let bestNear = null;
    for (const letter of letters) {
        if (!(letter instanceof HTMLElement)) continue;
        const hit = measureLetterGlyphHit(letter, clientX, clientY);
        if (!hit) continue;
        if (hit.inside && (!bestInside || hit.distance < bestInside.distance)) {
            bestInside = { letter, distance: hit.distance, inside: true };
        }
        if (!bestNear || hit.distance < bestNear.distance) {
            bestNear = { letter, distance: hit.distance, inside: hit.inside };
        }
    }
    if (bestInside) return bestInside.letter;
    if (bestNear && bestNear.distance <= 18) return bestNear.letter;
    return null;
}

/**
 * @param {HTMLElement} letter
 * @param {number} clientX
 * @param {number} clientY
 * @returns {{ inside: boolean, distance: number } | null}
 */
function measureLetterGlyphHit(letter, clientX, clientY) {
    const textNode = Array.from(letter.childNodes).find((node) => node.nodeType === Node.TEXT_NODE);
    if (!(textNode instanceof Text)) return null;
    const slot = letter.closest('.hero-signature__slot');
    const transformHost = slot instanceof HTMLElement ? slot : letter;
    const cs = getComputedStyle(transformHost);
    const savedTransform = transformHost.style.transform;
    transformHost.style.transform = 'none';
    const box = letter.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(textNode);
    const glyph = range.getBoundingClientRect();
    transformHost.style.transform = savedTransform;
    if (box.width < 1 || box.height < 1 || glyph.width < 1 || glyph.height < 1) return null;

    const originX = box.left + box.width / 2;
    const originY = box.top + box.height / 2;
    const matrix = !cs.transform || cs.transform === 'none' ? new DOMMatrix() : new DOMMatrix(cs.transform);
    const local = matrix.inverse().transformPoint(new DOMPoint(clientX - originX, clientY - originY));
    const localX = local.x + originX;
    const localY = local.y + originY;
    const pad = 3;
    const inside = localX >= glyph.left - pad
        && localX <= glyph.right + pad
        && localY >= glyph.top - pad
        && localY <= glyph.bottom + pad;
    const distance = Math.hypot(
        localX - (glyph.left + glyph.right) / 2,
        localY - (glyph.top + glyph.bottom) / 2,
    );
    return { inside, distance };
}

/**
 * @param {Event} event
 */
function onEditorInput(event) {
    const color = readHeroSignatureColorEvent(event.target);
    if (color) {
        applyDraftField(color.field, color.value);
        syncEditorChrome({ rebuildLibrary: false, liveControl: event.target });
        renderPreview();
        return;
    }
    const field = event.target;
    if (field instanceof HTMLInputElement && field.classList.contains('hero-signature-texture__file')) {
        const file = field.files?.[0];
        if (file) void applyTextureFile(file);
        field.value = '';
        return;
    }
    if (field instanceof HTMLInputElement && field.classList.contains('hero-signature-stamp__file')) {
        const file = field.files?.[0];
        if (file) void addStampFromFile(file, field.dataset.replaceLibraryId || '');
        field.value = '';
        field.dataset.replaceLibraryId = '';
        return;
    }
    if (field instanceof HTMLInputElement || field instanceof HTMLSelectElement) {
        const stampKey = field.dataset.stampField;
        if (stampKey) {
            const stamp = selectedStamp();
            if (!stamp) return;
            if (stampKey === 'matchToText') stamp.matchToText = field.value === 'true';
            if (stampKey === 'behindText') stamp.behindText = field.value === 'true';
            if (stampKey === 'maskBorder') {
                stamp.maskBorder = field.value === 'true';
                if (stamp.maskBorder) {
                    stamp.maskApplied = false;
                    stamp.maskSize = stamp.size;
                    stamp.maskScaleX = 1;
                    stamp.maskScaleY = 1;
                    stamp.maskOffsetX = 0;
                    stamp.maskOffsetY = 0;
                    stamp.maskRotate = stamp.rotate;
                } else {
                    stamp.maskApplied = false;
                }
            }
            if (stampKey === 'size') stamp.size = Number(field.value);
            if (stampKey === 'rotate') stamp.rotate = Number(field.value);
            if (stampKey === 'maskSize' || stampKey === 'maskScaleX' || stampKey === 'maskScaleY' || stampKey === 'maskOffsetX' || stampKey === 'maskOffsetY' || stampKey === 'maskRotate') {
                stamp[stampKey] = Number(field.value);
                stamp.maskApplied = false;
            }
            syncEditorChrome({ rebuildLibrary: false, liveControl: field });
            renderPreview();
            return;
        }
    }
    if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement)) return;
    const key = field.dataset.field;
    if (!key) return;
    let value = field.type === 'range' || field.type === 'number' ? Number(field.value) : field.value;
    if (key === 'textureLoop' || key === 'textureFade') value = value === true || value === 'true';
    if (isLayoutField(key)) captureStampLayoutFollow();
    applyDraftField(key, value);
    if (isAngleField(key)) showAngleGuide(Number(value));
    if (isPositionField(key)) {
        const style = currentEditStyle();
        if (key === 'textureX' || key === 'textureY') showPositionGuide(style.textureX, style.textureY);
        else showPositionGuide(style.gradientX, style.gradientY);
    }
    syncEditorChrome({ rebuildLibrary: false, liveControl: field });
    renderPreview();
}

/**
 * @param {string} key
 * @param {string | number | boolean} value
 */
function applyDraftField(key, value) {
    if (editMode === 'stamps') {
        const stamp = selectedStamp();
        if (stamp?.matchToText) {
            stamp.overrides = { ...stamp.overrides, [key]: value };
            return;
        }
    }
    if (editMode === 'group') {
        draft.group = { ...draft.group, [key]: value };
        return;
    }
    if (!selectedLetters.size) return;
    for (const index of selectedLetters) {
        const slot = String(index);
        draft.letters[slot] = { ...(draft.letters[slot] || {}), [key]: value };
    }
}

/**
 * @param {File} file
 * @param {string} [replaceLibraryId]
 */
async function addStampFromFile(file, replaceLibraryId = '') {
    if (!file.type.startsWith('image/')) return;
    const image = await readFileAsDataUrl(file);
    const name = String(file.name || 'Stamp').replace(/\.[^.]+$/, '') || 'Stamp';
    if (replaceLibraryId) {
        stampLibrary = stampLibrary.map((item) => (
            item.id === replaceLibraryId ? { ...item, image } : item
        ));
        for (const stamp of draft.stamps) {
            if (stamp.libraryId === replaceLibraryId) stamp.image = image;
        }
        await saveHeroStampLibrary(stampLibrary);
        syncEditorChrome();
        renderPreview();
        return;
    }
    const libraryItem = {
        id: createHeroSignatureId('lib'),
        name,
        image,
    };
    stampLibrary = [...stampLibrary, libraryItem];
    await saveHeroStampLibrary(stampLibrary);
    placeLibraryStamp(libraryItem);
}

/**
 * @param {import('./heroSignatureModel.js').HeroStampLibraryItem} item
 */
function placeLibraryStamp(item) {
    const stamp = {
        id: createHeroSignatureId('stamp'),
        libraryId: item.id,
        name: item.name,
        image: item.image,
        x: 50,
        y: 50,
        size: 1,
        rotate: 0,
        matchToText: false,
        behindText: false,
        maskBorder: false,
        maskApplied: false,
        maskThickness: 6,
        maskSize: 1,
        maskScaleX: 1,
        maskScaleY: 1,
        maskOffsetX: 0,
        maskOffsetY: 0,
        maskRotate: 0,
        overrides: {},
    };
    draft.stamps = [...draft.stamps, stamp];
    selectedStampId = stamp.id;
    editMode = 'stamps';
    activeSection = 'stamps';
    syncEditorChrome();
    renderPreview();
}

/**
 * @param {HTMLElement} actionEl
 */
async function handleStampAction(actionEl) {
    const action = actionEl.dataset.stampAction;
    const libraryId = actionEl.dataset.libraryId || '';
    if (action === 'pick') {
        const input = editorEl?.querySelector('.hero-signature-stamp__file');
        if (input instanceof HTMLInputElement) {
            input.dataset.replaceLibraryId = '';
            input.click();
        }
        return;
    }
    if (action === 'place') {
        const item = stampLibrary.find((entry) => entry.id === libraryId);
        if (item) placeLibraryStamp(item);
        return;
    }
    if (action === 'remove') {
        draft.stamps = draft.stamps.filter((stamp) => stamp.id !== selectedStampId);
        selectedStampId = '';
        syncEditorChrome();
        renderPreview();
        return;
    }
    if (action === 'apply-mask' || action === 'edit-mask') {
        const stamp = selectedStamp();
        if (!stamp?.maskBorder) return;
        stamp.maskApplied = action === 'apply-mask';
        syncEditorChrome();
        renderPreview();
        return;
    }
    if (action === 'edit-library') {
        editingLibraryId = libraryId;
        syncEditorChrome();
        return;
    }
    if (action === 'replace-library') {
        const input = editorEl?.querySelector('.hero-signature-stamp__file');
        if (input instanceof HTMLInputElement) {
            input.dataset.replaceLibraryId = libraryId;
            input.click();
        }
        return;
    }
    if (action === 'save-library') {
        const nameInput = editorEl?.querySelector(`[data-stamp-library-name="${libraryId}"]`);
        const name = nameInput instanceof HTMLInputElement ? nameInput.value.trim() || 'Stamp' : 'Stamp';
        stampLibrary = stampLibrary.map((item) => (item.id === libraryId ? { ...item, name } : item));
        for (const stamp of draft.stamps) {
            if (stamp.libraryId === libraryId) stamp.name = name;
        }
        editingLibraryId = '';
        await saveHeroStampLibrary(stampLibrary);
        syncEditorChrome();
        renderPreview();
        return;
    }
    if (action === 'delete-library') {
        stampLibrary = stampLibrary.filter((item) => item.id !== libraryId);
        draft.stamps = draft.stamps.filter((stamp) => stamp.libraryId !== libraryId);
        if (!draft.stamps.some((stamp) => stamp.id === selectedStampId)) selectedStampId = '';
        if (editingLibraryId === libraryId) editingLibraryId = '';
        await saveHeroStampLibrary(stampLibrary);
        syncEditorChrome();
        renderPreview();
    }
}

async function saveDraft() {
    for (const stamp of draft.stamps) {
        if (stamp.maskBorder) stamp.maskApplied = true;
    }
    const saved = cloneHeroSignature(draft);
    await saveHeroSignature(activeHeroKey, saved);
    onSaved?.(saved);
    syncEditorChrome();
    renderPreview();
    const saveBtn = editorEl?.querySelector('[data-action="save"]');
    if (saveBtn instanceof HTMLElement) {
        saveBtn.textContent = 'Saved';
        window.setTimeout(() => {
            if (saveBtn.isConnected) saveBtn.textContent = 'Save';
        }, 900);
    }
}
