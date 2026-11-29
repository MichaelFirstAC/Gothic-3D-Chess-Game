// The two sets of puzzles, and which of them have been solved.
//   ladder: found by the engine, in order from easiest to hardest
//   famous: the famous moments that make fair puzzles
import { applyMove, moveToUci, parseFen, toSan, uciToMove } from '../engine.js';
import { MOMENTS } from '../famousMoments.js';
import { stage } from '../showcase.js';
import { LADDER } from './ladder.js';

export const PUZZLE_KEY = 'gothic-puzzles';

export const PUZZLES = MOMENTS.filter((moment) => moment.puzzle !== false);

export const puzzleKey = (moment) => `${moment.who} | ${moment.title}`;

// Each puzzle: { key, group, label, build() }. build() gives the position to
// solve, the history leading to it, and the solution as UCI moves, the solver's
// and the replies in turn.
const ladder = LADDER.map(([kind, fen, last, solution], i) => ({
  key: `ladder:${fen} ${last}`,
  group: kind,
  label: `Level ${i + 1}`,
  mate: kind.startsWith('Mate'),
  build() {
    const state = parseFen(fen);
    const move = uciToMove(state, last);
    return {
      before: applyMove(state, move),
      prior: [{ state, move, san: toSan(state, move) }],
      line: solution.split(' '),
    };
  },
}));

const famous = PUZZLES.map((moment, i) => ({
  key: puzzleKey(moment),
  group: 'Famous games',
  label: `${i + 1}: ${moment.who}`,
  moment,
  build() {
    const scene = stage(moment);
    return { before: scene.before, prior: scene.history.slice(0, -1), line: [moveToUci(scene.entry.move)] };
  },
}));

export const SETS = { ladder, famous };

// solved: { key: 'clean' | 'helped' }. A solve without help is not undone by a
// later one with it.
export function markSolved(solved, key, helped) {
  return { ...solved, [key]: solved[key] === 'clean' || !helped ? 'clean' : 'helped' };
}

// The first of `puzzles` not yet solved, or the first of all.
export function firstUnsolved(solved, puzzles) {
  return Math.max(0, puzzles.findIndex((puzzle) => !solved[puzzle.key]));
}
