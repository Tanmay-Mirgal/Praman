// Tokens mirror apps/web (read-only reference): near-black shell, hairline borders, indigo accent, Plus Jakarta Sans + JetBrains Mono.
import { loadFont as loadSans } from "@remotion/google-fonts/PlusJakartaSans";
import { loadFont as loadMono } from "@remotion/google-fonts/JetBrainsMono";

export const sans = loadSans("normal", { weights: ["400", "500", "600", "700", "800"], subsets: ["latin"] }).fontFamily;
export const mono = loadMono("normal", { weights: ["400", "500"], subsets: ["latin"] }).fontFamily;

export const C = {
  bg: "#0a0b10",
  bg2: "#11131b",
  line: "rgba(255,255,255,0.09)",
  text: "#f4f5f8",
  dim: "#9aa1b3",
  accent: "#6366f1",
  accent2: "#818cf8",
  good: "#34d399",
  warn: "#f59e0b",
  bad: "#f87171",
};
export const W = 1920;
export const H = 1080;
