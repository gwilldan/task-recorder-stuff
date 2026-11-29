// The old approach on a 200-row slice of the raw file: one call per read,
// sequential, no validation, no retries, Number maths, "latest". Shows what breaks.
import "../src/errors.js"; // first, so it catches errors from every other module
import cfg from "../config.js";
import { readColumn } from "../src/csv.js";
import { makeClient } from "../src/rpc.js";

const p = cfg.provider;
const rows = await readColumn(cfg.input);
const sample = rows.slice(0, 200); // the rows are shuffled, so the first 200 are a fair slice
console.log(
  `diagnose: the old approach on the first ${sample.length} rows: one call each, no validation, "latest"`,
);
const { client, stats } = makeClient({ rate: Infinity, retryCount: 0 }); // no pacing, no retries
const n = {
  calls: sample.length,
  ok: 0,
  failed: 0,
  numberLostPrecision: 0,
};
n.duplicates =
  sample.length - new Set(sample.map((r) => r.trim().toLowerCase())).size;

const t0 = performance.now();
for (const [i, address] of sample.entries()) {
  try {
    const wei = await client.getBalance({ address }); // "latest": a different answer every run
    n.ok++;
    if (BigInt(Number(wei)) !== wei) n.numberLostPrecision++;
  } catch {
    n.failed++;
  }
  if ((i + 1) % 25 === 0)
    console.log(`  ${i + 1}/${sample.length} calls, ${n.failed} failed so far`);
}
const msPerCall = (performance.now() - t0) / sample.length;

const fullReads = rows.length * cfg.tokens.length;
const minMsPerCall = (p.creditsPerCall / p.limitPerSec) * 1000; // the credit limit alone: 160 ms per call
console.table({
  ...n,
  rateLimited: stats.rateLimited,
  credits: stats.credits,
  msPerCall: Math.round(msPerCall),
});
console.log(
  `full run: ${fullReads} reads, ${fullReads * p.creditsPerCall} credits (daily quota ${p.creditsPerDay}), ` +
    `~${Math.round((fullReads * Math.max(msPerCall, minMsPerCall)) / 60000)} min`,
);
