// Approximate glyph set used to skip lookups that cannot match.
// Ported from HarfRust harfrust/src/digest.rs (e55117d), after HarfBuzz hb-set-digest.hh.
// Three 64-bit masks with shifts 4, 0 and 6, each held as two 32-bit words.
const SHIFT_A = 4;
const SHIFT_B = 0;
const SHIFT_C = 6;
export class SetDigest {
    a0 = 0;
    a1 = 0;
    b0 = 0;
    b1 = 0;
    c0 = 0;
    c1 = 0;
    clear() {
        this.a0 = this.a1 = this.b0 = this.b1 = this.c0 = this.c1 = 0;
    }
    /** Makes the digest match every glyph. */
    setFull() {
        this.a0 = this.a1 = this.b0 = this.b1 = this.c0 = this.c1 = -1;
    }
    add(glyph) {
        let bit = (glyph >>> SHIFT_A) & 63;
        if (bit < 32)
            this.a0 |= 1 << bit;
        else
            this.a1 |= 1 << (bit - 32);
        bit = (glyph >>> SHIFT_B) & 63;
        if (bit < 32)
            this.b0 |= 1 << bit;
        else
            this.b1 |= 1 << (bit - 32);
        bit = (glyph >>> SHIFT_C) & 63;
        if (bit < 32)
            this.c0 |= 1 << bit;
        else
            this.c1 |= 1 << (bit - 32);
    }
    /** Adds the inclusive range [first, last]. */
    addRange(first, last) {
        if (this.isFull())
            return;
        this.addRangeTo(first, last, SHIFT_A, 0);
        this.addRangeTo(first, last, SHIFT_B, 1);
        this.addRangeTo(first, last, SHIFT_C, 2);
    }
    isFull() {
        return (this.a0 & this.a1 & this.b0 & this.b1 & this.c0 & this.c1) === -1;
    }
    addRangeTo(first, last, shift, which) {
        let lo;
        let hi;
        const span = (last >>> shift) - (first >>> shift);
        // A reversed range wraps in the reference and fills the mask.
        if (span >= 63 || span < 0) {
            lo = -1;
            hi = -1;
        }
        else {
            const from = (first >>> shift) & 63;
            const to = (last >>> shift) & 63;
            lo = 0;
            hi = 0;
            // Bits from..to, wrapping past 63 when to < from.
            for (let bit = from;; bit = (bit + 1) & 63) {
                if (bit < 32)
                    lo |= 1 << bit;
                else
                    hi |= 1 << (bit - 32);
                if (bit === to)
                    break;
            }
        }
        if (which === 0) {
            this.a0 |= lo;
            this.a1 |= hi;
        }
        else if (which === 1) {
            this.b0 |= lo;
            this.b1 |= hi;
        }
        else {
            this.c0 |= lo;
            this.c1 |= hi;
        }
    }
    mayHave(glyph) {
        let bit = (glyph >>> SHIFT_A) & 63;
        if (((bit < 32 ? this.a0 >>> bit : this.a1 >>> (bit - 32)) & 1) === 0)
            return false;
        bit = (glyph >>> SHIFT_B) & 63;
        if (((bit < 32 ? this.b0 >>> bit : this.b1 >>> (bit - 32)) & 1) === 0)
            return false;
        bit = (glyph >>> SHIFT_C) & 63;
        return ((bit < 32 ? this.c0 >>> bit : this.c1 >>> (bit - 32)) & 1) !== 0;
    }
    /** True when the two digests may share a glyph. */
    mayIntersect(o) {
        return (((this.a0 & o.a0) | (this.a1 & o.a1)) !== 0 &&
            ((this.b0 & o.b0) | (this.b1 & o.b1)) !== 0 &&
            ((this.c0 & o.c0) | (this.c1 & o.c1)) !== 0);
    }
}
