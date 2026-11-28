import { test } from "node:test";
import assert from "node:assert/strict";
import { normalize } from "../src/normalize.js";
import { prepare, tokenPoints } from "../src/score.js";

test("normalize: every defect gets a reason, duplicates match on the checksum", () => {
  const good = "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045";
  const { clean, rejects } = normalize([
    good,
    ` ${good.toLowerCase()} `, // same address, lowercase with whitespace
    "0x" + good.slice(2).toUpperCase(), // same address, all caps: no checksum claim
    "",
    good.replace("d8dA", "d8DA"), // one character's case flipped
    good.slice(0, 41), // truncated
    "dirty-row",
    "7EcDhSYGxXyscszYEp35KHN8vvw3svAuLKTzXwCFLtV", // Solana
  ]);
  assert.deepEqual(clean, [good]);
  assert.deepEqual(
    rejects.map((r) => r[2]),
    [
      "duplicate",
      "duplicate",
      "empty",
      "bad_checksum",
      "not_an_evm_address",
      "not_an_evm_address",
      "not_an_evm_address",
    ],
  );
});

// Fixed fixtures, so changing config.js doesn't break the tests.
const usdc = prepare({
  multiplier: "0.01",
  min: "10",
  cap: "100000",
  decimals: 6,
});
const dai = prepare({
  multiplier: "0.03",
  min: "10",
  cap: "100000",
  decimals: 18,
});

test("USDC (6 decimals): 1 unit below, on and above min and cap", () => {
  const one = 10n ** 6n;
  assert.equal(tokenPoints(10n * one - 1n, usdc), 0n);
  assert.equal(tokenPoints(10n * one, usdc), 100000n); // 10 x 0.01 = 0.1 points
  assert.equal(tokenPoints(10n * one + 1n, usdc), 100000n);
  assert.equal(tokenPoints(100000n * one - 1n, usdc), 999_999999n);
  assert.equal(tokenPoints(100000n * one, usdc), 1000_000000n); // capped at 1,000 points
  assert.equal(tokenPoints(100000n * one + 1n, usdc), 1000_000000n);
});

test("DAI (18 decimals): same edges, beyond 2^53 with no precision loss", () => {
  const one = 10n ** 18n;
  assert.equal(tokenPoints(10n * one - 1n, dai), 0n);
  assert.equal(tokenPoints(10n * one, dai), 300000n); // 10 x 0.03 = 0.3 points
  assert.equal(tokenPoints(10n * one + 1n, dai), 300000n);
  assert.equal(tokenPoints(100000n * one - 1n, dai), 2999_999999n);
  assert.equal(tokenPoints(100000n * one, dai), 3000_000000n);
  assert.equal(tokenPoints(100000n * one + 1n, dai), 3000_000000n);
});
