import { jar } from "./cookies";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST as runAgentRoute } from "@/app/api/agent/route";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as logout } from "@/app/api/auth/logout/route";
import { POST as setup } from "@/app/api/auth/setup/route";
import * as classroom from "@/app/api/classrooms/[id]/route";
import { POST as summarize } from "@/app/api/classrooms/[id]/summary/route";
import * as classrooms from "@/app/api/classrooms/route";
import * as edges from "@/app/api/edges/route";
import * as nodes from "@/app/api/nodes/[id]/route";
import { startSession } from "@/lib/auth";
import { prisma } from "@/lib/db";

const request = (body: object = {}) =>
  new Request("http://localhost/x", { method: "POST", body: JSON.stringify(body) });
const at = (id: string) => ({ params: Promise.resolve({ id }) });
const admin = { username: "Lam ", password: "correct horse" };

beforeEach(async () => {
  jar.clear();
  await prisma.classroom.deleteMany();
  await prisma.user.deleteMany();
});

describe("first-time setup", () => {
  it("creates the admin, logs in and adopts existing classrooms", async () => {
    await prisma.classroom.create({ data: { title: "Old", subject: "S" } });
    expect((await setup(request(admin))).status).toBe(201);
    const list = await (await classrooms.GET()).json();
    expect(list.map((c: { title: string }) => c.title)).toEqual(["Old"]);
    const user = await prisma.user.findFirstOrThrow();
    expect(user).toMatchObject({ username: "lam", role: "admin" });
    expect(user.passwordHash).not.toContain(admin.password);
  });

  it("works only once, even when tried twice at the same time", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const results = await Promise.all([
      setup(request(admin)),
      setup(request({ ...admin, username: "intruder" })),
    ]);
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect((await setup(request(admin))).status).toBe(409);
    expect(await prisma.user.count()).toBe(1);
    vi.restoreAllMocks();
  });

  it("refuses a short password", async () => {
    expect((await setup(request({ ...admin, password: "short" }))).status).toBe(400);
    expect(await prisma.user.count()).toBe(0);
  });
});

describe("login", () => {
  beforeEach(async () => {
    await setup(request(admin));
    jar.clear();
  });

  it("accepts the right password and nothing else", async () => {
    const wrong = await login(request({ ...admin, password: "nope nope" }));
    const unknown = await login(request({ ...admin, username: "ghost" }));
    expect([wrong.status, unknown.status]).toEqual([401, 401]);
    expect(await wrong.json()).toEqual(await unknown.json());
    expect(jar.size).toBe(0);

    expect((await login(request(admin))).status).toBe(200);
    expect((await classrooms.GET()).status).toBe(200);
  });

  it("logging out ends the session, even for a copied cookie", async () => {
    await login(request(admin));
    const copy = jar.get("session")!;
    await logout();
    jar.set("session", copy);
    expect((await classrooms.GET()).status).toBe(401);
  });

  it("expired sessions stop working", async () => {
    await login(request(admin));
    await prisma.session.updateMany({ data: { expiresAt: new Date(0) } });
    expect((await classrooms.GET()).status).toBe(401);
  });
});

describe("access", () => {
  let routes: Record<string, () => Promise<Response>>;
  let ownerId: string;

  beforeEach(async () => {
    const owner = await prisma.user.create({
      data: { username: "owner", passwordHash: "x" },
    });
    ownerId = owner.id;
    const room = await prisma.classroom.create({
      data: { title: "Private", subject: "S", ownerId },
    });
    const node = await prisma.node.create({
      data: { classroomId: room.id, title: "N", content: "secret" },
    });
    const edge = await prisma.edge.create({
      data: { classroomId: room.id, sourceId: node.id, targetId: node.id },
    });
    routes = {
      "read classroom": () => classroom.GET(request(), at(room.id)),
      "delete classroom": () => classroom.DELETE(request(), at(room.id)),
      "summarize chat": () => summarize(request(), at(room.id)),
      "read note": () => nodes.GET(request(), at(node.id)),
      "edit note": () => nodes.PUT(request({ content: "hacked" }), at(node.id)),
      "delete note": () => nodes.DELETE(request(), at(node.id)),
      "delete link": () => edges.DELETE(request({ id: edge.id })),
      "ask tutor": () =>
        runAgentRoute(request({ classroomId: room.id, message: "hi" })),
    };
  });

  const statuses = async () =>
    Object.fromEntries(
      await Promise.all(
        Object.entries(routes).map(async ([name, call]) => [name, (await call()).status])
      )
    );
  const all = (status: number) =>
    Object.fromEntries(Object.keys(routes).map((name) => [name, status]));
  const untouched = async () => {
    expect((await prisma.node.findFirstOrThrow()).content).toBe("secret");
    expect(await prisma.edge.count()).toBe(1);
  };

  it("blocks every route when logged out", async () => {
    expect(await statuses()).toEqual(all(401));
    expect((await classrooms.GET()).status).toBe(401);
    expect((await classrooms.POST(request({ title: "a", subject: "b" }))).status).toBe(401);
    await untouched();
  });

  it("hides one person's classrooms from another", async () => {
    const other = await prisma.user.create({
      data: { username: "other", passwordHash: "x" },
    });
    await startSession(other.id, request());
    expect(await statuses()).toEqual(all(404));
    expect(await (await classrooms.GET()).json()).toEqual([]);
    await untouched();
  });

  it("lets the owner in", async () => {
    await startSession(ownerId, request());
    expect((await routes["read classroom"]()).status).toBe(200);
    expect((await routes["edit note"]()).status).toBe(200);
  });
});
