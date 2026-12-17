/*
=========================================================
97Pueansao nail studio — ร้านแก้ข้อมูลตรงนี้ได้เลย
=========================================================
ใส่ข้อมูลจริงของร้านใน SHOP_CONFIG แล้วหน้าเว็บจะอัปเดตให้อัตโนมัติ

ตัวอย่าง:
phone: "0812345678"
lineId: "@97pueansao"
instagram: "https://www.instagram.com/youraccount/"
facebook: "https://www.facebook.com/yourpage/"
address: "123 ถนนตัวอย่าง แขวง... กรุงเทพฯ 10110"
hours: "ทุกวัน 10:00 - 20:00"
mapQuery: "13.7563,100.5018"  // หรือใส่ชื่อ/ที่อยู่ร้าน
*/

const SHOP_CONFIG = {
  phone: "061-072-2263",
  lineId: "LINE Official Account",
  lineUrl: "https://lin.ee/q9DpJ46",
  instagram: "@97pueansaonailstudio",
  instagramUrl: "https://www.instagram.com/97pueansaonailstudio?igsi=MTFzbHk1MjdmeXZ5dw%3D%3D&utm_source=qr",
  facebook: "97Pueansao nail studio",
  facebookUrl: "https://www.facebook.com/profile.php?id=61590331754351",
  address: "97Pueansao nail studio 45/4 (หลังที่ 4) อำเภอเมืองปทุมธานี ปทุมธานี 12000",
  hours: "",
  mapQuery: "97Pueansao nail studio"
};

const SUPABASE_CONFIG = {
  url: "https://bfavtiawdvrifhnsmsbt.supabase.co",
  publishableKey: "sb_publishable_yBX-u-TbyHDOR0FZjTVT1A_V0CqvSPD",
  bucket: "gallery",
  table: "gallery_images"
};

const supabaseClient = window.supabase?.createClient(
  SUPABASE_CONFIG.url,
  SUPABASE_CONFIG.publishableKey
);

// ------------------------------
// Mobile navigation
// ------------------------------
const menuToggle = document.querySelector(".menu-toggle");
const navLinks = document.querySelector(".nav-links");

menuToggle.addEventListener("click", () => {
  const isOpen = navLinks.classList.toggle("open");
  menuToggle.classList.toggle("active", isOpen);
  menuToggle.setAttribute("aria-expanded", String(isOpen));
});

document.querySelectorAll(".nav-links a").forEach((link) => {
  link.addEventListener("click", () => {
    navLinks.classList.remove("open");
    menuToggle.classList.remove("active");
    menuToggle.setAttribute("aria-expanded", "false");
  });
});

// ------------------------------
// Header blur on scroll
// ------------------------------
const header = document.querySelector(".site-header");

function updateHeader() {
  header.classList.toggle("scrolled", window.scrollY > 25);
}

window.addEventListener("scroll", updateHeader, { passive: true });
updateHeader();

// ------------------------------
// Scroll reveal
// ------------------------------
const revealObserver = new IntersectionObserver(
  (entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("visible");
        revealObserver.unobserve(entry.target);
      }
    });
  },
  {
    threshold: 0.12,
    rootMargin: "0px 0px -35px 0px"
  }
);

document.querySelectorAll(".reveal").forEach((element, index) => {
  element.style.transitionDelay = `${Math.min(index % 5, 4) * 55}ms`;
  revealObserver.observe(element);
});

// ------------------------------
// Gallery lightbox
// ------------------------------
const lightbox = document.getElementById("lightbox");
const lightboxImage = document.getElementById("lightboxImage");
const lightboxTitle = document.getElementById("lightboxTitle");
const lightboxClose = document.querySelector(".lightbox-close");
const lightboxPrev = document.getElementById("lightboxPrev");
const lightboxNext = document.getElementById("lightboxNext");
const lightboxCounter = document.getElementById("lightboxCounter");
let activeLightboxIndex = 0;

function getGalleryItems() {
  return [...document.querySelectorAll(".gallery-item")];
}

function showLightboxItem(index) {
  const items = getGalleryItems();
  if (!items.length) return;
  activeLightboxIndex = (index + items.length) % items.length;
  const item = items[activeLightboxIndex];
  lightboxImage.src = item.dataset.image;
  lightboxImage.alt = item.dataset.title;
  lightboxTitle.textContent = item.dataset.title;
  lightboxCounter.textContent = `${activeLightboxIndex + 1} / ${items.length}`;
}

function openLightbox(image, title) {
  const items = getGalleryItems();
  const requestedIndex = items.findIndex((item) => item.dataset.image === image);
  if (requestedIndex >= 0) showLightboxItem(requestedIndex);
  else {
    lightboxImage.src = image;
    lightboxImage.alt = title;
    lightboxTitle.textContent = title;
    lightboxCounter.textContent = "";
  }
  lightbox.classList.add("active");
  lightbox.setAttribute("aria-hidden", "false");
  document.body.classList.add("no-scroll");
}

function closeLightbox() {
  lightbox.classList.remove("active");
  lightbox.setAttribute("aria-hidden", "true");
  document.body.classList.remove("no-scroll");

  setTimeout(() => {
    lightboxImage.src = "";
  }, 250);
}

document.querySelectorAll(".gallery-item").forEach((item) => {
  item.addEventListener("click", () => {
    openLightbox(item.dataset.image, item.dataset.title);
  });
});

// Gallery administration (Supabase Storage + Database)
async function getSavedGallery() {
  if (!supabaseClient) throw new Error("ไม่สามารถเชื่อมต่อ Supabase ได้");
  const { data, error } = await supabaseClient
    .from(SUPABASE_CONFIG.table)
    .select("id, title, image_path")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data.map((photo) => ({
    ...photo,
    image: supabaseClient.storage.from(SUPABASE_CONFIG.bucket).getPublicUrl(photo.image_path).data.publicUrl
  }));
}

function escapeHtml(value) {
  return String(value).replace(/[&<>'"]/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;"
  })[character]);
}

async function renderSavedGallery() {
  document.querySelectorAll(".gallery-uploaded").forEach((item) => item.remove());
  const gallery = document.getElementById("gallery");
  let photos = [];
  try {
    photos = await getSavedGallery();
  } catch (error) {
    console.error("Could not load gallery", error);
    return;
  }
  photos.forEach((photo) => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "gallery-item gallery-uploaded reveal visible";
    item.dataset.id = photo.id;
    item.dataset.image = photo.image;
    item.dataset.title = photo.title;
    item.innerHTML = `<img src="${photo.image}" alt="${escapeHtml(photo.title)}" loading="lazy"><span class="gallery-overlay"><small>OUR WORK</small><strong>${escapeHtml(photo.title)}</strong></span><span class="gallery-delete" aria-label="ลบรูป">×</span>`;
    item.addEventListener("click", async (event) => {
      if (event.target.closest(".gallery-delete")) {
        if (document.body.classList.contains("admin-mode") && confirm("ลบรูปนี้ใช่หรือไม่?")) {
          const { error: storageError } = await supabaseClient.storage.from(SUPABASE_CONFIG.bucket).remove([photo.image_path]);
          if (storageError) return alert(`ลบรูปไม่สำเร็จ: ${storageError.message}`);
          const { error } = await supabaseClient.from(SUPABASE_CONFIG.table).delete().eq("id", photo.id);
          if (error) return alert(`ลบข้อมูลไม่สำเร็จ: ${error.message}`);
          renderSavedGallery();
        }
        return;
      }
      openLightbox(photo.image, photo.title);
    });
    gallery.append(item);
  });
}

const adminEntry = document.getElementById("adminEntry");
const adminLoginDialog = document.getElementById("adminLoginDialog");
const adminGalleryDialog = document.getElementById("adminGalleryDialog");
const adminLoginForm = document.getElementById("adminLoginForm");
const adminGalleryForm = document.getElementById("adminGalleryForm");
let afterLogin = () => adminGalleryDialog.showModal();

adminEntry.addEventListener("click", async () => {
  const { data: { session } } = await supabaseClient.auth.getSession();
  afterLogin = () => adminGalleryDialog.showModal();
  if (session) afterLogin();
  else adminLoginDialog.showModal();
});

document.querySelectorAll("[data-close-dialog]").forEach((button) => {
  button.addEventListener("click", () => document.getElementById(button.dataset.closeDialog).close());
});

adminLoginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const message = document.getElementById("adminLoginMessage");
  message.textContent = "กำลังเข้าสู่ระบบ...";
  const { error } = await supabaseClient.auth.signInWithPassword({
    email: document.getElementById("adminEmail").value.trim(),
    password: document.getElementById("adminPassword").value
  });
  if (error) {
    message.textContent = "อีเมลหรือรหัสผ่านไม่ถูกต้อง";
    return;
  }
  document.body.classList.add("admin-mode");
  adminLoginDialog.close();
  adminLoginForm.reset();
  message.textContent = "";
  afterLogin();
});

adminGalleryForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const message = document.getElementById("adminGalleryMessage");
  const files = [...document.getElementById("galleryFiles").files];
  const title = document.getElementById("uploadTitle").value.trim() || "ผลงานของเรา";
  message.textContent = "กำลังอัปโหลดรูป...";
  try {
    const { data: { user } } = await supabaseClient.auth.getUser();
    if (!user) throw new Error("กรุณาเข้าสู่ระบบอีกครั้ง");
    for (const file of files) {
      if (file.size > 6 * 1024 * 1024) throw new Error("กรุณาเลือกรูปที่มีขนาดไม่เกิน 6 MB");
      const extension = file.name.split(".").pop().toLowerCase();
      const path = `${user.id}/${crypto.randomUUID()}.${extension}`;
      const { error: uploadError } = await supabaseClient.storage.from(SUPABASE_CONFIG.bucket).upload(path, file, { cacheControl: "3600", contentType: file.type });
      if (uploadError) throw uploadError;
      const { error: insertError } = await supabaseClient.from(SUPABASE_CONFIG.table).insert({ title, image_path: path });
      if (insertError) {
        await supabaseClient.storage.from(SUPABASE_CONFIG.bucket).remove([path]);
        throw insertError;
      }
    }
    await renderSavedGallery();
    adminGalleryForm.reset();
    message.textContent = "เพิ่มรูปเรียบร้อยแล้ว";
  } catch (error) {
    message.textContent = error.message || "ไม่สามารถอัปโหลดรูปได้";
  }
});

document.getElementById("adminLogout").addEventListener("click", async () => {
  await supabaseClient.auth.signOut();
  document.body.classList.remove("admin-mode");
  adminGalleryDialog.close();
});

// ------------------------------
// Booking list for the shop (customer page: booking.html)
// ------------------------------
const bookingAdminDialog = document.getElementById("bookingAdminDialog");
const bookingList = document.getElementById("bookingList");

function bangkokDate() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" });
}

async function renderBookingList() {
  const message = document.getElementById("bookingAdminMessage");
  message.textContent = "กำลังโหลด...";
  const { data, error } = await supabaseClient
    .from("bookings")
    .select("id, customer_name, phone, service, booking_date, booking_time, end_time, note")
    .eq("status", "booked")
    .gte("booking_date", bangkokDate())
    .order("booking_date")
    .order("booking_time");
  if (error) {
    message.textContent = `โหลดรายการไม่สำเร็จ: ${error.message}`;
    return;
  }
  message.textContent = "";
  if (!data.length) {
    // RLS hides every row from non-admins, so an empty list may mean "no permission"
    const { data: isAdmin } = await supabaseClient.rpc("is_booking_admin");
    const { data: { user } } = await supabaseClient.auth.getUser();
    message.textContent = isAdmin
      ? "ยังไม่มีคิวตั้งแต่วันนี้"
      : `บัญชี ${user?.email || "นี้"} ยังไม่มีสิทธิ์ดูคิว ให้เจ้าของร้านเพิ่มบัญชีนี้ในตาราง booking_admins (ดู README หัวข้อระบบจองคิวลูกค้า)`;
  }
  bookingList.innerHTML = data.map((booking) => `<li>
    <div>
      <strong>${booking.booking_date} ${booking.booking_time.slice(0, 5)}–${booking.end_time.slice(0, 5)}</strong> · ${escapeHtml(booking.customer_name)}
      <a href="tel:${booking.phone}">${booking.phone}</a>
      <small>${escapeHtml(booking.service)}${booking.note ? ` — ${escapeHtml(booking.note)}` : ""}</small>
    </div>
    <button class="text-button" type="button" data-cancel-booking="${booking.id}">ยกเลิก</button>
  </li>`).join("");
}

bookingList.addEventListener("click", async (event) => {
  const id = event.target.dataset.cancelBooking;
  if (!id || !confirm("ยกเลิกคิวนี้ใช่หรือไม่?")) return;
  const { error } = await supabaseClient.from("bookings").update({ status: "cancelled" }).eq("id", id);
  if (error) return alert(`ยกเลิกไม่สำเร็จ: ${error.message}`);
  renderBookingList();
});

// Shop holidays (table booking_closed): customers cannot book these days
const WEEKDAY_NAMES = ["อาทิตย์", "จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์"];
const closedList = document.getElementById("closedList");
const closedForm = document.getElementById("closedForm");
const closedMessage = document.getElementById("closedMessage");

async function renderClosedList() {
  const { data, error } = await supabaseClient
    .from("booking_closed")
    .select("id, closed_date, weekday, note")
    .order("weekday")
    .order("closed_date");
  if (error) {
    closedMessage.textContent = `โหลดวันหยุดไม่สำเร็จ: ${error.message} (รัน supabase-booking-setup.sql อีกครั้งหรือยัง?)`;
    return;
  }
  const upcoming = data.filter((day) => day.weekday !== null || day.closed_date >= bangkokDate());
  closedList.innerHTML = upcoming.length ? upcoming.map((day) => `<li>
    <div>
      <strong>${day.weekday !== null ? `ทุกวัน${WEEKDAY_NAMES[day.weekday]}` : day.closed_date}</strong>
      ${day.note ? `<small>${escapeHtml(day.note)}</small>` : ""}
    </div>
    <button class="text-button" type="button" data-delete-closed="${day.id}">ลบ</button>
  </li>`).join("") : "<li>ยังไม่มีวันหยุด</li>";
}

closedForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const weekday = document.getElementById("closedWeekday").value;
  const date = document.getElementById("closedDate").value;
  if (!weekday === !date) {
    closedMessage.textContent = "เลือกวันหยุดประจำสัปดาห์ หรือวันที่ อย่างใดอย่างหนึ่ง";
    return;
  }
  const { error } = await supabaseClient.from("booking_closed").insert({
    weekday: weekday === "" ? null : Number(weekday),
    closed_date: date || null,
    note: document.getElementById("closedNote").value.trim()
  });
  if (error) {
    closedMessage.textContent = error.code === "23505" ? "ตั้งวันนี้เป็นวันหยุดไว้แล้ว" : `เพิ่มวันหยุดไม่สำเร็จ: ${error.message}`;
    return;
  }
  closedForm.reset();
  closedMessage.textContent = "เพิ่มวันหยุดแล้ว";
  renderClosedList();
});

closedList.addEventListener("click", async (event) => {
  const id = event.target.dataset.deleteClosed;
  if (!id || !confirm("ลบวันหยุดนี้ ให้ลูกค้าจองวันนั้นได้ใช่หรือไม่?")) return;
  const { error } = await supabaseClient.from("booking_closed").delete().eq("id", id);
  if (error) return alert(`ลบไม่สำเร็จ: ${error.message}`);
  closedMessage.textContent = "";
  renderClosedList();
});

document.getElementById("bookingAdminEntry").addEventListener("click", async () => {
  const { data: { session } } = await supabaseClient.auth.getSession();
  afterLogin = () => {
    bookingAdminDialog.showModal();
    renderBookingList();
    renderClosedList();
  };
  if (session) afterLogin();
  else adminLoginDialog.showModal();
});

supabaseClient.auth.getSession().then(({ data: { session } }) => {
  document.body.classList.toggle("admin-mode", Boolean(session));
});
renderSavedGallery();

lightboxClose.addEventListener("click", closeLightbox);
lightboxPrev.addEventListener("click", () => showLightboxItem(activeLightboxIndex - 1));
lightboxNext.addEventListener("click", () => showLightboxItem(activeLightboxIndex + 1));

lightbox.addEventListener("click", (event) => {
  if (event.target === lightbox) {
    closeLightbox();
  }
});

let lightboxTouchStartX = 0;

lightbox.addEventListener("touchstart", (event) => {
  lightboxTouchStartX = event.changedTouches[0].clientX;
}, { passive: true });

lightbox.addEventListener("touchend", (event) => {
  if (!lightbox.classList.contains("active")) return;
  const swipeDistance = event.changedTouches[0].clientX - lightboxTouchStartX;
  if (Math.abs(swipeDistance) < 45) return;
  showLightboxItem(activeLightboxIndex + (swipeDistance < 0 ? 1 : -1));
}, { passive: true });

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && lightbox.classList.contains("active")) {
    closeLightbox();
  }
  if (event.key === "ArrowLeft" && lightbox.classList.contains("active")) {
    showLightboxItem(activeLightboxIndex - 1);
  }
  if (event.key === "ArrowRight" && lightbox.classList.contains("active")) {
    showLightboxItem(activeLightboxIndex + 1);
  }
});

// ------------------------------
// Shop information
// ------------------------------
const shopAddress = document.getElementById("shopAddress");
const shopHours = document.getElementById("shopHours");
const mapButton = document.getElementById("mapButton");
const mapIframe = document.querySelector(".map-card iframe");

if (SHOP_CONFIG.address.trim()) {
  shopAddress.textContent = SHOP_CONFIG.address;
}

if (SHOP_CONFIG.hours.trim()) {
  shopHours.textContent = SHOP_CONFIG.hours;
}

if (SHOP_CONFIG.mapQuery.trim()) {
  const query = encodeURIComponent(SHOP_CONFIG.mapQuery.trim());
  mapButton.href = `https://www.google.com/maps/search/?api=1&query=${query}`;
  mapIframe.src = `https://www.google.com/maps?q=${query}&output=embed`;
}

// ------------------------------
// Contact buttons
// ------------------------------
function normalizePhone(phone) {
  return phone.replace(/[^\d+]/g, "");
}

function setContact({ selector, textSelector, value, url, emptyText }) {
  const link = document.querySelector(selector);
  const text = document.querySelector(textSelector);

  if (value && value.trim()) {
    text.textContent = value;
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener";
  } else {
    text.textContent = emptyText;
    link.href = "#";
    link.addEventListener("click", (event) => {
      event.preventDefault();
      alert("กรุณาเพิ่มข้อมูลช่องทางติดต่อนี้ใน SHOP_CONFIG ภายในไฟล์ script.js");
    });
  }
}

const lineUrl = SHOP_CONFIG.lineUrl || (SHOP_CONFIG.lineId
  ? `https://line.me/ti/p/~${encodeURIComponent(SHOP_CONFIG.lineId.replace(/^@/, ""))}`
  : "#");

setContact({
  selector: "#lineLink",
  textSelector: "#lineText",
  value: SHOP_CONFIG.lineId,
  url: lineUrl,
  emptyText: "เพิ่ม LINE ID"
});

setContact({
  selector: "#instagramLink",
  textSelector: "#instagramText",
  value: SHOP_CONFIG.instagram,
  url: SHOP_CONFIG.instagramUrl || SHOP_CONFIG.instagram || "#",
  emptyText: "เพิ่ม Instagram"
});

setContact({
  selector: "#facebookLink",
  textSelector: "#facebookText",
  value: SHOP_CONFIG.facebook,
  url: SHOP_CONFIG.facebookUrl || SHOP_CONFIG.facebook || "#",
  emptyText: "เพิ่ม Facebook"
});

const phoneLink = document.getElementById("phoneLink");
const phoneText = document.getElementById("phoneText");

if (SHOP_CONFIG.phone.trim()) {
  phoneText.textContent = SHOP_CONFIG.phone;
  phoneLink.href = `tel:${normalizePhone(SHOP_CONFIG.phone)}`;
} else {
  phoneText.textContent = "เพิ่มเบอร์โทร";
  phoneLink.href = "#";
  phoneLink.addEventListener("click", (event) => {
    event.preventDefault();
    alert("กรุณาเพิ่มเบอร์โทรใน SHOP_CONFIG ภายในไฟล์ script.js");
  });
}

// ------------------------------
// Footer year
// ------------------------------
document.getElementById("year").textContent = new Date().getFullYear();
