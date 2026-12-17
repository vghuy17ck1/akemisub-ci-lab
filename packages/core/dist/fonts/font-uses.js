// What fonts a script needs and when, for prefetching before render.
import { computeFontBold, computeFontItalic } from '../ass/tags/math.js';
import { eventStyles } from '../ass/tags/style-override.js';
import { OP_DRAWING, OP_GLYPH, TAG_B, TAG_FN, TAG_I, TAG_R } from '../ass/tags/tag-table.js';
import { EFF_BANNER, EFF_SCROLL, } from '../ass/tags/tokenizer.js';
import { languageName } from './font-language.js';
/** Key equal for font descriptions that libass's font cache treats as one ASS_Font. */
export function fontDescKey(desc) {
    const key = `${desc.family}\n${desc.bold}\n${desc.italic}\n${desc.vertical ? 1 : 0}`;
    // A description without a language keeps the key libass's font cache would use.
    return desc.language ? `${key}\n${desc.language}` : key;
}
/** Lists the font descriptions the glyphs of one event use, from the font tags alone. */
class FontUseScanner {
    program;
    eventLanguage;
    // The descriptions of one event, found by comparing the numbers a glyph carries. Equal family
    // strings have equal ids, so this groups exactly what `fontDescKey` groups. The sets are reused.
    families = [];
    bolds = [];
    italics = [];
    verticals = [];
    sets = [];
    found = 0;
    last = -1; // the description of the previous glyph, which the next one usually shares
    constructor(program, eventLanguage) {
        this.program = program;
        this.eventLanguage = eventLanguage;
    }
    /** Appends the uses of event `e` to `out`. */
    scan(e, out) {
        const program = this.program;
        // frame-loop-ignore: tokenizes the event the first time it is scanned
        program.ensureEvent(e);
        const startMs = program.eventStartMs[e];
        const endMs = startMs + program.eventDurationMs[e];
        // The font part of evaluateEvent: the style and the font, bold, italic and reset tags. The
        // glyph limit is the same.
        const effKind = program.eventEffectKind[e];
        const explicit = effKind === EFF_BANNER ||
            effKind === EFF_SCROLL ||
            program.eventHasHardOverrides[e] !== 0
            ? 1
            : 0;
        const styles = eventStyles(program, explicit);
        let curStyle = program.eventStyleIndex[e];
        let fontFamilyId = styles.fontFamilyId[curStyle];
        let fontVertical = styles.fontVertical[curStyle];
        let bold = styles.bold[curStyle];
        let italic = styles.italic[curStyle];
        let fontBold = styles.fontBold[curStyle];
        let fontItalic = styles.fontItalic[curStyle];
        this.found = 0;
        this.last = -1;
        let glyphCount = 0;
        const capacity = program.maxEventGlyphs;
        const ops = program.opChunks[program.eventOpChunk[e]];
        const opEnd = program.eventOpEnd[e];
        for (let ip = program.eventOpStart[e]; ip < opEnd; ip++) {
            const code = ops.opCode[ip];
            if (code === OP_GLYPH) {
                if (glyphCount++ < capacity) {
                    this.addGlyph(fontFamilyId, fontBold, fontItalic, fontVertical, ops.opI0[ip]);
                }
            }
            else if (code === OP_DRAWING) {
                glyphCount++;
            }
            else if (code === TAG_FN) {
                if ((ops.opFlags[ip] & 1) !== 0) {
                    fontFamilyId = ops.opI0[ip];
                    fontVertical = (ops.opFlags[ip] >>> 1) & 1;
                }
                else {
                    fontFamilyId = styles.fontFamilyId[curStyle];
                    fontVertical = styles.fontVertical[curStyle];
                }
                fontBold = computeFontBold(bold);
                fontItalic = computeFontItalic(italic);
            }
            else if (code === TAG_B) {
                let val = ops.opI0[ip];
                if (ops.opNargs[ip] === 0 || !(val === 0 || val === 1 || val >= 100)) {
                    val = styles.bold[curStyle];
                }
                bold = val;
                fontBold = computeFontBold(bold);
            }
            else if (code === TAG_I) {
                let val = ops.opI0[ip];
                if (ops.opNargs[ip] === 0 || !(val === 0 || val === 1)) {
                    val = styles.italic[curStyle];
                }
                italic = val;
                fontItalic = computeFontItalic(italic);
            }
            else if (code === TAG_R) {
                curStyle = ops.opI0[ip];
                fontFamilyId = styles.fontFamilyId[curStyle];
                fontVertical = styles.fontVertical[curStyle];
                bold = styles.bold[curStyle];
                italic = styles.italic[curStyle];
                fontBold = styles.fontBold[curStyle];
                fontItalic = styles.fontItalic[curStyle];
            }
        }
        const found = this.found;
        if (found === 0)
            return;
        const language = languageName((this.eventLanguage?.[e] ?? 0));
        for (let k = 0; k < found; k++) {
            const desc = {
                family: program.getString(this.families[k]),
                bold: this.bolds[k],
                italic: this.italics[k],
                vertical: this.verticals[k] === 1,
                ...(language !== undefined && { language }),
            };
            out.push({
                desc,
                startMs,
                endMs,
                codepoints: [...this.sets[k]].sort((a, b) => a - b),
            });
        }
    }
    addGlyph(family, bold, italic, vertical, symbol) {
        let at = this.last;
        if (at < 0 ||
            this.families[at] !== family ||
            this.bolds[at] !== bold ||
            this.italics[at] !== italic ||
            this.verticals[at] !== vertical) {
            at = -1;
            for (let k = 0; k < this.found; k++) {
                if (this.families[k] === family &&
                    this.bolds[k] === bold &&
                    this.italics[k] === italic &&
                    this.verticals[k] === vertical) {
                    at = k;
                    break;
                }
            }
            if (at < 0) {
                at = this.found++;
                this.families[at] = family;
                this.bolds[at] = bold;
                this.italics[at] = italic;
                this.verticals[at] = vertical;
                const set = this.sets[at];
                if (set)
                    set.clear();
                else
                    this.sets[at] = new Set();
            }
            this.last = at;
        }
        this.sets[at].add(symbol);
    }
}
/**
 * Reads the font tags of every event once and lists the font descriptions its glyphs use,
 * in event start order. Font tags do not animate, so one pass shows every description.
 * `eventLanguage` is the id per event from `eventLanguages`, so prefetch loads the faces layout will use.
 */
export function collectFontUses(program, eventLanguage) {
    const scanner = new FontUseScanner(program, eventLanguage);
    const uses = [];
    for (let e = 0; e < program.eventCount; e++)
        scanner.scan(e, uses);
    return uses.sort((a, b) => a.startMs - b.startMs);
}
/**
 * The font uses of a script, found for the events that overlap a time range when it is asked for.
 * An event is scanned once. A far seek or a long script costs only the events around the playhead.
 */
export class FontUseIndex {
    scanner;
    cache;
    byStart;
    startMs;
    endMs;
    constructor(program, eventLanguage) {
        this.scanner = new FontUseScanner(program, eventLanguage);
        const count = program.eventCount;
        this.cache = new Array(count);
        this.startMs = program.eventStartMs;
        this.endMs = new Float64Array(count);
        for (let e = 0; e < count; e++) {
            this.endMs[e] = program.eventStartMs[e] + program.eventDurationMs[e];
        }
        // ties keep event order, as in the stable sort of `collectFontUses`
        this.byStart = Int32Array.from({ length: count }, (_, e) => e).sort((a, b) => this.startMs[a] - this.startMs[b] || a - b);
    }
    /** The uses of the events overlapping [fromMs, toMs), in start order. */
    between(fromMs, toMs) {
        const uses = [];
        for (let i = 0; i < this.byStart.length; i++) {
            const e = this.byStart[i];
            if (this.startMs[e] >= toMs)
                break;
            if (this.endMs[e] <= fromMs)
                continue;
            for (const use of this.eventUses(e))
                uses.push(use);
        }
        return uses;
    }
    /** The position in start order of the first event that starts after `ms`. @frameLoop */
    firstStartAfter(ms) {
        let low = 0;
        let high = this.byStart.length;
        while (low < high) {
            const mid = (low + high) >>> 1;
            if (this.startMs[this.byStart[mid]] <= ms)
                low = mid + 1;
            else
                high = mid;
        }
        return low;
    }
    /** The event at `position` in start order, -1 past the last. @frameLoop */
    eventInStartOrder(position) {
        return position < this.byStart.length ? this.byStart[position] : -1;
    }
    /** Scans the events of the range in slices of about `sliceMs`, so that `between` then finds them. */
    async prepare(fromMs, toMs, sliceMs) {
        let sliceEnd = performance.now() + sliceMs;
        for (let i = 0; i < this.byStart.length; i++) {
            const e = this.byStart[i];
            if (this.startMs[e] >= toMs)
                break;
            if (this.endMs[e] <= fromMs || this.cache[e])
                continue;
            this.eventUses(e);
            if (performance.now() >= sliceEnd) {
                await yieldToEventLoop();
                sliceEnd = performance.now() + sliceMs;
            }
        }
    }
    eventUses(e) {
        let found = this.cache[e];
        if (!found) {
            found = [];
            this.scanner.scan(e, found);
            this.cache[e] = found;
        }
        return found;
    }
}
// A message runs after the queued ones, with no 4 ms floor that nested timers have.
function yieldToEventLoop() {
    return new Promise((resolve) => {
        const channel = new MessageChannel();
        channel.port1.onmessage = () => {
            channel.port1.close();
            resolve();
        };
        channel.port2.postMessage(null);
    });
}
