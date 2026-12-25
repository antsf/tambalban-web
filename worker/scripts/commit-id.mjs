import { execFileSync } from 'node:child_process';

const fromGit = () => execFileSync('git', ['rev-parse', 'HEAD'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString();

// The first 7 characters of the commit being built: CI sets GITHUB_SHA, a checkout has git, else "dev".
export function commitId(sha = process.env.GITHUB_SHA, git = fromGit) {
  try { return (sha || git()).trim().slice(0, 7) || 'dev'; } catch { return 'dev'; }
}
