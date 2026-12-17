export type TrackType = 'ass' | 'ssa' | 'srt' | 'vtt';
export interface TrackTypeInput {
    readonly type?: TrackType | undefined;
    readonly url?: string | undefined;
    readonly content?: string | Uint8Array | undefined;
}
export declare function detectTrackType(input: TrackTypeInput): TrackType;
