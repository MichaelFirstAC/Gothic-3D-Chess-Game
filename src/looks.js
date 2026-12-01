// The looks to choose from, and the graphics settings. Data and storage only.
// Each side stays plainly light or dark in every set, so that "White" and
// "Black" still make sense.
import { load, save } from './storage.js';

export const SETTINGS_KEY = 'gothic-graphics';

// For each side: the stone (body, and in it cloud, vein, gilt threads, the faint
// light on its edges and how strong the veins are), the metal trim, the glow of
// the windows and the colour inside them.
export const PIECE_SETS = [
  {
    id: 'ivory', name: 'Ivory and obsidian',
    w: { body: 0xdcd2bf, cloud: 0xbdb2a4, vein: 0x655862, gilt: 0xab8a4a, rim: 0x2a1d10, strength: 0.5, trim: 0xa8864a, glow: 0xffa42e, inside: 0x241c14 },
    b: { body: 0x1a171d, cloud: 0x29242f, vein: 0x655d6c, gilt: 0x8f7442, rim: 0x35285a, strength: 0.44, trim: 0x74121f, glow: 0xff1a1a, inside: 0x050406 },
  },
  {
    id: 'bone', name: 'Old bone and ebony',
    w: { body: 0xd6c39a, cloud: 0xa88f68, vein: 0x4a3520, gilt: 0x6d5530, rim: 0x2a1c0a, strength: 0.7, trim: 0x6f4e2c, glow: 0xffc15a, inside: 0x1d140b },
    b: { body: 0x1f130d, cloud: 0x3a2417, vein: 0x7a5436, gilt: 0x9a7a44, rim: 0x4a2a14, strength: 0.5, trim: 0x8a6a3a, glow: 0xff7a1a, inside: 0x080402 },
  },
  {
    id: 'blood', name: 'Blood marble',
    w: { body: 0xe3d2cd, cloud: 0xcaa49f, vein: 0x8c1521, gilt: 0xb08a52, rim: 0x3a0f12, strength: 0.78, trim: 0xb79a6a, glow: 0xff5a3c, inside: 0x2a0c0c },
    b: { body: 0x3a070c, cloud: 0x5d0f17, vein: 0x0c0204, gilt: 0xc79a55, rim: 0x6a1520, strength: 0.8, trim: 0x17090b, glow: 0xff2a14, inside: 0x080102 },
  },
  {
    id: 'moonstone', name: 'Moonstone and iron',
    w: { body: 0xc9d6e4, cloud: 0x9fb3cc, vein: 0x4a6288, gilt: 0xdfe8f2, rim: 0x14233a, strength: 0.55, trim: 0xb9c2cc, glow: 0x7fd4ff, inside: 0x101a28 },
    b: { body: 0x161c24, cloud: 0x273140, vein: 0x5a6d86, gilt: 0x7c8ea6, rim: 0x1f4a6a, strength: 0.5, trim: 0x3d4652, glow: 0x2a9dff, inside: 0x03060a },
  },
];

// The marble of the squares: [ground, veins] for the light and the dark.
export const BOARD_SETS = [
  { id: 'oxblood', name: 'Ivory and oxblood', light: ['#a99d8a', '#4f4338'], dark: ['#2b151b', '#9b6a63'] },
  { id: 'ebony', name: 'Bone and ebony', light: ['#a8946c', '#4d3a1f'], dark: ['#1c130c', '#7d5f3c'] },
  { id: 'blood', name: 'Blood marble', light: ['#b49c97', '#7a1620'], dark: ['#42090f', '#0d0203'] },
  { id: 'verdigris', name: 'Verdigris', light: ['#9fa592', '#3f4c3c'], dark: ['#0f2a25', '#5f9a86'] },
  { id: 'moonlit', name: 'Moonlit', light: ['#97a3b5', '#3a4a66'], dark: ['#131a2c', '#6c80a8'] },
];

export const QUALITIES = [
  { id: 'auto', name: 'Automatic' },
  { id: 'high', name: 'High' },
  { id: 'low', name: 'Low (faster)' },
];

export const SAVER_FPS = 30;

const pick = (list, id) => (list.some((item) => item.id === id) ? id : list[0].id);

// Whatever was kept, made whole.
export function readSettings(saved) {
  return {
    quality: pick(QUALITIES, saved?.quality),
    saver: saved?.saver === true,
    pieces: pick(PIECE_SETS, saved?.pieces),
    board: pick(BOARD_SETS, saved?.board),
  };
}

export const loadSettings = () => readSettings(load(SETTINGS_KEY));
export const saveSettings = (settings) => save(SETTINGS_KEY, settings);

// Whether a frame is due, `now` and `last` in milliseconds. The battery saver
// draws no more than SAVER_FPS a second; the slack allows for uneven timing.
export const frameDue = (now, last, saver) => !saver || now - last >= 1000 / SAVER_FPS - 4;
