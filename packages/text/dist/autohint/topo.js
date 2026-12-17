// Horizontal topology analysis (segments and edges) for Default-group autofit,
// ported from skrifa/src/outline/autohint/topo/{mod,segments,edges}.rs (aflatin.c).
import { divFix, mulFix } from '../fixed.js';
import { DIR_DOWN, DIR_NONE, DIR_UP, FLAG_ON, normalizeDirection, ORIENTATION_CW, } from './outline.js';
export const TOPO_NORMAL = 0;
export const TOPO_ROUND = 1;
export const TOPO_SERIF = 2;
export const TOPO_DONE = 4;
const MAX_SCORE = 32000;
const MIN_SCORE = -32000;
export function derivedConstant(unitsPerEm, value) {
    return Math.trunc((value * unitsPerEm) / 2048);
}
function toI16(v) {
    return (v << 16) >> 16;
}
function grow(from, to) {
    to.set(from);
    return to;
}
export class Axis {
    majorDir = DIR_UP;
    segCount = 0;
    segFlags = new Uint8Array(64);
    segDir = new Int8Array(64);
    segPos = new Int16Array(64);
    segDelta = new Int16Array(64);
    segMinCoord = new Int16Array(64);
    segMaxCoord = new Int16Array(64);
    segHeight = new Int16Array(64);
    segScore = new Int32Array(64);
    segLinkIx = new Int32Array(64);
    segSerifIx = new Int32Array(64);
    segFirstIx = new Uint16Array(64);
    segLastIx = new Uint16Array(64);
    segEdgeIx = new Int32Array(64);
    segEdgeNextIx = new Int32Array(64);
    edgeCount = 0;
    edgeFpos = new Int16Array(32);
    edgeOpos = new Int32Array(32);
    edgePos = new Int32Array(32);
    edgeFlags = new Uint8Array(32);
    edgeDir = new Int8Array(32);
    edgeLinkIx = new Int32Array(32);
    edgeSerifIx = new Int32Array(32);
    edgeScale = new Int32Array(32);
    edgeFirstIx = new Uint16Array(32);
    edgeLastIx = new Uint16Array(32);
    resetHorizontal(orientation) {
        this.majorDir = orientation === ORIENTATION_CW ? DIR_DOWN : DIR_UP;
        this.segCount = 0;
        this.edgeCount = 0;
    }
    pushSegment(dir, firstIx, lastIx) {
        const ix = this.segCount;
        if (ix >= this.segFlags.length) {
            const size = this.segFlags.length * 2;
            this.segFlags = grow(this.segFlags, new Uint8Array(size));
            this.segDir = grow(this.segDir, new Int8Array(size));
            this.segPos = grow(this.segPos, new Int16Array(size));
            this.segDelta = grow(this.segDelta, new Int16Array(size));
            this.segMinCoord = grow(this.segMinCoord, new Int16Array(size));
            this.segMaxCoord = grow(this.segMaxCoord, new Int16Array(size));
            this.segHeight = grow(this.segHeight, new Int16Array(size));
            this.segScore = grow(this.segScore, new Int32Array(size));
            this.segLinkIx = grow(this.segLinkIx, new Int32Array(size));
            this.segSerifIx = grow(this.segSerifIx, new Int32Array(size));
            this.segFirstIx = grow(this.segFirstIx, new Uint16Array(size));
            this.segLastIx = grow(this.segLastIx, new Uint16Array(size));
            this.segEdgeIx = grow(this.segEdgeIx, new Int32Array(size));
            this.segEdgeNextIx = grow(this.segEdgeNextIx, new Int32Array(size));
        }
        this.segCount = ix + 1;
        this.segFlags[ix] = 0;
        this.segDir[ix] = dir;
        this.segPos[ix] = 0;
        this.segDelta[ix] = 0;
        this.segMinCoord[ix] = 0;
        this.segMaxCoord[ix] = 0;
        this.segHeight[ix] = 0;
        this.segScore[ix] = MAX_SCORE;
        this.segLinkIx[ix] = -1;
        this.segSerifIx[ix] = -1;
        this.segFirstIx[ix] = firstIx;
        this.segLastIx[ix] = lastIx;
        this.segEdgeIx[ix] = -1;
        this.segEdgeNextIx[ix] = -1;
        return ix;
    }
    // Insert edge sorted by ascending unscaled fpos (left-to-right for horizontal axis).
    insertEdge(fpos, opos, dir, segmentIx) {
        const n = this.edgeCount;
        if (n >= this.edgeFpos.length) {
            const size = this.edgeFpos.length * 2;
            this.edgeFpos = grow(this.edgeFpos, new Int16Array(size));
            this.edgeOpos = grow(this.edgeOpos, new Int32Array(size));
            this.edgePos = grow(this.edgePos, new Int32Array(size));
            this.edgeFlags = grow(this.edgeFlags, new Uint8Array(size));
            this.edgeDir = grow(this.edgeDir, new Int8Array(size));
            this.edgeLinkIx = grow(this.edgeLinkIx, new Int32Array(size));
            this.edgeSerifIx = grow(this.edgeSerifIx, new Int32Array(size));
            this.edgeScale = grow(this.edgeScale, new Int32Array(size));
            this.edgeFirstIx = grow(this.edgeFirstIx, new Uint16Array(size));
            this.edgeLastIx = grow(this.edgeLastIx, new Uint16Array(size));
        }
        this.edgeCount = n + 1;
        let ix = n;
        while (ix > 0) {
            const prevIx = ix - 1;
            const prevFpos = this.edgeFpos[prevIx];
            if (prevFpos < fpos)
                break;
            if (prevFpos === fpos && dir === this.majorDir)
                break;
            this.edgeFpos[ix] = prevFpos;
            this.edgeOpos[ix] = this.edgeOpos[prevIx];
            this.edgePos[ix] = this.edgePos[prevIx];
            this.edgeFlags[ix] = this.edgeFlags[prevIx];
            this.edgeDir[ix] = this.edgeDir[prevIx];
            this.edgeLinkIx[ix] = this.edgeLinkIx[prevIx];
            this.edgeSerifIx[ix] = this.edgeSerifIx[prevIx];
            this.edgeScale[ix] = this.edgeScale[prevIx];
            this.edgeFirstIx[ix] = this.edgeFirstIx[prevIx];
            this.edgeLastIx[ix] = this.edgeLastIx[prevIx];
            ix = prevIx;
        }
        this.edgeFpos[ix] = fpos;
        this.edgeOpos[ix] = opos;
        this.edgePos[ix] = opos;
        this.edgeFlags[ix] = 0;
        this.edgeDir[ix] = dir;
        this.edgeLinkIx[ix] = -1;
        this.edgeSerifIx[ix] = -1;
        this.edgeScale[ix] = 0;
        this.edgeFirstIx[ix] = segmentIx;
        this.edgeLastIx[ix] = segmentIx;
        this.segEdgeNextIx[segmentIx] = segmentIx;
    }
    appendSegmentToEdge(segmentIx, edgeIx) {
        const firstIx = this.edgeFirstIx[edgeIx];
        const lastIx = this.edgeLastIx[edgeIx];
        this.edgeLastIx[edgeIx] = segmentIx;
        this.segEdgeNextIx[segmentIx] = firstIx;
        this.segEdgeNextIx[lastIx] = segmentIx;
    }
}
function makeSegState() {
    return {
        minPos: MAX_SCORE,
        maxPos: MIN_SCORE,
        minCoord: MAX_SCORE,
        maxCoord: MIN_SCORE,
        minOnCurve: false,
        maxOnCurve: false,
        minOnCoord: MAX_SCORE,
        maxOnCoord: MIN_SCORE,
    };
}
function copySegState(dst, src) {
    dst.minPos = src.minPos;
    dst.maxPos = src.maxPos;
    dst.minCoord = src.minCoord;
    dst.maxCoord = src.maxCoord;
    dst.minOnCurve = src.minOnCurve;
    dst.maxOnCurve = src.maxOnCurve;
    dst.minOnCoord = src.minOnCoord;
    dst.maxOnCoord = src.maxOnCoord;
}
function applySegState(axis, segIx, st, flatThreshold) {
    axis.segPos[segIx] = (st.minPos + st.maxPos) >> 1;
    axis.segDelta[segIx] = (st.maxPos - st.minPos) >> 1;
    axis.segFlags[segIx] = 0;
    if ((!st.minOnCurve || !st.maxOnCurve) && ((st.maxOnCoord - st.minOnCoord) | 0) < flatThreshold) {
        axis.segFlags[segIx] = TOPO_ROUND;
    }
    axis.segMinCoord[segIx] = st.minCoord;
    axis.segMaxCoord[segIx] = st.maxCoord;
    axis.segHeight[segIx] = st.maxCoord - st.minCoord;
}
export function computeHoriSegments(outline, axis) {
    const n = outline.pointCount;
    for (let i = 0; i < n; i++) {
        outline.u[i] = outline.fx[i];
        outline.v[i] = outline.fy[i];
    }
    const flatThreshold = Math.trunc(outline.unitsPerEm / 14);
    axis.segCount = 0;
    const majorDir = normalizeDirection(axis.majorDir);
    let segmentDir = majorDir;
    const st = makeSegState();
    const prevSt = makeSegState();
    for (let c = 0; c < outline.contourCount; c++) {
        const cFirst = outline.contourFirst[c];
        const cLast = outline.contourLast[c];
        const isSinglePoint = cFirst === cLast;
        let pointIx = cFirst;
        let lastIx = outline.prevIx[pointIx];
        let prevSegIx = -1;
        let segmentIx = 0;
        if (normalizeDirection(outline.outDir[pointIx]) === majorDir &&
            normalizeDirection(outline.outDir[lastIx]) === majorDir) {
            lastIx = pointIx;
            for (;;) {
                pointIx = outline.prevIx[pointIx];
                if (normalizeDirection(outline.outDir[pointIx]) !== majorDir) {
                    pointIx = outline.nextIx[pointIx];
                    break;
                }
                if (pointIx === lastIx)
                    break;
            }
        }
        lastIx = pointIx;
        let onEdge = false;
        let passed = false;
        for (;;) {
            if (onEdge) {
                const u = outline.u[pointIx];
                const v = outline.v[pointIx];
                const onCurve = (outline.flags[pointIx] & FLAG_ON) !== 0;
                if (u < st.minPos)
                    st.minPos = u;
                if (u > st.maxPos)
                    st.maxPos = u;
                if (v < st.minCoord) {
                    st.minCoord = v;
                    st.minOnCurve = onCurve;
                }
                if (v > st.maxCoord) {
                    st.maxCoord = v;
                    st.maxOnCurve = onCurve;
                }
                if (onCurve) {
                    if (v < st.minOnCoord)
                        st.minOnCoord = v;
                    if (v > st.maxOnCoord)
                        st.maxOnCoord = v;
                }
                if (outline.outDir[pointIx] !== segmentDir || pointIx === lastIx) {
                    if (prevSegIx >= 0 && axis.segFirstIx[segmentIx] !== axis.segLastIx[prevSegIx]) {
                        prevSegIx = -1;
                    }
                    if (prevSegIx >= 0) {
                        const prevLastPt = axis.segLastIx[prevSegIx];
                        if (outline.inDir[prevLastPt] === outline.inDir[pointIx]) {
                            if (prevSt.minPos < st.minPos)
                                st.minPos = prevSt.minPos;
                            if (prevSt.maxPos > st.maxPos)
                                st.maxPos = prevSt.maxPos;
                            if (prevSt.minCoord < st.minCoord) {
                                st.minCoord = prevSt.minCoord;
                                st.minOnCurve = prevSt.minOnCurve;
                            }
                            if (prevSt.maxCoord > st.maxCoord) {
                                st.maxCoord = prevSt.maxCoord;
                                st.maxOnCurve = prevSt.maxOnCurve;
                            }
                            if (prevSt.minOnCoord < st.minOnCoord)
                                st.minOnCoord = prevSt.minOnCoord;
                            if (prevSt.maxOnCoord > st.maxOnCoord)
                                st.maxOnCoord = prevSt.maxOnCoord;
                            axis.segLastIx[prevSegIx] = pointIx;
                            applySegState(axis, prevSegIx, st, flatThreshold);
                        }
                        else if (Math.abs(prevSt.maxCoord - prevSt.minCoord) > Math.abs(st.maxCoord - st.minCoord)) {
                            if (st.minPos < prevSt.minPos)
                                prevSt.minPos = st.minPos;
                            if (st.maxPos > prevSt.maxPos)
                                prevSt.maxPos = st.maxPos;
                            axis.segLastIx[prevSegIx] = pointIx;
                            axis.segPos[prevSegIx] = (prevSt.minPos + prevSt.maxPos) >> 1;
                            axis.segDelta[prevSegIx] = (prevSt.maxPos - prevSt.minPos) >> 1;
                        }
                        else {
                            if (prevSt.minPos < st.minPos)
                                st.minPos = prevSt.minPos;
                            if (prevSt.maxPos > st.maxPos)
                                st.maxPos = prevSt.maxPos;
                            axis.segDir[prevSegIx] = axis.segDir[segmentIx];
                            axis.segFirstIx[prevSegIx] = axis.segFirstIx[segmentIx];
                            axis.segLastIx[prevSegIx] = pointIx;
                            axis.segScore[prevSegIx] = axis.segScore[segmentIx];
                            applySegState(axis, prevSegIx, st, flatThreshold);
                            copySegState(prevSt, st);
                        }
                        axis.segCount--;
                    }
                    else {
                        axis.segLastIx[segmentIx] = pointIx;
                        applySegState(axis, segmentIx, st, flatThreshold);
                        prevSegIx = segmentIx;
                        copySegState(prevSt, st);
                    }
                    onEdge = false;
                }
            }
            if (pointIx === lastIx) {
                if (passed)
                    break;
                passed = true;
            }
            const outD = outline.outDir[pointIx];
            if (!onEdge && (normalizeDirection(outD) === majorDir || isSinglePoint)) {
                if (axis.segCount > 1000) {
                    axis.segCount = 0;
                    return false;
                }
                segmentDir = outD;
                segmentIx = axis.pushSegment(segmentDir, pointIx, pointIx);
                const u = outline.u[pointIx];
                const v = outline.v[pointIx];
                const onCurve = (outline.flags[pointIx] & FLAG_ON) !== 0;
                st.minPos = u;
                st.maxPos = u;
                st.minCoord = v;
                st.maxCoord = v;
                st.minOnCurve = onCurve;
                st.maxOnCurve = onCurve;
                if (!onCurve) {
                    st.minOnCoord = MAX_SCORE;
                    st.maxOnCoord = MIN_SCORE;
                }
                else {
                    st.minOnCoord = v;
                    st.maxOnCoord = v;
                }
                onEdge = true;
                if (isSinglePoint) {
                    axis.segPos[segmentIx] = st.minPos;
                    if (!onCurve)
                        axis.segFlags[segmentIx] = TOPO_ROUND;
                    axis.segMinCoord[segmentIx] = v;
                    axis.segMaxCoord[segmentIx] = v;
                    axis.segHeight[segmentIx] = 0;
                    onEdge = false;
                }
            }
            pointIx = outline.nextIx[pointIx];
        }
    }
    // Adjust segment heights to better identify serifs (aflatin.c:1933).
    for (let s = 0; s < axis.segCount; s++) {
        const fIx = axis.segFirstIx[s];
        const lIx = axis.segLastIx[s];
        const firstV = outline.v[fIx];
        const lastV = outline.v[lIx];
        const prevV = outline.v[outline.prevIx[fIx]];
        const nextV = outline.v[outline.nextIx[lIx]];
        let h = axis.segHeight[s];
        if (firstV < lastV) {
            if (prevV < firstV)
                h = toI16(h + ((firstV - prevV) >> 1));
            if (nextV > lastV)
                h = toI16(h + ((nextV - lastV) >> 1));
        }
        else {
            if (prevV > firstV)
                h = toI16(h + ((prevV - firstV) >> 1));
            if (nextV < lastV)
                h = toI16(h + ((lastV - nextV) >> 1));
        }
        axis.segHeight[s] = h;
    }
    return true;
}
export function linkHoriSegments(outline, axis, maxWidth) {
    const lenThreshold = Math.max(derivedConstant(outline.unitsPerEm, 8), 1);
    const lenScore = derivedConstant(outline.unitsPerEm, 6000);
    const distScore = 3000;
    const count = axis.segCount;
    for (let ix1 = 0; ix1 < count; ix1++) {
        const dir1 = axis.segDir[ix1];
        if (dir1 !== axis.majorDir)
            continue;
        const pos1 = axis.segPos[ix1];
        const min1 = axis.segMinCoord[ix1];
        const max1 = axis.segMaxCoord[ix1];
        for (let ix2 = 0; ix2 < count; ix2++) {
            const dir2 = axis.segDir[ix2];
            const pos2 = axis.segPos[ix2];
            if (dir1 + dir2 !== 0 || pos2 <= pos1)
                continue;
            const minC = Math.max(min1, axis.segMinCoord[ix2]);
            const maxC = Math.min(max1, axis.segMaxCoord[ix2]);
            const len = maxC - minC;
            if (len < lenThreshold)
                continue;
            const dist = pos2 - pos1;
            let distDemerit;
            if (maxWidth !== 0) {
                const delta = Math.trunc((dist << 10) / maxWidth) - (1 << 10);
                if (delta > 10000)
                    distDemerit = MAX_SCORE;
                else if (delta > 0)
                    distDemerit = Math.trunc((delta * delta) / distScore);
                else
                    distDemerit = 0;
            }
            else {
                distDemerit = dist;
            }
            const score = distDemerit + Math.trunc(lenScore / len);
            if (score < axis.segScore[ix1]) {
                axis.segScore[ix1] = score;
                axis.segLinkIx[ix1] = ix2;
            }
            if (score < axis.segScore[ix2]) {
                axis.segScore[ix2] = score;
                axis.segLinkIx[ix2] = ix1;
            }
        }
    }
    for (let ix1 = 0; ix1 < count; ix1++) {
        const ix2 = axis.segLinkIx[ix1];
        if (ix2 < 0)
            continue;
        const link2 = axis.segLinkIx[ix2];
        if (link2 !== ix1) {
            axis.segLinkIx[ix1] = -1;
            axis.segSerifIx[ix1] = link2;
        }
    }
}
export function computeHoriEdges(axis, xScale, yScale, initialEdgeThreshold) {
    axis.edgeCount = 0;
    const segLenThreshold = divFix(64, yScale);
    const segWidthThreshold = divFix(32, xScale);
    const edgeDistThreshold = divFix(Math.min(mulFix(initialEdgeThreshold, xScale), 16), xScale);
    for (let segIx = 0; segIx < axis.segCount; segIx++) {
        const dir = axis.segDir[segIx];
        const height = axis.segHeight[segIx];
        const delta = axis.segDelta[segIx];
        const serifIx = axis.segSerifIx[segIx];
        if (height < segLenThreshold || delta > segWidthThreshold || dir === DIR_NONE)
            continue;
        if (serifIx >= 0 && 2 * height < 3 * segLenThreshold)
            continue;
        const segPos = axis.segPos[segIx];
        let bestEdgeIx = -1;
        for (let edgeIx = 0; edgeIx < axis.edgeCount; edgeIx++) {
            if (Math.abs(segPos - axis.edgeFpos[edgeIx]) < edgeDistThreshold &&
                axis.edgeDir[edgeIx] === dir) {
                bestEdgeIx = edgeIx;
                break;
            }
        }
        if (bestEdgeIx >= 0) {
            axis.appendSegmentToEdge(segIx, bestEdgeIx);
        }
        else {
            const opos = mulFix(segPos, xScale);
            axis.insertEdge(segPos, opos, dir, segIx);
        }
    }
    // Associate single-point directionless segments with existing edges within threshold.
    for (let segIx = 0; segIx < axis.segCount; segIx++) {
        if (axis.segDir[segIx] !== DIR_NONE)
            continue;
        const segPos = axis.segPos[segIx];
        for (let edgeIx = 0; edgeIx < axis.edgeCount; edgeIx++) {
            if (Math.abs(segPos - axis.edgeFpos[edgeIx]) < edgeDistThreshold) {
                axis.appendSegmentToEdge(segIx, edgeIx);
                break;
            }
        }
    }
    // Assign edge indices to segments after insertion order has settled.
    for (let edgeIx = 0; edgeIx < axis.edgeCount; edgeIx++) {
        let segIx = axis.edgeFirstIx[edgeIx];
        const lastSegIx = axis.edgeLastIx[edgeIx];
        for (;;) {
            axis.segEdgeIx[segIx] = edgeIx;
            if (segIx === lastSegIx)
                break;
            const next = axis.segEdgeNextIx[segIx];
            segIx = next >= 0 ? next : lastSegIx;
        }
    }
    // Compute round/serif/link properties per edge (aflatin.c:2384).
    for (let edgeIx = 0; edgeIx < axis.edgeCount; edgeIx++) {
        let roundness = 0;
        let straightness = 0;
        let segIx = axis.edgeFirstIx[edgeIx];
        const lastSegIx = axis.edgeLastIx[edgeIx];
        for (;;) {
            const nextSegIx = axis.segEdgeNextIx[segIx];
            if ((axis.segFlags[segIx] & TOPO_ROUND) !== 0)
                roundness++;
            else
                straightness++;
            const segSerif = axis.segSerifIx[segIx];
            const isSerif = segSerif >= 0 &&
                axis.segEdgeIx[segSerif] >= 0 &&
                axis.segEdgeIx[segSerif] !== edgeIx;
            const segLink = axis.segLinkIx[segIx];
            if (isSerif || (segLink >= 0 && axis.segEdgeIx[segLink] >= 0)) {
                const curEdge2 = isSerif
                    ? axis.edgeSerifIx[edgeIx]
                    : axis.edgeLinkIx[edgeIx];
                const seg2Ix = isSerif ? segSerif : segLink;
                let edge2Ix;
                if (curEdge2 >= 0) {
                    const edgeDelta = Math.abs(axis.edgeFpos[edgeIx] - axis.edgeFpos[curEdge2]);
                    const segDelta = Math.abs(axis.segPos[segIx] - axis.segPos[seg2Ix]);
                    edge2Ix = segDelta < edgeDelta ? axis.segEdgeIx[seg2Ix] : curEdge2;
                }
                else {
                    edge2Ix = axis.segEdgeIx[seg2Ix];
                }
                if (isSerif) {
                    axis.edgeSerifIx[edgeIx] = edge2Ix;
                    axis.edgeFlags[edge2Ix] = axis.edgeFlags[edge2Ix] | TOPO_SERIF;
                }
                else {
                    axis.edgeLinkIx[edgeIx] = edge2Ix;
                }
            }
            if (segIx === lastSegIx)
                break;
            segIx = nextSegIx >= 0 ? nextSegIx : lastSegIx;
        }
        axis.edgeFlags[edgeIx] = roundness > 0 && roundness >= straightness ? TOPO_ROUND : TOPO_NORMAL;
        if (axis.edgeSerifIx[edgeIx] >= 0 && axis.edgeLinkIx[edgeIx] >= 0) {
            axis.edgeSerifIx[edgeIx] = -1;
        }
    }
}
