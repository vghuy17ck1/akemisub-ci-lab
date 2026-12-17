import { type EmitMode } from './builder.js';
export declare const CLI_USAGE: string;
export type ParsedCliArgs = {
    readonly help: true;
} | {
    readonly help: false;
    readonly mode: 'scan';
    readonly fontDir: string;
    readonly outDir: string;
    readonly baseUrl?: string;
    readonly emit: EmitMode;
    readonly incremental: boolean;
} | {
    readonly help: false;
    readonly mode: 'import-fonts-json';
    readonly importFile: string;
    readonly outDir: string;
    readonly baseUrl?: string;
};
export interface CliIo {
    readonly stdout?: (text: string) => void;
    readonly stderr?: (text: string) => void;
}
export declare function parseCliArgs(argv: readonly string[]): ParsedCliArgs;
export declare function runCli(argv: readonly string[], io?: CliIo): Promise<number>;
