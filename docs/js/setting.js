function e24ReadSettings() {
  try {
    return JSON.parse(localStorage.getItem("e24-app-settings") || "{}");
  } catch (_) {
    return {};
  }
}
let e24PendingProfilePhoto = null;
let e24PendingEmailChangeToken = null;
window.e24OrgName = "";
function e24SetProfilePhotoPreview(dataUrl) {
  const preview = document.getElementById("e24-profile-photo-preview");
  if (!preview) return;
  preview.innerHTML = "";
  if (dataUrl) {
    const img = document.createElement("img");
    img.src = dataUrl;
    img.alt = "প্রোফাইল ছবি";
    img.style.cssText = "width:100%;height:100%;object-fit:cover";
    preview.appendChild(img);
  } else preview.innerHTML = '<i class="fa-solid fa-user"></i>';
}
function e24PrepareProfilePhoto(file) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type || !file.type.startsWith("image/"))
      return reject(new Error("INVALID_IMAGE"));
    if (file.size > 5 * 1024 * 1024) return reject(new Error("FILE_TOO_LARGE"));
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("READ_FAILED"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("IMAGE_FAILED"));
      img.onload = () => {
        const scale = Math.min(1, 256 / Math.max(img.width, img.height)),
          canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        let quality = 0.78,
          data = canvas.toDataURL("image/jpeg", quality);
        while (data.length > 320000 && quality > 0.35) {
          quality -= 0.08;
          data = canvas.toDataURL("image/jpeg", quality);
        }
        if (data.length > 320000) return reject(new Error("IMAGE_TOO_LARGE"));
        resolve(data);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}
function e24LockDebugRecord(eventName, details) {
  try {
    const key = "e24-lock-debug-events";
    const entries = JSON.parse(localStorage.getItem(key) || "[]");
    entries.push({ at: new Date().toISOString(), event: String(eventName || "unknown"), details: details || {} });
    localStorage.setItem(key, JSON.stringify(entries.slice(-50)));
  } catch (_) {}
}
function e24ExportLockDebugLog() {
  try {
    e24LockDebugRecord("manual-export-requested");
    let native = {};
    if (window.AndroidBiometricLock && typeof window.AndroidBiometricLock.getDiagnostics === "function") {
      try { native = JSON.parse(window.AndroidBiometricLock.getDiagnostics() || "{}"); }
      catch (error) { native = { bridgeError: String(error && error.message || error) }; }
    } else {
      native = { bridgeAvailable: false, note: "AndroidBiometricLock diagnostics bridge unavailable" };
    }
    const jsEvents = JSON.parse(localStorage.getItem("e24-lock-debug-events") || "[]");
    const report = {
      app: "E24 Hisab App Lock Diagnostic",
      exportedAt: new Date().toISOString(),
      privacy: "Contains lock state diagnostics only; no PIN or PIN hash is exported.",
      native,
      javascriptEvents: jsEvents
    };
    const json = JSON.stringify(report, null, 2);
    const filename = "e24-app-lock-debug-" + new Date().toISOString().replace(/[:.]/g, "-") + ".json";
    if (window.AndroidBackup && typeof window.AndroidBackup.saveBackup === "function") {
      window.AndroidBackup.saveBackup(json, filename);
      showToast("App Lock Debug Log সংরক্ষণ করুন");
      return;
    }
    const blob = new Blob([json], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename; a.style.display = "none";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    showToast("Debug Log ডাউনলোড শুরু হয়েছে");
  } catch (error) {
    console.error("E24 lock debug export failed", error);
    showToast("Debug Log তৈরি হয়নি");
  }
}
window.e24ExportLockDebugLog = e24ExportLockDebugLog;
document.addEventListener("click", (event) => {
  const button = event.target && event.target.closest ? event.target.closest("#e24-export-lock-debug") : null;
  if (!button) return;
  event.preventDefault();
  e24ExportLockDebugLog();
});

function e24SetupSettings() {
  e24RenderPaymentSettings();
  const s = e24ReadSettings(),
    dark = document.getElementById("e24-settings-dark"),
    notice = document.getElementById("e24-settings-notifications"),
    language = document.getElementById("e24-settings-language"),
    restore = document.getElementById("e24-restore-file"),
    photoInput = document.getElementById("e24-profile-photo-file");
  const biometricLock = document.getElementById("e24-settings-biometric-lock");
  const appPinSetup = document.getElementById("e24-app-pin-setup");
  if (dark) {
    dark.checked = !!s.dark;
    dark.onchange = () => {
      const v = e24ReadSettings();
      v.dark = dark.checked;
      localStorage.setItem("e24-app-settings", JSON.stringify(v));
      document
        .querySelector(".phone-screen")
        ?.classList.toggle("e24-dark", dark.checked);
    };
  }
  if (notice) {
    notice.checked = s.notifications !== false;
    notice.onchange = () => {
      const v = e24ReadSettings();
      v.notifications = notice.checked;
      localStorage.setItem("e24-app-settings", JSON.stringify(v));
      showToast("নোটিফিকেশন পছন্দ সংরক্ষিত হয়েছে");
    };
  }
  if (biometricLock) {
    const nativeLock = window.AndroidBiometricLock;
    const supported = !!(nativeLock && nativeLock.isAvailable());
    e24LockDebugRecord("settings-initialized", {
      bridgeAvailable: !!nativeLock,
      biometricAvailable: supported,
      hasPin: !!(nativeLock && nativeLock.hasPin()),
      savedEnabled: !!(nativeLock && nativeLock.isEnabled())
    });
    biometricLock.disabled = !supported;
    // If no biometric is enrolled, clear any previously saved ON value too.
    // Otherwise the native PIN screen could appear while this switch is OFF.
    if (!supported && nativeLock && nativeLock.isEnabled()) {
      nativeLock.setEnabled(false);
    }
    biometricLock.checked = supported && nativeLock.isEnabled();
    biometricLock.onchange = () => {
      if (!supported) {
        biometricLock.checked = false;
        showToast("এই ফোনে Fingerprint / Face Unlock সেটআপ নেই।");
        return;
      }
      if (biometricLock.checked && !nativeLock.hasPin()) {
        biometricLock.checked = false;
        showToast("Fingerprint Lock চালু করার আগে ৪ সংখ্যার App PIN সেট করুন।");
        return;
      }
      e24LockDebugRecord("checkbox-changed", {
        requestedEnabled: biometricLock.checked,
        biometricAvailable: supported,
        hasPin: !!nativeLock.hasPin(),
        savedEnabledBeforeCall: !!nativeLock.isEnabled()
      });
      nativeLock.setEnabled(biometricLock.checked);
      window.setTimeout(() => e24LockDebugRecord("checkbox-state-after-500ms", {
        checkboxChecked: biometricLock.checked,
        savedEnabled: !!nativeLock.isEnabled(),
        hasPin: !!nativeLock.hasPin(),
        biometricAvailable: !!nativeLock.isAvailable()
      }), 500);
      showToast(biometricLock.checked
        ? "অ্যাপ থেকে বের হলে Biometric Lock চালু হবে"
        : "Biometric Lock বন্ধ করা হয়েছে");
    };
  }
  if (language) {
    language.value = "bn";
    language.onchange = () => showToast("বর্তমানে বাংলা ভাষা চালু আছে");
  }
  if (photoInput)
    photoInput.addEventListener("change", async () => {
      const file = photoInput.files && photoInput.files[0];
      if (!file) return;
      try {
        e24PendingProfilePhoto = await e24PrepareProfilePhoto(file);
        e24SetProfilePhotoPreview(e24PendingProfilePhoto);
        showToast("ছবি প্রস্তুত হয়েছে। প্রোফাইল সংরক্ষণ করুন।");
      } catch (err) {
        photoInput.value = "";
        showToast(
          err.message === "FILE_TOO_LARGE"
            ? "ছবির ফাইল ৫ MB-এর কম হতে হবে।"
            : "ছবিটি ব্যবহার করা যাচ্ছে না। অন্য ছবি দিন।",
        );
      }
    });
  document
    .querySelector(".phone-screen")
    ?.classList.toggle("e24-dark", !!s.dark);
  if (restore) restore.addEventListener("change", e24RestoreBackup);
}

// Delegate the profile-save click so it also works if the settings fragment
// is inserted or rebuilt after the initial settings setup.
document.addEventListener("click", (event) => {
  const target = event.target;
  const button = target && target.closest
    ? target.closest("#e24-save-profile")
    : null;
  if (!button) return;
  event.preventDefault();
  e24SaveProfile().catch((error) => {
    console.error('E24 profile save handler failed:', error);
    showToast('প্রোফাইল সংরক্ষণ হয়নি: ' + (error.code || error.message || 'অজানা সমস্যা'));
  });
});

async function e24SaveProfile() {
  let saveButton = null;
  try {
    const user = firebase.auth().currentUser;
    if (!user) {
      showToast("আগে লগইন করুন");
      return;
    }
    const store = firebase.firestore();
    const name = (document.getElementById("e24-settings-name")?.value || "").trim();
    const mobile = (document.getElementById("e24-settings-mobile")?.value || "").trim();
    const organizationName = (document.getElementById("e24-settings-organization")?.value || "").trim();
    saveButton = document.getElementById("e24-save-profile");
    if (saveButton) {
      saveButton.disabled = true;
      saveButton.textContent = "সংরক্ষণ হচ্ছে...";
    }
    const profileRef = store.collection("users").doc(user.uid);
    await user.getIdToken(true);
    const profileData = {
      email: user.email || "",
      emailVerified: !!user.emailVerified,
      name,
      mobile,
      organizationName,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
    };
    if (e24PendingProfilePhoto) profileData.profilePhotoData = e24PendingProfilePhoto;
    await profileRef.set(profileData, { merge: true });
    const saved = await profileRef.get({ source: "server" });
    if (!saved.exists) throw new Error("PROFILE_NOT_FOUND_AFTER_SAVE");
    const verified = saved.data() || {};
    if ((verified.name || "") !== name || (verified.mobile || "") !== mobile ||
        (verified.organizationName || "") !== organizationName) {
      throw new Error("PROFILE_SAVE_NOT_VERIFIED");
    }
    document.getElementById("e24-settings-name").value = verified.name || "";
    document.getElementById("e24-settings-mobile").value = verified.mobile || "";
    document.getElementById("e24-settings-organization").value = verified.organizationName || "";
    if (verified.profilePhotoData) e24SetProfilePhotoPreview(verified.profilePhotoData);
    window.e24OrgName = (verified.organizationName || "").trim();
    e24PendingProfilePhoto = null;
    switchPage("1");
    showToast("প্রোফাইল সংরক্ষিত হয়েছে");
  } catch (e) {
    console.error("E24 profile save failed:", e);
    showToast("প্রোফাইল সংরক্ষণ হয়নি: " + (e.code || e.message || "অজানা সমস্যা"));
  } finally {
    if (saveButton) {
      saveButton.disabled = false;
      saveButton.textContent = "প্রোফাইল সংরক্ষণ";
    }
  }
}
async function e24GetReauthenticatedUser() {
  const user = firebase.auth().currentUser;
  const currentPassword = document.getElementById("e24-account-current-password")?.value || "";
  if (!user || !user.email) throw new Error("AUTH_REQUIRED");
  if (!currentPassword) throw new Error("CURRENT_PASSWORD_REQUIRED");
  const credential = firebase.auth.EmailAuthProvider.credential(user.email, currentPassword);
  await user.reauthenticateWithCredential(credential);
  return user;
}
async function e24ChangeEmail() {
  const emailField = document.getElementById("e24-account-new-email");
  const email = (emailField?.value || "").trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showToast("সঠিক নতুন Email লিখুন");
  const button = document.getElementById("e24-account-change-email");
  if (button) button.disabled = true;
  try {
    const user = await e24GetReauthenticatedUser();
    if (email === String(user.email || "").toLowerCase()) throw new Error("EMAIL_UNCHANGED");
    const idToken = await user.getIdToken(true);
    const response = await fetch("https://floral-mouse-c0eae24-hisab-otp.ah0788767.workers.dev/send-email-change-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + idToken },
      body: JSON.stringify({ newEmail: email })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success) {
      const error = new Error(result.message || "OTP_SEND_FAILED");
      error.status = response.status;
      throw error;
    }
    e24PendingEmailChangeToken = idToken;
    const otpWrap = document.getElementById("e24-account-email-otp-wrap");
    if (otpWrap) otpWrap.hidden = false;
    const otpField = document.getElementById("e24-account-email-otp");
    if (otpField) { otpField.value = ""; otpField.focus(); }
    const current = document.getElementById("e24-account-current-password");
    if (current) current.value = "";
    showToast("নতুন Email-এ ৬ সংখ্যার OTP পাঠানো হয়েছে");
  } catch (e) {
    console.error("E24 admin email OTP send failed:", e);
    const messages = {
      "auth/wrong-password": "বর্তমান Password সঠিক নয়।",
      "auth/invalid-credential": "বর্তমান Password সঠিক নয়।",
      "auth/requires-recent-login": "পুনরায় লগইন করে আবার চেষ্টা করুন।",
      "auth/email-already-in-use": "এই Email দিয়ে আগে থেকেই অ্যাকাউন্ট আছে।",
      EMAIL_UNCHANGED: "এটি আপনার বর্তমান Email।",
      CURRENT_PASSWORD_REQUIRED: "বর্তমান Password লিখুন।",
      AUTH_REQUIRED: "আগে লগইন করুন।"
    };
    showToast(messages[e.code || e.message] || e.message || "OTP পাঠানো যায়নি।");
  } finally { if (button) button.disabled = false; }
}
async function e24VerifyEmailChangeOTP() {
  const email = (document.getElementById("e24-account-new-email")?.value || "").trim().toLowerCase();
  const otp = (document.getElementById("e24-account-email-otp")?.value || "").trim();
  if (!e24PendingEmailChangeToken) return showToast("আগে OTP পাঠান।");
  if (!/^\d{6}$/.test(otp)) return showToast("৬ সংখ্যার OTP লিখুন।");
  const button = document.getElementById("e24-account-verify-email-otp");
  if (button) button.disabled = true;
  try {
    const response = await fetch("https://floral-mouse-c0eae24-hisab-otp.ah0788767.workers.dev/verify-email-change-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + e24PendingEmailChangeToken },
      body: JSON.stringify({ newEmail: email, otp })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success) throw new Error(result.message || "OTP_VERIFY_FAILED");
    // The Worker updates Firebase Auth and Firestore with Admin privileges.
    // Do not reload the old client session after the server-side email update.
    const display = document.getElementById("e24-account-email");
    if (display) display.textContent = result.email || email;
    const otpWrap = document.getElementById("e24-account-email-otp-wrap");
    if (otpWrap) otpWrap.hidden = true;
    ["e24-account-email-otp", "e24-account-new-email", "e24-account-current-password"].forEach(id => {
      const field = document.getElementById(id); if (field) field.value = "";
    });
    e24PendingEmailChangeToken = null;
    if (result.profileSynced === false) {
      console.warn("E24 email changed but Firestore profile sync was not confirmed.");
    }
    showToast(
      result.profileSynced === false
        ? "Email পরিবর্তন হয়েছে, তবে Profile sync হয়নি। Worker logs পরীক্ষা করুন।"
        : "Email পরিবর্তন ও verification সম্পন্ন। নতুন Email দিয়ে আবার Login করুন।"
    );
    // Start a fresh Firebase session; the previous ID token may no longer be valid.
    try {
      await firebase.auth().signOut();
    } catch (signOutError) {
      console.warn("E24 sign-out after email change failed:", signOutError);
    }
  } catch (e) {
    console.error("E24 admin email OTP verification failed:", e);
    showToast(e.message || "OTP যাচাই করা যায়নি।");
  } finally { if (button) button.disabled = false; }
}
async function e24ChangePassword() {
  const next = document.getElementById("e24-account-new-password")?.value || "";
  const confirmNext = document.getElementById("e24-account-confirm-password")?.value || "";
  if (next.length < 6) return showToast("নতুন Password কমপক্ষে ৬ অক্ষরের হতে হবে");
  if (next !== confirmNext) return showToast("নতুন Password ও Confirm Password মিলছে না");
  const button = document.getElementById("e24-account-change-password");
  if (button) button.disabled = true;
  try {
    const user = await e24GetReauthenticatedUser();
    await user.updatePassword(next);
    ["e24-account-current-password", "e24-account-new-password", "e24-account-confirm-password"].forEach(id => {
      const field = document.getElementById(id); if (field) field.value = "";
    });
    showToast("Password সফলভাবে পরিবর্তন হয়েছে");
  } catch (e) {
    console.error("E24 admin password update failed:", e);
    const messages = {
      "auth/wrong-password": "বর্তমান Password সঠিক নয়।",
      "auth/invalid-credential": "বর্তমান Password সঠিক নয়।",
      "auth/requires-recent-login": "পুনরায় লগইন করে আবার চেষ্টা করুন।",
      CURRENT_PASSWORD_REQUIRED: "বর্তমান Password লিখুন。",
      AUTH_REQUIRED: "আগে লগইন করুন。"
    };
    showToast(messages[e.code || e.message] || "Password পরিবর্তন করা যায়নি।");
  } finally { if (button) button.disabled = false; }
}
function e24ExportBackup() {
  const backupContext = window.E24BackupContext;
  const currentUser = backupContext?.currentUser || window.E24NotificationContext?.currentUser || firebase.auth().currentUser;
  const backupData = backupContext?.data || window.db;
  if (!currentUser || !backupData) return showToast("আগে লগইন করুন");
  try {
    const payload = {
      app: "E24 Hisab",
      version: 1,
      exportedAt: new Date().toISOString(),
      data: backupData,
    };
    const json = JSON.stringify(payload, null, 2);
    const filename =
      "e24-hisab-backup-" + new Date().toISOString().slice(0, 10) + ".json";
    // Android WebView downloads Blob URLs unreliably; use the native save-file picker.
    if (
      window.AndroidBackup &&
      typeof window.AndroidBackup.saveBackup === "function"
    ) {
      window.AndroidBackup.saveBackup(json, filename);
      return;
    }
    const blob = new Blob([json], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob),
      a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.style.display = "none";
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Do not revoke the Blob URL immediately; mobile browsers need time to start the download.
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    showToast("Backup ফাইল ডাউনলোড শুরু হয়েছে");
  } catch (err) {
    console.error("E24 backup export failed:", err);
    showToast("Backup তৈরি করা যায়নি। আবার চেষ্টা করুন।");
  }
}
// Expose this IIFE-scoped handler for the Data Settings inline button.
window.e24ExportBackup = e24ExportBackup;

// Delegate the backup button because Settings markup is injected dynamically.
document.addEventListener("click", (event) => {
  const button = event.target && event.target.closest
    ? event.target.closest("#e24-export-backup")
    : null;
  if (!button) return;
  event.preventDefault();
  e24ExportBackup();
});

async function e24RestoreBackup(e) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    if (parsed?.app && parsed.app !== "E24 Hisab")
      throw new Error("INVALID_BACKUP_APP");
    if (parsed?.version && Number(parsed.version) !== 1)
      throw new Error("UNSUPPORTED_BACKUP_VERSION");
    const data = parsed?.data || parsed;
    if (!data || !Array.isArray(data.customers) || !Array.isArray(data.transactions))
      throw new Error("INVALID_BACKUP_DATA");
    const backupContext = window.E24BackupContext;
    if (!backupContext || typeof backupContext.restore !== "function")
      throw new Error("RESTORE_SERVICE_UNAVAILABLE");
    if (!backupContext.currentUser)
      throw new Error("AUTH_REQUIRED");
    if (!confirm("বর্তমান হিসাবের ডাটা Backup-এর ডাটা দিয়ে প্রতিস্থাপন করবেন? আগে Backup রাখা ভালো।")) {
      e.target.value = "";
      return;
    }
    await backupContext.restore(data);
    showToast("Backup Restore সম্পন্ন হয়েছে");
  } catch (err) {
    console.error("E24 backup restore failed:", err);
    showToast("Backup ফাইলটি সঠিক নয় অথবা Restore করা যায়নি");
  } finally {
    e.target.value = "";
  }
}

window.e24SetupSettings = e24SetupSettings;
window.e24SaveProfile = e24SaveProfile;
window.e24ChangeEmail = e24ChangeEmail;
window.e24VerifyEmailChangeOTP = e24VerifyEmailChangeOTP;
window.e24ChangePassword = e24ChangePassword;
window.e24ExportBackup = e24ExportBackup;
window.e24RestoreBackup = e24RestoreBackup;


// Settings is injected dynamically, so handle App PIN clicks by delegation.
document.addEventListener("click", (event) => {
  const button = event.target && event.target.closest
    ? event.target.closest("#e24-app-pin-setup")
    : null;
  if (!button) return;
  event.preventDefault();
  const nativeLock = window.AndroidBiometricLock;
  if (!nativeLock || typeof nativeLock.setupPin !== "function") {
    showToast("App PIN সেট করতে Android APK-এর সর্বশেষ সংস্করণ ব্যবহার করুন।");
    return;
  }
  try {
    nativeLock.setupPin();
    window.setTimeout(() => {
      try {
        button.textContent = nativeLock.hasPin()
          ? "App PIN পরিবর্তন করুন"
          : "৪ সংখ্যার App PIN সেট করুন";
      } catch (_) {}
    }, 1200);
  } catch (error) {
    console.error("App PIN setup bridge failed", error);
    showToast("PIN সেটআপ চালু হয়নি। অ্যাপটি বন্ধ করে আবার খুলুন।");
  }
});
