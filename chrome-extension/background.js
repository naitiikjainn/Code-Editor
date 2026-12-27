// Background Service Worker

importScripts("leetcode.js");

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === "CHECK_LOGIN_STATUS") {
        (async () => {
            const status = {
                codeforces: { loggedIn: false, user: null },
                leetcode: { loggedIn: false, user: null }
            };

            // 1. Check Codeforces
            try {
                const res = await fetch("https://codeforces.com", { credentials: "include", signal: AbortSignal.timeout(6000) });
                const html = await res.text();
                const match = html.match(/href="\/profile\/([^"]+)"[^>]*>[^<]+<\/a>\s*\|\s*<a[^>]*logout/i);
                if (match && match[1]) {
                    status.codeforces.loggedIn = true;
                    status.codeforces.user = match[1];
                }
            } catch (e) { console.error("CF Check Failed", e); }

            // 2. Check LeetCode
            try {
                const session = await chrome.cookies.get({ url: "https://leetcode.com", name: "LEETCODE_SESSION" });
                if (session) {
                    status.leetcode.loggedIn = true;
                    status.leetcode.user = "Session Active";
                }
            } catch (e) { console.error("LC Check Failed", e); }

            sendResponse(status);
        })();
        return true;
    }

    const allowed = ["https://cod-play.tech", "https://www.cod-play.tech", "http://localhost:5173"];
    if (!sender.tab || sender.frameId !== 0 || !allowed.includes(sender.origin)) {
        sendResponse({ success: false, error: "Open CodePlay to use this action." });
        return;
    }

    if (message.type === "SUBMIT_LEETCODE" || message.type === "GET_LEETCODE_SOLVED") {
        const task = message.type === "SUBMIT_LEETCODE"
            ? submitLeetCode(message.payload, sender, message.requestId)
            : getLeetCodeSolved();
        task.then(data => sendResponse({ success: true, ...data }))
            .catch(error => sendResponse({ success: false, error: error.message }));
        return true;
    }

    if (message.type === "SUBMIT_CODEFORCES") {
        const { contestId, problemIndex, code, languageId } = message.payload || {};
        if (!/^\d{1,10}$/.test(contestId) || !/^[A-Z][A-Z0-9]*$/i.test(problemIndex || "") ||
            typeof code !== "string" || !code.trim()) {
            sendResponse({ success: false, error: "Invalid Codeforces problem or solution." });
            return;
        }
        (async () => {
            let tab;
            try {
                const response = await fetch("https://codeforces.com", { credentials: "include", signal: AbortSignal.timeout(10000) });
                const html = await response.text();
                if (!html.includes("/logout")) throw new Error("Not logged in to Codeforces. Please log in first.");
                const handle = html.match(/href="\/profile\/([^"]+)"/)?.[1];
                const url = `https://codeforces.com/contest/${contestId}/submit`;
                tab = await chrome.tabs.create({ url, active: false, windowId: sender.tab.windowId });
                // Only retry the read-only probe, never repeat an ambiguous submission.
                let ready = false;
                for (let i = 0; i < 50; i++) {
                    const check = await chrome.tabs.sendMessage(tab.id, { type: "CODEPLAY_CHECK_LOGIN" }).catch(() => null);
                    if (check?.success) { ready = true; break; }
                    await new Promise(resolve => setTimeout(resolve, 500));
                }
                if (!ready) throw new Error("Codeforces submission page did not load.");
                const submittedAt = Math.floor(Date.now() / 1000);
                const result = await chrome.tabs.sendMessage(tab.id, {
                    type: "CODEPLAY_PERFORM_SUBMIT", payload: { contestId, problemIndex, code, languageId }
                });
                if (!result?.success) throw new Error(result?.error || "Check your submissions on Codeforces.");
                sendResponse({ success: true, message: result.message, handle });
                if (handle) pollVerdict(contestId, problemIndex, handle, submittedAt);
            } catch (error) {
                sendResponse({ success: false, error: error.message });
            } finally {
                const current = tab && await chrome.tabs.get(tab.id).catch(() => null);
                if (current && !current.active && current.url?.startsWith("https://codeforces.com/")) {
                    await chrome.tabs.remove(tab.id).catch(() => {});
                }
            }
        })();
        return true;
    }

    function pollVerdict(contestId, index, handle, submittedAt) {
        let attempts = 0;
        const interval = setInterval(async () => {
            attempts++;
            if (attempts > 60) { // 3 mins
                clearInterval(interval);
                return;
            }

            try {
                const res = await fetch(`https://codeforces.com/api/user.status?handle=${encodeURIComponent(handle)}&from=1&count=10`);
                const data = await res.json();
                if (data.status === "OK") {
                    const submission = data.result.find(s =>
                        s.contestId == contestId && s.problem.index === index && s.creationTimeSeconds >= submittedAt
                    );

                    if (submission && submission.verdict && submission.verdict !== "TESTING") {
                        clearInterval(interval);

                        // NOTIFY USER
                        const isAc = submission.verdict === "OK";
                        const icon = isAc ? "✅" : "❌";
                        const title = `${icon} ${isAc ? "Accepted" : submission.verdict}`;
                        const msg = `Problem ${contestId}${index}\nTests: ${submission.passedTestCount + (isAc ? 0 : 1)}\nTime: ${submission.timeConsumedMillis}ms\nMemory: ${Math.round(submission.memoryConsumedBytes / 1024)}KB`;

                        chrome.notifications.create({
                            type: "basic",
                            iconUrl: "icon128.png",
                            title: title,
                            message: msg,
                            priority: 2
                        });
                    }
                }
            } catch (e) {
                // ignore network errors during polling
            }
        }, 3000);
    }

    if (message.type === "GET_CODEFORCES_HANDLE") {
        (async () => {
            try {
                const res = await fetch("https://codeforces.com", { credentials: "include", signal: AbortSignal.timeout(8000) });
                const html = await res.text();
                if (!html.includes("/logout")) throw new Error("Not logged in to Codeforces");
                const match = html.match(/href="\/profile\/([^"]+)"[^>]*>[^<]+<\/a>\s*\|\s*<a[^>]*logout/i);
                if (match && match[1]) {
                    sendResponse({ success: true, handle: match[1] });
                } else {
                    throw new Error("Could not find handle in header");
                }
            } catch (err) {
                sendResponse({ success: false, error: err.message });
            }
        })();
        return true;
    }

    if (message.type === "FETCH_CODEFORCES_PROBLEM") {
        const { url } = message.payload || {};
        if (typeof url !== "string" || !/^https:\/\/codeforces\.com\/(?:contest\/\d+\/problem\/[a-z\d]+|problemset\/problem\/\d+\/[a-z\d]+|blog\/entry\/\d+)\/?(?:\?locale=en)?$/i.test(url)) {
            sendResponse({ success: false, error: "Invalid Codeforces problem or editorial URL." });
            return;
        }
        (async () => {
            try {
                // Only public content can be cached. Never return an authenticated page.
                const key = "public:" + url;
                const cached = (await chrome.storage.local.get(key))?.[key];
                if (cached && Date.now() - cached.time < 3600000) {
                    sendResponse({ success: true, html: cached.html });
                    return;
                }
                const response = await fetch(url, { credentials: "omit", redirect: "error", signal: AbortSignal.timeout(8000) });
                if (!response.ok) throw new Error(`Codeforces returned HTTP ${response.status}.`);
                const html = await response.text();
                if (!html.includes(url.includes("/blog/") ? "ttypography" : "problem-statement")) {
                    throw new Error("Codeforces content unavailable. Check access on Codeforces.");
                }
                await chrome.storage.local.set({ [key]: { time: Date.now(), html } }).catch(() => {});
                sendResponse({ success: true, html });
            } catch (error) {
                sendResponse({ success: false, error: error.message });
            }
        })();
        return true;
    }
});
