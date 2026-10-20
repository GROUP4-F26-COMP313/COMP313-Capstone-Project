import { expect, send, sessionCookie, test } from "./fixtures";

const validProfile = {
  native_language: "en",
  introduction: "I want to practice Spanish.",
  proficient: [{ language: "es", claimed_cefr: "B1" }],
  targets: ["fr"],
};

async function signedInApp(playwright: Parameters<typeof send>[0], baseURL: string) {
  const response = await send(playwright, baseURL, {
    method: "POST",
    path: "/session/signup",
    body: {
      email: "ada@example.com",
      username: "AdaLovelace",
      password: "Sup3r-Secret!",
    },
  });
  const cookie = sessionCookie(response.setCookie);
  if (!cookie) {
    throw new Error("Sign-in did not set a session cookie.");
  }
  return cookie;
}

test("PUT /profile returns 200 and verified stays false", async ({ playwright, baseURL }) => {
  const cookie = await signedInApp(playwright, baseURL);
  const response = await send(playwright, baseURL, {
    method: "PUT",
    path: "/profile",
    cookie,
    body: validProfile,
  });
  expect(response.status).toBe(200);
  expect(response.json?.display_name).toBe("AdaLovelace");
  expect(response.json?.native_language).toBe("en");
  expect(response.json?.introduction).toBe(validProfile.introduction);
  expect(response.json?.targets).toEqual(["fr"]);
  expect(response.json?.proficient.length).toBe(1);
  expect(response.json?.proficient[0].verified).toBe(false);
  expect(response.json?.proficient[0].claimed_cefr).toBe("B1");

  const loaded = await send(playwright, baseURL, { method: "GET", path: "/profile", cookie });
  expect(loaded.status).toBe(200);
  expect(loaded.json?.native_language).toBe("en");
  expect(loaded.json?.proficient[0].verified).toBe(false);
});

test("a 500 character introduction is saved", async ({ playwright, baseURL }) => {
  const cookie = await signedInApp(playwright, baseURL);
  const response = await send(playwright, baseURL, {
    method: "PUT",
    path: "/profile",
    cookie,
    body: { ...validProfile, introduction: "a".repeat(500) },
  });
  expect(response.status).toBe(200);
  expect(response.json?.introduction.length).toBe(500);
});

test("an unknown CEFR returns 422", async ({ playwright, baseURL }) => {
  const cookie = await signedInApp(playwright, baseURL);
  const response = await send(playwright, baseURL, {
    method: "PUT",
    path: "/profile",
    cookie,
    body: {
      ...validProfile,
      proficient: [{ language: "es", claimed_cefr: "Z9" }],
    },
  });
  expect(response.status).toBe(422);
  expect(response.json?.error_code).toBe("VALIDATION_ERROR");
  expect(typeof response.json?.request_id).toBe("string");
});

test("a duplicate language returns 422", async ({ playwright, baseURL }) => {
  const cookie = await signedInApp(playwright, baseURL);
  const response = await send(playwright, baseURL, {
    method: "PUT",
    path: "/profile",
    cookie,
    body: {
      ...validProfile,
      proficient: [
        { language: "es", claimed_cefr: "B1" },
        { language: "es", claimed_cefr: "C1" },
      ],
    },
  });
  expect(response.status).toBe(422);
  expect(response.json?.error_code).toBe("VALIDATION_ERROR");
});

test("a 501 character introduction returns 422", async ({ playwright, baseURL }) => {
  const cookie = await signedInApp(playwright, baseURL);
  const response = await send(playwright, baseURL, {
    method: "PUT",
    path: "/profile",
    cookie,
    body: { ...validProfile, introduction: "a".repeat(501) },
  });
  expect(response.status).toBe(422);
  expect(response.json?.message).toMatch(/500/);
});

test("a request with no cookie returns 401", async ({ playwright, baseURL }) => {
  await signedInApp(playwright, baseURL);
  const getResponse = await send(playwright, baseURL, { method: "GET", path: "/profile" });
  const putResponse = await send(playwright, baseURL, {
    method: "PUT",
    path: "/profile",
    body: validProfile,
  });
  expect(getResponse.status).toBe(401);
  expect(putResponse.status).toBe(401);
  expect(getResponse.json?.error_code).toBe("UNAUTHENTICATED");
});

test("a later save replaces proficient and target rows", async ({ playwright, baseURL }) => {
  const cookie = await signedInApp(playwright, baseURL);
  await send(playwright, baseURL, {
    method: "PUT",
    path: "/profile",
    cookie,
    body: validProfile,
  });
  const response = await send(playwright, baseURL, {
    method: "PUT",
    path: "/profile",
    cookie,
    body: {
      native_language: "fr",
      introduction: "",
      proficient: [],
      targets: [],
    },
  });
  expect(response.status).toBe(200);
  expect(response.json?.native_language).toBe("fr");
  expect(response.json?.proficient).toEqual([]);
  expect(response.json?.targets).toEqual([]);
});

test("a client cannot set verified to true", async ({ playwright, baseURL }) => {
  const cookie = await signedInApp(playwright, baseURL);
  const response = await send(playwright, baseURL, {
    method: "PUT",
    path: "/profile",
    cookie,
    body: {
      ...validProfile,
      proficient: [{ language: "es", claimed_cefr: "B1", verified: true }],
    },
  });
  expect(response.status).toBe(200);
  expect(response.json?.proficient[0].verified).toBe(false);
});
