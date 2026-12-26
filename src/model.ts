export const ignored = [
  "NEW AWARENESS AD",
  "NEW TRAFFIC AD WITH RECOMMENDED SETTINGS",
  "MAXWARMUP ENGAGEMENT CAMPAIGN",
  "MAXWARMUP PAGE LIKES CAMPAIGN",
  "MAXWARMUP TRAFFIC CAMPAIGN",
  "STOCK-FOOTAGE-BLACK-T-SHIRT-ROTATING-ISOLATED-ON-WHITE-BACKGROUND-D-ANIMATION",
  "НОВА РЕКЛАМА З ЦІЛЛЮ «УПІЗНАВАНІСТЬ»",
  'НОВОЕ ОБЪЯВЛЕНИЕ С ЦЕЛЬЮ "УЗНАВАЕМОСТЬ"',
];
export const labels = {
  spend: "Spend",
  installs: "Installs",
  regs: "Regs",
  deps: "Deps",
  revenue: "Revenue",
  cInst: "cInst",
  cReg: "cReg",
  inst2reg: "Inst2Reg",
  reg2dep: "Reg2Dep",
  inst2dep: "Inst2Dep",
  cFTD: "cFTD",
  roas: "ROAS",
};
export type Metric = keyof typeof labels;
export const keys = Object.keys(labels) as Metric[];
export const pct = (k: string) => k.includes("2") || k === "roas";
export type Fact = {
  id: string;
  date: string;
  name: string;
  account: string;
  spend: number;
  installs: number;
  regs: number;
  deps: number;
  revenue: number;
};
export function sum(rows: Partial<Fact>[]) {
  let spend = 0,
    installs = 0,
    regs = 0,
    deps = 0,
    revenue = 0;
  for (const r of rows) {
    spend += r.spend ?? 0;
    installs += r.installs ?? 0;
    regs += r.regs ?? 0;
    deps += r.deps ?? 0;
    revenue += r.revenue ?? 0;
  }
  const div = (a: number, b: number, m = 1) => (b ? (a / b) * m : undefined);
  return {
    spend,
    installs,
    regs,
    deps,
    revenue,
    cInst: div(spend, installs),
    cReg: div(spend, regs),
    inst2reg: div(regs, installs, 100),
    reg2dep: div(deps, regs, 100),
    inst2dep: div(deps, installs, 100),
    cFTD: div(spend, deps),
    roas: div(revenue, spend, 100),
  };
}
export type Row = ReturnType<typeof sum> & {
  id: string;
  name: string;
  children?: Row[];
  depth: number;
  facebookOnly: boolean;
};
export const day = (d = new Date()) =>
  [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
export const periods = [
  "All time",
  "Today",
  "Yesterday",
  "Last 3 days",
  "Last 7 days",
  "Last 14 days",
  "Last 30 days",
  "This month",
  "Last month",
  "Custom",
];
export function range(p: string, start: string, end: string) {
  const d = new Date(),
    offset = (n: number) =>
      day(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
  if (p === "Custom") return [start, end];
  if (p === "All time") return ["", "9999"];
  if (p === "Yesterday") return [offset(-1), offset(-1)];
  if (p === "Last month")
    return [
      day(new Date(d.getFullYear(), d.getMonth() - 1, 1)),
      offset(-d.getDate()),
    ];
  return [
    offset(
      1 - (p === "This month" ? d.getDate() : Number(p.split(" ")[1]) || 1),
    ),
    day(d),
  ];
}
// Keep the original key for storage and selection. Number would round long IDs.
export function accountLabel(value: string) {
  const match = /^(\d+)(?:[.,](\d+))?e\+?(\d{1,3})$/i.exec(value);
  if (!match) return value;
  const [, whole, fraction = "", exponent] = match;
  const shift = Number(exponent) - fraction.length;
  if (shift < 0 && !/^0+$/.test(fraction.slice(shift))) return value;
  const digits = whole + fraction;
  return shift < 0 ? digits.slice(0, shift) : digits + "0".repeat(shift);
}
export const groupOptions = ["Creative", "Day", "Facebook account"];
export const facebookMetrics = ["spend", "installs", "cInst"];
export const filters = {
  period: "All time",
  start: day(),
  end: day(),
  search: "",
  group: "Creative",
  nested: undefined as string[] | undefined,
  include: [] as string[],
  exclude: [] as string[],
  accounts: [] as string[],
  tags: [] as string[],
  rules: [] as { key: Metric; op: string; value: number }[],
};
export const defaults = {
  filters,
  presets: {} as Record<string, typeof filters>,
  labels,
  ignored,
  prefixes: ["T-", "S-", "V-"],
  tags: {} as Record<string, string[]>,
  rates: {} as Record<string, number>,
  digits: 2,
  separator: true,
  dark: false,
  thresholds: { roas: [100, 120, false] } as Partial<
    Record<Metric, [number, number, boolean]>
  >,
  order: ["name", ...keys],
  hidden: [] as string[],
  widths: {} as Record<string, number>,
  pin: true,
  size: 50,
  sort: [{ id: "spend", desc: true }],
  selected: [] as string[],
  nameLabel: "Creative",
  conflict: "Ask",
};
export type Settings = typeof defaults;
export function grouping(f: typeof filters) {
  return [f.group, ...(f.nested ?? (f.group === "Day" ? [] : ["Day"]))];
}
export function report(
  data: Fact[],
  f: typeof filters,
  tags: Settings["tags"],
) {
  const [from, to] = range(f.period, f.start, f.end);
  const levels = grouping(f);
  const inc = new Set(f.include),
    exc = new Set(f.exclude),
    accounts = new Set(f.accounts),
    q = f.search.trim().toUpperCase();
  const filtered: Fact[] = [];
  for (const r of data) {
    if (
      r.date < from ||
      r.date > to ||
      !r.name.includes(q) ||
      (inc.size && !inc.has(r.name)) ||
      exc.has(r.name) ||
      (accounts.size && !accounts.has(r.account)) ||
      (f.tags.length && !tags[r.name]?.some((t) => f.tags.includes(t)))
    )
      continue;
    filtered.push(r);
  }
  function build(
    data: Fact[],
    depth: number,
    parent: string,
    facebookOnly: boolean,
  ): Row[] {
    const level = levels[depth],
      byAccount = level === "Facebook account",
      byDay = level === "Day";
    const groups = new Map<string, Fact[]>();
    for (const r of data) {
      if (byAccount && !r.account) continue;
      const key = byDay ? r.date : byAccount ? r.account : r.name;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(r);
    }
    const result: Row[] = [];
    for (const [name, rows] of groups) {
      const id =
          depth === 0
            ? JSON.stringify([level, name])
            : depth === 1 && byDay
              ? parent + name
              : JSON.stringify([parent, level, name]),
        row: Row = {
          name: byAccount ? accountLabel(name) : name,
          id,
          depth,
          facebookOnly: facebookOnly || byAccount,
          ...sum(rows),
        };
      if (
        depth === 0 &&
        !f.rules.every(({ key, op, value }) => {
          if (byAccount && !facebookMetrics.includes(key)) return true;
          const v = row[key];
          return (
            v !== undefined &&
            (
              {
                ">": v > value,
                "<": v < value,
                "=": v === value,
                ">=": v >= value,
                "<=": v <= value,
              } as Record<string, boolean>
            )[op]
          );
        })
      )
        continue;
      if (depth + 1 < levels.length) {
        const children = build(rows, depth + 1, id, row.facebookOnly);
        if (children.length) row.children = children;
      }
      result.push(row);
    }
    if (depth && byDay) result.sort((a, b) => a.name.localeCompare(b.name));
    return result;
  }
  return build(filtered, 0, "", !!accounts.size);
}
export function chosen(rows: Row[], ids: Set<string>): Row[] {
  if (!ids.size) return [];
  return rows.flatMap((r) =>
    ids.has(r.id) ? [r] : r.children ? chosen(r.children, ids) : [],
  );
}
