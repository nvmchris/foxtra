/** A browser event that tests can fire by hand. */
export class FakeEvent<A extends unknown[] = unknown[]> {
  listeners = new Set<(...args: A) => unknown>();
  addListener = (listener: (...args: A) => unknown) => {
    this.listeners.add(listener);
  };
  removeListener = (listener: (...args: A) => unknown) => {
    this.listeners.delete(listener);
  };
  /** Calls every listener and returns their results. */
  emit(...args: A) {
    return [...this.listeners].map((listener) => listener(...args));
  }
}
