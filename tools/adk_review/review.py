"""Google ADK workflow for a local Android checkout. No shell tools for the model."""
import argparse
import asyncio
import difflib
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from typing import Literal

from google.adk import Agent, Workflow
from google.adk.runners import InMemoryRunner
from google.adk.workflow import START
from google.adk.models import BaseLlm, LlmResponse
from google.genai import types
from pydantic import BaseModel

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
RUNS = HERE / "runs"
APP = re.compile(r"(?:(?:src|__tests__)/[\w./-]+\.(?:tsx?|jsx?)|plugins/[\w./-]+\.js|App\.tsx|index\.ts|app\.json|app\.config\.js|package\.json|tsconfig\.json|\.github/workflows/[\w.-]+\.ya?ml)")
LIMIT = 500_000


class Finding(BaseModel):
    severity: Literal["high", "medium", "low"]
    path: str
    line: int
    problem: str
    evidence: str
    regression_test: str


class Review(BaseModel):
    findings: list[Finding]
    unverified: list[str]


class Edit(BaseModel):
    path: str
    before: str
    after: str


class Proposal(BaseModel):
    reason: str
    edits: list[Edit]


class Verdict(BaseModel):
    status: Literal["fixed", "open", "unverified"]
    evidence: str
    remaining: list[str]


ROLES = {
    "review": (Review, "Review the supplied change set. Report only actionable regressions "
               "with a reachable trigger, impact, file and 1-based source line. Include a "
               "minimal regression test idea. Return no findings if none are supported. "
               "Use unverified for missing context. Never output secrets."),
    "fix": (Proposal, "Propose a minimal fix for the selected finding only. Verify the "
            "premise first. Include a regression test in an existing supplied test file. "
            "Each before must be a unique exact substring of the current file. Use "
            "nonoverlapping replacements. Only edit supplied src and __tests__ TypeScript. "
            "If unsupported or missing context, explain and return no edits."),
    "verify": (Verdict, "Independently trace the selected failure in the current source. "
               "Check regression coverage, mocks and the supplied check results. Require "
               "evidence for fixed. Flag side effects and missing runtime checks."),
}


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT).decode()


def allowed(path):
    p = Path(path)
    return (APP.fullmatch(path) and p.as_posix() == path and ".." not in p.parts
            and (ROOT / p).resolve() == ROOT / p
            and not re.search(r"(?i)(credential|secret|private[-_]?key|google-services)", path))


def snapshot(base, only, include, allow_missing=False):
    rev = git("rev-parse", "--verify", "--end-of-options", base + "^{commit}").strip()
    names = set(git("diff", "--no-renames", "--name-only", "-z", rev, "--").split("\0"))
    names.update(git("ls-files", "--others", "--exclude-standard", "-z").split("\0"))
    names.discard("")
    chosen = {p for p in names if allowed(p) and (not only or any(p.startswith(x) for x in only))}
    chosen.update(include)
    files = {}
    for path in sorted(chosen):
        if not allowed(path):
            raise ValueError(f"Outside review scope: {path}")
        file = ROOT / path
        if not file.is_file() and path not in names:
            if allow_missing:
                files[path] = None
                continue
            raise ValueError(f"Missing requested source: {path}")
        if file.is_file() and file.stat().st_size > LIMIT:
            raise ValueError(f"Large file {path}. Narrow scope with --only.")
        files[path] = file.read_text(encoding="utf-8") if file.is_file() else None
    if not files:
        raise ValueError("No matching changes. Supply --base or --include.")
    diff = git("diff", "--no-ext-diff", "--no-textconv", "--no-renames", rev, "--", *files)
    return {"base": rev, "files": files, "diff": diff}, sorted(names - chosen)


def digest(data):
    return hashlib.sha256(json.dumps(data, sort_keys=True).encode()).hexdigest()


def make_patch(files, edits):
    grouped = {}
    for edit in edits:
        path = edit.path
        if (path not in files or not files[path] or not allowed(path)
                or not path.startswith(("src/", "__tests__/")) or not path.endswith((".ts", ".tsx"))):
            raise ValueError(f"Disallowed edit: {path}")
        source = files[path]
        if not edit.before or source.count(edit.before) != 1 or edit.before == edit.after:
            raise ValueError(f"Ambiguous or empty edit: {path}")
        start = source.index(edit.before)
        grouped.setdefault(path, []).append((start, start + len(edit.before), edit.after))
    patch = []
    for path, changes in grouped.items():
        new = original = files[path]
        limit = len(new)
        for start, end, after in sorted(changes, reverse=True):
            if end > limit:
                raise ValueError("Overlapping edits")
            new = new[:start] + after + new[end:]
            limit = start
        if not original.endswith("\n") or not new.endswith("\n"):
            raise ValueError("Patch requires final newline")
        patch.extend(difflib.unified_diff(original.splitlines(True), new.splitlines(True),
                                          "a/" + path, "b/" + path))
    return "".join(patch)


def checks(bundle=False, base="HEAD"):
    commands = [["npm", "test", "--", "--runInBand", "--silent"],
                ["npm", "run", "typecheck"], ["git", "diff", "--check", base, "--"]]
    changed = set(git("diff", "--name-only", "-z", base, "--").split("\0"))
    changed.update(git("ls-files", "--others", "--exclude-standard", "-z").split("\0"))
    lint = sorted(p for p in changed if allowed(p) and p.endswith((".ts", ".tsx"))
                  and (ROOT / p).is_file())
    if lint:
        commands.append(["node_modules/.bin/eslint", "--config",
                         "node_modules/eslint-config-expo/flat.js", "--", *lint])
    with tempfile.TemporaryDirectory() as out:
        if bundle:
            commands.append(["node_modules/.bin/expo", "export", "--platform", "android",
                             "--output-dir", out, "--max-workers", "2"])
        results = {}
        env = dict(os.environ, EXPO_OFFLINE="1")
        for key in ("GOOGLE_API_KEY", "GEMINI_API_KEY"):
            env.pop(key, None)
        for cmd in commands:
            name = " ".join(cmd[:2])
            print("Checking", name, flush=True)
            result = subprocess.run(cmd, cwd=ROOT, env=env, timeout=600)
            results[name] = result.returncode
        return results


class DemoModel(BaseLlm):
    """Deterministic fixture that exercises ADK without accessing a provider."""
    reply: str

    async def generate_content_async(self, llm_request, stream=False):
        yield LlmResponse(content=types.Content(role="model", parts=[types.Part(text=self.reply)]))


async def run_graph(mode, payload, fixture=None):
    schema, instruction = ROLES[mode]
    model = os.getenv("ADK_REVIEW_MODEL", "gemini-flash-latest")
    if fixture is not None:
        model = DemoModel(model=model, reply=fixture.model_dump_json())
    role = Agent(name=mode.title(), model=model, output_schema=schema,
                 instruction=(HERE / "context.md").read_text(encoding="utf-8") + "\n" + instruction)

    def collect_context():
        return json.dumps(payload, ensure_ascii=False)

    def validate_result(node_input):
        result = schema.model_validate(node_input)
        if mode == "review":
            for item in result.findings:
                src = payload["files"].get(item.path)
                if src is None or item.line < 1 or item.line > max(1, len(src.splitlines())):
                    raise ValueError("Finding outside supplied context")
        return result.model_dump()

    workflow = Workflow(name="DailyUtility", edges=[
        (START, collect_context), (collect_context, role), (role, validate_result)])
    async with InMemoryRunner(node=workflow, app_name="daily_utility") as runner:
        events = await runner.run_debug("Run the selected task", quiet=True)
        errors = [e.error_message for e in events if getattr(e, "error_message", None)]
        if not events or errors:
            detail = "; ".join(str(msg) for msg in errors) if errors else "no events returned"
            raise RuntimeError(f"ADK did not complete successfully: {detail}")
        output = next((e.output for e in reversed(events) if getattr(e, "output", None) is not None), None)
        if output is None:
            raise RuntimeError("ADK completed without producing a structured output")
        return schema.model_validate(output)


async def demo():
    path = "src/example.ts"
    data = {"files": {path: "export const add = (a:number,b:number) => a-b;\n"}}
    finding = Finding(severity="high", path=path, line=1, problem="Wrong sum",
                      evidence="2 + 1 returns 1", regression_test="Expect 3")
    report = await run_graph("review", data, Review(findings=[finding], unverified=[]))
    data["finding"] = report.findings[0].model_dump()
    proposal = await run_graph("fix", data, Proposal(reason="Add the inputs",
                               edits=[Edit(path=path, before="a-b", after="a+b")]))
    print("Demo only. Scripted responses, no network or file changes.")
    print(make_patch(data["files"], proposal.edits))
    data["files"][path] = data["files"][path].replace("a-b", "a+b")
    print(await run_graph("verify", data, Verdict(status="unverified",
                          evidence="Source changed. No test ran.", remaining=["Run regression test"])))


async def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=["demo", "scope", "check", *ROLES])
    parser.add_argument("number", type=int, nargs="?", help="1-based finding for fix or verify")
    parser.add_argument("--base", default="HEAD")
    parser.add_argument("--only", action="append", default=[], help="changed path prefix, repeatable")
    parser.add_argument("--include", action="append", default=[], help="extra source file, repeatable")
    parser.add_argument("--bundle", action="store_true", help="include Android export in check/verify")
    parser.add_argument("--send", action="store_true", help="allow sending selected code to Google")
    args = parser.parse_args()
    mode = args.mode
    if mode == "demo":
        return await demo()
    if mode == "check":
        results = checks(args.bundle, git("rev-parse", "--verify", "--end-of-options", args.base + "^{commit}").strip())
        print(results)
        return int(any(results.values()))
    review_file = RUNS / "review.json"
    previous = None
    if mode in ("fix", "verify"):
        if not review_file.exists():
            parser.error("Run review first.")
        previous = json.loads(review_file.read_text(encoding="utf-8"))
        if not args.number or not 1 <= args.number <= len(previous["findings"]):
            parser.error("Select a finding number from the latest review.")
        if args.only or args.include or args.base != "HEAD":
            parser.error("Fix and verify reuse the scope saved by review.")
        args.base, args.only, args.include = previous["base"], previous["only"], previous["include"]
        # A successful repair may restore the base version or remove an untracked file.
        args.include = sorted(set(args.include) | set(previous["paths"]))
    payload, excluded = snapshot(args.base, args.only, args.include, allow_missing=(mode == "verify"))
    fingerprint = digest(payload)
    if previous:
        if mode == "fix" and previous["fingerprint"] != fingerprint:
            parser.error("Source changed since review. Review again before proposing edits.")
        payload["finding"] = previous["findings"][args.number - 1]
    print(f"Base {payload['base'][:10]} / {len(excluded)} excluded paths")
    for path, source in payload["files"].items():
        print(f"{len(source or ''):8}  {path}")
    size = len(json.dumps(payload).encode())
    print(f"Context {size} bytes including tracked diff. Limit {LIMIT}.")
    if size > LIMIT:
        parser.error("Narrow scope using --only.")
    if mode == "scope":
        return
    if not args.send:
        parser.error("No code sent. Review the file list, then add --send for Google.")
    vertex = os.getenv("GOOGLE_GENAI_USE_VERTEXAI", "").lower() in ("true", "1")
    if not vertex and not (os.getenv("GOOGLE_API_KEY") or os.getenv("GEMINI_API_KEY")):
        parser.error("Set GOOGLE_API_KEY or configure Vertex AI. See README.md.")
    if mode == "verify":
        payload["check_exit_codes"] = checks(args.bundle, args.base)
    result = await run_graph(mode, payload)
    if fingerprint != digest(snapshot(args.base, args.only, args.include, allow_missing=(mode == "verify"))[0]):
        raise ValueError("Source changed during the run. Discarding response.")
    RUNS.mkdir(mode=0o700, exist_ok=True)
    record = result.model_dump()
    dest = RUNS / f"{mode}-{args.number}.json"
    if mode == "review":
        dest = review_file
        record.update(base=payload["base"], fingerprint=fingerprint, only=args.only, include=args.include,
                      paths=[p for p, src in payload["files"].items() if src is not None])
        for index, item in enumerate(result.findings, 1):
            print(index, item.severity, item.path, item.problem)
    if mode == "fix" and result.edits:
        patch = make_patch(payload["files"], result.edits)
        subprocess.run(["git", "apply", "--check", "-"], cwd=ROOT, input=patch, text=True, encoding="utf-8", check=True)
        patch_file = RUNS / f"proposal-{args.number}-{digest(patch)[:10]}.patch"
        patch_file.write_text(patch, encoding="utf-8")
        record["patch"] = str(patch_file)
        print("Inspect before applying:", patch_file)
    if mode == "verify":
        record["check_exit_codes"] = payload["check_exit_codes"]
        if any(payload["check_exit_codes"].values()) and result.status == "fixed":
            record["status"] = "unverified"
    dest.write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8")
    print(dest)
    print(dest.read_text(encoding="utf-8"))
    return int(mode == "verify" and record["status"] != "fixed")


if __name__ == "__main__":
    os.umask(0o077)
    try:
        sys.exit(asyncio.run(main()))
    except Exception as err:
        sys.exit(str(err))
