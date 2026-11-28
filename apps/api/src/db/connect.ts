import mongoose from "mongoose";
import { config } from "../config";

export async function connectDb(uri = config.mongoUri): Promise<void> {
  if (!uri) throw new Error("MONGODB_URI is not set (see .env.example)");
  await mongoose.connect(uri);
}
