import { readFile } from "node:fs/promises";
import Papa from "papaparse";
import { isAddress } from "viem";
import cfg from "../config.js";

export async function readRows() {
  const text = await readFile(cfg.input, "utf8");
  return Papa.parse(text.trimEnd())
    .data.slice(1)
    .map((row) => row[0]);
}

function rejectReason(address) {
  if (!address) return "empty";
  if (!isAddress(address, { strict: false })) return "not_an_evm_address";

  const hex = address.slice(2);
  const mixedCase = hex !== hex.toLowerCase() && hex !== hex.toUpperCase();

  if (mixedCase && !isAddress(address)) return "bad_checksum";
}

