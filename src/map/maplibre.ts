import "maplibre-gl/dist/maplibre-gl.css";
import {
  type GeoJSONSource,
  type LineLayerSpecification,
  LngLatBounds,
  Map as MapLibre,
  Marker,
  NavigationControl,
  setWorkerUrl,
} from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import type { MapOptions, MapProvider, MapView, Scene } from "./provider.js";

setWorkerUrl(workerUrl);

const color = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const EMPTY = { version: 8 as const, sources: {}, layers: [] };
/** The middle of the lower 48, until there is a truck to look at. */
const START = { center: [-96, 38] as [number, number], zoom: 3.4 };

/** Where the credits of those who found a route lead. */
const SITES = [
  ["openrouteservice.org", "https://openrouteservice.org/"],
  ["OpenStreetMap", "https://www.openstreetmap.org/copyright"],
] as const;

function mount(element: HTMLElement, options: MapOptions): MapView {
  const still = options.still ?? false;
  let { dark, aerial } = options;
  let scene: Scene = { trucks: [], lines: [], places: [] };
  /** Whether the style is in place. Its tiles may still be on their way, and lines needn't wait for them. */
  let ready = false;
  let gone = false;
  const map = new MapLibre({
    container: element,
    style: EMPTY,
    ...START,
    interactive: !still,
    attributionControl: { compact: false },
    dragRotate: false,
    pitchWithRotate: false,
  });
  if (!still) {
    map.touchZoomRotate.disableRotation();
    map.addControl(new NavigationControl({ showCompass: false }), "top-right");
  }

  // Only what a person does has an event of theirs behind it.
  map.on("movestart", (e) => e.originalEvent && options.onMoved?.());

  // The lines' credit, less what the background's own already says.
  const credit = document.createElement("div");
  credit.className = "maplibregl-ctrl maplibregl-ctrl-attrib route-credit";
  map.addControl({ onAdd: () => credit, onRemove: () => credit.remove() }, "bottom-right");
  const drawCredit = () => {
    const said = element.querySelector(".maplibregl-ctrl-attrib-inner")?.textContent ?? "";
    const osm = "OpenStreetMap";
    const parts = (scene.credit ?? "")
      .split(" | ")
      .filter((part) => !(part.includes(osm) && said.includes(osm)));
    credit.replaceChildren(
      ...parts.flatMap((part, i) => {
        const site = SITES.find(([name]) => part.includes(name))?.[1];
        const said = document.createElement(site ? "a" : "span");
        said.textContent = part;
        if (site) said.setAttribute("href", site);
        return i ? [" | ", said] : [said];
      }),
    );
    credit.hidden = !parts.some(Boolean);
  };
  drawCredit();
  map.on("styledata", drawCredit);
  map.on("sourcedata", drawCredit);

  const pins = new Map<string, { marker: Marker; element: HTMLElement }>();
  const dots: Marker[] = [];

  let drawn: Scene["lines"] | undefined;
  const drawLines = () => {
    // Most drawings only move a pin, and a long road is much to hand over again.
    if (!ready || drawn === scene.lines) return;
    drawn = scene.lines;
    const data = {
      type: "FeatureCollection" as const,
      features: scene.lines.map(({ points, kind, straight }) => ({
        type: "Feature" as const,
        properties: { look: straight ? `${kind}-straight` : kind },
        geometry: { type: "LineString" as const, coordinates: points.map((p) => [p.lng, p.lat]) },
      })),
    };
    const source = map.getSource<GeoJSONSource>("lines");
    if (source) {
      source.setData(data);
      return;
    }
    // Kept closer to the road than by default, which cuts corners when zoomed in.
    map.addSource("lines", { type: "geojson", data, tolerance: 0.1 });
    const line = {
      type: "line" as const,
      source: "lines",
      layout: { "line-cap": "round" as const, "line-join": "round" as const },
    };
    // What is behind the truck is solid, and what is ahead hollow. What follows no road is dashed.
    const layer = (id: string, look: string, paint: LineLayerSpecification["paint"]) =>
      map.addLayer({ ...line, id, filter: ["==", ["get", "look"], look], paint });
    const accent = color("--accent");
    // A photo has every color, so there a line has an edge.
    if (aerial)
      map.addLayer({
        ...line,
        id: "edge",
        filter: ["in", ["get", "look"], ["literal", ["driven", "ahead", "later"]]],
        paint: { "line-color": color("--surface"), "line-width": 9, "line-opacity": 0.7 },
      });
    layer("later", "later", { "line-color": accent, "line-width": 3, "line-opacity": 0.45 });
    layer("later-straight", "later-straight", {
      "line-color": accent,
      "line-width": 2,
      "line-opacity": 0.6,
      "line-dasharray": [0.5, 3],
    });
    layer("ahead", "ahead", { "line-color": accent, "line-width": 6 });
    layer("ahead-inside", "ahead", { "line-color": color("--surface"), "line-width": 2.5 });
    layer("driven", "driven", { "line-color": accent, "line-width": 5 });
    layer("ahead-straight", "ahead-straight", {
      "line-color": accent,
      "line-width": 3,
      "line-dasharray": [0.5, 2],
    });
    layer("driven-straight", "driven-straight", {
      "line-color": accent,
      "line-width": 4,
      "line-dasharray": [2, 1.5],
    });
  };
  map.on("style.load", () => {
    ready = true;
    drawLines();
  });
  const setStyle = (style: Parameters<typeof map.setStyle>[0]) => {
    ready = false;
    drawn = undefined;
    map.setStyle(style, { diff: false });
  };

  /** Whether any photo has come since the background was last changed. */
  let pictured = false;
  const address = () => (aerial && options.style.aerial) || (dark ? options.style.dark : options.style.light);
  let asked = 0;
  // The style is read here and not by the map, so that one that can't be had is told apart from a lost tile.
  const paint = async () => {
    const ask = ++asked;
    try {
      const res = await fetch(address());
      if (!res.ok) throw new Error(String(res.status));
      const style = await res.json();
      if (gone || ask !== asked) return;
      pictured = false;
      setStyle(style);
      options.onBackground(true);
    } catch {
      if (gone || ask !== asked) return;
      setStyle(EMPTY);
      options.onBackground(false);
    }
  };
  paint();
  const photo = (e: object) =>
    "source" in e && (e.source as { type?: string } | undefined)?.type === "raster";
  // Without its photos the aerial view is an empty square, which has to be said.
  const missed = () => aerial && !pictured && options.onBackground(false);
  // A map drops what it can't fetch, and draws the rest.
  map.on("error", (e) => {
    console.warn(`Map: ${e.error?.message}`);
    if (photo(e)) missed();
  });
  map.on("sourcedata", (e) => {
    if (!photo(e) || !("tile" in e)) return;
    // A tile that isn't there is no error to the map.
    if (e.tile?.state === "errored") missed();
    if (e.tile?.state !== "loaded" || !aerial || pictured) return;
    pictured = true;
    options.onBackground(true);
  });

  return {
    draw(next) {
      scene = next;
      drawLines();
      drawCredit();
      const seen = new Set<string>();
      for (const truck of next.trucks) {
        seen.add(truck.id);
        let pin = pins.get(truck.id);
        if (!pin) {
          const el = document.createElement(still ? "span" : "button");
          if (el instanceof HTMLButtonElement) {
            el.type = "button";
            el.addEventListener("click", () => options.onTruck?.(truck.id));
          }
          // It stands above its place, where a stop of the same place has its dot.
          // The library places what it is given, so the pin that moves on hover is inside it.
          const marker = new Marker({ element: el, anchor: "bottom", offset: [0, -9] })
            .setLngLat([truck.lng, truck.lat])
            .addTo(map);
          pin = { marker, element: el };
          pins.set(truck.id, pin);
        }
        const { element: el, marker } = pin;
        marker.setLngLat([truck.lng, truck.lat]);
        el.classList.remove("tone-bad", "tone-watch", "tone-good", "tone-quiet");
        el.classList.add("pin", `tone-${truck.tone}`);
        el.classList.toggle("old-pin", truck.old);
        el.classList.toggle("chosen", truck.chosen);
        el.textContent = truck.label;
        el.setAttribute("aria-label", truck.description);
        if (still) el.setAttribute("role", "img");
        else el.setAttribute("aria-pressed", String(truck.chosen));
      }
      for (const [id, pin] of pins)
        if (!seen.has(id)) {
          pin.marker.remove();
          pins.delete(id);
        }
      for (const dot of dots.splice(0)) dot.remove();
      for (const place of next.places) {
        const el = document.createElement("span");
        el.className = "place";
        el.textContent = place.name;
        el.setAttribute("role", "img");
        el.setAttribute("aria-label", place.name);
        dots.push(new Marker({ element: el, anchor: "left" }).setLngLat([place.lng, place.lat]).addTo(map));
      }
    },
    fit(points, covered, near) {
      if (!points.length) return;
      const bounds = new LngLatBounds();
      for (const point of points) bounds.extend([point.lng, point.lat]);
      const calm = still || matchMedia("(prefers-reduced-motion: reduce)").matches;
      // A pin stands above its place, and a place's name runs to the right of it. Half the map stays for them.
      const half = element.clientHeight / 2;
      const padding = {
        top: Math.min((still ? 44 : 60) + covered.top, half),
        bottom: Math.min((still ? 26 : 40) + covered.bottom, half - 20),
        left: still ? 40 : 60,
        right: still ? 90 : 110,
      };
      map.fitBounds(bounds, { padding, maxZoom: near ? 17 : 8, animate: !calm });
    },
    setDark(now) {
      if (now === dark) return;
      dark = now;
      paint();
    },
    setAerial(now) {
      if (now === aerial) return;
      aerial = now;
      paint();
    },
    destroy() {
      gone = true;
      map.remove();
    },
  };
}

export default { mount } satisfies MapProvider;
