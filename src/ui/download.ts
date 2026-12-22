/** Saves a file the server makes, under a name every system takes. */
export async function download(file: Promise<Response>, name: string) {
  const url = URL.createObjectURL(await (await file).blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = name.replace(/[^\w.-]+/g, "-");
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
