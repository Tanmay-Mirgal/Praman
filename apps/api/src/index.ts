import { createApp } from "./app";
import { config } from "./config";
import { connectDb } from "./db/connect";

async function main() {
  await connectDb();
  createApp().listen(config.port, () => {
    console.log(`Praman API listening on :${config.port}`);
  });
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
