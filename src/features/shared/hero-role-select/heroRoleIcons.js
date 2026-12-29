/**
 * Shared Tank / Damage / Support role icons.
 */

export const HERO_ROLE_ICON_BASE = 'src/assets/images/Icons/Role%20Icons/';

/** Vivid role colors used on headings, menus, and dock chatter lines. */
export const HERO_ROLE_COLORS = Object.freeze({
    Tank: '#1E9BFF',
    Damage: '#FF2A2A',
    Support: '#FFD400',
});

/**
 * @param {string} role
 * @returns {string}
 */
export function heroRoleIconUrl(role) {
    const key = String(role || '').trim();
    if (key === 'Tank' || key === 'Damage' || key === 'Support') {
        return `${HERO_ROLE_ICON_BASE}${key}.png`;
    }
    return '';
}

/**
 * @param {string} role
 * @returns {string}
 */
export function heroRoleColor(role) {
    const key = String(role || '').trim();
    return HERO_ROLE_COLORS[key] || '';
}

/**
 * Role icon wrap.
 * @param {string} role
 * @param {string} [extraClass]
 * @returns {HTMLElement | null}
 */
export function createHeroRoleIcon(role, extraClass = '') {
    const iconUrl = heroRoleIconUrl(role);
    if (!iconUrl) return null;
    const wrap = document.createElement('span');
    wrap.className = extraClass
        ? `hero-role-icon-wrap ${extraClass}`
        : 'hero-role-icon-wrap';
    wrap.setAttribute('aria-hidden', 'true');
    const img = document.createElement('img');
    img.className = 'hero-role-icon';
    img.src = iconUrl;
    img.alt = '';
    img.decoding = 'async';
    wrap.appendChild(img);
    return wrap;
}

/**
 * Paint a role heading as icon + label.
 * @param {HTMLElement} heading
 * @param {string} role
 */
export function fillHeroRoleHeading(heading, role) {
    if (!(heading instanceof HTMLElement)) return;
    const label = String(role || '').trim();
    heading.replaceChildren();
    heading.classList.add('hero-role-heading');
    heading.dataset.role = label;
    const color = heroRoleColor(label);
    if (color) heading.style.color = color;
    else heading.style.removeProperty('color');

    const icon = createHeroRoleIcon(label);
    if (icon) heading.appendChild(icon);

    const text = document.createElement('span');
    text.className = 'hero-role-heading__label';
    text.textContent = label;
    heading.appendChild(text);
}
