import { lookup } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import ipaddr from 'ipaddr.js';
import { load } from 'cheerio';
export function target(raw){
 if(typeof raw!=='string'||raw.length>2048)throw Error('Podaj adres strony.');
 const u=new URL(/^https?:\/\//i.test(raw.trim())?raw.trim():'https://'+raw.trim());
 if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.port||!u.hostname.includes('.')||ipaddr.isValid(u.hostname)||u.hostname.endsWith('.local')||u.hostname.endsWith('.internal')||u.hostname.endsWith('.localhost')||u.hostname.endsWith('.test')||u.hostname.endsWith('.invalid')||u.hostname.endsWith('.onion')||u.hostname.endsWith('.'))throw Error('Dozwolone są wyłącznie publiczne domeny HTTP/HTTPS na standardowym porcie.');
 u.hash='';u.search='';return u;
}
export function publicIP(ip){try{const a=ipaddr.process(ip);return a.kind()==='ipv4'&&a.range()==='unicast'&&!a.match(ipaddr.parse('192.0.0.0'),24)&&!a.match(ipaddr.parse('198.18.0.0'),15)}catch{return false}}
async function download(u,depth=0,deadline=Date.now()+18000,host=u.hostname.replace(/^www\./,''),kind='html'){
 if(Date.now()>deadline||u.hostname.replace(/^www\./,'')!==host)throw Error('Limit czasu lub przekierowanie poza domenę.');
 if(depth>4)throw Error('Za dużo przekierowań.');
 const addresses=await Promise.race([lookup(u.hostname,{all:true,family:4}),new Promise((_,reject)=>{const t=setTimeout(()=>reject(Error('Limit czasu DNS.')),Math.max(1,Math.min(4000,deadline-Date.now())));t.unref()})]);
 if(!addresses.length||addresses.some(a=>!publicIP(a.address)))throw Error('Adres poza publiczną siecią.');
 const ip=addresses[0].address;
 const response=await new Promise((resolve,reject)=>{
  const lib=u.protocol==='https:'?https:http;
  let timer;
  const req=lib.get(u,{agent:false,family:4,autoSelectFamily:false,lookup:(_h,opts,cb)=>opts.all?cb(null,[{address:ip,family:4}]):cb(null,ip,4),headers:{'User-Agent':'ANM-WCAG-Static-Audit/1.0','Accept':kind==='xml'?'application/xml,text/xml,text/plain':'text/html','Accept-Encoding':'identity'}},res=>{
   if([301,302,303,307,308].includes(res.statusCode)){res.destroy();resolve({redirect:res.headers.location});return}
   if(res.statusCode<200||res.statusCode>=300||!(kind==='xml'?/xml|text\/plain/i.test(String(res.headers['content-type'])):String(res.headers['content-type']).includes('text/html'))){res.destroy();reject(Error('Strona nie zwróciła poprawnego dokumentu HTML.'));return}
   let bytes=0;const chunks=[];res.on('data',c=>{bytes+=c.length;if(bytes>2000000){req.destroy(Error('Dokument przekracza limit 2 MB.'));return}chunks.push(c)});res.on('end',()=>resolve({html:Buffer.concat(chunks).toString('utf8')}));res.on('error',reject);res.on('aborted',()=>reject(Error('Przerwano pobieranie.')));
  });timer=setTimeout(()=>req.destroy(Error('Limit czasu pobierania.')),Math.max(1,Math.min(7000,deadline-Date.now())));req.on('close',()=>clearTimeout(timer));req.on('error',reject);
 });
 if(response.redirect)return download(target(new URL(response.redirect,u).href),depth+1,deadline,host,kind);
 if(!response.html)throw Error('Brak dokumentu HTML.');
 return {...response,url:u.href};
}
export function inspect(html){
 const $=load(html);const findings=[],checks=[];const add=(rule,wcag,title,selector,filter)=>{const candidates=$(selector),nodes=candidates.filter((i,e)=>filter($(e),e));checks.push({rule,wcag,title,tested:candidates.length,flagged:nodes.length});if(nodes.length)findings.push({rule,wcag,title,count:nodes.length,examples:nodes.slice(0,20).map((i,e)=>({html:($.html(e)||'').slice(0,500)})).get()})};
 add('image-alt','1.1.1','Obrazy bez atrybutu alt','img',e=>e.attr('alt')===undefined);
 add('page-lang','3.1.1','Brak języka dokumentu','html',e=>!e.attr('lang')?.trim());
 checks.push({rule:'title',wcag:'2.4.2',title:'Tytuł dokumentu',tested:1,flagged:$('title').text().trim()?0:1});if(!$('title').text().trim())findings.push({rule:'title',wcag:'2.4.2',title:'Brak tytułu dokumentu',count:1,examples:[]});
 add('empty-link','2.4.4','Linki wymagające weryfikacji nazwy','a[href]',e=>!e.text().trim()&&!e.attr('aria-label')&&!e.attr('aria-labelledby')&&!e.find('img[alt],svg title').length&&!e.attr('title'));
 add('empty-button','4.1.2','Przyciski wymagające weryfikacji nazwy','button',e=>!e.text().trim()&&!e.attr('aria-label')&&!e.attr('aria-labelledby')&&!e.find('img[alt],svg title').length&&!e.attr('title'));
 add('input-label','3.3.2 / 4.1.2','Pola wymagające weryfikacji etykiety','input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]):not([type=image]),select,textarea',e=>!e.attr('aria-label')&&!e.attr('aria-labelledby')&&!e.attr('title')&&!e.closest('label').length&&!$('label[for]').filter((i,l)=>$(l).attr('for')===e.attr('id')&&!!e.attr('id')).length);
 add('iframe-title','4.1.2','Ramki bez opisowej nazwy','iframe',e=>!e.attr('title')?.trim()&&!e.attr('aria-label')?.trim()&&!e.attr('aria-labelledby'));
 add('image-input','1.1.1','Przyciski graficzne bez opisu','input[type=image]',e=>!e.attr('alt')?.trim()&&!e.attr('aria-label')&&!e.attr('aria-labelledby'));
 add('area-alt','1.1.1','Obszary mapy obrazu bez opisu','area[href]',e=>!e.attr('alt')?.trim()&&!e.attr('aria-label'));
 add('positive-tabindex','2.4.3','Wymuszona kolejność fokusu','[tabindex]',e=>Number(e.attr('tabindex'))>0);
 add('autoplay','1.4.2','Automatyczne odtwarzanie do weryfikacji','audio[autoplay],video[autoplay]',e=>e.attr('muted')===undefined);
 add('video-captions','1.2.2','Materiały wideo wymagające kontroli napisów','video',e=>!e.find('track[kind=captions],track[kind=subtitles]').length);
 add('viewport-zoom','1.4.4','Ograniczenie powiększania w metadanych','meta[name=viewport]',e=>/user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(?:\.0+)?(?:\s*[,;]|\s*$)/i.test(e.attr('content')||''));
 add('empty-heading','1.3.1','Puste nagłówki','h1,h2,h3,h4,h5,h6',e=>!e.text().trim()&&!e.attr('aria-label')&&!e.attr('aria-labelledby')&&!e.find('img[alt]').length);
 add('aria-reference','4.1.2','Odwołania ARIA do brakujących elementów','[aria-labelledby],[aria-describedby],[aria-controls]',e=>['aria-labelledby','aria-describedby','aria-controls'].some(a=>(e.attr(a)||'').trim().split(/\s+/).filter(Boolean).some(id=>!$('[id]').filter((i,n)=>$(n).attr('id')===id).length)));
 add('table-headers','1.3.1','Tabele bez komórek nagłówkowych do weryfikacji','table',e=>!e.find('th').length&&e.attr('role')!=='presentation'&&e.attr('role')!=='none');
 add('ambiguous-link','2.4.4','Ogólne nazwy linków do weryfikacji','a[href]',e=>/^(kliknij tutaj|tutaj|więcej|czytaj więcej|click here|read more)$/i.test(e.text().trim())&&!e.attr('aria-label')&&!e.attr('aria-labelledby'));
 add('form-group','1.3.1','Grupy wyboru wymagające weryfikacji','input[type=radio]',e=>!e.closest('fieldset,[role=radiogroup]').length);
 const guidance={
 'image-alt':['A','Dodaj opis alternatywny przekazujący funkcję obrazu; dla dekoracji zastosuj alt="".'],
 'page-lang':['A','Ustaw właściwy język w atrybucie lang elementu html.'],
 'title':['A','Dodaj unikalny, opisowy tytuł dokumentu.'],
 'empty-link':['A','Nadaj linkowi dostępną nazwę określającą cel.'],
 'empty-button':['A','Nadaj przyciskowi dostępną nazwę opisującą działanie.'],
 'input-label':['A','Powiąż widoczną etykietę z polem formularza.'],
 'iframe-title':['A','Nadaj ramce opisowy tytuł.'],
 'image-input':['A','Dodaj tekst alternatywny opisujący akcję.'],
 'area-alt':['A','Opisz cel każdego aktywnego obszaru mapy.'],
 'positive-tabindex':['A','Sprawdź naturalną kolejność fokusu; unikaj dodatnich tabindex.'],
 'autoplay':['A','Sprawdź możliwość zatrzymania dźwięku odtwarzanego automatycznie.'],
 'video-captions':['A','Zweryfikuj obecność i jakość napisów dla nagranych materiałów.'],
 'viewport-zoom':['AA','Usuń ograniczenia skalowania i przetestuj powiększenie.'],
 'empty-heading':['A','Uzupełnij nagłówek albo usuń pusty element.'],
 'aria-reference':['A','Sprawdź i popraw identyfikatory elementów wskazywanych przez ARIA.'],
 'table-headers':['A','Sprawdź przeznaczenie tabeli; dla tabel danych oznacz nagłówki th.'],
 'ambiguous-link':['A','Uzupełnij nazwę lub kontekst linku tak, aby cel był zrozumiały.'],
 'form-group':['A','Sprawdź wspólną nazwę grupy i zastosuj fieldset z legend lub odpowiednią semantykę.']
 };
 for(const f of findings){const g=guidance[f.rule];f.level=g?.[0]||'A';f.recommendation=g?.[1]||'Zweryfikuj element ręcznie.';f.status='review';}
 const headings=$('h1,h2,h3,h4,h5,h6').map((i,e)=>({level:Number(e.tagName.slice(1)),text:$(e).text().trim().slice(0,160)})).get().slice(0,200);
 return {engine:'static-html-v1',scope:'Jedna strona, HTML bez JavaScript i CSS. Wskazówki wymagają weryfikacji; nie jest to pełny audyt WCAG.',findings,checks,headings,images:$('img').length,links:$('a[href]').length,forms:$('form').length,issueCount:findings.reduce((n,f)=>n+f.count,0)};
}
export async function scan(raw){
 const u=target(raw),deadline=Date.now()+22000,queue=[u.href],seen=new Set(),pages=[],errors=[],pdfs=new Set(),declarations=new Set();let first=null;
 const host=u.hostname.replace(/^www\./,'');
 while(queue.length&&seen.size<10&&Date.now()<deadline){
 const href=queue.shift();if(seen.has(href))continue;seen.add(href);
 try{const doc=await download(target(href),0,deadline,host),r=inspect(doc.html);first??=doc.url;
 const $=load(doc.html);for(const a of $('a[href]').slice(0,2000).toArray()){try{const link=target(new URL($(a).attr('href'),doc.url).href);if(link.hostname.replace(/^www\./,'')!==host)continue;const path=link.pathname.toLowerCase();if(path.endsWith('.pdf')){if(pdfs.size<200)pdfs.add(link.href);continue}if(/deklaracj[ae].*dost[eę]pno|deklaracja-dostepnosci/i.test(path+' '+$(a).text())){if(declarations.size<50)declarations.add(link.href)}if(/\.(zip|jpg|jpeg|png|webp|svg|mp4|docx|xlsx|css|js|xml|json)$/i.test(path))continue;if(!seen.has(link.href)&&!queue.includes(link.href)&&queue.length<100)queue.push(link.href)}catch{}}
 pages.push({url:doc.url,...r});
 }catch{errors.push({url:href,message:'Nie udało się pobrać dokumentu HTML w limicie czasu.'})}
 }
 if(!pages.length)throw Error('Brak dostępnych dokumentów HTML.');
 return {url:first,engine:'static-domain-v2',scope:'Analiza źródłowego HTML maksymalnie 10 podstron, bez renderowania CSS i JavaScript. Wskazania wymagają weryfikacji; wynik nie potwierdza zgodności WCAG.',pages,errors,remaining:queue.length,issueCount:pages.reduce((n,p)=>n+p.issueCount,0),images:pages.reduce((n,p)=>n+p.images,0),links:pages.reduce((n,p)=>n+p.links,0),forms:pages.reduce((n,p)=>n+p.forms,0),findings:pages.flatMap(p=>p.findings.map(f=>({...f,url:p.url}))),headings:pages[0].headings,pdfs:[...pdfs],declarations:[...declarations],manualReview:['Kontrast po renderowaniu CSS','Klawiatura i fokus','Czytniki ekranu','Skalowanie 200% i reflow','Treści dynamiczne','Jakość opisów i napisów','Dostępność dokumentów PDF']};
}

export async function discoverSitemap(raw){
 const root=target(raw),host=root.hostname.replace(/^www\./,''),deadline=Date.now()+18000,queue=[new URL('/sitemap.xml',root).href],seen=new Set(),urls=new Set([root.href]);let truncated=false,errors=[];
 while(queue.length&&seen.size<12&&Date.now()<deadline){
 const href=queue.shift();if(seen.has(href))continue;seen.add(href);
 try{const doc=await download(target(href),0,deadline,host,'xml');const $=load(doc.html,{xmlMode:true});const index=$('sitemapindex').length>0;
 for(const n of $(index?'sitemap > loc':'url > loc').toArray()){try{const u=target($(n).text().trim());if(u.hostname.replace(/^www\./,'')!==host)continue;if(index){if(!seen.has(u.href)&&!queue.includes(u.href)&&queue.length<100)queue.push(u.href)}else if(urls.size<5000)urls.add(u.href);else truncated=true}catch{}}
 }catch{errors.push(href)}
 }
 return {urls:[...urls],truncated:truncated||queue.length>0,errors};
}
export async function inspectPage(raw,origin){
 const u=target(raw),host=target(origin).hostname.replace(/^www\./,'');const doc=await download(u,0,Date.now()+10000,host);const $=load(doc.html),links=new Set(),pdfs=new Set(),declarations=new Set();
 for(const a of $('a[href]').slice(0,2000).toArray()){try{const link=target(new URL($(a).attr('href'),doc.url).href);if(link.hostname.replace(/^www\./,'')!==host)continue;const path=link.pathname.toLowerCase();if(path.endsWith('.pdf')){pdfs.add(link.href);continue}if(/deklaracj[ae].*dost[eę]pno|deklaracja-dostepnosci/i.test(path+' '+$(a).text()))declarations.add(link.href);if(/\.(zip|jpg|jpeg|png|webp|svg|mp4|docx|xlsx|css|js|xml|json)$/i.test(path))continue;links.add(link.href)}catch{}}
 return {url:u.href,actual:doc.url,...inspect(doc.html),discovered:[...links],pdfs:[...pdfs],declarations:[...declarations]};
}
