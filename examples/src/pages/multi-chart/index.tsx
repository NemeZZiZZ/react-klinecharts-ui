import {
  KlinechartsUIProvider,
  WorkspaceProvider,
  useChartSync,
  useKlinechartsUITheme,
  orderLine,
} from "react-klinecharts-ui";
import { binanceDatafeed } from "../../datafeed";
import { ChartView } from "../../components/ChartView";
import { useSyncTheme } from "../../hooks/use-sync-theme";

const PERIOD = { span: 1, type: "minute", label: "1m" } as const;

const CELLS = [
  { ticker: "BTCUSDT", pricePrecision: 2, volumePrecision: 5 },
  { ticker: "ETHUSDT", pricePrecision: 2, volumePrecision: 4 },
  { ticker: "SOLUSDT", pricePrecision: 2, volumePrecision: 2 },
  { ticker: "BNBUSDT", pricePrecision: 2, volumePrecision: 3 },
].map((symbol) => ({ id: symbol.ticker, symbol, period: PERIOD }));

/** Inner component that syncs the document theme from the first provider. */
function ThemeSync() {
  const { theme } = useKlinechartsUITheme();
  useSyncTheme(theme);
  return null;
}

/** A single chart cell with a symbol label, linked to its siblings. */
function ChartCell({ cellId }: { cellId: string }) {
  useChartSync({ cellId });
  return (
    <div className="relative border border-border overflow-hidden">
      <span className="absolute top-2 left-3 z-10 text-xs font-mono text-muted-foreground select-none">
        {cellId}
      </span>
      <ChartView className="absolute inset-0" />
    </div>
  );
}

export default function MultiChartExample() {
  return (
    <WorkspaceProvider defaultCells={CELLS}>
      <div className="grid grid-cols-2 grid-rows-2 h-svh bg-background">
        {CELLS.map((cell, index) => (
          <KlinechartsUIProvider
            key={cell.id}
            datafeed={binanceDatafeed}
            defaultSymbol={cell.symbol}
            defaultPeriod={cell.period}
            defaultTheme="dark"
            overlays={[orderLine]}
          >
            {/* Sync document theme class from the first chart only */}
            {index === 0 && <ThemeSync />}
            <ChartCell cellId={cell.id} />
          </KlinechartsUIProvider>
        ))}
      </div>
    </WorkspaceProvider>
  );
}
