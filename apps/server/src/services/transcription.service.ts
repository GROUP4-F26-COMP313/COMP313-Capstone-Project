// TurboScribe has no public API. This sends one retained file when an endpoint is configured.
// A rating or a report with no clip never reaches it.

export function createTurboScribeTranscriber(options: {
  endpoint: string;
  apiKey: string;
  read: (objectKey: string) => Promise<Buffer>;
  fetchImpl?: typeof fetch;
}) {
  const fetchImpl = options.fetchImpl ?? fetch;
  return async function transcribe(_reportId: string, objectKey: string) {
    const bytes = await options.read(objectKey);
    const body = new FormData();
    body.append("file", new Blob([new Uint8Array(bytes)], { type: "video/webm" }), "report.webm");
    const response = await fetchImpl(options.endpoint, {
      method: "POST",
      headers: { Authorization: `Bearer ${options.apiKey}` },
      body,
    });
    if (!response.ok) throw new Error("TurboScribe did not accept the recording.");
    const payload = await response.json() as { text?: unknown };
    if (typeof payload.text !== "string" || payload.text.trim().length === 0) {
      throw new Error("TurboScribe returned no transcript.");
    }
    return payload.text.trim();
  };
}
