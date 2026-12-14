interface DemoSpec {
  filename: string;
  lines: string[];
  ageDays: number;
  darkMode?: boolean;
  visualIllustration?: boolean;
}

const DEMO_SPECS: DemoSpec[] = [
  {
    filename: "IMG_4021_coupon.png",
    ageDays: 45,
    lines: [
      "SPRING FLASH SALE",
      "Use promo code SAVE30 at checkout",
      "Valid until Oct 14, 2025",
      "Applies to all online orders",
    ],
  },
  {
    filename: "IMG_4021_coupon_copy.png",
    ageDays: 10,
    lines: [
      "SPRING FLASH SALE",
      "Use promo code SAVE30 at checkout",
      "Valid until Oct 14, 2025",
      "Applies to all online orders",
    ],
  },
  {
    filename: "auth_otp_sms.png",
    ageDays: 4,
    lines: [
      "Messages  Today",
      "Your verification code is 482910.",
      "Valid for 5 minutes. Do not share",
      "this security code with anyone.",
    ],
  },
  {
    filename: "bank_otp_alert.png",
    ageDays: 3,
    lines: [
      "Acme Bank Alert",
      "Your OTP for account number ending 4321",
      "is 592811. Valid for 10 min.",
      "Do not share this code.",
    ],
  },
  {
    filename: "concert_ticket.png",
    ageDays: 120,
    darkMode: true,
    lines: [
      "ADMIT ONE - INDIE FEST",
      "Venue: City Arena Hall B",
      "Event date: 10 Mar 2025",
      "Seat G14  Gate 3  Ticket #88412",
    ],
  },
  {
    filename: "summer_deal.png",
    ageDays: 90,
    lines: [
      "WEEKEND VOUCHER",
      "Coupon code: DEAL25",
      "Offer expires 2025-09-01",
      "Discount valid on orders over $40",
    ],
  },
  {
    filename: "article_link.png",
    ageDays: 15,
    lines: [
      "Distributed Systems Notes",
      "Read the architecture breakdown at",
      "https://example.org/local-first-notes",
      "Saved for weekend reading session",
    ],
  },
  {
    filename: "whatsapp_dinner.png",
    ageDays: 20,
    lines: [
      "WhatsApp   Alex",
      "Are we still on for Friday?  10:41 AM",
      "Yes! Meet at 7 near the station  10:42 AM",
      "Sounds great see you then  10:43 AM",
    ],
  },
  {
    filename: "bank_statement_q3.png",
    ageDays: 60,
    lines: [
      "FIRST NATIONAL BANK STATEMENT",
      "Account No: 9981-2201-443",
      "Closing date: 14 Oct 2025",
      "Ending Balance: $4,820.50",
    ],
  },
  {
    filename: "medical_lab_report.png",
    ageDays: 70,
    lines: [
      "CLINICAL LAB REPORT",
      "Patient Diagnosis Summary",
      "Report date: 2025-08-12",
      "Follow up with physician in two weeks",
    ],
  },
  {
    filename: "sunset_beach_photo.png",
    ageDays: 30,
    visualIllustration: true,
    lines: ["Beach 2025"],
  },
  {
    filename: "books_to_read.png",
    ageDays: 12,
    lines: [
      "Personal Reading Notes",
      "1. Designing Data Intensive Apps",
      "2. Thinking in Systems",
      "3. The Timeless Way of Building",
    ],
  },
];

async function renderDemoPng(spec: DemoSpec, nowMs: number): Promise<File> {
  const width = 900;
  const height = 620;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");

  if (spec.visualIllustration) {
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, "#1e3a8a");
    grad.addColorStop(0.6, "#f97316");
    grad.addColorStop(1, "#0f172a");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "#fde047";
    ctx.beginPath();
    ctx.arc(width * 0.5, height * 0.52, 90, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = spec.darkMode ? "#0f172a" : "#ffffff";
    ctx.fillRect(0, 0, width, height);
  }

  ctx.fillStyle = spec.darkMode || spec.visualIllustration ? "#f8fafc" : "#0f172a";
  ctx.font = "bold 30px Arial, sans-serif";
  let y = 130;
  for (let i = 0; i < spec.lines.length; i++) {
    if (i > 0) ctx.font = "26px Arial, sans-serif";
    ctx.fillText(spec.lines[i]!, 64, y);
    y += 72;
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Failed to encode demo PNG"))),
      "image/png",
    );
  });

  const lastModified = nowMs - spec.ageDays * 24 * 60 * 60 * 1000;
  return new File([blob], spec.filename, { type: "image/png", lastModified });
}

export async function generateDemoVaultFiles(nowMs = Date.now()): Promise<File[]> {
  const files: File[] = [];
  for (const spec of DEMO_SPECS) {
    files.push(await renderDemoPng(spec, nowMs));
  }
  return files;
}
