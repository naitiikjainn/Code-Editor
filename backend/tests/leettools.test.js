import { jest } from "@jest/globals";
import express from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import authMiddleware from "../middleware/authMiddleware.js";

const fetch = jest.fn();
jest.unstable_mockModule("node-fetch", () => ({ default: fetch }));
jest.unstable_mockModule("node:timers/promises", () => ({ setTimeout: async () => {} }));
const { default: routes } = await import("../routes/leettools.js");
const app = express();
app.use(express.json());
app.use("/api/leettools", authMiddleware, routes);

const secret = "test-only-signing-key";
const previous = process.env.JWT_SECRET;
beforeAll(() => { process.env.JWT_SECRET = secret; });
afterAll(() => {
    if (previous === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previous;
});
beforeEach(() => fetch.mockReset());

const solution = {
    slug: "largest-rectangle-in-histogram", code: "class Solution {};\n", lang: "cpp",
    questionId: "84", cookie: "test-session", csrfToken: "test-csrf"
};
const post = (changes = {}, token = jwt.sign({ id: "test" }, secret)) =>
    request(app).post("/api/leettools/submit").set("Authorization", "Bearer " + token).send({ ...solution, ...changes });
const receipt = { submission_id: 123 };
const accepted = { state: "SUCCESS", status_msg: "Accepted" };
const submits = () => fetch.mock.calls.filter(([url]) => url.endsWith("/submit/"));
const reply = data => fetch.mockResolvedValueOnce(Response.json(data));

test("only expired CodePlay tokens trigger a refresh, before contacting the judge", async () => {
    const expired = jwt.sign({ id: "test" }, secret, { expiresIn: -1 });
    expect((await post({}, expired).expect(401)).body.code).toBe("TOKEN_EXPIRED");
    expect((await post({}, "invalid").expect(401)).body.code).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
});

test("invalid input never reaches LeetCode", async () => {
    for (const changes of [{ slug: "../other" }, { code: " " }, { lang: "bad" }, { cookie: "" }, { csrfToken: "x;y" }]) {
        await post(changes).expect(400);
    }
    expect(fetch).not.toHaveBeenCalled();
});

test("acceptance after more than 20 seconds of polling requires one write", async () => {
    reply(receipt);
    for (let n = 0; n < 15; n++) reply({ state: n ? "STARTED" : "PENDING" });
    reply(accepted);
    const res = await post().expect(200);
    expect(res.body).toEqual({ success: true, submissionId: 123, result: accepted });
    expect(submits()).toHaveLength(1);
    const [url, options] = submits()[0];
    expect(url).toBe("https://leetcode.com/problems/largest-rectangle-in-histogram/submit/");
    expect(options).toMatchObject({ method: "POST", redirect: "manual" });
    expect(options.signal).toBeDefined();
    expect(JSON.parse(options.body)).toEqual({ lang: "cpp", question_id: "84", typed_code: solution.code });
    expect(fetch.mock.calls.slice(1).every(([url, opts]) =>
        url === "https://leetcode.com/submissions/detail/123/check/" && opts.method === "GET")).toBe(true);
});

test("missing internal ID is resolved by slug and a wrong answer is a completed verdict", async () => {
    reply({ data: { question: { questionId: "1297" } } });
    reply(receipt);
    fetch.mockResolvedValueOnce(new Response("", { status: 503 }));
    reply({ state: "SUCCESS", status_msg: "Wrong Answer" });
    const res = await post({ slug: "maximum-number-of-balloons", questionId: undefined, id: "1189" }).expect(200);
    expect(res.body.result.status_msg).toBe("Wrong Answer");
    expect(fetch.mock.calls[0][0]).toBe("https://leetcode.com/graphql");
    expect(JSON.parse(submits()[0][1].body).question_id).toBe("1297");
    expect(submits()).toHaveLength(1);
});

test("redirects, denied access, bad JSON, absent receipts and write timeouts never retry or leak responses", async () => {
    for (const [response, status] of [
        [new Response("private", { status: 302 }), 403],
        [new Response("private", { status: 403 }), 403],
        [new Response("private", { status: 429 }), 429],
        [new Response("private", { status: 503 }), 502],
        [new Response("<html>private</html>"), 502],
        [Response.json({ detail: "private" }), 502],
        [new DOMException("private", "AbortError"), 504]
    ]) {
        fetch.mockReset();
        if (response instanceof DOMException) fetch.mockRejectedValueOnce(response);
        else fetch.mockResolvedValueOnce(response);
        const res = await post().expect(status);
        expect(res.text).not.toMatch(/private|test-session|test-csrf/);
        expect(fetch).toHaveBeenCalledTimes(1);
    }
});

test("a pending verdict returns the receipt after a bounded number of checks", async () => {
    reply(receipt);
    fetch.mockImplementation(async () => Response.json({ state: "PENDING" }));
    const res = await post().expect(202);
    expect(res.body).toMatchObject({ success: false, pending: true, submissionId: 123 });
    expect(fetch).toHaveBeenCalledTimes(41);
    expect(submits()).toHaveLength(1);
});

test("a failed check preserves the receipt and stops polling", async () => {
    for (const [response, status, checks] of [
        [new Response("", { status: 403 }), 403, 1],
        [new Response("", { status: 503 }), 502, 3],
        [Response.json({ state: "FAILURE" }), 502, 1]
    ]) {
        fetch.mockReset();
        reply(receipt);
        fetch.mockImplementation(async () => response.clone());
        const res = await post().expect(status);
        expect(res.body.submissionId).toBe(123);
        expect(res.body.error).toContain("#123");
        expect(fetch).toHaveBeenCalledTimes(checks + 1);
        expect(submits()).toHaveLength(1);
    }
});
