import type { Datafeed, TerminalPeriod } from "react-klinecharts-ui";
import type { KLineData, SymbolInfo } from "klinecharts";

const SYMBOLS = [
  { ticker: "BTCUSDT", pricePrecision: 2, volumePrecision: 5 },
  { ticker: "ETHUSDT", pricePrecision: 2, volumePrecision: 4 },
  { ticker: "SOLUSDT", pricePrecision: 2, volumePrecision: 2 },
  { ticker: "BNBUSDT", pricePrecision: 2, volumePrecision: 3 },
  { ticker: "XRPUSDT", pricePrecision: 4, volumePrecision: 1 },
  { ticker: "DOGEUSDT", pricePrecision: 5, volumePrecision: 0 },
  { ticker: "ADAUSDT", pricePrecision: 4, volumePrecision: 1 },
  { ticker: "AVAXUSDT", pricePrecision: 2, volumePrecision: 2 },
  { ticker: "DOTUSDT", pricePrecision: 3, volumePrecision: 2 },
  { ticker: "LINKUSDT", pricePrecision: 2, volumePrecision: 2 },
];

function periodToInterval(period: TerminalPeriod): string {
  const { span, type } = period;
  switch (type) {
    case "minute":
      return `${span}m`;
    case "hour":
      return `${span}h`;
    case "day":
      return `${span}d`;
    case "week":
      return `${span}w`;
    case "month":
      return `${span}M`;
    default:
      return "1d";
  }
}

type BarCallback = (data: KLineData) => void;

// One socket per stream, shared by everyone who follows it: the chart and the
// watchlist (or several charts) can be on the same symbol and period.
const streams = new Map<
  string,
  { socket: WebSocket; callbacks: Set<BarCallback> }
>();

function streamName(symbol: SymbolInfo, period: TerminalPeriod): string {
  return `${symbol.ticker.toLowerCase()}@kline_${periodToInterval(period)}`;
}

function openStream(name: string, callbacks: Set<BarCallback>): WebSocket {
  const socket = new WebSocket(`wss://stream.binance.com:9443/ws/${name}`);
  socket.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.e !== "kline") return;

    const k = msg.k;
    const bar: KLineData = {
      timestamp: k.t,
      open: parseFloat(k.o),
      high: parseFloat(k.h),
      low: parseFloat(k.l),
      close: parseFloat(k.c),
      volume: parseFloat(k.v),
      turnover: parseFloat(k.q),
    };
    callbacks.forEach((callback) => callback(bar));
  };
  // Suppress errors from intentional closes (e.g. StrictMode remount)
  socket.onerror = () => {};
  return socket;
}

export const binanceDatafeed: Datafeed = {
  // signal is provided when a newer query cancels this one; ignored here
  // because we filter a local array synchronously.
  async searchSymbols(search: string, _signal?: AbortSignal) {
    const q = search.toUpperCase();
    return SYMBOLS.filter((s) => s.ticker.includes(q));
  },

  async getHistoryKLineData(
    symbol: SymbolInfo,
    period: TerminalPeriod,
    _from: number,
    to: number,
  ) {
    const interval = periodToInterval(period);
    const url = new URL("https://api.binance.com/api/v3/klines");
    url.searchParams.set("symbol", symbol.ticker);
    url.searchParams.set("interval", interval);
    url.searchParams.set("endTime", String(to));
    url.searchParams.set("limit", "1000");

    const res = await fetch(url.toString());
    if (!res.ok) return [];

    const data: unknown[][] = await res.json();
    return data.map((k) => ({
      timestamp: k[0] as number,
      open: parseFloat(k[1] as string),
      high: parseFloat(k[2] as string),
      low: parseFloat(k[3] as string),
      close: parseFloat(k[4] as string),
      volume: parseFloat(k[5] as string),
      turnover: parseFloat(k[7] as string),
    }));
  },

  subscribe(symbol, period, callback) {
    const name = streamName(symbol, period);
    const stream = streams.get(name);
    if (stream && stream.socket.readyState <= WebSocket.OPEN) {
      stream.callbacks.add(callback);
      return;
    }
    // New stream, or its socket was dropped by the server: reopen it for
    // everyone still listening.
    const callbacks = stream?.callbacks ?? new Set<BarCallback>();
    callbacks.add(callback);
    streams.set(name, { socket: openStream(name, callbacks), callbacks });
  },

  unsubscribe(symbol, period, callback) {
    const name = streamName(symbol, period);
    const stream = streams.get(name);
    if (!stream) return;

    if (callback) stream.callbacks.delete(callback);
    else stream.callbacks.clear();
    if (stream.callbacks.size > 0) return;

    stream.socket.close();
    streams.delete(name);
  },
};

export const defaultSymbol = SYMBOLS[0];
