// Copyright (C) 2026 taysunov
// SPDX-License-Identifier: GPL-3.0-only
"use strict";
const core = require("../core");
const leads = [0,15,30,60];
const samples=["Europe/Moscow","Asia/Yekaterinburg","Asia/Almaty","Europe/Berlin","Asia/Tbilisi","Asia/Dubai","America/Los_Angeles","UTC"];
function zoneName(value) {
  if(typeof value!=="string" || value.length>42 || !/^[A-Za-z][A-Za-z0-9_+/-]*$/.test(value) || value==="local") return null;
  try {return new Intl.DateTimeFormat("en",{timeZone:value}).resolvedOptions().timeZone;}
  catch {return null;}
}
function publicLink(username,zone) {
  if(!/^[a-z0-9_]{2,29}bot$/i.test(username)) throw Error("Проверьте имя Telegram-бота.");
  const city=zoneName(zone==="local" ? Intl.DateTimeFormat().resolvedOptions().timeZone : zone);
  if(zone && !city) throw Error("Неизвестный часовой пояс");
  return "https://t.me/"+username+(city?"?start=z_"+Buffer.from(city).toString("base64url"):"");
}
function fromLink(payload) {
  if(!/^z_[A-Za-z0-9_-]{2,60}$/.test(payload)) return null;
  return zoneName(Buffer.from(payload.slice(2),"base64url").toString("utf8"));
}
const button=(text,callback_data)=>({text,callback_data});
const view=(text,rows=[])=>({text,...(rows.length?{reply_markup:{inline_keyboard:rows}}:{})});
function zones() {
  const keys=samples.map(z=>button(z.split("/").pop().replaceAll("_"," "),"z:"+z));
  const rows=[];
  while(keys.length) rows.push(keys.splice(0,2));
  return view("Выберите часовой пояс. Для другого города напишите, например, /zone Asia/Tokyo. Часовой пояс телефона в Telegram мне не виден.",rows);
}
function confirmZone(zone,now) {
  return view("Сейчас "+core.localTime(now,zone)+" · "+zone+". Время верное?",
    [[button("Да, верно","lead:"+zone)],[button("Сменить часовой пояс","zones")]]);
}
function leadMenu(zone) {
  return view("Анонсы и уточнения придут сразу после обнаружения. Если известны дата и время, когда напомнить ещё раз?\n\nНажимая кнопку, вы подписываетесь. Бот сохранит ID чата, настройки и историю доставленных оповещений для защиты от повторов. /stop удалит подписку и эти данные.",
    [[button("Только анонс и уточнения","save:0:"+zone)],
     [15,30,60].map(n=>button("За "+n+" мин","save:"+n+":"+zone)),
     [button("Отмена","cancel")]]);
}
function showEvent(e,cfg,title) {
  const links=[{text:"Публикация",url:e.url}];
  if(core.exact(e)) links.push({text:"Google Календарь",url:core.calendarLink(e)});
  return view(title+"\n"+core.describe(e,cfg)+"\n@"+e.author+" · "+e.source,[links]);
}
function description(cfg,now) {
  return cfg.zone+" · "+core.localTime(now,cfg.zone)+"\n"+(cfg.lead?
    "Анонс сразу и повтор за "+cfg.lead+" мин, если известны дата и время.":"Только анонсы и уточнения.");
}
function createBot({db,api,config,clock=Date.now}) {
  const invited=new Map();
  let snapshot=null;
  const validSnapshot=()=>snapshot && clock()-snapshot.at<=10*60000 && Object.values(snapshot.health).some(x=>x==="ok");
  async function send(id,payload) {
    return api("sendMessage",{chat_id:id,link_preview_options:{is_disabled:true},...payload});
  }
  async function announce(id,subscriber) {
    if(!subscriber || !validSnapshot()) return;
    const batch=core.plan(snapshot.events,subscriber.seen,subscriber,clock());
    for(const n of batch.pending) {
      // Delivery and /stop share the same subscriber object. Never resume a cancelled stream.
      if(db.get(id)?.revision!==subscriber.revision || n.event.end<=clock()) break;
      await send(id,showEvent(n.event,subscriber,n.title));
      subscriber.seen=core.accept(subscriber.seen,n).slice(-32);
      db.mark(id,subscriber);
    }
  }
  async function handle(u) {
    const cb=u.callback_query, msg=cb?cb.message:u.message;
    const from=cb?cb.from:msg?.from;
    const id=msg?.chat?.id;
    if(msg?.chat?.type!=="private" || !Number.isSafeInteger(id) || id<=0 || id!==from?.id || from.is_bot) return;
    const now=clock();
    const [cmd,arg]=(cb?"":String(msg.text||"")).trim().split(/\s+/,2);
    const action=cb?.data||"";
    const sub=db.get(id);
    if(cb) await api("answerCallbackQuery",{callback_query_id:cb.id}).catch(()=>{});
    if(cmd==="/stop") {
      invited.delete(id);
      db.remove(id);
      return send(id,view("Уведомления отключены. Подписка и настройки удалены."));
    }
    if(config.invite && !sub) {
      if(cmd==="/start" && arg===config.invite) invited.set(id,now+15*60000);
      if(!(invited.get(id)>now)) return send(id,view("Это закрытый бот. Откройте личную ссылку, полученную при настройке."));
    }
    if(cmd==="/start" || cmd==="/settings") {
      const zone=fromLink(arg)||sub?.zone;
      return send(id,zone?confirmZone(zone,now):zones());
    }
    if(cmd==="/zone" || action.startsWith("z:")) {
      const z=zoneName(cmd==="/zone"?arg:action.slice(2));
      return send(id,z?confirmZone(z,now):zones());
    }
    if(action==="zones") return send(id,zones());
    if(action==="cancel") return send(id,view("Настройки не изменены."));
    if(action.startsWith("lead:")) {
      const z=zoneName(action.slice(5));
      return send(id,z?leadMenu(z):zones());
    }
    if(action.startsWith("save:")) {
      const [,n,place]=action.split(":");
      const zone=zoneName(place), lead=Number(n);
      if(!zone || !leads.includes(lead)) return send(id,zones());
      db.subscribe(id,zone,lead);
      invited.delete(id);
      const current=db.get(id);
      await send(id,view("Уведомления включены.\n"+description(current,now)+"\n\n/status — проверить анонсы\n/settings — изменить настройки\n/stop — отписаться"));
      return announce(id,current);
    }
    if(cmd==="/status" && sub) {
      const state=!validSnapshot()?"Нет свежих данных. Попробуйте позже.":snapshot.events.length?"Активных анонсов — "+snapshot.events.length:"В доступных лентах нет активных анонсов.";
      await send(id,view(description(sub,now)+"\n"+state));
      if(validSnapshot()) for(const e of snapshot.events) await send(id,showEvent(e,sub,"Анонс Codex"));
      return;
    }
    return send(id,view("Внеплановые сбросы Codex. Независимый бот. Проверка лент каждые 5 минут.\n/start — выбрать время и подписаться\n/settings — изменить настройки\n/status — текущие анонсы\n/stop — удалить подписку"));
  }
  async function broadcast(data) {
    snapshot={...data,at:clock()};
    if(!validSnapshot()) return;
    for(const id of db.ids()) {
      try { await announce(id,db.get(id)); }
      catch(e) { if(e.status===403) db.remove(id); else console.error("Доставка отложена",e.status||"network"); }
    }
  }
  return {handle,broadcast};
}
module.exports={createBot,publicLink,zoneName};
if(require.main===module) {
  const path=require("node:path"),fs=require("node:fs");
  const file=path.resolve(__dirname,"../../shared-bot.json");
  if(!fs.existsSync(file)) {console.log("Общий бот в этой сборке не подключён.");}
  else {const {username}=JSON.parse(fs.readFileSync(file,"utf8"));console.log(publicLink(username,process.argv[2]));}
}
