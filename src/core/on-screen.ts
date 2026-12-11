/** An element this close to the viewport still counts as on screen: a halo spills out of its box. */
const MARGIN = "200px";

/**
 * Gives `run` its values only while `element` is on screen, or close to it.
 * Off screen the latest value is kept, and given once the element comes back:
 * nothing is painted where nobody can see it. `stop` ends the watching.
 */
export function whileOnScreen<T>(
  element: Element,
  run: (value: T) => void
): ((value: T) => void) & { stop: () => void } {
  // Where the browser cannot tell (a test environment), the element counts as on screen.
  if (typeof IntersectionObserver === "undefined") {
    return Object.assign(run, { stop: () => undefined });
  }
  let visible = true;
  let waiting: { value: T } | undefined;
  const observer = new IntersectionObserver(
    (entries) => {
      visible = entries.at(-1)?.isIntersecting ?? true;
      if (visible && waiting) {
        const { value } = waiting;
        waiting = undefined;
        run(value);
      }
    },
    { rootMargin: MARGIN }
  );
  observer.observe(element);
  const push = (value: T) => {
    if (visible) {
      run(value);
    } else {
      waiting = { value };
    }
  };
  return Object.assign(push, { stop: () => observer.disconnect() });
}
