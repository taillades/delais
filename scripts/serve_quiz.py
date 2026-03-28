#!/usr/bin/env python3

"""Serve the interactive quiz UI and expose the YAML spec as JSON."""

from __future__ import annotations

import argparse
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from typing import Type
from urllib.parse import urlparse

from print_dag import load_spec


REPO_ROOT = Path(__file__).resolve().parent.parent
WEB_ROOT = REPO_ROOT / "web"


def build_handler(spec_path: Path) -> Type[SimpleHTTPRequestHandler]:
    class QuizHandler(SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(WEB_ROOT), **kwargs)

        def do_GET(self) -> None:  # noqa: N802 - stdlib hook
            parsed = urlparse(self.path)
            if parsed.path == "/api/spec":
                self._serve_spec()
                return

            if parsed.path == "/":
                self.path = "/index.html"

            super().do_GET()

        def end_headers(self) -> None:
            self.send_header("Cache-Control", "no-store")
            super().end_headers()

        def _serve_spec(self) -> None:
            try:
                spec = load_spec(spec_path)
                payload = json.dumps(spec, ensure_ascii=False).encode("utf-8")
                self.send_response(HTTPStatus.OK)
            except Exception as exc:  # pragma: no cover - runtime safeguard
                payload = json.dumps({"error": str(exc)}).encode("utf-8")
                self.send_response(HTTPStatus.INTERNAL_SERVER_ERROR)

            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

    return QuizHandler


def resolve_spec_path(value: str) -> Path:
    path = Path(value)
    if not path.is_absolute():
        path = REPO_ROOT / path
    return path.resolve()


def main() -> None:
    """Parse arguments and start the quiz HTTP server."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--port",
        type=int,
        default=int(os.environ.get("PORT", "8000")),
        help="Local port for the quiz UI.",
    )
    parser.add_argument(
        "--host",
        default=os.environ.get("HOST", "127.0.0.1"),
        help="Address to bind the server to.",
    )
    parser.add_argument(
        "--spec-path",
        default="rules/criminal_procedure/sample.yaml",
        help="Path to the YAML rules/question spec.",
    )
    args = parser.parse_args()

    spec_path = resolve_spec_path(args.spec_path)
    handler = build_handler(spec_path)

    with ThreadingHTTPServer((args.host, args.port), handler) as server:
        print(f"Serving quiz on http://{args.host}:{args.port}")
        print(f"Using spec: {spec_path}")
        try:
            server.serve_forever()
        except KeyboardInterrupt:  # pragma: no cover - manual shutdown
            print("\nStopping quiz server...")


if __name__ == "__main__":
    main()
