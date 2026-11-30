import assert from "node:assert/strict";
import test from "node:test";
import { createTurboScribeTranscriber } from "../src/services/transcription.service";

test("a retained report file is posted once, and a failed response does not invent a transcript", async () => {
  const calls: Array<{ url: string; authorization: string | null; type: string; size: number }> = [];
  const transcribe = createTurboScribeTranscriber({
    endpoint: "https://transcripts.example.test/jobs",
    apiKey: "secret",
    read: async (key) => {
      assert.equal(key, "report/session/clip.webm");
      return Buffer.from("webm-bytes");
    },
    fetchImpl: async (url, init) => {
      const body = init?.body;
      assert.ok(body instanceof FormData);
      const file = body.get("file");
      assert.ok(file instanceof Blob);
      calls.push({
        url: String(url),
        authorization: new Headers(init?.headers).get("authorization"),
        type: file.type,
        size: file.size,
      });
      return new Response(JSON.stringify({ text: " They shouted. " }), { status: 200 });
    },
  });

  assert.equal(await transcribe("report-1", "report/session/clip.webm"), "They shouted.");
  assert.deepEqual(calls, [{
    url: "https://transcripts.example.test/jobs",
    authorization: "Bearer secret",
    type: "video/webm",
    size: Buffer.from("webm-bytes").byteLength,
  }]);

  const failing = createTurboScribeTranscriber({
    endpoint: "https://transcripts.example.test/jobs",
    apiKey: "secret",
    read: async () => Buffer.from("webm-bytes"),
    fetchImpl: async () => new Response("no", { status: 502 }),
  });
  await assert.rejects(() => failing("report-1", "report/session/clip.webm"), /did not accept/);
});

test("the transcriber rejects when the response text is empty or missing", async () => {
  for (const payload of [{ text: "   " }, { text: "" }, {}, { text: 5 }]) {
    const transcribe = createTurboScribeTranscriber({
      endpoint: "https://transcripts.example.test/jobs",
      apiKey: "secret",
      read: async () => Buffer.from("webm-bytes"),
      fetchImpl: async () => new Response(JSON.stringify(payload), { status: 200 }),
    });
    await assert.rejects(() => transcribe("report-1", "report/session/clip.webm"), /returned no transcript/);
  }
});
