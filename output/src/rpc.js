import { setTimeout as sleep } from "node:timers/promises";
import { createPublicClient, http, parseAbi } from "viem";
import { mainnet } from "viem/chains";
import cfg from "../config.js";

// The only place a client is built.
// paced: false turns off the pacer AND the retries, so the bench can show raw failures.
export function makeClient({ paced = true, batch = false } = {}) {
  const stats = { requests: 0, credits: 0, rateLimited: 0 };
  let nextFree = 0; // the time (ms) when the next request may start

  // viem awaits this before every HTTP request, its own retries included,
  // so nothing reaches Infura without being counted and paced.
  async function onRequest(_, init) {
    // A JSON-RPC batch is one HTTP request with an array of calls inside. Infura runs
    // every call in the array, so it bills every call. That's why we count the items
    // and not the request. [x].flat() makes a single call an array of one.
    const items = [JSON.parse(init.body)].flat().length;
    const credits = items * cfg.creditsPerCall;
    stats.requests++;
    stats.credits += credits;
    if (!paced) return;

    // Start now, or when the line is free, whichever is later.
    // This request then holds the line for credits / paceAt seconds: 80 / 450 = 178 ms.
    // nextFree moves BEFORE the await, so two workers can never book the same slot.
    const now = Date.now();
    const start = Math.max(now, nextFree);
    nextFree = start + (credits / cfg.paceAt) * 1000;
    await sleep(start - now);
  }

  const transport = http(cfg.rpcUrl, {
    batch,
    onFetchRequest: onRequest,
    onFetchResponse: (res) => {
      if (res.status === 429) stats.rateLimited++;
    },
    // The pacer prevents most 429s. Retries are for what's left: the odd 429, a dropped
    // connection, a timeout, a 5xx.
    retryCount: paced ? cfg.retryCount : 0,
    retryDelay: cfg.retryDelay,
    timeout: cfg.timeout,
  });
  return { client: createPublicClient({ chain: mainnet, transport }), stats };
}

const abi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function getEthBalance(address) view returns (uint256)",
  "function decimals() view returns (uint8)",
]);

// One read per wallet per token. Multicall3 can only call contracts, and ETH isn't one,
// so for ETH we call Multicall3's own getEthBalance function.
// viem ignores wallet and symbol. They're there so a failed read can name itself.
const buildCalls = (wallets) =>
  wallets.flatMap((wallet) =>
    cfg.tokens.map((t) => ({
      address: t.address ?? mainnet.contracts.multicall3.address,
      abi,
      functionName: t.address ? "balanceOf" : "getEthBalance",
      args: [wallet],
      wallet,
      symbol: t.symbol,
    })),
  );

// chunkSize: reads per eth_call. concurrency: eth_calls in flight.
// batchSize: 0 stops viem cutting our chunks again by calldata bytes. Its default is
// 1,024 bytes, about 28 reads, so 40,000 reads would need about 1,430 eth_calls, not 80.
export async function readBalances(
  client,
  wallets,
  { chunkSize, concurrency, batchSize = 0 } = cfg.fetch,
) {
  const calls = buildCalls(wallets);
  const chunks = [];
  for (let i = 0; i < calls.length; i += chunkSize)
    chunks.push(calls.slice(i, i + chunkSize));

  const done = [];
  let next = 0; // shared by all workers: the next chunk nobody has taken

  async function worker() {
    while (next < chunks.length) {
      const i = next++; // no await between the check and this line, so no chunk is taken twice

      // allowFailure covers two different failures:
      // 1. One read fails on-chain, like a bad token: only that read is marked "failure".
      // 2. The whole eth_call fails, after viem's retries: viem marks every read in the
      //    chunk "failure" instead of throwing. The other chunks carry on.
      done[i] = await client.multicall({
        contracts: chunks[i],
        allowFailure: true,
        blockNumber: cfg.block,
        batchSize,
      });
      // done[i], not push: chunks finish in any order, but the results stay in order.

      const bad = done[i].filter((r) => r.status === "failure").length;
      console.log(`  chunk ${i + 1}/${chunks.length}: ${bad} failed`);
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));

  // Result i answers call i, so a failed result finds its wallet and token in calls[i].
  // Use shortMessage: viem's full message contains the RPC URL and its key.
  const results = done.flat();
  const failed = [];
  results.forEach((r, i) => {
    if (r.status === "failure")
      failed.push([calls[i].wallet, calls[i].symbol, r.error.shortMessage]);
  });

  // Every wallet owns the next n results, one per token, in config order.
  const n = cfg.tokens.length;
  const balances = wallets.map((_, w) =>
    results.slice(w * n, w * n + n).map((r) => r.result),
  );
  return { balances, failed };
}

// Decimals are a property of the token, not of the wallet: one read per token.
// ETH has no contract to ask. It always has 18.
export async function readTokens(client) {
  const tokens = [];
  for (const t of cfg.tokens) {
    const decimals = t.address
      ? await client.readContract({
          address: t.address,
          abi,
          functionName: "decimals",
          blockNumber: cfg.block,
        })
      : 18;
    tokens.push({ ...t, decimals });
  }
  return tokens;
}
