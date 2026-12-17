export interface UploadOptions {
    readonly slots?: number;
    readonly startBytes?: number;
    readonly maxBytes?: number;
}
export declare class WebGpuUploads {
    private readonly device;
    private readonly slotLimit;
    private readonly startBytes;
    private readonly maxBytes;
    private readonly slots;
    private readonly runs;
    private runCount;
    private open;
    private readonly committed;
    private dead;
    private bytes;
    private jsTarget;
    private jsStart;
    private jsUsed;
    /** `writeBuffer` calls made since creation. */
    writes: number;
    /** Masks and inputs copied into a staging buffer, and sent by `writeBuffer` for want of one. */
    ringAdds: number;
    fallbackAdds: number;
    constructor(device: GPUDevice, options?: UploadOptions);
    /** Bytes of the staging buffers now, for measurements. */
    get stagingBytes(): number;
    /**
     * Adds a `w` x `h` mask at byte `dst` (a multiple of 4) of `target`, rows `stride` apart in
     * `pixels` and `pitch` apart in the target (`w` or `stride`). The bytes are sent at `commit`.
     */
    add(target: GPUBuffer, dst: number, pixels: Uint8Array, offset: number, stride: number, w: number, h: number, pitch: number): void;
    /**
     * Encodes the copies of the bytes added since the last commit into `encoder`, and sends the
     * gathered bytes with `writeBuffer`. Call before the passes that read the targets.
     */
    commit(encoder: GPUCommandEncoder): void;
    /** Maps the staging buffers again. Call right after the submit of the encoder of `commit`. */
    afterSubmit(): void;
    /** Drops what was gathered and frees the staging buffers. Nothing is sent after this. */
    destroy(): void;
    private flushGathered;
    private addToRing;
    private acquire;
    private create;
    private copyIn;
    private grow;
}
