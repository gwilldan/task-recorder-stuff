import { setTimeout as sleep } from "node:timers/promises";
import { createPublicClient, http, parseAbi } from "viem";
import { mainnet } from "viem/chains";
import cfg from "../config.js";

export function makeClient({ paced = true, batch = false } = {}) {
  const stats = { requests: 0, credits: 0, rateLimited: 0 };
  let nextFree = 0; 

  async function onRequest(_, init) {

    const items = [JSON.parse(init.body)].flat().length;
    const credits = items * cfg.creditsPerCall;
    stats.requests++;
    stats.credits += credits;
    if (!paced) return;

    const now = Date.now();
    const start = Math.max(now, nextFree);
    nextFree = start + (credits / cfg.paceAt) * 1000;
    await sleep(start - now);
  }

  // instantiate transport and return public client and stats
  // const transport = http(cfg.rpcUrl, {
  //   batch,
  //   onFetchRequest: onRequest,
  //   onFetchResponse: (res) => {
  //     if (res.status === 429) stats.rateLimited++;
  //   },
  //   retryCount: paced ? cfg.retryCount : 0,
  //   retryDelay: cfg.retryDelay,
  //   timeout: cfg.timeout,
  // });
  // return { client: createPublicClient({ chain: mainnet, transport }), stats };
}

const abi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function getEthBalance(address) view returns (uint256)",
  "function decimals() view returns (uint8)",
]);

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
  let next = 0; 

  // work on the workers
  // async function worker() {
  //   while (next < chunks.length) {
  //     const i = next++; 

  //     done[i] = await client.multicall({
  //       contracts: chunks[i],
  //       allowFailure: true,
  //       blockNumber: cfg.block,
  //       batchSize,
  //     });

  //     const bad = done[i].filter((r) => r.status === "failure").length;
  //     console.log(`  chunk ${i + 1}/${chunks.length}: ${bad} failed`);
  //   }
  // }
  // await Promise.all(Array.from({ length: concurrency }, worker));

  // const results = done.flat();
  // const failed = [];
  // results.forEach((r, i) => {
  //   if (r.status === "failure")
  //     failed.push([calls[i].wallet, calls[i].symbol, r.error.shortMessage]);
  // });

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
