import type { EngineEventMap } from '@akemisub/core';
export type OverlayEventType = keyof EngineEventMap;
export declare const REPORT_EVENTS: readonly OverlayEventType[];
export declare const WATCHED_EVENTS: readonly OverlayEventType[];
export declare const EVENT_PREFIX = "akemisub-";
