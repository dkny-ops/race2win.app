import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import test from "node:test";
import ts from "typescript";

const require=createRequire(import.meta.url);
const React=require("react");
const week="2026-12-14",playerId="11111111-1111-4111-8111-111111111111";
const source=readFileSync(new URL("../components/game/jumping-prize-controls.tsx",import.meta.url),"utf8");
const page=readFileSync(new URL("../app/admin/prize-review/jumping-race/page.tsx",import.meta.url),"utf8");

function setup({verified=false}={}){
  const calls=[];
  const compiled={exports:{}};
  const imports={
    "react":{useState:value=>[value,()=>{}]},
    "react/jsx-runtime":require("react/jsx-runtime"),
    "next/navigation":{useRouter:()=>({refresh(){}})},
    "@/app/admin/prize-review/weekly-prize-identity":{
      WeeklyPrizeIdentity:()=>null,
      useWeeklyPrizeIdentity:()=>({eligible:true,verified}),
    },
  };
  const fakeFetch=async (url,options)=>{
    calls.push({url,options:JSON.parse(options.body)});
    return {ok:true,json:async()=>({message:"synthetic"})};
  };
  new Function("exports","module","require","fetch","window",ts.transpileModule(source,{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},
  }).outputText)(compiled.exports,compiled,name=>name in imports?imports[name]:assert.fail(name),fakeFetch,{confirm:()=>true});
  const render=props=>compiled.exports.JumpingPrizeControls({enabled:true,week,playerId,...props});
  return {render,calls};
}

function buttons(node){
  if(!React.isValidElement(node))return [];
  return [...(node.type==="button"?[node.props]:[]),...React.Children.toArray(node.props.children).flatMap(buttons)];
}

test("Jumping weekly candidate has only one approval control and preserves decision history",()=>{
  assert.doesNotMatch(page,/\bReviewControls\b|review-controls/);
  assert.match(page,/Historial de decisiones del expediente semanal/);
  assert.equal((page.match(/<JumpingPrizeControls\b[^>]*playerId=/g)||[]).length,1);
  for(const state of ["pending_review","needs_additional_review"]){
    const controls=buttons(setup().render({state}));
    const approval=controls.filter(button=>button.children==="APROBAR CANDIDATO");
    assert.equal(approval.length,1);
    assert.equal(approval[0].disabled,false);
    assert.ok(controls.some(button=>button.children==="REVISIÓN ADICIONAL"&&!button.disabled));
    assert.ok(controls.some(button=>button.children==="RECHAZAR CANDIDATO"&&!button.disabled));
  }
});

test("the single approval button submits the existing confirmed review action from both review states",()=>{
  for(const state of ["pending_review","needs_additional_review"]){
    const {render,calls}=setup();
    const approval=buttons(render({state})).find(button=>button.children==="APROBAR CANDIDATO");
    approval.onClick();
    assert.deepEqual(calls,[{url:"/api/admin/jumping-race/review",options:{week,playerId,action:"approved",confirmed:true}}]);
  }
});

test("approval is disabled for finalized candidates and credit still requires verified identity",()=>{
  for(const props of [{state:"approved"},{state:"rejected"},{state:"financial_credit_approved"},{state:"pending_review",credited:true}]){
    const {render,calls}=setup({verified:true});
    const button=buttons(render(props)).find(button=>button.children==="APROBAR CANDIDATO");
    assert.equal(button.disabled,true);
    button.onClick();
    assert.deepEqual(calls,[]);
  }
  const unverified=buttons(setup().render({state:"approved"})).find(button=>button.children==="VALIDAR Y ACREDITAR PREMIO");
  const verified=buttons(setup({verified:true}).render({state:"approved"})).find(button=>button.children==="VALIDAR Y ACREDITAR PREMIO");
  assert.equal(unverified.disabled,true);
  assert.equal(verified.disabled,false);
});
