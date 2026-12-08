"""Compare shipped registry identities between two checkouts. Run from either tree."""
import argparse
from pathlib import Path
import re


def block(source, pattern):
    match = re.search(pattern, source, re.S)
    if not match:
        raise ValueError(f"registry declaration no longer matches {pattern}")
    return match[1]


def literal_list(source):
    names = set(re.findall(r'"([^"]+)"', source))
    if re.sub(r'"[^"]+"|[,\s]', '', source):
        raise ValueError("expected a list of literal tool names")
    return names


def inventory(root):
    def read(path):
        return (root / path).read_text()

    providers = set()
    for path in (root / "packages/catalog/src/compat/rules/providers").glob("*.kdl"):
        providers.update(re.findall(r'^\s*provider\s+"([^"]+)"', path.read_text(), re.M))

    tools = read("packages/coding-agent/src/tools/builtin-names.ts")
    names = set()
    for key in ("BUILTIN_TOOL_NAMES", "HIDDEN_TOOL_NAMES"):
        names.update(literal_list(block(tools, key + r"\s*=\s*\[(.*?)\]\s*as const")))

    tool_dir = root / "packages/coding-agent/src/tools"
    special = block((tool_dir / "special-tools.ts").read_text(), r"SPECIAL_TOOL_NAMES.*?new Set\(\[(.*?)\]\)")
    for entry in special.split(","):
        key = entry.strip()
        if not key:
            continue
        if key.startswith('"'):
            names.update(literal_list(key))
            continue
        definitions = read("packages/coding-agent/src/tools/details/resolve.ts") + read("packages/coding-agent/src/tools/report-issue-command.ts")
        names.add(block(definitions, rf'const {re.escape(key)}\s*=\s*"([^"]+)"'))

    extras = read("crates/builtins/src/extras.rs")
    shell = set(re.findall(r'(?:async_utility|utility|process)\s*\[[^\]]+\]\s*"([^"]+)"', extras))
    intrinsics = block(read("crates/shell/src/bash/ids.rs"), r"pub enum IntrinsicId\s*\{(.*?)\n\}")
    for wire, variant in re.findall(r'(?:#\[strum\(serialize = "([^"]+)"\)\]\s*)?^\s*(\w+),', intrinsics, re.M):
        shell.add(wire or variant.lower())
    commands = block(read("crates/shell/src/tools/mod.rs"), r"const TOOLS:.*?=\s*\[(.*?)\];")
    shell.update(re.findall(r'\(\s*"([^"]+)"', commands))
    surfaces = {"provider": providers, "agent tool": names, "shell builtin": shell}
    if not all(surfaces.values()):
        raise ValueError("empty registry")
    return surfaces


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("base", type=Path)
    parser.add_argument("candidate", type=Path)
    args = parser.parse_args()
    previous, current = inventory(args.base), inventory(args.candidate)
    additions = [f"{kind}: {name}" for kind in current for name in sorted(current[kind] - previous[kind])]
    if additions:
        raise SystemExit("Frozen surface grew:\n" + "\n".join(additions))
    print("Surface freeze passed")
