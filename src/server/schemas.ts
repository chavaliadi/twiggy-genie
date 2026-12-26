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

export const EvalTokenInputSchema = z.object({
  diet: DietSchema,
  allergens: z.array(z.string().trim().min(1)).optional().default([]),
  city: z.string().trim().min(1),
  budget: z.number().int().positive().max(100000).optional().default(1000),
});

export const SearchRestaurantsInputSchema = z.object({
  query: z.string().trim().min(1).max(120).optional(),
  cuisine: z.string().trim().min(1).max(80).optional(),
  veg_only: z.boolean().optional(),
  max_price: z.number().int().positive().max(100000).optional(),
  min_rating: z.number().min(0).max(5).optional(),
  max_eta_minutes: z.number().int().positive().max(240).optional(),
  min_spice: z.number().int().min(1).max(5).optional(),
  max_spice: z.number().int().min(1).max(5).optional(),
  exclude_allergens: z.array(z.string().trim().min(1)).optional().default([]),
  include_closed: z.boolean().optional().default(false),
  limit: z.number().int().min(1).max(10).optional().default(10),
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
  restaurant_id: z.string().trim().min(1),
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
  dish_id: z.string().trim().min(1),
  quantity: z.number().int().min(1).max(MAX_QTY_PER_LINE).default(1),
  replace_cart: z.boolean().optional().default(false),
});

export const UpdateCartItemInputSchema = z.object({
  dish_id: z.string().trim().min(1),
  quantity: z.number().int().min(0).max(MAX_QTY_PER_LINE),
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
  confirmation_id: z.string().trim().min(1).optional(),
  acknowledge_high_value: z.boolean().optional(),
});

export const PlaceOrderOutputSchema = z.object({
  order_id: z.string(),
  status: OrderStatusSchema,
  eta_minutes: z.number().int(),
  total: z.number().int(),
});

export const TrackOrderInputSchema = z.object({
  order_id: z.string().trim().min(1).optional(),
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
  order_id: z.string().trim().min(1),
});

export const CancelOrderOutputSchema = z.object({
  order_id: z.string(),
  status: OrderStatusSchema,
});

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
