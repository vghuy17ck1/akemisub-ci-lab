// Lab only. Imported before the worker so that its closing call does nothing.
(globalThis as unknown as { close: () => void }).close = () => {};
