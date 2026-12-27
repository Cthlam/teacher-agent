import type { AgentEvent } from "@/types";

const THINK_START = "<think>";
const THINK_END = "</think>";

/** Hides <think> blocks, including one that hasn't been closed or fully typed yet */
function visibleText(raw: string): string {
  const text = raw.replace(/<think>[\s\S]*?(?:<\/think>|$)/g, "");
  if (raw.lastIndexOf(THINK_START) > raw.lastIndexOf(THINK_END)) return text;
  for (let n = THINK_START.length - 1; n > 0; n--) {
    if (text.endsWith(THINK_START.slice(0, n))) return text.slice(0, -n);
  }
  return text;
}

/** Collects the tutor's reply across all its steps and passes it on live */
export class ReplyWriter {
  private finished = "";
  private raw = "";
  private sent = 0;

  constructor(private emit: (event: AgentEvent) => void) {}

  /** Everything written so far */
  get text(): string {
    // At the end of a step, a leftover "<" is just text
    const step = this.stepText;
    return this.finished && step ? `${this.finished}\n\n${step}` : this.finished || step;
  }

  get stepText(): string {
    return this.raw.replace(/<think>[\s\S]*?(?:<\/think>|$)/g, "").trim();
  }

  /** Call before each request to the AI; tool calls split a reply into steps */
  startStep() {
    this.finished = this.text;
    this.raw = "";
    this.sent = 0;
  }

  add(delta: string) {
    this.raw += delta;
    const visible = visibleText(this.raw).trimStart();
    if (visible.length <= this.sent) return;
    const gap = this.sent === 0 && this.finished ? "\n\n" : "";
    this.emit({ type: "text", text: gap + visible.slice(this.sent) });
    this.sent = visible.length;
  }

  activity(label: string) {
    this.emit({ type: "activity", label });
  }
}
