"""fetch_row must not present TechnicalAnalyzer's fallback HOLD as a signal (#225).

yfinance and the analyzer are stubbed, so no network is used.
"""
import pandas as pd

import export_stock_screener as screener
from app.models.technical_analysis import TechnicalAnalyzer


class _Ticker:
    info = {"revenueGrowth": 0.1}

    def history(self, period="6mo"):
        return pd.DataFrame({"Close": [100.0 + i for i in range(60)]})


def _fetch_row(monkeypatch, analysis):
    monkeypatch.setattr(screener.yf, "Ticker", lambda ticker: _Ticker())
    monkeypatch.setattr(TechnicalAnalyzer, "analyze", lambda self, df, horizon_days=30: analysis)
    return screener.fetch_row("X.NS", "Large")


def test_fallback_analysis_is_stored_as_unavailable_with_its_reason(monkeypatch):
    row = _fetch_row(monkeypatch, {
        "fallback": True, "fallback_reason": "inference_failed",
        "short_term_signal": {"signal": "HOLD", "score": 5.0},
        "long_term_signal": {"signal": "HOLD", "score": 5.0},
    })
    assert row["technical_signal"] is None
    assert row["technical_signal_reason"] == "inference_failed"


def test_real_hold_signal_is_kept(monkeypatch):
    row = _fetch_row(monkeypatch, {"short_term_signal": {"signal": "HOLD", "score": 5.0}})
    assert row["technical_signal"] == "HOLD"
    assert row["technical_signal_reason"] is None
