import { defineConfig } from 'vitest/config';
import path from 'node:path';

// Mirrors tsconfig's "@/*" -> src/*; route handlers import server code as '@/../server/...'.
export default defineConfig({
  resolve: {
    alias: [
      { find: /^@\/\.\.\/server\//, replacement: path.resolve(__dirname, 'server') + '/' },
      { find: /^@\//, replacement: path.resolve(__dirname, 'src') + '/' },
    ],
  },
});
