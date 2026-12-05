/* E24 Page 18 — live customer statement */
(() => {
  const money = value => Number(value || 0).toLocaleString("bn-BD", {minimumFractionDigits:2,maximumFractionDigits:2});
  const text = (id,value) => { const node=document.getElementById(id); if(node) node.textContent=value; };
  const selectedCustomer = () => {
    const db=window.db||{};
    return (db.customers||[]).find(c=>String(c.id)===String(db.selectedCustomerId))||null;
  };
  window.e24RenderCustomerStatement = function(){
    const db=window.db||{}, customer=selectedCustomer();
    const rows=document.getElementById("e24-statement-rows");
    if(!customer){text("e24-statement-brand-name",String(window.e24OrgName||"").trim()||"E24 Hisab");text("e24-statement-shop-name",(String(window.e24OrgName||"").trim()||"E24 Hisab"));text("e24-statement-shop-phone","");text("e24-statement-customer-line","গ্রাহক নির্বাচন করা হয়নি");text("e24-statement-balance","০.০০");if(rows)rows.innerHTML='<tr><td colspan="3" class="e24-statement-empty">গ্রাহক নির্বাচন করা হয়নি</td></tr>';return;}
    const transactions=(typeof window.validTransactions==="function"?window.validTransactions():db.transactions||[])
      .filter(t=>String(t.customerId)===String(customer.id));
    let runningDue=0;
    const runningBalances=new Map();
    transactions.forEach(tx=>{
      if(tx.type==="বাকি")runningDue+=Math.max(0,Number(tx.amount)||0)-(Number(tx.paid)||0);
      else if(tx.type==="জমা")runningDue-=Number(tx.amount)||0;
      runningBalances.set(tx,Math.max(0,runningDue));
    });
    transactions.reverse();
    const totals=typeof window.customerTotals==="function"?window.customerTotals(customer.id):{due:0};
    text("e24-statement-brand-name",String(window.e24OrgName||"").trim()||"E24 Hisab");
    text("e24-statement-shop-name",(String(window.e24OrgName||"").trim()||"E24 Hisab").trim()||"E24 Hisab");
    text("e24-statement-shop-phone",String(window.e24OrgPhone||db.businessPhone||db.shopPhone||db.phone||"").trim());
    text("e24-statement-customer-line","গ্রাহক: "+String(customer.name||"গ্রাহক")+" · "+String(customer.phone||"মোবাইল নম্বর নেই"));
    text("e24-statement-balance",money(totals.due));
    const paymentSettings=db.paymentSettings&&typeof db.paymentSettings==="object"?db.paymentSettings:{};
    const methods=[];
    if(String(paymentSettings.bkashPersonalNumber||paymentSettings.bkashMerchantId||"").trim())methods.push("বিকাশ");
    if(String(paymentSettings.nagadPersonalNumber||paymentSettings.nagadMerchantId||"").trim())methods.push("নগদ");
    if(String(paymentSettings.bankAccount||"").trim())methods.push("ব্যাংক");
    const methodBox=document.getElementById("e24-statement-methods");
    if(methodBox){methodBox.replaceChildren();if(methods.length){methods.forEach((name,index)=>{if(index){const divider=document.createElement("i");methodBox.appendChild(divider);}const item=document.createElement("span");item.textContent=name;methodBox.appendChild(item);});}else{methodBox.textContent="পেমেন্ট তথ্য সংরক্ষিত নেই";}}
    if(!rows)return;
    rows.replaceChildren();
    if(!transactions.length){rows.innerHTML='<tr><td colspan="3" class="e24-statement-empty">এখনো কোনো লেনদেন নেই</td></tr>';return;}
    transactions.forEach(tx=>{
      const tr=document.createElement("tr"),detail=document.createElement("td"),date=document.createElement("span");
      date.className="e24-statement-date";date.textContent=[tx.date||"",tx.time||""].filter(Boolean).join(", ")||"তারিখ নেই";detail.appendChild(date);
      if(tx.note){const note=document.createElement("small");note.className="e24-statement-note";note.textContent=tx.note;detail.appendChild(note);}
      const balance=document.createElement("span");balance.className="e24-statement-due-badge";balance.textContent="বাকি "+money(runningBalances.get(tx));detail.appendChild(balance);
      const buy=document.createElement("td");buy.className="e24-statement-buy";buy.textContent=tx.type==="বাকি"?money(tx.amount):"—";
      const paid=document.createElement("td");paid.className="e24-statement-paid";paid.textContent=tx.type==="জমা"?money(tx.amount):Number(tx.paid||0)>0?money(tx.paid):"—";
      tr.append(detail,buy,paid);rows.appendChild(tr);
    });
  };
  window.e24OpenCustomerStatement=function(){if(!selectedCustomer()){if(typeof window.showToast==="function")window.showToast("আগে একজন গ্রাহক নির্বাচন করুন","error");return;}document.body.classList.add("e24-statement-open");if(typeof window.switchPage==="function")window.switchPage("18");window.e24RenderCustomerStatement();};
  window.e24CloseCustomerStatement=function(){document.body.classList.remove("e24-statement-open");if(typeof window.switchPage==="function")window.switchPage("16");if(typeof window.e24RenderCustomerReminderPage==="function")window.e24RenderCustomerReminderPage();};
  document.addEventListener("DOMContentLoaded",()=>{if(document.getElementById("page-18"))window.e24RenderCustomerStatement();});
})();
