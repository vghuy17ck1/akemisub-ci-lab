// Horizontal Default-group edge grid-fitting, ported from
// skrifa/src/outline/autohint/hint/edges.rs and src/autofit/aflatin.c.
import { mulDiv, pixRound } from '../fixed.js';
import { TOPO_DONE, TOPO_ROUND } from './topo.js';
// Smooth normal-mode stem width snapping (af_latin_compute_stem_width, aflatin.c:3967).
function stemWidth(scaled, width, baseDelta, baseFlags) {
    if (scaled.isExtraLight)
        return width;
    const sign = width < 0 ? -1 : 1;
    let dist = width < 0 ? -width : width;
    if ((baseFlags & TOPO_ROUND) !== 0) {
        if (dist < 80)
            dist = 64;
    }
    else if (dist < 56) {
        dist = 56;
    }
    if (scaled.standardWidth0 >= 0) {
        const minWidth = scaled.standardWidth0;
        if (Math.abs(dist - minWidth) < 40) {
            dist = Math.max(minWidth, 48);
            return dist * sign;
        }
        if (dist < 192) {
            const delta = dist & 63;
            dist &= -64;
            if (delta < 10)
                dist += delta;
            else if (delta < 32)
                dist += 10;
            else if (delta < 54)
                dist += 54;
            else
                dist += delta;
        }
        else {
            let bdelta = 0;
            if ((width > 0 && baseDelta > 0) || (width < 0 && baseDelta < 0)) {
                if (scaled.xPpem < 10)
                    bdelta = baseDelta;
                else if (scaled.xPpem < 30) {
                    bdelta = Math.trunc((baseDelta * (30 - scaled.xPpem)) / 20);
                }
                if (bdelta < 0)
                    bdelta = -bdelta;
            }
            dist = (dist - bdelta + 32) & ~63;
        }
    }
    return dist * sign;
}
function alignLinkedEdge(axis, scaled, baseIx, stemIx) {
    const baseOpos = axis.edgeOpos[baseIx];
    const basePos = axis.edgePos[baseIx];
    const stemOpos = axis.edgeOpos[stemIx];
    const fitted = stemWidth(scaled, stemOpos - baseOpos, basePos - baseOpos, axis.edgeFlags[baseIx]);
    axis.edgePos[stemIx] = basePos + fitted;
}
function alignSerifEdge(axis, baseIx, serifIx) {
    const basePos = axis.edgePos[baseIx];
    const baseOpos = axis.edgeOpos[baseIx];
    const serifOpos = axis.edgeOpos[serifIx];
    axis.edgePos[serifIx] = basePos + (serifOpos - baseOpos);
}
function adjustLink(axis, edgeIx, isNext) {
    let edge2Ix;
    let prevEdgeIx;
    if (isNext) {
        edge2Ix = edgeIx + 1;
        if (edge2Ix >= axis.edgeCount)
            return;
        if ((axis.edgeFlags[edge2Ix] & TOPO_DONE) === 0)
            return;
        prevEdgeIx = edgeIx - 1;
        if (prevEdgeIx < 0)
            return;
    }
    else {
        edge2Ix = edgeIx - 1;
        if (edge2Ix < 0)
            return;
        prevEdgeIx = edge2Ix;
    }
    const pos1 = axis.edgePos[edgeIx];
    const pos2 = axis.edgePos[edge2Ix];
    const badOrder = isNext ? pos1 > pos2 : pos1 < pos2;
    if (!badOrder)
        return;
    const linkIx = axis.edgeLinkIx[edgeIx];
    if (linkIx < 0)
        return;
    if (Math.abs(axis.edgePos[linkIx] - axis.edgePos[prevEdgeIx]) > 16) {
        axis.edgePos[edgeIx] = pos2;
    }
}
function hintLowercaseM(axis) {
    const n = axis.edgeCount;
    const ix1 = n === 6 ? 0 : 1;
    const ix2 = n === 6 ? 2 : 5;
    const ix3 = n === 6 ? 4 : 9;
    const dist1 = axis.edgeOpos[ix2] - axis.edgeOpos[ix1];
    const dist2 = axis.edgeOpos[ix3] - axis.edgeOpos[ix2];
    if (Math.abs(dist1 - dist2) < 8) {
        const pos1 = axis.edgePos[ix1];
        const pos2 = axis.edgePos[ix2];
        const pos3 = axis.edgePos[ix3];
        const delta = pos3 - (2 * pos2 - pos1);
        axis.edgePos[ix3] = pos3 - delta;
        axis.edgeFlags[ix3] = axis.edgeFlags[ix3] | TOPO_DONE;
        const linkIx = axis.edgeLinkIx[ix3];
        if (linkIx >= 0) {
            axis.edgePos[linkIx] = axis.edgePos[linkIx] - delta;
            axis.edgeFlags[linkIx] = axis.edgeFlags[linkIx] | TOPO_DONE;
        }
        if (n === 12) {
            axis.edgePos[8] = axis.edgePos[8] - delta;
            axis.edgePos[11] = axis.edgePos[11] - delta;
        }
    }
}
function findBeforeDone(axis, ix) {
    for (let i = ix - 1; i >= 0; i--) {
        if ((axis.edgeFlags[i] & TOPO_DONE) !== 0)
            return i;
    }
    return -1;
}
function findAfterDone(axis, ix) {
    for (let i = ix + 1; i < axis.edgeCount; i++) {
        if ((axis.edgeFlags[i] & TOPO_DONE) !== 0)
            return i;
    }
    return -1;
}
function isRealSerif(outline, axis, bottomIx, topIx) {
    const fx = outline.fx;
    const topS1 = axis.edgeFirstIx[topIx];
    const topS2 = axis.edgeLastIx[topIx];
    const botS1 = axis.edgeFirstIx[bottomIx];
    const botS2 = axis.edgeLastIx[bottomIx];
    const t0 = fx[axis.segFirstIx[topS1]];
    const t1 = fx[axis.segLastIx[topS1]];
    const t2 = fx[axis.segFirstIx[topS2]];
    const t3 = fx[axis.segLastIx[topS2]];
    const b0 = fx[axis.segFirstIx[botS1]];
    const b1 = fx[axis.segLastIx[botS1]];
    const b2 = fx[axis.segFirstIx[botS2]];
    const b3 = fx[axis.segLastIx[botS2]];
    const minPos = Math.min(t0, t1, t2, t3, b0, b1, b2, b3);
    const maxPos = Math.max(t0, t1, t2, t3, b0, b1, b2, b3);
    for (let e = bottomIx + 1; e < topIx; e++) {
        const es1 = axis.edgeFirstIx[e];
        const es2 = axis.edgeLastIx[e];
        const e0 = fx[axis.segFirstIx[es1]];
        const e1 = fx[axis.segLastIx[es1]];
        const e2 = fx[axis.segFirstIx[es2]];
        const e3 = fx[axis.segLastIx[es2]];
        const eMin = Math.min(e0, e1, e2, e3);
        const eMax = Math.max(e0, e1, e2, e3);
        if (!((eMin < minPos && eMax < minPos) || (eMin > maxPos && eMax > maxPos))) {
            return false;
        }
    }
    return true;
}
function alignRemainingEdges(outline, axis, anchorIxIn) {
    let anchorIx = anchorIxIn;
    const n = axis.edgeCount;
    for (let edgeIx = 0; edgeIx < n; edgeIx++) {
        const flags = axis.edgeFlags[edgeIx];
        if ((flags & TOPO_DONE) !== 0)
            continue;
        const edgeOpos = axis.edgeOpos[edgeIx];
        const serifIx = axis.edgeSerifIx[edgeIx];
        let delta = 1000;
        if (serifIx >= 0) {
            let topIx;
            let bottomIx;
            delta = axis.edgeOpos[serifIx] - edgeOpos;
            if (delta < 0) {
                delta = -delta;
                topIx = edgeIx;
                bottomIx = serifIx;
            }
            else {
                topIx = serifIx;
                bottomIx = edgeIx;
            }
            // Match aflatin.c:4680 using fx (written to point.v by preceding VERT feature detection).
            if (delta < 96 && !isRealSerif(outline, axis, bottomIx, topIx))
                continue;
        }
        if (delta < 80 && serifIx >= 0) {
            alignSerifEdge(axis, serifIx, edgeIx);
        }
        else if (anchorIx >= 0) {
            const beforeIx = findBeforeDone(axis, edgeIx);
            const afterIx = findAfterDone(axis, edgeIx);
            if (beforeIx >= 0 && afterIx >= 0) {
                const beforeOpos = axis.edgeOpos[beforeIx];
                const beforePos = axis.edgePos[beforeIx];
                const afterOpos = axis.edgeOpos[afterIx];
                const afterPos = axis.edgePos[afterIx];
                axis.edgePos[edgeIx] =
                    afterOpos === beforeOpos
                        ? beforePos
                        : beforePos +
                            mulDiv(edgeOpos - beforeOpos, afterPos - beforePos, afterOpos - beforeOpos);
            }
            else {
                const anchorPos = axis.edgePos[anchorIx];
                const anchorOpos = axis.edgeOpos[anchorIx];
                axis.edgePos[edgeIx] = anchorPos + ((edgeOpos - anchorOpos + 16) & ~31);
            }
        }
        else {
            anchorIx = edgeIx;
            axis.edgePos[edgeIx] = pixRound(edgeOpos);
        }
        axis.edgeFlags[edgeIx] = flags | TOPO_DONE;
        adjustLink(axis, edgeIx, false);
        adjustLink(axis, edgeIx, true);
    }
}
export function hintHoriEdges(outline, axis, scaled) {
    const n = axis.edgeCount;
    let serifCount = 0;
    let anchorIx = -1;
    for (let edgeIx = 0; edgeIx < n; edgeIx++) {
        const flags = axis.edgeFlags[edgeIx];
        if ((flags & TOPO_DONE) !== 0)
            continue;
        const edge2Ix = axis.edgeLinkIx[edgeIx];
        if (edge2Ix < 0) {
            serifCount++;
            continue;
        }
        const edgeOpos = axis.edgeOpos[edgeIx];
        const edge2Opos = axis.edgeOpos[edge2Ix];
        const edge2Flags = axis.edgeFlags[edge2Ix];
        if (anchorIx >= 0) {
            const anchorPos = axis.edgePos[anchorIx];
            const anchorOpos = axis.edgeOpos[anchorIx];
            const originalPos = anchorPos + (edgeOpos - anchorOpos);
            const originalLen = edge2Opos - edgeOpos;
            const originalCenter = originalPos + (originalLen >> 1);
            const curLen = stemWidth(scaled, originalLen, 0, flags);
            if ((edge2Flags & TOPO_DONE) !== 0) {
                axis.edgePos[edgeIx] = axis.edgePos[edge2Ix] - curLen;
            }
            else if (curLen < 96) {
                let curPos1 = pixRound(originalCenter);
                const uOff = curLen <= 64 ? 32 : 38;
                const dOff = curLen <= 64 ? 32 : 26;
                const delta1 = Math.abs(originalCenter - (curPos1 - uOff));
                const delta2 = Math.abs(originalCenter - (curPos1 + dOff));
                curPos1 = delta1 < delta2 ? curPos1 - uOff : curPos1 + dOff;
                const halfLen = Math.trunc(curLen / 2);
                axis.edgePos[edgeIx] = curPos1 - halfLen;
                axis.edgePos[edge2Ix] = curPos1 + halfLen;
            }
            else {
                const curPos1 = pixRound(originalPos);
                const delta1 = Math.abs(curPos1 + (curLen >> 1) - originalCenter);
                const curPos2 = pixRound(originalPos + originalLen) - curLen;
                const delta2 = Math.abs(curPos2 + (curLen >> 1) - originalCenter);
                const newPos = delta1 < delta2 ? curPos1 : curPos2;
                axis.edgePos[edgeIx] = newPos;
                axis.edgePos[edge2Ix] = newPos + curLen;
            }
            axis.edgeFlags[edgeIx] = flags | TOPO_DONE;
            axis.edgeFlags[edge2Ix] = edge2Flags | TOPO_DONE;
            if (edgeIx > 0)
                adjustLink(axis, edgeIx, false);
        }
        else {
            const originalLen = edge2Opos - edgeOpos;
            const curLen = stemWidth(scaled, originalLen, 0, flags);
            const uOff = curLen <= 64 ? 32 : 38;
            const dOff = curLen <= 64 ? 32 : 26;
            if (curLen < 96) {
                const originalCenter = edgeOpos + (originalLen >> 1);
                let curPos1 = pixRound(originalCenter);
                const error1 = Math.abs(originalCenter - (curPos1 - uOff));
                const error2 = Math.abs(originalCenter - (curPos1 + dOff));
                if (error1 < error2)
                    curPos1 -= uOff;
                else
                    curPos1 += dOff;
                const edgePos = curPos1 - Math.trunc(curLen / 2);
                axis.edgePos[edgeIx] = edgePos;
                axis.edgePos[edge2Ix] = edgePos + curLen;
            }
            else {
                axis.edgePos[edgeIx] = pixRound(edgeOpos);
            }
            axis.edgeFlags[edgeIx] = flags | TOPO_DONE;
            alignLinkedEdge(axis, scaled, edgeIx, edge2Ix);
            anchorIx = edgeIx;
        }
    }
    if (n === 6 || n === 12)
        hintLowercaseM(axis);
    if (serifCount > 0 || anchorIx < 0)
        alignRemainingEdges(outline, axis, anchorIx);
}
