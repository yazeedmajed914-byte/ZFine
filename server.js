require("dotenv").config();
const express = require("express");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const multer = require("multer");
const Stripe = require("stripe");

const app = express();
const PORT = process.env.PORT || 3000;

const DATA_FILE = path.join(__dirname, "data", "store-data.json");
const UPLOADS_DIR = path.join(__dirname, "public", "uploads");

fs.mkdirSync(path.join(__dirname, "data"), { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const stripeSecretKey = process.env.STRIPE_SECRET_KEY || "";
const stripe = stripeSecretKey ? new Stripe(stripeSecretKey) : null;

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

// إعداد multer لقبول أي امتداد ملف في العالم (.apk, .ipa, .exe, .deb, .zip, إلخ)
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) => {
    const safeOriginal = path
      .basename(file.originalname)
      .replace(/[^a-zA-Z0-9._-]/g, "_");
    const unique = `${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
    cb(null, `${unique}-${safeOriginal}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 2 * 1024 * 1024 * 1024 } // حد أقصى 2GB لكل ملف (قابل للتعديل)
});

// الأنظمة الأربعة والصور المرفقة
const PLATFORMS = {
  android: {
    key: "android",
    label: "أندرويد",
    image: "https://cdn.imagetourls.com/uploads/tyImg/23HGs00M.png"
  },
  apple: {
    key: "apple",
    label: "آيفون / آيباد / ماك",
    image: "https://cdn.imagetourls.com/uploads/tyImg/3RHCujb4.webp"
  },
  windows: {
    key: "windows",
    label: "ويندوز",
    image: "https://cdn.imagetourls.com/uploads/tyImg/P0gdeGC2.png"
  },
  linux: {
    key: "linux",
    label: "لينكس",
    image: "https://cdn.imagetourls.com/uploads/tyImg/wkzzlsZm.jpg"
  }
};

function loadInitialData() {
  if (fs.existsSync(DATA_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
      return Array.isArray(parsed.appsCatalog) ? parsed.appsCatalog : [];
    } catch {
      return [];
    }
  }
  return [];
}

let appsCatalog = loadInitialData();
const pendingPayments = new Map();

function saveCatalog() {
  fs.writeFileSync(DATA_FILE, JSON.stringify({ appsCatalog }, null, 2), "utf8");
}

function getFinalPrice(appItem) {
  if (Number(appItem.price) === 0) return 0;
  const discount = Number(appItem.discount) || 0;
  const discounted = Number(appItem.price) * (1 - discount / 100);
  return Number(Math.max(0, discounted).toFixed(2));
}

function serializeApp(item) {
  return {
    ...item,
    finalPrice: getFinalPrice(item),
    platformDetails: (item.platforms || [])
      .map((p) => PLATFORMS[p])
      .filter(Boolean)
  };
}

app.get("/api/config", (req, res) => {
  res.json({
    storeName: "ZFine",
    platforms: Object.values(PLATFORMS),
    stripeConfigured: Boolean(stripe),
    stripePublishableKey: process.env.STRIPE_PUBLISHABLE_KEY || ""
  });
});

app.get("/api/apps", (req, res) => {
  const { q = "", category = "الكل", filter = "all", platform = "all" } = req.query;
  const queryLower = q.trim().toLowerCase();

  let results = appsCatalog.map(serializeApp);

  if (category && category !== "الكل") {
    results = results.filter((item) => item.category === category);
  }

  if (platform && platform !== "all") {
    results = results.filter((item) => (item.platforms || []).includes(platform));
  }

  if (queryLower) {
    results = results.filter(
      (item) =>
        item.title.toLowerCase().includes(queryLower) ||
        item.developer.toLowerCase().includes(queryLower) ||
        item.description.toLowerCase().includes(queryLower) ||
        (item.file && item.file.originalName.toLowerCase().includes(queryLower))
    );
  }

  if (filter === "owned") {
    results = results.filter((item) => item.owned);
  } else if (filter === "free") {
    results = results.filter((item) => Number(item.price) === 0);
  } else if (filter === "deals") {
    results = results.filter((item) => Number(item.discount) > 0 && Number(item.price) > 0);
  }

  res.json(results);
});

// نشر لعبة أو تطبيق جديد مع إلزامية إرفاق ملف بأي صيغة (apk, ipa, exe, deb, ...)
app.post("/api/apps", upload.single("gameFile"), (req, res) => {
  try {
    const { title, developer, category, price, discount, description } = req.body;
    let rawPlatforms = req.body.platforms;

    if (typeof rawPlatforms === "string") {
      try {
        rawPlatforms = JSON.parse(rawPlatforms);
      } catch {
        rawPlatforms = rawPlatforms ? [rawPlatforms] : [];
      }
    }

    if (!title || !title.trim()) {
      return res.status(400).json({ message: "اسم اللعبة أو التطبيق مطلوب." });
    }
    if (!developer || !developer.trim()) {
      return res.status(400).json({ message: "اسم الناشر أو المطور مطلوب." });
    }
    if (!req.file) {
      return res.status(400).json({ message: "يجب إرفاق ملف اللعبة أو التطبيق قبل النشر." });
    }

    const validPlatforms = Array.isArray(rawPlatforms)
      ? rawPlatforms.filter((p) => Boolean(PLATFORMS[p]))
      : [];

    if (validPlatforms.length === 0) {
      return res.status(400).json({ message: "يجب اختيار نظام تشغيل واحد على الأقل من الأنظمة الأربعة." });
    }

    const parsedPrice = Math.max(0, Number(price) || 0);
    const parsedDiscount = parsedPrice === 0 ? 0 : Math.min(90, Math.max(0, Number(discount) || 0));
    const ext = path.extname(req.file.originalname).toLowerCase() || "ملف";

    const nextId = appsCatalog.length ? Math.max(...appsCatalog.map((a) => a.id)) + 1 : 1;

    const newApp = {
      id: nextId,
      title: title.trim(),
      developer: developer.trim(),
      category: (category || "مغامرات").trim(),
      price: Number(parsedPrice.toFixed(2)),
      discount: Math.round(parsedDiscount),
      rating: "جديد",
      platforms: validPlatforms,
      owned: true,
      inCart: false,
      description: (description || "لعبة منشورة على متجر ZFine.").trim(),
      file: {
        originalName: req.file.originalname,
        extension: ext,
        sizeBytes: req.file.size,
        downloadUrl: `/uploads/${req.file.filename}`
      }
    };

    appsCatalog.unshift(newApp);
    saveCatalog();

    res.status(201).json({
      message: `تم نشر "${newApp.title}" ورفع الملف (${req.file.originalname}) بنجاح في متجر ZFine!`,
      app: serializeApp(newApp)
    });
  } catch (err) {
    res.status(500).json({ message: `حدث خطأ أثناء النشر: ${err.message}` });
  }
});

app.post("/api/apps/:id/cart", (req, res) => {
  const id = Number(req.params.id);
  const item = appsCatalog.find((a) => a.id === id);
  if (!item) return res.status(404).json({ message: "العنصر غير موجود." });
  if (item.owned) return res.status(400).json({ message: "العنصر موجود بالفعل في مكتبتك." });
  if (getFinalPrice(item) === 0) {
    return res.status(400).json({ message: "هذا العنصر مجاني، يمكنك إضافته مباشرة إلى مكتبتك." });
  }

  item.inCart = !item.inCart;
  saveCatalog();
  res.json(serializeApp(item));
});

app.post("/api/apps/:id/claim-free", (req, res) => {
  const id = Number(req.params.id);
  const item = appsCatalog.find((a) => a.id === id);
  if (!item) return res.status(404).json({ message: "العنصر غير موجود." });
  if (getFinalPrice(item) > 0) {
    return res.status(400).json({ message: "هذا العنصر مدفوع ويتطلب إتمام الدفع." });
  }

  item.owned = true;
  item.inCart = false;
  saveCatalog();
  res.json({ message: `تمت إضافة "${item.title}" المجانية إلى مكتبتك في ZFine.` });
});

app.post("/api/payments/create-intent", async (req, res) => {
  const { appId } = req.body || {};

  const targetItems = appId
    ? appsCatalog.filter((a) => a.id === Number(appId) && !a.owned && getFinalPrice(a) > 0)
    : appsCatalog.filter((a) => a.inCart && !a.owned && getFinalPrice(a) > 0);

  if (targetItems.length === 0) {
    return res.status(400).json({ message: "لا توجد عناصر مدفوعة صالحة للدفع." });
  }

  const totalAmount = Number(
    targetItems.reduce((sum, item) => sum + getFinalPrice(item), 0).toFixed(2)
  );
  const amountInCents = Math.round(totalAmount * 100);
  const itemIds = targetItems.map((i) => i.id);

  if (!stripe) {
    const mockPaymentId = "sim_" + crypto.randomBytes(8).toString("hex");
    pendingPayments.set(mockPaymentId, { itemIds, totalAmount, simulated: true });
    return res.json({
      simulated: true,
      paymentId: mockPaymentId,
      amount: totalAmount,
      currency: "usd",
      items: targetItems.map((i) => ({ id: i.id, title: i.title, price: getFinalPrice(i) })),
      warning: "لم يتم ضبط STRIPE_SECRET_KEY بعد؛ أضفه في ملف .env لتفعيل الدفع الحقيقي عبر Stripe."
    });
  }

  try {
    const paymentIntent = await stripe.paymentIntents.create({
      amount: amountInCents,
      currency: "usd",
      automatic_payment_methods: { enabled: true },
      metadata: {
        appIds: itemIds.join(","),
        store: "ZFine"
      }
    });

    pendingPayments.set(paymentIntent.id, { itemIds, totalAmount, simulated: false });

    res.json({
      simulated: false,
      paymentId: paymentIntent.id,
      clientSecret: paymentIntent.client_secret,
      amount: totalAmount,
      currency: "usd",
      items: targetItems.map((i) => ({ id: i.id, title: i.title, price: getFinalPrice(i) }))
    });
  } catch (err) {
    res.status(500).json({ message: `تعذر إنشاء عملية الدفع: ${err.message}` });
  }
});

app.post("/api/payments/confirm", async (req, res) => {
  const { paymentId } = req.body || {};
  const record = pendingPayments.get(paymentId);

  if (!record) {
    return res.status(404).json({ message: "عملية الدفع غير موجودة أو منتهية الصلاحية." });
  }

  if (!record.simulated) {
    if (!stripe) {
      return res.status(400).json({ message: "Stripe غير مهيأ على الخادم." });
    }
    try {
      const intent = await stripe.paymentIntents.retrieve(paymentId);
      if (intent.status !== "succeeded") {
        return res.status(402).json({
          message: `لم يكتمل الدفع بعد (الحالة الحالية: ${intent.status}).`
        });
      }
    } catch (err) {
      return res.status(500).json({ message: `فشل التحقق من حالة الدفع: ${err.message}` });
    }
  }

  appsCatalog.forEach((item) => {
    if (record.itemIds.includes(item.id)) {
      item.owned = true;
      item.inCart = false;
    }
  });

  saveCatalog();
  pendingPayments.delete(paymentId);

  res.json({
    message: record.simulated
      ? `تمت محاكاة دفع $${record.totalAmount.toFixed(2)} وإضافة الألعاب إلى مكتبتك في ZFine.`
      : `تم تأكيد الدفع الحقيقي ($${record.totalAmount.toFixed(2)}) وإضافة الألعاب إلى مكتبتك في ZFine!`
  });
});

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, () => {
  console.log(`متجر ZFine يعمل على http://localhost:${PORT}`);
});
