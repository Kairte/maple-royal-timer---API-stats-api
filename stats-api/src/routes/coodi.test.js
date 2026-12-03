import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import express from "express";
import { mapleRouter } from "./maple.js";

test("coodi preview batches stay lightweight and detail reuses the exact day's basic snapshot", async (t) => {
  const app = express();
  app.use("/api/maple", mapleRouter);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const localFetch = globalThis.fetch;
  const endpoint = "http://127.0.0.1:" + server.address().port + "/api/maple";
  process.env.NEXON_OPEN_API_KEY = "coodi-qa";
  process.env.NEXON_MAPLE_API_BASE_URL = "https://maple.example.test/maplestory/v1";
  const date = (daysAgo) => new Date(Date.now() + 9 * 3_600_000 - daysAgo * 86_400_000).toISOString().slice(0, 10);
  const yesterday = date(1);
  const requests = [];
  t.mock.method(globalThis, "fetch", async (input, options) => {
    const url = new URL(input);
    requests.push(url);
    assert.equal(options.headers["x-nxopen-api-key"], "coodi-qa");
    if (url.pathname.endsWith("/id")) return Response.json({ ocid: "qa-coodi-character" });
    assert.equal(url.searchParams.get("ocid"), "qa-coodi-character");
    const requested = url.searchParams.get("date");
    const dateTime = requested ? requested + "T00:00+09:00" : null;
    if (url.pathname.endsWith("/character/basic")) {
      if (requested === date(2)) return Response.json({ date: dateTime, character_image: null });
      return Response.json({ date: dateTime, character_image: "https://example.test/dated.png", character_class: "제로" });
    }
    if (url.pathname.endsWith("/character/beauty-equipment")) return Response.json({
      date: dateTime, character_hair: { hair_name: "날짜별 헤어" }, additional_character_hair: { hair_name: "베타 헤어" }
    });
    if (url.pathname.endsWith("/character/cashitem-equipment")) return Response.json({
      date: dateTime, preset_no: 2, cash_item_equipment_base: [], cash_item_equipment_preset_2: []
    });
    throw new Error("Unexpected API path");
  });
  const get = (path, query) => localFetch(endpoint + path + "?" + new URLSearchParams(query));
  const name = "QA 코디";
  for (const invalid of [date(0), date(10), "2026-11-31"]) {
    assert.equal((await get("/coodi-preview", { characterName: name, date: invalid })).status, 400);
  }
  assert.equal(requests.length, 0);
  const preview = await get("/coodi-preview", { characterName: name, date: yesterday });
  assert.deepEqual(await preview.json(), { ok: true, snapshotDate: yesterday, characterImage: "https://example.test/dated.png" });
  assert.deepEqual(requests.map((request) => request.pathname.split("/").at(-1)), ["id", "basic"]);

  const response = await get("/coodi-detail", { characterName: name, date: yesterday });
  assert.equal(response.status, 200);
  const detail = await response.json();
  assert.equal(detail.snapshotDate, yesterday);
  assert.equal(detail.hair.name, "날짜별 헤어");
  assert.equal(detail.zeroAppearanceSources.beta.hair.name, "베타 헤어");
  assert.equal(detail.equipment.snapshotDate.slice(0, 10), yesterday);
  assert.equal(requests.filter((request) => request.pathname.endsWith("/basic")).length, 1);
  assert.equal(requests.length, 4);
  assert.equal((await get("/coodi-detail", { characterName: name, date: yesterday })).status, 200);
  assert.equal(requests.length, 4);
  const unavailable = await get("/coodi-preview", { characterName: name, date: date(2) });
  assert.equal(unavailable.status, 404);
  assert.equal((await unavailable.json()).code, "noSnapshot");
});
