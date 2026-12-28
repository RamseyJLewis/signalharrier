// Builds the review copy: the same preview as pages that open with a double-click, for
// checks by a person without any hosting. It is made from one exact commit and says which.
// Usage: node scripts/build-review.mjs [folder]
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDraft } from '../demo/core.mjs';
import { renderMarkdown } from '../demo/markdown.mjs';
import { buildWorksheetPage, reviewWorksheet } from '../demo/worksheet.mjs';
import { buildGuide, previewFiles } from './build-preview.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = path => readFile(join(root, path), 'utf8');
const sha256 = (text, encoding) => createHash('sha256').update(text).digest(encoding);
function only(text, from, to) {
  if (text.split(from).length !== 2) throw Error('Expected exactly once: ' + String(from).slice(0, 80));
  return text.replace(from, () => to);
}

// Browsers refuse separate modules in a page opened from disk. Each module becomes a
// function that returns its exports, so names in different files still cannot clash.
export async function joinModules(entry, load = name => read('demo/' + name)) {
  const done = new Map();
  const nameOf = file => 'module_' + file.replace(/\W/g, '_');
  async function add(file, parents) {
    if (done.has(file)) return;
    if (parents.includes(file)) throw Error('Modules import each other: ' + file);
    const imports = [], exported = [];
    let code = await load(file);
    code = code.replace(/^import \{([\w,\s$]+)\} from '\.\/([\w-]+\.mjs)';$/gm, (_, names, from) => { imports.push(from); return `const {${names}}=${nameOf(from)};`; });
    code = code.replace(/^export (const|function) ([\w$]+)/gm, (_, kind, name) => { exported.push(name); return kind + ' ' + name; });
    if (/^\s*(import|export)\b|\bimport\s*[(.]/m.test(code) || /<\/script/i.test(code)) throw Error('Cannot join ' + file);
    for (const from of imports) await add(from, [...parents, file]);
    done.set(file, `const ${nameOf(file)}=(()=>{\n${code}\nreturn {${exported.join(',')}};\n})();`);
  }
  await add(entry, []);
  return "'use strict';\n" + [...done.values()].join('\n');
}

// Task 2 of the user guide, with made-up site names, for an Adobe Target practitioner to read.
export function practitionerSample() {
  const c = (signal, operator, value) => ({ kind: 'condition', signal, operator, value });
  const draft = createDraft('Returning phone and tablet visitors, not at checkout', { kind: 'group', logic: 'AND', children: [
    c('visitorType', 'equals', 'returning'), c('pageType', 'not_equals', 'checkout'),
    { kind: 'group', logic: 'OR', children: [c('deviceType', 'equals', 'mobile'), c('deviceType', 'equals', 'tablet')] },
  ] });
  const terms = { schema: 'harrier-site-terms/1', source: 'entered-by-hand', terms: { pageType: { parameter: 'pageCategory', values: { homepage: 'home', product: 'pdp', checkout: 'checkout' } } } };
  if (!reviewWorksheet(draft, terms).readyForSignOff) throw Error('The sample worksheet has open problems.');
  return buildWorksheetPage(draft, terms);
}

// The same visible line on every page, because each page can be opened or passed on alone.
export const reviewLabel = commit => `<p class="review-copy">Review copy of commit <code>${commit}</code>. Synthetic data only. Works offline. Not a release.</p>`;

export async function buildReview(output, commit) {
  if (!/^[0-9a-f]{40}$/.test(commit)) throw Error('A review copy needs a full commit id.');
  const packaged = ending => previewFiles.filter(([source]) => source.endsWith(ending)), images = new Map();
  const inline = async (source, type) => `data:${type};base64,` + (await readFile(join(root, source))).toString('base64');
  for (const [source, name] of packaged('.png')) images.set(name, await inline(source, 'image/png'));
  // The pages load these in the same order as the package lists them.
  const sheets = packaged('.css').map(([, name]) => `<link rel="stylesheet" href="./${name}">\n`).join('');
  let styles = (await Promise.all(packaged('.css').map(([source]) => read(source)))).join('\n');
  for (const [source, name] of packaged('.woff2')) styles = only(styles, `'./${name}'`, `'${await inline(source, 'font/woff2')}'`);
  // One file per page: styles, fonts and images go inside, and the policy names them exactly.
  // The hosted pages link to the other products. The offline copy keeps only the names of this one.
  const withoutSuiteLinks = html => {
    const parts = /<a class="hx-home" [^>]*>(<svg [\s\S]*?<\/svg>Harrier CX)<span[^>]*>[^<]*<\/span><\/a><ul class="hx-tools">[\s\S]*?<\/ul><span class="hx-end">[\s\S]*?<\/span><\/a><\/span>/;
    if (!parts.test(html)) throw Error('The suite header was not found.');
    return html.replace(parts, '<span class="hx-home">$1</span><span class="hx-here">SignalHarrier</span>');
  };
  const selfContained = html => {
    let page = only(withoutSuiteLinks(html), sheets, `<style>${styles}</style>\n`);
    page = only(page, "font-src 'self'", 'font-src data:');
    page = only(only(page, "style-src 'self'", `style-src 'sha256-${sha256(styles, 'base64')}'`), "img-src 'self'", 'img-src data:');
    for (const [name, data] of images) page = page.replaceAll(`"./${name}"`, `"${data}"`);
    return only(page, 'Development preview', 'Review copy ' + commit.slice(0, 7));
  };
  const script = await joinModules('app.mjs');
  const label = reviewLabel(commit), atEnd = html => only(html, '</main>', label + '</main>');
  // A hosted preview has a deliberate contact navigation. The offline copy keeps the
  // readable contact instruction but must not expose even a clickable external reference.
  const offlineApp = only(await read('demo/index.html'),
    '<a target="_blank" rel="noopener" href="https://ramseyjlewis.com/contact/">Request Founder Access (opens in a new tab)</a>',
    '<strong>Request Founder Access</strong> (contact page: ramseyjlewis.com/contact/)');
  let app = atEnd(selfContained(offlineApp));
  app = only(only(app, '<script type="module" src="./app.mjs"></script>', `<script>${script}</script>`), "script-src 'self'", `script-src 'sha256-${sha256(script, 'base64')}'`);
  const guide = await buildGuide(), selfGuide = atEnd(selfContained(guide));
  // The checks use the guide's page, with their own text.
  const checks = renderMarkdown((await read('docs/HANDS-ON-CHECKS.md')).replaceAll('](USER-GUIDE.md#', '](#guide-'));
  const start = selfGuide.replace(/<title>[^<]*/, () => '<title>' + checks.title + ' | Harrier CX')
    .replace(/(<div class="guide hx-sheet">\n)[\s\S]*(\n<p><a href="\.\/index\.html">)/, (_, open, close) => open + checks.html.replaceAll('href="#guide-', 'href="./guide.html#')
      + `\n<p><a href="./practitioner-worksheet.html">Open the sample worksheet for the practitioner</a></p>` + close);
  const licenses = Object.fromEntries(await Promise.all(packaged('.txt').map(async ([source, name]) => [name, await read(source)])));
  const files = { ...licenses, 'START-HERE.html': start, 'index.html': app, 'guide.html': selfGuide, 'practitioner-worksheet.html': only(practitionerSample(), '<main>\n', '<main>\n' + label + '\n') };
  for (const [name, html] of Object.entries(files)) if (name.endsWith('.html') && /(?:src|href)="(?!data:|#|\.\/(?:index|guide|practitioner-worksheet)\.html)/.test(html.replace(/<script>[\s\S]*<\/script>/, ''))) throw Error('Outside reference in ' + name);
  await mkdir(output);
  for (const [name, html] of Object.entries(files)) await writeFile(join(output, name), html, { flag: 'wx' });
  const manifest = { product: 'SignalHarrier', kind: 'synthetic-review-copy', productionReady: false, offline: true, commit, files: Object.entries(files).map(([name, html]) => ({ name, sha256: sha256(html, 'hex'), size: Buffer.byteLength(html) })) };
  await writeFile(join(output, 'review-manifest.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  if (git('status', '--porcelain')) throw Error('Commit or remove your changes first, so the copy matches its commit.');
  const commit = git('rev-parse', 'HEAD'), output = resolve(process.argv[2] ?? join(root, 'dist-review'));
  await buildReview(output, commit);
  console.log(`Review copy of ${commit} built in ${output}. Not a release.`);
}
