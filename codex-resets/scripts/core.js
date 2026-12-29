// Copyright (C) 2026 taysunov
// SPDX-License-Identifier: GPL-3.0-only
// Shared by Node and Apps Script. No network calls, credentials or model calls.
const MINUTE = 60000, DAY = 86400000;
const feeds = {
  "Did Codex Reset": "https://didcodexreset.com/openapi/v1/records?page=1&pageSize=8",
  "GPT Resets": "https://gpt-resets.com/api/v1/status",
  "CodexReset.fyi": "https://codexreset.fyi/api/v1/latest.json"
};
function stamp(s) {
  return typeof s === "string" && /(?:Z|[+-]\d\d:\d\d)$/.test(s) ? Date.parse(s) || 0 : 0;
}
function fresh(s, now) {
  const age = now - stamp(s);
  if (age < -5*MINUTE || age > 30*MINUTE) throw Error("Данные устарели");
}
// Some trackers turn "tomorrow" or "by EOD" into a midnight timestamp.
// In feeds without an explicit date/time precision flag, check the announcement too.
function mentionsClock(text) {
  return /\b(?:(?:[01]?\d|2[0-3]):[0-5]\d(?:\s*[ap]\.?m\.?)?|(?:0?[1-9]|1[0-2])\s*[ap]\.?m\.?|noon|midnight)\b/i.test(text || "");
}
function readFeed(name, raw, now) {
  const found = [], closed = [];
  function add(url, posted, kind, when, aliases) {
    // All external fields are untrusted. Only permit canonical links to X posts.
    const m = /^https:\/\/(?:www\.)?(?:x|twitter)\.com\/(\w{1,15})\/status\/(\d{10,22})(?:[?].*)?$/.exec(url);
    const pub = stamp(posted);
    if (!m || !pub || pub > now + 5*MINUTE || !kind) return;
    const end = when.end || pub + DAY;
    if (end <= now || end <= pub || end > pub + 45*DAY || (when.start && when.start >= end)) return;
    const ids = [m[2], ...aliases.filter(x => typeof x === "string" && x.length <= 100 && x)];
    found.push({ids, source:name, published:pub, kind, start:when.start || 0, end,
      precision:when.end ? when.precision : "unknown", author:m[1],
      url:"https://x.com/"+m[1]+"/status/"+m[2]});
  }
  if (name === "Did Codex Reset") {
    if (raw.ok !== true || !Array.isArray(raw.data.items)) throw Error("Некорректный ответ");
    for (const r of raw.data.items) {
      if (r.kind === "reset_completed") {
        closed.push(...(r.relatedRecordIds || []), String(r.id).replace(/^manual:/,""));
        continue;
      }
      if (r.kind !== "reset_scheduled") continue;
      if (r.scheduleState === "fulfilled" || r.completedAt || r.rolloutAnnouncedAt) {
        closed.push(r.id,r.signalId);
        continue;
      }
      if (r.scheduleState !== "pending" || r.scheduleBasis !== "explicit") continue;
      const kind = {global:"reset",banked:"banked",global_and_banked:"both"}[r.resetType];
      let when = {};
      if (r.scheduleTimingSource === "explicit") {
        const w = r.scheduleWindow || {};
        if (r.schedulePrecision === "date" && stamp(w.startAt) && stamp(w.endAt)) {
          when = {precision:"day",start:stamp(w.startAt),end:stamp(w.endAt)};
        } else if (r.schedulePrecision === "datetime" && (!r.text || mentionsClock(r.text))) {
          when = {precision:r.scheduleConstraint === "deadline" ? "by" : "time",end:stamp(r.effectiveAt)};
        }
      }
      add((r.source||{}).url,r.announcedAt,kind,when,[r.signalId]);
    }
  } else if (name === "GPT Resets") {
    const data = raw.data;
    fresh(data.checked_at,now);
    if (!("scheduled_reset" in data)) throw Error("Нет поля scheduled_reset");
    // active_watch.expires_at and the probabilistic forecast are NOT announced times.
    const r = data.scheduled_reset;
    if (r && r.status === "pending") {
      const by = /\b(by|before|no later than)\b/i.test(r.text);
      const when = mentionsClock(r.text) && r.schedule_precision !== "date"
        ? {end:stamp(r.scheduled_for),precision:by ? "by" : "time"} : {};
      add(r.tweet_url,r.observed_at,r.reset_type === "banked" ? "banked" : "reset",when,[]);
    }
  } else if (name === "CodexReset.fyi") {
    if (!raw.source_healthy || !("event" in raw)) throw Error("Источник недоступен");
    fresh(raw.source_checked_at,now);
    const r = raw.event;
    if (r && ["cancelled","completed"].includes(r.state)) closed.push(r.root_id,r.event_id);
    if (r && r.state === "scheduled" && r.notification_eligible !== false && ["credit","reset"].includes(r.type)) {
      const start = stamp(r.window_start), end = stamp(r.window_end);
      const hasClock = r.original_text ? mentionsClock(r.original_text) :
        r.time_basis === "structured" && ["start","deadline"].includes(r.time_kind);
      let when = {};
      if (start && end && end > start) when = {precision:"window",start,end};
      else if (hasClock && r.time_kind !== "window") {
        when = {precision:end ? "by" : "time",end:end || stamp(r.expected_at) || start};
      }
      for (const link of r.source_urls || []) {
        add(link,r.published_at,r.type === "credit" ? "banked" : "reset",when,[r.root_id]);
        if (found.length) break;
      }
    }
  } else throw Error("Unknown feed");
  return {found,closed:closed.filter(Boolean)};
}
function exact(e) {
  return Number.isFinite(e.end) && (e.precision === "time" || e.precision === "by");
}
function same(a,b) {
  if (a.ids.some(x => b.ids.includes(x))) return true;
  return a.kind === b.kind && a.end === b.end && exact(a) === exact(b) && a.precision !== "unknown";
}
function timeline(responses,now) {
  const events = [], health = {}, closed = [];
  for (const name of Object.keys(feeds)) {
    try {
      if (!responses[name]) throw Error("Сеть или HTTP");
      const parsed = readFeed(name,responses[name],now);
      health[name] = "ok";
      closed.push(...parsed.closed);
      for (const event of parsed.found) {
        const other = events.find(x => same(x,event));
        if (!other) { events.push(event); continue; }
        const ids = Array.from(new Set(other.ids.concat(event.ids)));
        if (exact(other) && exact(event) && other.end !== event.end) {
          other.precision = "conflict";
          other.end = Math.max(other.end,event.end);
        } else if (other.precision !== "conflict" && (other.precision === "unknown" ||
             (!exact(other) && exact(event) && event.end >= other.start && event.end <= other.end))) {
          Object.assign(other,event);
        }
        other.ids = ids;
      }
    } catch (err) {
      health[name] = err.name === "Error" ? err.message : "Не удалось прочитать данные";
    }
  }
  return {health,closed,events:events.filter(e => !e.ids.some(id=>closed.includes(id))).sort((a,b)=>a.end-b.end)};
}
function deviceTime(now=Date.now()) {
  const name=Intl.DateTimeFormat().resolvedOptions().timeZone;
  const offset=-new Date(now).getTimezoneOffset();
  const sign=offset<0 ? "−" : "+";
  const abs=Math.abs(offset);
  return localTime(now,"local")+" · "+name+" (UTC"+sign+Math.floor(abs/60)+":"+String(abs%60).padStart(2,"0")+")";
}
function configure(zone, lead, now) {
  if (!zone || !Number.isInteger(lead) || lead < 0 || lead > 1440)
    throw Error("Выберите часовой пояс и за сколько минут напомнить (0–1440).");
  if (zone !== "local" && !/^[A-Za-z0-9_+./-]+$/.test(zone)) throw Error("Неверный часовой пояс");
  new Intl.DateTimeFormat("en", {timeZone:zone === "local" ? undefined : zone}).format(now);
  return {zone,lead};
}
function localTime(at,zone) {
  const dt = new Intl.DateTimeFormat("en-GB",{timeZone:zone === "local" ? undefined : zone,
    month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
  const p = {};
  dt.formatToParts(new Date(at)).forEach(x=>p[x.type]=x.value);
  return p.day+"."+p.month+" "+p.hour+":"+p.minute;
}
function describe(event,cfg) {
  const fmt = t=>localTime(t,cfg.zone);
  const zone = cfg.zone === "Europe/Moscow" ? "МСК" : cfg.zone === "local" ? "местное время" : cfg.zone;
  switch(event.precision) {
    case "by": return "До "+fmt(event.end)+" ("+zone+"). Возможно раньше.";
    case "time": return "Ожидается "+fmt(event.end)+" ("+zone+").";
    case "day": return "Час не указан. "+fmt(event.start)+" – "+fmt(event.end)+" ("+zone+"). Пост в "+fmt(event.published)+".";
    case "window": return "Интервал "+fmt(event.start)+" – "+fmt(event.end)+" ("+zone+").";
    case "conflict": return "Источники расходятся по времени. Проверьте пост.";
    default: return "Время сброса не указано. Пост "+fmt(event.published)+" ("+zone+").";
  }
}
function calendarLink(e) {
  if (!exact(e)) return "";
  const utc = ms => new Date(ms).toISOString().replace(/[-:]/g,"").slice(0,15)+"Z";
  const label = e.kind === "banked" ? "Codex · выдача сброса" : "Codex · сброс лимитов";
  const title = label + (e.precision === "by" ? " (крайний срок)" : "");
  return "https://calendar.google.com/calendar/render?action=TEMPLATE&text="+encodeURIComponent(title)+
    "&dates="+utc(e.end)+"/"+utc(e.end+10*MINUTE)+"&details="+encodeURIComponent(e.url);
}
// State is separate per output so a failed channel can retry without duplicating successful alerts.
function plan(events, records, cfg, now) {
  const kept = records.filter(r=>r.end+7*DAY>now);
  const pending = [];
  for (const e of events) {
    if (e.end<=now) continue;
    const old = kept.find(r=>same(e,r));
    let reason;
    if (!old) reason="new";
    else if (old.end !== e.end || old.precision !== e.precision || old.kind !== e.kind) {
      if (e.published<=old.published &&
          ((exact(old) && !exact(e) && e.precision!=="conflict") ||
           (e.precision==="unknown" && old.precision!=="conflict"))) continue;
      if (e.published < old.published && !exact(e)) continue;
      reason="update";
    } else if (cfg.lead && exact(e) && !old.reminded && e.end-now<=cfg.lead*MINUTE) {
      reason="reminder";
    } else continue;
    const base = {reset:"Сброс лимитов Codex",banked:"Codex · выдача сброса",both:"Codex · сброс и бонус"}[e.kind];
    const title = reason==="new" ? base : (reason==="update" ? "Уточнение · " : "Напоминание · ")+base;
    const next = Object.assign({},e,{ids:Array.from(new Set(e.ids.concat(old ? old.ids : []))),
      reminded: reason==="reminder" || e.end-now <= (cfg.lead+5)*MINUTE});
    pending.push({title,body:describe(e,cfg),reason,event:e,next});
  }
  return {kept,pending};
}
function accept(records,notice) {
  return records.filter(x=>!same(x,notice.next)).concat([notice.next]);
}
if (typeof module !== "undefined") module.exports = {feeds,readFeed,timeline,exact,configure,deviceTime,localTime,describe,calendarLink,plan,accept};
