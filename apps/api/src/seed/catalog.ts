import type { SkillCategory } from "@praman/shared";

export interface CatalogSkill {
  label: string;
  category: SkillCategory;
  aliases?: string[];
}

// 50 seeded skills. escoUri is left null: we never invent URIs.
export const SKILL_CATALOG: CatalogSkill[] = [
  // languages
  { label: "JavaScript", category: "language", aliases: ["JS"] },
  { label: "TypeScript", category: "language", aliases: ["TS"] },
  { label: "Python", category: "language" },
  { label: "Java", category: "language" },
  { label: "C", category: "language" },
  { label: "C++", category: "language", aliases: ["CPP"] },
  { label: "C#", category: "language", aliases: ["CSharp"] },
  { label: "Go", category: "language", aliases: ["Golang"] },
  { label: "Rust", category: "language" },
  { label: "Kotlin", category: "language" },
  { label: "Swift", category: "language" },
  { label: "PHP", category: "language" },
  { label: "Ruby", category: "language" },
  { label: "R", category: "language" },
  { label: "HTML", category: "language" },
  { label: "CSS", category: "language" },
  // frameworks
  { label: "React", category: "framework", aliases: ["ReactJS"] },
  { label: "Next.js", category: "framework", aliases: ["NextJS"] },
  { label: "Vue", category: "framework", aliases: ["VueJS"] },
  { label: "Angular", category: "framework" },
  { label: "Node.js", category: "framework", aliases: ["NodeJS"] },
  { label: "Express", category: "framework", aliases: ["ExpressJS"] },
  { label: "Spring Boot", category: "framework", aliases: ["Spring"] },
  { label: "Django", category: "framework" },
  { label: "Flask", category: "framework" },
  { label: "FastAPI", category: "framework" },
  { label: "Tailwind CSS", category: "framework", aliases: ["Tailwind"] },
  { label: "TensorFlow", category: "framework" },
  { label: "PyTorch", category: "framework" },
  // databases
  { label: "SQL", category: "database" },
  { label: "MongoDB", category: "database", aliases: ["Mongo"] },
  { label: "PostgreSQL", category: "database", aliases: ["Postgres"] },
  { label: "MySQL", category: "database" },
  { label: "Redis", category: "database" },
  { label: "SQLite", category: "database" },
  // tools
  { label: "Git", category: "tool" },
  { label: "Docker", category: "tool" },
  { label: "Linux", category: "tool" },
  { label: "AWS", category: "tool" },
  { label: "Kubernetes", category: "tool", aliases: ["K8s"] },
  { label: "CI/CD", category: "tool" },
  { label: "Pandas", category: "tool" },
  { label: "Excel", category: "tool" },
  { label: "Tableau", category: "tool" },
  // concepts
  { label: "Data Structures", category: "concept", aliases: ["DSA"] },
  { label: "REST APIs", category: "concept", aliases: ["REST"] },
  { label: "Machine Learning", category: "concept", aliases: ["ML"] },
  { label: "Data Analysis", category: "concept" },
  { label: "System Design", category: "concept" },
  { label: "Testing", category: "concept", aliases: ["Unit Testing"] },
  { label: "OOP", category: "concept", aliases: ["Object Oriented Programming"] },
];

export const TARGET_ROLES: Array<{ title: string; skills: string[] }> = [
  { title: "Backend Developer", skills: ["Node.js", "Express", "SQL", "MongoDB", "REST APIs", "Git"] },
  { title: "Data Analyst", skills: ["Python", "SQL", "Pandas", "Excel", "Data Analysis", "Tableau"] },
  {
    title: "Full-Stack Developer",
    skills: ["JavaScript", "TypeScript", "React", "Node.js", "MongoDB", "Git"],
  },
];

export const SAMPLE_JDS = [
  {
    title: "Backend Engineer",
    text: "We need a backend engineer with Node.js, Express, MongoDB and strong REST APIs knowledge. Git and Docker are a plus.",
    skills: ["Node.js", "Express", "MongoDB", "REST APIs", "Git", "Docker"],
  },
  {
    title: "Data Analyst",
    text: "Looking for a data analyst skilled in SQL, Python, Pandas and Tableau for reporting and Data Analysis.",
    skills: ["SQL", "Python", "Pandas", "Tableau", "Data Analysis"],
  },
  {
    title: "Java Developer",
    text: "Java developer with Spring Boot, SQL, OOP fundamentals and Data Structures. Testing and Git experience required.",
    skills: ["Java", "Spring Boot", "SQL", "OOP", "Data Structures", "Testing", "Git"],
  },
];
