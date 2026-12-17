import type { CaptionUserStyle, EngineBackend, EngineFontSource, EngineNativeFallbackOptions, EngineOptions, TrackType } from '@akemisub/core';
/** Engine options the element sets itself. */
export type OverlayEngineOptions = Omit<EngineOptions, 'video' | 'container' | 'host'>;
export interface OverlayConfig {
    src?: string;
    /** A live `TextTrack`. It wins over `src`. */
    track?: TextTrack;
    type?: TrackType;
    language?: string;
    backend?: EngineBackend;
    workerUrl?: string | URL;
    timeOffset?: number;
    fontScale?: number;
    defaultFamily?: string | null;
    fonts?: readonly EngineFontSource[];
    lazyFonts?: Readonly<Record<string, string | URL>>;
    catalog?: string | URL;
    localFonts?: boolean;
    nativeFallback?: boolean | EngineNativeFallbackOptions;
    maxRenderHeight?: number;
    targetFps?: number;
    rasterWorkers?: 'auto' | number;
    userStyle?: CaptionUserStyle;
    useBlackBars?: boolean;
    bottomInset?: number;
    /** Any other engine option. The attributes and properties above win over it. */
    options?: OverlayEngineOptions;
}
export type ConfigKey = keyof OverlayConfig;
/** Attributes, each with the key it sets. */
export declare const ATTRIBUTES: Readonly<Record<string, ConfigKey>>;
export declare const TRACK_KEYS: readonly string[];
/** The value an attribute gives, or undefined when it is removed. Bad text becomes a bad value, which the engine reports. */
export declare function valueOfAttribute(key: ConfigKey, text: string | null): unknown;
/** The engine options of a configuration: the `options` object, then the named keys over it. */
export declare function engineOptionsOf(config: OverlayConfig): Record<string, unknown>;
