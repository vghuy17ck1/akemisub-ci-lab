// Calls back when `devicePixelRatio` changes (page zoom, another screen). A resolution media query
// fires once for the value it was made for, so it is made again after each change.
export class DprWatcher {
    onChange;
    query;
    listener = () => {
        this.onChange();
        this.watch();
    };
    constructor(onChange) {
        this.onChange = onChange;
    }
    start() {
        this.watch();
    }
    stop() {
        this.query?.removeEventListener('change', this.listener);
        this.query = undefined;
    }
    watch() {
        this.query?.removeEventListener('change', this.listener);
        if (typeof matchMedia !== 'function')
            return;
        this.query = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
        this.query.addEventListener('change', this.listener);
    }
}
