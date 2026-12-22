#!/usr/bin/env python3
"""Play Die Well in your web browser, from this checkout.

    python3 play_local.py              build if needed, then open the game
    python3 play_local.py --rebuild    build again first
    python3 play_local.py --no-browser only print the address

Needs Python 3.7 or newer. The game is served to this computer only.
"""
import argparse
import errno
import subprocess
import sys
import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"
# The game counts as built when all of these exist and are not empty.
BUILD_OUTPUT = [
    "Build/die-well.loader.js",
    "Build/die-well.framework.js",
    "Build/die-well.data",
    "Build/die-well.wasm",
]


class Handler(SimpleHTTPRequestHandler):
    # Set explicitly because the system MIME table is wrong on some machines,
    # and browsers refuse modules and WebAssembly with the wrong type.
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".mjs": "text/javascript",
        ".wasm": "application/wasm",
        ".json": "application/json",
    }

    def end_headers(self):
        # Pick up a rebuild on the next refresh.
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_request(self, code="-", size="-"):
        pass  # Errors are still logged.


def missing_output():
    return [name for name in BUILD_OUTPUT
            if not (WEB / name).is_file() or not (WEB / name).stat().st_size]


def build():
    result = subprocess.run([sys.executable, str(ROOT / "web_build" / "build.py")])
    if result.returncode:
        sys.exit("The browser build failed, so there is nothing to play. See the message above.")
    if missing_output():
        sys.exit("The build finished without: " + ", ".join(missing_output()))


def serve(port):
    handler = partial(Handler, directory=str(WEB))
    try:
        return ThreadingHTTPServer(("127.0.0.1", port), handler)
    except OSError as error:
        if error.errno not in (errno.EADDRINUSE, errno.EACCES):
            raise
        print(f"Port {port} is not available, using a free one instead.")
        return ThreadingHTTPServer(("127.0.0.1", 0), handler)


def main():
    parser = argparse.ArgumentParser(description="Play Die Well in your web browser.")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--no-browser", action="store_true", help="do not open a browser")
    parser.add_argument("--rebuild", action="store_true", help="build even if a build exists")
    args = parser.parse_args()

    missing = missing_output()
    if missing and not args.rebuild:
        print("No finished browser build found, so building it now.", flush=True)
    if missing or args.rebuild:
        build()

    with serve(args.port) as server:
        url = f"http://127.0.0.1:{server.server_address[1]}/"
        print(f"Die Well is at {url}\nPress Ctrl+C to stop.", flush=True)
        if not args.no_browser:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print()


if __name__ == "__main__":
    main()
