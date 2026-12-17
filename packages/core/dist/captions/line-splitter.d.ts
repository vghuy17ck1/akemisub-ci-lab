/** Splits text chunks into lines on CRLF, CR or LF, even when a CRLF spans two chunks. */
export declare class LineSplitter {
    private readonly onLine;
    private pending;
    private first;
    private lastWasCr;
    constructor(onLine: (line: string) => void);
    push(chunk: string): void;
    /** Emits the last line if the input did not end with a line terminator. */
    end(): void;
    private emit;
}
