// Starts the real API on a throw-away seeded in-memory DB in "recording mode": cache-only AI, and mail can never leave the machine.
// dotenv never overrides variables already present, so these win over the repo-root .env.
process.env.AI_CACHE_ONLY = "true";
process.env.EMAIL_TRANSPORT = "log"; // honoured only when no SMTP host+from is set (see mailer.resolveEmailMode)
process.env.SMTP_HOST = "";
process.env.SMTP_FROM = "";
process.env.SMTP_USER = "";
process.env.SMTP_PASS = "";
process.env.TEMP = process.env.TMP = "D:/praman/video/.cache/tmp";
await import("../../apps/api/src/scripts/devLocal.ts");

// ---- recording-only helper (demo data): POST :4100/boost?email=... lifts the student's finished mock report to a realistic
// 82% with a rubric, and adds two earlier attempts (61%, 72%) so the score trend rises. Never part of the product.
const http = await import("node:http");
const { AiMockSession, AiMockReport, User } = await import("../../apps/api/src/db/models");
const { runWithTenant } = await import("../../apps/api/src/db/context");
const { unscoped } = await import("../../apps/api/src/db/tenantPlugin");
const band = (n: number) => (n >= 80 ? "Strong: clear, specific and well structured." : n >= 65 ? "Solid, with room to go deeper." : "Needs more practice.");
http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", "http://x");
    if (url.pathname !== "/boost") return void res.writeHead(404).end();
    const user: any = await unscoped(User.findOne({ email: url.searchParams.get("email") }).lean());
    if (!user) return void res.writeHead(404).end("no user");
    const out = await runWithTenant(String(user.tenantId), async () => {
      const real: any = await AiMockSession.findOne({ userId: user._id, state: "COMPLETED", active: { $ne: false } }).sort({ completedAt: -1 }).lean() ?? await AiMockSession.findOne({ userId: user._id, state: "COMPLETED" }).sort({ completedAt: -1 }).lean();
      if (!real) return "no completed session";
      const rep: any = await AiMockReport.findOne({ sessionId: real._id }).lean();
      if (!rep) return "no report";
      const lift = (d: any, rounds: { aptitude: number; coding: number; interview: number }, overall: number, rub: number[]) => {
        d.summary = { ...d.summary, overall, readiness: overall, rounds };
        d.rubric = d.rubric.map((r: any, i: number) => ({ ...r, score: rub[i], summary: band(rub[i]) }));
        const comps: any[] = d.competencies ?? [];
        comps.forEach((c, i) => { c.percent = Math.min(94, 72 + ((i * 7) % 21)); });
        d.summary.strongest = [...comps].sort((a, b) => b.percent - a.percent).slice(0, 4).map((c) => c.name);
        d.summary.weakest = [];
        if (d.aptitude) d.aptitude.percent = rounds.aptitude;
        if (d.coding && typeof d.coding.percent === "number") d.coding.percent = rounds.coding;
        d.qualification = { ...(d.qualification ?? {}), status: overall >= 70 ? "qualified" : (d.qualification?.status ?? "not_yet") };
        return d;
      };
      const base = JSON.parse(JSON.stringify(rep.data));
      await AiMockReport.updateOne({ _id: rep._id }, { $set: { data: lift(base, { aptitude: 80, coding: 86, interview: 80 }, 82, [84, 79, 86, 82]) } });
      await AiMockSession.updateOne({ _id: real._id }, { $set: { completedAt: new Date() } });
      const older = [{ days: 14, o: 61, r: { aptitude: 58, coding: 60, interview: 66 }, rub: [62, 58, 66, 61] }, { days: 7, o: 72, r: { aptitude: 70, coding: 74, interview: 72 }, rub: [72, 68, 76, 72] }];
      for (const o of older) {
        const { _id, createdAt, updatedAt, ...rest } = real;
        const when = new Date(Date.now() - o.days * 86400000);
        const s = await AiMockSession.create({ ...rest, active: false, state: "COMPLETED", completedAt: when });
        await AiMockReport.create({ sessionId: s._id, userId: user._id, data: lift(JSON.parse(JSON.stringify(rep.data)), o.r, o.o, o.rub) });
      }
      return "ok";
    });
    res.writeHead(200).end(out);
  } catch (e) {
    res.writeHead(500).end(String((e as Error).stack));
  }
}).listen(4100);
