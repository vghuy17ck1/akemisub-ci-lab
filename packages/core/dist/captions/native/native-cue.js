export function createNativeCue(start, end, text) {
    return {
        start,
        end,
        text,
        vertical: '',
        snapToLines: true,
        line: 'auto',
        lineAlign: 'start',
        position: 'auto',
        positionAlign: 'auto',
        size: 100,
        align: 'center',
        region: null,
    };
}
/** Escapes text for WebVTT cue markup. */
export function escapeCueText(text) {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
