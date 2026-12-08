import './globals.css';

export const metadata = {
  title: 'KOSHTARGAH — Private Media Space',
  description: 'A private, subscription-based media library.'
};

export default function RootLayout({ children }) {
  return <html lang="fa" dir="rtl"><body>{children}</body></html>;
}
