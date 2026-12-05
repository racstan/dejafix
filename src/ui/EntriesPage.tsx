// All fixes: filter by status and by text, open one.
import { useState } from "react";
import type { EntryStatus } from "../types.js";
import { api } from "./api.js";
import { ago } from "./format.js";
import { Empty, ErrorBox, Link, Loading, PageHead, Pill, ScopeTag, entryRoute, useNav } from "./parts.js";
import { useResource } from "./useResource.js";

type Tab = EntryStatus | "all";
const TABS: { key: Tab; label: string }[] = [
  { key: "approved", label: "Approved" },
  { key: "proposed", label: "Waiting" },
  { key: "retired", label: "Retired" },
  { key: "all", label: "All" },
];

export function EntriesPage() {
  const nav = useNav();
  const [tab, setTab] = useState<Tab>("approved");
  const [filter, setFilter] = useState("");
  const res = useResource(() => api.entries(nav.scope, tab === "all" ? undefined : tab, filter.trim() || undefined), `${nav.scope}:${tab}:${filter.trim()}`);
  const counts = nav.summary?.counts;
  const count = (k: Tab) => (!counts ? undefined : k === "all" ? counts.approved + counts.proposed + counts.retired : counts[k]);

  return (
    <div className="page wide">
      <PageHead title="All fixes" sub="Every problem the runbook knows about." actions={<Link to={{ name: "add", symptom: "" }} className="btn">Add a fix</Link>} />
      <div className="tabs" role="tablist" aria-label="Show fixes that are">
        {TABS.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}>
            {t.label} {count(t.key) !== undefined && <span className="n">{count(t.key)}</span>}
          </button>
        ))}
      </div>
      <div className="filter-row">
        <label className="visually-hidden" htmlFor="entry-filter">Filter fixes</label>
        <input id="entry-filter" type="search" placeholder="Filter by title, symptom or tag" value={filter} onChange={(e) => setFilter(e.target.value)} />
      </div>

      <div className="tab-body">
        {res.error ? (
          <ErrorBox message={res.error} retry={res.reload} />
        ) : !res.data ? (
          <Loading />
        ) : res.data.entries.length === 0 ? (
          <Empty title={filter.trim() ? "No fix matches that" : tab === "all" ? "No fixes yet" : "Nothing here"}>
            {filter.trim() ? "Try fewer words, or clear the filter." : "Add one by hand, or let agents propose them."}
          </Empty>
        ) : (
          <div className="scroll-box capped" tabIndex={0}>
          <ul className="list">
            {res.data.entries.map((e) => (
              <li key={`${e.scope}:${e.id}`}>
                <Link to={entryRoute(e)} className="list-row">
                  <span className="t">{e.title}</span>
                  <span className="end">{e.use_count} {e.use_count === 1 ? "use" : "uses"}</span>
                  <span className="sub">
                    {tab === "all" || tab === "retired" || tab === "proposed" ? <Pill status={e.status} /> : null} <ScopeTag scope={e.scope} /> {e.symptoms[0] ?? ""}
                    {e.last_used ? ` · used ${ago(e.last_used)}` : ""}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          </div>
        )}
      </div>
    </div>
  );
}
