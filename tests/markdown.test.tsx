// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import Markdown from "@/components/Markdown";
import { normalizeMath } from "@/lib/math";

afterEach(cleanup);

it.each([
  ["inline", "so $x^2$ and \\(y\\).", "so $$x^2$$ and $$y$$."],
  ["display on one line", "a\n$$E=mc^2$$\nb", "a\n$$\nE=mc^2\n$$\nb"],
  ["brackets", "\\[\na+b\n\\]", "$$\na+b\n$$"],
  ["inside a list", "- item\n  $$x$$", "- item\n  $$\n  x\n  $$"],
  ["already right", "$$\nx\n$$", "$$\nx\n$$"],
  ["inline double dollars", "so $$x$$ here", "so $$x$$ here"],
  ["prices", "costs $5 and $10, or $20", "costs $5 and $10, or $20"],
  ["escaped brackets", "[Forces \\[basic\\]](note:1)", "[Forces \\[basic\\]](note:1)"],
  ["inline code", "`$a$` and $b$", "`$a$` and $$b$$"],
  ["code blocks", "```sh\necho $A$B\n```\n$b$", "```sh\necho $A$B\n```\n$$b$$"],
  ["an unfinished code block", "$b$\n```sh\n$A$", "$$b$$\n```sh\n$A$"],
])("prepares math: %s", (_name, input, output) => {
  expect(normalizeMath(input)).toBe(output);
});

const show = (text: string, inline = false) =>
  render(<Markdown inline={inline}>{text}</Markdown>).container;

it("shows formulas and colored code", () => {
  const page = show("$$\nx^2\n$$\n\n```js\nconst a = 1;\n```");
  expect(page.querySelector(".katex-display")).toBeTruthy();
  expect(page.querySelector(".hljs-keyword")?.textContent).toBe("const");
});

it("doesn't fail on broken math or unknown languages", () => {
  expect(show("$$\n\\frac{\n$$\n\n```nope\nhi\n```").textContent).toContain("hi");
});

it("opens web links in a new tab and blocks unsafe ones", () => {
  const [web, bad] = show("[a](https://x.org) [b](javascript:alert(1))").querySelectorAll("a");
  expect(web.target).toBe("_blank");
  expect(bad.getAttribute("href")).toBeFalsy();
});

it("keeps quiz answers on one line", () => {
  const page = show("2. $x$", true);
  expect(page.querySelector("li, p")).toBeNull();
  expect(page.textContent).toContain("2. ");
  expect(show("# include", true).querySelector("h1")).toBeNull();
});
