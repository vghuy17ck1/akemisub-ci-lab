import type { Os2Table } from './face.js';
export type FontClass = 'sans' | 'serif' | 'mono' | 'script' | 'decorative';
/** The class the font declares, or undefined when it declares none. PANOSE is read first. */
export declare function readFontClass(os2: Os2Table | undefined): FontClass | undefined;
