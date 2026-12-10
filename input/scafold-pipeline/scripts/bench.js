// Phase 2 measurements, each projected to the full clean list.
//   npm run sample   100 wallets: single calls, a JSON-RPC batch, one multicall
//   npm run bench    chunk size x concurrency on 1,000 wallets, then viem's default on 2,500
//   npm run paced    1,000 wallets: the settings in config.js, with pacer and retries
import { setTimeout as sleep } from "node:timers/promises";
import cfg from "../config.js";
import { normalize, readRows } from "../src/normalize.js";
import { makeClient, readBalances } from "../src/rpc.js";

const mode = process.argv[2];
const { clean } = normalize(await readRows());
const table = [];

// Times one strategy on a fresh client and adds a row to the table.
// run() does the reads and returns how many failed.
async function measure(label, reads, run, batch) {
  console.log(label);
  const { client, stats } = makeClient({ paced: mode === "paced", batch });
  const start = performance.now();
  const failed = await run(client);
  const seconds = +((performance.now() - start) / 1000).toFixed(1);

  const fullReads = clean.length * cfg.tokens.length;
  const fullCredits = Math.round((stats.credits / reads) * fullReads);
  const fullSec = Math.round(fullCredits / cfg.creditsPerSecond); // at the credit limit
  table.push({ label, reads, failed, seconds, ...stats, fullCredits, fullSec });
  await sleep(10_000); // let Infura's per-second allowance refill
}

const multicall = (wallets, settings) => async (client) =>
  (await readBalances(client, wallets, settings)).failed.length;

if (mode === "sample") {
  const wallets = clean.slice(0, 100);
  const readEth = (client, address) =>
    client.getBalance({ address, blockNumber: cfg.block }).then(
      () => 0,
      () => 1,
    );

  const oneByOne = async (client) => {
    let failed = 0;
    for (const w of wallets) failed += await readEth(client, w);
    return failed;
  };
  const together = async (client) => {
    const fails = await Promise.all(wallets.map((w) => readEth(client, w)));
    return fails.filter(Boolean).length;
  };

  await measure("single calls", 100, oneByOne);
  await measure("JSON-RPC batch", 100, together, { batchSize: 100 });
  await measure(
    "multicall",
    400,
    multicall(wallets, { chunkSize: 400, concurrency: 1 }),
  );
}

const wallets = clean.slice(0, 1000);

if (mode === "grid") {
  for (const chunkSize of [250, 500, 1000])
    for (const concurrency of [2, 4])
      await measure(
        `${chunkSize} x ${concurrency}`,
        4000,
        multicall(wallets, { chunkSize, concurrency }),
      );

  // One "chunk" with every read, so viem does the splitting with its own default.
  // 2,500 wallets is 358 calls at once, which is usually enough to get 429s.
  // It runs last, so its burst can't affect the other rows.
  const viemDefault = { chunkSize: Infinity, concurrency: 1, batchSize: 1024 };
  await measure(
    "viem default",
    10_000,
    multicall(clean.slice(0, 2500), viemDefault),
  );
}

if (mode === "paced")
  await measure("paced", 4000, multicall(wallets, cfg.fetch));

console.table(table);
