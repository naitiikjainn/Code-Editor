// Only expose the page bridge in CodePlay, never on a judge's site.
const isEditor = ["https://cod-play.tech", "https://www.cod-play.tech", "http://localhost:5173"].includes(location.origin);

function announceHelper() {
    window.postMessage({ type: "CODEPLAY_EXTENSION_READY", leetcode: true, backgroundSubmit: true, helperId: chrome.runtime.id }, location.origin);
}
if (isEditor) announceHelper();

// Helper to safely send messages
function safelySendMessage(message, responseCallback) {
    try {
        if (!chrome.runtime?.id) {
            throw new Error("Extension context invalidated. Please refresh the page.");
        }
        chrome.runtime.sendMessage(message, (response) => {
            if (chrome.runtime.lastError) {
                console.error("[CodePlay Helper] Runtime Error:", chrome.runtime.lastError.message);
                if (chrome.runtime.lastError.message.includes("Extension context invalidated")) {
                    alert("CodePlay Extension Updated! Please refresh this page.");
                }
                responseCallback({ success: false, error: chrome.runtime.lastError.message });
            } else {
                responseCallback(response);
            }
        });
    } catch (e) {
        console.error("[CodePlay Helper] Context Error:", e.message);
        alert("CodePlay Extension Updated! Please refresh this page to reconnect.");
        responseCallback({ success: false, error: e.message });
    }
}

chrome.runtime.onMessage.addListener((message, sender) => {
    if (isEditor && sender.id === chrome.runtime.id && message.type === "LEETCODE_SUBMITTED") {
        window.postMessage({ ...message, type: "CODEPLAY_LEETCODE_SUBMITTED" }, location.origin);
    }
});

window.addEventListener("message", (event) => {
    if (!isEditor || event.source !== window || event.origin !== location.origin || !event.data?.type) return;

    if (event.data.type === "CODEPLAY_PING_EXTENSION") {
        if (chrome.runtime?.id) announceHelper();
        return;
    }

    const { type, requestId } = event.data;
    const submitting = type === "CODEPLAY_SUBMIT_LEETCODE_BACKGROUND" || type === "CODEPLAY_SUBMIT_LEETCODE";
    if (submitting || type === "CODEPLAY_GET_LEETCODE_SOLVED") {
        if (event.data.helperId && event.data.helperId !== chrome.runtime.id) return;
        const reply = payload => window.postMessage({
            type: "CODEPLAY_LEETCODE_RESULT", requestId, payload
        }, location.origin);
        if (submitting && !navigator.userActivation.isActive) {
            reply({ success: false, error: "Click Submit in the editor to send your solution." });
            return;
        }
        safelySendMessage({
            type: submitting ? "SUBMIT_LEETCODE" : "GET_LEETCODE_SOLVED",
            requestId,
            payload: event.data.payload
        }, reply);
        return;
    }

    if (event.data.type === "CODEPLAY_SUBMIT_CODEFORCES") {
        if (!navigator.userActivation.isActive) {
            window.postMessage({ type: "CODEPLAY_SUBMIT_RESULT", requestId, payload: { success: false, error: "Click Submit to send your solution." } }, location.origin);
            return;
        }
        const payload = event.data.payload;
        safelySendMessage({ type: "SUBMIT_CODEFORCES", payload: payload }, (response) => {
            window.postMessage({ type: "CODEPLAY_SUBMIT_RESULT", requestId, payload: response }, location.origin);
        });
    }

    if (event.data.type === "CODEPLAY_FETCH_CF_HTML") {
        safelySendMessage({ type: "FETCH_CODEFORCES_PROBLEM", payload: event.data.payload }, (response) => {
            window.postMessage({ type: "CODEPLAY_CF_HTML_RESULT", requestId, payload: response }, location.origin);
        });
    }

    if (event.data.type === "CODEPLAY_FETCH_CF_HANDLE") {
        safelySendMessage({ type: "GET_CODEFORCES_HANDLE" }, (response) => {
            window.postMessage({ type: "CODEPLAY_CF_HANDLE_RESULT", requestId, payload: response }, location.origin);
        });
    }

    if (event.data.type === "CODEPLAY_CHECK_CF_LOGIN") {
        safelySendMessage({ type: "CHECK_LOGIN_STATUS" }, (response) => {
            window.postMessage({ type: "CODEPLAY_CF_LOGIN_STATUS", requestId, payload: response?.codeforces || response }, location.origin);
        });
    }
});

// --- CODEFORCES TAB HANDLING ---
if (window.location.origin === "https://codeforces.com") {

    // Scrape/Submit Listener
    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {

        // 2. Perform Submit (For Submission)
        if (request.type === "CODEPLAY_PERFORM_SUBMIT") {
            const { contestId, problemIndex, code, languageId } = request.payload;

            // Find CSRF Token using multiple methods
            let csrfToken = "";

            // Method 1: Meta tag
            const meta = document.querySelector('meta[name="X-Csrf-Token"]');
            if (meta) {
                csrfToken = meta.content;
            }

            // Method 2: Window.Codeforces object
            if (!csrfToken && typeof window.Codeforces !== 'undefined' && window.Codeforces.getCsrfToken) {
                try {
                    csrfToken = window.Codeforces.getCsrfToken();
                } catch (e) { }
            }

            // Method 3: Data attribute in body/script
            if (!csrfToken) {
                const patterns = [
                    /data-csrf=['"]([^'"]+)['"]/,
                    /csrf_token['"]?\s*[:=]\s*['"]([^'"]+)['"]/,
                    /"X-Csrf-Token"\s*:\s*"([^"]+)"/
                ];
                for (const pattern of patterns) {
                    const match = document.body.innerHTML.match(pattern);
                    if (match) {
                        csrfToken = match[1];
                        break;
                    }
                }
            }

            // Method 4: Hidden input field
            if (!csrfToken) {
                const hiddenInput = document.querySelector('input[name="csrf_token"]');
                if (hiddenInput) {
                    csrfToken = hiddenInput.value;
                }
            }

            if (!csrfToken) {
                console.error("[CodePlay] CSRF token not found!");
                sendResponse({ success: false, error: "Could not find CSRF token. Make sure you're logged in to Codeforces." });
                return true;
            }


            // Use the site's form data and the exact submitted source. Never add
            // timestamps or invent form values to defeat duplicate checks.
            const form = document.querySelector('input[name="programTypeId"], select[name="programTypeId"]')?.form;
            if (!form) {
                sendResponse({ success: false, error: "Codeforces submission form unavailable. Check contest access." });
                return;
            }
            const formData = new FormData(form);
            formData.set("csrf_token", csrfToken);
            formData.set("action", "submitSolution");
            formData.set("contestId", contestId);
            formData.set("submittedProblemIndex", problemIndex);
            formData.set("programTypeId", languageId || "54");
            formData.set("source", code);
            formData.set("tabSize", "4");
            formData.set("sourceCodeConfirmed", "true");

            const trySubmit = async () => {
                const url = location.pathname;
                if (url !== `/contest/${contestId}/submit` && url !== "/problemset/submit") {
                    sendResponse({ success: false, error: "Codeforces redirected away from the submission page." });
                    return;
                }

                try {
                    const res = await fetch(url, {
                        method: "POST",
                        body: formData,
                        credentials: 'include',
                        redirect: 'follow',
                        signal: AbortSignal.timeout(15000)
                    });

                    const responseUrl = res.url;
                    const responseText = await res.text();


                    // Check for success indicators
                    if (res.ok && (responseUrl.includes("/my") || responseUrl.includes("/status"))) {
                        sendResponse({ success: true, message: "Submission queued successfully!" });
                        return;
                    }

                    // Check response text for errors
                    if (responseText.includes("You have submitted exactly the same code before")) {
                        sendResponse({ success: false, error: "Duplicate submission: You've submitted this exact code before." });
                        return;
                    }

                    if (responseText.includes("Submit interval is too small")) {
                        sendResponse({ success: false, error: "Please wait before submitting again (rate limited)." });
                        return;
                    }

                    if (responseText.includes("You are not allowed")) {
                        sendResponse({ success: false, error: "You are not registered for this contest. Please register first." });
                        return;
                    }

                    if (responseText.includes("You must be logged in")) {
                        sendResponse({ success: false, error: "Not logged in to Codeforces. Please log in first." });
                        return;
                    }

                    const detail = responseText.match(/<span class="error[^"]*">([^<]+)<\/span>/)?.[1];
                    sendResponse({ success: false, error: detail || "Codeforces did not confirm the submission. Check your submissions before retrying." });
                } catch {
                    sendResponse({ success: false, error: "Connection lost. Check Codeforces before retrying." });
                }
            };

            trySubmit();
            return true; // Keep channel open for async response
        }

        // 3. Check if logged in
        if (request.type === "CODEPLAY_CHECK_LOGIN") {
            const isLoggedIn = document.body.innerHTML.includes("/logout") ||
                document.querySelector('a[href*="/logout"]') !== null;
            const handleMatch = document.body.innerHTML.match(/href="\/profile\/([^"]+)"/);
            sendResponse({
                success: true,
                loggedIn: isLoggedIn,
                handle: handleMatch ? handleMatch[1] : null
            });
            return true;
        }
    });
}
