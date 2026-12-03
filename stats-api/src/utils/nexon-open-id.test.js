import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchNexonOpenIdCharacters } from "./nexon-open-id.js";

test("returns only the fields needed by the character picker across multiple accounts", async (t) => {
  const upstream = t.mock.method(globalThis, "fetch", async () => Response.json({
    account_list: [
      {
        account_id: "private-account-a",
        character_list: [
          { ocid: "private-character-a", character_name: "아델", world_name: "루나", character_class: "아델", character_level: 280 },
        ],
      },
      {
        account_id: "private-account-b",
        character_list: [
          { ocid: "private-character-b", character_name: "제로", world_name: "스카니아", character_class: "제로", character_level: 260 },
        ],
      },
    ],
  }));
  assert.deepEqual(await fetchNexonOpenIdCharacters("test-access-token"), [
    { characterName: "아델", worldName: "루나", jobName: "아델", level: 280 },
    { characterName: "제로", worldName: "스카니아", jobName: "제로", level: 260 },
  ]);
  const [url, options] = upstream.mock.calls[0].arguments;
  assert.equal(url, "https://open.api.nexon.com/maplestory/v1/character/list");
  assert.deepEqual(options.headers, { Authorization: "Bearer test-access-token" });
  assert.equal(options.redirect, "error");
});

test("rejects expired authorization without forwarding the upstream response body", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response("private debug payload", { status: 403 }));
  await assert.rejects(fetchNexonOpenIdCharacters("test-expired"), {
    statusCode: 403,
    message: "Nexon Open ID character list request failed.",
  });
});
