import type { StyleSpecification } from "maplibre-gl";

/** The zoom at which a style's photos are at their sharpest, as far as the style says. The map counts its zoom in tiles of 512 pixels. */
export function closest({ sources }: StyleSpecification): number | null {
  const zooms = Object.values(sources).flatMap((source) =>
    source.type === "raster" ? [(source.maxzoom ?? 22) + Math.log2((source.tileSize ?? 512) / 512)] : [],
  );
  return zooms.length ? Math.max(...zooms) : null;
}
