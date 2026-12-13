export function workspace(root,home,groups,onNavigate){
 const make=(tag,cls)=>{const e=document.createElement(tag);if(cls)e.className=cls;return e};
 const shell=make('div','workspace-layout'),side=make('aside','workspace-sidebar'),nav=make('nav','workspace-navigation'),content=make('div','workspace-content'),toggle=make('button','workspace-toggle');
 nav.setAttribute('aria-label','Moduły panelu');nav.id=root.id+'-navigation';toggle.type='button';toggle.textContent='Menu modułów';toggle.setAttribute('aria-controls',nav.id);toggle.setAttribute('aria-expanded','false');
 side.append(toggle,nav);shell.append(side,content);root.append(shell);content.append(home);
 const links=new Map();const makeLink=(key,label,icon,href)=>{const a=make('a','workspace-link');a.href=href||'#module='+encodeURIComponent(key);const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),use=document.createElementNS(ns,'use');svg.setAttribute('viewBox','0 0 120 120');svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');use.setAttribute('href','/assets/dashboard-icons.svg#'+icon);svg.append(use);const span=make('span');span.textContent=label;a.append(svg,span);if(!href){links.set(key,a);a.addEventListener('click',e=>{if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;e.preventDefault();navigate(key)})}return a};
 nav.append(makeLink('home','Pulpit','knowledge'));
 for(const [name,items] of groups){const d=make('details','workspace-group'),summary=make('summary'),grid=make('div','workspace-nav-grid');summary.textContent=name;d.open=true;for(const item of items){const [key,label,icon=key,href]=item;grid.append(makeLink(key,label,icon,href))}d.append(summary,grid);nav.append(d)}
 let current='home';
 function show(key,focus=true){if(!links.has(key))key='home';current=key;for(const [k,a] of links){if(k===key){a.setAttribute('aria-current','page');const group=a.closest('details');if(group)group.open=true}else a.removeAttribute('aria-current')}home.hidden=key!=='home';toggle.setAttribute('aria-expanded','false');nav.classList.remove('is-open');onNavigate(key,content,focus)}
 function navigate(key){const hash='#module='+encodeURIComponent(key);if(location.hash!==hash)history.pushState(null,'',hash);show(key)}
 function restore(){const key=new URLSearchParams(location.hash.slice(1)).get('module');show(key||'home',false)}
 toggle.addEventListener('click',()=>{const open=toggle.getAttribute('aria-expanded')!=='true';toggle.setAttribute('aria-expanded',String(open));nav.classList.toggle('is-open',open)});
 window.addEventListener('popstate',restore);window.addEventListener('hashchange',()=>{const key=new URLSearchParams(location.hash.slice(1)).get('module')||'home';if(key!==current)restore()});
 return {navigate,restore,content,get current(){return current}};
}
