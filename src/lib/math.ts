/** Code blocks and inline code, where dollar signs and backslashes are just text */
const CODE = /(^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^[ \t]*\2[^\n]*$|$(?![\s\S]))|(?<!`)(`+)(?!`)[^\n]*?[^`\n]\3(?!`))/m;

const MATH = new RegExp(
  [
    // $$...$$, on one line or several
    String.raw`(?<!\\)\$\$([\s\S]+?)\$\$`,
    // \[...\] at the start of a line; elsewhere it's an escaped bracket
    String.raw`(?<=^[ \t]*)\\\[([\s\S]+?)\\\](?=[ \t]*$)`,
    // \(...\)
    String.raw`\\\((.+?)\\\)`,
    // $...$, but not prices like "$5 and $10"
    String.raw`(?<![\\$])\$(?=[^\s$])((?:\\.|[^$\\\n])*)(?<!\s)\$(?![\d$])`,
  ].join("|"),
  "gm"
);

/**
 * AI models write math in several styles. This turns them all into the one
 * the markdown renderer is set up for: $$ inline, and $$ on its own lines.
 */
export function normalizeMath(markdown: string): string {
  let result = "";
  let rest = markdown;
  while (rest) {
    const code = CODE.exec(rest);
    const end = code ? code.index : rest.length;
    result += convert(rest.slice(0, end)) + (code ? code[0] : "");
    rest = code ? rest.slice(end + code[0].length) : "";
  }
  return result;
}

function convert(text: string): string {
  return text.replace(
    MATH,
    (match, dollars, brackets, parens, single, offset: number) => {
      if (parens ?? single) return `$$${parens ?? single}$$`;
      const body: string = (dollars ?? brackets).trim();
      const lineStart = text.lastIndexOf("\n", offset - 1) + 1;
      const before = text.slice(lineStart, offset);
      const after = text.slice(offset + match.length).split("\n", 1)[0];
      // Display math needs its own lines, at the same depth as the text around it
      if (/^[ \t>]*$/.test(before) && !after.trim()) {
        const lines = body.split("\n").map((l) => l.replace(/^[ \t>]+/, ""));
        return ["$$", ...lines, "$$"].join(`\n${before}`);
      }
      return dollars === undefined ? match : `$$${body.replace(/\s*\n\s*/g, " ")}$$`;
    }
  );
}
