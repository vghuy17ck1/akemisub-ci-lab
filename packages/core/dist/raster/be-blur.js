export class BoxBlur {
    colPix = new Uint16Array(0);
    colSum = new Uint16Array(0);
    /**
     * The be part of ass_synth_blur: be passes of the [1 2 1] box kernel.
     * @frameLoop
     */
    blur(bm, be) {
        if (this.colPix.length < bm.stride) {
            // frame-loop-ignore: grows only when a row is wider than all earlier ones
            this.colPix = new Uint16Array(bm.stride);
            // frame-loop-ignore: grows with colPix
            this.colSum = new Uint16Array(bm.stride);
        }
        const { buffer, stride, w, h } = bm;
        let n = be - 1;
        if (n > 0) {
            BoxBlur.pre(buffer, stride, w, h);
            do {
                this.kernel(buffer, stride, w, h);
            } while (--n);
            BoxBlur.post(buffer, stride, w, h);
        }
        this.kernel(buffer, stride, w, h);
    }
    // be_blur_pre: (value * 64 + 127) / 255
    /** @frameLoop */
    static pre(buf, stride, w, h) {
        for (let y = 0; y < h; y++) {
            for (let x = 0, i = y * stride; x < w; x++, i++) {
                buf[i] = ((buf[i] >> 1) + 1) >> 1;
            }
        }
    }
    // be_blur_post: (value * 255 + 32) / 64
    /** @frameLoop */
    static post(buf, stride, w, h) {
        for (let y = 0; y < h; y++) {
            for (let x = 0, i = y * stride; x < w; x++, i++) {
                const v = buf[i];
                buf[i] = (v << 2) - (v > 32 ? 1 : 0);
            }
        }
    }
    // ass_be_blur_c: [[1,2,1], [2,4,2], [1,2,1]] kernel, like VSFilter
    /** @frameLoop */
    kernel(buf, stride, w, h) {
        const colPix = this.colPix;
        const colSum = this.colSum;
        let sum = buf[0];
        let x = 1;
        for (; x < w; x++) {
            const next = buf[x - 1] + buf[x];
            const pix = (sum + next) & 0xffff;
            sum = next;
            colPix[x - 1] = pix;
            colSum[x - 1] = pix;
        }
        const first = (sum + buf[x - 1]) & 0xffff;
        colPix[x - 1] = first;
        colSum[x - 1] = first;
        let row = 0;
        for (let y = 1; y < h; y++) {
            const dst = row;
            row += stride;
            sum = buf[row];
            for (x = 1; x < w; x++) {
                const next = buf[row + x - 1] + buf[row + x];
                const pix = (sum + next) & 0xffff;
                sum = next;
                const cs = (colPix[x - 1] + pix) & 0xffff;
                colPix[x - 1] = pix;
                buf[dst + x - 1] = ((colSum[x - 1] + cs) & 0xffff) >> 4;
                colSum[x - 1] = cs;
            }
            const pix = (sum + buf[row + x - 1]) & 0xffff;
            const cs = (colPix[x - 1] + pix) & 0xffff;
            colPix[x - 1] = pix;
            buf[dst + x - 1] = ((colSum[x - 1] + cs) & 0xffff) >> 4;
            colSum[x - 1] = cs;
        }
        for (x = 0; x < w; x++) {
            buf[row + x] = ((colSum[x] + colPix[x]) & 0xffff) >> 4;
        }
    }
}
