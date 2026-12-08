/* E24 Page 12 report renderer — loaded before app.js */
(function () {
  "use strict";

  /* STEP 1: Render the selected customer report into the Page 12 table. */
  function renderCustomerReport(options) {
    const list = document.getElementById("customer-report-rows");
    const totalFooter = document.getElementById("customer-report-total");
    if (!list || !totalFooter) return;

    const customer = options && options.customer;
    const rows = (options && options.rows) || [];
    const money = options.money || ((value) => String(value || 0));
    const esc = options.esc || ((value) => String(value ?? ""));
    const dateParser = options.reportDate || (() => null);
    const loadImages = options.loadImages || (() => {});

    if (!customer) {
      list.innerHTML = '<tr><td class="e24-report-empty" colspan="3">প্রথমে একজন গ্রাহক নির্বাচন করুন।</td></tr>';
      totalFooter.innerHTML = "";
      return;
    }

    const name = String(customer.name || "গ্রাহক");
    const nameNode = document.getElementById("e24-report-customer-name");
    const avatarNode = document.getElementById("e24-report-avatar");
    const balanceNode = document.getElementById("e24-report-customer-balance");
    if (nameNode) nameNode.textContent = name;
    if (avatarNode) avatarNode.textContent = Array.from(name.trim()).slice(0, 2).join("") || "গ্রা";
    if (balanceNode) balanceNode.textContent = money(rows.reduce((balance, transaction) => {
      if (transaction.type === "বাকি") return balance + (Number(transaction.amount) || 0) - (Number(transaction.paid) || 0);
      if (transaction.type === "জমা") return balance - (Number(transaction.amount) || 0);
      return balance;
    }, 0));

    const downloadButton = document.getElementById("e24-report-download");
    if (downloadButton) downloadButton.onclick = () => {
      if (typeof window.printCustomerReport === "function") window.printCustomerReport();
    };

    /* STEP 2: Calculate the report totals from the transaction records. */
    let totalGave = 0;
    let totalGot = 0;
    rows.forEach((transaction) => {
      if (transaction.type === "বাকি") {
        totalGave += Number(transaction.amount) || 0;
        totalGot += Number(transaction.paid) || 0;
      } else if (transaction.type === "জমা") {
        totalGot += Number(transaction.amount) || 0;
      }
    });

    /* STEP 3: Build each transaction row, including date, note, image, and balance. */
    const bodyRows = rows.map((transaction) => {
      const parsed = dateParser(transaction.date);
      const dateLabel = parsed
        ? parsed.toLocaleDateString("bn-BD", { day: "numeric", month: "long", year: "numeric" })
        : esc(transaction.date || "তারিখ নেই");
      const timeLabel = transaction.time ? esc(transaction.time) : "সময় সংরক্ষিত নেই";
      const validImage = typeof transaction.image === "string" &&
        /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(transaction.image);
      const image = '<img class="customer-report-image" ' +
        (validImage
          ? 'src="' + transaction.image + '"'
          : 'style="width:1px;height:1px;opacity:0" data-e24-image-id="' + esc(transaction.id) + '"') +
        ' alt="লেনদেনের ছবি">';
      const note = transaction.note
        ? '<div class="e24-report-note">' + esc(transaction.note) + '</div>'
        : "";
      const dueLabel = transaction._balance > 0
        ? "পাবো " + money(transaction._balance)
        : transaction._balance < 0
          ? "অগ্রিম " + money(Math.abs(transaction._balance))
          : "পরিশোধিত";
      const balanceClass = transaction._balance < 0
        ? "e24-report-balance advance"
        : "e24-report-balance";
      const gave = transaction.type === "বাকি" ? money(transaction.amount) : "—";
      const got = transaction.type === "বাকি"
        ? (Number(transaction.paid) > 0 ? money(transaction.paid) : "—")
        : transaction.type === "জমা" ? money(transaction.amount) : "—";

      return '<tr class="customer-report-row" data-txid="' + esc(transaction.id) +
        '" tabindex="0" role="button" aria-label="লেনদেনের বিস্তারিত ও এডিট দেখুন">' +
        '<td><div class="e24-report-details">' +
        '<span class="e24-report-date">' + dateLabel + '</span>' +
        '<span class="e24-report-time">' + timeLabel + '</span>' +
        note + image +
        '<span class="' + balanceClass + '">' + dueLabel + '</span>' +
        '</div></td>' +
        '<td class="e24-report-gave">' + gave + '</td>' +
        '<td class="e24-report-got">' + got + '</td>' +
        '</tr>';
    });

    if (bodyRows.length) {
      list.innerHTML = bodyRows.join("");
      totalFooter.innerHTML =
        '<tr class="e24-report-total">' +
        '<td class="e24-report-total-label">মোট</td>' +
        '<td class="e24-report-gave">' + money(totalGave) + '</td>' +
        '<td class="e24-report-got">' + money(totalGot) + '</td>' +
        '</tr>';
    } else {
      list.innerHTML = '<tr><td class="e24-report-empty" colspan="3">এই গ্রাহকের কোনো লেনদেন নেই</td></tr>';
      totalFooter.innerHTML = "";
    }

    /* STEP 4: Finish rendering and attach the report action handlers. */
    loadImages(list);
    bindReportActions(customer, rows, totalGave, totalGot);
  }

  /* STEP 5: Prepare the text shared by the report-share and reminder actions. */
  function makeShareText(customer, rows, totalGave, totalGot) {
    const name = customer && customer.name ? customer.name : "গ্রাহক";
    const due = totalGave - totalGot;
    const organizationName = String(window.e24OrgName || "").trim() || "E24 Hisab";
    return [
      "লেনদেনের রিপোর্ট",
      "প্রতিষ্ঠান: " + organizationName,
      "গ্রাহক: " + name,
      "মোট বিক্রি করলাম: " + totalGave.toLocaleString("bn-BD") + " টাকা",
      "মোট জমা নিলাম: " + totalGot.toLocaleString("bn-BD") + " টাকা",
      (due >= 0 ? "বর্তমান পাওনা: " : "অগ্রিম জমা: ") + Math.abs(due).toLocaleString("bn-BD") + " টাকা",
      "মোট লেনদেন: " + rows.length
    ].join("\n");
  }

  /* STEP 6: Connect the share toggle, share button, and reminder message. */
  function bindReportActions(customer, rows, totalGave, totalGot) {
    const toggle = document.getElementById("e24-report-share-toggle");
    const shareButton = document.getElementById("e24-report-share-button");
    const reminderButton = document.getElementById("e24-report-reminder");
    if (!toggle || !shareButton || !reminderButton) return;

    const shareText = makeShareText(customer, rows, totalGave, totalGot);
    shareButton.hidden = !toggle.checked;
    toggle.onchange = () => {
      shareButton.hidden = !toggle.checked;
    };

    const share = async (text) => {
      const title = (String(window.e24OrgName || "").trim() || "E24 Hisab") + " রিপোর্ট";

      // Android WebView does not consistently expose navigator.share; use the native chooser.
      if (window.AndroidShare && typeof window.AndroidShare.shareText === "function") {
        try {
          window.AndroidShare.shareText(title, text);
          return;
        } catch (_) {}
      }

      if (navigator.share) {
        try {
          await navigator.share({ title, text });
          return;
        } catch (error) {
          if (error && error.name === "AbortError") return;
        }
      }

      if (navigator.clipboard && navigator.clipboard.writeText) {
        try {
          await navigator.clipboard.writeText(text);
          if (typeof window.showToast === "function") window.showToast("রিপোর্ট কপি হয়েছে");
          return;
        } catch (_) {}
      }
      window.prompt("রিপোর্ট কপি করুন", text);
    };

    shareButton.onclick = () => {
      if (toggle.checked) share(shareText);
    };

    reminderButton.onclick = () => {
      const due = totalGave - totalGot;
      if (due <= 0) {
        if (typeof window.showToast === "function") window.showToast("এই গ্রাহকের কোনো বকেয়া নেই");
        else alert("এই গ্রাহকের কোনো বকেয়া নেই");
        return;
      }
      const reminder = "প্রিয় " + (customer.name || "গ্রাহক") +
        ", আপনার কাছে " + due.toLocaleString("bn-BD") +
        " টাকা বকেয়া রয়েছে। অনুগ্রহ করে পরিশোধ করে হিসাবটি হালনাগাদ করতে সহযোগিতা করুন।";
      const phone = String(customer.phone || "").replace(/[^0-9+]/g, "");
      if (phone) {
        const normalizedPhone = phone.startsWith("+") ? phone : (phone.startsWith("0") ? "88" + phone : phone);
        window.location.href = "sms:" + normalizedPhone + "?body=" + encodeURIComponent(reminder);
      } else {
        share(reminder);
      }
    };
  }

  /* STEP 7: Expose the renderer for the main application controller. */
  window.E24CustomerReport = { renderCustomerReport };
})();
