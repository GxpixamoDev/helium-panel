"""Serve the self-contained Helium UI prototype with Python's standard library."""
import argparse
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
FILES = {"/": ROOT / "index.html", "/app.js": ROOT / "app.js",
         "/style.css": ROOT / "style.css", "/orbit.webp": ROOT.parent / "public/helium/orbit.webp"}


class Preview(SimpleHTTPRequestHandler):
    def send_head(self):
        path = urlsplit(self.path).path
        if path not in FILES:
            self.send_error(404)
            return None
        return super().send_head()

    def translate_path(self, path):
        return str(FILES[urlsplit(path).path])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bind", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8080)
    args = parser.parse_args()
    with ThreadingHTTPServer((args.bind, args.port), Preview) as server:
        print(f"Helium prototype: http://{args.bind}:{server.server_port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
