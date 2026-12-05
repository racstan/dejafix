// All projects: one card per registered project (and the global runbook), to open, review or take off the list.
import { useState } from "react";
import { type Counts, type ProjectInfo, api } from "./api.js";
import { Confirm, Empty, Loading, Notice, PageHead, asMessage, useNav } from "./parts.js";
import { formatPath } from "./route.js";
import { Icon } from "./Icon.js";

export function ProjectsPage() {
  const nav = useNav();
  const { projects } = nav;
  if (!projects) return <Loading what="Reading the projects" />;
  const list = projects.projects;
  return (
    <div className="page wide">
      <PageHead title="All projects" sub="Every project with a runbook on this computer, and the global runbook they share." />
      {list.length === 0 ? (
        <Empty title="No project yet">
          Run <code>npx dejafix init</code> in a project and it shows up here.
        </Empty>
      ) : (
        <div className="project-grid">
          {list.map((p) => <ProjectCard key={p.id} project={p} />)}
        </div>
      )}
      <section className="section">
        <h2>Shared by every project</h2>
        <div className="project-grid">
          <GlobalCard root={projects.global.root} counts={projects.global.counts} />
        </div>
      </section>
    </div>
  );
}

function CountLine({ counts }: { counts: Counts }) {
  return (
    <p className="c counts">
      <span><b>{counts.approved}</b> approved</span>
      <span className={counts.proposed > 0 ? "you" : ""}><b>{counts.proposed}</b> waiting for review</span>
      <span><b>{counts.stale}</b> stale</span>
    </p>
  );
}

function ProjectCard({ project: p }: { project: ProjectInfo }) {
  const nav = useNav();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const open = (to: "home" | "review") => (e: React.MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    nav.go({ name: to }, { project: p.id });
  };
  const remove = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await api.removeProject(p.id);
      setAsking(false);
      nav.refreshProjects();
      // the page may have been showing it: fall back to the default project
      if (nav.project === p.id) nav.go({ name: "projects" }, { project: "", replace: true });
    } catch (e) {
      setError(asMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <article className="project-card" aria-label={p.name}>
      <h3 className="t">{p.name}</h3>
      <div className="path" title={p.root}>{p.root}</div>
      <CountLine counts={p.counts} />
      <div className="card-actions">
        <a className="btn small" href={formatPath({ name: "home" }, "all", p.id)} onClick={open("home")}>Open</a>
        {p.counts.proposed > 0 && (
          <a className="btn ghost small" href={formatPath({ name: "review" }, "all", p.id)} onClick={open("review")}>Review {p.counts.proposed}</a>
        )}
        {!asking && (
          <button type="button" className="linkbtn card-remove" onClick={() => setAsking(true)}>Remove from list</button>
        )}
      </div>
      {asking && (
        <Confirm text={`Take ${p.name} off this list? Its .dejafix folder is not touched. It comes back when you run dejafix init or dejafix dashboard there.`}
          yes="Remove" busy={busy} onYes={() => void remove()} onNo={() => { setAsking(false); setError(undefined); }} />
      )}
      {error && <Notice kind="bad">{error}</Notice>}
    </article>
  );
}

function GlobalCard({ root, counts }: { root: string; counts: Counts }) {
  const nav = useNav();
  return (
    <article className="project-card" aria-label="Global runbook">
      <h3 className="t"><Icon name="folder" size={16} /> Global runbook</h3>
      <div className="path" title={root}>{root}</div>
      <CountLine counts={counts} />
      <div className="card-actions">
        <a className="btn small" href={formatPath({ name: "home" }, "global", nav.project)}
          onClick={(e) => { if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); nav.go({ name: "home" }, { scope: "global" }); }}>Open</a>
      </div>
    </article>
  );
}
