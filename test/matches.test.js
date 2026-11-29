import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, uciToMove } from '../src/engine.js';
import { packGame } from '../src/savedGame.js';
import {
  MATCH_LIMIT, addMatch, makeMatch, outcomeText, playersOf, readMatches, removeMatch, replayMatch,
} from '../src/matches.js';
import { studyOfGame, endOfLine, lineTo } from '../src/analysis/study.js';

const play = (game, ...moves) => {
  for (const uci of moves) {
    const move = uciToMove(game.state, uci, game.moves);
    assert.ok(game.play(move.from, move.to, move.promotion), uci);
  }
  return game;
};
const kept = (value) => JSON.parse(JSON.stringify(value));
const match = (id, extra = {}) => kept(makeMatch(play(new Game(), 'e2e4', 'e7e5'), {
  id, date: 5, kind: 'two', packed: packGame, ...extra,
}));

test('a match comes back ready to review or analyse', () => {
  const game = play(new Game(), 'f2f3', 'e7e5', 'g2g4', 'd8h4');
  const saved = kept(makeMatch(game, { id: 'a', date: 1, kind: 'computer', side: 'b', level: 'club', packed: packGame }));
  const back = replayMatch(saved);
  assert.deepEqual(back.history.map((e) => e.san), ['f3', 'e5', 'g4', 'Qh4#']);
  assert.deepEqual(back.result, { winner: 'b', reason: 'checkmate' });
  const study = studyOfGame(back);
  assert.equal(lineTo(endOfLine(study)).length, 4);
});

test('the newest comes first, a replayed ending replaces its match, and old ones go', () => {
  let list = addMatch(null, match('a'));
  list = addMatch(list, match('b'));
  assert.deepEqual(list.map((m) => m.id), ['b', 'a']);
  list = addMatch(list, { ...match('a'), date: 99, result: { winner: 'w', reason: 'resignation' } });
  assert.deepEqual(list.map((m) => [m.id, m.date]), [['b', 5], ['a', 5]]);
  assert.equal(list[1].result.reason, 'resignation');
  for (let i = 0; i < MATCH_LIMIT + 10; i++) list = addMatch(list, match(`n${i}`));
  assert.equal(list.length, MATCH_LIMIT);
  assert.equal(removeMatch(list, list[0].id).length, MATCH_LIMIT - 1);
});

test('anything in storage that is not a match is passed over', () => {
  assert.deepEqual(readMatches('nonsense'), []);
  assert.deepEqual(readMatches([null, 3, { id: 'x' }, match('ok')]).map((m) => m.id), ['ok']);
  assert.equal(replayMatch({ ...match('bad'), moves: ['e2e5'] }), null);
});

test('players and endings are told from your side', () => {
  const computer = { kind: 'computer', side: 'b', result: { winner: 'b', reason: 'checkmate' } };
  assert.deepEqual(playersOf(computer, 'Club'), { w: 'Club computer', b: 'You' });
  assert.equal(outcomeText(computer), 'You won by checkmate');
  assert.equal(outcomeText({ ...computer, result: { winner: 'w', reason: 'time' } }), 'You lost by time');
  assert.deepEqual(playersOf({ kind: 'two', side: null }), { w: 'White', b: 'Black' });
  assert.equal(outcomeText({ kind: 'two', result: { winner: 'w', reason: 'resignation' } }), 'White won by resignation');
  assert.equal(outcomeText({ kind: 'online', side: 'w', result: { winner: null, reason: 'stalemate' } }), 'Draw by stalemate');
  assert.equal(outcomeText({ kind: 'two', result: null }), 'Unfinished');
});
