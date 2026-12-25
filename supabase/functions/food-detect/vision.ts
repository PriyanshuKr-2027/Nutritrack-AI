import { RateLimited, type AiProvider } from "./router.ts";

type Env = (name: string) => string | undefined;
type Photo = { prompt: string; imageBase64: string };
type Detection = {
  foods: { name: string; quantity: number; uncertain?: boolean }[];
  meal_type?: string;
};
type VisionProvider = AiProvider<Photo, Detection>;

export function visionProviders(env: Env, request = fetch): VisionProvider[] {
  const account = env("CLOUDFLARE_ACCOUNT_ID");
  const groqKey = env("GROQ_API_KEY") || [1, 2, 3, 4].map((n) => env("GROQ_KEY_" + n)).find(Boolean);
  const registry = new Map<string, VisionProvider>();

  function register(
    id: string,
    key: string | undefined,
    defaultBudget: number,
    endpoint: string,
    encode: (photo: Photo) => object,
    decode: (body: any) => unknown,
  ) {
    const budget = Number(env(id.toUpperCase() + "_VISION_BUDGET") ?? defaultBudget);
    if (!key || !Number.isSafeInteger(budget) || budget <= 0) return;
    registry.set(id, {
      id,
      dailyBudget: budget,
      timeoutMs: id === "cloudflare" ? 7500 : undefined,
      async run(photo, signal) {
        const response = await request(endpoint, {
          method: "POST",
          signal,
          redirect: "error",
          headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
          body: JSON.stringify({ temperature: 0.2, max_tokens: 180, ...encode(photo) }),
        });
        if (!response.ok) {
          await response.body?.cancel();
          if (response.status === 429) throw new RateLimited();
          throw new Error("Vision HTTP " + response.status);
        }
        const content = decode(await response.json());
        if (typeof content !== "string") throw new Error("Missing content");
        return parseVision(content);
      },
    });
  }

  const cfModel = env("CLOUDFLARE_VISION_MODEL") || "@cf/meta/llama-3.2-11b-vision-instruct";
  register(
    "cloudflare",
    account && env("CLOUDFLARE_API_TOKEN"),
    454,
    "https://api.cloudflare.com/client/v4/accounts/" + account + "/ai/run/" + cfModel,
    ({ prompt, imageBase64 }) => ({ prompt, image: imageBase64 }),
    (body) => body.result?.response,
  );

  function chat(model: string, options = {}) {
    return ({ prompt, imageBase64 }: Photo) => ({
      model,
      ...options,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: prompt },
            { type: "image_url", image_url: { url: "data:image/jpeg;base64," + imageBase64 } },
          ],
        },
      ],
    });
  }
  const message = (body: any) => body.choices?.[0]?.message?.content;
  register(
    "groq",
    groqKey,
    70,
    "https://api.groq.com/openai/v1/chat/completions",
    chat(env("GROQ_VISION_MODEL") || "qwen/qwen3.8-27b", { reasoning_effort: "none" }),
    message,
  );
  register(
    "openrouter",
    env("OPENROUTER_KEY"),
    50,
    "https://openrouter.ai/api/v1/chat/completions",
    chat(env("OPENROUTER_VISION_MODEL") || "openrouter/free"),
    message,
  );

  const order = env("VISION_PROVIDER_ORDER") ?? "cloudflare,groq,openrouter";
  return [...new Set(order.split(",").map((id) => id.trim()))]
    .map((id) => registry.get(id))
    .filter((p): p is VisionProvider => !!p);
}
export function extractJsonObject(rawContent: string): any {
  const trimmed = (rawContent || "").trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start !== -1 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1));
    }
    throw new Error("Model returned invalid JSON");
  }
}

// Never pass model-provided grams, nutrition or serving labels to lookupNutrition.
export function parseVision(content: string): Detection {
  const text = content.trim();
  if (/^none[.!]?$/i.test(text)) return { foods: [] };
  const rows = text.includes("{")
    ? extractJsonObject(text)?.foods
    : text
        .split(/\r?\n/)
        .filter((line) => line.trim() && !/^\s*(?:there are \d+ .*dishes.*\.|(?:here (?:are|is)|visible dishes|food items)[^|]*:)\s*$/i.test(line))
        .map((line) => {
          const match = line
            .replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "")
            .replaceAll("**", "")
            .replace(/^(?:there (?:is|are)|the (?:dish|image|plate)|dish\b|food\b|here (?:is|are))[^|:]*:\s*(?=[^|:]+\|)/i, "")
            .replace(/[.;]\s*$/, "")
            .match(
              /^([^|:]+?)\s*[|:]\s*(\d+(?:\.\d+)?)\s*(?:pieces?|pcs?|bowls?|servings?|katoris?)?\s*(?:\|\s*(high|medium|low|unsure|sure|uncertain))?\s*$/i,
            );
          if (!match) throw new Error("Invalid dish line");
          return { name: match[1], quantity: Number(match[2]), confidence: match[3] };
        });
  if (!Array.isArray(rows) || rows.length > 30) throw new Error("Invalid foods");
  const foods = rows.map((row) => {
    const name = typeof row?.name === "string" ? row.name.trim() : "";
    const quantity = Number(row?.quantity ?? 1);
    if (
      !name ||
      name.length > 100 ||
      /\d\s*(?:g|kg|grams?|ml)\b/i.test(name) ||
      !(quantity > 0 && quantity <= 30)
    )
      throw new Error("Invalid dish");
    // The catalog has multiple exact aliases for Rice. Resolve a stable cooked default.
    return {
      name: /^rice$/i.test(name) ? "White Rice (Cooked)" : name,
      quantity,
      ...(/^(low|medium|uncertain|unsure)$/i.test(row.confidence) ? { uncertain: true } : {}),
    };
  });
  // Avoid matching a generic sauce to unrelated catalog entries such as egg sauce.
  return { foods: foods.filter((food) => !/^(sauce|gravy)$/i.test(food.name)) };
}
