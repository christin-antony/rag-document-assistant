/**
 * Reads a Server-Sent Events (SSE) HTTP response stream and invokes onData
 * for each complete `data:` payload line. Respects AbortSignal cleanly.
 */
export async function consumeSseStream(
  body: ReadableStream<Uint8Array> | null,
  signal: AbortSignal,
  onData: (payload: string) => void,
): Promise<void> {
  if (!body) {
    throw new Error('Streaming response body is empty.');
  }

  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  try {
    while (true) {
      if (signal.aborted) {
        await reader.cancel().catch(() => undefined);
        break;
      }

      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (!data || data === '[DONE]') continue;
        onData(data);
      }
    }

    if (buffer.startsWith('data:')) {
      const data = buffer.slice(5).trim();
      if (data && data !== '[DONE]') {
        onData(data);
      }
    }
  } finally {
    reader.releaseLock();
  }
}
