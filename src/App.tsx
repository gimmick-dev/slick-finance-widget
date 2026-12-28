import { ControlWindow } from "./components/ControlWindow";
import { WidgetView } from "./components/WidgetView";
import "./App.css";

function App() {
  const params = new URLSearchParams(window.location.search);
  const isWidget = params.get("widget") === "1";

  if (isWidget) {
    const symbol = params.get("symbol") ?? "VWRP.L";
    return <WidgetView symbol={symbol} />;
  }

  return <ControlWindow />;
}

export default App;
