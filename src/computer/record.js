// Wins, losses and draws against the computer at each level. Games in which a
// hint or a take-back was used are counted apart.
import { LEVELS } from './levels.js';

export const RECORD_KEY = 'gothic-record';
const OUTCOMES = ['win', 'loss', 'draw'];
const none = () => ({ win: 0, loss: 0, draw: 0 });
const count = (value) => (Number.isInteger(value) && value > 0 ? value : 0);

// Whatever was kept, made into a whole record.
export function readRecord(saved) {
  return Object.fromEntries(LEVELS.map(({ id }) => [id, Object.fromEntries(['clean', 'helped'].map((kind) => [
    kind, Object.fromEntries(OUTCOMES.map((o) => [o, count(saved?.[id]?.[kind]?.[o])])),
  ]))]));
}

export const outcomeFor = (result, human) => {
  if (!result.winner) return 'draw';
  return result.winner === human ? 'win' : 'loss';
};

export function addGame(record, { level, outcome, helped }) {
  const next = readRecord(record);
  if (next[level]) next[level][helped ? 'helped' : 'clean'][outcome] += 1;
  return next;
}

export const emptyRecord = () => Object.fromEntries(LEVELS.map(({ id }) => [id, { clean: none(), helped: none() }]));
