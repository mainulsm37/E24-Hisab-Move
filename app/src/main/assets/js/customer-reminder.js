/* E24 Page 16 — customer reminder and secure public statement links */
(() => {
  const getSelectedCustomer = () => {
    const db = window.db || {};
    const selectedId = db.selectedCustomerId;
    if (selectedId === null || selectedId === undefined || selectedId === "") return null;
    return (Array.isArray(db.customers) ? db.customers : []).find(
      customer => String(customer.id) === String(selectedId)
    ) || null;
  };
  const getCustomerTotals = customerId =>
    typeof window.customerTotals === "function" ? window.customerTotals(customerId) : { due: 0 };
  const getTransactions = () =>
    typeof window.validTransactions === "function" ? window.validTransactions() : [];
  const money = value => "৳ " + Number(value || 0).toLocaleString("bn-BD");
  const setText = (id, value) => {
    const element = document.getElementById(id);
    if (element) element.textContent = value;
  };
  const toast = (message, type = "info") => {
    if (typeof window.showToast === "function") window.showToast(message, type);
  };
  let generatedPublicLink = "";
  let generatedForCustomer = "";

  async function ensurePublicCustomerLink(customer) {
    if (!customer) throw new Error("আগে একজন গ্রাহক নির্বাচন করুন");
    if (generatedPublicLink && generatedForCustomer === String(customer.id)) return generatedPublicLink;
    const user = window.firebase && window.firebase.auth ? window.firebase.auth().currentUser : null;
    if (!user) throw new Error("আবার লগইন করুন");
    const idToken = await user.getIdToken();
    const response = await fetch("https://e24-qr-api.ah0788767.workers.dev/customer-links", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + idToken },
      body: JSON.stringify({ customerId: String(customer.id) })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success || !result.url) throw new Error(result.error || "লিংক তৈরি করা যায়নি");
    generatedPublicLink = result.url;
    generatedForCustomer = String(customer.id);
    const link = document.getElementById("e24-reminder-pay-link");
    if (link) {
      link.hidden = false;
      link.href = result.url;
      link.target = "_self";
      link.rel = "noopener noreferrer";
      link.textContent = "পে করুন " + result.url;
    }
    return result.url;
  }
  window.e24EnsurePublicCustomerLink = ensurePublicCustomerLink;

  window.e24CustomerReminderText = function () {
    const customer = getSelectedCustomer();
    if (!customer) return "";
    const totals = getCustomerTotals(customer.id);
    const shopName = String(window.e24OrgName || "E24 Hisab").trim() || "E24 Hisab";
    const payUrl = generatedForCustomer === String(customer.id) ? generatedPublicLink : "";
    return "বাকি " + money(totals.due) + "\n" + shopName + (payUrl ? "\nপে করুন " + payUrl : "");
  };

  window.e24RenderCustomerReminderPage = function () {
    const customer = getSelectedCustomer();
    const payLink = document.getElementById("e24-reminder-pay-link");
    const copyButton = document.getElementById("e24-reminder-copy");
    const avatarElement = document.getElementById("e24-reminder-avatar");
    const db = window.db || {};
    if (!customer) {
      generatedPublicLink = "";
      generatedForCustomer = "";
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
      .filter(transaction => String(transaction.customerId) === String(customer.id))
      .slice().sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")))[0] || null;
    if (avatarElement) {
      const photo = typeof customer.photo === "string" && customer.photo.length <= 512000 &&
        /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(customer.photo) ? customer.photo : "";
      if (photo) avatarElement.innerHTML = '<img src="' + photo + '" alt="">';
      else {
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
    const payUrl = generatedForCustomer === String(customer.id) ? generatedPublicLink : "";
    if (payLink) {
      payLink.hidden = false;
      payLink.href = payUrl || "#";
      payLink.textContent = payUrl ? "পে করুন " + payUrl : "পেমেন্ট লিংক তৈরি করুন";
      payLink.target = "_self";
      payLink.onclick = async event => {
        event.preventDefault();
        try {
          const url = payUrl || await ensurePublicCustomerLink(customer);
          window.location.assign(url);
        } catch (error) {
          toast(error.message || "লিংক তৈরি করা যায়নি", "error");
        }
      };
    }
    if (copyButton) copyButton.disabled = false;
  };

  window.e24CopyCustomerReminder = async function () {
    const customer = getSelectedCustomer();
    if (!customer) { toast("আগে একজন গ্রাহক নির্বাচন করুন", "error"); return; }
    try {
      const url = await ensurePublicCustomerLink(customer);
      await navigator.clipboard.writeText(url);
      toast("লিংক তৈরি ও কপি করা হয়েছে", "success");
    } catch (error) { toast(error.message || "লিংক কপি করা যায়নি", "error"); }
  };

  window.e24ShareCustomerReminder = async function () {
    const customer = getSelectedCustomer();
    if (!customer) { toast("আগে একজন গ্রাহক নির্বাচন করুন", "error"); return; }
    try {
      const url = await ensurePublicCustomerLink(customer);
      const text = "বাকি " + money(getCustomerTotals(customer.id).due) + "\n" +
        (String(window.e24OrgName || "E24 Hisab").trim() || "E24 Hisab") + "\n" + url;
      if (navigator.share) await navigator.share({ title: "তাগাদা মেসেজ", text });
      else { await navigator.clipboard.writeText(text); toast("তাগাদার তথ্য কপি হয়েছে", "success"); }
    } catch (error) {
      if (error && error.name !== "AbortError") toast(error.message || "শেয়ার করা যায়নি", "error");
    }
  };
})();
