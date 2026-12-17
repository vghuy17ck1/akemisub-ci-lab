import type { AutohintFace } from './autohint/autohint.js';
import type { CffOutlines } from './cff/cff.js';
import type { Face } from './face.js';
import type { FontFile } from './sfnt.js';
export type OutlineModule = 'cff' | 'autohint';
export declare function cffOutlinesClass(): typeof CffOutlines;
export declare function autohintFaceClass(): typeof AutohintFace;
export declare function loadOutlineModule(kind: OutlineModule): Promise<void>;
/** `file.face(index)` with the modules the face needs loaded, so that using it does not throw. */
export declare function openFace(file: FontFile, index: number): Promise<Face>;
