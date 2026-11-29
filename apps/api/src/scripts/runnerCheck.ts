/**
 * Live check of the Round 2 code runner configured in .env (PISTON_URL, PISTON_API_KEY): the sanity program, then a
 * Python and a JavaScript solution run against two tests each. Prints Accepted / Wrong Answer per language.
 *   npm run runner:check -w @praman/api
 */
import { assertSandboxWorks, getExecutor, runTests } from "../modules/aimock/executor";

const tests = [
  { input: "2 3\n", expected: "5" },
  { input: "10 -4\n", expected: "6" },
];
const solutions = {
  python: "a, b = map(int, input().split())\nprint(a + b)\n",
  javascript: 'const [a, b] = require("fs").readFileSync(0, "utf8").trim().split(/\\s+/).map(Number);\nconsole.log(a + b);\n',
} as const;

const ex = getExecutor();
if (!ex) {
  console.error("No code runner configured. Set PISTON_URL (and PISTON_API_KEY for a hosted service) in .env.");
  process.exit(2);
}
let failed = false;
for (const language of ["python", "javascript"] as const) {
  try {
    await assertSandboxWorks(ex, language);
    const r = await runTests(ex, { language, code: solutions[language], tests, timeLimitMs: 3000, memoryLimitMb: 256 });
    const verdict = !r.compile.ok ? "Compilation Error" : r.passed === r.total ? "Accepted" : "Wrong Answer";
    console.log(`${language}: ${verdict} (${r.passed}/${r.total} tests, ${r.maxTimeMs} ms)`);
    if (verdict !== "Accepted") failed = true;
  } catch (e) {
    console.error(`${language}: ${e instanceof Error ? e.message : String(e)}`);
    failed = true;
  }
}
process.exit(failed ? 1 : 0);
