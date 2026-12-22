/** What the server takes for a logo. */
const SIDE = 1024;
const BYTES = 512 * 1024;
const TAKEN = ["image/png", "image/jpeg", "image/webp"];

/** How big a picture this size may be, its shape kept. */
export function fitting(width: number, height: number, side = SIDE) {
  const by = Math.min(1, side / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * by)), height: Math.max(1, Math.round(height * by)) };
}

/** The picture itself where it serves everywhere, else a PNG of it, drawn smaller if it has to be. */
export async function smaller(picture: File): Promise<Blob> {
  if (!TAKEN.includes(picture.type)) throw new Error("A logo has to be a PNG, JPEG or WebP picture.");
  const drawn = await createImageBitmap(picture).catch(() => {
    throw new Error("This picture can't be opened. Try another one.");
  });
  const { width, height } = drawn;
  // Invoices are PDFs, which hold no WebP.
  if (width <= SIDE && height <= SIDE && picture.size <= BYTES && picture.type !== "image/webp")
    return picture;
  for (const side of [SIDE, 640, 400]) {
    const size = fitting(width, height, side);
    const canvas = Object.assign(document.createElement("canvas"), size);
    canvas.getContext("2d")?.drawImage(drawn, 0, 0, size.width, size.height);
    // PNG keeps what is see-through, as most logos have.
    const made = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
    if (made && made.size <= BYTES) return made;
  }
  throw new Error("This picture is too big, even made smaller. Try a simpler one.");
}
