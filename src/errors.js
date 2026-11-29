import { homedir } from "node:os";

// Print only the error's message: a stack trace carries absolute paths (your home
// folder's name), and viem's full message carries the RPC URL with its API key.
process.on("uncaughtException", (e) => {
  const message = String(e?.shortMessage ?? e?.message ?? e)
    .replaceAll("file://", "")
    .replaceAll(homedir(), "~");
  console.error(`${e?.name ?? "Error"}: ${message}`);
  process.exit(1);
});
