import { useState } from "react";
import { plain } from "../problem.js";
import { saveBlob } from "../ui/download.js";

/** One file, or one page of a document kept page by page. */
export interface Part {
  /** What it is saved as. Its kind says how that ends. */
  name: string;
  get: () => Promise<Response>;
}

const ENDINGS: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
  "image/tiff": "tif",
};
export const kindOf = (type: string | null): string => type?.split(";")[0]?.trim().toLowerCase() ?? "";
export const ending = (type: string | null): string => ENDINGS[kindOf(type)] ?? "bin";

/** The parts of one thing, named apart. */
export const named = (name: string, gets: Part["get"][]): Part[] =>
  gets.map((get, i) => ({ name: gets.length > 1 ? `${name} ${i + 1}` : name, get }));

/** Saves files one after another, and says what went wrong if it can't. */
export function useSave() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const save = async (files: { name: string; get: () => Promise<Blob> }[]) => {
    setBusy(true);
    setProblem("");
    try {
      for (const { name, get } of files) {
        const blob = await get();
        saveBlob(blob, `${name}.${ending(blob.type)}`);
      }
    } catch (e) {
      setProblem(plain(e, "Download failed."));
    }
    setBusy(false);
  };
  return { busy, problem, save };
}
