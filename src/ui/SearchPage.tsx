// Search: paste any error output and see what an agent would be told, ranked by how well it matches.
import { type FormEvent, useEffect, useState } from "react";
import { type SearchData, api } from "./api.js";
import { Markdown } from "./markdown.js";
import { Chips, Empty, Link, Notice, PageHead, Pill, ScopeTag, asMessage, entryRoute, useNav } from "./parts.js";

export function SearchPage({ text: initial }: { text: string }) {
  const nav = useNav();
  const [text, setText] = useState(initial);
  const [includeProposed, setIncludeProposed] = useState(false);
  const [result, setResult] = useState<SearchData>();
  const [asked, setAsked] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function run(t: string, proposed = includeProposed) {
    if (!t.trim()) {
      setResult(undefined);
      setAsked("");
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      setResult(await api.search(t, proposed, nav.scope));
      setAsked(t);
    } catch (e) {
      setError(asMessage(e));
    } finally {
      setBusy(false);
    }
  }

  // a search typed in the top bar (or a link) arrives as `initial`
  useEffect(() => {
    setText(initial);
    void run(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial, nav.scope]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    // Long pastes stay out of the address bar (and history); short ones can be shared and go back.
    if (text.trim() !== initial.trim() && text.length <= 2000) nav.go({ name: "search", text: text.trim() });
    else void run(text);
  };

  return (
    <div className="page wide">
      <PageHead title="Search" sub="Paste an error exactly as it appeared. dejafix reads it the way it does for an agent, without logging a lookup." />
      <form className="form search-form" onSubmit={submit}>
        <label className="field">
          <span className="field-label">Paste any error output</span>
          <textarea
            className="mono"
            rows={6}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) submit(e);
            }}
            placeholder="Error: listen EADDRINUSE: address already in use :::3000"
          />
        </label>
        <div className="form-actions">
          <button type="submit" className="btn" disabled={busy || !text.trim()}>{busy ? "Searching…" : "Search"}</button>
          <label className="check">
            <input
              type="checkbox"
              checked={includeProposed}
              onChange={(e) => {
                setIncludeProposed(e.target.checked);
                if (asked) void run(asked, e.target.checked);
              }}
            />
            Include proposed
          </label>
          <span className="hint">Ctrl+Enter searches.</span>
        </div>
      </form>

      {error && <Notice kind="bad">{error}</Notice>}

      {result && (
        <div className="search-grid">
          <section className="section">
            <h2>{result.matches.length === 0 ? "No match" : `${result.matches.length} ${result.matches.length === 1 ? "match" : "matches"}`}</h2>
            {result.matches.length === 0 ? (
              <Empty
                title="Nothing in the runbook matches this"
                action={<button type="button" className="btn" onClick={() => nav.go({ name: "add", symptom: result.lines[0] ?? asked.split("\n")[0] ?? "" })}>Add a fix for it</button>}
              >
                An agent would be told there is no known fix.
              </Empty>
            ) : (
              <div className="scroll-box capped" tabIndex={0}>
              <ul className="results">
                {result.matches.map((m) => {
                  const pct = Math.round(m.score * 100);
                  return (
                    <li key={`${m.entry.scope}:${m.entry.id}`} className="result-card">
                      <div className="result-head">
                        <Link to={entryRoute(m.entry)} className="result-title">{m.entry.title}</Link>
                        <Pill status={m.entry.status} />
                        <ScopeTag scope={m.entry.scope} />
                      </div>
                      <div className="score" role="img" aria-label={`Match score ${pct} out of 100`}>
                        <span className="score-bar"><i style={{ width: `${pct}%` }} /></span>
                        <span className="score-n">{pct}</span>
                      </div>
                      <p className="matched"><span className="quiet">Matched </span><code>{m.matched}</code></p>
                      <Chips items={m.entry.tags} />
                      <div className="entry-text compact">
                        <section><h3>Cause</h3><Markdown text={m.entry.cause} /></section>
                        <section><h3>Fix</h3><Markdown text={m.entry.fix} /></section>
                      </div>
                    </li>
                  );
                })}
              </ul>
              </div>
            )}
          </section>

          <aside className="section">
            <h2>What the agent sees</h2>
            <pre className="agent-text">{result.agentText}</pre>
            <details className="how-read">
              <summary>How it was read</summary>
              <h3>Normalized query</h3>
              <pre className="agent-text small">{result.normalized || "(empty)"}</pre>
              <h3>Error lines picked</h3>
              {result.lines.length === 0 ? <p className="quiet">None: the whole text was used.</p> : <pre className="agent-text small">{result.lines.join("\n")}</pre>}
            </details>
          </aside>
        </div>
      )}
    </div>
  );
}
