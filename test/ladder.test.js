// Every training puzzle, played through the rules. How good each solution is was
// checked with Stockfish when the list was made (scripts/find-puzzles.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyMove, inCheck, legalMoves, uciToMove } from '../src/engine.js';
import { SETS } from '../src/puzzles/list.js';

const KINDS = ['Mate in one', 'One winning move', 'Mate in two', 'Two-move combination', 'Mate in three', 'Long combination'];
const MOVES = { 'Mate in one': 1, 'One winning move': 1, 'Mate in two': 2, 'Two-move combination': 2, 'Mate in three': 3 };

test('there are at least a hundred training puzzles, each different', () => {
  assert.ok(SETS.ladder.length >= 100, `${SETS.ladder.length}`);
  assert.equal(new Set(SETS.ladder.map((p) => p.key)).size, SETS.ladder.length);
  assert.deepEqual(SETS.ladder.map((p) => p.label), SETS.ladder.map((_, i) => `Level ${i + 1}`));
});

test('they come in order, from mate in one to the longest combinations', () => {
  const order = SETS.ladder.map((p) => KINDS.indexOf(p.group));
  assert.ok(order.every((kind, i) => kind >= 0 && (!i || kind >= order[i - 1])));
  assert.equal(new Set(order).size, KINDS.length);
});

test('every solution is legal, is as long as its kind says, and does what it claims', () => {
  for (const puzzle of SETS.ladder) {
    const { before, prior, line } = puzzle.build();
    assert.equal(prior.length, 1);
    // The solver moves first and last.
    assert.equal(line.length % 2, 1, puzzle.label);
    const moves = (line.length + 1) / 2;
    if (MOVES[puzzle.group]) assert.equal(moves, MOVES[puzzle.group], puzzle.label);
    else assert.ok(moves >= 3, puzzle.label);
    let state = before;
    for (const uci of line) {
      const move = uciToMove(state, uci);
      assert.ok(move, `${puzzle.label}: ${uci}`);
      state = applyMove(state, move);
    }
    if (puzzle.mate) assert.ok(inCheck(state) && !legalMoves(state).length, `${puzzle.label} does not end in mate`);
  }
});
