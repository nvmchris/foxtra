// The only place where scripts may ask for motion; test/motion.test.mjs enforces it.
// In CSS, motion goes inside `@media (prefers-reduced-motion: no-preference)`.

/** Smooth scrolling, unless the user asked for reduced motion. */
export function scrollBehavior(): ScrollBehavior {
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  return reduce ? "auto" : "smooth";
}
