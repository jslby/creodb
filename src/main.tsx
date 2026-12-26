import { useState, useMemo, useRef, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { create } from "zustand";
import Papa from "papaparse";
import * as Dialog from "@radix-ui/react-dialog";
import {
  Database,
  ArrowDown,
  ArrowUp,
  Sun,
  Moon,
  Settings2,
  Upload,
  Download,
  Columns3,
  SlidersHorizontal,
  Search,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  X,
  Table2,
  CalendarDays,
  Wallet,
  Coins,
  Target,
  Percent,
  Users,
  FolderOpen,
} from "lucide-react";
import {
  type Fact,
  type Settings,
  type Row,
  type Metric,
  defaults,
  filters,
  periods,
  groupOptions,
  grouping,
  facebookMetrics,
  pct,
  report,
  sum,
  chosen,
} from "./model";
import { facts, prefs, save, download, cleanSettings } from "./data";
import { Filters, Select, Preferences, DataPanel } from "./panels";
import {
  getCoreRowModel,
  getSortedRowModel,
  getPaginationRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";
import "./style.css";
const useStore = create<{ s: Settings; data: Fact[]; error: string }>(() => ({
  s: defaults,
  data: [],
  error: "",
}));
// Bridge a reload that happens before IndexedDB commits the last UI change.
const pendingKey = "creodb-v2-pending";
function set(p: Partial<Settings>) {
  const s = { ...useStore.getState().s, ...p };
  useStore.setState({ s });
  try {
    sessionStorage.setItem(pendingKey, JSON.stringify(s));
  } catch {}
  save(s)
    .then(() => {
      if (useStore.getState().s === s) sessionStorage.removeItem(pendingKey);
    })
    .catch((e) =>
      useStore.setState({ error: "Could not save settings: " + e }),
    );
}
function App() {
  const { s, data, error } = useStore(),
    f = s.filters;
  const [modal, setModal] = useState(""),
    [page, setPage] = useState(0),
    [expanded, setExpanded] = useState(new Set<string>()),
    [msg, setMessage] = useState("");
  const anchor = useRef(""),
    drag = useRef(""),
    scroll = useRef<HTMLDivElement>(null);
  const patch = (v: Partial<typeof filters>) =>
    set({ filters: { ...f, ...v }, selected: [] });
  useEffect(() => {
    setPage(0);
    setExpanded(new Set());
    anchor.current = "";
  }, [f, data, s.size]);
  useEffect(() => {
    scroll.current?.scrollTo(0, 0);
  }, [page, f, s.sort]);
  useEffect(() => {
    document.documentElement.dataset.theme = s.dark ? "dark" : "light";
  }, [s.dark]);
  useEffect(() => {
    if (msg) {
      const t = setTimeout(() => setMessage(""), 3500);
      return () => clearTimeout(t);
    }
  }, [msg]);
  const [names, accounts] = useMemo(
    () =>
      ["name", "account"].map((k) =>
        [...new Set(data.map((r) => r[k as "name"]).filter(Boolean))].sort(),
      ),
    [data],
  );
  const rows = useMemo(() => report(data, f, s.tags), [data, f, s.tags]);
  const ids = useMemo(() => new Set(s.selected), [s.selected]);
  const picked = useMemo(() => chosen(rows, ids), [rows, ids]),
    all = useMemo(() => sum(rows), [rows]),
    total = picked.length
      ? { ...sum(picked), facebookOnly: picked.some((r) => r.facebookOnly) }
      : all;
  const cols = useMemo<ColumnDef<Row>[]>(
    () =>
      s.order
        .filter((k) => !s.hidden.includes(k))
        .map((k) => ({
          id: k,
          accessorFn: (r) => r[k as keyof Row],
          sortingFn: "basic",
          sortUndefined: "last",
        })),
    [s.order, s.hidden],
  );
  const table = useReactTable({
    columns: cols,
    data: rows,
    getRowId: (r) => r.id,
    state: {
      sorting: s.sort,
      pagination: { pageIndex: page, pageSize: s.size },
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    autoResetPageIndex: false,
  });
  const sorted = table.getSortedRowModel().rows;
  function flatten(r: Row): Row[] {
    return expanded.has(r.id) && r.children
      ? [r, ...r.children.flatMap(flatten)]
      : [r];
  }
  const visible = table
    .getRowModel()
    .rows.flatMap(({ original }) => flatten(original));
  const levels = grouping(f);
  const fields = cols.map((c) => c.id!) as ("name" | Metric)[];
  const title = (k: (typeof fields)[number]) =>
    k === "name"
      ? f.group === "Creative"
        ? s.nameLabel
        : f.group
      : s.labels[k];
  const width = (k: string) =>
    s.widths[k] || (k === "name" ? 214 + 24 * (levels.length - 1) : 104);
  const num = useMemo(
    () =>
      [0, s.digits].map(
        (d) =>
          new Intl.NumberFormat("en-US", {
            useGrouping: s.separator,
            minimumFractionDigits: d,
            maximumFractionDigits: d,
          }),
      ),
    [s.digits, s.separator],
  );
  function format(
    r: ReturnType<typeof sum> & { facebookOnly?: boolean },
    k: Metric,
  ) {
    const v = r[k];
    if (
      v === undefined ||
      ((r.facebookOnly ||
        f.accounts.length ||
        f.group === "Facebook account") &&
        !facebookMetrics.includes(k))
    )
      return "—";
    return (
      num[+!["installs", "regs", "deps"].includes(k)].format(v) +
      (pct(k) ? "%" : "")
    );
  }
  function color(r: Row, k: Metric) {
    const t = s.thresholds[k],
      v = r[k];
    if (!t || v === undefined || format(r, k) === "—") return "";
    return (t[2] ? ["good", "mid", "bad"] : ["bad", "mid", "good"])[
      v < t[0] ? 0 : v < t[1] ? 1 : 2
    ];
  }
  const values = (r: Row) =>
    fields.map((k) => (k === "name" ? r.name : format(r, k)));
  function exportCSV() {
    const line = (r: Row) =>
      fields.map((k) =>
        k === "name" ? r.name : format(r, k) === "—" ? "" : r[k],
      );
    download(
      "creative-report.csv",
      "\ufeff" +
        Papa.unparse(
          [
            fields.map(title),
            ...sorted.map((r) => line(r.original)),
            line({
              ...all,
              name: "Total",
              id: "",
              depth: 0,
              facebookOnly: false,
            }),
          ],
          { escapeFormulae: true },
        ),
    );
  }
  useEffect(() => {
    function copy(e: ClipboardEvent) {
      if (
        modal ||
        window.getSelection()?.toString() ||
        e.target instanceof HTMLInputElement ||
        !picked.length
      )
        return;
      e.preventDefault();
      e.clipboardData?.setData(
        "text/plain",
        picked.map((r) => values(r).join("\t")).join("\n"),
      );
    }
    document.addEventListener("copy", copy);
    return () => document.removeEventListener("copy", copy);
  });
  function select(r: Row, shift: boolean) {
    const next = new Set(ids),
      a = visible.findIndex((x) => x.id === anchor.current),
      b = visible.indexOf(r);
    if (shift && a >= 0)
      for (const item of visible.slice(Math.min(a, b), Math.max(a, b) + 1))
        next.add(item.id);
    else {
      if (next.has(r.id)) next.delete(r.id);
      else next.add(r.id);
      anchor.current = r.id;
    }
    set({ selected: [...next] });
  }
  const props = { s, set, close: () => setModal("") };
  const count =
    f.rules.length +
    f.tags.length +
    f.include.length +
    f.exclude.length +
    f.accounts.length;
  const pages = Math.max(1, table.getPageCount());
  return (
    <main>
      <header>
        <div className="brand">
          <i>
            <Table2 />
          </i>
          CreoDB
        </div>
        <div className="grow" />
        <button title="Backup & data" onClick={() => setModal("Backup")}>
          <Database />
          <span>Data</span>
        </button>
        <button title="Settings" onClick={() => setModal("Settings")}>
          <Settings2 />
        </button>
        <button title="Toggle theme" onClick={() => set({ dark: !s.dark })}>
          {s.dark ? <Sun /> : <Moon />}
        </button>
        <button className="primary" onClick={() => setModal("Import")}>
          <Upload /> Import
        </button>
      </header>
      <section className="workspace">
        <div className="heading">
          <h1>Creative report</h1>
          <div className="grow" />
          <div className="period">
            <CalendarDays />
            <Select
              items={periods}
              value={f.period}
              change={(period) => patch({ period })}
            />
          </div>
          {f.period === "Custom" &&
            (["start", "end"] as const).map((k) => (
              <input
                key={k}
                type="date"
                aria-label={k}
                value={f[k]}
                onChange={(e) => patch({ [k]: e.target.value })}
              />
            ))}
        </div>
        <div className="cards">
          {(["spend", "revenue", "installs", "deps", "roas"] as const).map(
            (k, i) => {
              const Icon = [Wallet, Coins, Users, Target, Percent][i];
              return (
                <article key={k}>
                  <div>
                    <Icon />
                    {s.labels[k]}
                  </div>
                  <strong>
                    {i < 2 && format(all, k) !== "—" ? "$" : ""}
                    {format(all, k)}
                  </strong>
                </article>
              );
            },
          )}
        </div>
        <section className="sheet">
          <nav>
            <label className="search">
              <Search />
              <input
                type="search"
                placeholder="Search creatives…"
                value={f.search}
                onChange={(e) => patch({ search: e.target.value })}
              />
            </label>
            <button onClick={() => setModal("Filters")}>
              <SlidersHorizontal /> Filters {count || ""}
            </button>
            <select
              aria-label="Presets"
              value=""
              onChange={(e) => patch(s.presets[e.target.value])}
            >
              <option value="" disabled>
                Presets
              </option>
              {Object.keys(s.presets).map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
            {(count > 0 || f.search || f.period !== "All time") && (
              <button title="Reset filters" onClick={() => patch(filters)}>
                <X />
              </button>
            )}
            <div className="grow" />
            <div className="group-controls" role="group" aria-label="Report grouping">
              {[0, 1, 2].map((i) => (
                <label key={i}>
                  Group {i + 1}
                  <select
                    aria-label={"Group " + (i + 1)}
                    disabled={i > levels.length}
                    value={levels[i] ?? "None"}
                    onChange={(e) => {
                      const value = e.target.value,
                        next = levels.slice(),
                        existing = levels.indexOf(value);
                      if (value === "None") next.splice(i);
                      else {
                        if (existing >= 0) next[existing] = levels[i];
                        next[i] = value;
                      }
                      const [group, ...nested] = next;
                      set({
                        filters: { ...f, group, nested },
                        selected: [],
                        sort:
                          group === f.group
                            ? s.sort
                            : group === "Day"
                              ? [{ id: "name", desc: true }]
                              : defaults.sort,
                      });
                    }}
                  >
                    {i > 0 && <option>None</option>}
                    {groupOptions
                      .filter((k) => levels[i] || !levels.includes(k))
                      .map((k) => (
                        <option key={k}>{k}</option>
                      ))}
                  </select>
                </label>
              ))}
            </div>
            <button title="Columns" onClick={() => setModal("Columns")}>
              <Columns3 />
              <span>Columns</span>
            </button>
            <button
              title="Export CSV"
              onClick={exportCSV}
              disabled={!rows.length}
            >
              <Download /> CSV
            </button>
          </nav>
          {f.period === "Custom" && f.start > f.end && (
            <small>End date must not precede start date.</small>
          )}
          <div className="gridbox" ref={scroll}>
            <table
              className={s.pin ? "pinned" : ""}
              style={{ width: fields.reduce((a, k) => a + width(k), 0) }}
            >
              <colgroup>
                {fields.map((k) => (
                  <col key={k} style={{ width: width(k) }} />
                ))}
              </colgroup>
              <thead>
                <tr>
                  {fields.map((k) => {
                    const sort = s.sort.find((x) => x.id === k);
                    return (
                      <th
                        key={k}
                        draggable={k !== "name"}
                        onDragStart={() => (drag.current = k)}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={() => {
                          if (k === "name" || !drag.current) return;
                          const order = s.order.slice();
                          order.splice(order.indexOf(drag.current), 1);
                          order.splice(s.order.indexOf(k), 0, drag.current);
                          set({ order });
                          drag.current = "";
                        }}
                      >
                        <button
                          title="Sort · Shift-click to combine"
                          onClick={(e) =>
                            set({
                              sort: [
                                ...(e.shiftKey
                                  ? s.sort.filter((x) => x.id !== k)
                                  : []),
                                { id: k, desc: sort ? !sort.desc : true },
                              ],
                            })
                          }
                        >
                          {title(k)}
                          {sort && (sort.desc ? <ArrowDown /> : <ArrowUp />)}
                          {sort && s.sort.length > 1
                            ? s.sort.indexOf(sort) + 1
                            : ""}
                        </button>
                        <b
                          onDragStart={(e) => e.preventDefault()}
                          onPointerDown={(e) => {
                            const el = e.currentTarget,
                              x = e.clientX,
                              w = width(k);
                            el.setPointerCapture(e.pointerId);
                            el.onpointermove = (ev) => {
                              const widths = {
                                ...s.widths,
                                [k]: Math.max(78, w + ev.clientX - x),
                              };
                              useStore.setState({ s: { ...s, widths } });
                            };
                            el.onlostpointercapture = () => {
                              el.onpointermove = null;
                              set({ widths: useStore.getState().s.widths });
                            };
                          }}
                        />
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => (
                  <tr
                    key={r.id}
                    className={
                      (ids.has(r.id) ? "selected " : "") +
                      (r.depth ? "child level-" + r.depth : "")
                    }
                    onClick={(e) => select(r, e.shiftKey)}
                  >
                    {fields.map((k) =>
                      k === "name" ? (
                        <td key={k} title={r.name}>
                          <div className="cell">
                            <input
                              aria-label={"Select " + r.name}
                              type="checkbox"
                              checked={ids.has(r.id)}
                              readOnly
                            />
                            {r.children && (
                              <button
                                aria-label={"Expand " + r.name}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const z = new Set(expanded);
                                  if (z.has(r.id)) z.delete(r.id);
                                  else z.add(r.id);
                                  setExpanded(z);
                                }}
                              >
                                {expanded.has(r.id) ? (
                                  <ChevronDown />
                                ) : (
                                  <ChevronRight />
                                )}
                              </button>
                            )}
                            <span>{r.name}</span>
                          </div>
                        </td>
                      ) : (
                        <td key={k} className={color(r, k)}>
                          {format(r, k)}
                        </td>
                      ),
                    )}
                  </tr>
                ))}
                <tr className="fill">
                  <td colSpan={fields.length} />
                </tr>
              </tbody>
              <tfoot>
                <tr>
                  {fields.map((k) => (
                    <td key={k}>
                      {k === "name" ? (
                        picked.length ? (
                          <button onClick={() => set({ selected: [] })}>
                            Selected · {picked.length} <X />
                          </button>
                        ) : (
                          "Total"
                        )
                      ) : (
                        format(total, k)
                      )}
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
            {!rows.length && (
              <div className="empty">
                <FolderOpen />
                <h2>{data.length ? "No matching rows" : "No reports yet"}</h2>
                <p>
                  {data.length
                    ? "Adjust the date range or filters."
                    : "Import Facebook XLSX and Keitaro CSV files to start."}
                </p>
                {data.length ? (
                  <button onClick={() => patch(filters)}>Reset filters</button>
                ) : (
                  <div className="line">
                    <button onClick={() => setModal("Backup")}>
                      Restore backup
                    </button>
                    <button
                      className="primary"
                      onClick={() => setModal("Import")}
                    >
                      <Upload />
                      Import files
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
          <div className="pager">
            <span>
              {rows.length ? page * s.size + 1 : 0}–
              {Math.min(rows.length, (page + 1) * s.size)} of {rows.length}
            </span>
            <div className="grow" />
            <span className="muted">Rows per page</span>
            <Select
              value={String(s.size)}
              items={["10", "25", "50", "100", "250"]}
              change={(size) => set({ size: +size })}
            />
            <button
              disabled={!page}
              aria-label="Previous"
              onClick={() => setPage(page - 1)}
            >
              <ChevronLeft />
            </button>
            {page + 1} / {pages}
            <button
              aria-label="Next"
              disabled={page + 1 >= pages}
              onClick={() => setPage(page + 1)}
            >
              <ChevronRight />
            </button>
          </div>
        </section>
      </section>
      {(msg || error) && <div className="toast">{error || msg}</div>}
      <Dialog.Root
        open={!!modal}
        onOpenChange={(open) => {
          if (!open) setModal("");
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="overlay" />
          <Dialog.Content className="modal" aria-describedby={undefined}>
            <div className="line">
              <Dialog.Title>
                {["Import", "Backup"].includes(modal) ? "Manage data" : modal}
              </Dialog.Title>
              <Dialog.Close aria-label="Close">
                <X />
              </Dialog.Close>
            </div>
            {modal === "Filters" ? (
              <Filters {...props} names={names} accounts={accounts} />
            ) : modal === "Settings" || modal === "Columns" ? (
              <Preferences
                {...props}
                columns={modal === "Columns"}
                names={names}
              />
            ) : (
              <DataPanel
                {...props}
                initial={modal}
                refresh={async (m) => {
                  useStore.setState({ data: await facts.toArray() });
                  set({ selected: [] });
                  setMessage(m);
                }}
              />
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </main>
  );
}
const root = createRoot(document.getElementById("root")!);
Promise.all([prefs.get("ui"), facts.toArray()])
  .then(async ([settings, data]) => {
    const pending = sessionStorage.getItem(pendingKey);
    const s = pending
      ? cleanSettings(JSON.parse(pending))
      : (settings?.value ?? defaults);
    if (pending) {
      await save(s);
      sessionStorage.removeItem(pendingKey);
    }
    useStore.setState({ s, data });
    root.render(<App />);
  })
  .catch((e) => root.render(<p>Storage unavailable: {String(e)}</p>));
