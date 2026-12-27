import { jest } from "@jest/globals";
import request from "supertest";

// Test the actual Express wiring without starting databases, workers or jobs.
process.env.MONGO_URI = "mongodb://localhost/codeplay_test";
process.env.JWT_SECRET = "test-only-signing-key";
jest.unstable_mockModule("../db.js", () => ({ default: jest.fn() }));
jest.unstable_mockModule("../config/redis.js", () => ({ default: { status: "end" } }));
jest.unstable_mockModule("../workers/csesJudgeWorker.js", () => ({
  initCSESJudgeWorker: jest.fn(), setIO: jest.fn()
}));
const intervals = jest.spyOn(globalThis, "setInterval").mockImplementation(() => ({ unref() {} }));
const { app } = await import("../index.js");
intervals.mockRestore();

test("the collaboration server responds", async () => {
  await request(app).get("/").expect(200, "API & Collaboration Server is running...");
});

test("the live submission endpoint requires CodePlay authentication", async () => {
  await request(app).post("/api/leettools/submit").send({}).expect(401);
});

describe("CodePlay sign-in redirects", () => {
  const original = process.env.FRONTEND_URL;
  afterEach(() => {
    if (original === undefined) delete process.env.FRONTEND_URL;
    else process.env.FRONTEND_URL = original;
  });

  test.each(["google", "github"])("%s uses the custom domain with the old Vercel setting", async provider => {
    process.env.FRONTEND_URL = "https://code-editor-phi-two.vercel.app/";
    await request(app).get(`/api/oauth/${provider}/callback`)
      .set("Host", "preview.example")
      .expect(302)
      .expect("Location", "https://www.cod-play.tech/auth/callback?error=no_code");
  });

  test.each([
    ["https://cod-play.tech", "https://www.cod-play.tech"],
    ["https://www.cod-play.tech/", "https://www.cod-play.tech"],
    ["http://localhost:5173", "http://localhost:5173"],
    ["https://custom.example/", "https://custom.example"]
  ])("resolves the configured frontend %s", async (configured, expected) => {
    process.env.FRONTEND_URL = configured;
    await request(app).get("/api/oauth/google/callback?error=access_denied")
      .expect(302)
      .expect("Location", expected + "/auth/callback?error=access_denied");
  });
});
