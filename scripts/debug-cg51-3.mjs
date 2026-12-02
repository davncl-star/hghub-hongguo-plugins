import { createHost, context } from '../tests/helpers.mjs';
import plugin from '../src/cg51.js';
const html=[
 '<article itemscope itemtype="http://schema.org/BlogPosting">',
 '<meta itemprop="url mainEntityOfPage" content="/archives/285657/" />',
 '<meta itemprop="dateModified" content="2026-12-01T11:00:00+07:00">',
 '<a href="/archives/285657/"><div class="post-card"><div class="blog-background" x-bg-loader-url="https://pic.example/a.jpeg"></div>',
 '<h2 class="post-card-title" itemprop="headline">測試標題 &amp; 吃瓜</h2>',
 '</div></a></article>'
].join('');
const host=createHost(r=>({data:html,ok:true,status:200,headers:{}}));
try{ console.log(JSON.stringify(await plugin(host).catalog.list({categoryId:'wpcz'},context())).slice(0,400)); }
catch(e){ console.log('ERR',e.code,e.message); }
