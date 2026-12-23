import './version.js';
import {active,pending,ranking,findTasks,nextDate,csv,STATUS} from './logic.mjs';
import {auth,db,rpc,storage,session,setSession,signOut,requestPasswordReset,updatePassword} from './api.mjs';
import {Store,uid} from './store.mjs';

const $ = selector => document.querySelector(selector);
const h = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const paths = {
  heute:'M3 11l9-8 9 8v9H3z M9 20v-6h6v6',listen:'M8 6h13M8 12h13M8 18h13M3 6h1M3 12h1M3 18h1',
  vergleich:'M12 3v18m-6 0h12M3 7h18M6 7l-4 8h8zM18 7l-4 8h8z',
  kalender:'M4 5h16v16H4zM4 10h16M8 3v4m8-4v4',profil:'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM4 21a8 7 0 0 1 16 0',
  plus:'M12 5v14M5 12h14',arrow:'M4 12h15m-6-6 6 6-6 6',spark:'M12 2l2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4z'
};
const svg = name => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[name]+'"/></svg>';
const button = (label, action, cls='', icon='') => '<button type="button" class="'+cls+'" data-action="'+h(action)+'">'+(icon ? svg(icon) : '')+h(label)+'</button>';
const option = (value,label,selected) => '<option value="'+h(value)+'" '+(value===selected?'selected':'')+'>'+h(label)+'</option>';
const dateLabel = value => value ? new Date(value.length===10 ? value+'T12:00:00' : value).toLocaleDateString('de-DE',{day:'numeric',month:'short'}) : '';
const formatReminder = value => new Date(value).toLocaleString('de-DE',{dateStyle:'short',timeStyle:'short'});
const localDate = (date=new Date()) => [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
const dialog = $('#dialog');
const pages = {heute:'Heute',listen:'Listen',vergleich:'Vergleich',kalender:'Kalender',profil:'Profil'};
let page='heute', scope='shared', list='all', person='', todayCategory='', search='', view='active', month=new Date(), compareRunning=false;
let theme=localStorage.getItem('pf-theme') || '';
let toastTimer;
let recoveryToken;
dialog.addEventListener('close',()=>{ recoveryToken=undefined; });
const inviteParam = new URLSearchParams(location.search).get('einladung') || '';
const assignments=[];
function toast(message) {
  const modalMessage=$('#modal-message');
  if (dialog.open && modalMessage) modalMessage.textContent=message;
  $('#toast').textContent=message;
  clearTimeout(toastTimer);
  toastTimer=setTimeout(() => { $('#toast').textContent=''; },5000);
}
function assigned(row) {
  assignments.unshift(row);
  toast('Neue Zuweisung: '+row.data.title);
  notify('Neue Aufgabenzuweisung',row.data.title);
}
function notify(title, body) {
  if (globalThis.Notification?.permission==='granted') navigator.serviceWorker?.getRegistration()
    .then(registration => registration?.showNotification(title,{body,icon:'./icon-192.png'})).catch(() => {});
}
let store=new Store(render,assigned);
const entries = kind => store.visible().filter(row => row.kind===kind);
const tasks = () => entries('task');
const lists = () => entries('list');
const peopleName = id => store.people.find(p => p.person===id)?.name || 'Familienmitglied';
const comparison = (which=scope) => entries('comparison').find(row => row.data.scope===which);
const compareTasks = (which=scope) => tasks().filter(t => {
  if (which==='shared') return t.shared;
  if (which==='personal') return (!t.shared && t.owner===store.user) || t.data.assignees?.includes(store.user);
  const target=lists().find(row => row.id===which);
  return t.data.list===which && (!target?.shared || t.shared);
});
function compareState(which=scope) {
  return comparison(which)?.data || {scope:which,answers:{},eisenhower:{},order:[]};
}
function ordered(which=scope) {
  const d=compareState(which);
  return ranking(compareTasks(which),d.answers,d.eisenhower);
}
function saveComparison(data) {
  const row=comparison(data.scope);
  const target=lists().find(l => l.id===data.scope);
  // A scoped ID converges across devices even if two people start at the same time.
  const key=(store.family || 'demo')+':'+data.scope+':'+(data.scope==='personal' ? store.user : '');
  return crypto.subtle.digest('SHA-256',new TextEncoder().encode(key)).then(hash => {
    const hex=Array.from(new Uint8Array(hash).slice(0,16),byte => byte.toString(16).padStart(2,'0')).join('');
    const id=[hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
    store.edit({id:row?.id || id,kind:'comparison',shared:data.scope==='shared'||Boolean(target?.shared),data});
  });
}
function avatars(ids) {
  return ids?.map(id => {
    const p=store.people.find(person => person.person===id);
    const color=/^#[\da-f]{6}$/i.test(p?.color || '') ? p.color : '#39725c';
    return '<span class="avatar" style="background:'+color+'" title="'+h(p?.name || 'Familienmitglied')+'">'+h(p?.name?.slice(0,2).toUpperCase() || '?')+'</span>';
  }).join('') || '';
}
function peopleOptions(value) {
  return option('','Alle Personen',value)+store.people.map(p => option(p.person,p.name,value)).join('');
}
function scopeOptions(value) {
  return option('shared','Gemeinsam',value)+option('personal','Persönlich',value)+lists().map(l => option(l.id,l.data.title,value)).join('');
}
function priorityMap(which=scope) { return new Map(ordered(which).map(row => [row.task.id,row])); }
function prioritySort(rows, which=scope) {
  const map=priorityMap(which);
  return [...rows].sort((a,b) =>
    pinnedAt(b).localeCompare(pinnedAt(a)) ||
    (map.get(a.id)?.rank ?? Infinity)-(map.get(b.id)?.rank ?? Infinity) ||
    (a.data.due || '9999').localeCompare(b.data.due || '9999') ||
    a.data.title.localeCompare(b.data.title,'de')
  );
}
const pinnedAt = row => active(row) && typeof row.data.pinnedAt==='string' ? row.data.pinnedAt : '';
function taskRows(rows, which=scope, showPins=true) {
  const map=priorityMap(which);
  if (!rows.length) return '<div class="card muted">Hier sind keine Aufgaben.</div>';
  return '<div class="task-list">'+rows.map(row => {
    const d=row.data, rank=map.get(row.id)?.rank;
    const color=entries('category').find(c=>c.data.title===d.category)?.data.color;
    const dot=/^#[0-9a-f]{6}$/i.test(color || '')?'<span class="category-dot" style="background:'+color+'"></span>':'';
    const meta=[showPins && pinnedAt(row) ? 'Angeheftet' : '',d.category,d.reminder ? 'Erinnerung '+formatReminder(d.reminder) : '',d.subtasks?.length ? d.subtasks.filter(item=>item.done).length+'/'+d.subtasks.length+' Unteraufgaben' : '',d.minutes ? d.minutes+' Min.' : '',d.due ? dateLabel(d.due) : '',d.status!=='Offen' ? d.status : '',!row.shared?'Privat':''].filter(Boolean).join(' · ');
    return '<article class="task"><button class="check icon" type="button" aria-label="'+h(d.status==='Erledigt'?'Wieder öffnen':'Erledigen')+'" data-action="toggle:'+h(row.id)+'">'+(d.status==='Erledigt'?'✓':'○')+'</button>'+
      '<button class="task-title" type="button" data-action="edit:'+h(row.id)+'">'+h(d.title)+'<small>'+dot+h(meta)+'</small></button>'+
      '<span class="people">'+(rank ? '<span class="badge">#'+rank+'</span>' : '')+avatars(d.assignees)+'</span></article>';
  }).join('')+'</div>';
}
const heading = (title, subtitle='', action='') => '<div class="page-head"><div><h1>'+h(title)+'</h1>'+(subtitle?'<p class="muted">'+h(subtitle)+'</p>':'')+'</div>'+action+'</div>';
const newTask = () => button('Neue Aufgabe','new','primary','plus');
function syncLabel() {
  if (store.demo) return 'Lokales Beispiel';
  if (!navigator.onLine) return 'Offline · Änderungen lokal';
  const count=Object.keys(store.conflicts).length;
  if (count) return count+' Konflikt'+(count===1?'':'e');
  if (store.error) return 'Synchronisierung ausstehend';
  if (store.outbox.length || store.syncing && !store.last) return 'Synchronisiert …';
  return store.last ? 'Synchronisiert' : 'Verbinde …';
}
function today() {
  const priorityScope=scope;
  const rows=prioritySort(compareTasks(priorityScope).filter(t =>
    active(t) && (!person || t.data.assignees?.includes(person)) &&
    (!todayCategory || todayCategory==='category:'+(t.data.category || ''))
  ),priorityScope);
  const categoryOptions=option('','Alle Kategorien',todayCategory)+
    option('category:','Ohne Kategorie',todayCategory)+
    categoryNames().map(name=>option('category:'+name,name,todayCategory)).join('');
  const top=rows.find(t => t.data.status!=='Wartend');
  const date=new Intl.DateTimeFormat('de-DE',{weekday:'long',day:'numeric',month:'long'}).format(new Date());
  return heading('Heute',date,newTask())+
    '<div class="grid"><section class="hero"><p class="eyebrow">Im Fokus</p><h2>'+h(top?.data.title || 'Platz für deine nächste Aufgabe')+'</h2><p>'+
    h(top ? [top.data.category,top.data.minutes ? top.data.minutes+' Minuten' : '',top.data.assignees?.map(peopleName).join(', ')].filter(Boolean).join(' · ') || 'Offene Aufgabe' : 'Erfasse eine Aufgabe, um loszulegen.')+
    '</p>'+button(top?'Fokus starten':'Aufgabe erfassen',top?'focus:'+top.id:'new','','arrow')+'</section>'+
    '<section class="card action-card"><span class="eyebrow">Aufgaben-Finder</span><h2>Was kann ich jetzt erledigen?</h2><p class="muted">Finde eine Aufgabe, die zu deiner Zeit und Energie passt.</p>'+button('Passende Aufgaben finden','finder','','spark')+'</section></div>'+
    '<div class="grid spaced"><section><div class="section-head"><h2>Prioritäten</h2>'+button('Vergleichen','go:vergleich','quiet')+'</div>'+
    '<div class="filters"><select aria-label="Prioritätenbereich" id="scope">'+scopeOptions(scope)+'</select><select id="person" aria-label="Nach Person filtern">'+peopleOptions(person)+'</select><select id="today-category" aria-label="Nach Kategorie filtern">'+categoryOptions+'</select></div>'+taskRows(rows,priorityScope)+'</section>'+
    '<aside class="stack"><section class="card stack"><h2>Familie</h2><div class="people">'+store.people.map(p => '<span class="person">'+avatars([p.person])+h(p.name)+'</span>').join('')+'</div><span class="sync">'+h(syncLabel())+'</span></section>'+
    '<section class="card stack"><h2>Schnellerfassung</h2><form data-form="quick"><label for="quick">Aufgabenname</label><input id="quick" name="title" maxlength="180" required placeholder="Was steht an?"><div class="actions"><button class="quiet" type="submit">Hinzufügen</button>'+speechButton('quick')+'</div></form></section></aside></div>';
}
function filteredList() {
  return tasks().filter(row => {
    const d=row.data;
    const status=view==='trash' ? d.deleted : !d.deleted && (view==='all' || view==='active' && active(row) || d.status===view);
    return status && (list==='all' || list==='personal' && (!row.shared || d.assignees?.includes(store.user)) || d.list===list) &&
      (!person || d.assignees?.includes(person)) && [d.title,d.description,d.category,d.notes].join(' ').toLowerCase().includes(search.toLowerCase());
  });
}
function listPage() {
  const match=filteredList();
  const which=lists().some(l => l.id===list) ? list : list==='personal'?'personal':'shared';
  const money = key => match.reduce((sum,row) => sum+(Number(row.data[key]) || 0),0).toLocaleString('de-DE',{style:'currency',currency:'EUR'});
  return heading('Listen','Aufgaben, Warteliste und Archiv verwalten.',newTask())+
    '<div class="actions section-head">'+button('Neue Liste','list-new','quiet')+button('Kategorien','categories')+button('Vorlagen','templates')+button('Exportieren','export')+button('Liste drucken','print-list')+'</div>'+
    '<div class="filters"><input id="search" aria-label="Aufgaben suchen" placeholder="Aufgaben suchen" value="'+h(search)+'"><select id="list" aria-label="Liste">'+option('all','Alle Listen',list)+option('personal','Persönlich',list)+lists().map(l => option(l.id,l.data.title,list)).join('')+'</select>'+
    '<select id="view" aria-label="Status">'+[['active','Aktuell'],['all','Alle Status'],...STATUS.map(s=>[s,s]),['trash','Papierkorb']].map(([value,label])=>option(value,label,view)).join('')+'</select><select id="person" aria-label="Person">'+peopleOptions(person)+'</select></div>'+
    (lists().some(l => l.id===list)?'<div class="section-head actions">'+button('Liste bearbeiten','list-edit:'+list)+'</div>':'')+
    taskRows(prioritySort(match,which),which)+'<p class="muted spaced">Geschätzte Kosten '+money('estimate')+' · Tatsächliche Kosten '+money('actual')+'</p>';
}
function comparePage() {
  const candidates=compareTasks(), available=candidates.filter(active);
  const d=compareState(), todo=pending(candidates,d.answers), result=ordered();
  const total=available.length*(available.length-1)/2;
  const count=total-todo.length;
  const tied=result.find(r => r.tied && !(r.task.id in d.eisenhower));
  let content = '<section class="card stack"><h2>Vergleich starten</h2><p class="muted">'+available.length+' aktuelle Aufgaben · '+total+' Paarvergleiche</p><div class="actions">'+
    button(comparison()?'Nur neue oder fehlende Paare vergleichen':'Aufgaben vergleichen','compare-start','primary')+
    (comparison()?button('Alle neu priorisieren','compare-reset'):'')+button('Aufgabe ohne Priorisierung erfassen','new')+'</div></section>';
  if (compareRunning && todo.length) {
    const [a,b]=todo[0];
    const title=id=>available.find(row=>row.id===id).data.title;
    content='<section class="card"><p class="eyebrow">Paarvergleich</p><h2>Welche dieser beiden Aufgaben ist wichtiger?</h2><div class="pair">'+button(title(a),'vote:'+a)+button(title(b),'vote:'+b)+'</div>'+
      '<div class="actions">'+button('Beide gleich wichtig','vote:=','quiet')+button('Rückgängig','undo')+button('Pausieren','compare-pause')+'</div></section>';
  } else if (compareRunning && tied) {
    content='<section class="card stack"><p class="eyebrow">Eisenhower · Punktgleichstand</p><h2>'+h(tied.task.data.title)+'</h2><form data-form="eisen:'+h(tied.task.id)+'">'+
      ['Ist die Aufgabe wichtig?','Ist die Aufgabe dringend?'].map((question,index) =>
        '<fieldset><legend>'+question+'</legend><div class="eisen-choices">'+
        [['yes','Ja'],['no','Nein']].map(([value,label]) =>
          '<label class="eisen-choice"><input name="q'+index+'" type="radio" value="'+value+'" required><span>'+label+'</span></label>'
        ).join('')+'</div></fieldset>'
      ).join('')+
      '<div class="actions"><button class="primary">Bewertung speichern</button>'+button('Pausieren','compare-pause')+button('Letzten Paarvergleich rückgängig','undo')+'</div></form></section>';
  } else if (compareRunning) {
    content='<section class="card stack"><h2>Vergleich abgeschlossen</h2><p class="muted">Die Rangfolge steht unten. Aufgaben mit gleichen Punkten und gleichem Eisenhower-Ergebnis teilen sich den Rang.</p><div class="actions">'+button('Zur Übersicht','compare-pause','quiet')+button('Letzten Paarvergleich rückgängig','undo')+'</div></section>';
  }
  return heading('Vergleich','Lege fest, welche Aufgaben Vorrang haben.')+
    '<label class="section-head">Vergleichsbereich<select id="scope">'+scopeOptions(scope)+'</select></label>'+
    '<div class="stack"><div><div class="row"><strong>'+count+' von '+total+'</strong><span class="muted">'+todo.length+' verbleibend</span></div><progress aria-label="Vergleichsfortschritt" value="'+count+'" max="'+Math.max(1,total)+'"></progress></div>'+
    content+'<section><div class="section-head"><h2>Rangfolge</h2></div>'+taskRows(result.map(r=>r.task),scope,false)+
    (result.some(r=>r.rank) ? '<p class="muted spaced">'+result.filter(r=>r.rank).map(r=>h(r.task.data.title)+': '+r.score.toLocaleString('de-DE')+' Pkt.'+(r.tied && r.quadrant<4?' · '+['A','B','C','D'][r.quadrant]:'')).join(' · ')+'</p>' : '')+'</section></div>';
}
function calendarPage() {
  const year=month.getFullYear(), m=month.getMonth();
  const first=(new Date(year,m,1).getDay()+6)%7;
  const days=new Date(year,m+1,0).getDate();
  const current=localDate();
  const until=nextDate(current,6);
  const candidates=tasks().filter(active);
  return heading('Kalender','Fälligkeiten und Planung für die nächsten sieben Tage.','<div class="actions">'+button('Kalenderexport','calendar-export','quiet')+(!store.demo?button('Apple Kalender abonnieren','calendar-subscribe'):'')+'</div>')+
    '<section class="card stack"><div class="row">'+button('‹','month:-1','icon')+'<h2>'+h(month.toLocaleDateString('de-DE',{month:'long',year:'numeric'}))+'</h2>'+button('›','month:1','icon')+'</div><div class="calendar">'+
    ['Mo','Di','Mi','Do','Fr','Sa','So'].map(day=>'<strong>'+day+'</strong>').join('')+'<span></span>'.repeat(first)+
    Array.from({length:days},(_,i) => {
      const date=localDate(new Date(year,m,i+1));
      return '<div class="day" '+(date===current?'aria-current="date"':'')+'><span class="'+(date===current?'badge':'')+'">'+(i+1)+'</span>'+
        candidates.filter(t=>t.data.due===date || t.data.planned===date).map(t=>button(t.data.title,'edit:'+t.id)).join('')+'</div>';
    }).join('')+'</div></section><div class="grid spaced"><section class="stack"><h2>Heute geplant</h2>'+taskRows(prioritySort(candidates.filter(t=>[t.data.due,t.data.planned].includes(current))))+'</section>'+
    '<section class="stack"><h2>Nächste sieben Tage</h2>'+taskRows(prioritySort(candidates.filter(t=>[t.data.due,t.data.planned].some(date=>date>=current && date<=until))))+'</section></div>';
}
function profile() {
  const me=store.people.find(p=>p.person===store.user);
  const family=store.families.find(f=>f.id===store.family);
  const done=tasks().filter(t=>t.data.status==='Erledigt'&&!t.data.deleted);
  const start=nextDate(localDate(),-6);
  return heading('Profil','Konto, Familie und Datensicherung.')+
    '<div class="section-head">'+button('Hilfe zur App','help','quiet')+'<span class="muted" id="app-version">Version '+h(globalThis.PF_VERSION)+'</span></div>'+
    '<div class="grid"><section class="stack"><div class="card stack"><h2>'+h(store.demo?'Lokales Beispiel':session.user.email)+'</h2><span class="sync">'+h(syncLabel())+'</span>'+
    (store.demo?'<p class="muted">Beispieldaten bleiben auf diesem Gerät. Lege ein Konto für gemeinsame Aufgaben an.</p>'+button('Anmelden oder registrieren','auth','primary'):
      '<div class="actions">'+button('Synchronisieren','sync','quiet')+button('Abmelden','logout')+'</div>')+
    (store.error?'<p class="notice">'+h(store.error)+'</p>':'')+'</div>'+
    (!store.demo?'<div class="card stack"><h2>Familienbereiche</h2>'+
      (store.families.length?'<label>Aktive Familie<select id="family">'+store.families.map(f=>option(f.id,f.name,store.family)).join('')+'</select></label>':'')+
      '<div class="actions">'+button('Familie erstellen','family-new')+button('Einladung annehmen','family-join')+(family?.owner===store.user?button('Mitglied einladen','invite','quiet'):'')+'</div>'+
      (me?'<form data-form="profile"><div class="form-grid"><label>Anzeigename<input name="name" maxlength="100" required value="'+h(me.name)+'"></label><label>Profilfarbe<input name="color" type="color" value="'+h(me.color)+'"></label></div><div><button class="quiet">Profil speichern</button></div></form>':'')+
      '<div class="people">'+store.people.map(p=>'<span class="person">'+avatars([p.person])+h(p.name)+'</span>').join('')+'</div></div>':'')+
    (Object.keys(store.conflicts).length?'<div class="card stack"><h2>Synchronisierungskonflikte</h2>'+Object.keys(store.conflicts).map(id=>button(store.visible().find(r=>r.id===id)?.data.title || 'Änderungen prüfen','conflict:'+id)).join('')+'</div>':'')+
    '</section><aside class="stack"><div class="card stack"><h2>Darstellung</h2><label>Farbschema<select id="theme">'+option('','System',theme)+option('light','Hell',theme)+option('dark','Dunkel',theme)+'</select></label></div>'+
    '<div class="card stack"><h2>Benachrichtigungen</h2><p class="muted">Zuweisungen und fällige Erinnerungen werden bei geöffneter App geprüft.</p>'+button('Systemmeldungen erlauben','notification')+
    (assignments.length?'<ul>'+assignments.slice(0,8).map(r=>'<li>'+h(r.data.title)+'</li>').join('')+'</ul>':'')+'</div>'+
    '<div class="card stack"><h2>Statistik</h2><p><strong>'+done.length+'</strong> erledigt · <strong>'+done.filter(t=>t.data.completedAt?.slice(0,10)>=start).length+'</strong> in den letzten sieben Tagen</p></div>'+
    '<div class="card stack"><h2>Datensicherung</h2><div class="actions">'+button('JSON sichern','backup')+button('JSON wiederherstellen','import')+button('Exportieren','export')+'</div></div></aside></div>';
}
let lastCompareMarkup;
function render() {
  const activeElement=document.activeElement;
  const focusId=activeElement?.closest('#main') && activeElement.id;
  const quickValue=$('#quick')?.value || '';
  const eisenForm=$('#main form[data-form^="eisen:"]');
  const eisenAnswers=eisenForm ? new FormData(eisenForm) : null;
  const selection=focusId==='search' ? activeElement.selectionStart : null;
  $('#account').innerHTML='<div class="actions"><span class="account-label">'+h(store.demo?'Beispielmodus':store.families.find(f=>f.id===store.family)?.name || 'Mein Konto')+'</span>'+
    button(store.demo?'Anmelden':(peopleName(store.user)==='Familienmitglied'?'Profil':peopleName(store.user)),store.demo?'auth':'go:profil','quiet')+'</div>';
  $('#nav').innerHTML=Object.entries(pages).map(([key,title])=>'<a href="#'+key+'" '+(page===key?'aria-current="page"':'')+'>'+svg(key)+h(title)+'</a>').join('');
  if (!store.demo && !store.family && page!=='profil') {
    lastCompareMarkup=undefined;
    $('#main').innerHTML=heading('Dein Familienbereich')+'<section class="card stack"><p class="muted">Erstelle einen Familienbereich oder tritt mit einer Einladung bei.</p><div class="actions">'+button('Familie erstellen','family-new','primary')+button('Einladung annehmen','family-join')+'</div>'+(store.error?'<p class="notice">'+h(store.error)+'</p>':'')+'</section>';
    return;
  }
  const markup=({heute:today,listen:listPage,vergleich:comparePage,kalender:calendarPage,profil:profile}[page])();
  if (page==='vergleich' && markup===lastCompareMarkup) return;
  lastCompareMarkup=page==='vergleich' ? markup : undefined;
  $('#main').innerHTML=markup;
  if ($('#quick')) $('#quick').value=quickValue;
  const nextEisenForm=$('#main form[data-form^="eisen:"]');
  if (nextEisenForm && nextEisenForm.dataset.form===eisenForm?.dataset.form) {
    for (const input of nextEisenForm.querySelectorAll('input[type="radio"]')) {
      input.checked=eisenAnswers.get(input.name)===input.value;
      if (eisenForm.contains(activeElement) && input.name===activeElement.name && input.value===activeElement.value) {
        input.focus({preventScroll:true});
      }
    }
  }
  if (focusId && $('#'+CSS.escape(focusId))) {
    const next=$('#'+CSS.escape(focusId));
    next.focus({preventScroll:true});
    if (selection!==null) next.setSelectionRange(selection,selection);
  }
}
function modal(title, content) {
  $('#dialog-content').innerHTML='<div class="section-head"><h2 id="modal-heading">'+h(title)+'</h2>'+button('Schließen','close')+'</div><p id="modal-message" class="error" role="status"></p>'+content;
  if (!dialog.open) dialog.showModal();
}
const field = (label,name,value='',type='text',extra='') => '<label>'+h(label)+'<input type="'+type+'" name="'+name+'" value="'+h(value)+'" '+extra+'></label>';
const area = (label,name,value='') => '<label>'+h(label)+'<textarea name="'+name+'">'+h(value)+'</textarea></label>';
const levels = (label,name,value='') => '<label>'+h(label)+'<select name="'+name+'">'+option('','Keine Angabe',String(value))+[1,2,2.5,3].map((n,i)=>option(String(n),['Niedrig','Mittel','Erhöht','Hoch'][i],String(value))).join('')+'</select></label>';
const appleMobile = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1);
const speechButton = id => button('Diktieren','speech:'+id,'quiet');
function categoryNames(extra='') {
  return [...new Set(entries('category').map(category=>category.data.title)
    .concat(tasks().map(task=>task.data.category),extra).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'de'));
}
function categoryField(value='') {
  const names=categoryNames(value);
  return '<label>Kategorie<select name="category">'+option('','Keine Kategorie',value)+
    names.map(name=>option(name,name,value)).join('')+option('__new_category__','Neue Kategorie …','')+'</select></label>'+
    '<label id="new-category" hidden>Neue Kategorie<input name="categoryCustom" maxlength="80"></label>';
}
function subtaskField(item={}) {
  return '<div class="subtask"><input type="hidden" name="subtaskId" value="'+h(item.id || uid())+'">'+
    '<label class="inline"><input name="subtaskDone" type="checkbox" value="'+h(item.id || '')+'" '+(item.done?'checked ':'')+
    'aria-label="Unteraufgabe erledigt"></label><input name="subtaskTitle" aria-label="Titel der Unteraufgabe" maxlength="180" value="'+h(item.title)+'">'+
    button('Entfernen','subtask-remove','quiet')+'</div>';
}
const numeric = (label,name,value='',extra='') => field(label,name,value,'number','min="0" '+extra);
const knownLinks = text => String(text || '').split(/\s+/).flatMap(value => {
  try { const url=new URL(value); return ['https:','http:'].includes(url.protocol) ? [url.href] : []; }
  catch { return []; }
});
function editTask(row, template) {
  const d=row?.data || template?.data || {};
  const id=row?.id;
  const fallbackList=page==='listen' && lists().some(l=>l.id===list) ? list : '';
  const ownership=!row || row.owner===store.user;
  const checklist=d.checklist || [];
  const attachments=d.attachments || [];
  modal(row?'Aufgabe bearbeiten':'Neue Aufgabe','<form data-form="task'+(id?':'+h(id):'')+'">'+
    '<label>Aufgabenname<input id="task-title" name="title" value="'+h(d.title)+'" maxlength="180" required></label>'+
    '<div class="actions">'+speechButton('task-title')+'</div>'+
    '<div class="form-grid"><label>Status<select name="status">'+STATUS.map(status=>option(status,status,d.status || 'Neu')).join('')+'</select></label>'+
    '<label>Liste<select name="list">'+option('','Ohne Liste',d.list ?? fallbackList)+lists().map(l=>option(l.id,l.data.title,d.list ?? fallbackList)).join('')+'</select></label></div>'+
    categoryField(d.category)+'<p class="muted">Erstellt am '+h(dateLabel(row?.data.created || row?.changed_at || localDate()))+'</p>'+
    '<label class="inline"><input name="shared" type="checkbox" '+((row?.shared ?? (scope!=='personal' && lists().find(l=>l.id===(d.list ?? fallbackList))?.shared!==false))?'checked':'')+' '+(ownership?'':'disabled')+'> Mit Familie teilen</label>'+
    '<label class="inline"><input name="pinned" type="checkbox" '+(d.pinnedAt && row?'checked':'')+'> Ganz oben anheften</label>'+
    '<fieldset><legend>Zuständige Personen</legend><div class="people">'+store.people.map(p=>'<label class="inline"><input name="assignees" type="checkbox" value="'+h(p.person)+'" '+(d.assignees?.includes(p.person)?'checked':'')+'>'+avatars([p.person])+h(p.name)+'</label>').join('')+'</div></fieldset>'+
    '<fieldset><legend>Unteraufgaben</legend><div class="stack" id="subtasks">'+(d.subtasks || []).map(subtaskField).join('')+
    '</div>'+button('Unteraufgabe hinzufügen','subtask-add','quiet')+'</fieldset>'+
    '<label class="inline"><input type="checkbox" name="reminderEnabled" '+(d.reminder?'checked':'')+'> Erinnerung aktivieren</label>'+
    '<div id="reminder-options" '+(d.reminder?'':'hidden')+'>'+field('Datum und Uhrzeit','reminder',d.reminder,'datetime-local',d.reminder?'required':'disabled')+
    (id && d.reminder ? button('In Apple Kalender übernehmen','reminder-export:'+id,'quiet') : '')+'</div>'+
    '<details><summary>Beschreibung und Planung</summary><div class="stack">'+area('Beschreibung','description',d.description)+
    '<div class="form-grid">'+field('Ort','place',d.place)+field('Fällig am','due',d.due,'date')+
    field('Geplant für','planned',d.planned,'date')+
    numeric('Zeitaufwand in Minuten','minutes',d.minutes)+numeric('Wiederholen alle … Tage','repeat',d.repeat,'step="1"')+'</div></div></details>'+
    '<details><summary>Energie und Kosten</summary><div class="form-grid">'+levels('Benötigte Energie','energy',d.energy)+levels('Körperlicher Aufwand','physical',d.physical)+levels('Geistiger Aufwand','mental',d.mental)+
    numeric('Geschätzte Kosten (€)','estimate',d.estimate,'step="0.01"')+numeric('Tatsächliche Kosten (€)','actual',d.actual,'step="0.01"')+'</div></details>'+
    '<details><summary>Checkliste, Abhängigkeiten und Anhänge</summary><div class="stack">'+checklist.map((item,i)=>'<label class="inline"><input name="checks" type="checkbox" value="'+i+'" '+(item.done?'checked':'')+'>'+h(item.text)+'</label>').join('')+
    area('Checkliste bearbeiten (eine Zeile pro Punkt)','checklist',checklist.map(i=>i.text).join('\n'))+
    '<fieldset><legend>Voraussetzungen</legend>'+tasks().filter(t=>t.id!==id && !t.data.deleted && (!row?.shared || t.shared)).map(t=>'<label class="inline"><input type="checkbox" name="dependencies" value="'+h(t.id)+'" '+(d.dependencies?.includes(t.id)?'checked':'')+'>'+h(t.data.title)+'</label>').join('')+'</fieldset>'+
    area('Notizen','notes',d.notes)+area('Links (eine URL pro Zeile)','links',d.links)+knownLinks(d.links).map(url=>'<a href="'+h(url)+'" target="_blank" rel="noopener noreferrer">'+h(url)+'</a>').join('')+
    (id && !store.demo?'<label>Foto oder Dokument hinzufügen (max. 10 MB)<input type="file" name="file"></label>':'')+
    attachments.map((file,i)=>button(file.name,'attachment:'+id+':'+i)).join('')+'</div></details>'+
    '<div class="actions"><button class="primary" type="submit">Speichern</button>'+button('Abbrechen','close')+'</div>'+
    '</form>'+(id?'<hr><div class="actions">'+button('Duplizieren','duplicate:'+id)+button('Als Vorlage','template-save:'+id)+button('Historie','history:'+id)+
    (d.deleted?button('Wiederherstellen','restore:'+id):button('In Papierkorb','trash:'+id))+'</div>':''));
}
let activeRecognition;
function speech(id) {
  const input=$('#'+CSS.escape(id));
  if (!input) return;
  input.focus();
  const fallback=()=>toast(appleMobile
    ? 'Tippe auf das Mikrofon der iPhone-Tastatur. Fehlt es, aktiviere die Diktierfunktion unter Einstellungen → Allgemein → Tastatur.'
    : 'Spracheingabe ist hier nicht verfügbar. Verwende die Diktierfunktion deines Geräts.');
  const Recognition=window.SpeechRecognition || window.webkitSpeechRecognition;
  if (appleMobile || !Recognition) { fallback(); return; }
  if (activeRecognition) return;
  try {
    const recognition=new Recognition();
    recognition.lang='de-DE';
    recognition.onresult=event => {
      const field=document.getElementById(id);
      if (field) field.value=[field.value,event.results[0][0].transcript].filter(Boolean).join(' ').slice(0,field.maxLength);
    };
    recognition.onerror=fallback;
    recognition.onend=()=>{ activeRecognition=null; };
    recognition.start();
    activeRecognition=recognition;
  } catch { fallback(); }
}
function finder() {
  modal('Was kann ich jetzt erledigen?','<form data-form="finder"><div class="form-grid"><label>Zuständige Person<select name="person">'+peopleOptions(person)+'</select></label>'+
    numeric('Verfügbare Zeit in Minuten','minutes')+levels('Aktuelles Energieniveau','energy')+levels('Körperliche Belastbarkeit','physical')+
    levels('Geistige Belastbarkeit','mental')+field('Aktueller Ort','place')+numeric('Verfügbares Budget (€)','estimate','','step="0.01"')+
    '<label>Prioritätenbereich<select name="scope">'+scopeOptions(scope)+'</select></label></div><button class="primary">Aufgaben anzeigen</button></form><div class="spaced" id="finder-results"></div>');
}
function passwordField(label,name,autocomplete='new-password') {
  const id='auth-'+name;
  return '<div class="password-field"><label for="'+id+'">'+h(label)+'</label>'+
    '<div class="password-input"><input id="'+id+'" name="'+name+'" type="password" required minlength="8" autocomplete="'+autocomplete+'">'+
    '<button type="button" class="quiet" data-password-toggle aria-controls="'+id+'" data-field-label="'+h(label)+'" aria-label="'+
    h(label)+' anzeigen">Anzeigen</button></div></div>';
}
function authModal(mode='login') {
  if (mode==='forgot') {
    modal('Passwort vergessen','<form data-form="forgot">'+
      field('E-Mail-Adresse','email','','email','required autocomplete="email"')+
      '<button class="primary">Link anfordern</button></form><div class="spaced">'+
      button('Zur Anmeldung','auth:login')+'</div>');
    return;
  }
  modal(mode==='login'?'Anmelden':'Konto erstellen','<form data-form="auth:'+mode+'">'+
    field('E-Mail-Adresse','email','','email','required autocomplete="email"')+
    passwordField('Passwort','password',mode==='login'?'current-password':'new-password')+
    '<button class="primary">'+(mode==='login'?'Anmelden':'Registrieren')+'</button></form><div class="actions spaced">'+
    button(mode==='login'?'Konto erstellen':'Zur Anmeldung','auth:'+(mode==='login'?'signup':'login'))+
    (mode==='login'?button('Passwort vergessen','auth:forgot','quiet'):'')+'</div>');
}
function openRecoveryCallback() {
  const fragment = new URLSearchParams(location.hash.slice(1));
  const query = new URLSearchParams(location.search);
  const failed = [fragment,query].some(params => params.get('error_code')==='otp_expired');
  if (fragment.get('type')!=='recovery' && !failed) return false;
  const token = fragment.get('access_token');
  history.replaceState(null,'',location.pathname+'#profil');
  recoveryToken = !failed && token ? token : undefined;
  if (recoveryToken) {
    modal('Neues Passwort festlegen','<form data-form="reset">'+
      passwordField('Neues Passwort','password')+
      passwordField('Neues Passwort bestätigen','confirm')+
      '<button class="primary">Passwort speichern</button></form>');
  } else {
    modal('Link abgelaufen','<p>Fordere einen neuen Link zum Zurücksetzen deines Passworts an.</p><div class="spaced">'+
      button('Neuen Link anfordern','auth:forgot','primary')+'</div>');
  }
  return true;
}
function familyModal(action) {
  if (store.demo) { authModal(); return; }
  const join=action==='family-join';
  modal(join?'Einladung annehmen':'Familie erstellen','<form data-form="'+action+'">'+
    (join?field('Einladungscode oder Link','code',inviteParam,'text','required'):field('Name der Familie','label','','text','required maxlength="100"'))+
    field('Dein Anzeigename','name','','text','required maxlength="100"')+
    '<button class="primary">'+(join?'Beitreten':'Erstellen')+'</button></form>');
}
function editList(row) {
  modal(row?'Liste bearbeiten':'Neue Liste','<form data-form="list'+(row?':'+h(row.id):'')+'">'+
    field('Listenname','title',row?.data.title,'text','required maxlength="100"')+
    '<label>Typ<select name="type">'+['Aufgaben','Einkauf','Material'].map(t=>option(t,t,row?.data.type)).join('')+'</select></label>'+
    '<label class="inline"><input name="shared" type="checkbox" '+((row?.shared ?? true)?'checked':'')+' '+(row && row.owner!==store.user?'disabled':'')+'> Mit Familie teilen</label>'+
    '<button class="primary">Liste speichern</button></form>');
}
function categories() {
  modal('Kategorien','<div class="stack">'+entries('category').map(c=>'<div class="row"><span>'+h(c.data.title)+'</span>'+button('Bearbeiten','category:'+c.id)+'</div>').join('')+
    '<form data-form="category">'+field('Neue Kategorie','title','','text','required maxlength="80"')+field('Farbe','color','#39725c','color')+
    '<button class="primary">Kategorie hinzufügen</button></form></div>');
}
function templates() {
  modal('Aufgaben-Vorlagen','<div class="stack">'+(entries('template').map(t=>button(t.data.title,'template-use:'+t.id)).join('') ||
    '<p class="muted">Öffne eine Aufgabe und speichere sie als Vorlage.</p>')+'</div>');
}
function download(name, text, type) {
  const url=URL.createObjectURL(new Blob([text],{type}));
  const link=document.createElement('a');
  link.href=url;
  link.download=name;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
}
function exportModal() {
  modal('Aufgaben exportieren','<form data-form="export"><label>Aufgabenliste<select name="list">'+option('all','Alle Listen',list)+option('personal','Persönlich',list)+lists().map(l=>option(l.id,l.data.title,list)).join('')+'</select></label>'+
    '<label>Zuständige Person<select name="person">'+peopleOptions(person)+'</select></label><div class="actions">'+
    ['PDF','CSV','Text','Teilen','Kopieren'].map(label=>'<button name="format" value="'+label+'">'+label+'</button>').join('')+'</div></form>');
}
function printPreview(rows) {
  const items=rows.map(({task,rank,people})=>{
    const d=task.data;
    const meta=[d.status,d.category,d.due && 'Fällig '+dateLabel(d.due),people].filter(Boolean).join(' · ');
    const children=(d.subtasks || []).map(item=>'<li>'+(item.done?'✓ ':'□ ')+h(item.title)+'</li>').join('');
    return '<li><strong>'+h((rank?'#'+rank+' ': '')+d.title)+'</strong><div>'+h(meta)+'</div>'+(children?'<ul>'+children+'</ul>':'')+'</li>';
  }).join('');
  $('#print-sheet').innerHTML='<h1>Aufgabenliste</h1>'+(items?'<ul>'+items+'</ul>':'<p>Keine Aufgaben</p>');
  modal('Aufgabenliste drucken','<div class="stack"><p>'+rows.length+' Aufgaben im aktuellen Druckbereich.</p>'+
    button('Drucken / PDF speichern','print','primary')+'</div>');
}
function exportRows(l, p) {
  const which=l==='all'?scope:l==='personal'?'personal':l;
  const priority=priorityMap(which);
  return prioritySort(tasks().filter(t=>!t.data.deleted && (l==='all'||l==='personal'&&(!t.shared||t.data.assignees?.includes(store.user))||t.data.list===l) &&
    (!p||t.data.assignees?.includes(p))),which).map(task=>({...priority.get(task.id),task,people:task.data.assignees?.map(peopleName).join(', ') || ''}));
}
const icsText = text => String(text).replace(/\\/g,'\\\\').replace(/\r?\n/g,'\\n').replace(/[,;]/g,'\\$&');
async function calendarExport(rows=tasks().filter(active), reminderOnly=false) {
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Prioritaeten-Finder//Familienedition//DE','CALSCALE:GREGORIAN'];
  const stamp=new Date().toISOString().replace(/[-:]|\.\d{3}/g,'');
  for (const t of reminderOnly ? [] : rows) for (const [kind,date] of [['faellig',t.data.due],['geplant',t.data.planned]]) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) continue;
    lines.push('BEGIN:VEVENT','UID:'+t.id+'-'+kind+'@prioritaeten-finder','DTSTAMP:'+stamp,
      'DTSTART;VALUE=DATE:'+date.replaceAll('-',''),'SUMMARY:'+icsText(t.data.title+' ('+kind+')'),'END:VEVENT');
  }
  for (const task of rows) {
    const reminder=task.data.reminder;
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(reminder || '') || !Number.isFinite(Date.parse(reminder))) continue;
    const start=new Date(reminder).toISOString().replace(/[-:]|\.\d{3}/g,'');
    lines.push('BEGIN:VEVENT','UID:'+task.id+'-reminder@prioritaeten-finder','DTSTAMP:'+stamp,'DTSTART:'+start,
      'SUMMARY:'+icsText(task.data.title),'BEGIN:VALARM','ACTION:DISPLAY','TRIGGER:PT0S',
      'DESCRIPTION:'+icsText(task.data.title),'END:VALARM','END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  const folded=lines.map(line=>{
    let result='', bytes=0;
    const encoder=new TextEncoder();
    for (const ch of line) {
      const size=encoder.encode(ch).length;
      if (bytes+size>75) { result+='\r\n '; bytes=1; }
      result+=ch; bytes+=size;
    }
    return result;
  });
  const contents=folded.join('\r\n')+'\r\n';
  const name=reminderOnly?'aufgaben-erinnerung.ics':'familienplanung.ics';
  const file=new File([contents],name,{type:'text/calendar'});
  if (reminderOnly && appleMobile && navigator.canShare?.({files:[file]})) {
    await navigator.share({files:[file]});
  } else download(name,contents,'text/calendar;charset=utf-8');
}
async function calendarSubscription() {
  const filter='family=eq.'+store.family+'&person=eq.'+store.user;
  const subscriptions=await db('calendar_subscriptions?select=family&'+filter);
  modal('Apple Kalender abonnieren','<div class="stack"><p>Das Abo enthält fällige, geplante und erinnerte Aufgaben, die du in diesem Familienbereich sehen darfst.</p>'+
    '<p class="notice">Wer den Link hat, kann diese Kalendereinträge lesen. Behandle ihn wie ein Passwort. Ein neuer Link widerruft den bisherigen.</p>'+
    '<p>Apple aktualisiert das Abo in eigenen Abständen. Für einen festen Alarm kannst du die Erinnerung im Kalender direkt importieren.</p>'+
    '<div class="actions">'+button(subscriptions.length?'Neuen Link erstellen':'Kalenderlink erstellen','calendar-link','primary')+
    (subscriptions.length?button('Abo widerrufen','calendar-revoke'):'')+'</div></div>');
}

async function createCalendarLink() {
  const bytes=crypto.getRandomValues(new Uint8Array(32));
  const hex=array=>Array.from(array,byte=>byte.toString(16).padStart(2,'0')).join('');
  const key=hex(bytes);
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key));
  const rows=await db('calendar_subscriptions?select=family&family=eq.'+store.family+'&person=eq.'+store.user);
  const token_hash=hex(new Uint8Array(digest));
  if (rows.length) {
    await db('calendar_subscriptions?family=eq.'+store.family+'&person=eq.'+store.user,{method:'PATCH',body:{token_hash}});
  } else {
    await db('calendar_subscriptions',{method:'POST',body:{family:store.family,token_hash}});
  }
  const link='https://megqvegbmylmjcztgidd.supabase.co/functions/v1/family-calendar?key='+key;
  modal('Dein privater Kalenderlink','<div class="stack"><p>Auf dem iPhone in Kalender auf „Kalender“ → „Kalender hinzufügen“ → „Kalenderabonnement hinzufügen“ tippen und diesen Link einsetzen.</p>'+
    '<label>Kalenderlink<input readonly id="calendar-link" value="'+h(link)+'"></label>'+
    '<div class="actions">'+button('Link kopieren','calendar-copy','primary')+'</div></div>');
}

function help() {
  const sections=[
    ['Aufgaben und Unteraufgaben','Eine Aufgabe braucht nur einen Namen. Kategorien gruppieren ähnliche Aufgaben. Listen trennen Projekte oder Bereiche. Unteraufgaben kannst du einzeln abhaken. Die Checkliste ist für zusätzliche Prüfpunkte gedacht.'],
    ['Planung und Erinnerungen','Fällig am ist die Frist. Geplant für ist der Tag, an dem du die Aufgabe bearbeiten willst. Eine aktivierte Erinnerung erscheint bei der Aufgabe. Mit „In Apple Kalender übernehmen“ kannst du den Termin samt Alarm übernehmen.'],
    ['Energie und Aufwand','Niedrig, Mittel, Erhöht und Hoch beschreiben, wie viel Energie, körperliche Kraft und Konzentration du brauchst. Der Aufgaben-Finder zeigt Aufgaben, die zu deinen verfügbaren Ressourcen passen.'],
    ['Prioritäten und Status','Mit „Ganz oben anheften“ legst du eine Aufgabe direkt an die Spitze. Unter Vergleich entscheidest du zwischen je zwei Aufgaben. Bei Gleichstand hilft die Einordnung nach Wichtigkeit und Dringlichkeit. Wartend eignet sich für Aufgaben, die noch blockiert sind. Erledigte und archivierte Aufgaben fallen aus dem Vergleich.'],
    ['Familie und Drucken','Geteilte Aufgaben sehen deine Familienmitglieder. Private Aufgaben siehst nur du. Unter Listen kannst du die aktuelle gefilterte Ansicht drucken.']
  ];
  modal('Hilfe zur App','<div class="stack">'+sections.map(([title,text])=>'<details><summary>'+h(title)+'</summary><p>'+h(text)+'</p></details>').join('')+'</div>');
}
function taskData(values, prior={}) {
  const d={...prior};
  for (const key of ['title','description','category','place','due','planned','notes','links','list','status']) d[key]=String(values.get(key) || '').trim();
  for (const key of ['minutes','repeat','estimate','actual','energy','physical','mental']) {
    d[key]=values.get(key)==='' || values.get(key)===null ? null : Number(values.get(key));
  }
  d.created ||= localDate();
  if (values.has('pinned')) d.pinnedAt=prior.pinnedAt || new Date().toISOString();
  else delete d.pinnedAt;
  if (d.category==='__new_category__') d.category=String(values.get('categoryCustom') || '').trim();
  d.reminder=values.has('reminderEnabled') ? String(values.get('reminder') || '') : '';
  const doneSubtasks=new Set(values.getAll('subtaskDone'));
  const subtaskIds=values.getAll('subtaskId');
  d.subtasks=values.getAll('subtaskTitle').map((title,i)=>({
    id:subtaskIds[i],title:title.trim(),done:doneSubtasks.has(subtaskIds[i])
  })).filter(item=>item.title);
  d.assignees=values.getAll('assignees');
  d.dependencies=values.getAll('dependencies');
  const done=new Set(values.getAll('checks').map(i=>prior.checklist?.[Number(i)]?.text));
  d.checklist=String(values.get('checklist') || '').split('\n').map(line=>line.trim()).filter(Boolean).map(text=>({text,done:done.has(text)}));
  return d;
}
function saveTask(row,d,shared) {
  if (!d.title) throw new Error('Bitte gib einen Aufgabennamen ein.');
  const target=lists().find(l=>l.id===d.list);
  if (target && !target.shared && shared) throw new Error('Wähle eine gemeinsame Liste oder speichere die Aufgabe privat.');
  if (shared && d.dependencies?.some(id => tasks().find(t=>t.id===id)?.shared===false)) {
    throw new Error('Gemeinsame Aufgaben benötigen gemeinsame Voraussetzungen.');
  }
  const completing=d.status==='Erledigt' && row?.data.status!=='Erledigt';
  if (completing) {
    d.completedAt=new Date().toISOString();
    d.completedBy=store.user;
    if (d.repeat>0) d.nextOccurrence=row?.data.nextOccurrence || uid();
  } else if (d.status!=='Erledigt') {
    delete d.completedAt;
    delete d.completedBy;
  }
  const saved=store.edit({id:row?.id,kind:'task',shared,data:d});
  if (completing && d.nextOccurrence && !tasks().some(t=>t.id===d.nextOccurrence)) {
    const next={...d,status:'Offen',created:localDate(),due:nextDate(d.due || localDate(),d.repeat),
      planned:d.planned?nextDate(d.planned,d.repeat):'',reminder:d.reminder?nextDate(d.reminder.slice(0,10),d.repeat)+d.reminder.slice(10):'',
      attachments:[],subtasks:d.subtasks?.map(item=>({...item,done:false})) || [],checklist:d.checklist?.map(item=>({...item,done:false})) || []};
    for (const key of ['completedAt','completedBy','nextOccurrence','actual','pinnedAt']) delete next[key];
    store.edit({id:d.nextOccurrence,kind:'task',shared,data:next});
  }
  return saved;
}
async function fileUrl(path) {
  const result=await storage('object/sign/family-files/'+path,{method:'POST',body:{expiresIn:60}});
  return new URL('/storage/v1'+result.signedURL,'https://megqvegbmylmjcztgidd.supabase.co').href;
}
async function upload(id,file,name=file.name) {
  if (file.size>10485760) throw new Error('Datei ist größer als 10 MB.');
  const path=id+'/'+uid();
  await storage('object/family-files/'+path,{method:'POST',body:file,headers:{'Content-Type':'application/octet-stream'}});
  return {path,name:String(name).slice(0,180)};
}
function readDataUrl(blob) {
  return new Promise((resolve,reject) => {
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
async function backup() {
  const all=structuredClone(store.visible());
  if (!store.demo) for (const row of all.filter(row=>row.kind==='task')) {
    row.history=await store.taskHistory(row.id);
    for (const file of row.data.attachments || []) {
      const result=await fetch(await fileUrl(file.path));
      if (!result.ok) throw new Error('Anhang konnte nicht gesichert werden: '+file.name);
      file.content=await readDataUrl(await result.blob());
    }
  }
  download('prioritaeten-sicherung.json',JSON.stringify({format:'prioritaeten-finder',version:1,people:store.people,entries:all},null,2),'application/json');
}
function cleanImportedTask(data, ids, people) {
  const d={};
  for (const key of ['title','description','category','place','created','due','planned','reminder','notes','links','status','completedAt','pinnedAt']) {
    if (typeof data[key]==='string') d[key]=data[key].slice(0,key==='title'?180:10000);
  }
  for (const key of ['minutes','repeat','estimate','actual','energy','physical','mental']) {
    if (typeof data[key]==='number' && Number.isFinite(data[key]) && data[key]>=0) d[key]=data[key];
  }
  for (const key of ['created','due','planned']) if (d[key] && !/^\d{4}-\d{2}-\d{2}$/.test(d[key])) delete d[key];
  d.status=STATUS.includes(d.status)?d.status:'Neu';
  d.deleted=data.deleted===true;
  d.title=d.title?.trim() || 'Importierte Aufgabe';
  d.list=ids.get(data.list) || '';
  d.assignees=Array.isArray(data.assignees)?data.assignees.filter(id=>people.has(id)):[];
  d.dependencies=Array.isArray(data.dependencies)?data.dependencies.map(id=>ids.get(id)).filter(Boolean):[];
  d.subtasks=Array.isArray(data.subtasks) ? data.subtasks.filter(item=>typeof item?.title==='string').map(item=>({id:uid(),title:item.title.slice(0,180),done:item.done===true})) : [];
  d.checklist=Array.isArray(data.checklist)?data.checklist.filter(item=>typeof item?.text==='string').map(item=>({text:item.text.slice(0,1000),done:item.done===true})):[];
  if (people.has(data.completedBy)) d.completedBy=data.completedBy;
  if (ids.has(data.nextOccurrence)) d.nextOccurrence=ids.get(data.nextOccurrence);
  return d;
}
async function restoreBackup(file, allowShared) {
  const backup=JSON.parse(await file.text());
  if (backup.format!=='prioritaeten-finder' || backup.version!==1 || !Array.isArray(backup.entries)) throw new Error('Unbekanntes Sicherungsformat.');
  const valid=backup.entries.filter(row=>row && typeof row.id==='string' && row.data && ['task','comparison','list','template','category'].includes(row.kind));
  const ids=new Map(valid.map(row=>[row.id,uid()]));
  if (ids.size!==valid.length) throw new Error('Die Sicherung enthält doppelte Kennungen.');
  const people=new Set(store.people.map(person=>person.person));
  const files=[];
  for (const row of valid.filter(row=>row.kind!=='comparison')) {
    const shared=allowShared && row.shared===true;
    const d=['task','template'].includes(row.kind) ? cleanImportedTask(row.data,ids,people)
      : {title:String(row.data.title || '').slice(0,100), color:/^#[0-9a-f]{6}$/i.test(row.data.color)?row.data.color:'#39725c',
        type:['Einkauf','Material'].includes(row.data.type)?row.data.type:'Aufgaben'};
    const id=ids.get(row.id);
    store.edit({id,kind:row.kind,shared,data:d});
    if (row.kind==='task' && row.data.attachments?.length) files.push([id,row.data.attachments]);
  }
  for (const row of valid.filter(row=>row.kind==='comparison')) {
    const source=row.data.scope;
    // Keep an existing active comparison intact when importing into a populated area.
    if (source==='shared' && !allowShared) continue;
    const target=['personal','shared'].includes(source)?source:ids.get(source);
    if (!target || comparison(target)) continue;
    const answers={}, eisenhower={}, order=[];
    for (const [key,winner] of Object.entries(row.data.answers || {})) {
      const [a,b]=key.split(':').map(id=>ids.get(id));
      const mapped=winner==='='?'=':ids.get(winner);
      if (a && b && (mapped==='=' || mapped===a || mapped===b)) {
        const newKey=[a,b].sort().join(':');
        answers[newKey]=mapped;
        order.push(newKey);
      }
    }
    for (const [key,value] of Object.entries(row.data.eisenhower || {})) {
      if (ids.has(key) && [0,1,2,3].includes(value)) eisenhower[ids.get(key)]=value;
    }
    await saveComparison({scope:target,answers,eisenhower,order});
  }
  if (files.length && !store.demo) {
    while (store.syncing) await new Promise(resolve=>setTimeout(resolve,150));
    await store.sync();
    for (const [id, originals] of files) {
      const row=store.rows.find(row=>row.id===id);
      if (!row) throw new Error('Aufgaben wurden lokal importiert. Für Dateianhänge wird eine Online-Synchronisierung benötigt.');
      const attachments=[];
      for (const item of originals) {
        if (typeof item.content!=='string' || !/^data:[^,]*;base64,/.test(item.content)) continue;
        const blob=await (await fetch(item.content)).blob();
        attachments.push(await upload(id,blob,item.name));
      }
      if (attachments.length) store.edit({...row,data:{...row.data,attachments}});
    }
  }
  toast(valid.length+' Einträge importiert.');
}
function checkReminders() {
  const key='pf-reminded-'+store.user;
  const seen=new Set(JSON.parse(localStorage.getItem(key) || '[]'));
  for (const row of tasks().filter(active)) {
    const time=Date.parse(row.data.reminder);
    const id=row.id+':'+time;
    if (!time || time>Date.now() || seen.has(id)) continue;
    seen.add(id);
    toast('Erinnerung: '+row.data.title);
    notify('Aufgabenerinnerung',row.data.title);
  }
  localStorage.setItem(key,JSON.stringify([...seen].slice(-1500)));
}
function navigate(target) {
  if (location.hash==='#'+target) { page=target; render(); return; }
  location.hash=target;
}
function switchAccount() {
  store.stop();
  store=new Store(render,assigned);
  assignments.length=0;
  person=''; todayCategory=''; scope='shared'; list='all'; compareRunning=false;
  render();
  void store.start();
  if (session && inviteParam) familyModal('family-join');
}
async function action(key) {
  const [name,id,index]=key.split(':');
  const row=tasks().find(task=>task.id===id);
  if (name==='go') navigate(id);
  if (name==='close') dialog.close();
  if (name==='auth') authModal(id);
  if (name==='speech') speech(id);
  if (name==='help') help();
  if (name==='calendar-subscribe') await calendarSubscription();
  if (name==='calendar-link') await createCalendarLink();
  if (name==='calendar-copy') {
    await navigator.clipboard.writeText($('#calendar-link').value);
    toast('Kalenderlink kopiert.');
  }
  if (name==='calendar-revoke') {
    await db('calendar_subscriptions?family=eq.'+store.family+'&person=eq.'+store.user,{method:'DELETE'});
    dialog.close();
    toast('Kalenderabo widerrufen.');
  }
  if (name==='subtask-add') {
    $('#subtasks').insertAdjacentHTML('beforeend',subtaskField({id:uid()}));
    $('#subtasks').lastElementChild.querySelector('[name="subtaskTitle"]').focus();
  }
  if (name==='print-list') {
    const which=list==='all'?'shared':list==='personal'?'personal':list;
    const ranks=priorityMap(which);
    printPreview(prioritySort(filteredList(),which).map(task=>({...ranks.get(task.id),task,people:task.data.assignees?.map(peopleName).join(', ')})));
  }
  if (name==='reminder-export' && row) await calendarExport([row],true);
  if (name==='new') editTask();
  if (name==='edit' && row) editTask(row);
  if (name==='finder') finder();
  if (name==='list-new') editList();
  if (name==='list-edit') editList(lists().find(l=>l.id===id));
  if (name==='categories') categories();
  if (name==='category') {
    const c=entries('category').find(c=>c.id===id);
    modal('Kategorie bearbeiten','<form data-form="category:'+h(id)+'">'+field('Name','title',c.data.title,'text','required maxlength="80"')+
      field('Farbe','color',c.data.color,'color')+'<button class="primary">Speichern</button></form>');
  }
  if (name==='templates') templates();
  if (name==='template-save' && row) {
    const {attachments,completedBy,completedAt,deleted,nextOccurrence,pinnedAt,...fields}=row.data;
    store.edit({kind:'template',shared:false,data:{...fields,status:'Neu'}});
    toast('Vorlage gespeichert.');
  }
  if (name==='template-use') editTask(null,entries('template').find(t=>t.id===id));
  if (name==='month') { month=new Date(month.getFullYear(),month.getMonth()+Number(id),1); render(); }
  if (name==='calendar-export') await calendarExport();
  if (name==='export') exportModal();
  if (name==='backup') await backup();
  if (name==='import') {
    if (!store.demo && !store.family) throw new Error('Wähle zuerst einen Familienbereich.');
    modal('JSON wiederherstellen','<form data-form="import"><p class="muted">Die Sicherung wird als Kopie hinzugefügt. Bestehende Aufgaben werden behalten.</p><label>JSON-Sicherung<input type="file" name="file" accept=".json,application/json" required></label>'+
      '<label class="inline"><input name="shared" type="checkbox"> Gemeinsame Einträge erneut mit dieser Familie teilen</label><button class="primary">Importieren</button></form>');
  }
  if (name==='focus' && row) modal('Im Fokus','<div class="stack"><h3>'+h(row.data.title)+'</h3><p class="muted">'+h(row.data.description || '')+'</p>'+
    (row.data.checklist || []).map(item=>'<span>'+(item.done?'✓':'○')+' '+h(item.text)+'</span>').join('')+
    '<div class="actions">'+button('Erledigt','toggle:'+id,'primary')+button('Bearbeiten','edit:'+id)+'</div></div>');
  if (name==='toggle' && row && !row.data.deleted) {
    saveTask(row,{...row.data,status:row.data.status==='Erledigt'?'Offen':'Erledigt'},row.shared);
    if (dialog.open) dialog.close();
    toast(row.data.status==='Erledigt'?'Aufgabe wieder geöffnet.':'Aufgabe erledigt.');
  }
  if ((name==='trash' || name==='restore') && row) {
    store.edit({...row,data:{...row.data,deleted:name==='trash'}});
    dialog.close();
    toast(name==='trash'?'Aufgabe im Papierkorb.':'Aufgabe wiederhergestellt.');
  }
  if (name==='duplicate' && row) {
    const {attachments,completedAt,completedBy,deleted,nextOccurrence,pinnedAt,...data}=row.data;
    const copy=saveTask(null,{...data,title:data.title+' (Kopie)',status:'Neu',created:localDate()},row.shared);
    editTask(copy);
  }
  if (name==='history' && row) {
    const history=await store.taskHistory(id);
    modal('Änderungshistorie','<div class="stack">'+(history.map(item=>'<details><summary>'+h(peopleName(item.actor))+' · '+h(new Date(item.at).toLocaleString('de-DE'))+' · '+h(item.data.status)+'</summary>'+
      '<p>'+h(item.data.title)+'</p><p class="muted">'+h([item.data.category,item.data.description,item.data.notes].filter(Boolean).join(' · '))+'</p></details>').join('') || '<p class="muted">Noch kein Verlauf vorhanden.</p>')+
      button('Zur Aufgabe','edit:'+id,'quiet')+'</div>');
  }
  if (name==='attachment' && row) {
    const file=row.data.attachments?.[Number(index)];
    if (!file || !new RegExp('^'+row.id+'/[a-f0-9-]+$','i').test(file.path)) throw new Error('Ungültiger Anhang.');
    const url=await fileUrl(file.path);
    modal(file.name,'<div class="actions"><a class="button primary" href="'+h(url)+'" target="_blank" rel="noopener noreferrer">Anhang öffnen</a>'+button('Zur Aufgabe','edit:'+id)+'</div>');
  }
  if (name==='compare-start') { compareRunning=true; render(); }
  if (name==='compare-pause') { compareRunning=false; render(); }
  if (name==='compare-reset') modal('Alle Aufgaben neu priorisieren','<div class="stack"><p>Dieser Bereich beginnt einen neuen Vergleich. Die bisherigen Entscheidungen werden ersetzt.</p>'+button('Neu beginnen','compare-clear','primary')+'</div>');
  if (name==='compare-clear') {
    await saveComparison({scope,answers:{},eisenhower:{},order:[]});
    dialog.close();
    compareRunning=true;
    render();
  }
  if (name==='vote') {
    const data=structuredClone(compareState());
    const pair=pending(compareTasks(),data.answers)[0];
    if (!pair || !['=',pair[0],pair[1]].includes(id)) return;
    data.answers[pair[2]]=id;
    data.order.push(pair[2]);
    data.eisenhower={};
    await saveComparison(data);
  }
  if (name==='undo') {
    const data=structuredClone(compareState());
    const previous=data.order.pop();
    if (!previous) { toast('Keine Entscheidung zum Rückgängigmachen.'); return; }
    delete data.answers[previous];
    data.eisenhower={};
    await saveComparison(data);
  }
  if (name==='sync') await store.sync();
  if (name==='logout') {
    if (store.outbox.length) throw new Error('Synchronisiere ausstehende Änderungen oder löse die Konflikte vor dem Abmelden.');
    try { await signOut(); } catch { /* Local sign-out also works offline. */ }
    localStorage.removeItem(store.key);
    setSession(null);
    switchAccount();
  }
  if (name==='family-new' || name==='family-join') familyModal(name);
  if (name==='invite') modal('Familienmitglied einladen','<form data-form="invite">'+field('E-Mail des Familienmitglieds','email','','email','required')+
    '<p class="muted">Der Link ist sieben Tage gültig und kann mit der bestätigten E-Mail-Adresse eingelöst werden.</p><button class="primary">Einladungslink erstellen</button></form>');
  if (name==='copy-invite') { await navigator.clipboard.writeText($('#invite-url').value); toast('Link kopiert.'); }
  if (name==='notification') {
    if (!globalThis.Notification) throw new Error('Systemmeldungen sind hier nicht verfügbar. Auf dem iPhone öffne die installierte App vom Home-Bildschirm.');
    const status=await Notification.requestPermission();
    toast(status==='granted'?'Benachrichtigungen erlaubt.':'Benachrichtigungen wurden nicht erlaubt.');
  }
  if (name==='conflict') {
    const local=store.outbox.filter(op=>op.row.id===id).at(-1)?.row;
    const server=store.conflicts[id].server;
    modal('Änderungskonflikt','<div class="stack"><p>Wähle die Version, die du behalten möchtest.</p><details open><summary>Deine Version</summary><pre>'+h(JSON.stringify(local?.data,null,2))+'</pre></details>'+
      '<details open><summary>Serverversion</summary><pre>'+h(server?JSON.stringify(server.data,null,2):'Der Eintrag ist auf diesem Gerät nicht mehr zugänglich.')+'</pre></details><div class="actions">'+
      button(server?'Meine Version übernehmen':'Als neuen Eintrag behalten','keep:'+id,'primary')+button('Serverstand übernehmen','discard:'+id)+'</div></div>');
  }
  if (name==='keep' || name==='discard') { store.resolve(id,name==='keep'); dialog.close(); }
}

async function submit(kind, values, format) {
  const [name,id]=kind.split(':');
  const row=tasks().find(t=>t.id===id);
  if (name==='quick') {
    saveTask(null,{title:String(values.get('title')).trim(),status:'Neu',created:localDate()},scope!=='personal');
    if ($('#quick')) $('#quick').value='';
    toast('Aufgabe hinzugefügt.');
  }
  if (name==='task') {
    const d=taskData(values,row ? {...row.data,created:row.data.created || row.changed_at?.slice(0,10)} : {});
    const file=values.get('file');
    if (row && file?.size) {
      if (!store.rows.some(t=>t.id===row.id)) throw new Error('Synchronisiere die Aufgabe zuerst, um einen Anhang hinzuzufügen.');
      const attachment=await upload(row.id,file);
      d.attachments=[...(d.attachments || []),attachment];
    }
    const shared=row && row.owner!==store.user ? row.shared : values.has('shared');
    saveTask(row,d,shared);
    dialog.close();
    toast('Aufgabe gespeichert.');
  }
  if (name==='list') {
    const prior=lists().find(l=>l.id===id);
    const title=String(values.get('title')).trim();
    if (!title) throw new Error('Bitte gib einen Listennamen ein.');
    store.edit({id,kind:'list',shared:prior && prior.owner!==store.user ? prior.shared : values.has('shared'),data:{title,type:values.get('type')}});
    dialog.close();
  }
  if (name==='category') {
    const title=String(values.get('title')).trim();
    if (!title) throw new Error('Bitte gib einen Kategorienamen ein.');
    store.edit({id,kind:'category',shared:true,data:{title,color:values.get('color')}});
    categories();
  }
  if (name==='finder') {
    const filters=Object.fromEntries(values);
    for (const key of ['minutes','estimate','energy','physical','mental']) filters[key]=filters[key]===''?null:Number(filters[key]);
    const rows=findTasks(compareTasks(filters.scope),filters,tasks());
    $('#finder-results').innerHTML=taskRows(prioritySort(rows,filters.scope),filters.scope);
  }
  if (name==='eisen') {
    const d=structuredClone(compareState());
    const quadrant=(values.get('q0')==='yes'?0:2)+(values.get('q1')==='yes'?0:1);
    d.eisenhower[id]=quadrant;
    await saveComparison(d);
  }
  if (name==='forgot') {
    await requestPasswordReset(String(values.get('email')).trim());
    modal('E-Mail prüfen','<p>Falls zu dieser E-Mail-Adresse ein Konto existiert, erhältst du einen Link. Prüfe auch den Spam-Ordner.</p><div class="spaced">'+
      button('Zur Anmeldung','auth:login','primary')+'</div>');
  }
  if (name==='reset') {
    const password=String(values.get('password'));
    if (password.length<8 || password!==values.get('confirm')) {
      throw new Error('Die Passwörter müssen übereinstimmen und mindestens acht Zeichen lang sein.');
    }
    const token=recoveryToken;
    if (!token) throw new Error('Fordere einen neuen Link zum Zurücksetzen an.');
    try {
      await updatePassword(token,password);
    } catch (error) {
      if (![401,403].includes(error.status)) throw error;
      recoveryToken=undefined;
      authModal('forgot');
      toast('Dieser Link ist abgelaufen. Fordere einen neuen an.');
      return;
    }
    recoveryToken=undefined;
    await signOut(token).catch(()=>{});
    modal('Passwort geändert','<p>Du kannst dich jetzt mit deinem neuen Passwort anmelden.</p><div class="spaced">'+
      button('Zur Anmeldung','auth:login','primary')+'</div>');
  }
  if (name==='auth') {
    const result=await auth(id,{email:String(values.get('email')).trim(),password:values.get('password')});
    if (result.access_token) {
      dialog.close();
      switchAccount();
      toast('Du bist angemeldet.');
    } else {
      modal('E-Mail bestätigen','<p>Öffne den Bestätigungslink in deiner E-Mail und melde dich anschließend an.</p><div class="spaced">'+button('Zur Anmeldung','auth:login','primary')+'</div>');
    }
  }
  if (name==='family-new' || name==='family-join') {
    let code=String(values.get('code') || '').trim();
    try { code=new URL(code).searchParams.get('einladung') || code; } catch { /* A bare code is valid input. */ }
    const display_name=String(values.get('name')).trim();
    const family=await (name==='family-new' ? rpc('create_family',{label:values.get('label'),display_name}) : rpc('join_family',{code,display_name}));
    dialog.close();
    if (name==='family-join') history.replaceState(null,'',location.pathname+location.hash);
    await store.switchFamily(family);
  }
  if (name==='invite') {
    const token=await rpc('invite',{fid:store.family,address:values.get('email')});
    const link=new URL(location.pathname,location.origin);
    link.searchParams.set('einladung',token);
    modal('Einladungslink','<div class="stack"><label>Link zum Beitreten<input id="invite-url" readonly value="'+h(link.href)+'"></label>'+
      '<div class="actions">'+button('Link kopieren','copy-invite','quiet')+'<a class="button" href="mailto:'+h(encodeURIComponent(values.get('email')))+'?subject=Einladung%20zur%20Familienedition&amp;body='+h(encodeURIComponent(link.href))+'">Per E-Mail teilen</a></div></div>');
  }
  if (name==='profile') {
    await db('memberships?family=eq.'+store.family+'&person=eq.'+store.user,{method:'PATCH',body:{name:String(values.get('name')).trim(),color:values.get('color')}});
    await store.sync();
    toast('Profil gespeichert.');
  }
  if (name==='import') {
    await restoreBackup(values.get('file'),values.has('shared'));
    dialog.close();
  }
  if (name==='export') {
    const rows=exportRows(values.get('list'),values.get('person'));
    const text=rows.map(({task,rank,score,people})=>[rank?'#'+rank+' '+task.data.title:task.data.title,task.data.status,rank?score+' Punkte':'',task.data.due,people].filter(Boolean).join(' · ')).join('\n');
    if (format==='CSV') download('aufgaben.csv',csv(rows),'text/csv;charset=utf-8');
    if (format==='Text') download('aufgaben.txt',text,'text/plain;charset=utf-8');
    if (format==='Kopieren') { await navigator.clipboard.writeText(text); toast('In die Zwischenablage kopiert.'); }
    if (format==='Teilen') {
      if (!navigator.share) throw new Error('Das Teilen-Menü ist auf diesem Gerät nicht verfügbar.');
      await navigator.share({title:'Familienaufgaben',text});
    }
    if (format==='PDF') {
      printPreview(rows);
    }
  }
}

let busy=false;
document.addEventListener('click',async event=>{
  const toggle=event.target.closest('button[data-password-toggle]');
  if (toggle) {
    const input=document.getElementById(toggle.getAttribute('aria-controls'));
    const visible=input.type==='password';
    input.type=visible?'text':'password';
    toggle.textContent=visible?'Ausblenden':'Anzeigen';
    toggle.setAttribute('aria-label',toggle.dataset.fieldLabel+(visible?' ausblenden':' anzeigen'));
    return;
  }
  const target=event.target.closest('button[data-action]');
  if (!target || busy) return;
  if (target.dataset.action==='subtask-remove') { target.closest('.subtask').remove(); return; }
  busy=true;
  try {
    if (target.dataset.action==='print') window.print();
    else await action(target.dataset.action);
  } catch(error) { if (error.name!=='AbortError') toast(error.message); }
  finally { busy=false; }
});
document.addEventListener('submit',async event=>{
  const form=event.target.closest('form[data-form]');
  if (!form) return;
  event.preventDefault();
  if (busy) return;
  busy=true;
  if (event.submitter) event.submitter.disabled=true;
  try { await submit(form.dataset.form,new FormData(form),event.submitter?.value); }
  catch(error) { if (error.name!=='AbortError') toast(error.message); }
  finally { busy=false; if (event.submitter) event.submitter.disabled=false; }
});
document.addEventListener('input',event=>{
  if (event.target.id==='search') { search=event.target.value; render(); }
});
document.addEventListener('change',event=>{
  const {id,name,value,checked,form}=event.target;
  if (name==='category' && form?.elements.categoryCustom) {
    const custom=form.elements.categoryCustom;
    custom.required=value==='__new_category__';
    custom.closest('label').hidden=!custom.required;
    if (custom.required) custom.focus();
  }
  if (name==='reminderEnabled') {
    const reminder=form.elements.reminder;
    reminder.disabled=!checked;
    reminder.required=checked;
    $('#reminder-options').hidden=!checked;
  }
  if (id==='scope') { scope=value; compareRunning=false; render(); }
  if (id==='person') { person=value; render(); }
  if (id==='today-category') { todayCategory=value; render(); }
  if (id==='list') { list=value; render(); }
  if (id==='view') { view=value; render(); }
  if (id==='family') { scope='shared'; list='all'; person=''; todayCategory=''; compareRunning=false; void store.switchFamily(value); }
  if (id==='theme') {
    theme=value;
    localStorage.setItem('pf-theme',theme);
    if (theme) document.documentElement.dataset.theme=theme;
    else delete document.documentElement.dataset.theme;
  }
});
function loadPage() {
  const key=location.hash.slice(1);
  page=Object.hasOwn(pages,key)?key:'heute';
  render();
}
const recoveryOpened=openRecoveryCallback();
const callback=new URLSearchParams(location.hash.slice(1));
if (!recoveryOpened && callback.get('access_token')) {
  const token=callback.get('access_token');
  try {
    const segment=token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
    const claims=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(segment),c=>c.charCodeAt(0))));
    setSession({access_token:token,refresh_token:callback.get('refresh_token'),expires_at:claims.exp,user:{id:claims.sub,email:claims.email}});
    history.replaceState(null,'',location.pathname+location.search+'#profil');
    switchAccount();
  } catch { toast('Der Bestätigungslink konnte nicht gelesen werden.'); }
}
if (theme) document.documentElement.dataset.theme=theme;
window.addEventListener('hashchange',()=>{ openRecoveryCallback(); loadPage(); window.scrollTo(0,0); });
window.addEventListener('online',()=>{ render(); void store.sync(); });
window.addEventListener('offline',render);
document.addEventListener('visibilitychange',()=>{ if (!document.hidden) { void store.sync(); checkReminders(); } });
loadPage();
if (!store.timer) void store.start();
if (!recoveryOpened && inviteParam) { if (session) familyModal('family-join'); else authModal(); }
setInterval(checkReminders,30000);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).catch(error=>console.warn('Service Worker:',error.message));
