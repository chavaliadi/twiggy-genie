import { describe, expect, it } from "vitest";
import { OperationTimeoutError, withTimeout } from "./timeout";

describe("withTimeout", () => {
  it("rejects a slow operation with a timeout error", async () => {
    await expect(
      withTimeout(() => new Promise((resolve) => setTimeout(resolve, 30)), 5),
    ).rejects.toBeInstanceOf(OperationTimeoutError);
  });
});
