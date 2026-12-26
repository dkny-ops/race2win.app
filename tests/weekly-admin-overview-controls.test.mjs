import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
const require=createRequire(import.meta.url);
const React=require('react');
const {renderToStaticMarkup}=require('react-dom/server');
const actor='11111111-1111-4111-8111-111111111111',player='22222222-2222-4222-8222-222222222222',other='33333333-3333-4333-8333-333333333333';
const current='2027-01-18',week='2027-01-11';
const schedule={exports:{}};
new Function('exports','module','require',ts.transpileModule(readFileSync(new URL('../lib/competition/weekly-prizes.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(schedule.exports,schedule,require);
const source=readFileSync(new URL('../components/game/weekly-admin-overview.tsx',import.meta.url),'utf8');
function load({allowed=true,ranking=[],dailyScores=[],validatedRuns=[]}={}){
 const rpcCalls=[],tableCalls=[];
 const tables={games:{id:'game'},fraud_flags:[],profiles:{username:'Synthetic'},daily_top_scores:dailyScores,validated_runs:validatedRuns,weekly_tournament_totals:ranking};
 const admin={from(table){tableCalls.push(table);const chain={then:resolve=>resolve({data:tables[table],error:null}),maybeSingle:async()=>({data:tables[table],error:null})};for(const method of ['select','eq','gte','lte','order','limit','in'])chain[method]=()=>chain;return chain;},rpc:async(name)=>{rpcCalls.push(name);return {data:{entries:[]},error:null}},auth:{admin:{getUserById:async()=>({data:{user:{email_confirmed_at:'2026-01-01',email:'synthetic@example.invalid'}},error:null})}}};
 const compiled={exports:{}};
 const imports={
  'react/jsx-runtime':require('react/jsx-runtime'),
  '@/lib/competition/weekly-prizes':schedule.exports,
  '@/components/game/other-game-admin-links':{OtherGameAdminLinks:()=>null},
  '@/app/admin/prize-review/balance-history':{BalanceHistory:({playerId})=>React.createElement('button',{'data-balance':playerId},'PAGO EXITOSO')},
  '@/components/game/competition-identity-evidence':{CompetitionIdentityEvidence:()=>null},
  '@/components/game/admin-security-signals':{AdminSecuritySignals:()=>null},
  '@/app/admin/prize-review/auth-401/review':{Auth401Review:()=>null},
  '@/lib/security/prize-admin':{getAuthorizedPrizeAdmin:async()=>allowed?{context:{userId:actor},admin}:null},
  '@/lib/competition/scores':{currentNewYorkTournamentWeek:()=>current},
 };
 new Function('exports','module','require',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText)(compiled.exports,compiled,name=>name in imports?imports[name]:assert.fail(name));
 return {render:compiled.exports.WeeklyAdminOverview,rpcCalls,tableCalls};
}
const candidate=(id,rank)=>({playerId:id,rank,weeklyTotal:999,status:'pending_review',controls:React.createElement('button',{'data-identity':id},'IDENTIDAD VERIFICADA'),details:React.createElement('p',{'data-case-history':id},'Historial de decisiones')});
test('all three games use exact server-provided candidates in the upper Top 3 cards, directly above balance and daily tables',async()=>{
 for(const game of ['race-to-win','flappy-race','jumping-race']){
  const {render,rpcCalls,tableCalls}=load();
  const html=renderToStaticMarkup(await render({game,requestedWeek:week,reviewWeek:week,reviewCards:[candidate(player,1),candidate(other,2)]}));
  assert.match(html,new RegExp('id="winner-'+player+'"'));
  assert.match(html,new RegExp('id="winner-'+other+'"'));
  for(const id of [player,other]){
   const start=html.indexOf('id="winner-'+id+'"');const end=html.indexOf('</article>',start);
   const card=html.slice(start,end);
   const identity=card.indexOf('data-identity="'+id+'"'),balance=card.indexOf('data-balance="'+id+'"'),daily=card.indexOf('TOP 7 DE CADA DÍA');
   assert.ok(identity>0 && identity<balance && balance<daily,game);
   assert.equal((card.match(/data-identity=/g)||[]).length,1);
   assert.match(card,new RegExp('data-case-history="'+id+'"'));
  }
  assert.match(html,/#3 · Sin jugador registrado/);assert.equal(rpcCalls.length,0);assert.ok(!tableCalls.includes('weekly_tournament_totals'));
 }
});
test('unclosed historical or mismatched week is empty and has disabled verification, not active controls',async()=>{
 const {render}=load({ranking:[{player_id:other,rank_position:1,weekly_total_score:55,tie_break_status:'resolved'}]});
 const html=renderToStaticMarkup(await render({game:'race-to-win',requestedWeek:'2027-01-04',reviewWeek:week,reviewCards:[candidate(player,1)]}));
 assert.doesNotMatch(html,/data-identity=/);assert.match(html,/disabled=""[^>]*>IDENTIDAD VERIFICADA/);
 assert.match(html,/ABRIR EXPEDIENTE DE ESTA SEMANA/);
 assert.doesNotMatch(html,/id="winner-/);
 assert.equal((html.match(/class="weekly-admin-card-finance"/g)||[]).length,3);
 assert.equal((html.match(/class="weekly-admin-card-daily"/g)||[]).length,3);
 assert.equal((html.match(/class="weekly-admin-card-balance"/g)||[]).length,3);
});
test('prelaunch archive shows zero prize and no identity approval even with a stale candidate',async()=>{
 const {render}=load({ranking:[{player_id:other,rank_position:1,weekly_total_score:55,tie_break_status:'resolved'}]});
 const html=renderToStaticMarkup(await render({game:'race-to-win',requestedWeek:'2026-12-14',reviewWeek:'2026-12-14',reviewCards:[candidate(player,1)]}));
 assert.match(html,/Historial de pruebas archivado/);
 assert.match(html,/Premio previsto: <strong>\$0\.00/);
 assert.doesNotMatch(html,/data-identity=|IDENTIDAD VERIFICADA|Pendiente de un candidato/);
 assert.equal((html.match(/TOP 7 DE CADA DÍA/g)||[]).length,3);
 assert.equal((html.match(/SIN JUGADOR|Sin jugador registrado/g)||[]).length,3);
 assert.equal((html.match(/PAGO EXITOSO · \$0\.00/g)||[]).length,3);
 assert.doesNotMatch(html,/id="winner-/);
 assert.match(html,/grid-template-rows:subgrid/);
});
test('owner gate prevents admin overview or controls from rendering',async()=>{
 const x=load({allowed:false});assert.equal(await x.render({game:'race-to-win',requestedWeek:week,reviewWeek:week,reviewCards:[candidate(player,1)]}),null);
 assert.equal(x.tableCalls.length,0);
});

test('all three pages retain one weekly winner-card section and place additional case evidence inside the shared cards',()=>{
 for(const game of ['', 'flappy-race/', 'jumping-race/']){
  const page=readFileSync(new URL('../app/admin/prize-review/'+game+'page.tsx',import.meta.url),'utf8');
  assert.equal((page.match(/<WeeklyAdminOverview\b/g)||[]).length,1);
  assert.doesNotMatch(page,/EXPEDIENTES Y EVIDENCIA ADICIONAL|<article className="profile-card"/);
  assert.match(page,/details:<[>]/);
  assert.match(page,/reviewCards=\{reviewCards\}/);
 }
});


test('all three cards have Monday through Sunday folded by default and preserve daily totals and replay detail',async()=>{
 const scores=[{tournament_day:week,daily_rank:1,score:42,validated_run_id:'fixture-run'}];
 const runs=[{id:'fixture-run',elapsed_ms:3500,distance_millimeters:12000,eligibility_status:'valid'}];
 for(const game of ['race-to-win','flappy-race','jumping-race']){
  const {render}=load({dailyScores:scores,validatedRuns:runs});
  const html=renderToStaticMarkup(await render({game,requestedWeek:week,reviewWeek:week,reviewCards:[candidate(player,1)]}));
  const days=[...html.matchAll(/<details class="weekly-admin-day"([^>]*)><summary><span>([^<]+)<\/span><small> · Total diario: ([^<]+)<\/small>/g)];
  const labels=['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'];
  assert.equal(days.length,21);
  for(let i=0;i<3;i++) assert.deepEqual(days.slice(i*7,i*7+7).map(d=>d[2]),labels);
  assert.ok(days.every(d=>!d[1].includes('open')));
  assert.equal(days[0][3],'42');
  assert.match(html,/aria-label="Lunes 2027-01-11 · Top 7"/);
  assert.match(html,/<td[^>]*>42<\/td>/);
  assert.match(html,/<td[^>]*>3\.50<\/td>/);
  assert.match(html,/<td[^>]*>12\.00<\/td>/);
  assert.match(html,/fixture-run/);
 }
});
