// The famous moments that make fair puzzles, and which of them have been solved.
import { MOMENTS } from '../famousMoments.js';

export const PUZZLE_KEY = 'gothic-puzzles';

export const PUZZLES = MOMENTS.filter((moment) => moment.puzzle !== false);

export const puzzleKey = (moment) => `${moment.who} | ${moment.title}`;

// solved: { key: 'clean' | 'helped' }. A solve without help is not undone by a
// later one with it.
export function markSolved(solved, moment, helped) {
  const key = puzzleKey(moment);
  return { ...solved, [key]: solved[key] === 'clean' || !helped ? 'clean' : 'helped' };
}

// The first not yet solved, or the first of all.
export function firstUnsolved(solved) {
  return Math.max(0, PUZZLES.findIndex((moment) => !solved[puzzleKey(moment)]));
}
