/**
 * Generates crisp, realistic table PNG files locally via HTML5 Canvas so users can
 * test the real browser OCR engine in one click with zero external image URLs.
 */

function canvasToFile(canvas: HTMLCanvasElement, filename: string): Promise<File> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Failed to generate sample image.'));
          return;
        }
        resolve(new File([blob], filename, { type: 'image/png' }));
      },
      'image/png',
      1
    );
  });
}

export async function loadArabicTemplateSampleFile(): Promise<File> {
  const res = await fetch('/assets/aistudio/Screenshot_1_9749d70a.png');
  if (!res.ok) {
    throw new Error('Could not load Arabic item list sample image.');
  }
  const blob = await res.blob();
  return new File([blob], 'arabic-item-list.png', { type: blob.type || 'image/png' });
}

export async function generateSampleInvoiceFile(): Promise<File> {
  const canvas = document.createElement('canvas');
  canvas.width = 1400;
  canvas.height = 780;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const startX = 70;
  const startY = 80;
  const colWidths = [150, 490, 140, 210, 270];
  const rowHeight = 68;
  const rows = [
    ['SKU', 'Item Description', 'Qty', 'Unit Price', 'Line Total'],
    ['HW-104', 'Ergonomic Aluminum Stand', '4', '$68.50', '$274.00'],
    ['CB-219', 'USB-C Braided Cable 2m', '12', '$19.00', '$228.00'],
    ['KB-882', 'Mechanical Keyboard Compact', '3', '$145.00', '$435.00'],
    ['MS-330', 'Wireless Optical Mouse', '5', '$54.00', '$270.00'],
    ['DP-505', 'DisplayPort Adapter 4K', '6', '$28.50', '$171.00'],
    ['LT-912', 'LED Desk Light Bar', '2', '$89.00', '$178.00'],
    ['', 'Subtotal', '32', '', '$1,556.00'],
    ['', 'Sales Tax 8%', '', '', '$124.48'],
    ['', 'Invoice Total', '', '', '$1,680.48'],
  ];

  const totalW = colWidths.reduce((a, b) => a + b, 0);
  const totalH = rows.length * rowHeight;

  ctx.fillStyle = '#EAF1ED';
  ctx.fillRect(startX, startY, totalW, rowHeight);

  ctx.fillStyle = '#F4F7F5';
  ctx.fillRect(startX, startY + (rows.length - 1) * rowHeight, totalW, rowHeight);

  ctx.strokeStyle = '#9BA8A1';
  ctx.lineWidth = 2;
  for (let r = 0; r <= rows.length; r++) {
    const y = startY + r * rowHeight;
    ctx.beginPath();
    ctx.moveTo(startX, y);
    ctx.lineTo(startX + totalW, y);
    ctx.stroke();
  }

  let xCursor = startX;
  for (let c = 0; c <= colWidths.length; c++) {
    ctx.beginPath();
    ctx.moveTo(xCursor, startY);
    ctx.lineTo(xCursor, startY + totalH);
    ctx.stroke();
    if (c < colWidths.length) xCursor += colWidths[c];
  }

  ctx.strokeStyle = '#4B5A52';
  ctx.lineWidth = 3;
  ctx.strokeRect(startX, startY, totalW, totalH);

  for (let r = 0; r < rows.length; r++) {
    const isHeader = r === 0;
    const isTotal = r >= rows.length - 3;
    ctx.font =
      isHeader || r === rows.length - 1
        ? '700 24px "Plus Jakarta Sans", Arial, sans-serif'
        : isTotal
        ? '600 23px "Plus Jakarta Sans", Arial, sans-serif'
        : '500 23px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillStyle = '#111A15';
    ctx.textBaseline = 'middle';

    let cx = startX;
    for (let c = 0; c < colWidths.length; c++) {
      const val = rows[r][c];
      const cw = colWidths[c];
      const cy = startY + r * rowHeight + rowHeight / 2 + 1;
      if (val) {
        if (c >= 2) {
          ctx.textAlign = 'right';
          ctx.fillText(val, cx + cw - 24, cy);
        } else {
          ctx.textAlign = 'left';
          ctx.fillText(val, cx + 24, cy);
        }
      }
      cx += cw;
    }
  }

  return canvasToFile(canvas, 'sample-sales-invoice.png');
}

export async function generateSampleReportFile(): Promise<File> {
  const canvas = document.createElement('canvas');
  canvas.width = 1480;
  canvas.height = 720;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const startX = 80;
  const startY = 85;
  const colPositions = [
    { x: startX, w: 320, align: 'left' as const },
    { x: startX + 350, w: 200, align: 'right' as const },
    { x: startX + 590, w: 200, align: 'right' as const },
    { x: startX + 830, w: 200, align: 'right' as const },
    { x: startX + 1070, w: 220, align: 'right' as const },
  ];

  const rows = [
    ['Region', 'Q1 Sales', 'Q2 Sales', 'Q3 Sales', 'Growth %'],
    ['North America', '$142,800', '$158,400', '$171,200', '19.9%'],
    ['Western Europe', '$98,500', '$104,200', '$118,900', '20.7%'],
    ['Asia Pacific', '$86,300', '$92,700', '$109,400', '26.8%'],
    ['Latin America', '$41,200', '$45,800', '$51,600', '25.2%'],
    ['Middle East', '$29,400', '$33,100', '$37,800', '28.6%'],
    ['Nordic Region', '$24,900', '$26,400', '$28,700', '15.3%'],
    ['Total Revenue', '$423,100', '$460,600', '$517,600', '22.3%'],
  ];

  const rowHeight = 68;

  for (let r = 0; r < rows.length; r++) {
    const y = startY + r * rowHeight;
    if (r === 0) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(startX - 10, y, 1320, rowHeight);
      ctx.fillStyle = '#116B43';
      ctx.fillRect(startX - 10, y + rowHeight - 4, 1320, 4);
    } else if (r % 2 === 0 && r < rows.length - 1) {
      ctx.fillStyle = '#F7F9F8';
      ctx.fillRect(startX - 10, y, 1320, rowHeight);
    } else if (r === rows.length - 1) {
      ctx.fillStyle = '#EDF3F0';
      ctx.fillRect(startX - 10, y, 1320, rowHeight);
    }

    ctx.font =
      r === 0 || r === rows.length - 1
        ? '700 25px "Plus Jakarta Sans", Arial, sans-serif'
        : '500 24px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillStyle = '#101C16';
    ctx.textBaseline = 'middle';

    for (let c = 0; c < colPositions.length; c++) {
      const col = colPositions[c];
      ctx.textAlign = col.align;
      const tx = col.align === 'right' ? col.x + col.w : col.x + 8;
      ctx.fillText(rows[r][c], tx, y + rowHeight / 2);
    }
  }

  return canvasToFile(canvas, 'sample-quarterly-report.png');
}
