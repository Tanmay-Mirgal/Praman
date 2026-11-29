import "express-async-errors";
import express from "express";
import cors from "cors";
import { config } from "./config";
import { errorHandler, notFoundHandler } from "./middleware/error";
import { toNodeHandler } from "better-auth/node";
import { getAuth } from "./modules/auth/betterAuth";
import { authRouter } from "./modules/auth/router";
import { consentRouter } from "./modules/consent/router";
import { githubRouter } from "./modules/github/router";
import { profileRouter } from "./modules/profile/router";
import { roadmapRouter } from "./modules/roadmap/router";
import { drivesRouter } from "./modules/drives/router";
import { officerRouter } from "./modules/officer/router";
import { aiMockRouter } from "./modules/aimock/router";
import { privacyRouter } from "./modules/privacy/router";
import { shareRouter } from "./modules/share/router";
import { skillTestRouter } from "./modules/skilltests/router";
import { assessmentRouter } from "./modules/assessments/router";
import { jdRouter } from "./modules/jd/router";
import { emailRouter } from "./modules/email/router";
import { signoffRouter } from "./modules/signoff/router";
import { appealsRouter } from "./modules/appeals/router";
import { targetsRouter } from "./modules/targets/router";
import { cohortRouter } from "./modules/cohort/router";
import { interventionsRouter } from "./modules/interventions/router";

export function createApp() {
  const app = express();
  app.use(cors({ origin: config.webOrigin, credentials: true }));
  // Better Auth owns only the OAuth callback; it must see the raw request, so it is mounted before the body parser.
  app.get("/api/auth/callback/:provider", (req, res) => void toNodeHandler(getAuth())(req, res));
  app.use(express.json({ limit: "1mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });
  app.use("/api/auth", authRouter);
  app.use("/api", shareRouter); // /me/share, /public/profile/:token. Mounted before routers that require a session on every path.
  app.use("/api/consent", consentRouter);
  app.use("/api/github", githubRouter);
  app.use("/api", profileRouter); // /me/profile/*, /me/resume/*, /me/onboarding/*
  app.use("/api", roadmapRouter); // /me/roadmap
  app.use("/api", emailRouter); // /email/status, /drives/:id/email-batches, /email-batches/:id/retry-failed
  app.use("/api", jdRouter); // POST /drives/parse-jd (before drivesRouter, which requires auth on every path)
  app.use("/api", targetsRouter); // /me/targets
  app.use("/api", appealsRouter); // /me/drives/:id/appeals, /me/appeals, /drives/:id/appeals, /appeals/:id/decide (per-route role guards)
  app.use("/api", drivesRouter); // /drives/*, /me/drives, /me/applications, /me/interviews
  app.use("/api/aimock", aiMockRouter); // AI Mock Interview: sessions, rounds, reports
  app.use("/api", skillTestRouter); // /me/skill-tests/*, /me/badges
  app.use("/api", assessmentRouter); // /me/assessments/*: bundle assessments and drive qualifiers
  app.use("/api", privacyRouter); // /me/purposes, /me/export, /me/erase
  app.use("/api", signoffRouter); // /me/signoffs, /officer/signoffs (per-route role guards; mounted before the officer router)
  app.use("/api", cohortRouter); // /officer/cohort/heatmap, /officer/demand (guards inside)
  app.use("/api", interventionsRouter); // /officer/interventions/* (guards inside)
  app.use("/api/officer", officerRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
