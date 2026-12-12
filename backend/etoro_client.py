"""eToro Public API Client (Demo Trading + Read-Only Real Portfolio with Live P&L)."""

from __future__ import annotations

import concurrent.futures
import uuid
from typing import Any

import httpx

from config.settings import Settings, get_settings

ETORO_BASE_URL = "https://public-api.etoro.com/api/v1"


class EtoroClient:
    """Client for eToro Public API using x-api-key + x-user-key."""

    def __init__(self, settings: Settings | None = None) -> None:
        self.settings = settings or get_settings()
        self._instrument_cache: dict[int, dict[str, str]] = {}

    @property
    def is_configured(self) -> bool:
        return bool(self.settings.etoro_api_key and self.settings.etoro_user_key)

    def _headers(self) -> dict[str, str]:
        return {
            "x-api-key": self.settings.etoro_api_key,
            "x-user-key": self.settings.etoro_user_key,
            "x-request-id": str(uuid.uuid4()),
            "Accept": "application/json",
        }

    def _resolve_instruments(self, instrument_ids: list[int]) -> dict[int, dict[str, str]]:
        missing = [i for i in set(instrument_ids) if i not in self._instrument_cache]
        if missing:
            try:
                ids_param = ",".join(str(i) for i in missing[:100])
                resp = httpx.get(
                    f"{ETORO_BASE_URL}/market-data/instruments",
                    params={"instrumentIds": ids_param},
                    headers=self._headers(),
                    timeout=10.0,
                )
                if resp.status_code == 200:
                    for item in resp.json().get("instrumentDisplayDatas", []):
                        iid = int(item.get("instrumentID", 0))
                        name = str(item.get("instrumentDisplayName", f"ID-{iid}"))
                        sym = str(item.get("symbolFull") or name)
                        self._instrument_cache[iid] = {"name": name, "symbol": sym}
            except Exception:
                pass
        return self._instrument_cache

    def _fetch_live_prices(self, symbols: list[str]) -> dict[str, float]:
        """Fetch live market prices concurrently via Yahoo chart API for P&L calculation."""
        unique = [s for s in set(symbols) if s and " " not in s and not s.isdigit()]
        if not unique:
            return {}

        def _one(sym: str) -> tuple[str, float | None]:
            try:
                resp = httpx.get(
                    f"https://query1.finance.yahoo.com/v8/finance/chart/{sym}",
                    params={"interval": "1m", "range": "1d", "includePrePost": "true"},
                    headers={"User-Agent": "Mozilla/5.0"},
                    timeout=3.5,
                )
                if resp.status_code == 200:
                    px = resp.json()["chart"]["result"][0]["meta"].get("regularMarketPrice")
                    if px:
                        return sym, float(px)
            except Exception:
                pass
            return sym, None

        prices: dict[str, float] = {}
        with concurrent.futures.ThreadPoolExecutor(max_workers=min(8, len(unique))) as pool:
            for sym, px in pool.map(_one, unique):
                if px is not None:
                    prices[sym] = px
        return prices

    def get_portfolio(self, demo: bool = True) -> dict[str, Any]:
        """Fetch eToro Demo or Real (read-only) portfolio with live prices and P&L."""
        if not self.is_configured:
            missing = []
            if not self.settings.etoro_api_key:
                missing.append("ETORO_API_KEY (x-api-key)")
            if not self.settings.etoro_user_key:
                missing.append("ETORO_USER_KEY (x-user-key)")
            return {
                "connected": False,
                "env": "DEMO" if demo else "REAL_READ_ONLY",
                "error": f"Missing credentials: {', '.join(missing)}",
            }

        path = "/trading/info/demo/portfolio" if demo else "/trading/info/portfolio"
        try:
            resp = httpx.get(f"{ETORO_BASE_URL}{path}", headers=self._headers(), timeout=12.0)
            if resp.status_code != 200:
                return {
                    "connected": False,
                    "env": "DEMO" if demo else "REAL_READ_ONLY",
                    "status_code": resp.status_code,
                    "error": resp.text[:300],
                }
            raw = resp.json()
            cp = raw.get("clientPortfolio", {})
            raw_positions = cp.get("positions", []) or []
            inst_ids = [int(p.get("instrumentID", 0)) for p in raw_positions if p.get("instrumentID")]
            inst_map = self._resolve_instruments(inst_ids)

            symbols = [inst_map.get(iid, {}).get("symbol", "") for iid in inst_ids]
            live_prices = self._fetch_live_prices(symbols)

            positions = []
            total_invested = 0.0
            total_current = 0.0
            by_stock_map: dict[str, dict[str, Any]] = {}

            for p in raw_positions:
                iid = int(p.get("instrumentID", 0))
                meta = inst_map.get(iid, {"name": f"Instrument #{iid}", "symbol": str(iid)})
                sym = meta["symbol"]
                amt = float(p.get("amount", 0.0) or 0.0)
                units = float(p.get("units", 0.0) or 0.0)
                open_rate = float(p.get("openRate", 0.0) or 0.0)
                is_buy = bool(p.get("isBuy", True))
                cur_price = live_prices.get(sym, open_rate)

                if is_buy:
                    cur_val = units * cur_price
                    pnl_usd = cur_val - amt
                else:
                    pnl_usd = (open_rate - cur_price) * units
                    cur_val = amt + pnl_usd

                pnl_pct = (pnl_usd / amt * 100.0) if amt else 0.0
                total_invested += amt
                total_current += cur_val

                positions.append(
                    {
                        "position_id": p.get("positionID"),
                        "instrument_id": iid,
                        "name": meta["name"],
                        "symbol": sym,
                        "side": "BUY" if is_buy else "SELL",
                        "amount": round(amt, 2),
                        "units": round(units, 6),
                        "open_rate": round(open_rate, 4),
                        "current_price": round(cur_price, 4),
                        "current_value": round(cur_val, 2),
                        "pnl_usd": round(pnl_usd, 2),
                        "pnl_pct": round(pnl_pct, 2),
                        "leverage": int(p.get("leverage", 1) or 1),
                        "open_date": str(p.get("openDateTime", ""))[:10],
                    }
                )

                agg = by_stock_map.setdefault(
                    sym,
                    {"symbol": sym, "name": meta["name"], "invested": 0.0, "current_value": 0.0, "pnl_usd": 0.0},
                )
                agg["invested"] += amt
                agg["current_value"] += cur_val
                agg["pnl_usd"] += pnl_usd

            by_stock = [
                {
                    "symbol": v["symbol"],
                    "name": v["name"],
                    "invested": round(v["invested"], 2),
                    "current_value": round(v["current_value"], 2),
                    "pnl_usd": round(v["pnl_usd"], 2),
                    "pnl_pct": round((v["pnl_usd"] / v["invested"] * 100.0) if v["invested"] else 0.0, 2),
                }
                for v in sorted(by_stock_map.values(), key=lambda x: x["invested"], reverse=True)
            ]

            credit = round(float(cp.get("credit", 0.0) or 0.0), 2)
            total_pnl = total_current - total_invested
            total_pnl_pct = (total_pnl / total_invested * 100.0) if total_invested else 0.0
            return {
                "connected": True,
                "env": "DEMO" if demo else "REAL_READ_ONLY",
                "credit": credit,
                "total_invested": round(total_invested, 2),
                "total_current_value": round(total_current, 2),
                "total_pnl": round(total_pnl, 2),
                "total_pnl_pct": round(total_pnl_pct, 2),
                "total_equity_est": round(credit + total_current, 2),
                "position_count": len(positions),
                "positions": positions,
                "by_stock": by_stock,
            }
        except Exception as exc:
            return {
                "connected": False,
                "env": "DEMO" if demo else "REAL_READ_ONLY",
                "error": str(exc),
            }

    def search_instruments(self, query: str) -> dict[str, Any]:
        """Search eToro instruments."""
        if not self.is_configured:
            return {"connected": False, "error": "ETORO_API_KEY and ETORO_USER_KEY required"}
        resp = httpx.get(
            f"{ETORO_BASE_URL}/market-data/search",
            params={"internalSymbolFull": query},
            headers=self._headers(),
            timeout=10.0,
        )
        resp.raise_for_status()
        return resp.json()
