// fvar axes and named instances. Outlines and metrics stay at the default instance: libass only
// loads face indices below num_faces, never named instances (ass_font.c, process_fontdata).
import { malformed } from './errors.js';
export function readFvar(view, offset, length) {
    if (length < 16)
        throw malformed('fvar', 'header is truncated');
    if (view.getUint16(offset) !== 1)
        throw malformed('fvar', `unsupported version ${view.getUint16(offset)}`);
    const axesOffset = offset + view.getUint16(offset + 4);
    const axisCount = view.getUint16(offset + 8);
    const axisSize = view.getUint16(offset + 10);
    const instanceCount = view.getUint16(offset + 12);
    const instanceSize = view.getUint16(offset + 14);
    const end = offset + length;
    if (axisSize < 20 || axesOffset + axisCount * axisSize > end)
        throw malformed('fvar', 'axes are truncated');
    const fixed = (p) => view.getInt32(p) / 65536;
    const axes = [];
    for (let i = 0; i < axisCount; i++) {
        const a = axesOffset + i * axisSize;
        axes.push({
            tag: view.getUint32(a),
            min: fixed(a + 4),
            default: fixed(a + 8),
            max: fixed(a + 12),
            flags: view.getUint16(a + 16),
            nameId: view.getUint16(a + 18),
        });
    }
    const instances = [];
    const instancesOffset = axesOffset + axisCount * axisSize;
    const withPostScriptName = instanceSize >= axisCount * 4 + 6;
    if (instanceSize >= axisCount * 4 + 4 && instancesOffset + instanceCount * instanceSize <= end) {
        for (let i = 0; i < instanceCount; i++) {
            const r = instancesOffset + i * instanceSize;
            const coordinates = [];
            for (let k = 0; k < axisCount; k++)
                coordinates.push(fixed(r + 4 + k * 4));
            instances.push({
                subfamilyNameId: view.getUint16(r),
                flags: view.getUint16(r + 2),
                coordinates,
                postScriptNameId: withPostScriptName ? view.getUint16(r + 4 + axisCount * 4) : -1,
            });
        }
    }
    return { axes, instances };
}
