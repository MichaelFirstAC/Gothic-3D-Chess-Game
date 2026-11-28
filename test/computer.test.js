import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, moveToUci, uciToMove } from '../src/engine.js';
import { LEVELS, chooseMove, levelOf, worth } from '../src/computer/levels.js';
import { createPlayer, positionOf } from '../src/computer/player.js';
import { createOpponent, stepsToUndo } from '../src/computer/opponent.js';

const play = (game, ...moves) => {
  for (const uci of moves) {
    const move = uciToMove(game.state, uci, game.moves);
    assert.ok(game.play(move.from, move.to, move.promotion), uci);
  }
  return game;
};
const line = (uci, score) => ({ pv: [uci], score });
// Numbers handed out in turn in place of chance.
const rolls = (...values) => () => values.shift() ?? 0.999;
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

test('the levels get steadily more careful', () => {
  for (let i = 1; i < LEVELS.length; i++) {
    assert.ok(LEVELS[i].depth > LEVELS[i - 1].depth);
    assert.ok(LEVELS[i].spread < LEVELS[i - 1].spread);
    assert.ok(LEVELS[i].wild <= LEVELS[i - 1].wild);
  }
  assert.equal(levelOf('nonsense').id, 'casual');
});

test('mates count for more than any material, the quicker the better', () => {
  assert.ok(worth({ mate: 1 }) > worth({ mate: 3 }));
  assert.ok(worth({ mate: 3 }) > worth({ cp: 5000 }));
  assert.ok(worth({ mate: -1 }) < worth({ mate: -3 }));
  assert.ok(worth({ mate: -3 }) < worth({ cp: -5000 }));
});

test('the strongest level always plays the best line; weaker ones may not', () => {
  const legal = ['e2e4', 'd2d4', 'a2a3'];
  const lines = [line('e2e4', { cp: 40 }), line('d2d4', { cp: 30 }), line('a2a3', { cp: -400 })];
  assert.equal(chooseMove(lines, legal, levelOf('master'), rolls(0.99, 0.99)).uci, 'e2e4');
  assert.equal(chooseMove(lines, legal, levelOf('club'), rolls(0.99, 0.7)).uci, 'd2d4');
  // A much worse move is very unlikely at club level.
  assert.equal(chooseMove(lines, legal, levelOf('club'), rolls(0.99, 0.999)).uci, 'd2d4');
  // A beginner sometimes plays anything at all.
  assert.equal(chooseMove(lines, legal, levelOf('novice'), rolls(0.1, 0.9)).uci, 'a2a3');
  // The score is always that of the best line.
  assert.deepEqual(chooseMove(lines, legal, levelOf('club'), rolls(0.99, 0.7)).score, { cp: 40 });
});

test('a mate in hand is taken, and a move is found even without lines', () => {
  const legal = ['d8h4', 'a7a6'];
  const lines = [line('d8h4', { mate: 1 }), line('a7a6', { cp: 0 })];
  assert.equal(chooseMove(lines, legal, levelOf('casual'), rolls(0.99, 0.999)).uci, 'd8h4');
  assert.equal(chooseMove([], legal, levelOf('master'), rolls(0.99)).uci, 'd8h4');
  assert.equal(chooseMove([line('h1h8', { cp: 900 })], legal, levelOf('master'), rolls(0.99)).uci, 'd8h4');
});

test('the engine is told the whole game, so repetition is known to it', () => {
  const game = new Game();
  assert.match(positionOf(game), /^rnbqkbnr\/.* w KQkq - 0 1$/);
  play(game, 'g1f3', 'g8f6');
  assert.match(positionOf(game), / 0 1 moves g1f3 g8f6$/);
});

// An engine that answers each search at once with the given move.
function fakeWorker(answer = 'e7e5', log = []) {
  const worker = {
    postMessage(command) {
      log.push(command);
      const say = (data) => queueMicrotask(() => worker.onmessage({ data }));
      if (command === 'uci') say('uciok');
      else if (command === 'isready') say('readyok');
      else if (command.startsWith('go')) say(`info depth 1 multipv 1 score cp 12 pv ${answer}\nbestmove ${answer}`);
    },
    terminate: () => log.push('terminate'),
  };
  return worker;
}

test('the player asks Stockfish at the level\'s depth and returns its move', async () => {
  const log = [];
  const player = createPlayer(() => fakeWorker('e7e5', log), { random: () => 0.999 });
  const game = play(new Game(), 'e2e4');
  assert.deepEqual(await player.think(game, 'master'), { uci: 'e7e5', score: { cp: 12 } });
  assert.ok(log.includes('go depth 14'));
  await player.think(game, 'club');
  assert.ok(log.includes('terminate') && log.includes('go depth 6'), 'a new level, a new search depth');
  const given = player.think(game, 'club');
  player.cancel();
  assert.equal(await given, null);
});

// A game against the computer on a pretend board.
function table({ choice = 'w', answers = [], score = { cp: 0 } } = {}) {
  const calls = [];
  const state = { game: new Game(), free: true };
  const player = {
    think: async () => ({ uci: answers.shift(), score }),
    cancel() {},
  };
  const opponent = createOpponent(player, {
    game: () => state.game,
    free: () => state.free,
    move: (uci) => {
      calls.push(uci);
      play(state.game, uci);
    },
    claim: (reason) => calls.push(reason),
    failed: () => calls.push('failed'),
  }, { delayMs: 0, random: () => 0.7 });
  const human = opponent.sit({ choice, level: 'club' });
  return { opponent, state, calls, human, player };
}

test('the computer moves only on its own turn, and once', async () => {
  const { opponent, state, calls } = table({ answers: ['e7e5'] });
  opponent.poke();
  await tick();
  assert.deepEqual(calls, [], 'it is the person\'s move');
  play(state.game, 'e2e4');
  opponent.poke();
  opponent.poke();
  assert.ok(opponent.thinking);
  await tick();
  assert.deepEqual(calls, ['e7e5']);
  assert.equal(moveToUci(state.game.history.at(-1).move), 'e7e5');
});

test('random colour is settled when the game starts, and White moves first', async () => {
  const { opponent, human, calls } = table({ choice: 'random', answers: ['e2e4'] });
  assert.equal(human, 'b');
  opponent.poke();
  await tick();
  assert.deepEqual(calls, ['e2e4']);
});

test('a move found while the board is busy elsewhere is asked for again', async () => {
  const { opponent, state, calls } = table({ choice: 'b', answers: ['e2e4', 'd2d4'] });
  opponent.poke();
  state.free = false;
  await tick();
  assert.deepEqual(calls, []);
  state.free = true;
  opponent.poke();
  await tick();
  assert.deepEqual(calls, ['d2d4']);
});

test('a new game while it thinks gets its own answer, not the old one', async () => {
  const { opponent, state, calls } = table({ choice: 'b', answers: ['e2e4', 'd2d4'] });
  opponent.poke();
  state.game = new Game();
  opponent.poke();
  await tick();
  assert.deepEqual(calls, ['d2d4']);
});

test('it claims a repetition when it is no better off', async () => {
  const { opponent, state, calls } = table({ choice: 'b', answers: ['g1f3'], score: { cp: -50 } });
  play(state.game, 'g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1', 'f6g8');
  opponent.poke();
  await tick();
  assert.deepEqual(calls, ['threefold repetition']);
});

test('it takes a draw only when behind, or level late in the game', async () => {
  for (const [cp, expected] of [[-300, true], [0, false], [200, false]]) {
    const { opponent, state } = table({ choice: 'b', answers: ['e2e4'], score: { cp } });
    assert.equal(opponent.acceptsDraw(state.game), false, 'not before it has looked');
    opponent.poke();
    await tick();
    assert.equal(opponent.acceptsDraw(state.game), expected, String(cp));
    state.game.state = { ...state.game.state, fullmove: 40 };
    assert.equal(opponent.acceptsDraw(state.game), cp <= 0);
    assert.equal(opponent.acceptsDraw(new Game()), false);
  }
});

test('a failed engine is reported once and can be tried again', async () => {
  const { opponent, calls, player } = table({ choice: 'b' });
  player.think = async () => { throw new Error('Stockfish could not run.'); };
  opponent.poke();
  await tick();
  opponent.poke();
  await tick();
  assert.deepEqual(calls, ['failed']);
  assert.equal(opponent.problem, 'Stockfish could not run.');
  opponent.retry();
  player.think = async () => ({ uci: 'e2e4', score: { cp: 0 } });
  opponent.poke();
  await tick();
  assert.deepEqual(calls, ['failed', 'e2e4']);
});

test('a take-back returns to your own move', () => {
  const game = new Game();
  assert.equal(stepsToUndo(game, 'w'), 0);
  play(game, 'e2e4');
  assert.equal(stepsToUndo(game, 'w'), 1, 'before the reply');
  assert.equal(stepsToUndo(game, 'b'), 0, 'Black has not moved yet');
  play(game, 'e7e5');
  assert.equal(stepsToUndo(game, 'w'), 2);
  assert.equal(stepsToUndo(game, 'b'), 1);
});
