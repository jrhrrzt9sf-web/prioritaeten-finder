import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pending,ranking,findTasks,nextDate,csv} from '../logic.mjs';
const task=(id,data={})=>({id,data:{title:id,status:'Offen',...data}});
const base=[task('a'),task('b'),task('c')];
test('Vollständiger Paarvergleich und Fortsetzung',()=>{
  assert.equal(pending(base).length,3);
  assert.deepEqual(pending(base,{'a:b':'a','a:c':'='}),[['b','c','b:c']]);
  assert.equal(pending([...base,task('d',{status:'Archiviert'})]).length,3);
});
test('Punkte, Gleichstände und Eisenhower nur bei gleicher Punktzahl',()=>{
  const answers={'a:b':'=','a:c':'a','b:c':'b'};
  const scores=ranking(base,answers,{a:1,b:0,c:0});
  assert.deepEqual(scores.map(r=>[r.task.id,r.score,r.rank]),[['b',1.5,1],['a',1.5,2],['c',0,3]]);
  assert.deepEqual(ranking(base,answers,{c:0}).map(r=>r.rank),[1,1,3]);
  assert.equal(ranking(base,{'a:b':'='},{a:0,b:3})[0].tied,false);
});
test('Erweiterung behält vorhandene Paare und ignoriert erledigte Aufgaben',()=>{
  const answers={'a:b':'a','a:c':'a','b:c':'b'};
  const rows=[...base,task('d'),task('e')];
  assert.equal(pending(rows,answers).length,7);
  assert.deepEqual(ranking([base[0],base[1],task('c',{status:'Erledigt'})],answers).map(r=>r.score),[1,0]);
});
test('Finder lässt Priorität und Quelldaten unangetastet',()=>{
  const rows=[task('kurz',{minutes:10,assignees:['p'],dependencies:['done']}),
    task('blockiert',{dependencies:['unbekannt'],assignees:['p']}),task('lang',{minutes:90,assignees:['p']}),
    task('done',{status:'Erledigt'}),task('wartet',{status:'Wartend',assignees:['p']})];
  const snapshot=structuredClone(rows);
  assert.deepEqual(findTasks(rows,{minutes:15,person:'p'}).map(t=>t.id),['kurz']);
  assert.deepEqual(rows,snapshot);
});
test('Datumsgrenzen und sichere CSV-Zellen',()=>{
  assert.equal(nextDate('2026-12-31',1),'2027-01-01');
  assert.match(csv([{task:task('a',{title:'=SUM(A1)'})}]),/"'=SUM\(A1\)"/);
  assert.match(csv([{task:task('a',{title:'A;"B"'})}]),/"A;""B"""/);
});
