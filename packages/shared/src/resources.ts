import { normSkill } from "./skills";

export type ResourceKind = "docs" | "roadmap" | "course" | "video" | "practice" | "article";

export interface Resource {
  title: string;
  url: string;
  kind: ResourceKind;
  provider: string;
  /** true = a fixed, known link (official docs, roadmap.sh, ...). false = a search link built from an AI suggestion. */
  verified: boolean;
}

const doc = (title: string, url: string, provider: string, kind: ResourceKind = "docs"): Resource => ({ title, url, kind, provider, verified: true });
const road = (slug: string, title: string): Resource => doc(title, `https://roadmap.sh/${slug}`, "roadmap.sh", "roadmap");

/**
 * Fixed, well-known learning links per catalog skill. These are written by hand, not generated, so they never point
 * at an invented page. Anything beyond this list is a search link (see `searchResource`).
 */
const REGISTRY: Record<string, Resource[]> = {
  javascript: [doc("JavaScript guide (MDN)", "https://developer.mozilla.org/en-US/docs/Learn/JavaScript", "MDN"), doc("The Modern JavaScript Tutorial", "https://javascript.info", "javascript.info", "course"), road("javascript", "JavaScript roadmap")],
  typescript: [doc("TypeScript Handbook", "https://www.typescriptlang.org/docs/handbook/intro.html", "TypeScript"), road("typescript", "TypeScript roadmap")],
  python: [doc("The Python Tutorial", "https://docs.python.org/3/tutorial/", "Python.org"), road("python", "Python roadmap")],
  java: [doc("Learn Java", "https://dev.java/learn/", "Oracle"), road("java", "Java roadmap")],
  c: [doc("Learn-C.org", "https://www.learn-c.org", "learn-c.org", "course")],
  "c++": [doc("LearnCpp.com", "https://www.learncpp.com", "learncpp.com", "course"), road("cpp", "C++ roadmap")],
  "c#": [doc("A tour of C#", "https://learn.microsoft.com/en-us/dotnet/csharp/tour-of-csharp/", "Microsoft Learn")],
  go: [doc("A Tour of Go", "https://go.dev/tour/", "go.dev", "course"), road("golang", "Go roadmap")],
  rust: [doc("The Rust Programming Language", "https://doc.rust-lang.org/book/", "rust-lang.org"), road("rust", "Rust roadmap")],
  kotlin: [doc("Kotlin docs: getting started", "https://kotlinlang.org/docs/getting-started.html", "JetBrains")],
  swift: [doc("The Swift Programming Language", "https://docs.swift.org/swift-book/", "Swift.org")],
  php: [doc("PHP manual: getting started", "https://www.php.net/manual/en/getting-started.php", "php.net")],
  ruby: [doc("Ruby in twenty minutes", "https://www.ruby-lang.org/en/documentation/quickstart/", "ruby-lang.org")],
  r: [doc("An Introduction to R", "https://cran.r-project.org/doc/manuals/r-release/R-intro.html", "CRAN")],
  html: [doc("Learn HTML (MDN)", "https://developer.mozilla.org/en-US/docs/Learn/HTML", "MDN")],
  css: [doc("Learn CSS (MDN)", "https://developer.mozilla.org/en-US/docs/Learn/CSS", "MDN")],
  react: [doc("React: Learn", "https://react.dev/learn", "react.dev"), road("react", "React roadmap")],
  "next.js": [doc("Learn Next.js", "https://nextjs.org/learn", "Vercel", "course")],
  vue: [doc("Vue tutorial", "https://vuejs.org/tutorial/", "vuejs.org", "course"), road("vue", "Vue roadmap")],
  angular: [doc("Angular tutorials", "https://angular.dev/tutorials", "angular.dev"), road("angular", "Angular roadmap")],
  "node.js": [doc("Introduction to Node.js", "https://nodejs.org/en/learn/getting-started/introduction-to-nodejs", "nodejs.org"), road("nodejs", "Node.js roadmap")],
  express: [doc("Express: getting started", "https://expressjs.com/en/starter/installing.html", "expressjs.com")],
  "spring boot": [doc("Spring guides", "https://spring.io/guides", "spring.io"), road("spring-boot", "Spring Boot roadmap")],
  django: [doc("Django tutorial", "https://docs.djangoproject.com/en/stable/intro/tutorial01/", "Django")],
  flask: [doc("Flask tutorial", "https://flask.palletsprojects.com/en/stable/tutorial/", "Pallets")],
  fastapi: [doc("FastAPI tutorial", "https://fastapi.tiangolo.com/tutorial/", "fastapi.tiangolo.com")],
  "tailwind css": [doc("Tailwind CSS docs", "https://tailwindcss.com/docs/installation", "tailwindcss.com")],
  tensorflow: [doc("TensorFlow tutorials", "https://www.tensorflow.org/tutorials", "tensorflow.org")],
  pytorch: [doc("PyTorch tutorials", "https://pytorch.org/tutorials/", "pytorch.org")],
  sql: [doc("SQLBolt: interactive SQL lessons", "https://sqlbolt.com", "SQLBolt", "practice"), doc("SQL tutorial (W3Schools)", "https://www.w3schools.com/sql/", "W3Schools", "course"), road("sql", "SQL roadmap")],
  mongodb: [doc("MongoDB University", "https://learn.mongodb.com", "MongoDB", "course"), doc("MongoDB manual", "https://www.mongodb.com/docs/manual/", "MongoDB")],
  postgresql: [doc("PostgreSQL tutorial", "https://www.postgresql.org/docs/current/tutorial.html", "postgresql.org"), road("postgresql-dba", "PostgreSQL roadmap")],
  mysql: [doc("MySQL tutorial", "https://dev.mysql.com/doc/refman/8.0/en/tutorial.html", "MySQL")],
  redis: [doc("Redis developer docs", "https://redis.io/docs/latest/develop/", "redis.io"), road("redis", "Redis roadmap")],
  sqlite: [doc("SQLite quick start", "https://www.sqlite.org/quickstart.html", "sqlite.org")],
  git: [doc("Pro Git (book)", "https://git-scm.com/book/en/v2", "git-scm.com"), road("git-github", "Git and GitHub roadmap")],
  docker: [doc("Docker: get started", "https://docs.docker.com/get-started/", "Docker"), road("docker", "Docker roadmap")],
  linux: [doc("Linux Journey", "https://linuxjourney.com", "linuxjourney.com", "course"), road("linux", "Linux roadmap")],
  aws: [doc("AWS: getting started", "https://aws.amazon.com/getting-started/", "AWS"), road("aws", "AWS roadmap")],
  kubernetes: [doc("Kubernetes basics", "https://kubernetes.io/docs/tutorials/kubernetes-basics/", "kubernetes.io"), road("kubernetes", "Kubernetes roadmap")],
  "ci/cd": [doc("GitHub Actions quickstart", "https://docs.github.com/en/actions/quickstart", "GitHub")],
  pandas: [doc("10 minutes to pandas", "https://pandas.pydata.org/docs/user_guide/10min.html", "pandas")],
  excel: [doc("Excel help and learning", "https://support.microsoft.com/en-us/excel", "Microsoft")],
  tableau: [doc("Tableau training", "https://www.tableau.com/learn/training", "Tableau", "course")],
  "data structures": [doc("NeetCode roadmap", "https://neetcode.io/roadmap", "NeetCode", "practice"), doc("LeetCode Explore", "https://leetcode.com/explore/", "LeetCode", "practice"), road("datastructures-and-algorithms", "DSA roadmap")],
  "rest apis": [doc("RESTful API tutorial", "https://restfulapi.net", "restfulapi.net", "article"), road("api-design", "API design roadmap")],
  "machine learning": [doc("Machine Learning Crash Course", "https://developers.google.com/machine-learning/crash-course", "Google", "course"), road("ai-data-scientist", "AI and data science roadmap")],
  "data analysis": [doc("Kaggle Learn", "https://www.kaggle.com/learn", "Kaggle", "course")],
  "system design": [doc("System Design Primer", "https://github.com/donnemartin/system-design-primer", "GitHub", "article"), road("system-design", "System design roadmap")],
  testing: [doc("The Practical Test Pyramid", "https://martinfowler.com/articles/practical-test-pyramid.html", "Martin Fowler", "article"), doc("Jest: getting started", "https://jestjs.io/docs/getting-started", "Jest")],
  oop: [doc("Design patterns and OOP", "https://refactoring.guru/design-patterns", "Refactoring Guru", "article")],
};

const enc = encodeURIComponent;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * What a student actually wants: popular YouTube videos and blog posts, plus one official doc. Videos and blogs are
 * search links built from the skill name (they land on the real, popular results; we never claim a specific page).
 * AI-written milestone names are often longer than a catalog label ("SQL querying on PostgreSQL"), so the official doc
 * is found by looking for catalog skills named inside the text.
 */
export function curatedResources(skill: string): Resource[] {
  const name = skill.trim();
  if (!name) return [];
  const q = enc(name);
  const search = (title: string, url: string, kind: ResourceKind, provider: string): Resource => ({ title, url, kind, provider, verified: false });
  const videos = [
    search(`${name}: full course for beginners`, `https://www.youtube.com/results?search_query=${q}+full+course+for+beginners`, "video", "YouTube"),
    search(`${name}: crash course`, `https://www.youtube.com/results?search_query=${q}+crash+course`, "video", "YouTube"),
  ];
  const blogs = [
    search(`${name}: beginner articles on freeCodeCamp`, `https://www.freecodecamp.org/news/search/?query=${q}`, "article", "freeCodeCamp"),
    search(`${name}: community tutorials`, `https://dev.to/search?q=${q}`, "article", "DEV Community"),
  ];

  let docs = REGISTRY[normSkill(skill)];
  if (!docs) {
    const text = name.toLowerCase();
    for (const key of Object.keys(REGISTRY).filter((k) => k.length >= 3)) {
      if (new RegExp(`(^|[^a-z0-9+#.])${esc(key)}($|[^a-z0-9+#.])`).test(text)) {
        docs = REGISTRY[key];
        break;
      }
    }
  }
  const official = (docs ?? []).filter((r) => r.kind !== "roadmap").slice(0, 1);
  return [...videos, ...blogs, ...official];
}

/** A search link built from an AI-suggested resource name. It is a search, not a claim that a specific page exists. */
export function searchResource(kind: ResourceKind, title: string, provider: string): Resource {
  const q = `${provider} ${title}`.trim();
  const url = kind === "video" ? `https://www.youtube.com/results?search_query=${enc(q)}` : `https://www.google.com/search?q=${enc(q)}`;
  return { title, url, kind, provider: provider || (kind === "video" ? "YouTube" : "Web"), verified: false };
}

export interface Topic {
  key: string;
  title: string;
  done: boolean;
}

export const topicKey = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);

/** Generic study outline used until (or instead of) the AI outline. */
export function defaultTopics(skill: string): Topic[] {
  const titles = [`${skill} fundamentals`, `Core concepts and syntax`, `Build a small project with ${skill}`, `Testing and debugging ${skill} code`, `${skill} interview questions`];
  return titles.map((title) => ({ key: topicKey(title), title, done: false }));
}
