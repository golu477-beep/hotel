import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight, ArrowUpRight, BarChart3, Bell, CalendarDays, Check, CheckCircle2,
  ChevronDown, ChevronLeft, Clock3, Download, LayoutDashboard, Leaf, LoaderCircle,
  LogOut, MapPin, Menu as MenuIcon, Minus, Plus, Printer, Search, Settings,
  IndianRupee, ShoppingBag, SlidersHorizontal, Sparkles, Star, Table2, Trash2, Truck,
  UtensilsCrossed, Users, Volume2, VolumeX, X,
} from "lucide-react";
import QRCode from "qrcode";
import { api, clearSession, formatPrice, getTableSession, saveSession, saveTableSession } from "./lib/api";
import { categories as starterCategories, menuItems as starterItems } from "./data/menu";

const imageFallback = "https://images.unsplash.com/photo-1547592180-85f173990554?auto=format&fit=crop&w=900&q=80";
const deliveryFee = 39;

function readUser() {
  try { return JSON.parse(localStorage.getItem("ss_user") || "null"); }
  catch { return null; }
}

function App() {
  const [items, setItems] = useState(starterItems);
  const [categoryList, setCategoryList] = useState(starterCategories);
  const [activeCategory, setActiveCategory] = useState("All");
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState(() => {
    try { return JSON.parse(localStorage.getItem("ss_cart") || "[]"); } catch { return []; }
  });
  const [user, setUser] = useState(readUser);
  const [screen, setScreen] = useState("home");
  const [modal, setModal] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [orders, setOrders] = useState([]);
  const [adminData, setAdminData] = useState(null);
  const [adminSection, setAdminSection] = useState("dashboard");
  const [adminSidebarOpen, setAdminSidebarOpen] = useState(false);
  const [tableSession, setTableSession] = useState(() => getTableSession());
  const [tableLoading, setTableLoading] = useState(Boolean(new URLSearchParams(window.location.search).get("table")));
  const [kitchenOrders, setKitchenOrders] = useState([]);
  const [kitchenSound, setKitchenSound] = useState(false);
  const [tableHistory, setTableHistory] = useState(null);
  const [customerDetails, setCustomerDetails] = useState(null);
  const [tableQrImages, setTableQrImages] = useState({});
  const [tableNumbers, setTableNumbers] = useState({});
  const kitchenOrderIds = useRef(new Set());
  const kitchenPollReady = useRef(false);
  const kitchenAudio = useRef(null);
  const [editingFood, setEditingFood] = useState(null);
  const [categoryName, setCategoryName] = useState("");
  const [uploadingImage, setUploadingImage] = useState(false);
  const [reportPeriod, setReportPeriod] = useState("daily");
  const [orderDone, setOrderDone] = useState(null);
  const [authMode, setAuthMode] = useState("login");
  const [adminLoginRequested, setAdminLoginRequested] = useState(false);
  const [authForm, setAuthForm] = useState({ name: "", email: "", password: "" });
  const [checkout, setCheckout] = useState({ name: "", mobile: "", email: "", address: "", specialInstructions: "", paymentMethod: "cod" });
  const [foodForm, setFoodForm] = useState({ name: "", category: "Indian", description: "", price: "", image: "" });
  const [mobileNav, setMobileNav] = useState(false);

  useEffect(() => { localStorage.setItem("ss_cart", JSON.stringify(cart)); }, [cart]);

  useEffect(() => {
    api("/menu")
      .then(({ items: loaded, categories: loadedCategories }) => {
        if (loaded?.length) setItems(loaded);
        if (loadedCategories?.length) setCategoryList(["All", ...loadedCategories.map((entry) => entry.name)]);
      })
      .catch((error) => setNotice(`Menu service unavailable. Showing sample dishes. ${error.message}`));
  }, []);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(""), 3200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const visibleItems = useMemo(() => items.filter((item) => {
    const matchesCategory = activeCategory === "All" || item.category === activeCategory;
    const query = search.trim().toLowerCase();
    return matchesCategory && (!query || `${item.name} ${item.description} ${item.category}`.toLowerCase().includes(query));
  }), [items, activeCategory, search]);

  const cartCount = cart.reduce((sum, line) => sum + line.quantity, 0);
  const subtotal = cart.reduce((sum, line) => sum + line.price * line.quantity, 0);
  const isTableOrder = Boolean(tableSession?.table?.id);
  const orderTotal = subtotal + (subtotal && !isTableOrder ? deliveryFee : 0);

  useEffect(() => {
    const qrToken = new URLSearchParams(window.location.search).get("table");
    if (!qrToken) return undefined;
    let active = true;
    const previousSession = getTableSession();
    api(`/tables/resolve/${encodeURIComponent(qrToken)}`)
      .then((result) => {
        if (!active) return;
        if (!previousSession || previousSession.table?.id !== result.table.id) setCart([]);
        const session = { ...result, qrToken };
        saveTableSession(session);
        setTableSession(session);
        setNotice(`Welcome to ${result.table.tableNumber}. You're ordering right at your table.`);
      })
      .catch((error) => {
        if (active) {
          setTableSession(null);
          sessionStorage.removeItem("ss_table_session");
          setNotice(error.message);
        }
      })
      .finally(() => { if (active) setTableLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (screen !== "admin" || !adminData?.tables) return undefined;
    let active = true;
    Promise.all(adminData.tables.map(async (table) => [
      table._id,
      await QRCode.toDataURL(`${window.location.origin}/?table=${table.qrToken}`, { width: 220, margin: 1 }),
    ])).then((entries) => { if (active) setTableQrImages(Object.fromEntries(entries)); })
      .catch((error) => { if (active) announce(`Could not create table QR images: ${error.message}`); });
    return () => { active = false; };
  }, [screen, adminData?.tables]);

  useEffect(() => {
    if (screen !== "kitchen") return undefined;
    let active = true;
    const refresh = async () => {
      try {
        const { orders: incoming } = await api("/kitchen/orders");
        if (!active) return;
        const nextIds = new Set(incoming.map((order) => order._id));
        if (kitchenPollReady.current && kitchenSound && incoming.some((order) => !kitchenOrderIds.current.has(order._id))) {
          playKitchenSound();
        }
        kitchenOrderIds.current = nextIds;
        kitchenPollReady.current = true;
        setKitchenOrders(incoming);
      } catch (error) {
        if (active) announce(error.message);
      }
    };
    refresh();
    const interval = window.setInterval(refresh, 10000);
    return () => { active = false; window.clearInterval(interval); };
  }, [screen, kitchenSound]);

  useEffect(() => {
    if (!orderDone || !isTableOrder) return undefined;
    const refresh = async () => {
      try {
        const { order } = await api(`/table-orders/${orderDone._id}`);
        setOrderDone(order);
      } catch (error) { announce(error.message); }
    };
    const interval = window.setInterval(refresh, 10000);
    return () => window.clearInterval(interval);
  }, [orderDone?._id, isTableOrder]);

  function playKitchenSound() {
    try {
      const context = kitchenAudio.current;
      if (!context || context.state !== "running") return;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = 880;
      gain.gain.setValueAtTime(0.18, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.45);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start();
      oscillator.stop(context.currentTime + 0.45);
    } catch (error) {
      announce(`Could not play the kitchen notification: ${error.message}`);
    }
  }

  function setQuantity(item, delta) {
    setCart((current) => {
      const exists = current.find((line) => line._id === item._id);
      if (!exists && delta > 0) return [...current, { ...item, quantity: 1 }];
      return current.map((line) => line._id === item._id
        ? { ...line, quantity: line.quantity + delta }
        : line).filter((line) => line.quantity > 0);
    });
  }

  function announce(message) {
    setNotice(message);
  }

  async function submitAuth(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const endpoint = authMode === "register" ? "/auth/register" : "/auth/login";
      const result = await api(endpoint, { method: "POST", body: JSON.stringify(authForm) });
      setUser(result.user);
      saveSession(result.token, result.user);
      setAuthForm({ name: "", email: "", password: "" });
      if (adminLoginRequested) {
        setAdminLoginRequested(false);
        setModal("");
        if (result.user.role === "admin") {
          await showAdmin();
          announce("Welcome to the admin dashboard.");
        } else {
          announce("This account does not have admin access.");
        }
      } else {
        setModal("");
        announce(`Welcome${result.user.name ? `, ${result.user.name.split(" ")[0]}` : ""}.`);
      }
    } catch (error) {
      announce(error.message);
    } finally {
      setBusy(false);
    }
  }

  function openAdminFromFooter() {
    if (user?.role === "admin") {
      showAdmin();
      return;
    }
    setAdminLoginRequested(true);
    setAuthMode("login");
    setModal("auth");
  }

  function signOut() {
    clearSession();
    setUser(null);
    setScreen("home");
    announce("You have been signed out.");
  }

  async function showOrders() {
    if (!user && !isTableOrder) { setAuthMode("login"); setModal("auth"); return; }
    setBusy(true);
    setScreen(isTableOrder ? "table-orders" : "orders");
    try {
      const result = await api(isTableOrder ? "/table-orders" : "/orders/mine");
      setOrders(result.orders || []);
    } catch (error) {
      announce(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function showAdmin() {
    setBusy(true);
    setScreen("admin");
    try {
      const [dashboard, orderResult, menuResult, customerResult, categoryResult, tableResult] = await Promise.all([
        api("/admin/dashboard"), api("/admin/orders"), api("/menu"), api("/admin/customers"), api("/admin/categories"), api("/admin/tables"),
      ]);
      setAdminData({ ...dashboard, orders: orderResult.orders, items: menuResult.items, customers: customerResult.customers, categories: categoryResult.categories, tables: tableResult.tables });
    } catch (error) {
      setScreen("home");
      announce(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function saveFood(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await api(editingFood ? `/admin/menu/${editingFood}` : "/admin/menu", {
        method: editingFood ? "PATCH" : "POST",
        body: JSON.stringify({ ...foodForm, price: Number(foodForm.price), rating: 4.8, image: foodForm.image || imageFallback, isAvailable: true }),
      });
      const result = await api("/menu");
      setItems(result.items);
      setAdminData((current) => current && ({ ...current, items: result.items }));
      setEditingFood(null);
      setFoodForm({ name: "", category: "Indian", description: "", price: "", image: "" });
      announce(editingFood ? "Menu item updated." : "Menu item added.");
    } catch (error) {
      announce(error.message);
    } finally {
      setBusy(false);
    }
  }

  function startEditingFood(food) {
    setEditingFood(food._id);
    setFoodForm({ name: food.name, category: food.category, description: food.description, price: String(food.price), image: food.image || "" });
    document.getElementById("admin-menu-form")?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  async function uploadFoodImage(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploadingImage(true);
    try {
      const form = new FormData();
      form.append("image", file);
      const result = await api("/admin/upload", { method: "POST", body: form });
      setFoodForm((current) => ({ ...current, image: result.image }));
      announce("Image uploaded.");
    } catch (error) {
      announce(error.message);
    } finally {
      setUploadingImage(false);
      event.target.value = "";
    }
  }

  async function saveCategory(event) {
    event.preventDefault();
    try {
      await api("/admin/categories", { method: "POST", body: JSON.stringify({ name: categoryName }) });
      const result = await api("/admin/categories");
      setAdminData((current) => current && ({ ...current, categories: result.categories }));
      setCategoryList(["All", ...result.categories.map((category) => category.name)]);
      setCategoryName("");
      announce("Category added.");
    } catch (error) { announce(error.message); }
  }

  async function removeCategory(id) {
    try {
      await api(`/admin/categories/${id}`, { method: "DELETE" });
      const result = await api("/admin/categories");
      setAdminData((current) => current && ({ ...current, categories: result.categories }));
      setCategoryList(["All", ...result.categories.map((category) => category.name)]);
      announce("Category removed.");
    } catch (error) { announce(error.message); }
  }

  async function removeFood(id) {
    try {
      await api(`/admin/menu/${id}`, { method: "DELETE" });
      const result = await api("/menu");
      setItems(result.items);
      setAdminData((current) => current && ({ ...current, items: result.items }));
      announce("Menu item removed.");
    } catch (error) { announce(error.message); }
  }

  async function updateOrder(id, status) {
    try {
      await api(`/admin/orders/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) });
      const result = await api("/admin/orders");
      setAdminData((current) => current && ({ ...current, orders: result.orders }));
      announce(`Order marked ${status.toLowerCase()}.`);
    } catch (error) { announce(error.message); }
  }

  async function showKitchen() {
    setScreen("kitchen");
    kitchenPollReady.current = false;
    try {
      const result = await api("/kitchen/orders");
      setKitchenOrders(result.orders || []);
      kitchenOrderIds.current = new Set((result.orders || []).map((order) => order._id));
      kitchenPollReady.current = true;
    } catch (error) {
      setScreen("home");
      announce(error.message);
    }
  }

  async function updateKitchenOrder(id, status) {
    try {
      await api(`/kitchen/orders/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) });
      const result = await api("/kitchen/orders");
      setKitchenOrders(result.orders || []);
      announce(`Table order marked ${status.toLowerCase()}.`);
    } catch (error) { announce(error.message); }
  }

  async function refreshTables() {
    const result = await api("/admin/tables");
    setAdminData((current) => current && ({ ...current, tables: result.tables }));
  }

  async function createTable() {
    try {
      await api("/admin/tables", { method: "POST" });
      await refreshTables();
      announce("New table and unique QR code created.");
    } catch (error) { announce(error.message); }
  }

  async function updateTable(id, changes) {
    try {
      await api(`/admin/tables/${id}`, { method: "PATCH", body: JSON.stringify(changes) });
      await refreshTables();
      announce("Table details updated.");
    } catch (error) { announce(error.message); }
  }

  async function openTableHistory(table) {
    try {
      const result = await api(`/admin/tables/${table._id}/orders`);
      setTableHistory(result);
    } catch (error) { announce(error.message); }
  }

  async function openCustomerDetails(customer) {
    try {
      const result = await api(`/admin/customers/${customer._id}`);
      setCustomerDetails(result);
    } catch (error) { announce(error.message); }
  }

  function tableQrUrl(table) {
    return `${window.location.origin}/?table=${encodeURIComponent(table.qrToken)}`;
  }

  async function downloadTableQr(table) {
    try {
      const data = await QRCode.toDataURL(tableQrUrl(table), { width: 900, margin: 2 });
      const link = document.createElement("a");
      link.href = data;
      link.download = `${table.tableNumber}-qr.png`;
      link.click();
    } catch (error) { announce(`Could not download QR: ${error.message}`); }
  }

  async function printTableQr(table) {
    try {
      const data = await QRCode.toDataURL(tableQrUrl(table), { width: 900, margin: 2 });
      const printWindow = window.open("", "_blank", "width=500,height=600");
      if (!printWindow) throw new Error("Allow pop-ups to print a table QR code.");
      printWindow.document.write(`<html><head><title>${table.tableNumber} QR code</title><style>body{font-family:Arial,sans-serif;display:grid;place-items:center;min-height:90vh}main{text-align:center}img{width:280px}h1{font-size:30px}</style></head><body><main><h1>${table.tableNumber}</h1><img src="${data}" alt="QR code for ${table.tableNumber}"><p>Scan to order at your table</p></main><script>window.onload=()=>window.print();</script></body></html>`);
      printWindow.document.close();
    } catch (error) { announce(`Could not print QR: ${error.message}`); }
  }

  async function downloadAllQrPdf() {
    if (!adminData?.tables?.length) return announce("Add a table before downloading QR codes.");
    try {
      const { jsPDF } = await import("jspdf");
      const pdf = new jsPDF({ unit: "mm", format: "a4" });
      for (let index = 0; index < adminData.tables.length; index += 1) {
        if (index && index % 6 === 0) pdf.addPage();
        const table = adminData.tables[index];
        const position = index % 6;
        const column = position % 2;
        const row = Math.floor(position / 2);
        const x = 10 + column * 96;
        const y = 10 + row * 92;
        const data = await QRCode.toDataURL(tableQrUrl(table), { width: 360, margin: 1 });
        pdf.setFontSize(18);
        pdf.text(table.tableNumber, x + 34, y + 9, { align: "center" });
        pdf.addImage(data, "PNG", x + 9, y + 13, 50, 50);
        pdf.setFontSize(9);
        pdf.text("Scan to order at your table", x + 34, y + 69, { align: "center" });
      }
      pdf.save("saffron-stone-table-qr-codes.pdf");
    } catch (error) { announce(`Could not create QR PDF: ${error.message}`); }
  }

  async function loadRazorpay() {
    if (window.Razorpay) return true;
    return new Promise((resolve) => {
      const script = document.createElement("script");
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.onload = () => resolve(true);
      script.onerror = () => resolve(false);
      document.body.appendChild(script);
    });
  }

  async function placeOrder(event) {
    event.preventDefault();
    if (!cart.length) return;
    setBusy(true);
    try {
      if (checkout.paymentMethod === "razorpay") {
        const loaded = await loadRazorpay();
        if (!loaded) throw new Error("Payment checkout could not be loaded. Please try again or choose Cash on Delivery.");
      }
      const result = await api(isTableOrder ? "/table-orders" : "/orders", {
        method: "POST",
        body: JSON.stringify(isTableOrder ? {
          customer: { name: checkout.name, mobile: checkout.mobile },
          specialInstructions: checkout.specialInstructions || "",
          items: cart.map(({ _id, quantity }) => ({ food: _id, quantity })),
          paymentMethod: checkout.paymentMethod,
        } : {
          customer: { name: checkout.name, mobile: checkout.mobile, email: checkout.email },
          address: checkout.address,
          items: cart.map(({ _id, quantity }) => ({ food: _id, quantity })),
          paymentMethod: checkout.paymentMethod,
        }),
      });
      if (checkout.paymentMethod === "razorpay") {
        const options = {
          key: result.payment.keyId,
          amount: result.payment.amount,
          currency: result.payment.currency,
          name: "Saffron & Stone",
          description: "Your freshly prepared meal",
          order_id: result.payment.razorpayOrderId,
          prefill: { name: checkout.name, email: checkout.email, contact: checkout.mobile },
          theme: { color: "#52634b" },
          handler: async (response) => {
            try {
              const verified = await api(`${isTableOrder ? "/table-orders" : "/orders"}/${result.order._id}/verify-payment`, {
                method: "POST",
                body: JSON.stringify(response),
              });
              setOrderDone(verified.order);
              setCart([]);
              setModal("");
              announce("Payment verified. Your order is confirmed.");
            } catch (error) {
              announce(`Payment verification failed: ${error.message} Contact the restaurant with order ${result.order._id}.`);
            }
          },
          modal: { ondismiss: () => announce("Payment was not completed. Your order remains unpaid.") },
        };
        new window.Razorpay(options).open();
      } else {
        setOrderDone(result.order);
        setCart([]);
        setModal("");
        announce("Order received. We will confirm it shortly.");
      }
    } catch (error) {
      announce(error.message);
    } finally {
      setBusy(false);
    }
  }

  function goHome(section = "home") {
    setScreen("home");
    setMobileNav(false);
    if (section !== "home") document.getElementById(section)?.scrollIntoView({ behavior: "smooth" });
    else window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <div className="min-h-screen bg-cream">
      <div className="bg-ink text-white">
        <div className="page-shell flex min-h-9 items-center justify-between gap-3 text-[11px] tracking-wide">
          <span className="flex items-center gap-2"><Sparkles size={13} className="text-saffron" /> Fresh from our kitchen, delivered with care</span>
          <span className="hidden items-center gap-1 sm:flex"><MapPin size={12} /> Delivering across the city <ChevronDown size={12} /></span>
        </div>
      </div>
      {screen !== "admin" && <header className="sticky top-0 z-30 border-b border-black/[.06] bg-cream/95 backdrop-blur-md">
        <div className="page-shell flex h-[76px] items-center justify-between gap-5">
          <button onClick={() => goHome()} className="flex shrink-0 items-center gap-3 text-left" aria-label="Saffron and Stone home">
            <span className="grid h-10 w-10 place-items-center rounded-full bg-olive text-white"><span className="serif text-xl">S</span></span>
            <span><span className="serif block text-[17px] font-semibold leading-5">Saffron <span className="text-olive">&</span> Stone</span><span className="text-[9px] uppercase tracking-[.2em] text-stone-500">Kitchen · Bar · Table</span></span>
          </button>
          <nav className={`${mobileNav ? "absolute left-0 right-0 top-[75px] flex border-b border-black/10 bg-cream p-5 shadow-lg" : "hidden"} z-30 flex-col gap-5 md:static md:flex md:flex-row md:items-center md:border-0 md:bg-transparent md:p-0 md:shadow-none`}>
            <button onClick={() => goHome()} className="nav-link">Home</button>
            <button onClick={() => goHome("menu")} className="nav-link">Menu</button>
            <button onClick={() => goHome("story")} className="nav-link">Our story</button>
            <button onClick={() => goHome("contact")} className="nav-link">Contact</button>
            <button onClick={showOrders} className="nav-link">My orders</button>
            {user?.role === "admin" && <button onClick={showAdmin} className="nav-link">Admin dashboard</button>}
            {(user?.role === "admin" || user?.role === "kitchen") && <button onClick={showKitchen} className="nav-link">Kitchen display</button>}
          </nav>
          <div className="flex shrink-0 items-center gap-2">
            <button onClick={() => { setAuthMode("login"); setModal("auth"); }} className="hidden rounded-full px-3 py-2 text-sm font-medium hover:bg-black/5 sm:block">
              {user ? `Hi, ${user.name.split(" ")[0]}` : "Sign in"}
            </button>
            {user?.role === "admin" && <button onClick={showAdmin} className="hidden rounded-full px-3 py-2 text-xs font-semibold text-olive hover:bg-olive/10 sm:block">Admin</button>}
            {(user?.role === "admin" || user?.role === "kitchen") && <button onClick={showKitchen} className="hidden rounded-full px-3 py-2 text-xs font-semibold text-olive hover:bg-olive/10 sm:block">Kitchen</button>}
            <button onClick={() => setModal("cart")} className="relative grid h-10 w-10 place-items-center rounded-full border border-black/10 hover:bg-white" aria-label={`Open cart, ${cartCount} items`}>
              <ShoppingBag size={18} />
              {cartCount > 0 && <span className="absolute -right-1 -top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-olive px-1 text-[10px] font-bold text-white">{cartCount}</span>}
            </button>
            <button onClick={() => setMobileNav((value) => !value)} className="grid h-10 w-10 place-items-center rounded-full md:hidden" aria-label="Toggle navigation"><MenuIcon size={20} /></button>
          </div>
        </div>
      </header>}

      <main>
        {tableLoading && <div className="bg-[#f4ead8] px-4 py-3 text-center text-xs text-stone-700"><LoaderCircle size={14} className="mr-2 inline animate-spin" />Verifying this table's QR code…</div>}
        {!tableLoading && isTableOrder && <div className="bg-[#e9eddf] px-4 py-3 text-center text-xs font-semibold text-olive"><UtensilsCrossed size={14} className="mr-2 inline" />Ordering at {tableSession.table.tableNumber} · Your order will be sent directly to this table.</div>}
        {screen === "home" && <>
          <section className="page-shell grid min-h-[550px] items-center gap-8 pb-12 pt-10 md:grid-cols-[.95fr_1.05fr] md:pb-16 md:pt-14">
            <div className="fade-up relative z-10 py-5 md:py-12">
              <p className="section-label mb-5 flex items-center gap-2"><span className="h-px w-8 bg-saffron" /> GOOD FOOD. GOOD MOOD.</p>
              <h1 className="serif max-w-[570px] text-[clamp(3.2rem,7vw,5.9rem)] leading-[.99] tracking-[-.045em]">A little more <em className="font-medium text-olive">delight</em> in every day.</h1>
              <p className="mt-6 max-w-[430px] text-[15px] leading-7 text-stone-600">Thoughtfully sourced, lovingly made, and brought right to your door. Your table is waiting.</p>
              <div className="mt-8 flex flex-wrap items-center gap-4">
                <button onClick={() => goHome("menu")} className="group flex items-center gap-3 rounded-full bg-olive px-6 py-3.5 text-sm font-semibold text-white transition hover:bg-[#40513a]">Explore the menu <ArrowRight size={17} className="transition group-hover:translate-x-1" /></button>
                <span className="flex items-center gap-2 text-xs text-stone-500"><Clock3 size={15} /> 30–40 min delivery</span>
              </div>
              <div className="mt-11 flex items-center gap-3">
                <div className="flex -space-x-2">{["photo-1534528741775-53994a69daeb", "photo-1500648767791-00dcc994a43e", "photo-1531123897727-8f129e1688ce"].map((id) => <img key={id} src={`https://images.unsplash.com/${id}?auto=format&fit=crop&w=80&h=80&q=75`} className="h-8 w-8 rounded-full border-2 border-cream object-cover" alt="" />)}</div>
                <div><div className="flex items-center gap-1 text-xs font-bold"><Star size={12} fill="#d99b42" className="text-saffron" /> 4.9 <span className="font-normal text-stone-500">from 2,400+ happy guests</span></div></div>
              </div>
            </div>
            <div className="relative mx-auto w-full max-w-[570px]">
              <div className="absolute -right-2 top-1/2 h-[78%] w-[82%] -translate-y-1/2 rounded-[48%] bg-[#e7e8d9]" />
              <img src="https://images.unsplash.com/photo-1547592180-85f173990554?auto=format&fit=crop&w=1100&q=90" className="relative z-10 aspect-[1.13/1] w-full rounded-[46%_46%_43%_43%] object-cover object-center shadow-[0_30px_75px_rgba(47,54,39,.2)]" alt="Freshly prepared colorful restaurant meal" />
              <div className="absolute -bottom-4 left-0 z-20 flex items-center gap-3 rounded-2xl bg-white px-4 py-3 shadow-xl sm:left-[-18px]">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#f7efe0] text-saffron"><Leaf size={19} /></span>
                <span><b className="block text-xs">Made with intention</b><small className="text-[10px] text-stone-500">Local ingredients, always</small></span>
              </div>
              <div className="absolute -right-3 top-7 z-20 hidden -rotate-6 rounded-full bg-[#dd9f49] px-4 py-2 text-[10px] font-bold uppercase tracking-wider text-white shadow-md sm:block">Good things, made fresh</div>
            </div>
          </section>

          <section className="border-y border-black/[.06] bg-white/65 py-7">
            <div className="page-shell grid grid-cols-2 gap-5 text-center sm:grid-cols-4">
              {[["01", "Thoughtfully sourced"], ["02", "Made fresh to order"], ["03", "Delivered with care"], ["04", "Always worth sharing"]].map(([number, label]) => <div key={number} className="flex items-center justify-center gap-3"><span className="serif text-xl text-saffron">{number}</span><span className="text-left text-[11px] font-semibold text-stone-600 sm:text-xs">{label}</span></div>)}
            </div>
          </section>

          <section id="menu" className="page-shell scroll-mt-24 py-16 md:py-24">
            <div className="flex flex-col justify-between gap-5 md:flex-row md:items-end">
              <div><p className="section-label mb-3">A SEAT AT OUR TABLE</p><h2 className="serif text-4xl tracking-[-.03em] sm:text-5xl">The good stuff.</h2><p className="mt-3 text-sm text-stone-500">A few favourites, made fresh and ready for your table.</p></div>
              <div className="flex w-full items-center gap-2 rounded-full border border-black/10 bg-white px-4 py-2.5 md:w-[270px]">
                <Search size={16} className="shrink-0 text-stone-400" />
                <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find something delicious…" className="w-full bg-transparent text-xs outline-none placeholder:text-stone-400" aria-label="Search menu" />
                <SlidersHorizontal size={15} className="shrink-0 text-stone-400" />
              </div>
            </div>
            <div className="mt-8 flex gap-2 overflow-x-auto pb-2">
              {categoryList.map((category) => <button key={category} onClick={() => setActiveCategory(category)} className={`shrink-0 rounded-full border px-4 py-2 text-xs font-semibold transition ${activeCategory === category ? "border-olive bg-olive text-white" : "border-black/10 bg-white text-stone-600 hover:border-olive/40"}`}>{category}</button>)}
            </div>
            {visibleItems.length ? <div className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {visibleItems.map((item) => {
                const quantity = cart.find((line) => line._id === item._id)?.quantity || 0;
                return <article key={item._id} className="menu-card overflow-hidden rounded-[20px] border border-black/[.055] bg-white">
                  <div className="relative">
                    <img src={item.image || imageFallback} onError={(event) => { event.currentTarget.src = imageFallback; }} alt={item.name} className="h-[210px] w-full object-cover" loading="lazy" />
                    {item.tag && <span className="absolute left-3 top-3 rounded-full bg-white/95 px-2.5 py-1 text-[9px] font-bold tracking-wider text-olive">{item.tag}</span>}
                    <span className="absolute bottom-3 right-3 flex items-center gap-1 rounded-full bg-white/95 px-2 py-1 text-[10px] font-bold"><Star size={11} fill="#d99b42" className="text-saffron" /> {item.rating || "4.8"}</span>
                  </div>
                  <div className="p-4">
                    <div className="mb-1 flex items-start justify-between gap-2"><h3 className="serif text-[19px] font-semibold leading-tight">{item.name}</h3><span className="shrink-0 text-sm font-bold">{formatPrice(item.price)}</span></div>
                    <p className="min-h-[36px] text-[11px] leading-[18px] text-stone-500">{item.description}</p>
                    <div className="mt-4 flex items-center justify-between border-t border-black/[.06] pt-3">
                      <span className="text-[10px] font-medium text-stone-400">{item.category}</span>
                      {quantity ? <div className="flex items-center gap-3 rounded-full bg-olive px-2 py-1 text-white"><button onClick={() => setQuantity(item, -1)} aria-label={`Remove one ${item.name}`}><Minus size={13} /></button><span className="min-w-3 text-center text-xs font-bold">{quantity}</span><button onClick={() => setQuantity(item, 1)} aria-label={`Add one ${item.name}`}><Plus size={13} /></button></div> : <button onClick={() => setQuantity(item, 1)} className="flex items-center gap-1 rounded-full border border-olive/25 px-3 py-1.5 text-[10px] font-bold text-olive transition hover:bg-olive hover:text-white">Add <Plus size={12} /></button>}
                    </div>
                  </div>
                </article>;
              })}
            </div> : <div className="mt-10 rounded-2xl bg-white p-10 text-center text-sm text-stone-500">Nothing on the menu matches that search. Try another dish.</div>}
            <div className="mt-12 flex items-center justify-center gap-2 text-[11px] text-stone-400"><span className="h-px w-10 bg-stone-200" /> A GOOD MEAL IS ALWAYS A GOOD IDEA <span className="h-px w-10 bg-stone-200" /></div>
          </section>

          <section id="story" className="scroll-mt-24 bg-[#e9eadf] py-16 md:py-20">
            <div className="page-shell grid items-center gap-10 md:grid-cols-2">
              <div className="relative mx-auto w-full max-w-[470px]">
                <img src="https://images.unsplash.com/photo-1559339352-11d035aa65de?auto=format&fit=crop&w=1000&q=85" className="aspect-[1.16/1] w-full rounded-[28px] object-cover" alt="Warm restaurant dining room" loading="lazy" />
                <span className="absolute -bottom-5 -right-3 rounded-2xl bg-white px-4 py-3 shadow-lg"><span className="serif text-2xl">Since '18</span><small className="ml-2 text-[10px] text-stone-500">Cooking with heart</small></span>
              </div>
              <div className="max-w-[470px] md:pl-8">
                <p className="section-label mb-4">A LITTLE ABOUT US</p><h2 className="serif text-4xl leading-tight tracking-[-.03em] sm:text-5xl">Good food brings us <em className="text-olive">closer.</em></h2>
                <p className="mt-5 text-sm leading-7 text-stone-600">We started with one simple idea: make the kind of food you want to pass around the table. Seasonal ingredients, familiar flavours, and a little something unexpected — made with care, every single day.</p>
                <button onClick={() => goHome("contact")} className="mt-7 flex items-center gap-2 text-xs font-bold text-olive">Come say hello <ArrowUpRight size={15} /></button>
              </div>
            </div>
          </section>
          <section id="contact" className="page-shell scroll-mt-24 py-14">
            <div className="flex flex-col justify-between gap-5 rounded-[24px] bg-ink px-7 py-8 text-white sm:flex-row sm:items-center sm:px-10">
              <div><p className="mb-2 text-[10px] font-bold uppercase tracking-[.18em] text-saffron">WE'RE JUST AROUND THE CORNER</p><h2 className="serif text-3xl">Something good is cooking.</h2><p className="mt-2 text-xs text-white/60">Open daily · 11:00 am – 11:00 pm · hello@saffronandstone.com</p></div>
              <a href="mailto:hello@saffronandstone.com" className="flex w-fit items-center gap-2 rounded-full bg-white px-5 py-3 text-xs font-bold text-ink">Get in touch <ArrowRight size={15} /></a>
            </div>
          </section>
        </>}

        {(screen === "orders" || screen === "table-orders") && <section className="page-shell min-h-[70vh] py-12">
          <button onClick={() => goHome()} className="mb-7 flex items-center gap-1 text-xs font-semibold text-stone-500"><ChevronLeft size={15} /> Back to menu</button>
          <p className="section-label mb-2">{screen === "table-orders" ? `TABLE ${tableSession?.table?.tableNumber || ""}` : "YOUR TABLE, YOUR WAY"}</p><h1 className="serif text-4xl">{screen === "table-orders" ? "Orders at this table" : "Your orders"}</h1>
          {busy ? <Loading /> : orders.length ? <div className="mt-7 grid gap-4 md:grid-cols-2">{orders.map((order) => <OrderCard key={order._id} order={order} />)}</div> : <div className="mt-8 rounded-3xl bg-white p-10 text-center"><ShoppingBag className="mx-auto text-olive" /><h3 className="serif mt-3 text-2xl">No orders just yet</h3><p className="mt-2 text-sm text-stone-500">Your next favourite meal is only a few clicks away.</p><button onClick={() => goHome("menu")} className="mt-5 rounded-full bg-olive px-5 py-3 text-xs font-bold text-white">Browse the menu</button></div>}
        </section>}

        {screen === "kitchen" && <section className="page-shell min-h-[75vh] py-10">
          <div className="flex flex-wrap items-end justify-between gap-4"><div><p className="section-label mb-2">LIVE ORDER LINE</p><h1 className="serif text-4xl">Kitchen display</h1><p className="mt-2 text-xs text-stone-500">Incoming table orders refresh automatically every 10 seconds.</p></div><div className="flex gap-2"><button onClick={() => { try { const AudioContextClass = window.AudioContext || window.webkitAudioContext; if (!AudioContextClass) throw new Error("Audio notifications are not supported in this browser."); kitchenAudio.current = new AudioContextClass(); kitchenAudio.current.resume(); setKitchenSound(true); playKitchenSound(); } catch (error) { announce(error.message); } }} className="flex items-center gap-2 rounded-full border border-black/10 bg-white px-4 py-2.5 text-xs font-semibold">{kitchenSound ? <Volume2 size={15} /> : <VolumeX size={15} />}{kitchenSound ? "Sound on" : "Enable sound"}</button><button onClick={signOut} className="rounded-full border border-black/10 px-4 py-2.5 text-xs font-semibold">Sign out</button></div></div>
          {kitchenOrders.length ? <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{kitchenOrders.map((order) => <KitchenOrderCard key={order._id} order={order} onStatus={updateKitchenOrder} />)}</div> : <div className="mt-8 rounded-3xl bg-white p-12 text-center"><UtensilsCrossed className="mx-auto text-olive" /><h2 className="serif mt-3 text-2xl">All caught up.</h2><p className="mt-2 text-xs text-stone-500">New table orders will show up here.</p></div>}
        </section>}

        {screen === "admin" && <section className="admin-layout min-h-screen bg-[#f3f5fa] md:grid md:grid-cols-[220px_minmax(0,1fr)]">
          <aside className={`${adminSidebarOpen ? "fixed inset-y-0 left-0 z-50 flex" : "hidden"} admin-sidebar w-[220px] flex-col bg-[#1f2227] text-white md:sticky md:top-0 md:flex md:h-screen`}>
            <div className="flex h-[92px] items-center gap-3 border-b border-white/10 px-5"><span className="grid h-11 w-11 place-items-center rounded-xl bg-[#ff7800]"><UtensilsCrossed size={23} /></span><span><b className="serif block text-[17px] leading-5">Saffron & Stone</b><small className="text-[9px] uppercase tracking-[.18em] text-white/55">Hotel & Restaurant</small></span><button onClick={() => setAdminSidebarOpen(false)} className="ml-auto rounded-lg p-2 text-white/60 md:hidden" aria-label="Close admin menu"><X size={18} /></button></div>
            <nav className="flex-1 space-y-1 px-3 py-5">
              {[
                ["dashboard", LayoutDashboard, "Dashboard"],
                ["orders", ShoppingBag, "Orders"],
                ["tables", CalendarDays, "Table Booking"],
                ["menu", UtensilsCrossed, "Menu Management"],
                ["customers", Users, "Customers"],
                ["analytics", BarChart3, "Analytics"],
                ["settings", Settings, "Settings"],
              ].map(([section, Icon, label]) => {
                const active = adminSection === section;
                return <button key={section} onClick={() => { setAdminSection(section); setAdminSidebarOpen(false); }} className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[12px] font-medium transition ${active ? "bg-[#ff7800] text-white shadow-md shadow-orange-900/20" : "text-white/65 hover:bg-white/10 hover:text-white"}`}><Icon size={16} />{label}{section === "orders" && adminData?.orders?.filter((order) => order.status === "Pending").length > 0 && <span className="ml-auto rounded-full bg-[#ff7800] px-1.5 py-0.5 text-[9px] text-white">{adminData.orders.filter((order) => order.status === "Pending").length}</span>}</button>;
              })}
            </nav>
            <div className="border-t border-white/10 p-3"><button onClick={signOut} className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-[12px] text-white/65 hover:bg-white/10 hover:text-white"><LogOut size={16} /> Logout</button></div>
          </aside>
          {adminSidebarOpen && <button className="fixed inset-0 z-40 bg-black/40 md:hidden" onClick={() => setAdminSidebarOpen(false)} aria-label="Close menu overlay" />}
          <div className="min-w-0">
            <div className="sticky top-0 z-30 flex h-[62px] items-center justify-between border-b border-black/[.06] bg-white px-4 shadow-sm sm:px-7">
              <div className="flex items-center gap-3"><button onClick={() => setAdminSidebarOpen(true)} className="rounded-lg p-2 text-stone-600 hover:bg-stone-100 md:hidden" aria-label="Open admin menu"><MenuIcon size={20} /></button><h1 className="text-[16px] font-bold text-slate-800">{({ dashboard: "Admin Dashboard", orders: "Orders", tables: "Table Booking", menu: "Menu Management", customers: "Customers", analytics: "Analytics", settings: "Settings" })[adminSection]}</h1></div>
              <div className="flex items-center gap-3"><button onClick={() => setAdminSection("orders")} className="relative rounded-full p-2 text-stone-500 hover:bg-stone-100" aria-label="View pending orders"><Bell size={18} />{adminData?.orders?.some((order) => order.status === "Pending") && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-red-500 ring-2 ring-white" />}</button><span className="hidden h-7 w-px bg-stone-200 sm:block" /><span className="grid h-8 w-8 place-items-center rounded-full bg-[#9a5b21] text-xs font-bold text-white">{user?.name?.[0]?.toUpperCase() || "A"}</span><span className="hidden text-[11px] font-semibold text-slate-700 sm:block">{user?.name || "Admin"}<small className="ml-1 text-slate-400">⌄</small></span></div>
            </div>
            <div className="p-4 sm:p-6 lg:p-7">
              {busy && !adminData ? <Loading /> : adminData && <>
            {adminSection === "tables" && <div className="mb-5 flex flex-wrap items-center justify-between gap-3"><div><p className="section-label">DINING ROOM</p><h2 className="mt-1 text-lg font-bold text-slate-800">Table management</h2></div><div className="flex gap-2"><button onClick={downloadAllQrPdf} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600"><Download size={14} /> All QR codes PDF</button><button onClick={createTable} className="rounded-lg bg-[#ff7800] px-4 py-2 text-xs font-semibold text-white">+ Add table</button></div></div>}
            {adminSection === "tables" ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{adminData.tables?.map((table) => <article key={table._id} className="rounded-xl border border-slate-100 bg-white p-5 shadow-sm">
              <div className="flex items-start justify-between gap-2"><div><p className="section-label">DINING TABLE</p><h2 className="serif mt-1 text-2xl">{table.tableNumber}</h2></div><span className={`rounded-full px-2.5 py-1 text-[9px] font-bold ${table.isActive ? "bg-[#e8eddf] text-olive" : "bg-stone-100 text-stone-500"}`}>{table.isActive ? "ACTIVE" : "INACTIVE"}</span></div>
              <div className="mt-4 flex min-h-[190px] items-center justify-center rounded-xl bg-[#faf9f5]">{tableQrImages[table._id] ? <img src={tableQrImages[table._id]} alt={`QR code for ${table.tableNumber}`} className="h-44 w-44" /> : <LoaderCircle size={20} className="animate-spin text-olive" />}</div>
              <p className="mt-3 text-center text-[10px] text-stone-500">Table state: <b className={table.status === "Occupied" ? "text-saffron" : "text-olive"}>{table.status}</b></p>
              <div className="mt-3 flex flex-wrap justify-center gap-2"><button onClick={() => downloadTableQr(table)} className="flex items-center gap-1 rounded-full border border-black/10 px-3 py-2 text-[10px] font-semibold"><Download size={12} /> Download</button><button onClick={() => printTableQr(table)} className="flex items-center gap-1 rounded-full border border-black/10 px-3 py-2 text-[10px] font-semibold"><Printer size={12} /> Print</button><button onClick={() => openTableHistory(table)} className="rounded-full border border-black/10 px-3 py-2 text-[10px] font-semibold">Order history</button></div>
              <div className="mt-4 grid grid-cols-[1fr_auto] gap-2"><input value={tableNumbers[table._id] ?? table.tableNumber} onChange={(event) => setTableNumbers({ ...tableNumbers, [table._id]: event.target.value.toUpperCase() })} className="form-field py-2 text-xs" aria-label={`Table number for ${table.tableNumber}`} /><button onClick={() => updateTable(table._id, { tableNumber: tableNumbers[table._id] ?? table.tableNumber })} className="rounded-xl bg-olive px-3 text-[10px] font-bold text-white">Save</button></div>
              <div className="mt-3 flex justify-between gap-2"><button onClick={() => updateTable(table._id, { isActive: !table.isActive })} className="text-[10px] font-semibold text-olive">{table.isActive ? "Deactivate QR" : "Activate QR"}</button><button onClick={() => updateTable(table._id, { status: table.status === "Occupied" ? "Available" : "Occupied" })} className="text-[10px] font-semibold text-stone-500">Mark {table.status === "Occupied" ? "available" : "occupied"}</button></div>
            </article>)}</div> : adminSection === "dashboard" ? <AdminDashboardHome
              adminData={adminData}
              adminName={user?.name}
              onSection={setAdminSection}
              onRefresh={showAdmin}
              onUpdateOrder={updateOrder}
              reportPeriod={reportPeriod}
              setReportPeriod={setReportPeriod}
            /> : <>
            <div className="mb-5 flex items-center justify-between"><div><p className="section-label">RESTAURANT OPERATIONS</p><h2 className="mt-1 text-lg font-bold text-slate-800">{adminSection === "menu" ? "Menu & categories" : adminSection === "customers" ? "Customer directory" : adminSection === "analytics" ? "Sales reports" : adminSection === "settings" ? "Restaurant settings" : "Order management"}</h2></div><button onClick={showAdmin} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600">Refresh data</button></div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[["Total orders", adminData.orders?.length || 0, "All recorded orders"], ["Table bookings", adminData.orders?.filter((order) => order.tableNumber).length || 0, "Dine-in orders"], ["Customers", adminData.customerCount, "Registered customers"], ["Revenue", formatPrice(adminData.todayRevenue), "Today · verified sales"]].map(([label, value, caption]) => <div key={label} className="rounded-xl border border-slate-100 bg-white p-4 shadow-sm"><p className="text-xs text-stone-500">{label}</p><p className="mt-2 text-2xl font-bold text-slate-800">{value}</p><p className="mt-1 text-[10px] text-stone-400">{caption}</p></div>)}</div>
            <div className="mt-8 grid gap-7 lg:grid-cols-[.8fr_1.2fr]">
              <div className="rounded-2xl bg-white p-5"><h2 className="serif text-2xl">{editingFood ? "Edit menu item" : "Add to the menu"}</h2><form id="admin-menu-form" onSubmit={saveFood} className="mt-4 grid gap-3">
                <input required placeholder="Dish name" value={foodForm.name} onChange={(e) => setFoodForm({ ...foodForm, name: e.target.value })} className="form-field" />
                <select value={foodForm.category} onChange={(e) => setFoodForm({ ...foodForm, category: e.target.value })} className="form-field">{categoryList.filter((c) => c !== "All").map((c) => <option key={c}>{c}</option>)}</select>
                <textarea required placeholder="Short description" value={foodForm.description} onChange={(e) => setFoodForm({ ...foodForm, description: e.target.value })} className="form-field min-h-[76px]" />
                <input required type="number" min="1" placeholder="Price (INR)" value={foodForm.price} onChange={(e) => setFoodForm({ ...foodForm, price: e.target.value })} className="form-field" />
                <input type="url" placeholder="Image URL (optional)" value={foodForm.image} onChange={(e) => setFoodForm({ ...foodForm, image: e.target.value })} className="form-field" />
                <label className="form-field flex cursor-pointer items-center justify-between gap-3"><span className="truncate text-stone-500">{uploadingImage ? "Uploading image…" : "Or upload a JPEG, PNG or WebP (max 5 MB)"}</span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={uploadFoodImage} className="max-w-[150px] text-[10px]" /></label>
                <button disabled={busy || uploadingImage} className="rounded-xl bg-olive px-4 py-3 text-xs font-bold text-white disabled:opacity-50">{editingFood ? "Save changes" : "Add menu item"}</button>
                {editingFood && <button type="button" onClick={() => { setEditingFood(null); setFoodForm({ name: "", category: "Indian", description: "", price: "", image: "" }); }} className="rounded-xl border border-black/10 px-4 py-3 text-xs font-semibold">Cancel editing</button>}
              </form>
                <h3 className="mt-7 border-t border-black/[.07] pt-5 text-xs font-bold uppercase tracking-wider">Menu items ({adminData.items?.length || 0})</h3>
                <div className="mt-2 max-h-72 overflow-auto">{adminData.items?.map((food) => <div key={food._id} className="flex items-center justify-between border-b border-black/[.05] py-3 text-xs"><span><b>{food.name}</b><span className="ml-2 text-stone-400">{formatPrice(food.price)}</span></span><span className="flex"><button onClick={() => startEditingFood(food)} className="rounded-lg px-2 py-1 text-[10px] font-semibold text-olive hover:bg-olive/10">Edit</button><button onClick={() => removeFood(food._id)} className="rounded-lg p-2 text-stone-400 hover:bg-red-50 hover:text-red-600" aria-label={`Delete ${food.name}`}><Trash2 size={14} /></button></span></div>)}</div>
                <h3 className="mt-7 border-t border-black/[.07] pt-5 text-xs font-bold uppercase tracking-wider">Categories</h3>
                <form onSubmit={saveCategory} className="mt-3 flex gap-2"><input required minLength={2} placeholder="New category name" value={categoryName} onChange={(e) => setCategoryName(e.target.value)} className="form-field" /><button className="shrink-0 rounded-xl bg-olive px-4 text-xs font-bold text-white">Add</button></form>
                <div className="mt-2 flex flex-wrap gap-2">{adminData.categories?.map((category) => <span key={category._id} className="flex items-center gap-1 rounded-full bg-cream px-3 py-1.5 text-[10px]">{category.name}<button onClick={() => removeCategory(category._id)} className="ml-1 text-stone-400 hover:text-red-500" aria-label={`Delete ${category.name}`}><X size={12} /></button></span>)}</div>
              </div>
              <div className="rounded-2xl bg-white p-5"><div className="flex items-center justify-between"><h2 className="serif text-2xl">Recent orders</h2><button onClick={showAdmin} className="text-xs font-semibold text-olive">Refresh</button></div>
                <div className="mt-3 divide-y divide-black/[.06]">{adminData.orders?.map((order) => <div key={order._id} className="py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-bold">{order.customer?.name} <span className="font-normal text-stone-400">· {order.customer?.mobile}</span></p><p className="mt-1 text-[10px] text-stone-500">{order.items?.map((line) => `${line.name} × ${line.quantity}`).join(", ")}</p><p className="mt-1 text-[10px] text-stone-400">{new Date(order.createdAt).toLocaleString()}</p></div><div className="text-right"><b className="text-sm">{formatPrice(order.total)}</b><p className="text-[10px] text-stone-500">{order.paymentMethod?.toUpperCase()} · {order.paymentStatus}</p></div></div>
                  <div className="mt-3 flex items-center gap-2"><span className="text-[10px] text-stone-500">{order.tableNumber || "Delivery"} · Status</span><select value={order.status} onChange={(e) => updateOrder(order._id, e.target.value)} className="rounded-lg border border-black/10 bg-cream px-2 py-1 text-[10px]">{[order.status, ...(order.source === "table" ? ({ Pending: ["Confirmed", "Rejected"], Confirmed: ["Preparing", "Rejected"], Preparing: ["Ready"], Ready: ["Served"], Served: [] }[order.status] || []) : ({ Pending: ["Confirmed", "Rejected"], Confirmed: ["Preparing", "Rejected"], Preparing: ["Out for Delivery"], "Out for Delivery": ["Delivered"], Delivered: [] }[order.status] || []))].filter((status, index, list) => list.indexOf(status) === index).map((status) => <option key={status}>{status}</option>)}</select></div>
                </div>)}</div>
                <h3 className="mt-6 border-t border-black/[.07] pt-5 text-xs font-bold uppercase tracking-wider">Recent customers</h3>
                <div className="mt-2 max-h-40 overflow-auto">{adminData.customers?.slice(0, 8).map((customer) => <button key={customer._id} onClick={() => openCustomerDetails(customer)} className="flex w-full items-center justify-between border-b border-black/[.05] py-2 text-left text-xs hover:bg-cream"><span><b>{customer.name}</b><small className="ml-2 text-stone-400">{customer.orderCount || 0} orders</small></span><span className="text-stone-400">{customer.email}</span></button>)}</div>
              </div>
            </div>
            <div className="mt-7 rounded-2xl bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="section-label">SALES OVERVIEW</p><h2 className="serif mt-1 text-2xl">A look at what's moving.</h2></div><div className="flex rounded-full bg-cream p-1">{[["daily", "Daily"], ["weekly", "Weekly"], ["monthly", "Monthly"]].map(([key, label]) => <button key={key} onClick={() => setReportPeriod(key)} className={`rounded-full px-3 py-2 text-[10px] font-semibold ${reportPeriod === key ? "bg-olive text-white" : "text-stone-500"}`}>{label}</button>)}</div></div>
              <div className="mt-6 flex h-36 items-end gap-2 overflow-x-auto">{(adminData.reports?.[reportPeriod] || []).map((point) => {
                const max = Math.max(1, ...(adminData.reports?.[reportPeriod] || []).map((entry) => entry.revenue));
                return <div key={point._id} title={`${point._id}: ${formatPrice(point.revenue)} · ${point.orders} orders`} className="flex min-w-8 flex-1 flex-col items-center justify-end gap-2"><div className="w-full max-w-12 rounded-t-md bg-olive/75 transition hover:bg-saffron" style={{ height: `${Math.max(4, point.revenue / max * 100)}%` }} /><span className="text-[8px] text-stone-400">{point._id.slice(-5)}</span></div>;
              })}</div>
              {!adminData.reports?.[reportPeriod]?.length && <p className="mt-4 text-center text-xs text-stone-400">Sales data will appear here as orders are completed.</p>}
            </div>
            </>}
          </>}
            </div>
          </div>
        </section>}
      </main>

      {screen !== "admin" && <footer className="border-t border-black/[.07] bg-white/50 py-8">
        <div className="page-shell flex flex-col justify-between gap-4 text-[10px] text-stone-500 sm:flex-row sm:items-center">
          <span>© {new Date().getFullYear()} Saffron & Stone. Made for sharing.</span><span className="flex flex-wrap items-center gap-5"><button onClick={() => setModal("auth")} className="hover:text-ink">My account</button><button onClick={showOrders} className="hover:text-ink">Track an order</button><button onClick={openAdminFromFooter} className="font-semibold text-olive hover:text-ink">Admin</button><span>11 am – 11 pm · Every day</span></span>
        </div>
      </footer>}

      {modal === "cart" && <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onMouseDown={(e) => { if (e.target === e.currentTarget) setModal(""); }}>
        <aside className="fade-up flex h-full w-full max-w-[460px] flex-col bg-cream shadow-2xl">
          <div className="flex items-center justify-between border-b border-black/[.08] px-6 py-5"><div><p className="section-label">YOUR ORDER</p><h2 className="serif text-2xl">Your basket <span className="text-sm font-sans text-stone-400">({cartCount})</span></h2></div><button onClick={() => setModal("")} className="rounded-full p-2 hover:bg-black/5" aria-label="Close basket"><X size={20} /></button></div>
          {!cart.length ? <div className="grid flex-1 place-content-center px-8 text-center"><span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-white text-olive"><ShoppingBag size={24} /></span><h3 className="serif mt-4 text-2xl">A little room for something good.</h3><p className="mt-2 text-xs text-stone-500">Your basket is empty. Find your next favourite on our menu.</p><button onClick={() => { setModal(""); goHome("menu"); }} className="mx-auto mt-5 rounded-full bg-olive px-5 py-3 text-xs font-bold text-white">Explore the menu</button></div>
            : <>
              <div className="flex-1 overflow-y-auto px-6 py-4">{cart.map((line) => <div key={line._id} className="flex gap-4 border-b border-black/[.07] py-4"><img src={line.image || imageFallback} alt="" className="h-[76px] w-[82px] rounded-xl object-cover" /><div className="min-w-0 flex-1"><div className="flex justify-between gap-2"><h3 className="serif text-base">{line.name}</h3><button onClick={() => setQuantity(line, -line.quantity)} className="text-stone-400 hover:text-red-500" aria-label={`Remove ${line.name}`}><Trash2 size={15} /></button></div><p className="mt-1 text-[10px] text-stone-500">{formatPrice(line.price)} each</p><div className="mt-2 flex items-center justify-between"><div className="flex items-center gap-3 rounded-full border border-black/10 px-2 py-1"><button onClick={() => setQuantity(line, -1)} aria-label="Decrease quantity"><Minus size={12} /></button><span className="text-xs font-bold">{line.quantity}</span><button onClick={() => setQuantity(line, 1)} aria-label="Increase quantity"><Plus size={12} /></button></div><b className="text-xs">{formatPrice(line.price * line.quantity)}</b></div></div></div>)}
                <button onClick={() => { setModal(""); goHome("menu"); }} className="mt-4 flex items-center gap-2 text-xs font-semibold text-olive"><Plus size={14} /> Add something else</button>
              </div>
              <div className="border-t border-black/[.08] bg-white px-6 py-5"><div className="space-y-2 text-xs"><div className="flex justify-between text-stone-500"><span>Subtotal</span><span>{formatPrice(subtotal)}</span></div>{!isTableOrder && <div className="flex justify-between text-stone-500"><span className="flex items-center gap-1"><Truck size={13} /> Delivery</span><span>{formatPrice(deliveryFee)}</span></div>}<div className="flex justify-between border-t border-black/[.08] pt-3 text-sm font-bold"><span>Total</span><span>{formatPrice(orderTotal)}</span></div></div><button onClick={() => { if (!user && !isTableOrder) { setAuthMode("login"); setModal("auth"); } else { setCheckout((prev) => ({ ...prev, name: user?.name || prev.name, email: user?.email || prev.email })); setModal("checkout"); } }} className="mt-4 flex w-full items-center justify-center gap-2 rounded-full bg-olive py-3.5 text-xs font-bold text-white hover:bg-[#40513a]">Continue to checkout <ArrowRight size={15} /></button><p className="mt-3 text-center text-[9px] text-stone-400">{isTableOrder ? `Ordering at ${tableSession.table.tableNumber} · No account needed` : "Secure checkout · Freshly prepared for you"}</p></div>
            </>}
        </aside>
      </div>}

      {modal === "auth" && <Modal onClose={() => { setAdminLoginRequested(false); setModal(""); }}>
        <div className="mx-auto max-w-[370px]">
          <p className="section-label">{authMode === "login" ? "WELCOME BACK" : "COME ON IN"}</p><h2 className="serif mt-2 text-3xl">{authMode === "login" ? "Good to see you." : "Let's get to know you."}</h2><p className="mt-2 text-xs leading-5 text-stone-500">Sign in to follow your orders and make your next visit a little easier.</p>
          <form onSubmit={submitAuth} className="mt-6 grid gap-3">
            {authMode === "register" && <input required minLength={2} placeholder="Your name" value={authForm.name} onChange={(e) => setAuthForm({ ...authForm, name: e.target.value })} className="form-field" />}
            <input required type="email" placeholder="Email address" value={authForm.email} onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })} className="form-field" />
            <input required minLength={8} type="password" placeholder="Password (at least 8 characters)" value={authForm.password} onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })} className="form-field" />
            <button disabled={busy} className="mt-2 flex justify-center rounded-full bg-olive py-3.5 text-xs font-bold text-white disabled:opacity-50">{busy ? <LoaderCircle size={16} className="animate-spin" /> : authMode === "login" ? "Sign in" : "Create account"}</button>
          </form>
          <p className="mt-5 text-center text-xs text-stone-500">{authMode === "login" ? "New around here?" : "Already have an account?"} <button onClick={() => setAuthMode(authMode === "login" ? "register" : "login")} className="font-bold text-olive">{authMode === "login" ? "Create an account" : "Sign in"}</button></p>
          {user && <button onClick={signOut} className="mt-4 w-full text-center text-xs text-stone-400 underline">Sign out</button>}
        </div>
      </Modal>}

      {modal === "checkout" && <Modal onClose={() => setModal("")} wide>
        <div className="grid gap-8 md:grid-cols-[1.1fr_.9fr]">
          <div><button onClick={() => setModal("cart")} className="mb-4 flex items-center gap-1 text-[11px] text-stone-500"><ChevronLeft size={13} /> Back to basket</button><p className="section-label">{isTableOrder ? `ORDERING AT ${tableSession.table.tableNumber}` : "ALMOST THERE"}</p><h2 className="serif mt-2 text-3xl">{isTableOrder ? "A few details." : "Delivery details"}</h2>
            <form onSubmit={placeOrder} className="mt-5 grid gap-3">
              <input required={!isTableOrder} minLength={isTableOrder ? undefined : 2} placeholder={isTableOrder ? "Your name (optional)" : "Full name"} value={checkout.name} onChange={(e) => setCheckout({ ...checkout, name: e.target.value })} className="form-field" />
              <input required={!isTableOrder} type="tel" pattern={isTableOrder ? undefined : "[0-9+() -]{8,18}"} placeholder={isTableOrder ? "Mobile number (optional)" : "Mobile number"} value={checkout.mobile} onChange={(e) => setCheckout({ ...checkout, mobile: e.target.value })} className="form-field" />
              {!isTableOrder && <><input required type="email" placeholder="Email address" value={checkout.email} onChange={(e) => setCheckout({ ...checkout, email: e.target.value })} className="form-field" /><textarea required minLength={10} placeholder="Delivery address, landmark and PIN code" value={checkout.address} onChange={(e) => setCheckout({ ...checkout, address: e.target.value })} className="form-field min-h-[88px]" /></>}
              {isTableOrder && <textarea maxLength={1000} placeholder="Special instructions for the kitchen (optional)" value={checkout.specialInstructions} onChange={(e) => setCheckout({ ...checkout, specialInstructions: e.target.value })} className="form-field min-h-[88px]" />}
              <p className="mt-2 text-[10px] font-bold uppercase tracking-wider text-stone-500">Choose payment</p>
              <label className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 text-xs ${checkout.paymentMethod === "cod" ? "border-olive bg-olive/[.05]" : "border-black/10"}`}><input type="radio" name="payment" checked={checkout.paymentMethod === "cod"} onChange={() => setCheckout({ ...checkout, paymentMethod: "cod" })} /><span><b>{isTableOrder ? "Cash at the table" : "Cash on Delivery"}</b><small className="mt-1 block text-[10px] text-stone-500">{isTableOrder ? "Pay your server when you're ready." : "Pay when your order arrives."}</small></span></label>
              <label className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 text-xs ${checkout.paymentMethod === "razorpay" ? "border-olive bg-olive/[.05]" : "border-black/10"}`}><input type="radio" name="payment" checked={checkout.paymentMethod === "razorpay"} onChange={() => setCheckout({ ...checkout, paymentMethod: "razorpay" })} /><span><b>Pay online with Razorpay</b><small className="mt-1 block text-[10px] text-stone-500">Cards, UPI and netbanking · verified securely</small></span></label>
              <button disabled={busy || (isTableOrder && tableLoading)} className="mt-2 flex items-center justify-center gap-2 rounded-full bg-olive py-3.5 text-xs font-bold text-white disabled:opacity-60">{busy ? <><LoaderCircle size={15} className="animate-spin" /> Processing…</> : checkout.paymentMethod === "cod" ? <>{isTableOrder ? "Place table order" : "Place order"} · {formatPrice(orderTotal)} <ArrowRight size={15} /></> : <>Continue to secure payment · {formatPrice(orderTotal)} <ArrowRight size={15} /></>}</button>
              {checkout.paymentMethod === "razorpay" && <p className="text-center text-[9px] text-stone-400">Your order is confirmed only after Razorpay payment is verified by our server.</p>}
            </form>
          </div>
          <div className="h-fit rounded-2xl bg-[#f3f1e9] p-5"><p className="section-label">YOUR ORDER</p><div className="mt-3 max-h-52 space-y-3 overflow-auto">{cart.map((line) => <div key={line._id} className="flex justify-between gap-3 text-xs"><span className="text-stone-600">{line.quantity} × {line.name}</span><span>{formatPrice(line.price * line.quantity)}</span></div>)}</div><div className="mt-4 space-y-2 border-t border-black/10 pt-4 text-xs"><div className="flex justify-between text-stone-500"><span>Subtotal</span><span>{formatPrice(subtotal)}</span></div>{!isTableOrder && <div className="flex justify-between text-stone-500"><span>Delivery</span><span>{formatPrice(deliveryFee)}</span></div>}<div className="flex justify-between border-t border-black/10 pt-3 text-sm font-bold"><span>Total</span><span>{formatPrice(orderTotal)}</span></div></div><p className="mt-4 flex items-center gap-2 text-[10px] text-stone-500"><Check size={14} className="text-olive" /> Made fresh once your order is placed</p></div>
        </div>
      </Modal>}

      {orderDone && <Modal onClose={() => setOrderDone(null)}>
        <div className="mx-auto max-w-sm py-3 text-center"><span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-[#e8eddf] text-olive"><Check size={30} /></span><p className="section-label mt-5">THAT'S A WRAP</p><h2 className="serif mt-2 text-3xl">{orderDone.paymentStatus === "paid" ? "Payment confirmed." : "Order received."}</h2><p className="mt-2 text-xs leading-5 text-stone-500">Thanks, {orderDone.customer?.name}. {orderDone.tableNumber ? `Your order is going to ${orderDone.tableNumber}.` : "We'll keep you posted as your meal makes its way to you."}</p><div className="mt-5 rounded-2xl bg-[#f3f1e9] p-4 text-left"><div className="flex justify-between text-xs"><span className="text-stone-500">Order number</span><b>#{String(orderDone._id).slice(-7).toUpperCase()}</b></div>{orderDone.tableNumber && <div className="mt-2 flex justify-between text-xs"><span className="text-stone-500">Table</span><b>{orderDone.tableNumber}</b></div>}<div className="mt-2 flex justify-between text-xs"><span className="text-stone-500">Status</span><b>{orderDone.status}</b></div><div className="mt-2 flex justify-between text-xs"><span className="text-stone-500">Total</span><b>{formatPrice(orderDone.total)}</b></div>{orderDone.specialInstructions && <p className="mt-3 border-t border-black/10 pt-3 text-[10px] text-stone-500">Kitchen note: {orderDone.specialInstructions}</p>}</div><div className="mt-5 flex gap-2"><button onClick={() => { setOrderDone(null); showOrders(); }} className="flex-1 rounded-full border border-olive py-3 text-xs font-bold text-olive">Track your order</button><button onClick={() => { setOrderDone(null); goHome("menu"); }} className="flex-1 rounded-full bg-olive py-3 text-xs font-bold text-white">Back to menu</button></div></div>
      </Modal>}

      {tableHistory && <Modal onClose={() => setTableHistory(null)} wide>
        <p className="section-label">TABLE MANAGEMENT</p><h2 className="serif mt-2 text-3xl">Order history · {tableHistory.table.tableNumber}</h2>
        {tableHistory.orders.length ? <div className="mt-5 max-h-[60vh] space-y-3 overflow-y-auto">{tableHistory.orders.map((order) => <OrderCard key={order._id} order={order} />)}</div> : <p className="mt-5 rounded-xl bg-white p-6 text-center text-xs text-stone-500">No orders have been placed at this table yet.</p>}
      </Modal>}

      {notice && <div role="status" className="fixed bottom-5 left-1/2 z-[80] flex max-w-[calc(100%-32px)] -translate-x-1/2 items-center gap-2 rounded-full bg-ink px-5 py-3 text-xs text-white shadow-2xl"><Check size={15} className="shrink-0 text-saffron" />{notice}<button onClick={() => setNotice("")} aria-label="Dismiss message"><X size={14} /></button></div>}
    </div>
  );
}

function Modal({ children, onClose, wide = false }) {
  return <div className="fixed inset-0 z-[60] grid place-items-center overflow-y-auto bg-black/45 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <section className={`fade-up relative my-auto max-h-[calc(100vh-32px)] w-full overflow-y-auto rounded-[24px] bg-cream p-6 shadow-2xl sm:p-8 ${wide ? "max-w-[820px]" : "max-w-[500px]"}`} role="dialog" aria-modal="true">
      <button onClick={onClose} className="absolute right-4 top-4 rounded-full p-2 text-stone-500 hover:bg-black/5" aria-label="Close dialog"><X size={18} /></button>
      {children}
    </section>
  </div>;
}

function AdminDashboardHome({ adminData, adminName, onSection, onRefresh, onUpdateOrder, reportPeriod, setReportPeriod }) {
  const orders = adminData.orders || [];
  const tableOrders = orders.filter((order) => order.tableNumber);
  const points = adminData.reports?.[reportPeriod] || [];
  const maxRevenue = Math.max(1, ...points.map((point) => point.revenue));
  const chartPoints = points.map((point, index) => {
    const x = points.length < 2 ? 300 : 36 + (index / (points.length - 1)) * 526;
    const y = 154 - (point.revenue / maxRevenue) * 124;
    return { ...point, x, y };
  });
  const line = chartPoints.map((point) => `${point.x},${point.y}`).join(" ");
  const statusClass = {
    Pending: "bg-amber-100 text-amber-700",
    Confirmed: "bg-emerald-100 text-emerald-700",
    Preparing: "bg-blue-100 text-blue-700",
    Ready: "bg-violet-100 text-violet-700",
    Served: "bg-emerald-100 text-emerald-700",
    Delivered: "bg-emerald-100 text-emerald-700",
    Rejected: "bg-red-100 text-red-600",
  };
  const stats = [
    { label: "Total Orders", value: adminData.totalOrders ?? orders.length, note: `${adminData.todayOrders || 0} placed today`, icon: ShoppingBag, tone: "orange" },
    { label: "Table Bookings", value: adminData.tableCount ?? 0, note: `${adminData.tables?.filter((table) => table.status === "Occupied").length || 0} currently occupied`, icon: CalendarDays, tone: "green" },
    { label: "Total Customers", value: adminData.customerCount ?? 0, note: "Registered guests", icon: Users, tone: "purple" },
    { label: "Total Revenue", value: formatPrice(adminData.totalRevenue ?? 0), note: `${formatPrice(adminData.todayRevenue || 0)} today`, icon: IndianRupee, tone: "mint" },
  ];

  return <div className="fade-up">
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><p className="text-[11px] font-semibold text-slate-400">{new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p><h2 className="mt-1 text-xl font-bold text-slate-800">Welcome back, {adminName || "Admin"} 👋</h2></div><button onClick={onRefresh} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50">Refresh dashboard</button></div>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {stats.map(({ label, value, note, icon: Icon, tone }) => <article key={label} className="flex items-center gap-3 rounded-xl border border-slate-100 bg-white p-4 shadow-sm">
        <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl dashboard-stat-${tone}`}><Icon size={20} /></span><span className="min-w-0"><span className="block text-[10px] font-medium text-slate-500">{label}</span><b className="block truncate text-xl leading-7 text-slate-800">{value}</b><small className="block truncate text-[9px] text-slate-400">{note}</small></span>
      </article>)}
    </div>

    <div className="mt-4 grid items-start gap-4 xl:grid-cols-[1.4fr_.9fr]">
      <section className="overflow-hidden rounded-xl border border-slate-100 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3"><h3 className="flex items-center gap-2 text-[13px] font-bold text-slate-800"><ShoppingBag size={15} /> Recent Orders</h3><button onClick={() => onSection("orders")} className="flex items-center gap-1 text-[10px] font-semibold text-orange-600">View all <ArrowRight size={12} /></button></div>
        <div className="overflow-x-auto"><table className="w-full min-w-[610px] text-left text-[10px]"><thead className="bg-slate-50 text-slate-500"><tr>{["#", "Customer", "Items", "Amount", "Status", "Action"].map((heading) => <th key={heading} className="px-3 py-2 font-semibold">{heading}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{orders.slice(0, 5).map((order, index) => <tr key={order._id} className="hover:bg-slate-50/70"><td className="px-3 py-2.5 font-semibold text-slate-700">#{String(order._id).slice(-5).toUpperCase() || 1001 + index}</td><td className="px-3 py-2.5 text-slate-700">{order.customer?.name || "Guest"}</td><td className="max-w-[150px] truncate px-3 py-2.5 text-slate-500">{order.items?.map((item) => item.name).join(", ")}</td><td className="px-3 py-2.5 font-medium text-slate-700">{formatPrice(order.total)}</td><td className="px-3 py-2.5"><span className={`rounded-full px-2 py-1 text-[9px] font-bold ${statusClass[order.status] || "bg-slate-100 text-slate-600"}`}>{order.status}</span></td><td className="px-3 py-2.5"><span className="flex gap-1">{order.status === "Pending" ? <><button onClick={() => onUpdateOrder(order._id, "Confirmed")} className="grid h-6 w-6 place-items-center rounded-md bg-emerald-100 text-emerald-700 hover:bg-emerald-200" aria-label="Accept order"><Check size={13} /></button><button onClick={() => onUpdateOrder(order._id, "Rejected")} className="grid h-6 w-6 place-items-center rounded-md bg-red-100 text-red-600 hover:bg-red-200" aria-label="Reject order"><X size={13} /></button></> : <CheckCircle2 size={16} className="text-emerald-600" />}</span></td></tr>)}</tbody></table></div>
        {!orders.length && <p className="px-4 py-8 text-center text-xs text-slate-400">New orders will appear here.</p>}
      </section>

      <section className="overflow-hidden rounded-xl border border-slate-100 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3"><h3 className="flex items-center gap-2 text-[13px] font-bold text-slate-800"><CalendarDays size={15} /> Table Booking</h3><button onClick={() => onSection("tables")} className="flex items-center gap-1 text-[10px] font-semibold text-orange-600">View all <ArrowRight size={12} /></button></div>
        {tableOrders.length ? <div className="divide-y divide-slate-100">{tableOrders.slice(0, 4).map((order) => <div key={order._id} className="grid grid-cols-[1.1fr_1.2fr_.45fr_.8fr] items-center gap-2 px-4 py-3 text-[10px]"><span className="truncate font-semibold text-slate-700">{order.customer?.name || "Guest"}</span><span className="text-slate-500">{new Date(order.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</span><b className="text-slate-700">{order.tableNumber}</b><span className={`w-fit rounded-full px-2 py-1 text-[9px] font-bold ${statusClass[order.status] || "bg-slate-100 text-slate-600"}`}>{order.status}</span></div>)}</div> : <div className="p-5 text-center text-[11px] text-slate-400">No dine-in bookings yet.</div>}
        <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50 px-4 py-2.5 text-[10px]"><span className="text-slate-500">Active tables</span><b className="text-slate-700">{adminData.tables?.filter((table) => table.isActive).length || 0}</b></div>
      </section>
    </div>

    <div className="mt-4 grid gap-4 xl:grid-cols-[1.4fr_.9fr]">
      <section className="rounded-xl border border-slate-100 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="flex items-center gap-2 text-[13px] font-bold text-slate-800"><BarChart3 size={15} /> Sales Overview</h3><p className="mt-1 text-[10px] text-slate-400">Revenue from verified and completed orders</p></div><div className="flex rounded-lg bg-slate-100 p-1">{[["daily", "7 Days"], ["weekly", "30 Days"], ["monthly", "3 Months"]].map(([key, label]) => <button key={key} onClick={() => setReportPeriod(key)} className={`rounded-md px-2.5 py-1.5 text-[9px] font-semibold ${reportPeriod === key ? "bg-orange-500 text-white shadow-sm" : "text-slate-500"}`}>{label}</button>)}</div></div>
        {chartPoints.length ? <div className="mt-3 overflow-hidden"><svg viewBox="0 0 600 190" className="h-[180px] w-full" role="img" aria-label="Sales overview line chart"><defs><linearGradient id="salesFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#ff8a24" stopOpacity=".25" /><stop offset="100%" stopColor="#ff8a24" stopOpacity="0" /></linearGradient></defs>{[30, 70, 110, 150].map((y) => <g key={y}><line x1="36" x2="575" y1={y} y2={y} stroke="#e9edf3" strokeDasharray="3 4" /><text x="4" y={y + 3} fontSize="9" fill="#94a3b8">{Math.round(maxRevenue * (160 - y) / 124).toLocaleString("en-IN")}</text></g>)}<polygon points={`36,160 ${line} 562,160`} fill="url(#salesFill)" /><polyline points={line} fill="none" stroke="#ff7800" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />{chartPoints.map((point) => <g key={point._id}><circle cx={point.x} cy={point.y} r="4" fill="white" stroke="#ff7800" strokeWidth="3"><title>{`${point._id}: ${formatPrice(point.revenue)}`}</title></circle><text x={point.x} y="180" textAnchor="middle" fontSize="8" fill="#94a3b8">{point._id.slice(-5)}</text></g>)}</svg></div> : <p className="py-12 text-center text-xs text-slate-400">Sales data will appear here when orders are completed.</p>}
      </section>
      <section className="relative min-h-[220px] overflow-hidden rounded-xl bg-slate-900 shadow-sm"><img src="https://images.unsplash.com/photo-1414235077428-338989a2e8c0?auto=format&fit=crop&w=900&q=85" className="absolute inset-0 h-full w-full object-cover opacity-65" alt="Restaurant dining room" /><div className="absolute inset-0 bg-gradient-to-r from-black/75 via-black/35 to-transparent" /><div className="relative max-w-[290px] p-5 text-white"><p className="text-[9px] font-bold uppercase tracking-[.18em] text-orange-300">SAFFRON & STONE · ADMIN</p><h3 className="mt-3 text-xl font-bold leading-tight">Manage your hotel<br /><span className="text-orange-300">easily & efficiently</span></h3><p className="mt-2 text-[10px] text-white/75">Keep your tables, menu and orders running smoothly.</p><button onClick={() => onSection("settings")} className="mt-4 rounded-lg bg-orange-500 px-3 py-2 text-[10px] font-bold text-white hover:bg-orange-400">Go to Settings <ArrowRight size={12} className="ml-1 inline" /></button></div></section>
    </div>
  </div>;
}

function Loading() {
  return <div className="flex items-center justify-center gap-2 py-16 text-xs text-stone-500"><LoaderCircle size={17} className="animate-spin text-olive" /> Just a moment…</div>;
}

function OrderCard({ order }) {
  const stages = order.source === "table"
    ? ["Pending", "Confirmed", "Preparing", "Ready", "Served"]
    : ["Pending", "Confirmed", "Preparing", "Out for Delivery", "Delivered"];
  const current = stages.indexOf(order.status);
  return <article className="rounded-2xl border border-black/[.06] bg-white p-5">
    <div className="flex items-start justify-between"><div><p className="text-[10px] font-semibold text-stone-400">ORDER #{String(order._id).slice(-7).toUpperCase()}</p><h3 className="serif mt-1 text-xl">{formatPrice(order.total)}</h3></div><span className={`rounded-full px-3 py-1 text-[10px] font-bold ${order.status === "Rejected" ? "bg-red-50 text-red-600" : "bg-[#e8eddf] text-olive"}`}>{order.status}</span></div>
    <p className="mt-2 text-[11px] text-stone-500">{order.items?.map((line) => `${line.quantity} × ${line.name}`).join(" · ")}</p>
    {order.tableNumber && <p className="mt-2 text-[10px] font-semibold text-olive">{order.tableNumber} · Dine-in</p>}
    {order.specialInstructions && <p className="mt-2 rounded-lg bg-cream p-2 text-[10px] text-stone-600">Kitchen note: {order.specialInstructions}</p>}
    {order.status === "Rejected" ? <p className="mt-4 text-xs text-red-600">Please contact the restaurant for assistance.</p> : <div className="mt-5 grid grid-cols-5 gap-1">{stages.map((stage, index) => <div key={stage}><div className={`h-1 rounded-full ${index <= current ? "bg-olive" : "bg-stone-200"}`} /><p className={`mt-2 text-[8px] leading-3 ${index === current ? "font-bold text-olive" : "text-stone-400"}`}>{stage}</p></div>)}</div>}
    <p className="mt-4 text-[9px] text-stone-400">{new Date(order.createdAt).toLocaleString()}</p>
  </article>;
}

function KitchenOrderCard({ order, onStatus }) {
  const nextStatus = {
    Pending: "Confirmed",
    Confirmed: "Preparing",
    Preparing: "Ready",
    Ready: "Served",
  }[order.status];
  return <article className="rounded-2xl border border-black/[.06] bg-white p-5 shadow-sm">
    <div className="flex items-start justify-between gap-3"><div><p className="section-label">{new Date(order.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</p><h2 className="serif mt-1 text-3xl">{order.tableNumber}</h2></div><span className="rounded-full bg-[#e9eddf] px-3 py-1 text-[10px] font-bold text-olive">{order.status}</span></div>
    <div className="my-4 space-y-2 border-y border-black/[.07] py-4">{order.items?.map((line) => <div key={line.food} className="flex justify-between gap-3 text-sm"><span>{line.name}</span><b className="shrink-0">× {line.quantity}</b></div>)}</div>
    {order.specialInstructions && <div className="mb-4 rounded-xl bg-[#faf4e9] p-3 text-xs"><b className="mb-1 block text-[9px] uppercase tracking-wider text-saffron">Kitchen instructions</b>{order.specialInstructions}</div>}
    <div className="flex items-center justify-between"><span className="text-[10px] text-stone-500">{order.paymentMethod === "cod" ? "Cash at table" : "Online"} · {formatPrice(order.total)}</span>{nextStatus && <button onClick={() => onStatus(order._id, nextStatus)} className="rounded-full bg-olive px-4 py-2.5 text-[10px] font-bold text-white">{order.status === "Pending" ? "Accept order" : `Mark ${nextStatus}`}</button>}{order.status === "Pending" && <button onClick={() => onStatus(order._id, "Rejected")} className="ml-2 rounded-full border border-red-200 px-3 py-2.5 text-[10px] font-semibold text-red-600">Reject</button>}</div>
  </article>;
}

export default App;
