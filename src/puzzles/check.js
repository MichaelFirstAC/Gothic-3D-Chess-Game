// Whether a move tried in a puzzle is as good as the one played in the game, so
// that another strong move is never called a mistake. The engine is passed in as
// `evaluate`, so this module has no worker or DOM code.
import { applyMove, inCheck, legalMoves, toFen, uciToMove } from '../engine.js';
import { flipScore, fromEngine, isMate, winPercent } from '../analysis/score.js';

// How much less than the game's move another may be worth and still count.
const WIN_MARGIN = 3; // points of winning chance
const CP_MARGIN = 90; // and hundredths of a pawn, for when winning chances run out

// What a move is worth to the side making it.
export async function scoreOfMove(state, move, evaluate, options) {
  const next = applyMove(state, move);
  if (!legalMoves(next).length) return inCheck(next) ? { mate: 0, wins: true } : { cp: 0 };
  return flipScore(fromEngine(await evaluate(toFen(next), options)));
}

export function asStrong(found, reference) {
  // A forced mate is only matched by a mate that is hardly slower.
  if (isMate(reference) && reference.wins) {
    return isMate(found) && found.wins && found.mate <= reference.mate + 1;
  }
  if (isMate(found)) return found.wins;
  if (isMate(reference)) return true;
  return found.cp >= reference.cp - CP_MARGIN && winPercent(found.cp) >= winPercent(reference.cp) - WIN_MARGIN;
}

// 'played' for the game's own move, 'strong' for another as good, else 'no'.
export async function judgeAttempt({ state, uci, answer }, evaluate, options) {
  if (uci === answer) return 'played';
  const found = await scoreOfMove(state, uciToMove(state, uci), evaluate, options);
  const reference = await scoreOfMove(state, uciToMove(state, answer), evaluate, options);
  return asStrong(found, reference) ? 'strong' : 'no';
}
