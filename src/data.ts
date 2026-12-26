import Dexie from "dexie";
import Papa from "papaparse";
import {
  defaults,
  day,
  keys,
  periods,
  groupOptions,
  type Settings,
  type Fact,
} from "./model.ts";
export const db = new Dexie("creodb-analytics");
db.version(1).stores({
  facts: "id,date,team",
  history: "++seq",
  preferences: "id",
});
export function cleanSettings(s: Settings) {
  for (const f of [s.filters, ...Object.values(s.presets)])
    Reflect.deleteProperty(f, "team");
  return s;
}
function cleanLog(log: Record<string, unknown>) {
  const { team, ...rest } = log;
  return rest;
}
export function migrateRows(rows: (Fact & { team: string })[]) {
  const grouped = new Map<string, Fact>(),
    seen = new Set<string>();
  for (const r of rows) {
    if (
      !r.team ||
      typeof r.team !== "string" ||
      !r.name ||
      typeof r.name !== "string" ||
      r.id !== JSON.stringify([r.team, date(r.date), r.name, r.account]) ||
      seen.has(r.id) ||
      ![r.spend, r.installs, r.regs, r.deps, r.revenue].every(Number.isFinite)
    )
      throw Error("Invalid legacy record");
    seen.add(r.id);
    const base = fact(r.date, r.name, r.account);
    const row = grouped.get(base.id) ?? base;
    for (const key of ["spend", "installs", "regs", "deps", "revenue"] as const)
      row[key] += r[key];
    grouped.set(base.id, row);
  }
  return [...grouped.values()];
}
db.version(2)
  .stores({ facts: "id,date" })
  .upgrade(async (tx) => {
    const table = tx.table("facts"),
      old = await table.toArray();
    const migrated = migrateRows(old);
    await table.bulkAdd(migrated);
    await table.bulkDelete(old.map((r) => r.id));
    await tx
      .table("history")
      .toCollection()
      .modify((r) => {
        delete r.team;
      });
    await tx
      .table("preferences")
      .toCollection()
      .modify((r) => {
        cleanSettings(r.value);
      });
  });
export const facts = db.table<Fact, string>("facts"),
  history = db.table("history"),
  prefs = db.table("preferences");
export const save = (value: Settings) => prefs.put({ id: "ui", value });
export function download(file: string, text: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([text], {
      type: file.endsWith(".csv")
        ? "text/csv;charset=utf-8"
        : "application/json",
    }),
  );
  a.download = file;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}
export async function backup(settings: Settings, only = false) {
  const data = only
    ? {}
    : await db.transaction("r", facts, history, async () => ({
        facts: await facts.toArray(),
        history: await history.toArray(),
      }));
  download(
    "creodb-" + (only ? "settings-" : "backup-") + day() + ".json",
    JSON.stringify({ format: "creodb-v3", version: 3, settings, ...data }),
  );
}
function num(v: unknown) {
  const n = Number(
    String(v ?? "")
      .replace(/\s/g, "")
      .replace(",", "."),
  );
  if (!Number.isFinite(n)) throw Error("Invalid number: " + v);
  return n;
}
function date(v: unknown) {
  const s =
    typeof v === "number"
      ? new Date(Date.UTC(1899, 11, 30) + v * 86400000)
          .toISOString()
          .slice(0, 10)
      : String(v)
          .trim()
          .replace(
            /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/,
            (_, d, m, y) =>
              y + "-" + m.padStart(2, "0") + "-" + d.padStart(2, "0"),
          );
  if (
    !/^\d{4}-\d\d-\d\d$/.test(s) ||
    new Date(s).toISOString().slice(0, 10) !== s
  )
    throw Error("Invalid day: " + s);
  return s;
}
function fact(d: string, name: string, acct = "") {
  const account = acct.trim().replace(/\.0+$/, "");
  return {
    id: JSON.stringify([d, name, account]),
    date: d,
    name,
    account,
    spend: 0,
    installs: 0,
    regs: 0,
    deps: 0,
    revenue: 0,
  };
}
export function decode(raw: any) {
  if (
    raw.format === "creodb-static-mvp" &&
    raw.version === 1 &&
    Array.isArray(raw.imports)
  ) {
    const rows: Fact[] = [];
    for (const r of raw.facebook_daily) {
      const a = String(r.account_id || r.id.split("|")[1] || "");
      if (!a.trim()) throw Error("Missing account");
      rows.push({
        ...fact(date(r.report_date), r.creative_name, a),
        spend: num(r.spend_usd ?? r.spend),
        installs: num(r.leads ?? r.installs),
      });
    }
    for (const r of raw.keitaro_daily)
      rows.push({
        ...fact(date(r.report_date), r.creative_name),
        regs: num(r.registrations),
        deps: num(r.deposits),
        revenue: num(r.revenue),
      });
    return {
      rows,
      logs: raw.imports,
      settings: null,
    };
  }
  const legacy = raw.format === "creodb-v2" && raw.version === 2;
  if (
    (!legacy && !(raw.format === "creodb-v3" && raw.version === 3)) ||
    !raw.settings
  )
    throw Error("Unsupported backup");
  const s: Settings = { ...defaults, ...raw.settings };
  const strings = (v: unknown) =>
    Array.isArray(v) && v.every((x) => typeof x === "string");
  const validFilters = (f: Settings["filters"]) =>
    f &&
    periods.includes(f.period) &&
    groupOptions.includes(f.group) &&
    (f.nested === undefined ||
      (Array.isArray(f.nested) &&
        f.nested.every((k) => groupOptions.includes(k)) &&
        new Set([f.group, ...f.nested]).size === 1 + f.nested.length)) &&
    [f.start, f.end, f.search].every((x) => typeof x === "string") &&
    [f.include, f.exclude, f.accounts, f.tags].every(strings) &&
    Array.isArray(f.rules) &&
    f.rules.every(
      (r) =>
        keys.includes(r.key) &&
        Number.isFinite(r.value) &&
        [">", ">=", "=", "<", "<="].includes(r.op),
    );
  if (
    !validFilters(s.filters) ||
    !Object.values(s.presets).every(validFilters) ||
    ![s.selected, s.hidden, s.prefixes, s.ignored].every(strings) ||
    !Object.values(s.tags).every(strings) ||
    !keys.every((k) => typeof s.labels[k] === "string") ||
    !Object.values(s.thresholds).every(
      (t) => Array.isArray(t) && Number.isFinite(t[0]) && Number.isFinite(t[1]),
    ) ||
    ![10, 25, 50, 100, 250].includes(s.size) ||
    !["Ask", "Skip", "Replace"].includes(s.conflict) ||
    !Object.values(s.widths).every((w) => Number.isFinite(w) && w >= 78) ||
    !Array.isArray(s.order) ||
    s.order[0] !== "name" ||
    s.order.length !== defaults.order.length ||
    s.hidden.includes("name") ||
    new Set(s.order).size !== defaults.order.length ||
    !defaults.order.every((k) => s.order.includes(k)) ||
    !Array.isArray(s.filters.rules) ||
    !Array.isArray(s.selected) ||
    !Array.isArray(s.sort) ||
    !s.sort.every(
      (x) => defaults.order.includes(x.id) && typeof x.desc === "boolean",
    ) ||
    !s.labels ||
    !s.tags ||
    !s.thresholds ||
    !Number.isInteger(s.digits) ||
    s.digits < 0 ||
    s.digits > 6
  )
    throw Error("Invalid settings");
  cleanSettings(s);
  return {
    rows: (legacy && raw.facts ? migrateRows(raw.facts) : raw.facts) as
      Fact[] | undefined,
    logs: raw.history?.map(cleanLog),
    settings: s,
  };
}
export async function restore(file: File) {
  const { rows, logs, settings } = decode(JSON.parse(await file.text()));
  if (rows !== undefined) {
    if (
      !Array.isArray(rows) ||
      !Array.isArray(logs) ||
      new Set(rows.map((r) => r.id)).size !== rows.length ||
      rows.some(
        (r) =>
          !r.name ||
          typeof r.name !== "string" ||
          typeof r.date !== "string" ||
          typeof r.account !== "string" ||
          r.id !== fact(date(r.date), r.name, r.account).id ||
          ![r.spend, r.installs, r.regs, r.deps, r.revenue].every(
            Number.isFinite,
          ),
      )
    )
      throw Error("Invalid or duplicate backup records");
  }
  if (
    !confirm(
      rows
        ? "Replace all records and history with " +
            rows.length +
            " records? Save a backup first."
        : "Replace settings and presets?",
    )
  )
    return false;
  await db.transaction("rw", facts, history, prefs, async () => {
    if (rows) {
      await facts.clear();
      await history.clear();
      await facts.bulkAdd(rows);
      await history.bulkAdd(logs);
    }
    if (settings) await save(settings);
  });
  return true;
}
export async function parse(files: File[], s: Settings) {
  const result = new Map<string, Fact[]>(),
    rates = new Map<string, number>();
  for (const file of files) {
    const fb = /\.xlsx$/i.test(file.name);
    let records: Record<string, any>[];
    if (fb) {
      const x = await import("xlsx"),
        book = x.read(await file.arrayBuffer(), { type: "array" });
      records = x.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], {
        defval: "",
      });
    } else {
      const parsed = Papa.parse<Record<string, string>>(await file.text(), {
        header: true,
        skipEmptyLines: "greedy",
        transformHeader: (h) => h.trim(),
      });
      if (parsed.errors.length)
        throw Error(file.name + ": " + parsed.errors[0].message);
      records = parsed.data;
    }
    const cols = Object.keys(records[0] || {}),
      sp = cols.find((c) => /^amount spent/i.test(c)),
      reg = ["Registrations", "Registration", "Conv.", "Conv"].find((c) =>
        cols.includes(c),
      );
    const missing = (
      fb
        ? [
            "Ad name",
            "Account ID",
            "Currency",
            "Leads",
            "Reporting starts",
            sp || "Amount spent",
          ]
        : ["Day", "Sub ID 4", "Revenue", "Deposits", reg || "Registrations"]
    ).filter((c) => !cols.includes(c));
    if (missing.length)
      throw Error(file.name + ": missing " + missing.join(", "));
    for (const r of records) {
      let name = String(r[fb ? "Ad name" : "Sub ID 4"] ?? "")
        .trim()
        .toUpperCase();
      const prefix = s.prefixes.find((p) => name.startsWith(p));
      if (prefix) name = name.slice(prefix.length).trim();
      if (!name || s.ignored.includes(name)) continue;
      const row = fact(
        date(r[fb ? "Reporting starts" : "Day"]),
        name,
        fb ? String(r["Account ID"]) : "",
      );
      if (fb) {
        if (!row.account) throw Error("Missing account ID");
        const currency = String(r.Currency).trim().toUpperCase() || "USD";
        let rate =
          currency === "USD" ? 1 : (s.rates[currency] ?? rates.get(currency));
        if (rate === undefined) {
          const res = await fetch(
            "https://api.frankfurter.dev/v2/rate/" +
              encodeURIComponent(currency) +
              "/usd",
          );
          if (!res.ok) throw Error("Rate unavailable: " + currency);
          rate = num((await res.json()).rate);
          rates.set(currency, rate);
        }
        if (!(rate > 0)) throw Error("Invalid rate: " + currency);
        row.spend = num(r[sp!]) * rate;
        row.installs = Math.round(num(r.Leads));
      } else {
        row.regs = Math.round(num(r[reg!]));
        row.deps = Math.round(num(r.Deposits));
        row.revenue = num(r.Revenue);
      }
      if (!result.has(row.id)) result.set(row.id, []);
      result.get(row.id)!.push(row);
    }
  }
  if (!result.size) throw Error("No usable rows");
  return [...result.values()].map((list) => {
    const row = { ...list[0] };
    for (const r of list.slice(1)) {
      row.spend += r.spend;
      row.installs += r.installs;
      row.regs += r.regs;
      row.deps += r.deps;
      row.revenue += r.revenue;
    }
    return row;
  });
}
export async function commit(rows: Fact[], mode: string) {
  return db.transaction("rw", facts, history, async () => {
    const existing = await facts.bulkGet(rows.map((r) => r.id)),
      count = existing.filter(Boolean).length;
    if (count && mode === "Ask") return { count, written: 0 };
    const write = mode === "Skip" ? rows.filter((_, i) => !existing[i]) : rows;
    await facts.bulkPut(write);
    await history.add({
      imported_at: new Date().toISOString(),
      count: write.length,
      mode,
    });
    return { count: 0, written: write.length };
  });
}
