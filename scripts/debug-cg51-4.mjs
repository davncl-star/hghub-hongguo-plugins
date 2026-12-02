const cfg={video:{url:'https:\/\/hls.example\/index.m3u8',type:'hls'}};
const fixture='<div class="dplayer" data-config='+JSON.stringify(cfg)+'></div>';
const m=/data-config='([\s\S]*?)'/i.exec(fixture);
console.log('MATCH',!!m,m?.[1]);
try{const o=JSON.parse(m[1]);console.log('PARSED',o.video.url);}catch(e){console.log('JSON_ERR',e.message);}
