"""Select the fork's focused checks from Git's NUL-delimited changed paths."""
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
NATIVE_INPUTS = {
    "Cargo.toml", "Cargo.lock", "rust-toolchain.toml", "rustfmt.toml",
    "MODULE.bazel", "MODULE.bazel.lock", "BUILD.bazel", ".bazelrc", ".bazelignore", ".bazelversion",
    "packages/natives/package.json", "scripts/bazel-natives.ts", "scripts/stamp-native-version.ts",
}
SHARED_INPUTS = {
    "package.json", "bun.lock", "bunfig.toml", "packages/tsconfig.workspace.json",
    "scripts/fork-ci.py", ".github/workflows/ci.yml",
}

SUITES = {
    "runtime": [
        "packages/agent/test/agent-loop.test.ts",
        "packages/coding-agent/test/agent-loop-wait-interrupt.test.ts",
    ],
    "shell": [
        "packages/coding-agent/test/shell-process-protocol.test.ts",
        "packages/coding-agent/test/shell-process-worker.test.ts",
    ],
    "browser": [
        "packages/coding-agent/test/tools/browser-relay-bridge.test.ts",
        "packages/coding-agent/test/tools/browser-relay-background-bootstrap.test.ts",
    ],
    "verification": [
        "packages/coding-agent/test/tools/lsp-diagnostics-freshness.test.ts",
        "packages/coding-agent/test/tools/lsp-batching.test.ts",
        "packages/coding-agent/test/edit-mode.test.ts",
    ],
    "metaharness": [
        "packages/metaharness/adapters/scope/checks.test.ts",
        "packages/metaharness/adapters/scope/gate.test.ts",
        "packages/metaharness/adapters/scope/scorecard.test.ts",
        "packages/metaharness/test/benchmarks.test.ts",
    ],
}

BROWSER_CASES = {
    "packages/coding-agent/test/tools/browser-relay-tab-isolation.test.ts",
    "packages/coding-agent/test/tools/browser-upload-contents.test.ts",
}


def select(paths, unknown=False):
    paths = set(paths)
    native = unknown or any(
        name in NATIVE_INPUTS or name.startswith(("crates/", "bazel/", ".github/actions/bazel-cache/"))
        for name in paths
    )
    shared = unknown or any(
        name in SHARED_INPUTS or name.startswith(("tsconfig", "patches/", "types/", ".github/actions/bun-install/", ".omp/tools/", ".omp/tests/"))
        for name in paths
    )
    packages = set()
    tests = set()
    suites = set(SUITES if native or shared else ())
    for name in paths:
        parts = name.split("/")
        code = not name.endswith(".md") or "/prompts/" in name
        if len(parts) >= 3 and parts[0] == "packages":
            workspace = parts[1]
            if (ROOT / "packages" / workspace / "package.json").is_file() and code:
                packages.add(workspace)
            if name.endswith((".test.ts", ".test.tsx")) and name not in BROWSER_CASES and (ROOT / name).is_file():
                tests.add(name)

        if name.startswith(("packages/agent/", "packages/ai/", "packages/catalog/", "packages/utils/",
                            "packages/omptype/", "packages/wire/", "packages/coding-agent/src/session/",
                            "packages/coding-agent/src/sdk")):
            suites.add("runtime")
            packages.add("coding-agent")
        if name.startswith(("packages/coding-agent/src/exec/", "packages/coding-agent/src/tools/bash",
                            "packages/coding-agent/test/shell-process-")):
            suites.add("shell")
        if name.startswith(("packages/browser-relay/", "packages/coding-agent/src/tools/browser/",
                            "packages/coding-agent/test/tools/browser-")):
            suites.add("browser")
            packages.add("coding-agent")
        if name.startswith(("packages/coding-agent/src/lsp/", "packages/coding-agent/src/edit/",
                            "packages/coding-agent/src/tools/write", "packages/coding-agent/src/tools/ast-edit")):
            suites.add("verification")
        if name.startswith(("packages/metaharness/", "packages/stats/")):
            suites.add("metaharness")
        if code and name.startswith(("packages/coding-agent/src/", "packages/natives/")):
            suites.add("runtime")

    if shared:
        packages.update(path.parent.name for path in (ROOT / "packages").glob("*/package.json"))
    if native:
        packages.update(("natives", "coding-agent"))
    tests.update(test for suite in suites for test in SUITES[suite])
    return {
        "native": native, "packages": sorted(packages), "tests": sorted(tests),
        "browser": "browser" in suites, "suites": sorted(suites), "run": bool(packages or tests or native),
    }


if __name__ == "__main__":
    plan = select(sys.stdin.buffer.read().decode(errors="surrogateescape").split("\0"), "--unknown" in sys.argv)
    for name, value in plan.items():
        print(f"{name}={json.dumps(value, ensure_ascii=True, separators=(',', ':'))}")
