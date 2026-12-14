import type { PluginClientContext } from "@getpaseo/plugin/client";
import { HISTORY_SCREEN, HistoryItem, HistoryScreen } from "./client/history.tsx";

export default function contribute(client: PluginClientContext) {
  const removeScreen = client.addScreen({ id: HISTORY_SCREEN, title: "History", Component: HistoryScreen });
  const removeItem = client.addSidebarHeaderItem({ id: HISTORY_SCREEN, title: "History", Component: HistoryItem });
  return () => {
    void removeItem();
    void removeScreen();
  };
}
