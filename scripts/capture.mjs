import assert from "node:assert/strict";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { viewerServer } from "./serve.mjs";

const server = viewerServer().listen(0, "127.0.0.1");
await once(server, "listening");
const url = "http://127.0.0.1:" + server.address().port;
const output = (name) => fileURLToPath(new URL("../media/" + name + ".png", import.meta.url));

try {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined });
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const capture = async (name) => {
      await page.screenshot({ path: output(name), animations: "disabled" });
      console.log(name + ".png  1600 × 900");
    };
    await page.goto(url);
    await page.getByRole("heading", { name: "How much is another clue worth?" }).waitFor();
    await capture("session-start");
    await page.getByRole("button", { name: "Next step" }).click();
    await page.getByRole("heading", { name: "Buy clue 1" }).waitFor();
    await capture("clue-purchase");
    await page.getByRole("button", { name: "Final guess" }).click();
    await page.getByRole("heading", { name: "A footprint in wet sand" }).waitFor();
    await capture("final-guess");
    await page.getByRole("button", { name: "Spending limit reached" }).click();
    await page.getByRole("heading", { name: "Spending limit refused the purchase" }).waitFor();
    assert.equal(await page.locator("#remaining").textContent(), "0.00");
    await capture("limit-refusal");

    await page.getByLabel("Riddle", { exact: true }).selectOption("paper-orbit");
    await page.locator("#riddle-caption").getByText("Paper Orbit", { exact: true }).waitFor();
    await page.getByRole("heading", { name: "How much is another clue worth?" }).waitFor();

    const sample = await (await fetch(url + "/last-passenger.json")).text();
    await page.locator("#file").setInputFiles({ name: "replay.json", mimeType: "application/json", buffer: Buffer.from(sample) });
    await page.locator("#riddle-caption").getByText("Last Passenger", { exact: true }).waitFor();
    assert.match(await page.locator("#prompt").textContent(), /down the hall/);
    const testLog = JSON.parse(sample);
    const nativeHash = "b".repeat(64);
    const evmHash = "0x" + "c".repeat(64);
    testLog.source = "diana-script";
    testLog.setup = { deploymentTx: evmHash, linkTx: nativeHash };
    const failed = testLog.events.find(({ kind }) => kind === "refusal");
    failed.payment = { ...failed.payment, txHash: nativeHash, outerCode: 0, innerSuccess: false };
    await page.locator("#file").setInputFiles({
      name: "assertion-fixture.json", mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(testLog)),
    });
    await page.getByText("Imported Diana log", { exact: true }).waitFor();
    await page.getByText("Receipts and message proofs", { exact: true }).click();
    assert.equal(await page.getByRole("link", { name: /Deploy Clue Shop/ }).getAttribute("href"),
      "https://dashboard.qorechain.io/explorer/tx/" + evmHash);
    await page.getByRole("button", { name: /Spending limit reached/ }).click();
    await page.getByText("Receipts and message proofs", { exact: true }).click();
    assert.equal(await page.getByRole("link", { name: /Committed payment/ }).getAttribute("href"),
      "https://explore.qore.network/tx/" + nativeHash);
    await page.getByText("Inner execution success false", { exact: true }).waitFor();
    await page.locator("#file").setInputFiles({ name: "broken.json", mimeType: "application/json", buffer: Buffer.from("{}") });
    await page.getByRole("alert").waitFor();

    await page.setViewportSize({ width: 390, height: 844 });
    const widths = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    assert.equal(widths[0], widths[1], "Mobile replay fits the viewport");
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.goto(url + "/cover.html");
    await page.getByRole("heading", { name: "One More Clue." }).waitFor();
    await capture("cover");
    assert.deepEqual(errors, []);
    console.log("Verified navigation, JSON import, native and EVM receipt links, mobile width and zero page errors.");
  } finally {
    await browser.close();
  }
} finally {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
