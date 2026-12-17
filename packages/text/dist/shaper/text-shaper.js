// Shaper backed by the @akemisub/text port of HarfRust.
import { Buffer } from '../shape/buffer.js';
import { prepareShaping } from '../shape/prepare.js';
import { shape } from '../shape/shape.js';
import { VERIFIED_SCRIPTS } from '../shape/verified-scripts.js';
export class TextShaper {
    id = '@akemisub/text';
    verifiedScripts = new Set(VERIFIED_SCRIPTS);
    buffer = new Buffer();
    async prepare(run) {
        if (!run.font)
            throw new TypeError('TextShaper: run.font is not set');
        await prepareShaping(run.font, run.script, run.direction, run.language, run.features);
    }
    shape(run, out) {
        const font = run.font;
        if (!font)
            throw new TypeError('TextShaper: run.font is not set');
        const b = this.buffer;
        b.reset();
        b.addCodepoints(run.text, run.start, run.end, run.offset, run.length);
        b.direction = run.direction;
        b.script = run.script;
        b.language = run.language;
        shape(font, b, run.features);
        const len = b.len;
        out.reserve(len);
        out.len = len;
        for (let i = 0; i < len; i++) {
            out.glyph[i] = b.glyph[i];
            out.cluster[i] = b.cluster[i] + run.start;
            out.xAdvance[i] = b.xAdvance[i];
            out.yAdvance[i] = b.yAdvance[i];
            out.xOffset[i] = b.xOffset[i];
            out.yOffset[i] = b.yOffset[i];
        }
    }
}
