const MAIN_UID = "exITNpwyRNaWpoMWpW6BgMcMGbf2";
const MAIN_EMAIL = "mainul.ru.ac.bd@gmail.com";
const DEFAULT_ORIGINS = ["https://mainulsm37.github.io", "https://mainulru.github.io", "https://appassets.androidplatform.net"];

const json = (data, status, origin) => new Response(JSON.stringify(data), {
  status, headers: {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Authorization,Content-Type",
    "Vary": "Origin"
  }
});
const fail = (code, status = 400) => Object.assign(new Error(code), { status });

async function enforceRateLimits(env, checks) {
  const limiters = checks.map(([bindingName, key]) => {
    const limiter = env[bindingName];
    if (!limiter || typeof limiter.limit !== "function") throw fail("RATE_LIMITER_UNAVAILABLE", 503);
    return limiter.limit({ key: String(key || "unknown") });
  });
  const results = await Promise.all(limiters);
  if (results.some(result => !result || result.success !== true)) throw fail("RATE_LIMITED", 429);
}

function originFor(request, env) {
  const origin = request.headers.get("Origin") || "";
  const allowed = (env.ALLOWED_ORIGINS || DEFAULT_ORIGINS.join(",")).split(",").map(x => x.trim()).filter(Boolean);
  if (!origin) return "";
  if (allowed.includes(origin) || origin === "null" || origin === "http://localhost" || origin === "http://127.0.0.1") return origin;
  return null;
}
function b64url(value) {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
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
  return Object.fromEntries(Object.entries(data || {}).map(([key, value]) => [key, encodeValue(value)]));
}
function decodeValue(v) {
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return Number(v.doubleValue);
  if ("booleanValue" in v) return v.booleanValue;
  if ("timestampValue" in v) return v.timestampValue;
  if ("nullValue" in v) return null;
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(decodeValue);
  if ("mapValue" in v) return decodeFields(v.mapValue.fields || {});
  return null;
}
function decodeFields(fields = {}) {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, decodeValue(value)]));
}
async function googleToken(env) {
  const sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT || "{}");
  if (!sa.client_email || !sa.private_key) throw fail("SERVICE_ACCOUNT_CONFIG_MISSING", 503);
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(JSON.stringify({
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/datastore",
    aud: "https://oauth2.googleapis.com/token",
    iat: now, exp: now + 3600
  }));
  const unsigned = header + "." + claim;
  const pem = sa.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
  const key = await crypto.subtle.importKey("pkcs8", Uint8Array.from(atob(pem), c => c.charCodeAt(0)),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: unsigned + "." + b64url(new Uint8Array(signature)) })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) throw fail("SERVICE_ACCOUNT_AUTH_FAILED", 503);
  return data.access_token;
}
async function verifyUser(request, env) {
  const match = (request.headers.get("Authorization") || "").match(/^Bearer\s+(.+)$/i);
  if (!match) throw fail("AUTH_REQUIRED", 401);
  const response = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + encodeURIComponent(env.FIREBASE_API_KEY), {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken: match[1] })
  });
  const data = await response.json().catch(() => ({}));
  const user = data.users && data.users[0];
  if (!response.ok || !user || user.disabled) throw fail("AUTH_INVALID", 401);
  if (!user.emailVerified) throw fail("EMAIL_NOT_VERIFIED", 403);
  return { uid: user.localId, email: String(user.email || "").toLowerCase() };
}
async function firestore(env, token, path, options = {}) {
  let url = "https://firestore.googleapis.com/v1/projects/" + encodeURIComponent(env.FIREBASE_PROJECT_ID) +
    "/databases/(default)/documents/" + path;
  if (options.updateTime) url += "?currentDocument.updateTime=" + encodeURIComponent(options.updateTime);
  else if (options.createOnly) url += "?currentDocument.exists=false";
  const requestInit = {
    method: options.method || "GET",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: options.body ? JSON.stringify(options.body) : undefined
  };
  let response;
  for (let attempt = 0; attempt < 4; attempt++) {
    response = await fetch(url, requestInit);
    const retryable = response.status === 429 || response.status === 408 || [500, 502, 503, 504].includes(response.status);
    if (!retryable || attempt === 3) break;
    const retryAfter = Number(response.headers.get("Retry-After") || 0);
    const delay = retryAfter > 0
      ? Math.min(retryAfter * 1000, 5000)
      : Math.min(400 * (2 ** attempt), 3200) + Math.floor(Math.random() * 200);
    await new Promise(resolve => setTimeout(resolve, delay));
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok && !(options.allow404 && response.status === 404)) {
    throw fail(response.status === 404 ? "NOT_FOUND" : "FIRESTORE_" + response.status, response.status);
  }
  return { data, status: response.status };
}
async function callerRole(env, token, user) {
  if (user.uid === MAIN_UID || user.email === MAIN_EMAIL) return "main";
  const role = await firestore(env, token, "adminRoles/" + encodeURIComponent(user.uid), { allow404: true });
  if (role.status === 404) return "user";
  const value = decodeFields(role.data.fields || {});
  return value.active === true && ["full", "limited"].includes(value.role) ? value.role : "user";
}
function parseImage(dataUrl) {
  if (typeof dataUrl !== "string") throw fail("DOCUMENT_REQUIRED");
  const match = dataUrl.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!match) throw fail("INVALID_IMAGE_FORMAT");
  const binary = atob(match[2]);
  // Store each image in its own Firestore document, below the 1 MiB document limit.
  if (dataUrl.length > 600000 || binary.length > 450 * 1024) throw fail("IMAGE_TOO_LARGE");
  return { dataUrl, contentType: "image/" + match[1] };
}
async function readBody(request, maxBytes = 18 * 1024 * 1024) {
  const length = Number(request.headers.get("Content-Length") || 0);
  if (length > maxBytes) throw fail("REQUEST_TOO_LARGE", 413);
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > maxBytes) throw fail("REQUEST_TOO_LARGE", 413);
  try { return JSON.parse(raw); } catch (_) { throw fail("INVALID_JSON"); }
}
async function saveApplication(request, env, user, token) {
  const body = await readBody(request);
  const fields = body.fields || {};
  const required = ["nidNumber", "dateOfBirth", "businessName", "businessType", "businessAddress", "mobile"];
  for (const key of required) {
    if (typeof fields[key] !== "string" || !fields[key].trim()) throw fail("MISSING_" + key.toUpperCase());
  }
  if (!/^\d{10,17}$/.test(fields.nidNumber.replace(/[\s-]/g, ""))) throw fail("INVALID_NID_NUMBER");
  if (!/^01[3-9]\d{8}$/.test(fields.mobile.trim())) throw fail("INVALID_MOBILE");
  const documents = body.documents || {};
  const expected = ["nidFront", "nidBack", "selfie", "businessPhoto"];
  for (const key of expected) if (!documents[key]) throw fail("DOCUMENT_REQUIRED_" + key.toUpperCase());

  const path = "qrApplications/" + encodeURIComponent(user.uid);
  const existing = await firestore(env, token, path, { allow404: true });
  if (existing.status !== 404) {
    const old = decodeFields(existing.data.fields || {});
    if (old.status === "PENDING" || old.status === "APPROVED") throw fail("APPLICATION_ALREADY_EXISTS", 409);
  }
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const stored = {};
  const savedImageDocs = [];
  try {
    for (const name of expected) {
      const image = parseImage(documents[name]);
      const imageDocId = user.uid + "_" + id + "_" + name;
      const imagePath = "qrApplicationDocuments/" + encodeURIComponent(imageDocId);
      await firestore(env, token, imagePath, { method: "PATCH", body: { fields: encodeFields({
        uid: user.uid, applicationId: id, type: name, dataUrl: image.dataUrl, contentType: image.contentType
      }) } });
      savedImageDocs.push(imagePath);
      stored[name] = { available: true };
    }
    const record = {
      applicationId: id, uid: user.uid, email: user.email,
      fields: {
        nidLast4: fields.nidNumber.replace(/[\s-]/g, "").slice(-4),
        dateOfBirth: fields.dateOfBirth,
        businessName: fields.businessName.trim().slice(0, 100),
        businessType: fields.businessType.trim().slice(0, 60),
        businessAddress: fields.businessAddress.trim().slice(0, 300),
        mobile: fields.mobile.trim(),
        bankName: String(fields.bankName || "").trim().slice(0, 100),
        bankAccountName: String(fields.bankAccountName || "").trim().slice(0, 100),
        bankAccountNumber: String(fields.bankAccountNumber || "").trim().slice(0, 40)
      },
      documents: stored, status: "PENDING", submittedAt: now,
      reviewedAt: null, reviewedBy: null, reviewNote: ""
    };
    const documentName = "projects/" + env.FIREBASE_PROJECT_ID + "/databases/(default)/documents/" + path;
    const write = { update: { name: documentName, fields: encodeFields(record) } };
    if (existing.status === 404) write.currentDocument = { exists: false };
    else write.currentDocument = { updateTime: existing.data.updateTime };
    const commit = await fetch("https://firestore.googleapis.com/v1/projects/" + env.FIREBASE_PROJECT_ID + "/databases/(default)/documents:commit", {
      method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify({ writes: [write] })
    });
    if (!commit.ok) throw fail("APPLICATION_SAVE_FAILED", 500);
    return { success: true, applicationId: id, status: "PENDING" };
  } catch (error) {
    await Promise.all(savedImageDocs.map(path => firestore(env, token, path, { method: "DELETE", allow404: true }).catch(() => {})));
    throw error;
  }
}
function publicApplication(app) {
  const safe = { ...app };
  if (safe.documents) safe.documents = Object.fromEntries(Object.keys(safe.documents).map(type => [type, { available: true }]));
  return safe;
}
async function listApplications(env, token) {
  const all = [];
  let pageToken = "";
  do {
    const suffix = "?pageSize=100" + (pageToken ? "&pageToken=" + encodeURIComponent(pageToken) : "");
    const response = await firestore(env, token, "qrApplications" + suffix);
    all.push(...(response.data.documents || []).map(doc => publicApplication(decodeFields(doc.fields || {}))));
    pageToken = response.data.nextPageToken || "";
  } while (pageToken);
  return all;
}
async function ensureApprovedQrAccount(env, token, uid, current) {
  const app = decodeFields(current.data.fields || {});
  if (app.status !== "APPROVED") return app;
  const rawId = String(app.applicationId || "").replace(/[^a-z0-9]/gi, "").toUpperCase();
  if (rawId.length < 12) throw fail("QR_APPLICATION_ID_INVALID", 409);
  const reference = /^E24APP-[A-Z0-9]{12}$/.test(app.applicationReference || "")
    ? app.applicationReference : "E24APP-" + rawId.slice(0, 12);
  const accountId = app.qrAccount?.accountId || "E24QR-" + rawId.slice(0, 12);
  const issuedAt = app.qrAccount?.issuedAt || app.reviewedAt || new Date().toISOString();
  const qrAccount = { ...(app.qrAccount || {}), applicationReference: reference, accountId, issuedAt, status: "ACTIVE" };
  const updated = { ...app, applicationReference: reference, qrAccount };
  const appPath = "qrApplications/" + encodeURIComponent(uid);
  const appName = "projects/" + env.FIREBASE_PROJECT_ID + "/databases/(default)/documents/" + appPath;
  const qrPath = "qrAccounts/" + encodeURIComponent(reference);
  const qrName = "projects/" + env.FIREBASE_PROJECT_ID + "/databases/(default)/documents/" + qrPath;
  const publicAccount = { applicationReference: reference, accountId, ownerUid: uid,
    businessName: app.fields?.businessName || "", businessType: app.fields?.businessType || "",
    status: "ACTIVE", issuedAt };
  const response = await fetch("https://firestore.googleapis.com/v1/projects/" + env.FIREBASE_PROJECT_ID + "/databases/(default)/documents:commit", {
    method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ writes: [
      { update: { name: appName, fields: encodeFields(updated) }, currentDocument: { updateTime: current.data.updateTime } },
      { update: { name: qrName, fields: encodeFields(publicAccount) } }
    ] })
  });
  if (!response.ok) throw fail("QR_ACCOUNT_ISSUE_FAILED", 500);
  return updated;
}
async function reviewApplication(request, env, user, token, uid) {
  const role = await callerRole(env, token, user);
  if (!["main", "full"].includes(role)) throw fail("ADMIN_REQUIRED", 403);
  const body = await readBody(request);
  if (!["APPROVED", "REJECTED"].includes(body.status)) throw fail("INVALID_REVIEW_STATUS");
  const path = "qrApplications/" + encodeURIComponent(uid);
  const current = await firestore(env, token, path);
  const app = decodeFields(current.data.fields || {});
  if (app.status !== "PENDING") throw fail("APPLICATION_NOT_PENDING", 409);
  const now = new Date().toISOString();
  const updated = { ...app, status: body.status, reviewedAt: now, reviewedBy: user.uid, reviewNote: String(body.note || "").trim().slice(0, 500) };
  const writes = [];
  const documentName = "projects/" + env.FIREBASE_PROJECT_ID + "/databases/(default)/documents/" + path;
  if (body.status === "APPROVED") {
    updated.applicationReference = "E24APP-" + app.applicationId.replace(/-/g, "").slice(0, 12).toUpperCase();
    updated.qrAccount = { applicationReference: updated.applicationReference, accountId: "E24QR-" + app.applicationId.replace(/-/g, "").slice(0, 12).toUpperCase(), issuedAt: now, status: "ACTIVE" };
    const qrPath = "qrAccounts/" + encodeURIComponent(updated.applicationReference);
    const qrName = "projects/" + env.FIREBASE_PROJECT_ID + "/databases/(default)/documents/" + qrPath;
    const publicAccount = { applicationReference: updated.applicationReference, accountId: updated.qrAccount.accountId, ownerUid: uid, businessName: app.fields.businessName, businessType: app.fields.businessType, status: "ACTIVE", issuedAt: now };
    writes.push({ update: { name: qrName, fields: encodeFields(publicAccount) }, currentDocument: { exists: false } });
  }
  writes.push({ update: { name: documentName, fields: encodeFields(updated) }, currentDocument: { updateTime: current.data.updateTime } });
  const response = await fetch("https://firestore.googleapis.com/v1/projects/" + env.FIREBASE_PROJECT_ID + "/databases/(default)/documents:commit", {
    method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify({ writes })
  });
  if (!response.ok) throw fail("REVIEW_SAVE_FAILED", 500);
  return { success: true, status: updated.status, applicationReference: updated.applicationReference || null, qrAccount: updated.qrAccount || null };
}

async function createDemoPayment(request, env, token, reference) {
  if (String(env.PAYMENT_MODE || "DEMO").toUpperCase() !== "DEMO") throw fail("LIVE_PAYMENT_PROVIDER_NOT_CONFIGURED", 503);
  if (!/^E24APP-[A-Z0-9]{12}$/.test(reference)) throw fail("QR_ACCOUNT_NOT_FOUND", 404);
  const body = await readBody(request, 16 * 1024);
  const amount = Number(body.amount);
  const methods = ["BKASH_DEMO", "NAGAD_DEMO", "BANK_DEMO"];
  if (!Number.isFinite(amount) || amount < 1 || amount > 1000000 || Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-8) throw fail("INVALID_PAYMENT_AMOUNT");
  if (!methods.includes(body.method)) throw fail("INVALID_PAYMENT_METHOD");
  const accountResult = await firestore(env, token, "qrAccounts/" + encodeURIComponent(reference), { allow404: true });
  if (accountResult.status === 404) throw fail("QR_ACCOUNT_NOT_FOUND", 404);
  const account = decodeFields(accountResult.data.fields || {});
  if (account.status !== "ACTIVE") throw fail("QR_ACCOUNT_INACTIVE", 404);
  if (!account.ownerUid) {
    let pageToken = "", match = null, pages = 0;
    do {
      const suffix = "?pageSize=100" + (pageToken ? "&pageToken=" + encodeURIComponent(pageToken) : "");
      const apps = await firestore(env, token, "qrApplications" + suffix);
      match = (apps.data.documents || []).map(doc => decodeFields(doc.fields || {}))
        .find(app => app.applicationReference === reference && app.status === "APPROVED");
      pageToken = apps.data.nextPageToken || "";
      pages++;
    } while (!match && pageToken && pages < 10);
    if (!match || !match.uid) throw fail("QR_ACCOUNT_INACTIVE", 404);
    account.ownerUid = match.uid;
  }
  const id = "E24PAY-" + crypto.randomUUID().replace(/-/g, "").toUpperCase();
  const now = new Date().toISOString();
  const amountMinor = Math.round(amount * 100);
  const intent = { paymentId: id, provider: "E24_TEST_SIMULATOR", providerPaymentId: id,
    idempotencyKey: id, schemaVersion: 2, applicationReference: reference, accountId: account.accountId, ownerUid: account.ownerUid,
    businessName: account.businessName, amount, amountMinor, currency: "BDT", method: body.method,
    mode: "DEMO", status: "PENDING", createdAt: now, updatedAt: now };
  const path = "qrPaymentIntents/" + id;
  const name = "projects/" + env.FIREBASE_PROJECT_ID + "/databases/(default)/documents/" + path;
  const txPath = "qrPaymentTransactions/" + id;
  const txName = "projects/" + env.FIREBASE_PROJECT_ID + "/databases/(default)/documents/" + txPath;
  const pendingTransaction = { ...intent, transactionId: id, provider: "E24_TEST_SIMULATOR",
    providerPaymentId: id, demoNotice: "DEMO_ONLY_NO_REAL_MONEY", idempotencyKey: id };
  const response = await fetch("https://firestore.googleapis.com/v1/projects/" + env.FIREBASE_PROJECT_ID + "/databases/(default)/documents:commit", {
    method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ writes: [
      { update: { name, fields: encodeFields(intent) }, currentDocument: { exists: false } },
      { update: { name: txName, fields: encodeFields(pendingTransaction) }, currentDocument: { exists: false } }
    ] })
  });
  if (!response.ok) throw fail("PAYMENT_CREATE_FAILED", 500);
  return { success: true, mode: "DEMO", payment: { paymentId: id, amount, currency: "BDT", method: body.method, status: "PENDING", businessName: account.businessName } };
}
async function confirmDemoPayment(env, token, paymentId, requestedOutcome) {
  if (!/^E24PAY-[A-F0-9]{32}$/.test(paymentId)) throw fail("PAYMENT_NOT_FOUND", 404);
  const outcome = String(requestedOutcome || "SUCCESS").toUpperCase();
  if (!["SUCCESS", "FAILED", "PENDING"].includes(outcome)) throw fail("INVALID_TEST_OUTCOME");
  const path = "qrPaymentIntents/" + paymentId;
  const current = await firestore(env, token, path, { allow404: true });
  if (current.status === 404) throw fail("PAYMENT_NOT_FOUND", 404);
  const intent = decodeFields(current.data.fields || {});
  if (intent.mode !== "DEMO") throw fail("PAYMENT_MODE_INVALID", 409);
  if (intent.status !== "PENDING") return { success: true, mode: "DEMO", provider: "E24_TEST_SIMULATOR", payment: { paymentId, status: intent.status, amount: intent.amount, amountMinor: intent.amountMinor || Math.round(Number(intent.amount) * 100), currency: "BDT", businessName: intent.businessName, method: intent.method } };
  if (outcome === "PENDING") return { success: true, mode: "DEMO", provider: "E24_TEST_SIMULATOR", payment: { paymentId, status: "PENDING", amount: intent.amount, amountMinor: intent.amountMinor || Math.round(Number(intent.amount) * 100), currency: "BDT", businessName: intent.businessName, method: intent.method } };
  const status = outcome;
  const now = new Date().toISOString();
  const updated = { ...intent, status, updatedAt: now, completedAt: now };
  const intentName = "projects/" + env.FIREBASE_PROJECT_ID + "/databases/(default)/documents/" + path;
  const txPath = "qrPaymentTransactions/" + paymentId;
  const txName = "projects/" + env.FIREBASE_PROJECT_ID + "/databases/(default)/documents/" + txPath;
  const transaction = { ...updated, provider: "E24_TEST_SIMULATOR", providerPaymentId: intent.providerPaymentId || paymentId,
    amountMinor: intent.amountMinor || Math.round(Number(intent.amount) * 100), idempotencyKey: intent.idempotencyKey || paymentId,
    simulationOutcome: outcome, simulatedAt: now, demoNotice: "DEMO_ONLY_NO_REAL_MONEY", transactionId: paymentId };
  const txCurrent = await firestore(env, token, txPath, { allow404: true });
  const txWrite = txCurrent.status === 404
    ? { update: { name: txName, fields: encodeFields(transaction) }, currentDocument: { exists: false } }
    : { update: { name: txName, fields: encodeFields(transaction) }, currentDocument: { updateTime: txCurrent.data.updateTime } };
  const response = await fetch("https://firestore.googleapis.com/v1/projects/" + env.FIREBASE_PROJECT_ID + "/databases/(default)/documents:commit", {
    method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ writes: [
      { update: { name: intentName, fields: encodeFields(updated) }, currentDocument: { updateTime: current.data.updateTime } },
      txWrite
    ] })
  });
  if (!response.ok) {
    const latest = await firestore(env, token, path, { allow404: true });
    if (latest.status !== 404) {
      const value = decodeFields(latest.data.fields || {});
      if (value.status !== "PENDING") return { success: true, mode: "DEMO", payment: { paymentId, status: value.status, amount: value.amount, currency: "BDT", businessName: value.businessName } };
    }
    throw fail("PAYMENT_CONFIRM_FAILED", 409);
  }
  return { success: true, mode: "DEMO", provider: "E24_TEST_SIMULATOR", payment: { paymentId, status, amount: intent.amount,
    amountMinor: intent.amountMinor || Math.round(Number(intent.amount) * 100), currency: "BDT",
    businessName: intent.businessName, method: intent.method, completedAt: now } };
}
function decodeCursor(value) {
  if (!value) return null;
  try {
    const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
    const parsed = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(padded), c => c.charCodeAt(0))));
    if (typeof parsed.createdAt !== "string" ||
        typeof parsed.name !== "string" ||
        !/\/documents\/qrPaymentTransactions\/E24PAY-[A-F0-9]{32}$/.test(parsed.name)) {
      throw new Error("invalid cursor");
    }
    return parsed;
  } catch (_) {
    throw fail("INVALID_PAYMENT_HISTORY_CURSOR");
  }
}
async function merchantTransactions(env, token, uid, urlParams) {
  // Stable newest-first paging; ownerUid keeps every query scoped to this merchant.
  const pageSize = Math.min(100, Math.max(1, Number(urlParams.get("limit") || 50)));
  if (!Number.isInteger(pageSize)) throw fail("INVALID_PAYMENT_HISTORY_LIMIT");
  const cursor = decodeCursor(urlParams.get("cursor"));
  const url = "https://firestore.googleapis.com/v1/projects/" + encodeURIComponent(env.FIREBASE_PROJECT_ID) +
    "/databases/(default)/documents:runQuery";
  const structuredQuery = {
    from: [{ collectionId: "qrPaymentTransactions" }],
    where: {
      fieldFilter: {
        field: { fieldPath: "ownerUid" },
        op: "EQUAL",
        value: { stringValue: uid }
      }
    },
    orderBy: [
      { field: { fieldPath: "createdAt" }, direction: "DESCENDING" },
      { field: { fieldPath: "__name__" }, direction: "DESCENDING" }
    ],
    limit: pageSize + 1
  };
  if (cursor) {
    structuredQuery.startAt = {
      values: [{ stringValue: cursor.createdAt }, { referenceValue: cursor.name }],
      before: false
    };
  }
  let response;
  for (let attempt = 0; attempt < 4; attempt++) {
    response = await fetch(url, {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({ structuredQuery })
    });
    const retryable = response.status === 429 || response.status === 408 || [500, 502, 503, 504].includes(response.status);
    if (!retryable || attempt === 3) break;
    const retryAfter = Number(response.headers.get("Retry-After") || 0);
    const delay = retryAfter > 0
      ? Math.min(retryAfter * 1000, 5000)
      : Math.min(400 * (2 ** attempt), 3200) + Math.floor(Math.random() * 200);
    await new Promise(resolve => setTimeout(resolve, delay));
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw fail("FIRESTORE_" + response.status, response.status);
  const documents = (Array.isArray(data) ? data : []).map(item => item.document).filter(Boolean);
  const hasMore = documents.length > pageSize;
  const page = documents.slice(0, pageSize);
  const last = page[page.length - 1];
  const nextCursor = hasMore && last
    ? b64url(JSON.stringify({ createdAt: decodeFields(last.fields || {}).createdAt, name: last.name }))
    : null;
  const transactions = page.map(doc => {
    const { ownerUid, ...row } = decodeFields(doc.fields || {});
    return row;
  });
  return { transactions, hasMore, nextCursor };
}
const LEDGER_ENTRY_TYPES = new Set([
  "PAYMENT_CREDIT", "PROCESSING_FEE", "REFUND_DEBIT", "CHARGEBACK_DEBIT",
  "SETTLEMENT_RELEASE", "PAYOUT_DEBIT", "PAYOUT_REVERSAL", "ADJUSTMENT"
]);
function assertLedgerAmount(value) {
  if (!Number.isSafeInteger(value) || value === 0) throw fail("LEDGER_AMOUNT_INVALID");
  return value;
}
async function appendVerifiedLiveLedgerEntry(env, token, input) {
  // Internal foundation only: no public route calls this until a provider verifier exists.
  if (!input || input.verified !== true || input.mode !== "LIVE") throw fail("LIVE_PAYMENT_NOT_VERIFIED", 403);
  if (typeof input.ownerUid !== "string" || !input.ownerUid ||
      typeof input.sourceEventId !== "string" || !input.sourceEventId ||
      !LEDGER_ENTRY_TYPES.has(input.type)) throw fail("LEDGER_ENTRY_INVALID");
  const amountPaisa = assertLedgerAmount(input.amountPaisa);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(
    input.ownerUid + "|" + input.sourceEventId + "|" + input.type
  ));
  const entryId = "E24LEDGER-" + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
  const now = new Date().toISOString();
  const record = {
    entryId, ownerUid: input.ownerUid, paymentId: String(input.paymentId || ""),
    settlementId: String(input.settlementId || ""), payoutId: String(input.payoutId || ""),
    type: input.type, amountPaisa, currency: "BDT", mode: "LIVE",
    sourceEventId: input.sourceEventId, idempotencyKey: entryId,
    createdAt: now, updatedAt: now, schemaVersion: 1
  };
  try {
    await firestore(env, token, "qrMerchantLedgerEntries/" + entryId, {
      method: "PATCH", createOnly: true, body: { fields: encodeFields(record) }
    });
    return { created: true, entryId };
  } catch (error) {
    if (error.status === 409 || error.status === 400) {
      const existing = await firestore(env, token, "qrMerchantLedgerEntries/" + entryId, { allow404: true });
      if (existing.status !== 404) {
        const saved = decodeFields(existing.data.fields || {});
        if (saved.ownerUid === input.ownerUid && saved.sourceEventId === input.sourceEventId &&
            saved.type === input.type && saved.mode === "LIVE") {
          return { created: false, duplicate: true, entryId };
        }
      }
    }
    throw error;
  }
}
async function merchantLiveLedgerSummary(env, token, uid) {
  const endpoint = "https://firestore.googleapis.com/v1/projects/" + encodeURIComponent(env.FIREBASE_PROJECT_ID) +
    "/databases/(default)/documents:runQuery";
  const summary = {
    grossPaisa: 0, feePaisa: 0, refundPaisa: 0, chargebackPaisa: 0,
    netReceivablePaisa: 0, settledPaisa: 0, paidOutPaisa: 0,
    reservedPaisa: 0, availablePaisa: 0, entryCount: 0, currency: "BDT", mode: "LIVE"
  };
  let cursorName = null;
  let pages = 0;
  do {
    const structuredQuery = {
      from: [{ collectionId: "qrMerchantLedgerEntries" }],
      where: { fieldFilter: {
        field: { fieldPath: "ownerUid" }, op: "EQUAL", value: { stringValue: uid }
      }},
      orderBy: [{ field: { fieldPath: "__name__" }, direction: "ASCENDING" }],
      limit: 501
    };
    if (cursorName) structuredQuery.startAt = { values: [{ referenceValue: cursorName }], before: false };
    const response = await fetch(endpoint, {
      method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({ structuredQuery })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw fail("MERCHANT_LEDGER_READ_FAILED", response.status);
    const documents = (Array.isArray(data) ? data : []).map(item => item.document).filter(Boolean);
    const hasMore = documents.length > 500;
    const page = documents.slice(0, 500);
    for (const document of page) {
      const entry = decodeFields(document.fields || {});
      if (entry.ownerUid !== uid || entry.mode !== "LIVE") continue;
      if (!LEDGER_ENTRY_TYPES.has(entry.type)) throw fail("MERCHANT_LEDGER_ENTRY_INVALID", 500);
      const amount = assertLedgerAmount(entry.amountPaisa);
      summary.entryCount++;
      if (entry.type === "PAYMENT_CREDIT") summary.grossPaisa += Math.abs(amount);
      else if (entry.type === "PROCESSING_FEE") summary.feePaisa += Math.abs(amount);
      else if (entry.type === "REFUND_DEBIT") summary.refundPaisa += Math.abs(amount);
      else if (entry.type === "CHARGEBACK_DEBIT") summary.chargebackPaisa += Math.abs(amount);
      else if (entry.type === "SETTLEMENT_RELEASE") summary.settledPaisa += amount;
      else if (entry.type === "PAYOUT_DEBIT") summary.paidOutPaisa += Math.abs(amount);
      else if (entry.type === "PAYOUT_REVERSAL") summary.paidOutPaisa -= Math.abs(amount);
      else if (entry.type === "ADJUSTMENT") summary.settledPaisa += amount;
      for (const key of ["grossPaisa", "feePaisa", "refundPaisa", "chargebackPaisa", "settledPaisa", "paidOutPaisa"]) {
        if (!Number.isSafeInteger(summary[key])) throw fail("MERCHANT_LEDGER_TOTAL_OVERFLOW", 500);
      }
    }
    cursorName = hasMore && page.length ? page[page.length - 1].name : null;
    pages++;
    if (hasMore && pages >= 100) throw fail("MERCHANT_LEDGER_SCAN_LIMIT", 503);
  } while (cursorName);
  summary.netReceivablePaisa = summary.grossPaisa - summary.feePaisa - summary.refundPaisa - summary.chargebackPaisa;
  summary.availablePaisa = Math.max(0, summary.settledPaisa - summary.paidOutPaisa - summary.reservedPaisa);
  summary.withdrawablePaisa = 0;
  summary.withdrawableAmount = 0;
  summary.notice = "LIVE_LEDGER_FOUNDATION_ONLY_PAYOUT_DISABLED";
  return summary;
}
async function merchantDemoTopUps(env, token, uid) {
  const endpoint = "https://firestore.googleapis.com/v1/projects/" + encodeURIComponent(env.FIREBASE_PROJECT_ID) +
    "/databases/(default)/documents:runQuery";
  const structuredQuery = {
    from: [{ collectionId: "qrDemoTopUps" }],
    where: { fieldFilter: {
      field: { fieldPath: "ownerUid" }, op: "EQUAL", value: { stringValue: uid }
    }},
    limit: 501
  };
  const response = await fetch(endpoint, {
    method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ structuredQuery })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw fail("DEMO_TOPUP_HISTORY_READ_FAILED", response.status);
  const docs = (Array.isArray(data) ? data : []).map(item => item.document).filter(Boolean);
  if (docs.length > 500) throw fail("DEMO_TOPUP_HISTORY_LIMIT", 503);
  return docs.map(doc => decodeFields(doc.fields || {})).filter(row => row.ownerUid === uid);
}
async function createMerchantDemoTopUp(request, env, user, token) {
  if (String(env.PAYMENT_MODE || "DEMO").toUpperCase() !== "DEMO") throw fail("DEMO_TOPUP_DISABLED", 503);
  const appResult = await firestore(env, token, "qrApplications/" + encodeURIComponent(user.uid), { allow404: true });
  const app = appResult.status === 404 ? null : decodeFields(appResult.data.fields || {});
  if (!app || app.status !== "APPROVED") throw fail("QR_ACCOUNT_NOT_ACTIVE", 403);
  const body = await readBody(request);
  const amount = Number(body.amount);
  const amountPaisa = Math.round(amount * 100);
  const method = String(body.method || "").trim().toUpperCase();
  const reference = String(body.reference || "").trim();
  if (!Number.isFinite(amount) || amountPaisa < 100 || amountPaisa > 100000000 ||
      Math.abs(amount * 100 - amountPaisa) > 1e-8) throw fail("INVALID_DEMO_TOPUP_AMOUNT");
  if (!["BKASH", "NAGAD", "BANK"].includes(method)) throw fail("INVALID_DEMO_TOPUP_METHOD");
  if (!/^[A-Z0-9-]{12,64}$/.test(reference)) throw fail("INVALID_DEMO_TOPUP_REFERENCE");
  const now = new Date().toISOString();
  const topUp = {
    topUpId: "E24-TOPUP-" + reference,
    ownerUid: user.uid,
    applicationReference: app.applicationReference || app.qrAccount?.applicationReference || "",
    amount: amountPaisa / 100,
    amountPaisa,
    currency: "BDT",
    method,
    reference,
    mode: "DEMO",
    status: "COMPLETED · DEMO",
    demoNotice: "DEMO_ONLY_NO_REAL_MONEY",
    createdAt: now,
    createdBy: user.uid
  };
  const path = "qrDemoTopUps/" + encodeURIComponent(user.uid + "_" + reference);
  const saved = await firestore(env, token, path, {
    method: "PATCH", createOnly: true, body: { fields: encodeFields(topUp) }
  });
  if (saved.status !== 200 && saved.status !== 201) throw fail("DEMO_TOPUP_SAVE_FAILED", 500);
  return { success: true, topUp };
}
async function merchantDemoLedgerEntries(env, token, uid) {
  const endpoint = "https://firestore.googleapis.com/v1/projects/" + encodeURIComponent(env.FIREBASE_PROJECT_ID) +
    "/databases/(default)/documents:runQuery";
  const structuredQuery = {
    from: [{ collectionId: "qrDemoLedgerEntries" }],
    where: { fieldFilter: {
      field: { fieldPath: "ownerUid" }, op: "EQUAL", value: { stringValue: uid }
    }},
    limit: 501
  };
  const response = await fetch(endpoint, {
    method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ structuredQuery })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw fail("DEMO_LEDGER_READ_FAILED", response.status);
  const docs = (Array.isArray(data) ? data : []).map(item => item.document).filter(Boolean);
  if (docs.length > 500) throw fail("DEMO_LEDGER_HISTORY_LIMIT", 503);
  return docs.map(doc => decodeFields(doc.fields || {})).filter(row => row.ownerUid === uid)
    .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
}
async function findApprovedMerchantByMobile(env, token, mobile) {
  const endpoint = "https://firestore.googleapis.com/v1/projects/" + encodeURIComponent(env.FIREBASE_PROJECT_ID) +
    "/databases/(default)/documents:runQuery";
  const structuredQuery = {
    from: [{ collectionId: "qrApplications" }],
    where: { fieldFilter: {
      field: { fieldPath: "fields.mobile" }, op: "EQUAL", value: { stringValue: mobile }
    }},
    limit: 100
  };
  const response = await fetch(endpoint, {
    method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ structuredQuery })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw fail("RECIPIENT_LOOKUP_FAILED", response.status);
  const docs = (Array.isArray(data) ? data : []).map(item => item.document).filter(Boolean);
  const matches = docs.map(doc => decodeFields(doc.fields || {})).filter(row => row.status === "APPROVED" && row.fields?.mobile === mobile);
  if (matches.length !== 1 || !matches[0].uid) throw fail("RECIPIENT_MERCHANT_NOT_FOUND", 404);
  return matches[0];
}
async function findApprovedMerchantByQrReference(env, token, reference) {
  if (!/^E24APP-[A-Z0-9]{12}$/.test(reference)) throw fail("INVALID_RECIPIENT_QR", 400);
  const result = await firestore(env, token, "qrAccounts/" + encodeURIComponent(reference), { allow404: true });
  if (result.status === 404) throw fail("RECIPIENT_MERCHANT_NOT_FOUND", 404);
  const account = decodeFields(result.data.fields || {});
  if (account.status !== "ACTIVE" || !account.ownerUid) throw fail("RECIPIENT_MERCHANT_NOT_FOUND", 404);
  return { uid: account.ownerUid, fields: { businessName: account.businessName || "" }, applicationReference: reference };
}
async function createMerchantDemoTransaction(request, env, user, token) {
  if (String(env.PAYMENT_MODE || "DEMO").toUpperCase() !== "DEMO") throw fail("DEMO_SERVICES_DISABLED", 503);
  const appResult = await firestore(env, token, "qrApplications/" + encodeURIComponent(user.uid), { allow404: true });
  const app = appResult.status === 404 ? null : decodeFields(appResult.data.fields || {});
  if (!app || app.status !== "APPROVED") throw fail("QR_ACCOUNT_NOT_ACTIVE", 403);
  const body = await readBody(request);
  const service = String(body.service || "").trim().toLowerCase();
  const allowed = {
    sendmoney: "সেন্ড মানি", banktransfer: "ব্যাংক ট্রান্সফার",
    wallettransfer: "ওয়ালেট ট্রান্সফার", recharge: "মোবাইল রিচার্জ",
    payment: "পেমেন্ট", electricity: "বিল পেমেন্ট"
  };
  if (!Object.prototype.hasOwnProperty.call(allowed, service)) throw fail("INVALID_DEMO_SERVICE");
  const amount = Number(body.amount);
  const amountPaisa = Math.round(amount * 100);
  const target = String(body.target || "").trim().slice(0, 120);
  const rechargeOperators = { GP: "গ্রামীণফোন", ROBI: "রবি", AIRTEL: "এয়ারটেল", BANGLALINK: "বাংলালিংক", TELETALK: "টেলিটক", SKITTO: "স্কিট্টো" };
  const operator = service === "recharge" ? String(body.operator || "").trim().toUpperCase() : "";
  if (service === "recharge" && !Object.prototype.hasOwnProperty.call(rechargeOperators, operator)) throw fail("INVALID_RECHARGE_OPERATOR");
  if (!Number.isFinite(amount) || amountPaisa < 100 || amountPaisa > 100000000 ||
      Math.abs(amount * 100 - amountPaisa) > 1e-8) throw fail("INVALID_DEMO_SERVICE_AMOUNT");
  if (target.length < 2) throw fail("INVALID_DEMO_SERVICE_TARGET");
  if (service === "recharge" && !/^01[3-9][0-9]{8}$/.test(target.replace(/[^0-9]/g, ""))) throw fail("INVALID_RECHARGE_MOBILE");
  if (service === "wallettransfer" && !/^01[3-9][0-9]{8}$/.test(target.replace(/[^0-9]/g, ""))) throw fail("INVALID_WALLET_RECIPIENT");
  if (service === "banktransfer" && target.length < 8) throw fail("INVALID_BANK_TRANSFER_TARGET");
  if (service === "electricity" && target.length < 6) throw fail("INVALID_BILL_TARGET");
  let recipient = null;
  if (service === "sendmoney") {
    const recipientQrRef = String(body.recipientQrRef || "").trim().toUpperCase();
    if (recipientQrRef) {
      recipient = await findApprovedMerchantByQrReference(env, token, recipientQrRef);
    } else {
      const mobile = target.replace(/[^0-9]/g, "");
      if (!/^01[3-9][0-9]{8}$/.test(mobile)) throw fail("INVALID_RECIPIENT_MOBILE");
      recipient = await findApprovedMerchantByMobile(env, token, mobile);
    }
    if (recipient.uid === user.uid) throw fail("CANNOT_SEND_TO_SELF");
  }
  // Read the per-merchant guard BEFORE reading balance. The guard's updateTime
  // is used as a compare-and-set token in the same commit as the ledger writes.
  // Any competing send committed after this read makes this request fail safely.
  const balanceGuardPath = "qrDemoBalanceGuards/" + encodeURIComponent(user.uid);
  const balanceGuard = await firestore(env, token, balanceGuardPath, { allow404: true });
  const [balance, withdrawals] = await Promise.all([
    merchantDemoBalance(env, token, user.uid), merchantWithdrawalRequests(env, token, user.uid)
  ]);
  const availablePaisa = Math.round(Number(balance.amount || 0) * 100) -
    withdrawalCompletedPaisa(withdrawals) - withdrawalReservedPaisa(withdrawals);
  if (amountPaisa > availablePaisa) throw fail("INSUFFICIENT_DEMO_BALANCE", 409);
  const id = "E24SVC-" + crypto.randomUUID().replace(/-/g, "").toUpperCase();
  const now = new Date().toISOString();
  const common = {
    transactionId: id, service, title: allowed[service], amount: amountPaisa / 100,
    amountPaisa, currency: "BDT", target, ...(service === "recharge" ? { operator, operatorName: rechargeOperators[operator] } : {}), mode: "DEMO", status: "COMPLETED · DEMO",
    createdAt: now, demoNotice: "DEMO_ONLY_NO_REAL_MONEY"
  };
  const senderEntry = { ...common, ownerUid: user.uid, direction: "OUT", reference: id };
  const guardVersion = Number(decodeFields(balanceGuard.data?.fields || {}).version || 0);
  if (!Number.isSafeInteger(guardVersion) || guardVersion < 0) throw fail("DEMO_BALANCE_GUARD_INVALID", 500);
  const nextGuard = {
    uid: user.uid, version: guardVersion + 1,
    updatedAt: now, lastTransactionId: id
  };
  const guardName = "projects/" + env.FIREBASE_PROJECT_ID + "/databases/(default)/documents/" + balanceGuardPath;
  const guardWrite = {
    update: { name: guardName, fields: encodeFields(nextGuard) },
    currentDocument: balanceGuard.status === 404
      ? { exists: false }
      : { updateTime: balanceGuard.data.updateTime }
  };
  // The guard and ledger entries are committed atomically. Firestore rejects
  // a stale updateTime/exists precondition, preventing parallel overspending.
  const writes = [guardWrite, {
    update: { name: "projects/" + env.FIREBASE_PROJECT_ID + "/databases/(default)/documents/qrDemoLedgerEntries/" + id + "_OUT",
      fields: encodeFields(senderEntry) }, currentDocument: { exists: false }
  }];
  if (recipient) {
    const recipientEntry = {
      ...common, ownerUid: recipient.uid, direction: "IN",
      title: "সেন্ড মানি গ্রহণ", senderUid: user.uid, senderBusinessName: String(app.fields?.businessName || ""),
      reference: id
    };
    writes.push({
      update: { name: "projects/" + env.FIREBASE_PROJECT_ID + "/databases/(default)/documents/qrDemoLedgerEntries/" + id + "_IN",
        fields: encodeFields(recipientEntry) }, currentDocument: { exists: false }
    });
  }
  const response = await fetch("https://firestore.googleapis.com/v1/projects/" + env.FIREBASE_PROJECT_ID + "/databases/(default)/documents:commit", {
    method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ writes })
  });
  if (!response.ok) {
    const commitError = await response.json().catch(() => ({}));
    const firestoreStatus = String(commitError.error?.status || "");
    if (response.status === 409 ||
        ["FAILED_PRECONDITION", "ALREADY_EXISTS", "ABORTED"].includes(firestoreStatus)) {
      throw fail("DEMO_BALANCE_CONFLICT", 409);
    }
    throw fail("DEMO_SERVICE_SAVE_FAILED", 500);
  }
  return { success: true, transaction: senderEntry, recipient: recipient ? { businessName: recipient.fields?.businessName || "" } : null };
}
async function merchantDemoServiceHistory(env, token, uid) {
  const [topUps, ledger] = await Promise.all([
    merchantDemoTopUps(env, token, uid), merchantDemoLedgerEntries(env, token, uid)
  ]);
  const rows = [
    ...topUps.map(row => ({ ...row, service: "addmoney", title: "অ্যাড মানি", direction: "IN", reference: row.reference || row.topUpId })),
    ...ledger
  ];
  return rows.sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || ""))).slice(0, 100);
}
function paymentAmountPaisa(transaction) {
  const amount = Number(transaction.amount);
  if (!Number.isFinite(amount) || amount < 0) throw fail("MERCHANT_BALANCE_INVALID_PAYMENT", 500);
  const amountFromMajor = Math.round(amount * 100);
  if (!Number.isSafeInteger(amountFromMajor)) throw fail("MERCHANT_BALANCE_INVALID_PAYMENT", 500);
  if (transaction.amountMinor !== undefined && transaction.amountMinor !== null) {
    const amountMinor = transaction.amountMinor;
    if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) {
      throw fail("MERCHANT_BALANCE_INVALID_PAYMENT", 500);
    }
    if (amountMinor !== amountFromMajor) throw fail("MERCHANT_BALANCE_PAYMENT_AMOUNT_MISMATCH", 500);
    return amountMinor;
  }
  // Backward compatibility for older transactions created before amountMinor was stored.
  return amountFromMajor;
}

async function merchantDemoBalance(env, token, uid) {
  // Sum server-verified QR receipts, Add Money top-ups, and the signed service ledger.
  const params = new URLSearchParams({ limit: "100" });
  let cursor = null;
  let totalPaisa = 0;
  let successfulPayments = 0;
  let pages = 0;
  do {
    if (cursor) params.set("cursor", cursor);
    const page = await merchantTransactions(env, token, uid, params);
    for (const transaction of page.transactions) {
      if (transaction.status !== "SUCCESS") continue;
      totalPaisa += paymentAmountPaisa(transaction);
      successfulPayments++;
    }
    cursor = page.nextCursor;
    pages++;
    if (page.hasMore && pages >= 100) throw fail("MERCHANT_BALANCE_SCAN_LIMIT", 503);
  } while (cursor);
  const [topUps, ledger] = await Promise.all([
    merchantDemoTopUps(env, token, uid), merchantDemoLedgerEntries(env, token, uid)
  ]);
  let topUpPaisa = 0;
  for (const topUp of topUps) {
    const paisa = Number(topUp.amountPaisa);
    if (topUp.status !== "COMPLETED · DEMO" || !Number.isSafeInteger(paisa) || paisa < 1) {
      throw fail("MERCHANT_TOPUP_RECORD_INVALID", 500);
    }
    topUpPaisa += paisa;
  }
  let ledgerPaisa = 0;
  for (const entry of ledger) {
    const paisa = Number(entry.amountPaisa);
    if (entry.status !== "COMPLETED · DEMO" || !Number.isSafeInteger(paisa) || paisa < 1 ||
        !["IN", "OUT"].includes(entry.direction)) throw fail("MERCHANT_DEMO_LEDGER_RECORD_INVALID", 500);
    ledgerPaisa += entry.direction === "IN" ? paisa : -paisa;
  }
  const grossPaisa = totalPaisa + topUpPaisa + ledgerPaisa;
  if (grossPaisa < 0) throw fail("MERCHANT_DEMO_BALANCE_NEGATIVE", 500);
  return {
    amount: grossPaisa / 100,
    successfulPayments,
    successfulTopUps: topUps.length,
    topUpAmount: topUpPaisa / 100,
    currency: "BDT",
    mode: "DEMO",
    withdrawableAmount: 0,
    notice: "DEMO_ONLY_NO_REAL_MONEY"
  };
}

async function merchantWithdrawalRequests(env, token, uid) {
  const endpoint = "https://firestore.googleapis.com/v1/projects/" + encodeURIComponent(env.FIREBASE_PROJECT_ID) +
    "/databases/(default)/documents:runQuery";
  const structuredQuery = {
    from: [{ collectionId: "qrWithdrawalRequests" }],
    where: { fieldFilter: {
      field: { fieldPath: "ownerUid" }, op: "EQUAL", value: { stringValue: uid }
    }},
    limit: 501
  };
  const response = await fetch(endpoint, {
    method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ structuredQuery })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw fail("WITHDRAWAL_HISTORY_READ_FAILED", response.status);
  const docs = (Array.isArray(data) ? data : []).map(item => item.document).filter(Boolean);
  if (docs.length > 500) throw fail("WITHDRAWAL_HISTORY_LIMIT", 503);
  return docs.map(doc => ({ withdrawalId: doc.name.split("/").pop(), ...decodeFields(doc.fields || {}) }))
    .filter(row => row.ownerUid === uid)
    .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
}
function withdrawalAmountPaisa(rows, status) {
  return rows.reduce((sum, row) => {
    if (row.status !== status) return sum;
    const paisa = Number(row.amountPaisa);
    if (!Number.isSafeInteger(paisa) || paisa < 1) throw fail("WITHDRAWAL_RECORD_INVALID", 500);
    return sum + paisa;
  }, 0);
}
function withdrawalReservedPaisa(rows) {
  // Pending requests reserve funds; completed demo withdrawals are already deducted.
  return withdrawalAmountPaisa(rows, "PENDING");
}
function withdrawalCompletedPaisa(rows) {
  return withdrawalAmountPaisa(rows, "COMPLETED · DEMO");
}
function createWithdrawalLockLease(env, token, path, lockId, initialUpdateTime) {
  let updateTime = initialUpdateTime;
  let renewalError = null;
  let renewalInFlight = Promise.resolve();
  let stopped = false;
  const renew = async () => {
    if (stopped || renewalError) return;
    try {
      const current = await firestore(env, token, path, { allow404: true });
      if (current.status === 404) throw fail("WITHDRAWAL_LOCK_LOST", 409);
      const row = decodeFields(current.data.fields || {});
      if (row.lockId !== lockId || !current.data.updateTime) throw fail("WITHDRAWAL_LOCK_LOST", 409);
      const now = Date.now();
      const updated = { ...row, expiresAt: now + 120000, renewedAt: new Date(now).toISOString() };
      const result = await firestore(env, token, path, {
        method: "PATCH", updateTime: current.data.updateTime, body: { fields: encodeFields(updated) }
      });
      if (!result.data.updateTime) throw fail("WITHDRAWAL_LOCK_RENEW_FAILED", 503);
      updateTime = result.data.updateTime;
    } catch (error) {
      renewalError = error;
    }
  };
  const timer = setInterval(() => {
    if (stopped || renewalInFlight && renewalError) return;
    renewalInFlight = renewalInFlight.then(renew, renew);
  }, 30000);
  return {
    assertOwned: async () => {
      await renewalInFlight;
      if (renewalError) throw renewalError;
      const current = await firestore(env, token, path, { allow404: true });
      if (current.status === 404) throw fail("WITHDRAWAL_LOCK_LOST", 409);
      const row = decodeFields(current.data.fields || {});
      if (row.lockId !== lockId || !current.data.updateTime || Number(row.expiresAt) <= Date.now()) {
        throw fail("WITHDRAWAL_LOCK_LOST", 409);
      }
      updateTime = current.data.updateTime;
    },
    release: async () => {
      stopped = true;
      clearInterval(timer);
      await renewalInFlight;
      const current = await firestore(env, token, path, { allow404: true });
      if (current.status === 404) return;
      const row = decodeFields(current.data.fields || {});
      if (row.lockId !== lockId || !current.data.updateTime) return;
      await firestore(env, token, path, { method: "DELETE", updateTime: current.data.updateTime });
    }
  };
}
async function acquireWithdrawalLock(env, token, uid) {
  const path = "qrWithdrawalLocks/" + encodeURIComponent(uid);
  const lockId = crypto.randomUUID();
  const now = Date.now();
  const lock = { lockId, ownerUid: uid, expiresAt: now + 120000, createdAt: new Date(now).toISOString() };
  try {
    const created = await firestore(env, token, path, {
      method: "PATCH", createOnly: true, body: { fields: encodeFields(lock) }
    });
    if (!created.data.updateTime) throw fail("WITHDRAWAL_LOCK_CREATE_FAILED", 503);
    return createWithdrawalLockLease(env, token, path, lockId, created.data.updateTime);
  } catch (error) {
    if (error.status !== 409) throw error;
  }

  // Recover an expired lock only after checking its owner and updateTime.
  const current = await firestore(env, token, path, { allow404: true });
  if (current.status === 404) throw fail("WITHDRAWAL_BUSY", 409);
  const existing = decodeFields(current.data.fields || {});
  if (!Number.isFinite(Number(existing.expiresAt)) || Number(existing.expiresAt) > now ||
      !current.data.updateTime) throw fail("WITHDRAWAL_BUSY", 409);
  await firestore(env, token, path, { method: "DELETE", updateTime: current.data.updateTime });
  try {
    const created = await firestore(env, token, path, {
      method: "PATCH", createOnly: true, body: { fields: encodeFields(lock) }
    });
    if (!created.data.updateTime) throw fail("WITHDRAWAL_LOCK_CREATE_FAILED", 503);
    return createWithdrawalLockLease(env, token, path, lockId, created.data.updateTime);
  } catch (error) {
    if (error.status === 409) throw fail("WITHDRAWAL_BUSY", 409);
    throw error;
  }
}
async function createDemoWithdrawal(request, env, user, token) {
  if (String(env.PAYMENT_MODE || "DEMO").toUpperCase() !== "DEMO") throw fail("DEMO_WITHDRAWAL_DISABLED", 503);
  const appResult = await firestore(env, token, "qrApplications/" + encodeURIComponent(user.uid), { allow404: true });
  const app = appResult.status === 404 ? null : decodeFields(appResult.data.fields || {});
  if (!app || app.status !== "APPROVED") throw fail("QR_ACCOUNT_NOT_ACTIVE", 403);
  const body = await readBody(request);
  const amount = Number(body.amount);
  const amountPaisa = Math.round(amount * 100);
  const method = String(body.method || "").trim();
  const account = String(body.account || "").trim();
  if (!Number.isFinite(amount) || amountPaisa < 100 || amountPaisa > 100000000 ||
      Math.abs(amount * 100 - amountPaisa) > 1e-7) throw fail("INVALID_WITHDRAWAL_AMOUNT");
  if (!["ব্যাংক", "বিকাশ", "নগদ"].includes(method)) throw fail("INVALID_WITHDRAWAL_METHOD");
  if (account.length < 5 || account.length > 80) throw fail("INVALID_WITHDRAWAL_ACCOUNT");
  const withdrawalLock = await acquireWithdrawalLock(env, token, user.uid);
  try {
    const [balance, rows] = await Promise.all([
      merchantDemoBalance(env, token, user.uid),
      merchantWithdrawalRequests(env, token, user.uid)
    ]);
    const availablePaisa = Math.round(Number(balance.amount || 0) * 100) -
      withdrawalCompletedPaisa(rows) - withdrawalReservedPaisa(rows);
    if (amountPaisa > availablePaisa) throw fail("INSUFFICIENT_DEMO_BALANCE", 409);
    await withdrawalLock.assertOwned();
    const withdrawalId = "E24WD-" + crypto.randomUUID().replace(/-/g, "").toUpperCase();
    const now = new Date().toISOString();
    const record = {
      withdrawalId, ownerUid: user.uid, businessName: String(app.fields?.businessName || ""),
      amount: amountPaisa / 100, amountPaisa, currency: "BDT", method, account,
      status: "PENDING", mode: "DEMO", createdAt: now, updatedAt: now,
      reviewedAt: null, reviewedBy: null, reviewNote: ""
    };
    await firestore(env, token, "qrWithdrawalRequests/" + withdrawalId, {
      method: "PATCH", createOnly: true, body: { fields: encodeFields(record) }
    });
    return { success: true, withdrawal: record, availableAmount: availablePaisa / 100 - record.amount };
  } finally {
    await withdrawalLock.release().catch(() => {});
  }
}
async function listAdminWithdrawalRequests(env, token) {
  const rows = [];
  let pageToken = "";
  do {
    const suffix = "?pageSize=100" + (pageToken ? "&pageToken=" + encodeURIComponent(pageToken) : "");
    const result = await firestore(env, token, "qrWithdrawalRequests" + suffix, { allow404: true });
    if (result.status === 404) break;
    rows.push(...(result.data.documents || []).map(doc => ({
      withdrawalId: doc.name.split("/").pop(), ...decodeFields(doc.fields || {})
    })));
    pageToken = result.data.nextPageToken || "";
    if (rows.length > 1000) throw fail("ADMIN_WITHDRAWAL_QUEUE_LIMIT", 503);
  } while (pageToken);
  return rows.sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
}
async function reviewDemoWithdrawal(request, env, user, token, withdrawalId) {
  if (!["main", "full"].includes(await callerRole(env, token, user))) throw fail("ADMIN_REQUIRED", 403);
  if (!/^E24WD-[A-F0-9]{32}$/.test(withdrawalId)) throw fail("WITHDRAWAL_NOT_FOUND", 404);
  const body = await readBody(request);
  if (!["APPROVED", "REJECTED"].includes(body.status)) throw fail("INVALID_WITHDRAWAL_REVIEW_STATUS");
  const path = "qrWithdrawalRequests/" + withdrawalId;
  const current = await firestore(env, token, path, { allow404: true });
  if (current.status === 404) throw fail("WITHDRAWAL_NOT_FOUND", 404);
  const row = decodeFields(current.data.fields || {});
  if (row.status !== "PENDING") throw fail("WITHDRAWAL_NOT_PENDING", 409);
  // Fail closed on malformed or non-demo records before an admin can complete them.
  const amountPaisa = Number(row.amountPaisa);
  if (!current.data.updateTime || row.withdrawalId !== withdrawalId ||
      typeof row.ownerUid !== "string" || !row.ownerUid ||
      row.mode !== "DEMO" || row.currency !== "BDT" ||
      !Number.isSafeInteger(amountPaisa) || amountPaisa < 100 ||
      Number(row.amount) !== amountPaisa / 100) {
    throw fail("WITHDRAWAL_RECORD_INVALID", 409);
  }
  const now = new Date().toISOString();
  const updated = {
    ...row, status: body.status === "APPROVED" ? "COMPLETED · DEMO" : "REJECTED",
    reviewedAt: now, reviewedBy: user.uid, reviewNote: String(body.note || "").trim().slice(0, 300),
    updatedAt: now
  };
  await firestore(env, token, path, {
    method: "PATCH", updateTime: current.data.updateTime, body: { fields: encodeFields(updated) }
  });
  return { success: true, withdrawal: updated };
}

async function serveDocument(request, env, user, token, uid, docType) {
  const role = await callerRole(env, token, user);
  if (user.uid !== uid && !["main", "full"].includes(role)) throw fail("FORBIDDEN", 403);
  const result = await firestore(env, token, "qrApplications/" + encodeURIComponent(uid));
  const app = decodeFields(result.data.fields || {});
  const doc = app.documents && app.documents[docType];
  if (!doc || !doc.available) throw fail("DOCUMENT_NOT_FOUND", 404);
  const imagePath = "qrApplicationDocuments/" + encodeURIComponent(uid + "_" + app.applicationId + "_" + docType);
  const imageResult = await firestore(env, token, imagePath, { allow404: true });
  if (imageResult.status === 404) throw fail("DOCUMENT_NOT_FOUND", 404);
  const imageRecord = decodeFields(imageResult.data.fields || {});
  if (imageRecord.uid !== uid || imageRecord.applicationId !== app.applicationId || imageRecord.type !== docType) throw fail("DOCUMENT_NOT_FOUND", 404);
  const match = String(imageRecord.dataUrl || "").match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!match) throw fail("DOCUMENT_NOT_FOUND", 404);
  const binary = atob(match[2]);
  const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
  return new Response(bytes, { headers: {
    "Content-Type": imageRecord.contentType || "application/octet-stream",
    "Cache-Control": "private, no-store",
    "Access-Control-Allow-Origin": originFor(request, env),
    "Vary": "Origin",
    "X-Content-Type-Options": "nosniff"
  }});
}

async function createCustomerPublicLink(request, env, user, token) {
  const body = await readBody(request);
  const customerId = String(body.customerId || "").trim();
  if (!customerId || customerId.length > 160) throw fail("CUSTOMER_REQUIRED");
  const mainPath = "users/" + encodeURIComponent(user.uid) + "/data/main";
  const main = await firestore(env, token, mainPath, { allow404: true });
  if (main.status === 404) throw fail("CUSTOMER_NOT_FOUND", 404);
  const data = decodeFields(main.data.fields || {});
  const customer = (Array.isArray(data.customers) ? data.customers : [])
    .find(item => String(item.id) === customerId);
  if (!customer) throw fail("CUSTOMER_NOT_FOUND", 404);
  const random = new Uint8Array(24);
  crypto.getRandomValues(random);
  const linkToken = b64url(random);
  const record = { uid: user.uid, customerId, active: true, createdAt: new Date().toISOString() };
  await firestore(env, token, "customerPublicLinks/" + linkToken, {
    method: "PATCH", createOnly: true, body: { fields: encodeFields(record) }
  });
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  let shortCode = "";
  let saved = false;
  for (let attempt = 0; attempt < 8 && !saved; attempt++) {
    const bytes = crypto.getRandomValues(new Uint8Array(6));
    shortCode = Array.from(bytes, byte => alphabet[byte % alphabet.length]).join("");
    try {
      await firestore(env, token, "customerPublicShortLinks/" + shortCode, {
        method: "PATCH", createOnly: true,
        body: { fields: encodeFields({ token: linkToken, active: true, createdAt: record.createdAt }) }
      });
      saved = true;
    } catch (error) { if (error.status !== 409 && error.status !== 400) throw error; }
  }
  if (!saved) throw fail("SHORT_LINK_CREATE_FAILED", 503);
  const statementBase = String(env.PUBLIC_STATEMENT_BASE_URL || "https://mainulsm37.github.io/E24-Hisab-Move/public-statement.html");
  const base = statementBase.replace("/public-statement.html", "");
  return { success: true, code: shortCode, url: base + "/pay/" + shortCode };
}
async function getPublicCustomerStatementByCode(env, code) {
  if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code)) throw fail("LINK_NOT_FOUND", 404);
  const accessToken = await googleToken(env);
  const result = await firestore(env, accessToken, "customerPublicShortLinks/" + code, { allow404: true });
  if (result.status === 404) throw fail("LINK_NOT_FOUND", 404);
  const shortLink = decodeFields(result.data.fields || {});
  if (shortLink.active !== true || !shortLink.token) throw fail("LINK_INACTIVE", 404);
  return getPublicCustomerStatement(env, String(shortLink.token));
}
function calculatePublicStatementBalances(transactions) {
  let sales = 0;
  let paidTotal = 0;
  const rows = transactions.map(item => {
    if (item.type === "বাকি") {
      sales += Number(item.amount) || 0;
      paidTotal += Number(item.paid) || 0;
    } else if (item.type === "জমা") {
      paidTotal += Number(item.amount) || 0;
    }
    const runningBalance = sales - paidTotal;
    return {
      date: String(item.date || ""), time: String(item.time || ""),
      note: String(item.note || "").slice(0, 160),
      buy: item.type === "বাকি" ? Number(item.amount) || 0 : 0,
      paid: item.type === "জমা" ? Number(item.amount) || 0 : Number(item.paid) || 0,
      balance: Math.max(0, runningBalance),
      advance: Math.max(0, -runningBalance)
    };
  }).reverse();
  const netBalance = sales - paidTotal;
  return {
    due: Math.max(0, netBalance),
    advance: Math.max(0, -netBalance),
    rows
  };
}

async function getPublicCustomerStatement(env, token) {
  if (!/^[A-Za-z0-9_-]{30,50}$/.test(token)) throw fail("LINK_NOT_FOUND", 404);
  const linkResult = await firestore(env, await googleToken(env), "customerPublicLinks/" + token, { allow404: true });
  if (linkResult.status === 404) throw fail("LINK_NOT_FOUND", 404);
  const link = decodeFields(linkResult.data.fields || {});
  if (link.active !== true || !link.uid || !link.customerId) throw fail("LINK_INACTIVE", 404);
  const accessToken = await googleToken(env);
  const mainResult = await firestore(env, accessToken,
    "users/" + encodeURIComponent(link.uid) + "/data/main", { allow404: true });
  if (mainResult.status === 404) throw fail("CUSTOMER_NOT_FOUND", 404);
  const data = decodeFields(mainResult.data.fields || {});
  const customer = (Array.isArray(data.customers) ? data.customers : [])
    .find(item => String(item.id) === String(link.customerId));
  if (!customer) throw fail("CUSTOMER_NOT_FOUND", 404);
  const transactions = (Array.isArray(data.transactions) ? data.transactions : [])
    .filter(item => String(item.customerId) === String(link.customerId))
    .sort((a,b) => String(a.date || "").localeCompare(String(b.date || "")) ||
      String(a.time || "").localeCompare(String(b.time || "")));
  const statement = calculatePublicStatementBalances(transactions);
  const rows = statement.rows;
  const due = statement.due;
  const advance = statement.advance;
  const profileResult = await firestore(env, accessToken, "users/" + encodeURIComponent(link.uid), { allow404: true });
  const profile = profileResult.status === 404 ? {} : decodeFields(profileResult.data.fields || {});
  const payment = data.paymentSettings && typeof data.paymentSettings === "object" ? data.paymentSettings : {};
  const methods = [];
  if (String(payment.bkashPersonalNumber || payment.bkashMerchantId || "").trim()) methods.push("বিকাশ");
  if (String(payment.nagadPersonalNumber || payment.nagadMerchantId || "").trim()) methods.push("নগদ");
  if (String(payment.bankAccount || "").trim()) methods.push("ব্যাংক");
  return {
    success: true,
    customer: { name: String(customer.name || "গ্রাহক"), phone: String(customer.phone || "") },
    business: {
      name: String(profile.organizationName || profile.businessName || data.organizationName || "E24 Hisab"),
      phone: String(profile.mobile || data.businessPhone || data.shopPhone || "")
    },
    due: Math.max(0, Number(due) || 0), advance: Math.max(0, Number(advance) || 0),
    transactions: rows, paymentMethods: methods
  };
}
async function handle(request, env) {
  const origin = originFor(request, env);
  if (request.headers.has("Origin") && origin === null) return new Response("Origin not allowed", { status: 403 });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: {
    "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Authorization,Content-Type", "Vary": "Origin"
  }});
  const url = new URL(request.url);
  if (url.pathname === "/health" && request.method === "GET") {
    return json({ success: !!(env.FIREBASE_API_KEY && env.FIREBASE_PROJECT_ID && env.FIREBASE_SERVICE_ACCOUNT), service: "e24-qr-api",
      configured: { firebaseApiKey: !!env.FIREBASE_API_KEY, firebaseProjectId: !!env.FIREBASE_PROJECT_ID, serviceAccount: !!env.FIREBASE_SERVICE_ACCOUNT, firestoreImageStorage: true } }, 200, origin);
  }
  try {
    if (!env.FIREBASE_API_KEY || !env.FIREBASE_PROJECT_ID || !env.FIREBASE_SERVICE_ACCOUNT) throw fail("WORKER_CONFIG_MISSING", 503);
    const publicShortStatement = url.pathname.match(/^\/public\/customer-short-link\/([A-HJ-NP-Z2-9]{6})$/);
    if (publicShortStatement && request.method === "GET") {
      // Cloudflare edge rate limits: per client IP and per short code.
      if (!env.STATEMENT_IP_LIMITER || !env.STATEMENT_CODE_LIMITER) {
        throw fail("STATEMENT_RATE_LIMITER_UNAVAILABLE", 503);
      }
      const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
      const [ipLimit, codeLimit] = await Promise.all([
        env.STATEMENT_IP_LIMITER.limit({ key: clientIp }),
        env.STATEMENT_CODE_LIMITER.limit({ key: publicShortStatement[1] })
      ]);
      if (!ipLimit.success || !codeLimit.success) {
        throw fail("RATE_LIMITED", 429);
      }
      return json(await getPublicCustomerStatementByCode(env, publicShortStatement[1]), 200, origin);
    }
    const publicStatement = url.pathname.match(/^\/public\/customer-statement\/([^/]+)$/);
    if (publicStatement && request.method === "GET") {
      // Legacy long-token links also need edge protection against leaked-link scraping.
      if (!env.STATEMENT_IP_LIMITER || !env.STATEMENT_TOKEN_LIMITER) {
        throw fail("STATEMENT_RATE_LIMITER_UNAVAILABLE", 503);
      }
      const legacyToken = decodeURIComponent(publicStatement[1]);
      const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
      const tokenDigest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(legacyToken));
      const tokenKey = Array.from(new Uint8Array(tokenDigest), byte => byte.toString(16).padStart(2, "0")).join("");
      const [ipLimit, tokenLimit] = await Promise.all([
        env.STATEMENT_IP_LIMITER.limit({ key: clientIp }),
        env.STATEMENT_TOKEN_LIMITER.limit({ key: tokenKey })
      ]);
      if (!ipLimit.success || !tokenLimit.success) throw fail("RATE_LIMITED", 429);
      return json(await getPublicCustomerStatement(env, legacyToken), 200, origin);
    }
    if (url.pathname.startsWith("/public/qr/") && request.method === "GET") {
      const reference = decodeURIComponent(url.pathname.slice("/public/qr/".length));
      if (!/^E24APP-[A-Z0-9]{12}$/.test(reference)) throw fail("QR_ACCOUNT_NOT_FOUND", 404);
      // Protect public QR account lookups from enumeration and Firestore quota abuse.
      if (!env.QR_LOOKUP_IP_LIMITER || !env.QR_LOOKUP_REFERENCE_LIMITER) {
        throw fail("QR_LOOKUP_RATE_LIMITER_UNAVAILABLE", 503);
      }
      const clientIp = request.headers.get("CF-Connecting-IP");
      if (!clientIp) throw fail("QR_LOOKUP_RATE_LIMITER_UNAVAILABLE", 503);
      const [ipLimit, referenceLimit] = await Promise.all([
        env.QR_LOOKUP_IP_LIMITER.limit({ key: clientIp }),
        env.QR_LOOKUP_REFERENCE_LIMITER.limit({ key: reference })
      ]);
      if (!ipLimit.success || !referenceLimit.success) throw fail("RATE_LIMITED", 429);
      const publicToken = await googleToken(env);
      const result = await firestore(env, publicToken, "qrAccounts/" + encodeURIComponent(reference), { allow404: true });
      if (result.status === 404) throw fail("QR_ACCOUNT_NOT_FOUND", 404);
      const account = decodeFields(result.data.fields || {});
      if (account.status !== "ACTIVE") throw fail("QR_ACCOUNT_INACTIVE", 404);
      return json({ success: true, account: { applicationReference: account.applicationReference, accountId: account.accountId, businessName: account.businessName, businessType: account.businessType, status: account.status } }, 200, origin);
    }
    const publicPayment = url.pathname.match(/^\/public\/pay\/([^/]+)\/session$/);
    if (publicPayment && request.method === "POST") {
      const reference = decodeURIComponent(publicPayment[1]);
      const clientIp = request.headers.get("CF-Connecting-IP");
      if (!clientIp) throw fail("RATE_LIMITER_UNAVAILABLE", 503);
      await enforceRateLimits(env, [
        ["DEMO_PAYMENT_SESSION_IP_LIMITER", clientIp],
        ["DEMO_PAYMENT_SESSION_REFERENCE_LIMITER", reference]
      ]);
      const publicToken = await googleToken(env);
      return json(await createDemoPayment(request, env, publicToken, reference), 201, origin);
    }
    const confirmPayment = url.pathname.match(/^\/public\/pay\/session\/([^/]+)\/confirm$/);
    if (confirmPayment && request.method === "POST") {
      const paymentId = decodeURIComponent(confirmPayment[1]);
      if (!/^E24PAY-[A-F0-9]{32}$/.test(paymentId)) throw fail("PAYMENT_NOT_FOUND", 404);
      const clientIp = request.headers.get("CF-Connecting-IP");
      if (!clientIp) throw fail("RATE_LIMITER_UNAVAILABLE", 503);
      await enforceRateLimits(env, [
        ["DEMO_PAYMENT_CONFIRM_IP_LIMITER", clientIp],
        ["DEMO_PAYMENT_CONFIRM_ID_LIMITER", paymentId]
      ]);
      const publicToken = await googleToken(env);
      const confirmBody = await readBody(request, 4 * 1024);
      return json(await confirmDemoPayment(env, publicToken, paymentId, confirmBody.testOutcome), 200, origin);
    }
    const user = await verifyUser(request, env);
    const token = await googleToken(env);
    if (url.pathname === "/customer-links" && request.method === "POST") return json(await createCustomerPublicLink(request, env, user, token), 201, origin);
    if (url.pathname === "/applications" && request.method === "POST") return json(await saveApplication(request, env, user, token), 201, origin);
    if (url.pathname === "/applications/me" && request.method === "GET") {
      const result = await firestore(env, token, "qrApplications/" + encodeURIComponent(user.uid), { allow404: true });
      if (result.status === 404) return json({ application: null }, 200, origin);
      let application = decodeFields(result.data.fields || {});
      if (application.status === "APPROVED" && (!application.qrAccount || !application.qrAccount.applicationReference || application.qrAccount.status !== "ACTIVE")) {
        application = await ensureApprovedQrAccount(env, token, user.uid, result);
      }
      return json({ application: publicApplication(application) }, 200, origin);
    }
    if (url.pathname === "/merchant/demo-transactions" && request.method === "POST") {
      return json(await createMerchantDemoTransaction(request, env, user, token), 201, origin);
    }
    if (url.pathname === "/merchant/demo-history" && request.method === "GET") {
      const appResult = await firestore(env, token, "qrApplications/" + encodeURIComponent(user.uid), { allow404: true });
      const app = appResult.status === 404 ? null : decodeFields(appResult.data.fields || {});
      if (!app || app.status !== "APPROVED") throw fail("QR_ACCOUNT_NOT_ACTIVE", 403);
      return json({ success: true, transactions: await merchantDemoServiceHistory(env, token, user.uid) }, 200, origin);
    }
    if (url.pathname === "/merchant/demo-topups" && request.method === "POST") {
      return json(await createMerchantDemoTopUp(request, env, user, token), 201, origin);
    }
    if (url.pathname === "/merchant/balance" && request.method === "GET") {
      const appResult = await firestore(env, token, "qrApplications/" + encodeURIComponent(user.uid), { allow404: true });
      const app = appResult.status === 404 ? null : decodeFields(appResult.data.fields || {});
      if (!app || app.status !== "APPROVED") throw fail("QR_ACCOUNT_NOT_ACTIVE", 403);
      const [grossDemoBalance, demoWithdrawals] = await Promise.all([
        merchantDemoBalance(env, token, user.uid), merchantWithdrawalRequests(env, token, user.uid)
      ]);
      const completedWithdrawalPaisa = withdrawalCompletedPaisa(demoWithdrawals);
      const pendingWithdrawalPaisa = withdrawalReservedPaisa(demoWithdrawals);
      const demoBalance = {
        ...grossDemoBalance,
        grossAmount: grossDemoBalance.amount,
        amount: Math.max(0, Math.round(grossDemoBalance.amount * 100) - completedWithdrawalPaisa - pendingWithdrawalPaisa) / 100,
        completedWithdrawalAmount: completedWithdrawalPaisa / 100,
        pendingWithdrawalAmount: pendingWithdrawalPaisa / 100
      };
      const liveLedger = await merchantLiveLedgerSummary(env, token, user.uid);
      return json({
        success: true, mode: "DEMO",
        balance: {
          ...demoBalance,
          demoAmount: demoBalance.amount,
          demoSuccessfulPayments: demoBalance.successfulPayments,
          liveLedger,
          liveReceivableAmount: liveLedger.netReceivablePaisa / 100,
          settledAmount: liveLedger.settledPaisa / 100,
          availableAmount: liveLedger.availablePaisa / 100,
          withdrawableAmount: 0
        }
      }, 200, origin);
    }
    if (url.pathname === "/merchant/withdrawals" && request.method === "GET") {
      const appResult = await firestore(env, token, "qrApplications/" + encodeURIComponent(user.uid), { allow404: true });
      const app = appResult.status === 404 ? null : decodeFields(appResult.data.fields || {});
      if (!app || app.status !== "APPROVED") throw fail("QR_ACCOUNT_NOT_ACTIVE", 403);
      const [balance, withdrawals] = await Promise.all([
        merchantDemoBalance(env, token, user.uid), merchantWithdrawalRequests(env, token, user.uid)
      ]);
      const completedPaisa = withdrawalCompletedPaisa(withdrawals);
      const pendingPaisa = withdrawalReservedPaisa(withdrawals);
      const balanceAmount = Math.max(0, Math.round(Number(balance.amount || 0) * 100) - completedPaisa) / 100;
      const availablePaisa = Math.max(0, Math.round(Number(balance.amount || 0) * 100) - completedPaisa - pendingPaisa);
      return json({ success: true, mode: "DEMO", withdrawals, balanceAmount, availableAmount: availablePaisa / 100 }, 200, origin);
    }
    if (url.pathname === "/merchant/withdrawals" && request.method === "POST") {
      return json(await createDemoWithdrawal(request, env, user, token), 201, origin);
    }
    if (url.pathname === "/admin/withdrawals" && request.method === "GET") {
      if (!["main", "full"].includes(await callerRole(env, token, user))) throw fail("ADMIN_REQUIRED", 403);
      return json({ success: true, withdrawals: await listAdminWithdrawalRequests(env, token) }, 200, origin);
    }
    const withdrawalReview = url.pathname.match(/^\/admin\/withdrawals\/([^/]+)\/review$/);
    if (withdrawalReview && request.method === "POST") {
      return json(await reviewDemoWithdrawal(request, env, user, token, decodeURIComponent(withdrawalReview[1])), 200, origin);
    }
    if (url.pathname === "/merchant/transactions" && request.method === "GET") {
      const appResult = await firestore(env, token, "qrApplications/" + encodeURIComponent(user.uid), { allow404: true });
      const app = appResult.status === 404 ? null : decodeFields(appResult.data.fields || {});
      if (!app || app.status !== "APPROVED") throw fail("QR_ACCOUNT_NOT_ACTIVE", 403);
      const history = await merchantTransactions(env, token, user.uid, url.searchParams);
      return json({ success: true, mode: "DEMO", ...history }, 200, origin);
    }
    if (url.pathname === "/admin/applications" && request.method === "GET") {
      if (!["main", "full"].includes(await callerRole(env, token, user))) throw fail("ADMIN_REQUIRED", 403);
      return json({ applications: await listApplications(env, token) }, 200, origin);
    }
    const review = url.pathname.match(/^\/admin\/applications\/([^/]+)\/review$/);
    if (review && request.method === "POST") return json(await reviewApplication(request, env, user, token, decodeURIComponent(review[1])), 200, origin);
    const document = url.pathname.match(/^\/documents\/([^/]+)\/(nidFront|nidBack|selfie|businessPhoto)$/);
    if (document && request.method === "GET") return serveDocument(request, env, user, token, decodeURIComponent(document[1]), document[2]);
    throw fail("NOT_FOUND", 404);
  } catch (error) {
    const status = error.status || 500;
    return json({ success: false, error: status === 500 ? "SERVER_ERROR" : error.message }, status, origin);
  }
}
export { confirmDemoPayment, paymentAmountPaisa, calculatePublicStatementBalances, enforceRateLimits };
export default { fetch: handle };
