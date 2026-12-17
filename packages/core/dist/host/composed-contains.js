/** Like `ancestor.contains(node)`, but also true when `node` is in a shadow tree under `ancestor`. */
export function composedContains(ancestor, node) {
    for (let current = node; current !== null;) {
        if (current === ancestor)
            return true;
        current = current.parentNode ?? current.host ?? null;
    }
    return false;
}
