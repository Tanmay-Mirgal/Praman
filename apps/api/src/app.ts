import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import { config } from "./config";

export function createApp() {
  const app = express();
  app.use(cors({ origin: config.webOrigin, credentials: true }));
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  return app;
}
