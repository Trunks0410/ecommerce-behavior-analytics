export interface NavLinkItem {
  label: string;
  path: string;
}

export interface BannerSlideConfig {
  tag: string;
  title: string;
  subtitle: string;
  badge: string;
  buttonText: string;
  link: string;
  image: string;
  bgGradient: string;
}

export interface InfoSection {
  heading: string;
  items: string[];
}

export interface InfoPageData {
  category: string;
  title: string;
  subtitle: string;
  sections: InfoSection[];
}

export interface WebsiteContentConfig {
  header: {
    facebookUrl: string;
    instagramUrl: string;
    supportLabel: string;
    supportPath: string;
  };
  footer: {
    hotline: string;
    supportEmail: string;
    officeAddress: string;
    copyright: string;
    customerCareLinks: NavLinkItem[];
    aboutLinks: NavLinkItem[];
    faqLabel: string;
    faqPath: string;
  };
  banners: BannerSlideConfig[];
  infoPages: Record<string, InfoPageData>;
}

export const RESERVED_APP_PATHS = new Set([
  "/",
  "/blogs",
  "/products",
  "/daily-discover",
  "/vouchers",
  "/shops",
  "/cart",
  "/checkout",
  "/profile",
  "/notifications",
  "/orders",
  "/reviews",
  "/register-shop",
  "/auth/login",
  "/auth/register",
  "/vendor",
  "/admin",
]);

export function normalizePagePath(path: string): string {
  const cleaned = String(path || "").trim();
  if (!cleaned) return "/trang-moi";
  const withSlash = cleaned.startsWith("/") ? cleaned : `/${cleaned}`;
  return withSlash.length > 1 ? withSlash.replace(/\/+$/, "") : withSlash;
}

const LEGACY_KEY_TO_PATH: Record<string, string> = {
  help: "/help",
  shopping: "/guide/shopping",
  payment: "/guide/payment",
  shipping: "/guide/shipping",
  about: "/about",
  terms: "/terms",
  privacy: "/privacy",
  faq: "/faq",
};

export const DEFAULT_INFO_PAGES: Record<string, InfoPageData> = {
  "/help": {
    category: "Chăm sóc khách hàng",
    title: "Trung tâm trợ giúp MeeMart",
    subtitle: "Tổng hợp thông tin hỗ trợ mua sắm, thanh toán, giao nhận và xử lý đơn hàng dành cho khách hàng.",
    sections: [
      {
        heading: "1. Các chủ đề hỗ trợ phổ biến",
        items: [
          "Theo dõi trạng thái đơn hàng và hành trình vận chuyển UTE Express trong mục Đơn hàng của tôi.",
          "Hướng dẫn đặt hàng, áp dụng mã giảm giá và tách đơn khi mua từ nhiều gian hàng.",
          "Hỗ trợ thanh toán khi nhận hàng (COD), VNPay và chuyển khoản VietQR (SePay).",
          "Gửi yêu cầu đổi trả hàng khi sản phẩm bị lỗi, hư hỏng hoặc không đúng mô tả.",
        ],
      },
      {
        heading: "2. Kênh liên hệ hỗ trợ trực tiếp",
        items: [
          "Tổng đài chăm sóc khách hàng: 1900 1234 (08:00 – 21:00 hằng ngày).",
          "Email tiếp nhận yêu cầu: support@meemart.vn (phản hồi trong 24 giờ làm việc).",
          "Tham gia mục Diễn đàn trên thanh đầu trang để đặt câu hỏi, trao đổi kinh nghiệm và phản hồi ý kiến.",
        ],
      },
    ],
  },
  "/guide/shopping": {
    category: "Chăm sóc khách hàng",
    title: "Hướng dẫn mua hàng",
    subtitle: "Các bước tìm kiếm, lựa chọn sản phẩm và đặt hàng nhanh chóng trên MeeMart.",
    sections: [
      {
        heading: "1. Tìm kiếm và lựa chọn sản phẩm",
        items: [
          "Tìm sản phẩm theo từ khóa, danh mục, khoảng giá hoặc sử dụng tính năng tìm kiếm bằng hình ảnh.",
          "Kiểm tra kỹ thông tin mô tả, phân loại (màu sắc, kích thước), giá bán và đánh giá từ người mua trước.",
        ],
      },
      {
        heading: "2. Thêm vào giỏ hàng và đặt mua",
        items: [
          "Nhấn Thêm vào giỏ hàng hoặc Mua ngay để chuyển đến bước kiểm tra đơn hàng.",
          "Chọn địa chỉ nhận hàng, áp dụng mã giảm giá (nếu có) và chọn phương thức thanh toán phù hợp.",
          "Nếu giỏ hàng có sản phẩm từ nhiều gian hàng khác nhau, hệ thống tự động tách thành các đơn hàng theo từng gian hàng để giao nhận thuận tiện.",
        ],
      },
      {
        heading: "3. Theo dõi và nhận hàng",
        items: [
          "Theo dõi tiến trình xác nhận đơn, lấy hàng và giao hàng trong trang Lịch sử đơn hàng.",
          "Kiểm tra tình trạng kiện hàng khi nhận và đánh giá sản phẩm sau khi hoàn tất đơn.",
        ],
      },
    ],
  },
  "/guide/payment": {
    category: "Chăm sóc khách hàng",
    title: "Hướng dẫn thanh toán",
    subtitle: "Các phương thức thanh toán được hỗ trợ an toàn và linh hoạt tại MeeMart.",
    sections: [
      {
        heading: "1. Các phương thức thanh toán hỗ trợ",
        items: [
          "Thanh toán khi nhận hàng (COD): Khách hàng thanh toán trực tiếp tiền mặt cho nhân viên giao hàng khi nhận kiện hàng.",
          "Thanh toán qua cổng VNPay: Hỗ trợ thẻ ATM nội địa, thẻ quốc tế và ví điện tử qua cổng VNPay (môi trường thử nghiệm).",
          "Chuyển khoản nhanh VietQR (SePay): Quét mã QR ngân hàng để xác nhận thanh toán tự động theo mã đơn hàng.",
        ],
      },
      {
        heading: "2. Lưu ý khi thanh toán",
        items: [
          "Đơn hàng thanh toán trực tuyến chưa hoàn tất có thể thanh toán lại trong thời gian giữ đơn quy định.",
          "Mọi giao dịch hoàn tiền từ yêu cầu đổi trả hợp lệ được cập nhật minh bạch trên trạng thái đơn hàng của khách hàng.",
        ],
      },
    ],
  },
  "/guide/shipping": {
    category: "Chăm sóc khách hàng",
    title: "Thông tin vận chuyển",
    subtitle: "Quy trình giao nhận, tính phí vận chuyển và theo dõi hành trình qua UTE Express.",
    sections: [
      {
        heading: "1. Đơn vị vận chuyển và cước phí",
        items: [
          "MeeMart tích hợp đơn vị vận chuyển UTE Express (kết nối hệ thống Giao Hàng Nhanh) để xử lý lấy hàng và giao hàng toàn quốc.",
          "Phí vận chuyển và thời gian giao dự kiến được tính tự động dựa trên địa chỉ nhận hàng và trọng lượng đơn hàng tại bước thanh toán.",
        ],
      },
      {
        heading: "2. Theo dõi hành trình và xử lý sự cố",
        items: [
          "Khách hàng có thể xem chi tiết mã vận đơn và các mốc trạng thái (Chờ lấy hàng, Đã lấy hàng, Đang trung chuyển, Đang giao, Giao thành công) trực tiếp trong chi tiết đơn hàng.",
          "Trường hợp giao hàng không thành công, đơn hàng được ghi nhận lý do cụ thể để hỗ trợ giao lại hoặc chuyển hoàn theo quy định.",
        ],
      },
    ],
  },
  "/about": {
    category: "Về MeeMart",
    title: "Giới thiệu về MeeMart",
    subtitle: "Nền tảng thương mại điện tử đa gian hàng kết hợp trải nghiệm mua sắm thông minh.",
    sections: [
      {
        heading: "1. Tổng quan về nền tảng",
        items: [
          "MeeMart là sàn thương mại điện tử đa gian hàng kết nối người mua với các nhà bán hàng trên cùng một nền tảng.",
          "Hệ thống hỗ trợ tìm kiếm bằng từ khóa, tìm kiếm bằng hình ảnh và gợi ý sản phẩm phù hợp với nhu cầu của từng khách hàng.",
        ],
      },
      {
        heading: "2. Giá trị dành cho người dùng",
        items: [
          "Đối với khách hàng: Mua sắm thuận tiện, theo dõi đơn hàng minh bạch và tiếp cận nhanh sản phẩm phù hợp.",
          "Đối với nhà bán hàng: Quản lý gian hàng, sản phẩm, tồn kho, đơn hàng và doanh thu tập trung, dễ theo dõi.",
        ],
      },
    ],
  },
  "/terms": {
    category: "Về MeeMart",
    title: "Điều khoản sử dụng MeeMart",
    subtitle: "Quy định cơ bản dành cho khách hàng và nhà bán hàng khi sử dụng nền tảng.",
    sections: [
      {
        heading: "1. Quy định chung về tài khoản",
        items: [
          "Người dùng chịu trách nhiệm bảo mật thông tin đăng nhập và cung cấp thông tin liên hệ, địa chỉ giao hàng chính xác.",
          "Không sử dụng tài khoản cho các hành vi gian lận đơn hàng, đánh giá sai sự thật hoặc đăng tải nội dung vi phạm pháp luật.",
        ],
      },
      {
        heading: "2. Quy định về giao dịch và đổi trả",
        items: [
          "Nhà bán hàng có trách nhiệm giao đúng sản phẩm, số lượng và chất lượng như mô tả.",
          "Khách hàng có quyền gửi yêu cầu đổi trả nếu sản phẩm nhận được bị lỗi, hư hỏng trong quá trình vận chuyển hoặc không đúng với đơn đã đặt.",
        ],
      },
    ],
  },
  "/privacy": {
    category: "Về MeeMart",
    title: "Chính sách bảo mật",
    subtitle: "Cam kết bảo vệ thông tin cá nhân và dữ liệu giao dịch của người dùng trên MeeMart.",
    sections: [
      {
        heading: "1. Thông tin hệ thống thu thập",
        items: [
          "Thông tin tài khoản và giao hàng: Họ tên, email, số điện thoại và địa chỉ nhận hàng phục vụ xử lý đơn hàng.",
          "Dữ liệu tương tác mua sắm (xem sản phẩm, tìm kiếm, giỏ hàng) nhằm cải thiện chất lượng gợi ý sản phẩm phù hợp.",
        ],
      },
      {
        heading: "2. Nguyên tắc bảo vệ dữ liệu",
        items: [
          "Mật khẩu tài khoản được mã hóa an toàn trước khi lưu trữ trong cơ sở dữ liệu.",
          "Thông tin cá nhân của khách hàng chỉ được chia sẻ cho nhà bán hàng và đơn vị vận chuyển trong phạm vi cần thiết để giao nhận đơn hàng.",
        ],
      },
    ],
  },
  "/faq": {
    category: "Hỗ trợ nhanh",
    title: "Câu hỏi thường gặp",
    subtitle: "Giải đáp nhanh các thắc mắc phổ biến trong quá trình mua sắm tại MeeMart.",
    sections: [
      {
        heading: "1. Về đặt hàng và thanh toán",
        items: [
          "Vì sao đơn hàng của tôi bị tách thành nhiều mã đơn? — Khi bạn mua sản phẩm từ nhiều gian hàng khác nhau, hệ thống tự động tách theo từng gian hàng để mỗi shop đóng gói và giao vận độc lập.",
          "Tôi có thể thanh toán khi nhận hàng (COD) không? — Có. Bạn có thể chọn COD, VNPay hoặc chuyển khoản VietQR tại bước thanh toán.",
        ],
      },
      {
        heading: "2. Về giao hàng, đổi trả và diễn đàn",
        items: [
          "Làm sao theo dõi đơn đang giao? — Vào mục Đơn hàng của tôi, chọn đơn hàng cần xem để theo dõi mã vận đơn và lịch sử giao nhận UTE Express.",
          "Khi nào tôi có thể yêu cầu đổi trả? — Bạn có thể gửi yêu cầu đổi trả trực tiếp trong trang chi tiết đơn hàng khi đơn đã giao thành công và sản phẩm gặp lỗi hoặc sai mô tả.",
          "Tôi có thể đăng bài hỏi đáp hoặc phản hồi ở đâu? — Bạn có thể đăng bài trực tiếp tại mục Diễn đàn trên thanh đầu trang sau khi đăng nhập.",
        ],
      },
    ],
  },
};

export const DEFAULT_WEBSITE_CONTENT: WebsiteContentConfig = {
  header: {
    facebookUrl: "https://facebook.com",
    instagramUrl: "https://instagram.com",
    supportLabel: "Hỗ trợ",
    supportPath: "/help",
  },
  footer: {
    hotline: "1900 1234",
    supportEmail: "support@meemart.vn",
    officeAddress: "01 Đ. Võ Văn Ngân, Thủ Đức, Hồ Chí Minh",
    copyright: "© 2026 MeeMart Việt Nam. Bảo lưu mọi quyền.",
    customerCareLinks: [
      { label: "Trung tâm trợ giúp", path: "/help" },
      { label: "Hướng dẫn mua hàng", path: "/guide/shopping" },
      { label: "Thanh toán", path: "/guide/payment" },
      { label: "Vận chuyển", path: "/guide/shipping" },
    ],
    aboutLinks: [
      { label: "Giới thiệu về MeeMart", path: "/about" },
      { label: "Điều khoản MeeMart", path: "/terms" },
      { label: "Chính sách bảo mật", path: "/privacy" },
    ],
    faqLabel: "Câu hỏi thường gặp",
    faqPath: "/faq",
  },
  banners: [
    {
      tag: "SIÊU ƯU ĐÃI",
      title: "Gì Cũng Có, Mua Hết Ở MeeMart",
      subtitle: "Hàng ngàn sản phẩm chính hãng, voucher giảm giá hấp dẫn và giao hàng toàn quốc.",
      badge: "SALE 50%",
      buttonText: "MUA NGAY",
      link: "/products",
      bgGradient: "from-red-600 via-rose-500 to-amber-500",
      image: "https://images.unsplash.com/photo-1607082348824-0a96f2a4b9da?q=80&w=1200",
    },
    {
      tag: "XU HƯỚNG MỚI",
      title: "Phong Cách Thời Trang & Công Nghệ",
      subtitle: "Tìm kiếm thông minh bằng hình ảnh và gợi ý sản phẩm theo sở thích của bạn.",
      badge: "MỚI VỀ",
      buttonText: "KHÁM PHÁ",
      link: "/products?category=thoi-trang-nam",
      bgGradient: "from-blue-600 via-indigo-600 to-purple-600",
      image: "https://images.unsplash.com/photo-1550009158-9ebf69173e03?q=80&w=1200",
    },
    {
      tag: "ƯU ĐÃI THÀNH VIÊN",
      title: "Săn Voucher Mỗi Ngày Cùng MeeMart",
      subtitle: "Đặt hàng nhanh chóng, thanh toán linh hoạt COD, VNPay và VietQR.",
      badge: "HOT DEAL",
      buttonText: "XEM NGAY",
      link: "/vouchers",
      bgGradient: "from-amber-600 via-orange-500 to-rose-500",
      image: "https://images.unsplash.com/photo-1490481651871-ab68de25d43d?q=80&w=1200",
    },
  ],
  infoPages: DEFAULT_INFO_PAGES,
};

export function createBlankInfoPage(title: string, category = "Thông tin khác"): InfoPageData {
  return {
    category,
    title: title || "Trang thông tin mới",
    subtitle: "Nội dung đang được quản trị viên cập nhật.",
    sections: [
      {
        heading: "1. Thông tin chi tiết",
        items: ["Nhập nội dung mô tả cho trang này trong mục Quản lý nội dung Website."],
      },
    ],
  };
}

export function mergeWebsiteContent(
  raw?: Partial<WebsiteContentConfig> | null
): WebsiteContentConfig {
  if (!raw || typeof raw !== "object") return DEFAULT_WEBSITE_CONTENT;

  const mergedInfoPages: Record<string, InfoPageData> = { ...DEFAULT_INFO_PAGES };
  if (raw.infoPages && typeof raw.infoPages === "object") {
    for (const [k, v] of Object.entries(raw.infoPages)) {
      if (!v) continue;
      const mappedKey = LEGACY_KEY_TO_PATH[k] || normalizePagePath(k);
      mergedInfoPages[mappedKey] = v;
    }
  }

  return {
    header: {
      ...DEFAULT_WEBSITE_CONTENT.header,
      ...(raw.header || {}),
    },
    footer: {
      ...DEFAULT_WEBSITE_CONTENT.footer,
      ...(raw.footer || {}),
      customerCareLinks: Array.isArray(raw.footer?.customerCareLinks)
        ? raw.footer.customerCareLinks.filter((item) => normalizePagePath(item.path) !== "/blogs")
        : DEFAULT_WEBSITE_CONTENT.footer.customerCareLinks,
      aboutLinks: Array.isArray(raw.footer?.aboutLinks)
        ? raw.footer.aboutLinks
        : DEFAULT_WEBSITE_CONTENT.footer.aboutLinks,
    },
    banners:
      Array.isArray(raw.banners) && raw.banners.length > 0
        ? raw.banners
        : DEFAULT_WEBSITE_CONTENT.banners,
    infoPages: mergedInfoPages,
  };
}
