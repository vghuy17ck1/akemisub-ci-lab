// Messages between the main thread and the subtitle worker. Every payload is plain data that
// structured clone accepts. Buffers the app owns are copied, never transferred.
/** Changes when a message changes shape. Checked once, in `init` and `ready`. */
export const PROTOCOL_VERSION = 2;
