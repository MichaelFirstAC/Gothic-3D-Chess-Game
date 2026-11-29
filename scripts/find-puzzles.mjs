// Finds puzzles. Stockfish plays itself at the weaker levels; wherever a mistake
// leaves exactly one good answer, the position is checked again more deeply and
// followed for as long as there is still only one good move.
//
//   node scripts/find-puzzles.mjs <output.jsonl> <minutes> [material]
//
// With "material", mates are passed over, as winning positions without a mate
// are the rarer find.
//
// Run several at once with different outputs, then `node scripts/build-puzzles.mjs`.
import { spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Game, applyMove, inCheck, legalMoves, moveToUci, parseFen, toFen, uciToMove } from '../src/engine.js';
import { createLiveEngine } from '../src/analysis/liveEngine.js';
import { createPlayer } from '../src/computer/player.js';
import { worth } from '../src/computer/levels.js';

const ENGINE = fileURLToPath(new URL('../node_modules/stockfish/bin/stockfish-19-lite-single.js', import.meta.url));
const [out, minutes = '10', only] = process.argv.slice(2);
const materialOnly = only === 'material';
const until = Date.now() + Number(minutes) * 60000;

function worker() {
  const child = spawn(process.execPath, [ENGINE]);
  const w = { postMessage: (c) => child.stdin.write(`${c}\n`), terminate: () => child.kill() };
  let rest = '';
  child.stdout.on('data', (data) => {
    const lines = (rest + data).split('\n');
    rest = lines.pop();
    for (const line of lines) w.onmessage?.({ data: line });
  });
  return w;
}

// An engine that answers with its best lines at a fixed depth.
function searcher(depth, lines = 2) {
  let waiting = null;
  const engine = createLiveEngine(worker(), {
    depth,
    lines,
    onUpdate({ fen, lines: found, done }) {
      if (done && waiting?.fen === fen) {
        const { resolve } = waiting;
        waiting = null;
        resolve(found);
      }
    },
    onError(message) { throw new Error(message); },
  });
  return (fen) => new Promise((resolve) => {
    waiting = { fen, resolve };
    engine.look(fen);
  });
}

const quick = searcher(10);
const deep = searcher(18);
const shallow = [1, 2, 4, 6, 8].map((depth) => ({ depth, ask: searcher(depth, 1) }));

const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const balance = (board, side) => board.reduce((sum, piece) => {
  if (!piece) return sum;
  const white = piece === piece.toUpperCase();
  return sum + VALUE[piece.toLowerCase()] * (white === (side === 'w') ? 1 : -1);
}, 0);

// Whether the first line is the one good move. `within`: for mates, the number
// of moves in which no other move may also mate.
function onlyMove(lines) {
  const [best, second] = lines;
  if (!best || !second) return null;
  const mate = best.score.mate > 0 ? best.score.mate : null;
  if (mate) return second.score.mate > 0 && second.score.mate <= mate ? null : { mate };
  const gap = worth(best.score) - worth(second.score);
  // Winning clearly, where every other move gets at most a small edge.
  return worth(best.score) >= 200 && gap >= 200 && worth(second.score) <= 180 ? { mate: null } : null;
}

// Material after the engine's expected continuation, once the exchanges are over.
function settled(state, pv) {
  let next = state;
  let count = 0;
  for (const uci of pv) {
    const move = uciToMove(next, uci);
    if (!move || (count >= 3 && !move.captured && !inCheck(next))) break;
    next = applyMove(next, move);
    if (++count >= 7) break;
  }
  return next;
}

// The solver's line from `state`, as UCI moves ending with the solver's, or null.
async function follow(state, first) {
  const line = [];
  const mate = first.mate;
  let at = state;
  let lines = first.lines;
  for (let turn = 0; turn < 4; turn++) {
    const move = uciToMove(at, lines[0].pv[0]);
    if (!move) return null;
    line.push(moveToUci(move));
    at = applyMove(at, move);
    const replies = legalMoves(at);
    if (!replies.length) return inCheck(at) ? { line, mate: line.length / 2 + 0.5, end: at } : null;
    const answer = await deep(toFen(at));
    const reply = uciToMove(at, answer[0]?.pv[0] ?? '');
    if (!reply) return null;
    const then = applyMove(at, reply);
    const next = await deep(toFen(then));
    if (mate) {
      // Every move but the last must be the only one; any mate may end it.
      const left = mate - line.length / 2 - 0.5;
      const best = next[0]?.score.mate;
      if (!(best > 0) || best > left + 0.5) return null;
      if (best > 1 && !onlyMove(next)) return null;
    } else if (!onlyMove(next) || onlyMove(next).mate) {
      // The combination is over: it must have won something.
      const last = settled(at, answer[0].pv);
      return { line, mate: null, end: last };
    }
    line.push(moveToUci(reply));
    at = then;
    lines = next;
  }
  return null;
}

// How many plies deep the engine has to look before it plays the first move.
async function depthNeeded(fen, uci) {
  for (const { depth, ask } of shallow) {
    const found = await ask(fen);
    if (found[0]?.pv[0] === uci) return depth;
  }
  return 12;
}

const seen = new Set();

async function consider(game, ply) {
  const entry = game.history[ply - 1];
  const state = ply < game.history.length ? game.history[ply].state : game.state;
  const legal = legalMoves(state);
  if (legal.length < 2) return false;
  const fen = toFen(state);
  const key = fen.split(' ').slice(0, 2).join(' ');
  if (seen.has(key)) return false;
  const glance = onlyMove(await quick(fen));
  if (!glance || (materialOnly && glance.mate)) return false;
  seen.add(key);
  const lines = await deep(fen);
  const only = onlyMove(lines);
  if (!only || (only.mate && (materialOnly || only.mate > 3))) return false;
  const first = uciToMove(state, lines[0].pv[0]);
  if (!first) return false;
  // Taking back what has just been taken needs no finding.
  if (!only.mate && entry.move.captured && first.to === entry.move.to) return false;
  const found = await follow(state, { mate: only.mate, lines });
  if (!found) return false;
  const solver = state.turn;
  const gained = balance(found.end.board, solver) - balance(state.board, solver);
  if (!found.mate && gained < 2) return false;
  const after = applyMove(state, first);
  appendFileSync(out, `${JSON.stringify({
    fen: toFen(entry.state),
    last: moveToUci(entry.move),
    line: found.line,
    mate: found.mate,
    gained: found.mate ? null : gained,
    // What makes it hard to see.
    depth: await depthNeeded(fen, found.line[0]),
    quiet: !first.captured && !inCheck(after),
    sacrifice: balance(settled(after, lines[0].pv.slice(1, 2)).board, solver) < balance(state.board, solver),
    choices: legal.length,
  })}\n`);
  return true;
}

const PAIRS = [['casual', 'casual'], ['casual', 'club'], ['club', 'casual'], ['club', 'club'], ['novice', 'casual'], ['casual', 'novice'], ['strong', 'casual'], ['casual', 'strong']];
const players = new Map();
const playerFor = (level) => {
  if (!players.has(level)) players.set(level, createPlayer(worker));
  return players.get(level);
};

let made = 0;
for (let n = Math.floor(Math.random() * PAIRS.length); Date.now() < until; n++) {
  const [white, black] = PAIRS[n % PAIRS.length];
  const game = new Game();
  while (!game.result && game.history.length < 110 && !game.drawClaims().length) {
    const level = game.state.turn === 'w' ? white : black;
    // Openings are varied by a few moves of chance.
    let uci;
    if (game.history.length < 4 && Math.random() < 0.5) uci = moveToUci(game.moves[Math.floor(Math.random() * game.moves.length)]);
    else ({ uci } = await playerFor(level).think(game, level));
    const move = uciToMove(game.state, uci, game.moves);
    game.play(move.from, move.to, move.promotion);
  }
  let fromThisGame = 0;
  for (let ply = 8; ply <= game.history.length && fromThisGame < 3 && Date.now() < until; ply++) {
    if (ply === game.history.length && game.result) break;
    if (await consider(game, ply)) {
      fromThisGame++;
      made++;
      // The line just used is passed over.
      ply += 5;
    }
  }
}
console.log(`${out}: ${made} puzzles`);
process.exit(0);
