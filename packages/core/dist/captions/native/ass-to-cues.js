import { AkemiSubError } from '../../errors/index.js';
import { createNativeCue, escapeCueText } from './native-cue.js';
const ALIGN_HORIZONTAL_MASK = 3;
const ALIGN_TOP = 4;
const ALIGN_MIDDLE = 8;
const HALIGN_LEFT = 1;
const HALIGN_RIGHT = 3;
// Middle row of the screen, as a percentage of the video height
const MIDDLE_LINE = 50;
const POSITION_TAG = /\\(?:pos|move|org)\s*\(/i;
const DRAWING_TAG = /\\p(\d+)/g;
const ALIGN_TAG = /\\an(\d)|\\a(\d+)/;
const WRAP_TAG = /\\q(\d)/g;
const WRAP_STYLE_END_OF_LINE = 2;
const WRAP_STYLE_MAX = 3;
// libass `numpad2align`
function numpadToAlignment(numpad) {
    if (numpad < 1 || numpad > 9)
        return 0;
    const horizontal = ((numpad - 1) % 3) + 1;
    if (numpad <= 3)
        return horizontal;
    return numpad <= 6 ? horizontal | ALIGN_MIDDLE : horizontal | ALIGN_TOP;
}
// SSA `\a`: 1 to 3 bottom, 5 to 7 top, 9 to 11 middle
function legacyToAlignment(value) {
    const horizontal = value & ALIGN_HORIZONTAL_MASK;
    if (horizontal === 0)
        return 0;
    if ((value & ALIGN_TOP) !== 0)
        return horizontal | ALIGN_TOP;
    return (value & ALIGN_MIDDLE) !== 0 ? horizontal | ALIGN_MIDDLE : horizontal;
}
function readOverrides(block, out) {
    if (POSITION_TAG.test(block))
        out.positioned = true;
    DRAWING_TAG.lastIndex = 0;
    for (let m = DRAWING_TAG.exec(block); m !== null; m = DRAWING_TAG.exec(block)) {
        if (Number(m[1]) > 0)
            out.drawing = true;
    }
    // libass takes the first alignment tag of an event
    if (out.alignment === 0) {
        const align = ALIGN_TAG.exec(block);
        if (align?.[1] !== undefined)
            out.alignment = numpadToAlignment(Number(align[1]));
        else if (align?.[2] !== undefined)
            out.alignment = legacyToAlignment(Number(align[2]));
    }
}
const TEXT_STOP = /[{\\]/g;
function readWrapStyle(block, current, scriptWrapStyle) {
    let wrap = current;
    WRAP_TAG.lastIndex = 0;
    for (let m = WRAP_TAG.exec(block); m !== null; m = WRAP_TAG.exec(block)) {
        const value = Number(m[1]);
        wrap = value <= WRAP_STYLE_MAX ? value : scriptWrapStyle;
    }
    return wrap;
}
/**
 * The plain text of an event: override blocks dropped, `\N` as a line break. `\n` is a line break
 * only in wrap style 2 and a space otherwise (libass `get_next_char`).
 */
export function stripAssText(raw, scriptWrapStyle = 0) {
    const out = { text: '', positioned: false, drawing: false, alignment: 0 };
    let text = '';
    let wrap = scriptWrapStyle;
    let i = 0;
    while (i < raw.length) {
        const ch = raw[i];
        if (ch === '{') {
            const close = raw.indexOf('}', i + 1);
            if (close >= 0) {
                const block = raw.slice(i + 1, close);
                readOverrides(block, out);
                wrap = readWrapStyle(block, wrap, scriptWrapStyle);
                i = close + 1;
                continue;
            }
        }
        else if (ch === '\\' && i + 1 < raw.length) {
            const next = raw[i + 1];
            if (next === 'N' || next === 'n') {
                text += next === 'N' || wrap === WRAP_STYLE_END_OF_LINE ? '\n' : ' ';
                i += 2;
                continue;
            }
            if (next === 'h') {
                text += ' ';
                i += 2;
                continue;
            }
        }
        // up to the next brace or backslash, which drawings have few of
        TEXT_STOP.lastIndex = i + 1;
        const end = TEXT_STOP.exec(raw)?.index ?? raw.length;
        text += raw.slice(i, end);
        i = end;
    }
    out.text = text
        .split('\n')
        .map((line) => line.trim())
        .join('\n')
        .trim();
    return out;
}
function applyAlignment(cue, alignment) {
    const horizontal = alignment & ALIGN_HORIZONTAL_MASK;
    let align = 'center';
    if (horizontal === HALIGN_LEFT)
        align = 'left';
    else if (horizontal === HALIGN_RIGHT)
        align = 'right';
    let line = 'auto';
    let snapToLines = true;
    let lineAlign = 'start';
    if ((alignment & ALIGN_TOP) !== 0) {
        line = 0;
    }
    else if ((alignment & ALIGN_MIDDLE) !== 0) {
        line = MIDDLE_LINE;
        snapToLines = false;
        lineAlign = 'center';
    }
    return { ...cue, align, line, snapToLines, lineAlign };
}
function styleMatches(name, patterns) {
    const lower = name.toLowerCase();
    for (const pattern of patterns) {
        if (typeof pattern === 'string') {
            if (pattern.toLowerCase() === lower)
                return true;
        }
        else {
            pattern.lastIndex = 0;
            if (pattern.test(name))
                return true;
        }
    }
    return false;
}
function yieldToMacrotask() {
    return new Promise((resolve) => setTimeout(resolve, 0));
}
/**
 * Converts the events of a parsed script. Comment lines are not in a parsed script, so they never
 * show up here. Yields to the event loop so a script of tens of thousands of events does not block.
 */
export async function assToNativeCues(track, options = {}) {
    const skipPositioned = options.skipPositioned ?? true;
    const skipDrawings = options.skipDrawings ?? true;
    const dedupe = options.dedupe ?? true;
    const minLayer = options.minLayer;
    const skipStyles = options.skipStyles ?? [];
    const budgetMs = options.yieldIntervalMs ?? 20;
    const { events, styles, strings } = track;
    const skipped = {
        positioned: 0,
        drawings: 0,
        layer: 0,
        style: 0,
        filtered: 0,
        empty: 0,
        duplicate: 0,
    };
    const seen = new Set();
    const cues = [];
    let sliceStart = performance.now();
    for (let i = 0; i < events.count; i++) {
        // checked on each event: one event can hold hundreds of kilobytes of drawing
        if (performance.now() - sliceStart >= budgetMs) {
            if (options.signal?.aborted) {
                throw new AkemiSubError('aborted', 'The conversion to native cues was aborted');
            }
            await yieldToMacrotask();
            sliceStart = performance.now();
        }
        const layer = events.layer[i];
        if (minLayer !== undefined && layer >= minLayer) {
            skipped.layer++;
            continue;
        }
        const styleIndex = events.style[i];
        const styleName = styleIndex >= 0 && styleIndex < styles.count
            ? strings.get(styles.nameId[styleIndex])
            : '';
        if (skipStyles.length > 0 && styleMatches(styleName, skipStyles)) {
            skipped.style++;
            continue;
        }
        const stripped = stripAssText(strings.get(events.textId[i]), track.info.wrapStyle);
        if (skipPositioned && stripped.positioned) {
            skipped.positioned++;
            continue;
        }
        if (skipDrawings && stripped.drawing) {
            skipped.drawings++;
            continue;
        }
        const start = events.start[i] / 1000;
        const end = events.end[i] / 1000;
        if (options.filter !== undefined) {
            const keep = options.filter({
                start,
                end,
                text: stripped.text,
                layer,
                style: styleName,
                actor: strings.get(events.nameId[i]),
                effect: strings.get(events.effectId[i]),
            });
            if (!keep) {
                skipped.filtered++;
                continue;
            }
        }
        if (stripped.text.length === 0 || !(end > start)) {
            skipped.empty++;
            continue;
        }
        if (dedupe) {
            const key = `${start}|${end}|${stripped.text}`;
            if (seen.has(key)) {
                skipped.duplicate++;
                continue;
            }
            seen.add(key);
        }
        const alignment = stripped.alignment !== 0 ? stripped.alignment : styles.alignment[styleIndex];
        cues.push(applyAlignment(createNativeCue(start, end, escapeCueText(stripped.text)), alignment | 0));
    }
    cues.sort((a, b) => a.start - b.start);
    return { cues, skipped, total: events.count };
}
