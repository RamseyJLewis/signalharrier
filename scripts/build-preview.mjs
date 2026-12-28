// Deliberate allowlist: package the synthetic preview, never legacy source.
import { mkdir, lstat, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderMarkdown } from '../demo/markdown.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// The licenses must ship with the fonts.
export const previewFiles = [
  'index.html', 'instrument.css', 'tool.css', 'signal.css', 'app.mjs', 'core.mjs', 'build-mistakes.mjs', 'mapping-review.mjs', 'audience-analysis.mjs', 'capabilities.mjs', 'drafts.mjs', 'worksheet.mjs', 'parameter-names.mjs', 'site-terms.mjs', 'work-history.mjs', 'markdown.mjs', 'harrier-icon.png',
  'barlow-latin-400-normal.woff2', 'barlow-latin-500-normal.woff2', 'barlow-latin-600-normal.woff2', 'ibm-plex-mono-latin-400-normal.woff2', 'barlow-ofl.txt', 'ibm-plex-mono-ofl.txt',
].map(name => ['demo/' + name, name]);
// The guide testers read is the reviewed Markdown file, so the two cannot drift apart.
// It takes the drawn symbols and the suite header from the tool page, where the tool itself becomes a link.
export async function buildGuide() {
  const { title, html } = renderMarkdown(await readFile(join(root, 'docs/USER-GUIDE.md'), 'utf8'));
  const page = await readFile(join(root, 'demo/index.html'), 'utf8');
  const [symbols] = /<svg class="hx-symbols"[\s\S]*?<\/defs><\/svg>/.exec(page), [header] = /<header>[\s\S]*?<\/header>/.exec(page);
  const here = /<span class="hx-here" aria-current="page">([\s\S]*?)<\/span><\/li>/;
  if (!here.test(header)) throw new Error('The suite header does not mark this tool.');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="dark"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'; img-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'"><title>${title} | Harrier CX</title><link rel="icon" type="image/png" href="./harrier-icon.png">
<link rel="stylesheet" href="./instrument.css">
<link rel="stylesheet" href="./tool.css">
<link rel="stylesheet" href="./signal.css">
</head>
<body class="hx hx-housing">${symbols}<a class="hx-skip" href="#main">Skip to content</a>
${header.replace(here, '<a href="./index.html">$1</a></li>')}
<aside class="hx-preview" aria-label="Status"><strong>Development preview.</strong></aside>
<main id="main" class="hx-page" tabindex="-1"><div class="guide hx-sheet">
${html}
<p><a href="./index.html">Open SignalHarrier</a></p>
</div></main><footer class="page-foot">Harrier CX. Independent tools for digital experience teams.</footer></body></html>
`;
}
export async function buildPreview(output = join(root, 'dist-preview')) {
  const entries = [];
  for (const [source, name] of previewFiles) {
    const path = join(root, source);
    const stat = await lstat(path);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Unsafe preview source: ' + source);
    const bytes = await readFile(path);
    entries.push({ name, bytes, sha256: createHash('sha256').update(bytes).digest('hex') });
  }
  const guide = Buffer.from(await buildGuide());
  entries.push({ name: 'guide.html', bytes: guide, sha256: createHash('sha256').update(guide).digest('hex') });
  // Refuse existing directories (including symlinks); no recursive deletion.
  await mkdir(output);
  for (const { name, bytes } of entries) {
    await writeFile(join(output, name), bytes, { flag: 'wx' });
  }
  await writeFile(join(output, 'preview-manifest.json'), JSON.stringify({
    product: 'SignalHarrier', kind: 'synthetic-preview', productionReady: false,
    files: entries.map(({ name, sha256, bytes }) => ({ name, sha256, size: bytes.length }))
  }, null, 2) + '\n', { flag: 'wx' });
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await buildPreview();
  console.log('Synthetic preview built; not a release artifact.');
}
