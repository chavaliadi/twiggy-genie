export async function acquireClientWithRetry<TPool, TClient>(
  createPool: () => TPool,
  connect: (pool: TPool) => Promise<TClient>,
  release: (client: TClient) => void,
  endPool: (pool: TPool) => Promise<void>,
  timeoutMs = 5_000,
): Promise<{ pool: TPool; client: TClient }> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const pool = createPool();
    let timedOut = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const connecting = connect(pool).then((client) => {
      if (timedOut) release(client);
      return client;
    });

    try {
      const client = await Promise.race([
        connecting,
        new Promise<TClient>((_, reject) => {
          timeout = setTimeout(() => {
            timedOut = true;
            reject(new Error("Database connection timed out."));
          }, timeoutMs);
        }),
      ]);
      return { pool, client };
    } catch (error) {
      timedOut = true;
      await endPool(pool);
      if (attempt === 1) throw error;
    } finally {
      if (timeout) clearTimeout(timeout);
    }
  }

  throw new Error("Database connection retry failed.");
}
