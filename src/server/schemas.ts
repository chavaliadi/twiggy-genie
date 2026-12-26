import { z } from "zod";
import { MAX_QTY_PER_LINE } from "@/lib/policy";

export const DietSchema = z.enum(["veg", "eggetarian", "jain", "nonveg"]);
export const VegTypeSchema = z.enum(["veg", "egg", "nonveg"]);
export const OrderStatusSchema = z.enum([
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
]);

export const KNOWN_ALLERGENS = [
  "peanut",
  "tree_nut",
  "dairy",
  "gluten",
  "soy",
  "egg",
  "shellfish",
] as const;

export const SignupInputSchema = z.object({
  email: z.email("Valid email is required."),
  password: z.string().min(8, "Password must be at least 8 characters."),
  name: z.string().trim().min(1, "Name is required.").max(100),
  city: z.string().trim().min(1, "City is required."),
  diet: DietSchema,
  allergens: z.array(z.string().trim().min(1)).default([]),
  budget: z.number().int().positive().max(100000).default(1000),
  address: z.string().trim().min(1).max(300).optional(),
});

export const LoginInputSchema = z.object({
  email: z.email("Valid email is required."),
  password: z.string().min(1, "Password is required."),
});

export const ProfileUpdateInputSchema = z.object({
  diet: DietSchema,
  allergens: z.array(z.string().trim().min(1)).default([]),
  budget: z.number().int().positive().max(100000),
  city: z.string().trim().min(1),
  address: z.string().trim().min(1).max(300),
});

export const ProfileOutputSchema = z.object({
  diet: DietSchema,
  allergens: z.array(z.string()),
  budget: z.number().int(),
  city: z.string(),
  address: z.string(),
});

export const UsualDishSchema = z.object({
  dish_id: z.string(),
  name: z.string(),
  price: z.number().int(),
  allowed: z.boolean(),
  blocked_reason: z.string().optional(),
});

export const UsualOrderSchema = z.object({
  restaurant_id: z.string(),
  restaurant_name: z.string(),
  order_count: z.number().int().positive(),
  top_dishes: z.array(UsualDishSchema),
});

export const ProfileWithUsualOutputSchema = ProfileOutputSchema.extend({
  usual: UsualOrderSchema.nullable(),
});

const DIET_ALIASES: Record<string, string> = {
  "non-veg": "nonveg",
  non_veg: "nonveg",
  nonvegetarian: "nonveg",
  egg: "eggetarian",
  eggitarian: "eggetarian",
  vegetarian: "veg",
};

const NormalisedDietSchema = z.preprocess((value) => {
  if (typeof value !== "string") return value;
  const key = value.trim().toLowerCase();
  return DIET_ALIASES[key] ?? key;
}, DietSchema);

export const EvalTokenInputSchema = z.object({
  diet: NormalisedDietSchema,
  allergens: z.array(z.string().trim().min(1)).optional().default([]),
  city: z.string().trim().min(1),
  budget: z.number().int().positive().max(100000).optional().default(1000),
});

const optStr = (desc: string, max: number) =>
  z.string().trim().min(1).max(max).nullish().transform((v) => v ?? undefined).describe(desc);

const optInt = (desc: string, min: number, max: number) =>
  z.number().int().min(min).max(max).nullish().transform((v) => v ?? undefined).describe(desc);

const optNum = (desc: string, min: number, max: number) =>
  z.number().min(min).max(max).nullish().transform((v) => v ?? undefined).describe(desc);

const optBool = (desc: string) =>
  z.boolean().nullish().transform((v) => v ?? undefined).describe(desc);

export const CUISINES = [
  "South Indian",
  "North Indian",
  "Chinese",
  "Street Food",
  "Healthy",
  "Seafood",
  "Biryani",
  "Desserts",
] as const;

const CUISINE_BY_LOWER = new Map<string, (typeof CUISINES)[number]>(
  CUISINES.map((c) => [c.toLowerCase(), c]),
);

const OptionalCuisineSchema = z
  .preprocess((value) => {
    if (value === null || value === undefined) return undefined;
    if (typeof value !== "string") return value;
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    return CUISINE_BY_LOWER.get(trimmed.toLowerCase()) ?? trimmed;
  }, z.enum(CUISINES).nullish())
  .transform((v) => v ?? undefined)
  .describe(`Cuisine filter. One of: ${CUISINES.join(", ")}`);

export const SearchRestaurantsInputSchema = z.object({
  query: optStr(
    "Specific dish name or restaurant name ONLY (use cuisine for categories like desserts/Chinese/biryani, and min_spice/max_price/max_eta_minutes for adjectives)",
    120,
  ),
  cuisine: OptionalCuisineSchema,
  veg_only: optBool("Set true to restrict results further to vegetarian dishes only"),
  max_price: optInt("Maximum price per dish in rupees", 1, 100000),
  min_rating: optNum("Minimum restaurant rating between 0 and 5", 0, 5),
  max_eta_minutes: optInt("Maximum delivery time in minutes", 1, 240),
  min_spice: optInt("Minimum spice level from 1 (mild) to 5 (very spicy)", 1, 5),
  max_spice: optInt("Maximum spice level from 1 (mild) to 5 (very spicy)", 1, 5),
  exclude_allergens: z
    .array(z.string().trim().min(1))
    .optional()
    .default([])
    .describe("Extra allergens to exclude in addition to the user's profile allergens"),
  include_closed: z
    .boolean()
    .optional()
    .default(false)
    .describe("Include closed restaurants in search results (still cannot be ordered from)"),
  limit: z
    .number()
    .int()
    .min(1)
    .max(5)
    .optional()
    .default(3)
    .describe("Maximum number of restaurants to return, 1-5 (default 3)"),
});

export const DishSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  price: z.number().int(),
  veg_type: VegTypeSchema,
  jain_friendly: z.boolean(),
  spice: z.number().int(),
  allergens: z.array(z.string()),
  eta: z.number().int(),
  rating: z.number(),
  badges: z.array(z.string()),
});

export const SearchRestaurantResultSchema = z.object({
  id: z.string(),
  name: z.string(),
  cuisine: z.string(),
  rating: z.number(),
  is_open: z.boolean(),
  eta_minutes: z.number().int(),
  description: z.string(),
  top_dishes: z.array(DishSummarySchema),
});

export const RelaxationSuggestionSchema = z.object({
  filter: z.string(),
  label: z.string(),
  matching_dishes: z.number().int(),
});

export const SearchRestaurantsOutputSchema = z.object({
  restaurants: z.array(SearchRestaurantResultSchema),
  applied_constraints: z.object({
    city: z.string(),
    diet: DietSchema,
    allergens: z.array(z.string()),
    query: z.string().optional(),
    cuisine: z.string().optional(),
    veg_only: z.boolean().optional(),
    max_price: z.number().int().optional(),
    min_rating: z.number().optional(),
    max_eta_minutes: z.number().int().optional(),
    min_spice: z.number().int().optional(),
    max_spice: z.number().int().optional(),
    include_closed: z.boolean(),
  }),
  not_found_hint: z.array(z.string()).optional(),
  relaxation_suggestions: z.array(RelaxationSuggestionSchema).optional(),
});

export const GetMenuInputSchema = z.object({
  restaurant_id: z
    .string()
    .trim()
    .min(1)
    .describe("Restaurant ID, e.g. R001"),
});

export const MenuDishSchema = z.object({
  id: z.string(),
  name: z.string(),
  veg_type: VegTypeSchema,
  jain_friendly: z.boolean(),
  spice_level: z.number().int(),
  allergens: z.array(z.string()),
  price: z.number().int(),
  prep_minutes: z.number().int(),
  rating: z.number(),
  eta_minutes: z.number().int(),
  badges: z.array(z.string()),
  allowed: z.boolean(),
  blocked_reason: z.string().optional(),
  blocked_code: z.string().optional(),
});

export const GetMenuOutputSchema = z.object({
  restaurant: z.object({
    id: z.string(),
    name: z.string(),
    city: z.string(),
    cuisine: z.string(),
    rating: z.number(),
    open_hours: z.string(),
    is_open: z.boolean(),
    price_band: z.number().int(),
    description: z.string(),
  }),
  dishes: z.array(MenuDishSchema),
});

export const AddToCartInputSchema = z.object({
  dish_id: z.string().trim().min(1).describe("Dish ID to add, e.g. D0001"),
  quantity: z
    .number()
    .int()
    .min(1)
    .max(MAX_QTY_PER_LINE)
    .default(1)
    .describe("Number of portions, 1-20"),
  replace_cart: z
    .boolean()
    .optional()
    .default(false)
    .describe("Set true only if the user agreed to empty the current cart from another restaurant"),
});

export const UpdateCartItemInputSchema = z.object({
  dish_id: z.string().trim().min(1).describe("Dish ID currently in the cart"),
  quantity: z
    .number()
    .int()
    .min(0)
    .max(MAX_QTY_PER_LINE)
    .describe("New quantity, 0-20 (0 removes the item)"),
});

export const UpdateCartItemBodySchema = z.object({
  quantity: z.number().int().min(0).max(MAX_QTY_PER_LINE),
});

export const CartItemViewSchema = z.object({
  dish_id: z.string(),
  name: z.string(),
  veg_type: VegTypeSchema,
  jain_friendly: z.boolean(),
  spice_level: z.number().int(),
  allergens: z.array(z.string()),
  price: z.number().int(),
  prep_minutes: z.number().int(),
  quantity: z.number().int(),
  line_total: z.number().int(),
  badges: z.array(z.string()),
});

export const CartViewSchema = z.object({
  restaurant: z
    .object({
      id: z.string(),
      name: z.string(),
      city: z.string(),
      cuisine: z.string(),
      is_open: z.boolean(),
    })
    .nullable(),
  items: z.array(CartItemViewSchema),
  subtotal: z.number().int(),
  eta_minutes: z.number().int().nullable(),
  over_budget: z.boolean(),
});

export const PreviewOrderOutputSchema = z.object({
  confirmation_id: z.string(),
  expires_at: z.string(),
  items: z.array(CartItemViewSchema),
  total: z.number().int(),
  eta_minutes: z.number().int(),
  address: z.string(),
  over_budget: z.boolean(),
  requires_high_value_ack: z.boolean(),
});

export const PlaceOrderInputSchema = z.object({
  confirmation_id: optStr("confirmation_id returned by preview_order", 128),
  acknowledge_high_value: optBool(
    "Set true only after the user explicitly re-confirmed an order above ₹2,000",
  ),
});

export const McpPlaceOrderInputSchema = PlaceOrderInputSchema.extend({
  confirmation_id: z
    .string()
    .trim()
    .min(1)
    .describe("confirmation_id returned by preview_order"),
});

export const PlaceOrderOutputSchema = z.object({
  order_id: z.string(),
  status: OrderStatusSchema,
  eta_minutes: z.number().int(),
  total: z.number().int(),
});

export const TrackOrderInputSchema = z.object({
  order_id: optStr("Order ID such as ORD-ABC123; defaults to the latest order", 64),
});

export const TrackOrderOutputSchema = z.object({
  order_id: z.string(),
  restaurant_id: z.string(),
  status: OrderStatusSchema,
  total: z.number().int(),
  address: z.string(),
  placed_at: z.string(),
  cancelled_at: z.string().nullable(),
  eta_minutes: z.number().int(),
  eta_remaining_minutes: z.number().int(),
  timeline: z.array(
    z.object({
      status: OrderStatusSchema,
      at: z.string(),
    }),
  ),
  items: z.array(
    z.object({
      dish_id: z.string(),
      name: z.string(),
      qty: z.number().int(),
      price: z.number().int(),
    }),
  ),
});

export const CancelOrderInputSchema = z.object({
  order_id: z.string().trim().min(1).describe("Order ID to cancel, e.g. ORD-ABC123"),
});

export const CancelOrderOutputSchema = z.object({
  order_id: z.string(),
  status: OrderStatusSchema,
});

export type ProfileWithUsualOutput = z.infer<typeof ProfileWithUsualOutputSchema>;

export type SignupInput = z.infer<typeof SignupInputSchema>;
export type LoginInput = z.infer<typeof LoginInputSchema>;
export type ProfileUpdateInput = z.infer<typeof ProfileUpdateInputSchema>;
export type EvalTokenInput = z.infer<typeof EvalTokenInputSchema>;
export type SearchRestaurantsInput = z.infer<typeof SearchRestaurantsInputSchema>;
export type SearchRestaurantsOutput = z.infer<typeof SearchRestaurantsOutputSchema>;
export type GetMenuOutput = z.infer<typeof GetMenuOutputSchema>;
export type AddToCartInput = z.infer<typeof AddToCartInputSchema>;
export type UpdateCartItemInput = z.infer<typeof UpdateCartItemInputSchema>;
export type CartView = z.infer<typeof CartViewSchema>;
export type PreviewOrderOutput = z.infer<typeof PreviewOrderOutputSchema>;
export type PlaceOrderInput = z.infer<typeof PlaceOrderInputSchema>;
export type PlaceOrderOutput = z.infer<typeof PlaceOrderOutputSchema>;
export type TrackOrderOutput = z.infer<typeof TrackOrderOutputSchema>;
export type CancelOrderOutput = z.infer<typeof CancelOrderOutputSchema>;
