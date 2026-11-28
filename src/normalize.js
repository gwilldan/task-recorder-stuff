import { getAddress, isAddress } from "viem";
import cfg from "../config.js";
import { readColumn } from "./csv.js";

function rejectReason(a) {
  if (!a) return "empty";
  if (!isAddress(a, { strict: false })) return "not_an_evm_address"; // junk, truncated, Solana, Bitcoin
  // EIP-55: mixed case must pass the checksum, and a failure is rejected, never lowercased.
  // All caps makes no checksum claim, but viem's strict check fails it, so lowercase it first.
  const allCaps = a.slice(2) === a.slice(2).toUpperCase();
  if (!isAddress(allCaps ? a.toLowerCase() : a)) return "bad_checksum";
}

// clean: unique checksummed addresses, sorted so the output order never changes.
// rejects: [row, value, reason, duplicate_of]
export function normalize(rows) {
  const firstRow = new Map(),
    rejects = [];
  rows.forEach((value, i) => {
    const row = i + 2; // line number in the file; the header is line 1
    const reason = rejectReason(value.trim());
    if (reason) return rejects.push([row, value, reason, ""]);
    const addr = getAddress(value.trim());
    if (firstRow.has(addr))
      return rejects.push([row, value, "duplicate", firstRow.get(addr)]);
    firstRow.set(addr, row);
  });
  const clean = [...firstRow.keys()].sort((x, y) =>
    x.toLowerCase() < y.toLowerCase() ? -1 : 1,
  );
  return { clean, rejects };
}

export const loadAddresses = async (file = cfg.input) =>
  normalize(await readColumn(file));
