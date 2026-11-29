// The game on the board, put in a form that can be kept and taken up again: its
// moves from the usual start, how it ended, and the settings it was played with.
import { Game, moveToUci, uciToMove } from './engine.js';

export const SAVE_KEY = 'gothic-game';
const VERSION = 1;

// extra: { computer: { choice, human, level } | null, clock: { id, left } | null,
//   helped, recorded }
export function packGame(game, extra = {}) {
  return {
    ...extra,
    version: VERSION,
    moves: game.history.map((entry) => moveToUci(entry.move)),
    result: game.result,
  };
}

// { game, saved }, or null if what was kept cannot be played through.
export function unpackGame(saved) {
  if (saved?.version !== VERSION || !Array.isArray(saved.moves)) return null;
  try {
    const game = new Game();
    for (const uci of saved.moves) {
      const move = uciToMove(game.state, uci, game.moves);
      if (!move || !game.play(move.from, move.to, move.promotion)) return null;
    }
    // Resignations, agreed draws and flags cannot be told from the moves.
    if (!game.result && saved.result?.reason) {
      game.result = { winner: saved.result.winner ?? null, reason: String(saved.result.reason) };
    }
    return { game, saved };
  } catch {
    return null;
  }
}
