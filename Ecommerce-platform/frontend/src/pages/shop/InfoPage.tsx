import React from "react";
import { Link, useLocation } from "react-router-dom";
import {
  HelpCircle,
  ShoppingBag,
  CreditCard,
  Truck,
  Store,
  FileText,
  ShieldCheck,
  MessageCircleQuestion,
  Phone,
  Mail,
  MapPin,
  ChevronRight,
} from "lucide-react";
import { useWebsiteContent } from "@/hooks/useSystemSettings";
import {
  createBlankInfoPage,
  normalizePagePath,
} from "@/shared/config/websiteContent";

const PAGE_ICONS: Record<string, React.ReactNode> = {
  "/help": <HelpCircle size={22} className="text-[#ee4d2d]" />,
  "/guide/shopping": <ShoppingBag size={22} className="text-[#ee4d2d]" />,
  "/guide/payment": <CreditCard size={22} className="text-[#ee4d2d]" />,
  "/guide/shipping": <Truck size={22} className="text-[#ee4d2d]" />,
  "/about": <Store size={22} className="text-[#ee4d2d]" />,
  "/terms": <FileText size={22} className="text-[#ee4d2d]" />,
  "/privacy": <ShieldCheck size={22} className="text-[#ee4d2d]" />,
  "/faq": <MessageCircleQuestion size={22} className="text-[#ee4d2d]" />,
};

export const InfoPage: React.FC<{ pagePath?: string }> = ({ pagePath }) => {
  const location = useLocation();
  const websiteContent = useWebsiteContent();
  const { footer, infoPages } = websiteContent;

  const activePath = normalizePagePath(pagePath || location.pathname);
  const allFooterLinks = [
    ...footer.customerCareLinks,
    ...footer.aboutLinks,
    ...(footer.faqPath ? [{ label: footer.faqLabel || "Câu hỏi thường gặp", path: footer.faqPath }] : []),
  ];
  const matchedLink = allFooterLinks.find(
    (item) => normalizePagePath(item.path) === activePath
  );

  const config =
    infoPages[activePath] ||
    (matchedLink ? createBlankInfoPage(matchedLink.label) : infoPages["/help"]);

  const sidebarItems = allFooterLinks
    .filter((item) => normalizePagePath(item.path) !== "/blogs")
    .filter(
      (item, idx, arr) =>
        arr.findIndex((other) => normalizePagePath(other.path) === normalizePagePath(item.path)) === idx
    );

  return (
    <div className="min-h-[70vh] bg-[#f8f7f4] dark:bg-slate-950 py-8 sm:py-10 px-4 sm:px-6">
      <div className="max-w-6xl mx-auto">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Navigation */}
          <aside className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-2xl border border-gray-200 dark:border-slate-800 p-5 shadow-sm">
            <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400 dark:text-slate-500 mb-3">
              Thông tin &amp; Hỗ trợ
            </h3>
            <nav className="space-y-1">
              {sidebarItems.map((item) => {
                const itemPath = normalizePagePath(item.path);
                const isActive = activePath === itemPath;
                return (
                  <Link
                    key={itemPath}
                    to={itemPath}
                    className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                      isActive
                        ? "bg-orange-50 dark:bg-orange-950/40 text-[#ee4d2d] font-semibold"
                        : "text-gray-700 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-800"
                    }`}
                  >
                    <span>{item.label}</span>
                    <ChevronRight size={15} className={isActive ? "text-[#ee4d2d]" : "text-gray-400"} />
                  </Link>
                );
              })}
            </nav>

            <div className="mt-6 pt-5 border-t border-gray-100 dark:border-slate-800 space-y-2.5 text-xs text-gray-600 dark:text-slate-400">
              <p className="font-bold text-gray-900 dark:text-slate-200 uppercase tracking-wide">
                Liên hệ nhanh
              </p>
              <div className="flex items-center gap-2">
                <Phone size={14} className="text-[#ee4d2d] shrink-0" />
                <span>Hotline: {footer.hotline}</span>
              </div>
              <div className="flex items-center gap-2">
                <Mail size={14} className="text-[#ee4d2d] shrink-0" />
                <span>{footer.supportEmail}</span>
              </div>
              <div className="flex items-start gap-2">
                <MapPin size={14} className="text-[#ee4d2d] shrink-0 mt-0.5" />
                <span>{footer.officeAddress}</span>
              </div>
            </div>
          </aside>

          {/* Main Content */}
          <main className="lg:col-span-8 bg-white dark:bg-slate-900 rounded-2xl border border-gray-200 dark:border-slate-800 p-6 sm:p-8 shadow-sm">
            <div className="flex items-start gap-3.5 pb-6 border-b border-gray-100 dark:border-slate-800">
              <div className="w-11 h-11 rounded-xl bg-orange-50 dark:bg-orange-950/50 flex items-center justify-center shrink-0">
                {PAGE_ICONS[activePath] || <FileText size={22} className="text-[#ee4d2d]" />}
              </div>
              <div>
                <span className="text-xs font-semibold uppercase tracking-wider text-[#ee4d2d]">
                  {config.category}
                </span>
                <h1 className="text-2xl font-bold text-gray-900 dark:text-slate-100 mt-0.5">
                  {config.title}
                </h1>
                <p className="text-sm text-gray-500 dark:text-slate-400 mt-1">
                  {config.subtitle}
                </p>
              </div>
            </div>

            <div className="mt-6 space-y-6">
              {config.sections.map((section, idx) => (
                <section key={`${section.heading}-${idx}`} className="space-y-3">
                  <h2 className="text-base font-bold text-gray-900 dark:text-slate-100">
                    {section.heading}
                  </h2>
                  <ul className="space-y-2.5 text-sm text-gray-600 dark:text-slate-300 leading-relaxed">
                    {section.items
                      .filter((item) => item.trim().length > 0)
                      .map((item, iIdx) => (
                        <li key={`${iIdx}-${item}`} className="flex items-start gap-2.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#ee4d2d] mt-2 shrink-0" />
                          <span>{item}</span>
                        </li>
                      ))}
                  </ul>
                </section>
              ))}
            </div>
          </main>
        </div>
      </div>
    </div>
  );
};

export default InfoPage;
