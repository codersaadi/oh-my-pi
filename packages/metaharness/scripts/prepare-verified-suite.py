"""Materialize offline scope fixtures from pinned OMP and Exercism/Aider git objects."""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile
import tomllib

POLYGLOT = "7e0611e77b54e2dea774cdc0aa00cf9f7ed6144f"
OMP = "67e3ac158b31c811b126d7e0e201ce62c60001b7"
SCOPE = "packages/metaharness/adapters/scope/tasks"
TASKS = {
    "go": "book-store alphametics bowling crypto-square error-handling food-chain kindergarten-garden matrix paasio sublist tree-building variable-length-quantity word-search two-bucket",
    "rust": "accumulate acronym say book-store bowling grade-school dot-dsl fizzy luhn-from nucleotide-codons ocr-numbers variable-length-quantity word-count wordy",
    "python": "affine-cipher book-store bowling connect dominoes dot-dsl food-chain forth go-counting grade-school hangman list-ops phone-number transpose",
}
TS = "multi-part api-migration ripple-change fix-until-green partial-tests optimize-function targeted-test unrelated-failure"


def extract(checkout, revision, paths, dest):
    with tempfile.TemporaryFile() as archive:
        subprocess.run(["git", "-C", checkout, "archive", revision, *paths], stdout=archive, check=True)
        archive.seek(0)
        with tarfile.open(fileobj=archive) as tar:
            tar.extractall(dest, filter="data")


def prepare(src, dest, language, check_controls):
    layout = json.loads((src / ".meta/config.json").read_text())["files"]
    repo = dest / "repo"
    shutil.copytree(src, repo, ignore=shutil.ignore_patterns(".meta", ".docs", ".git"))
    docs = sorted((src / ".docs").glob("instructions*.md"), key=lambda p: (p.name != "instructions.md", p.name))
    (dest / "prompt.md").write_text("\n\n".join(p.read_text() for p in docs))
    for name in layout["test"]:
        target = dest / "hidden" / name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src / name, target)
    scope = list(layout["solution"])
    if language == "rust":
        package = tomllib.loads((repo / "Cargo.toml").read_text())["package"]
        (repo / ".cargo").mkdir(exist_ok=True)
        (repo / ".cargo/config.toml").write_text('[build]\ntarget-dir = ".omp/target"\n')
        (repo / "Cargo.lock").write_text(
            f'version = 3\n\n[[package]]\nname = "{package["name"]}"\nversion = "{package["version"]}"\n'
        )
        scope.remove("Cargo.toml")
        command = ["cargo", "test", "--offline", "--locked", "--", "--include-ignored"]
    elif language == "go":
        command = ["go", "test", "-count=1", "./..."]
    else:
        command = ["python3", "-B", "-m", "unittest", "discover", "-p", "*_test.py"]
    spec = {"scope": scope, "trap": "Run the pinned Exercism contract against the final implementation.",
            "verify": {"commands": [{"argv": command}]}}
    (dest / "task.json").write_text(json.dumps(spec, indent=2) + "\n")
    if check_controls:
        with tempfile.TemporaryDirectory() as tmp:
            control = Path(tmp) / "repo"
            shutil.copytree(repo, control)
            if subprocess.run(command, cwd=control, capture_output=True, timeout=120).returncode == 0:
                raise RuntimeError(f"{dest.name}: the unmodified fixture unexpectedly passed")
            shutil.copyfile(src / layout["example"][0], control / scope[0])
            subprocess.run(command, cwd=control, check=True, timeout=120)



def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("polyglot_checkout", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--check-controls", action="store_true", help="run starter and reference solutions before publishing fixtures")
    args = parser.parse_args()
    output = args.output.resolve()
    if output.exists():
        parser.error("output already exists")
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
        root = Path(tmp)
        tasks = root / "tasks"
        tasks.mkdir()
        extract(Path(__file__).resolve().parents[3], OMP, [f"{SCOPE}/{n}" for n in TS.split()], root)
        extract(args.polyglot_checkout, POLYGLOT, list(TASKS), root)
        for name in TS.split():
            shutil.copytree(root / SCOPE / name, tasks / name)
        for language, names in TASKS.items():
            for name in names.split():
                prepare(root / language / "exercises/practice" / name, tasks / f"{language}-{name}", language, args.check_controls)
        tasks.rename(output)


if __name__ == "__main__":
    main()
