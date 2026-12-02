import { staticHtml } from './dom';

/** Original brand art (hand-written SVG). Colours come from CSS custom properties so they follow light/dark mode. */
const TICKS = 'M24 14V8M30.5 12.7L32 10.1M35.3 17.5L37.9 16M34 24H40M35.3 30.5L37.9 32M30.5 35.3L32 37.9M24 34V40M17.5 35.3L16 37.9M12.7 30.5L10.1 32M14 24H8M12.7 17.5L10.1 16M17.5 12.7L16 10.1';

export function logoSvg(cls = 'logo'): HTMLElement {
  return staticHtml('span', cls,
    `<svg viewBox="0 0 48 48" width="40" height="40" aria-hidden="true" focusable="false">` +
    `<rect x="2" y="2" width="44" height="44" rx="11" fill="var(--accent)" stroke="var(--ink)" stroke-width="2"/>` +
    `<path d="${TICKS}" fill="none" stroke="var(--on-accent)" stroke-width="2" stroke-linecap="round"/>` +
    `<path d="M24 24L31 15.6" stroke="var(--on-accent)" stroke-width="3" stroke-linecap="round"/>` +
    `<circle cx="24" cy="24" r="3" fill="var(--paper)" stroke="var(--on-accent)" stroke-width="2"/></svg>`);
}

/** Compass-needle buddy. `label` is the accessible name (empty string = decorative). */
export function mascotSvg(label: string, cls = 'mascot'): HTMLElement {
  const a11y = label ? `role="img" aria-label="${label.replace(/"/g, '&quot;')}"` : 'aria-hidden="true"';
  return staticHtml('span', cls,
    `<svg viewBox="0 0 120 120" ${a11y} focusable="false">` +
    `<rect x="40" y="100" width="16" height="12" rx="5" fill="var(--paper)" stroke="var(--ink)" stroke-width="2.5"/>` +
    `<rect x="64" y="100" width="16" height="12" rx="5" fill="var(--paper)" stroke="var(--ink)" stroke-width="2.5"/>` +
    `<path d="M20 70Q10 62 14 52M100 70Q110 62 106 52" fill="none" stroke="var(--ink)" stroke-width="2.5" stroke-linecap="round"/>` +
    `<circle cx="60" cy="68" r="38" fill="var(--accent)" stroke="var(--ink)" stroke-width="2.5"/>` +
    `<path d="M60 4L69 30L60 25L51 30Z" fill="var(--paper)" stroke="var(--ink)" stroke-width="2.5" stroke-linejoin="round"/>` +
    `<path d="M32 44L35 47M88 44L85 47" stroke="var(--on-accent)" stroke-width="2.5" stroke-linecap="round"/>` +
    `<circle cx="47" cy="64" r="4.5" fill="var(--on-accent)"/><circle cx="73" cy="64" r="4.5" fill="var(--on-accent)"/>` +
    `<circle cx="38" cy="76" r="5" fill="var(--paper)" opacity=".7"/><circle cx="82" cy="76" r="5" fill="var(--paper)" opacity=".7"/>` +
    `<path d="M51 77Q60 86 69 77" fill="none" stroke="var(--on-accent)" stroke-width="2.5" stroke-linecap="round"/></svg>`);
}

/**
 * Taiwan-edition mascot: the same compass buddy in a bamboo hat (斗笠) holding a bubble tea (珍珠奶茶).
 * Hand-written SVG; colours come from the same CSS tokens as the original mascot.
 */
export function mascotTwSvg(label: string, cls = 'mascot'): HTMLElement {
  const a11y = label ? `role="img" aria-label="${label.replace(/"/g, '&quot;')}"` : 'aria-hidden="true"';
  return staticHtml('span', cls,
    `<svg viewBox="0 0 120 120" ${a11y} focusable="false">` +
    `<rect x="36" y="100" width="16" height="12" rx="5" fill="var(--paper)" stroke="var(--ink)" stroke-width="2.5"/>` +
    `<rect x="60" y="100" width="16" height="12" rx="5" fill="var(--paper)" stroke="var(--ink)" stroke-width="2.5"/>` +
    `<path d="M16 72Q6 64 10 54" fill="none" stroke="var(--ink)" stroke-width="2.5" stroke-linecap="round"/>` +
    `<circle cx="56" cy="70" r="36" fill="var(--accent)" stroke="var(--ink)" stroke-width="2.5"/>` +
    `<path d="M29 46L32 49M83 46L80 49" stroke="var(--on-accent)" stroke-width="2.5" stroke-linecap="round"/>` +
    `<circle cx="44" cy="68" r="4.5" fill="var(--on-accent)"/><circle cx="68" cy="68" r="4.5" fill="var(--on-accent)"/>` +
    `<circle cx="35" cy="79" r="5" fill="var(--paper)" opacity=".7"/><circle cx="77" cy="79" r="5" fill="var(--paper)" opacity=".7"/>` +
    `<path d="M48 80Q56 88 64 80" fill="none" stroke="var(--on-accent)" stroke-width="2.5" stroke-linecap="round"/>` +
    // bamboo hat: cone with weave lines and a chin strap
    `<path d="M56 8L92 46Q56 56 20 46Z" fill="var(--accent-soft)" stroke="var(--ink)" stroke-width="2.5" stroke-linejoin="round"/>` +
    `<path d="M56 8L56 50M56 8L38 49M56 8L74 49M33 36Q56 43 79 36M41 24Q56 29 71 24" fill="none" stroke="var(--ink)" stroke-width="1.4" stroke-linecap="round" opacity=".6"/>` +
    `<circle cx="56" cy="8" r="3" fill="var(--ink)"/>` +
    `<path d="M26 50Q22 66 34 78M86 50Q90 66 78 78" fill="none" stroke="var(--ink)" stroke-width="1.6" stroke-linecap="round" opacity=".55"/>` +
    // bubble tea: cup, lid, straw, tapioca pearls
    `<path d="M101 44L108 30" stroke="var(--ink)" stroke-width="3.5" stroke-linecap="round"/>` +
    `<path d="M88 100L85 66L113 66L110 100Q99 104 88 100Z" fill="var(--paper)" stroke="var(--ink)" stroke-width="2.5" stroke-linejoin="round"/>` +
    `<path d="M86 76L112 76L110 100Q99 104 88 100Z" fill="var(--accent-soft)" stroke="var(--ink)" stroke-width="2.5" stroke-linejoin="round"/>` +
    `<rect x="82" y="60" width="35" height="8" rx="3" fill="var(--paper)" stroke="var(--ink)" stroke-width="2.5"/>` +
    `<circle cx="93" cy="95" r="3" fill="var(--ink)"/><circle cx="100" cy="97" r="3" fill="var(--ink)"/><circle cx="106" cy="94" r="3" fill="var(--ink)"/>` +
    `<circle cx="97" cy="89" r="3" fill="var(--ink)"/><circle cx="104" cy="88" r="3" fill="var(--ink)"/>` +
    `<path d="M88 74Q80 80 90 84" fill="none" stroke="var(--ink)" stroke-width="2.5" stroke-linecap="round"/></svg>`);
}

/**
 * 花布 (floral cloth) band: hand-drawn stylised peonies and leaves on a repeating tile. Purely decorative;
 * it is the only place with its own warm floral colours (see the `.floral-band` tokens in styles.css).
 */
export function floralBandSvg(cls = 'floral-band'): HTMLElement {
  const leaf = (x: number, y: number, r: number) =>
    `<g transform="translate(${x} ${y}) rotate(${r})"><path d="M0 0Q9 -9 0 -22Q-9 -9 0 0Z" fill="var(--fl-leaf)" stroke="var(--ink)" stroke-width="1.2" stroke-linejoin="round"/>` +
    `<path d="M0 -2V-18" stroke="var(--fl-leaf2)" stroke-width="1.2" stroke-linecap="round"/></g>`;
  const petals = (n: number, cy: number, rx: number, ry: number, off: number, fill: string) =>
    Array.from({ length: n }, (_, i) =>
      `<ellipse cx="0" cy="${cy}" rx="${rx}" ry="${ry}" transform="rotate(${off + (360 / n) * i})" fill="${fill}" stroke="var(--ink)" stroke-width="1.2"/>`).join('');
  return staticHtml('div', cls,
    `<svg width="100%" height="72" aria-hidden="true" focusable="false" preserveAspectRatio="xMidYMid slice">` +
    `<defs><g id="fl-peony">${petals(8, -11, 8, 11, 0, 'var(--fl-p1)')}${petals(6, -6, 5.5, 7.5, 20, 'var(--fl-p2)')}` +
    `<circle r="5" fill="var(--accent)" stroke="var(--ink)" stroke-width="1.2"/><circle r="1.6" fill="var(--ink)"/></g>` +
    `<pattern id="fl-tile" width="96" height="72" patternUnits="userSpaceOnUse">` +
    `<rect width="96" height="72" fill="var(--fl-ground)"/>` +
    `${leaf(48, 40, -60)}${leaf(48, 40, 60)}${leaf(48, 40, 180)}${leaf(2, 14, 40)}${leaf(94, 14, -40)}${leaf(2, 66, 140)}${leaf(94, 66, -140)}` +
    `<use href="#fl-peony" transform="translate(24 22)"/>` +
    `<use href="#fl-peony" transform="translate(72 58) scale(.82)"/>` +
    `<circle cx="72" cy="12" r="2.4" fill="var(--fl-p2)" stroke="var(--ink)" stroke-width="1"/>` +
    `<circle cx="24" cy="62" r="2.4" fill="var(--fl-p2)" stroke="var(--ink)" stroke-width="1"/></pattern></defs>` +
    `<rect width="100%" height="72" fill="url(#fl-tile)"/></svg>`);
}
