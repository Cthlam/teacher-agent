import "./cookies";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/agent/route";
import { POST as POST_SUMMARY } from "@/app/api/classrooms/[id]/summary/route";
import { GET as GET_CLASSROOM } from "@/app/api/classrooms/[id]/route";
import { GET as LIST_CLASSROOMS } from "@/app/api/classrooms/route";
import { POST as POST_QUIZ } from "@/app/api/nodes/[id]/quiz/route";
import { PUT } from "@/app/api/nodes/[id]/route";
import { POST as POST_RESULT } from "@/app/api/quizzes/[id]/result/route";
import { startSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { readJsonLines } from "@/lib/json-lines";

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
  const events = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  for await (const event of readJsonLines<any>(res)) events.push(event);
  return { events, body: events.at(-1) };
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
    const { body } = await ask("hi");
    expect(body.type).toBe("error");
    expect(body.message).toContain("Couldn't reach the local AI");
    expect(body.details).toContain("fetch failed");
    expect(await savedChat()).toEqual([]);
  });

  it("explains when the model isn't installed", async () => {
    ai.mockReturnValue(new Response("model not found", { status: 404 }));
    expect((await ask("hi")).body.message).toContain("isn't installed");
  });

  it("keeps finished work and the question when it fails partway", async () => {
    ai.mockReturnValueOnce(addNote("Kept")).mockReturnValueOnce(
      new Response("boom", { status: 500 })
    );
    const { body } = await ask("teach me");
    expect(body.type).toBe("done");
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
    expect((await ask("go")).body.message).toContain("didn't give an answer");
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

describe("live replies", () => {
  const lines = (...chunks: object[]) =>
    new Response(chunks.map((c) => JSON.stringify(c)).join("\n"));

  it("streams the text as it's written, hiding the model's reasoning", async () => {
    ai.mockReturnValue(
      lines(
        ...["<thi", "nk>secret</think>", "Hel", "lo <", "b"].map((content) => ({
          message: { content },
        })),
        { message: { content: "" }, done_reason: "stop" }
      )
    );
    const { events, body } = await ask("hi");
    const text = events.filter((e) => e.type === "text").map((e) => e.text);
    expect(text).toEqual(["Hel", "lo ", "<b"]);
    expect(body.message).toBe("Hello <b");
  });

  it("keeps text written before a tool runs, and says what it's doing", async () => {
    ai.mockReturnValueOnce(
      lines(
        { message: { content: "First, the basics." } },
        await addNote("Gravity").json()
      )
    ).mockReturnValueOnce(say("Done!"));
    const { events, body } = await ask("teach me");
    expect(events.slice(0, -1)).toEqual([
      { type: "text", text: "First, the basics." },
      { type: "activity", label: 'Adding "Gravity"' },
      { type: "text", text: "\n\nDone!" },
    ]);
    expect(body.message).toBe("First, the basics.\n\nDone!");
    expect((await savedChat())[1]).toBe(body.message);
  });

  it("reports a local AI error in the middle of a reply", async () => {
    ai.mockReturnValue(lines({ message: { content: "So" } }, { error: "out of memory" }));
    const { body } = await ask("hi");
    expect(body).toMatchObject({ type: "error", details: "out of memory" });
    expect(await savedChat()).toEqual([]);
  });

  it("finishes and saves the reply if the student leaves", async () => {
    ai.mockReturnValueOnce(addNote("A")).mockReturnValueOnce(say("Bye"));
    const res = await POST(
      new Request("http://test", {
        method: "POST",
        body: JSON.stringify({ classroomId, message: "hi" }),
      })
    );
    await res.body!.cancel();
    await vi.waitFor(async () => expect(await savedChat()).toEqual(["hi", "Bye"]));
  });
});

describe("quizzes", () => {
  const params = (id: string) => ({ params: Promise.resolve({ id }) });
  const post = (body: object) =>
    new Request("http://test", { method: "POST", body: JSON.stringify(body) });
  const question = (name: string, correctIndex = 1) => ({
    question: name,
    options: ["a", "b"],
    correctIndex,
    explanation: "e",
  });
  const quizReply = (questions: object[]) =>
    say("```json\n" + JSON.stringify({ title: "Q", questions }) + "\n```");
  const newNote = () =>
    prisma.node.create({ data: { classroomId, title: "Note", content: "c" } });
  const makeQuiz = async (nodeId: string) => {
    const res = await POST_QUIZ(post({ mode: "local" }), params(nodeId));
    return { status: res.status, body: await res.json() };
  };
  const finish = async (id: string, answers: unknown) => {
    const res = await POST_RESULT(post({ answers }), params(id));
    return { status: res.status, body: await res.json() };
  };

  it("leaves out questions that can't be graded", async () => {
    ai.mockReturnValue(quizReply([question("ok"), question("bad", 7)]));
    const { status, body } = await makeQuiz((await newNote()).id);
    expect(status).toBe(201);
    expect(body.questions).toHaveLength(1);
  });

  it("explains when the AI returns no usable quiz", async () => {
    ai.mockReturnValue(say("Sorry!"));
    const { status, body } = await makeQuiz((await newNote()).id);
    expect(status).toBe(500);
    expect(body.error).toContain("usable quiz");
  });

  it("saves the first run only, and shows it on the map, list and to the tutor", async () => {
    const node = await newNote();
    ai.mockReturnValue(quizReply([question("Easy one"), question("Hard one")]));
    const quiz = (await makeQuiz(node.id)).body;

    expect((await finish(quiz.id, [1])).status).toBe(400);
    const first = await finish(quiz.id, [1, 0]);
    expect(first.body).toMatchObject({ nodeId: node.id, correctCount: 1, questionCount: 2 });
    expect((await finish(quiz.id, [1, 1])).body).toEqual(first.body);

    const classroom = await (
      await GET_CLASSROOM(new Request("http://test"), params(classroomId))
    ).json();
    expect(classroom.quizzes).toEqual([first.body]);
    const [listed] = await (await LIST_CLASSROOMS()).json();
    expect(listed).toMatchObject({ knownNodes: 0, dueNodes: 1 });
    expect(listed.quizzes).toBeUndefined();

    // The next quiz goes over what went wrong
    await makeQuiz(node.id);
    const prompt = ai.mock.calls[1][0].messages[0].content;
    expect(prompt).toContain("- Hard one");
    expect(prompt).not.toContain("- Easy one");

    ai.mockReturnValue(say("ok"));
    await ask("hi");
    expect(ai.mock.calls[2][0].messages[0].content).toContain(
      "student knows it 50%, due for review"
    );
  });

  it("keeps other people's notes and quizzes out of reach", async () => {
    const other = await prisma.quiz.create({
      data: {
        classroom: { create: { title: "Other", subject: "S" } },
        node: undefined,
        title: "Q",
        questions: JSON.stringify([question("q")]),
      },
    });
    expect((await finish(other.id, [1])).status).toBe(404);
    const node = await prisma.node.create({
      data: { classroomId: other.classroomId, title: "x", content: "x" },
    });
    expect((await makeQuiz(node.id)).status).toBe(404);
    expect(ai).not.toHaveBeenCalled();
  });
});
