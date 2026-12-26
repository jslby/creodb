import test from "node:test";
import assert from "node:assert/strict";
import { sum, report, filters, chosen } from "../src/model.ts";
test("weighted totals and nested selection", () => {
  const r = report(
    [
      { date: "2026-01-01", name: "A", spend: 10, installs: 2, deps: 1 },
      { date: "2026-01-02", name: "A", spend: 50, installs: 8, deps: 1 },
    ],
    filters,
    {},
  );
  assert.equal(r[0].inst2dep, 20);
  assert.equal(
    sum(chosen(r, new Set([r[0].id, r[0].children[0].id]))).spend,
    60,
  );
  assert.equal(sum([]).roas, undefined);
});
test("100k rows, account and tag filters", () => {
  const data = Array.from({ length: 100000 }, (_, i) => ({
    account: i % 2 ? "A" : "B",
    date: "2026-01-01",
    name: "C",
    spend: 1,
  }));
  assert.equal(
    report(
      data,
      { ...filters, accounts: ["A"], tags: ["red"] },
      { C: ["red"] },
    )[0].spend,
    50000,
  );
});
import { decode } from "../src/data.ts";
import { defaults } from "../src/model.ts";
test("v2 backup: combine matching facts and drop obsolete filters", () => {
  const f = { ...filters, team: "A" };
  const facts = ["A", "B"].map((team) => ({
    team,
    date: "2026-01-01",
    name: "X",
    account: "1",
    id: JSON.stringify([team, "2026-01-01", "X", "1"]),
    spend: 10,
    installs: 1,
    regs: 0,
    deps: 0,
    revenue: 0,
  }));
  const result = decode({
    format: "creodb-v2",
    version: 2,
    facts,
    settings: { ...defaults, filters: f, presets: { old: f } },
    history: [{ team: "A", seq: 1 }],
  });
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].spend, 20);
  assert.ok(!JSON.stringify(result).includes('"team"'));
});
test("Facebook account groups across creatives, excluding Keitaro", () => {
  const data = [
    { date: "2026-01-01", name: "A", account: "1", spend: 4, installs: 1 },
    { date: "2026-01-02", name: "B", account: "1", spend: 8, installs: 5 },
    { date: "2026-01-01", name: "A", account: "2", spend: 7, installs: 2 },
    { date: "2026-01-01", name: "A", account: "", revenue: 200 },
  ];
  const f = { ...filters, group: "Facebook account" };
  const rows = report(data, f, {});
  assert.deepEqual(
    rows.map((r) => r.name),
    ["1", "2"],
  );
  assert.equal(rows[0].cInst, 2);
  assert.equal(rows[0].children.length, 2);
  assert.equal(sum(rows).revenue, 0);
  assert.equal(
    report(data, { ...f, accounts: ["1"], search: "B" }, {})[0].spend,
    8,
  );
});
test("account labels preserve long IDs and raw selection keys", () => {
  const account = "9.007199254740993E+15";
  const data = [{ account, date: "2026-01-01", name: "X" }];
  const [row] = report(
    data,
    { ...filters, group: "Facebook account", accounts: [account] },
    {},
  );
  assert.equal(row.name, "9007199254740993");
  assert.ok(row.id.includes(account));
});
test("three levels preserve parent metrics and avoid double counting", () => {
  const data = [
    { date: "2026-01-01", name: "A", account: "1", spend: 10 },
    { date: "2026-01-01", name: "A", account: "", revenue: 25 },
  ];
  const rows = report(
    data,
    { ...filters, group: "Day", nested: ["Creative", "Facebook account"] },
    {},
  );
  const child = rows[0].children[0],
    leaf = child.children[0];
  assert.equal(child.roas, 250);
  assert.equal(leaf.facebookOnly, true);
  assert.equal(leaf.revenue, 0);
  assert.equal(sum(chosen(rows, new Set([child.id, leaf.id]))).spend, 10);
  assert.equal(
    report(data, { ...filters, nested: [] }, {})[0].children,
    undefined,
  );
});
