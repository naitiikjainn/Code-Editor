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
            if (event.data.leetcode === true) finish(event.data);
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
            ? "An older CodePlay Helper answered. Direct LeetCode submissions require version 1.6 or later."
            : "CodePlay Helper didn’t answer in this tab. Check its site access for " + window.location.hostname + " and reload the tab.");
        this.installed = installed;
    }
}

async function leetCodeRequest(type, payload, timeout, onSubmitted) {
    const helper = await detectExtension();
    if (!helper?.leetcode) throw new HelperUnavailableError(Boolean(helper));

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
        window.postMessage({ type, requestId, payload }, window.location.origin);
    });
}

export const submitToLeetCode = (payload, onSubmitted) =>
    leetCodeRequest("CODEPLAY_SUBMIT_LEETCODE", payload, 120000, onSubmitted);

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

// Submit to Codeforces via extension
export const submitToCodeforces = (contestId, problemIndex, code, languageId) => {
    return new Promise((resolve, reject) => {
        const handler = (event) => {
            if (event.data.type === "CODEPLAY_SUBMIT_RESULT") {
                window.removeEventListener("message", handler);
                clearTimeout(timeoutId);
                
                if (event.data.payload?.success) {
                    resolve(event.data.payload);
                } else {
                    reject(new Error(event.data.payload?.error || "Submission failed"));
                }
            }
        };
        
        window.addEventListener("message", handler);
        
        const timeoutId = setTimeout(() => {
            window.removeEventListener("message", handler);
            reject(new Error("Submission timeout. Make sure CodePlay extension is installed and enabled."));
        }, 60000); // 60 second timeout for submission
        
        window.postMessage({
            type: "CODEPLAY_SUBMIT_CODEFORCES",
            payload: { contestId, problemIndex, code, languageId }
        }, "*");
    });
};

// Check Codeforces login status
export const checkCodeforcesLogin = () => {
    return new Promise((resolve, reject) => {
        const handler = (event) => {
            if (event.data.type === "CODEPLAY_CF_LOGIN_STATUS") {
                window.removeEventListener("message", handler);
                clearTimeout(timeoutId);
                resolve(event.data.payload);
            }
        };
        
        window.addEventListener("message", handler);
        
        const timeoutId = setTimeout(() => {
            window.removeEventListener("message", handler);
            reject(new Error("Login check timeout"));
        }, 10000);
        
        window.postMessage({ type: "CODEPLAY_CHECK_CF_LOGIN" }, "*");
    });
};

// Get Codeforces handle
export const getCodeforcesHandle = () => {
    return new Promise((resolve, reject) => {
        const handler = (event) => {
            if (event.source === window && event.origin === window.location.origin && event.data?.type === "CODEPLAY_CF_HANDLE_RESULT") {
                window.removeEventListener("message", handler);
                clearTimeout(timeoutId);
                
                if (event.data.payload?.success) {
                    resolve(event.data.payload.handle);
                } else {
                    reject(new Error(event.data.payload?.error || "Could not get handle"));
                }
            }
        };
        
        window.addEventListener("message", handler);
        
        const timeoutId = setTimeout(() => {
            window.removeEventListener("message", handler);
            reject(new Error("Handle fetch timeout"));
        }, 10000);
        
        window.postMessage({ type: "CODEPLAY_FETCH_CF_HANDLE" }, "*");
    });
};

export const fetchViaExtension = (url) => {
    return new Promise((resolve, reject) => {
        // We communicate with the Content Script via window.postMessage
        // The Content Script then talks to the Background script.

        const handler = (event) => {
            // Check for response from Content Script
            if (event.data && event.data.type === "CODEPLAY_CF_HTML_RESULT") {
                // Determine if this response corresponds to OUR request? 
                // Currently the protocol is global, so we might receive responses for other inputs if concurrent.
                // But for now, we assume sequential or we can check the URL if the response includes it.
                // Looking at CP31Browser: it just checks the type.

                // Ideally we should match an ID, but let's stick to the existing working pattern.
                // Note: The screenshot error happened because we tried chrome.runtime. 
                // Now we are safely using window events.

                window.removeEventListener("message", handler);
                clearTimeout(timeoutId);

                if (event.data.payload && event.data.payload.success) {
                    resolve(event.data.payload.html);
                } else {
                    reject(new Error(event.data.payload?.error || "Extension returned error"));
                }
            }
        };

        window.addEventListener("message", handler);

        // Timeout safety
        const timeoutId = setTimeout(() => {
            window.removeEventListener("message", handler);
            reject(new Error("Timeout: Extension did not respond. Make sure you are on a page where the extension is active (or localhost)."));
        }, 10000);

        // Send request to Content Script
        window.postMessage({
            type: "CODEPLAY_FETCH_CF_HTML",
            payload: { url: url }
        }, "*");
    });
};
