import { useState } from 'react';
import { ChevronDown } from 'lucide-react';

const STEPS = [
  {
    num: '01.',
    title: 'Add or paste table images',
    description:
      'Drop JPG, PNG, WEBP, or BMP files, select multiple images for a batch workbook, or press Ctrl+V to paste a screenshot directly.',
  },
  {
    num: '02.',
    title: 'Extract rows and columns accurately',
    description:
      'Free AI Vision reads Arabic, English, and complex tax invoices accurately while skipping logos and borders. Switch to Offline Browser OCR anytime for local-only processing.',
  },
  {
    num: '03.',
    title: 'Review, edit, and export to Excel',
    description:
      'Double-click any cell to adjust text, switch between English, Arabic, or Bilingual headers, and download formula-ready XLSX, CSV, TSV, or JSON files.',
  },
];

const FEATURES = [
  {
    title: 'Free AI Vision + Offline OCR',
    description:
      'Uses the free-tier Gemini Vision API on the server for crisp Arabic and English invoice extraction, with built-in offline browser OCR available as an instant fallback.',
  },
  {
    title: '6-column invoice format with headers',
    description:
      'Maps messy receipts and stock lists straight into No., Item Code, Description, Qty / Unit, Unit Price, and Total with switchable English, Arabic, or Bilingual headers.',
  },
  {
    title: 'Preserves leading-zero SKU codes',
    description:
      'Item codes like 014142 and 014031-1 are stored explicitly as text in Excel so leading zeros and dashes are never stripped when opening the workbook.',
  },
  {
    title: 'Interactive table area crop',
    description:
      'Use Select Area to drag a box around just the table rows on multi-section invoices, removing company headers, stamps, QR codes, and footers before extraction.',
  },
  {
    title: 'Editable spreadsheet preview',
    description:
      'Fix cells inline with arrow-key navigation, insert or delete rows and columns, trim whitespace, drop blank rows, and undo or redo changes.',
  },
  {
    title: 'Smart numeric Excel export',
    description:
      'Recognizes plain numbers, currency amounts, and percentages so downloaded .xlsx files work immediately with SUM, AVERAGE, and pivot tables.',
  },
];

const FAQS = [
  {
    q: 'How does SheetSnap achieve accurate Arabic and English table extraction?',
    a: 'By default it sends your image to a server-side free-tier Gemini Vision model that understands Arabic ligatures, mixed numbers, and multi-column invoice layouts without garbling text. You can also switch to Offline Browser OCR (Tesseract) anytime.',
  },
  {
    q: 'Do I need to enter my own API key?',
    a: 'No. Extraction runs through the built-in server route using the app’s configured free-tier API key, and there is no API key setup form inside the interface. If the free-tier quota is temporarily busy, you can retry or switch to Offline Browser OCR.',
  },
  {
    q: 'How can I get the cleanest results on a full tax invoice or photo?',
    a: 'Rotate sideways images first so rows sit horizontally. Click Select Area on the image preview to drag tightly around just the table rows, excluding company logos, tax headers, barcodes, and signatures.',
  },
  {
    q: 'Can I combine multiple images into a single Excel workbook?',
    a: 'Yes. Drop or add multiple images into the queue, click Convert All, and once two or more images are ready, use Export All to download one .xlsx file with each image saved as its own labeled worksheet tab.',
  },
  {
    q: 'Will Excel remove leading zeros from item codes like 014142?',
    a: 'No. With Keep 0-codes as text enabled, SheetSnap writes SKU and Item Code cells as explicit Excel text strings so leading zeros and hyphens remain intact.',
  },
];

export function InfoSections() {
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  return (
    <>
      {/* How It Works */}
      <section
        id="how-it-works"
        className="py-16 sm:py-20 px-4 sm:px-8 border-t border-[#DCE2DE] bg-white"
      >
        <div className="max-w-5xl mx-auto">
          <div className="max-w-2xl mb-12">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-[#0F1A14]">
              How it works
            </h2>
            <p className="mt-2.5 text-base text-[#4C5B53]">
              Three quick steps from screenshot or scan to a clean, formula-ready spreadsheet.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-10 md:gap-8">
            {STEPS.map((step) => (
              <div key={step.num} className="pt-5 border-t border-[#DCE2DE]">
                <h3 className="text-base font-semibold text-[#0F1A14]">
                  <span className="font-mono text-[#116B43] mr-2 tabular-nums">{step.num}</span>
                  {step.title}
                </h3>
                <p className="mt-2.5 text-sm leading-relaxed text-[#4C5B53]">{step.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="py-16 sm:py-20 px-4 sm:px-8 border-t border-[#DCE2DE]">
        <div className="max-w-5xl mx-auto">
          <div className="max-w-2xl mb-12">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-[#0F1A14]">
              Built for fast, private table conversion
            </h2>
            <p className="mt-2.5 text-base text-[#4C5B53]">
              Designed to replace slow upload portals and paid OCR subscriptions.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-10 gap-y-9">
            {FEATURES.map((feat) => (
              <div key={feat.title} className="pt-4 border-t border-[#DCE2DE]">
                <h3 className="text-base font-semibold text-[#0F1A14]">{feat.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-[#4C5B53]">{feat.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section
        id="faq"
        className="py-16 sm:py-20 px-4 sm:px-8 border-t border-[#DCE2DE] bg-white"
      >
        <div className="max-w-3xl mx-auto">
          <h2 className="text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-[#0F1A14] mb-8">
            Frequently asked questions
          </h2>

          <div className="divide-y divide-[#DCE2DE] border-t border-b border-[#DCE2DE]">
            {FAQS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="w-full py-5 flex items-center justify-between gap-4 text-left cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#116B43] rounded"
                  >
                    <span className="text-[15px] font-semibold text-[#0F1A14] group-hover:text-[#116B43] transition-colors">
                      {item.q}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-[#4C5B53] shrink-0 transition-transform duration-150 ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                  {isOpen && (
                    <p className="pb-5 pr-8 text-sm leading-relaxed text-[#4C5B53]">{item.a}</p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="py-8 px-4 sm:px-8 border-t border-[#DCE2DE] bg-[#F6F8F7]">
        <div className="max-w-[1440px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#4C5B53]">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-[#0F1A14]">SheetSnap</span>
            <span aria-hidden="true">·</span>
            <span>Free local image to Excel converter</span>
          </div>
          <div className="flex items-center gap-5">
            <a href="#converter" className="hover:text-[#0F1A14] transition-colors">
              Converter
            </a>
            <a href="#how-it-works" className="hover:text-[#0F1A14] transition-colors">
              How It Works
            </a>
            <a href="#features" className="hover:text-[#0F1A14] transition-colors">
              Features
            </a>
            <a href="#faq" className="hover:text-[#0F1A14] transition-colors">
              FAQ
            </a>
          </div>
        </div>
      </footer>
    </>
  );
}
