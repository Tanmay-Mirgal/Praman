import { createApp } from "./app";
import { config } from "./config";
import { connectDb } from "./db/connect";
import { expireAllTenants } from "./modules/admin/router";

async function main() {
  await connectDb();
  const expired = await expireAllTenants();
  if (expired) console.log(`Expired ${expired} skill(s) on start.`);
  createApp().listen(config.port, () => {
    console.log(`Praman API listening on :${config.port}`);
  });
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
