import type { Config } from "tailwindcss";

// Every colour resolves to a CSS variable in src/styles/tokens.css (HSL channels, so alpha utilities work).
const v = (name: string) => `hsl(var(--${name}) / <alpha-value>)`;
const status = (name: string) => ({ DEFAULT: v(name), soft: v(`${name}-soft`), fg: v(`${name}-fg`) });

const config: Config = {
  darkMode: ["class"],
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        background: v("background"),
        foreground: v("foreground"),
        card: { DEFAULT: v("card"), foreground: v("card-foreground") },
        popover: { DEFAULT: v("popover"), foreground: v("popover-foreground") },
        primary: { DEFAULT: v("primary"), foreground: v("primary-foreground"), soft: v("primary-soft") },
        secondary: { DEFAULT: v("secondary"), foreground: v("secondary-foreground") },
        muted: { DEFAULT: v("muted"), foreground: v("muted-foreground") },
        accent: { DEFAULT: v("accent"), foreground: v("accent-foreground") },
        destructive: { DEFAULT: v("destructive"), foreground: v("destructive-foreground") },
        border: v("border"),
        input: v("input"),
        ring: v("ring"),
        sidebar: { DEFAULT: v("sidebar"), foreground: v("sidebar-foreground"), muted: v("sidebar-muted"), border: v("sidebar-border"), accent: v("sidebar-accent") },
        // One hue per skill state, so badges, rungs and heatmaps agree.
        verified: status("verified"),
        progress: status("progress"),
        unverified: status("unverified"),
        attention: status("attention"),
        blocked: status("blocked"),
        project: status("project"),
        expired: status("expired"),
        surface: v("surface"),
        // Deprecated aliases for pages not yet moved to the semantic names above (officer, onboarding, interview room).
        ink: { DEFAULT: v("foreground"), soft: v("muted-foreground") },
        paper: v("background"),
        line: v("border"),
        seal: { DEFAULT: v("verified"), soft: v("verified-soft") },
        evid: { DEFAULT: v("progress"), soft: v("progress-soft") },
        claim: { DEFAULT: v("muted-foreground"), soft: v("unverified-soft") },
        lapse: { DEFAULT: v("attention"), soft: v("attention-soft") },
        alarm: { DEFAULT: v("blocked"), soft: v("blocked-soft") },
      },
      boxShadow: { pop: "var(--shadow-pop)" },
      borderRadius: { lg: "var(--radius)", md: "calc(var(--radius) - 2px)", sm: "calc(var(--radius) - 4px)", xl: "calc(var(--radius) + 4px)" },
      fontFamily: {
        sans: ["var(--font-sans)", "ui-sans-serif", "sans-serif"],
        display: ["var(--font-sans)", "ui-sans-serif", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "monospace"],
      },
      keyframes: { slide: { "0%": { transform: "translateX(-100%)" }, "100%": { transform: "translateX(300%)" } } },
    },
  },
  plugins: [],
};
export default config;
