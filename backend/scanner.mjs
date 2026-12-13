import { lookup } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import ipaddr from 'ipaddr.js';
import { load } from 'cheerio';
export function target(raw){
 if(typeof raw!=='string'||raw.length>2048)throw Error('Podaj adres strony.');
 const u=new URL(/^https?:\/\//i.test(raw.trim())?raw.trim():'https://'+raw.trim());
 if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.port||!u.hostname.includes('.')||ipaddr.isValid(u.hostname)||u.hostname.endsWith('.local')||u.hostname.endsWith('.internal'))throw Error('Dozwolone są wyłącznie publiczne domeny HTTP/HTTPS na standardowym porcie.');
 u.hash='';u.search='';return u;
}
export function publicIP(ip){try{const a=ipaddr.process(ip);return a.kind()==='ipv4'&&a.range()==='unicast'&&!a.match(ipaddr.parse('192.0.0.0'),24)&&!a.match(ipaddr.parse('198.18.0.0'),15)}catch{return false}}
async function download(u,depth=0){
 if(depth>4)throw Error('Za dużo przekierowań.');
 const addresses=await Promise.race([lookup(u.hostname,{all:true,family:4}),new Promise((_,reject)=>{const t=setTimeout(()=>reject(Error('Limit czasu DNS.')),4000);t.unref()})]);
 if(!addresses.length||addresses.some(a=>!publicIP(a.address)))throw Error('Adres poza publiczną siecią.');
 const ip=addresses[0].address;
 const response=await new Promise((resolve,reject)=>{
  const lib=u.protocol==='https:'?https:http;
  let timer;
  const req=lib.get(u,{agent:false,family:4,autoSelectFamily:false,lookup:(_h,opts,cb)=>opts.all?cb(null,[{address:ip,family:4}]):cb(null,ip,4),headers:{'User-Agent':'ANM-WCAG-Static-Audit/1.0','Accept':'text/html','Accept-Encoding':'identity'}},res=>{
   if([301,302,303,307,308].includes(res.statusCode)){res.destroy();resolve({redirect:res.headers.location});return}
   if(res.statusCode<200||res.statusCode>=300||!String(res.headers['content-type']).includes('text/html')){res.destroy();reject(Error('Strona nie zwróciła poprawnego dokumentu HTML.'));return}
   let bytes=0;const chunks=[];res.on('data',c=>{bytes+=c.length;if(bytes>2000000){req.destroy(Error('Dokument przekracza limit 2 MB.'));return}chunks.push(c)});res.on('end',()=>resolve({html:Buffer.concat(chunks).toString('utf8')}));res.on('error',reject);res.on('aborted',()=>reject(Error('Przerwano pobieranie.')));
  });timer=setTimeout(()=>req.destroy(Error('Limit czasu pobierania.')),7000);req.on('close',()=>clearTimeout(timer));req.on('error',reject);
 });
 if(response.redirect)return download(target(new URL(response.redirect,u).href),depth+1);
 if(!response.html)throw Error('Brak dokumentu HTML.');
 return {...response,url:u.href};
}
export function inspect(html){
 const $=load(html);const findings=[];const add=(rule,wcag,title,selector,filter)=>{const nodes=$(selector).filter((i,e)=>filter($(e),e));if(nodes.length)findings.push({rule,wcag,title,count:nodes.length,examples:nodes.slice(0,20).map((i,e)=>({html:($.html(e)||'').slice(0,500)})).get()})};
 add('image-alt','1.1.1','Obrazy bez atrybutu alt','img',e=>e.attr('alt')===undefined);
 add('page-lang','3.1.1','Brak języka dokumentu','html',e=>!e.attr('lang')?.trim());
 if(!$('title').text().trim())findings.push({rule:'title',wcag:'2.4.2',title:'Brak tytułu dokumentu',count:1,examples:[]});
 add('empty-link','2.4.4','Linki wymagające weryfikacji nazwy','a[href]',e=>!e.text().trim()&&!e.attr('aria-label')&&!e.attr('aria-labelledby')&&!e.find('img[alt],svg title').length&&!e.attr('title'));
 add('empty-button','4.1.2','Przyciski wymagające weryfikacji nazwy','button',e=>!e.text().trim()&&!e.attr('aria-label')&&!e.attr('aria-labelledby')&&!e.find('img[alt],svg title').length&&!e.attr('title'));
 add('input-label','3.3.2 / 4.1.2','Pola wymagające weryfikacji etykiety','input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]):not([type=image]),select,textarea',e=>!e.attr('aria-label')&&!e.attr('aria-labelledby')&&!e.attr('title')&&!e.closest('label').length&&!$('label[for]').filter((i,l)=>$(l).attr('for')===e.attr('id')&&!!e.attr('id')).length);
 const headings=$('h1,h2,h3,h4,h5,h6').map((i,e)=>({level:Number(e.tagName.slice(1)),text:$(e).text().trim().slice(0,160)})).get().slice(0,200);
 return {engine:'static-html-v1',scope:'Jedna strona, HTML bez JavaScript i CSS. Wskazówki wymagają weryfikacji; nie jest to pełny audyt WCAG.',findings,headings,images:$('img').length,links:$('a[href]').length,forms:$('form').length,issueCount:findings.reduce((n,f)=>n+f.count,0)};
}
export async function scan(raw){const u=target(raw),doc=await download(u);return {url:doc.url,...inspect(doc.html)}}
