"""Lightweight stdio MCP Server for eToro Public API (Demo + Read-Only Real Portfolio)."""

from __future__ import annotations

import json
import sys
from typing import Any

from backend.etoro_client import EtoroClient

TOOLS = [
    {
        "name": "etoro_get_demo_portfolio",
        "description": "Fetch the eToro Demo (paper) portfolio, cash, and positions.",
        "inputSchema": {"type": "object", "properties": {}, "required": []},
    },
    {
        "name": "etoro_get_real_portfolio",
        "description": "Read-only fetch of the real eToro account portfolio, invested amounts, and positions.",
        "inputSchema": {"type": "object", "properties": {}, "required": []},
    },
    {
        "name": "etoro_search_instruments",
        "description": "Search eToro instruments by ticker or name.",
        "inputSchema": {
            "type": "object",
            "properties": {"query": {"type": "string"}},
            "required": ["query"],
        },
    },
]


def _reply(req_id: Any, result: Any = None, error: dict[str, Any] | None = None) -> None:
    payload: dict[str, Any] = {"jsonrpc": "2.0", "id": req_id}
    if error is not None:
        payload["error"] = error
    else:
        payload["result"] = result
    sys.stdout.write(json.dumps(payload) + "\n")
    sys.stdout.flush()


def main() -> None:
    client = EtoroClient()
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except json.JSONDecodeError:
            continue
        req_id = msg.get("id")
        method = msg.get("method", "")

        if method == "initialize":
            _reply(
                req_id,
                {
                    "protocolVersion": "2024-11-05",
                    "capabilities": {"tools": {}},
                    "serverInfo": {"name": "etoro-mcp", "version": "1.0.0"},
                },
            )
        elif method == "tools/list":
            _reply(req_id, {"tools": TOOLS})
        elif method == "tools/call":
            params = msg.get("params", {})
            name = params.get("name", "")
            args = params.get("arguments", {}) or {}
            try:
                if name == "etoro_get_demo_portfolio":
                    out = client.get_portfolio(demo=True)
                elif name == "etoro_get_real_portfolio":
                    out = client.get_portfolio(demo=False)
                elif name == "etoro_search_instruments":
                    out = client.search_instruments(str(args.get("query", "")))
                else:
                    _reply(req_id, error={"code": -32601, "message": f"Unknown tool: {name}"})
                    continue
                _reply(req_id, {"content": [{"type": "text", "text": json.dumps(out, indent=2)}]})
            except Exception as exc:
                _reply(req_id, {"content": [{"type": "text", "text": f"Error: {exc}"}], "isError": True})
        elif req_id is not None:
            _reply(req_id, {})


if __name__ == "__main__":
    main()
