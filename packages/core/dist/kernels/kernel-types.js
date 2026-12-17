/** Results of `FillKernel.setOutline`. */
export const LINES_OK = 0;
/** The outline is malformed, like a false from `Rasterizer.setOutline`. */
export const LINES_BAD = 1;
/** The kernel cannot take it (too many lines, a coordinate too large): TypeScript does it. */
export const LINES_LIMIT = 2;
