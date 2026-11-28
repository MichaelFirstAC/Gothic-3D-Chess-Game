// Keeps the page's copy of an online game in step with the server's, which has
// the last word. No DOM here: the board is worked through `view`.
import { Game, moveToUci, uciToMove } from '../engine.js';

export function replay(moves) {
  const game = new Game();
  for (const uci of moves) {
    const move = uciToMove(game.state, uci, game.moves);
    if (!move) throw new Error(`The server sent a move that is not legal: ${uci}`);
    game.play(move.from, move.to, move.promotion);
  }
  return game;
}

// How the server's moves stand to the ones held here: 'same', 'advance' (it has
// one more), 'behind' (it has not yet had our latest) or 'differs'.
export function compare(game, moves) {
  const held = game.history.map((entry) => moveToUci(entry.move));
  const shared = Math.min(held.length, moves.length);
  if (held.slice(0, shared).some((uci, i) => uci !== moves[i])) return 'differs';
  if (moves.length === held.length) return 'same';
  if (moves.length === held.length + 1) return 'advance';
  return moves.length === held.length - 1 ? 'behind' : 'differs';
}

// view: { show(game, { color, newRound }), animate(game) => Promise,
//         ended(game), changed() }
export function createMatch(view) {
  let game = null;
  let state = null; // the server's latest word
  let sending = false; // a move of ours is on its way
  let told = 0; // the round whose end has been announced
  let queue = Promise.resolve();

  function rebuild(next, newRound) {
    sending = false;
    game = replay(next.moves);
    view.show(game, { color: next.you, newRound });
  }

  async function take(next) {
    const previous = state;
    state = next;
    if (!previous || previous.round !== next.round) rebuild(next, true);
    else {
      const how = compare(game, next.moves);
      if (how === 'advance') {
        const move = uciToMove(game.state, next.moves.at(-1), game.moves);
        if (!move) rebuild(next, false);
        else {
          game.play(move.from, move.to, move.promotion);
          await view.animate(game);
        }
        // Once the game is over, a move still on its way will not count.
      } else if (how === 'differs' || (how === 'behind' && (!sending || next.result))) rebuild(next, false);
      if (how === 'same' || how === 'advance') sending = false;
    }
    // A newer state may have arrived while the piece was moving.
    if (state === next) settle(next);
  }

  // Brings the rest of the game up to date once the moves are in place.
  function settle(next) {
    // Resignations, agreed draws and the rest cannot be told from the moves.
    if (next.result && game.history.length === next.moves.length) game.result = next.result;
    view.changed();
    if (next.result && told !== next.round) {
      told = next.round;
      view.ended(game);
    }
  }

  return {
    // States are taken one at a time, in the order they arrive.
    receive(next) {
      queue = queue.then(() => take(next)).catch((error) => console.error(error));
      return queue;
    },
    // Our move has been made on the board and is being sent.
    sent() { sending = true; },
    // It was refused: go back to what the server holds.
    refused() {
      queue = queue.then(() => {
        if (!state) return;
        rebuild(state, false);
        // The game may have ended while the move was on its way.
        settle(state);
      }).catch((error) => console.error(error));
      return queue;
    },
    canMove: () => Boolean(state?.status === 'playing' && !sending && !game.result
      && game.state.turn === state.you && state.moves.length === game.history.length),
    get game() { return game; },
    get state() { return state; },
  };
}
