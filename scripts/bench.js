// Phase 2 measurements, each projected to the full clean list.
//   npm run sample              100 addresses: single calls vs JSON-RPC batch vs multicall
//   npm run bench [-- --paced]  1,000 addresses: viem default vs chunk size x concurrency
// Unpaced by default, to expose 429s. --paced runs through the pacer.
import "../src/errors.js"; // first, so it catches errors from every other module
import cfg from "../config.js";
import { loadAddresses } from "../src/normalize.js";
import { makeClient, readBalances } from "../src/rpc.js";

const T = cfg.tokens.length;
const { clean } = await loadAddresses();
const rate = process.argv.includes("--paced") ? cfg.provider.paceAt : Infinity;
const results = [];

async function measure(label, reads, run, clientOpts) {
  console.log(
    `\n${label}: ${reads} reads${rate === Infinity ? ", unpaced" : ", paced"}`,
  );
  const { client, stats } = makeClient({ rate, ...clientOpts });
  const t = performance.now();
  const failed = await run(client).catch(
    (e) => `crashed: ${e.shortMessage ?? e.message}`,
  );
  const fullRunCredits = Math.round((stats.credits / reads) * clean.length * T);
  results.push({
    label,
    reads,
    failed,
    seconds: +((performance.now() - t) / 1000).toFixed(1),
    ...stats,
    fullRunCredits,
    fullRunMin: +(fullRunCredits / cfg.provider.limitPerSec / 60).toFixed(1), // at the credit limit
  });
  console.log(results.at(-1));
  console.log("  pausing 10 s so the burst allowance refills");
  await new Promise((r) => setTimeout(r, 10_000)); // let the burst allowance refill
}

// The naive way: one eth_getBalance per address, in sequence or all at once
// (all at once lets viem's JSON-RPC batching group them). Returns the failure count.
async function getBalances(client, addrs, together = false) {
  const get = (address) =>
    client.getBalance({ address, blockNumber: cfg.block }).then(
      () => 0,
      () => 1,
    );
  if (together)
    return (await Promise.all(addrs.map(get))).reduce((a, b) => a + b, 0);
  let failed = 0;
  for (const a of addrs) failed += await get(a);
  return failed;
}

const multicall = async (client, addrs, opts) =>
  (await readBalances(client, addrs, opts)).failed.length;

if (process.argv.includes("sample")) {
  const addrs = clean.slice(0, 100);
  await measure("eth_getBalance, one at a time", 100, (c) =>
    getBalances(c, addrs),
  );
  await measure(
    "eth_getBalance, 1 JSON-RPC batch",
    100,
    (c) => getBalances(c, addrs, true),
    { batch: { batchSize: 100 } },
  );
  await measure("multicall, 4 tokens in 1 eth_call", 100 * T, (c) =>
    multicall(c, addrs, { chunkSize: Infinity, concurrency: 1 }),
  );
} else {
  const addrs = clean.slice(0, 1000);
  await measure("viem default", 1000 * T, (c) =>
    multicall(c, addrs, {
      chunkSize: Infinity,
      concurrency: 1,
      batchSize: 1024,
    }),
  );
  for (const chunkSize of [250, 500, 1000])
    for (const concurrency of [2, 4])
      await measure(`${chunkSize} reads x ${concurrency}`, 1000 * T, (c) =>
        multicall(c, addrs, { chunkSize, concurrency }),
      );
}

console.table(results);
