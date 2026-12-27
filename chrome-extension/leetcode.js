// All judge requests originate here, with Chrome's existing LeetCode session.
// Only the receipt and judge feedback cross the bridge to the editor.
const leetCodeOrigin = "https://leetcode.com";
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const validJudgeId = id => (typeof id === "string" || Number.isSafeInteger(id)) && /^[1-9]\d*$/.test(id);

async function requireLeetCodeSession() {
    const session = await chrome.cookies.get({ url: leetCodeOrigin, name: "LEETCODE_SESSION" });
    if (!session) throw new Error("Sign in to LeetCode in this browser profile first.");
}

async function leetCodeRequest(path, body, signal = AbortSignal.timeout(12000)) {
    const headers = { Accept: "application/json" };
    if (body) {
        const csrf = await chrome.cookies.get({ url: leetCodeOrigin, name: "csrftoken" });
        if (!csrf?.value) throw new Error("Sign in to LeetCode again to refresh your session.");
        headers["Content-Type"] = "application/json";
        headers["X-CSRFToken"] = csrf.value;
    }
    try {
        const response = await fetch(leetCodeOrigin + path, {
            method: body ? "POST" : "GET",
            headers,
            body: body ? JSON.stringify(body) : undefined,
            credentials: "include",
            redirect: "manual",
            cache: "no-store",
            signal
        });
        if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400) ||
            [401, 403].includes(response.status)) {
            throw new Error("LeetCode denied access. Check your login and any browser verification on LeetCode.");
        }
        if (response.status === 429) throw new Error("LeetCode rate limit reached. Wait before trying again.");
        if (response.status >= 500) {
            const error = new Error(`LeetCode is temporarily unavailable (HTTP ${response.status}).`);
            error.retryable = true;
            throw error;
        }
        const data = await response.json();
        if (!response.ok || !data || data.error || data.errors?.length) {
            const detail = data?.error || data?.detail || data?.message;
            throw new Error(typeof detail === "string" ? detail.slice(0, 300)
                : `Unexpected LeetCode response (HTTP ${response.status}). Check your session.`);
        }
        return data;
    } catch (err) {
        if (err.name === "SyntaxError") throw new Error("Unexpected LeetCode response. Check your login and browser verification.");
        if (err.name !== "TimeoutError" && err.name !== "TypeError" && err.name !== "AbortError") throw err;
        const error = new Error(err.name === "TypeError" ? "Could not reach LeetCode." : "LeetCode took too long to respond.");
        error.retryable = true;
        throw error;
    }
}

async function getLeetCodeSolved() {
    await requireLeetCodeSession();
    const query = `query Solved($skip: Int!) {
        userStatus { isSignedIn }
        questionList(categorySlug: "", skip: $skip, limit: 100, filters: {status: AC}) {
            totalNum
            data { titleSlug }
        }
    }`;
    const solved = new Set();
    const signal = AbortSignal.timeout(25000);
    for (let skip = 0; ; ) {
        const { data } = await leetCodeRequest("/graphql", { query, variables: { skip } }, signal);
        const page = data?.questionList;
        if (!data?.userStatus?.isSignedIn) throw new Error("Sign in to LeetCode to sync your progress.");
        if (!page?.data?.length) break;
        for (const question of page.data) solved.add(question.titleSlug);
        skip += page.data.length;
        if (skip >= page.totalNum) break;
    }
    return { solved: [...solved] };
}

async function pollLeetCode(submissionId) {
    const deadline = Date.now() + 60000;
    let transientErrors = 0;
    while (Date.now() < deadline) {
        await delay(1500);
        const remaining = deadline - Date.now();
        if (remaining <= 0) break;
        let result;
        try {
            result = await leetCodeRequest(`/submissions/detail/${submissionId}/check/`, null,
                AbortSignal.timeout(Math.min(remaining, 10000)));
            transientErrors = 0;
        } catch (error) {
            if (error.retryable && ++transientErrors <= 2) continue;
            throw error;
        }
        if (result.state === "SUCCESS" && result.status_msg) return result;
        if (!["PENDING", "STARTED"].includes(result.state)) {
            throw new Error(result.status_msg || "LeetCode returned an unexpected judging state.");
        }
    }
    throw new Error("The verdict is still pending.");
}

async function submitLeetCode(payload, sender, requestId) {
    const { slug, code, lang } = payload || {};
    if (typeof slug !== "string" || !/^[a-z0-9-]{1,200}$/.test(slug) ||
        typeof code !== "string" || !code.trim() || !["cpp", "java", "python3", "javascript"].includes(lang)) {
        throw new Error("Invalid LeetCode problem, code or language.");
    }
    await requireLeetCodeSession();
    let questionId = payload.questionId;
    if (!validJudgeId(questionId)) {
        const details = await leetCodeRequest("/graphql", {
            query: "query QuestionId($slug: String!) { question(titleSlug: $slug) { questionId } }",
            variables: { slug }
        });
        questionId = details.data?.question?.questionId;
        if (!validJudgeId(questionId)) throw new Error("Could not find the LeetCode question ID. Reopen the problem.");
    }

    // There is exactly one write. A lost response may still mean it was accepted.
    let submissionId;
    try {
        const receipt = await leetCodeRequest(`/problems/${slug}/submit/`, {
            question_id: String(questionId), lang, typed_code: code
        });
        if (!validJudgeId(receipt.submission_id)) {
            throw new Error(receipt.detail || receipt.message || "LeetCode did not return a submission ID.");
        }
        submissionId = String(receipt.submission_id);
        // Send progress only to the editor that initiated the request.
        chrome.tabs.sendMessage(sender.tab.id, {
            type: "LEETCODE_SUBMITTED", requestId, submissionId
        }, { frameId: 0 }).catch(() => {});
        return { submissionId, result: await pollLeetCode(submissionId) };
    } catch (error) {
        if (submissionId) {
            throw new Error(`Submission #${submissionId} was received. ${error.message} Check ${leetCodeOrigin}/problems/${slug}/submissions/`);
        }
        throw new Error(`${error.message} Check LeetCode submissions before retrying.`);
    }
}
