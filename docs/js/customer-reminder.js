/* E24 Page 16 — customer reminder screen */
(() => {
  const getSelectedCustomer = () => {
    const db = window.db || {};
    const selectedId = db.selectedCustomerId;
    if (selectedId === null || selectedId === undefined || selectedId === "") return null;
    return (Array.isArray(db.customers) ? db.customers : []).find(
      (customer) => String(customer.id) === String(selectedId)
    ) || null;
  };
  const getCustomerTotals = (customerId) =>
    typeof window.customerTotals === "function" ? window.customerTotals(customerId) : { due: 0 };
  const getTransactions = () =>
    typeof window.validTransactions === "function" ? window.validTransactions() : [];
  const money = (value) => "৳ " + Number(value || 0).toLocaleString("bn-BD");
  const setText = (id, value) => {
    const element = document.getElementById(id);
    if (element) element.textContent = value;
  };
  const toast = (message, type = "info") => {
    if (typeof window.showToast === "function") window.showToast(message, type);
  };
  let generatedPublicLink = "";\n  let generatedForCustomer = "";\n  const getPayUrl = (customer) => {
    const value = String(customer?.paymentUrl || customer?.payUrl || customer?.paymentLink || "").trim();
    return /^https?:\/\//i.test(value) ? value : "";
  };
  async function ensurePublicCustomerLink(customer) {\n    if (!customer) throw new Error("আগে একজন গ্রাহক নির্বাচন করুন");\n    if (generatedPublicLink && generatedForCustomer === String(customer.id)) return generatedPublicLink;\n    const user = window.firebase && firebase.auth ? firebase.auth().currentUser : null;\n    if (!user) throw new Error("আবার লগইন করুন");\n    const idToken = await user.getIdToken();\n    const response = await fetch("https://e24-qr-api.ah0788767.workers.dev/customer-links", {\n      method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + idToken },\n      body: JSON.stringify({ customerId: String(customer.id) })\n    });\n    const result = await response.json().catch(() => ({}));\n    if (!response.ok || !result.success || !result.url) throw new Error(result.error || "লিংক তৈরি করা যায়নি");\n    generatedPublicLink = result.url; generatedForCustomer = String(customer.id);\n    const link = document.getElementById("e24-reminder-pay-link");\n    if (link) { link.hidden = false; link.href = result.url; link.target = "_blank"; link.rel = "noopener noreferrer"; link.textContent = "পে করুন " + result.url; }\n    return result.url;\n  }\n  window.e24CustomerReminderText = function () {
    const customer = getSelectedCustomer();
    if (!customer) return "";
    const totals = getCustomerTotals(customer.id);
    const shopName = String(window.e24OrgName || "E24 Hisab").trim() || "E24 Hisab";
    const payUrl = getPayUrl(customer);
    return "বাকি " + money(totals.due) + "\n" + shopName + (payUrl ? "\nপে করুন " + payUrl : "");
  };
  window.e24RenderCustomerReminderPage = function () {
    const customer = getSelectedCustomer();
    const payLink = document.getElementById("e24-reminder-pay-link");
    const copyButton = document.getElementById("e24-reminder-copy");
    const avatarElement = document.getElementById("e24-reminder-avatar");
    const db = window.db || {};
    if (!customer) {
      setText("e24-reminder-customer-name", "গ্রাহক নির্বাচন করুন");
      setText("e24-reminder-due", money(0));
      setText("e24-reminder-payment-due", money(0));
      setText("e24-reminder-last-tx", "—");
      setText("e24-reminder-business-name", String(window.e24OrgName || "E24 Hisab").trim() || "E24 Hisab");
      setText("e24-reminder-business-phone", "");
      setText("e24-reminder-sms-balance", Number(db.smsWalletBalance || 0).toLocaleString("bn-BD"));
      if (avatarElement) avatarElement.innerHTML = '<i class="fa-solid fa-user"></i>';
      if (payLink) { payLink.hidden = true; payLink.href = "#"; payLink.textContent = ""; }
      if (copyButton) copyButton.disabled = true;
      return;
    }
    const totals = getCustomerTotals(customer.id);
    const recent = getTransactions()
      .filter((transaction) => String(transaction.customerId) === String(customer.id))
      .slice().sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")))[0] || null;
    if (avatarElement) {
      const photo = typeof customer.photo === "string" && customer.photo.length <= 512000 &&
        /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(customer.photo) ? customer.photo : "";
      if (photo) {
        avatarElement.innerHTML = '<img src="' + photo + '" alt="">';
      } else {
        const name = String(customer.name || "").trim();
        const initials = /^[A-Za-z0-9]/.test(name)
          ? Array.from(name.split(/\s+/)[0]).slice(0, 2).join("").toUpperCase()
          : Array.from(name.replace(/\s+/g, "")).slice(0, 2).join("");
        avatarElement.textContent = initials || "•";
      }
    }
    setText("e24-reminder-customer-name", customer.name || "গ্রাহক");
    setText("e24-reminder-due", money(totals.due));
    setText("e24-reminder-payment-due", money(totals.due));
    setText("e24-reminder-last-tx", recent ? (recent.date || "আজ") : "—");
    setText("e24-reminder-business-name", String(window.e24OrgName || "E24 Hisab").trim() || "E24 Hisab");
    setText("e24-reminder-business-phone", String(window.e24OrgPhone || db.businessPhone || db.shopPhone || db.phone || "").trim());
    setText("e24-reminder-sms-balance", Number(db.smsWalletBalance || 0).toLocaleString("bn-BD"));
    const payUrl = getPayUrl(customer);
    if (payLink) { payLink.hidden = !payUrl; payLink.href = "#page-18"; payLink.textContent = payUrl ? "পে করুন " + payUrl : ""; payLink.onclick = (event) => { event.preventDefault(); if (typeof window.e24OpenCustomerStatement === "function") window.e24OpenCustomerStatement(); }; }
    if (copyButton) copyButton.disabled = !payUrl;
  };
  window.e24CopyCustomerReminder = async function () {
    const customer = getSelectedCustomer();
    if (!customer) { toast("আগে একজন গ্রাহক নির্বাচন করুন", "error"); return; }
    const payUrl = getPayUrl(customer);
    if (!payUrl) { toast("এই গ্রাহকের পেমেন্ট লিংক পাওয়া যায়নি", "error"); return; }
    try { await navigator.clipboard.writeText(payUrl); toast("লিংক কপি করা হয়েছে", "success"); }
    catch (_) { toast("লিংক কপি করা যায়নি", "error"); }
  };
  window.e24ShareCustomerReminder = async function () {
    const reminderText = window.e24CustomerReminderText();
    if (!reminderText) { toast("আগে একজন গ্রাহক নির্বাচন করুন", "error"); return; }
    if (navigator.share) {
      try { await navigator.share({ title: "তাগাদা মেসেজ", text: reminderText }); }
      catch (error) { if (error && error.name !== "AbortError") toast("শেয়ার করা যায়নি", "error"); }
    } else {
      try { await navigator.clipboard.writeText(reminderText); toast("তাগাদার তথ্য কপি হয়েছে", "success"); }
      catch (_) { toast("শেয়ার করা যায়নি", "error"); }
    }
  };
})();