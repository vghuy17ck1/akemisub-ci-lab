const SPACE = 0x20;
const NEWLINE = 0x0a;
const BREAK_SOFT = 1;
const BREAK_HARD = 2;
/** @frameLoop */
export function wrapLines(a, scale, wrapStyle, maxTextWidth) {
    wrapNaive(a, wrapStyle, maxTextWidth);
    a.ensureLines(a.nLines);
    if (wrapStyle !== 1)
        rebalance(a);
    trimWhitespace(a);
    measureText(a, scale);
}
// wrap_lines_naive: a new line at the last space once a line overflows.
/** @frameLoop */
function wrapNaive(a, wrapStyle, maxTextWidth) {
    const n = a.length;
    let s1 = 0;
    let lastBreakable = -1;
    let breakType = 0;
    a.nLines = 1;
    for (let i = 0; i < n; i++) {
        const sym = a.symbol[i];
        let breakAt = -1;
        const sOffset = (a.bboxGlyphXMin[s1] + a.posX[s1]) / 64;
        const len = (a.bboxGlyphXMax[i] + a.posX[i]) / 64 - sOffset;
        if (sym === NEWLINE) {
            breakType = BREAK_HARD;
            breakAt = i;
        }
        else if (len >= maxTextWidth && sym !== SPACE && wrapStyle !== 2) {
            breakType = BREAK_SOFT;
            breakAt = lastBreakable;
        }
        if (sym === SPACE)
            lastBreakable = i;
        if (breakAt !== -1 && breakAt + 1 < n) {
            const lead = breakAt + 1;
            a.linebreak[lead] = breakType;
            lastBreakable = -1;
            s1 = lead;
            a.nLines++;
        }
    }
}
/** @frameLoop */
function rewindTrailingSpaces(a, start1, start2) {
    let g = start2;
    do
        g--;
    while (g > start1 && a.symbol[g] === SPACE);
    return g;
}
/** @frameLoop */
function lineExtent(a, from, to) {
    return ((a.bboxGlyphXMax[to] +
        a.posX[to] -
        (a.bboxGlyphXMin[from] + a.posX[from])) /
        64);
}
// wrap_lines_rebalance: move the last word of a soft-broken line down while that evens out the
// two line lengths.
/** @frameLoop */
function rebalance(a) {
    const n = a.length;
    let exit = false;
    while (!exit) {
        exit = true;
        let s1 = -1;
        let s2 = -1;
        let s3 = 0;
        for (let i = 0; i <= n; i++) {
            if (i === n || a.linebreak[i]) {
                s1 = s2;
                s2 = s3;
                s3 = i;
                if (s1 >= 0 && a.linebreak[s2] === BREAK_SOFT) {
                    let w = rewindTrailingSpaces(a, s1, s2);
                    const e1Old = w;
                    while (w > s1 && a.symbol[w] !== SPACE)
                        w--;
                    let e1 = w;
                    while (e1 > s1 && a.symbol[e1] === SPACE)
                        e1--;
                    if (a.symbol[w] === SPACE)
                        w++;
                    if (w === s1)
                        continue;
                    const e2 = rewindTrailingSpaces(a, s2, s3);
                    const l1 = lineExtent(a, s1, e1Old);
                    const l2 = lineExtent(a, s2, e2);
                    const l1New = lineExtent(a, s1, e1);
                    const l2New = lineExtent(a, w, e2);
                    if (Math.abs(l1New - l2New) < Math.abs(l1 - l2)) {
                        a.linebreak[w] = BREAK_SOFT;
                        a.linebreak[s2] = 0;
                        s2 = w;
                        exit = false;
                    }
                }
            }
        }
    }
}
/** @frameLoop */
function isTrimmable(a, i) {
    const s = a.symbol[i];
    return (s === SPACE || s === NEWLINE) && !a.linebreak[i];
}
/** @frameLoop */
function markTrimmed(a, i) {
    a.skip[i] = 1;
    a.trimmed[i] = 1;
}
// trim_whitespace
/** @frameLoop */
function trimWhitespace(a) {
    const n = a.length;
    if (!n)
        return;
    let i = n - 1;
    while (i && isTrimmable(a, i))
        markTrimmed(a, i--);
    i = 0;
    while (i < n && isTrimmable(a, i))
        markTrimmed(a, i++);
    if (i < n)
        a.startsNewRun[i] = 1;
    for (i = 0; i < n; i++) {
        if (!a.linebreak[i])
            continue;
        let j = i - 1;
        while (j > 0 && isTrimmable(a, j))
            markTrimmed(a, j--);
        let cur = i;
        const s = a.symbol[i];
        if (s === SPACE || s === NEWLINE) {
            markTrimmed(a, i);
            j = i + 1;
            while (j < n && isTrimmable(a, j))
                markTrimmed(a, j++);
            i = j - 1;
            cur = j;
        }
        if (cur < n)
            a.startsNewRun[cur] = 1;
    }
}
// measure_text and measure_text_on_eol
/** @frameLoop */
function measureText(a, scale) {
    const n = a.length;
    a.height = 0;
    a.textBorderX = 0;
    let line = 0;
    let k = 0.5 / 64;
    let maxAsc = 0;
    let maxDesc = 0;
    let maxBorderY = 0;
    let maxBorderX = 0;
    let emptyTrimmedLine = true;
    for (let i = 0; i < n; i++) {
        if (a.linebreak[i]) {
            endLine(a, scale, k, line, maxAsc, maxDesc, maxBorderX, maxBorderY);
            emptyTrimmedLine = true;
            maxAsc = 0;
            maxDesc = 0;
            maxBorderY = 0;
            maxBorderX = 0;
            k = 0.5 / 64;
            line++;
        }
        // Trimmed whitespace counts only on a line that holds nothing else.
        if (emptyTrimmedLine && !a.trimmed[i]) {
            emptyTrimmedLine = false;
            maxAsc = 0;
            maxDesc = 0;
            maxBorderY = 0;
            maxBorderX = 0;
        }
        else if (!emptyTrimmedLine && a.trimmed[i]) {
            continue;
        }
        maxAsc = Math.max(maxAsc, a.asc[i]);
        maxDesc = Math.max(maxDesc, a.desc[i]);
        maxBorderY = Math.max(maxBorderY, a.borderY[i]);
        maxBorderX = Math.max(maxBorderX, a.borderX[i]);
        if (a.symbol[i] !== NEWLINE)
            k = 1 / 64;
    }
    endLine(a, scale, k, line, maxAsc, maxDesc, maxBorderX, maxBorderY);
    a.height += line * scale.lineSpacing;
}
/** @frameLoop */
function endLine(a, scale, k, line, maxAsc, maxDesc, maxBorderX, maxBorderY) {
    a.lineAsc[line] = k * maxAsc;
    a.lineDesc[line] = k * maxDesc;
    a.height += k * maxAsc + k * maxDesc;
    // VSFilter's biased rounding of the border.
    a.borderBottom = Math.trunc(scale.borderScaleY * maxBorderY + 0.5);
    if (line === 0)
        a.borderTop = a.borderBottom;
    a.textBorderX = Math.max(a.textBorderX, Math.trunc(scale.borderScaleX * maxBorderX + 0.5));
}
