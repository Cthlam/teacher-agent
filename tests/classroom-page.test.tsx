// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Suspense } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { GraphData, GraphNode } from "@/types";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
// Stand-in for the map: one button per note
vi.mock("next/dynamic", () => ({
  default: () =>
    function Map(props: { graphData: GraphData; onNodeClick: (n: GraphNode) => void }) {
      return props.graphData.nodes.map((n) => (
        <button key={n.id} onClick={() => props.onNodeClick(n)}>{`map:${n.id}`}</button>
      ));
    },
}));

import ClassroomPage from "@/app/(app)/classroom/[id]/page";

const note = (id: string) => ({
  id,
  title: `Title ${id}`,
  content: `Text ${id}`,
  nodeType: "concept",
  updatedAt: "v1",
});
const put = vi.fn<(url: string, body: Record<string, string>) => Response | Promise<Response>>();
const agent = vi.fn<() => Response>();
const summary = vi.fn<() => Response>();
const quiz = vi.fn<() => Response>();
const result = vi.fn<(body: { answers: number[] }) => Response>();
const remove = vi.fn<() => Response>();

beforeEach(async () => {
  Element.prototype.scrollIntoView = vi.fn();
  vi.spyOn(console, "error").mockImplementation(() => {});
  push.mockReset();
  agent.mockReset();
  summary.mockReset();
  quiz.mockReset();
  result.mockReset();
  remove.mockReset();
  put.mockReset();
  put.mockImplementation((url, body) =>
    Response.json({ id: url.split("/").pop(), ...body, updatedAt: "v2" })
  );
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (init?.method === "PUT") return put(url, JSON.parse(init.body as string));
    if (init?.method === "DELETE") return remove();
    if (url === "/api/agent") return agent();
    if (url.endsWith("/quiz")) return quiz();
    if (url.endsWith("/result")) return result(JSON.parse(init!.body as string));
    if (url.endsWith("/summary")) return summary();
    return Response.json({
      id: "c",
      title: "C",
      subject: "S",
      nodes: [note("a"), note("b")],
      edges: [{ id: "e", sourceId: "a", targetId: "b" }],
      messages: [],
      quizzes: [],
    });
  });
  const params = Promise.resolve({ id: "c" });
  await act(async () => {
    render(
      <Suspense>
        <ClassroomPage params={params} />
      </Suspense>
    );
  });
  await screen.findByText("map:a");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const click = (el: HTMLElement) => act(async () => void fireEvent.click(el));
const open = (id: string) => click(screen.getByText(`map:${id}`));
const editor = () => screen.getByPlaceholderText<HTMLTextAreaElement>("Write markdown content...");
const type = (value: string) => fireEvent.change(editor(), { target: { value } });
async function edit(id: string, value?: string) {
  await open(id);
  await click(screen.getByTitle("Edit node"));
  if (value) type(value);
}

it("opens each note with its own text", async () => {
  await open("a");
  await edit("b");
  expect(editor().value).toBe("Text b");
});

it("saves the edited note before switching", async () => {
  await edit("a", "My edit");
  await open("b");
  expect(put).toHaveBeenCalledOnce();
  expect(put.mock.calls[0]).toEqual([
    "/api/nodes/a",
    { title: "Title a", content: "My edit", baseUpdatedAt: "v1" },
  ]);
  expect(screen.getByText("Title b")).toBeTruthy();
});

it("doesn't save when nothing changed, or after Cancel", async () => {
  await edit("a");
  await open("b");
  await edit("a", "Never mind");
  await click(screen.getByTitle("Cancel"));
  await open("b");
  expect(put).not.toHaveBeenCalled();
});

it.each(["switch", "save", "back"])("stays put with the text if saving fails on %s", async (how) => {
  put.mockImplementation(() => new Response("{}", { status: 500 }));
  await edit("a", "Precious");
  if (how === "switch") await open("b");
  if (how === "save") await click(screen.getByTitle("Save"));
  if (how === "back") await click(screen.getByTitle("Back to classrooms"));
  expect(editor().value).toBe("Precious");
  expect(screen.getByRole("alert").textContent).toContain("couldn't be saved");
  expect(push).not.toHaveBeenCalled();
});

it("saves before going back to the classroom list", async () => {
  await edit("a", "One");
  await click(screen.getByTitle("Back to classrooms"));
  expect(put).toHaveBeenCalledOnce();
  expect(push).toHaveBeenCalledWith("/");
});

const conflictWithTutor = () =>
  put.mockImplementationOnce(() =>
    Response.json(
      { current: { ...note("a"), content: "Tutor text", updatedAt: "v9" } },
      { status: 409 }
    )
  );

it("lets the student keep their version after the tutor changed the note", async () => {
  conflictWithTutor();
  await edit("a", "Mine");
  await open("b");
  expect(screen.getByText("Tutor text")).toBeTruthy();
  expect(editor().value).toBe("Mine");
  await click(screen.getByText("Keep mine"));
  expect(put.mock.calls[1][1]).toMatchObject({ content: "Mine", baseUpdatedAt: "v9" });
  expect(screen.getByText("Mine")).toBeTruthy();
});

it("lets the student take the tutor's version", async () => {
  conflictWithTutor();
  await edit("a", "Mine");
  await click(screen.getByTitle("Save"));
  await click(screen.getByText("Use the other"));
  expect(put).toHaveBeenCalledOnce();
  expect(screen.getByText("Tutor text")).toBeTruthy();
  expect(screen.queryByText("Mine")).toBeNull();
});

async function chat() {
  agent.mockReturnValue(
    Response.json({
      type: "done",
      message: "Sure",
      graphUpdates: { createdNodes: [], updatedNodes: [], createdEdges: [] },
    })
  );
  const input = screen.getByPlaceholderText("Ask your tutor anything...");
  fireEvent.change(input, { target: { value: "Hi" } });
  await act(async () => void fireEvent.keyDown(input, { key: "Enter" }));
  await screen.findByText("Sure");
}

it("shows the story after a reply, with links that open notes", async () => {
  summary.mockReturnValue(
    Response.json({ summary: "- Met [Old name](note:b) and [Gone](note:zzz)" })
  );
  await chat();
  await click(await screen.findByText("Story so far"));
  expect(screen.getByText("Gone").tagName).toBe("SPAN");
  // Uses the note's current title
  await click(screen.getByRole("button", { name: "Title b" }));
  expect(screen.getByText("Text b")).toBeTruthy();
});

it("carries on quietly if the summary fails", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  summary.mockReturnValue(new Response("{}", { status: 500 }));
  await chat();
  expect(summary).toHaveBeenCalledOnce();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByText("Story so far")).toBeNull();
});

it("shows AI errors with details and gives the message back", async () => {
  agent.mockReturnValue(
    Response.json({ error: "AI is offline", details: "raw info" }, { status: 500 })
  );
  const input = screen.getByPlaceholderText<HTMLTextAreaElement>("Ask your tutor anything...");
  fireEvent.change(input, { target: { value: "My question" } });
  await act(async () => void fireEvent.keyDown(input, { key: "Enter" }));
  await waitFor(() => expect(input.value).toBe("My question"));
  expect(screen.getByRole("alert").textContent).toContain("AI is offline");
  expect(screen.getByText("raw info")).toBeTruthy();
});

it("shows the reply while it's being written", async () => {
  let send!: (event: object) => void;
  agent.mockReturnValue(
    new Response(
      new ReadableStream({
        start(controller) {
          send = (event) =>
            controller.enqueue(new TextEncoder().encode(JSON.stringify(event) + "\n"));
        },
      })
    )
  );
  const input = screen.getByPlaceholderText<HTMLTextAreaElement>("Ask your tutor anything...");
  fireEvent.change(input, { target: { value: "Hi" } });
  await act(async () => void fireEvent.keyDown(input, { key: "Enter" }));
  await act(async () => send({ type: "text", text: "See [x](note:b)" }));
  await screen.findByRole("button", { name: "Title b" });
  await act(async () => send({ type: "activity", label: "Linking notes" }));
  await screen.findByText("Linking notes...");
  // The tutor fails: the unfinished text goes, the question comes back
  await act(async () => send({ type: "error", message: "It broke" }));
  await screen.findByText("It broke");
  expect(screen.queryByRole("button", { name: "Title b" })).toBeNull();
  expect(input.value).toBe("Hi");
});

it("opens connected notes, saving edits first", async () => {
  await open("a");
  await click(screen.getByRole("button", { name: "Title b" }));
  expect(screen.getByText("Text b")).toBeTruthy();
});

it("deletes a note after asking", async () => {
  const confirm = vi.fn(() => false);
  vi.stubGlobal("confirm", confirm);
  await open("a");
  await click(screen.getByTitle("Delete note"));
  expect(remove).not.toHaveBeenCalled();

  confirm.mockReturnValue(true);
  remove.mockReturnValueOnce(new Response("{}", { status: 500 }));
  await click(screen.getByTitle("Delete note"));
  expect(screen.getByRole("alert").textContent).toContain("couldn't be deleted");
  expect(screen.getByText("map:a")).toBeTruthy();

  remove.mockReturnValueOnce(Response.json({ success: true }));
  await click(screen.getByTitle("Delete note"));
  expect(screen.queryByText("map:a")).toBeNull();
  expect(screen.queryByText("Text a")).toBeNull();
});

it("saves a quiz result, retrying if needed, and counts only the first run", async () => {
  quiz.mockReturnValue(
    Response.json({
      id: "q",
      nodeId: "a",
      title: "Quiz",
      questions: [
        { question: "Pick", options: ["Right", "Wrong"], correctIndex: 0, explanation: "" },
      ],
    })
  );
  await click(screen.getByTitle("What to review or learn next"));
  await click(screen.getByRole("button", { name: "Quiz me on Title a" }));
  await click(screen.getByText("Wrong"));
  result.mockReturnValueOnce(new Response("{}", { status: 500 }));
  await click(screen.getByText("See results"));
  result.mockReturnValueOnce(
    Response.json({
      id: "q",
      nodeId: "a",
      correctCount: 0,
      questionCount: 1,
      completedAt: new Date().toISOString(),
    })
  );
  await click(screen.getByText("Try saving again"));
  expect(result.mock.calls).toEqual([[{ answers: [1] }], [{ answers: [1] }]]);
  expect(screen.getByText("Scored 0% last time", { exact: false })).toBeTruthy();

  await click(screen.getByText("Try again"));
  await click(screen.getByText("Right"));
  await click(screen.getByText("See results"));
  expect(screen.getByRole("status").textContent).toContain("Practice run");
  expect(result).toHaveBeenCalledTimes(2);
});
