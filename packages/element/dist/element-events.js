// Always passed on: they come rarely.
export const REPORT_EVENTS = [
    'error',
    'parse-warning',
    'shaping-unverified',
    'font-missing',
    'font-load-failed',
    'font-warning',
    'glyph-missing',
    'font-fallback',
    'backend-selected',
    'backend-lost',
    'backendchange',
    'frame-dropped',
    'performancewarning',
    'native-fallback',
];
// Passed on while a listener for them exists: the engine does work for each one, every frame or
// every cue.
export const WATCHED_EVENTS = [
    'cueenter',
    'cueexit',
    'render',
    'stats',
];
export const EVENT_PREFIX = 'akemisub-';
