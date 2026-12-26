import type { Ctx } from "@/server/context";
import type { ProfileWithUsualOutput } from "@/server/schemas";

export async function getProfile(ctx: Ctx): Promise<ProfileWithUsualOutput> {
  return {
    diet: ctx.profile.diet,
    allergens: ctx.profile.allergens,
    budget: ctx.profile.budget,
    city: ctx.profile.city,
    address: ctx.profile.address,
    // Populated from order history in Phase 8.
    usual: null,
  };
}
