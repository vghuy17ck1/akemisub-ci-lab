#!/usr/bin/env node
// Run with --help for usage (CLI_USAGE in cli.ts).
import { AkemiSubError } from '@akemisub/core';
import { runCli } from './cli.js';
runCli(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
}, (error) => {
    if (error instanceof AkemiSubError) {
        process.stderr.write(`error [${error.code}]: ${error.message}\n`);
    }
    else {
        process.stderr.write(`error: ${error instanceof Error ? error.message : String(error)}\n`);
    }
    process.exitCode = 1;
});
