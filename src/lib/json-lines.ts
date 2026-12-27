/** Reads a streamed response that holds one JSON object per line */
export async function* readJsonLines<T>(response: Response): AsyncGenerator<T> {
  if (!response.body) return;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    // The last piece may still be missing its end
    buffer = done ? "" : lines.pop()!;
    for (const line of lines) {
      if (line.trim()) yield JSON.parse(line) as T;
    }
    if (done) return;
  }
}
