// The caption settings of the viewer (size, colors, edge), as the custom properties the overlay
// reads. The user layer of the stylesheet takes a value only where a property is set, so the
// styles of the cue file apply for everything the viewer left alone.
import { AkemiSubError } from '../../errors/akemisub-error.js';
const MAX_FONT_SCALE = 10;
const EDGES = ['none', 'raised', 'depressed', 'uniform', 'drop-shadow'];
const BLACK = '#000';
const WHITE = '#fff';
// text-shadow of each edge style, in em so it scales with the text
const EDGE_SHADOWS = {
    none: 'none',
    raised: `-0.05em -0.05em 0 ${WHITE}, 0.05em 0.05em 0 ${BLACK}`,
    depressed: `0.05em 0.05em 0 ${WHITE}, -0.05em -0.05em 0 ${BLACK}`,
    uniform: `0.06em 0 0 ${BLACK}, -0.06em 0 0 ${BLACK}, 0 0.06em 0 ${BLACK}, 0 -0.06em 0 ${BLACK}`,
    'drop-shadow': `0.08em 0.08em 0.12em ${BLACK}`,
};
export const USER_STYLE_PROPERTIES = [
    '--akemisub-caption-font-scale',
    '--akemisub-caption-family',
    '--akemisub-caption-color',
    '--akemisub-caption-background',
    '--akemisub-caption-descendant-background',
    '--akemisub-caption-window',
    '--akemisub-caption-edge',
];
function invalid(field, expected, got) {
    return new AkemiSubError('invalid-argument', `userStyle${field === '' ? '' : `.${field}`} must be ${expected}`, {
        details: { field, got },
    });
}
function checkCss(field, property, value) {
    if (typeof value !== 'string' || value.trim() === '') {
        throw invalid(field, 'a non-empty string', value);
    }
    // the page can tell whether the browser reads the value, a worker or node cannot
    if (typeof CSS !== 'undefined' && !CSS.supports(property, value)) {
        throw invalid(field, `a CSS ${property}`, value);
    }
}
function checkUnit(field, value) {
    if (typeof value !== 'number' || !(value >= 0 && value <= 1)) {
        throw invalid(field, 'a number from 0 to 1', value);
    }
}
/** Throws `invalid-argument` for a value the overlay cannot use. */
export function checkUserStyle(style) {
    if (typeof style !== 'object' || style === null)
        throw invalid('', 'an object', style);
    if (style.fontScale !== undefined) {
        if (!(style.fontScale > 0 && style.fontScale <= MAX_FONT_SCALE)) {
            throw invalid('fontScale', `a number above 0 and up to ${MAX_FONT_SCALE}`, style.fontScale);
        }
    }
    if (style.fontFamily !== undefined)
        checkCss('fontFamily', 'font-family', style.fontFamily);
    if (style.color !== undefined)
        checkCss('color', 'color', style.color);
    if (style.opacity !== undefined)
        checkUnit('opacity', style.opacity);
    if (style.backgroundColor !== undefined) {
        checkCss('backgroundColor', 'color', style.backgroundColor);
    }
    if (style.backgroundOpacity !== undefined)
        checkUnit('backgroundOpacity', style.backgroundOpacity);
    if (style.windowColor !== undefined)
        checkCss('windowColor', 'color', style.windowColor);
    if (style.edge !== undefined && !EDGES.includes(style.edge)) {
        throw invalid('edge', `one of ${EDGES.join(', ')}`, style.edge);
    }
}
function withOpacity(color, opacity) {
    if (opacity === undefined || opacity === 1)
        return color;
    return `color-mix(in srgb, ${color} ${Math.round(opacity * 10000) / 100}%, transparent)`;
}
/** The value of each custom property of `USER_STYLE_PROPERTIES`, null where the style leaves it. */
export function userStyleValues(style) {
    const text = style.color !== undefined || style.opacity !== undefined;
    const background = style.backgroundColor !== undefined || style.backgroundOpacity !== undefined;
    return [
        style.fontScale === undefined ? null : String(style.fontScale),
        style.fontFamily ?? null,
        text ? withOpacity(style.color ?? WHITE, style.opacity) : null,
        background ? withOpacity(style.backgroundColor ?? BLACK, style.backgroundOpacity) : null,
        // the background of the viewer replaces the ones of styled parts inside the cue
        background ? 'transparent' : null,
        style.windowColor ?? null,
        style.edge === undefined ? null : EDGE_SHADOWS[style.edge],
    ];
}
