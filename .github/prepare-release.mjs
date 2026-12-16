import { appendFile, readFile, writeFile } from 'node:fs/promises';

const { GITHUB_REPOSITORY, GITHUB_RUN_NUMBER, GITHUB_OUTPUT } = process.env;
const runNumber = Number(GITHUB_RUN_NUMBER);
if (!GITHUB_REPOSITORY || !GITHUB_OUTPUT || !Number.isSafeInteger(runNumber) || runNumber < 1) {
  throw new Error('Release metadata must come from GitHub Actions.');
}

const manifestFile = new URL('../komari-theme.json', import.meta.url);
const manifest = JSON.parse(await readFile(manifestFile, 'utf8'));
const [major, minor, basePatch] = manifest.version.split('.').map(Number);
manifest.version = [major, minor, basePatch + runNumber].join('.');
manifest.url = 'https://github.com/' + GITHUB_REPOSITORY;

await writeFile(manifestFile, JSON.stringify(manifest, null, 2) + '\n');
await appendFile(GITHUB_OUTPUT, 'tag=v' + manifest.version + '\n');
