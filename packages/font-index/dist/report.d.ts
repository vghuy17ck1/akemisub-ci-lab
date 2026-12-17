import type { FontIndexFace } from '@akemisub/core';
export interface MojibakeEntry {
    readonly url: string;
    readonly faceIndex: number;
    readonly names: readonly string[];
}
export interface MissingMicrosoftNameEntry {
    readonly url: string;
    readonly faceIndex: number;
    readonly missing: readonly ('family' | 'fullName')[];
}
export interface DuplicateFaceRef {
    readonly url: string;
    readonly faceIndex: number;
    readonly sha256: string;
}
export interface DuplicateGroup {
    readonly reason: 'sha256' | 'selection';
    readonly key: string;
    readonly faces: readonly DuplicateFaceRef[];
}
export interface UnhintedFaceEntry {
    readonly url: string;
    readonly faceIndex: number;
    readonly family: string;
}
export interface SkippedFaceEntry {
    readonly file: string;
    readonly faceIndex: number;
}
export interface FontIndexReport {
    readonly mojibake: readonly MojibakeEntry[];
    readonly missingMicrosoftNames: readonly MissingMicrosoftNameEntry[];
    readonly duplicates: readonly DuplicateGroup[];
    readonly unhinted: readonly UnhintedFaceEntry[];
    readonly skippedFaces: readonly SkippedFaceEntry[];
}
export declare function isMojibakeName(name: string): boolean;
export declare function findMojibakeNames(names: readonly string[]): string[];
export declare function collectDuplicates(faces: readonly FontIndexFace[]): DuplicateGroup[];
export declare function formatReportSummary(report: FontIndexReport, stats?: {
    readonly faceCount: number;
    readonly shardCount: number;
    readonly reusedFiles?: number;
    readonly indexedFiles?: number;
}): string;
