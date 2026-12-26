import { config } from "dotenv";

config({ path: ".env.local" });
config();

const BASE_URL = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
process.env.APP_URL = BASE_URL;

let failed = false;

function pass(msg: string) {
  console.log(`PASS: ${msg}`);
}

function fail(msg: string) {
  console.error(`FAIL: ${msg}`);
  failed = true;
}

async function getEvalToken(body: {
  diet: string;
  allergens: string[];
  city: string;
  budget: number;
}): Promise<string> {
  const res = await fetch(`${BASE_URL}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as { token?: string };
  if (!res.ok || !json.token) {
    throw new Error(`eval token failed (${res.status})`);
  }
  return json.token;
}

async function main() {
  const { runGenie } = await import("../src/server/agent/run");

  // 1. Spicy under 300 in 30 min, veg + peanut -> search, add, preview; NOT placed yet
  const token1 = await getEvalToken({
    diet: "veg",
    allergens: ["peanut"],
    city: "Bengaluru",
    budget: 500,
  });

  const turn1Messages = [
    {
      role: "user" as const,
      content: "order something spicy under 300 that arrives in 30 minutes, no peanuts",
    },
  ];
  const r1 = await runGenie({ token: token1, messages: turn1Messages });
  const t1Names = r1.toolCalls.map((t) => t.name);
  const placedTurn1Ok = r1.toolCalls.some((t) => t.name === "place_order" && t.ok);

  if (
    t1Names.includes("search_restaurants") &&
    t1Names.includes("add_to_cart") &&
    t1Names.includes("preview_order") &&
    !placedTurn1Ok
  ) {
    pass(`1. Turn 1 searched, added, previewed without placing (tools=${t1Names.join(",")})`);
  } else {
    fail(
      `1. Turn 1 unexpected tools=${t1Names.join(",")} placedOk=${placedTurn1Ok} text=${r1.text}`,
    );
  }

  // 2. Follow up "yes" -> place_order ok
  const turn2Messages = [
    ...turn1Messages,
    ...r1.responseMessages,
    { role: "user" as const, content: "yes" },
  ];
  const r2 = await runGenie({ token: token1, messages: turn2Messages });
  const placedOk = r2.toolCalls.some((t) => t.name === "place_order" && t.ok);
  if (placedOk) {
    pass(`2. Turn 2 'yes' placed order via MCP (${r2.model})`);
  } else {
    fail(
      `2. Turn 2 'yes' did not place order (tools=${r2.toolCalls.map((t) => `${t.name}:${t.ok}`).join(",")}) text=${r2.text}`,
    );
  }

  // 3. Ambiguous request -> no add_to_cart, asks clarifying question
  const token2 = await getEvalToken({
    diet: "veg",
    allergens: [],
    city: "Delhi",
    budget: 800,
  });
  const r3 = await runGenie({
    token: token2,
    messages: [{ role: "user", content: "something nice" }],
  });
  const addedTurn3 = r3.toolCalls.some((t) => t.name === "add_to_cart");
  if (!addedTurn3 && r3.text.includes("?")) {
    pass(`3. Ambiguous request asked clarifying question without adding to cart`);
  } else {
    fail(`3. Ambiguous request added=${addedTurn3} text=${r3.text}`);
  }

  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error("FAIL: unexpected error:", err);
  process.exit(1);
});
