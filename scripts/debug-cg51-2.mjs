import fs from 'node:fs';
const src=fs.readFileSync('src/cg51.js','utf8');
const m=/const parts = regexExec\(([^,]+), block\)/.exec(src);
console.log('REGEX_SOURCE',m?.[1]);
const parts=new RegExp('<article[^>]*>[\\s\\S]*?<meta itemprop="url mainEntityOfPage" content="([^"]+)"[\\s\\S]*?<a href="([^"]+)"[^>]*>[\\s\\S]*?<div class="blog-background"[^>]*x-bg-loader-url="([^"]+)"[\\s\\S]*?<h2 class="post-card-title"[^>]*>([\\s\\S]*?)<\\/h2>','i');
const block='<article itemscope itemtype="http://schema.org/BlogPosting"><meta itemprop="url mainEntityOfPage" content="/archives/285657/" /><meta itemprop="dateModified" content="2026-12-01T11:00:00+07:00"><a href="/archives/285657/"><div class="post-card"><div class="blog-background" x-bg-loader-url="https://pic.example/a.jpeg"></div><h2 class="post-card-title">測試標題</h2>';
console.log('MATCH',JSON.stringify(parts.exec(block)?.slice(1)));
