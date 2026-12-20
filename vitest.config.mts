import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL(".", import.meta.url)) },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    // Aucun test ne doit atteindre une vraie base : sans ceci, Prisma lirait l'adresse de prisma/.env.
    // Les tests *.db.test.ts la remplacent par une base locale jetable (ACADIA_TEST_DATABASE_URL).
    env: { DATABASE_URL: "postgresql://test:test@127.0.0.1:1/aucune", DIRECT_URL: "postgresql://test:test@127.0.0.1:1/aucune" },
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
