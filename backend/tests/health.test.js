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
