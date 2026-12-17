// Decodes the embedded tables. atob is not part of ES2022.
const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const native = Uint8Array.fromBase64;
export function base64Bytes(base64) {
    return native ? native(base64) : decodeBase64(base64);
}
/** The decoder for engines without `Uint8Array.fromBase64`. */
export function decodeBase64(base64) {
    const values = new Uint8Array(128);
    for (let i = 0; i < 64; i++)
        values[BASE64.charCodeAt(i)] = i;
    let end = base64.length;
    while (end > 0 && base64.charCodeAt(end - 1) === 0x3d)
        end--;
    const out = new Uint8Array((end * 3) >> 2);
    let acc = 0;
    let bits = 0;
    let n = 0;
    for (let i = 0; i < end; i++) {
        acc = ((acc << 6) | values[base64.charCodeAt(i)]) & 0xffffff;
        bits += 6;
        if (bits >= 8) {
            bits -= 8;
            out[n++] = (acc >> bits) & 0xff;
        }
    }
    return out;
}
