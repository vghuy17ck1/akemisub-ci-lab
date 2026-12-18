const MAX_PARKED = 2;
const parked = [];
/** Listens to a new worker once, so a client that takes it later adds no listeners. */
export function routeWorker(worker) {
    const route = { message: undefined, failed: undefined };
    const failed = (reason) => {
        const at = parked.findIndex((p) => p.worker === worker);
        if (at >= 0)
            parked.splice(at, 1)[0]?.worker.terminate();
        route.failed?.(reason);
    };
    worker.addEventListener('message', (event) => route.message?.(event.data));
    worker.addEventListener('error', () => failed('the subtitle worker failed'));
    worker.addEventListener('messageerror', () => failed('the subtitle worker sent bad data'));
    return { worker, route };
}
/** A ready parked worker made by the same `key` (the `createWorker` function), or undefined. */
export function takeParkedWorker(key) {
    const at = parked.findIndex((p) => p.ready && p.key === key);
    return at < 0 ? undefined : parked.splice(at, 1)[0];
}
/** Whether the park holds the worker, for the tests of the packages. */
export function isParkedWorker(worker) {
    return parked.some((p) => p.worker === worker);
}
/**
 * Keeps a worker. `ready` is false for one that has not answered `destroyed` yet: it counts toward
 * the bound but is not given out until it answers. With two parked, the oldest ready worker is
 * ended to make room. When none is ready, a ready worker takes the place of the oldest one, which
 * may never answer, and a worker that is not ready is not kept (false).
 */
export function parkWorker(key, routed, ready) {
    if (parked.length >= MAX_PARKED) {
        let oldest = parked.findIndex((p) => p.ready);
        if (oldest < 0 && ready)
            oldest = 0;
        if (oldest < 0)
            return false;
        parked.splice(oldest, 1)[0]?.worker.terminate();
    }
    const entry = { key, ...routed, ready };
    entry.route.failed = undefined;
    entry.route.message = ready
        ? undefined
        : (data) => {
            if (data.type === 'destroyed') {
                entry.ready = true;
                entry.route.message = undefined;
            }
        };
    parked.push(entry);
    return true;
}
/** Ends the parked workers. Ending a worker right after a stream detaches can end the page on WebKit. */
export function endParkedWorkers() {
    for (const { worker } of parked.splice(0))
        worker.terminate();
}
