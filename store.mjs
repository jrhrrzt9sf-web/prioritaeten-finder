import {db, session, realtime} from './api.mjs';

export const uid = () => crypto.randomUUID();
export const demoPeople = [
  {person:'michael',name:'Michael',color:'#39725c'},
  {person:'carina',name:'Carina',color:'#937356'}
];
const demoRows = [
  ['a','Wocheneinkauf planen','Einkauf','michael',25,'Zu Hause'],
  ['b','Fahrräder zur Inspektion bringen','Unterwegs','carina',45,'Fahrradladen'],
  ['c','Abendessen für Sonntag abstimmen','Familie','carina',15,'Zu Hause'],
  ['d','Unterlagen abheften','Haushalt','michael',20,'Zu Hause']
].map(([id,title,category,person,minutes,place]) => ({
  id, kind:'task', shared:true, owner:'michael', changed_by:'michael',
  data:{title,category,assignees:[person],minutes,place,status:'Offen'}, version:1
}));
demoRows.push({id:'demo-priority',kind:'comparison',shared:true,owner:'michael',version:1,
  data:{scope:'shared',answers:{'a:b':'a','a:c':'a','a:d':'a','b:c':'b','b:d':'b','c:d':'c'},eisenhower:{},order:[]}});
const parse = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
};
export class Store {
  constructor(change, assignment) {
    this.change=change;
    this.assignment=assignment;
    this.user=session?.user.id || 'michael';
    this.demo=!session;
    this.key=this.demo ? 'pf-demo' : 'pf-data-'+this.user;
    const cache=parse(this.key,{});
    this.family=cache.family || '';
    this.families=cache.families || [];
    this.people=this.demo ? demoPeople : cache.people || [];
    this.rows=cache.rows || (this.demo ? structuredClone(demoRows) : []);
    this.outbox=cache.outbox || [];
    this.conflicts=cache.conflicts || {};
    this.history=cache.history || {};
    this.error='';
    this.syncing=false;
    this.again=false;
    this.last=0;
  }
  save() {
    localStorage.setItem(this.key, JSON.stringify({
      rows:this.rows,outbox:this.outbox,conflicts:this.conflicts,people:this.people,
      family:this.family,families:this.families,history:this.demo ? this.history : {}
    }));
  }
  visible() {
    const rows=new Map(this.rows.map(row => [row.id,row]));
    for (const op of this.outbox) rows.set(op.row.id,op.row);
    return [...rows.values()].filter(row => this.demo || row.family===this.family);
  }
  edit({id=uid(), kind, shared=true, data}) {
    const prior=this.visible().find(row => row.id===id);
    const row={...prior,id,kind,family:this.family,shared,data,
      owner:prior?.owner || this.user,changed_by:this.user,changed_at:new Date().toISOString(),
      version:(prior?.version || 0)+1,operation:uid()};
    if (this.demo) {
      this.rows=this.rows.filter(item => item.id!==id).concat(row);
      if (kind==='task') (this.history[id] ??= []).unshift({version:row.version,actor:this.user,at:row.changed_at,data});
    } else {
      this.outbox.push({row,base:prior?.version || 0});
    }
    try { this.save(); }
    catch (error) {
      if (this.demo) this.rows=this.rows.filter(item => item.id!==id).concat(prior ? [prior] : []);
      else this.outbox.pop();
      throw error;
    }
    this.change();
    if (!this.demo) void this.sync();
    return row;
  }
  async start() {
    if (this.demo) return;
    this.stopRealtime=realtime(() => this.sync());
    this.timer=setInterval(() => { if (!document.hidden) this.sync(); },12000);
    await this.sync();
  }
  stop() { this.stopRealtime?.(); clearInterval(this.timer); this.closed=true; }
  async switchFamily(id) {
    if (this.syncing) { this.nextFamily=id; return; }
    this.family=id;
    this.people=[];
    this.save();
    this.change();
    await this.sync();
  }
  async sync() {
    if (this.closed || this.demo || !navigator.onLine) return;
    if (this.syncing) { this.again=true; return; }
    this.syncing=true;
    this.change();
    try {
      const families=await db('families?select=*&order=name');
      this.families=families;
      if (!families.some(f => f.id===this.family)) this.family=families[0]?.id || '';
      const family=this.family;
      if (family) {
        for (const op of [...this.outbox]) {
          const {row,base}=op;
          if (row.family!==family || this.conflicts[row.id]) continue;
          const values={shared:row.shared,data:row.data,operation:row.operation};
          let saved;
          try {
            saved=base
              ? (await db('entries?id=eq.'+row.id+'&version=eq.'+base,{method:'PATCH',body:values,headers:{Prefer:'return=representation'}}))[0]
              : (await db('entries',{method:'POST',body:{...values,id:row.id,family,kind:row.kind},headers:{Prefer:'return=representation'}}))[0];
          } catch(error) {
            if (![400,403,409].includes(error.status)) throw error;
          }
          if (!saved) {
            const [server]=await db('entries?id=eq.'+row.id);
            if (server?.operation===row.operation) saved=server;
            else { this.conflicts[row.id]={server:server || null}; this.save(); continue; }
          }
          this.rows=this.rows.filter(item => item.id!==row.id).concat(saved);
          this.outbox=this.outbox.filter(item => item.row.operation!==row.operation);
          this.save();
        }
        const [people, rows]=await Promise.all([
          db('memberships?family=eq.'+family+'&order=name'),
          this.fetchRows(family)
        ]);
        if (this.closed) return;
        const previous=new Map(this.rows.filter(row => row.family===family).map(row => [row.id,row]));
        const known=localStorage.getItem(this.key+'-seen-'+family);
        this.rows=this.rows.filter(row => row.family!==family && families.some(f => f.id===row.family)).concat(rows);
        this.people=people;
        if (known) for (const row of rows) {
          if (row.kind==='task' && !row.data.deleted && row.changed_by!==this.user &&
            row.data.assignees?.includes(this.user) && !previous.get(row.id)?.data.assignees?.includes(this.user)) this.assignment(row);
        }
        localStorage.setItem(this.key+'-seen-'+family,'1');
      } else {
        this.people=[];
        this.rows=[];
      }
      this.last=Date.now();
      this.error='';
      this.save();
    } catch (error) { this.error=error.message; }
    finally {
      this.syncing=false;
      if (!this.closed) this.change();
      if (this.nextFamily) {
        const next=this.nextFamily;
        this.nextFamily=null;
        await this.switchFamily(next);
      } else if (this.again) {
        this.again=false;
        void this.sync();
      }
    }
  }
  async fetchRows(family) {
    const rows=[];
    for (let offset=0;;offset+=500) {
      const batch=await db('entries?family=eq.'+family+'&order=id&limit=500&offset='+offset);
      rows.push(...batch);
      if (batch.length<500) return rows;
    }
  }
  resolve(id, useLocal) {
    const local=this.outbox.filter(item => item.row.id===id).at(-1)?.row;
    const server=this.conflicts[id].server;
    this.outbox=this.outbox.filter(item => item.row.id!==id);
    this.rows=this.rows.filter(row => row.id!==id).concat(server ? [server] : []);
    delete this.conflicts[id];
    if (useLocal && local) this.edit({...local,id:server ? id : undefined,shared:server && server.owner!==this.user ? server.shared : local.shared});
    this.save();
    this.change();
  }
  async taskHistory(id) {
    return this.demo ? (this.history[id] || []) : db('entry_history?entry=eq.'+id+'&order=version.desc');
  }
}
