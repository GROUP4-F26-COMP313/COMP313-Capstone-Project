import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { createApp } from "../src/app";
import { createMemoryRepository, type MemoryRepository } from "../src/repositories/memory";
import { COOKIE_NAME, cookieValue, signSession } from "../src/utils/sessionCookie";

const SECRET = "test-session-secret";
const IELTS_SOURCE =
  "https://ielts.org/organisations/ielts-for-organisations/compare-ielts/ielts-and-the-cefr";
const FILE_TEXT = "fake-certificate";

function listen(repository: MemoryRepository) {
  const app = createApp({
    repository,
    sessionSecret: SECRET,
    verifyIdToken: async () => {
      throw new Error("unused");
    },
  });
  const server = createServer(app);
  return new Promise<{ baseUrl: string; close: () => Promise<void> }>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address() as AddressInfo;
      resolve({
        baseUrl: `http://127.0.0.1:${address.port}`,
        close: () =>
          new Promise((done, reject) => {
            server.close((error) => (error ? reject(error) : done()));
          }),
      });
    });
  });
}

function sessionToken(response: Response): string | null {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  const lines =
    typeof headers.getSetCookie === "function"
      ? headers.getSetCookie()
      : [response.headers.get("set-cookie") ?? ""];
  for (const line of lines) {
    const value = cookieValue(line, COOKIE_NAME);
    if (value) {
      return value;
    }
  }
  return null;
}

async function postJson(baseUrl: string, path: string, body: unknown) {
  return fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function signedUp(baseUrl: string, email: string, username: string) {
  const response = await postJson(baseUrl, "/session/signup", {
    email,
    username,
    password: "Sup3r-Secret!",
  });
  assert.equal(response.status, 200);
  const token = sessionToken(response);
  assert.ok(token);
  const body = (await response.json()) as { user: { id: string } };
  return { token, userId: body.user.id };
}

function withSession(token: string, method: string, body?: unknown) {
  return {
    method,
    headers: {
      "Content-Type": "application/json",
      Cookie: `${COOKIE_NAME}=${token}`,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  };
}

async function saveSpanish(baseUrl: string, token: string) {
  const response = await fetch(
    `${baseUrl}/profile`,
    withSession(token, "PUT", {
      native_language: "en",
      introduction: "Hello",
      proficient: [{ language: "es", claimed_cefr: "B2", verified: true }],
      targets: ["fr"],
    }),
  );
  assert.equal(response.status, 200);
}

interface OwnerProficient {
  id: string;
  language: string;
  claimed_cefr: string;
  verified: boolean;
}

async function readProfile(baseUrl: string, token: string) {
  const response = await fetch(`${baseUrl}/profile`, withSession(token, "GET"));
  assert.equal(response.status, 200);
  return (await response.json()) as { proficient: OwnerProficient[] };
}

function certificateForm(exam: string, scores: unknown) {
  const form = new FormData();
  form.set("exam", exam);
  form.set("scores", JSON.stringify(scores));
  form.set("file", new Blob([FILE_TEXT], { type: "application/pdf" }), "ielts.pdf");
  return form;
}

function postCertificate(
  baseUrl: string,
  id: string,
  token: string | null,
  exam: string,
  scores: unknown,
) {
  return fetch(`${baseUrl}/proficient-languages/${id}/certificates`, {
    method: "POST",
    headers: token ? { Cookie: `${COOKIE_NAME}=${token}` } : undefined,
    body: certificateForm(exam, scores),
  });
}

test("owner upload of IELTS 8.5 stays pending and unverified", async () => {
  const repository = createMemoryRepository();
  const { baseUrl, close } = await listen(repository);
  try {
    const owner = await signedUp(baseUrl, "cert.owner@example.com", "CertOwner");
    await saveSpanish(baseUrl, owner.token);
    const before = await readProfile(baseUrl, owner.token);
    const row = before.proficient[0];
    assert.deepEqual(Object.keys(row).sort(), ["claimed_cefr", "id", "language", "verified"]);
    assert.equal(row.verified, false);
    const uploaded = await postCertificate(baseUrl, row.id, owner.token, "ielts_overall", {
      overall: 8.5,
    });
    assert.equal(uploaded.status, 201);
    const body = (await uploaded.json()) as {
      status: string;
      proficient_language_id: string;
      file_object_key: string;
      original_filename: string;
      media_type: string;
      size_bytes: number;
      module_result: { outcome: string; cefr?: string; source?: string };
    };
    assert.equal(body.status, "pending");
    assert.equal(body.proficient_language_id, row.id);
    assert.deepEqual(body.module_result, {
      outcome: "proposed",
      cefr: "C2",
      source: IELTS_SOURCE,
    });
    assert.equal(body.file_object_key, "");
    assert.equal(body.original_filename, "ielts.pdf");
    assert.equal(body.media_type, "application/pdf");
    assert.equal(body.size_bytes, FILE_TEXT.length);
    assert.equal(JSON.stringify(body).includes(FILE_TEXT), false);
    assert.equal(JSON.stringify(body).includes('"verified":true'), false);
    const after = await readProfile(baseUrl, owner.token);
    assert.equal(after.proficient[0].id, row.id);
    assert.equal(after.proficient[0].verified, false);
    assert.equal(repository.submissions.length, 1);
    assert.equal(repository.submissions[0].status, "pending");
    assert.equal(JSON.stringify(repository.submissions).includes(FILE_TEXT), false);
  } finally {
    await close();
  }
});

test("a score outside the scale returns 422 and creates no submission", async () => {
  const repository = createMemoryRepository();
  const { baseUrl, close } = await listen(repository);
  try {
    const owner = await signedUp(baseUrl, "cert.scale@example.com", "CertScale");
    await saveSpanish(baseUrl, owner.token);
    const before = await readProfile(baseUrl, owner.token);
    const rejected = await postCertificate(baseUrl, before.proficient[0].id, owner.token, "ielts_overall", {
      overall: 9.5,
    });
    assert.equal(rejected.status, 422);
    const body = (await rejected.json()) as { error_code: string; message: string };
    assert.equal(body.error_code, "VALIDATION_ERROR");
    assert.equal(body.message, "Score is outside the exam scale.");
    assert.equal(repository.submissions.length, 0);
    const after = await readProfile(baseUrl, owner.token);
    assert.equal(after.proficient[0].verified, false);
    assert.equal(after.proficient[0].id, before.proficient[0].id);
  } finally {
    await close();
  }
});

test("an unknown exam returns 422 and creates no submission", async () => {
  const repository = createMemoryRepository();
  const { baseUrl, close } = await listen(repository);
  try {
    const owner = await signedUp(baseUrl, "cert.exam@example.com", "CertExam");
    await saveSpanish(baseUrl, owner.token);
    const before = await readProfile(baseUrl, owner.token);
    const rejected = await postCertificate(baseUrl, before.proficient[0].id, owner.token, "dele", {
      overall: 8.5,
    });
    assert.equal(rejected.status, 422);
    const body = (await rejected.json()) as { error_code: string; message: string };
    assert.equal(body.error_code, "VALIDATION_ERROR");
    assert.equal(body.message, "Unknown exam.");
    assert.equal(repository.submissions.length, 0);
  } finally {
    await close();
  }
});

test("a different user cannot upload against someone else's proficient row", async () => {
  const repository = createMemoryRepository();
  const { baseUrl, close } = await listen(repository);
  try {
    const owner = await signedUp(baseUrl, "cert.hidden@example.com", "CertHidden");
    const other = await signedUp(baseUrl, "cert.other@example.com", "CertOther");
    await saveSpanish(baseUrl, owner.token);
    const profile = await readProfile(baseUrl, owner.token);
    const rejected = await postCertificate(
      baseUrl,
      profile.proficient[0].id,
      other.token,
      "ielts_overall",
      { overall: 8.5 },
    );
    assert.equal(rejected.status, 404);
    const raw = await rejected.text();
    const body = JSON.parse(raw) as { error_code: string; message: string };
    assert.equal(body.error_code, "NOT_FOUND");
    assert.equal(body.message, "Proficient language not found.");
    assert.equal(raw.includes("cert.hidden@example.com"), false);
    assert.equal(raw.includes("Hello"), false);
    assert.equal(repository.submissions.length, 0);
    const after = await readProfile(baseUrl, owner.token);
    assert.equal(after.proficient[0].verified, false);
  } finally {
    await close();
  }
});

test("uploading a certificate without a session returns 401", async () => {
  const repository = createMemoryRepository();
  const { baseUrl, close } = await listen(repository);
  try {
    const owner = await signedUp(baseUrl, "cert.session@example.com", "CertSession");
    await saveSpanish(baseUrl, owner.token);
    const profile = await readProfile(baseUrl, owner.token);
    const rejected = await postCertificate(baseUrl, profile.proficient[0].id, null, "ielts_overall", {
      overall: 8.5,
    });
    assert.equal(rejected.status, 401);
    const body = (await rejected.json()) as { error_code: string; message: string };
    assert.equal(body.error_code, "UNAUTHENTICATED");
    assert.equal(body.message, "Sign in required.");
    assert.equal(repository.submissions.length, 0);
  } finally {
    await close();
  }
});

test("saving the same proficient language keeps an approved verified flag", async () => {
  const repository = createMemoryRepository();
  const { baseUrl, close } = await listen(repository);
  try {
    const owner = await signedUp(baseUrl, "cert.keep@example.com", "CertKeep");
    await saveSpanish(baseUrl, owner.token);
    const before = await repository.getByUserId(owner.userId);
    assert.ok(before);
    const spanish = before.profile.proficient.find((row) => row.language === "es");
    assert.ok(spanish);
    assert.equal(repository.setProficientVerified(owner.userId, "es", true, "C1"), true);
    const saved = await fetch(
      `${baseUrl}/profile`,
      withSession(owner.token, "PUT", {
        native_language: "en",
        introduction: "Still here",
        proficient: [
          { language: "es", claimed_cefr: "B1", verified: false },
          { language: "fr", claimed_cefr: "A2", verified: true },
        ],
        targets: ["en"],
      }),
    );
    assert.equal(saved.status, 200);
    const body = (await saved.json()) as { proficient: OwnerProficient[] };
    const savedSpanish = body.proficient.find((row) => row.language === "es");
    const savedFrench = body.proficient.find((row) => row.language === "fr");
    assert.ok(savedSpanish);
    assert.ok(savedFrench);
    assert.equal(savedSpanish.verified, true);
    assert.equal(savedSpanish.id, spanish.id);
    assert.equal(savedFrench.verified, false);
    const stored = await repository.getByUserId(owner.userId);
    assert.ok(stored);
    const storedSpanish = stored.profile.proficient.find((row) => row.language === "es");
    const storedFrench = stored.profile.proficient.find((row) => row.language === "fr");
    assert.ok(storedSpanish);
    assert.ok(storedFrench);
    assert.equal(storedSpanish.verified, true);
    assert.equal(storedSpanish.verified_cefr, "C1");
    assert.equal(storedSpanish.claimed_cefr, "B1");
    assert.equal(storedSpanish.id, spanish.id);
    assert.equal(storedFrench.verified, false);
    assert.equal(storedFrench.verified_cefr, null);
    assert.notEqual(storedFrench.id, spanish.id);
  } finally {
    await close();
  }
});

test("an administrator approval verifies the language, and a learner cannot review", async () => {
  const repository = createMemoryRepository();
  const { baseUrl, close } = await listen(repository);
  try {
    const owner = await signedUp(baseUrl, "cert.review@example.com", "CertReview");
    await saveSpanish(baseUrl, owner.token);
    const row = (await readProfile(baseUrl, owner.token)).proficient[0];
    const uploaded = await postCertificate(baseUrl, row.id, owner.token, "ielts_overall", {
      overall: 8.5,
    });
    assert.equal(uploaded.status, 201);
    const submission = (await uploaded.json()) as { id: string };
    const reviewPath = `/admin/certificates/${submission.id}/review`;

    const learnerList = await fetch(`${baseUrl}/admin/certificates`, withSession(owner.token, "GET"));
    assert.equal(learnerList.status, 403);
    const learnerReview = await fetch(
      `${baseUrl}${reviewPath}`,
      withSession(owner.token, "POST", { decision: "approved", cefr: "C1" }),
    );
    assert.equal(learnerReview.status, 403);
    assert.equal((await readProfile(baseUrl, owner.token)).proficient[0].verified, false);

    const admin = repository.seedUser({
      email: "cert.admin@example.com",
      username: "CertAdmin",
      role: "admin",
      displayName: "CertAdmin",
    });
    const adminToken = signSession(admin.id, null, SECRET);

    const approved = await fetch(
      `${baseUrl}${reviewPath}`,
      withSession(adminToken, "POST", { decision: "approved", cefr: "C1" }),
    );
    assert.equal(approved.status, 200);
    const approvedBody = (await approved.json()) as { status: string; admin_cefr: string };
    assert.equal(approvedBody.status, "approved");
    assert.equal(approvedBody.admin_cefr, "C1");
    assert.equal((await readProfile(baseUrl, owner.token)).proficient[0].verified, true);
    const stored = await repository.getByUserId(owner.userId);
    assert.equal(stored?.profile.proficient.find((item) => item.language === "es")?.verified_cefr, "C1");

    const again = await fetch(
      `${baseUrl}${reviewPath}`,
      withSession(adminToken, "POST", { decision: "approved", cefr: "C2" }),
    );
    assert.equal(again.status, 409);
  } finally {
    await close();
  }
});
