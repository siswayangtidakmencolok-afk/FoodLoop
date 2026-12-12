export type NavItem = {
  href: string;
  label: string;
  description: string;
};

export const navItems: readonly NavItem[] = [
  { href: "/", label: "Dashboard", description: "Ringkasan FoodLoop" },
  { href: "/inventory", label: "Inventory", description: "Persediaan makanan" },
  { href: "/insights", label: "Waste Insights", description: "Potensi surplus" },
  { href: "/assistant", label: "AI Assistant", description: "Bantuan berbasis data" },
  { href: "/food-check", label: "Cek Foto", description: "Kondisi visual makanan" },
  { href: "/reports", label: "Reports", description: "Prioritas & tindakan" },
];
