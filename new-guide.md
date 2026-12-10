# New recording guide

Your plan is the steps. **Type** blocks are the commented sections in your files. **Say** lines are for you to speak in your own words.

About 37 minutes as planned, or about 43 with the three extras at the end. The limit is 50.

**Before you record**
- Open a terminal in `input/scafold-pipeline`. Every command runs from there.
- Never open `.env` on camera.

---

## Phase 1: diagnose and clean (9 min)

### 1.1 The old script (2.5 min)

**Open** `checkAddressBalance.js` and point at each problem.

**Say:**
- "This is the old script. It sends one request per address, one after the other."
- "It sleeps 500 milliseconds each time. For 10,805 rows, that's 90 minutes of sleeping."
- "It doesn't skip the header, so the first address it checks is the word `claim_address`."
- "On the first error it returns, so one bad row stops the whole run."
- "It uses `Number`, and `|| 0` turns a missing value into zero."
- "There's no block number, so two runs can give two different answers."

**Run it on 200 rows** (about 50 seconds):

```bash
npm run diagnose
```

**Say:** "This is the old script's approach on the first 200 rows, pointed at Infura, because that's the provider I'm building for. One call per row, no validation, latest block. It counts errors instead of stopping, so I can see all the problems."

### 1.2 While it runs: clean the list (4 min)

**Open** `src/normalize.js`.

**Say what the old script doesn't do:**
- "It never checks if a row is an address. It never removes duplicates. And it never tells me what it skipped."

**Walk through `rejectReason`**, which is already there:
- "Empty rows are rejected first."
- "`strict: false` checks only the shape: 0x and 40 hex characters. Bitcoin, Solana and cut-off addresses stop here."
- "In EIP-55, the upper and lower case letters are the checksum. If mixed case fails the checksum, there's a typo. Many people just lowercase it. That hides the typo, and the points could go to a wallet nobody owns. So I reject it."

**Type** `normalize`:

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

**Say while you type:**
- "`i + 2`, because line 1 is the header. So the row number matches the file."
- "Each reject keeps its row, its value and the reason."
- "`getAddress` gives the checksummed form. I compare that, because the same wallet can be written in different cases."
- "For a duplicate, I also save the row where I first saw it."
- "I sort the clean list, so the output order never changes."

### 1.3 Back to the old script: the credit maths (2.5 min)

**Look at** the `diagnose` result:

| Field | About | Say |
| --- | --- | --- |
| `failed` | 5 | "Bad rows still cost a call each." |
| `duplicates` | 1 | "This wallet is paid for twice, and would get points twice." |
| `wrongAsNumber` | 28 | "`Number` is only exact up to 2^53. These balances are already wrong." |
| `credits` | 16,000 | "200 calls × 80 credits." |
| `msPerCall` | 240 | "About 50 seconds for only 200 calls." |

**Run** the clean step:

```bash
npm start
```

**See:** `clean: 10000, reads: 40000`, then an error at `makeClient`. **The error is expected.** Open `out/rejects.csv` and show row 93 (bad checksum) and row 198 (duplicate of row 163).

**Say:** "The clean step works: 10,000 good addresses and 805 rejected, each with a reason. Then it stops at `makeClient`, because that's what I build next."

**Run** the maths:

```bash
node -p "10000 * 4"
node -p "40000 * 80"
node -p "40000 * 80 / 500 / 60"
```

**Say:**
- "Each wallet needs 4 reads: ETH, USDC, USDT and DAI. So 10,000 wallets is 40,000 reads."
- "40,000 × 80 is 3.2 million credits. Infura gives me 3 million per day. So the old approach can't finish in one day."
- "And at 500 credits per second, it needs 107 minutes. My limit is 5."

---

## Phase 2: the read strategy (16 min)

### 2.1 Batching, and why I need my own client (2 min)

> **Careful with the word "batch".** A JSON-RPC batch does **not** save credits, because Infura bills every item in it. What saves credits is **Multicall3**. Say "chunk" for Multicall3, and "batch" only for JSON-RPC batches.

**Say, batching:**
- "There are two ways to group reads. The first is a JSON-RPC batch: 100 calls in one HTTP request. It saves time, but Infura runs and bills every item. 100 items is still 8,000 credits."
- "The second is Multicall3. It's a contract that does many reads inside one `eth_call`. So I take a chunk of 500 reads, send it as one RPC call, and pay 80 credits."
- "40,000 reads divided by 500 is 80 calls. That's 6,400 credits, not 3.2 million."

**Say, why my own client:**
- "viem doesn't count credits. I need to know what each run costs."
- "viem sends everything as fast as it can. Nothing keeps me under 500 credits per second."
- "Its default retries start after 150 milliseconds. That's too fast when the limit is per second."
- "With one client for everything, the tests and the real run use the same code. The tests can just turn the pacer off."

### 2.2 Rundown of `src/rpc.js` (4 min)

**Open** `src/rpc.js`.

**Say:** "Here is what I already have, and what I'm going to write. The credit counter, the pacer and the list of calls are done. I still need to write three parts: the transport, the workers, and the failed reads."

**Walk through `onRequest` line by line.** The last review asked for this, so don't skip it.

| Line | Say |
| --- | --- |
| `const items = …` | "The body is one call, or an array if it's a batch. I flatten it, so I always get a list. Infura bills every item, so I count items, not requests." |
| `credits = items * creditsPerCall` | "Each item costs 80." |
| `if (!paced) return` | "The bench can turn the pacer off. The real run never does." |
| `nextFree` | "The time when the next request can start. Like a queue with one door." |
| `Math.max(now, nextFree)` | "If the door is free, I start now. If not, I start when it's free." |
| `credits / cfg.paceAt * 1000` | "How long this request keeps the door. 80 / 450 is 178 milliseconds. I use 450 and not 500, to stay 10% under the limit." |
| `nextFree = …` before `await` | "I book my place before I wait. If I waited first, two workers could book the same place." |
| `await sleep(start - now)` | "viem waits for this function before it sends. So the request really waits." |

**Say the wait for 4 workers that start together:** "The first starts at 0, the next at 178 milliseconds, then 356, then 533."

**Then, quickly:**
- `buildCalls`: "One read per wallet per token. ETH isn't a contract, so I use Multicall3's own `getEthBalance`. I keep the wallet and symbol, so a failed read can tell me who it was."
- `chunks`: "I cut by number of reads. viem also cuts, but by bytes: 1,024 by default. That's only 28 reads per call, so about 1,430 calls. `batchSize = 0` turns that off."

### 2.3 Write the transport (3 min)

**Type** in `makeClient`:

```js
  const transport = http(cfg.rpcUrl, {
    batch,
    onFetchRequest: onRequest,
    onFetchResponse: (res) => {
      if (res.status === 429) stats.rateLimited++;
    },
    retryCount: paced ? cfg.retryCount : 0,
    retryDelay: cfg.retryDelay,
    timeout: cfg.timeout,
  });
  return { client: createPublicClient({ chain: mainnet, transport }), stats };
```

**Say:**
- "`onFetchRequest` runs before every HTTP request. That's how the pacer gets control. Retries go through it too, so they're also paced and counted."
- "429 means too many requests. I count them."
- "Three retries, after 1, 2 and 4 seconds. The pacer stops most 429s. Retries are for what's left: the odd 429, a lost connection, a timeout."
- "viem doesn't retry a revert, because the answer would be the same."
- "The timeout includes the time in the queue. With 4 workers the longest wait is about half a second, so 20 seconds is safe."

### 2.4 Write the workers (4 min)

**Type** in `readBalances`:

```js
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
  await Promise.all(Array.from({ length: concurrency }, worker));
```

| Line | Say |
| --- | --- |
| `const i = next++` | "All workers share `next`. I take a chunk and move the number in one step, with no `await` between. So two workers can't take the same chunk." |
| `done[i] =` | "I save by position, not with `push`. Chunks finish in any order, but my results stay in order." |
| `allowFailure: true` | "Without it, one bad read throws and I lose the whole chunk. With it, each read comes back as success or failure. So one bad token can't break the other three." |
| `blockNumber` | "Every chunk reads the same block, so all balances are from the same moment." |
| `Promise.all(…)` | "Concurrency 4 means 4 workers. Each one takes a new chunk when it finishes the last one." |

### 2.5 Write the failed reads (3 min)

**Type** below the workers:

```js
  const results = done.flat();
  const failed = [];
  results.forEach((r, i) => {
    if (r.status === "failure")
      failed.push([calls[i].wallet, calls[i].symbol, r.error.shortMessage]);
  });
```

**Say:**
- "Result `i` is the answer to call `i`. So a failed result finds its wallet and token in the same place."
- "I use `shortMessage`, because viem's full error prints my RPC URL with the key."
- `balances`, already there: "Each wallet has 4 results in a row. Wallet 0 is results 0 to 3, wallet 1 is 4 to 7."

**Say what happens when a chunk fails:**
1. "If the whole `eth_call` fails, viem first retries it three times."
2. "If it still fails, viem marks all 500 reads in that chunk as failed. The other workers carry on."
3. "Each failed read goes in this list with its wallet and token."
4. "Then `run.js` sees the list and doesn't write scores. A failed read is unknown. It's not zero."

*Extra A goes here.*

---

## Phase 3: score and verify (12 min)

### 3.1 Scoring (3 min)

**Open** `src/score.js`.

**Say, the conversions:**
- "On-chain, a balance is a whole number in the token's smallest unit. So 1 USDC is 1 with 6 zeros, and 1 DAI is 1 with 18 zeros."
- "I read the decimals from each token's contract. Once per token, 3 calls in total, not once per wallet."
- "`parseUnits` turns my minimum and cap from the config into the same unit. So I compare BigInt with BigInt, and never use a float."
- "The multiplier gets 6 decimals, so 0.01 becomes 10,000."
- "Below the minimum is 0 points. Above the cap, I only count the cap."

**Type** the last line of `tokenPoints`:

```js
  return (counted * multiplier) / 10n ** BigInt(token.decimals);
```

**Say:**
- "This is the scoring rule: balance times multiplier. Then I divide by the token's decimals to remove its extra zeros."
- "Example: 250 USDC. 250,000,000 × 10,000, divided by 1,000,000, is 2,500,000. With 6 decimals that's 2.5 points. And 250 × 0.01 is 2.5."
- "I multiply first and divide last. BigInt division always rounds down, so the answer is the same every time."

*Extra B goes here.*

### 3.2 Start and verify on 10,000 addresses (2.5 min)

**Open** `package.json` and `run.js`.

**Say:**
- "`start` runs the pipeline once: clean, read, score, report."
- "`verify` runs it twice, into two folders. Then `cmp` compares the two score files, byte by byte."
- "In `run.js`, if any read failed, I write `failed.csv` and no scores. If I counted a failed read as zero, a real holder would lose points and nobody would see it."

*For extra C, pin a fresh block now, right before you run this.*

**Run** (about 45 seconds):

```bash
npm run verify
```

**See:** in each report, `failedReads: 0`, `requests: 83`, `credits: 6640`, `inTime: true`. Then `scores.csv: byte-identical`.

**Say:**
- "The maths said 80 calls. Plus 3 for the decimals, that's 83 calls × 80 = 6,640 credits. The report says the same."
- "Same block, sorted list, BigInt maths. So two runs give exactly the same file."

If a report shows a few more requests, say: "Each extra request is one retry. It's paced and counted like the others."

*Extra C goes here, straight after verify.*

### 3.3 Same result with chunks of 1,000 (1.5 min)

**Change** `config.js`:

```js
  fetch: { chunkSize: 1000, concurrency: 4 },
```

**Run:**

```bash
npm start -- out/chunk1000
cmp out/scores.csv out/chunk1000/scores.csv && echo "byte-identical"
```

**See:** `requests: 43`, `credits: 3440`, then `byte-identical`.

**Say:** "I changed how I read, not what I read. Bigger chunks, half the calls, and the same file. So the chunk size only changes cost and speed, never the scores."

Compare `seconds` with the verify runs. In my test, 1,000 took 23 seconds and 500 took 17 to 19. If yours is similar, say: "Bigger chunks cost less, but they weren't faster."

**Change it back to 500.**

### 3.4 The bench: which chunk size and concurrency? (4.5 min)

**Open** `scripts/bench.js`.

**Say, the rundown:**
- "`measure` runs one setting with a new client. It records the time, the requests, the credits and the failures. Then it projects the credits to the full 10,000."
- "The pacer and the retries are off here, so I see the real failures."
- "It waits 10 seconds between tests, so one test doesn't use the next one's credits."
- "These two loops are the test: chunks of 250, 500 and 1,000, with concurrency 2 and 4, on 1,000 addresses, at the same pinned block."
- "The last row is viem's default chunk size, on 2,500 addresses, to compare."

**Run** (about 95 seconds):

```bash
npm run bench
```

**See:** some rows have `failed` and `rateLimited` above 0. Divide them: `failed / rateLimited` is the number of reads in one call. It's 250 in a 250 row, and about 28 in the default row.

**Say:**
- "Here are the 429s. Each one loses a full chunk, as I said before."
- "They come from sending too fast, and they move between rows when I run it again. So a different chunk size doesn't fix them. The pacer does. My two full runs had the pacer on, and no read failed."

| Chunk | Calls for 40,000 reads | Credits | Reads lost if one call fails |
| --- | --- | --- | --- |
| 250 | 160 | 12,800 | 250 |
| 500 | 80 | 6,400 | 500 |
| 1,000 | 40 | 3,200 | 1,000 |

**Say, the choice:**
- "All three fit my limits. 500 costs half of 250, and loses half as much as 1,000 when a call fails. So I keep 500."
- "Concurrency 4, because one call takes up to about a second. With 2, I'd wait on the network and not use my credits."

If no row has a 429, say: "No 429s this time. But the default row asked for 28,640 credits at once, and my limit is 500 per second. I won't build on luck."

### 3.5 Close (0.5 min)

**Say:** "The old approach needed 3.2 million credits and at least 107 minutes. Now it's 6,640 credits and less than a minute. And if a read fails, I get a list of failures, not wrong scores."

---

## Cross-check: old guide against this one

| Old guide | Here |
| --- | --- |
| 1.1 Problems in the old script | 1.1 |
| 1.2 Config walk-through | Dropped as a step. The settings are explained where they're used |
| 1.3 Type the credit counter | Removed, as you asked. Explained in 2.2 |
| 1.4 Old approach on 200 rows | 1.1 and 1.3 |
| 1.5 Validate and deduplicate | 1.2 |
| 1.6 Clean the real file, show rejects | 1.3 |
| 2.1 Credit maths | 1.3 and 2.1 |
| 2.2 Multicall worker and failed reads | 2.4 and 2.5 |
| 2.3 Sample with 100 addresses | **Not in your plan: extra A** |
| 2.4 Chunk and concurrency tests | 3.4 |
| 2.5 Pacer and retries | 2.2 (line by line) and 2.3 (typed) |
| 2.6 Broken token demo | Dropped. Explained in 2.4 |
| 3.1 Decimals and scoring | 3.1 |
| 3.2 Threshold test | **Not in your plan: extra B** |
| 3.3 No scores if a read fails | 2.5 and 3.2 |
| 3.4 Spot-check 3 wallets with `cast` | **Not in your plan: extra C** |
| 3.5 Two runs, `cmp` | 3.2 |
| 3.6 Credits against the maths | 3.2 |

## The three extras

Your workflow description promises all three, so I'd keep them. Together they take about 6 minutes.

### Extra A: sample with 100 addresses (2 min, after 2.5)

*Workflow description: "then confirm with the 100-address sample".*

```bash
npm run sample
```

**See** (about 60 seconds): single calls use 100 requests and 8,000 credits. The batch uses 1 request and 8,000 credits. Multicall does 400 reads with 1 request and 80 credits.

**Say:** "This confirms the maths. The batch was faster, but cost the same 8,000 credits. Multicall did 4 times more reads for 80."

### Extra B: threshold test (1.5 min, after 3.1)

*Workflow description: "A fixture test checks 1 unit below, on, and above thresholds for 6- and 18-decimal tokens".*

Your scaffold has no test file. **Before you record**, copy it in:

```bash
mkdir -p test && cp ../../output/test/score.test.js test/
```

On camera, open it and run:

```bash
node --test
```

**See:** 2 pass.

**Say:** "I check 1 unit below, exactly on, and 1 unit above the minimum and the cap. Once with 6 decimals, like USDC, and once with 18, like DAI. This is where a float would be wrong."

### Extra C: spot-check with `cast` (2.5 min, around 3.2)

*Workflow description: "I spot-check 3 wallets with Foundry's cast at the pinned block through a second RPC".*

**Before you record**, check that `cast --version` works. If not, run `export PATH="$HOME/.foundry/bin:$PATH"`.

**Before `npm run verify`**, pin a fresh block:

```bash
source .env
echo "head $(cast block-number -r $INFURA_URL), finalized $(cast block finalized -f number -r $INFURA_URL)"
```

Put the finalized number in `config.js` as `block: <number>n,`. Head minus finalized must be 85 or less. If it's more, wait a few minutes and run it again: your second RPC only serves the last 100 blocks or so.

**Straight after `npm run verify`**, run:

```bash
bash scripts/spot-check.sh
```

**See:** 3 wallets, 12 lines with `ok`.

**Say:** "I check the 3 wallets with the most points again, with a different tool, through a different provider, at the same block. The pipeline only uses Infura. The second RPC is only for this check. All 12 balances match."
