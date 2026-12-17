import { type BuiltFontIndex, type WrittenFontIndex } from './output.js';
export interface ImportFontsJsonOptions {
    readonly baseUrl?: string;
}
export interface WriteImportedFontsJsonOptions extends ImportFontsJsonOptions {
    readonly outDir: string;
}
export declare function guessSubFamilyStyle(subFamily: string): {
    readonly weight: number;
    readonly bold: boolean;
    readonly italic: boolean;
};
export declare function importFontsJson(json: unknown, source: string, options?: ImportFontsJsonOptions): BuiltFontIndex;
export declare function writeImportedFontsJson(filePath: string, options: WriteImportedFontsJsonOptions): WrittenFontIndex;
