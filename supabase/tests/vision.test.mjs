import test from "node:test";
import assert from "node:assert/strict";
import { routeAI } from "../functions/food-detect/router.ts";
import { visionProviders, parseVision } from "../functions/food-detect/vision.ts";

const keys = { CLOUDFLARE_ACCOUNT_ID: "account", CLOUDFLARE_API_TOKEN: "cf",
  GROQ_KEY_1: "g", OPENROUTER_KEY: "o" };
const photo = { prompt: "detect", imageBase64: "AQID" };
const foods = { foods: [{ name: "Dal", quantity: 1 }] };
const run = (providers, reserve = async () => true, signal = new AbortController().signal) =>
  routeAI(providers, photo, reserve, signal, 500);

test("uses priority order and normalizes Cloudflare results", async () => {
  const providers = visionProviders(k => keys[k], async (_, init) => {
    assert.equal(JSON.parse(init.body).image, photo.imageBase64);
    return Response.json({ result: { response: JSON.stringify(foods) } });
  });
  assert.deepEqual(providers.map(p => p.dailyBudget), [454,70,50]);
  assert.deepEqual(await run(providers), { data: foods, provider: "cloudflare" });
});

test("429 and invalid food fall through once each", async () => {
  const attempts = [];
  const providers = visionProviders(k => keys[k], async (_, init) => {
    const {model} = JSON.parse(init.body);
    if (!model) return new Response(null, { status: 429 });
    const content = model === "openrouter/free" ? JSON.stringify(foods) : '{"foods":[{}]}';
    return Response.json({ choices: [{ message: { content } }] });
  });
  const result = await run(providers, async id => { attempts.push(id); return true; });
  assert.deepEqual(attempts, ["cloudflare","groq","openrouter"]);
  assert.deepEqual(result, { data: foods, provider: "openrouter" });
});

test("missing keys, disabled providers, duplicates and exhausted budgets skip requests", async () => {
  const env = { GROQ_KEY_1: "g", OPENROUTER_KEY: "o", OPENROUTER_VISION_BUDGET: "0",
    VISION_PROVIDER_ORDER: "openrouter,cloudflare,groq,groq" };
  const providers = visionProviders(k => env[k], async () => { throw new Error("unexpected"); });
  assert.deepEqual(providers.map(p => p.id), ["groq"]);
  assert.equal((await run(providers, async () => false)).reason, "daily_limit_reached");
  assert.equal((await run([])).reason, "provider_unavailable");
});

test("quota database failures and cancellations never trigger fallback", async () => {
  const providers = visionProviders(k => keys[k]);
  await assert.rejects(run(providers, async () => { throw new Error("db"); }), /db/);
  await assert.rejects(run(providers, undefined, AbortSignal.abort()), {name: "AbortError"});
});


test("Cloudflare thalis preserve counts and omit ambiguous sauce", () => {
  const first = parseVision("Naan | 2 pieces\nGulab Jamun | 1 piece\nChana Masala | 1 serving\nAloo Gobi | 1 serving\nRice | 1 serving\nSauce | 1 serving");
  assert.deepEqual(first.foods.map(f => f.quantity), [2,1,1,1,1]);
  assert.equal(first.foods[4].name, "White Rice (Cooked)");
  const second = parseVision("Chana masala | 1\nPoori | 4\nRaita | 1");
  assert.deepEqual(second.foods[1], {name:"Poori", quantity:4});
});
test("rejects gram counts and strips JSON portion overrides", () => {
  assert.throws(() => parseVision("Poori | 400g"));
  assert.throws(() => parseVision("Poori | 0"));
  assert.deepEqual(parseVision('{"foods":[{"name":"Poori","quantity":4,"portion":"400g"}]}').foods,
    [{name:"Poori",quantity:4}]);
  assert.deepEqual(parseVision("NONE").foods, []);
});
import { canonical, alternatives, recipe, enrichScan, rice } from "../functions/food-detect/recognition.ts";

test("recognizes aliases and safe typos without collapsing different dishes", () => {
  for(const alias of ["Poori","पूरी","Poodi"]) assert.equal(canonical(alias),"Puri");
  assert.equal(canonical("Panner Butter Masala"),"Paneer Butter Masala");
  assert.equal(canonical("Mix veg"),"Sabzi (mixed vegetable)");
  assert.notEqual(canonical("fried rice"),rice);
  assert.notEqual(canonical("butter naan"),"Naan");
});
test("history ranks a prior correction first without changing the detection", () => {
  assert.equal(alternatives("Rice",[{detected:rice,chosen:"Veg Biryani"}])[0],"Veg Biryani");
  assert.equal(alternatives("Rice",[])[0],"Vegetable Pulao");
});
test("recipe requires both cooked ingredients and respects total yield", () => {
  const catalog=new Map([[rice,{calories_per_100g:130}]]);
  assert.equal(recipe("Dal Chawal",catalog),undefined);
  catalog.set("Dal (yellow lentils)",{calories_per_100g:90});
  const dish=recipe("Dal Chawal",catalog);
  assert.equal(dish.calories_per_100g,110);
  assert.equal(dish.serving_weight_g,300);
});
test("thali additions stay out of totals, pending candidates remain private", async () => {
  const db={from(table){
    return {select(){return this},eq(field,value){
      if(table==="food_candidates") assert.equal(value,"approved");
      if(table==="photo_feedback") assert.equal(value,"owner");
      return this;
    },order(){return this},limit(){return {data:[]}},in(field,values){
      return {data:table==="ifct_foods"?values.filter(n=>n!=="Unknown").map(name=>({name,serving_unit:"piece",serving_weight_g:40})):[]};
    }};
  }};
  const dishes=parseVision("Poori | 3\nRaita | 1\nDal | 1 | low\nUnknown | 1").foods;
  assert.equal(dishes[2].uncertain,true);
  const result=await enrichScan(db,"owner",dishes,[{name:"Rice",quantity:1}],"cloudflare",new AbortController().signal,async()=>null);
  assert.equal(result.foods.length,3);
  assert.equal(result.foods[0].portion,"3 piece (120g)");
  assert.deepEqual(result.unresolved,["Unknown"]);
  assert.deepEqual(result.missing.map(i=>i.name),[rice,"Vegetable Pulao","Sabzi (mixed vegetable)"]);
});

test("approved nutrients are validated and missing lookups cannot erase a good dish", async () => {
  const nutrition = {calories_per_100g:130,protein_per_100g:4,fat_per_100g:2,carbs_per_100g:24,fiber_per_100g:2};
  const db={from(table){return {
    select(){return this},eq(){return this},order(){return this},limit(){return {data:[]}},
    in(){return {data:table==="food_candidates"?[
      {name:"Reviewed dish",nutrition},
      {name:"Broken dish",nutrition:{...nutrition,calories_per_100g:990}}
    ]:[]}}
  }}};
  const result=await enrichScan(db,"test",parseVision("Reviewed dish | 1\nBroken dish | 1").foods,[],
    "cloudflare",new AbortController().signal,async()=>{throw new Error("timeout")});
  assert.equal(result.foods.length,1);
  assert.equal(result.foods[0].estimate,"Reviewed estimate");
  assert.deepEqual(result.unresolved,["Broken dish"]);
});

test("accepts single-dish introductions and list summaries without parsing prose as food", () => {
  assert.deepEqual(parseVision("There is only one dish on the plate: Fried Egg | 1.").foods,
    [{name:"Fried Egg",quantity:1}]);
  assert.equal(parseVision("* Poori: 3 | High\nThere are 3 dishes.").foods[0].quantity,3);
  assert.throws(()=>parseVision("An unrelated sentence."));
});

test("provider diagnostics distinguish format, HTTP and budget without leaking response bodies", async () => {
  const events = [];
  const providers = visionProviders(k => keys[k], async (_, init) => {
    if (!JSON.parse(init.body).model) return Response.json({result:{response:"private invalid content"}});
    return new Response("sensitive", {status:503});
  });
  await routeAI(providers, photo, async id => id !== "openrouter", new AbortController().signal, 1000,
    e => events.push(e));
  assert.deepEqual(events.map(e => e.status), ["invalid_format", "Vision HTTP 503", "budget_exhausted"]);
  assert.ok(events.every(e => e.ms >= 0));
  assert.doesNotMatch(JSON.stringify(events), /sensitive|private/);
});

test("a timed-out attempt records the reason and moves on", async () => {
  const events = [];
  const slow = {id:"slow",dailyBudget:1,timeoutMs:5,run:async () => {
    await new Promise(resolve => setTimeout(resolve, 20));
    return foods;
  }};
  const result = await routeAI([slow, {...slow,id:"fast",timeoutMs:1000,run:async () => foods}],
    photo, async () => true, new AbortController().signal, 1000, e => events.push(e));
  assert.equal(result.provider, "fast");
  assert.deepEqual(events.map(e => e.status), ["timeout", "ok"]);
});
