import fs from 'fs';
import path from 'path';
import * as XLSX from 'xlsx';
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';

// โหลดค่าการเชื่อมต่อฐานข้อมูลจากไฟล์ .env.local และ .env
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });

// ฟังก์ชันแปลงวันที่ พ.ศ. (เช่น "18/08/2569\n06.00") เป็น "2026-08-18 06:00:00"
function parseThaiDateTime(raw) {
  if (!raw) return null;
  const text = String(raw).replace(/\s+/g, ' ').trim();
  const dateMatch = text.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!dateMatch) return null;

  const day = dateMatch[1].padStart(2, '0');
  const month = dateMatch[2].padStart(2, '0');
  let year = parseInt(dateMatch[3], 10);
  if (year > 2400) year -= 543; // แปลง พ.ศ. เป็น ค.ศ.

  const timeMatch = text.match(/(\d{1,2})[:.](\d{2})/);
  const hour = timeMatch ? timeMatch[1].padStart(2, '0') : '00';
  const minute = timeMatch ? timeMatch[2].padStart(2, '0') : '00';

  return `${year}-${month}-${day} ${hour}:${minute}:00`;
}

async function main() {
  const filePath = path.join(process.cwd(), 'public', 'data', 'vehicle_booking.xlsx');
  if (!fs.existsSync(filePath)) {
    console.error('❌ ไม่พบไฟล์:', filePath);
    process.exit(1);
  }

  const connection = await mysql.createConnection({
    host: process.env.MARIADB_HOST,
    port: Number(process.env.MARIADB_PORT || 3306),
    user: process.env.MARIADB_USER,
    password: process.env.MARIADB_PASSWORD,
    database: process.env.MARIADB_DATABASE,
    ssl: { rejectUnauthorized: false },
  });

  const fileBuffer = fs.readFileSync(filePath);
  const workbook = XLSX.read(fileBuffer, { type: 'buffer' });
  let insertedCount = 0;

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });

    for (const row of rows) {
      // ข้ามแถวหัวกระดาษ แถวหัวตาราง หรือแถวว่าง (เช็กว่าคอลัมน์ A ต้องเป็นตัวเลขลำดับ)
      const seq = String(row[0] || '').trim();
      if (!/^\d+$/.test(seq)) continue;

      const pickupPoint = String(row[1] || '').trim();
      const destination = String(row[2] || '').trim();
      const startTime = parseThaiDateTime(row[3]);
      const endTime = parseThaiDateTime(row[4]) || startTime;
      const bookerName = String(row[5] || '').trim();
      const licensePlate = String(row[6] || '').trim();
      const driverName = String(row[10] || '').trim();

      if (!bookerName || !startTime) continue;

      // รวมจุดขึ้นรถ ทะเบียนรถ และชื่อผู้ขับไว้ในคอลัมน์ purpose เพื่อให้ค้นหาและแสดงผลได้ครบ
      const purposeParts = [];
      if (pickupPoint) purposeParts.push(`จุดขึ้นรถ: ${pickupPoint}`);
      if (licensePlate) purposeParts.push(`ทะเบียน: ${licensePlate}`);
      if (driverName) purposeParts.push(`ผู้ขับ: ${driverName}`);
      const purpose = purposeParts.join(' | ') || '-';

      await connection.execute(
        `INSERT INTO vehicle_bookings (vehicle_id, booker_name, purpose, destination, start_time, end_time, status)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [1, bookerName, purpose, destination || '-', startTime, endTime, 'approved']
      );
      insertedCount++;
    }
  }

  console.log(`✅ นำเข้าข้อมูลสำเร็จทั้งหมด ${insertedCount} รายการ!`);
  await connection.end();
}

main().catch((err) => {
  console.error('❌ เกิดข้อผิดพลาด:', err);
  process.exit(1);
});