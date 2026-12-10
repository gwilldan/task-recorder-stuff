import { formatUnits, parseUnits } from "viem";

const POINT_DECIMALS = 6; 

export function tokenPoints(balance, token) {

  const min = parseUnits(token.min, token.decimals);
  const cap = parseUnits(token.cap, token.decimals);
  const multiplier = parseUnits(token.multiplier, POINT_DECIMALS);

  if (balance < min) return 0n;
  const counted = balance > cap ? cap : balance;
  // Multiply first, divide last. BigInt division rounds down: exact and repeatable.

  // return threshhold math
}

export function scoreWallet(balances, tokens) {
  let total = 0n;
  tokens.forEach((t, i) => (total += tokenPoints(balances[i], t)));
  return formatUnits(total, POINT_DECIMALS);
}
