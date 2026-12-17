import { type FontIndexFace } from '@akemisub/core';
import { type BuiltFontIndex, type WrittenFontIndex } from './output.js';
export type EmitMode = 'keep' | 'ttf' | 'woff2';
export interface FontInputFile {
    readonly path: string;
    readonly url?: string;
    readonly data: Uint8Array;
}
export interface CachedFaceEntry {
    readonly face: FontIndexFace;
    readonly ranges: readonly number[];
}
export interface ExistingIndexCache {
    readonly byHash: ReadonlyMap<string, readonly CachedFaceEntry[]>;
}
export interface BuildInputsOptions {
    readonly emit?: EmitMode;
    readonly baseUrl?: string;
    readonly maxShardBytes?: number;
    readonly existing?: ExistingIndexCache;
}
export interface BuildInputsResult extends BuiltFontIndex {
    readonly emittedFiles: ReadonlyMap<string, Uint8Array>;
    readonly indexedFiles: number;
    readonly reusedFiles: number;
}
export interface BuildFontIndexOptions {
    readonly fontDir: string;
    readonly outDir: string;
    readonly baseUrl?: string;
    readonly emit?: EmitMode;
    readonly incremental?: boolean;
    readonly maxShardBytes?: number;
}
export declare function buildFontIndexFromInputs(inputs: readonly FontInputFile[], options?: BuildInputsOptions): Promise<BuildInputsResult>;
export declare function buildFontIndex(options: BuildFontIndexOptions): Promise<WrittenFontIndex>;
