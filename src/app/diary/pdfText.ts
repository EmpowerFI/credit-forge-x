// The text of a statement PDF, taken out on her phone. pdf.js is loaded only
// when she picks a PDF, so the diary does not carry it otherwise.

import { linesFromPieces, StatementError, type TextPiece } from "./statement";

/** The PDF's lines, top to bottom, page by page. Throws "pdf_no_text" for a scan or a photo. */
export async function pdfLines(bytes: ArrayBuffer): Promise<string[]> {
  const pdfjs = await import("pdfjs-dist");
  const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)) });
  let doc;
  try {
    doc = await task.promise;
  } catch {
    // A locked PDF asks for a password; a broken one does not open.
    throw new StatementError("pdf_locked");
  }
  const pieces: TextPiece[] = [];
  try {
    for (let page = 1; page <= Math.min(doc.numPages, 50); page++) {
      const content = await (await doc.getPage(page)).getTextContent();
      for (const item of content.items) {
        if ("str" in item) pieces.push({ str: item.str, x: item.transform[4], y: item.transform[5], page });
      }
    }
  } finally {
    void task.destroy();
  }
  const lines = linesFromPieces(pieces);
  if (lines.length === 0) throw new StatementError("pdf_no_text");
  return lines;
}
