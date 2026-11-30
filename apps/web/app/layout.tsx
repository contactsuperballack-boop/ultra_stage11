import type { Metadata } from "next";
import { Providers } from "./providers";
import "./globals.css";

export const metadata: Metadata = {
  title: "ULTRA — Verified Property Marketplace, Abuja",
  description: "Explore homes, plots and rentals in Abuja on ULTRA, the Verified Property Marketplace. Review information is shown clearly so buyers can make informed enquiries.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
