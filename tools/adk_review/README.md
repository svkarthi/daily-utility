# Daily Utility review lab with Google ADK

Start from the repository root. This is a command-line workflow using Google ADK 2.17.1. It runs independently of the Android app. No T3, Pi, OpenCode or Codex process is required.

## First session, entirely local

The environment is installed on this Mac. On a new checkout with Python 3.13 and uv, run these two setup commands once.

```sh
uv venv tools/adk_review/.venv --python 3.13
uv pip install --python tools/adk_review/.venv/bin/python -r tools/adk_review/requirements.txt
```

```sh
adk_review=./tools/adk_review/run
"$adk_review" demo
"$adk_review" scope --base 824ab3f
"$adk_review" check --base 824ab3f --bundle
```

- **demo** runs three fresh ADK workflows against a scripted arithmetic bug. It uses no account or network. The final verdict is intentionally unverified because the example has no test evidence.
- **scope** lists the files that a review would send and estimates the input size. The baseline above is v2.2.22. The comparison includes v2.2.23 and later work in this checkout. Omit the base to review pending changes only. Supply a different commit to change the baseline.
- **check** runs Jest, TypeScript, Git whitespace checks and Expo ESLint for changed TypeScript files. The optional bundle flag exports Android to a temporary directory. These execute local project code. Use a trusted checkout with app dependencies installed.

## First model-backed review

Each live role needs an explicit `--send`. It sends selected file contents, the tracked diff, project instructions and any selected finding to Google. Verification includes check exit codes. Inspect source for sensitive literals before sending. The filename filter cannot detect every secret. Provider charges can apply.

Use a Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey) in a temporary environment variable. In macOS zsh, the following prompt hides the key and keeps it out of shell history.

```sh
read -rs 'GOOGLE_API_KEY?Gemini API key: '
echo
export GOOGLE_API_KEY
```

Alternatively, for an authorized Vertex AI project with Application Default Credentials, set GOOGLE_GENAI_USE_VERTEXAI=true, GOOGLE_CLOUD_PROJECT, GOOGLE_CLOUD_LOCATION and ADK_REVIEW_MODEL to a model available in that project. The default model for the Gemini API is gemini-flash-latest. See [ADK model configuration](https://adk.dev/agents/models/).

Try a focused review of Android sign-in. This keeps the first request small.

```sh
adk_review=./tools/adk_review/run
"$adk_review" scope --base 824ab3f --only src/core/sync/nativeGoogleSignIn.native.ts --include __tests__/platformAdapters.test.ts
"$adk_review" review --base 824ab3f --only src/core/sync/nativeGoogleSignIn.native.ts --include __tests__/platformAdapters.test.ts --send
```

For a broader review, replace the last command with `"$adk_review" review --base 824ab3f --send`. Each successful review replaces the previous review.json. The scope includes matching staged, unstaged and new source files, tests and selected configuration. Documentation, generated Android projects, assets and other paths outside the allowlist are excluded. Use repeated --only path prefixes to narrow changes and --include for an exact additional source or test path. The context cap is 500,000 serialized bytes.

## Repair one confirmed finding

Read tools/adk_review/runs/review.json. Finding numbers start at 1. Skip this step if the review found nothing actionable.

```sh
"$adk_review" fix 1 --send
```

The fixer rechecks the review snapshot and proposes exact edits only within existing TypeScript source and test files in scope. It cannot execute commands. A changed snapshot requires another review. The workflow checks patch applicability without applying it. If the response has no edits, read the explanation. Only use the path printed by the latest successful fix.

Inspect the test and implementation first. To try the regression test alone, apply the test hunks in your editor, confirm the expected failure, then apply only the remaining source hunks. Alternatively, apply the complete reviewed patch in one step.

```sh
# Set patch_file to the exact proposal path printed above.
less "$patch_file"
git apply --check "$patch_file" && git apply "$patch_file"
"$adk_review" verify 1 --bundle --send
unset GOOGLE_API_KEY
```

Verification uses a fresh ADK session with the original finding, current source and check results. It receives no fixer reasoning. A failed check prevents a fixed verdict. Read runs/verify-1.json. Run a fresh review before another repair, and stop to reassess after two failed attempts. Live Google Sign-In and Drive restore still require a signed build and a test account.

## How to learn from the implementation

1. Edit context.md to change the Android rules. This is the context engineering layer.
2. Inspect snapshot and allowed in review.py to understand what enters the model request.
3. Follow run_graph. ADK routes START → collect_context → one typed Agent → validate_result. Separate invocations provide the human checkpoint between review, patch and verification.
4. Read make_patch and checks. Python controls file scope and test execution. The model has no shell or filesystem tools.
5. Run `(cd tools/adk_review && .venv/bin/python -m unittest -q)` to exercise the workflow with scripted ADK responses and a disposable Git repository. The stale-source rejection is an expected test case.

The local runs directory is ignored by Git and may contain proprietary snippets. Review before sharing. Nothing in this workflow commits, pushes or tags changes.
