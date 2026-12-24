import type { Tone } from "../trips/model.js";

// What the app asks of a map. MapLibre is the first to answer it (maplibre.ts); another
// provider is one more file with a `mount`. It is not a designated extension interface yet.

export interface Point {
  lat: number;
  lng: number;
}
export interface TruckPin extends Point {
  id: string;
  label: string;
  /** What a screen reader says for it. */
  description: string;
  tone: Tone;
  /** Its last position is too old to go by. */
  old: boolean;
  chosen: boolean;
}
export interface Line {
  points: Point[];
  /** `later` is a trip planned after the one being looked at. */
  kind: "driven" | "ahead" | "later";
  /** Drawn from place to place because the road isn't known. */
  straight: boolean;
}
export interface Place extends Point {
  name: string;
}
export interface Scene {
  trucks: TruckPin[];
  lines: Line[];
  places: Place[];
  /** Who is to be named for the lines, parts apart by " | ". The background's own credit is the map's. */
  credit?: string | null;
}

/** `loading` and `partial` are said only of photos, which a slow service can take half a minute over. */
export type Background = "there" | "loading" | "partial" | "missing";

export interface MapOptions {
  style: { light: string; dark: string; aerial?: string | undefined };
  dark: boolean;
  /** Whether photos from the air are the background. */
  aerial: boolean;
  /** Set for a small picture of a trip: nothing to press or drag. */
  still?: boolean;
  onTruck?: (id: string) => void;
  /** Somebody panned or zoomed. */
  onMoved?: () => void;
  /** How the background is getting on. Without one, what was put on the map still shows. */
  onBackground: (state: Background) => void;
}

export interface MapView {
  draw(scene: Scene): void;
  /** Moves so that every point shows, clear of what covers the map's top and bottom. One point is shown at a zoom that still names the towns round it, and none closer than `closest`. */
  fit(points: Point[], covered: { top: number; bottom: number }, closest: number): void;
  /** Called whenever the page's colors change, also when only the company's do. */
  setDark(dark: boolean): void;
  setAerial(aerial: boolean): void;
  destroy(): void;
}

export interface MapProvider {
  mount(element: HTMLElement, options: MapOptions): MapView;
}

/** The provider this install uses, with its code read only when a map is first shown. */
export const loadProvider = async (): Promise<MapProvider> => (await import("./maplibre.js")).default;
