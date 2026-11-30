import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/rules/**/*.ts', 'src/notation/**/*.ts', 'src/search/**/*.ts'],
      exclude: [
        'src/rules/index.ts',
        'src/notation/index.ts',
        'src/search/index.ts',
      ],
      reporter: ['text', 'html', 'json-summary'],
    },
  },
});
