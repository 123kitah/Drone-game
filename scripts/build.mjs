// Builds the site to deploy into dist/: a copy of public/ where the service
// worker's cache name carries this build's commit id. A new id makes every
// installed copy of the game drop its old offline files and load the new ones.
//
// Works on Cloudflare Pages, Cloudflare Workers Builds, GitHub Actions and
// locally (where the time is used instead of a commit id).
//
// Usage: npm run build

import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const source = `${root}public`;
const output = `${root}dist`;

const commit = process.env.CF_PAGES_COMMIT_SHA // Cloudflare Pages
  || process.env.WORKERS_CI_COMMIT_SHA // Cloudflare Workers Builds
  || process.env.GITHUB_SHA // GitHub Actions
  || `local${Date.now().toString(36)}`;
const buildId = commit.slice(0, 12);

rmSync(output, { recursive: true, force: true });
cpSync(source, output, { recursive: true });

const swPath = `${output}/sw.js`;
const sw = readFileSync(swPath, 'utf8');
if (!sw.includes('__BUILD__')) throw new Error('public/sw.js has no __BUILD__ placeholder to stamp');
writeFileSync(swPath, sw.replaceAll('__BUILD__', buildId));

console.log(`Built dist/ with service worker build ${buildId}`);
