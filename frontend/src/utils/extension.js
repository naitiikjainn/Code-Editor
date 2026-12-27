export const HELPER_GUIDE = "https://github.com/naitiikjainn/Code-Editor/tree/main/chrome-extension";

// A tab may be restored before Chrome injects the content script. Retry only
// the capability probe, never the request that can actually submit code.
export function detectExtension(timeout = 2500) {
    return new Promise(resolve => {
        let legacy, grace;
        const finish = info => {
            clearTimeout(timer);
            clearTimeout(grace);
            clearInterval(retry);
            window.removeEventListener("message", handler);
            resolve(info);
        };
        const handler = event => {
            if (event.source !== window || event.origin !== window.location.origin ||
                event.data?.type !== "CODEPLAY_EXTENSION_READY") return;
            // An older store copy may answer before a newer local installation.
            if (event.data.backgroundSubmit === true) finish(event.data);
            else if (!legacy) {
                legacy = event.data;
                grace = setTimeout(() => finish(legacy), 200);
            }
        };
        const ping = () => window.postMessage({ type: "CODEPLAY_PING_EXTENSION" }, window.location.origin);
        const timer = setTimeout(() => finish(legacy || null), timeout);
        const retry = setInterval(ping, 400);
        window.addEventListener("message", handler);
        ping();
    });
}

export class HelperUnavailableError extends Error {
    constructor(installed) {
        super(installed
            ? "An older CodePlay Helper answered. Background LeetCode submissions require version 1.7 or later."
            : "CodePlay Helper didn’t answer in this tab. Check its site access for " + window.location.hostname + " and reload the tab.");
        this.installed = installed;
    }
}

async function leetCodeRequest(type, payload, timeout, onSubmitted) {
    const helper = await detectExtension();
    if (!helper?.leetcode || (type === "CODEPLAY_SUBMIT_LEETCODE_BACKGROUND" && !helper.backgroundSubmit)) throw new HelperUnavailableError(Boolean(helper));

    const requestId = crypto.randomUUID();
    return new Promise((resolve, reject) => {
        const cleanup = () => {
            clearTimeout(timer);
            window.removeEventListener("message", handler);
        };
        const handler = event => {
            if (event.source !== window || event.origin !== window.location.origin || event.data?.requestId !== requestId) return;
            if (event.data.type === "CODEPLAY_LEETCODE_SUBMITTED") {
                onSubmitted?.(event.data.submissionId);
                return;
            }
            if (event.data.type !== "CODEPLAY_LEETCODE_RESULT") return;
            cleanup();
            const response = event.data.payload;
            if (response?.success) resolve(response);
            else reject(new Error(response?.error || "CodePlay Helper disconnected. Check your submissions on LeetCode."));
        };
        const timer = setTimeout(() => {
            cleanup();
            reject(new Error("CodePlay Helper timed out. Check LeetCode submissions before retrying."));
        }, timeout);
        window.addEventListener("message", handler);
        window.postMessage({ type, requestId, payload, helperId: helper.helperId }, window.location.origin);
    });
}

export const submitToLeetCode = (payload, onSubmitted) =>
    leetCodeRequest("CODEPLAY_SUBMIT_LEETCODE_BACKGROUND", payload, 120000, onSubmitted);

// The problem list and A2Z sheet may mount together. Share only the
// in-flight request, never cache solved problems across account changes.
let solvedRequest;
export function getLeetCodeSolved() {
    if (!solvedRequest) {
        solvedRequest = leetCodeRequest("CODEPLAY_GET_LEETCODE_SOLVED", null, 30000)
            .then(response => response.solved)
            .finally(() => { solvedRequest = null; });
    }
    return solvedRequest;
}

// Share the bridge so concurrent problem and editorial responses stay separate.
function codeforcesRequest(type, replyType, payload, timeout = 10000) {
    const requestId = crypto.randomUUID();
    return new Promise((resolve, reject) => {
        const cleanup = () => {
            clearTimeout(timer);
            window.removeEventListener("message", handler);
        };
        const handler = event => {
            if (event.source !== window || event.origin !== window.location.origin ||
                event.data?.type !== replyType) return;
            // The earlier store release did not echo request IDs.
            if (event.data.requestId && event.data.requestId !== requestId) return;
            cleanup();
            const result = event.data.payload;
            if (!result || result.success === false) reject(new Error(result?.error || "Codeforces request failed."));
            else resolve(result);
        };
        const timer = setTimeout(() => {
            cleanup();
            reject(new Error("CodePlay Helper did not respond. Check the extension and refresh CodePlay."));
        }, timeout);
        window.addEventListener("message", handler);
        window.postMessage({ type, requestId, payload }, window.location.origin);
    });
}

export const submitToCodeforces = (contestId, problemIndex, code, languageId) =>
    codeforcesRequest("CODEPLAY_SUBMIT_CODEFORCES", "CODEPLAY_SUBMIT_RESULT",
        { contestId, problemIndex, code, languageId }, 60000);

export const checkCodeforcesLogin = () =>
    codeforcesRequest("CODEPLAY_CHECK_CF_LOGIN", "CODEPLAY_CF_LOGIN_STATUS");

export const getCodeforcesHandle = () =>
    codeforcesRequest("CODEPLAY_FETCH_CF_HANDLE", "CODEPLAY_CF_HANDLE_RESULT").then(result => result.handle);

export const fetchViaExtension = url =>
    codeforcesRequest("CODEPLAY_FETCH_CF_HTML", "CODEPLAY_CF_HTML_RESULT", { url }).then(result => result.html);
