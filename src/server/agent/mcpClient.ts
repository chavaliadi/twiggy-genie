import { createMCPClient } from "@ai-sdk/mcp";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { ToolSet } from "ai";

export interface TwiggyMcpHandle {
  tools: ToolSet;
  close: () => Promise<void>;
}

export async function openTwiggyTools(token: string): Promise<TwiggyMcpHandle> {
  const baseUrl = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  });

  const client = await createMCPClient({ transport });
  const tools = (await client.tools()) as ToolSet;

  return {
    tools,
    close: async () => {
      await client.close().catch(() => {});
    },
  };
}
