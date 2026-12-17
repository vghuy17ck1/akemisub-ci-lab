import type { AssTrack } from '../ass/model.js';
export declare const MAY_HAVE_LANGUAGE: RegExp;
/**
 * One language id per event, 0 for events without CJK text or without a language. An explicit
 * language, then the script's `Language:` header, decide for every event with CJK text. Without
 * either, each event is detected from its text.
 */
export declare function eventLanguages(track: AssTrack, explicit?: string): Uint8Array;
export declare function detect(text: string): number;
