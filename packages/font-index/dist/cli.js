import { AkemiSubError } from '@akemisub/core';
import { buildFontIndex } from './builder.js';
import { writeImportedFontsJson } from './import-fonts-json.js';
import { formatReportSummary } from './report.js';
export const CLI_USAGE = [
    'Usage: akemisub-font-index [<fontDir> | --import-fonts-json <file>] --out <dir> [--base-url <url>] [--emit ttf|woff2|keep] [--no-incremental]',
    '--import-fonts-json reads names only, so its index has no fontClass or codePages.',
].join('\n');
export function parseCliArgs(argv) {
    let fontDir;
    let outDir;
    let baseUrl;
    let emit;
    let importFile;
    let incremental = true;
    let help = false;
    const takeValue = (flag, inline, i) => {
        if (inline !== undefined)
            return [inline, i];
        const next = argv[i + 1];
        if (next === undefined || next.startsWith('-')) {
            throw new AkemiSubError('invalid-argument', `${flag}: missing value`);
        }
        return [next, i + 1];
    };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--help' || arg === '-h') {
            help = true;
            continue;
        }
        if (arg === '--no-incremental') {
            incremental = false;
            continue;
        }
        const eq = arg.indexOf('=');
        const flag = eq >= 0 ? arg.slice(0, eq) : arg;
        const inline = eq >= 0 ? arg.slice(eq + 1) : undefined;
        if (flag === '--out') {
            [outDir, i] = takeValue(flag, inline, i);
        }
        else if (flag === '--base-url') {
            [baseUrl, i] = takeValue(flag, inline, i);
        }
        else if (flag === '--emit') {
            [emit, i] = takeValue(flag, inline, i);
        }
        else if (flag === '--import-fonts-json') {
            [importFile, i] = takeValue(flag, inline, i);
        }
        else if (arg.startsWith('-')) {
            throw new AkemiSubError('invalid-argument', `unknown option: ${arg}`);
        }
        else if (fontDir === undefined) {
            fontDir = arg;
        }
        else {
            throw new AkemiSubError('invalid-argument', `unexpected positional argument: ${arg}`);
        }
    }
    if (help)
        return { help: true };
    if (emit !== undefined && emit !== 'ttf' && emit !== 'woff2' && emit !== 'keep') {
        throw new AkemiSubError('invalid-argument', `invalid --emit value "${emit}": expected ttf, woff2 or keep`);
    }
    const emitMode = emit ?? 'keep';
    if (outDir === undefined || outDir === '') {
        throw new AkemiSubError('invalid-argument', 'missing required --out <dir>');
    }
    if (importFile !== undefined && fontDir !== undefined) {
        throw new AkemiSubError('invalid-argument', 'pass either <fontDir> or --import-fonts-json, not both');
    }
    if (importFile === undefined && fontDir === undefined) {
        throw new AkemiSubError('invalid-argument', 'missing <fontDir> or --import-fonts-json <file>');
    }
    if (importFile !== undefined) {
        if (emit !== undefined && emit !== 'keep') {
            throw new AkemiSubError('invalid-argument', `--emit ${emit} cannot be used with --import-fonts-json`);
        }
        if (!incremental) {
            throw new AkemiSubError('invalid-argument', '--no-incremental cannot be used with --import-fonts-json');
        }
        return {
            help: false,
            mode: 'import-fonts-json',
            importFile,
            outDir,
            ...(baseUrl !== undefined && { baseUrl }),
        };
    }
    return {
        help: false,
        mode: 'scan',
        fontDir: fontDir,
        outDir,
        ...(baseUrl !== undefined && { baseUrl }),
        emit: emitMode,
        incremental,
    };
}
export async function runCli(argv, io = {}) {
    const stdout = io.stdout ?? ((text) => process.stdout.write(`${text}\n`));
    const parsed = parseCliArgs(argv);
    if (parsed.help) {
        stdout(CLI_USAGE);
        return 0;
    }
    let result;
    if (parsed.mode === 'import-fonts-json') {
        result = writeImportedFontsJson(parsed.importFile, {
            outDir: parsed.outDir,
            ...(parsed.baseUrl !== undefined && { baseUrl: parsed.baseUrl }),
        });
    }
    else {
        result = await buildFontIndex({
            fontDir: parsed.fontDir,
            outDir: parsed.outDir,
            emit: parsed.emit,
            incremental: parsed.incremental,
            ...(parsed.baseUrl !== undefined && { baseUrl: parsed.baseUrl }),
        });
    }
    stdout(`wrote ${result.indexPath} (${result.indexBytes} bytes)`);
    stdout(formatReportSummary(result.report, {
        faceCount: result.index.faces.length,
        shardCount: result.index.coverageShards.length,
        indexedFiles: result.indexedFiles,
        reusedFiles: result.reusedFiles,
    }));
    for (const entry of result.report.mojibake.slice(0, 10)) {
        stdout(`mojibake: ${entry.url}#${entry.faceIndex}: ${entry.names.join(', ')}`);
    }
    return 0;
}
