import { getDocumentProxy } from "unpdf";

interface Item {
  str: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Layout-aware text extraction. pdf.js returns loose text fragments; we group them into visual lines by their
 * vertical position and order them left to right, so wrapped bullets, "Title | Tech" lines and section headings
 * come out as lines the resume parser can reason about. Two-column pages are read column by column.
 */
export async function extractPdfText(data: Uint8Array): Promise<string> {
  const doc = await getDocumentProxy(data);
  const pages: string[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const items: Item[] = [];
    for (const it of content.items as Array<{ str?: string; transform?: number[]; width?: number; height?: number }>) {
      if (typeof it.str !== "string" || !it.transform) continue;
      if (!it.str.trim() && !it.str.includes(" ")) continue;
      items.push({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width ?? 0, h: it.height ?? Math.abs(it.transform[3]) });
    }
    pages.push(pageToText(items, viewport.width));
  }
  return pages.join("\n\n").replace(/\n{3,}/g, "\n\n").trim();
}

function pageToText(items: Item[], pageWidth: number): string {
  if (!items.length) return "";
  const columns = splitColumns(items, pageWidth);
  return columns.map((c) => linesOf(c)).join("\n");
}

/** Detects a clear vertical gutter (two-column resume) and returns the items per column; otherwise one column. */
function splitColumns(items: Item[], pageWidth: number): Item[][] {
  const lines = groupByY(items);
  if (lines.length < 8) return [items];
  // Candidate gutter: an x position in the middle band that no (or almost no) item crosses.
  const lo = pageWidth * 0.3;
  const hi = pageWidth * 0.7;
  let best: { x: number; crossings: number } | null = null;
  for (let x = lo; x <= hi; x += 4) {
    let crossings = 0;
    for (const it of items) if (it.x < x - 2 && it.x + it.w > x + 2) crossings++;
    if (!best || crossings < best.crossings) best = { x, crossings };
  }
  if (!best || best.crossings > Math.max(1, items.length * 0.01)) return [items];
  const left = items.filter((i) => i.x + i.w / 2 < best!.x);
  const right = items.filter((i) => i.x + i.w / 2 >= best!.x);
  // Only a real two-column layout when both sides carry substantial text.
  if (left.length < items.length * 0.2 || right.length < items.length * 0.2) return [items];
  return [left, right];
}

function groupByY(items: Item[]): Item[][] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: Item[][] = [];
  for (const it of sorted) {
    const last = lines[lines.length - 1];
    const tol = Math.max(2, (last ? last[0].h : it.h) * 0.5);
    if (last && Math.abs(last[0].y - it.y) <= tol) last.push(it);
    else lines.push([it]);
  }
  return lines;
}

function linesOf(items: Item[]): string {
  const lines = groupByY(items);
  const out: string[] = [];
  let prevY: number | null = null;
  let prevH = 10;
  for (const line of lines) {
    line.sort((a, b) => a.x - b.x);
    let text = "";
    let endX: number | null = null;
    for (const it of line) {
      if (endX !== null) {
        const gap = it.x - endX;
        const space = it.h * 0.25;
        if (gap > it.h * 2.5) text += " | ";
        else if (gap > space && !text.endsWith(" ") && !it.str.startsWith(" ")) text += " ";
      }
      text += it.str;
      endX = it.x + it.w;
    }
    text = text.replace(/\s+/g, " ").trim();
    if (!text) continue;
    // A larger vertical jump than normal line spacing marks a new block: keep it as a blank line.
    if (prevY !== null && prevY - line[0].y > prevH * 1.9) out.push("");
    out.push(text);
    prevY = line[0].y;
    prevH = Math.max(6, line[0].h);
  }
  return out.join("\n");
}
