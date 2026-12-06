import { enforceRateLimits } from "../../shared/rate-limit.js";

export async function readJsonBody(request, maxBytes = 16 * 1024) {
  const declaredLength = request.headers.get("Content-Length");
  if (declaredLength !== null) {
    if (!/^\\d+$/.test(declaredLength) || Number(declaredLength) > maxBytes) {
      throw new Error("REQUEST_BODY_TOO_LARGE");
    }
  }
  if (!request.body) throw new Error("INVALID_JSON_BODY");
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error("REQUEST_BODY_TOO_LARGE");
      }
      chunks.push(value);
    }
  } catch (error) {
    try { await reader.cancel(); } catch (_) {}
    throw error;
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  let parsed;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch (_) {
    throw new Error("INVALID_JSON_BODY");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("INVALID_JSON_BODY");
  }
  return parsed;
}

const MAIN_UID = "exITNpwyRNaWpoMWpW6BgMcMGbf2";
const MAIN_EMAIL = "mainul.ru.ac.bd@gmail.com";
const ORIGIN = "https://mainulru.github.io";
const ALLOWED_ORIGINS = [ORIGIN, "https://mainulsm37.github.io", "https://appassets.androidplatform.net"];

const reply = (body, status = 200, origin = ORIGIN) => new Response(JSON.stringify(body), {
  status,
  headers: {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Authorization,Content-Type",
    "Vary": "Origin",
    "Cache-Control": "no-store"
  }
});

function b64url(value) {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function decodeValue(v) {
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return Number(v.doubleValue);
  if ("booleanValue" in v) return v.booleanValue;
  if ("nullValue" in v) return null;
  if ("timestampValue" in v) return v.timestampValue;
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(decodeValue);
  if ("mapValue" in v) return decodeFields(v.mapValue.fields || {});
  return null;
}
function decodeFields(fields = {}) {
  return Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, decodeValue(v)]));
}
function encodeValue(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === "string") return { stringValue: v };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encodeValue) } };
  if (typeof v === "object") return { mapValue: { fields: encodeFields(v) } };
  return { nullValue: null };
}
function encodeFields(data) {
  return Object.fromEntries(Object.entries(data || {}).map(([k, v]) => [k, encodeValue(v)]));
}

async function googleToken(env) {
  const sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT);
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(JSON.stringify({
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600
  }));
  const unsigned = head + "." + claim;
  const pem = sa.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
  const keyData = Uint8Array.from(atob(pem), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", keyData, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  const assertion = unsigned + "." + b64url(new Uint8Array(sig));
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion })
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) throw new Error("SERVICE_ACCOUNT_AUTH_FAILED");
  return data.access_token;
}

async function sendFirebasePush(env, accessToken, deviceToken, title, body, imageUrl = "", targetPage = "") {
  const notification = { title, body };
  const androidNotification = { channel_id: "e24_general" };
  const data = { type: "announcement", title, body, pushTitle: title, pushBody: body };
  if (/^[0-9]{1,2}$/.test(String(targetPage)) && Number(targetPage) >= 1 && Number(targetPage) <= 20) data.targetPage = String(targetPage);
  if (imageUrl) {
    notification.image = imageUrl;
    androidNotification.image = imageUrl;
    data.imageUrl = imageUrl;
  }
  const response = await fetch(
    "https://fcm.googleapis.com/v1/projects/" + encodeURIComponent(env.FIREBASE_PROJECT_ID) + "/messages:send",
    {
      method: "POST",
      headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json" },
      body: JSON.stringify({
        message: {
          token: deviceToken,
          notification,
          data,
          android: {
            priority: "HIGH",
            notification: androidNotification
          }
        }
      })
    }
  );
  const result = await response.json().catch(() => ({}));
  return { ok: response.ok, error: String(result.error?.details?.[0]?.errorCode || result.error?.status || "") };
}

async function verifyCaller(request, env) {
  const bearer = (request.headers.get("Authorization") || "").match(/^Bearer\s+(.+)$/i);
  if (!bearer) throw new Error("AUTH_REQUIRED");
  const res = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + encodeURIComponent(env.FIREBASE_API_KEY), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ idToken: bearer[1] })
  });
  const data = await res.json();
  const u = data.users && data.users[0];
  if (!res.ok || !u || u.disabled) throw new Error("INVALID_TOKEN");
  return { uid: u.localId, email: String(u.email || "").toLowerCase(), emailVerified: !!u.emailVerified };
}

async function fs(env, token, path, options = {}) {
  let url = "https://firestore.googleapis.com/v1/projects/" + env.FIREBASE_PROJECT_ID + "/databases/(default)/documents/" + path;
  if (options.currentDocumentUpdateTime) url += "?currentDocument.updateTime=" + encodeURIComponent(options.currentDocumentUpdateTime);
  const res = await fetch(url, {
    method: options.method || "GET",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const raw = await res.text();
  let data = {};
  try { data = raw ? JSON.parse(raw) : {}; } catch (_) {}
  if (!res.ok && !(options.allow404 && res.status === 404)) {
    const err = new Error(data.error?.status || "FIRESTORE_REQUEST_FAILED");
    err.status = res.status;
    throw err;
  }
  return { data, status: res.status };
}
async function getRole(env, token, uid) {
  try {
    const doc = await fs(env, token, "adminRoles/" + encodeURIComponent(uid));
    return decodeFields(doc.data.fields || {});
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}
async function getAdmin(env, token, caller) {
  if (caller.uid === MAIN_UID || (caller.email === MAIN_EMAIL && caller.emailVerified)) {
    return { role: "main", managedUsers: [] };
  }
  if (!caller.emailVerified) throw new Error("EMAIL_NOT_VERIFIED");
  const role = await getRole(env, token, caller.uid);
  if (!role || role.active !== true || !["limited", "full"].includes(role.role)) throw new Error("ADMIN_REQUIRED");
  return { role: role.role, managedUsers: Array.isArray(role.managedUsers) ? role.managedUsers : [] };
}
async function listDocs(env, token, path) {
  const all = [];
  let pageToken = "";
  do {
    const suffix = "?pageSize=1000" + (pageToken ? "&pageToken=" + encodeURIComponent(pageToken) : "");
    const r = await fs(env, token, path + suffix);
    all.push(...(r.data.documents || []));
    pageToken = r.data.nextPageToken || "";
  } while (pageToken);
  return all;
}
async function deleteDocumentTree(env, token, documentPath) {
  // Firestore documents can own subcollections; remove descendants first.
  const collections = await fs(env, token, documentPath + ":listCollectionIds", {
    method: "POST", body: { pageSize: 1000 }, allow404: true
  });
  if (collections.status === 404) return;
  for (const collectionId of collections.data.collectionIds || []) {
    const children = await listDocs(env, token, documentPath + "/" + collectionId);
    for (const child of children) {
      const childPath = child.name.split("/documents/")[1];
      await deleteDocumentTree(env, token, childPath);
    }
  }
  await fs(env, token, documentPath, { method: "DELETE", allow404: true });
}

/* E24_REFERRAL_BONUS_V1: grant only once, atomically with manual recharge approval. */
async function adminReferralRewardWrites(env, token, referredUid, now) {
  const referredPath = "users/" + encodeURIComponent(referredUid);
  const referredResult = await fs(env, token, referredPath, { allow404: true });
  if (referredResult.status === 404) return [];
  const referredDoc = referredResult.data;
  const referred = decodeFields(referredDoc.fields || {});
  const referrerUid = String(referred.referredBy || "");
  if (!referrerUid || referred.referralRewardPaid === true) return [];
  const rewardPath = "e24ReferralRewards/" + encodeURIComponent(referredUid);
  const existingReward = await fs(env, token, rewardPath, { allow404: true });
  if (existingReward.status !== 404) return [];
  const referrerPath = "users/" + encodeURIComponent(referrerUid);
  const referrerResult = await fs(env, token, referrerPath, { allow404: true });
  if (referrerResult.status === 404) return [];
  const referrerDoc = referrerResult.data;
  const referrer = decodeFields(referrerDoc.fields || {});
  const refMainPath = referrerPath + "/data/main";
  const refMainResult = await fs(env, token, refMainPath, { allow404: true });
  const refMainDoc = refMainResult.status === 404 ? null : refMainResult.data;
  const refMain = decodeFields(refMainDoc?.fields || {});
  const nextBalance = Number((Number(refMain.smsWalletBalance || 0) + 5).toFixed(2));
  const ledger = {
    id: "REFERRAL-" + referredUid, type: "CREDIT", mode: "BONUS",
    title: "Referral Bonus", amount: 5, balanceAfter: nextBalance,
    date: new Date(now).toLocaleString("en-GB", { timeZone: "Asia/Dhaka" }),
    referenceId: referredUid
  };
  const docName = path => "projects/" + env.FIREBASE_PROJECT_ID + "/databases/(default)/documents/" + path;
  const refMainName = docName(refMainPath);
  const refMainFields = {
    smsWalletBalance: encodeValue(nextBalance),
    smsWalletTransactions: encodeValue((Array.isArray(refMain.smsWalletTransactions) ? refMain.smsWalletTransactions : []).concat([ledger]).slice(-300)),
    updatedAt: { timestampValue: now }
  };
  const refMainWrite = refMainDoc
    ? { update: { name: refMainName, fields: refMainFields }, updateMask: { fieldPaths: ["smsWalletBalance", "smsWalletTransactions", "updatedAt"] }, currentDocument: { updateTime: refMainDoc.updateTime } }
    : { update: { name: refMainName, fields: refMainFields }, currentDocument: { exists: false } };
  return [{
    update: { name: docName(referredPath), fields: { referralRewardPaid: { booleanValue: true }, referralRewardedAt: { timestampValue: now } }},
    updateMask: { fieldPaths: ["referralRewardPaid", "referralRewardedAt"] },
    currentDocument: { updateTime: referredDoc.updateTime }
  },{
    update: { name: docName(referrerPath), fields: {
      referralSuccessfulCount: encodeValue(Number(referrer.referralSuccessfulCount || 0) + 1),
      referralBonusTotal: encodeValue(Number((Number(referrer.referralBonusTotal || 0) + 5).toFixed(2))),
      referralUpdatedAt: { timestampValue: now }
    }},
    updateMask: { fieldPaths: ["referralSuccessfulCount", "referralBonusTotal", "referralUpdatedAt"] },
    currentDocument: { updateTime: referrerDoc.updateTime }
  },refMainWrite,{
    update: { name: docName(rewardPath), fields: encodeFields({
      referrerUid, referredUid, amount: 5, wallet: "SMS",
      type: "FIRST_SUCCESSFUL_RECHARGE", createdAt: now
    })},
    currentDocument: { exists: false }
  }];
}
async function commitAdminWrites(env, token, writes) {
  const url = "https://firestore.googleapis.com/v1/projects/" + encodeURIComponent(env.FIREBASE_PROJECT_ID) + "/databases/(default)/documents:commit";
  const response = await fetch(url, {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ writes })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const errorCode = response.status === 409 ? "RECHARGE_COMMIT_CONFLICT" :
      response.status === 400 ? "RECHARGE_COMMIT_INVALID_ARGUMENT" : "RECHARGE_COMMIT_FAILED";
    const error = new Error(errorCode);
    error.status = response.status;
    error.firestoreCode = String(result.error?.status || "");
    error.firestoreMessage = String(result.error?.message || "").slice(0, 500);
    error.writeSummary = writes.map((write, index) => ({
      index,
      operation: write.update ? "update" : write.create ? "create" : write.delete ? "delete" : "unknown",
      fieldPaths: write.updateMask?.fieldPaths || [],
      hasPrecondition: Boolean(write.currentDocument)
    }));
    throw error;
  }
  return result;
}
async function sendFirebasePushToUid(env, token, uid, title, body) {
  const devices = await listDocs(env, token, "pushDevices");
  let sent = 0;
  for (const device of devices) {
    const data = decodeFields(device.fields || {});
    if (String(data.uid || "") !== String(uid)) continue;
    const deviceToken = String(data.token || "");
    const devicePath = device.name.split("/documents/")[1];
    if (!deviceToken || !devicePath) continue;
    try {
      const result = await sendFirebasePush(env, token, deviceToken, title, body);
      if (result.ok) sent++;
      else if (["UNREGISTERED", "NOT_FOUND", "REGISTRATION_TOKEN_NOT_REGISTERED"].includes(result.error)) {
        await fs(env, token, devicePath, { method: "DELETE", allow404: true });
      }
    } catch (error) {
      console.error("Firebase push delivery failed for device:", error);
    }
  }
  return sent;
}

async function notifyAdminsOfRechargeRequest(env, token, requestData) {
  const adminUids = new Set([MAIN_UID]);
  try {
    const roleDocs = await listDocs(env, token, "adminRoles");
    for (const roleDoc of roleDocs) {
      const role = decodeFields(roleDoc.fields || {});
      if (role.active === true && ["full", "limited"].includes(role.role)) {
        const uid = decodeURIComponent(roleDoc.name.split("/").pop());
        if (uid) adminUids.add(uid);
      }
    }
  } catch (error) {
    console.error("Could not load admin role list for recharge notifications:", error);
  }

  const notificationId = "new-recharge-" + String(requestData.id);
  const notification = {
    id: notificationId,
    type: "new-recharge-request",
    title: "নতুন Recharge Request",
    message: Number(requestData.amount).toLocaleString("bn-BD") + " টাকার নতুন Recharge Request এসেছে।",
    page: "8",
    customerId: null,
    createdAt: Date.now(),
    read: false
  };
  let delivered = 0;
  for (const uid of adminUids) {
    try {
      await sendFirebasePushToUid(
        env, token, uid, "নতুন Recharge Request",
        Number(requestData.amount).toLocaleString("bn-BD") + " টাকার নতুন Recharge Request এসেছে।"
      );
    } catch (pushError) {
      console.error("Admin recharge push failed:", uid, pushError);
    }
    try {
      const mainPath = "users/" + encodeURIComponent(uid) + "/data/main";
      for (let attempt = 0; attempt < 3; attempt++) {
        const existing = await fs(env, token, mainPath, { allow404: true });
        const docExists = existing.status !== 404;
        const data = docExists ? decodeFields(existing.data.fields || {}) : {};
        const notifications = Array.isArray(data.notifications) ? data.notifications.slice() : [];
        if (notifications.some(item => String(item && item.id) === notificationId)) {
          delivered++;
          break;
        }
        notifications.push(notification);
        const name = "projects/" + env.FIREBASE_PROJECT_ID + "/databases/(default)/documents/" + mainPath;
        const write = docExists
          ? {
              update: { name, fields: { notifications: encodeValue(notifications.slice(-35)) } },
              updateMask: { fieldPaths: ["notifications"] },
              currentDocument: { updateTime: existing.data.updateTime }
            }
          : {
              update: { name, fields: { notifications: encodeValue(notifications.slice(-35)) } },
              currentDocument: { exists: false }
            };
        try {
          await commitAdminWrites(env, token, [write]);
          delivered++;
          break;
        } catch (error) {
          if (error.message !== "RECHARGE_COMMIT_CONFLICT" || attempt === 2) throw error;
        }
      }
    } catch (error) {
      console.error("Recharge notification failed for admin:", uid, error);
    }
  }
  return delivered;
}

async function route(request, env) {
  const origin = request.headers.get("Origin") || "";
  const allowedOrigin = ALLOWED_ORIGINS.includes(origin) || origin === "null" || origin === "http://localhost" || origin === "http://127.0.0.1" ? origin : ORIGIN;
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Authorization,Content-Type",
    "Vary": "Origin"
  }});
  const url = new URL(request.url);
  // Public health checks stay lightweight; every other route is protected by an IP quota.
  if (!(url.pathname === "/health" && request.method === "GET")) {
    const ipLimit = await enforceRateLimits(env, [{ binding: "ADMIN_API_IP_LIMITER", key: request.headers.get("CF-Connecting-IP") || "unknown" }]);
    if (!ipLimit.allowed) return reply({ success: false, error: ipLimit.code }, ipLimit.status, allowedOrigin);
  }
  // Public, unguessable image URLs are used by Firebase/Android to render Big Picture notifications.
    const publicImageMatch = url.pathname.match(/^\/push\/image\/([0-9a-f-]{36})$/i);
  if (publicImageMatch && request.method === "GET") {
    try {
      if (!env.FIREBASE_PROJECT_ID || !env.FIREBASE_SERVICE_ACCOUNT) {
        return new Response("Image unavailable", { status: 503 });
      }
      const imageId = publicImageMatch[1];
      const serviceToken = await googleToken(env);
      const imageDoc = await fs(env, serviceToken, "pushImages/" + encodeURIComponent(imageId), { allow404: true });
      if (imageDoc.status === 404) return new Response("Not found", { status: 404 });
      const image = decodeFields(imageDoc.data.fields || {});
      const encoded = String(image.imageBase64 || "");
      const mimeType = String(image.mimeType || "");
      if (!encoded || !["image/jpeg", "image/png", "image/webp"].includes(mimeType)) {
        return new Response("Not found", { status: 404 });
      }
      const binary = atob(encoded);
      const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
      return new Response(bytes, {
        headers: {
          "Content-Type": mimeType,
          "Content-Length": String(bytes.length),
          "Cache-Control": "public, max-age=86400, immutable",
          "X-Content-Type-Options": "nosniff"
        }
      });
    } catch (error) {
      console.error("Push image fetch failed:", error);
      return new Response("Image unavailable", { status: 404 });
    }
  }

  if (url.pathname === "/health" && request.method === "GET") {
    let serviceAccountConfigured = false;
    try {
      const account = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT || "{}");
      serviceAccountConfigured = !!(account.client_email && account.private_key);
    } catch (_) {}
    const configured = {
      firebaseApiKey: !!env.FIREBASE_API_KEY,
      firebaseProjectId: !!env.FIREBASE_PROJECT_ID,
      serviceAccount: serviceAccountConfigured
    };
    const ready = Object.values(configured).every(Boolean);
    return reply({ success: ready, service: "e24-hisab-admin", configured }, ready ? 200 : 503, allowedOrigin);
  }

  try {
    if (!env.FIREBASE_API_KEY || !env.FIREBASE_PROJECT_ID || !env.FIREBASE_SERVICE_ACCOUNT) {
      return reply({ success: false, error: "WORKER_CONFIG_MISSING" }, 500, allowedOrigin);
    }
    const caller = await verifyCaller(request, env);
    const userLimit = await enforceRateLimits(env, [{ binding: "ADMIN_API_USER_LIMITER", key: caller.uid }]);
    if (!userLimit.allowed) return reply({ success: false, error: userLimit.code }, userLimit.status, allowedOrigin);
    if (["POST", "PUT", "DELETE"].includes(request.method)) {
      const writeLimit = await enforceRateLimits(env, [{ binding: "ADMIN_API_WRITE_LIMITER", key: caller.uid }]);
      if (!writeLimit.allowed) return reply({ success: false, error: writeLimit.code }, writeLimit.status, allowedOrigin);
    }
    const token = await googleToken(env);

    // Demo SMS debit is server-side; the browser cannot write wallet fields directly.
    if (url.pathname === "/sms/send" && request.method === "POST") {
      if (!caller.emailVerified) throw new Error("EMAIL_NOT_VERIFIED");
      const body = await readJsonBody(request);
      const phone = String(body.phone || "").trim();
      const message = String(body.message || "").trim();
      const requestId = String(body.requestId || "");
      if (!/^[+0-9][0-9\s()-]{6,19}$/.test(phone)) throw new Error("INVALID_SMS_PHONE");
      if (!message || message.length > 500) throw new Error("INVALID_SMS_MESSAGE");
      if (!/^[A-Za-z0-9_-]{8,100}$/.test(requestId)) throw new Error("INVALID_SMS_REQUEST");
      const path = "users/" + encodeURIComponent(caller.uid) + "/data/main";
      const doc = await fs(env, token, path);
      const data = decodeFields(doc.data.fields || {});
      const balance = Number(data.smsWalletBalance || 0);
      if (!Number.isFinite(balance) || balance < 1) throw new Error("LOW_SMS_BALANCE");
      const history = Array.isArray(data.smsHistory) ? data.smsHistory : [];
      const ledger = Array.isArray(data.smsWalletTransactions) ? data.smsWalletTransactions : [];
      if (history.some(x => x && x.id === requestId) || ledger.some(x => x && x.referenceId === requestId)) {
        throw new Error("DUPLICATE_SMS_REQUEST");
      }
      const normalizedPhone = value => String(value || "").replace(/\D/g, "").replace(/^88/, "0");
      const nowMs = Date.now();
      const duplicate = history.some(x => {
        const sentAt = Number(x && x.sentAt || 0);
        return normalizedPhone(x && x.phone) === normalizedPhone(phone)
          && String(x && x.message || "").trim() === message
          && sentAt > 0 && nowMs - sentAt >= 0 && nowMs - sentAt < 60000;
      });
      if (duplicate) throw new Error("RECENT_DUPLICATE");
      const nextBalance = Number((balance - 1).toFixed(2));
      const date = new Date().toLocaleString("bn-BD", { timeZone: "Asia/Dhaka" });
      const historyEntry = { id: requestId, phone, message, status: "SUCCESS", date, sentAt: nowMs, mode: "TEST", cost: 1 };
      const transactionEntry = { id: "SMS-" + requestId, type: "DEBIT", title: "Test SMS পাঠানো", amount: 1, balanceAfter: nextBalance, date, mode: "TEST", referenceId: requestId };
      const commitUrl = "https://firestore.googleapis.com/v1/projects/" + encodeURIComponent(env.FIREBASE_PROJECT_ID) + "/databases/(default)/documents:commit";
      const commit = await fetch(commitUrl, {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ writes: [{
          update: {
            name: doc.data.name,
            fields: {
              smsWalletBalance: encodeValue(nextBalance),
              smsHistory: encodeValue(history.concat([historyEntry]).slice(-200)),
              smsWalletTransactions: encodeValue(ledger.concat([transactionEntry]).slice(-300)),
              updatedAt: { timestampValue: new Date().toISOString() }
            }
          },
          updateMask: { fieldPaths: ["smsWalletBalance", "smsHistory", "smsWalletTransactions", "updatedAt"] },
          currentDocument: { updateTime: doc.data.updateTime }
        }] })
      });
      const commitResult = await commit.json().catch(() => ({}));
      if (!commit.ok) {
        const code = String(commitResult.error && commitResult.error.status || "");
        if (commit.status === 409 || ["FAILED_PRECONDITION", "ABORTED"].includes(code)) throw new Error("SMS_BALANCE_CONFLICT");
        throw new Error("SMS_WALLET_SAVE_FAILED");
      }
      return reply({ success: true, balance: nextBalance, history: historyEntry, transaction: transactionEntry }, 200, allowedOrigin);
    }

    // User recharge requests are written only by this trusted endpoint.
    if (url.pathname === "/recharge/request" && request.method === "POST") {
      if (!caller.emailVerified) throw new Error("EMAIL_NOT_VERIFIED");
      const body = await readJsonBody(request);
      const amount = Number(body.amount);
      const paymentMethod = String(body.paymentMethod || "");
      const transactionId = String(body.transactionId || "").trim().replace(/\s+/g, "").toUpperCase();
      if (!Number.isFinite(amount) || amount < 10 || amount > 10000 || Math.round(amount * 100) !== amount * 100) {
        throw new Error("INVALID_RECHARGE_AMOUNT");
      }
      if (!["bKash", "Nagad"].includes(paymentMethod)) throw new Error("INVALID_PAYMENT_METHOD");
      if (!/^[A-Z0-9_-]{5,80}$/.test(transactionId)) throw new Error("INVALID_TRANSACTION_ID");
      const path = "users/" + encodeURIComponent(caller.uid) + "/data/main";
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(transactionId));
      const lockId = Array.from(new Uint8Array(digest)).map(x => x.toString(16).padStart(2, "0")).join("");
      const lockPath = "smsRechargeTransactionIds/" + lockId;
      let savedRequest = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        const lock = await fs(env, token, lockPath, { allow404: true });
        if (lock.status !== 404) throw new Error("DUPLICATE_TRX");
        const doc = await fs(env, token, path);
        const data = decodeFields(doc.data.fields || {});
        const requests = Array.isArray(data.smsRechargeRequests) ? data.smsRechargeRequests : [];
        if (requests.some(x => String(x.transactionId || "").replace(/\s+/g, "").toUpperCase() === transactionId)) {
          throw new Error("DUPLICATE_TRX");
        }
        const now = new Date();
        savedRequest = {
          id: crypto.randomUUID(),
          amount: Number(amount.toFixed(2)),
          status: "PENDING",
          date: now.toLocaleString("bn-BD", { timeZone: "Asia/Dhaka" }),
          createdAt: now.toISOString(),
          mode: "MANUAL",
          paymentMethod,
          receiverNumber: "01737537688",
          transactionId
        };
        const docName = "projects/" + env.FIREBASE_PROJECT_ID + "/databases/(default)/documents/" + path;
        try {
          const requestDocPath = path.replace("/data/main", "/smsRechargeRequests/" + savedRequest.id);
          await commitAdminWrites(env, token, [{
            update: {
              name: "projects/" + env.FIREBASE_PROJECT_ID + "/databases/(default)/documents/" + requestDocPath,
              fields: encodeFields(savedRequest)
            },
            currentDocument: { exists: false }
          },{
            update: {
              name: "projects/" + env.FIREBASE_PROJECT_ID + "/databases/(default)/documents/" + lockPath,
              fields: encodeFields({ uid: caller.uid, requestId: savedRequest.id, transactionId, createdAt: now.toISOString() })
            },
            currentDocument: { exists: false }
          }]);
          break;
        } catch (error) {
          if (error.message !== "RECHARGE_COMMIT_CONFLICT" || attempt === 2) throw error;
          savedRequest = null;
        }
      }
      if (!savedRequest) throw new Error("RECHARGE_REQUEST_RETRY");
      let adminNotifications = 0;
      try {
        adminNotifications = await notifyAdminsOfRechargeRequest(env, token, savedRequest);
      } catch (notificationError) {
        console.error("Admin recharge notification delivery failed:", notificationError);
      }
      return reply({ success: true, request: savedRequest, adminNotifications }, 200, allowedOrigin);
    }

    // /admin/me is also used by the app to discover whether a signed-in
    // account has an admin role. A verified ordinary user is not an API error:
    // return the least-privileged role without granting access to admin routes.
    if (url.pathname === "/admin/me" && request.method === "GET") {
      try {
        const admin = await getAdmin(env, token, caller);
        return reply({ success: true, uid: caller.uid, role: admin.role, managedUsers: admin.managedUsers }, 200, allowedOrigin);
      } catch (error) {
        if (error.message === "ADMIN_REQUIRED") {
          return reply({ success: true, uid: caller.uid, role: "user", managedUsers: [] }, 200, allowedOrigin);
        }
        throw error;
      }
    }

    // Device registration is owner-authenticated; tokens are stored outside user-readable profile data.
    if (url.pathname === "/push/register" && request.method === "POST") {
      const body = await readJsonBody(request);
      const deviceToken = String(body.token || "").trim();
      if (deviceToken.length < 20 || deviceToken.length > 4096) throw new Error("INVALID_PUSH_TOKEN");
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(deviceToken));
      const tokenId = Array.from(new Uint8Array(digest)).map(x => x.toString(16).padStart(2, "0")).join("");
      await fs(env, token, "pushDevices/" + tokenId, {
        method: "PATCH",
        body: { fields: encodeFields({
          uid: caller.uid, token: deviceToken, platform: "android",
          updatedAt: new Date().toISOString()
        }) }
      });
      return reply({ success: true, registered: true }, 200, allowedOrigin);
    }

    const admin = await getAdmin(env, token, caller);
    const main = admin.role === "main";

    if (url.pathname === "/admin/push/image" && request.method === "POST") {
      if (!main) throw new Error("MAIN_ADMIN_REQUIRED");
      const body = await readJsonBody(request, 600 * 1024);
      const mimeType = String(body.mimeType || "");
      const imageBase64 = String(body.imageBase64 || "");
      if (!["image/jpeg", "image/png", "image/webp"].includes(mimeType) ||
          !imageBase64 || imageBase64.length > 560000 ||
          !/^[A-Za-z0-9+/]+={0,2}$/.test(imageBase64)) {
        throw new Error("INVALID_PUSH_IMAGE");
      }
      let bytes;
      try {
        const binary = atob(imageBase64);
        bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
      } catch (_) { throw new Error("INVALID_PUSH_IMAGE"); }
      if (!bytes.length || bytes.length > 400 * 1024) throw new Error("INVALID_PUSH_IMAGE");
      const isJpeg = mimeType === "image/jpeg" && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
      const isPng = mimeType === "image/png" && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
      const isWebp = mimeType === "image/webp" && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
      if (!isJpeg && !isPng && !isWebp) throw new Error("INVALID_PUSH_IMAGE");
      const imageId = crypto.randomUUID();
      await fs(env, token, "pushImages/" + imageId, {
        method: "PATCH",
        body: { fields: encodeFields({
          imageBase64, mimeType, createdAt: new Date().toISOString(), createdBy: caller.uid
        }) }
      });
      return reply({
        success: true,
        imageUrl: new URL("/push/image/" + imageId, request.url).toString()
      }, 200, allowedOrigin);
    }

    if (url.pathname === "/admin/push/broadcast" && request.method === "POST") {
      if (!main) throw new Error("MAIN_ADMIN_REQUIRED");
      const body = await readJsonBody(request);
      const title = String(body.title || "").trim();
      const message = String(body.message || "").trim();
      if (!title || title.length > 80 || !message || message.length > 500) {
        throw new Error("INVALID_PUSH_CONTENT");
      }
      const imageUrl = String(body.imageUrl || "").trim();
      if (imageUrl) {
        let parsedImageUrl;
        try { parsedImageUrl = new URL(imageUrl); } catch (_) { throw new Error("INVALID_PUSH_IMAGE_URL"); }
        if (parsedImageUrl.origin !== url.origin || !/^\/push\/image\/[0-9a-f-]{36}$/i.test(parsedImageUrl.pathname)) {
          throw new Error("INVALID_PUSH_IMAGE_URL");
        }
      }
      const devices = await listDocs(env, token, "pushDevices");
      if (devices.length > 5000) throw new Error("PUSH_DEVICE_LIMIT");
      let sent = 0, failed = 0, removed = 0;
      for (let i = 0; i < devices.length; i += 15) {
        const batch = devices.slice(i, i + 15);
        const results = await Promise.all(batch.map(async device => {
          const data = decodeFields(device.fields || {});
          const deviceToken = String(data.token || "");
          const devicePath = device.name.split("/documents/")[1];
          if (!deviceToken) return { ok: false, remove: true };
          const result = await sendFirebasePush(env, token, deviceToken, title, message, imageUrl, "19");
          const stale = ["UNREGISTERED", "NOT_FOUND", "REGISTRATION_TOKEN_NOT_REGISTERED"].includes(result.error);
          if (stale) {
            await fs(env, token, devicePath, { method: "DELETE", allow404: true });
            return { ok: false, remove: true };
          }
          return { ok: result.ok, remove: false };
        }));
        for (const result of results) {
          if (result.ok) sent++;
          else failed++;
          if (result.remove) removed++;
        }
      }
      return reply({ success: true, total: devices.length, sent, failed, removed }, 200, allowedOrigin);
    }

    if (url.pathname === "/admin/users" && request.method === "GET") {
      if (admin.role === "limited") throw new Error("USER_MANAGEMENT_REQUIRED");
      let uids;
      if (admin.role === "limited") uids = admin.managedUsers.slice(0, 100);
      else uids = (await listDocs(env, token, "users")).map(d => d.name.split("/").pop());
      const users = [];
      for (const uid of uids) {
        try {
          const d = await fs(env, token, "users/" + encodeURIComponent(uid));
          users.push({ uid, profile: decodeFields(d.data.fields || {}) });
        } catch (e) { if (e.status !== 404) throw e; }
      }
      return reply({ success: true, users }, 200, allowedOrigin);
    }

    if (url.pathname === "/admin/roles" && request.method === "GET") {
      if (!main) throw new Error("MAIN_ADMIN_REQUIRED");
      const docs = await listDocs(env, token, "adminRoles");
      return reply({ success: true, roles: docs.map(d => ({ uid: d.name.split("/").pop(), ...decodeFields(d.fields || {}) })) }, 200, allowedOrigin);
    }

    if (url.pathname === "/admin/roles" && request.method === "PUT") {
      if (!main) throw new Error("MAIN_ADMIN_REQUIRED");
      const body = await readJsonBody(request);
      const uid = String(body.uid || "").trim();
      const role = String(body.role || "");
      const managedUsers = Array.isArray(body.managedUsers) ? [...new Set(body.managedUsers.map(String))].filter(x => x && x !== uid).slice(0, 100) : [];
      if (!uid || uid.length > 128 || uid === MAIN_UID || !["limited", "full", "none"].includes(role)) throw new Error("INVALID_ROLE_INPUT");
      // Only provision roles for existing E24 Hisab profiles.
      await fs(env, token, "users/" + encodeURIComponent(uid));
      for (const managedUid of managedUsers) await fs(env, token, "users/" + encodeURIComponent(managedUid));
      if (role === "none") {
        await fs(env, token, "adminRoles/" + encodeURIComponent(uid), { method: "DELETE", allow404: true });
      } else {
        await fs(env, token, "adminRoles/" + encodeURIComponent(uid), {
          method: "PATCH",
          body: { fields: encodeFields({ role, managedUsers: role === "limited" ? managedUsers : [], active: true, updatedAt: new Date().toISOString(), updatedBy: caller.uid }) }
        });
      }
      // Read back the saved document so the UI can confirm the actual persisted assignment.
      const savedRole = role === "none" ? null : await getRole(env, token, uid);
      if (role !== "none" && (!savedRole || savedRole.role !== role || (role === "limited" && JSON.stringify(savedRole.managedUsers || []) !== JSON.stringify(managedUsers)))) {
        throw new Error("ROLE_SAVE_VERIFICATION_FAILED");
      }
      return reply({ success: true, message: "ROLE_UPDATED", managedUsers: savedRole?.managedUsers || [], managedUsersCount: (savedRole?.managedUsers || []).length }, 200, allowedOrigin);
    }

    if (url.pathname === "/admin/recharge" && request.method === "GET") {
      if (!["main", "full", "limited"].includes(admin.role)) throw new Error("RECHARGE_ACCESS_REQUIRED");
      const uids = (await listDocs(env, token, "users")).map(d => d.name.split("/").pop());
      const requests = [];
      for (const uid of uids) {
        try {
          const ledger = await fs(env, token, "users/" + encodeURIComponent(uid) + "/data/main");
          const data = decodeFields(ledger.data.fields || {});
          const profile = await fs(env, token, "users/" + encodeURIComponent(uid));
          const email = decodeFields(profile.data.fields || {}).email || "";
          (Array.isArray(data.smsRechargeRequests) ? data.smsRechargeRequests : [])
            .filter(x => String(x.status).toUpperCase() === "PENDING")
            .forEach(x => requests.push({ ...x, uid, email }));
          const dedicated = await listDocs(env, token, "users/" + encodeURIComponent(uid) + "/smsRechargeRequests");
          dedicated
            .map(d => decodeFields(d.fields || {}))
            .filter(x => String(x.status).toUpperCase() === "PENDING")
            .forEach(x => requests.push({ ...x, uid, email }));
        } catch (e) { if (e.status !== 404) throw e; }
      }
      requests.sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
      return reply({ success: true, requests }, 200, allowedOrigin);
    }

    if (url.pathname === "/admin/recharge/action" && request.method === "POST") {
      if (!["main", "full", "limited"].includes(admin.role)) throw new Error("RECHARGE_ACCESS_REQUIRED");
      const body = await readJsonBody(request);
      const uid = String(body.uid || "");
      const requestId = String(body.requestId || "");
      const action = String(body.action || "");
      if (!uid || !requestId || !["approve", "cancel"].includes(action)) throw new Error("INVALID_REQUEST");
      // Limited Admin may approve recharge requests only; cancellation is reserved for Main/Full Admin.
      if (admin.role === "limited" && action !== "approve") {
        throw new Error("LIMITED_ADMIN_APPROVE_ONLY");
      }

      const dedicatedPath = "users/" + encodeURIComponent(uid) + "/smsRechargeRequests/" + encodeURIComponent(requestId);
      const dedicatedDoc = await fs(env, token, dedicatedPath, { allow404: true });
      if (dedicatedDoc.status !== 404) {
        const req = decodeFields(dedicatedDoc.data.fields || {});
        if (String(req.status).toUpperCase() !== "PENDING") throw new Error("REQUEST_NOT_PENDING");
        const requestDocName = "projects/" + env.FIREBASE_PROJECT_ID + "/databases/(default)/documents/" + dedicatedPath;
        const actionAt = new Date().toLocaleString("bn-BD", { timeZone: "Asia/Dhaka" });
        const requestFields = action === "approve"
          ? { status: "APPROVED", approvedAt: actionAt, approvedBy: caller.uid }
          : { status: "CANCELLED", cancelledAt: actionAt, cancelledBy: caller.uid };
        const writes = [{
          update: { name: requestDocName, fields: encodeFields(requestFields) },
          updateMask: { fieldPaths: Object.keys(requestFields) },
          currentDocument: { updateTime: dedicatedDoc.data.updateTime }
        }];
        if (action === "approve") {
          const amount = Number(req.amount);
          if (!Number.isFinite(amount) || amount < 10 || amount > 10000) throw new Error("INVALID_RECHARGE_AMOUNT");
          const mainPath = "users/" + encodeURIComponent(uid) + "/data/main";
          const mainDoc = await fs(env, token, mainPath);
          const data = decodeFields(mainDoc.data.fields || {});
          data.smsWalletBalance = Number((Number(data.smsWalletBalance || 0) + amount).toFixed(2));
          const ledger = Array.isArray(data.smsWalletTransactions) ? data.smsWalletTransactions : [];
          ledger.push({
            id: "RECHARGE-" + requestId, type: "CREDIT", mode: "MANUAL",
            amount, balanceAfter: data.smsWalletBalance,
            title: "Admin অনুমোদিত Manual Recharge", date: actionAt,
            referenceId: requestId
          });
          const mainDocName = "projects/" + env.FIREBASE_PROJECT_ID + "/databases/(default)/documents/" + mainPath;
          writes.push({
            update: { name: mainDocName, fields: {
              smsWalletBalance: encodeValue(data.smsWalletBalance),
              smsWalletTransactions: encodeValue(ledger.slice(-300)),
              updatedAt: { timestampValue: new Date().toISOString() }
            }},
            updateMask: { fieldPaths: ["smsWalletBalance", "smsWalletTransactions", "updatedAt"] },
            currentDocument: { updateTime: mainDoc.data.updateTime }
          });
          writes.push(...await adminReferralRewardWrites(env, token, uid, new Date().toISOString()));
        } else {
          // A cancelled request may release its transaction ID, but only its own lock.
          // The request update and lock deletion commit atomically to prevent races.
          const transactionId = String(req.transactionId || "").trim().replace(/\s+/g, "").toUpperCase();
          if (transactionId) {
            const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(transactionId));
            const lockId = Array.from(new Uint8Array(digest)).map(x => x.toString(16).padStart(2, "0")).join("");
            const lockPath = "smsRechargeTransactionIds/" + lockId;
            const lockDoc = await fs(env, token, lockPath, { allow404: true });
            if (lockDoc.status !== 404) {
              const lock = decodeFields(lockDoc.data.fields || {});
              if (lock.uid === uid && lock.requestId === requestId && lock.transactionId === transactionId) {
                writes.push({
                  delete: "projects/" + env.FIREBASE_PROJECT_ID + "/databases/(default)/documents/" + lockPath,
                  currentDocument: { updateTime: lockDoc.data.updateTime }
                });
              }
            }
          }
        }
        await commitAdminWrites(env, token, writes);
        try {
          await sendFirebasePushToUid(
            env, token, uid,
            action === "approve" ? "Recharge Approved" : "Recharge Cancelled",
            action === "approve"
              ? Number(req.amount).toLocaleString("bn-BD") + " টাকার Recharge Request অনুমোদিত হয়েছে।"
              : "আপনার Recharge Request বাতিল করা হয়েছে।"
          );
        } catch (pushError) {
          console.error("User recharge status push failed:", uid, pushError);
        }
        return reply({ success: true, message: action === "approve" ? "RECHARGE_APPROVED" : "REQUEST_CANCELLED" }, 200, allowedOrigin);
      }

      const path = "users/" + encodeURIComponent(uid) + "/data/main";
      const doc = await fs(env, token, path);
      const data = decodeFields(doc.data.fields || {});
      const items = Array.isArray(data.smsRechargeRequests) ? data.smsRechargeRequests : [];
      const i = items.findIndex(x => String(x.id) === requestId && String(x.status).toUpperCase() === "PENDING");
      if (i < 0) throw new Error("REQUEST_NOT_PENDING");
      const req = items[i];
      if (action === "approve") {
        const amount = Number(req.amount);
        if (!Number.isFinite(amount) || amount <= 0 || amount > 100000) throw new Error("INVALID_RECHARGE_AMOUNT");
        data.smsWalletBalance = (Number(data.smsWalletBalance) || 0) + amount;
        data.smsWalletTransactions = Array.isArray(data.smsWalletTransactions) ? data.smsWalletTransactions : [];
        const approvedAt = new Date().toLocaleString("bn-BD");
        data.smsWalletTransactions.push({
          id: "RECHARGE-" + requestId, type: "CREDIT",
          mode: req.mode === "MANUAL" ? "MANUAL" : "TEST",
          amount, balanceAfter: data.smsWalletBalance,
          title: "Admin অনুমোদিত Manual Recharge", date: approvedAt,
          referenceId: requestId
        });
        items[i] = { ...req, status: "APPROVED", approvedAt, approvedBy: caller.uid };
      } else {
        const cancelledAt = new Date().toLocaleString("bn-BD");
        items[i] = { ...req, status: "CANCELLED", cancelledAt, cancelledBy: caller.uid };
      }
      data.smsRechargeRequests = items;
      if (action === "approve") {
        const now = new Date().toISOString();
        const docName = "projects/" + env.FIREBASE_PROJECT_ID + "/databases/(default)/documents/" + path;
        const writes = [{
          update: { name: docName, fields: {
            smsWalletBalance: encodeValue(data.smsWalletBalance),
            smsWalletTransactions: encodeValue(data.smsWalletTransactions),
            smsRechargeRequests: encodeValue(data.smsRechargeRequests)
          }},
          updateMask: { fieldPaths: ["smsWalletBalance", "smsWalletTransactions", "smsRechargeRequests"] },
          currentDocument: { updateTime: doc.data.updateTime }
        }];
        writes.push(...await adminReferralRewardWrites(env, token, uid, now));
        await commitAdminWrites(env, token, writes);
      } else {
        await fs(env, token, path, { method: "PATCH", currentDocumentUpdateTime: doc.data.updateTime, body: { fields: encodeFields(data) } });
      }
      try {
        await sendFirebasePushToUid(
          env, token, uid,
          action === "approve" ? "Recharge Approved" : "Recharge Cancelled",
          action === "approve"
            ? Number(req.amount).toLocaleString("bn-BD") + " টাকার Recharge Request অনুমোদিত হয়েছে।"
            : "আপনার Recharge Request বাতিল করা হয়েছে।"
        );
      } catch (pushError) {
        console.error("User recharge status push failed:", uid, pushError);
      }
      return reply({ success: true, message: action === "approve" ? "RECHARGE_APPROVED" : "REQUEST_CANCELLED" }, 200, allowedOrigin);
    }

    const del = url.pathname.match(/^\/admin\/users\/([^/]+)$/);
    if (del && request.method === "DELETE") {
      if (!main) throw new Error("MAIN_ADMIN_REQUIRED");
      const uid = decodeURIComponent(del[1]);
      if (!uid || uid === MAIN_UID || uid === caller.uid) throw new Error("CANNOT_DELETE_MAIN_ADMIN");
      // Delete Firebase Authentication first. If a later Firestore cleanup fails,
      // a retry by Main Admin can continue; USER_NOT_FOUND is treated as already deleted.
      const authDelete = await fetch("https://identitytoolkit.googleapis.com/v1/projects/" + encodeURIComponent(env.FIREBASE_PROJECT_ID) + "/accounts:delete", {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ localId: uid })
      });
      if (!authDelete.ok) {
        let authError = {};
        try { authError = await authDelete.json(); } catch (_) {}
        const reason = String(authError.error?.message || "");
        if (!reason.includes("USER_NOT_FOUND")) throw new Error("AUTH_USER_DELETE_FAILED");
      }
      await deleteDocumentTree(env, token, "users/" + encodeURIComponent(uid) + "/data/main");
      await deleteDocumentTree(env, token, "users/" + encodeURIComponent(uid));
      await fs(env, token, "adminRoles/" + encodeURIComponent(uid), { method: "DELETE", allow404: true });
      return reply({ success: true, message: "USER_DELETED" }, 200, allowedOrigin);
    }

    return reply({ success: false, error: "NOT_FOUND" }, 404, allowedOrigin);
  } catch (e) {
    const allowed = [
      "AUTH_REQUIRED", "INVALID_TOKEN", "EMAIL_NOT_VERIFIED", "REQUEST_BODY_TOO_LARGE", "INVALID_JSON_BODY", "ADMIN_REQUIRED",
      "MAIN_ADMIN_REQUIRED", "INVALID_ROLE_INPUT", "USER_NOT_ASSIGNED",
      "USER_MANAGEMENT_REQUIRED", "INVALID_REQUEST", "INVALID_PUSH_IMAGE", "INVALID_PUSH_IMAGE_URL", "REQUEST_NOT_PENDING",
      "INVALID_RECHARGE_AMOUNT", "INVALID_PAYMENT_METHOD", "INVALID_TRANSACTION_ID",
      "DUPLICATE_TRX", "RECHARGE_REQUEST_RETRY", "RECHARGE_ACCESS_REQUIRED",
      "RECHARGE_COMMIT_CONFLICT", "RECHARGE_COMMIT_INVALID_ARGUMENT", "RECHARGE_COMMIT_FAILED",
      "CANNOT_DELETE_MAIN_ADMIN", "AUTH_USER_DELETE_FAILED",
      "INVALID_PUSH_TOKEN", "INVALID_PUSH_CONTENT", "PUSH_DEVICE_LIMIT",
      "INVALID_SMS_PHONE", "INVALID_SMS_MESSAGE", "INVALID_SMS_REQUEST",
      "LOW_SMS_BALANCE", "DUPLICATE_SMS_REQUEST", "RECENT_DUPLICATE",
      "SMS_BALANCE_CONFLICT", "SMS_WALLET_SAVE_FAILED"
    ];
    const firestoreCodes = [
      "PERMISSION_DENIED", "FAILED_PRECONDITION", "ABORTED", "ALREADY_EXISTS",
      "NOT_FOUND", "RESOURCE_EXHAUSTED", "UNAVAILABLE", "INTERNAL",
      "INVALID_ARGUMENT", "DEADLINE_EXCEEDED"
    ];
    const rawCode = String(e && e.message || "");
    const message = allowed.includes(rawCode) || firestoreCodes.includes(rawCode)
      ? rawCode
      : "ADMIN_API_ERROR";
    console.error("E24 admin API request failed", {
      path: new URL(request.url).pathname,
      code: rawCode.slice(0, 80) || "UNKNOWN",
      httpStatus: Number(e && e.status) || 0,
      firestoreCode: String(e && e.firestoreCode || ""),
      firestoreMessage: String(e && e.firestoreMessage || "").slice(0, 500),
      writeSummary: Array.isArray(e && e.writeSummary) ? e.writeSummary : []
    });
    const status = message === "REQUEST_BODY_TOO_LARGE" ? 413 : ["AUTH_REQUIRED", "INVALID_TOKEN", "EMAIL_NOT_VERIFIED"].includes(message) ? 401 :
      ["ADMIN_REQUIRED", "MAIN_ADMIN_REQUIRED", "USER_MANAGEMENT_REQUIRED", "USER_NOT_ASSIGNED", "RECHARGE_ACCESS_REQUIRED"].includes(message) ? 403 :
      ["PERMISSION_DENIED"].includes(message) ? 403 : 400;
    return reply({ success: false, error: message }, status, allowedOrigin);
  }
}

export default { fetch(request, env) { return route(request, env); } };
