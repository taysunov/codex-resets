// Copyright (C) 2026 taysunov
// SPDX-License-Identifier: GPL-3.0-only
// Append to core.js for a standalone, PRIVATE Google Apps Script project.
// Read setup in notifications.md. No token belongs in this file or in chat.
function cloudSettings_() {
  const prop = PropertiesService.getUserProperties();
  const zone = prop.getProperty("zone");
  const lead = prop.getProperty("lead");
  if (!zone || zone === "local" || lead === null) throw Error("Сначала запустите настройку configureCloud.");
  const cfg = configure(zone,Number(lead),Date.now());
  const secrets = PropertiesService.getScriptProperties();
  cfg.calendar = prop.getProperty("calendar") === "yes";
  cfg.telegram = prop.getProperty("telegram") === "yes";
  if (cfg.telegram) {
    cfg.token = secrets.getProperty("BOT_TOKEN");
    cfg.chat = secrets.getProperty("CHAT_ID");
    if (!/^\d+:[\w-]{15,}$/.test(cfg.token || "") || !/^[1-9]\d+$/.test(cfg.chat || ""))
      throw Error("Укажите BOT_TOKEN и CHAT_ID личного диалога в свойствах закрытого проекта.");
  }
  if (!cfg.calendar && !cfg.telegram) throw Error("Выберите хотя бы один канал.");
  if (cfg.calendar && cfg.lead > 0 && cfg.lead < 5) throw Error("Для календаря выберите 0 или минимум 5 минут.");
  return cfg;
}
function configureCloud() {
  // Replace placeholders only after the user has chosen both time settings.
  const userZone = "";       // IANA city, e.g. Europe/Moscow
  const minutesBefore = null; // 0 for instant alerts only, 5 to 1440 for an extra reminder
  const useCalendar = false;
  const useTelegram = false;
  if (!userZone || minutesBefore === null || (!useCalendar && !useTelegram))
    throw Error("Выберите часовой пояс, время напоминания и каналы в configureCloud.");
  configure(userZone,minutesBefore,Date.now());
  PropertiesService.getUserProperties().setProperties({
    zone:userZone,lead:String(minutesBefore),calendar:useCalendar?"yes":"no",telegram:useTelegram?"yes":"no"
  });
  const cfg = cloudSettings_();
  if (cfg.calendar) calendar_(cfg);
  stopCloud();
  ScriptApp.newTrigger("checkResets").timeBased().everyMinutes(5).create();
  checkResets();
}
function stopCloud() {
  for (const trigger of ScriptApp.getProjectTriggers()) {
    if (trigger.getHandlerFunction() === "checkResets") ScriptApp.deleteTrigger(trigger);
  }
}
function calendar_(cfg) {
  const p = PropertiesService.getUserProperties(), id = p.getProperty("resetCalendar");
  if (id) {
    const cal = CalendarApp.getCalendarById(id);
    if (!cal) throw Error("Проверьте доступ к календарю Codex Reset Alerts.");
    return cal;
  }
  const cal = CalendarApp.createCalendar("Codex Reset Alerts",{timeZone:cfg.zone});
  p.setProperty("resetCalendar",cal.getId());
  return cal;
}
function calendarNotice_(n,cfg,old,now) {
  if (!exact(n.event)) return;
  const e=n.event, cal=calendar_(cfg), at=new Date(e.end), until=new Date(e.end+10*MINUTE);
  const title=(e.kind==="banked"?"Codex · выдача сброса":"Codex · сброс лимитов")+
      (e.precision==="by"?" (крайний срок)":"");
  const body=n.body+"\n"+e.source+" · "+e.url;
  let entry=old && old.calendarId ? cal.getEventById(old.calendarId) : null;
  if (!entry) {
    entry=cal.createEvent(title,at,until,{description:body});
  } else {
    entry.setTitle(title).setTime(at,until).setDescription(body);
  }
  entry.removeAllReminders();
  const lead=Math.min(cfg.lead,Math.floor((e.end-now)/MINUTE)-1);
  if (lead>=5) entry.addPopupReminder(lead);
  n.next.calendarId=entry.getId();
}
function telegramNotice_(n,cfg) {
  const e=n.event;
  const buttons=[{text:"Публикация",url:e.url}];
  if (!cfg.calendar && exact(e)) buttons.push({text:"Google Календарь",url:calendarLink(e)});
  const payload = {chat_id:cfg.chat,text:n.title+"\n"+n.body+"\n@"+e.author+" · "+e.source,
    link_preview_options:{is_disabled:true},reply_markup:{inline_keyboard:[buttons]}};
  // Never log a request URL or exception containing the bot token.
  try {
    const r=UrlFetchApp.fetch("https://api.telegram.org/bot"+cfg.token+"/sendMessage",{
      method:"post",contentType:"application/json",payload:JSON.stringify(payload),
      muteHttpExceptions:true,followRedirects:false});
    if (r.getResponseCode()===200 && JSON.parse(r.getContentText()).ok===true) return;
  } catch (_) {}
  throw Error("Telegram не подтвердил отправку. Проверьте личный чат и настройки бота.");
}
function cloudResponses_() {
  const answers={};
  for (const name of Object.keys(feeds)) {
    try {
      const r=UrlFetchApp.fetch(feeds[name],{followRedirects:false,muteHttpExceptions:true});
      if (r.getResponseCode()===200) answers[name]=JSON.parse(r.getContentText());
    } catch (_) {} // One failing tracker must not silence the other two.
  }
  return answers;
}
function checkResets() {
  const lock=LockService.getUserLock();
  if (!lock.tryLock(1000)) return;
  try {
    const cfg=cloudSettings_(), prop=PropertiesService.getUserProperties();
    const raw=cloudResponses_(), now=Date.now(), result=timeline(raw,now);
    prop.setProperty("health",JSON.stringify({checkedAt:new Date(now),feeds:result.health}));
    if (!Object.values(result.health).some(x=>x==="ok")) return;
    const failures=[];
    for (const channel of ["calendar","telegram"]) {
      if (!cfg[channel]) continue;
      const key="seen-"+channel, saved=JSON.parse(prop.getProperty(key)||"[]");
      const batch=plan(result.events,saved,cfg,now);
      let seen=batch.kept;
      if (channel==="calendar") {
        for (const old of seen) {
          if (!old.calendarId || old.end<=now || old.inactive) continue;
          const withdrawn=result.events.some(e=>same(old,e) && !exact(e) &&
            (e.precision==="conflict" || e.published>old.published ||
             (e.source===old.source && e.published===old.published)));
          if (!old.ids.some(id=>result.closed.includes(id)) && !withdrawn) continue;
          try {
            const item=calendar_(cfg).getEventById(old.calendarId);
            if (item) item.removeAllReminders().setTitle("Codex · срок больше не актуален");
            old.inactive=true;
            old.precision="unknown";
          } catch (_) { failures.push(channel); }
        }
        prop.setProperty(key,JSON.stringify(seen));
      }
      for (const n of batch.pending) {
        try {
          if (channel==="calendar") {
            if (n.reason==="reminder" || !exact(n.event)) continue;
            calendarNotice_(n,cfg,seen.find(r=>same(r,n.event)),now);
            n.next.reminded=true; // Google Calendar delivers its own alert.
          } else telegramNotice_(n,cfg);
          seen=accept(seen,n).slice(-15);
          prop.setProperty(key,JSON.stringify(seen));
        } catch (_) { failures.push(channel); }
      }
    }
    if(failures.length) throw Error("Проверьте канал уведомлений: "+failures.join(", "));
  } finally {lock.releaseLock();}
}
function showPrivateChatIds() {
  const token=PropertiesService.getScriptProperties().getProperty("BOT_TOKEN");
  if (!/^\d+:[\w-]{15,}$/.test(token || "")) throw Error("Проверьте BOT_TOKEN.");
  let replies;
  try {
    const response=UrlFetchApp.fetch("https://api.telegram.org/bot"+token+"/getUpdates",{
      muteHttpExceptions:true,followRedirects:false});
    replies=JSON.parse(response.getContentText()).result;
  } catch (_) {}
  if (!Array.isArray(replies)) throw Error("Не удалось прочитать список. Проверьте токен и отсутствие вебхука.");
  const privateStarts = new Map();
  for(const item of replies) {
    const m=item.message;
    if(m && m.chat.type==="private" && m.text==="/start") privateStarts.set(m.chat.id,m.chat.username||"без имени");
  }
  if (!privateStarts.size) console.log("Отправьте /start боту в личном чате.");
  for(const [id,user] of privateStarts) console.log(user,String(id));
}
