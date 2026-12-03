/* E24 Page 13 controller. Markup: ../pages/page-13.html | Styles: ../css/page-13.css. */
(function (window, document) {
  "use strict";
  const scriptUrl = document.currentScript && document.currentScript.src ? document.currentScript.src : new URL("js/page-13.js", window.location.href).href;
  let sourcePromise = null;
  let page13SourceRoot = null;
  async function ensurePage13Source() {
    if (!sourcePromise) {
      sourcePromise = fetch(new URL("../pages/page-13.html", scriptUrl), { credentials: "same-origin" })
        .then(response => { if (!response.ok) throw new Error("Page 13 HTML load failed: " + response.status); return response.text(); })
        .then(markup => {
          const parsed = new DOMParser().parseFromString(markup, "text/html");
          const source = parsed.getElementById("e24-page13-html");
          if (!source) throw new Error("Page 13 HTML root missing");
          page13SourceRoot = source;
          ["e24-page13-detail-source","e24-page13-edit-source","e24-page13-detail-image-source","e24-page13-image-preview-source","e24-page13-missing-source"].forEach(id => {
            if (!page13SourceRoot.querySelector("#" + id)) throw new Error("Page 13 section missing: " + id);
          });
        }).catch(error => { sourcePromise = null; throw error; });
    }
    return sourcePromise;
  }
  function clonePage13Part(id) {
    const source = page13SourceRoot && page13SourceRoot.querySelector("#" + id);
    if (!source || !source.firstElementChild) throw new Error("Page 13 section not ready: " + id);
    return source.firstElementChild.cloneNode(true);
  }
  function setPage13Image(container, id, image, alt) {
    if (!container || !image) return;
    const part = clonePage13Part(id);
    const img = part.matches("img") ? part : part.querySelector("img");
    if (img) { img.src = image; img.alt = alt; }
    container.replaceChildren(part);
  }
  function createRenderer(deps) {
    const { db, customerTotals, reportDate, esc, money, activeDataUid, e24Store, showAppConfirm, save, refreshReport, switchPage, showToast, safeCustomerPhoto, e24SavedTransactionImageIds } = deps;
    async function e24RenderPage13() {
    await ensurePage13Source();
    const headerTitle = document.querySelector("#dynamic-app-bar #bar-title");
    if (headerTitle) headerTitle.textContent = "লেনদেন";
    const page = document.getElementById("page-13"),
      t = (db.transactions || []).find(
        (x) => String(x.id) === String(window.e24ReportSelectedTransactionId),
      );
    if (!page) return;
    if (!t) {
      page.replaceChildren(clonePage13Part("e24-page13-missing-source"));
      page.querySelector("[data-page13-return]")?.addEventListener("click", () => switchPage(window.e24TransactionReturnPage));
      return;
    }
    const customer = (db.customers || []).find(
      (x) => String(x.id) === String(t.customerId),
    );
    const gave = t.type === "বাকি" ? Number(t.amount) || 0 : 0,
      got = t.type === "বাকি" ? Number(t.paid) || 0 : Number(t.amount) || 0;
    const currentBalance = customer ? customerTotals(customer.id) : { due: 0, advance: 0 };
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
    const detail = clonePage13Part("e24-page13-detail-source");
    detail.querySelector(".e24-page13-date").textContent = parsedDate ? parsedDate.toLocaleDateString("bn-BD", { day: "numeric", month: "long", year: "numeric" }) : String(t.date || "");
    detail.querySelector(".e24-page13-time").textContent = String(t.time || "সময় উল্লেখ নেই");
    detail.querySelector(".e24-page13-gave").textContent = gave ? money(gave) : "—";
    detail.querySelector(".e24-page13-got").textContent = got ? money(got) : "—";
    if (typeof t.image === "string" && /^data:image\/(?:jpeg|png|webp);base64,/.test(t.image)) setPage13Image(detail.querySelector("#e24-tx-detail-picture-slot"), "e24-page13-detail-image-source", t.image, "লেনদেনের ছবি");
    page.replaceChildren(detail);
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
              setPage13Image(slot, "e24-page13-detail-image-source", storedImage, "লেনদেনের ছবি");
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
      area.replaceChildren(clonePage13Part("e24-page13-edit-source"));
      document.getElementById("e24-edit-gave").value = gave || "";
      document.getElementById("e24-edit-got").value = got || "";
      document.getElementById("e24-edit-note").value = String(t.note || "");
      let activeField = "e24-edit-gave";
      const gaveInput = document.getElementById("e24-edit-gave");
      const gotInput = document.getElementById("e24-edit-got");
      let calcExpression = "";
      const updateAmountLabelStates = () => {
        // STEP: A zero amount behaves like an empty field; positive amounts keep the label floated.
        document.getElementById("e24-edit-gave-box")?.classList.toggle("has-value", Number(gaveInput.value) > 0);
        document.getElementById("e24-edit-got-box")?.classList.toggle("has-value", Number(gotInput.value) > 0);
      };
      const setActiveField = (id) => {
        const previousInput = document.getElementById(activeField);
        if (previousInput && /[+*/%-]/.test(calcExpression)) {
          const previousResult = calculateAmount(calcExpression);
          if (previousResult === null) { showToast("সঠিক হিসাব লিখুন"); return; }
          previousInput.value = String(previousResult);
        }
        activeField = id;
        const selectedInput = document.getElementById(id);
        calcExpression = selectedInput && /^\d+$/.test(selectedInput.value) ? selectedInput.value : "";
        gaveInput.classList.toggle("e24-edit-active-amount", id === "e24-edit-gave");
        gotInput.classList.toggle("e24-edit-active-amount", id === "e24-edit-got");
        document.getElementById("e24-edit-gave-box")?.classList.toggle("active", id === "e24-edit-gave");
        document.getElementById("e24-edit-got-box")?.classList.toggle("active", id === "e24-edit-got");
        document.getElementById("e24-edit-note-box")?.classList.toggle("active", id === "e24-edit-note");
        updateAmountLabelStates();
      };
      gaveInput.addEventListener("click", () => setActiveField("e24-edit-gave"));
      gotInput.addEventListener("click", () => setActiveField("e24-edit-got"));
      setActiveField("e24-edit-gave");
      const calculateAmount = (expression) => {
        const tokens = String(expression).replace(/×/g, "*").replace(/÷/g, "/").replace(/−/g, "-").match(/(?:\d+(?:\.\d+)?|[+*/%()-])/g);
        if (!tokens || tokens.join("") !== String(expression).replace(/×/g, "*").replace(/÷/g, "/").replace(/−/g, "-").replace(/\s/g, "")) return null;
        const values = [], ops = [], precedence = (op) => (op === "+" || op === "-" ? 1 : 2);
        for (const token of tokens) {
          if (/^\d/.test(token)) values.push(Number(token));
          else if (token === "(") ops.push(token);
          else if (token === ")") {
            while (ops.length && ops[ops.length - 1] !== "(") applyOperator();
            if (ops.pop() !== "(") return null;
          } else {
            while (ops.length && ops[ops.length - 1] !== "(" && precedence(ops[ops.length - 1]) >= precedence(token)) applyOperator();
            ops.push(token);
          }
        }
        while (ops.length) { if (ops[ops.length - 1] === "(") return null; applyOperator(); }
        const result = values.length === 1 ? values[0] : NaN;
        return Number.isFinite(result) && result >= 0 && Number.isSafeInteger(result) ? result : null;
        function applyOperator() {
          const op = ops.pop(), b = values.pop(), a = values.pop();
          if (a === undefined || b === undefined) { values.push(NaN); return; }
          values.push(op === "+" ? a + b : op === "-" ? a - b : op === "*" ? a * b : op === "/" ? (b ? a / b : NaN) : op === "%" ? (b ? a % b : NaN) : NaN);
        }
      };
      document.querySelectorAll("#page-13 [data-calc-key]").forEach((key) => {
        key.addEventListener("click", () => {
          const value = key.getAttribute("data-calc-key");
          const input = document.getElementById(activeField);
          if (!input) return;
          if (value === "AC") calcExpression = "";
          else if (value === "⌫") calcExpression = calcExpression.slice(0, -1);
          else if (value === "=") {
            const result = calculateAmount(calcExpression);
            if (result === null) { showToast("সঠিক হিসাব লিখুন"); return; }
            input.value = String(result);
            calcExpression = String(result);
            return;
          } else {
            const token = value === "×" ? "*" : value === "÷" ? "/" : value === "−" ? "-" : value;
            if (/^\d+$/.test(token) || ["+", "-", "*", "/", "%"].includes(token)) calcExpression += token;
          }
          input.value = calcExpression.replace(/\*/g, "×").replace(/\//g, "÷").replace(/-/g, "−");
          input.value = input.value.replace(/[×÷+%−]+$/, "");
          if (value === "AC" || value === "⌫") input.value = calcExpression.replace(/\*/g, "×").replace(/\//g, "÷").replace(/-/g, "−");
        });
      });
      const updateNextReady = () => {
        document.getElementById("e24-tx-edit-save").classList.toggle("ready", gaveInput.value.trim() !== "" || gotInput.value.trim() !== "");
        updateAmountLabelStates();
      };
      updateNextReady();
      // Allow direct numeric typing; keep amounts integer-only and sync the calculator expression.
      [gaveInput, gotInput].forEach((input) => {
        input.addEventListener("input", () => {
          const cleanValue = input.value.replace(/\D/g, "");
          if (input.value !== cleanValue) input.value = cleanValue;
          if (activeField === input.id) calcExpression = cleanValue;
          updateNextReady();
        });
      });
      document.querySelectorAll("#page-13 [data-calc-key]").forEach((key) => key.addEventListener("click", updateNextReady));
      const noteInput = document.getElementById("e24-edit-note");
      const noteBox = document.getElementById("e24-edit-note-box");
      const calcKeypad = document.getElementById("e24-edit-calc-keypad");
      const textKeyboard = document.getElementById("e24-edit-text-keyboard");
      const noteBackspace = document.getElementById("e24-edit-note-backspace");
      const updateNoteState = () => noteBox.classList.toggle("has-value", noteInput.value.trim().length > 0);
      noteBox.onclick = () => {
        noteInput.removeAttribute("readonly");
        setActiveField("e24-edit-note");
        calcKeypad.classList.add("hidden");
        if (textKeyboard && noteBackspace) textKeyboard.classList.add("active");
        noteInput.focus();
      };
      if (!(textKeyboard && noteBackspace)) noteInput.addEventListener("focus", () => {
        setActiveField("e24-edit-note");
        calcKeypad.classList.add("hidden");
      });
      noteInput.addEventListener("input", updateNoteState);
      updateNoteState();
      const showCalculatorButton = document.getElementById("e24-edit-show-calculator");
      if (showCalculatorButton) showCalculatorButton.onclick = () => {
        setActiveField("e24-edit-gave");
        calcKeypad.classList.remove("hidden");
      };
      document.getElementById("e24-edit-gave-box").onclick = () => {
        setActiveField("e24-edit-gave");
        calcKeypad.classList.remove("hidden");
      };
      document.getElementById("e24-edit-got-box").onclick = () => {
        setActiveField("e24-edit-got");
        calcKeypad.classList.remove("hidden");
      };
      document.querySelectorAll("#page-13 [data-calc-key]").forEach((key) => {
        if (key.getAttribute("data-calc-key") === ".") key.disabled = true;
      });
      const preview = document.getElementById("e24-edit-image-preview");
      const renderPreview = () => {
        // STEP: Show a preview only when this transaction actually has a photo.
        // No default image or placeholder is rendered for photo-less transactions.
        if (editImage) setPage13Image(preview, "e24-page13-image-preview-source", editImage, "লেনদেনের ছবির প্রিভিউ");
        else preview.replaceChildren();
        const remove = document.getElementById("e24-edit-photo-remove");
        if (remove)
          remove.onclick = (event) => {
            event.stopPropagation();
            editImage = "";
            renderPreview();
          };
        const previewImage = preview.querySelector(".e24-tx-edit-preview-wrap img");
        if (previewImage)
          previewImage.onclick = () => {
            const popup = document.createElement("div");
            popup.className = "e24-tx-image-popup";
            popup.setAttribute("role", "dialog");
            popup.setAttribute("aria-modal", "true");
            popup.setAttribute("aria-label", "বড় ছবি");
            const imageFrame = document.createElement("div");
            imageFrame.className = "e24-tx-image-popup-frame";
            const largeImage = document.createElement("img");
            largeImage.src = editImage;
            largeImage.alt = "লেনদেনের বড় ছবি";
            const closeButton = document.createElement("button");
            closeButton.type = "button";
            closeButton.className = "e24-tx-image-popup-close";
            closeButton.setAttribute("aria-label", "ছবি বন্ধ করুন");
            closeButton.textContent = "×";
            imageFrame.appendChild(largeImage);
            imageFrame.appendChild(closeButton);
            popup.appendChild(imageFrame);
            const closePopup = () => {
              popup.remove();
              document.removeEventListener("keydown", handlePopupKey);
            };
            const handlePopupKey = (event) => {
              if (event.key === "Escape") closePopup();
            };
            popup.addEventListener("click", closePopup);
            imageFrame.addEventListener("click", (event) => event.stopPropagation());
            closeButton.addEventListener("click", closePopup);
            document.addEventListener("keydown", handlePopupKey);
            document.body.appendChild(popup);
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
          (file.type && !/^image\/(?:jpeg|png|webp)$/i.test(file.type)) ||
          file.size > 20 * 1024 * 1024
        ) {
          showToast("JPG, PNG বা WebP ছবি দিন (সর্বোচ্চ ২০ MB)");
          event.target.value = "";
          return;
        }
        let bitmap = null, objectUrl = "";
        const canvas = document.createElement("canvas");
        try {
          let source = null, sourceWidth = 0, sourceHeight = 0;
          if (typeof createImageBitmap === "function") {
            try {
              bitmap = await createImageBitmap(file);
              source = bitmap;
              sourceWidth = bitmap.width;
              sourceHeight = bitmap.height;
            } catch (_) {
              bitmap = null;
            }
          }
          if (!source) {
            objectUrl = URL.createObjectURL(file);
            const image = new Image();
            await new Promise((resolve, reject) => {
              image.onload = resolve;
              image.onerror = () => reject(new Error("ছবি খোলা যায়নি, অন্য ছবি চেষ্টা করুন"));
              image.src = objectUrl;
            });
            source = image;
            sourceWidth = image.naturalWidth;
            sourceHeight = image.naturalHeight;
          }
          if (!sourceWidth || !sourceHeight) throw new Error("ছবির মাপ পড়া যায়নি");
          const ctx = canvas.getContext("2d", { alpha: false });
          if (!ctx) throw new Error("ছবি প্রস্তুত করা যায়নি");
          let scale = Math.min(1, 640 / Math.max(sourceWidth, sourceHeight));
          let encoded = "";
          for (let pass = 0; pass < 8; pass++) {
            canvas.width = Math.max(1, Math.round(sourceWidth * scale));
            canvas.height = Math.max(1, Math.round(sourceHeight * scale));
            ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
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
          if (objectUrl) URL.revokeObjectURL(objectUrl);
          canvas.width = 0;
          canvas.height = 0;
          event.target.value = "";
        }
      };
      const title = document.querySelector("#dynamic-app-bar #bar-title");
      if (title) title.textContent = "লেনদেন এডিট";
      document
        .querySelector("#page-13 .e24-tx-detail")
        ?.classList.add("e24-tx-detail-editing");
      const cancelEdit = document.getElementById("e24-tx-edit-cancel");
      if (cancelEdit) cancelEdit.onclick = () => window.e24RenderPage13();
      document.getElementById("e24-tx-edit-save").onclick = async () => {
        if (/[+*/%-]/.test(calcExpression)) {
          const calculated = calculateAmount(calcExpression);
          if (calculated === null) { showToast("সঠিক হিসাব লিখুন"); return; }
          document.getElementById(activeField).value = String(calculated);
          calcExpression = String(calculated);
        }
        const nextGave = Number(document.getElementById("e24-edit-gave").value.replace(/[×÷−]/g, (ch) => ch === "×" ? "*" : ch === "÷" ? "/" : "-")),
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

    return e24RenderPage13;
  }
  window.E24Page13 = { render(deps) { return createRenderer(deps)(); } };
})(window, document);
