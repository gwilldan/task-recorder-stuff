# Helper snippets

Boilerplate and commands for each step, so the recording time goes to the decisions.

## Phase 1: diagnose and clean

### 1.2 `config.js` (new file)

```js
import dotenv from "dotenv";

dotenv.config({ quiet: true });
if (!process.env.INFURA_URL) throw new Error("Set INFURA_URL in .env");

export default {
  input: "raw-addresses.csv",
  rpcUrl: process.env.INFURA_URL,

  block: 26596500n,

  tokens: [
    { symbol: "ETH", min: "0.01", cap: "1000", multiplier: "0.1" },
    {
      symbol: "USDC",
      address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
      min: "1",
      cap: "1000000",
      multiplier: "0.01",
    },
    {
      symbol: "USDT",
      address: "0xdAC17F958D2ee523a2206206994597C13D831ec7",
      min: "1",
      cap: "1000000",
      multiplier: "0.05",
    },
    {
      symbol: "DAI",
      address: "0x6B175474E89094C44Da98b954EedeAC495271d0F",
      min: "1",
      cap: "1000000",
      multiplier: "0.03",
    },
  ],

  creditsPerCall: 80,
  creditsPerSecond: 500,
  creditsPerDay: 3_000_000,
};
```

### 1.3 `src/rpc.js` (new file)

```js
import { createPublicClient, http, parseAbi } from "viem";
import { mainnet } from "viem/chains";
import cfg from "../config.js";

export function makeClient({ batch = false } = {}) {
  const stats = { requests: 0, credits: 0, rateLimited: 0 };

  async function onRequest(_, init) {
  }

  const transport = http(cfg.rpcUrl, {
    batch,
    onFetchRequest: onRequest,
    onFetchResponse: (res) => {
      if (res.status === 429) stats.rateLimited++;
    },
    retryCount: 0,
  });
  return { client: createPublicClient({ chain: mainnet, transport }), stats };
}
```

### 1.4a `src/normalize.js` (new file)

```js
import { readFile } from "node:fs/promises";
import Papa from "papaparse";
import { getAddress, isAddress } from "viem";
import cfg from "../config.js";

export async function readRows() {
  const text = await readFile(cfg.input, "utf8");
  return Papa.parse(text.trimEnd())
    .data.slice(1)
    .map((row) => row[0]);
}
```

### 1.4b `scripts/diagnose.js` (new file)

```js
import cfg from "../config.js";
import { readRows } from "../src/normalize.js";
import { makeClient } from "../src/rpc.js";

const rows = await readRows();
const slice = rows.slice(0, 200);
const { client, stats } = makeClient({ paced: false });
let failed = 0;
let wrongAsNumber = 0;

const start = performance.now();
for (const address of slice) {
  try {
    const wei = await client.getBalance({ address });
    if (BigInt(Number(wei)) !== wei) wrongAsNumber++;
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

const reads = rows.length * cfg.tokens.length;
console.log(`full run: ${reads} calls`);
console.log(
  `credits:  ${reads * cfg.creditsPerCall} (daily limit ${cfg.creditsPerDay})`,
);
console.log(
  `time:     ${Math.round((reads * msPerCall) / 60_000)} min (limit 5)`,
);
```

```bash
npm run diagnose
```

### 1.5 `src/normalize.js` (add at the bottom, below `rejectReason`)

```js
export function normalize(rows) {
  const firstRow = new Map();
  const rejects = [];

  rows.forEach((value, i) => {
    const row = i + 2;
    const address = value.trim();

    const reason = rejectReason(address);
    if (reason) return rejects.push([row, value, reason, ""]);

    const wallet = getAddress(address);
    if (firstRow.has(wallet))
      return rejects.push([row, value, "duplicate", firstRow.get(wallet)]);
    firstRow.set(wallet, row);
  });

  return { clean: [...firstRow.keys()].sort(), rejects };
}
```

### 1.6 `run.js` (new file)

```js
import { mkdir, rm, writeFile } from "node:fs/promises";
import Papa from "papaparse";
import cfg from "./config.js";
import { normalize, readRows } from "./src/normalize.js";

const out = process.argv[2] ?? "out";
const start = performance.now();
const writeCsv = (name, rows) =>
  writeFile(`${out}/${name}`, Papa.unparse(rows, { newline: "\n" }) + "\n");

await mkdir(out, { recursive: true });
await rm(`${out}/scores.csv`, { force: true });
await rm(`${out}/failed.csv`, { force: true });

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
```

```bash
npm start
```

## Phase 2: choose and harden the read strategy

### 2.1 Credit maths

```bash
node -p "40000 * 80"
node -p "40000 * 80 / 500 / 60"
node -p "40000 / 500 * 80"
node -p "6400 / 500"
```

### 2.2 `src/rpc.js` (add at the bottom)

```js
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
```

### 2.3 `scripts/bench.js` (new file)

```js
import { setTimeout as sleep } from "node:timers/promises";
import cfg from "../config.js";
import { normalize, readRows } from "../src/normalize.js";
import { makeClient, readBalances } from "../src/rpc.js";

const mode = process.argv[2];
const { clean } = normalize(await readRows());
const table = [];

async function measure(label, reads, run, batch) {
  console.log(label);
  const { client, stats } = makeClient({ paced: mode === "paced", batch });
  const start = performance.now();
  const failed = await run(client);
  const seconds = +((performance.now() - start) / 1000).toFixed(1);

  const fullReads = clean.length * cfg.tokens.length;
  const fullCredits = Math.round((stats.credits / reads) * fullReads);
  const fullSec = Math.round(fullCredits / cfg.creditsPerSecond);
  table.push({ label, reads, failed, seconds, ...stats, fullCredits, fullSec });
  await sleep(10_000);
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
```

```bash
npm run sample
```

### 2.4 Chunk size and concurrency

```bash
npm run bench
```

### 2.6 Pacer check, then the broken token

```bash
npm run paced
```

Temporary address for DAI in `config.js`. Undo it afterwards.

```text
0x0000000000000000000000000000000000000001
```

## Phase 3: score and verify

### 3.1a `src/rpc.js` (add at the bottom)

```js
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
```

### 3.1b `src/score.js` (add at the bottom, below `tokenPoints`)

```js
export function scoreWallet(balances, tokens) {
  let total = 0n;
  tokens.forEach((t, i) => (total += tokenPoints(balances[i], t)));
  return formatUnits(total, POINT_DECIMALS);
}
```

### 3.2 `test/score.test.js` (new file)

```js
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseUnits } from "viem";
import { tokenPoints } from "../src/score.js";

for (const decimals of [6, 18]) {
  test(`${decimals} decimals: 1 unit below, on and above min and cap`, () => {
    const token = { decimals, min: "10", cap: "1000", multiplier: "0.01" };
    const min = parseUnits("10", decimals);
    const cap = parseUnits("1000", decimals);

    assert.equal(tokenPoints(min - 1n, token), 0n);
    assert.equal(tokenPoints(min, token), 100_000n);
    assert.equal(tokenPoints(min + 1n, token), 100_000n);

    assert.equal(tokenPoints(cap - 1n, token), 9_999_999n);
    assert.equal(tokenPoints(cap, token), 10_000_000n);
    assert.equal(tokenPoints(cap + 1n, token), 10_000_000n);
  });
}
```

```bash
npm test
```

### 3.3a `run.js` (add below the other imports)

```js
import { makeClient, readBalances, readTokens } from "./src/rpc.js";
import { scoreWallet } from "./src/score.js";
```

### 3.3b `run.js` (add at the bottom)

```js
const { client, stats } = makeClient();
const tokens = await readTokens(client).catch((e) => {
  throw new Error(e.shortMessage);
});
const { balances, failed } = await readBalances(client, clean);
```

### 3.3c `run.js` (add at the bottom, after the failure branch)

```js
} else {
  const symbols = tokens.map((t) => t.symbol.toLowerCase());
  const rows = clean.map((wallet, i) => [
    wallet,
    ...balances[i],
    scoreWallet(balances[i], tokens),
  ]);
  await writeCsv("scores.csv", [["address", ...symbols, "points"], ...rows]);
}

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
  inTime: seconds <= 300,
};
await writeFile(`${out}/run-report.json`, JSON.stringify(report, null, 2));
console.log(report);
```

### 3.4a `scripts/spot-check.sh` (new file)

```bash
source .env
block=$(node -p "require('./out/run-report.json').block")

compare() {
  if [ "$2" = "$3" ]; then echo "  $1 ok $2"; else echo "  $1 DIFFERENT scores.csv: $2 cast: $3"; fi
}
token() {
  cast call "$1" "balanceOf(address)(uint256)" "$wallet" --block "$block" -r "$SECOND_RPC_URL" | cut -d " " -f 1
}

tail -n +2 out/scores.csv | sort -t, -k6 -gr | head -3 > out/top3.csv
while IFS=, read -r wallet eth usdc usdt dai points; do
  echo "$wallet: $points points"
  compare ETH "$eth" "$(cast balance "$wallet" --block "$block" -r "$SECOND_RPC_URL")"
  compare USDC "$usdc" "$(token 0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48)"
  compare USDT "$usdt" "$(token 0xdAC17F958D2ee523a2206206994597C13D831ec7)"
  compare DAI "$dai" "$(token 0x6B175474E89094C44Da98b954EedeAC495271d0F)"
done < out/top3.csv
```

### 3.4b Pin a fresh block

```bash
source .env
echo "head $(cast block-number -r $INFURA_URL), finalized $(cast block finalized -f number -r $INFURA_URL)"
```

### 3.4c Run 1, then the spot-check straight away

```bash
npm start
```

```bash
npm run spot-check
```

### 3.5 Run 2 and compare

```bash
npm start -- out/run2
cmp out/scores.csv out/run2/scores.csv && echo "byte-identical"
```

### 3.6 Credits: the report against the maths

```bash
node -p "(40000 / 500 + 3) * 80"
```
