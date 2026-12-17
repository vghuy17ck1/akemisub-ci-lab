export function createRegion() {
    return {
        id: '',
        width: 100,
        lines: 3,
        regionAnchorX: 0,
        regionAnchorY: 100,
        viewportAnchorX: 0,
        viewportAnchorY: 100,
        scroll: '',
    };
}
export function createCue(format, id, start, end) {
    return {
        id,
        start,
        end,
        text: '',
        nodes: [],
        region: null,
        vertical: '',
        snapToLines: true,
        line: 'auto',
        lineAlign: 'start',
        position: 'auto',
        positionAlign: 'auto',
        size: 100,
        align: 'center',
        format,
    };
}
