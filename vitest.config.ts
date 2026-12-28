import { configDefaults, defineConfig } from "vitest/config";
// The database suites empty the database they are given, so they only run when one is named explicitly.
const off = [...(process.env.TEST_DATABASE_URL ? [] : ["tests/integration.test.ts"]), ...(process.env.HTTP_TEST_DATABASE_URL ? [] : ["tests/http.test.ts"])];
export default defineConfig({ test: { testTimeout: 30_000, hookTimeout: 30_000, exclude: [...configDefaults.exclude, ...off] } });
