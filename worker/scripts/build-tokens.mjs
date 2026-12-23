// Generates worker/src/styles/tokens.css and worker/tailwind.tokens.cjs from
// docs/design/tokens.json (the single source of truth for design values —
// see docs/design/design-system.md #7, "Token flow").
//
// Usage:
//   node scripts/build-tokens.mjs          writes both generated files
//   node scripts/build-tokens.mjs --check  exits 1 if generated files would
//                                          change (CI drift check), writes nothing
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const tokensPath = join(root, '../docs/design/tokens.json');
const cssOutPath = join(root, 'src/styles/tokens.css');
const tailwindOutPath = join(root, 'tailwind.tokens.cjs');

const GENERATED_HEADER =
  '/* GENERATED FILE — do not edit by hand.\n' +
  ' * Source: docs/design/tokens.json. Run `node scripts/build-tokens.mjs` after editing it.\n' +
  ' * See docs/design/design-system.md #7 (Token flow). */\n';

const tokens = JSON.parse(await readFile(tokensPath, 'utf8'));

// --- reference resolution: "{color.brand.primary}" -> the resolved leaf value ---

function getByPath(obj, path) {
  const parts = path.split('.');
  let node = obj;
  for (const part of parts) {
    if (node == null || typeof node !== 'object') return undefined;
    node = part in node ? node[part] : node[part.replaceAll('-', '')] ?? node[part];
  }
  return node;
}

function resolveValue(value, all, seen = []) {
  if (typeof value === 'string') {
    const m = value.match(/^\{([^}]+)\}$/);
    if (m) {
      if (seen.includes(m[1])) throw new Error(`Circular token reference: ${seen.join(' -> ')} -> ${m[1]}`);
      const target = getByPath(all, m[1]);
      if (!target || !('$value' in target)) throw new Error(`Unresolvable token reference {${m[1]}}`);
      return resolveValue(target.$value, all, [...seen, m[1]]);
    }
    return value;
  }
  if (Array.isArray(value)) return value.map((v) => resolveValue(v, all, seen));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = resolveValue(v, all, seen);
    return out;
  }
  return value;
}

// --- walk tokens.json collecting every leaf (a node with "$value") as {path, value, type} ---

function collectLeaves(node, path, type, out) {
  if (node == null || typeof node !== 'object') return;
  if ('$value' in node) {
    out.push({ path, value: resolveValue(node.$value, tokens), type: node.$type ?? type });
    return;
  }
  const nextType = node.$type ?? type;
  for (const [key, child] of Object.entries(node)) {
    if (key.startsWith('$')) continue;
    collectLeaves(child, [...path, key], nextType, out);
  }
}

const leaves = [];
for (const [key, child] of Object.entries(tokens)) {
  if (key.startsWith('$')) continue;
  collectLeaves(child, [key], child.$type, leaves);
}

// --- CSS custom property name for a leaf path, e.g. ["color","bg","canvas"] -> --color-bg-canvas ---

const cssVarName = (path) => `--${path.join('-')}`;

function cssValue(type, value) {
  switch (type) {
    case 'fontFamily':
      return value.map((f) => (f.includes(' ') ? `"${f}"` : f)).join(', ');
    case 'cubicBezier':
      return `cubic-bezier(${value.join(', ')})`;
    case 'shadow': {
      const v = value;
      return `${v.offsetX} ${v.offsetY} ${v.blur} ${v.spread} ${v.color}`;
    }
    case 'typography':
      return null; // expanded into sub-properties below, not emitted directly
    default:
      return String(value);
  }
}

const cssLines = [];
for (const leaf of leaves) {
  if (leaf.type === 'typography') {
    const v = leaf.value;
    for (const [field, fv] of Object.entries(v)) {
      const sub = field.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`); // fontSize -> font-size
      const subType = field === 'fontFamily' ? 'fontFamily' : 'other';
      cssLines.push(`  ${cssVarName([...leaf.path, sub])}: ${cssValue(subType, fv)};`);
    }
    continue;
  }
  const out = cssValue(leaf.type, leaf.value);
  if (out !== null) cssLines.push(`  ${cssVarName(leaf.path)}: ${out};`);
}

const tokensCss = `${GENERATED_HEADER}\n:root {\n${cssLines.join('\n')}\n}\n`;

// --- tailwind.tokens.cjs: only the two shapes worker/tailwind.config.js actually consumes
// today (colors.brand.*, admin fontFamily keys). Extend this as tailwind.config.js grows. ---

function leafAt(prefix) {
  const found = leaves.find((l) => l.path.join('.') === prefix);
  if (!found) throw new Error(`Expected token not found: ${prefix}`);
  return found.value;
}

const brand = {
  primary: leafAt('color.brand.primary'),
  primaryHover: leafAt('color.brand.primary-hover'),
  onPrimary: leafAt('color.brand.on-primary'),
  primaryContainer: leafAt('color.brand.tint'),
  onPrimaryContainer: leafAt('color.brand.on-tint'),
  secondary: leafAt('color.text.muted'),
  surface: leafAt('color.bg.canvas'),
  surfaceContainerLow: leafAt('color.bg.subtle'),
  onSurface: leafAt('color.text.default'),
  onSurfaceVariant: leafAt('color.text.secondary'),
  textSecondary: leafAt('color.android-legacy.text-secondary'),
  divider: leafAt('color.android-legacy.divider'),
  borderStrong: leafAt('color.border.strong'),
  success: leafAt('color.android-legacy.success'),
  tertiaryContainer: leafAt('color.status.success-bg'),
  onTertiaryContainer: leafAt('color.status.success-fg'),
  error: leafAt('color.status.danger'),
  onError: leafAt('color.brand.on-primary'),
  errorContainer: leafAt('color.status.danger-bg'),
  onErrorContainer: leafAt('color.android-legacy.on-error-container'),
  ratingStar: leafAt('color.android-legacy.rating-star'),
  ratingStarContainer: leafAt('color.android-legacy.rating-star-container'),
  onRatingStarContainer: leafAt('color.android-legacy.on-rating-star-container'),
};

const fontFamily = {
  disp: leafAt('font.family.admin-display').map((f) => (f.includes(' ') ? `"${f}"` : f)),
  barlow: leafAt('font.family.admin-body').map((f) => (f.includes(' ') ? `"${f}"` : f)),
  plexmono: leafAt('font.family.admin-mono').map((f) => (f.includes(' ') ? `"${f}"` : f)),
};

const tailwindTokensJs =
  GENERATED_HEADER.replace(/\/\*/, '//').replace(/\*\//, '').replace(/\n \*/g, '\n//') +
  `\nmodule.exports = ${JSON.stringify({ colors: { brand }, fontFamily }, null, 2)};\n`;

// --- write or check ---

const check = process.argv.includes('--check');
const outputs = [
  [cssOutPath, tokensCss],
  [tailwindOutPath, tailwindTokensJs],
];

if (check) {
  let drifted = false;
  for (const [path, content] of outputs) {
    const current = await readFile(path, 'utf8').catch(() => null);
    if (current !== content) {
      console.error(`DRIFT: ${path} does not match docs/design/tokens.json. Run \`node scripts/build-tokens.mjs\`.`);
      drifted = true;
    }
  }
  if (drifted) process.exit(1);
  console.log('tokens.css and tailwind.tokens.cjs are up to date with tokens.json.');
} else {
  for (const [path, content] of outputs) await writeFile(path, content);
  console.log(`Wrote ${cssOutPath}\nWrote ${tailwindOutPath}`);
}
