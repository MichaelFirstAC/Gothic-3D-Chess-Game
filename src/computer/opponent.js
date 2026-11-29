// The computer's seat in a game: when it moves, and what it does about draws and
// take-backs. No DOM here: the board is worked through `view`.
import { worth } from './levels.js';

const COLOURS = ['w', 'b'];
const THINK_MS = 700; // so that a reply never comes faster than the eye

// How many moves to take back so that it is `human`'s turn again with their last
// move undone. 0 when they have no move to take back.
export function stepsToUndo(game, human) {
  const last = game.history.at(-1);
  if (!last) return 0;
  if (last.state.turn === human) return 1;
  return game.history.length >= 2 ? 2 : 0;
}

// view: { game() => Game, free() => true when the board can take a move,
//         move(uci), claim(reason), failed() }
export function createOpponent(player, view, { delayMs = THINK_MS, random = Math.random } = {}) {
  let setup = null; // { choice, human, level }
  let pending = null; // { game, ply } being thought about
  let judged = null; // how it last judged its own position, with the game
  let problem = '';

  function cancel() {
    pending = null;
    player.cancel();
  }

  // Thinks, if it is the computer's move and it is not already thinking.
  function poke() {
    if (!setup || problem) return;
    const game = view.game();
    if (game.result || game.state.turn === setup.human || !view.free()) return;
    const ply = game.history.length;
    if (pending?.game === game && pending.ply === ply) return;
    cancel();
    const own = pending = { game, ply };
    const pause = new Promise((resolve) => setTimeout(resolve, delayMs));
    Promise.all([player.think(game, setup.level), pause]).then(([found]) => {
      if (pending !== own) return;
      pending = null;
      // The board may be elsewhere by now. A later poke asks again.
      if (!found || view.game() !== game || game.history.length !== ply || game.result || !view.free()) return;
      judged = { game, value: worth(found.score) };
      // Rather than play on in a position it does not like, it takes the draw.
      const [claim] = game.drawClaims();
      if (claim && judged.value <= 0) view.claim(claim);
      else view.move(found.uci);
    }).catch((error) => {
      if (pending !== own) return;
      pending = null;
      problem = error.message;
      view.failed();
    });
  }

  return {
    // choice: 'w', 'b' or 'random', for the colour the person plays. `taken` is
    // the colour already settled on, when a saved game is taken up again.
    sit({ choice = 'random', level, human: taken = null }) {
      cancel();
      problem = '';
      judged = null;
      const wanted = taken ?? choice;
      const human = COLOURS.includes(wanted) ? wanted : COLOURS[random() < 0.5 ? 0 : 1];
      setup = { choice, human, level };
      return human;
    },
    leave() {
      cancel();
      setup = null;
    },
    poke,
    cancel,
    // Lets it try again after the engine failed.
    retry() { problem = ''; },
    // Whether it agrees to a draw: when it is clearly worse off, or when the
    // game has gone on a while and neither side is ahead.
    acceptsDraw(game) {
      if (judged?.game !== game) return false;
      return judged.value <= -150 || (Math.abs(judged.value) <= 30 && game.state.fullmove >= 30);
    },
    get setup() { return setup; },
    get problem() { return problem; },
    get thinking() { return Boolean(pending); },
  };
}
