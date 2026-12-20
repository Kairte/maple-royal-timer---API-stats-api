import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import { pool } from "../db.js";
import { statsRouter } from "./stats.js";

test("stats read endpoints handle parameters, response contracts and database failures", async (t) => {
  const app = express();
  app.use(express.json());
  app.use("/api/stats", statsRouter);
  app.use((error, _req, res, _next) => res.status(500).json({ ok: false, message: error.message }));
  const originalQuery = pool.query;
  let calls = [];
  let respond = () => { throw new Error("Unexpected query"); };
  pool.query = async (sql, params = []) => {
    calls.push({ sql, params });
    return respond(sql, params);
  };
  const server = app.listen(0, "127.0.0.1");
  t.after(async () => {
    pool.query = originalQuery;
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  });
  await new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  const base = `http://127.0.0.1:${server.address().port}/api/stats`;
  const get = async (path) => {
    const response = await fetch(base + path, { signal: AbortSignal.timeout(5000) });
    return { status: response.status, body: await response.json() };
  };

  await t.test("site visits validate production and write at most one row per Korean date and session", async () => {
    calls = [];
    let day = "2026-12-20";
    const recorded = new Set();
    respond = (sql, params) => {
      if (sql.includes("create table")) {
        assert.match(sql, /primary key \(visit_date, session_id\)/);
        return {rows: []};
      }
      assert.match(sql, /Asia\/Seoul/);
      assert.match(sql, /on conflict \(visit_date, session_id\) do nothing/);
      assert.match(sql, /select day, \$1/);
      recorded.add(day + ":" + params[0]);
      return {rows: [{date: day}]};
    };
    const post = (origin, payload) => fetch(base + "/site-visits", {
      method: "POST", signal: AbortSignal.timeout(5000),
      headers: {origin, "content-type": "application/json"}, body: JSON.stringify(payload)
    });
    const live = "https://mapleroyaltimer.com";
    assert.equal((await post("http://localhost:8000", {sessionId: "a"})).status, 202);
    for (const sessionId of [null, 1, "a/b", "a".repeat(81)]) {
      assert.equal((await post(live, {sessionId})).status, 400);
    }
    assert.equal(calls.length, 0);
    for (const sessionId of ["browser-a", "browser-a", "browser-b"]) {
      const response = await post(live, {sessionId});
      assert.deepEqual(await response.json(), {ok: true, date: day});
    }
    assert.equal(recorded.size, 2);
    day = "2026-12-21";
    assert.equal((await post(live, {sessionId: "browser-a"})).status, 200);
    assert.equal(recorded.size, 3);
    assert.equal(calls.filter(call => call.sql.includes("create table")).length, 1);
  });

  await t.test("site visit summaries distinguish today's browsers, period uniques and days before collection", async () => {
    calls = [];
    respond = sql => {
      assert.match(sql, /count\(distinct session_id\)/);
      assert.match(sql, /generate_series/);
      assert.match(sql, /Asia\/Seoul/);
      return {rows: [{todayVisitors: 2, uniqueVisitors: 3, trackingStart: "2026-12-19",
        daily: [{date: "2026-12-19", count: 2}, {date: "2026-12-20", count: 2}]}]};
    };
    for (const [query, days] of [["", 30], ["?days=bad", 30], ["?days=0", 1], ["?days=400", 365]]) {
      const response = await fetch(base + "/site-visits" + query);
      assert.equal(response.headers.get("cache-control"), "no-store");
      const body = await response.json();
      assert.equal(body.days, days);
      assert.equal(body.uniqueVisitors, 3);
      assert.equal(body.todayVisitors, 2);
      assert.equal(body.trackingStart, "2026-12-19");
      assert.equal(body.daily.length, 2);
      assert.deepEqual(calls.at(-1).params, [days]);
    }
    respond = () => ({rows: [{todayVisitors: 0, uniqueVisitors: 0, trackingStart: null, daily: []}]});
    const empty = await get("/site-visits");
    assert.equal(empty.body.trackingStart, null);
    assert.equal(empty.body.todayVisitors, 0);
  });

  await t.test("boardgame periods are bounded and numeric summaries are normalized", async () => {
    respond = sql => {
      if (sql.includes("create table")) return { rows: [] };
      assert.match(sql, /Asia\/Seoul/);
      assert.match(sql, /mode <> 'error'/);
      if (sql.includes('as "periodPlays"')) return { rows: [{periodPlays: "15", allTimePlays: "42", uniqueSessions: "5", activeModes: "2"}] };
      if (sql.includes("with mode_counts")) {
        assert.match(sql, /mode = 'mandara' then 'mandala'/);
        return { rows: [{gameMode: "mandala", playCount: "10", uniqueSessions: "4", sharePercent: "66.67"}] };
      }
      if (sql.includes("with dates")) return { rows: [{date: "2026-11-02", count: 15}] };
      if (sql.includes('as "deviceType"')) return { rows: [{deviceType: "desktop", playCount: 15}] };
      throw new Error("Unexpected boardgame query");
    };
    for (const [query, days] of [["", 30], ["?days=invalid", 30], ["?days=10", 10], ["?days=0", 1], ["?days=-5", 1], ["?days=999", 365]]) {
      calls = [];
      const {status, body} = await get("/boardgames" + query);
      assert.equal(status, 200);
      assert.equal(body.days, days);
      assert.deepEqual(body.overview, {periodPlays: 15, allTimePlays: 42, uniqueSessions: 5, activeModes: 2,
        dailyAverage: Math.round(15 / days * 10) / 10});
      assert.deepEqual(body.modes, [{gameMode: "mandala", playCount: 10, uniqueSessions: 4, sharePercent: 66.7}]);
      assert.deepEqual(body.daily, [{date: "2026-11-02", count: 15}]);
      assert.deepEqual(body.devices, [{deviceType: "desktop", playCount: 15}]);
      assert.ok(calls.filter(call => !call.sql.includes("create table")).every(call => call.params[0] === days));
    }
  });

  await t.test("boardgame dashboard keeps all-mode and legacy MANDARA filters separate", async () => {
    respond = sql => sql.includes("with ranked")
      ? {rows: [{mode: "mandala", modeLabel: "MANDALA", count: 12, sharePercent: "100.00"}]}
      : {rows: [{count: 12}]};
    for (const [category, params, totalParams] of [["all", [10], []], ["mandara", ["mandala", 10], ["mandala"]]]) {
      calls = [];
      const {status, body} = await get(`/dashboard-rankings?view=boardgame&category=${category}`);
      assert.equal(status, 200);
      assert.equal(body.totalEvents, 12);
      assert.equal(body.items[0].itemKey, "mandala");
      assert.equal(body.items[0].name, "MANDALA");
      assert.equal(body.items[0].sharePercent, 100);
      assert.deepEqual(calls.map(call => call.params), [params, totalParams]);
      assert.ok(calls.every(call => call.sql.includes("mode <> 'error'")));
    }
  });

  await t.test("quiz dashboard returns wrong-answer rates and an empty dataset safely", async () => {
    respond = sql => sql.includes("with ranked")
      ? {rows: [{itemKey: "quiz-item", name: "Quiz item", totalChosenCount: 10, wrongCount: 2, wrongRate: "20.00"}]}
      : {rows: [{count: 10}]};
    calls = [];
    const {status, body} = await get("/dashboard-rankings?view=quiz&category=female%20hair");
    assert.equal(status, 200);
    assert.equal(body.totalEvents, 10);
    assert.equal(body.items[0].wrongRate, 20);
    assert.match(calls[0].sql, /where "wrongCount" > 0/);
    assert.deepEqual(calls[0].params, ["female hair", 10]);
    respond = () => ({rows: []});
    const empty = await get("/dashboard-rankings?view=quiz&category=hair");
    assert.equal(empty.status, 200);
    assert.equal(empty.body.totalEvents, 0);
    assert.equal(empty.body.itemCount, 0);
    assert.deepEqual(empty.body.items, []);
    assert.ok(empty.body.summary.every(value => !/NaN|Infinity/.test(value)));
  });

  await t.test("missing categories fail validation without querying the database", async () => {
    calls = [];
    for (const path of ["/rankings", "/dashboard-rankings"]) {
      assert.equal((await get(path)).status, 400);
    }
    assert.equal(calls.length, 0);
  });

  await t.test("ranking limits are positive bounded integers, including malformed inputs", async () => {
    respond = () => ({rows: []});
    for (const [path, fallback, maximum] of [["/rankings?type=quiz", 30, 100], ["/dashboard-rankings?view=quiz", 10, 50]]) {
      for (const [query, expected] of [["", fallback], ["-5", 1], ["2.9", 2], ["Infinity", fallback], ["NaN", fallback], ["0", fallback], ["999", maximum]]) {
        calls = [];
        const {status} = await get(`${path}&category=hair&limit=${query}`);
        assert.equal(status, 200);
        assert.equal(calls[0].params[1], expected, `${path}: limit=${query}`);
      }
    }
  });

  await t.test("unknown items return empty counts without inventing item details", async () => {
    calls = [];
    respond = () => ({rows: []});
    const {status, body} = await get("/items/unknown-item");
    assert.equal(status, 200);
    assert.deepEqual(body, {item: null, itemKey: "unknown-item", quizChosenCount: 0, quizCorrectCount: 0, awardsChosenCount: 0});
    assert.equal(calls.length, 4);
    assert.ok(calls.every(call => call.params[0] === "unknown-item"));
  });

  await t.test("database failures reach the error response instead of leaving requests pending", async () => {
    respond = () => { throw new Error("Mock database unavailable"); };
    const {status, body} = await get("/rankings?category=hair");
    assert.equal(status, 500);
    assert.deepEqual(body, {ok: false, message: "Mock database unavailable"});
  });
});
