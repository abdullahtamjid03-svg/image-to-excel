import { Upload } from 'lucide-react';

interface HeaderProps {
  onUploadClick: () => void;
}

export function Header({ onUploadClick }: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-[#DCE2DE]">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single text element wordmark */}
        <a
          href="#converter"
          className="text-lg font-bold tracking-tight text-[#0F1A14] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#116B43] rounded"
        >
          SheetSnap
        </a>

        {/* Zone 2: Clean single-line text nav links */}
        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#4C5B53]">
          <a
            href="#converter"
            className="hover:text-[#0F1A14] transition-colors whitespace-nowrap shrink-0 hover:underline underline-offset-4"
          >
            Converter
          </a>
          <a
            href="#how-it-works"
            className="hover:text-[#0F1A14] transition-colors whitespace-nowrap shrink-0 hover:underline underline-offset-4"
          >
            How It Works
          </a>
          <a
            href="#features"
            className="hover:text-[#0F1A14] transition-colors whitespace-nowrap shrink-0 hover:underline underline-offset-4"
          >
            Features
          </a>
          <a
            href="#faq"
            className="hover:text-[#0F1A14] transition-colors whitespace-nowrap shrink-0 hover:underline underline-offset-4"
          >
            FAQ
          </a>
        </nav>

        {/* Zone 3: Single primary action button */}
        <button
          type="button"
          onClick={onUploadClick}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#116B43] hover:bg-[#0D5636] active:scale-[0.99] rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#116B43]"
        >
          <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
          Upload Image
        </button>
      </div>
    </header>
  );
}
