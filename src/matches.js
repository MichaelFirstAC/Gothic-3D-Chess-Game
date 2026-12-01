// Past matches, kept in the browser so that any of them can be gone over again.
// Pure: the list is handed in and handed back.
import { Game } from './engine.js';
import { unpackGame } from './savedGame.js';

export const MATCHES_KEY = 'gothic-matches';
export const MATCH_LIMIT = 200; // the oldest are let go after this many

const NAMES = { w: 'White', b: 'Black' };

// kind: 'two' (one screen), 'computer' or 'online'. `side` is the colour of the
// person at this screen, where there is one, and `level` the computer's.
export function makeMatch(game, {
  id, date, kind, side = null, level = null, names = null, clock = null, packed,
}) {
  return { id, date, kind, side, level, names, clock, ...packed(game) };
}

const isMatch = (match) => typeof match?.id === 'string' && Number.isFinite(match.date)
  && ['two', 'computer', 'online', 'imported'].includes(match.kind) && Array.isArray(match.moves);

export const readMatches = (saved) => (Array.isArray(saved) ? saved.filter(isMatch) : []);

// The list with `match` in it, newest first. A match already there (taken back
// and finished again) is replaced where it stands.
export function addMatch(list, match) {
  const kept = readMatches(list);
  const at = kept.findIndex((old) => old.id === match.id);
  if (at >= 0) return kept.map((old, i) => (i === at ? { ...match, date: old.date } : old));
  return [match, ...kept].slice(0, MATCH_LIMIT);
}

export const removeMatch = (list, id) => readMatches(list).filter((match) => match.id !== id);

// Who played, as { w, b }. `levelName` is the computer level's name, and
// `match.names` holds nicknames, or the names a game came with.
export function playersOf(match, levelName = '') {
  if (match.kind === 'imported') return { w: match.names?.w || NAMES.w, b: match.names?.b || NAMES.b };
  const players = { ...NAMES };
  if (!match.side) return players;
  const rival = match.side === 'w' ? 'b' : 'w';
  if (match.kind === 'computer') return { [match.side]: 'You', [rival]: `${levelName} computer` };
  if (match.kind === 'online') {
    return { [match.side]: 'You', [rival]: match.names?.[rival] || 'Online opponent' };
  }
  return players;
}

// How it ended, in a few words.
export function outcomeText(match) {
  const { result, side, kind } = match;
  if (!result) return 'Unfinished';
  let who = result.winner ? `${NAMES[result.winner]} won` : 'Draw';
  if (result.winner && side && ['computer', 'online'].includes(kind)) who = result.winner === side ? 'You won' : 'You lost';
  return `${who} by ${result.reason}`.replace('Draw by', 'Draw by');
}

// { start, history, finalState, result }, or null if it cannot be played through.
export function replayMatch(match) {
  const found = unpackGame(match);
  if (!found) return null;
  const { game } = found;
  const start = game.history[0]?.state ?? new Game().state;
  // A game left unfinished has no result, whatever the moves might suggest.
  return { start, history: game.history, finalState: game.state, result: game.result };
}
