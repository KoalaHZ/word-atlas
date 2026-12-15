import {test} from "node:test";
import assert from "node:assert/strict";
import {store, exportBackup, importBackup, undoImport, flush} from "./store";

test("reject incomplete imports, failed writes, and allow undo", () => {
  const memory = new Map<string,string>();
  let blocked=false;
  Object.assign(globalThis,{window:{setTimeout,clearTimeout}});
  Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{
    getItem:(k:string)=>memory.get(k)??null,
    removeItem:(k:string)=>memory.delete(k),
    setItem:(k:string,v:string)=>{if(blocked && k==="word-atlas:settings") throw Error("quota"); memory.set(k,v);}
  }});
  const id="word-atlas-open";
  store.useDataset(id);
  store.progress(p=>({...p,bookmarks:["loan"]})); flush();
  const doc=JSON.parse(exportBackup());
  assert.equal(importBackup(JSON.stringify({...doc,progress:{version:2,datasetId:id}})).ok,false);
  doc.progress.bookmarks=["lease"]; doc.settings.theme="light";
  const raw=JSON.stringify(doc);
  assert.equal(importBackup(raw,()=>false).ok,false);
  blocked=true;
  assert.equal(importBackup(raw).ok,false);
  blocked=false;
  store.useDataset(id);
  assert.deepEqual(store.get().progress.bookmarks,["loan"]);
  assert.equal(importBackup(raw).ok,true);
  assert.deepEqual(store.get().progress.bookmarks,["lease"]);
  undoImport();store.useDataset(id);
  assert.deepEqual(store.get().progress.bookmarks,["loan"]);
});
