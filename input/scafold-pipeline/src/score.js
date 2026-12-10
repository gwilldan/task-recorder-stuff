import { formatUnits, parseUnits } from "viem";

const POINT_DECIMALS = 6; // points are whole numbers of 0.000001 until they're written out

export function tokenPoints(balance, token) {
  // Config strings to BigInt base units, with the token's real decimals:
  // "1" USDC is 1000000n, "1" DAI is 1000000000000000000n.
  const min = parseUnits(token.min, token.decimals);
  const cap = parseUnits(token.cap, token.decimals);
  const multiplier = parseUnits(token.multiplier, POINT_DECIMALS);

  if (balance < min) return 0n;
  const counted = balance > cap ? cap : balance;
  // Multiply first, divide last. BigInt division rounds down: exact and repeatable.

  // return threshhold math
  // return (counted * multiplier) / 10n ** BigInt(token.decimals);
}

export function scoreWallet(balances, tokens) {
  let total = 0n;
  tokens.forEach((t, i) => (total += tokenPoints(balances[i], t)));
  return formatUnits(total, POINT_DECIMALS);
}
