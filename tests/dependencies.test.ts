import { createRequire } from "node:module";
import { expect, it } from "vitest";

it("the 3D map loads a single copy of three", () => {
  // Two copies at different versions leave the 3D map blank
  const from = createRequire(import.meta.url);
  const map = createRequire(from.resolve("react-force-graph-3d"));
  const graph = createRequire(map.resolve("3d-force-graph"));
  const copies = ["three-forcegraph", "three-render-objects"].map((name) =>
    createRequire(graph.resolve(name)).resolve("three")
  );
  expect(copies).toEqual([graph.resolve("three"), graph.resolve("three")]);
});
