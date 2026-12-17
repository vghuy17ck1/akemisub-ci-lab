import type { FontCoverageShard, FontIndex } from '@akemisub/core';
import type { FontIndexReport } from './report.js';
export interface BuiltFontIndex {
    readonly index: FontIndex;
    readonly shards: ReadonlyMap<string, FontCoverageShard>;
    readonly report: FontIndexReport;
}
export interface WrittenFontIndex extends BuiltFontIndex {
    readonly outDir: string;
    readonly indexPath: string;
    readonly indexBytes: number;
    readonly shardBytes: ReadonlyMap<string, number>;
    readonly indexedFiles: number;
    readonly reusedFiles: number;
}
export declare function encodeUrlPath(relPath: string): string;
export declare function joinBaseUrl(baseUrl: string | undefined, relUrl: string): string;
export declare function writeShardsAndIndex(outDir: string, index: FontIndex, shards: ReadonlyMap<string, FontCoverageShard>): {
    readonly indexPath: string;
    readonly indexBytes: number;
    readonly shardBytes: Map<string, number>;
};
