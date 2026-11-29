// Makes src/puzzles/ladder.js from what scripts/find-puzzles.mjs found, easiest
// first.
//
//   node scripts/build-puzzles.mjs <folder of .jsonl files>
//
// Difficulty is the kind of puzzle first (how long its solution is), and within a
// kind how hard the first move is to see: how deep Stockfish must look to play
// it, whether it is a quiet move or a sacrifice, and how many moves there are to
// choose from. It is an estimate, not a rating measured on people.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inCheck, parseFen, uciToMove, applyMove, legalMoves } from '../src/engine.js';

const folder = process.argv[2];
const OUT = fileURLToPath(new URL('../src/puzzles/ladder.js', import.meta.url));

// [name, how many to keep, which belong]
const KINDS = [
  ['Mate in one', 24, (p) => p.mate && p.line.length === 1],
  ['One winning move', 30, (p) => !p.mate && p.line.length === 1],
  ['Mate in two', 28, (p) => p.mate && p.line.length === 3],
  ['Two-move combination', 30, (p) => !p.mate && p.line.length === 3],
  ['Mate in three', 14, (p) => p.mate && p.line.length === 5],
  ['Long combination', 18, (p) => !p.mate && p.line.length >= 5],
];

const hardness = (p) => p.depth * 10 + (p.quiet ? 25 : 0) + (p.sacrifice ? 30 : 0) + p.choices * 0.3;

// Whether it plays through the rules as it claims to.
function sound(puzzle) {
  let state = parseFen(puzzle.fen);
  for (const uci of [puzzle.last, ...puzzle.line]) {
    const move = uciToMove(state, uci);
    if (!move) return false;
    state = applyMove(state, move);
  }
  return !puzzle.mate || (inCheck(state) && !legalMoves(state).length);
}

const found = new Map();
for (const file of readdirSync(folder).filter((name) => name.endsWith('.jsonl'))) {
  for (const text of readFileSync(join(folder, file), 'utf8').split('\n').filter(Boolean)) {
    let puzzle;
    try {
      puzzle = JSON.parse(text);
    } catch {
      continue; // a line cut off when the search was stopped
    }
    // The same pieces on the same squares are the same puzzle.
    const key = `${puzzle.fen.split(' ')[0]} ${puzzle.last}`;
    if (sound(puzzle)) found.set(key, puzzle);
  }
}

const ladder = [];
for (const [kind, keep, belongs] of KINDS) {
  const all = [...found.values()].filter(belongs).sort((a, b) => hardness(a) - hardness(b));
  // When there are more than are wanted, they are taken evenly from easy to hard.
  const taken = all.length <= keep ? all
    : Array.from({ length: keep }, (_, i) => all[Math.round((i * (all.length - 1)) / (keep - 1))]);
  console.log(`${kind}: ${taken.length} of ${all.length}`);
  ladder.push(...taken.map((p) => [kind, p.fen, p.last, p.line.join(' ')]));
}

writeFileSync(OUT, [
  '// Made by scripts/build-puzzles.mjs: positions from Stockfish playing itself,',
  '// each checked at depth 18 to have one good move at every step. Easiest first.',
  '// [kind, position before the opponent\'s last move, that move, the solution]',
  'export const LADDER = [',
  ...ladder.map((row) => `  ${JSON.stringify(row)},`),
  '];',
  '',
].join('\n'));
console.log(`${ladder.length} puzzles written`);
