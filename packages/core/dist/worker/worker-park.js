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
/** A parked worker made by the same `key` (the `createWorker` function), or undefined. */
export function takeParkedWorker(key) {
    const at = parked.findIndex((p) => p.key === key);
    return at < 0 ? undefined : parked.splice(at, 1)[0];
}
/** Whether the park holds the worker, for the tests of the packages. */
export function isParkedWorker(worker) {
    return parked.some((p) => p.worker === worker);
}
/** Keeps a worker that reset itself. Returns false, and keeps nothing, when two are parked. */
export function parkWorker(key, routed) {
    if (parked.length >= MAX_PARKED)
        return false;
    routed.route.message = undefined;
    routed.route.failed = undefined;
    parked.push({ key, ...routed });
    return true;
}
/** Ends the parked workers. Ending a worker right after a stream detaches can end the page on WebKit. */
export function endParkedWorkers() {
    for (const { worker } of parked.splice(0))
        worker.terminate();
}
