// Deterministic skill detection. No AI. Labels must match the seeded Skill catalog.

const EXT_MAP: Record<string, string> = {
  ".ts": "TypeScript",
  ".tsx": "TypeScript",
  ".js": "JavaScript",
  ".jsx": "JavaScript",
  ".mjs": "JavaScript",
  ".py": "Python",
  ".java": "Java",
  ".c": "C",
  ".cpp": "C++",
  ".cc": "C++",
  ".cs": "C#",
  ".go": "Go",
  ".rs": "Rust",
  ".kt": "Kotlin",
  ".swift": "Swift",
  ".php": "PHP",
  ".rb": "Ruby",
  ".r": "R",
  ".html": "HTML",
  ".css": "CSS",
  ".sql": "SQL",
};

const NPM_DEPS: Record<string, string> = {
  react: "React",
  next: "Next.js",
  vue: "Vue",
  "@angular/core": "Angular",
  express: "Express",
  mongoose: "MongoDB",
  mongodb: "MongoDB",
  pg: "PostgreSQL",
  mysql: "MySQL",
  mysql2: "MySQL",
  redis: "Redis",
  ioredis: "Redis",
  sqlite3: "SQLite",
  "better-sqlite3": "SQLite",
  tailwindcss: "Tailwind CSS",
  "@tensorflow/tfjs": "TensorFlow",
  vitest: "Testing",
  jest: "Testing",
  mocha: "Testing",
};

const PY_DEPS: Record<string, string> = {
  django: "Django",
  flask: "Flask",
  fastapi: "FastAPI",
  pandas: "Pandas",
  tensorflow: "TensorFlow",
  torch: "PyTorch",
  pymongo: "MongoDB",
  psycopg2: "PostgreSQL",
  redis: "Redis",
  pytest: "Testing",
  scikit: "Machine Learning",
  "scikit-learn": "Machine Learning",
};

const IGNORED_DIRS = ["node_modules/", "vendor/", "dist/", "build/", ".next/", "venv/", "__pycache__/"];

export const isIgnoredPath = (p: string): boolean =>
  IGNORED_DIRS.some((d) => p.startsWith(d) || p.includes(`/${d}`));

export const MANIFEST_NAMES = ["package.json", "requirements.txt", "pom.xml"];

export function detectFromPath(path: string): string[] {
  if (isIgnoredPath(path)) return [];
  const out = new Set<string>();
  const base = path.split("/").pop() ?? path;
  const dot = base.lastIndexOf(".");
  const ext = dot >= 0 ? base.slice(dot).toLowerCase() : "";
  if (EXT_MAP[ext]) out.add(EXT_MAP[ext]);
  if (base === "Dockerfile" || base.startsWith("Dockerfile.")) out.add("Docker");
  if (base === "Jenkinsfile" || path.startsWith(".github/workflows/")) out.add("CI/CD");
  if (base === "pom.xml") out.add("Java");
  return [...out];
}

export function detectFromManifest(path: string, content: string): string[] {
  const base = path.split("/").pop() ?? path;
  const out = new Set<string>();
  if (base === "package.json") {
    try {
      const pkg = JSON.parse(content) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      for (const dep of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })) {
        if (NPM_DEPS[dep]) out.add(NPM_DEPS[dep]);
      }
      out.add("Node.js");
    } catch {
      /* malformed package.json: ignore */
    }
  } else if (base === "requirements.txt") {
    for (const line of content.split("\n")) {
      const name = line.trim().split(/[=<>~[ ;]/)[0]?.toLowerCase();
      if (name && PY_DEPS[name]) out.add(PY_DEPS[name]);
    }
  } else if (base === "pom.xml") {
    out.add("Java");
    if (content.includes("spring-boot")) out.add("Spring Boot");
  }
  return [...out];
}
