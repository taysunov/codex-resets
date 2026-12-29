// Copyright (C) 2026 taysunov
// SPDX-License-Identifier: GPL-3.0-only
// Preloaded in disposable integration containers only. Never forwards any request.
"use strict";
const assert=require("node:assert/strict");
const phase=process.env.MOCK_PHASE;
const messages=[];
const calls=[];
const first={chat:{type:"private",id:123},from:{id:123}};
const user=(update_id,text)=>({update_id,message:{...first,text}});
const tap=(update_id,data)=>({update_id,callback_query:{id:"q"+update_id,from:first.from,message:{chat:first.chat},data}});
let trace=0;
global.fetch=async (url,options)=>{
  if(!url.startsWith("https://api.telegram.org/")) {
    if(url.includes("didcodexreset.com")) {
      const now=Date.now();
      return Response.json({ok:true,data:{items:[{kind:"reset_scheduled",id:"2137714741552595054",
        source:{url:"https://x.com/thsottiaux/status/2137714741552595054"},resetType:"global",
        scheduleBasis:"explicit",scheduleTimingSource:"explicit",schedulePrecision:"date",
        scheduleState:"pending",announcedAt:new Date(now-7200000).toISOString(),
        scheduleWindow:{startAt:new Date(now-3600000).toISOString(),endAt:new Date(Math.ceil(now/86400000)*86400000+86400000).toISOString()}}]}});
    }
    return Response.json({});
  }
  const method=url.split("/").pop();
  calls.push(method);
  const data=JSON.parse(options.body);
  let result=true;
  if(method==="getMe") result={id:999,is_bot:true,username:"LocalTestBot"};
  if(method==="getWebhookInfo") result={url:""};
  if(method==="getUpdates") {
    if(trace++>0) {
      process.emit("SIGTERM");
      result=[];
    } else if(phase==="join") {
      assert.equal(data.offset,undefined);
      result=[user(100,"/start"),tap(101,"z:Europe/Moscow"),tap(102,"lead:Europe/Moscow"),tap(103,"save:30:Europe/Moscow")];
    } else {
      assert.equal(data.offset,104);
      result=[user(104,"/status"),user(105,"/stop")];
    }
  }
  if(method==="sendMessage") messages.push(data.text);
  return Response.json({ok:true,result});
};
process.on("beforeExit",()=>{
  if(phase==="join" || phase==="restart") {
    const {DatabaseSync}=require("node:sqlite");
    const db=new DatabaseSync("/state/999.shared.sqlite",{readOnly:true});
    const rows=db.prepare("SELECT lead,zone FROM subs").all();
    assert.equal(rows.length,phase==="join"?1:0);
    if(phase==="join") {
      assert.equal(rows[0].lead,30);
      assert.equal(rows[0].zone,"Europe/Moscow");
      assert.ok(messages.some(text=>text.includes("включены")));
    } else {
      assert.ok(messages[0].includes("Активных анонсов"));
      assert.ok(messages.at(-1).includes("отключены"));
    }
    assert.equal(messages.filter(x=>x.includes("Час не указан")).length,1);
    db.close();
  }
  if(phase==="setup") assert.deepEqual(calls,["getMe","getWebhookInfo"]);
  console.log("OK",phase,messages.length,"simulated responses");
});
