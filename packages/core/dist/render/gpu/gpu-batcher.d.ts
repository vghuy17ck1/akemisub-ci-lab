import type { CompositeEntry } from '../../raster/composite-cache.js';
import type { FramePlan } from '../frame-plan.js';
import { GpuAtlas, type GpuAtlasOptions } from './gpu-atlas.js';
/** Ints per instance: dstX, dstY, width, height, atlasX, atlasY, layer, color (0xRRGGBBAA). */
export declare const INSTANCE_INTS = 8;
export interface AtlasStats {
    /** Masks found in the atlas, masks placed, layers cleared to make room, bytes uploaded. */
    readonly hits: number;
    readonly placed: number;
    readonly evictions: number;
    readonly uploadedBytes: number;
}
export declare class GpuBatcher {
    readonly atlas: GpuAtlas;
    /** The batch: `count` instances of `INSTANCE_INTS` ints, in draw order. */
    instances: Int32Array<ArrayBuffer>;
    count: number;
    /**
     * What to upload before drawing the batch: `uploadCount` rectangles of `upW` x `upH` pixels that
     * start at byte `upOffset` of `upBuffer` (rows `upStride` apart) and go to `upX`, `upY` in
     * layer `upPage`.
     */
    uploadCount: number;
    upBuffer: Uint8Array[];
    /** The composite whose filter job makes the rectangle (a whole mask), or null for bytes. */
    upOwner: (CompositeEntry | null)[];
    /** The mask id of the rectangle, to tell the outputs of one composite apart. */
    upId: Int32Array<ArrayBuffer>;
    /** The upload of the same owner added before this one in the batch, or -1. */
    upPrevious: Int32Array<ArrayBuffer>;
    /** The latest upload of `owner` in the batch, or -1 when it has none. */
    lastUploadOf(owner: CompositeEntry): number;
    /** The device runs filter jobs, so masks of owners need no CPU pixels. Set before `begin`. */
    filterJobs: boolean;
    upStride: Int32Array<ArrayBuffer>;
    upOffset: Int32Array<ArrayBuffer>;
    upW: Int32Array<ArrayBuffer>;
    upH: Int32Array<ArrayBuffer>;
    upX: Int32Array<ArrayBuffer>;
    upY: Int32Array<ArrayBuffer>;
    upPage: Int32Array<ArrayBuffer>;
    /** Bytes uploaded since creation. */
    uploadedBytes: number;
    private readonly pageSize;
    private readonly keepLimit;
    private readonly linear;
    private plan;
    private batchId;
    private matrix;
    private frameWidth;
    private frameHeight;
    private image;
    private loaded;
    private vx;
    private vy;
    private vw;
    private vh;
    private ox;
    private oy;
    private tileX;
    private tileY;
    /** With `linear`, `atlas` is a LinearAtlas and instances carry a byte offset and a row stride. */
    constructor(options: GpuAtlasOptions, atlas?: GpuAtlas, linear?: boolean);
    /** Counters since creation, for tests and measurements. */
    get stats(): AtlasStats;
    /** Starts a frame. Images outside the frame size are cut to it. */
    begin(plan: FramePlan, width: number, height: number, matrix?: readonly number[]): void;
    /** Fills the next batch. Returns false when the plan has no more images. */
    next(): boolean;
    private keeps;
    private addKept;
    private addTile;
    private addBand;
    private loadImage;
    private static pixels;
    private keptPitch;
    private keptBytes;
    private addUpload;
    private addInstance;
    private growInstances;
    private growUploads;
    private static grown;
}
