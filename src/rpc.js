import { createPublicClient, http, parseAbi } from "viem";
import { mainnet } from "viem/chains";
import cfg from "../config.js";

const p = cfg.provider;
const MULTICALL3 = mainnet.contracts.multicall3.address;
const abi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function decimals() view returns (uint8)",
  "function getEthBalance(address) view returns (uint256)",
]);

// A viem client with a credit pacer. viem awaits onFetchRequest before every
// HTTP request, its own retries included, so nothing gets past the pacer.
// The wait counts toward the timeout, which is why concurrency stays small.
// The only place a client is built: rate Infinity turns pacing off, retryCount 0 turns retries off.
export function makeClient({
  rate = p.paceAt,
  retryCount = p.retryCount,
  batch,
} = {}) {
  const stats = { requests: 0, credits: 0, rateLimited: 0 };
  let next = 0;

  async function pace(_, init) {
    const credits = [JSON.parse(init.body)].flat().length * p.creditsPerCall; // a batch bills every item
    const wait = next - Date.now();
    next = Math.max(next, Date.now()) + (credits / rate) * 1000;
    stats.requests++;
    stats.credits += credits;
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  }

  const transport = http(cfg.rpcUrl, {
    batch,
    timeout: p.timeoutMs,
    retryCount,
    retryDelay: p.retryDelayMs,
    onFetchRequest: pace,
    onFetchResponse: (res) => {
      if (res.status !== 429) return;
      stats.rateLimited++;
      console.log("  429 rate limited");
    },
  });
  return { client: createPublicClient({ chain: mainnet, transport }), stats };
}

// The configured tokens with their on-chain decimals, read once. ETH has 18.
export const readTokens = (client) =>
  Promise.all(
    cfg.tokens.map(async (t) => ({
      ...t,
      decimals: t.address
        ? await client.readContract({
            address: t.address,
            abi,
            functionName: "decimals",
            blockNumber: cfg.block,
          })
        : 18,
    })),
  );

// One read per (address, token). ETH goes through Multicall3.getEthBalance.
export const buildCalls = (addrs) =>
  addrs.flatMap((a) =>
    cfg.tokens.map((t) =>
      t.address
        ? { address: t.address, abi, functionName: "balanceOf", args: [a] }
        : {
            address: MULTICALL3,
            abi,
            functionName: "getEthBalance",
            args: [a],
          },
    ),
  );

// chunkSize reads per eth_call, at most `concurrency` eth_calls in flight.
// batchSize 0 stops viem re-splitting chunks by calldata bytes (its default is 1,024).
export async function readBalances(
  client,
  addrs,
  { chunkSize, concurrency, batchSize = 0 } = cfg.fetch,
) {
  const calls = buildCalls(addrs),
    chunks = [],
    results = [];
    
  for (let i = 0; i < calls.length; i += chunkSize)
    chunks.push(calls.slice(i, i + chunkSize));

  let next = 0;
  async function worker() {
    while (next < chunks.length) {
      const i = next++;
      const t = performance.now();
      // allowFailure: a reverting read is flagged instead of failing its chunk.
      results[i] = await client
        .multicall({
          contracts: chunks[i],
          allowFailure: true,
          blockNumber: cfg.block,
          batchSize,
        })
        .catch((error) => chunks[i].map(() => ({ status: "failure", error }))); // still failing after viem's retries
      const bad = results[i].filter((r) => r.status === "failure").length;
      console.log(
        `  chunk ${i + 1}/${chunks.length}: ${chunks[i].length} reads in ${((performance.now() - t) / 1000).toFixed(1)}s${bad ? `, ${bad} failed` : ""}`,
      );
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));

  const T = cfg.tokens.length,
    flat = results.flat();
  const failed = flat.flatMap((r, i) =>
    r.status === "failure"
      ? [
          [
            addrs[Math.floor(i / T)],
            cfg.tokens[i % T].symbol,
            r.error.shortMessage ?? r.error.message,
          ],
        ]
      : [],
  );
  const balances = addrs.map((_, a) =>
    flat.slice(a * T, (a + 1) * T).map((r) => r.result),
  );
  return { balances, failed };
}
