require("dotenv").config();
const express = require("express");
const path = require("path");
const crypto = require("crypto");
const Stripe = require("stripe");

const app = express();
const PORT = process.env.PORT || 3000;

const stripeSecretKey = process.env.STRIPE_SECRET_KEY || "";
const stripe = stripeSecretKey ? new Stripe(stripeSecretKey) : null;

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

// تعريف الأنظمة الأربعة والصور المرفقة
const PLATFORMS = {
  android: {
    key: "android",
    label: "أندرويد",
    image: "https://cdn.imagetourls.com/uploads/tyImg/23HGs00M.png",
    viewerUrl: "https://imagetourls.com/ar/v?u=https%3A%2F%2Fcdn.imagetourls.com%2Fuploads%2FtyImg%2F23HGs00M.png"
  },
  apple: {
    key: "apple",
    label: "آيفون / آيباد / ماك",
    image: "https://cdn.imagetourls.com/uploads/tyImg/3RHCujb4.webp",
    viewerUrl: "https://imagetourls.com/ar/v?u=https%3A%2F%2Fcdn.imagetourls.com%2Fuploads%2FtyImg%2F3RHCujb4.webp"
  },
  windows: {
    key: "windows",
    label: "ويندوز",
    image: "https://cdn.imagetourls.com/uploads/tyImg/P0gdeGC2.png",
    viewerUrl: "https://imagetourls.com/ar/v?u=https%3A%2F%2Fcdn.imagetourls.com%2Fuploads%2FtyImg%2FP0gdeGC2.png"
  },
  linux: {
    key: "linux",
    label: "لينكس",
    image: "https://cdn.imagetourls.com/uploads/tyImg/wkzzlsZm.jpg",
    viewerUrl: "https://imagetourls.com/ar/v?u=https%3A%2F%2Fcdn.imagetourls.com%2Fuploads%2FtyImg%2FwkzzlsZm.jpg"
  }
};

// كتالوج الألعاب والتطبيقات
let appsCatalog = [
  {
    id: 1,
    title: "Cyber Drift X",
    developer: "Redline Studio",
    category: "سباقات",
    price: 19.99,
    discount: 25,
    rating: "4.8",
    platforms: ["windows", "linux"],
    owned: false,
    inCart: false,
    description: "سباقات عالية السرعة في شوارع مستقبلية مضاءة بالنيون مع طور لعب جماعي."
  },
  {
    id: 2,
    title: "CodeCraft Pro",
    developer: "DevForge Labs",
    category: "إنتاجية",
    price: 0,
    discount: 0,
    rating: "4.9",
    platforms: ["apple", "windows", "linux"],
    owned: true,
    inCart: false,
    description: "بيئة تطوير وإدارة مشاريع سريعة وخفيفة مع إضافات ذكية."
  },
  {
    id: 3,
    title: "Echoes of Astral",
    developer: "Starlight Interactive",
    category: "مغامرات",
    price: 29.99,
    discount: 0,
    rating: "4.7",
    platforms: ["android", "apple", "windows"],
    owned: false,
    inCart: false,
    description: "لعبة تقمص أدوار واستكشاف في عوالم فضائية غامضة بقصة تفاعلية."
  },
  {
    id: 4,
    title: "Pocket Arena Mobile",
    developer: "Sunset Games",
    category: "أكشن",
    price: 9.99,
    discount: 20,
    rating: "4.6",
    platforms: ["android", "apple"],
    owned: false,
    inCart: false,
    description: "معارك سريعة وتحديات أسبوعية مصممة للهواتف والأجهزة اللوحية."
  }
];

// تخزين نوايا الدفع المؤقتة (لربطها بالعناصر المشتراة بعد التأكيد)
const pendingPayments = new Map();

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

// إعدادات المتجر والأنظمة ومفاتيح الدفع العامة
app.get("/api/config", (req, res) => {
  res.json({
    platforms: Object.values(PLATFORMS),
    stripeConfigured: Boolean(stripe),
    stripePublishableKey: process.env.STRIPE_PUBLISHABLE_KEY || ""
  });
});

// جلب قائمة الألعاب والتطبيقات مع البحث والتصفية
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
        item.description.toLowerCase().includes(queryLower)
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

// نشر لعبة أو تطبيق جديد من قِبل المستخدم
app.post("/api/apps", (req, res) => {
  const { title, developer, category, price, discount, description, platforms } = req.body;

  if (!title || !title.trim()) {
    return res.status(400).json({ message: "اسم اللعبة أو التطبيق مطلوب." });
  }
  if (!developer || !developer.trim()) {
    return res.status(400).json({ message: "اسم الناشر أو المطور مطلوب." });
  }

  const validPlatforms = Array.isArray(platforms)
    ? platforms.filter((p) => Boolean(PLATFORMS[p]))
    : [];

  if (validPlatforms.length === 0) {
    return res.status(400).json({ message: "يجب اختيار نظام تشغيل واحد على الأقل من الأنظمة الأربعة." });
  }

  const parsedPrice = Math.max(0, Number(price) || 0);
  const parsedDiscount = parsedPrice === 0 ? 0 : Math.min(90, Math.max(0, Number(discount) || 0));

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
    owned: true, // صاحب النشر يمتلك لعبته تلقائيًا
    inCart: false,
    description: (description || "لعبة منشورة حديثًا عبر المتجر.").trim()
  };

  appsCatalog.unshift(newApp);
  res.status(201).json({
    message: `تم نشر "${newApp.title}" بنجاح على الأنظمة المحددة!`,
    app: serializeApp(newApp)
  });
});

// إضافة أو إزالة من السلة
app.post("/api/apps/:id/cart", (req, res) => {
  const id = Number(req.params.id);
  const item = appsCatalog.find((a) => a.id === id);
  if (!item) return res.status(404).json({ message: "العنصر غير موجود." });
  if (item.owned) return res.status(400).json({ message: "العنصر موجود بالفعل في مكتبتك." });
  if (getFinalPrice(item) === 0) {
    return res.status(400).json({ message: "هذا العنصر مجاني، يمكنك إضافته مباشرة إلى مكتبتك." });
  }

  item.inCart = !item.inCart;
  res.json(serializeApp(item));
});

// إضافة عنصر مجاني مباشرة إلى المكتبة
app.post("/api/apps/:id/claim-free", (req, res) => {
  const id = Number(req.params.id);
  const item = appsCatalog.find((a) => a.id === id);
  if (!item) return res.status(404).json({ message: "العنصر غير موجود." });
  if (getFinalPrice(item) > 0) {
    return res.status(400).json({ message: "هذا العنصر مدفوع ويتطلب إتمام الدفع." });
  }

  item.owned = true;
  item.inCart = false;
  res.json({ message: `تمت إضافة "${item.title}" المجانية إلى مكتبتك.` });
});

// إنشاء عملية دفع حقيقية (Stripe PaymentIntent) للسلة أو لعنصر محدد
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

  // إذا لم يُضبط STRIPE_SECRET_KEY بعد، نعيد معرف تجريبي مؤقت مع توضيح الحالة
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
        store: "NexusStore"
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

// تأكيد الدفع وإضافة الألعاب إلى المكتبة فقط بعد نجاح الدفع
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

  pendingPayments.delete(paymentId);

  res.json({
    message: record.simulated
      ? `تمت محاكاة دفع $${record.totalAmount.toFixed(2)} وإضافة الألعاب إلى مكتبتك (فعّل STRIPE_SECRET_KEY للدفع الحقيقي).`
      : `تم تأكيد الدفع الحقيقي ($${record.totalAmount.toFixed(2)}) وإضافة الألعاب إلى مكتبتك!`
  });
});

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, () => {
  console.log(`المتجر يعمل على http://localhost:${PORT}`);
});
