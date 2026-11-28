// How strongly the computer plays. Every level is Stockfish: the weaker ones
// look less far ahead and let themselves take a move that is not the best.
//   depth   how many half-moves ahead it searches
//   lines   how many of its candidate moves it chooses among
//   spread  how readily it takes a worse one, in hundredths of a pawn
//   wild    how often it plays any legal move at all

export const LEVELS = [
  { id: 'novice', name: 'Novice', about: 'Often misses things. Good for learning.', depth: 1, lines: 40, spread: 220, wild: 0.25 },
  { id: 'casual', name: 'Casual', about: 'Sees simple threats, and slips now and then.', depth: 4, lines: 8, spread: 100, wild: 0.06 },
  { id: 'club', name: 'Club', about: 'Punishes careless moves.', depth: 6, lines: 5, spread: 45, wild: 0 },
  { id: 'strong', name: 'Strong', about: 'Rarely gives anything away.', depth: 9, lines: 3, spread: 15, wild: 0 },
  { id: 'master', name: 'Master', about: 'Always its best move. Very hard to beat.', depth: 14, lines: 1, spread: 0, wild: 0 },
];

export const levelOf = (id) => LEVELS.find((level) => level.id === id) ?? LEVELS[1];

// A score as one number, for the side that is to move.
export function worth(score) {
  if (score.mate === undefined) return score.cp;
  return score.mate > 0 ? 100000 - score.mate : -100000 - score.mate;
}

// Picks a move from the engine's candidate lines (best first). `legal` holds
// every legal move in UCI. Returns { uci, score }, the score being that of the
// best line: how the computer judges the position.
export function chooseMove(lines, legal, level, random = Math.random) {
  const options = lines.filter((line) => legal.includes(line.pv[0]));
  const score = options[0]?.score ?? { cp: 0 };
  const pick = (uci) => ({ uci, score });
  if (random() < level.wild) return pick(legal[Math.floor(random() * legal.length)]);
  if (!options.length) return pick(legal[0]);
  // A mate it has found is not thrown away, except by a beginner.
  if (!level.spread || (score.mate > 0 && level.id !== 'novice')) return pick(options[0].pv[0]);
  const top = worth(score);
  const weights = options.map((line) => Math.exp((worth(line.score) - top) / level.spread));
  let left = random() * weights.reduce((sum, weight) => sum + weight, 0);
  const chosen = options.findIndex((_, i) => (left -= weights[i]) < 0);
  return pick(options[Math.max(0, chosen)].pv[0]);
}
