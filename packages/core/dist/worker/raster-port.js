/** The layout worker's end of the port, used by the raster pool like a `Worker`. */
export class PortRasterWorker {
    port;
    failures = [];
    failed = false;
    constructor(port) {
        this.port = port;
    }
    postMessage(message, transfer = []) {
        this.port.postMessage(message, transfer);
    }
    addEventListener(type, listener) {
        if (type === 'message') {
            this.port.addEventListener('message', listener);
            this.port.start();
        }
        else if (this.failed) {
            listener();
        }
        else {
            this.failures.push(listener);
        }
    }
    /** The page saw the raster worker fail, which this end of the port cannot see. */
    fail() {
        this.failed = true;
        for (const listener of this.failures.splice(0))
            listener();
    }
    terminate() {
        this.port.postMessage({ type: 'destroy' });
        this.port.close();
    }
}
