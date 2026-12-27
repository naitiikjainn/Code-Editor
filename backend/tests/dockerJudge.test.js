import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readJudgeOutput } from "../services/dockerJudge.js";

let dir;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "judge-result-")); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

test("missing, invalid and interrupted results cannot pass a test", () => {
    expect(readJudgeOutput(dir).verdict).toBe("RE");
    fs.writeFileSync(path.join(dir, "exitcode.txt"), "unknown");
    expect(readJudgeOutput(dir).verdict).toBe("RE");
    fs.writeFileSync(path.join(dir, "exitcode.txt"), "OK");
    expect(readJudgeOutput(dir, new Error("container failed")).verdict).toBe("RE");
});

test.each(["OK", "CE", "TLE", "MLE", "RE"])("reports the container verdict %s", status => {
    fs.writeFileSync(path.join(dir, "exitcode.txt"), status + "\n");
    fs.writeFileSync(path.join(dir, "stdout.txt"), "42\n");
    expect(readJudgeOutput(dir)).toEqual({ verdict: status, exitCode: status, stdout: "42\n", stderr: "" });
});
