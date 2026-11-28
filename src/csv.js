import { readFile, writeFile } from "node:fs/promises";
import Papa from "papaparse";

// The first column of every row after the header, as written: empty rows included.
export async function readColumn(file) {
  const rows = Papa.parse(await readFile(file, "utf8"))
    .data.slice(1)
    .map((r) => r[0]);
  if (rows.at(-1) === "") rows.pop(); // the file's trailing newline
  return rows;
}

export const writeCsv = (file, rows) =>
  writeFile(file, Papa.unparse(rows, { newline: "\n" }) + "\n");
