// Frame and per-event scales, ported from libass ass_render_api.c (ass_reconfigure),
// ass_render.c (ass_start_frame PAR, init_font_scale, x2scr/y2scr).
import { assLayoutRes } from '../ass/tags/state.js';
export class FrameScaleState {
    frameWidth = 0;
    frameHeight = 0;
    frameContentWidth = 0;
    frameContentHeight = 0;
    fitWidth = 0;
    fitHeight = 0;
    leftMargin = 0;
    topMargin = 0;
    playResX = 0;
    playResY = 0;
    parScaleX = 1;
    useMargins = false;
    scaledBorderAndShadow = true;
    lineSpacing = 0;
    linePosition = 0;
    bottomInset = 0;
    fontSizeCoeff = 1;
    layoutRes = { x: 0, y: 0 };
    screenScaleX = 1;
    screenScaleY = 1;
    borderScaleX = 1;
    borderScaleY = 1;
    blurScaleX = 1;
    blurScaleY = 1;
    update(cfg) {
        const w = cfg.frameWidth;
        const h = cfg.frameHeight;
        this.frameWidth = w;
        this.frameHeight = h;
        this.leftMargin = cfg.leftMargin;
        this.topMargin = cfg.topMargin;
        this.playResX = cfg.playResX;
        this.playResY = cfg.playResY;
        this.useMargins = cfg.useMargins;
        this.scaledBorderAndShadow = cfg.scaledBorderAndShadow;
        this.lineSpacing = cfg.lineSpacing;
        this.linePosition = cfg.linePosition;
        this.bottomInset = cfg.bottomInset ?? 0;
        this.fontSizeCoeff = cfg.fontSizeCoeff;
        const cw = w - cfg.leftMargin - cfg.rightMargin;
        const ch = h - cfg.topMargin - cfg.bottomMargin;
        this.frameContentWidth = cw;
        this.frameContentHeight = ch;
        this.fitWidth = cw * h >= ch * w ? w : (cw * h) / ch;
        this.fitHeight = cw * h <= ch * w ? h : (ch * w) / cw;
        assLayoutRes({
            playResX: cfg.playResX,
            playResY: cfg.playResY,
            layoutResX: cfg.layoutResX,
            layoutResY: cfg.layoutResY,
            storageWidth: cfg.storageWidth,
            storageHeight: cfg.storageHeight,
            frameContentWidth: cw,
            frameContentHeight: ch,
            par: cfg.par,
        }, this.layoutRes);
        let par = cfg.par;
        const lrTrack = cfg.layoutResX > 0 && cfg.layoutResY > 0;
        if (par === 0 || lrTrack) {
            if (cw && ch && (lrTrack || (cfg.storageWidth && cfg.storageHeight))) {
                par = cw / ch / (this.layoutRes.x / this.layoutRes.y);
            }
            else {
                par = 1;
            }
        }
        this.parScaleX = par;
    }
    // init_font_scale
    /** @frameLoop */
    initEventScales(explicit, applyFontScale) {
        let fontScrW = this.frameContentWidth;
        let fontScrH = this.frameContentHeight;
        if (!explicit && this.useMargins) {
            fontScrW = this.fitWidth;
            fontScrH = this.fitHeight;
        }
        this.screenScaleX = fontScrW / this.playResX;
        this.screenScaleY = fontScrH / this.playResY;
        this.blurScaleX = fontScrW / this.layoutRes.x;
        this.blurScaleY = fontScrH / this.layoutRes.y;
        if (this.scaledBorderAndShadow) {
            this.borderScaleX = this.screenScaleX;
            this.borderScaleY = this.screenScaleY;
        }
        else {
            this.borderScaleX = this.blurScaleX;
            this.borderScaleY = this.blurScaleY;
        }
        if (applyFontScale) {
            const k = this.fontSizeCoeff;
            this.screenScaleX *= k;
            this.screenScaleY *= k;
            this.borderScaleX *= k;
            this.borderScaleY *= k;
            this.blurScaleX *= k;
            this.blurScaleY *= k;
        }
    }
    /** @frameLoop */
    x2scrPos(x) {
        return (x * this.frameContentWidth) / this.parScaleX / this.playResX + this.leftMargin;
    }
    /** @frameLoop */
    x2scrLeft(explicit, x) {
        if (explicit || !this.useMargins)
            return this.x2scrPos(x);
        return (x * this.fitWidth) / this.parScaleX / this.playResX;
    }
    /** @frameLoop */
    x2scrRight(explicit, x) {
        if (explicit || !this.useMargins)
            return this.x2scrPos(x);
        return (x * this.fitWidth) / this.parScaleX / this.playResX + (this.frameWidth - this.fitWidth);
    }
    /** @frameLoop */
    x2scrPosScaled(x) {
        return (x * this.frameContentWidth) / this.playResX + this.leftMargin;
    }
    /** @frameLoop */
    y2scrPos(y) {
        return (y * this.frameContentHeight) / this.playResY + this.topMargin;
    }
    /** @frameLoop */
    y2scr(explicit, y) {
        if (explicit || !this.useMargins)
            return this.y2scrPos(y);
        return (y * this.fitHeight) / this.playResY + (this.frameHeight - this.fitHeight) * 0.5;
    }
    /** @frameLoop */
    y2scrTop(explicit, y) {
        if (explicit || !this.useMargins)
            return this.y2scrPos(y);
        return (y * this.fitHeight) / this.playResY;
    }
    /** @frameLoop */
    y2scrSub(explicit, y) {
        if (explicit || !this.useMargins)
            return this.y2scrPos(y);
        return (y * this.fitHeight) / this.playResY + (this.frameHeight - this.fitHeight);
    }
}
