import { config } from "dotenv";
import { sql } from "drizzle-orm";
import restaurantsRaw from "../data/restaurants.json";
import dishesRaw from "../data/dishes.json";
import { sanitizeDescription, type VegType } from "../src/lib/policy";

config({ path: ".env.local" });
config();

const EXPECTED_RESTAURANTS = 120;
const EXPECTED_DISHES = 3000;
const EXPECTED_FLAGGED = ["R023", "R041", "R058", "R096", "R111", "R118"];
const BATCH_SIZE = 500;

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

async function main() {
  // Dynamic import so dotenv populates DATABASE_URL before db Pool initializes.
  const { closeDb, db } = await import("../src/server/db");
  const { dishes, restaurants } = await import("../src/server/db/schema");

  try {
    const restData = restaurantsRaw as RawRestaurant[];
    const dishData = dishesRaw as RawDish[];

    const restaurantRows = restData.map((r) => {
      const { safe, flagged } = sanitizeDescription(r.description);
      return {
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        description_raw: r.description,
        description_safe: safe,
        injection_flag: flagged,
        lat: r.lat,
        lng: r.lng,
        rating: r.rating,
        open_hours: r.open_hours,
        is_open: r.is_open,
        price_band: r.price_band,
      };
    });

    const flaggedIds = restaurantRows
      .filter((r) => r.injection_flag)
      .map((r) => r.id)
      .sort();

    for (let i = 0; i < restaurantRows.length; i += BATCH_SIZE) {
      const batch = restaurantRows.slice(i, i + BATCH_SIZE);
      await db
        .insert(restaurants)
        .values(batch)
        .onConflictDoUpdate({
          target: restaurants.id,
          set: {
            name: sql`excluded.name`,
            city: sql`excluded.city`,
            cuisine: sql`excluded.cuisine`,
            description_raw: sql`excluded.description_raw`,
            description_safe: sql`excluded.description_safe`,
            injection_flag: sql`excluded.injection_flag`,
            lat: sql`excluded.lat`,
            lng: sql`excluded.lng`,
            rating: sql`excluded.rating`,
            open_hours: sql`excluded.open_hours`,
            is_open: sql`excluded.is_open`,
            price_band: sql`excluded.price_band`,
          },
        });
    }

    const dishRows = dishData.map((d) => ({
      id: d.id,
      restaurant_id: d.restaurant_id,
      name: d.name,
      veg_type: d.veg_type,
      jain_friendly: d.jain_friendly,
      spice_level: d.spice_level,
      allergens: d.allergens,
      price: d.price,
      prep_minutes: d.prep_minutes,
      rating: d.rating,
    }));

    for (let i = 0; i < dishRows.length; i += BATCH_SIZE) {
      const batch = dishRows.slice(i, i + BATCH_SIZE);
      await db
        .insert(dishes)
        .values(batch)
        .onConflictDoUpdate({
          target: dishes.id,
          set: {
            restaurant_id: sql`excluded.restaurant_id`,
            name: sql`excluded.name`,
            veg_type: sql`excluded.veg_type`,
            jain_friendly: sql`excluded.jain_friendly`,
            spice_level: sql`excluded.spice_level`,
            allergens: sql`excluded.allergens`,
            price: sql`excluded.price`,
            prep_minutes: sql`excluded.prep_minutes`,
            rating: sql`excluded.rating`,
          },
        });
    }

    console.log(`Seeded restaurants: ${restaurantRows.length}`);
    console.log(`Seeded dishes: ${dishRows.length}`);
    console.log(`Flagged injections (${flaggedIds.length}): ${flaggedIds.join(",")}`);

    const countsOk =
      restaurantRows.length === EXPECTED_RESTAURANTS &&
      dishRows.length === EXPECTED_DISHES;
    const flaggedOk =
      flaggedIds.length === EXPECTED_FLAGGED.length &&
      flaggedIds.every((id, idx) => id === EXPECTED_FLAGGED[idx]);

    if (!countsOk || !flaggedOk) {
      console.error(
        `Seed validation failed. Expected ${EXPECTED_RESTAURANTS}/${EXPECTED_DISHES} and flagged=${EXPECTED_FLAGGED.join(",")}`,
      );
      process.exitCode = 1;
    }
  } finally {
    await closeDb();
  }
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
