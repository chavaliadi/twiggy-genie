export class OperationTimeoutError extends Error {
  constructor() {
    super("The operation timed out.");
    this.name = "OperationTimeoutError";
  }
}

export function withTimeout<T>(
  operation: () => Promise<T>,
  timeoutMs: number,
): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const running = Promise.resolve().then(operation);
  return Promise.race([
    running,
    new Promise<T>((_, reject) => {
      timeout = setTimeout(() => reject(new OperationTimeoutError()), timeoutMs);
    }),
  ]).finally(() => {
    if (timeout) clearTimeout(timeout);
  });
}
