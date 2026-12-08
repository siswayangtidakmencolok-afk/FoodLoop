import Link from "next/link";
import { navItems } from "@/components/nav-items";
import { PageHeader } from "@/components/page-header";

export default function DashboardPage() {
  const modules = navItems.filter((item) => item.href !== "/");

  return (
    <div className="max-w-4xl">
      <PageHeader
        title="Dashboard"
        description="Kelola persediaan makanan dan pahami potensi surplus sebelum terbuang."
      />

      <p className="mb-6 rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
        FoodLoop masih dalam tahap fondasi. Belum ada data persediaan, sehingga
        belum ada ringkasan yang bisa ditampilkan.
      </p>

      <ul className="grid gap-4 sm:grid-cols-3">
        {modules.map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              className="block h-full rounded-lg border border-zinc-200 p-4 transition-colors hover:border-emerald-500 dark:border-zinc-800"
            >
              <span className="font-medium">{item.label}</span>
              <span className="mt-1 block text-sm text-zinc-600 dark:text-zinc-400">
                {item.description}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
