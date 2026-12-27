import fetch from "node-fetch";
import { setTimeout as wait } from "node:timers/promises";

// Compatibility for pre-1.6 editors. Never retry the write, even on a timeout.
class JudgeError extends Error {
    constructor(status, message, retryable = false) {
        super(message);
        this.status = status;
        this.retryable = retryable;
    }
}

const validId = id => (typeof id === "string" || Number.isSafeInteger(id)) && /^[1-9]\d*$/.test(id);
const validToken = value => typeof value === "string" && /^[\x21-\x7e]{1,8192}$/.test(value) && !/[;,]/.test(value);

async function request(path, headers, body, timeout = 12000) {
    try {
        const response = await fetch("https://leetcode.com" + path, {
            method: body ? "POST" : "GET",
            headers,
            body: body ? JSON.stringify(body) : undefined,
            redirect: "manual",
            signal: AbortSignal.timeout(timeout),
            size: 1024 * 1024
        });
        if (response.status === 429) {
            throw new JudgeError(429, "LeetCode rate limit reached. Wait before trying again.");
        }
        if ([401, 403].includes(response.status) || (response.status >= 300 && response.status < 400)) {
            throw new JudgeError(403, "LeetCode denied access. Check your login and any verification prompt on LeetCode.");
        }
        if (!response.ok) {
            throw new JudgeError(502, `LeetCode returned HTTP ${response.status}.`, response.status >= 500);
        }
        const data = await response.json();
        if (!data || data.error || data.errors) throw new JudgeError(502, "LeetCode rejected the request.");
        return data;
    } catch (error) {
        if (error instanceof JudgeError) throw error;
        if (error.name === "AbortError") throw new JudgeError(504, "LeetCode took too long to respond.", true);
        // Never relay raw upstream bodies, headers or network errors to clients.
        throw new JudgeError(502, "Could not read the LeetCode response.", error.name === "FetchError");
    }
}

async function checkVerdict(submissionId, headers, res) {
    const deadline = Date.now() + 60000;
    let failures = 0;
    for (let attempt = 0; attempt < 40 && !res.destroyed; attempt++) {
        await wait(1500);
        const remaining = deadline - Date.now();
        if (remaining <= 0 || res.destroyed) break;
        let result;
        try {
            result = await request(`/submissions/detail/${submissionId}/check/`, headers, null, Math.min(remaining, 8000));
            failures = 0;
        } catch (error) {
            if (error.retryable && ++failures <= 2) continue;
            throw error;
        }
        if (result.state === "SUCCESS" && typeof result.status_msg === "string" && result.status_msg) {
            return result;
        }
        if (!["PENDING", "STARTED"].includes(result.state)) {
            throw new JudgeError(502, "LeetCode returned an unexpected judging state.");
        }
    }
    return null;
}

export async function submitLeetCode(req, res) {
    const { slug, code, lang, cookie, csrfToken, questionId } = req.body || {};
    res.set("Cache-Control", "no-store");
    if (!validToken(cookie) || !validToken(csrfToken)) {
        return res.status(400).json({ success: false, error: "Sign in to LeetCode and refresh the editor." });
    }
    if (typeof slug !== "string" || !/^[a-z0-9-]{1,200}$/.test(slug) ||
        typeof code !== "string" || !code.trim() || !["cpp", "java", "python3", "javascript"].includes(lang)) {
        return res.status(400).json({ success: false, error: "Invalid LeetCode problem, solution or language." });
    }

    const path = `/problems/${slug}/`;
    const headers = {
        "Content-Type": "application/json",
        Cookie: `LEETCODE_SESSION=${cookie}; csrftoken=${csrfToken}`,
        "X-CSRFToken": csrfToken,
        Referer: "https://leetcode.com" + path,
        Origin: "https://leetcode.com"
    };
    let submissionId;
    let sent = false;
    try {
        let id = questionId;
        if (!validId(id)) {
            const details = await request("/graphql", headers, {
                query: "query QuestionId($slug: String!) { question(titleSlug: $slug) { questionId } }",
                variables: { slug }
            });
            id = details.data?.question?.questionId;
            if (!validId(id)) throw new JudgeError(404, "LeetCode could not find the question ID. Reopen the problem.");
        }
        if (res.destroyed) return;
        sent = true;
        const data = await request(path + "submit/", headers, {
            lang, question_id: String(id), typed_code: code
        });
        if (!validId(data.submission_id)) throw new JudgeError(502, "LeetCode did not return a submission ID.");
        submissionId = data.submission_id;
        const result = await checkVerdict(submissionId, headers, res);
        if (res.destroyed) return;
        if (result) return res.json({ success: true, submissionId, result });
        return res.status(202).json({
            success: false, pending: true, submissionId,
            error: `Submission #${submissionId} is still pending. Check LeetCode submissions before retrying.`
        });
    } catch (error) {
        if (res.destroyed) return;
        const message = error instanceof JudgeError ? error.message : "Could not contact LeetCode.";
        const receipt = submissionId ? `Submission #${submissionId} was received. ` : "";
        const advice = sent ? " Check LeetCode submissions before retrying." : "";
        return res.status(error instanceof JudgeError ? error.status : 502).json({
            success: false, submissionId, error: receipt + message + advice
        });
    }
}
