// Bundles the Action into one file, plus the licenses of everything in it.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';

const { metafile } = await build({
  entryPoints: ['src/action.ts'],
  outfile: 'dist/action.js',
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'esm',
  metafile: true,
  // Some dependencies are CommonJS and still call require().
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});

const packageDirs = new Set(
  Object.keys(metafile.inputs)
    .map((path) => path.match(/^.*node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0])
    .filter(Boolean),
);
const licenses = [...packageDirs].sort().map((dir) => {
  const { name, version, license } = JSON.parse(readFileSync(`${dir}/package.json`, 'utf8'));
  const file = readdirSync(dir).find((f) => /^licen[sc]e/i.test(f));
  const text = file ? readFileSync(`${dir}/${file}`, 'utf8').trim() : '(no license file in package)';
  return `${name} ${version} (${license})\n\n${text}`;
});
writeFileSync('dist/licenses.txt', `${licenses.join(`\n\n${'-'.repeat(72)}\n\n`)}\n`);
console.log(`dist/action.js bundled with ${licenses.length} packages`);
