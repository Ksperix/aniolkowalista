import { Lexend, Montserrat } from 'next/font/google';
import './globals.css';

const lexend = Lexend({
  subsets: ['latin', 'latin-ext'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-lexend',
  display: 'swap',
});

const montserrat = Montserrat({
  subsets: ['latin', 'latin-ext'],
  weight: ['700', '800', '900'],
  variable: '--font-montserrat',
  display: 'swap',
});

export const metadata = {
  title: 'Aniołkowa Lista Podpowiedzi',
  description: 'Szybkie losowanie osoby do Aniołkowej Listy Podpowiedzi.',
  icons: {
    icon: [{ url: '/PRESENT.png', type: 'image/png' }],
    shortcut: '/PRESENT.png',
    apple: [{ url: '/PRESENT.png', type: 'image/png' }],
  },
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#f5f6fa',
};

export default function RootLayout({ children }) {
  return (
    <html lang="pl" className={`${lexend.variable} ${montserrat.variable}`}>
      <body>{children}</body>
    </html>
  );
}
