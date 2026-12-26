# Privacy policy for CodePlay Helper 1.6

## LeetCode

The helper checks whether a LeetCode session exists in your browser. When you click **Submit**, it sends the selected problem, source code and language to LeetCode using that browser session. The helper checks the verdict on LeetCode and relays the submission ID, verdict and judge feedback to the CodePlay editor.

When you open the problem browser or A2Z sheet, the helper can request your accepted problem list from LeetCode. It returns the problem slugs to CodePlay to mark your progress. The helper does not send your LeetCode session cookie or CSRF token to the editor or the CodePlay server.

## Codeforces

The helper checks your login, retrieves problem pages and sends submissions through Codeforces. It can return your handle, problem data and submission status to the editor and show verdict notifications.

## Storage and sharing

The helper uses your existing browser sessions. It does not persist a separate copy of your LeetCode session or the solutions you submit. CodePlay has its own storage for files, progress and submission history. The editor saves signed-in users' completed submissions, including source code, as public history by default.

For questions, contact the developer through the [CodePlay repository](https://github.com/naitiikjainn/Code-Editor).
