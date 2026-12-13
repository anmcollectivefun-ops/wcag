import {workspace} from './workspace.mjs';
const $=id=>document.getElementById(id);
const forms=['login','register','forgot','resend','reset','verify'];
const fragment=new URLSearchParams(location.hash.slice(1));
let actionToken=fragment.get('reset')||fragment.get('verify');
if(actionToken)history.replaceState(null,'',location.pathname);
function status(message='',error=''){$('announcer').textContent=message;$('error').textContent=error}
function view(id){for(const f of forms)$(f).hidden=f!==id;document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===id)));status()}
export async function api(path,body){let r;try{r=await fetch('/api/'+path,{method:body===undefined?'GET':'POST',credentials:'same-origin',headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)})}catch{throw Error('Brak połączenia z serwerem. Spróbuj ponownie.')}let data;try{data=await r.json()}catch{throw Error('Usługa kont jest chwilowo niedostępna.')}if(!r.ok){const e=Error(typeof data.message==='string'?data.message:'Wystąpił błąd.');e.status=r.status;throw e}return data}
function list(id,items,format){const el=$(id);el.replaceChildren();for(const item of items.length?items:[null]){const li=document.createElement('li');li.textContent=item?format(item):'Brak danych.';el.append(li)}}
export async function dashboard(){const a=await api('auth/me');$('auth').hidden=true;document.body.classList.add('account-mode');$('dashboard').hidden=false;$('logout').hidden=false;$('heading').textContent='Panel klienta';$('identity').textContent=a.display_name+' · '+a.email;list('organizations',a.organizations,o=>o.name+' — '+(o.role==='ADMIN'?'Administrator':'Pracownik'));try{list('websites',await api('websites'),w=>w.url)}catch(e){status('',e.message)}const owner=$('website-owner');owner.replaceChildren(new Option('Moje konto',''));for(const o of a.organizations.filter(o=>o.role==='ADMIN'))owner.add(new Option(o.name,o.id));if(a.role==='SUPER_ADMIN'){$('dashboard').hidden=true;document.body.classList.add('admin-mode');$('heading').textContent='Super Admin — ANM WCAG';$('admin').hidden=false;try{const stats=await api('admin/summary');$('stats').replaceChildren();for(const [key,name] of [['accounts','Konta'],['organizations','Instytucje'],['websites','Witryny']]){const div=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=name;dd.textContent=String(stats[key]);div.append(dt,dd);$('stats').append(div)}}catch(e){status('',e.message)}}$('heading').focus();document.dispatchEvent(new CustomEvent('wcag:account',{detail:a}))}
document.querySelectorAll('[data-view]').forEach(b=>b.addEventListener('click',()=>view(b.dataset.view)));
$('account-type').addEventListener('change',()=>{const active=$('account-type').value==='organization';const input=$('organization-label').querySelector('input');$('organization-label').hidden=!active;input.disabled=!active;input.required=active});
for(const f of forms)$(f).addEventListener('submit',async e=>{e.preventDefault();const form=e.currentTarget,button=form.querySelector('button');const body=Object.fromEntries(new FormData(form));if(f==='reset'||f==='verify')body.token=actionToken;button.disabled=true;status('Trwa przetwarzanie…');try{const result=await api('auth/'+f,body);if(f==='login'){status();await dashboard()}else{if(f==='verify'||f==='reset'){actionToken=null;view('login')}status(result.message||(f==='verify'?'Konto potwierdzone. Możesz się zalogować.':'Hasło zmienione. Możesz się zalogować.'));form.reset()}}catch(err){status('',err.message)}finally{button.disabled=false}});
$('logout').addEventListener('click',async()=>{try{await api('auth/logout',{});location.assign('/konto/')}catch(e){status('',e.message)}});
if(actionToken)view(fragment.has('reset')?'reset':'verify');else dashboard().catch(e=>{if(e.status!==401)status('',e.message)});

$('website-form').addEventListener('submit',async e=>{e.preventDefault();const form=e.currentTarget;try{await api('websites',Object.fromEntries(new FormData(form)));form.reset();await dashboard();status('Witryna dodana.')}catch(err){status('',err.message)}});

let clientLayout;
document.addEventListener('wcag:account',e=>{
 if(e.detail.role==='SUPER_ADMIN'||clientLayout)return;
 const root=$('dashboard'),home=root.querySelector('.client-groups'),panes=[...root.querySelectorAll('.client-pane')];
 const groups=[...home.querySelectorAll(':scope > section')].map(section=>[section.querySelector('h2').textContent,[...section.querySelectorAll('.module-tile')].map(tile=>{const key=tile.dataset.clientTarget||tile.getAttribute('href'),icon=tile.querySelector('use').getAttribute('href').split('#').pop();return [key,tile.querySelector('.module-title').textContent,icon,tile.tagName==='A'?tile.getAttribute('href'):undefined]})]);
 clientLayout=workspace(root,home,groups,(key,content,focus)=>{for(const p of panes)p.hidden=p.id!=='client-'+key;for(const btn of home.querySelectorAll('[data-client-target]'))btn.setAttribute('aria-expanded',String(btn.dataset.clientTarget===key));if(focus)(key==='home'?$('heading'):$('client-'+key))?.focus()});
 for(const p of panes)clientLayout.content.append(p);
 for(const btn of home.querySelectorAll('[data-client-target]'))btn.addEventListener('click',()=>clientLayout.navigate(btn.dataset.clientTarget));
 for(const btn of root.querySelectorAll('[data-client-close]'))btn.addEventListener('click',()=>clientLayout.navigate('home'));
 clientLayout.restore();
});
