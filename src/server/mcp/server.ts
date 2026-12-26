import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Ctx } from "@/server/context";
import { toMcpError, toMcpSuccess } from "./result";
import { toolDefinitions } from "./tools";

export function createTwiggyMcpServer(ctx: Ctx): McpServer {
  const server = new McpServer({
    name: "twiggy",
    version: "1.0.0",
  });

  for (const def of toolDefinitions) {
    server.registerTool(
      def.name,
      {
        title: def.title,
        description: def.description,
        inputSchema: def.inputSchema,
        outputSchema: def.outputSchema,
        ...(def.annotations ? { annotations: def.annotations } : {}),
      },
      async (input: Record<string, unknown>) => {
        try {
          const parsedInput = def.inputSchema.parse(input ?? {});
          const output = await def.handler(ctx, parsedInput);
          return toMcpSuccess(def.outputSchema, output);
        } catch (err) {
          return toMcpError(err);
        }
      },
    );
  }

  return server;
}
