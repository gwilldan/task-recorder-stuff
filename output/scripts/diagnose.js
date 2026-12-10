// The Odin script's approach on a 200-row slice, replayed on Infura so it doesn't stop at
// the first error: one call per row, in sequence, no validation, latest block, Number().
import cfg from "../config.js";
import { readRows } from "../src/normalize.js";
import { makeClient } from "../src/rpc.js";

const rows = await readRows();
const slice = rows.slice(0, 200); // the file is shuffled, so the first 200 are a fair slice
const { client, stats } = makeClient({ paced: false });
let failed = 0;
let wrongAsNumber = 0;

const start = performance.now();
for (const address of slice) {
  try {
    const wei = await client.getBalance({ address }); // "latest": a new answer every run
    if (BigInt(Number(wei)) !== wei) wrongAsNumber++; // Number is exact only up to 2^53
  } catch {
    failed++;
  }
}
const msPerCall = Math.round((performance.now() - start) / slice.length);

const unique = new Set(slice.map((a) => a.trim().toLowerCase())).size;
const duplicates = slice.length - unique;
console.table({
  failed,
  duplicates,
  wrongAsNumber,
  credits: stats.credits,
  msPerCall,
});

// The full file: one call per row per token.
const reads = rows.length * cfg.tokens.length;
console.log(`full run: ${reads} calls`);
console.log(
  `credits:  ${reads * cfg.creditsPerCall} (daily limit ${cfg.creditsPerDay})`,
);
console.log(
  `time:     ${Math.round((reads * msPerCall) / 60_000)} min (limit 5)`,
);
