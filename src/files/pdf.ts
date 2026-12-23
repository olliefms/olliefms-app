import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";

// Loaded when somebody first looks at a PDF: phones don't show one inside a page, and the app's
// security headers keep the browser's own viewer out. vite.config.ts puts these files in the build.
const files = `${import.meta.env.BASE_URL}assets/pdfjs-${pdfjs.version}`;
pdfjs.GlobalWorkerOptions.workerSrc = `${files}/pdf.worker.min.mjs`;

export type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
export const { TextLayer } = pdfjs;

export const openPdf = async (blob: Blob) =>
  pdfjs.getDocument({
    data: await blob.arrayBuffer(),
    cMapUrl: `${files}/cmaps/`,
    standardFontDataUrl: `${files}/standard_fonts/`,
    wasmUrl: `${files}/wasm/`,
    // The app allows no WebAssembly. Its stand-ins in plain script read scanned pages too.
    useWasm: false,
  });

export const locked = (e: unknown) => e instanceof pdfjs.PasswordException;
export const damaged = (e: unknown) => e instanceof pdfjs.InvalidPDFException;
