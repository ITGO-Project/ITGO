// Isolated loopback staging supervisor. "check" always uses a fresh cluster and chain.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { randomBytes, createHash } from "node:crypto";
import { closeSync, openSync, existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import assert from "node:assert/strict";
import pg from "pg";
import { until, restartRegression } from "./staging-regression.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const mode = process.argv[2] || "up";
if (!["up","check"].includes(mode)) throw Error("Use staging.mjs up or check");
const check = mode === "check";
const parent = path.join(root, ".itgo", "staging");
await mkdir(parent, { recursive:true });
const run = check ? await mkdtemp(path.join(parent,"check-")) : path.join(parent,"service");
await mkdir(run, { recursive:true });
const pgBin = process.env.ITGO_PG_BIN || (process.platform === "win32" ? "C:/Program Files/PostgreSQL/17/bin" : "");
const jar = process.env.ITGO_STAGE_JAR || path.join(root,"backend/build/libs/itgo-api-1.0.0.jar");
const oldJar = process.env.ITGO_PREVIOUS_JAR;
const at = (...parts) => path.join(run,...parts);

async function secret(name) {
  try { await writeFile(at(name),randomBytes(32).toString("base64url"),{flag:"wx",mode:0o600}); }
  catch (e) { if(e.code !== "EEXIST") throw e; }
  return (await readFile(at(name),"utf8")).trim();
}
async function port(fixed) {
  const s = createServer();
  s.listen(check ? 0 : fixed,"127.0.0.1");
  await once(s,"listening");
  const n=s.address().port;
  await new Promise((resolve,reject) => s.close(e=>e?reject(e):resolve()));
  return n;
}
const ports = { api:await port(18188), db:await port(55458), rpc:await port(18558) };
assert.equal(new Set(Object.values(ports)).size,3);
const base="http://127.0.0.1:"+ports.api, rpcUrl="http://127.0.0.1:"+ports.rpc;
const adminPassword=await secret("admin-password"), appPassword=await secret("db-password"), migratePassword=await secret("migrate-password");
const cafeKey=await secret("cafe-key");
const cluster=at("pgdata");
const logs=[];
function launch(name,exe,args,env={},cwd=root) {
  const log=at(name+".log"), fd=openSync(log,"a");
  const child=spawn(exe,args,{cwd,env:{...process.env,...env},stdio:["ignore",fd,fd],windowsHide:true});
  closeSync(fd);
  const done = new Promise((resolve,reject)=>{
    child.once("error",reject);
    child.once("exit",(code,signal)=>resolve({code,signal}));
  });
  done.catch(()=>{});
  logs.push(log);
  return {child,done};
}
async function command(name,exe,args,env={},cwd=root) {
  const {code}=await launch(name,exe,args,env,cwd).done;
  if (code!==0) throw Error(name+" failed; see "+at(name+".log"));
}
const pgTool=name=>path.join(pgBin,name+(process.platform==="win32"?".exe":""));
const pgCmd=(name,args,env)=>command(name,pgTool(name),args,env);
const connection={host:"127.0.0.1",port:ports.db,user:"stage_admin",password:adminPassword};
const admin=new pg.Pool({...connection,database:"postgres"});
const db=new pg.Pool({...connection,database:"itgo_stage"});
let pgStarted=false,chain,api,database="itgo_stage",selectedJar=jar;
const ownedRun=at("supervisor.lock");
await writeFile(ownedRun,String(process.pid),{flag:"wx"});
const apiEnv={ITGO_API_PORT:String(ports.api),ITGO_API_BIND:"127.0.0.1",ITGO_RPC_URL:rpcUrl,
  ITGO_DEPLOYMENT:at("deployment.json"),ITGO_TERMINAL_KEY_1:await secret("grill-key"),ITGO_TERMINAL_KEY_2:cafeKey,
  ITGO_TERMINAL_KEY_3:await secret("shop-key"),ITGO_DB_USER:"itgo",ITGO_DB_PASSWORD:appPassword,
  SPRING_FLYWAY_USER:"itgo_migrate",SPRING_FLYWAY_PASSWORD:migratePassword,
  ITGO_WEB_ORIGINS:[base,"http://127.0.0.1:3018","http://localhost:3018"].join(","),
};
async function rpc(method,params=[]) {
  const response=await fetch(rpcUrl,{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}),signal:AbortSignal.timeout(3000)});
  const data=await response.json();
  if(data.error) throw Error(method+" failed: "+data.error.message);
  return data.result;
}
async function startApi() {
  api=launch("api","java",["-jar",selectedJar],{...apiEnv,
    ITGO_DATABASE_URL:"jdbc:postgresql://127.0.0.1:"+ports.db+"/"+database});
  await until("API startup; see "+at("api.log"),async()=>{
    if(api.child.exitCode!==null) throw Error("API exited; see "+at("api.log"));
    try { return (await fetch(base+"/api/health",{signal:AbortSignal.timeout(2500)})).ok; } catch {return false;}
  },90000);
}
async function stopApi(crash=false) {
  if(api) {api.child.kill(crash?"SIGKILL":"SIGTERM"); await api.done; api=undefined;}
}
async function provision() {
  if ((await admin.query("select 1 from pg_database where datname='itgo_stage'")).rowCount) return;
  for (const [name,pwd] of [["itgo",appPassword],["itgo_migrate",migratePassword]]) {
    if (!(await admin.query("select 1 from pg_roles where rolname=$1",[name])).rowCount) {
      const {rows:[r]}=await admin.query("select format('create role %I login password %L',$1::text,$2::text) as ddl",[name,pwd]);
      await admin.query(r.ddl);
    }
  }
  await admin.query("create database itgo_stage owner itgo_migrate");
  await db.query("alter default privileges for role itgo_migrate in schema public grant select,insert,update,delete on tables to itgo");
}
async function backupAndRestore(result) {
  const t=Date.now(), dump=at("stage.dump");
  const cli=["-h","127.0.0.1","-p",String(ports.db),"-U","stage_admin"];
  await pgCmd("pg_dump",[...cli,"-Fc","-f",dump,database],{PGPASSWORD:adminPassword});
  await admin.query("create database itgo_restored owner itgo_migrate");
  await pgCmd("pg_restore",[...cli,"--exit-on-error","-d","itgo_restored",dump],{PGPASSWORD:adminPassword});
  await stopApi(); database="itgo_restored"; await startApi();
  await result.compare();
  const elapsed=Date.now()-t;
  if(oldJar) {
    await stopApi(); selectedJar=oldJar; await startApi(); await result.compare();
    await stopApi(); selectedJar=jar; await startApi(); await result.compare();
  }
  return {restore_ms:elapsed,backup_sha256:createHash("sha256").update(await readFile(dump)).digest("hex"),
    receipt_after_restore:true,previous_binary_rollback:Boolean(oldJar)};
}
try {
  console.log("Isolated staging:",run);
  if(!existsSync(at("pgdata","PG_VERSION"))) await pgCmd("initdb",["-D",cluster,"-U","stage_admin","--encoding=UTF8","--locale=C","-A","scram-sha-256","--pwfile="+at("admin-password")]);
  await pgCmd("pg_ctl",["start","-w","-D",cluster,"-l",at("postgres.log"),"-o","-h 127.0.0.1 -p "+ports.db]); pgStarted=true;
  await provision();
  chain=launch("chain","anvil",["--host","127.0.0.1","--port",String(ports.rpc),"--chain-id","31337","--hardfork","cancun",
    "--state",at("chain.json"),"--state-interval","1","--silent"]);
  await until("Anvil",async()=>{try{return (await rpc("eth_chainId"))==="0x7a69";}catch{return false;}});
  await command("deployment",process.execPath,["scripts/setup-travel.mjs"],apiEnv,path.join(root,"contracts"));
  const deployment=JSON.parse(await readFile(apiEnv.ITGO_DEPLOYMENT));
  const stage={base,rpc,db,deployment,cafeKey,startApi,stopApi};
  if(check && oldJar) {
    selectedJar=oldJar; await startApi();
    const {session}=await import("./staging-regression.mjs");
    const user=session(base); await user.request("/session",{});
    const before=await user.request("/passes/11",{});
    await stopApi(); selectedJar=jar; await startApi();
    const receipt=await user.request("/passes/11/receipt"); assert.ok(receipt.verified); assert.equal(receipt.tx,before.passes[0].tx);
    console.log("PASS: previous schema and existing pass upgraded");
  } else await startApi();
  if(check) {
    const result=await restartRegression(stage);
    const restored=await backupAndRestore(result);
    await stopApi(); database="itgo_stage"; await startApi();
    await command("api-integration",process.execPath,["tools/verify.mjs"],{ITGO_TEST_WEB:base,ITGO_TEST_RPC:rpcUrl,
      ITGO_TEST_RUNTIME:run,ITGO_TEST_DB_PORT:String(ports.db),ITGO_TEST_DB_NAME:database});
    console.log("PASS: backup restored; current/previous binaries and all API regressions checked as configured");
    const report={network:"isolated Anvil 31337",checked_at:new Date().toISOString(),...result.receipt,...restored};
    await writeFile(at("verification.json"),JSON.stringify(report,null,2)+"\n");
    console.log("Verification:",at("verification.json"));
  } else {
    console.log("API",base,"/api/health; Ctrl+C to stop. Data:",run);
    await new Promise((resolve,reject)=>{process.once("SIGINT",resolve);process.once("SIGTERM",resolve);
      api.done.then(()=>reject(Error("API stopped")),reject);
      chain.done.then(()=>reject(Error("Anvil stopped")),reject);});
  }
} finally {
  await stopApi();
  if(chain) { await delay(1100); chain.child.kill(); await chain.done; }
  await db.end(); await admin.end();
  if(pgStarted) await pgCmd("pg_ctl",["stop","-w","-D",cluster,"-m","fast"]);
  const {unlink}=await import("node:fs/promises");
  await unlink(ownedRun);
}
