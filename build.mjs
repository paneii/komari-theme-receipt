import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const project = dirname(fileURLToPath(import.meta.url));
const dist = resolve(project, 'dist');
const manifest = JSON.parse(await readFile(resolve(project, 'komari-theme.json'), 'utf8'));
const filenames = [
  'app.js', 'komari.js', 'details.js', 'charts.js', 'theme.css', 'wood.webp', 'plex-mono.woff2',
  'receipt-paper.webp', 'receipt-ink.webp', 'receipt-tear-top.png', 'receipt-tear-bottom.png',
  'plex-mono-semibold.woff2', 'OFL-IBM-Plex-Mono.txt',
  ...(await readdir(resolve(project, 'src/icons'))).sort().map(name => 'icons/' + name),
];
const assets = await Promise.all(filenames.map(async name => ({
  name,
  content: await readFile(resolve(project, 'src', name)),
})));
const html = await readFile(resolve(project, 'src/index.html'), 'utf8');
const hash = createHash('sha256');
for (const { name, content } of assets) {
  hash.update(name + ':' + content.length + ':');
  hash.update(content);
}
const bundle = manifest.short + '-' + hash.digest('hex').slice(0, 16);
const assetDir = resolve(dist, 'assets', bundle);
const entry = html.replaceAll('/assets/node-atlas-receipt/', '/assets/' + bundle + '/');

await rm(dist, { recursive: true, force: true });
await mkdir(resolve(assetDir, 'icons'), { recursive: true });
await Promise.all([
  writeFile(resolve(dist, 'index.html'), entry),
  ...assets.map(({ name, content }) => writeFile(resolve(assetDir, name), content)),
]);

if (process.argv.includes('--zip')) {
  const output = process.argv[process.argv.indexOf('--zip') + 1];
  const archive = output
    ? resolve(output)
    : resolve(project, 'komari-receipt-v' + manifest.version + '.zip');
  await rm(archive, { force: true });
  const result = spawnSync('zip', ['-q', '-X', '-r', archive, 'komari-theme.json', 'dist', manifest.preview], {
    cwd: project, stdio: 'inherit',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('zip returned ' + result.status);
  console.log(archive);
}
