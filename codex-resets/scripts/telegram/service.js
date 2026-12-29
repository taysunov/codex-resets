// Copyright (C) 2026 taysunov
// SPDX-License-Identifier: GPL-3.0-only
"use strict";
const fs = require("node:fs");
const {DatabaseSync} = require("node:sqlite");
const {randomUUID,randomBytes} = require("node:crypto");
const {setTimeout:pause} = require("node:timers/promises");
const core = require("../core");
const version = fs.readFileSync(require("node:path").join(__dirname,"../../VERSION"),"utf8").trim();
const {createBot,publicLink} = require("./dialog");
const configPath="/config/telegram.json";
function database(file) {
  const db=new DatabaseSync(file);
  db.exec("PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS subs (id INTEGER PRIMARY KEY, zone TEXT, lead INTEGER, revision TEXT, seen TEXT); CREATE TABLE IF NOT EXISTS position(offset INTEGER)");
  const query=(sql)=>db.prepare(sql);
  return {
    get(id) {
      const row=query("SELECT zone,lead,revision,seen FROM subs WHERE id=?").get(id);
      return row && {...row,seen:JSON.parse(row.seen)};
    },
    subscribe(id,zone,lead) {
      query("INSERT INTO subs VALUES (?,?,?,?, '[]') ON CONFLICT(id) DO UPDATE SET zone=excluded.zone,lead=excluded.lead,revision=excluded.revision").run(id,zone,lead,randomUUID());
    },
    mark(id,sub) { query("UPDATE subs SET seen=? WHERE id=? AND revision=?").run(JSON.stringify(sub.seen),id,sub.revision); },
    ids() {return query("SELECT id FROM subs").all().map(row=>row.id);},
    remove(id) {query("DELETE FROM subs WHERE id=?").run(id);},
    offset() {return query("SELECT offset FROM position").get()?.offset;},
    advance(offset) {query("INSERT OR REPLACE INTO position(rowid,offset) VALUES(1,?)").run(offset);},
    close() {db.close();}
  };
}
async function trackers() {
  const raw={};
  await Promise.all(Object.entries(core.feeds).map(async ([name,url])=>{
    try {
      const r=await fetch(url,{headers:{"user-agent":"CodexResetAlerts/"+version},redirect:"error",signal:AbortSignal.timeout(18000)});
      if(!r.ok) return;
      const chunks=[]; let bytes=0;
      for await(const part of r.body) {
        bytes+=part.length;
        if(bytes>524288) return;
        chunks.push(part);
      }
      raw[name]=JSON.parse(Buffer.concat(chunks).toString());
    } catch { /* One failed source does not suppress the rest. */ }
  }));
  return core.timeline(raw,Date.now());
}
function telegram(token) {
  let nextSend=0;
  return async function api(method,body={}) {
    if(method==="sendMessage") {
      const start=Math.max(Date.now(),nextSend);
      nextSend=start+65;
      if(start>Date.now()) await pause(start-Date.now());
    }
    let result;
    try {
      const response=await fetch("https://api.telegram.org/bot"+token+"/"+method,{
        method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body),
        redirect:"error",signal:AbortSignal.timeout(method==="getUpdates"?40000:15000)});
      result=await response.json();
    } catch {throw Error("Telegram недоступен");}
    if(!result.ok) {
      const retry=Number(result.parameters?.retry_after)||0;
      if(retry>0) nextSend=Date.now()+retry*1000;
      throw Object.assign(Error("Telegram API"),{status:result.error_code,retry});
    }
    return result.result;
  };
}
async function verify(api) {
  const user=await api("getMe");
  if(!user?.is_bot || !Number.isSafeInteger(user.id)) throw Error("Бот не найден");
  if((await api("getWebhookInfo")).url) throw Object.assign(Error("Webhook"),{status:"webhook"});
  return user;
}
async function setup(mode) {
  if(!["shared","private"].includes(mode)) throw Error("Выберите режим запуска.");
  const parts=[];
  for await (const data of process.stdin) parts.push(data);
  const token=Buffer.concat(parts).toString().trim();
  if(!/^\d+:[A-Za-z0-9_-]{20,}$/.test(token)) throw Object.assign(Error("token"),{status:401});
  const me=await verify(telegram(token));
  const invite=mode==="private"?"p_"+randomBytes(18).toString("base64url"):null;
  const config={token,invite,botId:me.id,username:me.username};
  fs.writeFileSync(configPath+".next",JSON.stringify(config),{mode:0o600});
  fs.renameSync(configPath+".next",configPath);
  console.log(publicLink(me.username)+(invite?"?start="+invite:""));
}
function config() {
  if(!fs.existsSync(configPath)) throw Object.assign(Error("config"),{status:"setup"});
  return JSON.parse(fs.readFileSync(configPath,"utf8"));
}
async function serve(cfg) {
  const api=telegram(cfg.token);
  const me=await verify(api);
  if(cfg.botId!==me.id) throw Error("ID");
  const db=database("/state/"+me.id+(cfg.invite?".private":".shared")+".sqlite");
  const bot=createBot({db,api,config:cfg});
  console.log("Бот готов",me.username,cfg.invite?"по приглашению":"открытая подписка");
  let stopping=false;
  process.once("SIGTERM",()=>{stopping=true;});
  let busy=false;
  async function tick() {
    if(busy||stopping) return;
    busy=true;
    try {
      const data=await trackers();
      console.log(new Date().toISOString(),"Доступно лент",Object.values(data.health).filter(x=>x==="ok").length,"Анонсов",data.events.length);
      await bot.broadcast(data);
    } finally {busy=false;}
  }
  await tick();
  const timer=setInterval(()=>tick().catch(()=>console.error("Ошибка фоновой проверки")),300000);
  while(!stopping) {
    try {
      const updates=await api("getUpdates",{offset:db.offset(),timeout:25,limit:30,allowed_updates:["message","callback_query"]});
      for(const u of updates) {
        try { await bot.handle(u); }
        catch(e) {
          if(e.status===403) {
            const id=u.message?.chat?.id||u.callback_query?.message?.chat?.id;
            if(id>0) db.remove(id);
          }
          console.error("Не удалось ответить",e.status||"network");
        }
        db.advance(u.update_id+1);
      }
    } catch(e) {
      if([401,409].includes(e.status)) {clearInterval(timer); throw e;}
      console.error("Повтор подключения к Telegram",e.status||"network");
      await pause(Math.max(5,e.retry||0)*1000);
    }
  }
  clearInterval(timer);
  while(busy) await pause(200);
  db.close();
}
async function main(mode,option) {
  process.umask(0o077);
  if(mode==="setup") return setup(option);
  if(mode==="check") {
    const data=await trackers();
    console.log(JSON.stringify({health:data.health,events:data.events.map(e=>({link:e.url,precision:e.precision}))},null,2));
    if(!Object.values(data.health).some(x=>x==="ok")) process.exitCode=2;
    return;
  }
  const cfg=config();
  if(mode==="serve") return serve(cfg);
  if(mode==="public") {
    if(cfg.invite) throw Object.assign(Error("Private bot"),{status:"private"});
    console.log(JSON.stringify({username:cfg.username}));
    return;
  }
  throw Error("command");
}
module.exports={database,trackers,telegram,verify,serve};
if(require.main===module) main(...process.argv.slice(2)).catch(err=>{
  const details={401:"Проверьте токен в BotFather.",409:"Другой процесс уже получает обновления этого бота.",
    webhook:"У бота уже настроен webhook. Используйте отдельного бота.",setup:"Сначала запустите setup-bot.command.",
    private:"Бот доступен только по приглашению."};
  console.error(details[err.status] || "Запуск не удался. Проверьте сеть и доступ к томам Docker.");
  process.exitCode=1;
});
