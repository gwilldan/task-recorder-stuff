import "./src/errors.js"; // first, so it catches errors from every other module
import { writeFile, mkdir, rm } from "node:fs/promises";
import cfg from "./config.js";
import { writeCsv } from "./src/csv.js";
import { loadAddresses } from "./src/normalize.js";
import { makeClient, readTokens, readBalances } from "./src/rpc.js";
import { prepare, scoreWallet } from "./src/score.js";

const [out = "out"] = process.argv.slice(2).filter((a) => !a.startsWith("--")); // npm start -- out/run2
const start = performance.now();
const seconds = () => +((performance.now() - start) / 1000).toFixed(1);
const write = (name, rows) => writeCsv(`${out}/${name}`, rows);
await mkdir(out, { recursive: true });
await rm(`${out}/scores.csv`, { force: true }); // a failed run must not leave old scores behind

// 1. Clean
console.log(`1/3 clean: ${cfg.input}`);
const { clean, rejects } = await loadAddresses();
await write("clean.csv", [["address"], ...clean.map((a) => [a])]);
await write("rejects.csv", [
  ["row", "value", "reason", "duplicate_of"],
  ...rejects,
]);
const rejected = {};
for (const [, , reason] of rejects)
  rejected[reason] = (rejected[reason] ?? 0) + 1;
console.log(`clean: ${clean.length}, rejected:`, rejected);
if (process.argv.includes("--clean-only")) process.exit(0); // npm start -- --clean-only
const cleanSec = seconds();

// 2. Read: decimals once per token, then every balance at the pinned block
const { client, stats } = makeClient();
console.log(
  `2/3 read: ${clean.length * cfg.tokens.length} balances at block ${cfg.block}, ${cfg.fetch.chunkSize} per call, ${cfg.fetch.concurrency} in flight, paced at ${cfg.provider.paceAt} credits/s`,
);
const tokens = (await readTokens(client)).map(prepare);
console.log(
  `  decimals (read once per token): ${tokens.map((t) => `${t.symbol} ${t.decimals}`).join(", ")}`,
);
const { balances, failed } = await readBalances(client, clean);
console.log(
  `read: ${clean.length * tokens.length} balances in ${stats.requests} requests, ~${stats.credits} credits, ${stats.rateLimited} x 429`,
);

// 3. Score, but only if every read succeeded
if (failed.length) {
  await write("failed.csv", [["address", "token", "error"], ...failed]);
  console.error(
    `FAILED: ${failed.length} reads failed, no scores written (see ${out}/failed.csv)`,
  );
} else {
  console.log(
    `3/3 score: ${clean.length} clean addresses; the ${rejects.length} rejected rows get no points`,
  );
  const rows = clean.map((a, i) => [
    a,
    ...balances[i],
    scoreWallet(balances[i], tokens),
  ]);
  await write("scores.csv", [
    ["address", ...tokens.map((t) => t.symbol.toLowerCase()), "points"],
    ...rows,
  ]);
  console.log(
    `  ${rows.filter((r) => r.at(-1) !== "0").length} wallets earned points → ${out}/scores.csv`,
  );
}

const total = seconds(),
  inTime = total <= cfg.maxRunSeconds;
const report = {
  ok: !failed.length && inTime,
  block: Number(cfg.block),
  clean: clean.length,
  rejected,
  failedReads: failed.length,
  ...stats,
  settings: { ...cfg.fetch, paceAt: cfg.provider.paceAt },
  seconds: {
    clean: cleanSec,
    read: +(total - cleanSec).toFixed(1),
    total,
    limit: cfg.maxRunSeconds,
  },
  decimals: Object.fromEntries(tokens.map((t) => [t.symbol, t.decimals])),
};
await writeFile(
  `${out}/run-report.json`,
  JSON.stringify(report, null, 2) + "\n",
);
console.log(
  `time: ${total}s (clean ${report.seconds.clean}s, read ${report.seconds.read}s), limit ${cfg.maxRunSeconds}s: ${inTime ? "PASS" : "FAIL"}`,
);
process.exit(report.ok ? 0 : 1);
