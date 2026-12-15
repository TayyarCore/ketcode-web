export function progress(steps) {
  return steps.length ? Math.round(100 * steps.filter(step => step.done).length / steps.length) : 0;
}
