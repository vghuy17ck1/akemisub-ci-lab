/** True for a WOFF or WOFF2 file, by its signature. */
export function isPackedFont(data) {
    if (data.byteLength < 4)
        return false;
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data, 0, 4);
    const signature = ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0;
    return signature === 0x774f4646 || signature === 0x774f4632;
}
