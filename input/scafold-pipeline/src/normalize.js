import { readFile } from "node:fs/promises";
import Papa from "papaparse";
import { getAddress, isAddress } from "viem";
import cfg from "../config.js";

export async function readRows() {
  const text = await readFile(cfg.input, "utf8");
  return Papa.parse(text.trimEnd())
    .data.slice(1)
    .map((row) => row[0]);
}

// reject reason
function rejectReason(address) {
  if (!address) return "empty";
  if (!isAddress(address, { strict: false })) return "not_an_evm_address";

  const hex = address.slice(2);
  const mixedCase = hex !== hex.toLowerCase() && hex !== hex.toUpperCase();

  if (mixedCase && !isAddress(address)) return "bad_checksum";
}



// // normalize
// export function normalize(rows) {
//   const firstRow = new Map(); // checksummed address -> the row it first appeared on
//   const rejects = [];

//   rows.forEach((value, i) => {
//     const row = i + 2; // the line number in the file: line 1 is the header
//     const address = value.trim();

//     const reason = rejectReason(address);
//     if (reason) return rejects.push([row, value, reason, ""]);

//     // Compare the checksummed form: 0xabc... and 0xABC... are the same wallet.
//     const wallet = getAddress(address);
//     if (firstRow.has(wallet))
//       return rejects.push([row, value, "duplicate", firstRow.get(wallet)]);
//     firstRow.set(wallet, row);
//   });

//   return { clean: [...firstRow.keys()].sort(), rejects };
// }
