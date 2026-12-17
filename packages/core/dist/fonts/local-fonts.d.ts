import type { LocalFontData } from './font-manager.js';
type QueryLocalFonts = () => Promise<readonly LocalFontData[]>;
/**
 * `queryLocalFonts` bound to the window when the API exists and the 'local-fonts' permission is
 * not denied, else undefined. A 'prompt' state asks the user on the first query, which needs a
 * user gesture.
 */
export declare function localFontAccess(): Promise<QueryLocalFonts | undefined>;
export {};
