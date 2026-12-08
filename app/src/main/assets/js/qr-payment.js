(function(){
 const API=()=>String(window.E24_QR_API_URL||"https://e24-qr-api.ah0788767.workers.dev").replace(/\/+$/,"");
 const KEY=()=>"e24-qr-demo-v1:"+String(window.e24ActivePageUid||"device");
 let serverApplication=null,adminApplications=[],qrCodeModulePromise=null,renderedQrPayload="",merchantPaymentRows=[],merchantPaymentCursor=null,merchantPaymentHasMore=false,merchantPaymentLoading=false;
 let merchantDemoBalanceAmount=0,merchantBalanceLoaded=false,merchantWithdrawalRows=[],merchantWithdrawalAvailableAmount=0,adminWithdrawalRows=[];
 const $=id=>document.getElementById(id);
 const read=()=>{try{return JSON.parse(localStorage.getItem(KEY())||'{"application":null,"transactions":[],"withdrawals":[]}')}catch(_){return {application:null,transactions:[],withdrawals:[]}}};
 const save=data=>localStorage.setItem(KEY(),JSON.stringify(data));
 const escape=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

 let activeDemoService = null;
 const qrDemoServiceConfig = {
  addmoney:{name:"অ্যাড মানি",description:"বিকাশ, নগদ বা ব্যাংকের Demo টপ-আপ দিয়ে পরীক্ষামূলক ব্যালেন্স যোগ করুন। বাস্তব টাকা যোগ হবে না।",targetLabel:"টপ-আপ মাধ্যম",placeholder:"বিকাশ / নগদ / ব্যাংক",amountLabel:"যোগ করার পরিমাণ (৳)",submit:"Demo Balance-এ যোগ করুন",validate:value=>/^(bkash|বিকাশ|nagad|নগদ|bank|ব্যাংক)$/i.test(String(value||"").trim())},
  sendmoney:{name:"সেন্ড মানি",description:"অনুমোদিত E24 মার্চেন্টের মোবাইল নম্বরে Demo টাকা পাঠান।",targetLabel:"প্রাপকের মার্চেন্ট মোবাইল",placeholder:"01XXXXXXXXX",amountLabel:"পাঠানোর পরিমাণ (৳)",submit:"Demo টাকা পাঠান",validate:value=>/^01[3-9][0-9]{8}$/.test(asciiDigits(value).replace(/[^0-9]/g,""))},
  banktransfer:{name:"ব্যাংক ট্রান্সফার",description:"ব্যাংক অ্যাকাউন্টে পরীক্ষামূলক ট্রান্সফার রেকর্ড করুন। বাস্তব ব্যাংক ট্রান্সফার নয়।",targetLabel:"ব্যাংক ও অ্যাকাউন্ট নম্বর",placeholder:"ব্যাংকের নাম · অ্যাকাউন্ট নম্বর",amountLabel:"ট্রান্সফারের পরিমাণ (৳)",submit:"Demo ট্রান্সফার করুন",validate:value=>String(value||"").trim().length>=8},
  wallettransfer:{name:"ওয়ালেট ট্রান্সফার",description:"মোবাইল ওয়ালেট নম্বরে পরীক্ষামূলক লেনদেন রেকর্ড করুন।",targetLabel:"প্রাপকের ওয়ালেট নম্বর",placeholder:"01XXXXXXXXX",amountLabel:"ট্রান্সফারের পরিমাণ (৳)",submit:"Demo ট্রান্সফার করুন",validate:value=>/^01[3-9][0-9]{8}$/.test(asciiDigits(value).replace(/[^0-9]/g,""))},
  recharge:{name:"মোবাইল রিচার্জ",description:"অপারেটর ও মোবাইল নম্বর নির্বাচন করে Merchant Demo Balance থেকে পরীক্ষামূলক রিচার্জ করুন। কোনো বাস্তব মোবাইল ব্যালেন্স রিচার্জ হবে না।",targetLabel:"রিচার্জের মোবাইল নম্বর",placeholder:"01XXXXXXXXX",amountLabel:"রিচার্জের পরিমাণ (৳)",submit:"Demo রিচার্জ করুন",validate:(value,operator)=>/^01[3-9][0-9]{8}$/.test(asciiDigits(value).replace(/[^0-9]/g,""))&&["GP","ROBI","AIRTEL","BANGLALINK","TELETALK","SKITTO"].includes(String(operator||"").toUpperCase())},
  payment:{name:"পেমেন্ট",description:"পরীক্ষামূলক পেমেন্ট রেকর্ড করুন। বাস্তব টাকা পরিশোধ হবে না।",targetLabel:"পেমেন্টের বিবরণ",placeholder:"প্রতিষ্ঠান বা পেমেন্টের বিবরণ",amountLabel:"পেমেন্টের পরিমাণ (৳)",submit:"Demo পেমেন্ট করুন",validate:value=>String(value||"").trim().length>=2},
  electricity:{name:"বিল পেমেন্ট",description:"বিদ্যুৎ বা অন্যান্য বিলের পরীক্ষামূলক রেকর্ড তৈরি করুন।",targetLabel:"বিলার ও কাস্টমার/মিটার নম্বর",placeholder:"বিলার · কাস্টমার নম্বর",amountLabel:"বিলের পরিমাণ (৳)",submit:"Demo বিল পরিশোধ করুন",validate:value=>String(value||"").trim().length>=6}
 };
 async function renderDemoServiceWallet(){
  const list=$("e24-qr-demo-service-history");
  if(list)list.innerHTML='<div class="e24-qr-empty">লেনদেনের তথ্য লোড হচ্ছে…</div>';
  try{
   const [balanceResult,historyResult]=await Promise.all([apiRequest("/merchant/balance"),apiRequest("/merchant/demo-history")]);
   const balance=balanceResult.balance||null;
   renderMerchantBalance(balance);
   renderMerchantLiveBalance(balance&&balance.liveLedger||null);
   const rows=Array.isArray(historyResult.transactions)?historyResult.transactions:[];
   if(!list)return;
   if(!rows.length){list.innerHTML='<div class="e24-qr-empty">এখনো কোনো Demo সার্ভিস লেনদেন নেই।</div>';return;}
   list.innerHTML='<h4>সার্ভিস লেনদেনের ইতিহাস</h4>'+rows.map(row=>{
    const incoming=row.direction==="IN";
    const date=row.createdAt?new Date(row.createdAt).toLocaleString("bn-BD",{dateStyle:"short",timeStyle:"short"}):"";
    const detail=[row.operatorName,row.target].filter(Boolean).join(" · ");
    return '<article class="e24-qr-row"><span><b>'+escape(row.title||row.service||"Demo সার্ভিস")+'</b><small>'+escape(detail||row.reference||"")+'</small><small>'+escape(date)+' · DEMO</small></span><b class="'+(incoming?"is-success":"")+'">'+(incoming?"+":"−")+'৳'+Number(row.amount||0).toLocaleString("bn-BD")+'</b></article>';
   }).join("");
  }catch(error){if(list)list.innerHTML='<div class="e24-qr-empty">'+escape(apiErrorMessage(error))+'</div>';}
 }

 const steps=["NID-এর সামনের ছবি","NID-এর পেছনের ছবি","আপনার লাইভ সেলফি","ব্যবসার ছবি","ব্যবসার তথ্য","আবেদন যাচাই ও জমা"];
 const photoTips=["NID কার্ডটি পুরোটা ফ্রেমের মধ্যে সোজা করে রাখুন। চারপাশের লেখা যেন স্পষ্ট দেখা যায় এবং আলো পর্যাপ্ত থাকে।","NID-এর পেছনের অংশটি পুরোটা ফ্রেমে রাখুন। ঝাপসা বা আলো প্রতিফলিত হয় এমনভাবে ছবি তুলবেন না।","আপনার মুখটি ফ্রেমের মাঝখানে রাখুন। মুখে পর্যাপ্ত আলো রাখুন, মাস্ক বা সানগ্লাস খুলে সরাসরি ক্যামেরার দিকে তাকান।","দোকান বা প্রতিষ্ঠানের সামনের অংশের ছবি তুলুন। দোকানের সাইনবোর্ড ও প্রবেশপথ যেন পরিষ্কার দেখা যায়।"];
 let step=0,stream=null,facing="environment",photos={},submitted=false,livenessClient=null,livenessRunning=false,livenessCaptured=null,livenessFrameCandidate=null,blinkClosed=false,blinkDetected=false,livenessAttempt=0;
 let nidOcrPromise=null,nidOcrResult=null,nidOcrError="";
 const toast=msg=>{if(typeof window.showToast==="function")window.showToast(msg);else alert(msg)};
 async function apiRequest(path,options={}) {
  const base=API(),route=String(path||"/");
  const makeError=(code,status=0)=>{const error=new Error(code);error.e24ApiDiagnostic={service:"QR",path:route,status,code};return error;};
  if(!base)throw makeError("QR_API_NOT_CONFIGURED");
  const user=window.E24PaymentContext?.currentUser||((window.firebase&&firebase.auth)?firebase.auth().currentUser:null);
  if(!user)throw makeError("AUTH_REQUIRED");
  const token=await user.getIdToken();
  let response;
  try {
   response=await fetch(base+route,{method:options.method||"GET",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:options.body?JSON.stringify(options.body):undefined});
  } catch (_) { throw makeError("NETWORK_ERROR"); }
  const data=await response.json().catch(()=>({}));
  if(!response.ok) {
   const rawCode=data&&(data.error||data.code);
   const code=/^[A-Z0-9_-]{1,60}$/i.test(String(rawCode||""))?String(rawCode):"QR_API_REQUEST_FAILED";
   throw makeError(code,response.status);
  }
  return data;
 }
 function apiErrorMessage(error){
  const code=String(error&&error.message||error);
  const message=({QR_API_NOT_CONFIGURED:"QR সার্ভারের ঠিকানা এখনো সেট করা হয়নি।",AUTH_REQUIRED:"আবেদন করতে আগে লগইন করুন।",EMAIL_NOT_VERIFIED:"আবেদন করতে ইমেইল ভেরিফাই করুন।",APPLICATION_ALREADY_EXISTS:"আপনার আবেদন আগে থেকেই জমা আছে।",INSUFFICIENT_DEMO_BALANCE:"মার্চেন্ট Demo Balance-এ পর্যাপ্ত টাকা নেই।",RECIPIENT_MERCHANT_NOT_FOUND:"এই নম্বরে অনুমোদিত E24 মার্চেন্ট অ্যাকাউন্ট পাওয়া যায়নি।",INVALID_RECIPIENT_MOBILE:"প্রাপকের সঠিক মোবাইল নম্বর দিন।",CANNOT_SEND_TO_SELF:"নিজের মার্চেন্ট অ্যাকাউন্টে টাকা পাঠানো যাবে না।",INVALID_RECHARGE_OPERATOR:"মোবাইল অপারেটর নির্বাচন করুন.",INVALID_RECHARGE_MOBILE:"সঠিক মোবাইল নম্বর লিখুন।",INVALID_WALLET_RECIPIENT:"ওয়ালেটের সঠিক মোবাইল নম্বর লিখুন।",INVALID_BANK_TRANSFER_TARGET:"ব্যাংকের নাম ও অ্যাকাউন্ট নম্বর সঠিকভাবে লিখুন।",INVALID_BILL_TARGET:"বিলার ও কাস্টমার/মিটার নম্বর সঠিকভাবে লিখুন।",DEMO_SERVICE_SAVE_FAILED:"Demo লেনদেন সংরক্ষণ হয়নি।",INVALID_DEMO_SERVICE:"এই Demo সার্ভিসটি সমর্থিত নয়।",INVALID_WITHDRAWAL_AMOUNT:"উত্তোলনের পরিমাণ সঠিক নয়।",INVALID_WITHDRAWAL_METHOD:"উত্তোলন মাধ্যম সঠিক নয়।",INVALID_WITHDRAWAL_ACCOUNT:"অ্যাকাউন্ট তথ্য সঠিক নয়।",WITHDRAWAL_NOT_PENDING:"এই আবেদনটি আর অপেক্ষমাণ নেই।",DEMO_WITHDRAWAL_DISABLED:"Demo উত্তোলন বন্ধ আছে।",WORKER_CONFIG_MISSING:"QR সার্ভারের কনফিগারেশন অসম্পূর্ণ।",INVALID_NID_NUMBER:"সঠিক NID নম্বর লিখুন।",REQUEST_TOO_LARGE:"ছবিগুলোর মোট আকার বেশি। আবার ছবি তুলুন।",IMAGE_TOO_LARGE:"একটি ছবির আকার বেশি। আবার ছবি তুলুন।"}[code]||"সার্ভারে আবেদন জমা হয়নি ("+code+")");
  const diagnostic=typeof window.e24FormatApiDiagnostic==="function"?window.e24FormatApiDiagnostic(error):"";
  return diagnostic?message+" · "+diagnostic:message;
 }
 function asciiDigits(value){return String(value||"").replace(/[০-৯]/g,d=>String("০১২৩৪৫৬৭৮৯".indexOf(d))).replace(/[٠-٩]/g,d=>String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));}
 function normalizeNid(value){return asciiDigits(value).replace(/[^0-9]/g,"");}
 function normalizeOcrDate(text){const value=asciiDigits(text).replace(/[|]/g," ");let m=value.match(/(?:^|\D)(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})(?:\D|$)/)||value.match(/(?:^|\D)(\d{4})[\/.\-](\d{1,2})[\/.\-](\d{1,2})(?:\D|$)/);let y,mo,d;if(m){if(m[1].length===4){y=+m[1];mo=+m[2];d=+m[3];}else{d=+m[1];mo=+m[2];y=+m[3];}}else{const monthNames={jan:1,january:1,feb:2,february:2,mar:3,march:3,apr:4,april:4,may:5,jun:6,june:6,jul:7,july:7,aug:8,august:8,sep:9,sept:9,september:9,oct:10,october:10,nov:11,november:11,dec:12,december:12};m=value.match(/(?:birth|born|date)?[^\n]{0,30}?(\d{1,2})\s+([a-z]{3,9})[,. ]+((?:19|20)\d{2})/i)||value.match(/(\d{1,2})\s+([a-z]{3,9})[,. ]+((?:19|20)\d{2})/i);if(!m)return null;d=+m[1];mo=monthNames[m[2].toLowerCase()];y=+m[3];}const date=new Date(Date.UTC(y,mo-1,d));if(!mo||date.getUTCFullYear()!==y||date.getUTCMonth()!==mo-1||date.getUTCDate()!==d)return null;return String(y).padStart(4,"0")+"-"+String(mo).padStart(2,"0")+"-"+String(d).padStart(2,"0");}
 function prepareNidOcrImage(dataUrl){return new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>{try{const scale=Math.max(2,Math.min(4,2200/Math.max(img.width,img.height)));const canvas=document.createElement("canvas");canvas.width=Math.round(img.width*scale);canvas.height=Math.round(img.height*scale);const ctx=canvas.getContext("2d",{willReadFrequently:true});ctx.drawImage(img,0,0,canvas.width,canvas.height);const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);for(let i=0;i<pixels.data.length;i+=4){const gray=0.299*pixels.data[i]+0.587*pixels.data[i+1]+0.114*pixels.data[i+2];const value=gray>175?255:gray<105?0:Math.round((gray-105)*3.64);pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=value;}ctx.putImageData(pixels,0,0);resolve(canvas.toDataURL("image/png"));}catch(error){reject(error);}};img.onerror=()=>reject(new Error("NID_IMAGE_LOAD_FAILED"));img.src=dataUrl;});}
 function extractNidCandidates(text){const normalized=asciiDigits(text);const lines=normalized.split(/[\r\n]+/);const found=[];const addFromDigits=digits=>{if(!digits)return;for(const length of [10,13,17]){if(digits.length===length)found.push(digits);else if(digits.length>length&&digits.length<=length+3){for(let i=0;i+length<=digits.length;i++)found.push(digits.slice(i,i+length));}}};for(const line of lines){const runs=line.match(/\d+/g)||[];for(const run of runs)addFromDigits(run);addFromDigits(line.replace(/\D/g,""));}addFromDigits(normalized.replace(/\D/g,""));return [...new Set(found)];}
 async function verifyNidFront(dataUrl){nidOcrResult=null;nidOcrError="";nidOcrPromise=(async()=>{let worker;try{toast("NID-এর লেখা পরিষ্কার করে OCR পড়া হচ্ছে…");const prepared=await prepareNidOcrImage(dataUrl);const mod=await import("https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/+esm");worker=await mod.createWorker("eng");await worker.setParameters({tessedit_pageseg_mode:"6",preserve_interword_spaces:"1"});const attempts=[];for(const image of [prepared,dataUrl]){const result=await worker.recognize(image);attempts.push(result.data&&result.data.text||"");}const text=attempts.join("\n");const numbers=extractNidCandidates(text);const date=normalizeOcrDate(text);nidOcrResult={numbers,date};if(!numbers.length||!date)throw new Error("OCR_INCOMPLETE");toast("NID OCR পড়া হয়েছে। নম্বর ও জন্মতারিখ মিলিয়ে যাচাই হবে।");return nidOcrResult;}catch(error){nidOcrError=String(error&&error.message||error);nidOcrResult=null;toast("NID লেখা পড়া যায়নি। পুরো কার্ডটি সোজা করে, আলোতে ও ঝাপসা ছাড়া আবার ছবি তুলুন।");throw error;}finally{if(worker)try{await worker.terminate()}catch(_){}nidOcrPromise=null;}})();return nidOcrPromise;}
 async function compressImage(dataUrl){return new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>{let scale=Math.min(1,1280/Math.max(img.width,img.height));const canvas=document.createElement("canvas");const ctx=canvas.getContext("2d");if(!ctx)return reject(new Error("IMAGE_PROCESS_FAILED"));for(let attempt=0;attempt<8;attempt++){canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);for(const quality of [0.72,0.64,0.56,0.48]){const result=canvas.toDataURL("image/jpeg",quality);if(result.length<=560000)return resolve(result);}scale*=0.82;}reject(new Error("IMAGE_TOO_LARGE"));};img.onerror=()=>reject(new Error("IMAGE_PROCESS_FAILED"));img.src=dataUrl;});}
 async function loadQrCodeLibrary(){if(!qrCodeModulePromise)qrCodeModulePromise=new Promise((resolve,reject)=>{if(window.QRCode){resolve(window.QRCode);return;}const script=document.createElement("script");const current=[...document.scripts].find(item=>/qr-payment\.js(?:\?|$)/.test(item.src));script.src=current?new URL("vendor/qrcode.min.js",current.src).href:new URL("js/vendor/qrcode.min.js",location.href).href;script.async=true;script.onload=()=>window.QRCode?resolve(window.QRCode):reject(new Error("QR_LIBRARY_EXPORT_MISSING"));script.onerror=()=>reject(new Error("LOCAL_QR_LIBRARY_LOAD_FAILED"));document.head.appendChild(script);}).catch(error=>{qrCodeModulePromise=null;throw error});return qrCodeModulePromise;}
 async function renderIssuedQr(account){const panel=$("e24-qr-issued-account"),canvas=$("e24-qr-account-code"),label=$("e24-qr-account-reference"),download=$("e24-qr-download-code"),note=$("e24-qr-code-error");if(!panel||!canvas||!account||!account.applicationReference)return;const checkoutBase=String(window.E24_QR_CHECKOUT_BASE_URL||"https://mainulsm37.github.io/E24-Hisab-Move/qr-checkout.html");const payload=checkoutBase+(checkoutBase.includes("?")?"&":"?")+"ref="+encodeURIComponent(account.applicationReference);panel.hidden=false;if(label)label.textContent=account.applicationReference;if(renderedQrPayload===payload&&canvas.dataset.ready==="1")return;if(download)download.disabled=true;if(note)note.textContent="QR তৈরি হচ্ছে…";try{const QRCode=await loadQrCodeLibrary();const holder=document.createElement("div");holder.style.cssText="position:fixed;left:-10000px;top:0;width:240px;height:240px;";document.body.appendChild(holder);try{new QRCode(holder,{text:payload,width:240,height:240,colorDark:"#10251a",colorLight:"#ffffff",correctLevel:QRCode.CorrectLevel.M});const generated=await new Promise((resolve,reject)=>{let tries=0;const check=()=>{const source=holder.querySelector("canvas")||holder.querySelector("img");if(source){if(source.tagName==="IMG"&&!source.complete){if(tries++>40)return reject(new Error("QR_RENDER_TIMEOUT"));return requestAnimationFrame(check);}resolve(source);return;}if(tries++>40){reject(new Error("QR_RENDER_TIMEOUT"));return;}requestAnimationFrame(check);};check();});const ctx=canvas.getContext("2d");ctx.clearRect(0,0,canvas.width,canvas.height);if(generated.tagName==="CANVAS")ctx.drawImage(generated,0,0,240,240);else{await new Promise((resolve,reject)=>{generated.onload=resolve;generated.onerror=reject;if(generated.complete)resolve();});ctx.drawImage(generated,0,0,240,240);}canvas.dataset.ready="1";}finally{holder.remove();}renderedQrPayload=payload;if(download)download.disabled=false;if(note)note.textContent="QR তৈরি হয়েছে। এখন PNG ডাউনলোড করতে পারবেন।";}catch(error){canvas.dataset.ready="0";if(note)note.textContent="QR তৈরি হয়নি ("+String(error&&error.message||"NETWORK_ERROR")+"). ইন্টারনেট/কনটেন্ট ব্লকার পরীক্ষা করে আবার চেষ্টা করুন।";if(download)download.disabled=true;console.error("E24 QR generation failed:",error);}}

 function renderMerchantLiveBalance(ledger,errorText){
  const card=$("e24-qr-live-balance-card");if(!card)return;
  const value=(paisa)=>"৳"+(Number(paisa||0)/100).toLocaleString("bn-BD",{minimumFractionDigits:2,maximumFractionDigits:2});
  const fields={gross:"grossPaisa",fees:"feePaisa",refunds:"refundPaisa",chargebacks:"chargebackPaisa",net:"netReceivablePaisa",settled:"settledPaisa",available:"availablePaisa",withdrawable:"withdrawablePaisa"};
  Object.entries(fields).forEach(([id,key])=>{const el=$("e24-qr-live-"+id);if(el)el.textContent=value(ledger&&ledger[key]);});
  const status=$("e24-qr-live-balance-status");
  if(status)status.textContent=errorText||((ledger&&ledger.entryCount>0)?"LIVE Ledger Entry: "+Number(ledger.entryCount).toLocaleString("bn-BD")+"টি · Demo টাকা অন্তর্ভুক্ত নয়":"এখনো কোনো যাচাইকৃত LIVE Ledger Entry নেই। DEMO টাকা এখানে যোগ হয় না।");
 }
 function renderMerchantBalance(balance){
  const amount=$("e24-qr-demo-balance"),status=$("e24-qr-demo-balance-status");
  if(!amount||!status)return;
  merchantDemoBalanceAmount=Number(balance&&balance.amount||0);
  merchantBalanceLoaded=!!balance;
  amount.textContent="৳"+merchantDemoBalanceAmount.toLocaleString("bn-BD");
  const serviceBalance=$("e24-qr-demo-wallet-balance");
  if(serviceBalance)serviceBalance.textContent=balance?"৳"+merchantDemoBalanceAmount.toLocaleString("bn-BD"):"ব্যালেন্স লোড হয়নি";
  renderMerchantWithdrawalHistory();
  status.textContent=balance
    ?"সার্ভারভিত্তিক QR Payment, Add Money ও সার্ভিসের আয়-ব্যয়ের হিসাব · বাস্তব টাকা নয়"
    :"QR অনুমোদনের পর Demo Balance দেখা যাবে";
 }
 // The API is authoritative: never derive merchant balance from browser storage.
 async function loadMerchantBalance(){
  const status=$("e24-qr-demo-balance-status");
  if(status)status.textContent="ব্যালেন্স লোড হচ্ছে…";
  try{const result=await apiRequest("/merchant/balance");renderMerchantBalance(result.balance||null);renderMerchantLiveBalance(result.balance&&result.balance.liveLedger||null);}
  catch(error){renderMerchantBalance(null);renderMerchantLiveBalance(null,apiErrorMessage(error));if(status)status.textContent=apiErrorMessage(error);}
 }
 async function refreshApplication(){try{const result=await apiRequest("/applications/me");serverApplication=result.application||null;render();if(serverApplication&&serverApplication.status==="APPROVED"){loadMerchantBalance();loadMerchantWithdrawals();}else{renderMerchantBalance(null);merchantWithdrawalRows=[];merchantWithdrawalAvailableAmount=0;renderMerchantWithdrawalHistory();}}catch(error){if(error.message!=="QR_API_NOT_CONFIGURED"){console.warn("QR application status unavailable",error);const message=$("e24-qr-account-message");if(message)message.textContent=apiErrorMessage(error);const label=$("e24-qr-status-label");if(label)label.textContent="তথ্য লোড হয়নি";}}if((window.e24IsMainAdmin||["main","full"].includes(String(window.e24AdminRole||"").toLowerCase()))){loadAdminApplications();loadAdminWithdrawals();}}
 async function loadAdminApplications(){try{const result=await apiRequest("/admin/applications");adminApplications=result.applications||[];renderAdminApplications();}catch(error){const list=$("e24-qr-admin-list");if(list)list.textContent=apiErrorMessage(error);}}
 function renderAdminApplications(){const list=$("e24-qr-admin-list");if(!list)return;if(!adminApplications.length){list.textContent="কোনো আবেদন নেই।";return;}list.innerHTML=adminApplications.map(a=>'<article class="e24-qr-row"><span><b>'+escape(a.fields?.businessName||"নাম নেই")+'</b><small>'+escape(a.fields?.mobile||"")+' · '+escape(a.fields?.businessType||"")+' · '+escape(a.status)+'</small><small>NID শেষ ৪: '+escape(a.fields?.nidLast4||"")+' · '+escape(a.fields?.businessAddress||"")+'</small><small>'+["nidFront","nidBack","selfie","businessPhoto"].map(t=>'<button type="button" data-qr-doc="'+escape(a.uid)+'" data-qr-doc-type="'+t+'">'+({nidFront:"NID সামনে",nidBack:"NID পেছনে",selfie:"সেলফি",businessPhoto:"ব্যবসার ছবি"}[t])+'</button>').join(" ")+'</small></span>'+(a.status==="PENDING"?'<span><button type="button" class="e24-qr-approve" data-qr-admin="APPROVED" data-qr-uid="'+escape(a.uid)+'">অনুমোদন</button><button type="button" class="e24-qr-reject" data-qr-admin="REJECTED" data-qr-uid="'+escape(a.uid)+'">বাতিল</button></span>':'')+'</article>').join("");}
 function showQrDocumentPreview(blob,type){
  const labels={nidFront:"NID সামনে",nidBack:"NID পেছনে",selfie:"সেলফি",businessPhoto:"ব্যবসার ছবি"};
  const old=document.getElementById("e24-qr-document-preview");if(old){const previous=old.dataset.objectUrl;if(previous)URL.revokeObjectURL(previous);old.remove();}
  const url=URL.createObjectURL(blob),overlay=document.createElement("div");overlay.id="e24-qr-document-preview";overlay.dataset.objectUrl=url;
  overlay.style.cssText="position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.92);display:flex;flex-direction:column;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;";
  const header=document.createElement("div");header.style.cssText="width:100%;max-width:720px;display:flex;align-items:center;justify-content:space-between;color:#fff;margin-bottom:12px;gap:12px;";
  const title=document.createElement("b");title.textContent=labels[type]||"আবেদনের ছবি";title.style.cssText="font-size:16px;";
  const close=document.createElement("button");close.type="button";close.textContent="বন্ধ করুন";close.style.cssText="border:0;border-radius:9px;padding:10px 14px;background:#fff;color:#111;font-weight:700;font-size:14px;";
  const image=document.createElement("img");image.alt=labels[type]||"আবেদনের ছবি";image.src=url;image.style.cssText="display:block;max-width:100%;max-height:calc(100% - 64px);width:auto;height:auto;object-fit:contain;border-radius:8px;background:#fff;";
  const closePreview=()=>{if(overlay.dataset.closed==="1")return;overlay.dataset.closed="1";URL.revokeObjectURL(url);overlay.remove();};
  close.addEventListener("click",closePreview);overlay.addEventListener("click",event=>{if(event.target===overlay)closePreview();});
  header.append(title,close);overlay.append(header,image);document.body.appendChild(overlay);
  const onKey=event=>{if(event.key==="Escape"){closePreview();document.removeEventListener("keydown",onKey);}};
  document.addEventListener("keydown",onKey);close.addEventListener("click",()=>document.removeEventListener("keydown",onKey),{once:true});
 }
 function stopCamera(){if(livenessRunning){livenessAttempt++;if(livenessClient)livenessClient.cancel();}if(stream){stream.getTracks().forEach(t=>t.stop());stream=null}const video=$("e24-qr-camera");if(video)video.srcObject=null}
 function show(view){const homeView=$("e24-qr-home-view");if(homeView)homeView.hidden=view==="send-by-qr";["account","send-by-qr","transactions","withdraw","help"].forEach(v=>{const el=$("e24-qr-"+v+"-panel");if(el)el.hidden=v!==view});}
 function home(){const liveFrame=$("e24-qr-camera-frame");if(liveFrame)liveFrame.classList.remove("e24-qr-live-fullscreen");document.body.classList.remove("e24-qr-liveness-active");stopCamera();$("e24-qr-apply-view").hidden=true;$("e24-qr-home-view").hidden=false;$("e24-qr-apply-intro").hidden=false;$("e24-qr-wizard").hidden=true;show("");}
 async function startCamera(){stopCamera();const video=$("e24-qr-camera"),placeholder=$("e24-qr-camera-placeholder");placeholder.hidden=false;placeholder.querySelector("b").textContent="ক্যামেরা চালু হচ্ছে…";try{if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia)throw new Error("camera unavailable");stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:facing},width:{ideal:1280},height:{ideal:900}},audio:false});video.srcObject=stream;await video.play();placeholder.hidden=true;$("e24-qr-capture").disabled=false}catch(err){placeholder.hidden=false;placeholder.querySelector("b").textContent="ক্যামেরা চালু করা যায়নি";placeholder.querySelector("small").textContent=(step<4?photoTips[step]:"ক্যামেরা/গ্যালারি থেকে ছবি নির্বাচন করুন");$("e24-qr-capture").disabled=true;setTimeout(()=>{const picker=$("e24-qr-file");if(picker)picker.click()},180)}}
 function applyPage(){stopCamera();$("e24-qr-home-view").hidden=true;$("e24-qr-apply-view").hidden=false;$("e24-qr-apply-intro").hidden=false;$("e24-qr-wizard").hidden=true}
 async function begin(){step=0;photos={};nidOcrResult=null;nidOcrError="";nidOcrPromise=null;submitted=false;livenessCaptured=null;blinkClosed=false;blinkDetected=false;$("e24-qr-apply-intro").hidden=true;$("e24-qr-wizard").hidden=false;renderStep();await startCamera()}
 function renderStep(){const demo=$("e24-qr-live-demo");if(demo)demo.hidden=step!==2;const frame=$("e24-qr-camera-frame");if(frame)frame.classList.toggle("e24-qr-selfie-mode",step===2);const selfieVideo=$("e24-qr-camera");if(selfieVideo)selfieVideo.classList.toggle("e24-qr-selfie-unmirror",step===2);const isPhoto=step<4,isBusiness=step===4,isReview=step===5;const currentTip=isPhoto?photoTips[step]:isBusiness?"ব্যবসার সঠিক নাম, ধরন, ঠিকানা ও সচল মোবাইল নম্বর লিখুন।":"জমা দেওয়ার আগে সব তথ্য ও ছবিগুলো ভালোভাবে মিলিয়ে নিন.";const tip=$("e24-qr-step-tip");if(tip)tip.textContent=currentTip;const uploadControl=$("e24-qr-file").closest(".e24-qr-upload"),cameraControls=$("e24-qr-camera-controls"),liveStatus=$("e24-qr-liveness-status");if(uploadControl)uploadControl.hidden=step===2;if(cameraControls)cameraControls.hidden=step===2;if(liveStatus)liveStatus.hidden=step!==2;$("e24-qr-step-count").textContent="ধাপ "+(step+1)+" / ৬";$("e24-qr-step-caption").textContent=steps[step];$("e24-qr-progress-fill").style.width=((step+1)/6*100)+"%";$("e24-qr-camera-card").hidden=!isPhoto;$("e24-qr-business-fields").hidden=!isBusiness;$("e24-qr-review").hidden=!isReview;$("e24-qr-step-back").disabled=step===0;$("e24-qr-step-next").textContent=isReview?"আবেদন জমা দিন":"পরবর্তী";$("e24-qr-step-next").disabled=isPhoto&&!photos[step];if(isPhoto){$("e24-qr-preview").hidden=true;$("e24-qr-preview").src="";resetPreviewZoom();const zoomControls=$("e24-qr-preview-zoom");if(zoomControls)zoomControls.hidden=true;$("e24-qr-camera").hidden=false;$("e24-qr-camera-placeholder").hidden=step===2;$("e24-qr-camera-placeholder").querySelector("b").textContent=photos[step]?"ছবি নেওয়া হয়েছে":"ক্যামেরা প্রস্তুত করুন";$("e24-qr-camera-placeholder").querySelector("small").textContent="ক্যামেরা দিয়ে ছবি তুলুন অথবা আপলোড করুন";$("e24-qr-camera-guide").style.borderRadius=step===2?"50%":"12px";$("e24-qr-capture").disabled=!stream;}if(isReview)renderReview()}
 function captureLiveVideoFrame(video){if(!video||video.readyState<2||!video.videoWidth||!video.videoHeight)return null;try{const canvas=document.createElement("canvas");const scale=Math.min(1,640/video.videoWidth);canvas.width=Math.max(1,Math.round(video.videoWidth*scale));canvas.height=Math.max(1,Math.round(video.videoHeight*scale));const ctx=canvas.getContext("2d");if(!ctx)return null;if(step===2){ctx.translate(canvas.width,0);ctx.scale(-1,1);}ctx.drawImage(video,0,0,canvas.width,canvas.height);return canvas.toDataURL("image/jpeg",0.84);}catch(_){return null;}}
 function updateCartoonGuide(stage,challenge){const demo=$("e24-qr-live-demo"),art=$("e24-qr-live-demo-art"),title=$("e24-qr-live-demo-title"),message=$("e24-qr-live-demo-message"),success=$("e24-qr-live-demo-success");if(!demo||!art)return;const direction=stage==="success"?"look-center":challenge==="head_pitch_up"?"pitch-up":challenge==="head_pitch_down"?"pitch-down":"look-center";const classes=["look-center","turn-left","turn-right","pitch-up","pitch-down"];if(!art.classList.contains(direction)){art.classList.remove(...classes);art.classList.add(direction);}demo.classList.toggle("is-success",stage==="success");if(success)success.hidden=stage!=="success";const copy=stage==="success"?["যাচাই সফল হয়েছে","আপনার লাইভ সেলফি যাচাই সম্পন্ন হয়েছে।"]:challenge==="head_pitch_up"?["থুতনি সামান্য ওপরে তুলুন","কার্টুনের মাথা যেভাবে ওপরে উঠছে, সেভাবে থুতনি অল্প ওপরে তুলুন।"]:challenge==="head_pitch_down"?["থুতনি সামান্য নিচে নামান","কার্টুনের মাথা যেভাবে নিচে নামছে, সেভাবে থুতনি অল্প নিচে নামান।"]:stage==="acquiringFace"?["মুখ ফ্রেমে রাখুন","আপনার মুখটি ডিম্বাকৃতির ফ্রেমের মাঝখানে রাখুন।"]:stage==="stabilizingFace"?["মুখ স্থির রাখুন","ক্যামেরার দিকে সোজা তাকিয়ে স্থির থাকুন।"]:stage==="completed"?["যাচাই সম্পন্ন হচ্ছে…","মুখের নড়াচড়া ও ছবির সত্যতা যাচাই করা হচ্ছে।"]:["ক্যামেরার দিকে তাকান","কার্টুনের নির্দেশনা অনুসরণ করুন।"];if(title)title.textContent=copy[0];if(message)message.textContent=copy[1];}
 function updateFaceGuide(stage,challenge,completedCount){updateCartoonGuide(stage,challenge);const hint=$("e24-qr-face-outline")?.querySelector("span");if(hint){hint.textContent=stage==="acquiringFace"?"মুখটি ফ্রেমের মধ্যে রাখুন":stage==="stabilizingFace"?"মুখ স্থির রাখুন":challenge==="head_pitch_up"?"থুতনি অল্প ওপরে তুলুন":challenge==="head_pitch_down"?"থুতনি অল্প নিচে নামান":stage==="completed"?"যাচাই সম্পন্ন হচ্ছে…":"ক্যামেরার দিকে তাকান";}}
 function updateLivenessProgress(percent,label){const n=Math.max(0,Math.min(100,Math.round(percent)));const stroke=$("e24-qr-face-progress-stroke");if(stroke){const length=stroke.getTotalLength();stroke.style.strokeDasharray=String(length);stroke.style.strokeDashoffset=String(length*(1-n/100));}const progress=$("e24-qr-liveness-status")?.querySelector("[role=progressbar]");if(progress)progress.setAttribute("aria-valuenow",String(n));const caption=$("e24-qr-liveness-progress-label");if(caption)caption.textContent=label||"যাচাইয়ের অগ্রগতি";}function setLivenessStatus(title,message,showRetry){const box=$("e24-qr-liveness-status");if(!box)return;box.hidden=false;$("e24-qr-liveness-title").textContent=title;$("e24-qr-liveness-message").textContent=message;$("e24-qr-liveness-retry").textContent=title.includes("সফল")?"আবার সেলফি তুলুন":"আবার চেষ্টা করুন";$("e24-qr-liveness-retry").hidden=!showRetry;}
 async function startWithFrontCamera(client,options){const devices=navigator.mediaDevices,original=devices.getUserMedia;let restored=false;const restore=()=>{if(!restored){devices.getUserMedia=original;restored=true}};let front=null;try{const inputs=await devices.enumerateDevices();front=inputs.find(d=>d.kind==="videoinput"&&/front|user|selfie|fac(e)?[ -]?camera/i.test(d.label))||null}catch(_){}devices.getUserMedia=function(constraints){restore();const video=constraints&&typeof constraints.video==="object"?constraints.video:{};const next={...constraints,video:{...video,...(front&&front.deviceId?{deviceId:{exact:front.deviceId}}:{facingMode:{exact:"user"}})}};return original.call(devices,next)};try{return await client.start(options)}finally{restore()}}
 let livenessModulePromise=null;async function loadOpenFaceLiveness(){if(window.E24OpenFaceLiveness&&typeof window.E24OpenFaceLiveness.createOpenFaceLivenessClient==="function")return window.E24OpenFaceLiveness;if(!livenessModulePromise)livenessModulePromise=import("https://cdn.jsdelivr.net/npm/open-face-liveness@0.1.0/+esm").then(mod=>{if(typeof mod.createOpenFaceLivenessClient!=="function")throw new Error("Liveness module export missing");window.E24OpenFaceLiveness=mod;return mod}).catch(error=>{livenessModulePromise=null;throw error});return livenessModulePromise;}
 async function startLivenessCheck(){if(step!==2||livenessRunning)return;const demo=$("e24-qr-live-demo");if(demo)demo.hidden=false;updateCartoonGuide("acquiringFace",null);const liveFrame=$("e24-qr-camera-frame");if(liveFrame)liveFrame.classList.remove("e24-qr-live-fullscreen");document.body.classList.remove("e24-qr-liveness-active");stopCamera();const attempt=++livenessAttempt;livenessCaptured=null;livenessFrameCandidate=null;photos[2]=null;blinkClosed=false;blinkDetected=false;$("e24-qr-preview").hidden=true;$("e24-qr-preview").src="";$("e24-qr-step-next").disabled=true;$("e24-qr-camera-placeholder").hidden=true;$("e24-qr-camera").hidden=false;setLivenessStatus("ক্যামেরা ও যাচাই ব্যবস্থা চালু হচ্ছে","প্রথমবার যাচাইয়ের মডিউল ডাউনলোড হতে একটু সময় লাগতে পারে। ক্যামেরার অনুমতি দিন।",false);updateLivenessProgress(0,"ক্যামেরা চালু হচ্ছে");livenessRunning=true;const video=$("e24-qr-camera");let client=null;try{const liveness=await loadOpenFaceLiveness();if(attempt!==livenessAttempt)return;client=liveness.createOpenFaceLivenessClient({models:{assetBaseUrl:"https://cdn.jsdelivr.net/npm/open-face-liveness@0.1.0/"}});livenessClient=client;const result=await startWithFrontCamera(client,{video,checks:{face:true,liveness:true,light:false,spoof:true},liveness:{challenges:["head_pitch_up","head_pitch_down"],stabilizationDurationMs:500},onSnapshot:snapshot=>{if(attempt!==livenessAttempt){client.cancel();return;}const challenge=snapshot.liveness&&snapshot.liveness.currentChallenge;const completedCount=snapshot.liveness&&Array.isArray(snapshot.liveness.completedChallenges)?snapshot.liveness.completedChallenges.length:0;updateFaceGuide(snapshot.stage,challenge,completedCount);const stageProgress={booting:4,requestingCamera:10,loadingModels:22,acquiringFace:35,stabilizingFace:46,faceReady:55,livenessChallenge:60,completed:100};const progress=Math.max(stageProgress[snapshot.stage]||0,Math.min(95,55+completedCount*20));updateLivenessProgress(progress,snapshot.stage==="livenessChallenge"?"মুখের নড়াচড়া যাচাই হচ্ছে":snapshot.stage==="completed"?"যাচাই শেষ হচ্ছে":"ক্যামেরা ও মুখ যাচাই হচ্ছে");const prompts={head_pitch_up:"থুতনি অল্প ওপরে তুলুন",head_pitch_down:"থুতনি অল্প নিচে নামান"};const stageText={booting:"যাচাই প্রস্তুত হচ্ছে…",requestingCamera:"সামনের ক্যামেরা চালু হচ্ছে…",loadingModels:"মুখ ও ছবির সত্যতা যাচাইয়ের ব্যবস্থা চালু হচ্ছে…",acquiringFace:"ক্যামেরার সামনে মুখ আনুন",stabilizingFace:"মুখ স্থির রাখুন",faceReady:"মুখ শনাক্ত হয়েছে",livenessChallenge:"নির্দেশনা অনুযায়ী থুতনি অল্প ওপরে বা নিচে নাড়ান",completed:"যাচাই সম্পন্ন হচ্ছে…"};let message=prompts[challenge]||stageText[snapshot.stage]||"ক্যামেরার দিকে তাকিয়ে থাকুন";const blend=snapshot.mesh&&snapshot.mesh.blendshapes;if(blend){const blink=Math.max(Number(blend.eyeBlinkLeft||0),Number(blend.eyeBlinkRight||0));if(blink>0.55)blinkClosed=true;else if(blinkClosed&&blink<0.3)blinkDetected=true;}if(snapshot.stage==="livenessChallenge"&&!blinkDetected)message+=" · ";setLivenessStatus("লাইভ যাচাই চলছে",message,false);if(snapshot.stage==="faceReady"||snapshot.stage==="livenessChallenge"||snapshot.stage==="completed"||snapshot.mesh){const frame=captureLiveVideoFrame(video);if(frame)livenessFrameCandidate=frame;if(snapshot.stage==="completed"&&!livenessCaptured)livenessCaptured=livenessFrameCandidate;}}});if(attempt!==livenessAttempt)return;if(!livenessCaptured){const finalFrame=captureLiveVideoFrame(video);if(finalFrame)livenessCaptured=finalFrame;else if(livenessFrameCandidate)livenessCaptured=livenessFrameCandidate;}const spoof=result.spoof;const realScore=spoof?.medianRealScore,paperScore=spoof?.medianPaperScore,screenScore=spoof?.medianScreenScore;const spoofPassed=!!spoof&&spoof.sampleCount>=3&&spoof.modelsUsed>=2&&Number.isFinite(spoof.realFrameRatio)&&spoof.realFrameRatio>=0.65&&Number.isFinite(realScore)&&Number.isFinite(paperScore)&&Number.isFinite(screenScore)&&realScore>paperScore&&realScore>screenScore;const completedChallenges=Array.isArray(result.liveness?.completedChallenges)?result.liveness.completedChallenges.length:0;const motionPassed=completedChallenges>=2;if(!motionPassed||!spoofPassed||!livenessCaptured){const reasons=[];if(!motionPassed)reasons.push("ক্যামেরার দেওয়া নির্দেশনা সম্পন্ন হয়নি ("+completedChallenges+"/2)");if(!spoofPassed){const scoreText=spoof?` · Real ${Number.isFinite(realScore)?realScore.toFixed(3):"—"} / Paper ${Number.isFinite(paperScore)?paperScore.toFixed(3):"—"} / Screen ${Number.isFinite(screenScore)?screenScore.toFixed(3):"—"}`:"";const metrics=spoof?` (নমুনা ${spoof.sampleCount||0}, মডেল ${spoof.modelsUsed||0}, আসল-ফ্রেম ${spoof.realFrameRatio==null?"পাওয়া যায়নি":Math.round(spoof.realFrameRatio*100)+"%"}${scoreText})`:" (অ্যান্টি-স্পুফ ফল পাওয়া যায়নি)";reasons.push("ছবির সত্যতা যাচাই সম্পন্ন হয়নি"+metrics);}if(!spoofPassed&&spoof&&Number.isFinite(spoof.realFrameRatio)&&spoof.realFrameRatio<0.65)reasons.push("মুখে সামনে থেকে পর্যাপ্ত আলো দিন, পেছনের আলো এড়িয়ে ক্যামেরার দিকে স্থির তাকান");if(!livenessCaptured)reasons.push("সেলফি ফ্রেম পাওয়া যায়নি—মুখ ফ্রেমে এলে স্থির থাকুন");setLivenessStatus("যাচাই সম্পন্ন হয়নি",reasons.join("। ")+"। ভালো আলোতে আবার চেষ্টা করুন।",true);return;}updateLivenessProgress(100,"যাচাই সফল হয়েছে");updateCartoonGuide("success",null);setLivenessStatus("লাইভ সেলফি যাচাই সফল","যাচাই সম্পন্ন হয়েছে।",false);await new Promise(resolve=>setTimeout(resolve,850));if(attempt!==livenessAttempt)return;photos[2]=livenessCaptured;showPreview(livenessCaptured);$("e24-qr-step-next").disabled=false;toast("লাইভ সেলফি যাচাই সফল হয়েছে");}catch(error){if(attempt!==livenessAttempt)return;const msg=String(error&&error.message||error||"").toLowerCase();const friendly=msg.includes("permission")||msg.includes("camera")?"ক্যামেরার অনুমতি বা সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।":"যাচাই মডিউল বা ইন্টারনেট সংযোগে সমস্যা হয়েছে।";let cameraReady=false;try{if(video.srcObject){video.srcObject.getTracks().forEach(track=>track.stop());video.srcObject=null;}if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia)throw new Error("camera unavailable");stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"user"},width:{ideal:1280},height:{ideal:900}},audio:false});video.srcObject=stream;await video.play();video.hidden=false;$("e24-qr-camera-placeholder").hidden=true;cameraReady=true;}catch(cameraError){$("e24-qr-camera-placeholder").hidden=false;}setLivenessStatus(cameraReady?"লাইভ ক্যামেরা চালু আছে":"যাচাই করা যায়নি",cameraReady?"আপনার লাইভ মুখ দেখা যাচ্ছে। যাচাই মডিউল চালু হয়নি—আবার চেষ্টা করুন।":friendly,true);}finally{livenessRunning=false;livenessClient=null;if(client){try{await client.dispose()}catch(_){}}}}
 function capture(){const video=$("e24-qr-camera");if(!stream||!video.videoWidth)return;const canvas=document.createElement("canvas");canvas.width=video.videoWidth;canvas.height=video.videoHeight;canvas.getContext("2d").drawImage(video,0,0);photos[step]=canvas.toDataURL("image/jpeg",.82);showPreview(photos[step]);$("e24-qr-step-next").disabled=step===0;stopCamera();if(step===0)verifyNidFront(photos[0]).then(()=>$("e24-qr-step-next").disabled=false).catch(()=>{$("e24-qr-step-next").disabled=true;});else $("e24-qr-step-next").disabled=false;}
 let previewZoom=1;function setPreviewZoom(value){previewZoom=Math.max(1,Math.min(4,value));const image=$("e24-qr-preview");if(image)image.style.transform="scale("+previewZoom+")";const controls=$("e24-qr-preview-zoom");if(controls)controls.hidden=false;}function resetPreviewZoom(){previewZoom=1;const image=$("e24-qr-preview");if(image)image.style.transform="scale(1)";}function showPreview(src){resetPreviewZoom();const zoomControls=$("e24-qr-preview-zoom");if(zoomControls)zoomControls.hidden=false;const demo=$("e24-qr-live-demo");if(demo&&step!==2)demo.hidden=true;const liveFrame=$("e24-qr-camera-frame");if(liveFrame)liveFrame.classList.remove("e24-qr-live-fullscreen");document.body.classList.remove("e24-qr-liveness-active");$("e24-qr-camera").hidden=true;$("e24-qr-camera-placeholder").hidden=true;$("e24-qr-preview").src=src;$("e24-qr-preview").hidden=false;$("e24-qr-capture").disabled=true;const live=$("e24-qr-liveness-status");if(live){if(step===2){live.hidden=false;$("e24-qr-liveness-title").textContent="লাইভ সেলফি যাচাই সফল";$("e24-qr-liveness-message").textContent="আবার সেলফি তুলতে চাইলে নিচের বোতাম চাপুন।";$("e24-qr-liveness-retry").textContent="আবার সেলফি তুলুন";$("e24-qr-liveness-retry").hidden=false;}else live.hidden=true;}}
 function renderReview(){const name=$("e24-qr-business-name").value.trim(),type=$("e24-qr-business-type").value,address=$("e24-qr-business-address").value.trim(),mobile=$("e24-qr-mobile").value.trim();$("e24-qr-review-summary").innerHTML="<b>ব্যবসার নাম:</b> "+escape(name)+"<br><b>ধরন:</b> "+escape(type)+"<br><b>ঠিকানা:</b> "+escape(address)+"<br><b>মোবাইল:</b> "+escape(mobile)+"<br><b>ছবি:</b> "+Object.keys(photos).length+"টি"}
 function validBusiness(){const valid=$("e24-qr-business-name").value.trim()&&$("e24-qr-business-type").value&&$("e24-qr-business-address").value.trim()&&/^01[3-9]\d{8}$/.test($("e24-qr-mobile").value.trim());$("e24-qr-step-next").disabled=!valid;return !!valid}
 async function next(){if(step<4){if(step===3)stopCamera();step++;if(step===2){facing="user";renderStep();await startCamera();return;}if(step<4)facing="environment";renderStep();if(step<4)await startCamera();return;}if(step===4){if(!validBusiness()){toast("সব ব্যবসার তথ্য সঠিকভাবে পূরণ করুন");return;}const nid=normalizeNid($("e24-qr-nid-number").value),dob=$("e24-qr-date-of-birth").value;if(![10,13,17].includes(nid.length)||!/^\d+$/.test(nid)||!dob){toast("NID নম্বর ১০, ১৩ অথবা ১৭ সংখ্যার হতে হবে এবং জন্মতারিখ দিতে হবে");return;}if(nidOcrPromise){toast("NID OCR যাচাই শেষ হওয়া পর্যন্ত অপেক্ষা করুন");return;}if(!nidOcrResult){toast("NID-এর সামনের ছবির OCR যাচাই হয়নি। আবার ছবি তুলুন।");return;}if(!nidOcrResult.numbers.includes(nid)){toast("ফর্মের NID নম্বরের সঙ্গে ছবির OCR নম্বর মিলছে না। নম্বর ও ছবি পরীক্ষা করুন।");return;}if(nidOcrResult.date!==dob){toast("জন্মতারিখের সঙ্গে NID ছবির OCR তারিখ মিলছে না।");return;}step=5;renderStep();return;}if(submitted)return;const button=$("e24-qr-step-next");button.disabled=true;button.textContent="জমা হচ্ছে…";try{const documents={nidFront:await compressImage(photos[0]),nidBack:await compressImage(photos[1]),selfie:await compressImage(photos[2]),businessPhoto:await compressImage(photos[3])};const fields={nidNumber:$("e24-qr-nid-number").value.replace(/[\\s-]/g,""),dateOfBirth:$("e24-qr-date-of-birth").value,businessName:$("e24-qr-business-name").value.trim(),businessType:$("e24-qr-business-type").value,businessAddress:$("e24-qr-business-address").value.trim(),mobile:$("e24-qr-mobile").value.trim()};const result=await apiRequest("/applications",{method:"POST",body:{fields,documents}});serverApplication={applicationId:result.applicationId,status:result.status,fields:{businessName:fields.businessName,mobile:fields.mobile,businessType:fields.businessType,businessAddress:fields.businessAddress}};submitted=true;photos={};$("e24-qr-nid-number").value="";$("e24-qr-date-of-birth").value="";stopCamera();toast("আপনার আবেদন সার্ভারে জমা হয়েছে।");home();render();}catch(error){toast(apiErrorMessage(error));button.disabled=false;button.textContent="আবার জমা দিন";}}
 function receiptMarkup(x){
  const status=x.status==="SUCCESS"?"সফল":x.status==="FAILED"?"ব্যর্থ":"অপেক্ষমাণ";
  const dateValue=x.createdAt||x.paidAt||x.updatedAt||"";
  let dateText=dateValue;
  try{const d=new Date(dateValue);if(!Number.isNaN(d.getTime()))dateText=d.toLocaleString("bn-BD",{dateStyle:"long",timeStyle:"short"});}catch(_){}
  const amount=Number(x.amount||0);
  const organizationName=String(window.e24OrgName||"").trim()||"E24 Hisab";
  return '<div class="e24-qr-receipt-card"><div class="e24-qr-receipt-brand"><span class="e24-qr-receipt-mark"><i class="fa-solid fa-qrcode"></i></span><span><b>'+escape(organizationName)+'</b><small>পেমেন্ট রসিদ · DEMO</small></span></div><div class="e24-qr-receipt-status '+(x.status==="SUCCESS"?"is-success":x.status==="FAILED"?"is-failed":"is-pending")+'"><i class="fa-solid '+(x.status==="SUCCESS"?"fa-circle-check":x.status==="FAILED"?"fa-circle-xmark":"fa-clock")+'"></i><b>'+status+'</b></div><div class="e24-qr-receipt-amount"><small>পেমেন্টের পরিমাণ</small><strong>৳'+amount.toLocaleString("bn-BD",{minimumFractionDigits:2,maximumFractionDigits:2})+'</strong></div><div class="e24-qr-receipt-divider"></div><dl><div><dt>ব্যবসা</dt><dd>'+escape(x.businessName||x.merchantName||"Meghla Traders")+'</dd></div><div><dt>Payment ID</dt><dd>'+escape(x.paymentId||x.transactionId||"—")+'</dd></div><div><dt>পেমেন্ট মাধ্যম</dt><dd>'+escape(x.method||x.provider||"DEMO")+'</dd></div><div><dt>তারিখ ও সময়</dt><dd>'+escape(dateText||"—")+'</dd></div>'+(x.providerPaymentId?'<div><dt>Provider Reference</dt><dd>'+escape(x.providerPaymentId)+'</dd></div>':"")+(x.sender?'<div><dt>প্রেরক</dt><dd>'+escape(x.sender)+'</dd></div>':"")+'</dl><p class="e24-qr-receipt-demo"><i class="fa-solid fa-circle-info"></i> এটি Demo রসিদ। কোনো বাস্তব অর্থ লেনদেন হয়নি।</p></div>';
 }
 function printReceipt(x){
  const organizationName=String(window.e24OrgName||"").trim()||"E24 Hisab";
  const w=window.open("","_blank","width=480,height=720");
  if(!w){toast("রসিদ প্রিন্ট করতে Browser-এর Pop-up অনুমতি দিন");return;}
  const markup=receiptMarkup(x);
  w.document.write('<!doctype html><html lang="bn"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+escape(organizationName?organizationName+' · Demo Receipt':'Demo Receipt')+'</title><link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.0/css/all.min.css"><style>body{margin:0;padding:24px;background:#f3f7f4;font-family:Arial,"Noto Sans Bengali",sans-serif;color:#183526}.e24-qr-receipt-card{max-width:420px;margin:0 auto;padding:24px;background:#fff;border:1px solid #dce9df;border-radius:18px;box-shadow:0 8px 28px #18352612}.e24-qr-receipt-brand{display:flex;align-items:center;gap:11px}.e24-qr-receipt-mark{width:42px;height:42px;display:grid;place-items:center;border-radius:12px;background:#eaf7ee;color:#087a35;font-size:20px}.e24-qr-receipt-brand b,.e24-qr-receipt-brand small{display:block}.e24-qr-receipt-brand b{font-size:14px;letter-spacing:1px}.e24-qr-receipt-brand small{margin-top:3px;color:#788b7e;font-size:10px}.e24-qr-receipt-status{display:flex;justify-content:center;align-items:center;gap:7px;margin:22px auto 14px;padding:8px 14px;border-radius:30px;width:max-content;font-size:12px}.is-success{background:#eaf7ee;color:#087a35}.is-failed{background:#fff0ef;color:#bd3434}.is-pending{background:#fff6df;color:#946b16}.e24-qr-receipt-amount{text-align:center;padding:12px 0}.e24-qr-receipt-amount small,.e24-qr-receipt-amount strong{display:block}.e24-qr-receipt-amount small{color:#788b7e;font-size:11px}.e24-qr-receipt-amount strong{margin-top:7px;color:#183526;font-size:32px}.e24-qr-receipt-divider{border-top:1px dashed #d8e4da;margin:15px 0}.e24-qr-receipt-card dl{margin:0}.e24-qr-receipt-card dl div{display:flex;justify-content:space-between;gap:16px;padding:10px 0;border-bottom:1px solid #edf2ee;font-size:11px}.e24-qr-receipt-card dt{color:#788b7e}.e24-qr-receipt-card dd{margin:0;text-align:right;font-weight:700;overflow-wrap:anywhere;max-width:65%}.e24-qr-receipt-demo{margin:18px 0 0;padding:11px;border-radius:9px;background:#f2f8f3;color:#55715d;font-size:10px;line-height:1.6;text-align:center}@media print{body{padding:0;background:#fff}.e24-qr-receipt-card{box-shadow:none;border:0;max-width:none}}</style><style>.e24-print-powered{margin:18px auto 0;text-align:center;color:#718076;font-size:10px}</style></head><body>'+markup+'<p class="e24-print-powered">Powered By E24 Hisab</p></body></html>');
  w.document.close();w.focus();w.print();
 }
 function shareReceipt(x){
  const status=x.status==="SUCCESS"?"সফল":x.status==="FAILED"?"ব্যর্থ":"অপেক্ষমাণ";
  const amount=Number(x.amount||0).toLocaleString("bn-BD");
  const id=x.paymentId||x.transactionId||"";
  const date=x.createdAt||x.paidAt||x.updatedAt||"";
  const organizationName=String(window.e24OrgName||"").trim()||"E24 Hisab";
  const textValue=(organizationName?organizationName+"\n":"")+"পেমেন্ট রসিদ\nস্ট্যাটাস: "+status+"\nপরিমাণ: ৳"+amount+"\nPayment ID: "+id+"\nমাধ্যম: "+(x.method||"DEMO")+"\nতারিখ: "+date+"\nDEMO — বাস্তব টাকা লেনদেন নয়";
  if(navigator.share){navigator.share({title:organizationName||"পেমেন্ট রসিদ",text:textValue}).catch(()=>{});return;}
  if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(textValue).then(()=>toast("রসিদের তথ্য কপি হয়েছে; এখন শেয়ার করতে পারবেন")).catch(()=>toast("শেয়ার করা যায়নি; ব্রাউজারের অনুমতি পরীক্ষা করুন"));return;}
  toast("এই ব্রাউজারে শেয়ার সুবিধা নেই");
 }

 function getFilteredMerchantPayments(source=merchantPaymentRows){
  const query=String($("e24-qr-history-search")?.value||"").trim().toLowerCase();
  const status=String($("e24-qr-history-status")?.value||"ALL");
  const from=$("e24-qr-history-from")?.value||"",to=$("e24-qr-history-to")?.value||"";
  return source.filter(x=>{
   const id=String(x.paymentId||x.transactionId||"").toLowerCase();
   if(query&&!id.includes(query))return false;
   if(status!=="ALL"&&String(x.status||"").toUpperCase()!==status)return false;
   const raw=x.createdAt||x.paidAt||x.updatedAt||"",d=new Date(raw);
   if(from&&(!Number.isFinite(d.getTime())||d<new Date(from+"T00:00:00")))return false;
   if(to&&(!Number.isFinite(d.getTime())||d>new Date(to+"T23:59:59.999")))return false;
   return true;
  });
 }
 function renderMerchantPaymentHistory(){
  const list=$("e24-qr-transactions-list"),total=$("e24-qr-total");
  const rows=getFilteredMerchantPayments();
  const successful=merchantPaymentRows.filter(x=>x.status==="SUCCESS").reduce((n,x)=>n+Number(x.amount||0),0);
  if(total)total.textContent="দেখানো সফল ৳"+successful.toLocaleString("bn-BD");
  if(!list)return;
  list.innerHTML=rows.length?rows.map(x=>'<div class="e24-qr-row e24-qr-history-row"><span class="e24-qr-history-info"><b>'+escape(x.paymentId||x.transactionId||"পেমেন্ট")+'</b><small>'+escape(x.createdAt||"")+' · '+escape(x.method||"DEMO")+' · ডেমো</small></span><span class="e24-qr-history-side"><b>৳'+Number(x.amount||0).toLocaleString("bn-BD")+'<small class="e24-qr-payment-status '+(x.status==="SUCCESS"?"is-success":x.status==="FAILED"?"is-failed":"is-pending")+'">'+escape(x.status==="SUCCESS"?"সফল":x.status==="FAILED"?"ব্যর্থ":"অপেক্ষমাণ")+'</small></b><button type="button" class="e24-qr-receipt-open" data-qr-receipt="'+escape(x.paymentId||x.transactionId||"")+'"><i class="fa-solid fa-receipt"></i> রসিদ দেখুন</button></span></div>').join(""):'<div class="e24-qr-empty">'+(merchantPaymentRows.length?"ফিল্টারে কোনো পেমেন্ট পাওয়া যায়নি।":"এখনো কোনো Demo Payment নেই।")+'</div>';
 }
 async function fetchAllMerchantPaymentsForExport(){
  const rows=[],seen=new Set(),seenCursors=new Set();
  let cursor=null,pages=0;
  do{
    if(++pages>1000)throw new Error("PAYMENT_EXPORT_PAGE_LIMIT");
    const params=new URLSearchParams({limit:"100"});
    if(cursor)params.set("cursor",cursor);
    const result=await apiRequest("/merchant/transactions?"+params.toString());
    const page=Array.isArray(result.transactions)?result.transactions:[];
    page.forEach(row=>{
      const id=String(row.paymentId||row.transactionId||"");
      const key=id||JSON.stringify(row);
      if(!seen.has(key)){seen.add(key);rows.push(row);}
    });
    const next=result.nextCursor||null;
    if(result.hasMore&&next){
      if(seenCursors.has(next))throw new Error("PAYMENT_EXPORT_CURSOR_LOOP");
      seenCursors.add(next);
    }
    cursor=result.hasMore?next:null;
    if(result.hasMore&&!cursor)throw new Error("PAYMENT_EXPORT_CURSOR_MISSING");
  }while(cursor);
  return rows;
 }
 async function exportMerchantPayments(format){
  let printWindow=null;
  if(format!=="csv"){
    printWindow=window.open("","_blank","width=900,height=700");
    if(!printWindow){toast("PDF তৈরি করতে Browser-এর Pop-up অনুমতি দিন");return;}
    printWindow.document.write("<!doctype html><title>Payment History প্রস্তুত হচ্ছে…</title><p style='font-family:Arial;padding:24px'>সব পেমেন্ট লোড হচ্ছে…</p>");
  }
  const fields=["Payment ID","Date","Method","Amount","Status"];
  try{
    const allRows=await fetchAllMerchantPaymentsForExport();
    const rows=getFilteredMerchantPayments(allRows);
    if(!rows.length){if(printWindow)printWindow.close();toast("বর্তমান Search ও Filter অনুযায়ী রপ্তানি করার মতো পেমেন্ট নেই");return;}
    const values=rows.map(x=>[x.paymentId||x.transactionId||"",x.createdAt||x.paidAt||x.updatedAt||"",x.method||"DEMO",Number(x.amount||0),x.status||""]);
    if(format==="csv"){
      const csv=[fields,...values].map(row=>row.map(v=>'"'+String(v??"").replace(/"/g,'""')+'"').join(",")).join("\r\n");
      const blob=new Blob(["\uFEFF",csv],{type:"text/csv;charset=utf-8"});
      const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="E24-Payment-History.csv";a.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
      toast("সব "+rows.length.toLocaleString("bn-BD")+"টি মিল থাকা পেমেন্ট CSV-তে রপ্তানি হয়েছে");
      return;
    }
    const successRows=rows.filter(x=>String(x.status||"").toUpperCase()==="SUCCESS");
    const pendingRows=rows.filter(x=>String(x.status||"").toUpperCase()==="PENDING");
    const failedRows=rows.filter(x=>String(x.status||"").toUpperCase()==="FAILED");
    const successAmount=successRows.reduce((sum,x)=>sum+Number(x.amount||0),0);
    const money=value=>"৳"+Number(value||0).toLocaleString("bn-BD",{minimumFractionDigits:2,maximumFractionDigits:2});
    const statusLabel=value=>({SUCCESS:"সফল",PENDING:"অপেক্ষমাণ",FAILED:"ব্যর্থ"}[String(value||"").toUpperCase()]||String(value||"—"));
    const body=rows.map((x,i)=>{const status=String(x.status||"").toUpperCase();return '<tr><td class="serial">'+(i+1).toLocaleString("bn-BD")+'</td><td class="payment-id">'+escape(x.paymentId||x.transactionId||"—")+'</td><td>'+escape(x.createdAt||x.paidAt||x.updatedAt||"—")+'</td><td>'+escape(x.method||"DEMO")+'</td><td class="amount">'+money(x.amount)+'</td><td><span class="status '+(status==="SUCCESS"?"success":status==="FAILED"?"failed":"pending")+'">'+escape(statusLabel(status))+'</span></td></tr>'}).join("");
    const from=$("e24-qr-history-from")?.value||"",to=$("e24-qr-history-to")?.value||"",statusFilter=$("e24-qr-history-status")?.value||"";
    const filterText=[from?"শুরুর তারিখ: "+from:"",to?"শেষ তারিখ: "+to:"",statusFilter?"স্ট্যাটাস: "+statusLabel(statusFilter):""].filter(Boolean).join(" · ")||"কোনো অতিরিক্ত ফিল্টার নেই";
    const organizationName=String(window.e24OrgName||"").trim()||"E24 Hisab";
    const generatedAt=new Date().toLocaleString("bn-BD",{dateStyle:"medium",timeStyle:"short"});
    printWindow.document.open();
    printWindow.document.write('<!doctype html><html lang="bn"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+escape(organizationName?organizationName+' · Payment History':'Payment History')+'</title><style> @page{size:A4 landscape;margin:14mm 12mm 17mm} *{box-sizing:border-box}html{print-color-adjust:exact;-webkit-print-color-adjust:exact} body{margin:0;color:#20352a;background:#fff;font-family:Arial,"Noto Sans Bengali","Noto Sans",sans-serif;font-size:10px} .report-head{display:flex;justify-content:space-between;align-items:flex-start;padding:0 0 13px;border-bottom:2px solid #16763d} .brand{font-size:20px;font-weight:900;letter-spacing:1.2px;color:#126b37}.brand-sub{margin-top:4px;color:#738176;font-size:10px} .report-title{text-align:right}.report-title h1{margin:0;font-size:18px;color:#20352a}.report-title p{margin:5px 0 0;color:#718076;font-size:9px} .meta{display:flex;justify-content:space-between;gap:12px;margin:11px 0 12px;color:#66756b;font-size:9px}.meta strong{color:#33483a} .summary{display:grid;grid-template-columns:repeat(4,1fr);gap:9px;margin:0 0 13px} .metric{padding:10px 12px;border:1px solid #dfe9e1;border-radius:7px;background:#f7faf7} .metric span{display:block;color:#718076;font-size:9px}.metric strong{display:block;margin-top:5px;color:#203c2b;font-size:16px} .metric.total{background:#edf7ef;border-color:#d3e9d8}.metric.total strong{color:#087a35} .table-wrap{width:100%}table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:9px} thead{display:table-header-group}tfoot{display:table-footer-group} th{padding:9px 7px;background:#eaf3ec;color:#284b34;text-align:left;font-weight:800;border-top:1px solid #d5e3d8;border-bottom:1px solid #c9d9cd} td{padding:8px 7px;border-bottom:1px solid #e7eee8;vertical-align:middle;overflow-wrap:anywhere} tbody tr:nth-child(even){background:#fafcfb}tr{break-inside:avoid;page-break-inside:avoid} th:first-child,td:first-child{width:4%;text-align:center;color:#718076} th:nth-child(2),td:nth-child(2){width:25%}th:nth-child(3),td:nth-child(3){width:22%} th:nth-child(4),td:nth-child(4){width:14%}th:nth-child(5),td:nth-child(5){width:15%} th:nth-child(6),td:nth-child(6){width:12%} .payment-id{font-weight:700;color:#263f30;text-align:left;direction:ltr} .amount{text-align:right;font-weight:800;white-space:nowrap} .status{display:inline-block;padding:4px 9px;border-radius:20px;font-size:8px;font-weight:800;white-space:nowrap} .success{background:#e8f6ec;color:#087a35}.pending{background:#fff4d9;color:#946b16}.failed{background:#ffeded;color:#b83232} .disclaimer{margin-top:12px;padding:8px 10px;border:1px solid #e6ece7;border-radius:5px;background:#fafcfb;color:#647469;font-size:8px} .footer{position:fixed;bottom:-11mm;left:0;right:0;display:flex;justify-content:space-between;padding-top:5px;border-top:1px solid #dce6de;color:#7a887e;font-size:8px} @media screen{body{padding:18px}.footer{position:static;margin-top:18px}} @media print{.report-head,.summary,.meta{break-inside:avoid;page-break-inside:avoid}} </style></head><body> <header class="report-head"><div><div class="brand">'+escape(organizationName)+'</div><div class="brand-sub">Merchant Payment Management</div></div><div class="report-title"><h1>পেমেন্ট হিস্টরি রিপোর্ট</h1><p>Payment History Statement</p></div></header> <div class="meta"><span><strong>রিপোর্ট:</strong> '+escape(filterText)+'</span><span><strong>তৈরির সময়:</strong> '+escape(generatedAt)+'</span></div> <section class="summary"> <div class="metric"><span>মোট পেমেন্ট</span><strong>'+rows.length.toLocaleString("bn-BD")+'টি</strong></div> <div class="metric total"><span>সফল পেমেন্টের পরিমাণ</span><strong>'+money(successAmount)+'</strong></div> <div class="metric"><span>অপেক্ষমাণ</span><strong>'+pendingRows.length.toLocaleString("bn-BD")+'টি</strong></div> <div class="metric"><span>ব্যর্থ</span><strong>'+failedRows.length.toLocaleString("bn-BD")+'টি</strong></div> </section> <div class="table-wrap"><table><thead><tr><th>ক্রম</th><th>Payment ID</th><th>তারিখ ও সময়</th><th>মাধ্যম</th><th style="text-align:right">পরিমাণ</th><th>স্ট্যাটাস</th></tr></thead><tbody>'+body+'</tbody></table></div> <div class="disclaimer">নোট: এটি E24 HISAB-এর পেমেন্ট হিস্টরি রিপোর্ট। Demo পেমেন্টের ক্ষেত্রে কোনো বাস্তব অর্থ লেনদেন হয়নি।</div> <div class="footer"><span>Powered By E24 Hisab</span><span>Generated: '+escape(generatedAt)+'</span></div> </body></html>');
    printWindow.document.close();printWindow.focus();setTimeout(()=>printWindow.print(),250);
  }catch(error){
    if(printWindow&&!printWindow.closed)printWindow.close();
    const code=String(error&&error.message||error);
    toast(code==="PAYMENT_EXPORT_PAGE_LIMIT"?"অনেক বেশি পেমেন্ট থাকায় Export সীমায় পৌঁছেছে।":code==="PAYMENT_EXPORT_CURSOR_LOOP"||code==="PAYMENT_EXPORT_CURSOR_MISSING"?"সব পেমেন্ট লোড করা যায়নি; আবার চেষ্টা করুন।":apiErrorMessage(error));
  }
 }
 async function loadMerchantTransactions(loadMore=false){
  const list=$("e24-qr-transactions-list"),total=$("e24-qr-total"),more=$("e24-qr-transactions-more");
  if(merchantPaymentLoading)return;
  if(loadMore&&!merchantPaymentCursor)return;
  merchantPaymentLoading=true;
  if(more)more.disabled=true;
  if(!loadMore){
    merchantPaymentRows=[];
    merchantPaymentCursor=null;
    merchantPaymentHasMore=false;
    if(list)list.textContent="লেনদেন লোড হচ্ছে…";
  }
  try{
    const params=new URLSearchParams({limit:"50"});
    if(loadMore&&merchantPaymentCursor)params.set("cursor",merchantPaymentCursor);
    const result=await apiRequest("/merchant/transactions?"+params.toString());
    const page=Array.isArray(result.transactions)?result.transactions:[];
    merchantPaymentRows=loadMore?merchantPaymentRows.concat(page):page;
    merchantPaymentCursor=result.nextCursor||null;
    merchantPaymentHasMore=Boolean(result.hasMore&&merchantPaymentCursor);
    renderMerchantPaymentHistory();
    if(more)more.hidden=!merchantPaymentHasMore;
  }catch(error){
    if(!loadMore&&list)list.textContent=apiErrorMessage(error);
    else toast(apiErrorMessage(error));
  }finally{
    merchantPaymentLoading=false;
    if(more)more.disabled=false;
  }
 }

 function withdrawalStatusLabel(status){return status==="PENDING"?"অপেক্ষমাণ":status==="COMPLETED · DEMO"?"অনুমোদিত · DEMO":status==="REJECTED"?"বাতিল":String(status||"");}
 function maskedWithdrawalAccount(value){const s=String(value||"");return s.length>4?"••••"+s.slice(-4):s;}
 function renderMerchantWithdrawalHistory(){
  const balance=$("e24-qr-withdraw-balance"),list=$("e24-qr-withdraw-list");
  if(balance)balance.textContent=merchantBalanceLoaded?"Demo উত্তোলনের জন্য অবশিষ্ট: ৳"+Number(merchantWithdrawalAvailableAmount).toLocaleString("bn-BD")+" · বাস্তব টাকা নয়":"Demo Balance লোড হলে উত্তোলন পরীক্ষা করা যাবে।";
  if(list)list.innerHTML=merchantWithdrawalRows.length?merchantWithdrawalRows.map(row=>'<div class="e24-qr-row"><span><b>'+escape(row.withdrawalId||"Demo Withdrawal")+'</b><small>'+escape(row.method||"")+' · '+escape(maskedWithdrawalAccount(row.account))+' · '+escape(row.createdAt?new Date(row.createdAt).toLocaleString("bn-BD"):"")+'</small></span><b>৳'+Number(row.amount||0).toLocaleString("bn-BD")+'<small>'+escape(withdrawalStatusLabel(row.status))+'</small></b></div>').join(""):'<div class="e24-qr-empty">এখনো কোনো উত্তোলনের আবেদন নেই।</div>';
 }
 function renderAdminWithdrawals(){
  const list=$("e24-qr-admin-withdrawal-list");if(!list)return;
  list.innerHTML=adminWithdrawalRows.length?adminWithdrawalRows.map(row=>'<article class="e24-qr-row"><span><b>'+escape(row.businessName||"QR Merchant")+' · ৳'+Number(row.amount||0).toLocaleString("bn-BD")+'</b><small>'+escape(row.withdrawalId)+' · '+escape(row.method||"")+' · '+escape(row.account||"")+'</small><small>'+escape(row.createdAt?new Date(row.createdAt).toLocaleString("bn-BD"):"")+' · '+escape(withdrawalStatusLabel(row.status))+'</small></span>'+(row.status==="PENDING"?'<span><button type="button" class="e24-qr-approve" data-qr-withdrawal-review="APPROVED" data-qr-withdrawal-id="'+escape(row.withdrawalId)+'">অনুমোদন</button><button type="button" class="e24-qr-reject" data-qr-withdrawal-review="REJECTED" data-qr-withdrawal-id="'+escape(row.withdrawalId)+'">বাতিল</button></span>':'')+'</article>').join(""):'<div class="e24-qr-empty">কোনো উত্তোলনের আবেদন নেই।</div>';
 }
 async function loadMerchantWithdrawals(){
  try{const result=await apiRequest("/merchant/withdrawals");merchantWithdrawalRows=result.withdrawals||[];merchantWithdrawalAvailableAmount=Number(result.availableAmount||0);renderMerchantWithdrawalHistory();}
  catch(error){merchantWithdrawalRows=[];merchantWithdrawalAvailableAmount=0;const list=$("e24-qr-withdraw-list");if(list)list.textContent=apiErrorMessage(error);}
 }
 async function loadAdminWithdrawals(){
  try{const result=await apiRequest("/admin/withdrawals");adminWithdrawalRows=result.withdrawals||[];renderAdminWithdrawals();}
  catch(error){const list=$("e24-qr-admin-withdrawal-list");if(list)list.textContent=apiErrorMessage(error);}
 }
 function render(){const d=read(),a=serverApplication;$("e24-qr-status-label").textContent=a?({PENDING:"আবেদন যাচাইয়ের অপেক্ষায়",APPROVED:"আবেদন অনুমোদিত",REJECTED:"আবেদন বাতিল"}[a.status]||a.status):"এখনো আবেদন করা হয়নি";$("e24-qr-account-message").textContent=a?"আবেদনের অবস্থা: "+({PENDING:"যাচাইয়ের অপেক্ষায়",APPROVED:"অনুমোদিত",REJECTED:"বাতিল"}[a.status]||a.status)+(a.status==="APPROVED"?"। আপনার Demo পেমেন্ট QR তৈরি হয়েছে। গ্রাহক স্ক্যান করে Demo পেমেন্ট পরীক্ষা করতে পারবেন; বাস্তব টাকা লেনদেন হবে না।":""):"এখনো কোনো আবেদন জমা হয়নি।";const issuedPanel=$("e24-qr-issued-account");if(issuedPanel){if(a&&a.status==="APPROVED"&&a.qrAccount)renderIssuedQr({...a.qrAccount,applicationReference:a.applicationReference||a.qrAccount.applicationReference});else{issuedPanel.hidden=true;renderedQrPayload="";}}$("e24-qr-open-application").textContent=a&&a.status==="PENDING"?"আবেদনের তথ্য জমা হয়েছে":a&&a.status==="APPROVED"?"আবেদনের তথ্য দেখুন":"QR অ্যাকাউন্ট খুলুন";const total=d.transactions.filter(x=>x.status==="SUCCESS").reduce((n,x)=>n+Number(x.amount||0),0);$("e24-qr-total").textContent="মোট ৳"+total.toLocaleString("bn-BD");$("e24-qr-transactions-list").innerHTML=d.transactions.length?d.transactions.map(x=>'<div class="e24-qr-row"><span><b>'+escape(x.source)+'</b><small>'+escape(x.date)+' · '+escape(x.trx)+'</small></span><b>৳'+Number(x.amount).toLocaleString("bn-BD")+'<small>'+escape(x.status)+'</small></b></div>').join(""):'<div class="e24-qr-empty">এখনো কোনো পেমেন্ট নেই।</div>';renderMerchantWithdrawalHistory();const admin=$("e24-qr-admin-panel");if(admin)admin.hidden=!((window.e24IsMainAdmin||["main","full"].includes(String(window.e24AdminRole||"").toLowerCase())));renderAdminApplications();renderAdminWithdrawals();}
 document.addEventListener("input",e=>{if(e.target.matches("#e24-qr-history-search"))renderMerchantPaymentHistory();});
 document.addEventListener("change",e=>{if(e.target.matches("#e24-qr-history-status,#e24-qr-history-from,#e24-qr-history-to"))renderMerchantPaymentHistory();});
 
  let accountQrStream=null,accountQrFrame=0,accountQrDetector=null,accountQrRecipientRef="",accountQrJsQrPromise=null,accountQrLastDecodeAt=0;
  function stopAccountQrScanner(){
   if(accountQrFrame)cancelAnimationFrame(accountQrFrame);
   accountQrFrame=0;accountQrDetector=null;
   if(accountQrStream){accountQrStream.getTracks().forEach(track=>track.stop());accountQrStream=null;}
   const video=$("e24-qr-account-scan-video");if(video)video.srcObject=null;
   const panel=$("e24-qr-account-scan-panel");if(panel)panel.hidden=true;
  }
  function loadAccountQrFallback(){
   if(typeof window.jsQR==="function")return Promise.resolve(window.jsQR);
   if(!accountQrJsQrPromise)accountQrJsQrPromise=new Promise((resolve,reject)=>{
    const current=[...document.scripts].find(item=>String(item.src||"").includes("qr-payment.js"));
    const script=document.createElement("script");
    script.src=current?new URL("vendor/jsQR.js",current.src).href:new URL("js/vendor/jsQR.js",location.href).href;
    script.async=true;
    script.onload=()=>typeof window.jsQR==="function"?resolve(window.jsQR):reject(new Error("QR_FALLBACK_EXPORT_MISSING"));
    script.onerror=()=>reject(new Error("QR_FALLBACK_LOAD_FAILED"));
    document.head.appendChild(script);
   }).catch(error=>{accountQrJsQrPromise=null;throw error;});
   return accountQrJsQrPromise;
  }
  function extractE24QrReference(raw){
   const value=String(raw||"").trim();
   if(/^E24APP-[A-Z0-9]{12}$/.test(value))return value;
   try{const url=new URL(value);const ref=url.searchParams.get("ref")||url.searchParams.get("reference")||"";if(/^E24APP-[A-Z0-9]{12}$/.test(ref))return ref;}catch(_){}
   const match=value.match(/E24APP-[A-Z0-9]{12}/);return match?match[0]:"";
  }
  async function startAccountQrScanner(){
   const panel=$("e24-qr-account-scan-panel"),video=$("e24-qr-account-scan-video"),status=$("e24-qr-account-scan-status");
   stopAccountQrScanner();
   if(!navigator.mediaDevices||typeof navigator.mediaDevices.getUserMedia!=="function"){if(panel)panel.hidden=false;if(status)status.textContent="এই WebView-তে ক্যামেরা চালু করা যাচ্ছে না। Camera permission ও HTTPS সংযোগ পরীক্ষা করুন।";return;}
   try{
    let nativeScanner=false;
    if("BarcodeDetector" in window){
     try{accountQrDetector=new BarcodeDetector({formats:["qr_code"]});nativeScanner=true;}catch(_){accountQrDetector=null;}
    }
    if(!nativeScanner){await loadAccountQrFallback();if(status)status.textContent="বিকল্প QR Scanner প্রস্তুত হচ্ছে…";}
    accountQrStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"},width:{ideal:1280},height:{ideal:720}},audio:false});
    video.setAttribute("playsinline","");video.muted=true;video.srcObject=accountQrStream;await video.play();
    panel.hidden=false;if(status)status.textContent=nativeScanner?"অন্য মার্চেন্টের E24 QR ক্যামেরার সামনে ধরুন":"বিকল্প Scanner চালু হয়েছে। QR কোড ক্যামেরার সামনে ধরুন";
    const canvas=document.createElement("canvas"),context=canvas.getContext("2d",{willReadFrequently:true});
    const scan=async()=>{
     if(!accountQrStream)return;
     try{
      let raw="";
      if(accountQrDetector){
       const codes=await accountQrDetector.detect(video);
       if(codes&&codes.length)raw=codes[0].rawValue||"";
      }else if(typeof window.jsQR==="function"&&video.readyState>=2&&video.videoWidth&&Date.now()-accountQrLastDecodeAt>=180){
       accountQrLastDecodeAt=Date.now();
       const scale=Math.min(1,640/video.videoWidth),width=Math.max(1,Math.round(video.videoWidth*scale)),height=Math.max(1,Math.round(video.videoHeight*scale));
       if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
       context.drawImage(video,0,0,width,height);
       const pixels=context.getImageData(0,0,width,height);
       const decoded=window.jsQR(pixels.data,width,height,{inversionAttempts:"attemptBoth"});
       if(decoded)raw=decoded.data||"";
      }
      const ref=extractE24QrReference(raw);
      if(ref){
       accountQrRecipientRef=ref;stopAccountQrScanner();
       const result=$("e24-qr-account-scan-result");if(result)result.hidden=false;
       $("e24-qr-account-scan-reference").textContent=ref;
       if(status)status.textContent="QR শনাক্ত হয়েছে";
       toast("প্রাপকের QR শনাক্ত হয়েছে। টাকার পরিমাণ লিখুন।");return;
      }
     }catch(_){}
     accountQrFrame=requestAnimationFrame(scan);
    };
    accountQrLastDecodeAt=0;accountQrFrame=requestAnimationFrame(scan);
   }catch(error){
    stopAccountQrScanner();if(panel)panel.hidden=false;
    if(status)status.textContent=String(error&&error.message||"").includes("QR_FALLBACK")?"QR Scanner চালু হয়নি। আবার চেষ্টা করুন অথবা ইন্টারনেট সংযোগ পরীক্ষা করুন।":"ক্যামেরা চালু হয়নি। অ্যাপের Camera permission দিন এবং আবার চেষ্টা করুন।";
   }
  }
  document.addEventListener("click",e=>{const tile=e.target.closest("[data-qr-service]");if(!tile)return;activeDemoService=tile.dataset.qrService;const cfg=qrDemoServiceConfig[activeDemoService];if(!cfg)return;const title=$("e24-qr-service-title"),desc=$("e24-qr-service-description"),form=$("e24-qr-service-form"),label=$("e24-qr-service-target-label"),amountLabel=$("e24-qr-service-amount-label"),submit=$("e24-qr-service-submit"),target=form?.elements.target,operatorLabel=$("e24-qr-service-operator-label"),operator=form?.elements.operator;if(title)title.textContent=cfg.name+" · DEMO";if(desc)desc.textContent=cfg.description;if(label){label.childNodes[0].textContent=cfg.targetLabel;if(target){target.placeholder=cfg.placeholder;target.maxLength=["recharge","wallettransfer","sendmoney"].includes(activeDemoService)?11:120;}}if(amountLabel)amountLabel.childNodes[0].textContent=cfg.amountLabel;if(operatorLabel)operatorLabel.hidden=activeDemoService!=="recharge";if(submit)submit.textContent=cfg.submit;if(form){form.hidden=false;form.reset();}if(operator)operator.required=activeDemoService==="recharge";const panel=$("e24-qr-service-detail");if(panel){panel.hidden=false;panel.scrollIntoView({behavior:"smooth",block:"nearest"});}renderDemoServiceWallet();});
  $("e24-qr-service-form")?.addEventListener("submit",async e=>{
    e.preventDefault();
    const f=e.currentTarget,cfg=qrDemoServiceConfig[activeDemoService],amount=Number(f.elements.amount.value),rawTarget=String(f.elements.target.value||"").trim(),target=["recharge","wallettransfer","sendmoney"].includes(activeDemoService)?asciiDigits(rawTarget).replace(/[^0-9]/g,""):rawTarget,operator=String(f.elements.operator?.value||"").trim().toUpperCase();
    if(!cfg||!Number.isFinite(amount)||amount<=0||!cfg.validate(target,operator)){toast(activeDemoService==="recharge"?"অপারেটর, সঠিক মোবাইল নম্বর ও রিচার্জের পরিমাণ দিন":"এই সার্ভিসের জন্য সঠিক তথ্য দিন");f.elements.target.focus();return;}
    const submit=f.querySelector('button[type="submit"]');if(submit)submit.disabled=true;
    try{
      if(activeDemoService==="addmoney"){
        const reference=crypto.randomUUID().replace(/-/g,"").toUpperCase();
        await apiRequest("/merchant/demo-topups",{method:"POST",body:{amount,method:/নগদ|nagad/i.test(target)?"NAGAD":/ব্যাংক|bank/i.test(target)?"BANK":"BKASH",reference}});
        await Promise.all([loadMerchantBalance(),renderDemoServiceWallet()]);
        f.reset();
        toast("মার্চেন্ট Demo Balance-এ ৳"+amount.toLocaleString("bn-BD")+" যোগ হয়েছে। বাস্তব টাকা লেনদেন হয়নি।");
      }else{
        const result=await apiRequest("/merchant/demo-transactions",{method:"POST",body:{service:activeDemoService,amount,target,...(activeDemoService==="recharge"?{operator}:{})}});
        await Promise.all([loadMerchantBalance(),renderDemoServiceWallet()]);
        f.reset();
        toast(activeDemoService==="sendmoney"&&result.recipient
          ?"টাকা প্রাপকের মার্চেন্ট অ্যাকাউন্টে পাঠানো হয়েছে। Demo লেনদেন সম্পন্ন।"
          :cfg.name+" Demo-তে সম্পন্ন। মার্চেন্ট ব্যালেন্স থেকে টাকা কাটা হয়েছে। বাস্তব টাকা লেনদেন হয়নি।");
      }
    }catch(error){toast(apiErrorMessage(error));}
    finally{if(submit)submit.disabled=false;}
  });

document.addEventListener("click",async e=>{if(e.target.closest("#e24-qr-account-scan-open")){await startAccountQrScanner();return}if(e.target.closest("#e24-qr-account-scan-close")){stopAccountQrScanner();const scanStatus=$("e24-qr-account-scan-status");if(scanStatus)scanStatus.textContent="স্ক্যান বন্ধ করা হয়েছে";return}const receipt=e.target.closest("[data-qr-receipt]");if(receipt){const tx=merchantPaymentRows.find(x=>String(x.paymentId||x.transactionId||"")===receipt.dataset.qrReceipt);if(tx){$("e24-qr-receipt-content").innerHTML=receiptMarkup(tx);$("e24-qr-receipt-panel").dataset.paymentId=String(tx.paymentId||tx.transactionId||"");$("e24-qr-receipt-panel").hidden=false;$("e24-qr-receipt-panel").scrollIntoView({behavior:"smooth",block:"start"});}return}if(e.target.closest("#e24-qr-receipt-close")){$("e24-qr-receipt-panel").hidden=true;return}if(e.target.closest("#e24-qr-receipt-print")){const receiptTx=merchantPaymentRows.find(x=>String(x.paymentId||x.transactionId||"")===($("e24-qr-receipt-panel").dataset.paymentId||""));if(receiptTx)printReceipt(receiptTx);else{const id=$("e24-qr-receipt-content").querySelector("[data-receipt-id]")?.dataset.receiptId;const tx=merchantPaymentRows.find(x=>String(x.paymentId||x.transactionId||"")===id);if(tx)printReceipt(tx);}return}if(e.target.closest("#e24-qr-receipt-share")){const panel=$("e24-qr-receipt-panel");const id=panel?.dataset.paymentId||"";const tx=merchantPaymentRows.find(x=>String(x.paymentId||x.transactionId||"")===id);if(tx)shareReceipt(tx);return}const download=e.target.closest("#e24-qr-download-code");if(download){const canvas=$("e24-qr-account-code");if(canvas&&canvas.dataset.ready!=="1"&&serverApplication?.qrAccount)await renderIssuedQr({...serverApplication.qrAccount,applicationReference:serverApplication.applicationReference||serverApplication.qrAccount.applicationReference});if(canvas&&canvas.dataset.ready==="1"){const link=document.createElement("a");link.href=canvas.toDataURL("image/png");link.download="E24-Hisab-QR.png";link.click();}else toast("QR তৈরি হয়নি। উপরের ত্রুটির বার্তাটি দেখুন।");return}const exportCsv=e.target.closest("#e24-qr-history-export-csv");if(exportCsv){exportMerchantPayments("csv");return}const exportPdf=e.target.closest("#e24-qr-history-export-pdf");if(exportPdf){exportMerchantPayments("pdf");return}const more=e.target.closest("#e24-qr-transactions-more");if(more){await loadMerchantTransactions(true);return}if(e.target.closest("[data-qr-service-close]")){$("e24-qr-service-detail").hidden=true;return}const v=e.target.closest("[data-qr-view]");if(v){const view=v.dataset.qrView;if(view==="account"){await refreshApplication();show("account");if(serverApplication&&serverApplication.status==="APPROVED"&&serverApplication.qrAccount)await renderIssuedQr({...serverApplication.qrAccount,applicationReference:serverApplication.applicationReference||serverApplication.qrAccount.applicationReference});}else{show(view);if(view==="send-by-qr"){loadMerchantBalance();renderDemoServiceWallet();}if(view==="transactions")loadMerchantTransactions();if(view==="withdraw"){loadMerchantBalance();loadMerchantWithdrawals();}}return}if(e.target.closest("[data-qr-close]")){stopAccountQrScanner();show("");return}const withdrawalAction=e.target.closest("[data-qr-withdrawal-review]");if(withdrawalAction){try{await apiRequest("/admin/withdrawals/"+encodeURIComponent(withdrawalAction.dataset.qrWithdrawalId)+"/review",{method:"POST",body:{status:withdrawalAction.dataset.qrWithdrawalReview}});toast(withdrawalAction.dataset.qrWithdrawalReview==="APPROVED"?"Demo উত্তোলন অনুমোদিত হয়েছে":"উত্তোলনের আবেদন বাতিল হয়েছে");await Promise.all([loadAdminWithdrawals(),loadMerchantWithdrawals()]);}catch(error){toast(apiErrorMessage(error));}return}const action=e.target.closest("[data-qr-admin]");if(action){try{await apiRequest("/admin/applications/"+encodeURIComponent(action.dataset.qrUid)+"/review",{method:"POST",body:{status:action.dataset.qrAdmin}});toast("আবেদনের সিদ্ধান্ত সংরক্ষিত হয়েছে");await loadAdminApplications();await refreshApplication();}catch(error){toast(apiErrorMessage(error));}return}const docButton=e.target.closest("[data-qr-doc]");if(docButton){try{const user=window.E24PaymentContext?.currentUser||firebase.auth().currentUser;const token=await user.getIdToken();const response=await fetch(API()+"/documents/"+encodeURIComponent(docButton.dataset.qrDoc)+"/"+docButton.dataset.qrDocType,{headers:{Authorization:"Bearer "+token}});if(!response.ok)throw new Error("DOCUMENT_LOAD_FAILED");const blob=await response.blob();showQrDocumentPreview(blob,docButton.dataset.qrDocType);}catch(error){toast(apiErrorMessage(error));}return}});
 $("e24-qr-open-application").addEventListener("click",async()=>{await refreshApplication();const a=serverApplication;if(a&&a.status==="APPROVED"){show("account");if(a.qrAccount)await renderIssuedQr(a.qrAccount)}else if(a&&a.status==="PENDING"){show("account");toast("আপনার আবেদন যাচাইয়ের অপেক্ষায় আছে");}else applyPage()});
 $("e24-qr-start-from-status").addEventListener("click",applyPage);
 $("e24-qr-apply-back").addEventListener("click",home);
 $("e24-qr-start").addEventListener("click",begin);
 $("e24-qr-capture").addEventListener("click",capture);$("e24-qr-preview-zoom").addEventListener("click",e=>{const button=e.target.closest("[data-qr-zoom]");if(!button)return;const action=button.dataset.qrZoom;if(action==="in")setPreviewZoom(previewZoom+0.35);else if(action==="out")setPreviewZoom(previewZoom-0.35);else resetPreviewZoom();});$("e24-qr-preview").addEventListener("wheel",e=>{if($("e24-qr-preview").hidden)return;e.preventDefault();setPreviewZoom(previewZoom+(e.deltaY<0?0.2:-0.2));},{passive:false});
 $("e24-qr-liveness-retry").addEventListener("click",()=>{startLivenessCheck();});
 
 $("e24-qr-switch-camera").addEventListener("click",async()=>{facing=facing==="environment"?"user":"environment";await startCamera()});
 $("e24-qr-file").addEventListener("change",e=>{const file=e.target.files&&e.target.files[0];if(!file)return;if(step===2){toast("লাইভ সেলফির জন্য ক্যামেরা ব্যবহার করুন");e.target.value="";return;}if(!file.type.startsWith("image/")){toast("শুধু ছবি নির্বাচন করুন");return}const reader=new FileReader();reader.onload=()=>{photos[step]=reader.result;showPreview(reader.result);if(step===0){$("e24-qr-step-next").disabled=true;verifyNidFront(reader.result).then(()=>$("e24-qr-step-next").disabled=false).catch(()=>{$("e24-qr-step-next").disabled=true;});}else $("e24-qr-step-next").disabled=false};reader.readAsDataURL(file);e.target.value=""});
 $("e24-qr-step-back").addEventListener("click",async()=>{if(step===0)return;stopCamera();step--;if(step<4)facing=step===2?"user":"environment";renderStep();if(step===2&&!photos[step]){await startCamera();}else if(step<4&&!photos[step])await startCamera();else if(step<4&&photos[step])showPreview(photos[step])});
 $("e24-qr-step-next").addEventListener("click",next);
 ["e24-qr-business-name","e24-qr-business-type","e24-qr-business-address","e24-qr-mobile"].forEach(id=>$(id).addEventListener("input",()=>{if(step===4)validBusiness()}));
 $("e24-qr-withdraw-form").addEventListener("submit",async e=>{e.preventDefault();const f=e.currentTarget,v=Object.fromEntries(new FormData(f).entries()),amount=Number(v.amount);if(!serverApplication||serverApplication.status!=="APPROVED"){toast("প্রথমে QR অ্যাকাউন্ট অনুমোদিত হতে হবে");return}if(!merchantBalanceLoaded){toast("Demo Balance লোড হয়নি। আবার চেষ্টা করুন");return}if(!Number.isFinite(amount)||amount<=0){toast("সঠিক পরিমাণ লিখুন");return}const submit=f.querySelector('button[type="submit"]');if(submit)submit.disabled=true;try{await apiRequest("/merchant/withdrawals",{method:"POST",body:{amount,method:v.method,account:v.account}});f.reset();await Promise.all([loadMerchantWithdrawals(),loadMerchantBalance()]);toast("উত্তোলনের আবেদন সার্ভারে জমা হয়েছে। Admin অনুমোদনের অপেক্ষায় আছে। বাস্তব টাকা পাঠানো হয়নি।");}catch(error){toast(apiErrorMessage(error));}finally{if(submit)submit.disabled=false;}});
 window.addEventListener("e24-admin-role-ready",()=>refreshApplication());
 if(window.firebase&&firebase.auth)firebase.auth().onAuthStateChanged(user=>{if(user){renderDemoServiceWallet();refreshApplication();}else{serverApplication=null;adminApplications=[];merchantWithdrawalRows=[];adminWithdrawalRows=[];merchantWithdrawalAvailableAmount=0;render();}});
 document.addEventListener("DOMContentLoaded",()=>{render();refreshApplication();});render();
})();