import type { ParseWarningCode } from '../errors/events.js';
export interface AssEmbeddedFont {
    readonly name: string;
    readonly bytes: Uint8Array;
}
export type AssFontDecodeWarningHandler = (code: ParseWarningCode, message: string) => void;
export declare function decodeUuencodedFont(encoded: string, onWarning?: AssFontDecodeWarningHandler): Uint8Array | undefined;
export declare function encodeUuencodedFont(bytes: Uint8Array): string[];
