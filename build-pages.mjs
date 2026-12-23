import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const root = 'QueryLab-Pages';
const read = name => readFileSync(join(root, name), 'utf8');
const save = (name, text) => writeFileSync(join(root, name), text);
const hash = buffer => createHash('sha256').update(buffer).digest('hex').slice(0, 16);
const catalog = read('problems.json');
const questions = JSON.parse(catalog);
const count = questions.reduce((n,q) => n + q.cases.length, 0);
const sw = read('sw.js');
const assets = JSON.parse(sw.match(/const assets=(\[.*?\]);/)[1]);
for (const asset of assets) {
  if (!existsSync(join(root,asset))) throw Error('Missing offline asset ' + asset);
}
const html = read('index.html').replace(/data-version="[^"]*"/, 'data-version="' + hash(catalog) + '"');
save('index.html',html);
const contents = assets.filter(x=>x!=='./').map(x=>readFileSync(join(root,x)));
const version = hash(Buffer.concat(contents));
save('sw.js',sw.replace(/ql-pages-[0-9a-f]+/, 'ql-pages-'+version));
console.log(questions.length, 'questions,', count, 'cases, cache', version);
