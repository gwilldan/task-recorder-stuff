import dotenv from "dotenv";

dotenv.config({ quiet: true });
if (!process.env.INFURA_URL) throw new Error("Set INFURA_URL in .env");

// Everything you tune lives here. Amounts are strings, never floats.
export default {
  input: "../raw-addresses.csv",
  rpcUrl: process.env.INFURA_URL,

  // Every read happens at this finalized block, so two runs give the same answer.
  block: 26596500n,

  // points = min(balance, cap) * multiplier, and 0 below min. Units are whole tokens.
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

  // Infura's free tier.
  creditsPerCall: 80, // the price of one eth_call or one eth_getBalance
  creditsPerSecond: 500,
  creditsPerDay: 3_000_000,

  // Reads per eth_call, and eth_calls in flight. Chosen from `npm run bench`.
  fetch: { chunkSize: 500, concurrency: 4 },

  // Added because the bench showed 429s.
  paceAt: 450, // credits per second we allow ourselves: 10% under the limit
  retryCount: 3, // viem retries 429s, timeouts and 5xx, never reverts
  retryDelay: 1000, // ms, doubles each time: 1 s, 2 s, 4 s
  timeout: 20_000, // ms, and it includes the time spent waiting in the pacer
};
