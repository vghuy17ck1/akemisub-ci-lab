import type { FramePlan } from '@akemisub/core';

// Each image as its position, color and the pixels of its visible rectangle.
export function imageRows(list: FramePlan, start = 0, end = list.count): string[] {
  const rows: string[] = [];
  for (let i = start; i < end; i++) {
    const w = list.width[i] as number;
    const h = list.height[i] as number;
    const stride = list.stride[i] as number;
    const base = list.offset[i] as number;
    const buf = list.buffers[i] as Uint8Array;
    let hash = 0x811c9dc5;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        hash = Math.imul(hash ^ (buf[base + y * stride + x] as number), 0x01000193);
      }
    }
    rows.push(`${list.dstX[i]},${list.dstY[i]},${w},${h},${list.color[i]},${hash >>> 0}`);
  }
  return rows;
}
