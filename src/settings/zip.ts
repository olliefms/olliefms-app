/** What a ZIP file holds, by name. Nothing is unpacked before it is asked for, and then no more than `max` bytes. */
export type Files = Map<string, (max: number) => Promise<Blob>>;

const BAD = "This ZIP file can't be opened.";
const ENTRIES = 2_000;

export async function unzip(zip: Blob): Promise<Files> {
  // The list of what is in it stands at the end, before a comment of at most 64 KB.
  const from = Math.max(0, zip.size - 65_557);
  const tail = new DataView(await zip.slice(from).arrayBuffer());
  let end = tail.byteLength - 22;
  const isEnd = (at: number) =>
    tail.getUint32(at, true) === 0x06054b50 && at + 22 + tail.getUint16(at + 20, true) === tail.byteLength;
  while (end >= 0 && !isEnd(end)) end -= 1;
  if (end < 0) throw new Error(BAD);
  const count = tail.getUint16(end + 10, true);
  const size = tail.getUint32(end + 12, true);
  const start = tail.getUint32(end + 16, true);
  if (count > ENTRIES || start + size > zip.size) throw new Error(BAD);
  const list = new DataView(await zip.slice(start, start + size).arrayBuffer());
  const files: Files = new Map();
  try {
    for (let i = 0, at = 0; i < count; i += 1) {
      if (list.getUint32(at, true) !== 0x02014b50) throw new Error(BAD);
      const flags = list.getUint16(at + 8, true);
      const method = list.getUint16(at + 10, true);
      const packed = list.getUint32(at + 20, true);
      const [named, extra, comment] = [28, 30, 32].map((off) => list.getUint16(at + off, true)) as [
        number,
        number,
        number,
      ];
      const header = list.getUint32(at + 42, true);
      const name = new TextDecoder().decode(new Uint8Array(list.buffer, at + 46, named));
      at += 46 + named + extra + comment;
      if (name.endsWith("/")) continue;
      files.set(name.replaceAll("\\", "/").normalize(), async (max) => {
        if (flags & 1) throw new Error("This ZIP file has a password.");
        const local = new DataView(await zip.slice(header, header + 30).arrayBuffer());
        if (local.byteLength < 30 || local.getUint32(0, true) !== 0x04034b50) throw new Error(BAD);
        const data = header + 30 + local.getUint16(26, true) + local.getUint16(28, true);
        const body = zip.slice(data, data + packed);
        if (body.size !== packed || (method !== 0 && method !== 8)) throw new Error(BAD);
        return method === 0 ? atMost(body, max, name) : inflate(body, max, name);
      });
    }
  } catch {
    throw new Error(BAD);
  }
  return files;
}

const tooLarge = (name: string) => new Error(`${name} is too large.`);
function atMost(file: Blob, max: number, name: string): Blob {
  if (file.size > max) throw tooLarge(name);
  return file;
}

/** A small file can unpack to an endless one, so it is counted as it comes. */
async function inflate(packed: Blob, max: number, name: string): Promise<Blob> {
  const reader = packed.stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read().catch(() => {
      throw new Error(BAD);
    });
    if (done) return new Blob(parts);
    size += value.length;
    if (size > max) {
      void reader.cancel().catch(() => {});
      throw tooLarge(name);
    }
    parts.push(value);
  }
}

/** The same of a folder that was chosen. */
export const folder = (chosen: Iterable<File>): Files =>
  new Map(
    [...chosen].map((file) => [
      (file.webkitRelativePath || file.name).normalize(),
      async (max: number) => atMost(file, max, file.name),
    ]),
  );
