import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

let server: MongoMemoryServer | undefined;

export async function startTestDb(): Promise<void> {
  server = await MongoMemoryServer.create({ instance: { launchTimeout: 120_000 } });
  await mongoose.connect(server.getUri(), { dbName: "praman_test" });
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
}

export async function stopTestDb(): Promise<void> {
  await mongoose.disconnect();
  await server?.stop();
}
