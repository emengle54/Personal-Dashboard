import { useMemo, useState } from "react";
import { ArrowUpRight, Globe, History, Search } from "lucide-react";
import { launchCatalog, catalogCategories, searchEngines } from "../../services/launcher/launchCatalog";
import { LaunchIcon } from "../shared/iconMap";
import type { LaunchHistoryEntry, LaunchResult, LaunchTarget } from "../../types";

interface LauncherViewProps {
  recentLaunches: LaunchHistoryEntry[];
  isDesktopRuntime: boolean;
  onLaunch: (target: LaunchTarget) => Promise<LaunchResult | void> | void;
  onOpenUrl: (url: string) => Promise<LaunchResult | void> | void;
  onWebSearch: (engineId: string, query: string) => Promise<LaunchResult | void> | void;
}

export function LauncherView({
  recentLaunches,
  isDesktopRuntime,
  onLaunch,
  onOpenUrl,
  onWebSearch
}: LauncherViewProps) {
  const [urlValue, setUrlValue] = useState("");
  const [searchValue, setSearchValue] = useState("");
  const [engineId, setEngineId] = useState(searchEngines[0].id);
  const categories = useMemo(() => catalogCategories(), []);

  return (
    <div className="view launcher-view">
      <header className="view-header">
        <div>
          <h1>Launcher</h1>
          <p>Open any app, site, or search from one place. Every launch is recorded in the audit log.</p>
        </div>
      </header>

      {!isDesktopRuntime && (
        <div className="callout callout-info">
          Browser preview: web links open in a new tab. Native apps launch only from the desktop app.
        </div>
      )}

      <div className="launcher-bars">
        <form
          className="launcher-bar"
          onSubmit={(event) => {
            event.preventDefault();
            if (urlValue.trim()) {
              void onOpenUrl(urlValue.trim());
              setUrlValue("");
            }
          }}
        >
          <Globe size={18} />
          <input
            type="text"
            value={urlValue}
            placeholder="Open a URL — e.g. github.com or https://claude.ai"
            onChange={(event) => setUrlValue(event.target.value)}
          />
          <button type="submit" className="primary-btn">
            Open <ArrowUpRight size={16} />
          </button>
        </form>

        <form
          className="launcher-bar"
          onSubmit={(event) => {
            event.preventDefault();
            if (searchValue.trim()) {
              void onWebSearch(engineId, searchValue.trim());
              setSearchValue("");
            }
          }}
        >
          <Search size={18} />
          <input
            type="text"
            value={searchValue}
            placeholder="Search the web…"
            onChange={(event) => setSearchValue(event.target.value)}
          />
          <select value={engineId} onChange={(event) => setEngineId(event.target.value)} aria-label="Search engine">
            {searchEngines.map((engine) => (
              <option key={engine.id} value={engine.id}>
                {engine.label}
              </option>
            ))}
          </select>
          <button type="submit" className="primary-btn">
            Search
          </button>
        </form>
      </div>

      {categories.map((category) => (
        <section key={category} className="launcher-section">
          <h2>{category}</h2>
          <div className="tile-grid">
            {launchCatalog
              .filter((item) => item.category === category)
              .map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="launch-tile"
                  title={item.description ?? item.label}
                  onClick={() => void onLaunch(item)}
                >
                  <span className="launch-tile-icon" style={{ background: item.accent ?? "#475569" }}>
                    <LaunchIcon name={item.icon} size={22} color="#fff" />
                  </span>
                  <span className="launch-tile-label">{item.label}</span>
                  {item.description && <span className="launch-tile-desc">{item.description}</span>}
                </button>
              ))}
          </div>
        </section>
      ))}

      {recentLaunches.length > 0 && (
        <section className="launcher-section">
          <h2>
            <History size={16} /> Recent
          </h2>
          <ul className="recent-launch-list">
            {recentLaunches.map((entry) => (
              <li key={entry.id}>
                <span className="recent-launch-label">{entry.label}</span>
                <span className="recent-launch-target">{entry.target}</span>
                <span className="recent-launch-time">{new Date(entry.launchedAt).toLocaleString()}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
