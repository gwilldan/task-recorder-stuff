const fs = require("fs/promises");
const path = require("path");

console.log("checking wallet values...");

let totalValues = 0;
let addressCount = 0;

const main = async () => {
  const filePath = path.join(__dirname, "raw-addresses.csv");
  const fileContent = (await fs.readFile(filePath, "utf-8"))
    .replaceAll("\r", "")
    .split("\n");

  console.log("Total addresses:", fileContent.length);

  for (const address of fileContent) {
    addressCount++;
    const options = {
      method: "GET",
      headers: {
        "X-API-Key": process.env.MORALIS_API_KEY,
      },
    };

    const res = await fetch(
      `https://deep-index.moralis.io/api/v2.2/wallets/${address}/net-worth`,
      options,
    );

    if (!res.ok)
      return console.error("Error fetching data:", res.status, res.statusText);

    const data = await res.json();
    const value = Number(data.total_networth_usd) || 0;
    totalValues += value;
    console.log(
      `Checking address ${addressCount}: ${address}`,
      "value:",
      value,
      "total:",
      totalValues,
    );

    await new Promise((resolve) => setTimeout(resolve, 500));
  }


};

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
