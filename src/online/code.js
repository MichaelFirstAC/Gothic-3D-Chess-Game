// Room codes, as both the server and the page understand them.

// No 0, O, 1, I or L: they are too easily mistaken for one another.
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 6;

// A code as typed or pasted: any case, with spaces or dashes.
export const cleanCode = (text) => String(text ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);
