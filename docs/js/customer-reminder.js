/* E24 Page 16 — customer reminder screen */
(() => {
  const getSelectedCustomer = () =>
    typeof window.selected === "function" ? window.selected() : null;
  const getCustomerTotals = (customerId) =>
    typeof window.customerTotals === "function"
      ? window.customerTotals(customerId)
      : { due: 0 };
  const getTransactions = () =>
    typeof window.validTransactions === "function"
      ? window.validTransactions()
      : [];
  const money = (value) =>
    "৳ " + Number(value || 0).toLocaleString("en-IN");
  const setText = (id, value) => {
    const element = document.getElementById(id);
    if (element) element.textContent = value;
  };
  const toast = (message, type) => {
    if (typeof window.showToast === "function") window.showToast(message, type);
  };

  window.e24CustomerReminderText = function () {
    const customer = getSelectedCustomer();
    if (!customer) return "";
    const totals = getCustomerTotals(customer.id);
    return "সম্মানিত " + (customer.name || "গ্রাহক") +
      ", আপনার বর্তমান বকেয়া " + money(totals.due) +
      "। অনুগ্রহ করে সুবিধামতো পরিশোধ করুন।\\n— " +
      String(window.e24OrgName || "E24 Hisab").trim();
  };

  window.e24RenderCustomerReminderPage = function () {
    const customer = getSelectedCustomer();
    if (!customer) {
      setText("e24-reminder-customer-name", "গ্রাহক নির্বাচন করা হয়নি");
      setText("e24-reminder-customer-phone", "গ্রাহক তালিকা থেকে নির্বাচন করুন");
      setText("e24-reminder-due", money(0));
      setText("e24-reminder-last-tx", "সর্বশেষ লেনদেন: পাওয়া যায়নি");
      setText("e24-reminder-payment-due", money(0));
      setText("e24-reminder-business-name", String(window.e24OrgName || "E24 Hisab").trim());
      setText("e24-reminder-business-phone", "");
      setText("e24-reminder-sms-balance", "০");
      const emptyPayLink = document.getElementById("e24-reminder-pay-link");
      if (emptyPayLink) {
        emptyPayLink.hidden = true;
        emptyPayLink.href = "#";
        emptyPayLink.textContent = "";
      }
      return;
    }

    const totals = getCustomerTotals(customer.id);
    const recent = getTransactions()
      .filter((transaction) => String(transaction.customerId) === String(customer.id))
      .slice()
      .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")))[0];
    const avatarElement = document.getElementById("e24-reminder-avatar");
    if (avatarElement) {
      const photo = typeof customer.photo === "string" &&
        customer.photo.length <= 512000 &&
        /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(customer.photo)
        ? customer.photo
        : "";
      avatarElement.innerHTML = photo
        ? '<img src="' + photo + '" alt="গ্রাহকের ছবি">'
        : '<i class="fa-solid fa-user"></i>';
    }
    setText("e24-reminder-customer-name", customer.name || "গ্রাহক");
    setText("e24-reminder-due", money(totals.due));
    setText("e24-reminder-payment-due", money(totals.due));
    setText("e24-reminder-last-tx", recent ? (recent.date || "আজ") : "আজ");
    setText("e24-reminder-business-name", String(window.e24OrgName || "E24 Hisab").trim());
    const db = window.db || {};
    setText("e24-reminder-business-phone", String(
      window.e24OrgPhone || db.businessPhone || db.shopPhone || db.phone || ""
    ).trim());
    setText("e24-reminder-sms-balance",
      Number(db.smsWalletBalance || 0).toLocaleString("bn-BD"));

    const payUrl = String(
      customer.paymentUrl || customer.payUrl || customer.paymentLink || ""
    ).trim();
    const payLink = document.getElementById("e24-reminder-pay-link");
    if (payLink) {
      payLink.hidden = !payUrl;
      payLink.href = payUrl || "#";
      payLink.textContent = payUrl ? "পে করুন " + payUrl : "";
    }
  };

  window.e24CopyCustomerReminder = async function () {
    const reminderText = window.e24CustomerReminderText();
    if (!reminderText) {
      toast("গ্রাহক নির্বাচন করা হয়নি", "error");
      return;
    }
    try {
      await navigator.clipboard.writeText(reminderText);
      toast("তাগাদার তথ্য কপি হয়েছে", "success");
    } catch (_) {
      toast("কপি করা যায়নি", "error");
    }
  };

  window.e24ShareCustomerReminder = async function () {
    const reminderText = window.e24CustomerReminderText();
    if (!reminderText) {
      toast("গ্রাহক নির্বাচন করা হয়নি", "error");
      return;
    }
    if (navigator.share) {
      try {
        await navigator.share({ title: "E24 Hisab — তাগাদা", text: reminderText });
      } catch (error) {
        if (error && error.name !== "AbortError") {
          toast("শেয়ার করা যায়নি", "error");
        }
      }
    } else {
      window.e24CopyCustomerReminder();
    }
  };
})();
