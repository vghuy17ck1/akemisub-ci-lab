/** Four-character table tag as a big-endian uint32. */
export function tag(name) {
    return (((name.charCodeAt(0) << 24) |
        (name.charCodeAt(1) << 16) |
        (name.charCodeAt(2) << 8) |
        name.charCodeAt(3)) >>>
        0);
}
export function tagName(value) {
    return String.fromCharCode((value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff);
}
