/** One CSV cell, quoted. A leading = + - @ (or tab/CR) is neutralised so a spreadsheet never treats the cell as a formula. */
export const csvCell = (v: unknown): string => {
  let t = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return `"${t.replace(/"/g, '""')}"`;
};
