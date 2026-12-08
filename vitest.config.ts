import { defineConfig } from 'vitest/config'

// testTimeout folgado: cada teste da rede sobe um Postgres em memória (PGlite).
export default defineConfig({
  test: { include: ['**/*.test.ts'], exclude: ['node_modules/**', '.next/**', '.next-desktop/**', 'dist-desktop/**'], testTimeout: 30_000 },
})
