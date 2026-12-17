/** A font that cannot be read. `table` names the sfnt table or container part at fault. */
export class FontError extends Error {
    name = 'FontError';
    code;
    table;
    constructor(code, table, message, options) {
        super(`${table}: ${message}`, options);
        this.code = code;
        this.table = table;
    }
}
export function malformed(table, message) {
    return new FontError('font-malformed', table, message);
}
/** Shaping code that was not loaded yet; `loadShaper`, `loadAat` or `prepareShaping` loads it. */
export class ShaperNotLoadedError extends Error {
    name = 'ShaperNotLoadedError';
    /** The shaper kind, or 'aat'. */
    kind;
    constructor(kind) {
        super(kind === 'aat'
            ? 'AAT layout code is not loaded: call loadAat() or prepareShaping() before shape()'
            : `The '${kind}' shaper is not loaded: call loadShaper('${kind}') or prepareShaping() before shape()`);
        this.kind = kind;
    }
}
/** Outline code that was not loaded yet; `loadOutlineModule` or `openFace` loads it. */
export class OutlineModuleNotLoadedError extends Error {
    name = 'OutlineModuleNotLoadedError';
    kind;
    constructor(kind) {
        super(`The '${kind}' module is not loaded: call loadOutlineModule('${kind}') first`);
        this.kind = kind;
    }
}
