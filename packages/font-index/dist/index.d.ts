export { type BuildFontIndexOptions, type BuildInputsOptions, type BuildInputsResult, buildFontIndex, buildFontIndexFromInputs, type CachedFaceEntry, type EmitMode, type ExistingIndexCache, type FontInputFile, } from './builder.js';
export { CLI_USAGE, type CliIo, type ParsedCliArgs, parseCliArgs, runCli } from './cli.js';
export { guessSubFamilyStyle, type ImportFontsJsonOptions, importFontsJson, type WriteImportedFontsJsonOptions, writeImportedFontsJson, } from './import-fonts-json.js';
export { type BuiltFontIndex, encodeUrlPath, joinBaseUrl, type WrittenFontIndex, } from './output.js';
export { collectDuplicates, type DuplicateFaceRef, type DuplicateGroup, type FontIndexReport, findMojibakeNames, formatReportSummary, isMojibakeName, type MissingMicrosoftNameEntry, type MojibakeEntry, type SkippedFaceEntry, type UnhintedFaceEntry, } from './report.js';
export { type CoverageBucket, classifyCoverageBucket, coverageShardPath, type ShardedCoverageResult, type ShardInputFace, shardCoverage, } from './shards.js';
export { encodeWoff2 } from './woff2-encode.js';
