import type { Metadata } from "next";
import "./electricity.css";

export const metadata: Metadata = {
  title: "Electricity Bills",
  description: "Prepaid main meter and sub-meter billing.",
  robots: { index: false, follow: false },
};

export default function ElectricityLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="elec-page">
      <div className="elec">{children}</div>
    </main>
  );
}
