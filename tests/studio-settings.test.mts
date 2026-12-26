import { extractModelIds, modelEntries, studioReaderModels } from "../lib/ai-models.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { getStudioAiSettings, getAiSettings, studioSettingsForStyle } from "../lib/ai-settings.ts";

test("image generation resolves only the configured source, independently of chat and vision models", t => {
  const root = mkdtempSync(path.join(os.tmpdir(), "cv-studio-settings-"));
  const file = path.join(root, "settings.json");
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = { CARD_VAULT_STUDIO_MINIMAX_KEY:"mini-only", MINIMAX_API_ENDPOINT:"https://api.minimax.cn/v1/chat/completions", CARD_VAULT_AI_CONFIG_PATH: file, CARD_VAULT_AI_PROVIDER: "deepseek", OPENAI_API_KEY: "fixture-shared", CARD_VAULT_STUDIO_API_KEY: "fixture-independent" };
  for (const [key, value] of Object.entries(env)) {
    const old = process.env[key];
    process.env[key] = value;
    t.after(() => { if (old === undefined) delete process.env[key]; else process.env[key] = old; });
  }
  writeFileSync(file, "{}");
  assert.equal(getStudioAiSettings().apiKey, "fixture-shared");
  assert.equal(getStudioAiSettings().imageModel, "gpt-image-2");
  writeFileSync(file, JSON.stringify({ studio: { keySource: "independent", model: "fixture-image" } }));
  assert.equal(getAiSettings().provider, "deepseek");
  assert.equal(getStudioAiSettings().apiKey, "fixture-independent");
  assert.equal(getStudioAiSettings().imageModel, "fixture-image");
  process.env.CARD_VAULT_STUDIO_API_KEY = "";
  assert.equal(getStudioAiSettings().apiKey, "");
  writeFileSync(file,JSON.stringify({studio:{provider:"minimax",minimaxKeySource:"independent",automatic:false,style:"match"}}));
  const mini=getStudioAiSettings();
  assert.equal(mini.apiKey,"mini-only");
  writeFileSync(file,JSON.stringify({studio:{provider:"minimax",minimaxKeySource:"independent",style:"match",
    routes:{archive:{readerProvider:"openai",readerModel:"reader-X",imageModel:"image-Y",readerPrice:.04}}}}));
  const chosen=studioSettingsForStyle("archive");
  assert.equal(chosen.apiKey,"mini-only");
  assert.equal(chosen.imageModel,"image-Y");
  assert.equal(chosen.reader?.apiKey,"fixture-shared");
  assert.equal(chosen.reader?.model,"reader-X");
  assert.equal("readerPrice" in chosen,false);
  assert.equal(studioSettingsForStyle("album").reader?.apiKey,"mini-only");
  assert.equal(getStudioAiSettings().imageModel,"MiniMax-H3-Image");
  assert.equal(getAiSettings().provider,"deepseek");
  assert.equal(mini.style,"match");
  assert.equal(mini.automatic,false);
  assert.equal(mini.imageBase,"https://api.minimax.cn/v1");
  process.env.MINIMAX_API_ENDPOINT="https://api.minimax.cn.example.com/v1/chat/completions";
  assert.equal(getStudioAiSettings().imageBase,"https://api.minimax.io/v1");
});

test("model discovery keeps unique model IDs without accepting unrelated responses", () => {
  assert.deepEqual(extractModelIds(modelEntries({data:[{id:"  gpt-image-2 "}, {model:"gpt-image-2"},
    {name:"gpt-image-1.5"}, {id:0}, null, {id:""}]})!), ["gpt-image-1.5","gpt-image-2"]);
  assert.deepEqual(extractModelIds(modelEntries({value:[{id:"custom-vision"}]})!),["custom-vision"]);
  assert.equal(modelEntries({message:"authentication required"}),null);
  assert.deepEqual(modelEntries({data:[]}),[]);
});

test("studio menus separate named readers from generators, audio, text-only and unsupported IDs", () => {
  const data = [{id:"gpt-4o"},{id:"gpt-4o"},{model:"gpt-5.4-mini"},{name:"gpt-4.1"},
    {id:"gpt-image-2"},{id:"gpt-4o-realtime-preview"},{id:"gpt-4o-transcribe"},
    {id:"gpt-5.1",input_modalities:["text"]},{id:"gpt-4o/bad"},{id:"o3-mini",input_modalities:[]},
    {id:"vision-xyz",architecture:{input_modalities:["image","text"]}},
    {id:"MiniMax-M4"},{id:"MiniMax-VL-01"},{id:"MiniMax-H3-Image"},{id:"image-01"},null];
  assert.deepEqual(studioReaderModels(data,"openai"),["gpt-4.1","gpt-4o","gpt-5.4-mini","vision-xyz"]);
  assert.deepEqual(studioReaderModels(data,"minimax"),["MiniMax-M4","MiniMax-VL-01","vision-xyz"]);
});
