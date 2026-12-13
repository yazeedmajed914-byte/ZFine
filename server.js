const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

// بيانات تجريبية للتطبيقات والألعاب
let appsCatalog = [
  {
    id: 1,
    title: "Cyber Drift X",
    developer: "Redline Studio",
    category: "سباقات",
    price: 19.99,
    discount: 25,
    rating: "4.8",
    platform: "Windows / Linux",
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
    platform: "Windows / macOS / Linux",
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
    platform: "Windows",
    owned: false,
    inCart: false,
    description: "لعبة تقمص أدوار واستكشاف في عوالم فضائية غامضة بقصة تفاعلية."
  },
  {
    id: 4,
    title: "PixelForge Studio",
    developer: "Artisan Tools",
    category: "تصميم",
    price: 14.99,
    discount: 40,
    rating: "4.6",
    platform: "Windows / macOS",
    owned: false,
    inCart: false,
    description: "أداة رسم بكسل وتحريك شخصيات ثنائية الأبعاد لصناع الألعاب."
  }
];

function getFinalPrice(appItem) {
  if (appItem.price === 0) return 0;
  const discounted = appItem.price * (1 - appItem.discount / 100);
  return Number(discounted.toFixed(2));
}

// جلب قائمة التطبيقات مع إمكانية البحث والتصفية
app.get("/api/apps", (req, res) => {
  const { q = "", category = "الكل", filter = "all" } = req.query;
  const queryLower = q.trim().toLowerCase();

  let results = appsCatalog.map((item) => ({
    ...item,
    finalPrice: getFinalPrice(item)
  }));

  if (category && category !== "الكل") {
    results = results.filter((item) => item.category === category);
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
    results = results.filter((item) => item.price === 0);
  } else if (filter === "deals") {
    results = results.filter((item) => item.discount > 0);
  }

  res.json(results);
});

// إضافة أو إزالة من السلة
app.post("/api/apps/:id/cart", (req, res) => {
  const id = Number(req.params.id);
  const item = appsCatalog.find((a) => a.id === id);
  if (!item) return res.status(404).json({ message: "العنصر غير موجود" });
  if (item.owned) return res.status(400).json({ message: "العنصر موجود بالفعل في مكتبتك" });

  item.inCart = !item.inCart;
  res.json({ ...item, finalPrice: getFinalPrice(item) });
});

// إتمام الشراء أو الحصول على تطبيق مجاني وإضافته للمكتبة
app.post("/api/checkout", (req, res) => {
  const { appId } = req.body;

  if (appId) {
    const item = appsCatalog.find((a) => a.id === Number(appId));
    if (!item) return res.status(404).json({ message: "العنصر غير موجود" });
    item.owned = true;
    item.inCart = false;
    return res.json({ message: `تمت إضافة "${item.title}" إلى مكتبتك.` });
  }

  const cartItems = appsCatalog.filter((a) => a.inCart);
  if (cartItems.length === 0) {
    return res.status(400).json({ message: "السلة فارغة" });
  }

  cartItems.forEach((a) => {
    a.owned = true;
    a.inCart = false;
  });

  res.json({ message: `تم إتمام الطلب وإضافة ${cartItems.length} عناصر إلى مكتبتك.` });
});

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, () => {
  console.log(`المتجر يعمل على http://localhost:${PORT}`);
});
