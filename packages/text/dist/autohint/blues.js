import { TAG_ON } from '../outline.js';
import { BLUE_ADJUSTMENT, BLUE_LONG, BLUE_NEUTRAL, BLUE_SUB_TOP, BLUE_TOP, BLUE_X_HEIGHT, SCRIPTS, } from './styles-data.js';
import { computeHoriSegments, derivedConstant, linkHoriSegments } from './topo.js';
const MAX_BLUES = 8;
const MAX_WIDTHS = 16;
function prevInRange(ix, first, last) {
    return ix <= first ? last : ix - 1;
}
function nextInRange(ix, first, last) {
    return ix >= last ? first : ix + 1;
}
// Check if contour segment has enough remaining points for bump exclusion (aflatin.c:668).
function satisfiesMinLongSegmentLen(firstIx, lastIx, contourFirst, contourLast) {
    const diff = firstIx <= lastIx ? lastIx - firstIx : contourLast - contourFirst + 1 - (firstIx - lastIx);
    return diff + 2 <= contourLast - contourFirst;
}
export function computeDefaultBlues(face, style, shaper, scratchOutline) {
    const script = SCRIPTS[style.scriptIndex];
    const upem = face.unitsPerEm;
    const flatThreshold = Math.trunc(upem / 14);
    const lengthThreshold = Math.trunc(upem / 25);
    const heightThreshold = Math.trunc(upem / 4);
    const blues = [];
    const flats = [];
    const rounds = [];
    for (let b = 0; b < script.blues.length; b++) {
        if (blues.length >= MAX_BLUES)
            continue;
        const bs = script.blues[b];
        if (!bs)
            continue;
        let ascender = 0;
        let descender = 0;
        flats.length = 0;
        rounds.length = 0;
        const isTop = (bs.flags & BLUE_TOP) !== 0;
        const isSubTop = (bs.flags & BLUE_SUB_TOP) !== 0;
        const isTopLike = isTop || isSubTop;
        const isNeutral = (bs.flags & BLUE_NEUTRAL) !== 0;
        const isLong = (bs.flags & BLUE_LONG) !== 0;
        const isXHeight = (bs.flags & BLUE_X_HEIGHT) !== 0;
        for (let c = 0; c < bs.clusters.length; c++) {
            const cluster = bs.clusters[c];
            if (!cluster)
                continue;
            let bestYExtremum = isTop ? -0x7fffffff : 0x7fffffff;
            let bestIsRound = false;
            const count = shaper.shapeCluster(cluster, style.feature);
            for (let gi = 0; gi < count; gi++) {
                const gid = shaper.glyphs[gi];
                if (gid === 0)
                    continue;
                const yOffset = shaper.yOffsets[gi];
                scratchOutline.reset();
                try {
                    if (!face.loadOutline(gid, 0x10000, 0x10000, scratchOutline))
                        continue;
                }
                catch {
                    continue;
                }
                if (scratchOutline.pointCount <= 2)
                    continue;
                const sx = scratchOutline.x;
                const sy = scratchOutline.y;
                const tags = scratchOutline.tags;
                const ends = scratchOutline.contourEnds;
                const cCount = scratchOutline.contourCount;
                let bestPoint = -1;
                let bestY = 0;
                let bestCFirst = 0;
                let bestCLast = -1;
                let cLast = -1;
                for (let cc = 0; cc < cCount; cc++) {
                    const cFirst = cLast + 1;
                    cLast = ends[cc];
                    if (cLast <= cFirst)
                        continue;
                    if (isTopLike) {
                        for (let pp = cFirst; pp <= cLast; pp++) {
                            const py = sy[pp];
                            if (bestPoint < 0 || py > bestY) {
                                bestPoint = pp;
                                bestY = py;
                                const y = py + yOffset;
                                if (y > ascender)
                                    ascender = y;
                            }
                            else {
                                const y = py + yOffset;
                                if (y < descender)
                                    descender = y;
                            }
                        }
                    }
                    else {
                        for (let pp = cFirst; pp <= cLast; pp++) {
                            const py = sy[pp];
                            if (bestPoint < 0 || py < bestY) {
                                bestPoint = pp;
                                bestY = py;
                                const y = py + yOffset;
                                if (y < descender)
                                    descender = y;
                            }
                            else {
                                const y = py + yOffset;
                                if (y > ascender)
                                    ascender = y;
                            }
                        }
                    }
                    if (bestPoint > bestCLast) {
                        bestCFirst = cFirst;
                        bestCLast = cLast;
                    }
                }
                if (bestPoint < 0)
                    continue;
                const bestX = sx[bestPoint];
                let segmentFirst = bestPoint;
                let segmentLast = bestPoint;
                let onPointFirst = tags[bestPoint] === TAG_ON ? bestPoint : -1;
                let onPointLast = onPointFirst;
                let prev = bestPoint;
                do {
                    prev = prevInRange(prev, bestCFirst, bestCLast);
                    const dist = Math.abs(sy[prev] - bestY);
                    if (dist > 5 && Math.abs(sx[prev] - bestX) <= 20 * dist)
                        break;
                    segmentFirst = prev;
                    if (tags[prev] === TAG_ON) {
                        onPointFirst = prev;
                        if (onPointLast < 0)
                            onPointLast = prev;
                    }
                } while (prev !== bestPoint);
                let next = bestPoint;
                do {
                    next = nextInRange(next, bestCFirst, bestCLast);
                    const dist = Math.abs(sy[next] - bestY);
                    if (dist > 5 && Math.abs(sx[next] - bestX) <= 20 * dist)
                        break;
                    segmentLast = next;
                    if (tags[next] === TAG_ON) {
                        onPointLast = next;
                        if (onPointFirst < 0)
                            onPointFirst = next;
                    }
                } while (next !== bestPoint);
                if (isLong) {
                    const segDx = Math.abs(sx[segmentLast] - sx[segmentFirst]);
                    if (segDx < lengthThreshold &&
                        satisfiesMinLongSegmentLen(segmentFirst, segmentLast, bestCFirst, bestCLast)) {
                        let pPrev = bestPoint;
                        do {
                            pPrev = prevInRange(pPrev, bestCFirst, bestCLast);
                            if (sx[pPrev] !== bestX)
                                break;
                        } while (pPrev !== bestPoint);
                        if (pPrev === bestPoint)
                            continue;
                        const left2right = sx[pPrev] < bestX;
                        let first = segmentLast;
                        let last = first;
                        let pFirst = -1;
                        let pLast = -1;
                        let hit = false;
                        do {
                            if (!hit) {
                                first = last;
                                if (tags[first] === TAG_ON) {
                                    pFirst = first;
                                    pLast = first;
                                }
                                else {
                                    pFirst = -1;
                                    pLast = -1;
                                }
                                hit = true;
                            }
                            last = nextInRange(last, bestCFirst, bestCLast);
                            if (Math.abs(bestY - sy[first]) > heightThreshold) {
                                hit = false;
                                continue;
                            }
                            const dist = Math.abs(sy[last] - sy[first]);
                            if (dist > 5 && Math.abs(sx[last] - sx[first]) <= 20 * dist) {
                                hit = false;
                                continue;
                            }
                            if (tags[last] === TAG_ON) {
                                pLast = last;
                                if (pFirst < 0)
                                    pFirst = last;
                            }
                            const l2r = sx[first] < sx[last];
                            const d = Math.abs(sx[last] - sx[first]);
                            if (l2r === left2right && d >= lengthThreshold) {
                                do {
                                    last = nextInRange(last, bestCFirst, bestCLast);
                                    const dy = Math.abs(sy[last] - sy[first]);
                                    // Intentional FreeType aflatin.c:787 next/dist comparison.
                                    if (dy > 5 &&
                                        Math.abs(sx[next] - sx[first]) <= 20 * dist) {
                                        last = prevInRange(last, bestCFirst, bestCLast);
                                        break;
                                    }
                                    pLast = last;
                                    if (tags[last] === TAG_ON) {
                                        pLast = last;
                                        if (pFirst < 0)
                                            pFirst = last;
                                    }
                                } while (last !== segmentFirst);
                                bestY = sy[first];
                                segmentFirst = first;
                                segmentLast = last;
                                onPointFirst = pFirst;
                                onPointLast = pLast;
                                break;
                            }
                        } while (last !== segmentFirst);
                    }
                }
                bestY += yOffset;
                let isRound;
                if (onPointFirst >= 0 &&
                    onPointLast >= 0 &&
                    Math.abs(sx[onPointLast] - sx[onPointFirst]) > flatThreshold) {
                    isRound = false;
                }
                else {
                    isRound = tags[segmentFirst] !== TAG_ON || tags[segmentLast] !== TAG_ON;
                }
                if (isRound && isNeutral)
                    continue;
                if (isTop) {
                    if (bestY > bestYExtremum) {
                        bestYExtremum = bestY;
                        bestIsRound = isRound;
                    }
                }
                else if (bestY < bestYExtremum) {
                    bestYExtremum = bestY;
                    bestIsRound = isRound;
                }
            }
            if (bestYExtremum !== -0x7fffffff && bestYExtremum !== 0x7fffffff) {
                if (bestIsRound)
                    rounds.push(bestYExtremum);
                else
                    flats.push(bestYExtremum);
            }
        }
        if (flats.length === 0 && rounds.length === 0)
            continue;
        rounds.sort((a, b) => a - b);
        flats.sort((a, b) => a - b);
        let blueRef;
        let blueShoot;
        if (flats.length === 0) {
            blueRef = blueShoot = rounds[rounds.length >> 1];
        }
        else if (rounds.length === 0) {
            blueRef = blueShoot = flats[flats.length >> 1];
        }
        else {
            blueRef = flats[flats.length >> 1];
            blueShoot = rounds[rounds.length >> 1];
        }
        if (blueShoot !== blueRef) {
            const overRef = blueShoot > blueRef;
            if (isTopLike !== overRef) {
                blueRef = blueShoot = Math.trunc((blueShoot + blueRef) / 2);
            }
        }
        let blueFlags = bs.flags & (BLUE_TOP | BLUE_SUB_TOP | BLUE_NEUTRAL);
        if (isXHeight)
            blueFlags |= BLUE_ADJUSTMENT;
        blues.push({
            position: blueRef,
            overshoot: blueShoot,
            ascender,
            descender,
            flags: blueFlags,
        });
    }
    if (blues.length <= 1)
        return blues;
    // Sort blues bottom-to-top and prevent overshoot/reference overlaps (aflatin.c:1001).
    const sorted = [];
    for (let i = 0; i < blues.length; i++)
        sorted.push(i);
    for (let i = 1; i < sorted.length; i++) {
        for (let j = i; j >= 1; j--) {
            const b1 = blues[sorted[j - 1]];
            const b2 = blues[sorted[j]];
            const a = (b1.flags & (BLUE_TOP | BLUE_SUB_TOP)) !== 0 ? b1.position : b1.overshoot;
            const bv = (b2.flags & (BLUE_TOP | BLUE_SUB_TOP)) !== 0 ? b2.position : b2.overshoot;
            if (bv >= a)
                break;
            const tmp = sorted[j];
            sorted[j] = sorted[j - 1];
            sorted[j - 1] = tmp;
        }
    }
    for (let i = 0; i < sorted.length - 1; i++) {
        const b1 = blues[sorted[i]];
        const b2 = blues[sorted[i + 1]];
        const b1Top = (b1.flags & (BLUE_TOP | BLUE_SUB_TOP)) !== 0;
        const b2Top = (b2.flags & (BLUE_TOP | BLUE_SUB_TOP)) !== 0;
        const a = b1Top ? b1.overshoot : b1.position;
        const bv = b2Top ? b2.overshoot : b2.position;
        if (a > bv) {
            if (b1Top)
                b1.overshoot = bv;
            else
                b1.position = bv;
        }
    }
    return blues;
}
// Quantize width clusters following af_sort_and_quantize_widths (src/autofit/afhints.c:59).
export function sortAndQuantizeWidths(widths, threshold) {
    if (widths.length <= 1)
        return;
    widths.sort((a, b) => a - b);
    let curIx = 0;
    let curVal = widths[0];
    const lastIx = widths.length - 1;
    let ix = 1;
    while (ix < widths.length) {
        if (widths[ix] - curVal > threshold || ix === lastIx) {
            let sum = 0;
            if (widths[ix] - curVal <= threshold && ix === lastIx)
                ix++;
            for (let j = curIx; j < ix; j++) {
                sum += widths[j];
                widths[j] = 0;
            }
            // Intentional division by end index ix matching FreeType afhints.c:111.
            widths[curIx] = Math.trunc(sum / ix);
            if (ix < lastIx) {
                curIx = ix + 1;
                curVal = widths[curIx];
            }
        }
        ix++;
    }
    let out = 1;
    for (let i = 1; i < widths.length; i++) {
        const v = widths[i];
        if (v !== 0)
            widths[out++] = v;
    }
    widths.length = out;
}
export function computeDefaultHoriWidths(face, style, shaper, outline, axis, scratchOutline) {
    const script = SCRIPTS[style.scriptIndex];
    const upem = face.unitsPerEm;
    const widths = [];
    for (let i = 0; i < script.stdChars.length; i++) {
        const cluster = script.stdChars[i];
        if (!cluster)
            continue;
        const count = shaper.shapeCluster(cluster, style.feature);
        if (count !== 1)
            continue;
        const gid = shaper.glyphs[0];
        if (gid === 0)
            continue;
        let loaded = false;
        try {
            loaded = outline.fill(face, gid, scratchOutline);
        }
        catch {
            loaded = false;
        }
        if (!loaded)
            continue;
        if (outline.pointCount > 0) {
            axis.resetHorizontal(outline.orientation);
            computeHoriSegments(outline, axis);
            linkHoriSegments(outline, axis, 0);
            for (let s = 0; s < axis.segCount; s++) {
                const linkIx = axis.segLinkIx[s];
                if (linkIx > s && axis.segLinkIx[linkIx] === s) {
                    const dist = Math.abs(axis.segPos[s] - axis.segPos[linkIx]);
                    if (widths.length < MAX_WIDTHS)
                        widths.push(dist);
                    else
                        break;
                }
            }
            if (widths.length === 0)
                widths.push(0);
            sortAndQuantizeWidths(widths, Math.trunc(upem / 100));
        }
        break;
    }
    const standardWidth = widths.length > 0 ? widths[0] : derivedConstant(upem, 50);
    const edgeDistanceThreshold = Math.trunc(standardWidth / 5);
    return { widths, standardWidth, edgeDistanceThreshold };
}
