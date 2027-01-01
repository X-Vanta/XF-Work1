import ts from 'typescript'
import { readFileSync, readdirSync } from 'node:fs'
import { findWords, messages } from '../packages/shared/index'
import { mockMenu } from '../packages/shared/data/mockMenu'
const root = ''
function source(dir:string):string[]{return readdirSync(dir,{withFileTypes:true}).flatMap(f=>f.isDirectory()?source(dir+'/'+f.name):/\.(ts|vue|css|txt)$/.test(f.name)?[dir+'/'+f.name]:[])}
const files=['apps/customer/src','apps/kds/src','apps/admin/src','packages/shared'].flatMap(source).concat(['apps/customer/index.html','apps/admin/index.html','apps/kds/index.html'])
const counts = { colors: 0, words: 0, emoji: 0, any: 0, copy: 0, menu: 0, variables: 0 }
function report(key: keyof typeof counts, file: string, hits: string[]) {
  if (!hits.length) return
  counts[key] += hits.length
  console.error(file, key, [...new Set(hits)])
}
const sources = files.map(file => ({file, content:readFileSync(root + file,'utf8')}))
const defined = new Set(sources.flatMap(({content}) =>
  [...content.matchAll(/(--[\w-]+)['"]?\s*:/g)].map(match => match[1])))
for (const {file, content} of sources) {
  const refs = [...content.matchAll(/\bvar\(\s*(--[\w-]+)/g)].map(match => match[1])
  report('variables',file,refs.filter(name => !/^--(?:el|van)-/.test(name) && !defined.has(name)))
  if(!/styles\/(tokens|vant-theme|element-theme|kds-theme|chartTheme)\./.test(file))report('colors', file, content.match(/#(?:[a-f0-9]{8}|[a-f0-9]{6}|[a-f0-9]{4}|[a-f0-9]{3})(?![\w-])|\brgba?\s*\(/gi) ?? [])
  report('emoji', file, content.match(/\p{Extended_Pictographic}/gu) ?? [])
  report('any', file, content.match(/\bany\b/g) ?? [])
  // Only match Chinese copy and text literals. CSS percentages are lengths.
  const script=content.match(/<script[^>]*>([\s\S]*?)<\/script>/)?.[1]??(file.endsWith('.ts')?content:'')
  const literals:string[]=[]
  const visit=(node:ts.Node)=>{if(ts.isStringLiteralLike(node))literals.push(node.text);ts.forEachChild(node,visit)}
  visit(ts.createSourceFile(file,script,ts.ScriptTarget.Latest,true))
  const template=content.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g,'').replace(/style="[^"]*"/g,'')
  literals.push(...[...template.matchAll(/>([^<>]+)</g)].map(m=>m[1]),...[...template.matchAll(/(?:placeholder|title|aria-label|alt)="([^"]*)"/g)].map(m=>m[1]))
  const strings=literals.join(' ')
  report(
    'words',
    file,
    (['packages/shared/data/words.ts','apps/admin/src/system-prompt.txt'].includes(file)?[]:findWords(strings)).map((h) => h.word),
  )
}
for (const [key, pair] of Object.entries(messages))
  for (const text of pair)
    report(
      'copy',
      key,
      findWords(text).map((h) => h.word),
    )
for (const d of mockMenu)
  report(
    'menu',
    d.name,
    findWords(JSON.stringify(d)).map((h) => h.word),
  )
console.log({ files: files.length, keys: Object.keys(messages).length, dishes: mockMenu.length, ...counts })
if (Object.values(counts).some(Boolean)) process.exitCode = 1
