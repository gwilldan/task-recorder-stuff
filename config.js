import dotenv from "dotenv";

dotenv.config({ quiet: true });

// Everything you tune lives here. Amounts are decimal strings, never floats.
export default {
  input: "raw-addresses.csv",

  // Checked only when a client is made, so offline steps need no .env.
  get rpcUrl() {
    if (!process.env.INFURA_URL) throw new Error("Set INFURA_URL in .env");
    return process.env.INFURA_URL;
  },

  // Every read happens at this finalized block, so two runs give the same answer.
  // Re-pin: cast block finalized -f number -r $INFURA_URL
  block: 26514357n,

  // points = min(balance, cap) * multiplier, and 0 below min. Units are whole tokens.
  tokens: [
    { symbol: "ETH", multiplier: "0.1", min: "0.01", cap: "1000" },
    {
      symbol: "USDC",
      address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
      multiplier: "0.01",
      min: "1",
      cap: "1000000",
    },
    {
      symbol: "USDT",
      address: "0xdAC17F958D2ee523a2206206994597C13D831ec7",
      multiplier: "0.05",
      min: "1",
      cap: "1000000",
    },
    {
      symbol: "DAI",
      address: "0x6B175474E89094C44Da98b954EedeAC495271d0F",
      multiplier: "0.03",
      min: "1",
      cap: "1000000",
    },
  ],

  // Reads per eth_call, and eth_calls in flight. Set these from `npm run bench`.
  fetch: { chunkSize: 250, concurrency: 4 },

  provider: {
    creditsPerCall: 80, // eth_call and eth_getBalance on Infura; each batch item is billed
    limitPerSec: 500, // Infura free tier
    paceAt: 450, // our pacer stays below the limit
    creditsPerDay: 3_000_000,
    timeoutMs: 20_000,
    retryCount: 3, // viem retries 429s, timeouts and 5xx; never reverts
    retryDelayMs: 1_000, // doubles on each retry
  },

  maxRunSeconds: 300,
};
