"use strict";

/*
 * Simple Invoice Tool
 *
 * The invoice on the page is the form: you type straight into it, and there is
 * no separate copy of the data. The flow is always the same:
 *
 *   1. getInvoice() reads the page into a plain object.
 *   2. setInvoice() writes a plain object back to the page.
 *   3. refresh() recalculates everything that depends on the fields.
 *
 * Attributes in index.html connect the page to this script:
 *
 *   data-field        Editable field, named by its path in the JSON
 *   data-item         Editable field inside a line item row
 *   data-show         Read-only text that refresh() fills in
 *   data-remove       Button that removes a line item
 *   data-placeholder  Hint for an empty text field, which also makes the field editable
 */

/* ---------- Page helpers ---------- */

/** Returns the first element that matches a CSS selector. */
const $ = (selector, root = document) => root.querySelector(selector);

/** Returns every element that matches a CSS selector, as an array. */
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

/* ---------- Numbers and dates ---------- */

/** Formats money, such as "$1,250.00". */
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

/** Formats quantities with up to four decimals, such as "12.5". */
const qty = new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 });

/** Converts any value to a number. Anything invalid becomes 0. */
const toNumber = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);

/**
 * Returns quantity x rate, rounded to the cent.
 * Rounding each line means the printed lines always add up to the printed total.
 */
const lineAmount = ({ quantity, rate }) =>
  // toFixed(4) removes tiny floating point errors that could tip the rounding.
  Math.round(Number((quantity * rate * 100).toFixed(4))) / 100;

/** Formats a date for print: "2026-12-01" becomes "Dec 1, 2026". */
const formatDate = (iso) =>
  // Adding a time makes the browser use local time. Without it, the day can be off by one.
  iso ? new Date(`${iso}T00:00`).toLocaleDateString("en-US", { dateStyle: "medium" }) : "";

/** Returns today's local date as "YYYY-MM-DD", the format date inputs use. */
function today() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/* ---------- Editable fields ---------- */

// Dates, quantities and rates are <input> elements. Text fields are ordinary elements
// made editable, because those grow with their content and print cleanly.

/** Returns true for an <input>, false for an editable text element. */
const isInput = (el) => el.matches("input");

/** Reads the value of either kind of field. */
const read = (el) => (isInput(el) ? el.value : el.innerText.trim());

/** Writes the value of either kind of field. Missing values become blank. */
const write = (el, value) => {
  el[isInput(el) ? "value" : "textContent"] = String(value ?? "");
};

/** Makes every text field inside root editable, and tells screen readers it is a text box. */
function makeEditable(root) {
  // Only text fields have a placeholder, so that is how we find them.
  for (const el of $$("[data-placeholder]", root)) {
    // "plaintext-only" removes the formatting from pasted text.
    el.contentEditable = "plaintext-only";
    el.setAttribute("role", "textbox");
    el.setAttribute("aria-multiline", el.dataset.field !== "invoiceNumber");
  }
}

/* ---------- Line items ---------- */

/** Adds a row to the line items table and returns it. Call refresh() afterwards. */
function addItem({ description = "", quantity = 1, rate = 0 } = {}) {
  const row = $("#itemRow").content.cloneNode(true).firstElementChild;
  makeEditable(row);
  write($("[data-item=description]", row), description);
  write($("[data-item=quantity]", row), toNumber(quantity));
  write($("[data-item=rate]", row), toNumber(rate));
  $("#items").append(row);
  return row;
}

/** Reads one table row into a line item object. */
const readItem = (row) => ({
  description: read($("[data-item=description]", row)),
  quantity: toNumber(read($("[data-item=quantity]", row))),
  rate: toNumber(read($("[data-item=rate]", row))),
});

/* ---------- Invoice ---------- */

/** Reads the whole page into an invoice object. This is also the saved JSON format. */
function getInvoice() {
  const field = (path) => read($(`[data-field="${path}"]`));
  const paid = $("#paid").checked;
  return {
    invoiceNumber: field("invoiceNumber"),
    invoiceDate: field("invoiceDate"),
    paid,
    datePaid: paid ? field("datePaid") : "",
    company: { name: field("company.name"), address: field("company.address") },
    client: { name: field("client.name"), address: field("client.address") },
    lineItems: $$("tr", $("#items")).map(readItem),
    notes: field("notes"),
    bankDetails: field("bankDetails"),
  };
}

/** Replaces everything on the page with the given invoice. Missing values become blank. */
function setInvoice(invoice) {
  for (const el of $$("[data-field]")) {
    // Follow the path one step at a time: "company.name" reads invoice.company.name.
    write(el, el.dataset.field.split(".").reduce((obj, key) => obj?.[key], invoice));
  }
  $("#paid").checked = invoice.paid === true;
  $("#items").replaceChildren();
  const items = Array.isArray(invoice.lineItems) ? invoice.lineItems : [];
  items.forEach((item) => addItem(item ?? {}));
  refresh();
}

/** Starts a blank invoice with today's date and one empty line item. */
const newInvoice = () =>
  setInvoice({ invoiceNumber: "INV-001", invoiceDate: today(), lineItems: [{}] });

/** Updates everything that depends on the fields. Call it after any change. */
function refresh() {
  const invoice = getInvoice();
  let total = 0;

  // Fill in the line amounts, plus the formatted quantity and rate used in print.
  $$("tr", $("#items")).forEach((row, i) => {
    const item = invoice.lineItems[i];
    const amount = lineAmount(item);
    total += amount;
    $("[data-show=quantity]", row).textContent = qty.format(item.quantity);
    $("[data-show=rate]", row).textContent = usd.format(item.rate);
    $("[data-show=amount]", row).textContent = usd.format(amount);
  });

  // Fill in the total and printed dates, and show or hide the paid stamp.
  $("#total").textContent = usd.format(total);
  $("[data-show=invoiceDate]").textContent = formatDate(invoice.invoiceDate);
  $("[data-show=datePaid]").textContent = formatDate(invoice.datePaid);
  $("#paidStamp").hidden = !invoice.paid;

  // Leave empty optional sections off the printed invoice.
  for (const name of ["notes", "bankDetails"]) {
    $(`[data-field=${name}]`).parentElement.classList.toggle("print:hidden", !invoice[name]);
  }

  // Browsers suggest the page title as the PDF file name.
  document.title = `Invoice ${fileName(invoice)}`;
}

/* ---------- Files ---------- */

/** Returns the name for JSON and PDF files: "INV-001", or "INV-001 Paid" once paid. */
function fileName({ invoiceNumber, paid }) {
  // Replace characters that are not safe in file names, then trim dashes from the ends.
  const base = invoiceNumber.replace(/[^a-z0-9_-]+/gi, "-").replace(/^-+|-+$/g, "") || "Untitled";
  return paid ? `${base} Paid` : base;
}

/** Converts an invoice to indented, readable JSON. */
const toJson = (invoice) => JSON.stringify(invoice, null, 2);

/** Converts JSON text to an invoice. Throws an error if the text is not usable. */
function parseInvoice(text) {
  const invoice = JSON.parse(text);
  if (!invoice || typeof invoice !== "object" || Array.isArray(invoice)) {
    throw new Error("This JSON is not an invoice.");
  }
  return invoice;
}

/** Downloads the current invoice as a JSON file. */
function saveJson() {
  const invoice = getInvoice();
  const url = URL.createObjectURL(new Blob([toJson(invoice)], { type: "application/json" }));

  // Browsers download a file when a link with a "download" name is clicked.
  const link = document.createElement("a");
  link.href = url;
  link.download = `${fileName(invoice)}.json`;
  link.click();

  // Free the memory once the download has had time to start.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Loads an invoice from a JSON file. The current invoice is kept if the file is invalid. */
async function openJson(file) {
  try {
    setInvoice(parseInvoice(await file.text()));
  } catch (error) {
    alert(`Could not open that file.\n\n${error.message}`);
  }
}

/* ---------- JSON editor ---------- */

/** Opens the pop-up editor with the current invoice. */
function openEditor() {
  const text = $("#editorText");
  text.value = toJson(getInvoice());
  $("#editorError").textContent = "";
  $("#editor").showModal();

  // Start with the cursor at the top instead of the end.
  text.focus();
  text.setSelectionRange(0, 0);
  text.scrollTop = 0;
}

/** Applies the edited JSON, or keeps the editor open and shows what is wrong. */
function applyEditor() {
  try {
    setInvoice(parseInvoice($("#editorText").value));
    $("#editor").close();
  } catch (error) {
    $("#editorError").textContent = error.message;
  }
}

/* ---------- Events: invoice ---------- */

// Refresh after typing in any field.
$("#invoice").addEventListener("input", ({ target }) => {
  // Browsers leave a stray <br> behind in cleared text, which would hide the placeholder.
  if (!isInput(target) && !read(target)) target.replaceChildren();
  refresh();
});

// Keep the invoice number on one line.
$("[data-field=invoiceNumber]").addEventListener("keydown", (event) => {
  if (event.key === "Enter") event.preventDefault();
});

// Fill in today's date when marked as paid, and clear it when unmarked.
$("#paid").addEventListener("change", ({ target }) => {
  write($("[data-field=datePaid]"), target.checked ? today() : "");
  refresh();
});

// Add a line item and put the cursor in it.
$("#add").addEventListener("click", () => {
  const row = addItem();
  refresh();
  $("[data-item=description]", row).focus();
});

// Remove a line item. One listener on the table covers every row, including new ones.
$("#items").addEventListener("click", ({ target }) => {
  if (!target.closest("[data-remove]")) return;
  target.closest("tr").remove();
  refresh();
});

/* ---------- Events: toolbar and JSON editor ---------- */

// Ask first, because starting over cannot be undone.
$("#new").addEventListener("click", () => {
  if (confirm("Clear this invoice and start a new one?")) newInvoice();
});

// Click the hidden file input, which shows the browser's file picker.
$("#open").addEventListener("click", () => $("#file").click());

// Load the chosen file, then reset the input so the same file can be opened again.
$("#file").addEventListener("change", async ({ target }) => {
  if (target.files[0]) await openJson(target.files[0]);
  target.value = "";
});

// Open, close and apply the JSON editor.
$("#edit").addEventListener("click", openEditor);
$("#editorCancel").addEventListener("click", () => $("#editor").close());
$("#editorApply").addEventListener("click", applyEditor);

// Save or print the current invoice.
$("#save").addEventListener("click", saveJson);
$("#print").addEventListener("click", () => print());

/* ---------- Start ---------- */

makeEditable(document);
newInvoice();
