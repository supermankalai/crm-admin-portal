import type { Metadata } from "next";
import { Archivo } from "next/font/google";
import { headers } from "next/headers";
import { Toaster } from "sonner";
import "./globals.css";

// One font for the whole web app, self-hosted by next/font (CSP allows only 'self' fonts).
// latin-ext carries the rupee sign.
const archivo = Archivo({ subsets: ["latin", "latin-ext"], variable: "--font-archivo", display: "swap" });

export const metadata: Metadata = {
  title: { default: "GymPilot", template: "%s · GymPilot" },
  description: "Multi-tenant gym management platform",
};

// Applies the saved theme before first paint to avoid a flash. Light is the
// default; dark only when the user picked it with the theme toggle (the
// device's dark-mode setting is deliberately ignored).
const themeScript = `try{if(localStorage.getItem("theme")==="dark")document.documentElement.classList.add("dark")}catch(e){}`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en" className={archivo.variable} suppressHydrationWarning>
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="font-sans">
        {children}
        <Toaster richColors position="top-right" />
      </body>
    </html>
  );
}
