// Copies the LiteRT-LM WASM runtime into public/wasm/ for Offline mode (P8, T8.1).
// Runs before `npm run dev` and `npm run build`; skips files that are already identical in size.
// Fails loudly if the package or its wasm folder is missing, or the version is not the pinned one.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkgDir = join(root, 'node_modules', '@litert-lm', 'core');
const src = join(pkgDir, 'wasm');
const dest = join(root, 'public', 'wasm');
const PINNED = '0.20.0'; // must match src/inference/runtime.ts LITERT_VERSION (checked by tests/offlineConfig.test.ts)

function fail(msg) {
  console.error(`\n[copy-wasm] ERROR: ${msg}\n`);
  process.exit(1);
}

if (!existsSync(pkgDir)) fail('node_modules/@litert-lm/core is missing. Run `npm install` first.');
const version = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')).version;
if (version !== PINNED) fail(`@litert-lm/core is ${version}, but ShipGavel is pinned to ${PINNED}. Run \`npm install\` (exact versions from package-lock.json).`);
if (!existsSync(src)) fail(`${src} not found. The LiteRT-LM package layout changed; Offline mode cannot be built.`);
const files = readdirSync(src).filter((f) => f.endsWith('.js') || f.endsWith('.wasm'));
if (!files.some((f) => f.endsWith('.wasm'))) fail(`No .wasm files in ${src}.`);

mkdirSync(dest, { recursive: true });
let copied = 0;
for (const f of files) {
  const from = join(src, f);
  const to = join(dest, f);
  if (existsSync(to) && statSync(to).size === statSync(from).size) continue;
  copyFileSync(from, to);
  copied++;
}
console.log(`[copy-wasm] LiteRT-LM ${version}: ${files.length} runtime files in public/wasm/ (${copied} copied).`);
