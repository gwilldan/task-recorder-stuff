# Recording guide

Build the airdrop pipeline on camera in about **45 minutes** (limit: 50).

- `input/`: what you record in. It has only the scaffold, the old script, the raw CSV and `helper.md`.
- `output/`: the finished pipeline, with comments. Read it before you record. Don't show it.
- **Paste** means copy from `input/helper.md`. The step numbers match.
- **Type** means write it live from this guide and explain it. This is the part the last review asked for.

`INFURA_URL` does all the main work. `SECOND_RPC_URL` is used only for the `cast` spot-check in step 3.4.

## What the last review asked for

| Review note | Fixed in |
| --- | --- |
| Pacer was pasted | 2.5: you type it and work out the wait on screen |
| Why a batch bills every item | 1.3: you type the counter. 2.3: the sample shows it |
| Transport and retry options were pasted | 2.5: you type them after the 429s |
| Multicall worker was pasted | 2.2: you type it |
| Why `allowFailure`, and what happens when a chunk fails | 2.2 explains it, 2.4 and 2.6 show it live |
| Result formatting was pasted | 2.2, part D: you type it |

## Before you record

- [ ] Open only the `input/` folder in VS Code. Keep this guide on a second screen or your phone.
- [ ] Run `export PATH="$HOME/.foundry/bin:$PATH"`, then `cast --version`. It must print a version.
- [ ] Rehearse once in a copy: `cp -R input rehearsal`. Keep `input/` clean for the real recording.
- [ ] Never open `.env` on camera. If `cast` prints an error, cut it from the video: it can contain the RPC URL and key.

One full pass uses about 80,000 credits, under 3% of Infura's daily 3,000,000.

---

## Phase 1: diagnose and clean (12 min)

### 1.1 The old script (2 min, clock 0:00)

**Do:** open `checkAddressBalance.js` and point at each problem.

**Say:**
- "This is the Odin script. It sends one request per address, one after the other."
- "It sleeps 500 ms each time. For 10,805 rows that's 90 minutes of sleeping."
- "It never skips the header, so the first address it checks is the word `claim_address`."
- "On the first error it returns, so one bad row stops the whole run."
- "It uses `Number` for values, and `|| 0` turns a missing value into zero."
- "There is no block number, so two runs give two different answers."

### 1.2 Config (1 min, clock 2:00)

**Paste:** `config.js`

**Say:** "All settings are here. Thresholds are strings in whole tokens, not floats. Every read uses one pinned block. One `eth_call` costs 80 credits, and I have 500 credits per second. There are no chunk, pacing or retry settings yet. I'll add those when I have measurements."

### 1.3 Count the credits (2 min, clock 3:00)

**Paste:** `src/rpc.js`

**Type** inside `onRequest`:

```js
    const items = [JSON.parse(init.body)].flat().length;
    const credits = items * cfg.creditsPerCall;
    stats.requests++;
    stats.credits += credits;
```

**Say:**
- "viem calls `onRequest` before every HTTP request. So this is where I count."
- "The body is one call, or an array of calls if it's a batch. I wrap it and flatten it, so I always get a list."
- "Infura runs every item in that list, so it bills every item. A batch of 100 is 1 request, but 100 × 80 = 8,000 credits. That's why I count items, not requests."
- "`retryCount` is 0 for now. I want to see the real failures first."

### 1.4 Run the old approach on 200 rows (2 min, clock 5:00)

**Paste:** `src/normalize.js` (1.4a), then `scripts/diagnose.js` (1.4b). Run `npm run diagnose`. It takes about 50 seconds.

**Say while it runs:** "This is the Odin script's approach, on the first 200 rows, pointed at Infura because that's the provider I'm building for. One call per row, no validation, latest block. It catches errors so I can count them instead of stopping."

**See:**

| Field | About | Say |
| --- | --- | --- |
| `failed` | 5 | "Bad rows still cost a call each." |
| `duplicates` | 1 | "This wallet is paid for twice, and would get points twice." |
| `wrongAsNumber` | 29 | "`Number` is only exact up to 2^53. These balances are already wrong." |
| `credits` | 16,000 | "200 calls × 80." |
| `full run` | 43,220 calls | "10,805 rows × 4 tokens." |
| `credits` | 3,457,600 | "Over my daily limit of 3 million." |
| `time` | 2 to 3 hours | "My limit is 5 minutes. So one call per balance is out." |

### 1.5 Validate and deduplicate (3 min, clock 7:00)

**Type** at the bottom of `src/normalize.js`:

```js
function rejectReason(address) {
  if (!address) return "empty";
  if (!isAddress(address, { strict: false })) return "not_an_evm_address";

  const hex = address.slice(2);
  const mixedCase = hex !== hex.toLowerCase() && hex !== hex.toUpperCase();
  if (mixedCase && !isAddress(address)) return "bad_checksum";
}
```

**Say:**
- "`strict: false` checks only the shape: 0x and 40 hex characters. Bitcoin, Solana and cut-off addresses stop here."
- "In EIP-55, the upper and lower case letters are the checksum. All lowercase has no checksum, so there is nothing to check."
- "If mixed case fails the checksum, there's a typo. Many people just lowercase it. That hides the typo, and the points could go to a wallet nobody owns. So I reject it."

**Paste:** the `normalize` function (1.5).

**Say:** "I deduplicate on `getAddress`, the checksummed form, because the same wallet can be written in different cases. Each reject keeps its row number and reason. I sort the clean list so the output order never changes."

### 1.6 Clean the real file (2 min, clock 10:00)

**Paste:** `run.js`. Run `npm start`, then open `out/rejects.csv`.

**See:** clean 10,000. Rejected: 312 not an EVM address, 250 duplicates, 150 bad checksums, 93 empty. That's 805 in total.

**Point at:** row 39 (Bitcoin), row 80 (cut off), row 93 (bad checksum), row 198 (duplicate of row 163).

**Say:** "The clean count decides phase 2: 10,000 wallets × 4 tokens = 40,000 reads."

---

## Phase 2: choose and harden the read strategy (22.5 min)

### 2.1 Credit maths (2 min, clock 12:00)

**Paste** the four commands, one at a time.

| Command | Result | Say |
| --- | --- | --- |
| `40000 * 80` | 3,200,000 | "One call per read. Over the daily limit." |
| `40000 * 80 / 500 / 60` | 106.7 | "At 500 credits per second, 107 minutes." |
| `40000 / 500 * 80` | 6,400 | "With Multicall3, 500 reads go in one `eth_call`. 80 calls, 6,400 credits." |
| `6400 / 500` | 12.8 | "About 13 seconds." |

**Say:** "A JSON-RPC batch doesn't help here. It saves round trips, but each item is still billed. Multicall3 is different: it's one contract call that does hundreds of reads inside, so I pay once. That's my guess from the maths. Next I build it, then I test it."

### 2.2 Build the multicall fetcher (7 min, clock 14:00)

**Paste:** `abi` and `buildCalls` at the bottom of `src/rpc.js`.

**Say:** "One read per wallet per token. ETH is not a contract, so I use Multicall3's own `getEthBalance`. I also keep the wallet and symbol on each call. viem ignores them, but a failed read can then tell me who it was."

**Type part A**, the chunks:

```js
export async function readBalances(
  client,
  wallets,
  { chunkSize, concurrency, batchSize = 0 } = cfg.fetch,
) {
  const calls = buildCalls(wallets);
  const chunks = [];
  for (let i = 0; i < calls.length; i += chunkSize)
    chunks.push(calls.slice(i, i + chunkSize));
```

**Say:** "I cut the list by number of reads. viem also cuts, but by bytes: 1,024 bytes by default. One `balanceOf` is 36 bytes, so that's only 28 reads per call, and about 1,430 calls for the full list. `batchSize: 0` turns that off, so my chunk size is the real one."

**Type part B**, the worker:

```js
  const done = [];
  let next = 0;

  async function worker() {
    while (next < chunks.length) {
      const i = next++;
      done[i] = await client.multicall({
        contracts: chunks[i],
        allowFailure: true,
        blockNumber: cfg.block,
        batchSize,
      });
      const bad = done[i].filter((r) => r.status === "failure").length;
      console.log(`  chunk ${i + 1}/${chunks.length}: ${bad} failed`);
    }
  }
```

| Line | Say |
| --- | --- |
| `let next = 0` | "All workers share this number. It's the next chunk nobody has taken." |
| `const i = next++` | "Take a chunk and move the number in one step. There's no `await` in between, so two workers can't take the same chunk." |
| `done[i] =` | "I save by position, not with `push`. Chunks finish in any order, but my results stay in order." |
| `allowFailure: true` | "Without it, one bad read throws and I lose the whole chunk. With it, each read comes back as success or failure." |
| `blockNumber` | "Every chunk reads the same block, so all balances are from the same moment." |

**Type part C**, start the workers:

```js
  await Promise.all(Array.from({ length: concurrency }, worker));
```

**Say:** "Concurrency 4 means 4 workers. Each one takes a new chunk when it finishes the last one."

**Type part D**, the results:

```js
  const results = done.flat();
  const failed = [];
  results.forEach((r, i) => {
    if (r.status === "failure")
      failed.push([calls[i].wallet, calls[i].symbol, r.error.shortMessage]);
  });

  const n = cfg.tokens.length;
  const balances = wallets.map((_, w) =>
    results.slice(w * n, w * n + n).map((r) => r.result),
  );
  return { balances, failed };
}
```

**Say:**
- "Result `i` is the answer to call `i`. So a failed result finds its wallet and token in the same place."
- "I use `shortMessage` because viem's full error prints my RPC URL, with the key."
- "Each wallet has 4 results in a row. Wallet 0 is results 0 to 3, wallet 1 is 4 to 7."

**Say what happens when a chunk fails:**
1. "There are two kinds of failure. If one read fails, like a bad token, only that read is marked."
2. "If the whole `eth_call` fails, like a 429, viem marks every read in that chunk as failed. The other workers carry on."
3. "Every failed read goes in the `failed` list with its wallet and token."
4. "Later, `run.js` sees that list and refuses to write scores. A failed read is unknown. It's not zero."

### 2.3 Check the maths with 100 wallets (2.5 min, clock 21:00)

**Paste:** `scripts/bench.js`. Run `npm run sample`. It takes about 60 seconds.

**Say while it runs:** "`measure` runs one strategy, counts requests, credits and failures, and projects them to the full list. It waits 10 seconds between tests so one test doesn't use up the next one's credits."

**See:**

| Label | Reads | Requests | Credits | Full run |
| --- | --- | --- | --- | --- |
| single calls | 100 | 100 | 8,000 | 3,200,000 |
| JSON-RPC batch | 100 | 1 | 8,000 | 3,200,000 |
| multicall | 400 | 1 | 80 | 8,000 |

If the batch row shows some failed reads, say: "Infura accepted the batch, but some items inside it failed. So a batch can also fail in part." `rateLimited` stays 0 because it only counts whole requests.

**Say:** "Infura accepts a batch of 100. It's much faster than single calls, 1 request, but the same 8,000 credits. Multicall did 4 times more reads for 80 credits. So the maths was right, and I use multicall."

### 2.4 Chunk size and concurrency (4 min, clock 23:30)

**Run** `npm run bench`. It takes about 95 seconds.

**Say while it runs:** "I test 250, 500 and 1,000 reads per call, with 2 and 4 calls at once, on 1,000 wallets. The last row is viem's default on 2,500 wallets. No pacer and no retries, so I see the real failures. All at the pinned block."

**See:** some rows have `failed` and `rateLimited` above 0. Pick one and divide on screen: `failed / rateLimited`. You get the reads per call: 250 in a 250 row, 28 in the default row.

**Say:**
- "429 means too many requests. Look: failed reads divided by 429s is the chunk size. So this is what I said before: when one `eth_call` fails, every read inside it is marked as failed."
- "The default row sent 358 calls at once, because it only puts 28 reads in each call. The same work with 500 reads per call is 20 calls."

**The 429s change from run to run.** In 5 test runs on your key, 4 had them, and not always in the same rows. If you see none, say: "No 429s this time, but the default row asked for 28,640 credits at once, and my limit is 500 per second. I won't build on luck."

**Choose:**

| Chunk | Calls for 40,000 reads | Credits | Reads lost if one call fails |
| --- | --- | --- | --- |
| 250 | 160 | 12,800 | 250 |
| 500 | 80 | 6,400 | 500 |
| 1,000 | 40 | 3,200 | 1,000 |

**Type** in `config.js`, after `creditsPerDay`:

```js

  fetch: { chunkSize: 500, concurrency: 4 },
```

**Say:**
- "All three fit my limits, so I don't need the biggest one. 500 costs half of 250, and loses half as much as 1,000 when a call fails."
- "Concurrency 4, because one call takes up to about a second. With 2, I'd wait on the network and not use my credits."
- "I don't choose by the 429s. They come from sending too fast, and they move between rows when I run it again. A different chunk size won't fix that. A pacer will."

If the table shows a clearly better setting than 500 x 4, choose that one and say why. Then use your numbers in 3.6.

### 2.5 Build the pacer and the retries (5 min, clock 27:30)

**Say first:** "What failed? Not the reads. The speed. So the main fix is to slow down, not to retry more. If I only retry, the retries also use credits and make it worse."

**Type 1**, in `config.js` after `fetch`:

```js

  paceAt: 450,
  retryCount: 3,
  retryDelay: 1000,
  timeout: 20_000,
```

**Type 2**, the first line of `src/rpc.js`:

```js
import { setTimeout as sleep } from "node:timers/promises";
```

**Type 3**, change the `makeClient` line:

```js
export function makeClient({ paced = true, batch = false } = {}) {
```

**Type 4**, under `const stats`:

```js
  let nextFree = 0;
```

**Type 5**, in `onRequest` under `stats.credits += credits;`:

```js
    if (!paced) return;

    const now = Date.now();
    const start = Math.max(now, nextFree);
    nextFree = start + (credits / cfg.paceAt) * 1000;
    await sleep(start - now);
```

| Line | Say |
| --- | --- |
| `paceAt: 450` | "The limit is 500. I stay 10% below, because Infura's clock is not exactly my clock." |
| `if (!paced) return` | "The tests can turn the pacer off. The real run never does." |
| `nextFree` | "The time when the next request can start. Like a queue with one door." |
| `Math.max(now, nextFree)` | "If the door is free, I start now. If not, I start when it's free." |
| `credits / paceAt * 1000` | "How long this request keeps the door. 80 / 450 is 178 milliseconds." |
| `nextFree = …` before `await` | "I book my place before I wait. If I waited first, four workers could book the same place." |
| `sleep(start - now)` | "viem waits for this function before it sends. So the request really waits." |

**Work it out on screen** for 4 workers that start together:

| Request | Starts at | Next one can start at |
| --- | --- | --- |
| 1 | 0 ms | 178 ms |
| 2 | 178 ms | 356 ms |
| 3 | 356 ms | 533 ms |
| 4 | 533 ms | 711 ms |

**Say:** "This is also why I count batch items. A batch of 100 is 8,000 credits, so it keeps the door for almost 18 seconds. If I counted it as 1 request, the pacer would be wrong."

**Type 6**, in `http(...)`, replace `retryCount: 0,`:

```js
    retryCount: paced ? cfg.retryCount : 0,
    retryDelay: cfg.retryDelay,
    timeout: cfg.timeout,
```

**Say:**
- "The pacer stops most 429s. Retries are for what's left: the odd 429, a lost connection, a timeout, a server error."
- "Three retries, after 1, 2 and 4 seconds. viem doesn't retry a revert, because the answer would be the same."
- "A retry also goes through `onRequest`, so it's paced and counted too."
- "The timeout includes the time in the queue. With 4 workers the longest wait is about half a second, so 20 seconds is safe."

### 2.6 Test the pacer and a broken token (2 min, clock 32:30)

**Run** `npm run paced`. **See:** 0 failed, 8 requests, 640 credits. If `rateLimited` is 1 or 2, you'll have 1 or 2 extra requests. Say: "The pacer stopped most of them, and the retry fixed the rest. Nothing failed."

**Then** change the DAI `address` in `config.js` to `0x0000000000000000000000000000000000000001` and run `npm run paced` again.

**See:** 125 failed in every chunk, 1,000 of 4,000 in total.

**Say:** "I broke one token on purpose. 500 reads divided by 4 tokens is 125, so only DAI failed. The other 375 reads in each chunk are fine. That's `allowFailure`."

**Undo the DAI address.** Save the file.

---

## Phase 3: score and verify (11 min)

### 3.1 Decimals and scoring (3 min, clock 34:30)

**Paste:** `readTokens` at the bottom of `src/rpc.js` (3.1a).

**Say:** "Decimals belong to the token, not to the wallet. So I read them once per token: 3 calls, not 30,000. USDC and USDT have 6, DAI has 18."

**Type** a new file, `src/score.js`:

```js
import { formatUnits, parseUnits } from "viem";

const POINT_DECIMALS = 6;

export function tokenPoints(balance, token) {
  const min = parseUnits(token.min, token.decimals);
  const cap = parseUnits(token.cap, token.decimals);
  const multiplier = parseUnits(token.multiplier, POINT_DECIMALS);

  if (balance < min) return 0n;
  const counted = balance > cap ? cap : balance;
  return (counted * multiplier) / 10n ** BigInt(token.decimals);
}
```

**Paste:** `scoreWallet` below it (3.1b).

**Say:**
- "`parseUnits` turns the threshold into the token's smallest unit. 1 USDC is 1 with 6 zeros, 1 DAI is 1 with 18 zeros."
- "Below the minimum is 0 points. Above the cap, I only count the cap."
- "Everything is BigInt. I multiply first and divide last, and the division always rounds down. So it's exact, and the same every time."

### 3.2 Test the thresholds (1 min, clock 37:30)

**Paste:** `test/score.test.js`. Run `npm test`. **See:** 2 pass.

**Say:** "The same test runs with 6 and with 18 decimals. I check 1 unit below, exactly on, and 1 unit above the minimum and the cap. This is where a float would be wrong."

### 3.3 Finish `run.js` (2 min, clock 38:30)

**Paste:** the two imports (3.3a), then the read part at the bottom (3.3b).

**Type** below it:

```js

if (failed.length) {
  await writeCsv("failed.csv", [["address", "token", "error"], ...failed]);
  console.error(`FAILED: ${failed.length} reads, no scores written`);
  process.exitCode = 1;
```

**Paste:** the `else` part and the report right after it (3.3c).

**Say:** "If any read failed, I write which ones, and I don't write scores. If I counted them as zero, a real holder would lose points and nobody would see it. Scores are written only when all 40,000 reads worked."

### 3.4 Pin, run, spot-check (3 min, clock 40:30)

**Paste:** `scripts/spot-check.sh` (3.4a).

**Say:** "This takes the 3 wallets with the most points and reads them again with a different tool, Foundry's `cast`, through a different provider, at the same block. The pipeline itself only uses Infura."

**Run** 3.4b. Put the finalized number in `config.js` as `block: <number>n,` and save.

**Say:** "I pin a finalized block, so it can't change. Every read in both runs uses it."

> **Do the next two commands without a break.** The second RPC only serves the last 100 blocks or so. If head minus finalized is more than 90, wait a few minutes for a newer finalized block before you pin.

**Run** `npm start`, then **straight away** `npm run spot-check`.

**See:** `failedReads: 0`, `inTime: true`, about 20 to 30 seconds. Then 12 lines with `ok`.

### 3.5 Run 2 and compare (1 min, clock 43:30)

**Run** 3.5. **See:** `byte-identical`.

**Say:** "`cmp` compares every byte. Same block, sorted list, BigInt maths, so the two files are the same."

### 3.6 Credits, then close (1 min, clock 44:30)

**Run** `node -p "(40000 / 500 + 3) * 80"`. **See:** 6640, the same as `credits` in the run report.

**Say:** "In phase 2 I worked out 80 calls. Plus 3 for decimals, that's 83 calls and 6,640 credits. The report says the same."

If the report is 80 or 160 higher, say: "That's one or two retries. They're paced and counted like any other request."

**Close:** "I started with 43,220 calls and over 2 hours. Now it's 83 calls and about half a minute. And if one read fails, I get a list of failures, not wrong scores."

---

## If you're running late

| At this step | You should be at | If you're late |
| --- | --- | --- |
| 2.1 | 12:00 | In 1.6, show 2 rejected rows, not 4 |
| 2.2 | 14:00 | Copy part A from this guide. Always type part B, the worker |
| 2.3 | 21:00 | Choose the setting in 2.4 while the bench is still running the last rows |
| 3.1 | 34:30 | Skip the broken token in 2.6 and only explain it |
| 3.4 | 40:30 | Never skip 3.4, 3.5 or 3.6. Use your 4 spare minutes |

## If something goes wrong

| You see | Do this |
| --- | --- |
| `cast: command not found` | `export PATH="$HOME/.foundry/bin:$PATH"` |
| `Archive requests require a personal token` in the spot-check | The block is too old for the second RPC. Pin a new one, then run `npm start` and the spot-check again |
| `FAILED: … reads, no scores written` | Open `out/failed.csv` and explain it. Then run `npm start` again |
| `paced` or `npm start` shows a few `rateLimited` but 0 failed | Fine. The retries handled it. Say so |

## Workflow checklist

Every point from your workflow description, and where it's on camera.

| Point | Step |
| --- | --- |
| Run the Odin script's approach on 200 rows: defects and projected time | 1.1, 1.4 |
| EIP-55 validation | 1.5 |
| Deduplicate on the checksummed form | 1.5 |
| Rejects file with reasons | 1.6 |
| Clean count sets the phase 2 read volume | 1.6 |
| Work out per-read credits and time | 2.1 |
| Confirm with the 100-address sample | 2.3 |
| Infura bills every batch item; Multicall3 is one billed call | 1.3, 2.1, 2.3 |
| Build the viem multicall fetcher | 2.2 |
| viem chunks by bytes, not by call count | 2.2 part A, 2.4 |
| Chunk and concurrency tests at the pinned block, pick settings | 2.4 |
| Pacer around viem's transport, plus retry options, based on what failed | 2.5 |
| `allowFailure`, so one bad token doesn't fail a chunk | 2.2 part B, 2.6 |
| Failed reads flagged, not scored as zero | 2.2 part D, 3.3 |
| Decimals once per token | 3.1 |
| BigInt thresholds with real decimals | 3.1 |
| Bad checksums rejected, not lowercased | 1.5, 1.6 |
| Fixture test: 1 below, on and above, 6 and 18 decimals | 3.2 |
| All 10,000 addresses twice, compared with `cmp` | 3.4, 3.5 |
| 3 wallets checked with `cast` through the second RPC | 3.4 |
| Report's credits against the phase 2 maths | 3.6 |
