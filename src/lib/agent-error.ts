import Anthropic from "@anthropic-ai/sdk";
import type { AgentErrorInfo } from "@/types";

/** A failure with a plain-language message for the student. */
export class AgentError extends Error {
  constructor(
    message: string,
    readonly details?: string
  ) {
    super(message);
    this.name = "AgentError";
  }
}

export function toAgentErrorInfo(error: unknown): AgentErrorInfo {
  if (error instanceof AgentError) {
    return { message: error.message, details: error.details };
  }
  const details = error instanceof Error ? error.message : String(error);
  return { message: describeError(error), details };
}

function describeError(error: unknown): string {
  // Errors in the middle of a streamed reply arrive without a status code
  if (
    error instanceof Anthropic.APIConnectionError &&
    /overloaded_error|api_error/.test(error.message)
  ) {
    return "Claude is having trouble right now. Try again in a few minutes.";
  }
  // Connection errors are also APIErrors, so check them first
  if (error instanceof Anthropic.APIConnectionError) {
    return "Couldn't reach Claude. Check your internet connection and try again.";
  }
  if (error instanceof Anthropic.APIError) {
    const status = error.status ?? 0;
    if (status === 401 || status === 403) {
      return "Claude didn't accept your API key. Check ANTHROPIC_API_KEY in your settings file, then restart the app.";
    }
    if (status === 404) {
      return "The chosen Claude model isn't available. Check CLAUDE_AGENT_MODEL and CLAUDE_QUIZ_MODEL in your settings file.";
    }
    if (status === 429) {
      return "Claude is limiting requests right now. Wait a minute and try again.";
    }
    if (status >= 500) {
      return "Claude is having trouble right now. Try again in a few minutes.";
    }
    if (/credit balance/i.test(error.message)) {
      return "Your Claude account is out of credit. Add credit, then try again.";
    }
    return "Claude couldn't process this request. Try rewording your message.";
  }
  return "Something went wrong while the tutor was working. Please try again.";
}
