import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const origin='https://velvet-transfer.hosted-api.workers.dev/';
test('public homepage uses descriptive brand metadata and canonical URL',()=>{
  const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  assert.match(html,/<title>Velvet Transfer \| Private File &amp; Text Sharing<\/title>/);
  assert.ok(html.includes('<link rel="canonical" href="'+origin+'">'));
  assert.match(html,/<meta name="description" content="[^"]*phone[^"]*laptop[^"]*"/);
  assert.match(html,/<noscript>[\s\S]*Velvet Transfer[\s\S]*<\/noscript>/);
});
test('sitemap advertises only the public homepage, never session links',()=>{
  const sitemap=readFileSync(new URL('../public/sitemap.xml',import.meta.url),'utf8');
  assert.deepEqual([...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(m=>m[1]),[origin]);
});
test('robots instructions keep API crawling out and point to public sitemap',()=>{
  const robots=readFileSync(new URL('../public/robots.txt',import.meta.url),'utf8');
  assert.match(robots,/^Disallow: \/api\/$/m);
  assert.ok(robots.includes('Sitemap: '+origin+'sitemap.xml'));
});
