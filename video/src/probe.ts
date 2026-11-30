import { chromium } from "playwright";
const b = await chromium.launch();
for (const email of ["kabir.menon.62.a@synthetic.test", "rahul.kapoor.100.a@synthetic.test"]) {
  const c = await b.newContext({ viewport: { width: 1920, height: 1080 } });
  const p = await c.newPage();
  await c.request.post("http://localhost:4000/api/auth/login", { data: { email, password: "demo1234" } });
  const out: string[] = [];
  for (const u of ["/student/skills", "/dashboard", "/student/drives"]) {
    await p.goto("http://localhost:3000" + u, { waitUntil: "networkidle" });
    const t = (await p.locator("main").innerText()).replace(/\n+/g, " | ");
    out.push(u + ": " + t.slice(0, u === "/student/drives" ? 260 : 330));
  }
  console.log(email, "\n", out.join("\n "));
  await c.close();
}
await b.close();
