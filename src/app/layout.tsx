import type { Metadata, Viewport } from "next";
import "katex/dist/katex.min.css";
import "highlight.js/styles/github-dark.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Classroom AI — Learn Anything, Deeply",
  description:
    "An AI-powered interactive learning experience with a dynamic knowledge mindmap",
};

export const viewport: Viewport = {
  themeColor: "#0d1117",
  // Shrinks the page above the on-screen keyboard instead of hiding the chat box
  interactiveWidget: "resizes-content",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="h-full">
      <body className="h-full overflow-hidden bg-bg text-text-primary">
        {children}
      </body>
    </html>
  );
}
