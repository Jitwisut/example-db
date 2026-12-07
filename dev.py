"""Serve the built Castle Above Clouds web app locally.

    python3 dev.py               (Windows: py dev.py)
    python3 dev.py 8000          choose a port
    python3 dev.py --no-browser  don't open a browser tab

For active development with hot reload, run:
    cd castle-above-clouds && npm run dev

To build the offline editor bundle served by this script:
    cd castle-above-clouds && npm ci && npm run build:offline
"""
import http.server
import pathlib
import re
import sys
import urllib.parse
import webbrowser

APP_DIR = pathlib.Path(__file__).resolve().parent / "castle-above-clouds"
DIST_DIR = (APP_DIR / "dist").resolve()

BLOCKED_ROOT_FILES = {"_headers", "_redirects"}
STATIC_EXTENSIONS = {
    ".js",
    ".mjs",
    ".css",
    ".wasm",
    ".png",
    ".jpg",
    ".jpeg",
    ".webp",
    ".gif",
    ".svg",
    ".ico",
    ".woff",
    ".woff2",
    ".ttf",
    ".json",
    ".sql",
    ".map",
    ".txt",
    ".html",
    ".db",
}
EMBED_SLUG_RE = re.compile(r"^/embed/[^/]+$")
BASE_CSP = (
    "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data: blob: https:; connect-src 'self' https: wss:; font-src 'self' data:; "
    "media-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'"
)


class SpaHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(DIST_DIR), **kwargs)

    def end_headers(self):
        orig_path = getattr(self, "_original_path", None)
        if orig_path is None:
            orig_path = urllib.parse.unquote(self.path.split("?", 1)[0])
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        if EMBED_SLUG_RE.match(orig_path):
            self.send_header("Content-Security-Policy", f"{BASE_CSP}; frame-ancestors https:")
        else:
            self.send_header("X-Frame-Options", "DENY")
            self.send_header("Content-Security-Policy", f"{BASE_CSP}; frame-ancestors 'none'")
        super().end_headers()

    def list_directory(self, path):
        self.send_error(403, "Directory listing is disabled")
        return None

    def _rewrite_spa_path(self) -> bool:
        raw_path = self.path.split("?", 1)[0]
        decoded_path = urllib.parse.unquote(raw_path)
        if "\x00" in decoded_path:
            self.send_error(400, "Bad request")
            return False
        self._original_path = decoded_path

        candidate = (DIST_DIR / decoded_path.lstrip("/")).resolve()
        in_dist = candidate.is_relative_to(DIST_DIR)
        if not in_dist:
            self.send_error(403, "Forbidden")
            return False

        rel = candidate.relative_to(DIST_DIR)
        if rel.parts and rel.parts[0] in BLOCKED_ROOT_FILES:
            self.send_error(404, "Not found")
            return False

        if candidate.is_file():
            return True

        suffix = pathlib.Path(decoded_path).suffix.lower()
        is_asset_path = decoded_path.startswith("/assets/") or suffix in STATIC_EXTENSIONS
        if not is_asset_path:
            self.path = "/index.html"
            return True

        self.send_error(404, "Not found")
        return False

    def do_GET(self):
        if not self._rewrite_spa_path():
            return
        return super().do_GET()

    def do_HEAD(self):
        if not self._rewrite_spa_path():
            return
        return super().do_HEAD()

    def log_message(self, *args):
        pass


def _parse_port(args: list[str]) -> int:
    if not args:
        return 5180
    try:
        port = int(args[0])
    except ValueError:
        sys.exit(f"Invalid port '{args[0]}'. Expected an integer between 1 and 65516.")
    if not (1 <= port <= 65516):
        sys.exit(f"Port {port} out of valid range (1..65516).")
    return port


def main():
    if not (DIST_DIR / "index.html").is_file():
        sys.exit(
            "Build artifacts not found in castle-above-clouds/dist/.\n"
            "Build the self-hosted offline bundle first:\n"
            "    cd castle-above-clouds && npm ci && npm run build:offline\n"
            "Then re-run: python3 dev.py"
        )

    args = [a for a in sys.argv[1:] if a != "--no-browser"]
    open_browser = "--no-browser" not in sys.argv[1:]
    start = _parse_port(args)
    for port in range(start, start + 20):
        try:
            server = http.server.ThreadingHTTPServer(("127.0.0.1", port), SpaHandler)
            break
        except OSError:
            continue
    else:
        sys.exit(f"No free port between {start} and {start + 19}.")

    url = f"http://127.0.0.1:{port}"
    print(f"Castle Above Clouds → {url}   (Ctrl+C to stop)", flush=True)
    if open_browser:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
