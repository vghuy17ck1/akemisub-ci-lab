export interface VariationAxis {
    readonly tag: number;
    readonly min: number;
    readonly default: number;
    readonly max: number;
    readonly flags: number;
    readonly nameId: number;
}
export interface NamedInstance {
    readonly subfamilyNameId: number;
    readonly flags: number;
    /** User-space coordinates, one per axis. */
    readonly coordinates: readonly number[];
    /** -1 when the record has no postScriptNameID. */
    readonly postScriptNameId: number;
}
export interface Fvar {
    readonly axes: readonly VariationAxis[];
    readonly instances: readonly NamedInstance[];
}
export declare function readFvar(view: DataView, offset: number, length: number): Fvar;
