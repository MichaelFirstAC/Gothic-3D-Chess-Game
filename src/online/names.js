// Nicknames for online play: what is allowed. Shared by the server, which has
// the last word, and the page. The filter is a basic one. It catches common
// abuse and plain respellings, and a determined person will get past it.

export const NAME_MIN = 2;
export const NAME_MAX = 16;

// Refused wherever they appear.
const ANYWHERE = ['fuck', 'nigger', 'nigga', 'faggot', 'motherfucker', 'bitch', 'asshole', 'retard', 'hitler', 'whore'];
// Refused only as whole words, as they turn up inside innocent ones.
const WHOLE = ['shit', 'cunt', 'rape', 'rapist', 'nazi', 'kkk', 'slut', 'porn', 'penis', 'vagina', 'dick', 'cock', 'fag'];
// Names that could pass for the game itself.
const RESERVED = ['admin', 'administrator', 'moderator', 'mod', 'system', 'server', 'computer', 'you', 'white', 'black', 'online opponent', 'gothic chess', 'stockfish'];

const LOOKALIKES = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b' };
// Each letter may be repeated: "fuuuck" is still the word.
const stretched = (word) => [...word].map((letter) => `${letter}+`).join('');

function offensive(name) {
  const plain = name.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[013457 8]/g, (c) => LOOKALIKES[c] ?? c);
  const joined = plain.replace(/[ _-]/g, '');
  if (ANYWHERE.some((word) => new RegExp(stretched(word)).test(joined))) return true;
  const words = [...plain.split(/[ _-]+/), joined];
  return WHOLE.some((word) => {
    const whole = new RegExp(`^${stretched(word)}s*$`);
    return words.some((w) => whole.test(w));
  });
}

// { name } (empty if none was given) or { error } saying what is wrong.
export function checkName(raw) {
  if (raw === undefined || raw === null) return { name: '' };
  if (typeof raw !== 'string') return { error: 'That name cannot be read.' };
  const name = raw.normalize('NFKC').replace(/\s+/g, ' ').trim();
  if (!name) return { name: '' };
  const length = [...name].length;
  if (length < NAME_MIN || length > NAME_MAX) return { error: `A name has ${NAME_MIN} to ${NAME_MAX} characters.` };
  if (!/^[\p{L}\p{M}\p{N} _-]+$/u.test(name) || !/[\p{L}\p{N}]/u.test(name)) {
    return { error: 'A name may hold letters, numbers, spaces, - and _.' };
  }
  if (RESERVED.includes(name.toLowerCase()) || offensive(name)) return { error: 'Please choose another name.' };
  return { name };
}
