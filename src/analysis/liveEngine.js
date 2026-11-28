// Evaluation that follows the board: Stockfish searches whatever position is
// shown, reporting its best few lines as it looks deeper. The worker is passed
// in, so this also runs under Node in tests.

export const LIVE_DEPTH = 18;
export const LIVE_LINES = 3;
const START_TIMEOUT_MS = 30000;

// One line of a search report, or null for lines without an exact score.
export function parseLine(text) {
  if (!text.startsWith('info ') || / (lowerbound|upperbound)\b/.test(text)) return null;
  const score = text.match(/ score (cp|mate) (-?\d+)/);
  const pv = text.match(/ pv (.+)$/);
  if (!score || !pv) return null;
  return {
    rank: Number(text.match(/ multipv (\d+)/)?.[1] ?? 1),
    depth: Number(text.match(/ depth (\d+)/)?.[1] ?? 0),
    // From the point of view of the side to move.
    score: { [score[1]]: Number(score[2]) },
    pv: pv[1].trim().split(/\s+/),
  };
}

// onUpdate({ fen, depth, lines, done }) and onError(message).
export function createLiveEngine(worker, { depth = LIVE_DEPTH, lines = LIVE_LINES, onUpdate, onError }) {
  let phase = 'starting'; // then 'idle', 'searching' or 'stopping'
  let wanted = null; // the position to search next
  let current = null; // the position being searched
  let found = [];
  let dead = false;

  const send = (command) => worker.postMessage(command);
  const fail = (message) => {
    if (dead) return;
    dead = true;
    clearTimeout(timer);
    onError?.(message);
  };
  const timer = setTimeout(() => fail('Stockfish did not start in time.'), START_TIMEOUT_MS);
  // A process that is only waiting on the engine need not be kept alive for it.
  timer.unref?.();

  function begin() {
    if (phase !== 'idle' || !wanted) return;
    current = wanted;
    wanted = null;
    found = [];
    phase = 'searching';
    send(`position fen ${current}`);
    send(`go depth ${depth}`);
  }

  const report = (done) => {
    const best = found.filter(Boolean);
    onUpdate?.({ fen: current, depth: best[0]?.depth ?? 0, lines: best, done });
  };

  function read(text) {
    if (phase === 'starting') {
      if (text === 'uciok') {
        send(`setoption name MultiPV value ${lines}`);
        send('isready');
      } else if (text === 'readyok') {
        clearTimeout(timer);
        phase = 'idle';
        begin();
      }
    } else if (text.startsWith('bestmove')) {
      // A search that was told to stop answers too; its findings are old news.
      if (phase === 'searching') report(true);
      phase = 'idle';
      begin();
    } else if (phase === 'searching') {
      const line = parseLine(text);
      if (!line) return;
      found[line.rank - 1] = line;
      report(false);
    }
  }

  worker.onmessage = ({ data }) => {
    if (!dead) for (const line of String(data).split('\n')) read(line.trim());
  };
  worker.onerror = (event) => {
    event?.preventDefault?.();
    fail(`Stockfish could not run${event?.message ? `: ${event.message}` : '.'}`);
  };
  send('uci');

  return {
    // Searches `fen` instead of whatever came before. null just stops.
    look(fen) {
      if (dead) return;
      if (phase === 'searching') {
        if (fen === current) return;
        phase = 'stopping';
        send('stop');
      }
      wanted = fen;
      begin();
    },
    dispose() {
      dead = true;
      clearTimeout(timer);
      worker.terminate();
    },
  };
}
