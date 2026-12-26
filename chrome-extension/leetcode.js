// Service worker helpers. Never pass session cookies to CodePlay.
const leetCodeOrigin = "https://leetcode.com";
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function requireLeetCodeSession() {
    const session = await chrome.cookies.get({ url: leetCodeOrigin, name: "LEETCODE_SESSION" });
    if (!session) throw new Error("Sign in to LeetCode in this browser profile first.");
}

async function getLeetCodeSolved() {
    await requireLeetCodeSession();
    const csrf = await chrome.cookies.get({ url: leetCodeOrigin, name: "csrftoken" });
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
        const response = await fetch(`${leetCodeOrigin}/graphql`, {
            method: "POST",
            credentials: "include",
            redirect: "error",
            headers: {
                "Content-Type": "application/json",
                ...(csrf ? { "X-CSRFToken": csrf.value } : {})
            },
            body: JSON.stringify({ query, variables: { skip } }),
            signal
        });
        if (!response.ok) throw new Error("Could not sync LeetCode progress.");
        const { data } = await response.json();
        const page = data?.questionList;
        if (!data?.userStatus?.isSignedIn || !page?.data?.length) break;
        for (const question of page.data) solved.add(question.titleSlug);
        skip += page.data.length;
        if (skip >= page.totalNum) break;
    }
    return { solved: [...solved] };
}

async function waitForLeetCode(tabId) {
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
        // Retry only the readiness probe. Replaying a POST could submit twice.
        const reply = await chrome.tabs.sendMessage(tabId, { type: "LEETCODE_READY" }).catch(() => null);
        if (reply?.error) throw new Error(reply.error);
        if (reply?.ready) return;
        await delay(250);
    }
    throw new Error("Could not open the problem. Check your LeetCode login and CodePlay Helper site access.");
}

async function askLeetCode(tabId, message) {
    const reply = await chrome.tabs.sendMessage(tabId, message);
    if (!reply?.success) {
        const error = new Error(reply?.error || "The LeetCode tab stopped responding.");
        error.retryable = reply?.retryable;
        throw error;
    }
    return reply.data;
}

async function submitLeetCode(payload, sender, requestId) {
    const { slug, code, lang } = payload || {};
    if (typeof slug !== "string" || !/^[a-z0-9-]+$/.test(slug) ||
        typeof code !== "string" || !code.trim() || !["cpp", "java", "python3", "javascript"].includes(lang)) {
        throw new Error("Invalid LeetCode problem, code or language.");
    }
    await requireLeetCodeSession();
    const url = `${leetCodeOrigin}/problems/${slug}/`;
    const windowId = sender.tab.windowId;
    // Prefer a ready problem page. Tabs opened before a helper upgrade may
    // lack the content script, so probe before deciding to reuse one.
    const [existing] = await chrome.tabs.query({ url: url + "*", windowId, status: "complete" });
    const reuse = existing && await chrome.tabs.sendMessage(existing.id, { type: "LEETCODE_READY" })
        .then(reply => reply?.ready).catch(() => false);
    const tab = reuse ? existing : await chrome.tabs.create({ url, active: false, windowId });
    let submissionId;
    let sent = false;
    try {
        if (!reuse) await waitForLeetCode(tab.id);
        sent = true;
        ({ submissionId } = await askLeetCode(tab.id, { type: "LEETCODE_SEND", payload }));
        chrome.tabs.sendMessage(sender.tab.id, {
            type: "LEETCODE_SUBMITTED", requestId, submissionId
        }).catch(() => {});

        const deadline = Date.now() + 60000;
        let transientErrors = 0;
        while (Date.now() < deadline) {
            await delay(1500);
            let result;
            try {
                result = await askLeetCode(tab.id, { type: "LEETCODE_CHECK", submissionId });
                transientErrors = 0;
            } catch (error) {
                if (error.retryable && ++transientErrors <= 2) continue;
                throw error;
            }
            if (result.state === "SUCCESS" && result.status_msg) return { submissionId, result };
            if (!["PENDING", "STARTED"].includes(result.state)) {
                throw new Error(result.status_msg || "LeetCode returned an unexpected judging state.");
            }
        }
        throw new Error("The verdict is still pending.");
    } catch (error) {
        if (submissionId) {
            throw new Error(`Submission #${submissionId} was received. ${error.message} Check ${url}submissions/`);
        }
        if (sent) throw new Error(`${error.message} Check LeetCode submissions before retrying.`);
        throw error;
    } finally {
        // Leave the tab alone if the user selected it or navigated elsewhere.
        const current = !reuse && await chrome.tabs.get(tab.id).catch(() => null);
        if (current && !current.active && current.url?.startsWith(url)) {
            await chrome.tabs.remove(tab.id).catch(() => {});
        }
    }
}
