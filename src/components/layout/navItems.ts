import {
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  ClipboardList,
  CreditCard,
  FileText,
  FileSpreadsheet,
  LayoutGrid,
  Package,
  Plug,
  Settings,
  Shield,
  Sparkles,
  Upload,
  Users,
  UsersRound,
} from "lucide-react";

export type NavItem = {
  to: string;
  label: string;
  title: string;
  icon: typeof LayoutGrid;
  group: string;
  /** Visible only to the platform team. */
  adminOnly?: boolean;
};

export const navItems: NavItem[] = [
  { to: "/dashboard", label: "İcmal", title: "İcmal", icon: LayoutGrid, group: "Əsas" },
  { to: "/business-profile", label: "Biznes profili", title: "Biznes profili", icon: Building2, group: "Əsas" },
  { to: "/sales", label: "Satışlar və idxal", title: "Satışlar və idxal", icon: Upload, group: "Əsas" },
  {
    to: "/inventory",
    label: "Anbar və məhsullar",
    title: "Anbar və məhsul satışları",
    icon: Package,
    group: "Əsas",
  },
  { to: "/contracts", label: "Müqavilələr", title: "Müqavilələr", icon: FileText, group: "Sənədlər" },
  { to: "/invoices", label: "Qaimələr", title: "Qaimələr", icon: FileSpreadsheet, group: "Sənədlər" },
  { to: "/counterparties", label: "Kontragentlər", title: "Kontragentlər", icon: UsersRound, group: "Sənədlər" },
  { to: "/tax-calendar", label: "Vergi təqvimi", title: "Vergi təqvimi", icon: CalendarDays, group: "Maliyyə" },
  {
    to: "/tax-months",
    label: "Aylıq vergi hesabı",
    title: "Aylar üzrə vergi hesablamaları",
    icon: FileSpreadsheet,
    group: "Maliyyə",
  },
  { to: "/analytics", label: "Maliyyə analitikası", title: "Maliyyə analitikası", icon: BarChart3, group: "Maliyyə" },
  { to: "/reports", label: "Hesabatlar", title: "Hesabatlar", icon: ClipboardList, group: "Maliyyə" },
  { to: "/trends", label: "AI trend siqnalları", title: "AI trend siqnalları", icon: Sparkles, group: "Süni intellekt" },
  { to: "/stock", label: "Stok və qiymət", title: "Stok və qiymət tövsiyələri", icon: Package, group: "Süni intellekt" },
  { to: "/copilot", label: "AI köməkçi", title: "AI köməkçi", icon: Sparkles, group: "Süni intellekt" },
  { to: "/team", label: "Komanda", title: "Komanda", icon: Users, group: "İdarəetmə" },
  { to: "/integrations", label: "İnteqrasiyalar", title: "İnteqrasiyalar", icon: Plug, group: "İdarəetmə" },
  { to: "/billing", label: "Abunəlik", title: "Abunəlik və ödənişlər", icon: CreditCard, group: "İdarəetmə" },
  { to: "/admin", label: "Admin", title: "Platforma idarəetməsi", icon: Shield, group: "İdarəetmə", adminOnly: true },
  { to: "/notifications", label: "Bildirişlər", title: "Bildirişlər", icon: Bell, group: "İdarəetmə" },
  { to: "/settings", label: "Tənzimləmələr", title: "Tənzimləmələr", icon: Settings, group: "İdarəetmə" },
];

export const navGroups = ["Əsas", "Sənədlər", "Maliyyə", "Süni intellekt", "İdarəetmə"];
