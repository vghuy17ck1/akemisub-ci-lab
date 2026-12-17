import { escapeCueText } from './native-cue.js';
// Tags of WebVTT cue text. `s` and `font` are SRT markup that VTT does not have, so they are dropped.
const TAGS = new Set(['c', 'i', 'b', 'u', 'ruby', 'rt', 'v', 'lang']);
const CLASS_NAME = /^[^\s.<>&]+$/;
// Height of one region line as a percentage of the video, like the overlay
const REGION_LINE_SHARE = 6;
function pad(value, width) {
    return String(value).padStart(width, '0');
}
function formatTimestamp(seconds) {
    const ms = Math.round(Math.max(0, seconds) * 1000);
    const hours = Math.floor(ms / 3_600_000);
    const minutes = Math.floor((ms % 3_600_000) / 60_000);
    const secs = Math.floor((ms % 60_000) / 1000);
    return `${pad(hours, 2)}:${pad(minutes, 2)}:${pad(secs, 2)}.${pad(ms % 1000, 3)}`;
}
function serializeNodes(nodes) {
    let out = '';
    for (const node of nodes) {
        if (node.type === 'text') {
            out += escapeCueText(node.value);
        }
        else if (node.type === 'timestamp') {
            out += `<${formatTimestamp(node.time)}>`;
        }
        else if (!TAGS.has(node.type)) {
            out += serializeNodes(node.children);
        }
        else {
            let open = node.type;
            for (const name of node.classes)
                if (CLASS_NAME.test(name))
                    open += `.${name}`;
            if (node.annotation.length > 0)
                open += ` ${escapeCueText(node.annotation)}`;
            out += `<${open}>${serializeNodes(node.children)}</${node.type}>`;
        }
    }
    return out;
}
/** True where the browser has `VTTRegion`. Probed once by the caller, not decided by browser name. */
export function supportsVttRegions(scope = globalThis) {
    return typeof scope.VTTRegion === 'function';
}
function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}
function toNativeRegion(region) {
    return {
        id: region.id,
        width: region.width,
        lines: region.lines,
        regionAnchorX: region.regionAnchorX,
        regionAnchorY: region.regionAnchorY,
        viewportAnchorX: region.viewportAnchorX,
        viewportAnchorY: region.viewportAnchorY,
        scroll: region.scroll,
    };
}
/** The cue settings that put a cue where its region would be, for browsers without `VTTRegion`. */
function placeInRegion(cue, region) {
    const left = region.viewportAnchorX - (region.regionAnchorX * region.width) / 100;
    const height = region.lines * REGION_LINE_SHARE;
    const bottom = region.viewportAnchorY + ((100 - region.regionAnchorY) * height) / 100;
    return {
        ...cue,
        vertical: '',
        snapToLines: false,
        line: clamp(bottom, 0, 100),
        lineAlign: 'end',
        position: clamp(left + region.width / 2, 0, 100),
        positionAlign: 'center',
        size: clamp(region.width, 0, 100),
    };
}
/** One cue, with its settings copied. `regions` says whether `VTTRegion` can be used. */
export function captionCueToNative(cue, regions) {
    const base = {
        start: cue.start,
        end: cue.end,
        text: serializeNodes(cue.nodes),
        vertical: cue.vertical,
        snapToLines: cue.snapToLines,
        line: cue.line,
        lineAlign: cue.lineAlign,
        position: cue.position,
        positionAlign: cue.positionAlign,
        size: cue.size,
        align: cue.align,
        region: null,
    };
    if (cue.region === null)
        return base;
    if (regions)
        return { ...base, region: toNativeRegion(cue.region) };
    return placeInRegion(base, cue.region);
}
/** All cues of a file, sorted by start time. */
export function captionCuesToNative(cues, regions = supportsVttRegions()) {
    const out = cues.map((cue) => captionCueToNative(cue, regions));
    out.sort((a, b) => a.start - b.start);
    return out;
}
