import type { Cursor } from './vtt-settings.js';
/** Consumes an HTML character reference after `&` at `cursor.pos`, or returns `'&'`. */
export declare function consumeHtmlEntity(cursor: Cursor, additionalAllowed?: number): string;
/** Unescapes HTML character references in an arbitrary string. */
export declare function decodeHtmlEntities(text: string): string;
