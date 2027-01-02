/** Bada JSON tukdon mein: seedhe jawab par hosting ki 4.5 MB ki had hai. */
export function jsonStream(data: unknown, headers: Record<string, string> = {}): Response {
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  let at = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(c) {
      if (at >= bytes.length) { c.close(); return; }
      c.enqueue(bytes.slice(at, at += 262144));
    },
  });
  return new Response(body, { headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers } });
}
