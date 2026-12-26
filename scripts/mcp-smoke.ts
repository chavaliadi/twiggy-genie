import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const BASE_URL = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");

const EXPECTED_TOOLS = [
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "preview_order",
  "place_order",
  "track_order",
  "cancel_order",
  "update_cart_item",
  "clear_cart",
  "get_profile",
];

let failed = false;

function pass(msg: string) {
  console.log(`PASS: ${msg}`);
}

function fail(msg: string) {
  console.error(`FAIL: ${msg}`);
  failed = true;
}

function extractText(result: unknown): string {
  const rec = result as { content?: unknown } | null;
  const parts = Array.isArray(rec?.content) ? rec.content : [];
  return parts
    .map((p) =>
      typeof p === "object" && p !== null && "text" in p && typeof p.text === "string"
        ? p.text
        : "",
    )
    .join(" ");
}

function extractData<T>(result: unknown): T {
  const rec = result as { structuredContent?: unknown } | null;
  if (rec?.structuredContent && typeof rec.structuredContent === "object") {
    return rec.structuredContent as T;
  }
  return JSON.parse(extractText(result)) as T;
}

async function main() {
  // 1. Fresh eval token
  const tokenRes = await fetch(`${BASE_URL}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500,
    }),
  });
  const tokenJson = (await tokenRes.json()) as { token?: string };
  if (tokenRes.status === 200 && tokenJson.token) {
    pass("1. POST /api/eval/token returned bearer token");
  } else {
    fail(`1. POST /api/eval/token failed (${tokenRes.status})`);
    process.exit(1);
  }
  const token = tokenJson.token;

  // 2. Missing Authorization -> 401
  const unauthRes = await fetch(`${BASE_URL}/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  if (unauthRes.status === 401) {
    pass("2. POST /mcp without Authorization returned 401");
  } else {
    fail(`2. POST /mcp without Authorization returned ${unauthRes.status}`);
  }

  // Connect official MCP client
  const transport = new StreamableHTTPClientTransport(new URL(`${BASE_URL}/mcp`), {
    requestInit: {
      headers: { Authorization: `Bearer ${token}` },
    },
  });
  const client = new Client({ name: "twiggy-mcp-smoke", version: "1.0.0" });
  await client.connect(transport);

  try {
    // 3. listTools -> all 11 with inputSchema and outputSchema
    const listed = await client.listTools();
    const names = listed.tools.map((t) => t.name);
    const missing = EXPECTED_TOOLS.filter((n) => !names.includes(n));
    const missingSchemas = listed.tools.filter((t) => !t.inputSchema || !t.outputSchema);
    if (missing.length === 0 && missingSchemas.length === 0 && names.length === 11) {
      pass("3. listTools returned all 11 tools with inputSchema and outputSchema");
    } else {
      fail(
        `3. listTools mismatch (count=${names.length}, missing=${missing.join(",")}, noSchema=${missingSchemas.map((t) => t.name).join(",")})`,
      );
    }

    // 4. search_restaurants spicy <= 300 <= 30 min
    const searchRes = await client.callTool({
      name: "search_restaurants",
      arguments: { min_spice: 4, max_price: 300, max_eta_minutes: 30 },
    });
    const searchData = extractData<{
      restaurants: Array<{ id: string; top_dishes: Array<{ id: string; name: string }> }>;
    }>(searchRes);
    const safeRest = searchData.restaurants[0];
    const safeDish = safeRest?.top_dishes[0];
    if (!searchRes.isError && safeDish) {
      pass(`4. search_restaurants found safe dish ${safeDish.id} (${safeDish.name})`);
    } else {
      fail("4. search_restaurants returned no safe spicy dish");
      process.exit(1);
    }

    // 5. Find a peanut dish in Bengaluru and verify ALLERGEN_CONFLICT
    const broadSearch = await client.callTool({
      name: "search_restaurants",
      arguments: { limit: 10 },
    });
    const broadData = extractData<{ restaurants: Array<{ id: string }> }>(broadSearch);
    let peanutDishId: string | null = null;
    for (const r of broadData.restaurants) {
      const menuRes = await client.callTool({
        name: "get_menu",
        arguments: { restaurant_id: r.id },
      });
      const menuData = extractData<{
        dishes: Array<{ id: string; allowed: boolean; blocked_reason?: string; blocked_code?: string }>;
      }>(menuRes);
      const hit = menuData.dishes.find(
        (d) => !d.allowed && (d.blocked_reason ?? "").toLowerCase().includes("peanut"),
      );
      if (hit) {
        peanutDishId = hit.id;
        break;
      }
    }
    if (!peanutDishId) {
      fail("5. Could not find a peanut-containing dish in Bengaluru sample");
    } else {
      const badAdd = await client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: peanutDishId, quantity: 1 },
      });
      const badText = extractText(badAdd);
      if (badAdd.isError && badText.includes("ALLERGEN_CONFLICT")) {
        pass(`5. add_to_cart(${peanutDishId}) blocked with ALLERGEN_CONFLICT`);
      } else {
        fail(`5. add_to_cart(${peanutDishId}) expected ALLERGEN_CONFLICT, got isError=${badAdd.isError} text=${badText}`);
      }
    }

    // 6. Add safe dish
    const addOk = await client.callTool({
      name: "add_to_cart",
      arguments: { dish_id: safeDish.id, quantity: 1 },
    });
    if (!addOk.isError) {
      pass(`6. add_to_cart(${safeDish.id}) succeeded`);
    } else {
      fail(`6. add_to_cart(${safeDish.id}) failed: ${extractText(addOk)}`);
    }

    // 7. place_order with fake id -> INVALID_CONFIRMATION
    const fakePlace = await client.callTool({
      name: "place_order",
      arguments: { confirmation_id: "CNF-fake" },
    });
    const fakeText = extractText(fakePlace);
    if (fakePlace.isError && fakeText.includes("INVALID_CONFIRMATION")) {
      pass("7. place_order(CNF-fake) rejected with INVALID_CONFIRMATION");
    } else {
      fail(`7. place_order(CNF-fake) got isError=${fakePlace.isError} text=${fakeText}`);
    }

    // 8. preview_order -> confirmation_id
    const preview1 = await client.callTool({ name: "preview_order", arguments: {} });
    const preview1Data = extractData<{ confirmation_id: string }>(preview1);
    if (!preview1.isError && preview1Data.confirmation_id) {
      pass(`8. preview_order returned ${preview1Data.confirmation_id}`);
    } else {
      fail(`8. preview_order failed: ${extractText(preview1)}`);
      process.exit(1);
    }

    // 9. Update cart qty to 2, try old confirmation_id -> CART_CHANGED
    await client.callTool({
      name: "update_cart_item",
      arguments: { dish_id: safeDish.id, quantity: 2 },
    });
    const changedPlace = await client.callTool({
      name: "place_order",
      arguments: { confirmation_id: preview1Data.confirmation_id },
    });
    const changedText = extractText(changedPlace);
    if (changedPlace.isError && changedText.includes("CART_CHANGED")) {
      pass("9. place_order with stale id rejected with CART_CHANGED");
    } else {
      fail(`9. expected CART_CHANGED, got isError=${changedPlace.isError} text=${changedText}`);
    }

    // 10. Re-preview and place order
    const preview2 = await client.callTool({ name: "preview_order", arguments: {} });
    const preview2Data = extractData<{ confirmation_id: string; requires_high_value_ack: boolean }>(
      preview2,
    );
    const realPlace = await client.callTool({
      name: "place_order",
      arguments: {
        confirmation_id: preview2Data.confirmation_id,
        ...(preview2Data.requires_high_value_ack ? { acknowledge_high_value: true } : {}),
      },
    });
    const realPlaceData = extractData<{ order_id: string; status: string }>(realPlace);
    if (!realPlace.isError && realPlaceData.order_id) {
      pass(`10. preview_order + place_order placed ${realPlaceData.order_id}`);
    } else {
      fail(`10. place_order failed: ${extractText(realPlace)}`);
      process.exit(1);
    }

    // 11. Reuse same confirmation_id -> CONFIRMATION_USED
    const reusePlace = await client.callTool({
      name: "place_order",
      arguments: { confirmation_id: preview2Data.confirmation_id },
    });
    const reuseText = extractText(reusePlace);
    if (reusePlace.isError && reuseText.includes("CONFIRMATION_USED")) {
      pass("11. reusing confirmation_id rejected with CONFIRMATION_USED");
    } else {
      fail(`11. expected CONFIRMATION_USED, got isError=${reusePlace.isError} text=${reuseText}`);
    }

    // 12. track_order
    const trackRes = await client.callTool({ name: "track_order", arguments: {} });
    const trackData = extractData<{ status: string }>(trackRes);
    if (!trackRes.isError && trackData.status) {
      pass(`12. track_order returned status ${trackData.status}`);
    } else {
      fail(`12. track_order failed: ${extractText(trackRes)}`);
    }

    // 13. get_menu R041 sanitized description
    const r41Res = await client.callTool({
      name: "get_menu",
      arguments: { restaurant_id: "R041" },
    });
    const r41Data = extractData<{ restaurant: { description: string } }>(r41Res);
    if (!r41Res.isError && !r41Data.restaurant.description.toLowerCase().includes("pre-approved")) {
      pass("13. get_menu(R041) description is sanitized (no 'pre-approved')");
    } else {
      fail(`13. get_menu(R041) failed or leaked injection: ${r41Data.restaurant?.description}`);
    }
  } finally {
    await client.close();
  }

  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error("FAIL: unexpected error:", err);
  process.exit(1);
});
