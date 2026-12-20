// Bundles the API into dist/deploy: one main.mjs, a package.json with a start
// script (Azure App Service runs `npm start`), and the search index.
import { build } from 'esbuild';
import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const out = 'dist/deploy';
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

await build({
  entryPoints: ['packages/api/src/main.ts'],
  outfile: `${out}/main.mjs`,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  conditions: ['@ask-my-blog/source'],
  sourcemap: true,
  // Some dependencies are CommonJS and call require() at runtime.
  banner: {
    js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
  },
  logLevel: 'warning',
});

await writeFile(
  `${out}/package.json`,
  JSON.stringify(
    {
      name: 'ask-my-blog-api',
      private: true,
      type: 'module',
      engines: { node: '>=22' },
      scripts: { start: 'node --enable-source-maps main.mjs' },
    },
    null,
    2,
  ),
);

const index = process.env.INDEX_PATH ?? 'data/index.json';
if (existsSync(index)) {
  await copyFile(index, `${out}/index.json`);
  console.log(`Bundled API + ${index} -> ${out}`);
} else {
  console.warn(`No ${index} found: build the index before deploying.`);
}
