import { parseUnits, formatUnits } from "viem";

const POINT_DECIMALS = 6; // points are integers of 1e-6 until they're written out

// Config strings to BigInt base units, using the token's on-chain decimals.
export const prepare = (t) => ({
  ...t,
  min: parseUnits(t.min, t.decimals),
  cap: parseUnits(t.cap, t.decimals),
  mul: parseUnits(t.multiplier, POINT_DECIMALS),
});

export function tokenPoints(balance, t) {
  if (balance < t.min) return 0n;
  const held = balance > t.cap ? t.cap : balance;
  return (held * t.mul) / 10n ** BigInt(t.decimals); // BigInt division floors: exact and repeatable
}

export const scoreWallet = (balances, tokens) =>
  formatUnits(
    tokens.reduce((sum, t, i) => sum + tokenPoints(balances[i], t), 0n),
    POINT_DECIMALS,
  );
