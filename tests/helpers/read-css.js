import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const localImport = /^[ \t]*@import[ \t]+(['"])(?![a-z]+:|\/\/)([^'"\r\n]+)\1;[ \t]*(\r?\n|$)/gim;

// Track only ancestors. Importing the same sheet twice at different points
// in the cascade must include it twice.
function* parts(filePath, source, ancestors) {
  const chain = [...ancestors, filePath];
  let offset = 0;
  for (const match of source.matchAll(localImport)) {
    yield source.slice(offset, match.index);
    const child = resolve(dirname(filePath), match[2]);
    if (chain.includes(child)) throw new Error('Circular CSS import: ' + [...chain, child].join(' -> '));
    yield { child, chain, newline: match[3] };
    offset = match.index + match[0].length;
  }
  yield source.slice(offset);
}

function resolveSheet(filePath) {
  return filePath instanceof URL ? fileURLToPath(filePath) : resolve(root, filePath);
}

function inline(source, newline) {
  return source.endsWith('\n') ? source : source + newline;
}

async function expand(file, ancestors) {
  const chunks = parts(file, await readFile(file, 'utf8'), ancestors);
  return (await Promise.all(Array.from(chunks, async part => typeof part === 'string'
    ? part : inline(await expand(part.child, part.chain), part.newline)))).join('');
}

function expandSync(file, ancestors) {
  const chunks = parts(file, readFileSync(file, 'utf8'), ancestors);
  return Array.from(chunks, part => typeof part === 'string'
    ? part : inline(expandSync(part.child, part.chain), part.newline)).join('');
}

export async function readCss(filePath) {
  return expand(resolveSheet(filePath), []);
}

export function readCssSync(filePath) {
  return expandSync(resolveSheet(filePath), []);
}
