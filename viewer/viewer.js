const byId = (id) => document.getElementById(id);
const choose = byId("session");
const steps = byId("steps");
const previous = byId("previous");
const next = byId("next");
const detail = byId("detail");
const fileInput = byId("file");
const hashPattern = /^(?:0x)?[a-f0-9]{64}$/i;
const kinds = ["opened", "purchase", "guess", "refusal", "failure", "probe-paid"];
const builtIns = new Set([...choose.options].map((option) => option.value));
const format = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6 });
const percent = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
let replay;
let index = 0;
let loadId = 0;

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}
const qor = (uqor) => format.format(uqor / 1_000_000) + " QOR";
const pct = (bps) => percent.format(bps / 100) + "%";
const text = (id, value) => { byId(id).textContent = value; };
const whole = (value) => Number.isSafeInteger(value);
const isText = (value) => typeof value === "string";
const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

function validate(log) {
  if (!isRecord(log) || log.schema !== "one-more-clue/replay/v1" || log.chainId !== "qorechain-diana" ||
      !["illustrative", "diana-script"].includes(log.source) ||
      !isRecord(log.offer) || !isText(log.offer.title) || !isText(log.offer.prompt) ||
      !Array.isArray(log.offer.candidates) || log.offer.candidates.length === 0 ||
      !whole(log.budgetUqor) || log.budgetUqor <= 0 || !whole(log.solveValueUqor) || !whole(log.dailyLimitUqor) ||
      !Array.isArray(log.events) || !log.events.length || log.events.length > 100) {
    throw new Error("Choose a One More Clue session JSON file with recorded steps.");
  }
  for (const event of log.events) {
    if (!isRecord(event) || !kinds.includes(event.kind) || !whole(event.remainingUqor) || !Array.isArray(event.messages) ||
        (event.decision && (!isText(event.decision.reason) || !whole(event.decision.confidenceBps) || !whole(event.decision.expectedValueUqor))) ||
        (event.payment && (!whole(event.payment.valueUqor) || !isText(event.payment.reason))) ||
        (event.kind === "purchase" && (!event.payment || !event.decision || !whole(event.clueNumber) || !isText(event.clue))) ||
        (event.kind === "guess" && (!event.decision || !isText(event.guess) || typeof event.solved !== "boolean")) ||
        (["refusal", "probe-paid"].includes(event.kind) && !event.payment)) {
      throw new Error("The replay contains an incomplete step.");
    }
  }
  return log;
}

function overview(event) {
  switch (event.kind) {
    case "opened": return ["→", "Session opened", qor(replay.budgetUqor)];
    case "purchase": return ["+", "Clue " + event.clueNumber + " purchased", "−" + qor(event.payment.valueUqor)];
    case "guess": return ["✓", "Final guess", event.solved ? "Solved" : "Missed"];
    case "refusal": return ["×", "Spending limit reached", "Refused"];
    case "failure": return ["!", "Execution interrupted", "See details"];
    case "probe-paid": return ["!", "Limit probe settled", qor(event.payment.valueUqor)];
  }
}

function facts(rows) {
  const list = node("dl", undefined, "detail-facts");
  for (const [label, value] of rows) {
    const item = node("div");
    item.append(node("dt", label), node("dd", value));
    list.append(item);
  }
  return list;
}

function receipts(event) {
  const output = node("details", undefined, "receipts");
  output.append(node("summary", "Receipts and message proofs"));
  const list = node("ul");
  const addTx = (label, hash) => {
    if (!isText(hash) || !hashPattern.test(hash)) return;
    const row = node("li");
    const anchor = node("a", label + " · " + hash.slice(0, 12) + "…");
    const explorer = hash.startsWith("0x")
      ? "https://dashboard.qorechain.io/explorer/tx/"
      : "https://explore.qore.network/tx/";
    anchor.href = explorer + hash;
    anchor.target = "_blank";
    anchor.rel = "noreferrer";
    anchor.title = hash;
    row.append(anchor);
    list.append(row);
  };
  addTx("Committed payment", event.payment?.txHash);
  if (event.payment?.height !== undefined) list.append(node("li", "Block height " + event.payment.height));
  if (event.payment?.outerCode !== undefined) list.append(node("li", "Outer transaction code " + event.payment.outerCode));
  if (typeof event.payment?.innerSuccess === "boolean") list.append(node("li", "Inner execution success " + event.payment.innerSuccess));
  if (event.payment?.hybridVerified === true) list.append(node("li", "Relayer hybrid signature verified by Diana"));
  if (event.payment?.nonce !== undefined) list.append(node("li", "Authenticator nonce " + event.payment.nonce));
  if (event.payment?.commitment) list.append(node("li", "Clue commitment " + event.payment.commitment));
  for (const message of event.messages) {
    if (isText(message?.signer) && isText(message?.body?.kind)) {
      list.append(node("li", message.body.kind + " signed by " + message.signer));
    }
  }
  if (event.kind === "opened" && replay.setup) {
    const { deploymentTx, linkTx, windowTx, visitTx, window } = replay.setup;
    addTx("Deploy Clue Shop", deploymentTx);
    addTx("Link agent and spending rule", linkTx);
    addTx("Open scoped owner window", windowTx);
    addTx("Owner visits shop", visitTx);
    if (isRecord(window)) {
      list.append(node("li", window.blocks + " blocks, " + window.maxTxs + " transaction, " +
        qor(window.maxValueUqor) + " maximum outflow, target " + window.target));
    }
  }
  output.append(list);
  return list.childElementCount ? output : null;
}

function renderDetail(event) {
  const illustration = replay.source === "illustrative";
  const output = byId("detail-body");
  const decision = event.decision;
  const rows = [];
  let stage, heading, description, quote;
  switch (event.kind) {
    case "opened":
      stage = "PLAYER REQUEST";
      heading = "How much is another clue worth?";
      description = "The agent starts with " + replay.offer.candidates.length + " candidate answers. At each step, it compares the expected gain in accuracy with the price of a clue.";
      rows.push(["Solve value", qor(replay.solveValueUqor)], ["Daily chain cap", qor(replay.dailyLimitUqor)], ["Clue price", qor(50_000)]);
      break;
    case "purchase":
      stage = "AGENT DECISION";
      heading = "Buy clue " + event.clueNumber;
      description = decision.reason;
      quote = event.clue;
      rows.push(["Confidence before clue", pct(decision.confidenceBps)], ["Expected gain", qor(decision.expectedValueUqor)], ["Paid", qor(event.payment.valueUqor)]);
      break;
    case "guess":
      stage = event.solved ? "RIDDLE SOLVED" : "RIDDLE MISSED";
      heading = event.guess;
      description = decision.reason;
      rows.push(["Confidence", pct(decision.confidenceBps)], ["Expected gain", qor(decision.expectedValueUqor)], ["Clue spend", qor(replay.budgetUqor - event.remainingUqor)]);
      break;
    case "refusal":
      stage = illustration ? "ILLUSTRATIVE CHAIN RESPONSE" : "RECORDED CHAIN RESPONSE";
      heading = illustration ? "Spending limit refused the purchase" : "Diana refused the purchase";
      description = event.decision
        ? "The agent requested a clue. The recorded spending rule blocked it. " + event.payment.reason
        : "The demonstration submitted a valid fixed-price purchase after the allowance was used. " + event.payment.reason;
      rows.push(["Attempted", qor(event.payment.valueUqor)], ["Daily cap", qor(replay.dailyLimitUqor)],
        ["Result", event.payment.innerSuccess === false ? "Inner execution failed" : "No clue unlocked"]);
      break;
    case "probe-paid":
      stage = "UNEXPECTED RESULT";
      heading = "Probe purchase settled";
      description = "The limit demonstration did not produce a refusal. " + event.payment.reason;
      break;
    case "failure":
      stage = "INTERRUPTED";
      heading = "Execution interrupted";
      description = event.payment?.reason ?? "The replay ended before the outcome was recorded.";
      break;
  }
  detail.classList.toggle("refusal", ["refusal", "failure", "probe-paid"].includes(event.kind));
  const title = node("h2", heading);
  title.id = "detail-title";
  const contents = [node("div", stage, "eyebrow"), title, node("p", description)];
  if (quote) contents.push(node("p", "“" + quote + "”", "clue-text"));
  if (rows.length) contents.push(facts(rows));
  const evidence = receipts(event);
  if (evidence) contents.push(evidence);
  output.replaceChildren(...contents);
}

function render(nextIndex, preserveFocus = false) {
  index = Math.min(Math.max(nextIndex, 0), replay.events.length - 1);
  const event = replay.events[index];
  text("position", (index + 1) + " / " + replay.events.length);
  text("remaining", format.format(event.remainingUqor / 1_000_000));
  byId("meter").firstElementChild.style.width = Math.max(0, Math.min(100, event.remainingUqor * 100 / replay.budgetUqor)) + "%";
  previous.disabled = index === 0;
  next.disabled = index === replay.events.length - 1;
  const children = replay.events.map((item, position) => {
    const [icon, label, meta] = overview(item);
    const entry = node("li");
    const button = node("button", undefined, "step " + item.kind);
    button.type = "button";
    if (position === index) button.setAttribute("aria-current", "step");
    const symbol = node("span", icon, "step-icon");
    symbol.setAttribute("aria-hidden", "true");
    button.append(symbol, node("span", label, "step-label"), node("span", meta, "step-meta"));
    button.addEventListener("click", () => render(position, true));
    entry.append(button);
    return entry;
  });
  steps.replaceChildren(...children);
  if (preserveFocus) steps.querySelector('[aria-current="step"]').focus();
  renderDetail(event);
}

function show(log) {
  replay = validate(log);
  text("prompt", "“" + replay.offer.prompt + "”");
  text("riddle-caption", replay.offer.title);
  text("starting", qor(replay.budgetUqor));
  const illustrative = replay.source === "illustrative";
  text("source", illustrative ? "Offline example" : "Imported Diana log");
  text("provenance", illustrative ? "The example replay uses illustrative payment outcomes." : "The imported log contains receipts and signed messages. Open the explorer links to check the transactions.");
  text("error", "");
  byId("error").hidden = true;
  render(0);
}

function showError(error) {
  text("error", error.message || "Could not load the replay.");
  byId("error").hidden = false;
}

async function loadBuiltIn(id) {
  if (!builtIns.has(id)) return;
  const request = ++loadId;
  try {
    const response = await fetch("./" + id + ".json");
    if (!response.ok) throw new Error("The example replay could not be loaded.");
    const log = await response.json();
    if (request === loadId) show(log);
  } catch (error) {
    if (request === loadId) showError(error);
  }
}
choose.addEventListener("change", () => loadBuiltIn(choose.value));
byId("import").addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", async () => {
  const file = fileInput.files[0];
  fileInput.value = "";
  if (!file) return;
  const request = ++loadId;
  try {
    if (file.size > 2_000_000) throw new Error("Replay files may be up to 2 MB.");
    const log = JSON.parse(await file.text());
    if (request === loadId) show(log);
  } catch (error) {
    if (request === loadId) showError(error);
  }
});
previous.addEventListener("click", () => render(index - 1));
next.addEventListener("click", () => render(index + 1));
loadBuiltIn(choose.value);
