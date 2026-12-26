import type { Profile } from "@/lib/policy";

export interface Ctx {
  userId: string;
  profile: Profile & { address: string };
}
