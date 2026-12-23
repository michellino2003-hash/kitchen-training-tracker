import Script from "next/script";

export const metadata = {
  title: "Kitchen Crew Tracker",
  description: "Track kitchen station training, trainer assignments, and weekly progress.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link
          rel="icon"
          href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%23005596'/%3E%3Ctext x='16' y='22' font-size='14' font-weight='700' text-anchor='middle' fill='white' font-family='sans-serif'%3EKC%3C/text%3E%3C/svg%3E"
        />
        <link rel="stylesheet" href="/styles.css" />
      </head>
      <body>
        {children}
        <Script src="/logic.js" strategy="beforeInteractive" />
        <Script src="/app.js" strategy="afterInteractive" />
      </body>
    </html>
  );
}
