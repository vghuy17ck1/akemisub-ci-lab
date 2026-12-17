import { OutlineModuleNotLoadedError } from './errors.js';
let cff;
let autohint;
export function cffOutlinesClass() {
    if (!cff)
        throw new OutlineModuleNotLoadedError('cff');
    return cff;
}
export function autohintFaceClass() {
    if (!autohint)
        throw new OutlineModuleNotLoadedError('autohint');
    return autohint;
}
export async function loadOutlineModule(kind) {
    if (kind === 'cff')
        cff ??= (await import('./cff/cff.js')).CffOutlines;
    else
        autohint ??= (await import('./autohint/autohint.js')).AutohintFace;
}
/** `file.face(index)` with the modules the face needs loaded, so that using it does not throw. */
export async function openFace(file, index) {
    let face;
    try {
        face = file.face(index);
    }
    catch (error) {
        // a CFF face without maxp counts its glyphs with the CFF reader
        if (!(error instanceof OutlineModuleNotLoadedError))
            throw error;
        await loadOutlineModule(error.kind);
        face = file.face(index);
    }
    const format = face.outlineFormat;
    if (format === 'cff' || format === 'cff2')
        await loadOutlineModule('cff');
    if (face.autohinted)
        await loadOutlineModule('autohint');
    return face;
}
