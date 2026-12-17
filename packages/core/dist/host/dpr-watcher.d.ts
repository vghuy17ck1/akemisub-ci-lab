export declare class DprWatcher {
    private readonly onChange;
    private query;
    private readonly listener;
    constructor(onChange: () => void);
    start(): void;
    stop(): void;
    private watch;
}
