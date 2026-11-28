import { Router } from "express";
import PDFDocument from "pdfkit";
import { Types } from "mongoose";
import { Evidence, Skill, StudentSkill, Tenant, User } from "../../db/models";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { notFound } from "../../util/errors";

export const resumeRouter = Router();
resumeRouter.use(requireAuth, requireRole("student"));

// Only verified skills, each with its evidence links.
resumeRouter.get("/", async (req, res) => {
  const uid = new Types.ObjectId(req.user!.id);
  const user = await User.findById(uid).lean();
  if (!user) throw notFound("User");
  const [tenant, verified] = await Promise.all([
    Tenant.findById(req.user!.tenantId).lean(),
    StudentSkill.find({ userId: uid, state: "verified" }).lean(),
  ]);
  const [skills, evidence] = await Promise.all([
    Skill.find({ _id: { $in: verified.map((v) => v.skillId) } }).lean(),
    Evidence.find({ studentSkillId: { $in: verified.map((v) => v._id) } }).lean(),
  ]);

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", 'attachment; filename="praman-resume.pdf"');
  const doc = new PDFDocument({ margin: 50 });
  doc.pipe(res);
  doc.fontSize(22).text(user.name);
  doc.fontSize(11).fillColor("#555").text([user.branch, tenant?.name].filter(Boolean).join("  |  "));
  doc.moveDown().fillColor("#000").fontSize(14).text("Verified skills");
  doc.fontSize(9).fillColor("#777").text("Only skills verified through Praman are listed. Each links to evidence.");
  doc.moveDown(0.5);

  if (verified.length === 0) doc.fontSize(11).fillColor("#000").text("No verified skills yet.");
  for (const v of verified) {
    const label = skills.find((s) => String(s._id) === String(v.skillId))?.label ?? "Skill";
    doc.fontSize(12).fillColor("#000").text(label, { continued: true });
    doc.fontSize(9).fillColor("#2a7").text(`   verified ${v.verifiedAt?.toISOString().slice(0, 10) ?? ""}`);
    const ev = evidence.filter((e) => String(e.studentSkillId) === String(v._id));
    for (const e of ev) {
      const url = `${e.repoUrl}/blob/${e.commitSha}/${e.filePath}`;
      doc.fontSize(8).fillColor("#06c").text(`${e.filePath} @ ${e.commitSha.slice(0, 7)}`, { link: url, underline: true, indent: 12 });
    }
    if (v.source === "attestation") doc.fontSize(8).fillColor("#555").text("Mentor attested", { indent: 12 });
    doc.moveDown(0.4);
  }
  doc.end();
});
