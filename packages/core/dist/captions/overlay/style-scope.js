const CUE_ROOT = '[data-part="cue"]';
const REGION_ROOT = '[data-part="region"]';
const NAME = /^[-\w\u0080-￿]+$/;
const ATTRIBUTE_VALUE = /^[^"'\\\]]*$/;
const LANGUAGE = /^[A-Za-z0-9*-]+$/;
// the elements of the cue text, as the cue DOM marks them
const TYPE_SELECTORS = {
    c: '[data-tag="c"]',
    i: 'i',
    b: 'b',
    u: 'u',
    s: 's',
    ruby: 'ruby',
    rt: 'rt',
    v: '[data-part="voice"]',
    lang: '[data-tag="lang"]',
};
/** One compound selector of `::cue(...)`, or null when the overlay cannot match it. */
function translateCompound(raw) {
    const text = raw.trim();
    if (text.length === 0)
        return null;
    let out = '';
    let rest = text;
    const type = /^[A-Za-z][\w-]*/.exec(rest);
    if (type !== null) {
        const mapped = TYPE_SELECTORS[type[0].toLowerCase()];
        if (mapped === undefined)
            return null;
        out += mapped;
        rest = rest.slice(type[0].length);
    }
    else if (rest.startsWith('*')) {
        rest = rest.slice(1);
    }
    while (rest.length > 0) {
        const cls = /^\.([-\w\u0080-￿]+)/.exec(rest);
        if (cls !== null) {
            out += `.${cls[1]}`;
            rest = rest.slice(cls[0].length);
            continue;
        }
        const attr = /^\[\s*voice\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]*))\s*\]/i.exec(rest);
        if (attr !== null) {
            const value = attr[1] ?? attr[2] ?? attr[3] ?? '';
            if (!ATTRIBUTE_VALUE.test(value))
                return null;
            out += `[data-voice="${value}"]`;
            rest = rest.slice(attr[0].length);
            continue;
        }
        const state = /^:(past|future)(?![-\w])/i.exec(rest);
        if (state !== null) {
            out += `[data-${state[1].toLowerCase()}]`;
            rest = rest.slice(state[0].length);
            continue;
        }
        const lang = /^:lang\(\s*([^)\s]*)\s*\)/i.exec(rest);
        if (lang !== null && LANGUAGE.test(lang[1])) {
            out += `:lang(${lang[1]})`;
            rest = rest.slice(lang[0].length);
            continue;
        }
        return null;
    }
    return out.length > 0 ? out : null;
}
/** The selector for a rule, or null when none of its parts can be matched. */
export function scopeSelector(rule) {
    if (rule.target === 'region') {
        if (rule.selector === '')
            return REGION_ROOT;
        const id = rule.selector.startsWith('#') ? rule.selector.slice(1) : '';
        return NAME.test(id) ? `${REGION_ROOT}[data-id="${id}"]` : null;
    }
    if (rule.selector === '')
        return CUE_ROOT;
    const parts = [];
    for (const compound of rule.selector.split(',')) {
        const trimmed = compound.trim();
        if (trimmed.startsWith('#')) {
            // the identifier of the cue, which is the cue tree itself
            if (!NAME.test(trimmed.slice(1)))
                continue;
            parts.push(`${CUE_ROOT}[data-id="${trimmed.slice(1)}"]`);
            continue;
        }
        const translated = translateCompound(trimmed);
        if (translated !== null)
            parts.push(`${CUE_ROOT} ${translated}`);
    }
    return parts.length > 0 ? parts.join(', ') : null;
}
const ABSOLUTE_SIZE = /^\+?(?:\d+\.?\d*|\.\d+)(?:px|pt|pc|cm|mm|in|q)$/i;
// Sizes in absolute units follow the font scale of the viewer, like the base size does
function scaled(property, value) {
    if (property !== 'font-size' || !ABSOLUTE_SIZE.test(value))
        return value;
    return `calc(${value} * var(--akemisub-caption-font-scale, 1))`;
}
/** The `cue` layer of the overlay: the rules of the file, below the user's own choices. */
export function buildCueCss(rules) {
    let css = '@layer cue {\n';
    for (const rule of rules) {
        const selector = scopeSelector(rule);
        if (selector === null)
            continue;
        let body = '';
        for (const { property, value } of rule.declarations) {
            if (/[{};@]/.test(value))
                continue;
            body += `${property}: ${scaled(property, value)}; `;
        }
        if (body.length > 0)
            css += `  ${selector} { ${body.trimEnd()} }\n`;
    }
    return `${css}}`;
}
