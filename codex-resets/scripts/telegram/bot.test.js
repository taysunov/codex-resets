// Copyright (C) 2026 taysunov
// SPDX-License-Identifier: GPL-3.0-only
"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {createBot,publicLink}=require("./dialog");
const {database,verify,telegram,trackers}=require("./service");
const start=Date.parse("2026-12-29T10:00:00Z");
const base={ids:["2137714741552595054"],author:"thsottiaux",source:"Did Codex Reset",
  url:"https://x.com/thsottiaux/status/2137714741552595054",kind:"reset",published:start-300000,
  start:0,end:start+2*3600000,precision:"time"};
function harness(config={},filename=":memory:") {
  let now=start;
  const db=database(filename),out=[];
  const api=async(method,body)=>{if(method==="sendMessage")out.push(body);return true;};
  const bot=createBot({db,api,config,clock:()=>now});
  const msg=(id,text)=>bot.handle({message:{chat:{id,type:"private"},from:{id},text}});
  const cb=(id,data)=>bot.handle({callback_query:{id:"cb",from:{id},message:{chat:{id,type:"private"}},data}});
  const push=(...events)=>bot.broadcast({health:{first:"ok"},events});
  const join=async (id,zone,lead)=>{
    await msg(id,"/start"); await cb(id,"z:"+zone);
    await cb(id,"lead:"+zone);
    assert.ok(!db.get(id));
    await cb(id,"save:"+lead+":"+zone);
  };
  return {db,bot,msg,cb,push,join,out,at:ms=>{now=ms;}};
}
test("time suggestion waits for user confirmation before subscribing",async()=>{
  const h=harness();
  const link=publicLink("SampleAlertsBot","Asia/Tokyo");
  await h.msg(123,"/start "+link.split("=")[1]);
  assert.match(h.out[0].text,/19:00/);
  const agree=h.out[0].reply_markup.inline_keyboard[0][0];
  await h.cb(123,agree.callback_data);
  const menu=h.out[1].reply_markup.inline_keyboard;
  assert.equal(h.db.ids().length,0);
  assert.ok(menu.flat().every(b=>Buffer.byteLength(b.callback_data)<=64));
  await h.cb(123,menu[1][0].callback_data);
  assert.equal(h.db.get(123).lead,15);
  await h.msg(123,"/settings"); await h.cb(123,"save:0:Europe/Moscow");
  assert.equal(h.db.get(123).zone,"Europe/Moscow");
  await h.msg(123,"/stop");
  assert.equal(h.db.ids().length,0);
  h.db.close();
});
test("private invite, unknown zone, group chats and wrong sender",async()=>{
  const h=harness({invite:"p_secret"});
  await h.bot.handle({message:{chat:{id:-1,type:"group"},from:{id:5},text:"/start"}});
  await h.bot.handle({callback_query:{message:{chat:{id:1,type:"private"}},from:{id:2},data:"save:15:UTC"}});
  assert.equal(h.out.length,0);
  await h.cb(1,"save:15:UTC");
  assert.equal(h.db.get(1),undefined);
  await h.msg(1,"/start p_secret");await h.cb(1,"save:15:Moon/City");
  assert.equal(h.db.get(1),undefined);
  await h.cb(1,"save:15:UTC");
  assert.equal(h.db.get(1).lead,15);
  await h.msg(1,"/stop");await h.cb(1,"save:15:UTC");
  assert.equal(h.db.get(1),undefined);
  h.db.close();
});
test("per-user zones, lead times, known-hour calendar links and unsubscribe",async()=>{
  const h=harness();
  await h.join(1,"Europe/Moscow",30);await h.join(2,"America/Los_Angeles",0);
  h.out.length=0;
  const day={...base,precision:"day",start:start-2*3600000,end:start+22*3600000};
  await h.push(day);await h.push(day);
  assert.equal(h.out.length,2);
  assert.ok(h.out.every(x=>x.reply_markup.inline_keyboard[0].length===1));
  h.out.length=0;
  await h.push(base);await h.push(base);
  assert.match(h.out.find(x=>x.chat_id===1).text,/15:00/);
  assert.match(h.out.find(x=>x.chat_id===2).text,/04:00/);
  assert.ok(h.out.every(x=>x.reply_markup.inline_keyboard[0][1].url.startsWith("https://calendar.google.com/")));
  h.at(base.end-30*60000);await h.push(base);await h.push(base);
  assert.deepEqual(h.out.map(x=>x.chat_id),[1,2,1]);
  await h.msg(1,"/stop");h.out.length=0;
  await h.push({...base,end:base.end+60000});
  assert.deepEqual(h.out.map(x=>x.chat_id),[2]);
  h.db.close();
});
test("SQLite keeps per-user opt-ins, dedup and update cursor across restarts",async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"codex-resets-test-"));
  const file=path.join(dir,"tmp.sqlite");
  t.after(()=>{fs.unlinkSync(file);fs.rmdirSync(dir);});
  const a=harness({},file);
  await a.join(55,"UTC",60);await a.push(base);
  a.db.advance(15);a.db.close();
  const b=harness({},file);
  assert.equal(b.db.offset(),15);assert.equal(b.db.get(55).lead,60);
  await b.push(base);assert.equal(b.out.length,0);
  await b.msg(55,"/status");assert.match(b.out.at(-1).text,/12:00/);
  b.db.close();
});
test("only mark an acknowledged notification and remove a blocked bot",async()=>{
  const d=database(":memory:");d.subscribe(123,"UTC",0);
  let mode=500;
  const bot=createBot({db:d,clock:()=>start,config:{},api:async()=>{if(mode)throw Object.assign(Error(),{status:mode});}});
  const send=()=>bot.broadcast({health:{ok:"ok"},events:[base]});
  await send();assert.deepEqual(d.get(123).seen,[]);
  mode=0;await send();assert.equal(d.get(123).seen.length,1);
  mode=403;await bot.broadcast({health:{ok:"ok"},events:[{...base,end:base.end+60000}]});
  assert.equal(d.get(123),undefined);d.close();
});
test("Telegram client verifies credentials, never changes an existing webhook or logs a token",async t=>{
  const transport=global.fetch;
  t.after(()=>{global.fetch=transport;});
  const calls=[];
  global.fetch=async (url,opts)=>{
    const method=url.split("/").pop();
    calls.push(method);assert.equal(opts.redirect,"error");
    return {json:async()=>({ok:true,result:method==="getMe"?{id:1,is_bot:true}:{url:"https://example.org/hook"}})};
  };
  await assert.rejects(verify(telegram("FAKE_TEST_VALUE")),err=>err.status==="webhook");
  assert.deepEqual(calls,["getMe","getWebhookInfo"]);
  global.fetch=async url=>{throw Error(url);};
  await assert.rejects(telegram("FAKE_TEST_VALUE")("getMe"),err=>!err.message.includes("FAKE_TEST_VALUE"));
});
test("all subscriptions share the same feed poll",async t=>{
  const transport=global.fetch;t.after(()=>{global.fetch=transport;});
  let requests=0;
  global.fetch=async()=>{requests++;return new Response(JSON.stringify({ok:true,data:{items:[]}}));};
  const result=await trackers();
  assert.equal(requests,3);
  assert.equal(result.health["Did Codex Reset"],"ok");
});
