import { describe, it, expect } from "vitest";
import TA from "./TA";

const ROUNDED = (arr: (number | null)[], digits = 4) =>
  arr.map((v) => (v === null ? null : +v.toFixed(digits)));

const CLOSE = [10, 11, 12, 11, 13, 14, 13, 15, 16, 15, 17, 18, 17, 19, 20];
const N = CLOSE.length;

describe("TA.sma", () => {
  it("returns null for the first period-1 values, then the running average", () => {
    const out = TA.sma([1, 2, 3, 4, 5], 3);
    expect(out).toEqual([null, null, 2, 3, 4]);
  });

  it("emits a single valid value when length === period", () => {
    expect(TA.sma([2, 4, 6], 3)).toEqual([null, null, 4]);
  });

  it("returns all-null when length < period", () => {
    expect(TA.sma([1, 2], 5)).toEqual([null, null]);
  });

  it("handles constant series (every window averages to the constant)", () => {
    const out = TA.sma([7, 7, 7, 7], 2);
    expect(out).toEqual([null, 7, 7, 7]);
  });
});

describe("TA.ema", () => {
  it("seeds with the SMA of the first `period` values", () => {
    // SMA(1..3) of [1,2,3] = 2; then alpha = 2/(3+1) = 0.5
    const out = TA.ema([1, 2, 3, 4], 3);
    expect(out[0]).toBeNull();
    expect(out[1]).toBeNull();
    expect(out[2]).toBe(2);
    // next: 4*0.5 + 2*0.5 = 3
    expect(out[3]).toBe(3);
  });

  it("produces all-null when length < period", () => {
    expect(TA.ema([1, 2], 5)).toEqual([null, null]);
  });
});

describe("TA.rma", () => {
  it("seeds with SMA and then applies Wilder's alpha = 1/period", () => {
    // SMA([2,4,6]) over period 3 = 4; next = 8 * (1/3) + 4 * (2/3) = 16/3
    const out = TA.rma([2, 4, 6, 8], 3);
    expect(out[2]).toBe(4);
    expect(out[3]).toBeCloseTo(8 / 3 + (4 * 2) / 3, 10);
  });
});

describe("TA.wma", () => {
  it("weights the most recent value highest (weight = period - j)", () => {
    // period 3, weights 1,2,3 (sum 6); for [1,2,3]: (1*3 + 2*2 + 3*1)/6 = (3+4+3)/6 wait
    // implementation: data[i-j] * (period - j), j=0..period-1
    // i=2: data[2]*3 + data[1]*2 + data[0]*1 = 3*3+2*2+1*1 = 14; /6 = 2.3333
    const out = TA.wma([1, 2, 3], 3);
    expect(out[0]).toBeNull();
    expect(out[1]).toBeNull();
    expect(out[2]).toBeCloseTo(14 / 6, 10);
  });
});

describe("TA.stdev", () => {
  it("returns null during warm-up, population stdev afterwards", () => {
    // period 3 over [2,4,6]: mean=4, variance = ((2-4)^2+(4-4)^2+(6-4)^2)/3 = 8/3
    const out = TA.stdev([2, 4, 6], 3);
    expect(out[0]).toBeNull();
    expect(out[1]).toBeNull();
    expect(out[2]).toBeCloseTo(Math.sqrt(8 / 3), 10);
  });

  it("returns 0 for a constant window", () => {
    const out = TA.stdev([5, 5, 5], 3);
    expect(out[2]).toBe(0);
  });
});

describe("TA.rsi", () => {
  it("never exceeds [0, 100] and returns 100 when there are no down moves", () => {
    // strictly increasing series → all up moves, all down moves = 0 → RSI = 100
    const rising = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
    const out = TA.rsi(rising, 14).filter((v): v is number => v !== null);
    expect(out.every((v) => v === 100)).toBe(true);
  });

  it("is 0 for a strictly falling series (after warm-up)", () => {
    const falling = Array.from({ length: 20 }, (_, i) => 20 - i);
    const out = TA.rsi(falling, 14).filter((v): v is number => v !== null);
    expect(out.every((v) => v === 0)).toBe(true);
  });

  it("returns null during the warm-up window", () => {
    const out = TA.rsi(CLOSE, 14);
    // Canonical Wilder: the seed covers the first 14 changes (bars 1..14),
    // so the first value lands on bar 14.
    for (let i = 0; i < 14; i++) expect(out[i]).toBeNull();
    expect(out[14]).not.toBeNull();
  });

  it("seeds the first value with the plain average of the first `period` changes (Wilder)", () => {
    // Hand-computable series: 15 bars, period 14 → a single RSI value.
    const series = [10, 11, 12, 11, 12, 13, 12, 13, 14, 13, 14, 15, 14, 15, 16];
    const changes = series.slice(1).map((v, i) => v - series[i]);
    const avgUp = changes.reduce((s, c) => s + Math.max(c, 0), 0) / 14;
    const avgDown = changes.reduce((s, c) => s + Math.max(-c, 0), 0) / 14;
    const expected = 100 - 100 / (1 + avgUp / avgDown);
    const out = TA.rsi(series, 14);
    expect(out[13]).toBeNull();
    expect(out[14]).toBeCloseTo(expected, 10);
  });
});

describe("TA.macd", () => {
  it("produces dif/dea/macd arrays of the input length", () => {
    const { dif, dea, macd } = TA.macd(CLOSE, 12, 26, 9);
    expect(dif.length).toBe(N);
    expect(dea.length).toBe(N);
    expect(macd.length).toBe(N);
  });

  it("dif is null until enough data for the slow EMA (slowPeriod - 1)", () => {
    // dif[i] = fastEMA[i] - slowEMA[i], both must be non-null. slowEMA(26)
    // first emits at index 25 (0-based). Use a series long enough to cross it.
    const series = Array.from({ length: 30 }, (_, i) => 100 + i);
    const { dif } = TA.macd(series, 12, 26, 9);
    for (let i = 0; i < 25; i++) expect(dif[i]).toBeNull();
    expect(dif[25]).not.toBeNull();
  });

  it("with insufficient data, dif/dea/macd are entirely null", () => {
    const { dif, dea, macd } = TA.macd([1, 2, 3], 12, 26, 9);
    expect(dif.every((v) => v === null)).toBe(true);
    expect(dea.every((v) => v === null)).toBe(true);
    expect(macd.every((v) => v === null)).toBe(true);
  });

  it("defaults to 12/26/9 — the documented signature", () => {
    // The docs have always promised these defaults; previously the parameters
    // were required, so TA.macd(data) silently returned all-null.
    const withDefaults = TA.macd(CLOSE);
    const explicit = TA.macd(CLOSE, 12, 26, 9);
    expect(withDefaults.dif).toEqual(explicit.dif);
    expect(withDefaults.dea).toEqual(explicit.dea);
    expect(withDefaults.macd).toEqual(explicit.macd);
  });
});

describe("TA.bollinger", () => {
  it("upper/lower are symmetric around the mid line", () => {
    const { mid, upper, lower } = TA.bollinger(CLOSE, 5, 2);
    for (let i = 0; i < N; i++) {
      if (mid[i] === null) {
        expect(upper[i]).toBeNull();
        expect(lower[i]).toBeNull();
        continue;
      }
      // upper - mid === mid - lower (band width is symmetric)
      expect(upper[i]! - mid[i]!).toBeCloseTo(mid[i]! - lower[i]!, 10);
      // and the mid is the average of upper and lower
      expect(mid[i]).toBeCloseTo((upper[i]! + lower[i]!) / 2, 10);
    }
  });

  it("upper and lower collapse to mid when the window is constant", () => {
    const { mid, upper, lower } = TA.bollinger([5, 5, 5, 5], 3, 2);
    expect(mid[2]).toBe(5);
    expect(upper[2]).toBe(5);
    expect(lower[2]).toBe(5);
  });

  it("defaults to 20/2 — the documented signature", () => {
    const withDefaults = TA.bollinger(CLOSE);
    const explicit = TA.bollinger(CLOSE, 20, 2);
    expect(withDefaults.mid).toEqual(explicit.mid);
    expect(withDefaults.upper).toEqual(explicit.upper);
    expect(withDefaults.lower).toEqual(explicit.lower);
  });
});

describe("TA.tr / TA.atr", () => {
  it("first TR bar is high - low (no prior close)", () => {
    const highs = [12, 15, 16];
    const lows = [10, 11, 13];
    const closes = [11, 14, 14];
    const tr = TA.tr(highs, lows, closes);
    expect(tr[0]).toBe(2); // 12 - 10
    // bar 1: max(15-11, |15-11|, |11-11|) = max(4,4,0) = 4
    expect(tr[1]).toBe(4);
  });

  it("ATR propagates null until warm-up completes", () => {
    const highs = Array.from({ length: 20 }, (_, i) => 100 + i);
    const lows = Array.from({ length: 20 }, (_, i) => 95 + i);
    const closes = Array.from({ length: 20 }, (_, i) => 98 + i);
    const atr = TA.atr(highs, lows, closes, 14);
    for (let i = 0; i < 13; i++) expect(atr[i]).toBeNull();
    expect(atr[13]).not.toBeNull();
  });
});

describe("TA.cci", () => {
  it("returns null during warm-up", () => {
    const highs = Array.from({ length: 25 }, (_, i) => 100 + i);
    const lows = Array.from({ length: 25 }, (_, i) => 95 + i);
    const closes = Array.from({ length: 25 }, (_, i) => 98 + i);
    const cci = TA.cci(highs, lows, closes, 14);
    for (let i = 0; i < 13; i++) expect(cci[i]).toBeNull();
    expect(cci[13]).not.toBeNull();
  });

  it("returns 0 when the typical price equals its mean for the whole window", () => {
    // constant H/L/C → tp constant, meanDev nonzero numerator zero → CCI 0
    const cci = TA.cci([10, 10, 10, 10, 10], [10, 10, 10, 10, 10], [10, 10, 10, 10, 10], 3);
    expect(cci.filter((v): v is number => v !== null).every((v) => v === 0)).toBe(true);
  });
});

describe("TA.vwap", () => {
  it("is the cumulative volume-weighted typical price", () => {
    // single bar: VWAP = (H+L+C)/3 (volume cancels in totalVolumePrice/totalVolume
    // only when vol>0; for v=0 the function returns `price` which equals tp)
    const out = TA.vwap([10], [8], [9], [0]);
    expect(out[0]).toBeCloseTo((10 + 8 + 9) / 3, 10);
  });

  it("grows with rising closes and constant volume", () => {
    const out = TA.vwap([2, 4, 6], [1, 2, 3], [1.5, 3, 4.5], [1, 1, 1]);
    expect(out.length).toBe(3);
    expect(out[2] as number).toBeGreaterThan(out[0] as number);
  });
});

describe("TA.hma", () => {  it("returns an array of the same length with leading nulls during warm-up", () => {
    const data = Array.from({ length: 40 }, (_, i) => 100 + Math.sin(i));
    const out = TA.hma(data, 10);
    expect(out.length).toBe(data.length);
    expect(out[0]).toBeNull();
  });

  it("rounds the sqrt window (TV parity) and never leaks NaN on degenerate periods", () => {
    const data = Array.from({ length: 40 }, (_, i) => 100 + Math.sin(i));
    // Period 13 → sqrt window 4 (round), not 3 (floor).
    const out = TA.hma(data, 13);
    expect(out.length).toBe(data.length);
    expect(Number.isFinite(out[30] as number)).toBe(true);
    // Period 1 clamps both windows to 1 instead of 0-length (NaN) WMAs.
    const degenerate = TA.hma(data, 1);
    expect(
      degenerate.every((v) => v === null || Number.isFinite(v)),
    ).toBe(true);
  });

  it("matches a golden value composed with the ROUNDED sqrt window", () => {
    const data = Array.from({ length: 40 }, (_, i) => 100 + Math.sin(i));
    const out = TA.hma(data, 13);
    // Golden: HMA(13) = wma(2*wma(6) - wma(13), round(sqrt(13)) = 4). The
    // plain isFinite assertion above passes under floor too (window 3); this
    // golden discriminates — a regression back to floor changes the values.
    const wma1 = TA.wma(data, 6);
    const wma2 = TA.wma(data, 13);
    const diff = wma1.map((v, i) =>
      v !== null && wma2[i] !== null ? 2 * v - (wma2[i] as number) : null,
    );
    const diffValues = diff.filter((v): v is number => v !== null);
    const golden = TA.wma(diffValues, 4);
    // diff first becomes non-null at index 12 (wma(13) warm-up), so
    // diffValues[j] ↔ data[12 + j] and wma(4) first yields at j = 3.
    expect(out[15]).toBeCloseTo(golden[3] as number, 12);
    expect(out[30]).toBeCloseTo(golden[18] as number, 12);
  });
});

describe("TA — non-finite inputs restart the window (no NaN poisoning)", () => {
  it("sma recovers after a NaN instead of poisoning every later value", () => {
    const out = TA.sma([1, 2, NaN, 4, 5, 6, 7], 3);
    expect(out.slice(0, 5)).toEqual([null, null, null, null, null]);
    expect(out[5]).toBe(5); // (4+5+6)/3
    expect(out[6]).toBe(6); // window slid to (5+6+7)/3
    expect(out.every((v) => v === null || Number.isFinite(v))).toBe(true);
  });

  it("ema reseeds after a NaN", () => {
    const out = TA.ema([1, 2, 3, NaN, 4, 5, 6], 3);
    expect(out[2]).toBe(2);
    expect(out[3]).toBeNull();
    // fresh seed over [4,5,6]
    expect(out[6]).toBe(5);
    expect(out.every((v) => v === null || Number.isFinite(v))).toBe(true);
  });

  it("rma reseeds after a NaN", () => {
    const out = TA.rma([2, 4, 6, NaN, 2, 4, 6], 3);
    expect(out[2]).toBe(4);
    expect(out[6]).toBe(4);
    expect(out.every((v) => v === null || Number.isFinite(v))).toBe(true);
  });

  it("wma and stdev recover after a NaN", () => {
    const wma = TA.wma([1, 2, 3, NaN, 1, 2, 3], 3);
    expect(wma[2]).toBeCloseTo(14 / 6, 12);
    expect(wma[6]).toBeCloseTo(14 / 6, 12);
    const stdev = TA.stdev([2, 4, 6, NaN, 2, 4, 6], 3);
    expect(stdev[2]).toBeCloseTo(Math.sqrt(8 / 3), 10);
    expect(stdev[6]).toBeCloseTo(Math.sqrt(8 / 3), 10);
  });

  it("degenerate periods emit nulls instead of NaN", () => {
    for (const fn of [
      () => TA.sma([1, 2, 3], 0),
      () => TA.ema([1, 2, 3], 0),
      () => TA.rma([1, 2, 3], 0),
      () => TA.wma([1, 2, 3], 0),
      () => TA.stdev([1, 2, 3], 0),
    ]) {
      expect(fn().every((v) => v === null)).toBe(true);
    }
    const { mid, upper, lower } = TA.bollinger([1, 2, 3], 0, 2);
    expect([...mid, ...upper, ...lower].every((v) => v === null)).toBe(true);
  });
});

describe("TA.rsi — flat market", () => {
  it("returns null (not 100) when there is no movement at all", () => {
    const out = TA.rsi(Array(20).fill(100), 14);
    expect(out.every((v) => v === null)).toBe(true);
  });
});

describe("TA — O(n) recurrence matches the naive window loop", () => {
  // Deterministic pseudo-random series (no Math.random — stable goldens).
  const series = Array.from(
    { length: 200 },
    (_, i) => 100 + 20 * Math.sin(i * 0.7) + 5 * Math.sin(i * 2.3),
  );
  const naiveWma = (data: number[], period: number) => {
    const w = (period * (period + 1)) / 2;
    return data.map((_, i) => {
      if (i < period - 1) return null;
      let s = 0;
      for (let j = 0; j < period; j++) s += data[i - j] * (period - j);
      return s / w;
    });
  };
  const naiveStdev = (data: number[], period: number) => {
    return data.map((_, i) => {
      if (i < period - 1) return null;
      const win = data.slice(i - period + 1, i + 1);
      const m = win.reduce((a, b) => a + b, 0) / period;
      return Math.sqrt(
        win.reduce((a, b) => a + (b - m) * (b - m), 0) / period,
      );
    });
  };

  it.each([3, 5, 14, 30])("wma matches naive (period %i)", (period) => {
    const fast = TA.wma(series, period);
    const slow = naiveWma(series, period);
    expect(fast.length).toBe(slow.length);
    fast.forEach((v, i) => {
      if (v === null || slow[i] === null) {
        expect(v).toBeNull();
        expect(slow[i]).toBeNull();
      } else {
        expect(v).toBeCloseTo(slow[i] as number, 9);
      }
    });
  });

  it.each([3, 5, 14, 30])("stdev matches naive (period %i)", (period) => {
    const fast = TA.stdev(series, period);
    const slow = naiveStdev(series, period);
    fast.forEach((v, i) => {
      if (v === null || slow[i] === null) {
        expect(v).toBeNull();
        expect(slow[i]).toBeNull();
      } else {
        expect(v).toBeCloseTo(slow[i] as number, 9);
      }
    });
  });

  it("bollinger mid/std match sma/stdev on the same input", () => {
    const { mid, upper } = TA.bollinger(series, 14, 2);
    const sma = TA.sma(series, 14);
    const std = TA.stdev(series, 14);
    mid.forEach((m, i) => {
      if (m === null) {
        expect(sma[i]).toBeNull();
        expect(upper[i]).toBeNull();
      } else {
        expect(m).toBeCloseTo(sma[i] as number, 10);
        expect(upper[i]).toBeCloseTo(m + 2 * (std[i] as number), 12);
      }
    });
  });
});

describe("TA.vwap — sessions", () => {
  const DAY = 86400000;
  // Two UTC days, one bar each (rising prices, constant volume).
  const highs = [12, 22];
  const lows = [10, 20];
  const closes = [11, 21];
  const volumes = [5, 5];
  const stamps = [1000, DAY + 1000];

  it("without timestamps stays cumulative (back-compatible)", () => {
    const out = TA.vwap(highs, lows, closes, volumes);
    // cumulative: (11*5 + 21*5) / 10 = 16, not the second bar's 21
    expect(out[1]).toBeCloseTo(16, 12);
  });

  it("with timestamps resets at the UTC day boundary by default", () => {
    const out = TA.vwap(highs, lows, closes, volumes, stamps);
    expect(out[0]).toBeCloseTo(11, 12);
    // fresh session: second bar stands alone → its own typical price
    expect(out[1]).toBeCloseTo(21, 12);
  });

  it("accepts a custom session key", () => {
    // Same session for both bars → cumulative despite the day boundary.
    const out = TA.vwap(highs, lows, closes, volumes, stamps, () => "all");
    expect(out[1]).toBeCloseTo(16, 12);
  });
});

describe("TA numeric stability", () => {
  it("stdev keeps small moves on a high price level", () => {
    const out = TA.stdev([1000000.01, 1000000.02, 1000000.03], 3);
    expect(out[2]).toBeCloseTo(0.00816496, 6);
  });

  it("stdev recovers after a large value leaves the window", () => {
    const out = TA.stdev([1e9, 1e9 + 1, 1000, 1001, 1002], 3);
    expect(out[4]).toBeCloseTo(Math.sqrt(2 / 3), 9);
  });

  it("bollinger keeps small moves on a high price level", () => {
    const { mid, upper, lower } = TA.bollinger(
      [1000000.01, 1000000.02, 1000000.03],
      3,
      2,
    );
    expect(upper[2]! - mid[2]!).toBeCloseTo(0.01632993, 6);
    expect(mid[2]! - lower[2]!).toBeCloseTo(0.01632993, 6);
  });

  it("rsi of an empty series is empty", () => {
    expect(TA.rsi([], 14)).toEqual([]);
  });
});
