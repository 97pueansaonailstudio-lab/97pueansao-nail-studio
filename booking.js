// หน้าจองคิว (ฐานข้อมูล: supabase-booking-setup.sql)
// แก้ช่วงเวลาที่รับจองได้ตรงนี้ (เวลาไทย): เวลาแรกคือเริ่มรับคิว เวลาสุดท้ายคือเวลาที่คิวต้องจบ
const BOOKING_TIMES = ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00", "18:00", "19:00", "20:00", "21:00"];
// แก้รายการบริการและเวลาที่ใช้ (ชั่วโมงเต็ม) ให้ตรงกับร้านได้ตรงนี้
const BOOKING_SERVICES = [
  { name: "ทาสีเจล", hours: 1 },
  { name: "ถอดเล็บเดิม + ทาสีเจล", hours: 2 },
  { name: "ต่อเล็บ", hours: 2 },
  { name: "เพ้นท์ลาย / Nail art", hours: 2 },
  { name: "อื่น ๆ (ระบุในหมายเหตุ)", hours: 1 }
];
const BOOKING_DAYS_AHEAD = 60; // ต้องไม่เกินค่าใน supabase-booking-setup.sql
const LINE_OA_ID = "@979jusrz"; // Basic ID ของ LINE OA ร้าน (ลิงก์ lin.ee/q9DpJ46)
const WEEKDAY_NAMES = ["อาทิตย์", "จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์"];

const supabaseClient = window.supabase?.createClient(
  "https://bfavtiawdvrifhnsmsbt.supabase.co",
  "sb_publishable_yBX-u-TbyHDOR0FZjTVT1A_V0CqvSPD"
);

const calendarTitle = document.getElementById("calendarTitle");
const calendarDays = document.getElementById("calendarDays");
const calendarMessage = document.getElementById("calendarMessage");
const prevMonth = document.getElementById("prevMonth");
const nextMonth = document.getElementById("nextMonth");
const bookingForm = document.getElementById("bookingForm");
const bookingService = document.getElementById("bookingService");
const selectedDateLabel = document.getElementById("selectedDateLabel");
const bookingTaken = document.getElementById("bookingTaken");
const slotGrid = document.getElementById("slotGrid");
const bookingSummary = document.getElementById("bookingSummary");
const bookingMessage = document.getElementById("bookingMessage");
const bookingLine = document.getElementById("bookingLine");

bookingService.insertAdjacentHTML("beforeend", BOOKING_SERVICES.map((service, index) =>
  `<option value="${index}">${service.name} (${service.hours} ชม.)</option>`).join(""));

function bangkokDate(offsetDays = 0) {
  const date = new Date(`${new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" })}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

function thaiDate(date, options) {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("th-TH", { timeZone: "UTC", ...options });
}

const today = bangkokDate();
const lastDay = bangkokDate(BOOKING_DAYS_AHEAD);
let viewMonth = today.slice(0, 7); // "YYYY-MM"
let rangesByDate = {}; // "YYYY-MM-DD" -> [{ start, end }] for the month on screen
let closedDays = []; // [{ closed_date, weekday, note }]
let selectedDate = "";
let selectedStart = "";
let calendarRequest = 0;
let isAdmin = false; // แอดมินที่ล็อกอินจากหน้าแรกจองแทนลูกค้าได้ (session ใช้ร่วมกันในเว็บเดียวกัน)

function selectedService() {
  return BOOKING_SERVICES[bookingService.value] || null;
}

// ยังไม่เลือกบริการ: แสดงช่องว่างแบบ 1 ชั่วโมง
function serviceHours() {
  return selectedService()?.hours || 1;
}

function endTime(start) {
  return BOOKING_TIMES[BOOKING_TIMES.indexOf(start) + serviceHours()];
}

function closedReason(date) {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  const closed = closedDays.find((day) => day.closed_date === date || day.weekday === weekday);
  if (!closed) return "";
  return closed.note || (closed.weekday === null ? "ร้านปิด" : `ร้านปิดทุกวัน${WEEKDAY_NAMES[weekday]}`);
}

function overlaps(ranges, start, end) {
  return ranges.some((range) => start < range.end && range.start < end);
}

function nowOn(date) {
  return date === today
    ? new Date().toLocaleTimeString("en-GB", { timeZone: "Asia/Bangkok", hour12: false }).slice(0, 5)
    : "";
}

function freeStarts(date) {
  if (closedReason(date)) return [];
  const ranges = rangesByDate[date] || [];
  const now = nowOn(date);
  return BOOKING_TIMES.slice(0, -serviceHours()).filter((time) => time > now && !overlaps(ranges, time, endTime(time)));
}

async function renderCalendar() {
  const request = ++calendarRequest;
  const month = viewMonth;
  const [year, monthIndex] = month.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(year, monthIndex, 0)).getUTCDate();
  const monthStart = `${month}-01`;
  const monthEnd = `${month}-${daysInMonth}`;
  calendarTitle.textContent = thaiDate(monthStart, { month: "long", year: "numeric" });
  prevMonth.disabled = month <= today.slice(0, 7);
  nextMonth.disabled = month >= lastDay.slice(0, 7);
  calendarMessage.textContent = "กำลังโหลดคิว...";

  const [{ data, error }, closed] = supabaseClient
    ? await Promise.all([
      supabaseClient.rpc("booking_taken_ranges", {
        from_date: monthStart < today ? today : monthStart,
        to_date: monthEnd > lastDay ? lastDay : monthEnd
      }),
      supabaseClient.from("booking_closed").select("closed_date, weekday, note")
    ])
    : [{ error: new Error("Supabase not loaded") }, {}];
  if (request !== calendarRequest) return; // a newer load started meanwhile
  // วันหยุดโหลดไม่ได้ (ยังไม่ได้รัน SQL รุ่นใหม่) ก็ยังจองได้ ฐานข้อมูลเป็นตัวกันวันหยุดอยู่แล้ว
  if (closed.error) console.warn("Could not load shop holidays", closed.error);
  closedDays = closed.data || [];
  calendarMessage.textContent = error ? "โหลดคิวไม่สำเร็จ กรุณารีเฟรชหน้า หรือติดต่อร้านทาง LINE" : "";
  rangesByDate = {};
  (data || []).forEach((range) => {
    (rangesByDate[range.booking_date] ||= []).push({ start: range.start_time.slice(0, 5), end: range.end_time.slice(0, 5) });
  });

  const cells = Array(new Date(`${monthStart}T00:00:00Z`).getUTCDay()).fill("<span></span>");
  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = `${month}-${String(day).padStart(2, "0")}`;
    const outOfRange = Boolean(error) || date < today || date > lastDay;
    const holiday = !outOfRange && closedReason(date);
    const booked = (rangesByDate[date] || []).length;
    const full = !outOfRange && !holiday && freeStarts(date).length === 0;
    const status = outOfRange ? "" : holiday ? "ปิด" : full ? "เต็ม" : booked ? `จอง ${booked} คิว` : "ว่าง";
    const className = `calendar-day${holiday ? " holiday" : full ? " full" : booked ? " busy" : ""}${date === selectedDate ? " selected" : ""}`;
    cells.push(`<button type="button" class="${className}" data-date="${date}"${outOfRange || holiday || full ? " disabled" : ""}>
      <strong>${day}</strong><small>${status}</small></button>`);
  }
  calendarDays.innerHTML = cells.join("");
}

function renderDay() {
  if (!selectedDate) return;
  const ranges = rangesByDate[selectedDate] || [];
  const free = freeStarts(selectedDate);
  const now = nowOn(selectedDate);
  selectedDateLabel.textContent = thaiDate(selectedDate, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  bookingTaken.textContent = closedReason(selectedDate) || (ranges.length
    ? `มีลูกค้าจองแล้วช่วง ${ranges.map((range) => `${range.start}–${range.end}`).join(", ")}`
    : "วันนี้ยังไม่มีคนจอง เลือกเวลาเริ่มได้เลย");
  slotGrid.innerHTML = BOOKING_TIMES.slice(0, -1).map((time, index) => {
    const taken = overlaps(ranges, time, BOOKING_TIMES[index + 1]);
    const note = taken ? "มีคนจอง" : free.includes(time) ? "ว่าง" : time <= now ? "ผ่านแล้ว" : "เวลาไม่พอ";
    return `<button type="button" class="slot${taken ? " taken" : ""}" data-start="${time}" aria-pressed="${time === selectedStart}"${free.includes(time) ? "" : " disabled"}>
      ${time}<small>${note}</small></button>`;
  }).join("");
  bookingSummary.textContent = selectedStart && selectedService()
    ? `เวลา ${selectedStart}–${endTime(selectedStart)} (${selectedService().name})`
    : "";
}

bookingService.addEventListener("change", () => {
  selectedStart = "";
  renderCalendar().then(renderDay); // ความยาวบริการเปลี่ยนว่าวันไหนเต็มและเวลาไหนว่าง
});

calendarDays.addEventListener("click", (event) => {
  const day = event.target.closest("[data-date]");
  if (!day || day.disabled) return;
  selectedDate = day.dataset.date;
  selectedStart = "";
  calendarDays.querySelectorAll(".selected").forEach((cell) => cell.classList.remove("selected"));
  day.classList.add("selected");
  bookingMessage.textContent = "";
  bookingLine.hidden = true;
  renderDay();
});

slotGrid.addEventListener("click", (event) => {
  const slot = event.target.closest("[data-start]");
  if (!slot || slot.disabled) return;
  selectedStart = slot.dataset.start;
  renderDay();
});

// เปลี่ยนเดือนแล้วล้างวันที่เลือก เพราะข้อมูลคิวโหลดทีละเดือน
function showMonth(delta) {
  const [year, monthIndex] = viewMonth.split("-").map(Number);
  viewMonth = new Date(Date.UTC(year, monthIndex - 1 + delta, 1)).toISOString().slice(0, 7);
  selectedDate = "";
  selectedStart = "";
  selectedDateLabel.textContent = "เลือกวันในปฏิทิน";
  bookingTaken.textContent = "";
  slotGrid.innerHTML = "";
  bookingSummary.textContent = "";
  renderCalendar();
}

prevMonth.addEventListener("click", () => showMonth(-1));
nextMonth.addEventListener("click", () => showMonth(1));

bookingForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!selectedService()) {
    bookingMessage.textContent = "กรุณาเลือกบริการก่อน";
    return;
  }
  if (!selectedDate || !selectedStart) {
    bookingMessage.textContent = "กรุณาเลือกวันในปฏิทินและเวลาเริ่มก่อน";
    return;
  }
  const phone = document.getElementById("bookingPhone").value.replace(/\D/g, "");
  if (!/^0\d{8,9}$/.test(phone)) {
    bookingMessage.textContent = "กรุณากรอกเบอร์โทร 9–10 หลัก ขึ้นต้นด้วย 0";
    return;
  }
  const booking = {
    customer_name: document.getElementById("bookingName").value.trim(),
    phone,
    service: selectedService().name,
    booking_date: selectedDate,
    booking_time: selectedStart,
    end_time: endTime(selectedStart),
    note: document.getElementById("bookingNote").value.trim()
  };
  const submitButton = bookingForm.querySelector('[type="submit"]');
  submitButton.disabled = true;
  bookingLine.hidden = true;
  bookingMessage.textContent = "กำลังจองคิว...";
  const { error } = await supabaseClient.from("bookings").insert(booking);
  submitButton.disabled = false;
  if (error) {
    const slotTaken = error.code === "23P01"; // bookings_no_overlap
    const dayClosed = error.code === "42501"; // insert policy: holiday or outside the booking window
    bookingMessage.textContent = slotTaken ? "ช่วงเวลานี้มีคนจองไปแล้ว กรุณาเลือกเวลาอื่น"
      : dayClosed ? "วันที่เลือกจองไม่ได้ (ร้านปิดหรือเกินช่วงที่รับจอง) กรุณาเลือกวันอื่น"
      : error.message === "booking_phone_limit" ? "เบอร์นี้มีคิวที่ยังไม่ถึงวันครบ 2 คิวแล้ว ถ้าต้องการจองเพิ่ม กรุณาติดต่อร้านทาง LINE"
      : "จองไม่สำเร็จ กรุณาลองใหม่ หรือติดต่อร้านทาง LINE";
    if (slotTaken || dayClosed) {
      selectedStart = "";
      await renderCalendar();
      renderDay();
    }
    return;
  }
  const when = `${thaiDate(booking.booking_date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })} เวลา ${booking.booking_time}–${booking.end_time}`;
  // ลูกค้ากดส่งเองเข้าแชต LINE OA ร้าน พร้อมข้อความที่พิมพ์ไว้ให้ (ไม่ใช้โควตาข้อความของร้าน)
  const lineText = [
    "จองคิวทำเล็บ 💅",
    when,
    `ชื่อ: ${booking.customer_name}`,
    `โทร: ${booking.phone}`,
    `บริการ: ${booking.service}`,
    booking.note && `หมายเหตุ: ${booking.note}`
  ].filter(Boolean).join("\n");
  bookingLine.href = `https://line.me/R/oaMessage/${encodeURIComponent(LINE_OA_ID)}/?${encodeURIComponent(lineText)}`;
  bookingForm.reset();
  selectedStart = "";
  await renderCalendar();
  renderDay();
  if (isAdmin) {
    bookingMessage.textContent = `บันทึกคิวให้ ${booking.customer_name} ${when} เรียบร้อย`;
    return;
  }
  bookingMessage.textContent = `จองคิว${when} เรียบร้อย กดปุ่มด้านล่างเพื่อส่งรายละเอียดเข้า LINE ร้าน ร้านจะตอบยืนยันคิวในแชต`;
  bookingLine.hidden = false;
});

renderCalendar();
supabaseClient?.auth.getSession().then(async ({ data: { session } }) => {
  if (!session) return;
  const { data } = await supabaseClient.rpc("is_booking_admin");
  isAdmin = data === true;
  document.getElementById("adminBanner").hidden = !isAdmin;
});
