import http from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { chromium } from 'playwright';
import axe from 'axe-core';
const secret=process.env.SCAN_WORKER_TOKEN;
const proxy=process.env.SCAN_EGRESS_PROXY;
if(!secret||secret.length<32||!proxy||process.env.SCAN_ISOLATION_CONFIRMED!=='yes')throw Error('Configure authenticated worker and isolated egress before starting');
const tags=['wcag2a','wcag2aa','wcag2aaa','wcag21a','wcag21aa','wcag21aaa','wcag22aa','wcag22aaa','best-practice'];
const normalize=(raw,base)=>{const u=new URL(raw,base);if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.port)throw Error('Invalid URL');u.hash='';u.search='';return u.href};
const summarize=r=>({rule:r.id,title:r.help,description:r.description,helpUrl:r.helpUrl,impact:r.impact,tags:r.tags,wcag:r.tags.filter(t=>/^wcag\d{3,4}$/.test(t)).map(t=>t.slice(4).split('').join('.')).join(', '),count:r.nodes.length,examples:r.nodes.slice(0,100).map(n=>({html:n.html.slice(0,1000),target:n.target,summary:n.failureSummary||'',impact:n.impact,data:[...n.any,...n.all,...n.none].map(c=>({id:c.id,data:c.data,message:c.message}))}))});
async function audit(raw,maxPages,contrastOnly=false){
 const start=normalize(raw),origin=new URL(start).origin,queue=[start],seen=new Set(),pages=[];
 const browser=await chromium.launch({headless:true,chromiumSandbox:true,proxy:{server:proxy},args:['--disable-quic','--disable-background-networking']});
 const deadline=Date.now()+(contrastOnly?19000:180000);
 try{while(queue.length&&seen.size<maxPages&&Date.now()<deadline){
 const url=queue.shift();if(seen.has(url))continue;seen.add(url);
 const entry={url,views:[]};pages.push(entry);
 for(const [name,width,height] of [['desktop',1280,900],['mobile',320,900]]){
 if(Date.now()>deadline){entry.views.push({name,error:'Limit czasu całego audytu'});break}
 const context=await browser.newContext({viewport:{width,height},serviceWorkers:'block',acceptDownloads:false,reducedMotion:'reduce',locale:'pl-PL'});
 try{await context.route('**/*',route=>{const r=route.request();try{normalize(r.url());if(!['GET','HEAD'].includes(r.method()))return route.abort();return route.continue()}catch{return route.abort()}});
 const page=await context.newPage();page.on('popup',p=>p.close().catch(()=>{}));
 const response=await page.goto(url,{waitUntil:'domcontentloaded',timeout:15000});
 if(!response||response.status()>=400||!String(response.headers()['content-type']).includes('text/html'))throw Error('Brak poprawnego dokumentu HTML');
 const actual=normalize(page.url());if(new URL(actual).origin!==origin&&new URL(actual).hostname.replace(/^www\./,'')!==new URL(origin).hostname.replace(/^www\./,''))throw Error('Przekierowanie poza badaną domenę');
 await page.waitForTimeout(600);
 await page.evaluate(axe.source);const result=await page.evaluate(async ({tags,contrastOnly})=>{const a=await window.axe.run(contrastOnly?{runOnly:{type:'rule',values:['color-contrast','color-contrast-enhanced']}}:{runOnly:{type:'tag',values:tags}});return {violations:a.violations,incomplete:a.incomplete,passes:a.passes.map(x=>({id:x.id,tags:x.tags,count:x.nodes.length})),inapplicable:a.inapplicable.map(x=>x.id)}},{tags,contrastOnly});
 const structure=await page.evaluate(()=>({title:document.title,lang:document.documentElement.lang,images:document.images.length,links:document.links.length,forms:document.forms.length,headings:[...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].slice(0,200).map(e=>({level:Number(e.tagName[1]),text:e.textContent.trim().slice(0,160)})),width:innerWidth,scrollWidth:document.documentElement.scrollWidth,urls:[...document.querySelectorAll('a[href]')].slice(0,1000).map(e=>e.href)}));
 const urls=structure.urls;delete structure.urls;
 entry.views.push({name,width,height,actual,status:response.status(),structure,violations:result.violations.map(summarize),incomplete:result.incomplete.map(summarize),passes:result.passes,inapplicable:result.inapplicable});
 if(name==='desktop')for(const link of urls){try{const next=normalize(link);if(new URL(next).origin===new URL(actual).origin&&!seen.has(next)&&!queue.includes(next)&&queue.length<200&&!/\.(pdf|zip|jpg|png|mp4|docx|xlsx)$/i.test(new URL(next).pathname))queue.push(next)}catch{}}
 }catch(e){entry.views.push({name,error:String(e.message).slice(0,300)})}finally{await context.close()}
 }
 }}finally{await browser.close()}
 return {engine:'browser-axe-v1',url:start,scope:'Automatyczna analiza wyrenderowanych stron, desktop 1280 px i mobile 320 px. Pełna zgodność wymaga audytu manualnego.',pages,discoveredRemaining:queue.length,limit:maxPages,manualReview:['Obsługa klawiaturą i kolejność fokusu','Czytniki ekranu','Znaczenie tekstów alternatywnych','Napisy i audiodeskrypcja','Zrozumiałość treści','Procesy wieloetapowe i formularze','Powiększenie 200% i odstępy tekstu']};
}
let busy=false;
http.createServer(async(req,res)=>{res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');const send=(s,x)=>{res.statusCode=s;res.end(JSON.stringify(x))};const auth=Buffer.from(req.headers.authorization||''),expected=Buffer.from('Bearer '+secret);if(auth.length!==expected.length||!timingSafeEqual(auth,expected))return send(403,{error:'Forbidden'});if(req.method!=='POST'||!['/scan','/contrast'].includes(req.url))return send(404,{error:'Not found'});if(busy)return send(429,{error:'Busy'});busy=true;try{let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>4096){req.destroy();return}}const body=JSON.parse(raw);const result=await audit(body.url,Math.max(1,Math.min(10,Number(body.maxPages)||1)),req.url==='/contrast');send(200,result)}catch(e){send(422,{error:'Audit failed'})}finally{busy=false}}).listen(3000,'0.0.0.0');
