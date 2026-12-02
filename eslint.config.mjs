import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";

export default defineConfig([
  ...nextVitals,
  globalIgnores([".next/**", "public-home/.next/**", "public-home/public/**", "node_modules/**", ".tmp-racetowinwebsite-assets/**", ".rtw-online-bot-profile/**"]),
]);
