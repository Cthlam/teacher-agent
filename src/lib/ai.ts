import Anthropic from "@anthropic-ai/sdk";
import type { AgentMode } from "@/types";
import { AgentError } from "./agent-error";
import { readJsonLines } from "./json-lines";

export const anthropicClient = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

const OLLAMA_BASE_URL = process.env.OLLAMA_BASE_URL || "http://localhost:11434";
export const OLLAMA_AGENT_MODEL = process.env.OLLAMA_AGENT_MODEL || "qwen3:14b";
// The quiz models also write the chat summaries
const OLLAMA_QUIZ_MODEL = process.env.OLLAMA_QUIZ_MODEL || OLLAMA_AGENT_MODEL;
export const CLAUDE_AGENT_MODEL = process.env.CLAUDE_AGENT_MODEL || "claude-sonnet-4-6";
const CLAUDE_QUIZ_MODEL =
  process.env.CLAUDE_QUIZ_MODEL || "claude-haiku-4-5-20251001";

export function requireClaudeKey() {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new AgentError(
      "Premium mode needs a Claude API key. Add ANTHROPIC_API_KEY to your settings file, then restart the app."
    );
  }
}

async function requestOllama(
  body: { model: string } & Record<string, unknown>
): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`${OLLAMA_BASE_URL}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch (error) {
    throw new AgentError(
      "Couldn't reach the local AI. Make sure Ollama is running, or switch to Premium mode.",
      `${OLLAMA_BASE_URL}: ${error instanceof Error ? error.message : error}`
    );
  }

  if (!response.ok) {
    const details = `Ollama ${response.status}: ${await response.text()}`;
    throw new AgentError(
      response.status === 404
        ? `The local AI model "${body.model}" isn't installed. Run "ollama pull ${body.model}", or switch to Premium mode.`
        : "The local AI ran into a problem. Try again, or switch to Premium mode.",
      details
    );
  }

  return response;
}

export interface OllamaToolCall {
  function: {
    name: string;
    arguments: Record<string, unknown> | string;
  };
}

interface OllamaChunk {
  message?: { content?: string; tool_calls?: OllamaToolCall[] };
  done_reason?: string;
  error?: string;
}

/** Yields the reply piece by piece as the model writes it */
export async function* streamOllamaChat(
  body: { model: string } & Record<string, unknown>
): AsyncGenerator<OllamaChunk> {
  const response = await requestOllama({ ...body, stream: true });
  try {
    for await (const chunk of readJsonLines<OllamaChunk>(response)) {
      if (chunk.error) throw new Error(chunk.error);
      yield chunk;
    }
  } catch (error) {
    throw new AgentError(
      "The local AI stopped in the middle of its reply. Try again, or switch to Premium mode.",
      error instanceof Error ? error.message : String(error)
    );
  }
}

/** Sends one prompt, without tools, and returns the reply */
export async function completeText(
  prompt: string,
  mode: AgentMode,
  { json = false } = {}
): Promise<{ text: string; cutOff: boolean }> {
  if (mode === "premium") {
    requireClaudeKey();
    const response = await anthropicClient.messages.create({
      model: CLAUDE_QUIZ_MODEL,
      max_tokens: 4096,
      messages: [{ role: "user", content: prompt }],
    });
    const text = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("");
    return { text, cutOff: response.stop_reason === "max_tokens" };
  }

  const response = await requestOllama({
    model: OLLAMA_QUIZ_MODEL,
    stream: false,
    ...(json && { format: "json" }),
    messages: [{ role: "user", content: prompt }],
  });
  const payload = (await response.json()) as OllamaChunk;
  return {
    text: payload.message?.content || "",
    cutOff: payload.done_reason === "length",
  };
}
