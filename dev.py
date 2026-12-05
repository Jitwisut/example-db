"""Serve the built Castle Above Clouds Phase 1 web app locally.

    python3 dev.py               (Windows: py dev.py)
    python3 dev.py 8000          choose a port
    python3 dev.py --no-browser  don't open a browser tab

For active development with hot reload, run:
    cd castle-above-clouds && npm run dev

A fresh checkout without a build serves the Classic presentation demo.
To build the offline editor bundle served by this script:
    cd castle-above-clouds && npm ci && npm run build:offline
"""
import http.server
import pathlib
import sys
import webbrowser

APP_DIR = pathlib.Path(__file__).resolve().parent / "castle-above-clouds"
DIST_DIR = APP_DIR / "dist"


class ClassicHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(APP_DIR / "public"), **kwargs)

    def do_GET(self):
        path, separator, query = self.path.partition("?")
        if path == "/":
            self.send_response(302)
            self.send_header("Location", "/legacy/classic.html" + separator + query)
            self.end_headers()
            return
        super().do_GET()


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
    handler = SpaHandler if (DIST_DIR / "index.html").is_file() else ClassicHandler
    if handler is ClassicHandler:
        print("Serving the Classic demo. Build the editor with npm ci && npm run build:offline in castle-above-clouds/.", flush=True)

    args = [a for a in sys.argv[1:] if a != "--no-browser"]
    open_browser = "--no-browser" not in sys.argv[1:]
    start = int(args[0]) if args else 5180
    for port in range(start, start + 20):
        try:
            server = http.server.ThreadingHTTPServer(("127.0.0.1", port), handler)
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
