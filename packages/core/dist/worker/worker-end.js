const MAX_WAITING = 2;
const AFTER_DATA_MS = 1000;
const MAX_WAIT_MS = 30_000;
// oldest first
const waiting = [];
export function endWorkerLater(worker, video) {
    let timer = setTimeout(end, MAX_WAIT_MS);
    let soon = false;
    // of its own, as two workers can wait on one video
    const loaded = () => streamHasData();
    video?.addEventListener('loadeddata', loaded);
    const entry = {
        end,
        endSoon() {
            // later data does not push the end back
            if (soon)
                return;
            soon = true;
            clearTimeout(timer);
            timer = setTimeout(end, AFTER_DATA_MS);
        },
    };
    function end() {
        const i = waiting.indexOf(entry);
        if (i < 0)
            return;
        waiting.splice(i, 1);
        clearTimeout(timer);
        video?.removeEventListener('loadeddata', loaded);
        worker.terminate();
    }
    waiting.push(entry);
    if (waiting.length > MAX_WAITING)
        waiting[0]?.end();
}
/** A video of the page has data of its stream, so the waiting workers can end soon. */
export function streamHasData() {
    for (const entry of waiting)
        entry.endSoon();
}
/**
 * Ends now the workers of destroyed engines that are waiting to end. Apps do not need it. On WebKit,
 * ending a worker right after a stream detaches can end the page.
 */
export function endIdleWorkers() {
    for (const entry of [...waiting])
        entry.end();
}
