import plugin from '../src/cg51.js';
import { createHost, context } from '../tests/helpers.mjs';
const html=[
 '<link rel="next" href="/category/wpcz/page/2/">',
 '<article itemscope itemtype="http://schema.org/BlogPosting">',
 '<meta itemprop="url mainEntityOfPage" content="/archives/285657/" />',
 '<meta itemprop="dateModified" content="2026-12-01T11:00:00+07:00">',
 '<a href="/archives/285657/"><div class="post-card" id="post-card-285657">',
 '<div class="blog-background" x-bg-loader-url="https://pic.example/a.jpeg" data-no-loading="1"></div>',
 '<div class="post-card-mask"><div class="post-card-container">',
 '<h2 class="post-card-title" itemprop="headline">測試標題 &amp; 吃瓜</h2>',
 '</div></div></div></a></article>'
].join('');
const host=createHost(()=>({data:html,ok:true,status:200,headers:{}}));
try{const r=await plugin(host).catalog.list({categoryId:'wpcz'},context());console.log('OK',JSON.stringify(r).slice(0,300));}catch(e){console.log('ERR',e.code,e.message);}
const m=/<article[\s\S]*?<h2 class="post-card-title"[\s\S]*?<\/h2>/gi.exec(html);
console.log('BLOCK',m?m[0].slice(0,200):'NONE');
