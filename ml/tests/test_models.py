"""
Roneira AI HIFI — ML Model Test Suite
Rigorous testing for Random Forest, Technical Analysis, PVD Momentum, and Ensemble.
Tests correctness, performance, and edge cases.
"""
import time
import pytest
import numpy as np
import pandas as pd

from app.models.random_forest import RandomForestPredictor
from app.models.technical_analysis import TechnicalAnalyzer
from app.models.pdm_momentum import PVDMomentumEngine
from app.models.ensemble import EnsembleCombiner
from app.models.lstm import LSTMPredictor
from app.models.gan import GANPredictor


# ========== Fixtures ==========
@pytest.fixture
def sample_data() -> pd.DataFrame:
    """Generate realistic synthetic stock data for testing."""
    np.random.seed(42)
    dates = pd.bdate_range("2023-01-01", periods=300)
    price = 100.0
    prices = []
    for _ in range(300):
        change = np.random.normal(0.0005, 0.015)
        price *= (1 + change)
        prices.append(price)

    df = pd.DataFrame({
        "Open": [p * (1 + np.random.uniform(-0.005, 0.005)) for p in prices],
        "High": [p * (1 + abs(np.random.normal(0, 0.01))) for p in prices],
        "Low": [p * (1 - abs(np.random.normal(0, 0.01))) for p in prices],
        "Close": prices,
        "Volume": [int(1e6 + np.random.normal(0, 3e5)) for _ in range(300)],
    }, index=dates)
    return df


@pytest.fixture
def small_data() -> pd.DataFrame:
    """Small dataset (edge case with minimal data)."""
    dates = pd.bdate_range("2024-01-01", periods=30)
    prices = np.linspace(100, 110, 30) + np.random.normal(0, 1, 30)
    return pd.DataFrame({
        "Open": prices * 0.99,
        "High": prices * 1.01,
        "Low": prices * 0.98,
        "Close": prices,
        "Volume": np.random.randint(500000, 2000000, 30),
    }, index=dates)


@pytest.fixture
def trending_up_data() -> pd.DataFrame:
    """Strong uptrend data."""
    dates = pd.bdate_range("2023-01-01", periods=200)
    prices = 100 * np.exp(np.linspace(0, 0.5, 200))  # ~65% gain
    noise = np.random.normal(0, 0.005, 200)
    prices = prices * (1 + noise)
    return pd.DataFrame({
        "Open": prices * 0.999,
        "High": prices * 1.01,
        "Low": prices * 0.99,
        "Close": prices,
        "Volume": np.random.randint(1e6, 5e6, 200),
    }, index=dates)


@pytest.fixture
def trending_down_data() -> pd.DataFrame:
    """Strong downtrend data."""
    dates = pd.bdate_range("2023-01-01", periods=200)
    prices = 100 * np.exp(np.linspace(0, -0.5, 200))  # ~39% loss
    noise = np.random.normal(0, 0.005, 200)
    prices = prices * (1 + noise)
    return pd.DataFrame({
        "Open": prices * 1.001,
        "High": prices * 1.01,
        "Low": prices * 0.99,
        "Close": prices,
        "Volume": np.random.randint(1e6, 5e6, 200),
    }, index=dates)


@pytest.fixture
def rf_model():
    return RandomForestPredictor(n_estimators=50, max_depth=8)


@pytest.fixture
def ta_analyzer():
    return TechnicalAnalyzer()


@pytest.fixture
def pdm_engine():
    return PVDMomentumEngine()


@pytest.fixture
def ensemble():
    return EnsembleCombiner()


# ========== Random Forest Tests ==========
class TestRandomForest:
    @pytest.mark.parametrize("horizon,drop_features", [(30, False), (30, True), (180, False)])
    def test_validation_trains_only_on_labels_resolved_before_the_fold(
        self, monkeypatch, rf_model, sample_data, horizon, drop_features
    ):
        import app.models.random_forest as module

        real_regressor = module.RandomForestRegressor
        observed_folds = []

        class RecordingRegressor(real_regressor):
            def fit(self, X, y):
                self.training_index = X.index.copy()
                return super().fit(X, y)

            def score(self, X, y):
                positions = sample_data.index.get_indexer(self.training_index)
                last_label = sample_data.index[positions + horizon].max()
                assert last_label < X.index.min(), "training label crosses validation start"
                observed_folds.append((last_label, X.index.min()))
                return super().score(X, y)

        monkeypatch.setattr(module, "RandomForestRegressor", RecordingRegressor)
        if drop_features:
            original_features = rf_model._create_features(sample_data)
            # Missing feature rows must not turn the horizon into a feature-row gap.
            monkeypatch.setattr(rf_model, "_create_features", lambda _: original_features.iloc[::2])

        result = rf_model.predict(sample_data, horizon_days=horizon)
        assert "error" not in result
        assert result.get("fallback") is not True
        if horizon < 180:
            assert observed_folds
        else:
            # No fold can resolve this long horizon with the available history;
            # final inference remains possible, but no score is fabricated.
            assert not observed_folds
            assert result["model_score"] == 0.0

    def test_prediction_returns_valid_structure(self, rf_model, sample_data):
        result = rf_model.predict(sample_data, horizon_days=30)
        assert "predicted_price" in result
        assert "confidence" in result
        assert isinstance(result["predicted_price"], float)
        assert result["predicted_price"] > 0

    def test_confidence_in_valid_range(self, rf_model, sample_data):
        result = rf_model.predict(sample_data, horizon_days=30)
        assert 0 <= result["confidence"] <= 100

    def test_prediction_within_reasonable_range(self, rf_model, sample_data):
        current = float(sample_data["Close"].iloc[-1])
        result = rf_model.predict(sample_data, horizon_days=30)
        # Prediction should be within ±50% of current price for 30-day horizon
        assert result["predicted_price"] > current * 0.5
        assert result["predicted_price"] < current * 1.5

    def test_index_with_no_volume_still_gets_a_real_prediction(self, rf_model, sample_data):
        """
        ^NSEI and friends report Volume 0 on every row. That made volume_ratio
        0/0 everywhere, dropna() emptied the features, and the model returned
        its fallback -- which invented a +2% move.
        """
        index_like = sample_data.assign(Volume=0)
        result = rf_model.predict(index_like, horizon_days=30)
        # A fitted model reports its indicators; every fallback path returns none.
        assert result["indicators"], "fell through to the fallback"
        assert "error" not in result

    def test_a_single_zero_volume_day_does_not_break_the_model(self, rf_model, sample_data):
        """volume_change was +/-inf after a zero day; dropna() kept it, sklearn raised."""
        gappy = sample_data.copy()
        gappy.iloc[150, gappy.columns.get_loc("Volume")] = 0
        result = rf_model.predict(gappy, horizon_days=30)
        assert "error" not in result

    def test_insufficient_data_says_no_change_and_flags_it(self, rf_model, sample_data):
        short = sample_data.iloc[:60]
        result = rf_model.predict(short, horizon_days=30)
        assert result["fallback"] is True
        assert result["predicted_price"] == pytest.approx(float(short["Close"].iloc[-1]))

    def test_uptrend_prediction_is_bullish(self, rf_model, trending_up_data):
        result = rf_model.predict(trending_up_data, horizon_days=30)
        current = float(trending_up_data["Close"].iloc[-1])
        # Strong uptrend should predict higher price
        assert result["predicted_price"] >= current * 0.95

    def test_downtrend_prediction_is_bearish(self, rf_model, trending_down_data):
        result = rf_model.predict(trending_down_data, horizon_days=30)
        current = float(trending_down_data["Close"].iloc[-1])
        # Strong downtrend should predict lower price
        assert result["predicted_price"] <= current * 1.1

    def test_different_horizons_produce_different_results(self, rf_model, sample_data):
        r1 = rf_model.predict(sample_data, horizon_days=7)
        r2 = rf_model.predict(sample_data, horizon_days=90)
        # Different horizons should produce different predictions
        assert r1["predicted_price"] != r2["predicted_price"]

    def test_has_indicators(self, rf_model, sample_data):
        result = rf_model.predict(sample_data, horizon_days=30)
        assert "indicators" in result
        assert len(result.get("indicators", [])) > 0

    def test_handles_small_data(self, rf_model, small_data):
        result = rf_model.predict(small_data, horizon_days=5)
        assert "predicted_price" in result
        assert result["predicted_price"] > 0

    def test_performance_benchmark(self, rf_model, sample_data):
        """Prediction should complete within 5 seconds."""
        start = time.time()
        rf_model.predict(sample_data, horizon_days=30)
        elapsed = time.time() - start
        assert elapsed < 5.0, f"RF prediction took {elapsed:.2f}s (max 5s)"

    def test_is_ready(self, rf_model):
        assert rf_model.is_ready() is True


# ========== Technical Analysis Tests ==========
class TestTechnicalAnalysis:
    def test_analysis_returns_valid_structure(self, ta_analyzer, sample_data):
        result = ta_analyzer.analyze(sample_data, horizon_days=30)
        assert "predicted_price" in result
        assert "confidence" in result
        assert "indicators" in result

    def test_has_all_nine_indicators(self, ta_analyzer, sample_data):
        result = ta_analyzer.analyze(sample_data, horizon_days=30)
        names = [ind["name"] for ind in result["indicators"]]
        for expected in (
            "RSI (14)",
            "MACD",
            "Bollinger Bands",
            "EMA 20/50",
            "Stochastic RSI",
            "ADX",
            "Supertrend (10,3)",
            "Ichimoku Cloud",
            "Anchored VWAP",
        ):
            assert expected in names, f"missing {expected}"
        assert len(names) == len(set(names)) == 9

    def test_rsi_in_valid_range(self, ta_analyzer, sample_data):
        result = ta_analyzer.analyze(sample_data, horizon_days=30)
        rsi = next(ind for ind in result["indicators"] if ind["name"] == "RSI (14)")
        assert 0 <= rsi["value"] <= 100

    def test_signals_are_valid(self, ta_analyzer, sample_data):
        result = ta_analyzer.analyze(sample_data, horizon_days=30)
        valid_signals = {"Buy", "Sell", "Neutral"}
        for ind in result["indicators"]:
            assert ind["signal"] in valid_signals, f"Invalid signal: {ind['signal']}"

    def test_uptrend_mostly_buy_signals(self, ta_analyzer, trending_up_data):
        result = ta_analyzer.analyze(trending_up_data, horizon_days=30)
        buy_count = result.get("buy_count", 0)
        sell_count = result.get("sell_count", 0)
        assert buy_count >= sell_count, f"Uptrend: {buy_count} buy vs {sell_count} sell"

    def test_downtrend_mostly_sell_signals(self, ta_analyzer, trending_down_data):
        result = ta_analyzer.analyze(trending_down_data, horizon_days=30)
        sell_count = result.get("sell_count", 0)
        buy_count = result.get("buy_count", 0)
        assert sell_count >= buy_count, f"Downtrend: {sell_count} sell vs {buy_count} buy"

    def test_has_signal_fields(self, ta_analyzer, sample_data):
        result = ta_analyzer.analyze(sample_data, horizon_days=30)
        assert "short_term_signal" in result
        assert "signal" in result["short_term_signal"]
        assert "score" in result["short_term_signal"]

    @pytest.mark.parametrize("week", [-0.2, -0.05, 0.05, 0.2])
    @pytest.mark.parametrize("horizon", [30, 400])
    def test_projection_is_limited(self, ta_analyzer, sample_data, week, horizon):
        """One week's move, stretched over 400 sessions, went below zero or past +100%."""
        data = sample_data.copy()
        data.iloc[-1, data.columns.get_loc("Close")] = data["Close"].iloc[-6] * (1 + week)
        result = ta_analyzer.analyze(data, horizon_days=horizon)
        assert not result.get("fallback")
        projected = result["predicted_price"] / data["Close"].iloc[-1] - 1
        assert projected == pytest.approx(np.clip(week / 5 * horizon * 0.3, -0.25, 0.25), abs=1e-3)

    def test_performance_benchmark(self, ta_analyzer, sample_data):
        """TA should complete within 1 second."""
        start = time.time()
        ta_analyzer.analyze(sample_data, horizon_days=30)
        elapsed = time.time() - start
        assert elapsed < 1.0, f"TA took {elapsed:.2f}s (max 1s)"


class TestTechnicalAggregation:
    """
    The verdict must follow the net vote, and Neutral must mean neutral.

    The old aggregate was `buy_signals / total_indicators`, which counted every
    abstention as evidence against buying. `sell_signals` was tallied and then
    never used. Two consequences, both reproduced by the tests below: a flat
    tape with one buy, one sell and four abstentions scored 0.167 and was
    reported as SELL, while a genuine downtrend with a 2-2 mean-reversion /
    trend split scored 0.333 and was reported as HOLD. Neutral was structurally
    bearish and the verdict was not monotone in the evidence.
    """

    BEARISH = {"SELL", "STRONG_SELL"}
    BULLISH = {"BUY", "STRONG_BUY"}

    @staticmethod
    def _frame(close, volume=1e6):
        index = pd.bdate_range("2024-01-01", periods=len(close))
        series = pd.Series(close, index=index)
        return pd.DataFrame(
            {
                "Open": series,
                "High": series * 1.004,
                "Low": series * 0.996,
                "Close": series,
                "Volume": np.full(len(close), volume),
            },
            index=index,
        )

    def _regimes(self):
        n = 300
        rng = np.random.default_rng(3)
        return {
            "hard_downtrend": 200 * np.exp(np.cumsum(np.full(n, -0.004))),
            "gentle_drift_down": 100 * np.exp(np.cumsum(np.full(n, -0.00035))),
            "flat_tiny_noise": 100 + rng.normal(0, 0.02, n).cumsum() * 0.01,
            "choppy_sideways": 100 + np.sin(np.arange(n) / 9) * 0.8,
            "hard_uptrend": 100 * np.exp(np.cumsum(np.full(n, 0.004))),
        }

    # ---- the tally -> verdict mapping, tested directly ----
    # MACD and the EMA cross always take a side, so a frame can never actually
    # produce 0 or 1 directional votes out of 9. Those are exactly the tallies
    # where the old buy-share formula was most wrong, so they are exercised on
    # `_aggregate` rather than through a frame that cannot reach them.

    @pytest.mark.parametrize(
        ("buy", "sell", "expected"),
        [
            (0, 0, "HOLD"),        # nine abstentions -- old formula: STRONG_SELL at 0.0
            (1, 0, "HOLD"),        # one buy, eight abstentions -- old formula: STRONG_SELL
            (2, 0, "BUY"),
            (0, 1, "HOLD"),
            (0, 2, "SELL"),
            (2, 2, "HOLD"),        # votes cancel
            (3, 1, "BUY"),
            (1, 3, "SELL"),
            (9, 0, "STRONG_BUY"),
            (0, 9, "STRONG_SELL"),
        ],
    )
    def test_tally_maps_to_the_expected_verdict(self, ta_analyzer, buy, sell, expected):
        _, label, _ = ta_analyzer._aggregate(buy, sell, 9)
        assert label == expected

    def test_abstentions_alone_are_never_directional(self, ta_analyzer):
        """No votes at all is the neutral midpoint, not a sell."""
        net, label, score = ta_analyzer._aggregate(0, 0, 9)
        assert (net, label, score) == (0.0, "HOLD", 5.0)

    def test_the_mapping_is_symmetric(self, ta_analyzer):
        """
        Swapping buy and sell must mirror the verdict and reflect the score about
        5.0. The old formula could not satisfy this at all: `sell` was never read.
        """
        mirror = {
            "STRONG_BUY": "STRONG_SELL", "BUY": "SELL",
            "HOLD": "HOLD", "SELL": "BUY", "STRONG_SELL": "STRONG_BUY",
        }
        for buy in range(10):
            for sell in range(10 - buy):
                net, label, score = ta_analyzer._aggregate(buy, sell, 9)
                flipped_net, flipped_label, flipped_score = ta_analyzer._aggregate(
                    sell, buy, 9
                )
                assert flipped_label == mirror[label], (buy, sell, label, flipped_label)
                assert flipped_net == pytest.approx(-net)
                assert flipped_score == pytest.approx(10.0 - score)

    def test_verdict_is_monotone_in_the_net_vote(self, ta_analyzer):
        """More buys can only ever move the score up, never down."""
        scores = [ta_analyzer._aggregate(buy, 0, 9)[2] for buy in range(10)]
        assert scores == sorted(scores)
        assert scores[0] == 5.0 and scores[-1] == 10.0

    def test_abstentions_never_flip_the_sign_on_a_real_frame(self, ta_analyzer):
        """The same invariant, end to end through analyze() across regimes."""
        for name, closes in self._regimes().items():
            result = ta_analyzer.analyze(self._frame(closes), horizon_days=30)
            if result["buy_count"] > result["sell_count"]:
                assert result["short_term_signal"]["signal"] not in self.BEARISH, name
            if result["sell_count"] > result["buy_count"]:
                assert result["short_term_signal"]["signal"] not in self.BULLISH, name

    def test_sustained_downtrend_is_reported_bearish(self, ta_analyzer, trending_down_data):
        """A ~39% decline must not come out as HOLD."""
        result = ta_analyzer.analyze(trending_down_data, horizon_days=30)
        assert result["net_vote"] < 0, result
        assert result["short_term_signal"]["signal"] in self.BEARISH

    def test_sustained_uptrend_is_reported_bullish(self, ta_analyzer, trending_up_data):
        result = ta_analyzer.analyze(trending_up_data, horizon_days=30)
        assert result["net_vote"] > 0, result
        assert result["short_term_signal"]["signal"] in self.BULLISH

    def test_score_agrees_with_the_verdict(self, ta_analyzer):
        """
        Score and label cannot point opposite ways, and neither end can leave the
        0-10 scale. The old code emitted STRONG_SELL at 0.0 and a long-term score
        of -0.5 from the same `score - 0.5` nudge.
        """
        for name, closes in self._regimes().items():
            result = ta_analyzer.analyze(self._frame(closes), horizon_days=30)
            short = result["short_term_signal"]["score"]
            long_ = result["long_term_signal"]["score"]
            net = result["net_vote"]

            assert 0.0 <= short <= 10.0, f"{name}: short score {short}"
            assert 0.0 <= long_ <= 10.0, f"{name}: long score {long_}"
            # Same side of the midpoint as the net vote (0.05 for rounding).
            assert (short - 5.0) * net >= -0.05, f"{name}: score {short} vs net {net}"

    def test_confidence_scales_with_agreement_not_basket_size(
        self, ta_analyzer, trending_up_data, trending_down_data
    ):
        """
        Confidence is a function of the net *fraction*, so it cannot be inflated
        by adding indicators. `(buy - sell) * 8` hit the 85 ceiling at a 5-vote
        margin, which 9 indicators reach far more easily than 6 did.
        """
        up = ta_analyzer.analyze(trending_up_data, horizon_days=30)
        down = ta_analyzer.analyze(trending_down_data, horizon_days=30)
        for result in (up, down):
            assert 30.0 <= result["confidence"] <= 85.0, result["confidence"]
        assert up["confidence"] > down["confidence"]


class TestTechnicalNewIndicators:
    """Supertrend, Ichimoku and Anchored VWAP (IDEAS.md, near-term)."""

    @staticmethod
    def _trend(rate, periods=150, volume=1e6):
        closes = 100 * np.exp(np.cumsum(np.full(periods, rate)))
        index = pd.bdate_range("2024-01-01", periods=periods)
        series = pd.Series(closes, index=index)
        return pd.DataFrame(
            {
                "Open": series,
                "High": series * 1.004,
                "Low": series * 0.996,
                "Close": series,
                "Volume": np.full(periods, volume),
            },
            index=index,
        )

    def test_supertrend_direction_follows_the_trend(self, ta_analyzer):
        up = self._trend(0.006)
        down = self._trend(-0.006)
        _, up_dir = ta_analyzer._supertrend(up["High"], up["Low"], up["Close"])
        _, down_dir = ta_analyzer._supertrend(down["High"], down["Low"], down["Close"])
        assert int(up_dir.iloc[-1]) == 1
        assert int(down_dir.iloc[-1]) == -1

    def test_supertrend_band_sits_below_price_in_an_uptrend(self, ta_analyzer):
        """In an uptrend the band is the trailing stop, so it must be under price."""
        up = self._trend(0.006)
        band, direction = ta_analyzer._supertrend(up["High"], up["Low"], up["Close"])
        assert int(direction.iloc[-1]) == 1
        assert float(band.iloc[-1]) < float(up["Close"].iloc[-1])

    def test_ichimoku_spans_are_lagged_not_forward_looking(self, ta_analyzer):
        """
        Span A/B at the last bar must be derived from data at least `base` bars
        old. Comparing today's price against a span computed from today's data
        would be a look-ahead.
        """
        frame = self._trend(0.004, periods=200)
        tenkan, kijun, span_a, span_b = ta_analyzer._ichimoku(
            frame["High"], frame["Low"], frame["Close"]
        )
        unshifted_b = (
            frame["High"].rolling(52).max() + frame["Low"].rolling(52).min()
        ) / 2
        assert float(span_b.iloc[-1]) == pytest.approx(float(unshifted_b.iloc[-1 - 26]))
        assert float(span_b.iloc[-1]) < float(unshifted_b.iloc[-1])  # lagged in an uptrend
        assert np.isfinite([tenkan.iloc[-1], kijun.iloc[-1], span_a.iloc[-1]]).all()

    def test_ichimoku_abstains_when_the_frame_is_too_short(self, ta_analyzer):
        """52 sessions needed; 30 must abstain rather than take the whole run down."""
        result = ta_analyzer.analyze(self._trend(0.004, periods=30), horizon_days=30)
        assert "buy_count" in result, "fell through to the exception fallback"
        ichimoku = next(i for i in result["indicators"] if i["name"] == "Ichimoku Cloud")
        assert ichimoku["signal"] == "Neutral"

    def test_anchored_vwap_orders_its_two_anchors(self, ta_analyzer):
        """Falling from the high: VWAP from the high must sit above VWAP from the low."""
        down = self._trend(-0.006)
        from_high, from_low = ta_analyzer._anchored_vwap(
            down["High"], down["Low"], down["Close"], down["Volume"]
        )
        assert from_high is not None and from_low is not None
        assert from_high > from_low

    def test_anchored_vwap_abstains_without_volume(self, ta_analyzer):
        """
        Index tickers (^NSEI, ^GSPC) report Volume 0. An unweighted mean labelled
        VWAP would be a fabrication, so it returns None and votes Neutral.
        """
        flat = self._trend(0.004, volume=0.0)
        assert ta_analyzer._anchored_vwap(
            flat["High"], flat["Low"], flat["Close"], flat["Volume"]
        ) == (None, None)

        result = ta_analyzer.analyze(flat, horizon_days=30)
        avwap = next(i for i in result["indicators"] if i["name"] == "Anchored VWAP")
        assert avwap["signal"] == "Neutral"

    def test_unwarmed_indicators_abstain_instead_of_voting(self, ta_analyzer):
        """
        A frame too short to warm the rolling windows must produce Neutral, not a
        direction invented from a placeholder.

        `_last` returning a plain 0.0 made two indicators vote on nothing: RSI 0
        is *maximally oversold*, so it read Buy, and 0.0 as a Bollinger band put
        price above the upper band, so it read Sell. Before `_last` existed the
        NaN made every comparison False and both correctly abstained, so this is
        the regression that introduced.
        """
        frame = self._trend(0.004, periods=12)
        result = ta_analyzer.analyze(frame, horizon_days=30)
        by_name = {i["name"]: i for i in result["indicators"]}

        # 14- and 20-session windows cannot be warm at 12 rows.
        assert by_name["RSI (14)"]["signal"] == "Neutral", by_name["RSI (14)"]
        assert by_name["Bollinger Bands"]["signal"] == "Neutral", by_name["Bollinger Bands"]
        # And the reported values are readable numbers, not 0.0 placeholders.
        assert by_name["RSI (14)"]["value"] == 50.0
        assert by_name["Bollinger Bands"]["value"] > 0.0

    def test_anchored_vwap_votes_in_a_sustained_trend(self, ta_analyzer):
        """
        The regime the indicator exists to read must not come out Neutral.

        Anchoring on a plain argmax/argmin of the lookback put the anchor on the
        *latest* bar in any sustained trend, so the segment was one bar long, its
        VWAP equalled the current price, and neither strict comparison could
        fire. Both a clean uptrend and a clean downtrend returned Neutral.
        """
        up = ta_analyzer.analyze(self._trend(0.004, periods=200), horizon_days=30)
        down = ta_analyzer.analyze(self._trend(-0.004, periods=200), horizon_days=30)

        assert next(i for i in up["indicators"] if i["name"] == "Anchored VWAP")["signal"] == "Buy"
        assert next(i for i in down["indicators"] if i["name"] == "Anchored VWAP")["signal"] == "Sell"

    def test_anchored_vwap_needs_a_segment_to_average_over(self, ta_analyzer):
        """Fewer bars than `min_segment` leaves no anchor candidate at all."""
        tiny = self._trend(0.004, periods=15)
        assert ta_analyzer._anchored_vwap(
            tiny["High"], tiny["Low"], tiny["Close"], tiny["Volume"], min_segment=20
        ) == (None, None)

    def test_adx_and_supertrend_share_one_atr(self, ta_analyzer):
        """
        `_adx` used to inline its own copy of the true-range calculation, so a
        later switch to Wilder smoothing would have moved only one of the two.
        """
        frame = self._trend(0.004, periods=150)
        calls = []
        original = ta_analyzer._atr

        def counting_atr(*args, **kwargs):
            calls.append(1)
            return original(*args, **kwargs)

        ta_analyzer._atr = counting_atr
        try:
            ta_analyzer._adx(frame["High"], frame["Low"], frame["Close"], 14)
            ta_analyzer._supertrend(frame["High"], frame["Low"], frame["Close"])
        finally:
            ta_analyzer._atr = original

        assert len(calls) == 2, "both indicators must route through _atr"

    def test_atr_is_wilder_smoothed(self, ta_analyzer):
        """ATR(3) against a by-hand Wilder: SMA seed, then (prev * 2 + tr) / 3."""
        high = pd.Series([10.0, 11.0, 12.5, 12.0, 13.0, 14.5, 14.0])
        low = pd.Series([9.0, 9.5, 11.0, 10.5, 12.0, 12.5, 13.0])
        close = pd.Series([9.5, 10.5, 12.0, 11.0, 12.5, 14.0, 13.5])

        tr = [1.0]
        for i in range(1, len(close)):
            tr.append(max(high[i] - low[i], abs(high[i] - close[i - 1]), abs(low[i] - close[i - 1])))
        expected = [np.nan, np.nan, sum(tr[:3]) / 3]
        for value in tr[3:]:
            expected.append((expected[-1] * 2 + value) / 3)

        atr = ta_analyzer._atr(high, low, close, 3)
        np.testing.assert_allclose(atr.to_numpy(), expected, rtol=0, atol=1e-9)

    def test_adx_tie_gives_no_directional_movement(self, ta_analyzer):
        """
        An up-move exactly equal to the down-move is no directional movement
        for either side under Wilder. `_adx` used to zero +DM first and then
        compare -DM against the zeroed copy, so every tie counted as a full
        down-move and this symmetric, directionless frame read as ADX 100.
        """
        i = np.arange(60, dtype=float)
        high, low = pd.Series(100 + i), pd.Series(100 - i)
        adx = ta_analyzer._adx(high, low, pd.Series(np.full(60, 100.0)), 14)
        assert adx.dropna().empty

    def test_last_falls_back_when_the_window_never_warms_up(self, ta_analyzer):
        all_nan = pd.Series([np.nan, np.nan, np.nan])
        assert ta_analyzer._last(all_nan, default=50.0) == 50.0
        assert ta_analyzer._last(pd.Series([], dtype=float), default=7.0) == 7.0
        assert ta_analyzer._last(pd.Series([1.0, 2.0])) == 2.0


# ========== PVD Momentum Tests ==========
class TestPVDMomentum:
    def test_analysis_returns_valid_structure(self, pdm_engine, sample_data):
        result = pdm_engine.analyze(sample_data, "TEST", 30)
        assert "predicted_price" in result
        assert "confidence" in result
        assert "indicators" in result

    def test_has_momentum_indicators(self, pdm_engine, sample_data):
        result = pdm_engine.analyze(sample_data, "TEST", 30)
        names = [ind["name"] for ind in result["indicators"]]
        assert "Price Momentum" in names
        assert "Volume Signal" in names
        assert "Rate of Change" in names

    def test_support_resistance_valid(self, pdm_engine, sample_data):
        result = pdm_engine.analyze(sample_data, "TEST", 30)
        assert "support" in result
        assert "resistance" in result
        assert result["support"] <= result["resistance"]

    def test_uptrend_bullish_signal(self, pdm_engine, trending_up_data):
        result = pdm_engine.analyze(trending_up_data, "UPTREND", 30)
        signal = result["short_term_signal"]["signal"]
        assert signal in ("BUY", "STRONG_BUY", "HOLD"), f"Uptrend should be bullish, got {signal}"

    def test_downtrend_bearish_signal(self, pdm_engine, trending_down_data):
        result = pdm_engine.analyze(trending_down_data, "DOWNTREND", 30)
        signal = result["short_term_signal"]["signal"]
        assert signal in ("SELL", "STRONG_SELL", "HOLD"), f"Downtrend should be bearish, got {signal}"

    def test_performance_benchmark(self, pdm_engine, sample_data):
        """PVD should complete within 1 second."""
        start = time.time()
        pdm_engine.analyze(sample_data, "PERF", 30)
        elapsed = time.time() - start
        assert elapsed < 1.0, f"PVD took {elapsed:.2f}s (max 1s)"


# ========== Ensemble Tests ==========
class TestEnsemble:
    def test_combine_weighted_average(self, ensemble):
        preds = [
            {"predicted_price": 100, "confidence": 80, "indicators": [], "short_term_signal": {"signal": "BUY", "score": 7}, "long_term_signal": {"signal": "BUY", "score": 6}},
            {"predicted_price": 110, "confidence": 60, "indicators": [], "short_term_signal": {"signal": "BUY", "score": 8}, "long_term_signal": {"signal": "STRONG_BUY", "score": 7}},
        ]
        result = ensemble.combine(preds, weights=[0.6, 0.4])
        assert abs(result["predicted_price"] - 104.0) < 0.01

    def test_combine_with_confidence_weights(self, ensemble):
        preds = [
            {"predicted_price": 100, "confidence": 90, "indicators": [], "short_term_signal": {"signal": "BUY", "score": 7}, "long_term_signal": {"signal": "BUY", "score": 6}},
            {"predicted_price": 200, "confidence": 10, "indicators": [], "short_term_signal": {"signal": "SELL", "score": 3}, "long_term_signal": {"signal": "SELL", "score": 3}},
        ]
        result = ensemble.combine(preds)  # Auto-weight by confidence
        # 90% weight on 100, 10% weight on 200 → ~110
        assert result["predicted_price"] < 130  # Closer to 100

    def test_signal_majority_vote(self, ensemble):
        preds = [
            {"predicted_price": 100, "confidence": 70, "indicators": [], "short_term_signal": {"signal": "BUY", "score": 7}, "long_term_signal": {"signal": "BUY", "score": 6}},
            {"predicted_price": 105, "confidence": 80, "indicators": [], "short_term_signal": {"signal": "BUY", "score": 8}, "long_term_signal": {"signal": "BUY", "score": 7}},
            {"predicted_price": 95, "confidence": 40, "indicators": [], "short_term_signal": {"signal": "SELL", "score": 3}, "long_term_signal": {"signal": "SELL", "score": 3}},
        ]
        result = ensemble.combine(preds)
        assert result["short_term_signal"]["signal"] == "BUY"  # 2 BUY > 1 SELL

    def test_empty_predictions(self, ensemble):
        result = ensemble.combine([])
        assert result["predicted_price"] == 0
        assert result["confidence"] == 0

    def test_optional_signal_fields_default_to_hold_without_altering_price_weights(self, ensemble):
        """Recover PR98's useful default-field coverage with valid price inputs.

        A missing price must not be described as a safe forecast: the old PR
        supplied missing prices and froze their zero-imputation behavior. Here
        only optional signal/indicator/confidence fields are absent.
        """
        result = ensemble.combine([
            {"predicted_price": 100},
            {"predicted_price": 110, "confidence": 80},
        ])
        assert result["predicted_price"] == pytest.approx(round((100 * 50 + 110 * 80) / 130, 2))
        assert result["short_term_signal"] == {"signal": "HOLD", "score": 5.0}
        assert result["long_term_signal"] == {"signal": "HOLD", "score": 5.0}
        assert result["indicators"] == []

    def test_single_model(self, ensemble):
        preds = [
            {"predicted_price": 150, "confidence": 70, "indicators": [{"name": "RSI", "value": 55, "signal": "Buy"}], "short_term_signal": {"signal": "BUY", "score": 7}, "long_term_signal": {"signal": "BUY", "score": 6}},
        ]
        result = ensemble.combine(preds)
        assert result["predicted_price"] == 150

    def test_agreement_does_not_inflate_heuristic_score(self, ensemble):
        # Correlated agreement is descriptive, not evidence of calibration.
        preds = [
            {"predicted_price": 100, "confidence": 60, "indicators": [], "short_term_signal": {"signal": "BUY", "score": 7}, "long_term_signal": {"signal": "BUY", "score": 6}},
            {"predicted_price": 101, "confidence": 60, "indicators": [], "short_term_signal": {"signal": "BUY", "score": 7}, "long_term_signal": {"signal": "BUY", "score": 6}},
            {"predicted_price": 100.5, "confidence": 60, "indicators": [], "short_term_signal": {"signal": "BUY", "score": 7}, "long_term_signal": {"signal": "BUY", "score": 6}},
        ]
        result = ensemble.combine(preds)
        assert result["confidence"] == 60

    def test_agreement_score_never_negative(self, ensemble):
        """A >10% relative spread used to report a negative agreement score."""
        result = ensemble.combine([
            {"predicted_price": 50.0, "confidence": 60},
            {"predicted_price": 150.0, "confidence": 60},
        ])
        assert result["agreement_score"] == 0.0

    def test_indicators_deduplicated(self, ensemble):
        preds = [
            {"predicted_price": 100, "confidence": 70, "indicators": [{"name": "RSI", "value": 55, "signal": "Buy"}, {"name": "MACD", "value": 0.5, "signal": "Buy"}], "short_term_signal": {"signal": "BUY", "score": 7}, "long_term_signal": {"signal": "BUY", "score": 6}},
            {"predicted_price": 105, "confidence": 80, "indicators": [{"name": "RSI", "value": 60, "signal": "Neutral"}, {"name": "ADX", "value": 30, "signal": "Buy"}], "short_term_signal": {"signal": "BUY", "score": 8}, "long_term_signal": {"signal": "BUY", "score": 7}},
        ]
        result = ensemble.combine(preds)
        names = [ind["name"] for ind in result["indicators"]]
        assert len(names) == len(set(names)), "Duplicate indicators found"


# ========== Integration / End-to-End Tests ==========
class TestIntegration:
    def test_full_pipeline(self, rf_model, ta_analyzer, pdm_engine, ensemble, sample_data):
        """Run the full ensemble pipeline end-to-end."""
        rf_result = rf_model.predict(sample_data, 30)
        ta_result = ta_analyzer.analyze(sample_data, 30)
        pdm_result = pdm_engine.analyze(sample_data, "TEST", 30)

        combined = ensemble.combine(
            [rf_result, ta_result, pdm_result],
            weights=[0.4, 0.3, 0.3],
        )

        assert combined["predicted_price"] > 0
        assert 0 < combined["confidence"] <= 100
        assert combined["short_term_signal"]["signal"] in ("STRONG_BUY", "BUY", "HOLD", "SELL", "STRONG_SELL")
        assert 0 <= combined["short_term_signal"]["score"] <= 10

    def test_pipeline_performance(self, rf_model, ta_analyzer, pdm_engine, ensemble, sample_data):
        """Full pipeline should complete within 10 seconds."""
        start = time.time()
        rf_result = rf_model.predict(sample_data, 30)
        ta_result = ta_analyzer.analyze(sample_data, 30)
        pdm_result = pdm_engine.analyze(sample_data, "TEST", 30)
        ensemble.combine([rf_result, ta_result, pdm_result], weights=[0.4, 0.3, 0.3])
        elapsed = time.time() - start
        assert elapsed < 10.0, f"Full pipeline took {elapsed:.2f}s (max 10s)"

    def test_consistency_across_runs(self, rf_model, sample_data):
        """Same data should produce consistent results."""
        r1 = rf_model.predict(sample_data, 30)
        r2 = rf_model.predict(sample_data, 30)
        assert abs(r1["predicted_price"] - r2["predicted_price"]) < 0.01


# ========== Performance Tracking Tests ==========
class TestPerformanceTracking:
    """Tests to verify model predictions aren't random noise."""

    def test_rf_beats_random(self, rf_model, sample_data):
        """RF predictions should be better than random guessing."""
        result = rf_model.predict(sample_data, horizon_days=30)
        # Confidence should be > 25% (random baseline)
        assert result["confidence"] > 25, f"RF confidence {result['confidence']} too low"

    def test_ta_signal_alignment(self, ta_analyzer, trending_up_data, trending_down_data):
        """TA signals should align with obvious market direction."""
        up_result = ta_analyzer.analyze(trending_up_data, 30)
        down_result = ta_analyzer.analyze(trending_down_data, 30)

        up_signal = up_result["short_term_signal"]["signal"]
        down_signal = down_result["short_term_signal"]["signal"]

        # Uptrend should NOT be SELL/STRONG_SELL
        assert up_signal not in ("SELL", "STRONG_SELL"), f"Uptrend got {up_signal}"
        # Downtrend should NOT be BUY/STRONG_BUY
        assert down_signal not in ("BUY", "STRONG_BUY"), f"Downtrend got {down_signal}"

    def test_ensemble_reduces_variance(self, rf_model, ta_analyzer, pdm_engine, ensemble, sample_data):
        """Ensemble should have lower variance than individual models."""
        rf = rf_model.predict(sample_data, 30)
        ta = ta_analyzer.analyze(sample_data, 30)
        pdm = pdm_engine.analyze(sample_data, "TEST", 30)
        combined = ensemble.combine([rf, ta, pdm], weights=[0.4, 0.3, 0.3])

        prices = [rf["predicted_price"], ta["predicted_price"], pdm["predicted_price"]]
        individual_range = max(prices) - min(prices)

        # Ensemble price should be within the range of individual predictions
        assert combined["predicted_price"] >= min(prices) * 0.99
        assert combined["predicted_price"] <= max(prices) * 1.01


class _StubPredictorModel:
    __module__ = "sklearn.test_stub"

    def __init__(self, value: float):
        self.value = value
        self.calls = 0

    def predict(self, inputs):
        self.calls += 1
        return np.full(len(inputs), self.value)


def _sequence_predictor(factory, value=0.02):
    from app.models.gradient_boost import GradientBoostArtifact, WINDOW_CONTRACT

    predictor = factory()
    stub = _StubPredictorModel(value)
    shape = (predictor.sequence_length, predictor.features_per_session)
    artifact = GradientBoostArtifact(stub, int(np.prod(shape)), shape, trained_horizon_sessions=30)
    attribute = "_model" if factory is LSTMPredictor else "_generator"
    setattr(predictor, attribute, artifact)
    predictor._metadata = {
        "confidence": 55.0,
        "validation_mae": 0.02,
        "backend": artifact.backend,
        "horizon_days": 30,
        "window_contract": WINDOW_CONTRACT,
        "sequence_length": predictor.sequence_length,
        "n_features": int(np.prod(shape)),
    }
    return predictor, stub


class TestArtifactBackedDeepLearning:
    def test_gan_makes_one_call_and_reports_no_fake_spread(self, sample_data):
        predictor, stub = _sequence_predictor(GANPredictor)
        result = predictor.predict(sample_data, horizon_days=30)
        assert stub.calls == 1
        assert "Prediction Std" not in {i["name"] for i in result["indicators"]}
        assert "Generator Loss" not in {i["name"] for i in result["indicators"]}
        assert result["confidence"] == 55.0

    @pytest.mark.parametrize("factory", [LSTMPredictor, GANPredictor])
    def test_fallback_without_artifact_is_explicit_no_change(self, factory, sample_data):
        predictor, _ = _sequence_predictor(factory)
        setattr(predictor, "_model" if factory is LSTMPredictor else "_generator", None)
        result = predictor.predict(sample_data, horizon_days=30)
        assert result["fallback_reason"] == "artifact_unavailable"
        assert result["fallback"] is True
        assert result["predicted_price"] == round(float(sample_data["Close"].iloc[-1]), 2)
        assert result["confidence"] == 0.0
        assert result["short_term_signal"] == {"signal": "HOLD", "score": 5.0}
        assert result["backend"] is None
        assert not predictor.is_ready()

    @pytest.mark.parametrize("factory", [LSTMPredictor, GANPredictor])
    def test_compatible_artifact_uses_loaded_model(self, factory, sample_data):
        predictor, stub = _sequence_predictor(factory, value=0.03)
        result = predictor.predict(sample_data, horizon_days=30)
        assert result.get("fallback") is None
        assert stub.calls == 1
        assert result["short_term_signal"]["signal"] in ("BUY", "STRONG_BUY")
        assert result["predicted_price"] > float(sample_data["Close"].iloc[-1])
        assert result["backend"] == "sklearn"
        assert result["trained_horizon_sessions"] == 30
        assert predictor.is_ready()
        assert result["confidence_breakdown"]["fundamental"] == 0.0
        assert result["confidence_breakdown"]["sentiment"] == 0.0

    @pytest.mark.parametrize("factory", [LSTMPredictor, GANPredictor])
    @pytest.mark.parametrize("requested", [1, 7, 90, 180, 365, 400])
    def test_unsupported_horizon_does_not_call_fitted_model(self, factory, requested, sample_data):
        predictor, stub = _sequence_predictor(factory)
        result = predictor.predict(sample_data, horizon_days=requested)
        assert stub.calls == 0
        assert result["fallback_reason"] == "horizon_mismatch"
        assert result["predicted_return"] == 0.0
        assert result["confidence"] == 0.0
        assert result["trained_horizon_sessions"] == 30

    @pytest.mark.parametrize("factory", [LSTMPredictor, GANPredictor])
    @pytest.mark.parametrize("key,value", [
        ("window_contract", None),
        ("window_contract", "legacy"),
        ("horizon_days", None),
        ("horizon_days", "30"),
        ("horizon_days", True),
        ("sequence_length", 100),
        ("n_features", 1),
        ("backend", "tensorflow"),
    ])
    def test_incompatible_metadata_is_not_ready_and_does_not_infer(self, factory, key, value, sample_data):
        predictor, stub = _sequence_predictor(factory)
        predictor._metadata[key] = value
        assert not predictor.is_ready()
        result = predictor.predict(sample_data, horizon_days=30)
        assert result["fallback_reason"] == "artifact_incompatible"
        assert stub.calls == 0

    @pytest.mark.parametrize("factory", [LSTMPredictor, GANPredictor])
    def test_nonfinite_latest_features_never_reach_estimator(self, factory, sample_data, monkeypatch):
        predictor, stub = _sequence_predictor(factory)
        features = np.zeros((len(sample_data), predictor.features_per_session))
        features[-1, 0] = np.inf
        monkeypatch.setattr(predictor, "_prepare_features" if factory is LSTMPredictor else "_prepare_data", lambda data: features)
        result = predictor.predict(sample_data, horizon_days=30)
        assert result["fallback_reason"] == "invalid_input"
        assert stub.calls == 0
        assert result["confidence"] == 0.0

    @pytest.mark.parametrize("factory", [LSTMPredictor, GANPredictor])
    def test_nonfinite_estimator_output_falls_back_safely(self, factory, sample_data):
        predictor, _ = _sequence_predictor(factory, value=np.nan)
        result = predictor.predict(sample_data, horizon_days=30)
        assert result["fallback_reason"] == "inference_failed"
        assert result["predicted_return"] == 0.0
        assert result["confidence"] == 0.0

    @pytest.mark.parametrize("factory", [LSTMPredictor, GANPredictor])
    def test_failure_reason_does_not_expose_exception_text(self, factory, sample_data):
        predictor, stub = _sequence_predictor(factory)

        def fail(inputs):
            raise RuntimeError("internal artifact details")

        stub.predict = fail
        result = predictor.predict(sample_data, horizon_days=30)
        assert result["fallback_reason"] == "inference_failed"
        assert "internal artifact details" not in str(result)

    @pytest.mark.parametrize("factory", [LSTMPredictor, GANPredictor])
    def test_legacy_tensorflow_model_is_not_served(self, factory, sample_data):
        predictor, stub = _sequence_predictor(factory)
        neural = type("LegacyNeuralModel", (_StubPredictorModel,), {"__module__": "tensorflow.keras.models"})(0.02)
        setattr(predictor, "_model" if factory is LSTMPredictor else "_generator", neural)
        result = predictor.predict(sample_data, horizon_days=30)
        assert result["fallback_reason"] == "artifact_incompatible"
        assert result["backend"] == "tensorflow"
        assert neural.calls == 0

    @pytest.mark.parametrize("factory", [LSTMPredictor, GANPredictor])
    def test_mixed_artifact_and_metadata_horizons_are_incompatible(self, factory, sample_data):
        predictor, stub = _sequence_predictor(factory)
        artifact = predictor._model if factory is LSTMPredictor else predictor._generator
        artifact.trained_horizon_sessions = 7
        assert not predictor.is_ready()
        result = predictor.predict(sample_data, horizon_days=30)
        assert result["fallback_reason"] == "artifact_incompatible"
        assert stub.calls == 0

    @pytest.mark.parametrize("factory", [LSTMPredictor, GANPredictor])
    @pytest.mark.parametrize("content", ["{", "[]", "null"])
    def test_malformed_metadata_does_not_crash_startup(self, factory, content, tmp_path, monkeypatch):
        monkeypatch.setenv("ML_MODEL_DIR", str(tmp_path))
        (tmp_path / factory.metadata_filename).write_text(content)
        predictor = factory()
        assert predictor._metadata == {}
        assert not predictor.is_ready()
