#!/usr/bin/env python3
"""Build Die Well for WebGL, into web/.

Needs Unity 2022.3.62f3 with WebGL Build Support, and an activated licence.
Set UNITY to the editor program if it is not in Unity Hub's usual folder.

The project is copied to build/web and upgraded there. Your checkout stays a
Unity 5.6 project.
"""
import os
import shutil
import subprocess
import sys
from pathlib import Path

VERSION = "2022.3.62f3"
HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
OUT = ROOT / "web"
STAGE = ROOT / "build/web"
PROJECT = STAGE / "project"


def publish(source, target):
    """Copy a file so that an interrupted build never leaves half of one."""
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_name(target.name + ".partial")
    shutil.copyfile(source, partial)
    os.replace(partial, target)


def publish_folder(source, target):
    for path in sorted(source.rglob("*")):
        if path.is_file():
            publish(path, target / path.relative_to(source))


def find_unity():
    if os.environ.get("UNITY"):
        editor = Path(os.environ["UNITY"])
        if editor.is_file():
            return editor
        sys.exit(f"UNITY is set to {editor}, which is not a file.")
    for editor in (
        Path.home() / f"Unity/Hub/Editor/{VERSION}/Editor/Unity",
        Path(f"/Applications/Unity/Hub/Editor/{VERSION}/Unity.app/Contents/MacOS/Unity"),
        Path(f"C:/Program Files/Unity/Hub/Editor/{VERSION}/Editor/Unity.exe"),
    ):
        if editor.is_file():
            return editor
    sys.exit(f"Unity {VERSION} was not found. Install it with WebGL Build Support from Unity Hub,\n"
             "or set UNITY to the editor program.")


def main():
    unity = find_unity()
    # Unity's Library folder is kept, so only the first build imports everything.
    for name in ("Assets", "ProjectSettings", "Packages"):
        shutil.rmtree(PROJECT / name, ignore_errors=True)
    for name in ("Assets", "ProjectSettings"):
        shutil.copytree(ROOT / name, PROJECT / name)
    for source in sorted((HERE / "unity").rglob("*")):
        if source.is_file():
            target = PROJECT / source.relative_to(HERE / "unity")
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, target)

    # Unity names the files after this folder.
    built = STAGE / "output/die-well"
    shutil.rmtree(built, ignore_errors=True)
    log = STAGE / "unity.log"
    print(f"Building with {unity}. This takes several minutes. Log: {log}", flush=True)
    result = subprocess.run([
        str(unity), "-batchmode", "-quit", "-nographics", "-accept-apiupdate",
        "-projectPath", str(PROJECT), "-buildTarget", "WebGL",
        "-executeMethod", "WebGLBuild.Build", "-webOutput", str(built), "-logFile", str(log)])
    names = [f"die-well.{part}" for part in ("loader.js", "framework.js", "data", "wasm")]
    if result.returncode or not all((built / "Build" / name).is_file() for name in names):
        if log.is_file() and "No valid Unity Editor license" in log.read_text(errors="replace"):
            sys.exit("Unity has no active licence on this computer. Sign in to Unity Hub, add a licence\n"
                     "(the free Personal one works), then run this again.")
        sys.exit(f"Unity did not finish the build (exit code {result.returncode}). See {log}")
    publish_folder(built / "TemplateData", OUT / "TemplateData")
    publish_folder(HERE / "page", OUT)
    for name in names:
        publish(built / "Build" / name, OUT / "Build" / name)
    print("Built web/")


if __name__ == "__main__":
    main()
