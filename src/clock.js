// Chess clocks. They are told, as often as wanted, whose clock should be running
// at that moment (or nobody's), and charge the time since they were last told.

export const CLOCKS = [
  { id: 'none', name: 'No clock' },
  { id: '5+0', name: '5 min', base: 300, step: 0 },
  { id: '5+3', name: '5 min + 3 s', base: 300, step: 3 },
  { id: '10+0', name: '10 min', base: 600, step: 0 },
  { id: '10+5', name: '10 min + 5 s', base: 600, step: 5 },
];

const COLOURS = ['w', 'b'];

// A clock of the kind named, or null for none. `left` takes up saved times.
export function createClock(id, left = null) {
  const kind = CLOCKS.find((clock) => clock.id === id);
  if (!kind?.base) return null;
  const time = {};
  for (const colour of COLOURS) {
    const kept = left?.[colour];
    time[colour] = Number.isFinite(kept) ? Math.max(0, kept) : kind.base * 1000;
  }
  let running = null;
  let since = 0;

  return {
    id,
    // `now` is in milliseconds; `colour` is 'w', 'b' or null.
    tick(now, colour) {
      if (running) time[running] = Math.max(0, time[running] - (now - since));
      running = colour;
      since = now;
    },
    // A move has been made: its maker gains the increment.
    moved(colour) {
      time[colour] += kind.step * 1000;
    },
    // Who has run out of time, if anyone.
    flagged: () => COLOURS.find((colour) => time[colour] <= 0) ?? null,
    get running() { return running; },
    get left() { return { ...time }; },
  };
}

// Minutes and seconds, with tenths in the last twenty seconds.
export function formatTime(ms) {
  if (ms < 20000) return (Math.ceil(ms / 100) / 10).toFixed(1);
  const seconds = Math.ceil(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
