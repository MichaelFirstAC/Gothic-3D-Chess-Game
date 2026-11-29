import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, moveToUci, parseFen, uciToMove } from '../src/engine.js';
import { packGame, unpackGame } from '../src/savedGame.js';
import { load, save } from '../src/storage.js';
import { CLOCKS, createClock, formatTime } from '../src/clock.js';
import { addGame, emptyRecord, outcomeFor, readRecord } from '../src/computer/record.js';
import { chooseSquare } from '../src/pick.js';
import { asStrong, judgeAttempt } from '../src/puzzles/check.js';
import { PUZZLES, SETS, firstUnsolved, markSolved, puzzleKey } from '../src/puzzles/list.js';
import { MOMENTS } from '../src/famousMoments.js';
import { stage } from '../src/showcase.js';

const play = (game, ...moves) => {
  for (const uci of moves) {
    const move = uciToMove(game.state, uci, game.moves);
    assert.ok(game.play(move.from, move.to, move.promotion), uci);
  }
  return game;
};
// As it would come back from storage.
const kept = (value) => JSON.parse(JSON.stringify(value));

// ------------------------------------------------ saved games

test('a saved game comes back with its moves, settings and history', () => {
  const game = play(new Game(), 'e2e4', 'e7e5', 'g1f3');
  const extra = { computer: { choice: 'random', human: 'b', level: 'club' }, helped: true };
  const back = unpackGame(kept(packGame(game, extra)));
  assert.deepEqual(back.game.history.map((e) => e.san), ['e4', 'e5', 'Nf3']);
  assert.deepEqual(back.game.state, game.state);
  assert.deepEqual(back.saved.computer, extra.computer);
  assert.equal(back.saved.helped, true);
  assert.equal(back.game.result, null);
});

test('a resignation or flag is remembered, and repetition still counts', () => {
  const resigned = play(new Game(), 'e2e4');
  resigned.resign('b');
  assert.deepEqual(unpackGame(kept(packGame(resigned))).game.result, resigned.result);
  const twice = play(new Game(), 'g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1', 'f6g8');
  assert.deepEqual(unpackGame(kept(packGame(twice))).game.drawClaims(), ['threefold repetition']);
});

test('anything that cannot be played through is ignored', () => {
  for (const bad of [null, {}, 'text', { version: 99, moves: [] }, { version: 1, moves: ['e2e5'] }, { version: 1, moves: [5] }]) {
    assert.equal(unpackGame(bad), null, JSON.stringify(bad));
  }
});

test('storage that is blocked or garbled does no harm', () => {
  const blocked = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } };
  assert.equal(load('x', blocked), null);
  assert.doesNotThrow(() => save('x', 1, blocked));
  assert.equal(load('x', { getItem: () => '{broken' }), null);
});

// ------------------------------------------------ clocks

test('only the running clock loses time, and a move earns the increment', () => {
  const clock = createClock('5+3');
  clock.tick(0, null);
  clock.tick(10000, 'b');
  clock.tick(14000, 'b');
  clock.tick(15000, 'w');
  assert.deepEqual(clock.left, { w: 300000, b: 295000 });
  clock.moved('w');
  clock.tick(17000, null);
  clock.tick(900000, null);
  assert.deepEqual(clock.left, { w: 301000, b: 295000 });
  assert.equal(clock.flagged(), null);
});

test('time runs out at zero, and saved times are taken up', () => {
  const clock = createClock('10+0', { w: 1500, b: 600000 });
  clock.tick(0, 'w');
  clock.tick(5000, 'w');
  assert.equal(clock.left.w, 0);
  assert.equal(clock.flagged(), 'w');
  assert.equal(createClock('none'), null);
  assert.equal(createClock('nonsense'), null);
  assert.equal(CLOCKS[0].id, 'none');
});

test('times read as minutes and seconds, with tenths at the end', () => {
  assert.equal(formatTime(300000), '5:00');
  assert.equal(formatTime(299001), '5:00');
  assert.equal(formatTime(61000), '1:01');
  assert.equal(formatTime(20000), '0:20');
  assert.equal(formatTime(9340), '9.4');
  assert.equal(formatTime(0), '0.0');
});

test('a flag loses, unless the other side could never mate', () => {
  const game = new Game();
  game.timeout('w');
  assert.deepEqual(game.result, { winner: 'b', reason: 'time' });
  const bare = new Game('4k3/8/8/8/8/8/4Q3/4K3 w - - 0 1');
  bare.timeout('w');
  assert.equal(bare.result.winner, null);
});

// ------------------------------------------------ the record

test('results are counted by level, with helped games apart', () => {
  let record = emptyRecord();
  record = addGame(record, { level: 'club', outcome: 'win', helped: false });
  record = addGame(record, { level: 'club', outcome: 'win', helped: true });
  record = addGame(record, { level: 'club', outcome: 'draw', helped: false });
  assert.deepEqual(record.club, { clean: { win: 1, loss: 0, draw: 1 }, helped: { win: 1, loss: 0, draw: 0 } });
  assert.deepEqual(addGame(record, { level: 'nonsense', outcome: 'win' }), record);
  assert.deepEqual(readRecord({ club: { clean: { win: -2, loss: 'x' } } }), emptyRecord());
  assert.equal(outcomeFor({ winner: null }, 'w'), 'draw');
  assert.equal(outcomeFor({ winner: 'w' }, 'w'), 'win');
  assert.equal(outcomeFor({ winner: 'w' }, 'b'), 'loss');
});

// ------------------------------------------------ clicking

test('a piece with nothing to do is looked past, to one that can move', () => {
  const usable = (square) => square === 12;
  const choose = (along, board = -1, targets = []) => chooseSquare({ along, board, targets, usable });
  assert.equal(choose([4, 12]), 12, 'past the king to the pawn');
  assert.equal(choose([12, 4]), 12);
  assert.equal(choose([4, 5]), 4, 'nothing behind can move');
  assert.equal(choose([4, 12], 28, [28]), 28, 'where the piece in hand may go comes first');
  assert.equal(choose([20, 12], 28, [20]), 20, 'a capture');
  assert.equal(choose([], 28), 28);
  assert.equal(choose([]), -1);
});

// ------------------------------------------------ puzzles

test('every puzzle is a famous move that can be set up, and a mistake is none', () => {
  assert.equal(PUZZLES.length, MOMENTS.length - 1);
  assert.ok(!PUZZLES.some((m) => /slip/i.test(m.title)));
  assert.equal(new Set(PUZZLES.map(puzzleKey)).size, PUZZLES.length);
  for (const moment of PUZZLES) assert.ok(stage(moment).entry.move);
});

test('a solve without help is kept, and the first unsolved comes next', () => {
  const key = puzzleKey(PUZZLES[0]);
  let solved = markSolved({}, key, true);
  assert.equal(solved[key], 'helped');
  solved = markSolved(solved, key, false);
  solved = markSolved(solved, key, true);
  assert.equal(solved[key], 'clean');
  assert.equal(firstUnsolved(solved, SETS.famous), 1);
  assert.equal(firstUnsolved({}, SETS.ladder), 0);
});

test('another move counts only if it is worth about as much', () => {
  const cp = (value) => ({ cp: value });
  const mate = (moves, wins = true) => ({ mate: moves, wins });
  assert.ok(asStrong(cp(300), cp(320)));
  assert.ok(asStrong(cp(500), cp(320)), 'better than the game');
  assert.ok(!asStrong(cp(100), cp(320)));
  assert.ok(!asStrong(cp(900), cp(1600)), 'winning is not enough to match a far stronger move');
  assert.ok(asStrong(mate(2), mate(2)));
  assert.ok(asStrong(mate(3), mate(2)));
  assert.ok(!asStrong(mate(6), mate(2)));
  assert.ok(!asStrong(cp(2000), mate(2)), 'a mate is only matched by a mate');
  assert.ok(asStrong(mate(4), cp(300)));
  assert.ok(!asStrong(mate(4, false), cp(-300)));
});

test('a tried move is judged against the game\'s, using the engine only if it must', async () => {
  const state = parseFen('6k1/5ppp/8/8/8/8/5PPP/R3R1K1 w - - 0 1');
  const never = () => { throw new Error('not wanted'); };
  assert.equal(await judgeAttempt({ state, uci: 'a1a8', answer: 'a1a8' }, never), 'played');
  // Another mate on the spot is as good, and needs no engine to see.
  assert.equal(await judgeAttempt({ state, uci: 'e1e8', answer: 'a1a8' }, never), 'strong');
  // Scores come back for the side then to move: the opponent.
  const evaluate = async () => ({ cp: 20 });
  assert.equal(await judgeAttempt({ state, uci: 'h2h3', answer: 'a1a8' }, evaluate), 'no');
  const move = uciToMove(state, 'a1a8');
  assert.equal(moveToUci(move), 'a1a8');
});
