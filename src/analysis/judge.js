// Rates the moves tried on the analysis board, one at a time, by the same rules
// as the Inquisition, with its comment on each. The engine is passed in as
// `evaluate`, so this module has no worker or DOM code.
import { toFen } from '../engine.js';
import { narrateReview } from './narrator.js';
import { reviewGame } from './review.js';

// open() => { evaluate(fen, { signal }), dispose() }, called when first needed.
// onRated(node) after each move is judged, and onError(message) if it cannot be.
export function createJudge({ open, onRated = () => {}, onError = () => {} }) {
  const verdicts = new WeakMap(); // a move in the tree -> what was found
  const searched = new Map(); // FEN -> the engine's answer, shared by neighbours
  let queue = [];
  let engine = null;
  let running = null; // the AbortController of the work in hand

  async function evaluate(fen, options) {
    if (!searched.has(fen)) {
      engine ||= open();
      searched.set(fen, await engine.evaluate(fen, options));
    }
    return searched.get(fen);
  }

  async function judge(node, signal) {
    const review = await reviewGame(
      { history: [{ state: node.parent.state, move: node.move, san: node.san }], finalState: node.state },
      { evaluate, signal },
    );
    const [rated] = review.moves;
    return {
      ...rated,
      comment: narrateReview(review).moments.get(rated.ply),
      // The engine's choice in its own notation, which can be played from.
      bestUci: searched.get(toFen(node.parent.state))?.bestmove ?? null,
    };
  }

  async function work() {
    if (running) return;
    const own = running = new AbortController();
    try {
      while (running === own) {
        // Taken afresh each time, so that a change of mind is heeded at once.
        const node = queue.find((n) => !verdicts.has(n));
        if (!node) break;
        const found = await judge(node, own.signal);
        if (running !== own) return;
        verdicts.set(node, found);
        onRated(node);
      }
    } catch (error) {
      if (running !== own || error.name === 'AbortError') return;
      queue = [];
      engine?.dispose();
      engine = null;
      onError(error.message);
    }
    if (running === own) running = null;
  }

  return {
    verdict: (node) => verdicts.get(node) ?? null,
    // The moves wanted, the most wanted first. Replaces what was asked before.
    want(nodes) {
      queue = nodes.filter((n) => n.parent);
      return work();
    },
    // Gives up the engine. What has been judged is remembered.
    stop() {
      queue = [];
      running?.abort();
      running = null;
      engine?.dispose();
      engine = null;
    },
  };
}
