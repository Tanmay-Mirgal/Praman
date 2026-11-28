import type { Config } from "tailwindcss";

// Evidence-ladder palette: each skill state owns one hue so badges, rungs and heatmap agree.
const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: { DEFAULT: "#14213D", soft: "#2A3A5E" },
        paper: "#F4F5F9",
        line: "#DDE1EA",
        seal: { DEFAULT: "#0B7A5B", soft: "#DDF3EA" },
        evid: { DEFAULT: "#2457C5", soft: "#E1EAFB" },
        claim: { DEFAULT: "#5B6477", soft: "#E8EAF0" },
        lapse: { DEFAULT: "#B45309", soft: "#FCEBD3" },
        alarm: { DEFAULT: "#B42318", soft: "#FDE4E1" },
      },
      keyframes: { slide: { "0%": { transform: "translateX(-100%)" }, "100%": { transform: "translateX(300%)" } } },
      fontFamily: {
        sans: ["var(--font-body)", "system-ui", "sans-serif"],
        display: ["var(--font-display)", "Georgia", "serif"],
      },
    },
  },
  plugins: [],
};
export default config;
