# Reads the top 3 wallets again with a different tool (cast) through a different provider,
# at the same block, and compares every balance with scores.csv.
source .env
block=$(node -p "require('./out/run-report.json').block")

compare() { # token, balance in scores.csv, balance from cast
  if [ "$2" = "$3" ]; then echo "  $1 ok $2"; else echo "  $1 DIFFERENT scores.csv: $2 cast: $3"; fi
}
token() { # token address: one balanceOf call. cut drops the [1.2e7] cast adds after the number
  cast call "$1" "balanceOf(address)(uint256)" "$wallet" --block "$block" -r "$SECOND_RPC_URL" | cut -d " " -f 1
}

tail -n +2 out/scores.csv | sort -t, -k6 -gr | head -3 > out/top3.csv
while IFS=, read -r wallet eth usdc usdt dai points; do
  echo "$wallet: $points points"
  compare ETH "$eth" "$(cast balance "$wallet" --block "$block" -r "$SECOND_RPC_URL")"
  compare USDC "$usdc" "$(token 0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48)"
  compare USDT "$usdt" "$(token 0xdAC17F958D2ee523a2206206994597C13D831ec7)"
  compare DAI "$dai" "$(token 0x6B175474E89094C44Da98b954EedeAC495271d0F)"
done < out/top3.csv
