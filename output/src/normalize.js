import { readFile } from "node:fs/promises";
import Papa from "papaparse";
import { getAddress, isAddress } from "viem";
import cfg from "../config.js";

// The rows after the header, exactly as written. Empty rows stay, so they reach rejects.csv.
export async function readRows() {
  const text = await readFile(cfg.input, "utf8");
  return Papa.parse(text.trimEnd())
    .data.slice(1)
    .map((row) => row[0]);
}

function rejectReason(address) {
  if (!address) return "empty";

  // strict: false checks only the shape: 0x plus 40 hex characters.
  // Junk, truncated, Solana and Bitcoin values stop here.
  if (!isAddress(address, { strict: false })) return "not_an_evm_address";

  // EIP-55: the pattern of upper and lower case letters IS the checksum.
  // All lowercase or all caps makes no checksum claim, so there is nothing to check.
  const hex = address.slice(2);
  const mixedCase = hex !== hex.toLowerCase() && hex !== hex.toUpperCase();

  // Mixed case that fails the checksum has a typo in it. Lowercasing would hide the
  // typo and could give points to a wallet nobody owns, so reject it.
  if (mixedCase && !isAddress(address)) return "bad_checksum";
}

// clean:   unique checksummed addresses, sorted so the output order never changes
// rejects: [row, value, reason, duplicate_of]
export function normalize(rows) {
  const firstRow = new Map(); // checksummed address -> the row it first appeared on
  const rejects = [];

  rows.forEach((value, i) => {
    const row = i + 2; // the line number in the file: line 1 is the header
    const address = value.trim();

    const reason = rejectReason(address);
    if (reason) return rejects.push([row, value, reason, ""]);

    // Compare the checksummed form: 0xabc... and 0xABC... are the same wallet.
    const wallet = getAddress(address);
    if (firstRow.has(wallet))
      return rejects.push([row, value, "duplicate", firstRow.get(wallet)]);
    firstRow.set(wallet, row);
  });

  return { clean: [...firstRow.keys()].sort(), rejects };
}
