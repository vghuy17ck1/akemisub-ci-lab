import { isHorizontal, UPROPS_CONTINUATION } from '../buffer.js';
const f32 = Math.fround;
const POINT_SIZE_FALLBACK = 12; // CoreText fallback
/** Tracking in font units for one direction at `ptem`, interpolated between tracks and sizes. */
export function trackingValue(view, data, ptem, track) {
    const sizeCount = data.sizeCount;
    const trackCount = data.trackCount;
    if (sizeCount === 0 || trackCount === 0)
        return 0;
    if (data.sizes + sizeCount * 4 > view.byteLength)
        return 0;
    if (data.tracks + trackCount * 8 > view.byteLength)
        return 0;
    const size = (i) => f32(view.getInt32(data.sizes + i * 4) / 65536);
    const trackAt = (t) => f32(view.getInt32(data.tracks + t * 8) / 65536);
    // Value of one track entry at ptem, 0 when its per-size values are out of range.
    const entryValue = (t) => {
        const values = data.base + view.getUint16(data.tracks + t * 8 + 6);
        if (values + sizeCount * 2 > view.byteLength)
            return 0;
        const value = (i) => view.getInt16(values + i * 2);
        for (let i = 0; i < sizeCount; i++) {
            const s1 = size(i);
            if (s1 < ptem)
                continue;
            if (i === 0)
                return value(0);
            const s0 = size(i - 1);
            const v0 = value(i - 1);
            const v1 = value(i);
            if (Math.abs(f32(s1 - s0)) < f32(1.1920929e-7))
                return f32(f32(v0 + v1) / 2);
            const t = f32(f32(ptem - s0) / f32(s1 - s0));
            return f32(v0 + f32(t * (v1 - v0)));
        }
        return value(sizeCount - 1);
    };
    if (trackCount === 1)
        return entryValue(0);
    let i = 0;
    let j = trackCount - 1;
    while (i + 1 < trackCount && trackAt(i + 1) <= track)
        i++;
    while (j > 0 && trackAt(j - 1) >= track)
        j--;
    if (i === j)
        return entryValue(i);
    const t0 = trackAt(i);
    const t1 = trackAt(j);
    const interp = Math.abs(f32(t1 - t0)) < f32(1.1920929e-7) ? 0 : f32(f32(track - t0) / f32(t1 - t0));
    const a = entryValue(i);
    const b = entryValue(j);
    return f32(a + f32(interp * f32(b - a)));
}
function saturatingAdd(a, b) {
    return Math.max(-0x80000000, Math.min(0x7fffffff, a + b));
}
/** Adds the tracking to the advance of the first glyph of each grapheme. */
export function applyTrak(font, b) {
    const trak = font.trak;
    if (!trak)
        return;
    const ptem = font.ptem > 0 ? font.ptem : POINT_SIZE_FALLBACK;
    const horizontal = isHorizontal(b.direction);
    const data = horizontal ? trak.horizontal : trak.vertical;
    const tracking = data ? trackingValue(font.view, data, ptem, 0) : 0;
    // em_scalef: round to nearest, halves toward positive infinity.
    const add = horizontal
        ? Math.floor(font.emFScaleX(tracking) + 0.5)
        : Math.floor(font.emFScaleY(tracking) + 0.5);
    let start = 0;
    while (start < b.len) {
        let end = start + 1;
        while (end < b.len && (b.var2[end] & UPROPS_CONTINUATION) !== 0)
            end++;
        if (horizontal)
            b.xAdvance[start] = saturatingAdd(b.xAdvance[start], add);
        else
            b.yAdvance[start] = saturatingAdd(b.yAdvance[start], add);
        start = end;
    }
}
