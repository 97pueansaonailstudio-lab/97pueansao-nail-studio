// หน้าจองคิว (ฐานข้อมูล: supabase-booking-setup.sql)
// แก้ช่วงเวลาที่รับจองได้ตรงนี้ (เวลาไทย): เวลาแรกคือเริ่มรับคิว เวลาสุดท้ายคือเวลาที่คิวต้องจบ
const BOOKING_TIMES = ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00", "18:00", "19:00", "20:00", "21:00"];
const BOOKING_DAYS_AHEAD = 60; // ต้องไม่เกินค่าใน supabase-booking-setup.sql
const LINE_OA_ID = "@979jusrz"; // Basic ID ของ LINE OA ร้าน (ลิงก์ lin.ee/q9DpJ46)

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
const selectedDateLabel = document.getElementById("selectedDateLabel");
const bookingTaken = document.getElementById("bookingTaken");
const slotGrid = document.getElementById("slotGrid");
const bookingEnd = document.getElementById("bookingEnd");
const bookingMessage = document.getElementById("bookingMessage");
const bookingLine = document.getElementById("bookingLine");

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
let selectedDate = "";
let selectedStart = "";
let calendarRequest = 0;

function overlaps(ranges, start, end) {
  return ranges.some((range) => start < range.end && range.start < end);
}

function freeStarts(date) {
  const ranges = rangesByDate[date] || [];
  const now = date === today
    ? new Date().toLocaleTimeString("en-GB", { timeZone: "Asia/Bangkok", hour12: false }).slice(0, 5)
    : "";
  return BOOKING_TIMES.slice(0, -1).filter((time, index) => time > now && !overlaps(ranges, time, BOOKING_TIMES[index + 1]));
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

  const { data, error } = supabaseClient
    ? await supabaseClient.rpc("booking_taken_ranges", {
      from_date: monthStart < today ? today : monthStart,
      to_date: monthEnd > lastDay ? lastDay : monthEnd
    })
    : { error: new Error("Supabase not loaded") };
  if (request !== calendarRequest) return; // a newer load started meanwhile
  calendarMessage.textContent = error ? "โหลดคิวไม่สำเร็จ กรุณารีเฟรชหน้า หรือติดต่อร้านทาง LINE" : "";
  rangesByDate = {};
  (data || []).forEach((range) => {
    (rangesByDate[range.booking_date] ||= []).push({ start: range.start_time.slice(0, 5), end: range.end_time.slice(0, 5) });
  });

  const cells = Array(new Date(`${monthStart}T00:00:00Z`).getUTCDay()).fill("<span></span>");
  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = `${month}-${String(day).padStart(2, "0")}`;
    const closed = Boolean(error) || date < today || date > lastDay;
    const booked = (rangesByDate[date] || []).length;
    const full = !closed && freeStarts(date).length === 0;
    const status = closed ? "" : full ? "เต็ม" : booked ? `จอง ${booked} คิว` : "ว่าง";
    const className = `calendar-day${full ? " full" : booked ? " busy" : ""}${date === selectedDate ? " selected" : ""}`;
    cells.push(`<button type="button" class="${className}" data-date="${date}"${closed || full ? " disabled" : ""}>
      <strong>${day}</strong><small>${status}</small></button>`);
  }
  calendarDays.innerHTML = cells.join("");
}

function renderDay() {
  if (!selectedDate) return;
  const ranges = rangesByDate[selectedDate] || [];
  const free = freeStarts(selectedDate);
  selectedDateLabel.textContent = thaiDate(selectedDate, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  bookingTaken.textContent = ranges.length
    ? `มีลูกค้าจองแล้วช่วง ${ranges.map((range) => `${range.start}–${range.end}`).join(", ")}`
    : "วันนี้ยังไม่มีคนจอง เลือกเวลาเริ่มได้เลย";
  slotGrid.innerHTML = BOOKING_TIMES.slice(0, -1).map((time, index) => {
    const taken = overlaps(ranges, time, BOOKING_TIMES[index + 1]);
    const note = taken ? "มีคนจอง" : free.includes(time) ? "ว่าง" : "ผ่านแล้ว";
    return `<button type="button" class="slot${taken ? " taken" : ""}" data-start="${time}" aria-pressed="${time === selectedStart}"${free.includes(time) ? "" : " disabled"}>
      ${time}<small>${note}</small></button>`;
  }).join("");

  // เวลาสิ้นสุดเลือกได้จนถึงก่อนคิวถัดไปที่มีคนจอง
  const ends = [];
  for (const end of BOOKING_TIMES.filter((time) => selectedStart && time > selectedStart)) {
    if (overlaps(ranges, selectedStart, end)) break;
    ends.push(end);
  }
  bookingEnd.innerHTML = ends.length
    ? ends.map((end) => `<option value="${end}">${end}</option>`).join("")
    : '<option value="">เลือกเวลาเริ่มก่อน</option>';
}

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
  bookingEnd.innerHTML = '<option value="">เลือกเวลาเริ่มก่อน</option>';
  renderCalendar();
}

prevMonth.addEventListener("click", () => showMonth(-1));
nextMonth.addEventListener("click", () => showMonth(1));

bookingForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!selectedDate || !selectedStart || !bookingEnd.value) {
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
    service: document.getElementById("bookingService").value.trim(),
    booking_date: selectedDate,
    booking_time: selectedStart,
    end_time: bookingEnd.value,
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
    bookingMessage.textContent = slotTaken
      ? "ช่วงเวลานี้มีคนจองไปแล้ว กรุณาเลือกเวลาอื่น"
      : "จองไม่สำเร็จ กรุณาลองใหม่ หรือติดต่อร้านทาง LINE";
    if (slotTaken) {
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
  bookingMessage.textContent = `จองคิว${when} เรียบร้อย กดปุ่มด้านล่างเพื่อส่งรายละเอียดเข้า LINE ร้าน ร้านจะตอบยืนยันคิวในแชต`;
  bookingLine.hidden = false;
});

renderCalendar();
