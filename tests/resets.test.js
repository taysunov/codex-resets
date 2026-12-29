// Copyright (C) 2026 taysunov
// SPDX-License-Identifier: GPL-3.0-only
"use strict";
const assert=require("node:assert/strict"), test=require("node:test");
const path=require("node:path"), fs=require("node:fs"), vm=require("node:vm");
const core=require("../codex-resets/scripts/core.js");
const desktop=require("../codex-resets/scripts/desktop.js");
const now=Date.parse("2026-12-29T10:00:00Z");
const horizon=now+3600000, date=ms=>new Date(ms).toISOString();
const cfg=core.configure("Europe/Moscow",30,now);
const [did,gpt,orbit]=Object.keys(core.feeds);
const id="2137714741552595054",url="https://x.com/thsottiaux/status/"+id;
const base={kind:"reset_scheduled",id,signalId:"signal",source:{url},resetType:"global",
  scheduleState:"pending",scheduleBasis:"explicit",scheduleTimingSource:"explicit",
  schedulePrecision:"datetime",scheduleConstraint:"deadline",effectiveAt:date(horizon),announcedAt:date(now-100000)};
const dateOnly={...base,schedulePrecision:"date",scheduleConstraint:null,
  scheduleWindow:{startAt:"2026-12-29T08:00:00Z",endAt:"2026-12-30T08:00:00Z"}};
const raw=event=>({[did]:{ok:true,data:{items:[event]}}});
const forecast={data:{checked_at:date(now),scheduled_reset:null,active_watch:{expires_at:date(horizon)},forecast:{by:date(horizon)}}};
const pending={...forecast,data:{...forecast.data,scheduled_reset:{tweet_url:url,
  scheduled_for:date(horizon),observed_at:date(now-100000),text:"by 3am PST",status:"pending"}}};
const fyi={source_healthy:true,source_checked_at:date(now),event:{type:"reset",state:"scheduled",notification_eligible:true,
  root_id:id,event_id:id,source_urls:[url],published_at:date(now-100000),window_end:date(horizon),
  time_kind:"deadline",original_text:"Reset by 3am PST"}};
const events=data=>core.timeline(data,now).events;
const first=(e,mem=[],at=now,options=cfg)=>core.plan(e,mem,options,at).pending;
test("require settings and support local time",()=>{
  assert.throws(()=>core.configure("",0,now));
  assert.throws(()=>core.configure("unknown_zone",10,now));
  assert.throws(()=>core.configure("Europe/Moscow",undefined,now));
  assert.match(core.deviceTime(now),/UTC/);
  assert.equal(core.localTime(now,"America/Los_Angeles"),"29.12 02:00");
  assert.equal(core.localTime(Date.parse("2026-07-01T10:00:00Z"),"America/Los_Angeles"),"01.07 03:00");
});
test("date is a window, never a clock or calendar event",()=>{
  const [e]=events(raw(dateOnly));
  assert.match(core.describe(e,cfg),/29.12 11:00 – 30.12 11:00/);
  assert.equal(core.calendarLink(e),"");
  assert.equal(first([e])[0].reason,"new");
  assert.equal(first([e],[],e.end).length,0);
});
for (const lead of [15,30,60]) {
  test(lead+" min: no countdown to a date boundary, one reminder after a time is announced",()=>{
    const options={...cfg,lead};
    const day=events(raw(dateOnly));
    const announcement=first(day,[],now,options)[0];
    let seen=core.accept([],announcement);
    assert.equal(first(day,seen,day[0].end-lead*60000,options).length,0);
    const at=now+3*3600000;
    const clock=events(raw({...base,effectiveAt:date(at)}));
    const update=first(clock,seen,now,options)[0];
    assert.equal(update.reason,"update");
    seen=core.accept(seen,update);
    assert.equal(first(clock,seen,at-lead*60000-1,options).length,0);
    const reminder=first(clock,seen,at-lead*60000,options)[0];
    assert.equal(reminder.reason,"reminder");
    assert.equal(first(clock,core.accept(seen,reminder),at-1,options).length,0);
  });
}
test("trackers cannot promote a day to a clock using a default timestamp",()=>{
  const text="We will reset again tomorrow";
  const timestamp=dateOnly.scheduleWindow.endAt;
  const g={data:{...pending.data,scheduled_reset:{...pending.data.scheduled_reset,text,scheduled_for:timestamp}}};
  const o={...fyi,event:{...fyi.event,original_text:"By EOD tomorrow",window_end:timestamp}};
  for (const replies of [{[gpt]:g},{[orbit]:o},{...raw(dateOnly),[gpt]:g,[orbit]:o},
     raw({...base,text,effectiveAt:timestamp})]) {
    const list=events(replies);
    assert.equal(list.length,1);
    assert.equal(core.exact(list[0]),false);
    assert.equal(core.calendarLink(list[0]),"");
    const mem=core.accept([],first(list)[0]);
    assert.equal(first(list,mem,list[0].end-1000).length,0);
  }
});
test("three copies are one notice, time shift gets exactly one update",()=>{
  const items=events({...raw(base),[gpt]:pending,[orbit]:fyi});
  assert.equal(items.length,1);
  const [note]=first(items);
  assert.match(note.body,/До 29.12 14:00/);
  assert.match(core.calendarLink(note.event),/20261229T110000Z/);
  const mem=core.accept([],note);
  assert.equal(first(items,mem).length,0);
  assert.equal(first(events(raw({...base,effectiveAt:date(horizon+10000)})),mem)[0].reason,"update");
  assert.equal(first(items,mem,now+31*60000)[0].reason,"reminder");
  assert.equal(first(items,mem,now+31*60000,{...cfg,lead:0}).length,0);
});
test("unknown time -> date -> deadline, no reminder on every poll",()=>{
  const vague=events(raw({...base,effectiveAt:null}));
  assert.match(core.describe(vague[0],cfg),/Пост/);
  let mem=core.accept([],first(vague)[0]);
  const dateNote=first(events(raw(dateOnly)),mem)[0];
  assert.equal(dateNote.reason,"update");
  mem=core.accept(mem,dateNote);
  const next=first(events(raw(base)),mem)[0];
  assert.equal(next.reason,"update");
  mem=core.accept(mem,next);
  assert.equal(first(events(raw(dateOnly)),mem).length,0);
});
test("skip predictions, old posts, cancelled, fulfilled, stale and invalid responses",()=>{
  assert.equal(events({[gpt]:forecast}).length,0);
  for (const delta of [{kind:"reset_completed"},{scheduleState:"fulfilled"},{scheduleState:"elapsed"},
    {scheduleBasis:"contextual_inference"},{effectiveAt:date(now-1)},{source:{url:"https://x.com.attacker.invalid/a/status/"+id}}]) {
    assert.equal(events(raw({...base,...delta})).length,0);
  }
  assert.equal(events({...raw(base),[orbit]:{...fyi,event:{...fyi.event,state:"cancelled"}}}).length,0);
  assert.equal(events({[orbit]:{...fyi,source_checked_at:date(now-2000000)}}).length,0);
  assert.equal(events({[gpt]:pending,[did]:{ok:false}}).length,1);
  assert.equal(events({[orbit]:{...fyi,event:{...fyi.event,notification_eligible:false}}}).length,0);
});
test("conflicting deadlines produce no calendar entry",()=>{
  const [e]=events({...raw(base),[orbit]:{...fyi,event:{...fyi.event,window_end:date(horizon+10000)}}});
  assert.equal(e.precision,"conflict");
  assert.equal(core.calendarLink(e),"");
});
test("launchd quotes paths, task delay is 300s",()=>{
  const xml=desktop.plist("/a node","/А & Б/desktop.js");
  assert.ok(xml.includes("/А &amp; Б/desktop.js"));
  assert.match(xml,/<integer>300<\/integer>/);
});
test("cloud delivery: filter repeats, create and adjust only one calendar entry",()=>{
  const records={zone:cfg.zone,lead:"30",telegram:"yes",calendar:"yes",resetCalendar:"fake"};
  let create=0,send=0,changed=0,reminded=0,cleared=0;
  let source=dateOnly;
  const entry={getId:()=>"e",setTime(){changed++;return this;},setTitle(){return this;},setDescription(){return this;},
    removeAllReminders(){cleared++;return this;},addPopupReminder(n){assert.equal(n,30); reminded++;return this;}};
  const mocks={Date:class extends Date {static now(){return now;}},
    CalendarApp:{getCalendarById:()=>({getEventById:()=>entry,createEvent:()=>{create++; return entry;}})},
    PropertiesService:{getUserProperties:()=>({getProperty:k=>records[k]??null,setProperty:(k,v)=>records[k]=v}),
      getScriptProperties:()=>({getProperty:k=>k==="CHAT_ID"?"12345":"1:"+"x".repeat(20)})},
    LockService:{getUserLock:()=>({tryLock:()=>true,releaseLock(){}})},
    UrlFetchApp:{fetch:(u,opts)=>{
      if(u.startsWith("https://api.telegram.org/")) {send++;assert.ok(JSON.parse(opts.payload).text.includes("@thsottiaux"));}
      return {getResponseCode:()=>200,getContentText:()=>JSON.stringify(u===core.feeds[did]?raw(source)[did]:{ok:true})};
    }}};
  const code=["core.js","cloud.gs"].map(f=>fs.readFileSync(path.resolve(__dirname,"../codex-resets/scripts",f),"utf8")).join("\n");
  vm.runInNewContext(code,mocks);
  mocks.checkResets(); mocks.checkResets();
  assert.equal(send,1); assert.equal(create,0);
  source=base;
  mocks.checkResets(); mocks.checkResets();
  assert.equal(send,2); assert.equal(create,1);
  source={...base,effectiveAt:date(horizon+3600000)};
  mocks.checkResets(); mocks.checkResets();
  assert.equal(send,3); assert.equal(create,1); assert.equal(changed,1); assert.equal(reminded,2);
  source=dateOnly;
  mocks.checkResets(); mocks.checkResets();
  assert.equal(cleared,3); assert.equal(reminded,2); assert.equal(create,1);
  assert.equal(JSON.parse(records["seen-calendar"])[0].inactive,true);
});
