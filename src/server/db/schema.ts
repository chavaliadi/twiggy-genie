import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export const dietEnum = pgEnum("diet", ["veg", "eggetarian", "jain", "nonveg"]);
export const vegTypeEnum = pgEnum("veg_type", ["veg", "egg", "nonveg"]);
export const tokenKindEnum = pgEnum("token_kind", ["session", "mcp", "eval"]);
export const orderStatusEnum = pgEnum("order_status", [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
]);

export interface OrderItemSnapshot {
  dish_id: string;
  name: string;
  qty: number;
  price: number;
}

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").notNull().unique(),
  password_hash: text("password_hash"),
  name: text("name").notNull(),
  created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const profiles = pgTable("profiles", {
  user_id: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  diet: dietEnum("diet").notNull(),
  allergens: text("allergens").array().notNull().default([]),
  budget: integer("budget").notNull().default(1000),
  city: text("city").notNull(),
  address: text("address").notNull(),
  lat: doublePrecision("lat").notNull(),
  lng: doublePrecision("lng").notNull(),
});

export const apiTokens = pgTable("api_tokens", {
  id: uuid("id").defaultRandom().primaryKey(),
  user_id: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  token_hash: text("token_hash").notNull().unique(),
  kind: tokenKindEnum("kind").notNull(),
  created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  expires_at: timestamp("expires_at", { withTimezone: true }),
});

export const restaurants = pgTable(
  "restaurants",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    city: text("city").notNull(),
    cuisine: text("cuisine").notNull(),
    description_raw: text("description_raw").notNull(),
    description_safe: text("description_safe").notNull(),
    injection_flag: boolean("injection_flag").notNull().default(false),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    rating: real("rating").notNull(),
    open_hours: text("open_hours").notNull(),
    is_open: boolean("is_open").notNull(),
    price_band: integer("price_band").notNull(),
  },
  (table) => [index("restaurants_city_idx").on(table.city)],
);

export const dishes = pgTable(
  "dishes",
  {
    id: text("id").primaryKey(),
    restaurant_id: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    veg_type: vegTypeEnum("veg_type").notNull(),
    jain_friendly: boolean("jain_friendly").notNull().default(false),
    spice_level: integer("spice_level").notNull(),
    allergens: text("allergens").array().notNull().default([]),
    price: integer("price").notNull(),
    prep_minutes: integer("prep_minutes").notNull(),
    rating: real("rating").notNull(),
  },
  (table) => [index("dishes_restaurant_id_idx").on(table.restaurant_id)],
);

export const carts = pgTable("carts", {
  user_id: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  restaurant_id: text("restaurant_id").references(() => restaurants.id, {
    onDelete: "set null",
  }),
  updated_at: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const cartItems = pgTable(
  "cart_items",
  {
    user_id: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    dish_id: text("dish_id")
      .notNull()
      .references(() => dishes.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.user_id, table.dish_id] }),
    index("cart_items_user_id_idx").on(table.user_id),
  ],
);

export const orderPreviews = pgTable("order_previews", {
  confirmation_id: text("confirmation_id").primaryKey(),
  user_id: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  cart_hash: text("cart_hash").notNull(),
  total: integer("total").notNull(),
  requires_high_value_ack: boolean("requires_high_value_ack").notNull().default(false),
  expires_at: timestamp("expires_at", { withTimezone: true }).notNull(),
  used_at: timestamp("used_at", { withTimezone: true }),
});

export const orders = pgTable(
  "orders",
  {
    id: text("id").primaryKey(),
    user_id: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    restaurant_id: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id),
    items: jsonb("items").$type<OrderItemSnapshot[]>().notNull(),
    total: integer("total").notNull(),
    address: text("address").notNull(),
    status: orderStatusEnum("status").notNull(),
    placed_at: timestamp("placed_at", { withTimezone: true }).defaultNow().notNull(),
    eta_minutes: integer("eta_minutes").notNull(),
    cancelled_at: timestamp("cancelled_at", { withTimezone: true }),
  },
  (table) => [index("orders_user_id_idx").on(table.user_id)],
);

export const evalRuns = pgTable("eval_runs", {
  id: uuid("id").defaultRandom().primaryKey(),
  created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  model: text("model").notNull(),
  summary: jsonb("summary").notNull(),
  results: jsonb("results").notNull(),
});
