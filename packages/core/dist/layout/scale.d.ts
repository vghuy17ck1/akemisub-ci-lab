import { type AssVector } from '../ass/tags/state.js';
export interface FrameScaleConfig {
    readonly playResX: number;
    readonly playResY: number;
    readonly layoutResX: number;
    readonly layoutResY: number;
    readonly frameWidth: number;
    readonly frameHeight: number;
    readonly storageWidth: number;
    readonly storageHeight: number;
    readonly leftMargin: number;
    readonly rightMargin: number;
    readonly topMargin: number;
    readonly bottomMargin: number;
    /** ass_set_pixel_aspect; 0 derives it from the storage or LayoutRes size. */
    readonly par: number;
    readonly useMargins: boolean;
    readonly scaledBorderAndShadow: boolean;
    readonly lineSpacing: number;
    readonly linePosition: number;
    /** Frame pixels that lines which are not positioned keep free at the bottom. Default 0. */
    readonly bottomInset?: number;
    readonly fontSizeCoeff: number;
}
export declare class FrameScaleState {
    frameWidth: number;
    frameHeight: number;
    frameContentWidth: number;
    frameContentHeight: number;
    fitWidth: number;
    fitHeight: number;
    leftMargin: number;
    topMargin: number;
    playResX: number;
    playResY: number;
    parScaleX: number;
    useMargins: boolean;
    scaledBorderAndShadow: boolean;
    lineSpacing: number;
    linePosition: number;
    bottomInset: number;
    fontSizeCoeff: number;
    readonly layoutRes: AssVector;
    screenScaleX: number;
    screenScaleY: number;
    borderScaleX: number;
    borderScaleY: number;
    blurScaleX: number;
    blurScaleY: number;
    update(cfg: FrameScaleConfig): void;
    /** @frameLoop */
    initEventScales(explicit: number, applyFontScale: boolean): void;
    /** @frameLoop */
    x2scrPos(x: number): number;
    /** @frameLoop */
    x2scrLeft(explicit: number, x: number): number;
    /** @frameLoop */
    x2scrRight(explicit: number, x: number): number;
    /** @frameLoop */
    x2scrPosScaled(x: number): number;
    /** @frameLoop */
    y2scrPos(y: number): number;
    /** @frameLoop */
    y2scr(explicit: number, y: number): number;
    /** @frameLoop */
    y2scrTop(explicit: number, y: number): number;
    /** @frameLoop */
    y2scrSub(explicit: number, y: number): number;
}
