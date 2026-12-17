// Renderer settings that libass takes through ass_set_* and ass_track_set_feature, with the
// checks the setters apply.
import { AkemiSubError } from '../errors/akemisub-error.js';
function invalid(name, value, rule) {
    return new AkemiSubError('invalid-argument', `${name} must be ${rule}`, {
        details: { [name]: value },
    });
}
/** Throws `invalid-argument` (or `not-supported`) for the first bad value in an update. */
export function checkRendererSettings(update) {
    if (update.fontScale !== undefined)
        checkFontScale(update.fontScale);
    if (update.margins !== undefined)
        checkMargins(update.margins);
    if (update.useMargins !== undefined)
        checkBoolean('useMargins', update.useMargins);
    if (update.linePosition !== undefined)
        checkLinePosition(update.linePosition);
    if (update.bottomInset !== undefined)
        checkBottomInset(update.bottomInset);
    if (update.pixelAspect !== undefined)
        checkPixelAspect(update.pixelAspect);
    for (const [name, enable] of Object.entries(update.features ?? {})) {
        if (enable !== undefined)
            checkFeature(name, enable);
    }
    checkLanguage(update.language);
}
export function checkLanguage(value) {
    if (value !== undefined && !(typeof value === 'string' && /^[a-z]{2,3}$/i.test(value))) {
        throw invalid('language', value, "a language subtag like 'ja', or undefined");
    }
    return value?.toLowerCase();
}
export function checkFontScale(value) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
        throw invalid('fontScale', value, 'a number above 0');
    }
    return value;
}
export function checkMargins(m) {
    for (const name of ['top', 'bottom', 'left', 'right']) {
        const v = m[name];
        if (!Number.isInteger(v) || v < 0)
            throw invalid(`margins.${name}`, v, 'a non-negative integer');
    }
    return { top: m.top, bottom: m.bottom, left: m.left, right: m.right };
}
/** 0 keeps the position of the script, up to 100 percent of the frame height. */
export function checkLinePosition(value) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
        throw invalid('linePosition', value, 'a number from 0 to 100');
    }
    return value;
}
/** Pixels of the frame, 0 or more. */
export function checkBottomInset(value) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
        throw invalid('bottomInset', value, 'a number of 0 or more');
    }
    return value;
}
/** 0 derives the aspect ratio from the storage size. */
export function checkPixelAspect(value) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
        throw invalid('pixelAspect', value, 'a number of 0 or more');
    }
    return value;
}
export function checkBoolean(name, value) {
    if (typeof value !== 'boolean')
        throw invalid(name, value, 'a boolean');
    return value;
}
/** Throws for a feature name that does not exist or one that is not available. */
export function checkFeature(name, enable) {
    if (name !== 'wrapUnicode' && name !== 'bidiBrackets' && name !== 'wholeTextLayout') {
        throw invalid('feature', name, 'wrapUnicode, bidiBrackets or wholeTextLayout');
    }
    checkBoolean(name, enable);
    if (name === 'wrapUnicode' && enable) {
        throw new AkemiSubError('not-supported', 'wrapUnicode needs the Unicode line break algorithm');
    }
}
