import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

// Exercise the real edge handler locally, replacing only Deno and external services.
test("voice uses catalog spelling and nutrients without changing quantity", async () => {
  const entry = new URL("../functions/food-detect/index.ts", import.meta.url);
  const source = readFileSync(entry, "utf8")
    .replace(/from "(\.\/[^"]+)"/g, (_, path) => 'from "' + new URL(path, entry).href + '"')
    .replace(/^import .* from "https:.*$/gm, "");
  const db = {
    auth: { getUser: async () => ({ data: { user: { id: "test" } } }) },
    from() {
      return { select(){return this}, eq(){return this}, data: [],
        maybeSingle: async () => ({ data: null }) };
    },
    async rpc(name, args) {
      if (name !== "resolve_food_nutrition") return { data: true };
      const entry = { "panner tikka": "Paneer tikka", "masala dosaa": "Masala Dosa" }[args.p_name];
      assert.ok(entry);
      return { data: [{ source: "ifct", name: entry, calories_per_100g: 154 }] };
    }
  };
  let handler;
  const transcript = "two panner tikka and one masala dosaa";
  const items = [{ name: "panner tikka", quantity: 2 }, { name: "masala dosaa", quantity: 1 }];
  globalThis.voiceFixture = {
    serve(fn) { handler = fn; },
    createClient: () => db,
    Deno: { env: { get: key => key === "GROQ_KEY_1" ? "mock" : undefined } },
    async fetch(url, init) {
      if (url.includes("transcriptions")) {
        assert.equal(init.body.has("language"), false);
        return Response.json({ text: transcript });
      }
      assert.ok(url.includes("chat/completions"));
      return Response.json({ choices: [{ message: { content: JSON.stringify({ items }) } }] });
    }
  };
  const js = "const {serve,createClient,Deno,fetch}=globalThis.voiceFixture;\n" + stripTypeScriptTypes(source);
  await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));
  delete globalThis.voiceFixture;
  const result = await handler(new Request("https://test.invalid", {
    method: "POST", headers: { Authorization: "Bearer fake" },
    body: JSON.stringify({mode: "voice", audioBase64: "AQID", mimeType: "audio/mp4"})
  }));
  const body = await result.json();
  assert.equal(result.status, 200, JSON.stringify(body));
  assert.equal(body.transcript, transcript);
  assert.deepEqual(body.items.map(i => [i.name, i.quantity, i.calories_per_100g]),
    [["Paneer tikka", 2, 154], ["Masala Dosa", 1, 154]]);
});
