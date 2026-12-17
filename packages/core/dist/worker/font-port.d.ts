import type { ToFontWorker } from './protocol.js';
/** A font worker made by the page: a `Worker`, or a stand-in in tests. */
export interface FontWorkerHandle {
    postMessage(message: ToFontWorker, transfer: Transferable[]): void;
    addEventListener(type: 'error' | 'messageerror', listener: (event: Event) => void): void;
    terminate(): void;
}
