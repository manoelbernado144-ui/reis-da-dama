import React from 'react';

export const WHATSAPP_SUPPORT_URL =
  'https://wa.me/19145017324?text=Ol%C3%A1%2C%20preciso%20de%20ajuda%20no%20REIS%20DA%20DAMA';

export const WhatsAppIcon: React.FC<{ className?: string }> = ({ className = 'h-5 w-5' }) => (
  <svg
    viewBox="0 0 32 32"
    fill="currentColor"
    className={className}
    aria-hidden="true"
  >
    <path d="M16.01 3C8.84 3 3 8.83 3 16c0 2.53.73 4.99 2.11 7.1L3.63 29l6.08-1.59A12.95 12.95 0 0 0 16.01 29C23.17 29 29 23.17 29 16S23.17 3 16.01 3zm0 23.62c-2.06 0-4.08-.56-5.84-1.61l-.42-.25-3.61.95.96-3.52-.27-.44A10.57 10.57 0 0 1 5.4 16c0-5.85 4.76-10.61 10.61-10.61 5.85 0 10.6 4.76 10.6 10.61 0 5.85-4.75 10.62-10.6 10.62zm5.82-7.95c-.32-.16-1.89-.93-2.18-1.04-.29-.11-.5-.16-.72.16-.21.32-.82 1.04-1.01 1.25-.19.21-.37.24-.69.08-.32-.16-1.35-.5-2.57-1.59-.95-.85-1.59-1.9-1.78-2.22-.19-.32-.02-.49.14-.65.14-.14.32-.37.48-.56.16-.19.21-.32.32-.53.11-.21.05-.4-.03-.56-.08-.16-.72-1.73-.98-2.37-.26-.62-.52-.54-.72-.55h-.61c-.21 0-.56.08-.85.4-.29.32-1.12 1.09-1.12 2.66s1.15 3.09 1.31 3.3c.16.21 2.26 3.45 5.47 4.84.76.33 1.36.53 1.82.67.77.24 1.47.21 2.02.13.62-.09 1.89-.77 2.16-1.52.27-.75.27-1.39.19-1.52-.08-.13-.29-.21-.61-.37z" />
  </svg>
);

export const FloatingWhatsAppButton: React.FC = () => {
  return (
    <a
      href={WHATSAPP_SUPPORT_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Suporte WhatsApp"
      title="Suporte WhatsApp"
      className="fixed right-4 bottom-18 z-40 flex h-13 w-13 items-center justify-center rounded-full border-2 border-white/20 bg-[#25D366] text-white shadow-lg transition-transform hover:scale-105 hover:bg-[#20BD5A] active:scale-95 sm:right-6 sm:bottom-20"
    >
      <WhatsAppIcon className="h-7 w-7" />
    </a>
  );
};
