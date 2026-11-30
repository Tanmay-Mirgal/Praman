import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/node_modules/**", "**/.next/**", "**/.next-build/**", "**/dist/**", "**/next-env.d.ts", "**/*.cjs", "apps/web/public/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
);
