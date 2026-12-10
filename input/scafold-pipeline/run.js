import { mkdir, rm, writeFile } from "node:fs/promises";
import Papa from "papaparse";
import cfg from "./config.js";
import { normalize, readRows } from "./src/normalize.js";
import { makeClient, readBalances, readTokens } from "./src/rpc.js";
import { scoreWallet } from "./src/score.js";

const out = process.argv[2] ?? "out"; // npm start -- out/run2
const start = performance.now();
const writeCsv = (name, rows) =>
  writeFile(`${out}/${name}`, Papa.unparse(rows, { newline: "\n" }) + "\n");

// A failed run must not leave an older run's results behind.
await mkdir(out, { recursive: true });
await rm(`${out}/scores.csv`, { force: true });
await rm(`${out}/failed.csv`, { force: true });

// 1. Clean
const { clean, rejects } = normalize(await readRows());
await writeCsv("clean.csv", [["address"], ...clean.map((a) => [a])]);
await writeCsv("rejects.csv", [
  ["row", "value", "reason", "duplicate_of"],
  ...rejects,
]);

const rejected = {};
for (const [, , reason] of rejects)
  rejected[reason] = (rejected[reason] ?? 0) + 1;
const reads = clean.length * cfg.tokens.length;
console.log(`clean: ${clean.length}, reads: ${reads}, rejected:`, rejected);

// 2. Read: decimals once per token, then every balance at the pinned block
const { client, stats } = makeClient();
const tokens = await readTokens(client).catch((e) => {
  throw new Error(e.shortMessage); // viem's full message contains the RPC URL and its key
});
const { balances, failed } = await readBalances(client, clean);

// 3. Score, but only if every read worked. A failed read is unknown, not zero.
if (failed.length) {
  await writeCsv("failed.csv", [["address", "token", "error"], ...failed]);
  console.error(`FAILED: ${failed.length} reads, no scores written`);
  process.exitCode = 1;
} else {
  const symbols = tokens.map((t) => t.symbol.toLowerCase());
  const rows = clean.map((wallet, i) => [
    wallet,
    ...balances[i],
    scoreWallet(balances[i], tokens),
  ]);
  await writeCsv("scores.csv", [["address", ...symbols, "points"], ...rows]);
}

// 4. Report
const seconds = +((performance.now() - start) / 1000).toFixed(1);
const report = {
  block: Number(cfg.block),
  clean: clean.length,
  rejected,
  reads,
  failedReads: failed.length,
  ...stats,
  ...cfg.fetch,
  seconds,
  inTime: seconds <= 300, // the limit: under 5 minutes
};
await writeFile(`${out}/run-report.json`, JSON.stringify(report, null, 2));
console.log(report);
