import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { formatLeetCodeVerdict, leetCodeSnippet, prepareLeetCodeSubmission } from "../src/utils/leetcode.js";
import { detectExtension, fetchViaExtension, submitToLeetCode, HelperUnavailableError } from "../src/utils/extension.js";

const script = name => readFileSync(new URL("../../chrome-extension/" + name, import.meta.url), "utf8");
const problem = { provider: "leetcode", titleSlug: "maximum-number-of-balloons", id: "1189", questionId: "1297" };
const code = "class Solution:\n    pass\n# int main() {";
const solution = prepareLeetCodeSubmission(problem, "python", code);
const accepted = { state: "SUCCESS", status_msg: "Accepted" };

test("the old homepage and room links redirect only from the production alias to a helper-enabled host", () => {
    const config = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
    const bridge = JSON.parse(script("manifest.json")).content_scripts.find(entry => entry.js.includes("content.js"));
    for (const path of ["/", "/:path*"]) {
        const redirect = config.redirects.find(rule => rule.source === path);
        assert.deepEqual(redirect.has, [{ type: "host", value: "code-editor-phi-two.vercel.app" }]);
        assert.equal(redirect.destination, "https://www.cod-play.tech" + path);
        assert.ok(bridge.matches.includes(new URL(redirect.destination).origin + "/*"));
    }
});

test("uses internal IDs and the editor's exact code and language", () => {
    assert.deepEqual(solution, { slug: problem.titleSlug, questionId: "1297", lang: "python3", code });
    for (const language of ["cpp", "java", "javascript"]) {
        assert.equal(prepareLeetCodeSubmission(problem, language, code).lang, language);
    }
    const snippets = [{ lang: "Python", langSlug: "python", code: "old" }, { langSlug: "python3", code }];
    assert.equal(leetCodeSnippet(snippets, "python"), code);
    assert.throws(() => prepareLeetCodeSubmission(problem, "html", code));
    assert.throws(() => prepareLeetCodeSubmission(problem, "cpp", "   "));
    assert.throws(() => prepareLeetCodeSubmission({ provider: "gfg" }, "java", code));
});

test("renders numeric strings, zero passed tests and empty outputs", () => {
    const good = formatLeetCodeVerdict({ ...accepted, status_runtime: "2 ms", runtime_percentile: "86.39" });
    assert.match(good.message, /86.4%/);
    const bad = formatLeetCodeVerdict({ status_msg: "Wrong Answer", total_correct: 0, total_testcases: 4,
        last_testcase: "abc", code_output: "", expected_output: 0 });
    assert.match(bad.message, /Input:\nabc/);
    assert.match(bad.message, /Your output:\n/);
    assert.match(bad.message, /0\/4/);
});

test("a stale helper or a stale response cannot trigger a new submission", async t => {
    const listeners = new Set();
    let installed = false;
    let requests = 0;
    const origin = "http://localhost:5173";
    const emit = data => listeners.forEach(fn => fn({ data, source: window, origin }));
    globalThis.window = {
        location: { origin },
        addEventListener: (_, fn) => listeners.add(fn),
        removeEventListener: (_, fn) => listeners.delete(fn),
        postMessage: ({ type, requestId }) => {
            if (type === "CODEPLAY_PING_EXTENSION") return emit({ type: "CODEPLAY_EXTENSION_READY", leetcode: true, backgroundSubmit: installed });
            requests++;
            emit({ type: "CODEPLAY_LEETCODE_RESULT", requestId: "old", payload: { success: false } });
            emit({ type: "CODEPLAY_LEETCODE_RESULT", requestId, payload: { success: true, result: accepted } });
        }
    };
    t.after(() => { delete globalThis.window; });
    await assert.rejects(submitToLeetCode(solution), err => err instanceof HelperUnavailableError && err.installed);
    installed = true;
    assert.equal((await submitToLeetCode(solution)).result, accepted);
    assert.equal(requests, 1);
    window.postMessage = () => {};
    assert.equal(await detectExtension(1), null);
    assert.equal(listeners.size, 0);
});

test("late helper injection wins over an old reply, without sending two solutions", async t => {
    const origin = "https://www.cod-play.tech";
    const listeners = new Set();
    let probes = 0, posts = 0;
    const emit = (data, source = window, from = origin) =>
        listeners.forEach(fn => fn({ data, source, origin: from }));
    globalThis.window = {
        location: { origin },
        addEventListener: (_, fn) => listeners.add(fn),
        removeEventListener: (_, fn) => listeners.delete(fn),
        postMessage: ({ type, requestId }, destination) => {
            assert.equal(destination, origin);
            if (type === "CODEPLAY_PING_EXTENSION") {
                const ready = { type: "CODEPLAY_EXTENSION_READY", leetcode: true, backgroundSubmit: true };
                emit(ready, {}, origin);
                emit(ready, window, "https://example.com");
                if (++probes === 2) {
                    emit({ type: "CODEPLAY_EXTENSION_READY" });
                    emit(ready);
                }
                return;
            }
            assert.equal(type, "CODEPLAY_SUBMIT_LEETCODE_BACKGROUND");
            posts++;
            emit({ type: "CODEPLAY_LEETCODE_RESULT", requestId, payload: { success: true, result: accepted } });
        }
    };
    t.after(() => { delete globalThis.window; });
    assert.equal((await submitToLeetCode(solution)).result, accepted);
    assert.equal(probes, 2);
    assert.equal(posts, 1);
    assert.equal(listeners.size, 0);
});

test("an unreachable helper offers manual submission without requesting cookies or sending code", async t => {
    const listeners = new Set();
    globalThis.window = {
        location: { origin: "https://cod-play.tech", hostname: "cod-play.tech" },
        addEventListener: (_, fn) => listeners.add(fn),
        removeEventListener: (_, fn) => listeners.delete(fn),
        postMessage: message => assert.deepEqual(message, { type: "CODEPLAY_PING_EXTENSION" })
    };
    t.after(() => { delete globalThis.window; });
    await assert.rejects(submitToLeetCode(solution), err =>
        err instanceof HelperUnavailableError && !err.installed && err.message.includes("cod-play.tech"));
    assert.equal(listeners.size, 0);
});

// The worker may only notify the original editor. No browser, judge tab or DOM
// exists in this fixture, even for slow and failing verdicts.
function fixture({ session = true, csrf = true, submit = { submission_id: 42 }, verdicts = [accepted] } = {}) {
    const calls = [], receipts = [];
    let now = 0, poll = 0;
    const chrome = {
        cookies: { get: async ({ name }) => name === "LEETCODE_SESSION"
            ? session && { value: "private" } : csrf && { value: "mock" } },
        tabs: {
            sendMessage: async (id, message) => receipts.push({ id, ...message })
        }
    };
    const fetch = async (url, options) => {
        assert.equal(new URL(url).origin, "https://leetcode.com");
        const path = new URL(url).pathname;
        calls.push({ path, options });
        if (path === "/graphql") return Response.json({ data: { question: { questionId: "1297" } } });
        const reply = options.method === "POST" ? submit : verdicts[Math.min(poll++, verdicts.length - 1)];
        if (reply instanceof Error) throw reply;
        return reply instanceof Response ? reply : Response.json(reply);
    };
    const worker = vm.createContext({ chrome, fetch, AbortSignal, Date: { now: () => now },
        setTimeout: (fn, ms) => { now += ms; fn(); } });
    vm.runInContext(script("leetcode.js"), worker);
    const run = (payload = solution) => worker.submitLeetCode(payload, { tab: { id: 1 } }, "request");
    return { run, calls, receipts, posts: () => calls.filter(c => c.path.endsWith("/submit/")) };
}

test("no LeetCode content script, window or tab fallback ships with the worker", () => {
    const manifest = JSON.parse(script("manifest.json"));
    assert.ok(manifest.host_permissions.includes("https://leetcode.com/*"));
    assert.equal(manifest.content_scripts.flatMap(c => c.matches).some(s => s.includes("leetcode.com")), false);
    assert.doesNotMatch(script("leetcode.js"), /chrome\.(?:windows|tabs\.(?!sendMessage))/);
});

test("an ambiguous network error during submission never repeats the write", async () => {
    for (const submit of [new TypeError("failed"), new DOMException("timeout", "TimeoutError")]) {
        const f = fixture({ submit });
        await assert.rejects(f.run(), /before retrying/);
        assert.equal(f.calls.length, 1);
    }
});

test("a verdict after 20 seconds still succeeds with only one POST and a receipt", async () => {
    const f = fixture({ verdicts: [{ state: "PENDING" }, ...Array(15).fill({ state: "STARTED" }), accepted] });
    assert.equal((await f.run()).result.status_msg, "Accepted");
    assert.equal(f.posts().length, 1);
    const { path, options } = f.posts()[0];
    assert.equal(path, "/problems/maximum-number-of-balloons/submit/");
    assert.deepEqual(JSON.parse(options.body), { lang: "python3", typed_code: code, question_id: "1297" });
    assert.equal(options.credentials, "include");
    assert.equal(options.redirect, "manual");
    assert.equal(f.receipts[0].id, 1);
    assert.equal(f.receipts[0].requestId, "request");
    assert.equal(options.headers["X-CSRFToken"], "mock");
    assert.equal(f.receipts[0].submissionId, "42");
    assert.equal(f.calls.at(-1).path, "/submissions/detail/42/check/");
});

test("missing metadata is looked up by slug, never by the display number", async () => {
    const f = fixture({ verdicts: [{ state: "SUCCESS", status_msg: "Compile Error" }] });
    const result = await f.run({ ...solution, questionId: undefined });
    assert.equal(result.result.status_msg, "Compile Error");
    assert.equal(f.calls[0].path, "/graphql");
    assert.equal(JSON.parse(f.posts()[0].options.body).question_id, "1297");
});

test("no submission without login, CSRF, a safe slug and nonempty code", async () => {
    for (const options of [{ session: false }, { csrf: false }]) {
        const f = fixture(options);
        await assert.rejects(f.run(), /sign in/i);
        assert.equal(f.calls.length, 0);
    }
    const f = fixture();
    await assert.rejects(f.run({ ...solution, slug: "../a" }), /Invalid/);
    await assert.rejects(f.run({ ...solution, code: "" }), /Invalid/);
    assert.equal(f.calls.length, 0);
});

test("rejections and malformed responses never cause polling or retries", async () => {
    for (const [submit, expected] of [
        [new Response("blocked", { status: 403 }), /denied access/],
        [new Response("", { status: 429 }), /rate limit/],
        [new Response("<html>Login</html>"), /Unexpected/],
        [{ detail: "Please wait" }, /Please wait/],
        [{}, /submission ID/]
    ]) {
        const f = fixture({ submit });
        await assert.rejects(f.run(), expected);
        assert.equal(f.calls.length, 1);
    }
});

test("a timeout or failed check preserves the submission ID and never repeats the POST", async () => {
    for (const verdict of [{ state: "PENDING" }, { state: "FAILURE" }, new Response("", { status: 403 })]) {
        const f = fixture({ verdicts: [verdict] });
        await assert.rejects(f.run(), /#42 was received/);
        assert.equal(f.posts().length, 1);
        assert.ok(f.calls.length <= 41);
    }
});

test("a transient status failure retries only the check without browser navigation", async () => {
    const f = fixture({ verdicts: [new Response("", { status: 503 }), accepted] });
    assert.equal((await f.run()).result.status_msg, "Accepted");
    assert.equal(f.posts().length, 1);
    assert.equal(f.calls.length, 3);
});

test("the worker only returns accepted slugs to the editor, and rejects unrelated origins", async () => {
    const requests = [];
    let receive;
    const worker = vm.createContext({
        chrome: {
            runtime: { onMessage: { addListener: fn => { receive = fn; } } },
            cookies: { get: async () => ({ value: "never-return-this" }) }
        },
        AbortSignal,
        importScripts: name => vm.runInContext(script(name), worker),
        fetch: async (url, options) => {
            assert.equal(url, "https://leetcode.com/graphql");
            const { variables } = JSON.parse(options.body);
            requests.push(variables.skip);
            const titleSlug = variables.skip ? "two-sum" : problem.titleSlug;
            return Response.json({ data: { userStatus: { isSignedIn: true },
                questionList: { totalNum: 2, data: [{ titleSlug }] } } });
        }
    });
    vm.runInContext(script("background.js"), worker);
    const request = origin => new Promise(resolve => receive({ type: "GET_LEETCODE_SOLVED" },
        { origin, frameId: 0, tab: { id: 1 } }, resolve));
    assert.equal((await request("https://codeforces.com")).success, false);
    assert.equal(requests.length, 0);
    const result = await request("https://cod-play.tech");
    assert.deepEqual(structuredClone(result), { success: true, solved: [problem.titleSlug, "two-sum"] });
    assert.deepEqual(requests, [0, 1]);
});

test("two concurrent Codeforces lookups use their own response", async t => {
    const listeners = new Set();
    const sent = [];
    const origin = "https://www.cod-play.tech";
    globalThis.window = {
        location: { origin },
        addEventListener: (_, fn) => listeners.add(fn),
        removeEventListener: (_, fn) => listeners.delete(fn),
        postMessage: msg => sent.push(msg)
    };
    t.after(() => { delete globalThis.window; });
    const first = fetchViaExtension("https://codeforces.com/contest/1/problem/A");
    const second = fetchViaExtension("https://codeforces.com/blog/entry/123");
    const reply = (i, html, from = origin) => listeners.forEach(fn => fn({
        source: window, origin: from, data: {
            type: "CODEPLAY_CF_HTML_RESULT", requestId: sent[i].requestId, payload: { success: true, html }
        }
    }));
    reply(0, "wrong", "https://example.com");
    reply(1, "editorial");
    reply(0, "problem");
    assert.deepEqual(await Promise.all([first, second]), ["problem", "editorial"]);
    assert.equal(listeners.size, 0);
});

test("the editor bridge only sends the solution to the selected Helper after a click", () => {
    const origin = "https://www.cod-play.tech";
    let receive;
    const sent = [];
    const window = { location: { origin }, postMessage() {}, addEventListener: (_, fn) => { receive = fn; } };
    const userActivation = { isActive: false };
    vm.runInNewContext(script("content.js"), {
        window, location: window.location, navigator: { userActivation },
        chrome: { runtime: { id: "selected", onMessage: { addListener() {} }, sendMessage: msg => sent.push(msg) } }
    });
    const submit = helperId => receive({ source: window, origin,
        data: { type: "CODEPLAY_SUBMIT_LEETCODE_BACKGROUND", requestId: "request", helperId, payload: solution } });
    submit("selected");
    userActivation.isActive = true;
    submit("other");
    assert.equal(sent.length, 0);
    submit("selected");
    assert.equal(sent.length, 1);
    assert.equal(sent[0].type, "SUBMIT_LEETCODE");
    assert.equal(sent[0].payload.code, code);
});
