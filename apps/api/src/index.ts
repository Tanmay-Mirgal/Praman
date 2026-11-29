import { createApp } from "./app";
import { config } from "./config";
import { connectDb } from "./db/connect";
import { attachInterviewSocket } from "./modules/aimock/ws";
import { startSweeper } from "./modules/aimock/lifecycle";

async function main() {
  await connectDb();
  const server = createApp().listen(config.port, () => {
    console.log(`Praman API listening on :${config.port}`);
  });
  attachInterviewSocket(server); // real-time interview room (WebSocket)
  startSweeper();
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
