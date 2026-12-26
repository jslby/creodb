import fs from "node:fs";
import { chromium } from "playwright-core";
import { preview } from "vite";
import assert from "node:assert/strict";
import * as x from "xlsx";
const server = await preview({
  preview: { host: "127.0.0.1", port: 4179, strictPort: true },
});
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const p = await browser.newPage({ viewport: { width: 1366, height: 820 } });
  p.setDefaultTimeout(3500);
  p.on("pageerror", (e) => console.error(e));
  p.on("dialog", (d) => d.accept());
  const click = (name) =>
      p.getByRole("button", { name, exact: true }).first().click(),
    file = p.locator("input[type=file]"),
    rows = p.locator("tbody tr:not(.fill)"),
    footer = p.locator("tfoot");
  await p.goto("http://127.0.0.1:4179");
  await click("Restore backup");
  assert.equal(await p.locator("header select, input[list=teams]").count(), 0);
  const picker = p.locator(".file-picker");
  await picker.getByText("JSON backup or settings").waitFor();
  for (const width of [1366, 390, 320]) {
    await p.setViewportSize({ width, height: 810 });
    assert.ok(
      await p.locator("select").evaluateAll((elements) =>
        elements.every((el) => {
          const style = getComputedStyle(el);
          return (
            parseInt(style.paddingRight) >= 32 &&
            style.backgroundImage !== "none"
          );
        }),
      ),
    );
    assert.ok(
      await p
        .locator(".modal")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    );
  }
  await p.setViewportSize({ width: 1366, height: 820 });
  await file.setInputFiles("old/creodb-backup-from-sqlite.json");
  await picker.getByText("creodb-backup-from-sqlite.json").waitFor();
  await Promise.all([p.waitForEvent("load"), click("Restore")]);
  await rows.first().waitFor();
  console.log("total", await footer.innerText());
  await click("Spend");
  await rows.first().locator("td").nth(1).click();
  await rows
    .nth(2)
    .locator("td")
    .nth(1)
    .click({ modifiers: ["Shift"] });
  assert.match(await footer.innerText(), /Selected · 3/);
  await p.reload();
  console.log("reloaded", await footer.innerText());
  assert.match(await footer.innerText(), /Selected · 3/);
  await p.locator("tbody button").first().click();
  await p.locator(".child").first().waitFor();
  await p.setViewportSize({ width: 390, height: 810 });
  const controls = p.getByRole("group", { name: "Report grouping" });
  assert.equal(await controls.locator("select").count(), 3);
  assert.ok(await controls.evaluate(el => el.scrollWidth <= el.clientWidth));
  await p.locator(".gridbox").evaluate((e) => (e.scrollTop = 400));
  console.log(
    "mobile",
    await footer.boundingBox(),
    await p.locator("body").evaluate((e) => e.scrollWidth),
  );
  assert.ok((await footer.boundingBox()).y < 790);
  await p.setViewportSize({ width: 1366, height: 820 });
  const book = x.utils.book_new();
  x.utils.book_append_sheet(
    book,
    x.utils.json_to_sheet([
      {
        "Ad name": "T-ZZTEST",
        "Account ID": "1.2345678901234567e+16",
        Currency: "USD",
        Leads: 5,
        "Reporting starts": "2026-01-01",
        "Amount spent": 10,
      },
    ]),
  );
  const fb = {
      name: "test.xlsx",
      mimeType: "application/octet-stream",
      buffer: x.write(book, { type: "buffer", bookType: "xlsx" }),
    },
    csv = {
      name: "test.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "Day,Sub ID 4,Revenue,Deposits,Conv\n2026-01-01,ZZTEST,25,1,3",
      ),
    };
  await click("Import");
  await picker.getByText("Facebook XLSX / Keitaro CSV").waitFor();
  await file.setInputFiles([
    fb,
    { ...csv, buffer: Buffer.from("Bad,CSV\na,b") },
  ]);
  await click("Import files");
  await p.getByRole("alert").waitFor();
  await click("Close");
  const search = p.getByPlaceholder("Search creatives…");
  await search.fill("ZZTEST");
  await p.getByText("No matching rows").waitFor();
  for (let i = 0; i < 2; i++) {
    await click("Import");
    await file.setInputFiles([fb, csv]);
    await picker.getByText("2 files selected").waitFor();
    await click("Import files");
    if (i) await click("Skip matches");
    await p.getByRole("dialog").waitFor({ state: "hidden" });
  }
  assert.match(await footer.innerText(), /20.00%.*250.00%/);
  const grouping = p.getByLabel("Group 1", { exact: true });
  await grouping.selectOption("Facebook account");
  await p.reload();
  await p
    .getByRole("button", { name: "Expand 12345678901234567", exact: true })
    .click();
  assert.match(await footer.innerText(), /10.00.*5.*—.*2.00/);
  await grouping.selectOption("Creative");
  await grouping.selectOption("Day");
  const second = p.getByLabel("Group 2", { exact: true }),
    third = p.getByLabel("Group 3", { exact: true });
  assert.equal(await second.inputValue(), "Creative");
  await third.selectOption("Facebook account");
  await p.reload();
  await p.getByRole("button", { name: "Expand 2026-01-01" }).click();
  await p.getByRole("button", { name: "Expand ZZTEST" }).click();
  await p.locator(".level-2").getByText("12345678901234567").waitFor();
  assert.match(await p.locator(".level-2").innerText(), /—/);
  await second.selectOption("None");
  assert.ok(await third.isDisabled());
  await grouping.selectOption("Creative");
  await second.selectOption("Day");
  await click("Filters");
  await p.getByPlaceholder("Preset name").fill("Test");
  await click("Save preset");
  await click("Apply & save");
  await click("Data");
  const wait = p.waitForEvent("download");
  await click("Download full backup");
  const path = await (await wait).path();
  await file.setInputFiles(path);
  await Promise.all([p.waitForEvent("load"), click("Restore")]);
  await p.locator("tbody .cell").first().waitFor();
  assert.match(await footer.innerText(), /250.00%/);
  assert.equal(await p.locator('option:text-is("Test")').count(), 1);

  const saved = JSON.parse(fs.readFileSync(path));
  assert.equal(saved.facts.length, 646);
  assert.equal(saved.version, 3);
  assert.ok(!JSON.stringify(saved).includes('"team":'));
  assert.equal(saved.history.length, 64);
  const csvWait = p.waitForEvent("download");
  await click("CSV");
  assert.match(
    fs.readFileSync(await (await csvWait).path(), "utf8"),
    /ZZTEST,10,5,3,1,25/,
  );
  await click("Columns");
  await p.locator(".modal input[type=checkbox]").nth(2).uncheck();
  await click("Save changes");
  assert.equal(await p.locator("th").count(), 12);
  await click("Settings");
  await p.locator(".modal select").first().selectOption("Colors");
  await p.locator(".modal input[type=number]").last().fill("300");
  await click("Save changes");
  await p.locator("td.mid").first().waitFor();
  await click("Toggle theme");
  await p.reload();
  await p.locator("html[data-theme=dark] td.mid").first().waitFor();
  await click("Data");
  await p.locator(".modal select").selectOption("Clear");
  await p.locator(".modal input[type=date]").first().fill("2026-01-01");
  await p.locator(".modal input[type=date]").last().fill("2026-01-01");
  await click("Delete range");
  await p.getByText("No matching rows").waitFor();
  const legacy = await browser.newPage();
  await legacy.route("**/seed", (route) =>
    route.fulfill({ contentType: "text/html", body: "<html></html>" }),
  );
  await legacy.goto("http://127.0.0.1:4179/seed");
  await legacy.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open("creodb-analytics", 10);
        request.onupgradeneeded = () => {
          const db = request.result;
          const facts = db.createObjectStore("facts", { keyPath: "id" });
          for (const index of ["date", "team"]) facts.createIndex(index, index);
          db.createObjectStore("preferences", { keyPath: "id" });
          db.createObjectStore("history", {
            keyPath: "seq",
            autoIncrement: true,
          }).add({ team: "A" });
          for (const team of ["A", "B"])
            facts.add({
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
            });
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          request.result.close();
          resolve(true);
        };
      }),
  );
  await legacy.goto("http://127.0.0.1:4179");
  assert.match(
    await legacy.locator("tfoot").innerText({ timeout: 3500 }),
    /20.00/,
  );
  console.log("Browser OK");
} finally {
  await browser.close();
  server.httpServer.close();
}
