function e24RenderPage13() {
    const headerTitle = document.querySelector("#dynamic-app-bar #bar-title");
    if (headerTitle) headerTitle.textContent = "লেনদেন";
    const page = document.getElementById("page-13"),
      t = (db.transactions || []).find(
        (x) => String(x.id) === String(window.e24ReportSelectedTransactionId),
      );
    if (!page) return;
    if (!t) {
      page.innerHTML =
        '<div class="e24-tx-detail"><p class="report-empty">লেনদেনটি পাওয়া যায়নি।</p><button class="btn btn-blue" type="button" onclick="switchPage(\'\${e24TransactionReturnPage}\')">রিপোর্টে ফিরে যান</button></div>';
      return;
    }
    const customer = (db.customers || []).find(
      (x) => String(x.id) === String(t.customerId),
    );
    const gave = t.type === "বাকি" ? Number(t.amount) || 0 : 0,
      got = t.type === "বাকি" ? Number(t.paid) || 0 : Number(t.amount) || 0;
    const parsedDate = reportDate(t.date),
      date = esc(
        parsedDate
          ? parsedDate.toLocaleDateString("bn-BD", {
              day: "numeric",
              month: "long",
              year: "numeric",
            })
          : t.date || "",
      ),
      time = esc(t.time || "সময় উল্লেখ নেই");
    const transactionImage =
      typeof t.image === "string" &&
      /^data:image\/(?:jpeg|png|webp);base64,/.test(t.image)
        ? '<img class="e24-tx-detail-picture" src="' +
          t.image +
          '" alt="লেনদেনের ছবি">'
        : "";
    page.innerHTML = `<section class="e24-tx-detail e24-page13-detail">
          <!-- STEP 1: Transaction date, time, image, and amounts. -->
          <table class="e24-page13-table" aria-label="লেনদেনের বিস্তারিত">
            <thead><tr><th>লেনদেনের বিবরণ</th><th>বিক্রি করলাম</th><th>জমা নিলাম</th></tr></thead>
            <tbody><tr>
              <td><div class="e24-page13-details">
                <strong class="e24-page13-date">${date}</strong>
                <small class="e24-page13-time">${time}</small>
                <div id="e24-tx-detail-picture-slot">${transactionImage}</div>
              </div></td>
              <td class="e24-page13-gave">${gave ? money(gave) : "—"}</td>
              <td class="e24-page13-got">${got ? money(got) : "—"}</td>
            </tr></tbody>
          </table>
          <!-- STEP 2: Keep the existing Delete and Edit action IDs. -->
          <div class="e24-tx-detail-actions e24-page13-actions">
            <button type="button" class="btn e24-page13-btn" id="e24-tx-delete"><i class="fa-regular fa-trash-can"></i><span>ডিলিট</span></button>
            <button type="button" class="btn e24-page13-btn" id="e24-tx-edit"><i class="fa-regular fa-pen-to-square"></i><span>এডিট</span></button>
          </div>
          <!-- STEP 3: Existing dynamic edit form is inserted here. -->
          <div id="e24-tx-edit-area"></div>
        </section>`;
    if (!transactionImage && activeDataUid && t.id) {
      const imageDocId =
        "tximg_" + String(t.id).replace(/[^A-Za-z0-9_-]/g, "_");
      e24Store
        .collection("users")
        .doc(activeDataUid)
        .collection("data")
        .doc(imageDocId)
        .get()
        .then((snapshot) => {
          const storedImage = snapshot.exists ? snapshot.data()?.image : "";
          if (
            typeof storedImage === "string" &&
            /^data:image\/(?:jpeg|png|webp);base64,/.test(storedImage)
          ) {
            const slot = document.getElementById("e24-tx-detail-picture-slot");
            if (slot)
              slot.innerHTML =
                '<img class="e24-tx-detail-picture" src="' +
                storedImage +
                '" alt="লেনদেনের ছবি">';
          }
        })
        .catch((error) =>
          console.warn("E24 transaction image load failed:", error),
        );
    }
    document.getElementById("e24-tx-delete").onclick = async () => {
      if (
        !(await showAppConfirm(
          "এই লেনদেনটি স্থায়ীভাবে ডিলেট করবেন?",
          "লেনদেন ডিলেট করবেন?",
        ))
      )
        return;
      const index = db.transactions.findIndex(
        (x) => String(x.id) === String(t.id),
      );
      if (index < 0) return;
      const removed = db.transactions.splice(index, 1)[0];
      if (!(await save())) {
        db.transactions.splice(index, 0, removed);
        return;
      }
      refreshReport();
      switchPage(window.e24TransactionReturnPage);
      showToast("লেনদেন ডিলেট করা হয়েছে", "success");
    };
    document.getElementById("e24-tx-edit").onclick = () => {
      const area = document.getElementById("e24-tx-edit-area");
      let editImage = typeof t.image === "string" ? t.image : "",
        imageLoadToken = 0;
      const avatar = customer?.photo
        ? '<img src="' +
          esc(safeCustomerPhoto(customer.photo)) +
          '" alt="গ্রাহকের ছবি">'
        : '<span class="e24-tx-edit-avatar"><i class="fa-solid fa-store"></i></span>';
      area.innerHTML = `<div class="e24-tx-edit-form">
            <div class="e24-tx-edit-customer">${avatar}<span>${esc(customer?.name || "গ্রাহক")}</span></div>
            <div class="e24-tx-edit-amounts">
              <div><label for="e24-edit-gave">বিক্রি করলাম (৳)</label><input id="e24-edit-gave" type="number" min="0" step="1" inputmode="numeric" value="${gave}"></div>
              <div><label for="e24-edit-got">জমা নিলাম (৳)</label><input id="e24-edit-got" type="number" min="0" step="1" inputmode="numeric" value="${got}"></div>
            </div>
            <div><label for="e24-edit-note">বিবরণ</label><textarea id="e24-edit-note" rows="3">${esc(t.note || "")}</textarea></div>
            <div><label>লেনদেনের ছবি</label><input id="e24-edit-image-input" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" hidden><button type="button" class="e24-tx-edit-camera" id="e24-edit-camera" aria-label="ক্যামেরা দিয়ে ছবি যোগ করুন"><i class="fa-solid fa-camera"></i><i class="fa-solid fa-circle-plus e24-tx-edit-camera-plus"></i></button><div id="e24-edit-image-preview"></div></div>
            <div class="e24-tx-edit-save-row"><button type="button" class="btn btn-gray" id="e24-tx-edit-cancel">বাতিল</button><button type="button" class="btn btn-green" id="e24-tx-edit-save"><i class="fa-solid fa-floppy-disk"></i> সংরক্ষণ</button></div>
          </div>`;
      const preview = document.getElementById("e24-edit-image-preview");
      const renderPreview = () => {
        preview.innerHTML = editImage
          ? '<div class="e24-tx-edit-preview-wrap"><img src="' +
            editImage +
            '" alt="লেনদেনের ছবির প্রিভিউ"><button type="button" class="e24-tx-edit-photo-remove" id="e24-edit-photo-remove" aria-label="ছবি সরান">×</button></div>'
          : "";
        const remove = document.getElementById("e24-edit-photo-remove");
        if (remove)
          remove.onclick = () => {
            editImage = "";
            renderPreview();
          };
      };
      renderPreview();
      if (!editImage) {
        const token = ++imageLoadToken;
        e24Store
          .collection("users")
          .doc(activeDataUid)
          .collection("data")
          .doc("tximg_" + String(t.id).replace(/[^A-Za-z0-9_-]/g, "_"))
          .get()
          .then((snap) => {
            const value = snap.exists ? snap.data().image : "";
            if (
              token === imageLoadToken &&
              !editImage &&
              typeof value === "string" &&
              /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(
                value,
              )
            ) {
              editImage = value;
              renderPreview();
            }
          })
          .catch((err) => console.warn("E24 edit image load failed:", err));
      }
      document.getElementById("e24-edit-camera").onclick = () =>
        document.getElementById("e24-edit-image-input").click();
      document.getElementById("e24-edit-image-input").onchange = async (
        event,
      ) => {
        const file = event.target.files && event.target.files[0];
        if (!file) return;
        if (
          !/^image\/(?:jpeg|png|webp)$/.test(file.type) ||
          file.size > 20 * 1024 * 1024
        ) {
          showToast("JPG, PNG বা WebP ছবি দিন (সর্বোচ্চ ২০ MB)");
          event.target.value = "";
          return;
        }
        let bitmap = null;
        try {
          bitmap = await createImageBitmap(file);
          const canvas = document.createElement("canvas"),
            ctx = canvas.getContext("2d", { alpha: false });
          if (!ctx) throw new Error("ছবি প্রস্তুত করা যায়নি");
          let scale = Math.min(1, 640 / Math.max(bitmap.width, bitmap.height)),
            encoded = "";
          for (let pass = 0; pass < 8; pass++) {
            canvas.width = Math.max(1, Math.round(bitmap.width * scale));
            canvas.height = Math.max(1, Math.round(bitmap.height * scale));
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            for (const quality of [0.72, 0.58, 0.46, 0.34]) {
              encoded = canvas.toDataURL("image/jpeg", quality);
              if (encoded.length <= 45000) break;
            }
            if (encoded.length <= 45000) break;
            scale *= 0.75;
          }
          if (!encoded || encoded.length > 45000)
            throw new Error("ছবির আকার কমানো যায়নি, অন্য ছবি চেষ্টা করুন");
          editImage = encoded;
          renderPreview();
          showToast("ছবি কমপ্রেস করে যোগ হয়েছে");
        } catch (err) {
          showToast(err.message || "ছবি যোগ করা যায়নি");
        } finally {
          if (bitmap && typeof bitmap.close === "function") bitmap.close();
          event.target.value = "";
        }
      };
      const title = document.querySelector("#dynamic-app-bar #bar-title");
      if (title) title.textContent = "লেনদেন এডিট";
      document
        .querySelector("#page-13 .e24-tx-detail")
        ?.classList.add("e24-tx-detail-editing");
      document.getElementById("e24-tx-edit-cancel").onclick = () =>
        e24RenderReportTransactionDetail();
      document.getElementById("e24-tx-edit-save").onclick = async () => {
        const nextGave = Number(document.getElementById("e24-edit-gave").value),
          nextGot = Number(document.getElementById("e24-edit-got").value),
          nextNote = document.getElementById("e24-edit-note").value.trim();
        if (
          !Number.isSafeInteger(nextGave) ||
          !Number.isSafeInteger(nextGot) ||
          nextGave < 0 ||
          nextGot < 0 ||
          nextGave + nextGot <= 0
        ) {
          showToast("সঠিক টাকার পরিমাণ দিন");
          return;
        }
        const old = { ...t };
        if (nextGave > 0) {
          t.type = "বাকি";
          t.amount = nextGave;
          t.paid = nextGot;
        } else {
          t.type = "জমা";
          t.amount = nextGot;
          delete t.paid;
        }
        t.note = nextNote;
        if (editImage) t.image = editImage;
        else delete t.image;
        if (e24SavedTransactionImageIds)
          e24SavedTransactionImageIds.delete(String(t.id));
        if (!(await save())) {
          Object.keys(t).forEach((key) => delete t[key]);
          Object.assign(t, old);
          return;
        }
        if (!editImage) {
          try {
            await e24Store
              .collection("users")
              .doc(activeDataUid)
              .collection("data")
              .doc("tximg_" + String(t.id).replace(/[^A-Za-z0-9_-]/g, "_"))
              .delete();
          } catch (err) {
            console.warn("E24 old transaction image cleanup failed:", err);
          }
        }
        refreshReport();
        switchPage(window.e24TransactionReturnPage);
        showToast("লেনদেন আপডেট হয়েছে", "success");
      };
    };
  }
  window.e24BackFromTransaction = () => {
    const detail = document.querySelector("#page-13 .e24-tx-detail");
    if (detail?.classList.contains("e24-tx-detail-editing")) {
      e24RenderReportTransactionDetail();
      return;
    }
    window.e24HandleHeaderBack();
  };

/* STEP 4: Expose the separate Page 13 renderer to app.js. */
window.e24RenderPage13 = e24RenderPage13;
