import assert from "node:assert/strict";
import { test } from "node:test";
import express from "express";
import { mapleRouter } from "./maple.js";

test("Nexon Open ID login, character selection, and logout through the Maple router", async (t) => {
  const site = "https://timer.example.test";
  const env = {
    NEXON_OPEN_ID_SITE_URL: site,
    NEXON_OPEN_ID_CLIENT_ID: "qa-client",
    NEXON_OPEN_ID_CLIENT_SECRET: "qa-secret",
    NEXON_OPEN_API_KEY: "qa-api-key",
    NEXON_MAPLE_API_BASE_URL: "https://open.api.nexon.com/maplestory/v1",
  };
  const originalEnv = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  t.after(() => {
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const app = express();
  app.use("/api/maple", mapleRouter);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => server.close());
  const localFetch = globalThis.fetch;
  const api = `http://127.0.0.1:${server.address().port}/api/maple/open-id`;
  const request = (path, options) => localFetch(api + path, { redirect: "manual", ...options });
  delete process.env.NEXON_OPEN_ID_CLIENT_SECRET;
  assert.deepEqual(await (await request("/session")).json(), { enabled: false, signedIn: false, characters: [] });
  assert.equal((await request("/start")).status, 503);
  Object.assign(process.env, env);

  let exchanges = 0;
  t.mock.method(globalThis, "fetch", async (input, options) => {
    const url = new URL(input);
    if (url.href === "https://openid.nexon.com/oauth2/token") {
      exchanges++;
      assert.equal(options.method, "POST");
      assert.deepEqual(Object.fromEntries(options.body), {
        grant_type: "authorization_code", client_id: "qa-client", client_secret: "qa-secret", code: "qa-code",
      });
      return Response.json({ access_token: "qa-access-token", refresh_token: "qa-refresh-token", expires_in: 1200 });
    }
    if (url.pathname.endsWith("/character/list")) {
      assert.deepEqual(options.headers, { Authorization: "Bearer qa-access-token" });
      return Response.json({ account_list: [{ account_id: "account-private", character_list: [
        { character_name: "QA 캐릭터", world_name: "루나", ocid: "openid-private", character_level: 280 },
      ] }] });
    }
    if (url.pathname.endsWith("/id")) {
      assert.equal(url.searchParams.get("character_name"), "QA 캐릭터");
      return Response.json({ ocid: "ordinary-private" });
    }
    assert.equal(url.searchParams.get("ocid"), "ordinary-private");
    if (url.pathname.endsWith("/character/basic")) {
      return Response.json({ character_name: "QA 캐릭터", world_name: "루나", ocid: "ordinary-private" });
    }
    if (url.pathname.endsWith("/character/beauty-equipment")) return Response.json({});
    if (url.pathname.endsWith("/character/cashitem-equipment")) return Response.json({
      cash_item_equipment_base: [], preset_no: 0
    });
    throw new Error("Unexpected mock API path");
  });

  const start = await request("/start");
  assert.equal(start.status, 303);
  const authorize = new URL(start.headers.get("location"));
  assert.equal(authorize.origin + authorize.pathname, "https://openid.nexon.com/oauth2/authorize");
  assert.equal(authorize.searchParams.get("redirect_uri"), site + "/api/maple/open-id/callback");
  assert.equal(authorize.searchParams.get("scope"), "maplestory.characterlist");
  assert.equal(authorize.searchParams.get("client_id"), "qa-client");
  assert.equal(authorize.searchParams.has("client_secret"), false);
  assert.match(start.headers.get("set-cookie"), /Secure; HttpOnly; SameSite=Lax|HttpOnly; Secure; SameSite=Lax/);
  const state = authorize.searchParams.get("state");
  const stateCookie = start.headers.getSetCookie()[0].split(";")[0];
  const callback = "/callback?code=qa-code&state=" + state;
  const invalid = await request(callback + "tampered", { headers: { cookie: stateCookie } });
  assert.equal(invalid.headers.get("location"), site + "/?nexon-login=error");
  assert.equal(exchanges, 0);
  const authorized = await request(callback, { headers: { cookie: stateCookie } });
  assert.equal(authorized.headers.get("location"), site + "/?nexon-login=success");
  const sessionCookie = authorized.headers.getSetCookie().find((cookie) => cookie.startsWith("__Host-mrt-nexon-session=")).split(";")[0];
  assert.equal((await request(callback, { headers: { cookie: stateCookie } })).headers.get("location"), site + "/?nexon-login=error");
  assert.equal(exchanges, 1);

  const headers = { cookie: sessionCookie };
  const session = await request("/session", { headers });
  assert.equal(session.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await session.json(), { enabled: true, signedIn: true, characters: [
    { characterName: "QA 캐릭터", worldName: "루나", jobName: "", level: 280 },
  ] });
  assert.equal((await request("/profile?index=0")).status, 401);
  assert.equal((await request("/profile?index=1", { headers })).status, 400);
  assert.equal((await request("/coodi-equipment?index=0")).status, 401);
  assert.equal((await request("/coodi-equipment?index=1", { headers })).status, 400);
  assert.equal((await request("/coodi-equipment?index=0", { headers })).status, 409);
  const profile = await (await request("/profile?index=0", { headers })).json();
  assert.equal(profile.characterName, "QA 캐릭터");
  assert.equal("ocid" in profile, false);
  const equipment = await request("/coodi-equipment?index=0", { headers });
  assert.equal(equipment.status, 200);
  assert.equal(equipment.headers.get("cache-control"), "private, no-store");
  assert.equal((await equipment.json()).ok, true);
  assert.equal((await request("/logout", { method: "POST", headers: { ...headers, origin: "https://other.example.test" } })).status, 403);
  assert.equal((await request("/logout", { method: "POST", headers: { ...headers, origin: site } })).status, 204);
  assert.equal((await request("/profile?index=0", { headers })).status, 401);
  assert.equal((await request("/coodi-equipment?index=0", { headers })).status, 401);
});
