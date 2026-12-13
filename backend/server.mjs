import { scan, target, discoverSitemap, inspectPage } from './scanner.mjs';
import 'reflect-metadata';
import { Module, Controller, Get, Post, Req, Res, HttpException } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import pg from 'pg';
import argon2 from 'argon2';
import nodemailer from 'nodemailer';
import { randomBytes, createHash } from 'node:crypto';
import { rateLimit } from 'express-rate-limit';
const { DATABASE_URL, PUBLIC_ORIGIN, SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, SMTP_FROM } = process.env;
if (!DATABASE_URL || !PUBLIC_ORIGIN || !SMTP_HOST || !SMTP_FROM) throw Error('Missing configuration');
const origin = new URL(PUBLIC_ORIGIN).origin;
if (!origin.startsWith('https://') && process.env.NODE_ENV === 'production') throw Error('HTTPS required');
const db = new pg.Pool({connectionString:DATABASE_URL});
const mail = nodemailer.createTransport({host:SMTP_HOST,port:Number(SMTP_PORT||587),secure:Number(SMTP_PORT)===465,requireTLS:Number(SMTP_PORT)!==465,auth:SMTP_USER?{user:SMTP_USER,pass:SMTP_PASSWORD}:undefined});
const token=()=>randomBytes(32).toString('base64url');
const hash=t=>createHash('sha256').update(t).digest('hex');
const fail=(status,message)=>{throw new HttpException(message,status)};
const emailOf=v=>typeof v==='string'&&v.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim())?v.trim().toLowerCase():fail(400,'Podaj poprawny adres e-mail.');
const passwordOf=v=>typeof v==='string'&&v.length>=12&&v.length<=128?v:fail(400,'Hasło musi mieć od 12 do 128 znaków.');
const dummy=await argon2.hash(token());
const cookieName=origin.startsWith('https:')?'__Host-wcag_session':'wcag_session';
const cookieOptions={httpOnly:true,secure:origin.startsWith('https:'),sameSite:'lax',path:'/'};
const sessionToken=req=>{const value=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(cookieName+'='))?.slice(cookieName.length+1);return /^[A-Za-z0-9_-]{43}$/.test(value||'')?value:null};
async function account(req){
 const t=sessionToken(req);if(!t)fail(401,'Zaloguj się.');
 const r=await db.query('SELECT a.id,a.email,a.display_name,a.role FROM wcag_auth.sessions s JOIN wcag_auth.accounts a ON a.id=s.account_id WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>now() AND a.disabled_at IS NULL AND a.email_verified_at IS NOT NULL',[hash(t)]);
 if(!r.rowCount)fail(401,'Zaloguj się.');return r.rows[0];
}
async function sendAction(id,email,purpose){
 const t=token();
 await db.query("INSERT INTO wcag_auth.action_tokens(account_id,purpose,token_hash,expires_at) VALUES($1,$2,$3,now()+interval '30 minutes')",[id,purpose,hash(t)]);
 const url=new URL('/konto/',origin);url.hash=(purpose==='VERIFY_EMAIL'?'verify=':'reset=')+t;
 await mail.sendMail({from:SMTP_FROM,to:email,subject:purpose==='VERIFY_EMAIL'?'ANM WCAG – potwierdź konto':'ANM WCAG – zmiana hasła',text:'Otwórz link w ciągu 30 minut: '+url.href});
}
async function consume(req,purpose){
 const t=req.body?.token;
 if(typeof t!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(t))fail(400,'Nieprawidłowy link.');
 const pw=purpose==='RESET_PASSWORD'?await argon2.hash(passwordOf(req.body?.password)):null;
 const c=await db.connect();
 try{await c.query('BEGIN');
 const r=await c.query('UPDATE wcag_auth.action_tokens SET used_at=now() WHERE token_hash=$1 AND purpose=$2 AND used_at IS NULL AND expires_at>now() RETURNING account_id',[hash(t),purpose]);
 if(!r.rowCount)fail(400,'Link wygasł lub został użyty.');
 const id=r.rows[0].account_id;
 if(pw){await c.query('UPDATE wcag_auth.accounts SET password_hash=$1,updated_at=now() WHERE id=$2 AND disabled_at IS NULL',[pw,id]);await c.query('UPDATE wcag_auth.sessions SET revoked_at=now() WHERE account_id=$1 AND revoked_at IS NULL',[id]);await c.query("UPDATE wcag_auth.action_tokens SET used_at=now() WHERE account_id=$1 AND purpose='RESET_PASSWORD' AND used_at IS NULL",[id]);}
 else await c.query('UPDATE wcag_auth.accounts SET email_verified_at=coalesce(email_verified_at,now()) WHERE id=$1 AND disabled_at IS NULL',[id]);
 await c.query('COMMIT');return {ok:true};
 }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
}
let activeScan=false;
class Api {
 async health(){await db.query('SELECT 1');return {ok:true,service:'ANM WCAG'}}
 async register(req){
 const b=req.body||{},email=emailOf(b.email),pw=passwordOf(b.password);
 const name=typeof b.name==='string'?b.name.trim():'';
 if(!name||name.length>150)fail(400,'Podaj imię i nazwisko.');
 const org=typeof b.organization==='string'?b.organization.trim():'';
 if(org.length>250)fail(400,'Za długa nazwa instytucji.');
 const c=await db.connect();let id;
 try{await c.query('BEGIN');
 const r=await c.query("INSERT INTO wcag_auth.accounts(email,password_hash,display_name) VALUES($1,$2,$3) ON CONFLICT(email) DO NOTHING RETURNING id",[email,await argon2.hash(pw),name]);
 id=r.rows[0]?.id;
 if(id&&org){const o=await c.query('INSERT INTO wcag_core.organizations(name) VALUES($1) RETURNING id',[org]);await c.query("INSERT INTO wcag_core.memberships(organization_id,account_id,role) VALUES($1,$2,'ADMIN')",[o.rows[0].id,id]);}
 await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
 if(id)try{await sendAction(id,email,'VERIFY_EMAIL')}catch{console.error('Verification delivery failed')}
 return {ok:true,message:'Sprawdź pocztę. Jeżeli konto już istnieje, skorzystaj z logowania lub ponownej wysyłki linku.'};
 }
 async login(req,res){
 const email=emailOf(req.body?.email),pw=passwordOf(req.body?.password);
 const r=await db.query('SELECT id,password_hash,email_verified_at,disabled_at FROM wcag_auth.accounts WHERE email=$1',[email]);const a=r.rows[0];
 const valid=await argon2.verify(a?.password_hash||dummy,pw).catch(()=>false);
 if(!a||!valid||a.disabled_at||!a.email_verified_at)fail(401,'Sprawdź dane logowania i potwierdzenie adresu e-mail.');
 const t=token();await db.query("INSERT INTO wcag_auth.sessions(account_id,token_hash,expires_at) VALUES($1,$2,now()+interval '7 days')",[a.id,hash(t)]);
 res.cookie(cookieName,t,{...cookieOptions,maxAge:604800000});return {ok:true};
 }
 async logout(req,res){const t=sessionToken(req);if(t)await db.query('UPDATE wcag_auth.sessions SET revoked_at=now() WHERE token_hash=$1',[hash(t)]);res.clearCookie(cookieName,cookieOptions);return {ok:true}}
 async me(req){const a=await account(req);const r=await db.query('SELECT o.id,o.name,m.role FROM wcag_core.memberships m JOIN wcag_core.organizations o ON o.id=m.organization_id WHERE m.account_id=$1',[a.id]);return {...a,organizations:r.rows}}
 async websites(req){const a=await account(req);const r=await db.query('SELECT w.id,w.url,w.organization_id FROM wcag_core.websites w WHERE w.owner_account_id=$1 OR EXISTS(SELECT 1 FROM wcag_core.memberships m WHERE m.organization_id=w.organization_id AND m.account_id=$1)',[a.id]);return r.rows}
 async admin(req){const a=await account(req);if(a.role!=='SUPER_ADMIN')fail(403,'Brak uprawnień.');const r=await db.query('SELECT (SELECT count(*) FROM wcag_auth.accounts) AS accounts,(SELECT count(*) FROM wcag_core.organizations) AS organizations,(SELECT count(*) FROM wcag_core.websites) AS websites');return r.rows[0]}

 async adminAccounts(req){await this.requireAdmin(req);return (await db.query('SELECT id,email,display_name,role,email_verified_at,disabled_at,created_at FROM wcag_auth.accounts ORDER BY created_at DESC LIMIT 200')).rows}
 async adminOrganizations(req){await this.requireAdmin(req);return (await db.query('SELECT o.id,o.name,o.nip,o.created_at,(SELECT count(*) FROM wcag_core.memberships m WHERE m.organization_id=o.id) AS members FROM wcag_core.organizations o ORDER BY o.created_at DESC LIMIT 200')).rows}
 async adminWebsites(req){await this.requireAdmin(req);return (await db.query('SELECT w.id,w.url,w.created_at,o.name AS organization,a.email AS owner FROM wcag_core.websites w LEFT JOIN wcag_core.organizations o ON o.id=w.organization_id LEFT JOIN wcag_auth.accounts a ON a.id=w.owner_account_id ORDER BY w.created_at DESC LIMIT 200')).rows}
 async requireAdmin(req){const a=await account(req);if(a.role!=='SUPER_ADMIN')fail(403,'Brak uprawnień.');return a}
 async createOrganization(req){await this.requireAdmin(req);const name=typeof req.body?.name==='string'?req.body.name.trim():'';const nip=String(req.body?.nip||'').trim();if(!name||name.length>250||(nip&&!/^\d{10}$/.test(nip)))fail(400,'Sprawdź nazwę i NIP.');return (await db.query('INSERT INTO wcag_core.organizations(name,nip) VALUES($1,$2) RETURNING id,name',[name,nip||null])).rows[0]}
 async addWebsite(req){const a=await account(req);let url;try{url=new URL(req.body?.url);if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.href.length>2048)throw Error()}catch{fail(400,'Podaj poprawny adres HTTP lub HTTPS.')}const org=req.body?.organization_id||null;if(org){if(typeof org!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(org))fail(400,'Nieprawidłowa instytucja.');const r=await db.query("SELECT id FROM wcag_core.organizations WHERE id=$1 AND ($2='SUPER_ADMIN' OR EXISTS(SELECT 1 FROM wcag_core.memberships WHERE organization_id=$1 AND account_id=$3 AND role='ADMIN'))",[org,a.role,a.id]);if(!r.rowCount)fail(403,'Brak dostępu do instytucji.')}return (await db.query('INSERT INTO wcag_core.websites(url,organization_id,owner_account_id) VALUES($1,$2,$3) RETURNING id,url',[url.href,org,org?null:a.id])).rows[0]}
 async auditDomains(req){await this.requireAdmin(req);return (await db.query('SELECT d.id,d.origin,a.email AS owner FROM wcag_audit.domains d JOIN wcag_auth.accounts a ON a.id=d.account_id ORDER BY d.created_at DESC')).rows}
 async createAuditDomain(req){const a=await this.requireAdmin(req);let origin;try{origin=target(req.body?.url).origin}catch{fail(400,'Podaj poprawną publiczną domenę.')}await db.query('INSERT INTO wcag_audit.domains(account_id,origin) VALUES($1,$2) ON CONFLICT(account_id,origin) DO NOTHING',[a.id,origin]);return (await db.query('SELECT id,origin FROM wcag_audit.domains WHERE account_id=$1 AND origin=$2',[a.id,origin])).rows[0]}
 async auditDomain(req){await this.requireAdmin(req);const id=req.body?.domain_id;if(typeof id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))fail(400,'Wybierz domenę.');const d=(await db.query('SELECT id,origin,account_id FROM wcag_audit.domains WHERE id=$1',[id])).rows[0];if(!d)fail(404,'Domena nie istnieje.');return d}
 async domainPages(req){const d=await this.auditDomain(req);await db.query('INSERT INTO wcag_audit.domain_pages(domain_id,url) VALUES($1,$2) ON CONFLICT DO NOTHING',[d.id,d.origin+'/']);return (await db.query("SELECT url,status,checked_at,error,(result->>'issueCount')::int AS issues FROM wcag_audit.domain_pages WHERE domain_id=$1 ORDER BY url LIMIT 5000",[d.id])).rows}
 async discoverDomain(req){const d=await this.auditDomain(req);if(activeScan)fail(429,'Trwa inny skan.');activeScan=true;try{const r=await discoverSitemap(d.origin);await db.query('INSERT INTO wcag_audit.domain_pages(domain_id,url) SELECT $1,unnest($2::text[]) ON CONFLICT DO NOTHING',[d.id,r.urls]);return {found:r.urls.length,truncated:r.truncated,errors:r.errors}}finally{activeScan=false}}
 async pageScan(req){const d=await this.auditDomain(req);if(activeScan)fail(429,'Trwa inny skan.');const url=req.body?.url;const row=(await db.query('SELECT url FROM wcag_audit.domain_pages WHERE domain_id=$1 AND url=$2',[d.id,url])).rows[0];if(!row)fail(404,'Adres nie należy do projektu.');activeScan=true;try{let r;try{r=await inspectPage(row.url,d.origin)}catch{await db.query("UPDATE wcag_audit.domain_pages SET status='error',error='Nie udało się pobrać HTML',checked_at=now(),result=NULL WHERE domain_id=$1 AND url=$2",[d.id,url]);return {status:'error'}}await db.query("UPDATE wcag_audit.domain_pages SET status='done',result=$3,error=NULL,checked_at=now() WHERE domain_id=$1 AND url=$2",[d.id,url,JSON.stringify(r)]);const count=Number((await db.query('SELECT count(*) FROM wcag_audit.domain_pages WHERE domain_id=$1',[d.id])).rows[0].count);if(count<5000)await db.query('INSERT INTO wcag_audit.domain_pages(domain_id,url) SELECT $1,unnest($2::text[]) ON CONFLICT DO NOTHING',[d.id,r.discovered.slice(0,5000-count)]);return {status:'done',issues:r.issueCount}}finally{activeScan=false}}
 async saveDomainReport(req){const d=await this.auditDomain(req);const rows=(await db.query('SELECT url,status,result,error FROM wcag_audit.domain_pages WHERE domain_id=$1 ORDER BY url',[d.id])).rows;const pages=rows.filter(x=>x.status==='done'&&x.result).map(x=>x.result);if(!pages.length)fail(400,'Najpierw przeskanuj podstrony.');const sum=k=>pages.reduce((n,p)=>n+(p[k]||0),0);const r={url:d.origin,engine:'static-domain-inventory-v3',scope:'Analiza źródłowego HTML zapisanych podstron. Wynik nie potwierdza pełnej zgodności WCAG.',pages,errors:rows.filter(x=>x.status==='error').map(x=>({url:x.url,message:x.error})),remaining:rows.filter(x=>x.status==='pending').length,issueCount:sum('issueCount'),images:sum('images'),links:sum('links'),forms:sum('forms'),findings:pages.flatMap(p=>p.findings.map(f=>({...f,url:p.url}))),headings:pages[0].headings,pdfs:[...new Set(pages.flatMap(p=>p.pdfs||[]))],declarations:[...new Set(pages.flatMap(p=>p.declarations||[]))],manualReview:['Kontrast po renderowaniu CSS','Klawiatura i fokus','Czytniki ekranu','Skalowanie 200%','Treści dynamiczne','Jakość opisów i napisów','Dostępność PDF']};await db.query('INSERT INTO wcag_audit.scans(account_id,domain_id,url,result) VALUES($1,$2,$3,$4)',[d.account_id,d.id,d.origin,JSON.stringify(r)]);return {pages:pages.length,issues:r.issueCount}}
 async scanDomain(req){const d=await this.auditDomain(req);if(activeScan)fail(429,'Trwa inny skan.');activeScan=true;try{let result;try{result=await scan(d.origin)}catch{fail(422,'Nie udało się pobrać publicznej strony HTML.')}const r=await db.query('INSERT INTO wcag_audit.scans(account_id,domain_id,url,result) VALUES($1,$2,$3,$4) RETURNING id,created_at',[d.account_id,d.id,result.url,JSON.stringify(result)]);return {...r.rows[0],...result}}finally{activeScan=false}}
 async domainHistory(req){const d=await this.auditDomain(req);return (await db.query('SELECT id,url,created_at,result FROM wcag_audit.scans WHERE domain_id=$1 ORDER BY created_at DESC LIMIT 50',[d.id])).rows}
 async scanHistory(req){await this.requireAdmin(req);return (await db.query('SELECT id,url,created_at,result FROM wcag_audit.scans ORDER BY created_at DESC LIMIT 25')).rows}
 async contrastStatus(req){await this.requireAdmin(req);return {available:!!(process.env.SCAN_WORKER_URL&&process.env.SCAN_WORKER_TOKEN)}}
 async contrastHistory(req){const d=await this.auditDomain(req);return (await db.query('SELECT id,created_at,result FROM wcag_audit.contrast_runs WHERE domain_id=$1 ORDER BY created_at DESC LIMIT 10',[d.id])).rows}
 async contrastScan(req){const d=await this.auditDomain(req);if(!process.env.SCAN_WORKER_URL||!process.env.SCAN_WORKER_TOKEN)fail(503,'Silnik przeglądarkowy wymaga konfiguracji.');let result;try{const u=new URL('/contrast',process.env.SCAN_WORKER_URL);const response=await fetch(u,{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+process.env.SCAN_WORKER_TOKEN,'Content-Type':'application/json'},body:JSON.stringify({url:d.origin,maxPages:1}),signal:AbortSignal.timeout(24000)});if(!response.ok)throw Error();result=await response.json()}catch{fail(503,'Silnik kontrastu niedostępny lub przekroczono limit czasu.')}await db.query('INSERT INTO wcag_audit.contrast_runs(domain_id,result) VALUES($1,$2)',[d.id,JSON.stringify(result)]);return result}
 async requestReset(req){return this.requestAction(req,'RESET_PASSWORD')}
 async resend(req){return this.requestAction(req,'VERIFY_EMAIL')}
 async requestAction(req,purpose){const email=emailOf(req.body?.email);const r=await db.query('SELECT id,email_verified_at FROM wcag_auth.accounts WHERE email=$1 AND disabled_at IS NULL',[email]);const a=r.rows[0];if(a&&(purpose==='RESET_PASSWORD'||!a.email_verified_at))try{await sendAction(a.id,email,purpose)}catch{console.error('Action delivery failed')}return {ok:true,message:'Jeżeli konto spełnia warunki, wysłaliśmy link.'}}
 async verify(req){return consume(req,'VERIFY_EMAIL')}
 async reset(req){return consume(req,'RESET_PASSWORD')}
}
Controller('api')(Api);
for(const [method,path,verb,withRes] of [['health','health',Get,false],['register','auth/register',Post,false],['login','auth/login',Post,true],['logout','auth/logout',Post,true],['me','auth/me',Get,false],['websites','websites',Get,false],['admin','admin/summary',Get,false],['auditDomains','admin/audit-domains',Get,false],['createAuditDomain','admin/audit-domains',Post,false],['domainHistory','admin/domain-history',Post,false],['contrastStatus','admin/contrast-status',Get,false],['contrastHistory','admin/contrast-history',Post,false],['contrastScan','admin/contrast-scan',Post,false],['domainPages','admin/domain-pages',Post,false],['discoverDomain','admin/domain-discover',Post,false],['pageScan','admin/page-scan',Post,false],['saveDomainReport','admin/domain-report',Post,false],['scanDomain','admin/scans',Post,false],['scanHistory','admin/scans',Get,false],['adminAccounts','admin/accounts',Get,false],['adminOrganizations','admin/organizations',Get,false],['adminWebsites','admin/websites',Get,false],['createOrganization','admin/organizations',Post,false],['addWebsite','websites',Post,false],['requestReset','auth/forgot',Post,false],['resend','auth/resend',Post,false],['verify','auth/verify',Post,false],['reset','auth/reset',Post,false]]){verb(path)(Api.prototype,method,Object.getOwnPropertyDescriptor(Api.prototype,method));Req()(Api.prototype,method,0);if(withRes)Res({passthrough:true})(Api.prototype,method,1)}
class AppModule{};Module({controllers:[Api]})(AppModule);
const app=await NestFactory.create(AppModule,{logger:['error','warn','log']});
app.getHttpAdapter().getInstance().disable('x-powered-by');
app.use((req,res,next)=>{res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');if(!['GET','HEAD','OPTIONS'].includes(req.method)&&req.headers.origin!==origin)return res.status(403).json({message:'Niedozwolone źródło żądania.'});next()});
app.use('/api/auth',rateLimit({windowMs:15*60*1000,limit:40,standardHeaders:'draft-8',legacyHeaders:false}));
await app.listen(Number(process.env.PORT||3000),'0.0.0.0');
