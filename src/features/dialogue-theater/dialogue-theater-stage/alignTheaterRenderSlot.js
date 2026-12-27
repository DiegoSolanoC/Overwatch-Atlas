/**
 * Keep Theater renders on the standard 1200×1003 canvas.
 * Extra width hangs off the left so mismatched art stays centered with the rest.
 */

const STANDARD_ASPECT = 1200 / 1003;

/**
 * @param {HTMLImageElement | null | undefined} img
 */
export function alignTheaterRenderSlot(img) {
    if (!(img instanceof HTMLImageElement)) return;
    const slot = img.parentElement;
    if (!(slot instanceof HTMLElement) || !slot.className.includes('render-slot')) return;

    const apply = () => {
        if (!img.naturalWidth || !img.naturalHeight) return;
        img.style.position = '';
        img.style.right = '';
        img.style.bottom = '';
        img.style.left = '';
        img.style.width = '';
        img.style.height = '';
        img.style.maxWidth = '';
        img.style.maxHeight = '';
        slot.style.width = '';
        slot.style.height = '';

        const displayedH = img.offsetHeight;
        const displayedW = img.offsetWidth;
        if (!(displayedH > 0) || !(displayedW > 0)) return;

        const standardW = displayedH * STANDARD_ASPECT;
        slot.style.width = `${standardW}px`;
        img.style.position = 'absolute';
        img.style.right = '0';
        img.style.bottom = '0';
        img.style.left = 'auto';
    };

    if (img.complete && img.naturalWidth) {
        requestAnimationFrame(apply);
        return;
    }
    img.addEventListener('load', () => requestAnimationFrame(apply), { once: true });
}
