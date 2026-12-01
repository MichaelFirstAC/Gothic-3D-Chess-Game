// Watches frame times and steps detail down on machines that cannot keep up.
// Pure logic: the caller decides what each level means.

export const MAX_LEVEL = 3;

export function createQualityGovernor(apply, {
  budget = 20, warmup = 90, sample = 90, maxLevel = MAX_LEVEL, level = 0,
} = {}) {
  let current = level;
  let pace = { warmup, sample };
  let skip = warmup;
  let times = [];
  let passed = false;
  let fixed = false; // chosen by the person, so nothing is measured
  let capped = false; // frames are being held back on purpose
  apply(current);
  const restart = () => {
    skip = pace.warmup;
    times = [];
    passed = false;
  };
  return {
    get level() { return current; },
    // True once the current level has proved fast enough, or there is nothing
    // lower to go to.
    get settled() { return fixed || passed || current >= maxLevel; },
    // 'high', 'low', or 'auto' to measure again from the start.
    choose(mode) {
      if (mode === 'auto' && !fixed) return;
      fixed = mode !== 'auto';
      current = mode === 'low' ? MAX_LEVEL : mode === 'high' ? 0 : level;
      restart();
      apply(current);
    },
    // While the frame rate is held back, slow frames say nothing of the machine.
    cap(on) {
      if (capped !== on) restart();
      capped = on;
    },
    // While loading, judge on far fewer frames, so that any step down happens
    // out of sight. Passing false returns to the usual, patient pace.
    hurry(on) {
      pace = on ? { warmup: 12, sample: 24 } : { warmup, sample };
      skip = pace.warmup;
      times = [];
    },
    // Call once per frame with the time since the last one, in milliseconds.
    frame(milliseconds) {
      // Long gaps mean a hidden tab or a one-off stall, not a slow machine.
      if (fixed || capped || current >= maxLevel || milliseconds > 250) return;
      if (skip > 0) {
        skip--;
        return;
      }
      times.push(milliseconds);
      if (times.length < pace.sample) return;
      // The median ignores the odd hitch, such as a shader compiling.
      const median = times.sort((a, b) => a - b)[Math.floor(times.length / 2)];
      times = [];
      passed = median <= budget;
      if (passed) return;
      current++;
      skip = pace.warmup;
      apply(current);
    },
  };
}
