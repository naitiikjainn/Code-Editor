# CodePlay Helper 1.7

Use the helper with the matching CodePlay frontend to submit solutions to LeetCode and Codeforces. CSES uses the CodePlay judge.

## Install or update in Chrome

1. Open `chrome://extensions` and enable **Developer mode**.
2. If you have a different copy of CodePlay Helper installed, disable it first. Having two copies enabled can send a request twice.
3. Choose **Load unpacked** and select the directory containing `manifest.json`. If you already loaded this directory, click **Reload** on the extension card.
4. Confirm the helper shows version **1.7** and refresh CodePlay. Supported editor origins are `https://cod-play.tech`, `https://www.cod-play.tech` and `http://localhost:5173`.

The CodePlay homepage shows **CodePlay Helper connected** when this tab can reach the updated helper. If you see **Older CodePlay Helper detected**, check which version Chrome has enabled. If there is no reply, check the helper's site access for the current domain and reload the tab.

If the helper cannot submit directly, the terminal offers **Copy solution** and a link to the problem. Paste into the matching language editor on LeetCode and submit there. The manual option does not sync a verdict to CodePlay history.

## Submit a solution

1. Sign in to CodePlay and LeetCode in the same Chrome profile.
2. Open a problem in CodePlay and click **Code Now**. Choose C++, Java, Python or JavaScript. Use the problem's solution signature.
3. Click **Submit** once. Keep your CodePlay tab open. The extension service worker submits and checks the verdict without creating, activating or navigating a LeetCode tab. You can close any existing LeetCode tabs.
4. The terminal shows the submission ID, followed by the verdict. If judging takes over a minute, check **Submissions** on LeetCode before retrying. The helper retries temporary verdict checks and never repeats the submission automatically.

If LeetCode requests verification, open the problem on LeetCode and finish that step yourself. If the terminal reports an update is needed, check the extension version and reload the editor tab. A CodePlay history error only affects the saved copy of the verdict.

## Test and release

Run `npm test` and `npm run build` from `frontend/`. The tests use simulated judge responses and require no LeetCode account.

Publish the matching frontend and helper together. Earlier versions do not support background-only LeetCode submissions. Codeforces still uses its own submission form in a temporary tab. For a Chrome Web Store release, zip the contents of this directory with `manifest.json` at the archive root, including background.js, leetcode.js, content.js, icon128.png, popup.html and popup.js. Review [the privacy policy](PRIVACY.md) with the store listing.
