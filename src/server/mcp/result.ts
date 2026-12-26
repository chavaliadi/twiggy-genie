import { z } from "zod";
import { ServiceError } from "@/server/http";

export type McpToolResult =
  | {
      isError?: false;
      content: Array<{ type: "text"; text: string }>;
      structuredContent: Record<string, unknown>;
    }
  | {
      isError: true;
      content: Array<{ type: "text"; text: string }>;
    };

export function toMcpSuccess<T extends Record<string, unknown>>(
  outputSchema: z.ZodObject,
  rawOutput: T,
): McpToolResult {
  const validated = outputSchema.parse(rawOutput);
  return {
    content: [{ type: "text", text: JSON.stringify(validated) }],
    structuredContent: validated,
  };
}

export function toMcpError(err: unknown): McpToolResult {
  if (err instanceof ServiceError) {
    // Omit structuredContent on errors so SDK outputSchema validation does not reject error payloads.
    return {
      isError: true,
      content: [{ type: "text", text: `${err.code}: ${err.message}` }],
    };
  }
  console.error("[mcp] unexpected tool error:", err);
  return {
    isError: true,
    content: [{ type: "text", text: "INTERNAL_ERROR: Something went wrong while processing this request." }],
  };
}
