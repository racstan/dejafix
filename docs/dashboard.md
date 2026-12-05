# The dashboard

`dejafix dashboard` opens a page on your own computer where you look after the runbook: check the fixes
agents found, search for an error, edit or retire old fixes, and add your own.

```
dejafix dashboard            # opens http://localhost:4660/
dejafix dashboard --no-open  # just print the address
dejafix dashboard --global   # start on the global runbook
```

It only listens on `localhost`. Nothing is sent anywhere, and the page uses no outside fonts or scripts.

## The top bar

- **Project / Global / Both** picks which runbook you are looking at. A scope that has no folder yet is greyed
  out: run `dejafix init` (project) or `dejafix init --global` to create it.
- **Paste an error...** searches. Press Enter and you land on the Search page with the text filled in.
- The **dot** is green while the page is live and red if it lost touch with dejafix.
- The **theme button** goes System, Light, Dark and remembers your choice.
- The **☰ button** at the left of the top bar (or the `[` key) hides and shows the sidebar and remembers it; on a phone it opens the sidebar as a drawer.

![Home with the sidebar folded away](media/sidebar-collapsed.png)

![The dashboard on a phone: Home, the menu drawer and the review queue](media/mobile.png)

## The pages

**Home** shows how many fixes are approved, waiting for review and stale (click a card to open that page),
the most used fixes, recent lookups, the problems seen most often this week, and the lookups that found
nothing. Next to each gap is an **Add a fix** button that starts the form with that error filled in.

![Home: counts, most-used fixes and recent lookups](media/home.png)

**Review queue** is the main page. Every fix an agent proposed shows as a card: what it was found for (the
symptoms), the fix, the cause, and any look-alike entries. Then:

- **Approve** puts it in the runbook; agents get it from now on.
- **Edit** opens the form right on the card. If a secret was found it is replaced and you are told; if the text
  cannot be saved safely you see why.
- **Reject** asks once, then keeps the fix as *retired* (never shown to agents).
- **Merge into that one** (under Similar entries) adds this fix's symptoms to an existing entry and retires this one.

Keys on the highlighted card: `a` approve, `e` edit, `r` reject (press `r` again to confirm), `Esc` cancel.
After an action the card slides away and the next one is highlighted.

![Review queue: approving a fix, then merging a near-duplicate into the existing entry](media/review.gif)

**Search** works like an agent's lookup, without being logged. Paste any error output; results are ranked with
a score from 0 to 100 and show which symptom matched. *What the agent sees* is the exact text an agent would be
given. *How it was read* shows how the text was cleaned up and which lines were picked. Tick **Include
proposed** to see fixes still waiting for review.

![Search: pasted error output, the ranked match and what the agent sees](media/search.png)

**All fixes** lists everything, with tabs for Approved, Waiting, Retired and All, and a filter box.

**A fix** (click any title) shows the symptoms, fix, cause and notes, who found it, how often it was used and
whether each use worked. From there you can edit it, approve it, send it back to review or retire it. Similar
entries have a **Merge into this one** button. A retired entry that was merged links to the one it went into.

![An entry with its fix, use history and similar entries to merge](media/entry.png)

**Add a fix** is a form for people: title, symptoms (one per line), cause, fix, notes, tags, project or
global, and *Approve right away* (untick it to send the fix to the review queue). If a similar fix already
exists you see it first and can open it or **Save anyway**. If the text looks like it holds a secret, nothing is
saved and you are told why.

![Adding a fix in the form, then editing it on its page](media/add-edit.gif)

**Stale** lists approved fixes that nobody used for 90 days, or that were found on a different major version of a
tool than the one installed. **Keep** opens the fix so you can check it; **Retire** takes it out of use.

![Stale fixes with Keep and Retire](media/stale.png)

## Several projects

One dashboard shows every project that has a `.dejafix` folder on this computer. The selected project is in the
address as `?project=<id>` (left out for the default one, the project `dejafix dashboard` was started in), so
links, reloads and back/forward keep it. `dejafix dashboard` run in another project opens the running
dashboard on that project.

- The top bar shows the project's name next to the logo; click it to switch (Escape or a click outside closes the list).
- The sidebar lists the projects below the pages, each with a letter tile and the number of fixes waiting for
  review. Clicking one keeps the page you are on (a fix goes to Home, since it belongs to one project).
- **All projects** (`/projects`) has a card per project (path, counts, Open, Review N) and one for the Global
  runbook. "Remove from list" only hides the project from the dashboard; its `.dejafix` folder is not touched.
  It comes back when `dejafix init` or `dejafix dashboard` is run there.
- The Project / Global / Both switch works inside the selected project. Live updates refresh the page only
  for the selected project or the global runbook; the project counts refresh on any change.

![All projects, opening one, switching from the top bar, folding the sidebar and going dark](media/projects.gif)

## Live updates

The page watches the runbook folders. When an agent proposes a fix, or you run a command in a terminal, the
page refreshes by itself. While the tab is hidden it stops listening, and catches up when you come back.

## Safety

- The server accepts connections from this computer only, and checks the `Host` header.
- Every change needs a token that only the page dejafix served knows, so other websites cannot make changes.
- Everything saved goes through the same secret scanning and duplicate checks as the CLI and agents.
- Entries are shown as plain text with a small safe Markdown subset; nothing in an entry can run code.

## Dark mode

![The dashboard in dark mode](media/dark-home.png)

## Trying it with sample data

```
npm run build
node scripts/make-sample.mjs /tmp/dejafix-sample
cd /tmp/dejafix-sample
DEJAFIX_HOME=/tmp/dejafix-sample/global-home node <repo>/dist/cli.js dashboard --no-open --port 4895
```
