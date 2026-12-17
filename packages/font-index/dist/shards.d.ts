import { type FontCoverageShard, type FontIndexFace } from '@akemisub/core';
export type CoverageBucket = 'latin' | 'european' | 'semitic' | 'indic' | 'cjk' | 'hangul' | 'other';
export interface ShardInputFace {
    readonly face: Omit<FontIndexFace, 'coverage'>;
    readonly coverageRanges: readonly number[];
}
export interface ShardedCoverageResult {
    readonly faces: FontIndexFace[];
    readonly shardPaths: string[];
    readonly shards: Map<string, FontCoverageShard>;
}
export declare function coverageShardPath(shard: FontCoverageShard): string;
export declare function classifyCoverageBucket(ranges: readonly number[]): CoverageBucket;
export declare function shardCoverage(items: readonly ShardInputFace[], maxShardBytes?: number): ShardedCoverageResult;
