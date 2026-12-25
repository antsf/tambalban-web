// `wrangler <args>` with the commit baked in, so the page names the build that is live.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { commitId } from './commit-id.mjs';

const wrangler = fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url));
const { status } = spawnSync(process.execPath, [wrangler, ...process.argv.slice(2), '--define', `__COMMIT__:${JSON.stringify(commitId())}`], { stdio: 'inherit' });
process.exit(status ?? 1);
