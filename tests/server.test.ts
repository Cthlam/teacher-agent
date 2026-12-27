import "./cookies";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/agent/route";
import { POST as POST_SUMMARY } from "@/app/api/classrooms/[id]/summary/route";
import { PUT } from "@/app/api/nodes/[id]/route";
import { startSession } from "@/lib/auth";
import { prisma } from "@/lib/db";

type Body = { model: string; messages: { role: string; content: string }[] };
const say = (content: string, extra = {}) =>
  Response.json({ message: { content }, ...extra });
const addNote = (title: string) =>
  Response.json({
    message: {
      content: "",
      tool_calls: [
        {
          function: {
            name: "create_node",
            arguments: { title, content: "text", node_type: "concept" },
          },
        },
      ],
    },
  });

const ai = vi.fn<(body: Body) => Response>();
let classroomId: string;

beforeEach(async () => {
  ai.mockReset();
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) =>
    ai(JSON.parse(init.body as string))
  );
  vi.spyOn(console, "error").mockImplementation(() => {});
  const user = await prisma.user.create({
    data: { username: crypto.randomUUID(), passwordHash: "x" },
  });
  await startSession(user.id, new Request("http://localhost"));
  const classroom = await prisma.classroom.create({
    data: {
      title: "T",
      subject: "S",
      description: "Pass my exam",
      ownerId: user.id,
    },
  });
  classroomId = classroom.id;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function ask(message: string) {
  const res = await POST(
    new Request("http://test/api/agent", {
      method: "POST",
      body: JSON.stringify({ classroomId, message, mode: "local" }),
    })
  );
  return { status: res.status, body: await res.json() };
}
const savedChat = async () =>
  (
    await prisma.chatMessage.findMany({
      where: { classroomId },
      orderBy: { createdAt: "asc" },
    })
  ).map((m) => m.content);

describe("tutor memory", () => {
  async function fillChat(count: number, summarizedMessages: number) {
    for (let i = 0; i < count; i++) {
      await prisma.chatMessage.create({
        data: {
          classroomId,
          role: i % 2 ? "assistant" : "user",
          content: `m${i}`,
          createdAt: new Date(1_000_000 + i * 1000),
        },
      });
    }
    await prisma.classroom.update({
      where: { id: classroomId },
      data: { summarizedMessages, summary: summarizedMessages ? "Earlier story" : null },
    });
  }
  const summarize = async () => {
    const res = await POST_SUMMARY(
      new Request("http://test", { method: "POST", body: '{"mode":"local"}' }),
      { params: Promise.resolve({ id: classroomId }) }
    );
    return { status: res.status, body: await res.json() };
  };
  const progress = () =>
    prisma.classroom.findUniqueOrThrow({
      where: { id: classroomId },
      select: { summary: true, summarizedMessages: true },
    });

  it.each([
    ["the latest 20, opening with the student", 31, 11, "m12"],
    ["older ones the summary hasn't reached", 34, 6, "m6"],
    ["at most 40 when summaries fall behind", 60, 0, "m20"],
  ])("sends %s", async (_name, count, summarized, first) => {
    await fillChat(count, summarized);
    ai.mockReturnValue(say("ok"));
    await ask("now");
    const sent = ai.mock.calls[0][0].messages.slice(1).map((m) => m.content);
    expect(sent[0]).toBe(first);
    expect(sent.slice(-2)).toEqual([`m${count - 1}`, "now"]);
  });

  it("gives the tutor the story", async () => {
    await fillChat(30, 10);
    ai.mockReturnValue(say("ok"));
    await ask("now");
    expect(ai.mock.calls[0][0].messages[0].content).toContain("Earlier story");
  });

  it("summarizes only once 10 messages have dropped out", async () => {
    await fillChat(29, 0);
    expect((await summarize()).body.summary).toBeNull();
    expect(ai).not.toHaveBeenCalled();
  });

  it("condenses the older messages and links the notes", async () => {
    await fillChat(30, 0);
    const node = await prisma.node.create({
      data: { classroomId, title: "Forces [basic]", content: "c" },
    });
    ai.mockReturnValue(say("<think>hm</think>- Learned [[N1]], [[N9]] and [[Gravity]]"));
    const { body } = await summarize();
    expect(body.summary).toBe(
      `- Learned [Forces \\[basic\\]](note:${node.id}),  and Gravity`
    );
    const prompt = ai.mock.calls[0][0].messages[0].content;
    expect(prompt).toContain("Student: m0\n");
    expect(prompt).toContain("Tutor: m9");
    expect(prompt).not.toContain("m10");
    expect(await progress()).toEqual({ summary: body.summary, summarizedMessages: 10 });

    // Next round: the AI sees the note as a reference, or by name once deleted
    await fillChat(10, 10);
    await prisma.classroom.update({
      where: { id: classroomId },
      data: { summary: body.summary },
    });
    ai.mockReturnValue(new Response("boom", { status: 500 }));
    await summarize();
    expect(ai.mock.calls[1][0].messages[0].content).toContain("- Learned [[N1]],");
    await prisma.node.delete({ where: { id: node.id } });
    await summarize();
    expect(ai.mock.calls[2][0].messages[0].content).toContain("- Learned Forces [basic],");
  });

  it.each([
    ["the AI fails", () => new Response("boom", { status: 500 })],
    ["the summary is cut short", () => say("- Half", { done_reason: "length" })],
    ["the summary is empty", () => say("")],
  ])("keeps the old story and retries later when %s", async (_name, reply) => {
    await fillChat(40, 10);
    ai.mockImplementation(reply);
    expect((await summarize()).status).toBe(500);
    expect(await progress()).toEqual({ summary: "Earlier story", summarizedMessages: 10 });
    ai.mockReset();
    ai.mockReturnValue(say("- New"));
    expect((await summarize()).body.summary).toBe("- New");
    expect((await progress()).summarizedMessages).toBe(20);
  });

  it("counts messages once when two tabs summarize together", async () => {
    await fillChat(30, 0);
    ai.mockImplementation(() => say("- Story"));
    await Promise.all([summarize(), summarize()]);
    expect((await progress()).summarizedMessages).toBe(10);
  });

  it("includes the learning goal", async () => {
    ai.mockReturnValue(say("ok"));
    await ask("hi");
    expect(ai.mock.calls[0][0].messages[0].content).toContain("Pass my exam");
  });
});

describe("AI failures", () => {
  it("explains when the local AI is offline and drops the unanswered message", async () => {
    ai.mockImplementation(() => {
      throw new TypeError("fetch failed");
    });
    const { status, body } = await ask("hi");
    expect(status).toBe(500);
    expect(body.error).toContain("Couldn't reach the local AI");
    expect(body.details).toContain("fetch failed");
    expect(await savedChat()).toEqual([]);
  });

  it("explains when the model isn't installed", async () => {
    ai.mockReturnValue(new Response("model not found", { status: 404 }));
    expect((await ask("hi")).body.error).toContain("isn't installed");
  });

  it("keeps finished work and the question when it fails partway", async () => {
    ai.mockReturnValueOnce(addNote("Kept")).mockReturnValueOnce(
      new Response("boom", { status: 500 })
    );
    const { status, body } = await ask("teach me");
    expect(status).toBe(200);
    expect(body.graphUpdates.createdNodes).toHaveLength(1);
    expect(body.error.details).toContain("boom");
    expect(await prisma.node.count({ where: { classroomId } })).toBe(1);
    expect(await savedChat()).toEqual([
      "teach me",
      expect.stringContaining("only got partway"),
    ]);
  });

  it("says so when it runs out of steps", async () => {
    ai.mockImplementation(() => addNote("Again"));
    const { body } = await ask("go");
    expect(ai).toHaveBeenCalledTimes(10);
    expect(body.message).toContain("ran out of room");
  });

  it("keeps a reply that was cut short", async () => {
    ai.mockReturnValue(say("Half an answer", { done_reason: "length" }));
    const { body } = await ask("go");
    expect(body.message).toMatch(/^Half an answer[\s\S]*ran out of room/);
  });

  it("never lets the AI change notes in another classroom", async () => {
    const other = await prisma.node.create({
      data: {
        classroom: { create: { title: "Other", subject: "S" } },
        title: "Theirs",
        content: "secret",
      },
    });
    ai.mockReturnValueOnce(
      Response.json({
        message: {
          tool_calls: ["get_node_content", "update_node"].map((name) => ({
            function: { name, arguments: { node_id: other.id, content: "x" } },
          })),
        },
      })
    ).mockReturnValueOnce(say("ok"));
    await ask("go");
    const seenByAi = JSON.stringify(ai.mock.calls[1][0].messages);
    expect(seenByAi).not.toContain("secret");
    const after = await prisma.node.findUnique({ where: { id: other.id } });
    expect(after?.content).toBe("secret");
  });

  it("treats a blank answer with no work done as a failure", async () => {
    ai.mockReturnValue(say(""));
    expect((await ask("go")).body.error).toContain("didn't give an answer");
  });
});

describe("saving notes", () => {
  const put = (id: string, body: object) =>
    PUT(new Request("http://test", { method: "PUT", body: JSON.stringify(body) }), {
      params: Promise.resolve({ id }),
    });

  it("saves, but refuses to overwrite a newer version", async () => {
    const node = await prisma.node.create({
      data: {
        classroomId,
        title: "A",
        content: "old",
        updatedAt: new Date(1_000_000),
      },
    });
    const base = { title: "A", baseUpdatedAt: node.updatedAt };
    expect((await put(node.id, { ...base, content: "first" })).status).toBe(200);

    const late = await put(node.id, { ...base, content: "second" });
    expect(late.status).toBe(409);
    expect((await late.json()).current.content).toBe("first");
    expect((await prisma.node.findUnique({ where: { id: node.id } }))?.content).toBe(
      "first"
    );
  });

  it("reports a deleted note", async () => {
    expect((await put("gone", { title: "x" })).status).toBe(404);
  });
});
