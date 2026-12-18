const MAX_WAITING = 2;
const CHECK_MS = 30_000;
const HAVE_CURRENT_DATA = 2;
// oldest first
const waiting = [];
let check;
export function endWorkerLater(worker, video) {
    // of its own, as two workers can wait on one video
    const loaded = () => streamHasData();
    video?.addEventListener('loadeddata', loaded);
    waiting.push({ worker, video, loaded });
    // the last resort that keeps memory bounded, whether or not a stream has data
    if (waiting.length > MAX_WAITING)
        end(waiting[0]);
    check ??= setInterval(endIfMediaHasData, CHECK_MS);
}
function end(entry) {
    const i = waiting.indexOf(entry);
    if (i < 0)
        return;
    waiting.splice(i, 1);
    entry.video?.removeEventListener('loadeddata', entry.loaded);
    entry.worker.terminate();
    if (waiting.length > 0)
        return;
    clearInterval(check);
    check = undefined;
}
function endIfMediaHasData() {
    const media = globalThis.document?.querySelectorAll('video, audio') ?? [];
    if (Array.from(media).some((m) => m.readyState >= HAVE_CURRENT_DATA))
        streamHasData();
}
/** A video has data of its stream now, so the waiting workers can end. */
export function streamHasData() {
    for (const entry of [...waiting])
        end(entry);
}
/**
 * Ends now the workers of destroyed engines that are waiting to end. Apps do not need it. Call it
 * while a video plays or when no video will attach soon: else WebKit can end the page.
 */
export function endIdleWorkers() {
    for (const entry of [...waiting])
        end(entry);
}
