/** Saves a file under a name every system takes. */
export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name.replace(/[^\w.-]+/g, "-");
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Saves a file the server makes. */
export async function download(file: Promise<Response>, name: string) {
  saveBlob(await (await file).blob(), name);
}
