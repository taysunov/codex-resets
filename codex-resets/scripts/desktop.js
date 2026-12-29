// Copyright (C) 2026 taysunov
// SPDX-License-Identifier: GPL-3.0-only
"use strict";
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const cp = require("node:child_process");
const core = require("./core");
const version = fs.readFileSync(path.join(__dirname,"../VERSION"),"utf8").trim();
const mac = process.platform === "darwin";
const data = path.join(os.homedir(),"Library","Application Support","Codex Reset Alerts");
const app = path.join(os.homedir(),"Applications","Codex Reset Alerts.app");
const helper = path.join(app,"Contents","MacOS","ResetAlerts");
const label = "local.codex.reset-alerts.poll";
const job = path.join(os.homedir(),"Library","LaunchAgents", label+".plist");
const gui = mac && "gui/"+process.getuid();
const run = (binary,args,opts={}) => cp.execFileSync(binary,args,{encoding:"utf8",timeout:60000,...opts}).trim();
function read(name) {
  try {return JSON.parse(fs.readFileSync(path.join(data,name+".json"),"utf8"));}
  catch (e) {if(e.code==="ENOENT") return null; throw e;}
}
function write(name,object) {
  fs.mkdirSync(data,{mode:0o700,recursive:true});
  const dst=path.join(data,name+".json"),temp=dst+"."+process.pid;
  fs.writeFileSync(temp,JSON.stringify(object,null,2)+"\n",{mode:0o600});
  fs.renameSync(temp,dst);
}
function get(url) {
  return new Promise(resolve=>{
    cp.execFile("/usr/bin/curl",["-q","--fail","--silent",
      "--proto","=https","--connect-timeout","6","--max-time","18","--max-filesize","524288",
      "--user-agent","CodexResetAlerts/"+version,url],
      {encoding:"utf8",timeout:22000,maxBuffer:524288},(err,out)=>{
        if(err) return resolve(null);
        try {resolve(JSON.parse(out));} catch {resolve(null);}
      });
  });
}
async function check(cfg, now=Date.now(), fetchJSON=get) {
  const sources=Object.entries(core.feeds);
  const responses=await Promise.all(sources.map(async ([name,url])=>[name,await fetchJSON(url)]));
  const result=core.timeline(Object.fromEntries(responses),now);
  return {...result,at:new Date(now).toISOString(),summary:result.events.map(e=>({
    time:core.describe(e,cfg),post:e.url,via:e.source,calendar:core.calendarLink(e)||null
  }))};
}
function notify(n) {
  const e=n.event, attribution="@"+e.author+" · "+e.source;
  if (mac) {
    return run(helper,["notify",n.title,attribution,n.body,e.url,e.ids[0]+"-"+n.reason]);
  }
  throw Error("Эта сборка поддерживает macOS.");
}
function configured() {
  const cfg=read("settings");
  if (!cfg) throw Error("Сначала выберите часовой пояс и за сколько минут напомнить.");
  return core.configure(cfg.zone,cfg.lead,Date.now());
}
async function poll() {
  const cfg=configured();
  const result=await check(cfg);
  const old=read("status") || {};
  const ok=Object.values(result.health).some(x=>x==="ok");
  const saved={...result,lastSuccess:ok?result.at:old.lastSuccess || null,
    lastSent:old.lastSent||null,failed:[]};
  const batch=core.plan(result.events,read("seen")||[],cfg,Date.now());
  let records=batch.kept;
  for (const note of batch.pending) {
    try { notify(note); }
    catch { saved.failed.push(note.event.url); continue; }
    records=core.accept(records,note);
    write("seen",records);
    saved.lastSent={at:result.at,reason:note.reason,source:note.event.url};
  }
  write("status",saved);
  if (!ok || saved.failed.length) process.exitCode=2;
  console.log(JSON.stringify(saved,null,2));
}
function xml(s) {
  return s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
}
function plist(binary,script) {
  return '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict>\n'+
    '<key>Label</key><string>'+label+'</string>\n'+
    '<key>ProgramArguments</key><array><string>'+xml(binary)+'</string><string>'+xml(script)+'</string><string>poll</string></array>\n'+
    '<key>RunAtLoad</key><true/><key>StartInterval</key><integer>300</integer>\n'+
    '<key>ProcessType</key><string>Background</string><key>LimitLoadToSessionType</key><string>Aqua</string>\n'+
    '</dict></plist>\n';
}
function running() {
  if (!mac) return false;
  return cp.spawnSync("/bin/launchctl",["print",gui+"/"+label],{stdio:"ignore"}).status===0;
}
function stop() {
  if (mac) {
    if (running()) run("/bin/launchctl",["bootout",gui+"/"+label]);
    if (fs.existsSync(job) && fs.readFileSync(job,"utf8").includes("<string>"+label+"</string>")) fs.unlinkSync(job);
  }
  if(running()) throw Error("Не удалось остановить задачу");
}
function enable(cfg) {
  if (!mac) throw Error("Эта сборка поддерживает macOS.");
  if (mac) {
    if (!fs.existsSync(helper)) run("/bin/sh",[path.join(__dirname,"build-mac.sh"),app],{timeout:180000});
    if (run(helper,["status"])!=="authorized") {
      const result=cp.spawnSync(helper,["authorize"],{timeout:90000,encoding:"utf8"});
      if(result.status!==0) throw Error("Разрешите уведомления Codex Reset Alerts в системных настройках macOS.");
    }
  }
  write("settings",cfg);
  if (mac) {
    const binary=fs.existsSync("/opt/homebrew/bin/node")?"/opt/homebrew/bin/node":process.execPath;
    fs.mkdirSync(path.dirname(job),{recursive:true});
    stop();
    fs.writeFileSync(job,plist(binary,__filename),{mode:0o600,flag:"wx"});
    run("/bin/launchctl",["bootstrap",gui,job]);
  }
  if(!running()) throw Error("Системная задача не активна");
  console.log("Проверка включена каждые 5 минут",cfg);
}
async function setup() {
  const rl=require("node:readline/promises").createInterface({input:process.stdin,output:process.stdout});
  try {
    console.log("Время на устройстве:",core.deviceTime());
    console.log("Текущая настройка:",read("settings")||"пока нет");
    const mode=(await rl.question("Брать время устройства? [1] Да, [2] закрепить этот пояс, [3] выбрать другой: ")).trim();
    if (!["1","2","3"].includes(mode)) throw Error("Выбор не подтверждён.");
    const zone=mode==="1"?"local":mode==="2"?Intl.DateTimeFormat().resolvedOptions().timeZone:
      (await rl.question("Часовой пояс IANA, например Europe/Moscow: ")).trim();
    const lead=(await rl.question("Анонс и уточнения придут сразу. Если известны дата и время, за сколько минут напомнить ещё раз? 15, 30, 60 или 0 без повтора: ")).trim();
    if (!/^\d+$/.test(lead)) throw Error("Выберите время напоминания.");
    const cfg=core.configure(zone,Number(lead),Date.now());
    console.log("Выбрано:",core.localTime(Date.now(),cfg.zone),cfg);
    if ((await rl.question("Включить уведомления на этом компьютере каждые 5 минут при новых анонсах? [да/нет] ")).trim().toLowerCase()==="да") enable(cfg);
  } finally { rl.close(); }
}
async function main([action,zone,lead]) {
  if(action==="setup") return setup();
  if(action==="status") {
    console.log(JSON.stringify({version,device:core.deviceTime(),running:running(),settings:read("settings"),status:read("status"),
      notification:mac&&fs.existsSync(helper)?run(helper,["status"]):null},null,2));
  } else if(action==="stop") {
    stop(); console.log("Фоновая проверка выключена.");
  } else if(action==="poll") await poll();
  else if(action==="check" || action==="start") {
    const cfg=zone!==undefined || lead!==undefined ? core.configure(zone,Number(lead),Date.now()) : configured();
    if(action==="start") enable(cfg);
    else console.log(JSON.stringify(await check(cfg),null,2));
  } else throw Error("desktop.js setup | [check|start] <Europe/Moscow|local|IANA> <минуты, 0 = только анонс> | status | stop");
}
module.exports={check,plist};
if(require.main===module) main(process.argv.slice(2)).catch(e=>{ console.error(e.message); process.exitCode=1; });
