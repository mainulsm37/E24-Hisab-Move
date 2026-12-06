(() => {
  const API="https://e24-qr-api.ah0788767.workers.dev";
  const money=value=>"৳ "+Number(value||0).toLocaleString("bn-BD",{minimumFractionDigits:2,maximumFractionDigits:2});
  const set=(id,value)=>{const el=document.getElementById(id);if(el)el.textContent=value;};
  const fail=message=>{const rows=document.getElementById("statement-rows");if(rows)rows.innerHTML='<tr><td colspan="3" class="public-empty"></td></tr>';const cell=rows&&rows.querySelector(".public-empty");if(cell)cell.textContent=message;};
  async function load(){
    const token=new URLSearchParams(location.search).get("token")||"";
    const shortMatch=location.pathname.match(/\/pay\/([A-HJ-NP-Z2-9]{6})\/?$/);
    if(!token&&!shortMatch){fail("এই লিংকটি সঠিক নয়।");return;}
    try{
      const endpoint=shortMatch?API+"/public/customer-short-link/"+encodeURIComponent(shortMatch[1]):API+"/public/customer-statement/"+encodeURIComponent(token);
      const response=await fetch(endpoint,{headers:{Accept:"application/json"},cache:"no-store"});
      const result=await response.json().catch(()=>({}));
      if(!response.ok||!result.success)throw new Error("এই লিংকটি পাওয়া যায়নি অথবা বন্ধ করা হয়েছে।");
      const c=result.customer||{},b=result.business||{};
      set("shop-name",b.name||"E24 Hisab");set("shop-phone",b.phone||"");set("customer-line","গ্রাহক: "+(c.name||"গ্রাহক")+" · "+(c.phone||"মোবাইল নম্বর নেই"));
      const due=Number(result.due)||0,advance=Number(result.advance)||0;
      set("balance-label",due>0?"আমার বর্তমান বাকি":advance>0?"আমার অগ্রিম":"হিসাব সমান");
      set("balance",money(due>0?due:advance));
      const rows=document.getElementById("statement-rows");rows.replaceChildren();
      if(!Array.isArray(result.transactions)||!result.transactions.length){fail("এখনো কোনো লেনদেন নেই।");}
      else result.transactions.forEach(tx=>{
        const tr=document.createElement("tr"),detail=document.createElement("td"),date=document.createElement("span");
        date.className="public-tx-date";date.textContent=[tx.date,tx.time].filter(Boolean).join(", ")||"তারিখ নেই";detail.appendChild(date);
        if(tx.note){const note=document.createElement("small");note.className="public-tx-note";note.textContent=tx.note;detail.appendChild(note);}
        const due=document.createElement("span");due.className="public-due-badge";
        const rowDue=Number(tx.balance)||0,rowAdvance=Number(tx.advance)||0;
        due.textContent=rowDue>0?"বাকি "+money(rowDue):rowAdvance>0?"অগ্রিম "+money(rowAdvance):"হিসাব সমান";detail.appendChild(due);
        const buy=document.createElement("td");buy.className="public-buy";buy.textContent=Number(tx.buy)>0?money(tx.buy):"—";
        const paid=document.createElement("td");paid.className="public-paid";paid.textContent=Number(tx.paid)>0?money(tx.paid):"—";
        tr.append(detail,buy,paid);rows.appendChild(tr);
      });
      const methods=document.getElementById("payment-methods");methods.replaceChildren();
      (result.paymentMethods||[]).forEach((name,index)=>{if(index){const divider=document.createElement("i");methods.appendChild(divider);}const span=document.createElement("span");span.textContent=name;methods.appendChild(span);});
      if(!methods.childNodes.length)methods.textContent="পেমেন্ট তথ্য সংরক্ষিত নেই";
    }catch(error){set("shop-name","লেনদেনের বিবরণী");fail(error.message||"তথ্য লোড করা যায়নি।");}
  }
  load();
})();