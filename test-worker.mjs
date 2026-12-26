import worker from './worker.mjs';
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
const sqlite=new DatabaseSync(':memory:');
const db={
  prepare(sql){return {sql,args:[],bind(...args){this.args=args;return this;},async all(){return {results:sqlite.prepare(this.sql).all(...this.args)};}};},
  async batch(stmts){
    sqlite.exec('BEGIN');
    try{const out=stmts.map(s=>({results:sqlite.prepare(s.sql).all(...s.args)}));sqlite.exec('COMMIT');return out;}
    catch(e){sqlite.exec('ROLLBACK');throw e;}
  }
};
const fakeCode='test-only-random-code-not-a-real-password';
const env={AVON_DB:db,TOUR_CODE:fakeCode,ASSETS:{fetch:()=>new Response('site')}};
const origin='https://avon.example';
const request=(path,method='GET',data,cookie,base=origin)=>new Request(origin+path,{method,headers:{...(data===undefined?{}:{'Content-Type':'application/json'}),...(!['GET','HEAD'].includes(method)?{Origin:base}:{}),...(cookie?{Cookie:cookie}:{})},body:data===undefined?undefined:JSON.stringify(data)});
let r=await worker.fetch(request('/api/tour/state'),env);assert.equal(r.status,401);
r=await worker.fetch(request('/api/tour/session','POST',{code:'wrong'}),env);assert.equal(r.status,401);
r=await worker.fetch(request('/api/tour/session','POST',{code:fakeCode}),env);assert.equal(r.status,200);
const cookie=r.headers.get('Set-Cookie').split(';')[0];assert.match(r.headers.get('Set-Cookie'),/HttpOnly; Secure; SameSite=Strict/);
r=await worker.fetch(request('/api/tour/state','GET',undefined,cookie),env);assert.equal(r.status,200);assert.deepEqual((await r.json()).rows,[]);
const change={id:'r302',field:'agent',expected:0,value:'Original note'};
r=await worker.fetch(request('/api/tour/state','PATCH',{changes:[change]},cookie),env);assert.equal(r.status,200);let body=await r.json();assert.equal(body.applied[0].revision,1);assert.equal(body.rows[0].value,'Original note');
r=await worker.fetch(request('/api/tour/state','PATCH',{changes:[{...change,value:'Conflicting note'}]},cookie),env);body=await r.json();assert.equal(body.conflicts.length,1);assert.equal(body.rows[0].value,'Original note');
r=await worker.fetch(request('/api/tour/state','PATCH',{changes:[{...change,expected:1,value:'Updated note'}]},cookie),env);body=await r.json();assert.equal(body.applied[0].revision,2);assert.equal(body.rows[0].value,'Updated note');
r=await worker.fetch(request('/api/tour/state','PATCH',{changes:[{...change,expected:2,value:''}]},cookie),env);assert.equal(r.status,200);
const history=sqlite.prepare('SELECT value FROM note_history ORDER BY revision').all();assert.equal(history.length,3);assert.equal(history[0].value,'Original note');assert.equal(history[1].value,'Updated note');assert.equal(history[2].value,'');
r=await worker.fetch(request('/api/tour/state','PATCH',{changes:[{...change,expected:3,value:'Attack'}]},cookie,'https://other.example'),env);assert.equal(r.status,403);
r=await worker.fetch(request('/api/tour/state','GET',undefined,cookie+'x'),env);assert.equal(r.status,401);
r=await worker.fetch(request('/api/tour/state'),{...env,TOUR_CODE:undefined});assert.equal(r.status,503);
console.log('PASS authenticated private reads, writes, stale version conflict, append-only history, cookie tamper protection, origin checks, fail-closed missing secret.');
