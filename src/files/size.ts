export interface Size {
  width: number;
  height: number;
}

/** US Letter: what a page is taken for until it says its size. */
export const LETTER: Size = { width: 612, height: 792 };

/** As wide as a page is easy to read, on a window with more room than that. */
const TALL = 900;
const WIDE = 1300;

export const ZOOMS = [0.5, 0.75, 1, 1.5, 2, 3, 4] as const;

/** How big a page or photo is shown. At 1 it fits across, without blowing up a small one. */
export function shownSize(own: Size, turn: number, room: number, zoom: number): Size {
  const [width, height] = turn % 180 ? [own.height, own.width] : [own.width, own.height];
  const across = Math.max(1, Math.min(room, width > height ? WIDE : TALL, width * 2)) * zoom;
  return { width: Math.round(across), height: Math.max(1, Math.round((across * height) / width)) };
}

/** Phones refuse a canvas over some 16 million dots, and show nothing. */
const DOTS = 16_000_000;
export const sharpness = ({ width, height }: Size, screen: number) =>
  Math.min(Math.max(screen, 1), Math.sqrt(DOTS / (width * height)));
