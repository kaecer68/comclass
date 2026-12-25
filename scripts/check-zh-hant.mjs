import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = fileURLToPath(new URL('.', import.meta.url));
const repoRoot = join(scriptDir, '..');
const simplifiedCharacters = new Set(
  JSON.parse(readFileSync(join(scriptDir, 'zh-hant-simplified.json'), 'utf8')),
);
const scannedRoots = ['docs', 'apps', 'packages', 'tests', 'deploy', 'scripts'];
const scannedRootFiles = ['AGENTS.md', 'CONTRIBUTING.md', 'README.md'];
const scannedExtensions = new Set([
  '.md',
  '.ts',
  '.tsx',
  '.js',
  '.mjs',
  '.json',
  '.yml',
  '.yaml',
  '.sql',
  '.sh',
  '.css',
  '.html',
  '.txt',
]);
const skippedDirectories = new Set([
  'node_modules',
  'dist',
  '.turbo',
  '.git',
  'test-results',
  'coverage',
  '.next',
  'build',
]);
const skippedFiles = new Set(['scripts/zh-hant-simplified.json', 'pnpm-lock.yaml']);

export function findSimplified(text) {
  const hits = [];
  text.split(/\r?\n/).forEach((line, index) => {
    for (const character of line) {
      if (simplifiedCharacters.has(character)) {
        hits.push({ line: index + 1, character });
      }
    }
  });
  return hits;
}

function shouldScan(filePath) {
  const relativePath = relative(repoRoot, filePath).replaceAll('\\', '/');
  if (skippedFiles.has(relativePath)) return false;
  if (relativePath.includes('.min.')) return false;
  if (relativePath.endsWith('.map')) return false;
  return scannedExtensions.has(extname(filePath));
}

function* walk(directory) {
  if (!existsSync(directory)) return;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (skippedDirectories.has(entry.name)) continue;
      yield* walk(fullPath);
    } else if (entry.isFile() && shouldScan(fullPath)) {
      yield fullPath;
    }
  }
}

export function scanRepository() {
  const violations = [];
  const roots = scannedRoots.map((root) => join(repoRoot, root));
  const rootFiles = scannedRootFiles
    .map((file) => join(repoRoot, file))
    .filter((file) => {
      try {
        return statSync(file).isFile();
      } catch {
        return false;
      }
    });

  for (const file of [...rootFiles, ...roots.flatMap((root) => [...walk(root)])]) {
    const text = readFileSync(file, 'utf8');
    const hits = findSimplified(text);
    if (hits.length === 0) continue;
    violations.push({
      file: relative(repoRoot, file),
      hits,
    });
  }
  return violations;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const violations = scanRepository();
  if (violations.length > 0) {
    for (const violation of violations) {
      for (const hit of violation.hits.slice(0, 10)) {
        console.error(`${violation.file}:${hit.line}: 簡體字「${hit.character}」`);
      }
      if (violation.hits.length > 10) {
        console.error(`${violation.file}: 另有 ${violation.hits.length - 10} 個簡體字`);
      }
    }
    console.error(`找到 ${violations.length} 個含簡體字的檔案`);
    process.exit(1);
  }
  console.log('繁體中文檢查通過');
}
