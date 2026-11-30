"""Serve the built Castle Above Clouds Phase 1 web app locally.

    python3 dev.py               (Windows: py dev.py)
    python3 dev.py 8000          choose a port
    python3 dev.py --no-browser  don't open a browser tab

For active development with hot reload, run:
    cd castle-above-clouds && npm run dev

To build the production bundle served by this script:
    cd castle-above-clouds && npm run build
"""
import http.server
import pathlib
import sys
import webbrowser

APP_DIR = pathlib.Path(__file__).resolve().parent / "castle-above-clouds"
DIST_DIR = APP_DIR / "dist"


class SpaHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(DIST_DIR), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        candidate = (DIST_DIR / path.lstrip("/")).resolve()
        try:
            in_dist = candidate.is_relative_to(DIST_DIR.resolve())
        except ValueError:
            in_dist = False
        if not in_dist or (not candidate.exists() and "." not in pathlib.Path(path).name):
            self.path = "/index.html"
        return super().do_GET()

    def log_message(self, *args):
        pass


def main():
    if not (DIST_DIR / "index.html").exists():
        print("Build output not found at castle-above-clouds/dist/.", flush=True)
        print("Run these commands first:", flush=True)
        print("  cd castle-above-clouds && npm install && npm run build", flush=True)
        print("Or for live development:", flush=True)
        print("  cd castle-above-clouds && npm run dev", flush=True)
        sys.exit(1)

    args = [a for a in sys.argv[1:] if a != "--no-browser"]
    open_browser = "--no-browser" not in sys.argv[1:]
    start = int(args[0]) if args else 5180
    for port in range(start, start + 20):
        try:
            server = http.server.ThreadingHTTPServer(("127.0.0.1", port), SpaHandler)
            break
        except OSError:
            continue
    else:
        sys.exit(f"No free port between {start} and {start + 19}.")

    url = f"http://127.0.0.1:{port}"
    print(f"Castle Above Clouds (Phase 1) → {url}   (Ctrl+C to stop)", flush=True)
    if open_browser:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
