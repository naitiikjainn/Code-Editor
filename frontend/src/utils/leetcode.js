const languages = new Map([
    ["cpp", "cpp"],
    ["java", "java"],
    ["python", "python3"],
    ["javascript", "javascript"]
]);

export function leetCodeSnippet(snippets, language) {
    const slug = languages.get(language);
    return snippets?.find(snippet => snippet.langSlug === slug)?.code;
}

export function prepareLeetCodeSubmission(problem, language, code) {
    if (problem?.provider !== "leetcode") throw new Error("This problem provider does not support direct submission.");
    const slug = problem.titleSlug || problem.url?.match(/^https:\/\/(?:www\.)?leetcode\.com\/problems\/([a-z0-9-]+)/)?.[1];
    if (!slug || !/^[a-z0-9-]+$/.test(slug)) throw new Error("Reopen the problem to load its LeetCode URL.");
    const lang = languages.get(language);
    if (!lang) throw new Error("Select a C++, Java, Python or JavaScript solution file.");
    if (!code?.trim()) throw new Error("Your solution is empty. Add code before submitting.");

    // Run injects its test harness into a separate copy. Never split a user's
    // solution at a string such as "int main() {" in a comment or literal.
    return { slug, questionId: problem.questionId, lang, code };
}

function metric(label, value, percentile) {
    const rank = percentile != null && Number.isFinite(Number(percentile))
        ? ` (beats ${Number(percentile).toFixed(1)}%)` : "";
    return `${label}: ${value}${rank}`;
}

export function formatLeetCodeVerdict(result) {
    const accepted = result.status_msg === "Accepted";
    const lines = [`LeetCode verdict: ${result.status_msg}`];
    if (accepted) {
        if (result.status_runtime) lines.push(metric("Runtime", result.status_runtime, result.runtime_percentile));
        if (result.status_memory) lines.push(metric("Memory", result.status_memory, result.memory_percentile));
    } else {
        const detail = result.full_compile_error || result.compile_error || result.full_runtime_error || result.runtime_error;
        if (detail) lines.push(detail);
        const input = result.input_formatted || result.input || result.last_testcase;
        if (input != null) lines.push(`Input:\n${input}`);
        if (result.expected_output != null) lines.push(`Expected output:\n${result.expected_output}`);
        if (result.code_output != null) lines.push(`Your output:\n${result.code_output}`);
        if (result.total_testcases && result.total_correct != null) {
            lines.push(`Passed ${result.total_correct}/${result.total_testcases} test cases`);
        }
    }
    return { type: accepted ? "success" : "error", message: lines.join("\n") };
}
