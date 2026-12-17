import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// Guards against the unclosed-@media bug (V-001..V-003) that nested later rules inside phone-only queries.
describe('stylesheets', () => {
  for (const f of ['src/app/globals.css', 'src/app/extras.css']) {
    it(`${f} has balanced braces`, () => {
      const css = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/"[^"\n]*"|'[^'\n]*'/g, '');
      let depth = 0;
      for (const ch of css) {
        if (ch === '{') depth++;
        if (ch === '}') { depth--; expect(depth).toBeGreaterThanOrEqual(0); }
      }
      expect(depth).toBe(0);
    });
  }
});
