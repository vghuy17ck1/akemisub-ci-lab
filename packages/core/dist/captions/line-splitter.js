/** Splits text chunks into lines on CRLF, CR or LF, even when a CRLF spans two chunks. */
export class LineSplitter {
    onLine;
    pending = '';
    first = true;
    lastWasCr = false;
    constructor(onLine) {
        this.onLine = onLine;
    }
    push(chunk) {
        if (chunk.length === 0)
            return;
        let text = chunk;
        if (this.first) {
            this.first = false;
            if (text.charCodeAt(0) === 0xfeff)
                text = text.slice(1);
        }
        let from = 0;
        if (this.lastWasCr && text.charCodeAt(0) === 10)
            from = 1;
        this.lastWasCr = false;
        for (let i = from; i < text.length; i++) {
            const c = text.charCodeAt(i);
            if (c !== 10 && c !== 13)
                continue;
            this.emit(this.pending + text.slice(from, i));
            this.pending = '';
            if (c === 13) {
                if (i + 1 === text.length)
                    this.lastWasCr = true;
                else if (text.charCodeAt(i + 1) === 10)
                    i++;
            }
            from = i + 1;
        }
        if (from < text.length)
            this.pending += text.slice(from);
    }
    /** Emits the last line if the input did not end with a line terminator. */
    end() {
        if (this.pending.length > 0)
            this.emit(this.pending);
        this.pending = '';
    }
    emit(line) {
        this.onLine(line.indexOf('\0') === -1 ? line : line.replaceAll('\0', '\uFFFD'));
    }
}
