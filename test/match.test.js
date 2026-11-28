import { test } from 'node:test';
import assert from 'node:assert/strict';
import { uciToMove } from '../src/engine.js';
import { compare, createMatch, replay } from '../src/online/match.js';

// What the server would send White.
const state = (moves = [], extra = {}) => ({
  code: 'ABCDEF', you: 'w', round: 1, status: extra.result ? 'over' : 'playing', moves,
  result: null, drawOffer: null, rematch: [], opponent: 'here', claimIn: null, ...extra,
});

function setup() {
  const calls = [];
  const match = createMatch({
    show: (game, { newRound }) => calls.push(newRound ? 'new' : 'rebuild'),
    animate: async () => calls.push('animate'),
    ended: () => calls.push('ended'),
    changed: () => {},
  });
  // Makes a move here first, as the page does.
  const play = (uci) => {
    const found = uciToMove(match.game.state, uci, match.game.moves);
    match.game.play(found.from, found.to, found.promotion);
    match.sent();
  };
  return { match, calls, play };
}

test('the server\'s moves are compared with the ones held here', () => {
  const game = replay(['e2e4', 'e7e5']);
  assert.equal(compare(game, ['e2e4', 'e7e5']), 'same');
  assert.equal(compare(game, ['e2e4', 'e7e5', 'g1f3']), 'advance');
  assert.equal(compare(game, ['e2e4']), 'behind');
  assert.equal(compare(game, ['d2d4', 'e7e5']), 'differs');
  assert.equal(compare(game, []), 'differs');
  assert.throws(() => replay(['e2e5']), /not legal/);
});

test('your own move is not played twice, and theirs is shown moving', async () => {
  const { match, calls, play } = setup();
  await match.receive(state());
  assert.ok(match.canMove());
  play('e2e4');
  assert.ok(!match.canMove(), 'not while it is being sent');
  // Word from before the server had the move changes nothing.
  await match.receive(state([], { opponent: 'away' }));
  assert.equal(match.game.history.length, 1);
  await match.receive(state(['e2e4']));
  assert.ok(!match.canMove(), 'it is Black\'s turn');
  await match.receive(state(['e2e4', 'e7e5']));
  assert.deepEqual(calls, ['new', 'animate']);
  assert.ok(match.canMove());
});

test('missing more than one move redraws the board', async () => {
  const { match, calls } = setup();
  await match.receive(state());
  await match.receive(state(['e2e4', 'e7e5']));
  assert.deepEqual(calls, ['new', 'rebuild']);
  assert.equal(match.game.history.length, 2);
});

test('a refused move is taken back, even if the game ended meanwhile', async () => {
  const { match, calls, play } = setup();
  await match.receive(state());
  play('e2e4');
  const result = { winner: 'w', reason: 'resignation' };
  await match.receive(state([], { result }));
  assert.equal(match.game.history.length, 0);
  assert.deepEqual(match.game.result, result);
  assert.deepEqual(calls, ['new', 'rebuild', 'ended']);
  await match.refused();
  assert.deepEqual(match.game.result, result, 'the refusal changes nothing more');
  assert.deepEqual(calls, ['new', 'rebuild', 'ended', 'rebuild']);
});

test('the end is announced once a round, and a rematch starts afresh', async () => {
  const { match, calls } = setup();
  await match.receive(state());
  const result = { winner: null, reason: 'mutual agreement' };
  await match.receive(state([], { result }));
  await match.receive(state([], { result, rematch: ['b'] }));
  assert.ok(!match.canMove());
  await match.receive(state([], { round: 2, you: 'b' }));
  assert.deepEqual(calls, ['new', 'ended', 'new']);
  assert.equal(match.game.result, null);
  assert.ok(!match.canMove(), 'now Black, who moves second');
});
