/* Page 12 renderer. Live customer data is supplied by app.js. */
(() => {
  "use strict";
  const root = document.getElementById("page-12");
  if (!root || window.E24CustomerReport) return;
  const validPhoto = (v) => typeof v === "string" && v.length <= 512000 && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(v);
  function render(data) {
    const rowsHost = root.querySelector("#customer-report-rows");
    if (!rowsHost) return;
    const customer = data && data.customer;
    const name = root.querySelector("#e24-cr-customer-name");
    const balanceLabel = root.querySelector("#e24-cr-current-balance");
    const avatar = root.querySelector("#e24-cr-avatar");
    const total = root.querySelector("#e24-cr-total");
    if (!customer) {
      if (name) name.textContent = "গ্রাহক নির্বাচন করুন";
      if (balanceLabel) balanceLabel.textContent = "বর্তমান হিসাব নেই";
      if (avatar) avatar.innerHTML = '<i class="fa-solid fa-user" aria-hidden="true"></i>';
      rowsHost.innerHTML = '<div class="customer-report-empty">প্রথমে একজন গ্রাহক নির্বাচন করুন।</div>';
      if (total) total.hidden = true;
      return;
    }
    const esc = typeof data.esc === "function" ? data.esc : (v) => String(v ?? "");
    const money = typeof data.money === "function" ? data.money : (v) => "৳ " + Number(v || 0).toLocaleString("en-IN");
    const transactions = Array.isArray(data.transactions) ? data.transactions : [];
    let balance = 0, given = 0, received = 0;
    const mapped = transactions.map((tx) => {
      const amount = Number(tx.amount) || 0, paid = Number(tx.paid) || 0;
      if (tx.type === "বাকি") { balance += amount - paid; given += amount; received += paid; }
      else if (tx.type === "জমা") { balance -= amount; received += amount; }
      return { ...tx, _balance: balance };
    }).reverse();
    if (name) name.textContent = customer.name || "গ্রাহক";
    if (balanceLabel) balanceLabel.textContent = balance > 0 ? "বর্তমান বাকি " + money(balance) : balance < 0 ? "অগ্রিম জমা " + money(Math.abs(balance)) : "বর্তমান হিসাব পরিশোধিত";
    if (avatar) avatar.innerHTML = validPhoto(customer.photo) ? '<img src="' + esc(customer.photo) + '" alt="">' : '<i class="fa-solid fa-user" aria-hidden="true"></i>';
    if (!mapped.length) rowsHost.innerHTML = '<div class="customer-report-empty">এই গ্রাহকের কোনো লেনদেন নেই</div>';
    else rowsHost.innerHTML = mapped.map((tx) => {
      const parsed = typeof data.reportDate === "function" ? data.reportDate(tx.date) : null;
      const date = parsed && !Number.isNaN(parsed.getTime()) ? parsed.toLocaleDateString("bn-BD", {day:"numeric",month:"long",year:"numeric"}) : esc(tx.date || "তারিখ নেই");
      const image = validPhoto(tx.image) ? '<img class="customer-report-image" src="' + esc(tx.image) + '" alt="লেনদেনের ছবি">' : tx.id ? '<img class="customer-report-image" data-e24-image-id="' + esc(tx.id) + '" alt="লেনদেনের ছবি" hidden>' : "";
      const note = tx.note ? '<div class="customer-report-note">' + esc(tx.note) + '</div>' : "";
      const due = tx._balance > 0 ? "বাকি " + money(tx._balance) : tx._balance < 0 ? "অগ্রিম " + money(Math.abs(tx._balance)) : "পরিশোধিত";
      const balanceClass = tx._balance < 0 ? "customer-report-balance advance" : "customer-report-balance";
      const sale = tx.type === "বাকি" ? Number(tx.amount) || 0 : 0;
      const paid = tx.type === "বাকি" ? Number(tx.paid) || 0 : tx.type === "জমা" ? Number(tx.amount) || 0 : 0;
      return '<div class="customer-report-row" data-txid="' + esc(tx.id) + '" role="button" tabindex="0" aria-label="লেনদেনের বিস্তারিত দেখুন"><div class="customer-report-cell customer-report-detail"><div class="customer-report-date">' + date + '</div><div class="customer-report-time">' + esc(tx.time || "সময় সংরক্ষিত নেই") + '</div>' + note + image + '<div class="' + balanceClass + '">' + due + '</div></div><div class="customer-report-cell customer-report-amount customer-report-sale">' + (sale ? money(sale) : "—") + '</div><div class="customer-report-cell customer-report-amount customer-report-paid">' + (paid ? money(paid) : "—") + '</div></div>';
    }).join("");
    if (total) total.hidden = !mapped.length;
    const givenEl = root.querySelector("#e24-cr-total-given"), receivedEl = root.querySelector("#e24-cr-total-received");
    if (givenEl) givenEl.textContent = money(given);
    if (receivedEl) receivedEl.textContent = money(received);
    if (typeof data.loadImages === "function") data.loadImages(rowsHost);
  }
  function bind() {
    root.querySelector("#e24-cr-back")?.addEventListener("click", () => window.e24HandleHeaderBack?.());
    root.querySelector("#e24-cr-download")?.addEventListener("click", () => window.printCustomerReport?.());
    root.querySelector("#e24-cr-reminder")?.addEventListener("click", () => window.e24OpenCustomerMessage?.());
  }
  window.E24CustomerReport = { render };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind, {once:true}); else bind();
})();
