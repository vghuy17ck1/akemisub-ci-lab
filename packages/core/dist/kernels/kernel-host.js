const NO_GROUPS = {
    fill: false,
    blur: false,
    mask: false,
    lines: false,
    drawing: false,
    stroke: false,
    woff2: false,
};
function describe(error) {
    return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}
/** The kernels of one worker. Loading never throws: a failure is a fallback reason in `report`. */
export class KernelHost {
    handle;
    report;
    constructor(report, handle) {
        this.report = report;
        this.handle = handle;
    }
    /** Imports the kernel module and compiles it once. Call it in a worker, never on the page. */
    static async load(thread, index, init) {
        const none = (reason) => new KernelHost({ thread, index, variant: 'none', fallbacks: [reason], groups: NO_GROUPS }, null);
        if (!URL.canParse(init.module))
            return none(`kernel module is not an absolute URL: ${init.module}`);
        try {
            const loaded = (await import(/* @vite-ignore */ init.module));
            if (typeof loaded.createKernels !== 'function') {
                return none(`${init.module} has no createKernels export`);
            }
            const handle = await loaded.createKernels(init.bytes);
            const { variant, fallbacks, groups } = handle;
            return new KernelHost({ thread, index, variant, fallbacks, groups }, handle);
        }
        catch (error) {
            return none(`kernel module: ${describe(error)}`);
        }
    }
}
