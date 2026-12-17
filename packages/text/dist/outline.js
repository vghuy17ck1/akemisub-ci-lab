// A FreeType-style outline in caller-owned, growable typed arrays.
/** Point tags, the values of FreeType's FT_CURVE_TAG_*. */
export const TAG_CONIC = 0;
export const TAG_ON = 1;
export const TAG_CUBIC = 2;
export class GlyphOutline {
    x;
    y;
    tags;
    /** Index of the last point of each contour. */
    contourEnds;
    pointCount = 0;
    contourCount = 0;
    constructor(points = 256, contours = 32) {
        this.x = new Int32Array(points);
        this.y = new Int32Array(points);
        this.tags = new Uint8Array(points);
        this.contourEnds = new Int32Array(contours);
    }
    reset() {
        this.pointCount = 0;
        this.contourCount = 0;
    }
    /** Makes room for `points` more points and `contours` more contours. */
    reserve(points, contours) {
        const needPoints = this.pointCount + points;
        if (needPoints > this.x.length) {
            const size = Math.max(needPoints, this.x.length * 2);
            this.x = grow(this.x, new Int32Array(size));
            this.y = grow(this.y, new Int32Array(size));
            this.tags = grow(this.tags, new Uint8Array(size));
        }
        const needContours = this.contourCount + contours;
        if (needContours > this.contourEnds.length) {
            const size = Math.max(needContours, this.contourEnds.length * 2);
            this.contourEnds = grow(this.contourEnds, new Int32Array(size));
        }
    }
    push(x, y, tag) {
        if (this.pointCount === this.x.length)
            this.reserve(1, 0);
        const i = this.pointCount++;
        this.x[i] = x;
        this.y[i] = y;
        this.tags[i] = tag;
    }
    endContour() {
        if (this.contourCount === this.contourEnds.length)
            this.reserve(0, 1);
        this.contourEnds[this.contourCount++] = this.pointCount - 1;
    }
}
function grow(from, to) {
    to.set(from);
    return to;
}
