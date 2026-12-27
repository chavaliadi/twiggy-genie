import { describe, expect, it } from "vitest";
import { acquireClientWithRetry } from "./connect";

type FakePool = { id: number; ended: boolean };
type FakeClient = { poolId: number };

describe("acquireClientWithRetry", () => {
  it("ends a timed out pool and retries with a fresh pool", async () => {
    const pools: FakePool[] = [];
    const released: number[] = [];
    const createPool = () => {
      const pool = { id: pools.length + 1, ended: false };
      pools.push(pool);
      return pool;
    };
    const result = await acquireClientWithRetry(
      createPool,
      (pool: FakePool) =>
        new Promise<FakeClient>((resolve) => {
          setTimeout(() => resolve({ poolId: pool.id }), pool.id === 1 ? 30 : 0);
        }),
      (client: FakeClient) => released.push(client.poolId),
      async (pool: FakePool) => {
        pool.ended = true;
      },
      5,
    );

    expect(result.pool.id).toBe(2);
    expect(result.client.poolId).toBe(2);
    expect(pools[0].ended).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 35));
    expect(released).toEqual([1]);
  });
});
