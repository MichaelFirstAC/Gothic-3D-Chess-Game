// Asks Stockfish for the computer's move. The worker is made by the caller, so
// this also runs under Node.
import { createLiveEngine } from '../analysis/liveEngine.js';
import { moveToUci, toFen } from '../engine.js';
import { chooseMove, levelOf } from './levels.js';

// The whole game as the engine is told it, so that it knows what has repeated.
export function positionOf(game) {
  const start = toFen(game.history[0]?.state ?? game.state);
  const moves = game.history.map((entry) => moveToUci(entry.move));
  return moves.length ? `${start} moves ${moves.join(' ')}` : start;
}

export function createPlayer(makeWorker, { random = Math.random } = {}) {
  let engine = null;
  let built = null; // the level the engine was started for
  let request = null; // { position, legal, level, resolve, reject }

  const dispose = () => {
    engine?.dispose();
    engine = null;
  };

  // Gives up the move being thought about. Its promise resolves with null.
  function cancel() {
    if (!request) return;
    const old = request;
    request = null;
    engine?.look(null);
    old.resolve(null);
  }

  function start(level) {
    dispose();
    built = level.id;
    engine = createLiveEngine(makeWorker(), {
      depth: level.depth,
      lines: level.lines,
      onUpdate({ fen, lines, done }) {
        if (!done || !request || fen !== request.position) return;
        const { legal, resolve } = request;
        request = null;
        resolve(chooseMove(lines, legal, level, random));
      },
      onError(message) {
        const old = request;
        request = null;
        dispose();
        old?.reject(new Error(message));
      },
    });
  }

  return {
    // Resolves with { uci, score } for the side to move in `game`.
    think(game, levelId) {
      cancel();
      const level = levelOf(levelId);
      return new Promise((resolve, reject) => {
        try {
          if (!engine || built !== level.id) start(level);
        } catch (error) {
          reject(error);
          return;
        }
        request = { position: positionOf(game), legal: game.moves.map(moveToUci), resolve, reject };
        engine.look(request.position);
      });
    },
    cancel,
    dispose() {
      cancel();
      dispose();
    },
  };
}
