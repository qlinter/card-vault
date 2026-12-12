import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { addJobs, changeJobs, drainJobs, newJob, readJobs, selectedPendingIds } from "../lib/studio-jobs.ts";
import proxy from "../lib/ai-proxy-core.js";

function fixture(t:import("node:test").TestContext) {
  const root=mkdtempSync(path.join(os.tmpdir(),"cv-studio-jobs-"));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  return path.join(root,"queue.json");
}
const job=(key:string)=>newJob(key,key.repeat(64)+".png",false,{style:"archive",archive:"wine",album:"slate",
  imageBase:"https://api.minimax.io/v1",provider:"minimax",source:"independent",automatic:true,imageModel:"MiniMax-H3-Image",apiKey:"secret-test-only",
  proxy:proxy.normalizeAiProxy({mode:"direct"})});

test("persistent jobs snapshot only nonsecret settings, deduplicate and resume without replaying interrupted work",async t=>{
  const file=fixture(t);
  changeJobs(file,q=>addJobs(q,[{...job("a"),state:"running"},job("b"),job("b"),job("c")]));
  changeJobs(file,q=>addJobs(q,[job("c")]));
  assert.equal(readJobs(file).jobs.length,3);
  assert.ok(!readFileSync(file,"utf8").includes("secret-test-only"));
  const submitted:string[]=[];
  await drainJobs(file,async item=>{
    submitted.push(item.id);
    assert.equal(item.archive,"wine");
    return item.id==="b" ? {state:"failed",reason:"review"} : {state:"done"};
  },async ()=>"failed");
  assert.deepEqual(submitted,["b","c"]);
  assert.equal(readJobs(file).jobs[0].reason,"interrupted");
  assert.deepEqual(readJobs(file).jobs.map(j=>j.state),["failed","failed","done"]);
});

test("quota pauses remaining tasks and preserves enqueues and pause requests during a running task",async t=>{
  const file=fixture(t);
  changeJobs(file,q=>addJobs(q,[job("1"),job("2")]));
  await drainJobs(file,async()=>{
    changeJobs(file,q=>addJobs(q,[job("3")]));
    return {state:"failed",reason:"quota"};
  },async()=>"failed");
  assert.equal(readJobs(file).paused,true);
  assert.deepEqual(readJobs(file).jobs.map(j=>j.state),["failed","waiting","waiting"]);
  changeJobs(file,q=>{q.paused=false;});
  await drainJobs(file,async()=>{
    changeJobs(file,q=>{q.paused=true;});
    return {state:"review"};
  },async()=>"failed");
  assert.deepEqual(readJobs(file).jobs.map(j=>j.state),["failed","review","waiting"]);
});

test("a batch uses inventory order and never silently includes other cards",()=>{
  const pending=["a","b","c"];
  assert.deepEqual(selectedPendingIds(pending,["c","a"]),["a","c"]);
  for (const selected of [null,undefined,[],["d"],["a","b","b"],["a","x"],["a",null],"a"]) {
    assert.equal(selectedPendingIds(pending,selected),null);
  }
});
