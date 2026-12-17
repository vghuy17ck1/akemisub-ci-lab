/**
 * `queryLocalFonts` bound to the window when the API exists and the 'local-fonts' permission is
 * not denied, else undefined. A 'prompt' state asks the user on the first query, which needs a
 * user gesture.
 */
export async function localFontAccess() {
    const query = globalThis.queryLocalFonts;
    if (typeof query !== 'function')
        return undefined;
    try {
        const status = await navigator.permissions.query({ name: 'local-fonts' });
        if (status.state === 'denied')
            return undefined;
    }
    catch {
        // Browsers without the permission name still gate the API on its own prompt.
    }
    return () => query.call(globalThis);
}
