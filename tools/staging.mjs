// Isolated loopback staging supervisor. "check" always uses a fresh cluster and chain.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { closeSync, openSync, existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, writeFile, unlink } from "node:fs/promises";
import { createServer } from "node:net";
import { createServer as httpServer } from "node:http";
import { fileURLToPath } from "node:url";
import path from "node:path";
import assert from "node:assert/strict";
import pg from "pg";
import {
  until,
  session,
  restartRegression,
  upgradeInFlight,
  paidPass,
  signedTraveler,
} from "./staging-regression.mjs";
import { gateway, verifyScreens } from "./staging-web.mjs";
import { checkSlowChain } from "./staging-concurrency.mjs";
import { verifyWalletJourney } from "./wallet-journey-check.mjs";
import { verifyTripAndFunding } from "./funding-regression.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
process.umask(0o077);
const mode = process.argv[2] || "up";
if (!["up", "down", "check"].includes(mode))
  throw Error("Use staging.mjs up, down or check");
const check = mode === "check";
const partner = process.argv.includes("--kcp");
if (partner && check) throw Error("Regression tests use isolated local EVMs");
if (
  partner &&
  mode === "up" &&
  (!process.env.ITGO_RPC_URL || !process.env.ITGO_OPERATOR_PRIVATE_KEY)
)
  throw Error(
    "Configure the protected KCP RPC and test issuer for this profile"
  );
const parent = path.resolve(
  process.env.ITGO_STAGE_STATE || path.join(root, ".itgo", "staging")
);
await mkdir(parent, { recursive: true });
const run = check
  ? await mkdtemp(path.join(parent, "check-"))
  : path.join(parent, partner ? "kcp-service" : "service");
await mkdir(run, { recursive: true });
const instanceFile = path.join(run, "instance.json");
if (mode === "down") {
  if (existsSync(instanceFile)) {
    const instance = JSON.parse(await readFile(instanceFile));
    if (!/^[0-9a-f-]{36}$/.test(instance.id))
      throw Error("Invalid staging instance");
    await writeFile(path.join(run, "stop-" + instance.id), "stop", {
      mode: 0o600,
    });
    await until("staging shutdown", () => !existsSync(instanceFile), 30000);
  }
  console.log("Staging stopped");
  process.exit(0);
}
const instanceId = randomUUID();
const pgBin =
  process.env.ITGO_PG_BIN ||
  (process.platform === "win32" ? "C:/Program Files/PostgreSQL/17/bin" : "");
const jar =
  process.env.ITGO_STAGE_JAR ||
  path.join(root, "backend/build/libs/itgo-api-1.0.0.jar");
const oldJar = process.env.ITGO_PREVIOUS_JAR;
const at = (...parts) => path.join(run, ...parts);

async function secret(name) {
  try {
    await writeFile(at(name), randomBytes(32).toString("base64url"), {
      flag: "wx",
      mode: 0o600,
    });
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
  }
  return (await readFile(at(name), "utf8")).trim();
}
async function port(fixed) {
  const s = createServer();
  s.listen(check ? 0 : fixed + (partner ? 100 : 0), "127.0.0.1");
  await once(s, "listening");
  const n = s.address().port;
  await new Promise((resolve, reject) =>
    s.close((e) => (e ? reject(e) : resolve()))
  );
  return n;
}
const ports = {
  api: await port(18188),
  db: await port(partner ? 25358 : 55458),
  rpc: await port(18558),
  investment: await port(18559),
  web: await port(13018),
  next: await port(13019),
  management: await port(18189),
};
assert.equal(new Set(Object.values(ports)).size, Object.keys(ports).length);
const site = "http://127.0.0.1:" + ports.web;
const base = "http://127.0.0.1:" + ports.api,
  rpcUrl = "http://127.0.0.1:" + ports.rpc;
const adminPassword = await secret("admin-password"),
  appPassword = await secret("db-password"),
  migratePassword = await secret("migrate-password");
const cafeKey = await secret("cafe-key");
const cluster = at("pgdata");
function launch(name, exe, args, env = {}, cwd = root) {
  const log = at(name + ".log"),
    fd = openSync(log, "a");
  const childEnv = { ...process.env };
  for (const key of [
    "ITGO_RPC_URL",
    "ITGO_OPERATOR_PRIVATE_KEY",
    "ITGO_CLEARING_PRIVATE_KEY",
    "ITGO_GIWA_OPERATOR_PRIVATE_KEY",
    "ITGO_GIWA_PUBLISHER_PRIVATE_KEY",
    "ITGO_TEST_TRAVELER_PRIVATE_KEY",
    "ITGO_PAYCO_CLIENT_SECRET",
  ])
    delete childEnv[key];
  const child = spawn(exe, args, {
    cwd,
    env: { ...childEnv, ...env },
    stdio: ["ignore", fd, fd],
    windowsHide: true,
  });
  closeSync(fd);
  const done = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code, signal) => resolve({ code, signal }));
  });
  done.catch(() => {});
  return { child, done };
}
async function command(name, exe, args, env = {}, cwd = root) {
  const { code } = await launch(name, exe, args, env, cwd).done;
  if (code !== 0) throw Error(name + " failed; see " + at(name + ".log"));
}
const pgTool = (name) =>
  path.join(pgBin, name + (process.platform === "win32" ? ".exe" : ""));
const pgCmd = (name, args, env) => command(name, pgTool(name), args, env);
const connection = {
  host: "127.0.0.1",
  port: ports.db,
  user: "stage_admin",
  password: adminPassword,
};
const admin = new pg.Pool({ ...connection, database: "postgres" });
const db = new pg.Pool({ ...connection, database: "itgo_stage" });
let pgStarted = false,
  chain,
  investment,
  clearing,
  activity,
  api,
  web,
  ingress,
  database = "itgo_stage",
  selectedJar = jar;
const apiEnv = {
  ITGO_API_PORT: String(ports.api),
  ITGO_API_BIND: "127.0.0.1",
  ITGO_RPC_URL: rpcUrl,
  ITGO_GIWA_RPC: "http://127.0.0.1:" + ports.investment,
  ITGO_GIWA_DEPLOYMENT: at("investment.json"),
  ITGO_CLEARING_FILE: at("clearing.json"),
  ITGO_ACTIVITY_FILE: at("activity.json"),
  ITGO_CHECKOUT_MODE: "sandbox",
  ITGO_CHAIN_ID: "31337",
  ITGO_HTTPS: "false",
  ITGO_OPERATOR_KEY_FILE: "",
  ITGO_CONFIRMATIONS: "1",
  ITGO_DEPLOYMENT: at("deployment.json"),
  ITGO_TERMINAL_KEY_1: await secret("grill-key"),
  ITGO_TERMINAL_KEY_2: cafeKey,
  ITGO_TERMINAL_KEY_3: await secret("shop-key"),
  ITGO_DB_USER: "itgo",
  ITGO_DB_PASSWORD: appPassword,
  SPRING_FLYWAY_USER: "itgo_migrate",
  SPRING_FLYWAY_PASSWORD: migratePassword,
  ITGO_WEB_ORIGINS: [base, site].join(","),
  ITGO_MANAGEMENT_PORT: String(ports.management),
};
if (partner)
  Object.assign(apiEnv, {
    ITGO_RPC_URL: process.env.ITGO_RPC_URL,
    ITGO_OPERATOR_PRIVATE_KEY: process.env.ITGO_OPERATOR_PRIVATE_KEY,
    ITGO_CHAIN_ID: "56357",
    ITGO_DEPLOYMENT: path.join(root, "contracts/deployments/kcp-travel.json"),
    ITGO_GIWA_RPC: process.env.ITGO_GIWA_RPC || "https://sepolia-rpc.giwa.io",
    ITGO_GIWA_DEPLOYMENT:
      process.env.ITGO_GIWA_DEPLOYMENT ||
      (existsSync(path.join(root, "contracts/deployments/giwa-investment.json"))
        ? path.join(root, "contracts/deployments/giwa-investment.json")
        : ""),
    ITGO_CHECKOUT_MODE: process.env.ITGO_CHECKOUT_MODE || "unavailable",
    ITGO_CLEARING_FILE: path.join(
      root,
      "contracts/deployments/kcp-clearing.json"
    ),
    ITGO_ACTIVITY_FILE: path.join(
      root,
      "contracts/deployments/giwa-activity.json"
    ),
    ITGO_PAYCO_CLIENT_SECRET: process.env.ITGO_PAYCO_CLIENT_SECRET || "",
  });
async function rpc(method, params = [], endpoint = rpcUrl) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(3000),
  });
  const data = await response.json();
  if (data.error) throw Error(method + " failed: " + data.error.message);
  return data.result;
}
async function bootApi(
  name,
  port,
  management,
  extra = {},
  probe = "/api/health"
) {
  const instance = launch(name, "java", ["-jar", selectedJar], {
    ...apiEnv,
    ITGO_API_PORT: String(port),
    ITGO_MANAGEMENT_PORT: String(management),
    ITGO_DATABASE_URL:
      "jdbc:postgresql://127.0.0.1:" + ports.db + "/" + database,
    ...extra,
  });
  try {
    await until(
      "API startup; see " + at(name + ".log"),
      async () => {
        if (instance.child.exitCode !== null)
          throw Error("API exited; see " + at(name + ".log"));
        try {
          return (
            await fetch("http://127.0.0.1:" + port + probe, {
              signal: AbortSignal.timeout(2500),
            })
          ).ok;
        } catch {
          return false;
        }
      },
      90000
    );
    return instance;
  } catch (error) {
    instance.child.kill();
    await instance.done;
    throw error;
  }
}
async function checkUnavailableRpc() {
  const down = httpServer((_req, res) => {
    res.writeHead(503);
    res.end();
  });
  down.listen(0, "127.0.0.1");
  await once(down, "listening");
  const isolated = await port(0);
  let probe;
  try {
    probe = await bootApi(
      "outage",
      isolated,
      0,
      { ITGO_RPC_URL: "http://127.0.0.1:" + down.address().port },
      "/readyz"
    );
    for (const [route, status] of [
      ["/api/health", 503],
      ["/livez", 200],
      ["/readyz", 200],
      ["/api/catalog", 200],
    ]) {
      assert.equal(
        (await fetch("http://127.0.0.1:" + isolated + route)).status,
        status,
        route
      );
    }
  } finally {
    if (probe) {
      probe.child.kill();
      await probe.done;
    }
    down.close();
    down.closeAllConnections();
  }
}
async function startApi() {
  api = await bootApi("api", ports.api, ports.management);
  const owner = new pg.Client({ ...connection, database });
  await owner.connect();
  try {
    await owner.query(
      await readFile(
        path.join(root, "infra/staging/runtime-grants.sql"),
        "utf8"
      )
    );
    const {
      rows: [r],
    } = await owner.query(
      "select has_table_privilege('itgo','flyway_schema_history','UPDATE') as can_edit"
    );
    assert.equal(r.can_edit, false);
  } finally {
    await owner.end();
  }
}
async function stopApi(crash = false) {
  if (api) {
    api.child.kill(crash ? "SIGKILL" : "SIGTERM");
    await api.done;
    api = undefined;
  }
}
async function provision() {
  if (
    (await admin.query("select 1 from pg_database where datname='itgo_stage'"))
      .rowCount
  )
    return;
  for (const [name, pwd] of [
    ["itgo", appPassword],
    ["itgo_migrate", migratePassword],
  ]) {
    if (
      !(await admin.query("select 1 from pg_roles where rolname=$1", [name]))
        .rowCount
    ) {
      const {
        rows: [r],
      } = await admin.query(
        "select format('create role %I login password %L',$1::text,$2::text) as ddl",
        [name, pwd]
      );
      await admin.query(r.ddl);
    }
  }
  await admin.query("create database itgo_stage owner itgo_migrate");
  await db.query(
    "alter default privileges for role itgo_migrate in schema public grant select,insert,update,delete on tables to itgo"
  );
}
async function backendTests() {
  await admin.query("create database itgo_junit owner itgo_migrate");
  const fixture = new pg.Client({ ...connection, database: "itgo_junit" });
  await fixture.connect();
  try {
    await fixture.query(
      "alter default privileges for role itgo_migrate in schema public grant select,insert,update,delete on tables to itgo"
    );
  } finally {
    await fixture.end();
  }
  const env = {
    ...apiEnv,
    ITGO_TEST_DATABASE_URL:
      "jdbc:postgresql://127.0.0.1:" + ports.db + "/itgo_junit",
    ITGO_DATABASE_URL:
      "jdbc:postgresql://127.0.0.1:" + ports.db + "/itgo_junit",
    ITGO_MANAGEMENT_PORT: "0",
  };
  const win = process.platform === "win32";
  await command(
    "spring-tests",
    win ? "cmd.exe" : "sh",
    win
      ? ["/d", "/c", "gradlew.bat --console=plain test --rerun-tasks"]
      : ["./gradlew", "--console=plain", "test", "--rerun-tasks"],
    env,
    path.join(root, "backend")
  );
  const xml = await readFile(
    path.join(
      root,
      "backend/build/test-results/test/TEST-kr.itgo.CouponRecoveryTest.xml"
    ),
    "utf8"
  );
  assert.match(xml, /tests="2"/);
  assert.match(xml, /skipped="0"/);
  assert.match(xml, /failures="0"/);
}
async function startWeb() {
  web = launch(
    "next",
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "-H",
      "127.0.0.1",
      "-p",
      String(ports.next),
    ],
    { NEXT_TELEMETRY_DISABLED: "1" },
    path.join(root, "frontend")
  );
  await until("Next.js; see " + at("next.log"), async () => {
    if (web.child.exitCode !== null)
      throw Error("Next.js stopped; see " + at("next.log"));
    try {
      return (await fetch(site)).ok;
    } catch {
      return false;
    }
  });
}
async function backupAndRestore(result) {
  const t = Date.now(),
    dump = at("stage.dump");
  const cli = ["-h", "127.0.0.1", "-p", String(ports.db), "-U", "stage_admin"];
  await pgCmd("pg_dump", [...cli, "-Fc", "-f", dump, database], {
    PGPASSWORD: adminPassword,
  });
  await admin.query("create database itgo_restored owner itgo_migrate");
  await pgCmd(
    "pg_restore",
    [...cli, "--exit-on-error", "-d", "itgo_restored", dump],
    { PGPASSWORD: adminPassword }
  );
  await stopApi();
  database = "itgo_restored";
  await startApi();
  await result.compare();
  const elapsed = Date.now() - t;
  if (oldJar) {
    await stopApi();
    selectedJar = oldJar;
    await startApi();
    await result.compare();
    await stopApi();
    selectedJar = jar;
    await startApi();
    await result.compare();
  }
  return {
    restore_ms: elapsed,
    backup_sha256: createHash("sha256")
      .update(await readFile(dump))
      .digest("hex"),
    receipt_after_restore: true,
    previous_binary_rollback: Boolean(oldJar),
  };
}
try {
  // The OS owns this exclusive port until cleanup, including after a supervisor crash.
  ingress = await gateway(ports.web, ports.api, ports.next);
  console.log("Isolated staging:", run);
  if (!existsSync(at("pgdata", "PG_VERSION")))
    await pgCmd("initdb", [
      "-D",
      cluster,
      "-U",
      "stage_admin",
      "--encoding=UTF8",
      "--locale=C",
      "-A",
      "scram-sha-256",
      "--pwfile=" + at("admin-password"),
    ]);
  await pgCmd("pg_ctl", [
    "start",
    "-w",
    "-D",
    cluster,
    "-l",
    at("postgres.log"),
    "-o",
    // The cluster has its own TCP port. Distribution-wide Unix socket directories
    // may be writable only by the system postgres account on Linux runners.
    "-h 127.0.0.1 -p " + ports.db + " -c unix_socket_directories=",
  ]);
  pgStarted = true;
  await provision();
  if (!partner) {
    chain = launch("chain", "anvil", [
      "--host",
      "127.0.0.1",
      "--port",
      String(ports.rpc),
      "--chain-id",
      "31337",
      "--hardfork",
      "cancun",
      ...(check
        ? ["--mnemonic-random", "--config-out", at("anvil-bootstrap.json")]
        : []),
      "--state",
      at("chain.json"),
      "--state-interval",
      "1",
      "--silent",
    ]);
    await until("Anvil", async () => {
      try {
        return (await rpc("eth_chainId")) === "0x7a69";
      } catch {
        return false;
      }
    });
    if (check) {
      // Random disposable accounts. The old binary can also address the same Anvil signer during rollback.
      const bootstrap = JSON.parse(await readFile(at("anvil-bootstrap.json")));
      const { private_keys: keys } = bootstrap;
      if (!Array.isArray(keys) || keys.length < 2)
        throw Error("Missing disposable Anvil operator");
      apiEnv.ITGO_OPERATOR_KEY_FILE = at("operator.key");
      await writeFile(apiEnv.ITGO_OPERATOR_KEY_FILE, keys[1], { mode: 0o600 });
      await unlink(at("anvil-bootstrap.json"));
    }
    await command(
      "deployment",
      process.execPath,
      ["scripts/setup-travel.mjs"],
      apiEnv,
      path.join(root, "contracts")
    );
    investment = launch("investment-chain", "anvil", [
      "--host",
      "127.0.0.1",
      "--port",
      String(ports.investment),
      "--chain-id",
      "31338",
      "--hardfork",
      "cancun",
      "--state",
      at("investment-chain.json"),
      "--state-interval",
      "1",
      "--silent",
      ...(check ? ["--mnemonic-random"] : []),
    ]);
    await until("investment chain", async () => {
      try {
        const v = await fetch(apiEnv.ITGO_GIWA_RPC, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "eth_chainId",
            params: [],
          }),
        });
        return Number((await v.json()).result) === 31338;
      } catch {
        return false;
      }
    });
    await command(
      "investment-offering",
      process.execPath,
      ["scripts/setup-investment.mjs"],
      apiEnv,
      path.join(root, "contracts")
    );
  }
  const deployment = JSON.parse(await readFile(apiEnv.ITGO_DEPLOYMENT));
  const stage = {
    base,
    rpc,
    db,
    deployment,
    cafeKey,
    grillKey: apiEnv.ITGO_TERMINAL_KEY_1,
    metrics: "http://127.0.0.1:" + ports.management + "/actuator/metrics",
    startApi,
    stopApi,
  };
  if (check && oldJar) {
    selectedJar = oldJar;
    await startApi();
    let user = session(base);
    const catalog = await user.request("/catalog");
    let before;
    if (catalog.courses[0].kind === "paid") {
      user = await signedTraveler(base);
      before = await paidPass(user, 11);
    } else {
      await user.request("/session", {});
      before = await user.request("/passes/11", {});
    }
    await upgradeInFlight(
      {
        ...stage,
        startApi: async () => {
          selectedJar = jar;
          await startApi();
        },
      },
      user,
      before
    );
    const receipt = await user.request("/passes/" + before.passes[0].course + "/receipt");
    assert.ok(receipt.verified);
    assert.equal(receipt.tx, before.passes[0].tx);
    console.log("PASS: previous schema and existing pass upgraded");
  } else await startApi();
  await startWeb();
  if (check) {
    const result = await restartRegression(stage);
    await verifyScreens(site, result);
    const restored = await backupAndRestore(result);
    await stopApi();
    database = "itgo_stage";
    await startApi();
    const replicaPort = await port(0),
      replica = await bootApi("replica", replicaPort, 0);
    let concurrency;
    try {
      concurrency = await checkSlowChain(
        stage,
        "http://127.0.0.1:" + replicaPort
      );
    } finally {
      replica.child.kill();
      await replica.done;
    }
    await checkUnavailableRpc();
    await command("api-integration", process.execPath, ["tools/verify.mjs"], {
      ITGO_TEST_WEB: base,
      ITGO_TEST_RPC: rpcUrl,
      ITGO_TEST_RUNTIME: run,
      ITGO_TEST_DB_PORT: String(ports.db),
      ITGO_TEST_DB_NAME: database,
    });
    await backendTests();
    console.log(
      "PASS: backup restored; current/previous binaries and all API regressions checked as configured"
    );
    const journey = await verifyWalletJourney({
      site,
      base,
      db,
      rpcUrl,
      apiEnv,
      run,
      cafeKey,
      startApi,
      stopApi,
    });
    const funding = await verifyTripAndFunding({base,site,db,apiEnv,run,startApi,stopApi});
    const report = {
      network: "isolated Anvil 31337",
      checked_at: new Date().toISOString(),
      ...result.receipt,
      ...restored,
      both_screens_match: true,
      spring_postgres_tests: 2,
      api_checks: 15,
      rpc_outage_probes: true,
      concurrency,
      journey,
      funding,
    };
    await writeFile(
      at("verification.json"),
      JSON.stringify(report, null, 2) + "\n"
    );
    console.log("Verification:", at("verification.json"));
  } else {
    if (
      !partner ||
      (process.env.ITGO_TEST_SETTLEMENT === "true" &&
        process.env.ITGO_CLEARING_PRIVATE_KEY)
    ) {
      clearing = launch(
        "clearing-worker",
        process.execPath,
        ["tools/settlement-worker.mjs"],
        {
          ITGO_DB_USER: apiEnv.ITGO_DB_USER,
          ITGO_DB_PASSWORD: apiEnv.ITGO_DB_PASSWORD,
          ITGO_DATABASE_URL:
            "jdbc:postgresql://127.0.0.1:" + ports.db + "/" + database,
          ITGO_CHAIN_ID: apiEnv.ITGO_CHAIN_ID,
          ITGO_RPC_URL: apiEnv.ITGO_RPC_URL,
          ITGO_CLEARING_FILE: apiEnv.ITGO_CLEARING_FILE,
          ITGO_DEPLOYMENT: apiEnv.ITGO_DEPLOYMENT,
          ITGO_CLEARING_PRIVATE_KEY: partner
            ? process.env.ITGO_CLEARING_PRIVATE_KEY
            : "",
        }
      );
    }
    if (
      !partner ||
      (process.env.ITGO_GIWA_PUBLISHER_PRIVATE_KEY &&
        existsSync(apiEnv.ITGO_ACTIVITY_FILE))
    ) {
      activity = launch(
        "activity-worker",
        process.execPath,
        ["tools/activity-worker.mjs"],
        {
          ITGO_DB_USER: apiEnv.ITGO_DB_USER,
          ITGO_DB_PASSWORD: apiEnv.ITGO_DB_PASSWORD,
          ITGO_DATABASE_URL:
            "jdbc:postgresql://127.0.0.1:" + ports.db + "/" + database,
          ITGO_CHAIN_ID: apiEnv.ITGO_CHAIN_ID,
          ITGO_DEPLOYMENT: apiEnv.ITGO_DEPLOYMENT,
          ITGO_RPC_URL: apiEnv.ITGO_RPC_URL,
          ITGO_GIWA_RPC: apiEnv.ITGO_GIWA_RPC,
          ITGO_GIWA_DEPLOYMENT: apiEnv.ITGO_GIWA_DEPLOYMENT,
          ITGO_GIWA_PUBLISHER_PRIVATE_KEY: partner
            ? process.env.ITGO_GIWA_PUBLISHER_PRIVATE_KEY
            : "",
          ITGO_ACTIVITY_FILE: apiEnv.ITGO_ACTIVITY_FILE,
        }
      );
    }
    await writeFile(
      instanceFile,
      JSON.stringify({ id: instanceId, pid: process.pid, site, api: base })
    );
    console.log(
      "Staging",
      site,
      "and",
      site + "/merchant; API",
      base,
      "; Ctrl+C to stop. Data:",
      run
    );
    let timer;
    try {
      await new Promise((resolve, reject) => {
        process.once("SIGINT", resolve);
        process.once("SIGTERM", resolve);
        timer = setInterval(() => {
          if (existsSync(at("stop-" + instanceId))) resolve();
        }, 300);
        for (const [name, child] of [
          ["API", api],
          ["Anvil", chain],
          ["Investment", investment],
          ["Merchant clearing", clearing],
          ["Growth activity", activity],
          ["Next", web],
        ])
          child?.done.then(() => reject(Error(name + " stopped")), reject);
      });
    } finally {
      clearInterval(timer);
    }
  }
} finally {
  if (ingress) {
    ingress.close();
    ingress.closeAllConnections();
  }
  if (web) {
    web.child.kill();
    await web.done;
  }
  if (activity) {
    activity.child.kill();
    await activity.done;
  }
  if (clearing) {
    clearing.child.kill();
    await clearing.done;
  }
  await stopApi();
  let snapshotError;
  for (const [service, url, snapshot] of [
    [investment, apiEnv.ITGO_GIWA_RPC, "investment-chain.json"],
    [chain, rpcUrl, "chain.json"],
  ]) {
    if (!service) continue;
    try {
      if (!check && service.child.exitCode === null) {
        const height = Number(await rpc("eth_blockNumber", [], url));
        await until(
          "Anvil snapshot at block " + height,
          async () => {
            try {
              return (
                Number(
                  JSON.parse(await readFile(at(snapshot))).best_block_number
                ) === height
              );
            } catch {
              return false;
            }
          },
          10000
        );
      }
    } catch (error) {
      snapshotError = error;
    } finally {
      service.child.kill();
      await service.done;
    }
  }
  await db.end();
  await admin.end();
  if (pgStarted)
    await pgCmd("pg_ctl", ["stop", "-w", "-D", cluster, "-m", "fast"]);
  if (
    !check &&
    existsSync(instanceFile) &&
    JSON.parse(await readFile(instanceFile)).id === instanceId
  ) {
    await unlink(instanceFile);
    if (existsSync(at("stop-" + instanceId)))
      await unlink(at("stop-" + instanceId));
  }
  if (snapshotError) throw snapshotError;
}
