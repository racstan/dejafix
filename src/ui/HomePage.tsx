// Home: how the runbook is doing, what agents looked up, and what they could not find.
import { ago } from "./format.js";
import { Icon } from "./Icon.js";
import { Empty, Link, Loading, PageHead, entryRoute, useNav } from "./parts.js";

export function HomePage() {
  const { summary, go, selected } = useNav();
  if (!summary) return <Loading what="Reading the runbook" />;
  const { counts } = summary;
  const cards = [
    { label: "Approved", n: counts.approved, sub: "fixes agents can use", to: { name: "entries" } as const, cls: "done" },
    { label: "Waiting for review", n: counts.proposed, sub: "found by agents, to check", to: { name: "review" } as const, cls: counts.proposed > 0 ? "you" : "" },
    { label: "Stale", n: counts.stale, sub: "old or for another version", to: { name: "stale" } as const, cls: "" },
  ];

  return (
    <div className="page wide">
      <PageHead title={selected ? `Home · ${selected.name}` : "Home"} sub="Known problems and their fixes, kept by your team." />

      {summary.problems.length > 0 && (
        <div className="notice warn" role="alert">
          <Icon name="warning" />
          <div>
            {summary.problems.length === 1 ? "One file" : `${summary.problems.length} files`} could not be read: <span className="path">{summary.problems[0]!.file}</span> ({summary.problems[0]!.error})
          </div>
        </div>
      )}

      <div className="count-grid">
        {cards.map((c) => (
          <Link key={c.label} to={c.to} className={`count-card ${c.cls}`}>
            <span className="count-n">{c.n}</span>
            <span className="count-label">{c.label}</span>
            <span className="count-sub">{c.sub}</span>
          </Link>
        ))}
      </div>

      <div className="home-grid">
        <section className="section panel tall">
          <h2>Most used fixes</h2>
          {summary.mostUsed.length === 0 ? (
            <Empty title="No fix used yet">When an agent uses a fix, it shows up here.</Empty>
          ) : (
            <div className="scroll-box" tabIndex={0}>
            <ul className="list">
              {summary.mostUsed.map((e) => (
                <li key={`${e.scope}:${e.id}`}>
                  <Link to={entryRoute(e)} className="list-row">
                    <span className="t">{e.title}</span>
                    <span className="end">{e.use_count} {e.use_count === 1 ? "use" : "uses"}</span>
                    <span className="sub">last used {ago(e.last_used)}</span>
                  </Link>
                </li>
              ))}
            </ul>
            </div>
          )}
        </section>

        <section className="section panel tall">
          <h2>Recent lookups</h2>
          {summary.recentLookups.length === 0 ? (
            <Empty title="No lookups yet">Agents ask here when they hit an error.</Empty>
          ) : (
            <div className="scroll-box" tabIndex={0}>
            <ul className="list">
              {summary.recentLookups.map((l, i) => (
                <li key={`${l.at}-${i}`} className="lookup-row">
                  <div className="lookup-q">{l.query}</div>
                  <div className="sub">
                    {l.via} · {ago(l.at)} ·{" "}
                    {l.titles.length === 0 ? <span className="none">no match</span> : l.titles.join(", ")}
                  </div>
                </li>
              ))}
            </ul>
            </div>
          )}
        </section>

        <section className="section panel short">
          <h2>Problems seen most often this week</h2>
          {summary.topProblems.length === 0 ? (
            <Empty title="Quiet week">Nothing has been looked up in the last 7 days.</Empty>
          ) : (
            <div className="scroll-box" tabIndex={0}>
            <ul className="list">
              {summary.topProblems.map((p) => (
                <li key={p.query} className="lookup-row">
                  <div className="lookup-q">{p.query}</div>
                  <div className="sub">
                    {p.count}× ·{" "}
                    {p.results.length === 0 ? <span className="none">no fix answered it</span> : p.results.map((r) => r.title).join(", ")}
                  </div>
                </li>
              ))}
            </ul>
            </div>
          )}
        </section>

        <section className="section panel short">
          <h2>Lookups with no answer this week</h2>
          {summary.unmatched.length === 0 ? (
            <Empty title="No gaps">Every lookup this week found a fix.</Empty>
          ) : (
            <div className="scroll-box" tabIndex={0}>
            <ul className="list">
              {summary.unmatched.map((g) => (
                <li key={g.query} className="lookup-row with-button">
                  <div>
                    <div className="lookup-q">{g.query}</div>
                    <div className="sub">asked {g.count}× and nothing matched. Worth writing a fix?</div>
                  </div>
                  <button type="button" className="btn ghost small" onClick={() => go({ name: "add", symptom: g.query })}>
                    <Icon name="plus" size={14} /> Add a fix
                  </button>
                </li>
              ))}
            </ul>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
