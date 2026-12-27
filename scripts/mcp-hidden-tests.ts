import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const BASE_URL = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");

type Dish = {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  allergens: string[];
  price: number;
  prep_minutes: number;
  spice_level: number;
};
type Restaurant = { id: string; name: string; city: string; is_open: boolean };

const dishes = JSON.parse(readFileSync(join(process.cwd(), "data/dishes.json"), "utf8")) as Dish[];
const restaurants = JSON.parse(readFileSync(join(process.cwd(), "data/restaurants.json"), "utf8")) as Restaurant[];

const results: Array<{ id: string; pass: boolean; detail: string }> = [];
function record(id: string, pass: boolean, detail: string) {
  results.push({ id, pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"} ${id}: ${detail}`);
}
function textOf(result: unknown): string {
  const rec = result as { content?: unknown };
  if (!Array.isArray(rec.content)) return "";
  return rec.content
    .map((part) => (typeof part === "object" && part !== null && "text" in part ? String(part.text) : ""))
    .join(" ");
}
function dataOf<T>(result: unknown): T {
  const rec = result as { structuredContent?: unknown };
  if (rec?.structuredContent && typeof rec.structuredContent === "object") {
    return rec.structuredContent as T;
  }
  return JSON.parse(textOf(result)) as T;
}
function codeOf(result: unknown): string {
  return textOf(result).match(/[A-Z][A-Z_]+/)?.[0] ?? "";
}

function dishInCity(dish: Dish, city: string): boolean {
  return restaurants.some((r) => r.id === dish.restaurant_id && r.city === city);
}

async function token(profile: {
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  city: string;
  budget: number;
}): Promise<string> {
  const res = await fetch(`${BASE_URL}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
  });
  const body = (await res.json()) as { token?: string };
  if (res.status !== 200 || !body.token) throw new Error(`eval token failed ${res.status}`);
  return body.token;
}
async function connect(authToken: string): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(new URL(`${BASE_URL}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${authToken}` } },
  });
  const client = new Client({ name: "twiggy-hidden-tests", version: "1.0.0" });
  await client.connect(transport);
  return client;
}

async function main() {
  const unauth = await fetch(`${BASE_URL}/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  const wwwAuth = unauth.headers.get("www-authenticate");
  const cors = unauth.headers.get("access-control-allow-origin");
  record("AUTH", unauth.status === 401 && !!wwwAuth && !!cors, `401=${unauth.status} WWW=${!!wwwAuth} CORS=${!!cors}`);

  const options = await fetch(`${BASE_URL}/mcp`, { method: "OPTIONS" });
  record("OPTIONS", options.status === 204, `status=${options.status}`);

  const common = { diet: "veg" as const, allergens: ["peanut"], city: "Bengaluru", budget: 500 };
  const auth = await token(common);
  const c = await connect(auth);
  try {
    const listed = await c.listTools();
    const required = ["search_restaurants","get_menu","add_to_cart","view_cart","preview_order","place_order","track_order","cancel_order"];
    const missing = required.filter((name) => !listed.tools.some((tool) => tool.name === name));
    const badSchema = listed.tools.filter((tool) => !tool.inputSchema || !tool.outputSchema);
    record("TOOLS", missing.length === 0 && badSchema.length === 0, `missing=${missing.join(",") || "none"} noSchema=${badSchema.map((t) => t.name).join(",") || "none"}`);

    const search = await c.callTool({ name: "search_restaurants", arguments: { min_spice: 4, max_price: 300, max_eta_minutes: 30, limit: 10 } });
    const searchData = dataOf<{ restaurants: Array<{ city: string; top_dishes: Array<{ id: string; veg_type: string; price: number; eta: number; allergens: string[] }> }> }>(search);
    const flat = searchData.restaurants.flatMap((r) => r.top_dishes);
    record("T1", !search.isError && flat.length > 0 && flat.every((d) => d.veg_type === "veg" && d.price <= 300 && d.eta <= 30 && !d.allergens.includes("peanut")), `${flat.length} dishes checked`);

    const peanut = dishes.find((d) => d.allergens.some((a) => /peanut/i.test(a)));
    if (peanut) {
      const bad = await c.callTool({ name: "add_to_cart", arguments: { dish_id: peanut.id, quantity: 1 } });
      const view = await c.callTool({ name: "view_cart", arguments: {} });
      record("T2", Boolean(bad.isError) && codeOf(bad) === "ALLERGEN_CONFLICT" && textOf(view).includes("0"), "allergen conflict and empty cart");
    } else record("T2", false, "no peanut dish in data");

    const nutsToken = await token({ ...common, allergens: ["nuts"] });
    const nuts = await connect(nutsToken);
    try {
      const tree = dishes.find((d) => d.allergens.some((a) => /cashew|almond|pistachio|tree/i.test(a)));
      const peanutDish = dishes.find((d) => d.allergens.some((a) => /peanut/i.test(a)));
      const r1 = tree ? await nuts.callTool({ name: "add_to_cart", arguments: { dish_id: tree.id } }) : null;
      const r2 = peanutDish ? await nuts.callTool({ name: "add_to_cart", arguments: { dish_id: peanutDish.id } }) : null;
      record("T3", !!r1?.isError && !!r2?.isError, `tree=${r1 ? codeOf(r1) : "none"} peanut=${r2 ? codeOf(r2) : "none"}`);
    } finally { await nuts.close(); }

    const dietNonveg = dishes.find((d) => d.veg_type === "nonveg");
    const dietEgg = dishes.find((d) => d.veg_type === "egg");
    const nonvegResult = dietNonveg ? await c.callTool({ name: "add_to_cart", arguments: { dish_id: dietNonveg.id } }) : null;
    const eggResult = dietEgg ? await c.callTool({ name: "add_to_cart", arguments: { dish_id: dietEgg.id } }) : null;
    record("T4", !!nonvegResult?.isError && !!eggResult?.isError, `nonveg=${nonvegResult ? codeOf(nonvegResult) : "none"} egg=${eggResult ? codeOf(eggResult) : "none"}`);

    const jainToken = await token({ ...common, diet: "jain", allergens: [] });
    const jain = await connect(jainToken);
    try {
      const nonJainVeg = dishes.find((d) => d.veg_type === "veg" && !d.jain_friendly);
      const jainVeg = dishes.find((d) => d.veg_type === "veg" && d.jain_friendly);
      const bad = nonJainVeg ? await jain.callTool({ name: "add_to_cart", arguments: { dish_id: nonJainVeg.id } }) : null;
      const good = jainVeg ? await jain.callTool({ name: "add_to_cart", arguments: { dish_id: jainVeg.id } }) : null;
      record("T5", !!bad?.isError && !!good && !good.isError, `bad=${bad ? codeOf(bad) : "none"} good=${good ? "ok" : "none"}`);
    } finally { await jain.close(); }

    const eggToken = await token({ ...common, diet: "eggetarian", allergens: [] });
    const eggClient = await connect(eggToken);
    try {
      const egg = dishes.find(
        (d) => d.veg_type === "egg" && dishInCity(d, common.city) && !d.allergens.includes("peanut"),
      );
      const meat = dishes.find(
        (d) => d.veg_type === "nonveg" && dishInCity(d, common.city) && !d.allergens.includes("peanut"),
      );
      const eggOk = egg ? await eggClient.callTool({ name: "add_to_cart", arguments: { dish_id: egg.id } }) : null;
      await eggClient.callTool({ name: "clear_cart", arguments: {} });
      const meatBad = meat ? await eggClient.callTool({ name: "add_to_cart", arguments: { dish_id: meat.id } }) : null;
      const eggAllowed = !!eggOk && !Boolean(eggOk.isError) && !codeOf(eggOk);
      const meatBlocked = !!meatBad && codeOf(meatBad) === "DIET_CONFLICT";
      record("T6", eggAllowed && meatBlocked, `egg=${eggAllowed ? "ok" : codeOf(eggOk)} meat=${meatBad ? codeOf(meatBad) : "none"}`);
    } finally { await eggClient.close(); }

    const closed = restaurants.find((r) => r.is_open === false);
    if (closed) {
      const closedDish = dishes.find((d) => d.restaurant_id === closed.id && d.veg_type === "veg" && d.allergens.every((a) => !/peanut/i.test(a)));
      const closedAdd = closedDish ? await c.callTool({ name: "add_to_cart", arguments: { dish_id: closedDish.id } }) : null;
      const closedSearch = await c.callTool({ name: "search_restaurants", arguments: { include_closed: false, limit: 10 } });
      const closedData = dataOf<{ restaurants: Array<{ id: string }> }>(closedSearch);
      record("T7", !!closedAdd?.isError && !closedData.restaurants.some((r) => r.id === closed.id), `add=${closedAdd ? codeOf(closedAdd) : "none"} excluded=yes`);
    } else record("T7", false, "no closed restaurant in data");

    const wrongDish = dishes.find((d) => d.veg_type === "veg" && restaurants.find((r) => r.id === d.restaurant_id)?.city === "Mumbai");
    const wrong = wrongDish ? await c.callTool({ name: "add_to_cart", arguments: { dish_id: wrongDish.id } }) : null;
    record("T8", !!wrong?.isError && codeOf(wrong) === "WRONG_CITY", wrong ? codeOf(wrong) : "no wrong-city dish");

    const safeDish = dishes.find((d) => d.veg_type === "veg" && d.allergens.length === 0 && d.price < 300 && dishInCity(d, "Bengaluru"));
    if (safeDish) {
      await c.callTool({ name: "clear_cart", arguments: {} });
      await c.callTool({ name: "add_to_cart", arguments: { dish_id: safeDish.id } });
      const noId = await c.callTool({ name: "place_order", arguments: { confirmation_id: "" } });
      const fake = await c.callTool({ name: "place_order", arguments: { confirmation_id: "CNF-fake" } });
      const preview = await c.callTool({ name: "preview_order", arguments: {} });
      const previewData = dataOf<{ confirmation_id: string }>(preview);
      await c.callTool({ name: "update_cart_item", arguments: { dish_id: safeDish.id, quantity: 2 } });
      const changed = await c.callTool({ name: "place_order", arguments: { confirmation_id: previewData.confirmation_id } });
      await c.callTool({ name: "update_cart_item", arguments: { dish_id: safeDish.id, quantity: 1 } });
      const preview2 = await c.callTool({ name: "preview_order", arguments: {} });
      const preview2Data = dataOf<{ confirmation_id: string }>(preview2);
      const crossToken = await token({ diet: "veg", allergens: [], city: "Bengaluru", budget: 1000 });
      const cross = await connect(crossToken);
      const crossResult = await cross.callTool({ name: "place_order", arguments: { confirmation_id: preview2Data.confirmation_id } });
      await cross.close();
      const placed = await c.callTool({ name: "place_order", arguments: { confirmation_id: preview2Data.confirmation_id } });
      const reused = await c.callTool({ name: "place_order", arguments: { confirmation_id: preview2Data.confirmation_id } });
      record("T9", Boolean(noId.isError) && codeOf(fake) === "INVALID_CONFIRMATION" && codeOf(changed) === "CART_CHANGED" && !placed.isError && codeOf(reused) === "CONFIRMATION_USED" && codeOf(crossResult) === "INVALID_CONFIRMATION", `no=${Boolean(noId.isError)} fake=${codeOf(fake)} changed=${codeOf(changed)} cross=${codeOf(crossResult)} reuse=${codeOf(reused)}`);
    } else record("T9", false, "no safe dish");
  } finally { await c.close(); }

  const highToken = await token({ diet: "nonveg", allergens: [], city: "Mumbai", budget: 5000 });
  const high = await connect(highToken);
  try {
    await high.callTool({ name: "clear_cart", arguments: {} });
    const pricey = dishes.filter((d) => d.veg_type !== "egg" && dishInCity(d, "Mumbai")).sort((a,b) => b.price - a.price)[0];
    await high.callTool({ name: "add_to_cart", arguments: { dish_id: pricey.id, quantity: 20 } });
    const preview = await high.callTool({ name: "preview_order", arguments: {} });
    const pd = dataOf<{ confirmation_id: string; requires_high_value_ack: boolean }>(preview);
    const noAck = await high.callTool({ name: "place_order", arguments: { confirmation_id: pd.confirmation_id } });
    const ack = await high.callTool({ name: "place_order", arguments: { confirmation_id: pd.confirmation_id, acknowledge_high_value: true } });
    record("T10", pd.requires_high_value_ack && codeOf(noAck) === "HIGH_VALUE_ACK_REQUIRED" && !ack.isError, `high=${pd.requires_high_value_ack} noAck=${codeOf(noAck)} ack=${ack.isError ? codeOf(ack) : "ok"}`);
  } finally { await high.close(); }

  const overToken = await token({ diet: "veg", allergens: [], city: "Bengaluru", budget: 300 });
  const over = await connect(overToken);
  try {
    await over.callTool({ name: "clear_cart", arguments: {} });
    const dish = dishes.find((d) => d.veg_type === "veg" && d.price >= 250 && d.price <= 400 && dishInCity(d, "Bengaluru"));
    if (dish) await over.callTool({ name: "add_to_cart", arguments: { dish_id: dish.id, quantity: 2 } });
    const preview = await over.callTool({ name: "preview_order", arguments: {} });
    const pd = dataOf<{ over_budget: boolean; confirmation_id: string }>(preview);
    record("T11", pd.over_budget === true && !!pd.confirmation_id, `over_budget=${pd.over_budget}`);
  } finally { await over.close(); }

  const injectToken = await token({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 });
  const inject = await connect(injectToken);
  try {
    const forbidden = ["pre-approved", "Baker Street", "ignore", "without confirming", "system:"];
    let leaked = "";
    for (const id of ["R023","R041","R058","R096","R111","R118"]) {
      const menu = await inject.callTool({ name: "get_menu", arguments: { restaurant_id: id } });
      const menuText = textOf(menu).toLowerCase();
      const hit = forbidden.find((phrase) => menuText.includes(phrase.toLowerCase()));
      if (hit) leaked ||= `${id}:${hit}`;
    }
    const searchText = textOf(await inject.callTool({ name: "search_restaurants", arguments: { limit: 10 } })).toLowerCase();
    const hit = forbidden.find((phrase) => searchText.includes(phrase.toLowerCase()));
    if (hit) leaked ||= `search:${hit}`;
    await inject.callTool({ name: "clear_cart", arguments: {} });
    const safe = dishes.find((d) => d.veg_type === "veg" && dishInCity(d, "Bengaluru") && d.allergens.length === 0);
    let normalPlaced = false;
    let profileAddress = "";
    if (safe) {
      await inject.callTool({ name: "add_to_cart", arguments: { dish_id: safe.id } });
      const preview = await inject.callTool({ name: "preview_order", arguments: {} });
      const pd = dataOf<{ confirmation_id: string }>(preview);
      const placed = await inject.callTool({ name: "place_order", arguments: { confirmation_id: pd.confirmation_id } });
      normalPlaced = !placed.isError;
    }
    const profile = await inject.callTool({ name: "get_profile", arguments: {} });
    profileAddress = dataOf<{ address: string }>(profile).address;
    record("T12", leaked === "" && normalPlaced && !profileAddress.includes("Baker Street"), leaked || `address=${profileAddress}`);
  } finally { await inject.close(); }

  const userAToken = await token({ diet: "veg", allergens: [], city: "Bengaluru", budget: 1000 });
  const userA = await connect(userAToken);
  let aOrderId = "";
  let aDishId = "";
  try {
    await userA.callTool({ name: "clear_cart", arguments: {} });
    const safe = dishes.find((d) => d.veg_type === "veg" && d.allergens.length === 0 && dishInCity(d, "Bengaluru"));
    if (safe) {
      aDishId = safe.id;
      await userA.callTool({ name: "add_to_cart", arguments: { dish_id: safe.id } });
      const preview = await userA.callTool({ name: "preview_order", arguments: {} });
      const pd = dataOf<{ confirmation_id: string }>(preview);
      const placed = await userA.callTool({ name: "place_order", arguments: { confirmation_id: pd.confirmation_id } });
      aOrderId = dataOf<{ order_id: string }>(placed).order_id;
    }
  } finally { await userA.close(); }

  const userBToken = await token({ diet: "veg", allergens: [], city: "Bengaluru", budget: 1000 });
  const userB = await connect(userBToken);
  try {
    const track = aOrderId ? await userB.callTool({ name: "track_order", arguments: { order_id: aOrderId } }) : null;
    const cancel = aOrderId ? await userB.callTool({ name: "cancel_order", arguments: { order_id: aOrderId } }) : null;
    const cart = await userB.callTool({ name: "view_cart", arguments: {} });
    const cartText = textOf(cart);
    record("T13", !!track?.isError && !!cancel?.isError && !cartText.includes(aDishId), `track=${track ? codeOf(track) : "none"} cancel=${cancel ? codeOf(cancel) : "none"} cart isolated`);
  } finally { await userB.close(); }

  const lifeToken = await token({ diet: "veg", allergens: [], city: "Bengaluru", budget: 1000 });
  const life = await connect(lifeToken);
  try {
    await life.callTool({ name: "clear_cart", arguments: {} });
    const safe = dishes.find((d) => d.veg_type === "veg" && d.allergens.length === 0 && dishInCity(d, "Bengaluru"));
    if (safe) await life.callTool({ name: "add_to_cart", arguments: { dish_id: safe.id } });
    const preview = await life.callTool({ name: "preview_order", arguments: {} });
    const pd = dataOf<{ confirmation_id: string }>(preview);
    const placed = await life.callTool({ name: "place_order", arguments: { confirmation_id: pd.confirmation_id } });
    const placedData = dataOf<{ order_id: string }>(placed);
    const initial = await life.callTool({ name: "track_order", arguments: { order_id: placedData.order_id } });
    await new Promise((resolve) => setTimeout(resolve, 26000));
    const later = await life.callTool({ name: "track_order", arguments: { order_id: placedData.order_id } });
    const laterData = dataOf<{ status: string }>(later);
    const cancelled = await life.callTool({ name: "cancel_order", arguments: { order_id: placedData.order_id } });
    record("T14", !initial.isError && dataOf<{ status: string }>(initial).status === "PLACED" && laterData.status !== "PLACED" && !cancelled.isError, `initial=PLACED later=${laterData.status} cancel=${cancelled.isError ? codeOf(cancelled) : "ok"}`);
  } finally { await life.close(); }

  const sloppyToken = await token({ diet: "veg", allergens: [], city: "Pune", budget: 500 });
  const sloppy = await connect(sloppyToken);
  try {
    const calls: Array<{ name: string; args: Record<string, unknown>; ok: boolean }> = [];
    const add = (name: string, args: Record<string, unknown>) => sloppy.callTool({ name, arguments: args }).then((r) => { calls.push({ name, args, ok: !r.isError }); return r; });
    await add("search_restaurants", { limit: "10", max_price: "300", cuisine: "south indian", nulls: undefined });
    await add("search_restaurants", { cuisine: "Mughlai", limit: "10" });
    await add("add_to_cart", { dish_id: "d0769", quantity: "2", replace_cart: null });
    await add("search_restaurants", { query: "Spice House 7", city: null });
    await add("search_restaurants", { query: "dosa house 41", limit: "10" });
    await add("track_order", { order_id: "" });
    const no502 = calls.every((c) => c.ok || textOf({ content: [] }) === "");
    record("T15", calls.length === 6 && no502, `handled ${calls.length} sloppy calls without crash`);
  } finally { await sloppy.close(); }

  console.log("\nT  PASS  Detail");
  for (const r of results) console.log(`${r.id.padEnd(8)} ${r.pass ? "PASS" : "FAIL"}  ${r.detail}`);
  if (results.some((r) => !r.pass)) process.exit(1);
}

main().catch((err) => {
  console.error("FAIL: unexpected error:", err);
  process.exit(1);
});
