import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, parsePgn, uciToMove } from '../src/engine.js';
import { OPENINGS, openingOf } from '../src/openings.js';
import { matchToPgn, pgnToMatch, splitPgn } from '../src/pgn.js';
import { makeMatch, outcomeText, playersOf, readMatches, replayMatch } from '../src/matches.js';
import { packGame } from '../src/savedGame.js';
import { NAME_MAX, checkName } from '../src/online/names.js';
import { createRoomHub } from '../server/rooms.js';
import { BOARD_SETS, PIECE_SETS, frameDue, readSettings } from '../src/looks.js';
import { createMaterials, dressPieces } from '../src/pieces.js';
import { createQualityGovernor } from '../src/quality.js';

const game = (moves) => parsePgn(moves).game;
const play = (g, ...moves) => {
  for (const uci of moves) {
    const move = uciToMove(g.state, uci, g.moves);
    assert.ok(g.play(move.from, move.to, move.promotion), uci);
  }
  return g;
};

// ------------------------------------------------ openings

test('every opening in the list is made of legal moves and ends somewhere of its own', () => {
  const ends = new Map();
  for (const [name, line] of OPENINGS) {
    const { history, state } = game(line);
    assert.equal(history.length, line.split(' ').length, name);
    const key = state.board.join() + state.turn;
    // Two ways to the same position must not carry different names.
    if (ends.has(key)) assert.equal(ends.get(key), name, line);
    ends.set(key, name);
    assert.equal(openingOf(history), name, line);
  }
  assert.ok(OPENINGS.length > 130);
});

test('a game keeps the last opening it passed through, by whatever order of moves', () => {
  assert.equal(openingOf(game('e4 c5').history), 'Sicilian Defence');
  assert.equal(openingOf(game('e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 h3 h6 Na3').history), 'Ruy Lopez: Morphy Defence');
  assert.equal(openingOf(game('c4 Nf6 d4 e6 Nc3 Bb4').history), 'Nimzo-Indian Defence');
  assert.equal(openingOf([]), '');
  assert.equal(openingOf(game('h3').history), '');
  const setUp = game('[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1"]\n\ne4').history;
  assert.equal(openingOf(setUp), '', 'not from a set position');
});

// ------------------------------------------------ PGN

const sample = () => {
  const g = play(new Game(), 'f2f3', 'e7e5', 'g2g4', 'd8h4');
  return makeMatch(g, {
    id: 'abc-1', date: Date.parse('2026-12-01T10:00:00'), kind: 'online', side: 'b',
    names: { w: 'Rook "R" \\ Ann', b: '' }, clock: '5+3', packed: packGame,
  });
};

test('a match goes out as PGN that other programs can read', () => {
  const match = sample();
  const pgn = matchToPgn(match, playersOf(match));
  assert.match(pgn, /^\[Event "Gothic Chess"\]\n/);
  assert.match(pgn, /\[Date "2026\.12\.01"\]/);
  assert.match(pgn, /\[White "Rook \\"R\\" \\\\ Ann"\]/);
  assert.match(pgn, /\[Result "0-1"\]/);
  assert.match(pgn, /\[TimeControl "300\+3"\]/);
  assert.match(pgn, /\n\n1\. f3 e5 2\. g4 Qh4# 0-1\n$/);
  const { headers, game: back } = parsePgn(pgn);
  assert.equal(headers.White, 'Rook "R" \\ Ann');
  assert.equal(back.history.length, 4);
});

test('long games are wrapped, and an unfinished one is marked so', () => {
  const g = new Game();
  // Short of the fifth repetition, which would end the game.
  for (let i = 0; i < 7; i++) play(g, ...(i % 2 ? ['f3g1', 'f6g8'] : ['g1f3', 'g8f6']));
  g.result = null;
  const match = makeMatch(play(new Game(), 'e2e4'), { id: 'u', date: 1, kind: 'two', packed: packGame });
  assert.match(matchToPgn(match, playersOf(match)), /\[Result "\*"\]/);
  const long = makeMatch(g, { id: 'long', date: 1, kind: 'two', packed: packGame });
  const body = matchToPgn(long, playersOf(long)).split('\n\n')[1];
  assert.ok(body.split('\n').length > 1);
  assert.ok(body.split('\n').every((line) => line.length < 80));
});

test('a file of games comes back as the matches it was made from', () => {
  const first = sample();
  const second = makeMatch(play(new Game(), 'e2e4', 'c7c5'), { id: 'two-2', date: 77, kind: 'two', packed: packGame });
  const file = [first, second].map((m) => matchToPgn(m, playersOf(m))).join('\n');
  const parts = splitPgn(`﻿${file.replace(/\n/g, '\r\n')}`);
  assert.equal(parts.length, 2);
  const back = parts.map((part) => pgnToMatch(part, { id: 'new', date: 5 }));
  assert.deepEqual(back.map((m) => [m.id, m.kind, m.side, m.date, m.moves]),
    [first, second].map((m) => [m.id, m.kind, m.side, m.date, m.moves]));
  assert.deepEqual(back[0].result, first.result);
  assert.equal(back[0].clock, '5+3');
  assert.equal(back[1].result, null);
  assert.equal(readMatches(back).length, 2);
  assert.ok(replayMatch(back[0]));
});

test('a game from elsewhere is kept under its players\' names', () => {
  const match = pgnToMatch('[White "Anna"]\n[Black "Ben"]\n[Result "1-0"]\n[Date "1999.01.20"]\n\n1. e4 {hi} e5 (1... c5) 2. Nf3 1-0', { id: 'x', date: 5 });
  assert.equal(match.kind, 'imported');
  assert.deepEqual(playersOf(match), { w: 'Anna', b: 'Ben' });
  assert.equal(outcomeText(match), 'White won by the recorded result');
  assert.equal(match.date, Date.parse('1999-01-20'));
  assert.equal(match.id, 'x');
  for (const bad of ['nonsense', '1. e5', '[Result "*"]\n\n*']) assert.throws(() => pgnToMatch(bad, { id: 'y', date: 1 }), bad);
  // A hostile id or kind is not taken on trust.
  const odd = pgnToMatch('[GothicId "<img>"]\n[GothicKind "admin"]\n[GothicSide "z"]\n\n1. e4 *', { id: 'safe', date: 1 });
  assert.deepEqual([odd.id, odd.kind, odd.side], ['safe', 'imported', null]);
});

// ------------------------------------------------ nicknames

test('ordinary names are allowed, tidied', () => {
  for (const name of ['Bob', 'Ana_Marie', 'knight-42', 'José', 'Дмитрий', 'さくら', 'Grape', 'Peacock', 'Scunthorpe Fan', 'Dickens', 'Modest']) {
    assert.deepEqual(checkName(name), { name }, name);
  }
  assert.deepEqual(checkName('  Ann   Lee  '), { name: 'Ann Lee' });
  assert.deepEqual(checkName(''), { name: '' });
  assert.deepEqual(checkName(undefined), { name: '' });
});

test('names that are too long, odd, offensive or posing as the game are refused', () => {
  const bad = ['x', 'a'.repeat(NAME_MAX + 1), '<b>hi</b>', 'visit.site.com', '____', 'a‮b', 5, {},
    'Admin', 'computer', 'Fuck', 'fuuuck', 'f u c k', 'sh1t', 'B1TCH', 'xx_nigger_xx', 'rape', 'KKK'];
  for (const name of bad) assert.ok(checkName(name).error, JSON.stringify(name));
});

test('the server checks names itself and tells everyone who is playing', () => {
  const hub = createRoomHub();
  assert.throws(() => hub.create('w', { name: 'admin' }), (e) => e.code === 'bad_name');
  assert.equal(hub.size, 0);
  const host = hub.create('w', { name: '  Ann ', listed: true });
  const seen = [];
  hub.connect(host.code, host.token, (s) => seen.push(s));
  assert.deepEqual(hub.lobby()[0].names, { w: 'Ann', b: '' });
  assert.throws(() => hub.join(host.code, { name: '<x>' }), (e) => e.code === 'bad_name');
  const guest = hub.join(host.code, { name: 'Ben' });
  assert.deepEqual(seen.at(-1).names, { w: 'Ann', b: 'Ben' });
  hub.act(host.code, host.token, 'resign');
  hub.act(host.code, host.token, 'rematch');
  hub.act(guest.code, guest.token, 'rematch');
  assert.deepEqual(seen.at(-1).names, { w: 'Ben', b: 'Ann' }, 'names go with the players');
});

// ------------------------------------------------ looks and graphics

test('kept settings are made whole, and anything unknown falls back', () => {
  assert.deepEqual(readSettings(null), { quality: 'auto', saver: false, pieces: 'ivory', board: 'oxblood' });
  const chosen = { quality: 'low', saver: true, pieces: 'blood', board: 'moonlit' };
  assert.deepEqual(readSettings(chosen), chosen);
  assert.deepEqual(readSettings({ quality: 'ultra', saver: 'yes', pieces: 7, board: 'x' }), readSettings(null));
});

test('in every set of pieces the two sides stay plainly light and dark', () => {
  const light = (hex) => 0.2126 * (hex >> 16) + 0.7152 * ((hex >> 8) & 255) + 0.0722 * (hex & 255);
  for (const set of PIECE_SETS) {
    assert.ok(light(set.w.body) - light(set.b.body) > 140, set.name);
    assert.deepEqual(Object.keys(set.w), Object.keys(set.b));
  }
  for (const set of BOARD_SETS) assert.ok(light(parseInt(set.light[0].slice(1), 16)) - light(parseInt(set.dark[0].slice(1), 16)) > 90, set.name);
});

test('changing the look recolours the shared materials of both sides', () => {
  const materials = createMaterials();
  dressPieces(materials, PIECE_SETS[2]);
  assert.equal(materials.w.body.color.getHex(), PIECE_SETS[2].w.body);
  assert.equal(materials.b.trim.color.getHex(), PIECE_SETS[2].b.trim);
  assert.equal(materials.w.body.userData.finish.uVein.value.getHex(), PIECE_SETS[2].w.vein);
  dressPieces(materials, PIECE_SETS[0]);
  assert.deepEqual(
    [materials.w.body.color.getHex(), materials.b.glow.emissive.getHex()],
    [createMaterials().w.body.color.getHex(), createMaterials().b.glow.emissive.getHex()],
  );
});

test('the battery saver holds frames to thirty a second, and stops measuring', () => {
  assert.ok(frameDue(16, 0, false));
  assert.ok(!frameDue(16, 0, true));
  assert.ok(frameDue(33.3, 0, true));
  const levels = [];
  const quality = createQualityGovernor((level) => levels.push(level), { warmup: 0, sample: 3 });
  quality.cap(true);
  for (let i = 0; i < 20; i++) quality.frame(33);
  assert.equal(quality.level, 0, 'slow frames on purpose step nothing down');
  quality.cap(false);
  for (let i = 0; i < 3; i++) quality.frame(33);
  assert.equal(quality.level, 1);
  quality.choose('low');
  assert.equal(quality.level, 3);
  quality.choose('high');
  for (let i = 0; i < 20; i++) quality.frame(100);
  assert.equal(quality.level, 0, 'a chosen level stays');
  assert.ok(quality.settled);
  quality.choose('auto');
  for (let i = 0; i < 3; i++) quality.frame(100);
  assert.equal(quality.level, 1);
});
