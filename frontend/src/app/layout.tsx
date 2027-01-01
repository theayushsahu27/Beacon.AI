import type { Metadata } from "next";
import { ThemeProvider } from "@/components/ui/animated-theme-toggler";
import "./globals.css";

export const metadata: Metadata = {
  title: "Beacon | Incident Response",
  description:
    "A calm, connected workspace for incident response and escalation.",
  icons: {
    icon: "/beacon-spark.png",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
