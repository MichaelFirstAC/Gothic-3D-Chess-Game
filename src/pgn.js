// Matches as PGN, the usual text format for chess games: to copy, to keep as a
// file, and to bring back. Extra tags beginning "Gothic" keep what PGN has no
// place for, so that a saved file restores the list as it was.
import { START_FEN, moveToUci, parsePgn, toFen } from './engine.js';
import { CLOCKS } from './clock.js';
import { openingOf } from './openings.js';
import { replayMatch } from './matches.js';

export const MAX_PGN_BYTES = 2 * 1024 * 1024;
const WIDTH = 79; // PGN keeps lines under eighty characters
const RESULTS = { w: '1-0', b: '0-1', null: '1/2-1/2' };
const KINDS = ['two', 'computer', 'online', 'imported'];

const escape = (value) => String(value).replace(/[\r\n]+/g, ' ').replace(/\\/g, '\\\\').replace(/"/g, '\\"');

function movetext(history, result) {
  const words = [];
  history.forEach(({ state, san }, i) => {
    if (state.turn === 'w') words.push(`${state.fullmove}.`);
    else if (!i) words.push(`${state.fullmove}...`);
    words.push(san);
  });
  words.push(result);
  const lines = [''];
  for (const word of words) {
    const line = lines.at(-1);
    if (line && line.length + word.length + 1 > WIDTH) lines.push(word);
    else lines[lines.length - 1] = line ? `${line} ${word}` : word;
  }
  return lines.join('\n');
}

const day = (date) => {
  const d = new Date(date);
  const two = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${two(d.getMonth() + 1)}.${two(d.getDate())}`;
};

// One match as PGN. `players` is { w, b }. Returns '' if it cannot be replayed.
export function matchToPgn(match, players) {
  const played = replayMatch(match);
  if (!played) return '';
  const result = played.result ? RESULTS[played.result.winner] : '*';
  const clock = CLOCKS.find((c) => c.id === match.clock && c.base);
  const opening = openingOf(played.history);
  const tags = {
    Event: 'Gothic Chess', Site: 'Gothic Chess', Date: day(match.date), Round: '-',
    White: players.w, Black: players.b, Result: result,
  };
  if (opening) tags.Opening = opening;
  if (clock) tags.TimeControl = clock.step ? `${clock.base}+${clock.step}` : `${clock.base}`;
  if (played.result) tags.Termination = played.result.reason;
  const start = toFen(played.start);
  if (start !== START_FEN) Object.assign(tags, { SetUp: '1', FEN: start });
  Object.assign(tags, { GothicId: match.id, GothicDate: match.date, GothicKind: match.kind });
  for (const [tag, value] of [['GothicSide', match.side], ['GothicLevel', match.level], ['GothicClock', match.clock]]) {
    if (value) tags[tag] = value;
  }
  const head = Object.entries(tags).map(([tag, value]) => `[${tag} "${escape(value)}"]`).join('\n');
  return `${head}\n\n${movetext(played.history, result)}\n`;
}

// A file may hold many games. Each begins with a tag after some moves.
export function splitPgn(text) {
  const games = [];
  let lines = [];
  let moves = false;
  for (const line of text.replace(/^﻿/, '').split(/\r?\n/)) {
    const tag = /^\s*\[\w+\s+"/.test(line);
    if (tag && moves) {
      games.push(lines.join('\n'));
      lines = [];
      moves = false;
    } else if (!tag && line.trim()) moves = true;
    lines.push(line);
  }
  if (lines.join('').trim()) games.push(lines.join('\n'));
  return games;
}

const short = (value, fallback) => (typeof value === 'string' && value.trim() && value !== '?'
  ? value.trim().slice(0, 40) : fallback);

// A match from one game's PGN, whether made here or elsewhere. `id` and `date`
// are used where the file gives none. Throws if the game cannot be read.
export function pgnToMatch(text, { id, date }) {
  const { headers, game } = parsePgn(text);
  if (!game.history.length) throw new Error('A game with no moves.');
  // The list keeps games from the usual start only.
  if (toFen(game.history[0].state) !== START_FEN) throw new Error('A game from a set position.');
  const own = KINDS.includes(headers.GothicKind) && headers.GothicKind !== 'imported';
  const kind = own ? headers.GothicKind : 'imported';
  let result = headers.Result === '*' ? null : game.result;
  if (result && headers.Termination) result = { winner: result.winner, reason: short(headers.Termination, result.reason) };
  const recorded = /^\d{4}\.\d{2}\.\d{2}$/.test(headers.Date ?? '') ? Date.parse(headers.Date.replaceAll('.', '-')) : NaN;
  return {
    id: /^[\w-]{1,60}$/.test(headers.GothicId ?? '') ? headers.GothicId : id,
    date: Number(headers.GothicDate) || recorded || date,
    kind,
    side: ['w', 'b'].includes(headers.GothicSide) ? headers.GothicSide : null,
    level: short(headers.GothicLevel, null),
    clock: short(headers.GothicClock, null),
    names: { w: short(headers.White, 'White'), b: short(headers.Black, 'Black') },
    version: 1,
    moves: game.history.map((entry) => moveToUci(entry.move)),
    result,
  };
}
