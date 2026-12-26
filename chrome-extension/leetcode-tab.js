// Runs in an isolated world on LeetCode problem pages. Only the extension
// worker can ask this script to submit or check a verdict.
async function leetCodeRequest(path, body) {
    const headers = { Accept: "application/json" };
    if (body) {
        const csrf = document.cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/)?.[1];
        if (!csrf) throw new Error("Open LeetCode, sign in and refresh the problem page.");
        headers["Content-Type"] = "application/json";
        headers["X-CSRFToken"] = csrf;
    }

    const response = await fetch(path, {
        method: body ? "POST" : "GET",
        headers,
        body: body ? JSON.stringify(body) : undefined,
        credentials: "same-origin",
        mode: "same-origin",
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(12000)
    });
    if (response.type === "opaqueredirect" || [401, 403].includes(response.status)) {
        throw new Error("LeetCode denied access. Open the problem in this browser and check your login and any verification prompt.");
    }
    if (response.status === 429) throw new Error("LeetCode rate limit reached. Please wait before trying again.");
    if (response.status >= 500) {
        const error = new Error(`LeetCode is temporarily unavailable (HTTP ${response.status}).`);
        error.retryable = true;
        throw error;
    }
    const data = await response.json().catch(() => null);
    if (!response.ok || !data || data.error) {
        const detail = data?.error || data?.detail || data?.message;
        throw new Error(typeof detail === "string" ? detail.slice(0, 300)
            : `Unexpected LeetCode response (HTTP ${response.status}). Open the problem on LeetCode to check access.`);
    }
    return data;
}

async function sendSolution({ slug, questionId, lang, code }) {
    if (location.pathname.split("/")[2] !== slug) throw new Error("The LeetCode problem changed. Reload it in CodePlay.");
    if (!/^[1-9]\d*$/.test(questionId)) {
        // The display number is not necessarily the judge's internal ID.
        const details = await leetCodeRequest("/graphql", {
            query: "query QuestionId($slug: String!) { question(titleSlug: $slug) { questionId } }",
            variables: { slug }
        });
        questionId = details.data?.question?.questionId;
        if (!/^[1-9]\d*$/.test(questionId)) throw new Error("Could not find the LeetCode question ID. Reopen the problem.");
    }
    const data = await leetCodeRequest(`/problems/${slug}/submit/`, {
        question_id: String(questionId),
        lang,
        typed_code: code
    });
    if (!/^[1-9]\d*$/.test(data.submission_id)) {
        throw new Error(data.detail || data.message || "LeetCode did not return a submission ID.");
    }
    return { submissionId: String(data.submission_id) };
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id) return;
    if (message.type === "LEETCODE_READY") {
        if (/just a moment|attention required|verify you are human/i.test(document.title)) {
            respond({ error: "Open this problem on LeetCode and complete the browser verification before submitting." });
        } else {
            respond({ ready: true });
        }
        return;
    }
    let task;
    if (message.type === "LEETCODE_SEND") {
        task = sendSolution(message.payload);
    } else if (message.type === "LEETCODE_CHECK" && /^[1-9]\d*$/.test(message.submissionId)) {
        task = leetCodeRequest(`/submissions/detail/${message.submissionId}/check/`);
    } else {
        return;
    }
    task.then(data => respond({ success: true, data })).catch(error => respond({
        success: false,
        retryable: error.retryable || error.name === "TimeoutError" || error.name === "TypeError",
        error: error.name === "TimeoutError" ? "LeetCode took too long to respond." : error.message
    }));
    return true;
});
