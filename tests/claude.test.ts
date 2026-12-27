import Anthropic from "@anthropic-ai/sdk";
import { beforeEach, expect, it, vi } from "vitest";

const create = vi.hoisted(() => {
  process.env.ANTHROPIC_API_KEY = "test";
  return vi.fn();
});
vi.mock("@anthropic-ai/sdk", async (original) => {
  const { default: Real } = await original<{ default: typeof Anthropic }>();
  class Fake extends Real {
    // Passes the text on in one piece, then resolves like a real stream
    messages = {
      stream: (params: unknown) => {
        let onText = (_text: string) => {};
        return {
          on: (event: string, listener: typeof onText) => {
            if (event === "text") onText = listener;
          },
          finalMessage: async () => {
            const message = await create(params);
            for (const b of message.content) if (b.type === "text") onText(b.text);
            return message;
          },
        };
      },
    } as unknown as Anthropic["messages"];
  }
  return { default: Fake };
});

import { runAgent } from "@/lib/agent";
import { toAgentErrorInfo } from "@/lib/agent-error";
import { prisma } from "@/lib/db";

let id: string;
beforeEach(async () => {
  create.mockReset();
  id = (await prisma.classroom.create({ data: { title: "T", subject: "S" } })).id;
});

it("runs tools, then returns Claude's reply", async () => {
  create
    .mockResolvedValueOnce({
      stop_reason: "tool_use",
      content: [
        {
          type: "tool_use",
          id: "t1",
          name: "create_node",
          input: { title: "N", content: "c", node_type: "concept" },
        },
      ],
    })
    .mockResolvedValueOnce({
      stop_reason: "end_turn",
      content: [{ type: "text", text: "Added it" }],
    });
  const result = await runAgent(id, "hi", null, "premium");
  expect(result.message).toBe("Added it");
  expect(result.graphUpdates.createdNodes).toHaveLength(1);
  expect(create.mock.calls[1][0].messages.at(-1).content[0].tool_use_id).toBe("t1");
});

it("keeps a reply cut off by the length limit", async () => {
  create.mockResolvedValue({
    stop_reason: "max_tokens",
    content: [{ type: "text", text: "Half" }],
  });
  const { message } = await runAgent(id, "hi", null, "premium");
  expect(message).toMatch(/^Half[\s\S]*ran out of room/);
});

it.each([
  [401, "didn't accept your API key"],
  [429, "limiting requests"],
  [529, "having trouble"],
])("explains Claude error %i in plain words", async (status, text) => {
  create.mockRejectedValue(
    Anthropic.APIError.generate(status, undefined, "raw", {})
  );
  const error = await runAgent(id, "hi", null, "premium").catch((e) => e);
  expect(toAgentErrorInfo(error).message).toContain(text);
});

it("explains when Claude is overloaded in the middle of a reply", () => {
  const error = new Anthropic.APIConnectionError({
    message: 'SSE Error: {"type":"error","error":{"type":"overloaded_error"}}',
  });
  expect(toAgentErrorInfo(error).message).toContain("having trouble");
});
