/** Past and future marks for the nodes of one cue with inline timestamps, by the WebVTT rules. */
export class CueTimeline {
    items;
    times;
    applied = -1;
    constructor(items) {
        this.items = items;
        const seen = new Set();
        for (const item of items)
            seen.add(item.start);
        this.times = Float64Array.from([...seen].sort((a, b) => a - b));
    }
    // how many of the times pass the test: before `seconds`, or before it or at it
    /** @frameLoop */
    count(seconds, inclusive) {
        let low = 0;
        let high = this.times.length;
        while (low < high) {
            const mid = (low + high) >> 1;
            const time = this.times[mid];
            if (inclusive ? time <= seconds : time < seconds)
                low = mid + 1;
            else
                high = mid;
        }
        return low;
    }
    /**
     * Marks `data-past` on the nodes whose timestamp is before `seconds` and `data-future` on those
     * whose timestamp is after it. A node whose timestamp is exactly `seconds` gets neither. Does nothing while
     * `seconds` stays between the same two timestamps. Returns true when marks changed.
     * @frameLoop
     */
    update(seconds) {
        const key = this.count(seconds, false) * (this.times.length + 1) + this.count(seconds, true);
        if (key === this.applied)
            return false;
        this.applied = key;
        for (let i = 0; i < this.items.length; i++) {
            const item = this.items[i];
            const future = item.start > seconds;
            const past = item.start < seconds;
            if (future !== item.el.hasAttribute('data-future'))
                item.el.toggleAttribute('data-future');
            if (past !== item.el.hasAttribute('data-past'))
                item.el.toggleAttribute('data-past');
        }
        return true;
    }
    /** Forgets what was applied, so the next `update` writes every mark. */
    reset() {
        this.applied = -1;
    }
}
function containsTimestamp(nodes) {
    for (const node of nodes) {
        if (node.type === 'timestamp')
            return true;
        if (node.type !== 'text' && containsTimestamp(node.children))
            return true;
    }
    return false;
}
const TAG_OF = {
    c: 'span',
    i: 'i',
    b: 'b',
    u: 'u',
    s: 's',
    ruby: 'ruby',
    rt: 'rt',
    v: 'span',
    lang: 'span',
    font: 'span',
};
function createElementFor(doc, node) {
    const el = doc.createElement(TAG_OF[node.type]);
    if (node.classes.length > 0)
        el.classList.add(...node.classes);
    if (node.type === 'c' || node.type === 'lang')
        el.setAttribute('data-tag', node.type);
    if (node.type === 'v') {
        el.setAttribute('data-part', 'voice');
        if (node.annotation)
            el.setAttribute('data-voice', node.annotation);
    }
    else if (node.type === 'lang' && node.annotation) {
        el.setAttribute('lang', node.annotation);
    }
    else if (node.type === 'font') {
        if (node.color)
            el.style.setProperty('color', node.color);
        if (node.face)
            el.style.setProperty('font-family', node.face);
        if (node.size)
            el.style.setProperty('font-size', node.size);
    }
    return el;
}
/** Builds the elements of a cue. Text goes in as text nodes, so cue text cannot add markup. */
export function buildCueDom(doc, cue) {
    const element = doc.createElement('div');
    element.setAttribute('data-part', 'cue');
    if (cue.id)
        element.setAttribute('data-id', cue.id);
    const timed = containsTimestamp(cue.nodes);
    const items = [];
    let lastTime = cue.start;
    const addItem = (el) => {
        items.push({ el, start: lastTime });
    };
    const build = (parent, nodes, markNodes) => {
        for (const node of nodes) {
            if (node.type === 'timestamp') {
                lastTime = node.time;
            }
            else if (node.type === 'text') {
                if (markNodes) {
                    const span = doc.createElement('span');
                    span.setAttribute('data-part', 'timed');
                    span.textContent = node.value;
                    parent.appendChild(span);
                    addItem(span);
                }
                else {
                    parent.appendChild(doc.createTextNode(node.value));
                }
            }
            else {
                const el = createElementFor(doc, node);
                parent.appendChild(el);
                // an element without timestamps inside is marked as a whole
                const whole = markNodes && !containsTimestamp(node.children);
                if (whole)
                    addItem(el);
                build(el, node.children, markNodes && !whole);
            }
        }
    };
    build(element, cue.nodes, timed);
    return { element, timeline: timed ? new CueTimeline(items) : null };
}
