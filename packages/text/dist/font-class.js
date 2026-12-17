const PANOSE_TEXT = 2;
const PANOSE_SCRIPT = 3;
const PANOSE_DECORATIVE = 4;
const PANOSE_SYMBOL = 5;
const PANOSE_MONOSPACED = 9;
/** The class the font declares, or undefined when it declares none. PANOSE is read first. */
export function readFontClass(os2) {
    if (!os2)
        return undefined;
    const [familyType = 0, serifStyle = 0, , proportion = 0] = os2.panose;
    if (familyType === PANOSE_SCRIPT)
        return 'script';
    if (familyType === PANOSE_DECORATIVE || familyType === PANOSE_SYMBOL)
        return 'decorative';
    if (familyType === PANOSE_TEXT) {
        if (proportion === PANOSE_MONOSPACED)
            return 'mono';
        if (serifStyle >= 2 && serifStyle <= 10)
            return 'serif';
        if (serifStyle >= 11 && serifStyle <= 15)
            return 'sans';
    }
    switch (os2.sFamilyClass >> 8) {
        case 1:
        case 2:
        case 3:
        case 4:
        case 5:
        case 7:
            return 'serif';
        case 8:
            return 'sans';
        case 9:
        case 12:
            return 'decorative';
        case 10:
            return 'script';
        default:
            return undefined;
    }
}
