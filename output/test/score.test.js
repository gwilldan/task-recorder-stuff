import assert from "node:assert/strict";
import { test } from "node:test";
import { parseUnits } from "viem";
import { tokenPoints } from "../src/score.js";

// Same rules for USDC-like (6) and DAI-like (18) tokens, 1 base unit around each edge.
for (const decimals of [6, 18]) {
  test(`${decimals} decimals: 1 unit below, on and above min and cap`, () => {
    const token = { decimals, min: "10", cap: "1000", multiplier: "0.01" };
    const min = parseUnits("10", decimals);
    const cap = parseUnits("1000", decimals);

    assert.equal(tokenPoints(min - 1n, token), 0n);
    assert.equal(tokenPoints(min, token), 100_000n); // 10 * 0.01 = 0.1 points
    assert.equal(tokenPoints(min + 1n, token), 100_000n);

    assert.equal(tokenPoints(cap - 1n, token), 9_999_999n); // rounds down
    assert.equal(tokenPoints(cap, token), 10_000_000n); // 1000 * 0.01 = 10 points
    assert.equal(tokenPoints(cap + 1n, token), 10_000_000n); // capped
  });
}
