const MAIN_UID = "exITNpwyRNaWpoMWpW6BgMcMGbf2";
const MAIN_EMAIL = "mainul.ru.ac.bd@gmail.com";
const DEFAULT_ORIGINS = ["https://mainulsm37.github.io", "https://mainulru.github.io"];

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
  const response = await fetch(url, {
    method: options.method || "GET",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok && !(options.allow404 && response.status === 404)) {
    throw fail(response.status === 404 ? "NOT_FOUND" : "FIRESTORE_REQUEST_FAILED", response.status);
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
async function readBody(request) {
  const length = Number(request.headers.get("Content-Length") || 0);
  if (length > 18 * 1024 * 1024) throw fail("REQUEST_TOO_LARGE", 413);
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > 18 * 1024 * 1024) throw fail("REQUEST_TOO_LARGE", 413);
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
    updated.qrAccount = { accountId: "E24QR-" + app.applicationId.replace(/-/g, "").slice(0, 12).toUpperCase(), issuedAt: now, status: "ACTIVE" };
    const qrPath = "qrAccounts/" + encodeURIComponent(updated.applicationReference);
    const qrName = "projects/" + env.FIREBASE_PROJECT_ID + "/databases/(default)/documents/" + qrPath;
    const publicAccount = { applicationReference: updated.applicationReference, accountId: updated.qrAccount.accountId, businessName: app.fields.businessName, businessType: app.fields.businessType, status: "ACTIVE", issuedAt: now };
    writes.push({ update: { name: qrName, fields: encodeFields(publicAccount) }, currentDocument: { exists: false } });
  }
  writes.push({ update: { name: documentName, fields: encodeFields(updated) }, currentDocument: { updateTime: current.data.updateTime } });
  const response = await fetch("https://firestore.googleapis.com/v1/projects/" + env.FIREBASE_PROJECT_ID + "/databases/(default)/documents:commit", {
    method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify({ writes })
  });
  if (!response.ok) throw fail("REVIEW_SAVE_FAILED", 500);
  return { success: true, status: updated.status, applicationReference: updated.applicationReference || null, qrAccount: updated.qrAccount || null };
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
    if (url.pathname.startsWith("/public/qr/") && request.method === "GET") {
      const reference = decodeURIComponent(url.pathname.slice("/public/qr/".length));
      if (!/^E24APP-[A-Z0-9]{12}$/.test(reference)) throw fail("QR_ACCOUNT_NOT_FOUND", 404);
      const publicToken = await googleToken(env);
      const result = await firestore(env, publicToken, "qrAccounts/" + encodeURIComponent(reference), { allow404: true });
      if (result.status === 404) throw fail("QR_ACCOUNT_NOT_FOUND", 404);
      const account = decodeFields(result.data.fields || {});
      if (account.status !== "ACTIVE") throw fail("QR_ACCOUNT_INACTIVE", 404);
      return json({ success: true, account: { applicationReference: account.applicationReference, accountId: account.accountId, businessName: account.businessName, businessType: account.businessType, status: account.status } }, 200, origin);
    }
    const user = await verifyUser(request, env);
    const token = await googleToken(env);
    if (url.pathname === "/applications" && request.method === "POST") return json(await saveApplication(request, env, user, token), 201, origin);
    if (url.pathname === "/applications/me" && request.method === "GET") {
      const result = await firestore(env, token, "qrApplications/" + encodeURIComponent(user.uid), { allow404: true });
      return json({ application: result.status === 404 ? null : publicApplication(decodeFields(result.data.fields || {})) }, 200, origin);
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
export default { fetch: handle };
