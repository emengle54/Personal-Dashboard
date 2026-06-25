import { confirm as tauriConfirm } from "@tauri-apps/plugin-dialog";
import { isRunningInTauri } from "./tauriClient";

/**
 * Reliable confirmation prompt. In the Tauri desktop app, the browser's
 * `window.confirm()` is suppressed by WebView2 and silently returns false, so
 * we use the native Tauri dialog there. The browser preview keeps window.confirm.
 */
export async function confirmAction(message: string, title = "Confirm"): Promise<boolean> {
  if (isRunningInTauri()) {
    try {
      return await tauriConfirm(message, { title, kind: "warning" });
    } catch {
      return false;
    }
  }
  return window.confirm(message);
}
