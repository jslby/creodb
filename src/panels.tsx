import { useState } from "react";
import { X, Plus, Trash2, ArrowUp, ArrowDown, FileUp } from "lucide-react";
import {
  accountLabel,
  defaults,
  keys,
  day,
  type Settings,
  type Metric,
  type Fact,
} from "./model";
import { facts, parse, commit, restore, backup } from "./data";
type Props = {
  s: Settings;
  set: (p: Partial<Settings>) => void;
  close: () => void;
};
const split = (v: string) =>
  v
    .split(/[,\n]/)
    .map((x) => x.trim())
    .filter(Boolean);
export function Select({
  value,
  items,
  change,
}: {
  value: string;
  items: string[];
  change: (v: string) => void;
}) {
  return (
    <select value={value} onChange={(e) => change(e.target.value)}>
      {items.map((v) => (
        <option key={v}>{v}</option>
      ))}
    </select>
  );
}
function Multi({
  label = (x) => x,
  title,
  list,
  values,
  change,
}: {
  label?: (value: string) => string;
  title: string;
  list: string[];
  values: string[];
  change: (v: string[]) => void;
}) {
  const [q, setQuery] = useState("");
  return (
    <details>
      <summary>
        {title} · {values.length}
      </summary>
      <input
        placeholder="Find…"
        value={q}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="choices">
        {[...new Set([...values, ...list])]
          .filter((x) => label(x).toLowerCase().includes(q.toLowerCase()))
          .slice(0, 200)
          .map((x) => (
            <label key={x}>
              <input
                type="checkbox"
                checked={values.includes(x)}
                onChange={() =>
                  change(
                    values.includes(x)
                      ? values.filter((y) => y !== x)
                      : [...values, x],
                  )
                }
              />
              {label(x)}
            </label>
          ))}
      </div>
      <button onClick={() => change([])}>Clear</button>
    </details>
  );
}
export function Filters({
  s,
  set,
  close,
  names,
  accounts,
}: Props & { names: string[]; accounts: string[] }) {
  const [f, setFilters] = useState(s.filters),
    [name, setName] = useState("");
  const [presets, setDraft] = useState(s.presets);
  return (
    <>
      <div className="line">
        <input
          placeholder="Preset name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button
          disabled={!name.trim()}
          onClick={() => {
            setDraft({ ...presets, [name.trim()]: f });
            setName("");
          }}
        >
          Save preset
        </button>
      </div>
      {Object.keys(presets).map((k) => (
        <div className="line" key={k}>
          <button onClick={() => setFilters(presets[k])}>{k}</button>
          <button
            aria-label="Delete preset"
            onClick={() => {
              const p = { ...presets };
              delete p[k];
              setDraft(p);
            }}
          >
            <Trash2 />
          </button>
        </div>
      ))}
      {(["include", "exclude", "accounts", "tags"] as const).map((k, i) => (
        <Multi
          label={k === "accounts" ? accountLabel : undefined}
          key={k}
          title={
            [
              "Include creatives",
              "Exclude creatives",
              "Facebook accounts",
              "Tags",
            ][i]
          }
          list={
            i < 2
              ? names
              : i === 2
                ? accounts
                : [...new Set(Object.values(s.tags).flat())]
          }
          values={f[k]}
          change={(v) => setFilters({ ...f, [k]: v })}
        />
      ))}
      {(f.accounts.length > 0 || f.group === "Facebook account") && (
        <small>
          Facebook only. Keitaro has no account IDs, so its metrics are
          unavailable.
        </small>
      )}
      <h3>Metric rules · match all</h3>
      {f.rules.map((r, i) => {
        const edit = (v: Partial<typeof r>) =>
          setFilters({
            ...f,
            rules: f.rules.map((a, j) => (j === i ? { ...a, ...v } : a)),
          });
        return (
          <div className="line" key={i}>
            <select
              value={r.key}
              onChange={(e) => edit({ key: e.target.value as Metric })}
            >
              {keys.map((k) => (
                <option value={k} key={k}>
                  {s.labels[k]}
                </option>
              ))}
            </select>
            <Select
              items={[">", ">=", "=", "<=", "<"]}
              value={r.op}
              change={(op) => edit({ op })}
            />
            <input
              type="number"
              value={r.value}
              onChange={(e) => edit({ value: +e.target.value })}
            />
            <button
              onClick={() =>
                setFilters({ ...f, rules: f.rules.filter((a) => a !== r) })
              }
            >
              <X />
            </button>
          </div>
        );
      })}
      <button
        onClick={() =>
          setFilters({
            ...f,
            rules: [...f.rules, { key: "spend", op: ">", value: 0 }],
          })
        }
      >
        <Plus /> Add rule
      </button>
      <footer>
        <button onClick={() => setFilters(defaults.filters)}>Reset</button>
        <button
          className="primary"
          onClick={() => {
            set({ presets, filters: f, selected: [] });
            close();
          }}
        >
          Apply & save
        </button>
      </footer>
    </>
  );
}
export function Preferences({
  s,
  set,
  close,
  columns,
  names,
}: Props & { columns: boolean; names: string[] }) {
  const [p, setDraft] = useState(s),
    [tab, setTab] = useState("Formatting"),
    [name, setName] = useState(names[0] || ""),
    [rates, setRates] = useState(
      Object.entries(s.rates)
        .map(([c, r]) => c + "=" + r)
        .join("\n"),
    );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const parsed: Record<string, number> = {};
        for (const pair of split(rates)) {
          const [code, v] = pair.toUpperCase().split("=");
          if (
            !/^[A-Z]{3}$/.test(code) ||
            code === "USD" ||
            !(+v > 0) ||
            !Number.isFinite(+v)
          )
            return alert("Use EUR=1.12, one per line");
          parsed[code] = +v;
        }
        if (Object.values(p.thresholds).some(([a, b]) => a > b))
          return alert("Low must not exceed high");
        set({ ...p, rates: parsed });
        close();
      }}
    >
      {columns ? (
        <>
          <label>
            <input
              type="checkbox"
              checked={p.pin}
              onChange={() => setDraft({ ...p, pin: !p.pin })}
            />{" "}
            Pin first column
          </label>
          {p.order.map((id, i) => {
            const k = id as Metric;
            return (
              <div className="line" key={id}>
                <input
                  type="checkbox"
                  disabled={!i}
                  checked={!p.hidden.includes(id)}
                  onChange={() =>
                    setDraft({
                      ...p,
                      hidden: p.hidden.includes(id)
                        ? p.hidden.filter((a) => a !== id)
                        : [...p.hidden, id],
                    })
                  }
                />
                <input
                  required
                  value={i ? p.labels[k] : p.nameLabel}
                  onChange={(e) =>
                    setDraft(
                      i
                        ? {
                            ...p,
                            labels: { ...p.labels, [id]: e.target.value },
                          }
                        : { ...p, nameLabel: e.target.value },
                    )
                  }
                />
                {[-1, 1].map((d) => (
                  <button
                    type="button"
                    key={d}
                    disabled={!i || i + d < 1 || i + d >= p.order.length}
                    onClick={() => {
                      const order = p.order.slice();
                      order.splice(i, 1);
                      order.splice(i + d, 0, id);
                      setDraft({ ...p, order });
                    }}
                  >
                    {d < 0 ? <ArrowUp /> : <ArrowDown />}
                  </button>
                ))}
              </div>
            );
          })}
          <button
            type="button"
            onClick={() =>
              setDraft({
                ...p,
                order: defaults.order,
                widths: {},
                labels: defaults.labels,
                nameLabel: "Creative",
                hidden: [],
                pin: true,
              })
            }
          >
            Reset columns
          </button>
        </>
      ) : (
        <>
          <Select
            items={["Formatting", "Colors", "Import", "Tags"]}
            value={tab}
            change={setTab}
          />
          {tab === "Formatting" && (
            <>
              <label>
                Decimal places{" "}
                <Select
                  items={["0", "1", "2", "3", "4", "5", "6"]}
                  value={String(p.digits)}
                  change={(v) => setDraft({ ...p, digits: +v })}
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={p.separator}
                  onChange={() => setDraft({ ...p, separator: !p.separator })}
                />{" "}
                Thousands separator
              </label>
            </>
          )}
          {tab === "Colors" && (
            <>
              <small>
                Enable metrics and set low / high thresholds. Reverse for costs.
              </small>
              {keys.map((k) => {
                const t = p.thresholds[k];
                return (
                  <div key={k} className="line">
                    <label>
                      <input
                        type="checkbox"
                        checked={!!t}
                        onChange={() => {
                          const thresholds = { ...p.thresholds };
                          if (t) delete thresholds[k];
                          else thresholds[k] = [0, 100, false];
                          setDraft({ ...p, thresholds });
                        }}
                      />
                      {p.labels[k]}
                    </label>
                    {t && (
                      <>
                        {[0, 1].map((i) => (
                          <input
                            key={i}
                            type="number"
                            step="any"
                            required
                            value={String(t[i])}
                            onChange={(e) => {
                              const a: [number, number, boolean] = [...t];
                              a[i as 0 | 1] = +e.target.value;
                              setDraft({
                                ...p,
                                thresholds: { ...p.thresholds, [k]: a },
                              });
                            }}
                          />
                        ))}
                        <label>
                          <input
                            type="checkbox"
                            checked={t[2]}
                            onChange={() =>
                              setDraft({
                                ...p,
                                thresholds: {
                                  ...p.thresholds,
                                  [k]: [t[0], t[1], !t[2]],
                                },
                              })
                            }
                          />
                          Reverse
                        </label>
                      </>
                    )}
                  </div>
                );
              })}
            </>
          )}
          {tab === "Import" && (
            <>
              <label>
                Matching records
                <Select
                  value={p.conflict}
                  items={["Ask", "Skip", "Replace"]}
                  change={(conflict) => setDraft({ ...p, conflict })}
                />
              </label>
              {(["prefixes", "ignored"] as const).map((k) => (
                <label key={k}>
                  {k === "ignored" ? "Ignored names" : "Remove prefixes"}
                  <textarea
                    rows={5}
                    defaultValue={p[k].join("\n")}
                    onChange={(e) =>
                      setDraft({
                        ...p,
                        [k]: split(e.target.value.toUpperCase()),
                      })
                    }
                  />
                </label>
              ))}
              <label>
                USD rate overrides · blank for live rates
                <textarea
                  value={rates}
                  placeholder="EUR=1.12"
                  onChange={(e) => setRates(e.target.value)}
                />
              </label>
            </>
          )}
          {tab === "Tags" && (
            <>
              <input
                list="creativeNames"
                value={name}
                onChange={(e) => setName(e.target.value.toUpperCase())}
              />
              <datalist id="creativeNames">
                {names.map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </datalist>
              <textarea
                key={name}
                placeholder="Comma-separated tags"
                defaultValue={p.tags[name]?.join(", ")}
                onChange={(e) =>
                  setDraft({
                    ...p,
                    tags: { ...p.tags, [name]: split(e.target.value) },
                  })
                }
              />
            </>
          )}
          <button type="button" onClick={() => backup(s, true)}>
            Export saved settings & presets
          </button>
        </>
      )}
      <footer>
        <button className="primary">Save changes</button>
      </footer>
    </form>
  );
}
export function DataPanel({
  s,
  close,
  initial,
  refresh,
}: Props & {
  initial: string;
  refresh: (msg: string) => Promise<void>;
}) {
  const [tab, setTab] = useState(initial),
    [files, setFiles] = useState<File[]>([]),
    [pending, setPending] = useState<Fact[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [start, setStart] = useState(day()),
    [end, setEnd] = useState(day());
  async function run(mode = s.conflict) {
    setBusy(true);
    setError("");
    try {
      if (tab === "Backup") {
        if (!files[0]) throw Error("Choose a JSON backup");
        if (await restore(files[0])) location.reload();
        return;
      }
      if (tab === "Clear") {
        if (!start || !end || start > end) throw Error("Invalid range");
        if (
          !confirm(
            "Permanently remove all" +
              " records for " +
              start +
              " – " +
              end +
              "?",
          )
        )
          return;
        const n = await facts
          .where("date")
          .between(start, end, true, true)
          .delete();
        await refresh(n + " records removed");
      } else {
        const rows = pending.length ? pending : await parse(files, s);
        const { count, written } = await commit(rows, mode);
        if (count) {
          setPending(rows);
          setError(count + " matching records. Replace or skip matches?");
          return;
        }
        await refresh(written + " records imported");
      }
      close();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <fieldset disabled={busy}>
      <Select
        items={["Import", "Backup", "Clear"]}
        value={tab}
        change={(v) => {
          setTab(v);
          setFiles([]);
          setPending([]);
          setError("");
        }}
      />
      {tab === "Clear" ? (
        <>
          <input
            type="date"
            value={start}
            onChange={(e) => setStart(e.target.value)}
          />
          <input
            type="date"
            value={end}
            onChange={(e) => setEnd(e.target.value)}
          />
        </>
      ) : (
        <>
          {tab === "Backup" && (
            <>
              <button onClick={() => backup(s)}>Download full backup</button>
              <small>
                Restore a full backup, legacy JSON or settings file.
              </small>
            </>
          )}
          <label className="file-picker">
            <FileUp aria-hidden="true" />
            <span>
              <strong>
                {tab === "Import" ? "Choose files" : "Choose file"}
              </strong>
              <small>
                {tab === "Import"
                  ? "Facebook XLSX / Keitaro CSV"
                  : "JSON backup or settings"}
              </small>
              <span
                aria-live="polite"
                title={files.map((file) => file.name).join(", ")}
              >
                {files.length > 1
                  ? files.length + " files selected"
                  : files[0]?.name}
              </span>
            </span>
            <input
              aria-label={
                tab === "Import"
                  ? "Facebook XLSX / Keitaro CSV"
                  : "JSON backup or settings"
              }
              key={tab}
              disabled={!!pending.length}
              type="file"
              multiple={tab === "Import"}
              accept={tab === "Import" ? ".xlsx,.csv" : ".json"}
              onChange={(e) => setFiles(Array.from(e.target.files || []))}
            />
          </label>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <footer>
        {pending.length ? (
          <>
            <button onClick={() => run("Skip")}>Skip matches</button>
            <button className="primary" onClick={() => run("Replace")}>
              Replace matches
            </button>
          </>
        ) : (
          <button
            className={tab === "Clear" ? "danger" : "primary"}
            onClick={() => run()}
          >
            {busy
              ? "Working…"
              : tab === "Backup"
                ? "Restore"
                : tab === "Clear"
                  ? "Delete range"
                  : "Import files"}
          </button>
        )}
      </footer>
    </fieldset>
  );
}
