import "express-async-errors";
import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import { config } from "./config";
import { errorHandler, notFoundHandler } from "./middleware/error";
import { authRouter } from "./modules/auth/router";
import { auditRouter } from "./modules/audit/router";
import { consentRouter } from "./modules/consent/router";
import { githubRouter } from "./modules/github/router";
import { skillsRouter } from "./modules/skills/router";
import { vivaRouter } from "./modules/viva/router";
import { approvalsRouter, attestationsRouter } from "./modules/approvals/router";
import { adminRouter } from "./modules/admin/router";
import { rulesRouter } from "./modules/rules/router";
import { drivesRouter } from "./modules/drives/router";
import { decisionsRouter } from "./modules/decisions/router";
import { appealsRouter } from "./modules/appeals/router";
import { dashboardRouter } from "./modules/dashboard/router";
import { jdRouter } from "./modules/jd/router";
import { recruiterRouter } from "./modules/recruiter/router";
import { resumeRouter } from "./modules/resume/router";
import { gapRouter } from "./modules/gap/router";
import { pipelineRouter } from "./modules/pipeline/router";
import { reportsRouter } from "./modules/reports/router";
import { mockRouter } from "./modules/mock/router";
import { predictRouter } from "./modules/predict/router";
import { mailRouter } from "./modules/mail/router";
import { credentialsRouter, publicRouter } from "./modules/credentials/router";
import { privacyRouter } from "./modules/privacy/router";

export function createApp() {
  const app = express();
  app.use(cors({ origin: config.webOrigin, credentials: true }));
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });
  app.use("/api/public", publicRouter); // unauthenticated: signed skill proofs only
  app.use("/api/auth", authRouter);
  app.use("/api/consent", consentRouter);
  app.use("/api/github", githubRouter);
  app.use("/api", skillsRouter); // /skills/catalog, /me/skills, /skills/:id/explain
  app.use("/api/viva", vivaRouter);
  app.use("/api/approvals", approvalsRouter);
  app.use("/api/attestations", attestationsRouter);
  app.use("/api", gapRouter); // /roles, /me/gap
  app.use("/api", drivesRouter); // /drives, /me/drives
  app.use("/api", pipelineRouter); // /me/applications, /drives/:id/pipeline, /applications/*
  app.use("/api/reports", reportsRouter);
  app.use("/api/mail", mailRouter);
  app.use("/api", credentialsRouter); // /me/credentials
  app.use("/api", privacyRouter); // /me/purposes, /me/export, /me/erase
  app.use("/api", mockRouter); // /mock/*, /me/mock
  app.use("/api", predictRouter); // /predict/*, /me/support-plan, /mentor/support-students
  app.use("/api/decisions", decisionsRouter);
  app.use("/api/appeals", appealsRouter);
  app.use("/api/rules", rulesRouter);
  app.use("/api/jd", jdRouter);
  app.use("/api/dashboard", dashboardRouter);
  app.use("/api/recruiter", recruiterRouter);
  app.use("/api/resume", resumeRouter);
  app.use("/api/audit", auditRouter);
  app.use("/api/admin", adminRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
