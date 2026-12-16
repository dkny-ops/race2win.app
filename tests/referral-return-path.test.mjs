import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import ts from 'typescript';
const c={exports:{}},s=readFileSync(new URL('../lib/auth/post-auth-path.ts',import.meta.url),'utf8');
new Function('exports','module','require',ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(c.exports,c,n=>{if(n==='@/lib/routes')return {ROUTES:{raceToWinGame:'/games/race-to-win',home:'/'}};throw Error(n)});
test('share sign-in returns are fixed first-party game paths and cannot become open redirects',()=>{
 for(const game of ['race-to-win','flappy-race','jumping-race'])assert.equal(c.exports.safePostAuthPath(`/share?game=${game}`),`/share?game=${game}`);
 for(const input of ['https://evil.invalid','//evil.invalid','/share?game=other','/share?game=flappy-race&next=https://evil.invalid','/share?game=flappy-race#x',null])assert.equal(c.exports.safePostAuthPath(input),'/');
});
