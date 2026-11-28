import { defineConfig } from 'tsup';

export default defineConfig(options => ({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  sourcemap: true,
  // In watch mode, keep the previous output so other packages never see a missing index.d.ts.
  clean: !options.watch,
  target: 'es2020',
}));
