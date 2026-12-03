import { defineConfig } from 'vitest/config'

// testTimeout folgado: na máquina Windows do GitHub os testes que montam banco de WhatsApp passam de 5 s.
// .next-desktop/dist-desktop: o build do app leva uma cópia do código (com os testes) que não deve rodar de novo.
export default defineConfig({
  test: { include: ['**/*.test.ts'], exclude: ['node_modules/**', '.next/**', '.next-desktop/**', 'dist-desktop/**'], testTimeout: 30_000 },
})
