import db from "../../database/models/index.js";
import { Op } from "sequelize";
import notificationService from "../notification/notification.service.js";
import vectorSearchService from "../product/vectorSearch.service.js";

const parseSecondaryIndustryIds = (raw) => {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0);
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0)
        : [];
    } catch {
      return [];
    }
  }
  return [];
};

const resolveShopIndustries = async (shopData, transaction = null, requirePrimary = false) => {
  const hasPrimaryId = shopData.primary_industry_id !== undefined && shopData.primary_industry_id !== null && shopData.primary_industry_id !== "";
  const hasIndustryText = typeof shopData.industry === "string" && shopData.industry.trim() !== "";

  if (!hasPrimaryId && !hasIndustryText) {
    if (requirePrimary) {
      throw new Error("Vui lòng chọn ngành hàng chính cho gian hàng");
    }
    return null;
  }

  let primaryCat = null;
  if (hasPrimaryId) {
    primaryCat = await db.Category.findOne({
      where: { id: Number(shopData.primary_industry_id), parent_id: null, is_active: true },
      transaction,
    });
  } else if (hasIndustryText) {
    primaryCat = await db.Category.findOne({
      where: { name: shopData.industry.trim(), parent_id: null, is_active: true },
      transaction,
    });
  }

  if (!primaryCat) {
    throw new Error("Ngành hàng chính không hợp lệ hoặc không còn hoạt động");
  }

  const rawSecondary = parseSecondaryIndustryIds(shopData.secondary_industry_ids).filter(
    (id) => id !== Number(primaryCat.id)
  );

  let validSecondaryIds = [];
  if (rawSecondary.length > 0) {
    const foundSecondary = await db.Category.findAll({
      where: { id: { [Op.in]: rawSecondary }, parent_id: null, is_active: true },
      attributes: ["id"],
      transaction,
    });
    const validSet = new Set(foundSecondary.map((c) => Number(c.id)));
    if (rawSecondary.some((id) => !validSet.has(id))) {
      throw new Error("Danh sách ngành hàng kinh doanh phụ chứa ngành hàng không hợp lệ");
    }
    validSecondaryIds = Array.from(validSet);
  }

  return {
    primary_industry_id: Number(primaryCat.id),
    secondary_industry_ids: validSecondaryIds,
    industry: primaryCat.name,
  };
};

const getDescendantCategoryIds = async (rootIds = [], transaction = null) => {
  const cleanRoots = rootIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0);
  if (cleanRoots.length === 0) return new Set();

  const allCategories = await db.Category.findAll({
    where: { is_active: true },
    attributes: ["id", "parent_id"],
    transaction,
  });

  const childrenMap = new Map();
  allCategories.forEach((c) => {
    const pid = c.parent_id ? Number(c.parent_id) : null;
    if (pid) {
      if (!childrenMap.has(pid)) childrenMap.set(pid, []);
      childrenMap.get(pid).push(Number(c.id));
    }
  });

  const allowed = new Set(cleanRoots);
  const queue = [...cleanRoots];
  while (queue.length > 0) {
    const curr = queue.shift();
    const children = childrenMap.get(curr) || [];
    for (const childId of children) {
      if (!allowed.has(childId)) {
        allowed.add(childId);
        queue.push(childId);
      }
    }
  }
  return allowed;
};

const registerShop = async (userId, shopData) => {
  const transaction = await db.sequelize.transaction();
  try {
    const existingShop = await db.Shop.findOne({
      where: {
        [Op.or]: [
          { vendor_id: userId },
          { shop_name: shopData.name },
        ],
      },
      paranoid: false,
      transaction,
    });

    const resolvedIndustries = await resolveShopIndustries(shopData, transaction, true);

    let shop;
    if (existingShop && existingShop.deleted_at) {
      await existingShop.restore({ transaction });
      shop = await existingShop.update({
        shop_name: shopData.name,
        shop_logo: shopData.avatar_url || existingShop.shop_logo,
        description: shopData.description || existingShop.description,
        industry: resolvedIndustries.industry,
        primary_industry_id: resolvedIndustries.primary_industry_id,
        secondary_industry_ids: resolvedIndustries.secondary_industry_ids,
        status: "PENDING",
      }, { transaction });
    } else if (existingShop && existingShop.status === "REJECTED") {
      shop = await existingShop.update({
        shop_name: shopData.name,
        shop_logo: shopData.avatar_url || existingShop.shop_logo,
        description: shopData.description || existingShop.description,
        industry: resolvedIndustries.industry,
        primary_industry_id: resolvedIndustries.primary_industry_id,
        secondary_industry_ids: resolvedIndustries.secondary_industry_ids,
        status: "PENDING",
      }, { transaction });
    } else if (existingShop) {
      throw new Error("Bạn đã có gian hàng hoặc tên gian hàng đã tồn tại");
    } else {
      shop = await db.Shop.create(
        {
          vendor_id: userId,
          shop_name: shopData.name,
          shop_logo: shopData.avatar_url || null,
          description: shopData.description || "",
          industry: resolvedIndustries.industry,
          primary_industry_id: resolvedIndustries.primary_industry_id,
          secondary_industry_ids: resolvedIndustries.secondary_industry_ids,
          status: "PENDING",
        },
        { transaction }
      );
    }

    await transaction.commit();

    try {
      await notificationService.createNotificationForRole(
        "admin",
        "Yêu cầu đăng ký gian hàng mới",
        `Gian hàng "${shopData.name}" đang chờ duyệt đăng ký hoạt động.`,
        "SHOP_STATUS"
      );
    } catch (notifErr) {
      console.error("Failed to create admin registration notification:", notifErr);
    }

    return shop;
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
};

let shopFollowersTableEnsured = false;
const ensureShopFollowersTable = async () => {
  if (shopFollowersTableEnsured) return;
  await db.sequelize.query(`
    CREATE TABLE IF NOT EXISTS shop_followers (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      user_id BIGINT NOT NULL,
      shop_id BIGINT NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_shop_followers_user_shop (user_id, shop_id),
      CONSTRAINT fk_shop_followers_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      CONSTRAINT fk_shop_followers_shop FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);
  shopFollowersTableEnsured = true;
};

const getShopProfile = async (shopId, currentUserId = null) => {
  const shop = await db.Shop.findByPk(shopId);
  if (!shop) return null;

  await ensureShopFollowersTable();

  const [productsCount, reviewsCount, followersCount, followRecord] = await Promise.all([
    db.Product.count({
      where: { shop_id: shopId, approval_status: "APPROVED" },
    }),
    db.ProductReview.count({
      include: [
        {
          model: db.Product,
          as: "product",
          where: { shop_id: shopId },
          required: true,
        },
      ],
    }),
    db.ShopFollower.count({
      where: { shop_id: shopId },
    }),
    currentUserId
      ? db.ShopFollower.findOne({
          where: { shop_id: shopId, user_id: currentUserId },
        })
      : Promise.resolve(null),
  ]);

  return {
    ...shop.toJSON(),
    productsCount,
    reviewsCount,
    followers_count: followersCount,
    followersCount,
    is_followed: Boolean(followRecord),
    isFollowed: Boolean(followRecord),
  };
};

const toggleFollowShop = async (userId, shopId) => {
  const shop = await db.Shop.findByPk(shopId);
  if (!shop) {
    throw new Error("Shop not found");
  }

  await ensureShopFollowersTable();

  const existing = await db.ShopFollower.findOne({
    where: { user_id: userId, shop_id: shopId },
  });

  let isFollowed = false;
  if (existing) {
    await existing.destroy();
    isFollowed = false;
  } else {
    await db.ShopFollower.create({ user_id: userId, shop_id: shopId });
    isFollowed = true;
  }

  const followersCount = await db.ShopFollower.count({
    where: { shop_id: shopId },
  });

  return {
    isFollowed,
    is_followed: isFollowed,
    followersCount,
    followers_count: followersCount,
  };
};

const formatFullAddress = (addr) => {
  if (!addr) return "";
  return [addr.street, addr.ward, addr.district, addr.province]
    .filter(Boolean)
    .join(", ");
};

const getShopByUserId = async (userId) => {
  const shop = await db.Shop.findOne({ where: { vendor_id: userId } });
  if (!shop) return null;

  const [pickupAddress, vendor] = await Promise.all([
    db.UserAddress.findOne({
      where: { user_id: userId },
      order: [["is_default", "DESC"], ["id", "ASC"]],
    }),
    db.User.findByPk(userId, { attributes: ["id", "phone", "email"] }),
  ]);

  const shopJson = shop.toJSON();
  const secondaryIds = parseSecondaryIndustryIds(shopJson.secondary_industry_ids);
  const allowedIndustryIds = Array.from(
    new Set(
      [shopJson.primary_industry_id ? Number(shopJson.primary_industry_id) : null, ...secondaryIds].filter(Boolean)
    )
  );

  let primaryIndustryName = shopJson.industry || "";
  let secondaryIndustries = [];
  if (allowedIndustryIds.length > 0) {
    const industryCats = await db.Category.findAll({
      where: { id: { [Op.in]: allowedIndustryIds } },
      attributes: ["id", "name"],
    });
    const catNameMap = new Map(industryCats.map((c) => [Number(c.id), c.name]));
    if (shopJson.primary_industry_id && catNameMap.has(Number(shopJson.primary_industry_id))) {
      primaryIndustryName = catNameMap.get(Number(shopJson.primary_industry_id));
    }
    secondaryIndustries = secondaryIds.map((id) => catNameMap.get(id)).filter(Boolean);
  }

  return {
    ...shopJson,
    name: shopJson.shop_name,
    avatar_url: shopJson.shop_logo,
    industry: primaryIndustryName,
    primary_industry_id: shopJson.primary_industry_id ? Number(shopJson.primary_industry_id) : null,
    secondary_industry_ids: secondaryIds,
    allowed_industry_ids: allowedIndustryIds,
    secondary_industries: secondaryIndustries,
    phone: pickupAddress?.phone || vendor?.phone || "",
    address: formatFullAddress(pickupAddress),
    pickupProvince: pickupAddress?.province || "",
    pickupDistrict: pickupAddress?.district || "",
    pickupWard: pickupAddress?.ward || "",
    pickupStreet: pickupAddress?.street || "",
    hasPickupAddress: Boolean(pickupAddress),
  };
};

const getTopShops = async (limit = 10) => {
  return await db.Shop.findAll({
    where: { status: "APPROVED" },
    order: [["rating", "DESC"]],
    limit: Number(limit) || 10,
    attributes: ["id", "shop_name", "shop_logo", "description", "rating", "status"],
  });
};

const updateShop = async (userId, shopData) => {
  const transaction = await db.sequelize.transaction();
  try {
    const shop = await db.Shop.findOne({ where: { vendor_id: userId }, transaction });
    if (!shop) throw new Error("Shop not found");

    const shopFields = {};
    const nextName = shopData.name ?? shopData.shop_name;
    if (nextName !== undefined && String(nextName).trim()) {
      shopFields.shop_name = String(nextName).trim();
    }
    if (shopData.description !== undefined) {
      shopFields.description = shopData.description;
    }
    if (
      shopData.primary_industry_id !== undefined ||
      shopData.secondary_industry_ids !== undefined ||
      shopData.industry !== undefined
    ) {
      const resolved = await resolveShopIndustries(
        {
          primary_industry_id:
            shopData.primary_industry_id !== undefined
              ? shopData.primary_industry_id
              : shop.primary_industry_id,
          secondary_industry_ids:
            shopData.secondary_industry_ids !== undefined
              ? shopData.secondary_industry_ids
              : shop.secondary_industry_ids,
          industry: shopData.industry,
        },
        transaction,
        true
      );
      shopFields.primary_industry_id = resolved.primary_industry_id;
      shopFields.secondary_industry_ids = resolved.secondary_industry_ids;
      shopFields.industry = resolved.industry;
    }
    const nextLogo = shopData.avatar_url ?? shopData.shop_logo;
    if (nextLogo !== undefined) {
      shopFields.shop_logo = nextLogo;
    }

    if (Object.keys(shopFields).length > 0) {
      await shop.update(shopFields, { transaction });
    }

    const hasStructuredPickup =
      Boolean(shopData.pickupProvince?.trim()) &&
      Boolean(shopData.pickupWard?.trim()) &&
      Boolean(shopData.pickupStreet?.trim());
    const hasPlainAddress = Boolean(shopData.address && String(shopData.address).trim());

    if (hasStructuredPickup || hasPlainAddress) {
      let province = String(shopData.pickupProvince || "").trim();
      let district = String(shopData.pickupDistrict || "").trim();
      let ward = String(shopData.pickupWard || "").trim();
      let street = String(shopData.pickupStreet || "").trim();

      if (!hasStructuredPickup && hasPlainAddress) {
        const parts = String(shopData.address)
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        if (parts.length >= 3) {
          street = parts[0];
          ward = parts[1];
          province = parts[parts.length - 1];
          district = parts.length >= 4 ? parts[parts.length - 2] : "";
        } else {
          street = String(shopData.address).trim();
          ward = ward || "Phường Bến Nghé";
          province = province || "TP. Hồ Chí Minh";
        }
      }

      const vendor = await db.User.findByPk(userId, { attributes: ["id", "phone"], transaction });
      const phone = String(shopData.phone || vendor?.phone || "0900000000").trim();
      const receiverName = shopFields.shop_name || shop.shop_name;

      const existingAddress = await db.UserAddress.findOne({
        where: { user_id: userId },
        order: [["is_default", "DESC"], ["id", "ASC"]],
        transaction,
      });

      if (existingAddress) {
        await existingAddress.update(
          {
            receiver_name: receiverName,
            phone,
            province,
            district,
            ward,
            street,
            is_default: true,
          },
          { transaction }
        );
      } else {
        await db.UserAddress.create(
          {
            user_id: userId,
            receiver_name: receiverName,
            phone,
            province,
            district,
            ward,
            street,
            is_default: true,
          },
          { transaction }
        );
      }
    }

    await transaction.commit();
    return await getShopByUserId(userId);
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
};

const getShopStatistics = async (shopId, range = "7d") => {
  const validRange = ["7d", "15d", "30d"].includes(range) ? range : "7d";
  const orderItems = await db.OrderItem.findAll({
    include: [
      {
        model: db.ShopOrder,
        as: "shopOrder",
        where: { shop_id: shopId, status: { [Op.ne]: "CANCELLED" } },
        required: true,
      },
    ],
  });

  // Lấy các yêu cầu trả hàng đã thành công để trừ doanh thu biểu đồ
  const completedReturns = await db.ReturnRequest.findAll({
    where: {
      status: ["COMPLETED", "RESOLVED_BY_ADMIN"]
    },
    include: [
      {
        model: db.ShopOrder,
        as: "shopOrder",
        where: { shop_id: shopId, status: "RETURNED" },
        required: true
      },
      {
        model: db.ReturnItem,
        as: "items",
        include: [{ model: db.OrderItem, as: "orderItem" }]
      }
    ]
  });

  const returnedAmountByOrder = {};
  completedReturns.forEach(req => {
    let reqTotal = 0;
    req.items.forEach(item => {
      reqTotal += Number.parseFloat(item.quantity * item.orderItem.unit_price || 0);
    });
    returnedAmountByOrder[req.shop_order_id] = reqTotal;
  });

  // Đếm đơn hàng độc nhất
  const orderIds = new Set();
  orderItems.forEach((item) => {
    orderIds.add(item.shop_order_id);
  });

  const productsCount = await db.Product.count({
    where: { shop_id: shopId, approval_status: "APPROVED" },
  });

  // Tính toán chuỗi doanh thu theo bộ lọc (7d / 30d / this_month) + kỳ trước để so sánh
  const now = new Date();
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);
  const todayEnd = new Date(now);
  todayEnd.setHours(23, 59, 59, 999);

  const yesterdayStart = new Date(todayStart);
  yesterdayStart.setDate(yesterdayStart.getDate() - 1);
  const yesterdayEnd = new Date(todayEnd);
  yesterdayEnd.setDate(yesterdayEnd.getDate() - 1);

  const calcRangeNetRevenue = (startDate, endDate) => {
    let total = 0;
    const matchedOrders = new Set();
    for (const item of orderItems) {
      const itemDate = new Date(item.shopOrder.created_at);
      if (itemDate >= startDate && itemDate <= endDate) {
        total += Number.parseFloat(item.unit_price * item.quantity || 0);
        matchedOrders.add(item.shop_order_id);
      }
    }
    matchedOrders.forEach((orderId) => {
      if (returnedAmountByOrder[orderId]) {
        total -= returnedAmountByOrder[orderId];
      }
    });
    return { total: Math.max(0, total), ordersCount: matchedOrders.size };
  };

  const calcStatusRevenue = (allowedStatuses) => {
    let total = 0;
    const matchedOrders = new Set();
    for (const item of orderItems) {
      if (allowedStatuses.includes(item.shopOrder.status)) {
        total += Number.parseFloat(item.unit_price * item.quantity || 0);
        matchedOrders.add(item.shop_order_id);
      }
    }
    matchedOrders.forEach((orderId) => {
      if (returnedAmountByOrder[orderId]) {
        total -= returnedAmountByOrder[orderId];
      }
    });
    return Math.max(0, total);
  };

  const deliveredRevenue = calcStatusRevenue(["DELIVERED", "COMPLETED"]);
  const estimatedPendingRevenue = calcStatusRevenue([
    "PENDING",
    "CONFIRMED",
    "PREPARING",
    "READY_FOR_PICKUP",
    "PICKED_UP",
    "IN_TRANSIT",
    "DELIVERING",
    "SHIPPING",
  ]);

  const todayStats = calcRangeNetRevenue(todayStart, todayEnd);
  const yesterdayStats = calcRangeNetRevenue(yesterdayStart, yesterdayEnd);
  const todayRevenue = todayStats.total;
  const yesterdayRevenue = yesterdayStats.total;
  const todayOrdersCount = todayStats.ordersCount;

  const dayCount = validRange === "30d" ? 30 : validRange === "15d" ? 15 : 7;

  const dailyRevenue = Array(dayCount).fill(0);
  const dailyLabels = Array(dayCount).fill("");

  for (let i = 0; i < dayCount; i++) {
    const dayStart = new Date(todayStart);
    dayStart.setDate(todayStart.getDate() - (dayCount - 1 - i));
    const dayEnd = new Date(dayStart);
    dayEnd.setHours(23, 59, 59, 999);

    const dd = String(dayStart.getDate()).padStart(2, "0");
    const mm = String(dayStart.getMonth() + 1).padStart(2, "0");
    dailyLabels[i] = `${dd}/${mm}`;

    dailyRevenue[i] = calcRangeNetRevenue(dayStart, dayEnd).total;
  }

  const prevStart = new Date(todayStart);
  prevStart.setDate(todayStart.getDate() - dayCount * 2 + 1);
  const prevEnd = new Date(todayStart);
  prevEnd.setDate(todayStart.getDate() - dayCount);
  prevEnd.setHours(23, 59, 59, 999);

  const periodRevenue = dailyRevenue.reduce((sum, v) => sum + v, 0);
  const previousPeriodRevenue = calcRangeNetRevenue(prevStart, prevEnd).total;
  const periodChangePct =
    previousPeriodRevenue > 0
      ? Number((((periodRevenue - previousPeriodRevenue) / previousPeriodRevenue) * 100).toFixed(1))
      : null;
  const previousPeriodAvgDaily = dayCount > 0 ? Math.round(previousPeriodRevenue / dayCount) : 0;

  const commentsCount = db.sequelize.models.ProductReview
    ? await db.sequelize.models.ProductReview.count({
      include: [
        {
          model: db.Product,
          as: "product",
          where: { shop_id: shopId },
          required: true,
        },
      ],
    })
    : 12;

  const [wallet] = await db.ShopWallet.findOrCreate({
    where: { shop_id: shopId },
    defaults: { balance: 0, pending_balance: 0, total_earned: 0 }
  });

  const approvedWithdrawals = await db.ShopPayout.sum("amount", {
    where: { shop_id: shopId, status: "COMPLETED" }
  }) || 0;

  const availableBalance = Number.parseFloat(wallet.balance || 0);

  // Thống kê danh sách việc cần làm (To-Do List) trực tiếp từ DB (tối ưu bằng SQL đếm trực tiếp)
  const [
    pendingOrdersCount,
    toPackCount,
    pendingReturnsCount,
    lowStockRows,
    unrepliedReviewsCount,
  ] = await Promise.all([
    db.ShopOrder.count({
      where: { shop_id: shopId, status: "PENDING" },
    }),
    db.ShopOrder.count({
      where: { shop_id: shopId, status: { [Op.in]: ["CONFIRMED", "PREPARING"] } },
    }),
    db.ReturnRequest.count({
      where: { status: { [Op.in]: ["PENDING", "RETURN_PENDING"] } },
      include: [
        {
          model: db.ShopOrder,
          as: "shopOrder",
          where: { shop_id: shopId },
          required: true,
        },
      ],
    }),
    db.sequelize.query(
      `SELECT COUNT(*) AS lowStockCount
       FROM (
         SELECT p.id
         FROM products p
         LEFT JOIN product_variants pv ON pv.product_id = p.id
         WHERE p.shop_id = :shopId
           AND p.approval_status = 'APPROVED'
           AND p.deleted_at IS NULL
         GROUP BY p.id
         HAVING COALESCE(SUM(pv.stock_quantity), 0) <= 5
       ) AS low_stock_products`,
      {
        replacements: { shopId },
        type: db.Sequelize.QueryTypes.SELECT,
      },
    ),
    db.sequelize.models.ProductReview
      ? db.sequelize.models.ProductReview.count({
          where: {
            [Op.or]: [{ vendor_reply: null }, { vendor_reply: "" }],
          },
          include: [
            {
              model: db.Product,
              as: "product",
              where: { shop_id: shopId },
              required: true,
            },
          ],
        })
      : Promise.resolve(0),
  ]);

  const lowStockCount = Number(lowStockRows?.[0]?.lowStockCount || 0);

  // Tổng hợp trạng thái đơn hàng + Top sản phẩm bán chạy + Sản phẩm sắp hết hàng (realtime DB)
  const [statusRows, topProductRows, lowStockListRows] = await Promise.all([
    db.ShopOrder.findAll({
      where: { shop_id: shopId },
      attributes: [
        "status",
        [db.Sequelize.fn("COUNT", db.Sequelize.col("id")), "cnt"],
      ],
      group: ["status"],
      raw: true,
    }),
    db.sequelize.query(
      `SELECT p.id, p.name,
              COALESCE(SUM(oi.quantity), 0) AS totalSold,
              COALESCE(SUM(oi.quantity * oi.unit_price), 0) AS totalRevenue,
              (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC, pi.sort_order ASC LIMIT 1) AS imageUrl
       FROM order_items oi
       INNER JOIN shop_orders so ON so.id = oi.shop_order_id
       INNER JOIN product_variants pv ON pv.id = oi.variant_id
       INNER JOIN products p ON p.id = pv.product_id
       WHERE so.shop_id = :shopId
         AND so.status NOT IN ('CANCELLED', 'RETURNED')
       GROUP BY p.id, p.name
       ORDER BY totalRevenue DESC, totalSold DESC
       LIMIT 5`,
      { replacements: { shopId }, type: db.Sequelize.QueryTypes.SELECT }
    ),
    db.sequelize.query(
      `SELECT p.id, p.name,
              COALESCE(SUM(pv.stock_quantity), 0) AS stockQuantity,
              (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC, pi.sort_order ASC LIMIT 1) AS imageUrl
       FROM products p
       LEFT JOIN product_variants pv ON pv.product_id = p.id
       WHERE p.shop_id = :shopId
         AND p.approval_status = 'APPROVED'
         AND p.deleted_at IS NULL
       GROUP BY p.id, p.name
       HAVING COALESCE(SUM(pv.stock_quantity), 0) <= 5
       ORDER BY stockQuantity ASC, p.id DESC
       LIMIT 5`,
      { replacements: { shopId }, type: db.Sequelize.QueryTypes.SELECT }
    ),
  ]);

  const statusMap = {};
  for (const row of statusRows) {
    statusMap[row.status] = Number(row.cnt || 0);
  }

  const revenueChangePct =
    yesterdayRevenue > 0
      ? Number((((todayRevenue - yesterdayRevenue) / yesterdayRevenue) * 100).toFixed(1))
      : null;

  return {
    revenue: Number.parseFloat(wallet.total_earned || 0),
    deliveredRevenue,
    estimatedPendingRevenue,
    todayRevenue,
    yesterdayRevenue,
    revenueChangePct,
    todayOrdersCount,
    chartRange: validRange,
    periodRevenue,
    previousPeriodRevenue,
    periodChangePct,
    previousPeriodAvgDaily,
    pendingBalance: Number.parseFloat(wallet.pending_balance || 0),
    availableBalance: availableBalance,
    withdrawnAmount: Number.parseFloat(approvedWithdrawals || 0),
    netRevenue: availableBalance,
    ordersCount: orderIds.size,
    productsCount,
    commentsCount,
    dailyRevenue,
    dailyLabels,
    orderStatusSummary: {
      pending: statusMap.PENDING || 0,
      confirmed: statusMap.CONFIRMED || 0,
      preparing: statusMap.PREPARING || 0,
      shipping: statusMap.SHIPPING || 0,
      delivered: (statusMap.DELIVERED || 0) + (statusMap.COMPLETED || 0),
      failed: statusMap.FAILED || 0,
      cancelled: statusMap.CANCELLED || 0,
    },
    topProducts: (topProductRows || []).map((r) => ({
      id: r.id,
      name: r.name,
      totalSold: Number(r.totalSold || 0),
      totalRevenue: Number(r.totalRevenue || 0),
      imageUrl: r.imageUrl || null,
    })),
    lowStockProducts: (lowStockListRows || []).map((r) => ({
      id: r.id,
      name: r.name,
      stockQuantity: Number(r.stockQuantity || 0),
      imageUrl: r.imageUrl || null,
    })),
    todoStats: {
      pendingOrdersCount,
      toPackCount,
      pendingReturnsCount,
      lowStockCount,
      unrepliedReviewsCount,
    },
  };
};

const getShopOrders = async (shopId) => {
  return await db.ShopOrder.findAll({
    where: { shop_id: shopId },
    include: [
      {
        model: db.OrderItem,
        as: "items",
      },
      {
        model: db.ParentOrder,
        as: "parentOrder",
        include: [
          {
            model: db.User,
            as: "user",
            attributes: ["id", "email"],
            include: [
              {
                model: db.UserProfile,
                as: "profile",
                attributes: ["full_name"],
              },
            ],
          }
        ]
      }
    ],
    order: [["created_at", "DESC"]],
  });
};

const createShopProduct = async (shopId, productData) => {
  const transaction = await db.sequelize.transaction();
  try {
    const {
      name,
      category_id,
      description,
      highlights,
      price,
      sale_price,
      gender,
      material,
      variants,
      images,
      is_new,
      is_featured,
    } = productData;

    if (!category_id) {
      throw new Error("Vui lòng chọn danh mục cụ thể cho sản phẩm");
    }
    const targetCategory = await db.Category.findOne({
      where: { id: Number(category_id), is_active: true },
      transaction,
    });
    if (!targetCategory) {
      throw new Error("Danh mục sản phẩm không tồn tại hoặc đã bị ẩn");
    }

    const shopRecord = await db.Shop.findByPk(shopId, {
      attributes: ["id", "primary_industry_id", "secondary_industry_ids"],
      transaction,
    });
    const shopAllowedRoots = [
      shopRecord?.primary_industry_id ? Number(shopRecord.primary_industry_id) : null,
      ...parseSecondaryIndustryIds(shopRecord?.secondary_industry_ids),
    ].filter(Boolean);

    if (shopAllowedRoots.length > 0) {
      const allowedCategoryIds = await getDescendantCategoryIds(shopAllowedRoots, transaction);
      if (!allowedCategoryIds.has(Number(category_id))) {
        throw new Error("Danh mục sản phẩm phải thuộc ngành hàng chính hoặc ngành hàng kinh doanh đã đăng ký của gian hàng");
      }
    }

    const slug =
      name
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/đ/g, "d")
        .replace(/[^a-z0-9\s-]/g, "")
        .replace(/\s+/g, "-") +
      "-" +
      Date.now();

    let finalPrice = price || 0;
    let finalSalePrice = sale_price || null;

    if (variants && variants.length > 0) {
      let lowestVariant = variants[0];
      let lowestEffPrice = Number(
        lowestVariant.sale_price !== undefined && lowestVariant.sale_price !== null && lowestVariant.sale_price !== ""
          ? lowestVariant.sale_price
          : lowestVariant.price
      );

      variants.forEach((v) => {
        const hasSale = v.sale_price !== undefined && v.sale_price !== null && v.sale_price !== "";
        const effPrice = Number(hasSale ? v.sale_price : v.price);
        if (effPrice < lowestEffPrice) {
          lowestEffPrice = effPrice;
          lowestVariant = v;
        }
      });

      finalPrice = Number(lowestVariant.price);
      finalSalePrice =
        lowestVariant.sale_price !== undefined && lowestVariant.sale_price !== null && lowestVariant.sale_price !== ""
          ? Number(lowestVariant.sale_price)
          : null;
    }

    const product = await db.Product.create(
      {
        name,
        category_id: category_id || null,
        slug,
        description: description || "",
        highlights: highlights || "",
        price: finalPrice,
        sale_price: finalSalePrice,
        gender: gender || "UNISEX",
        material: material || "",
        shop_id: shopId,
        approval_status: "PENDING",
        is_new: is_new !== undefined ? !!is_new : false,
        is_featured: is_featured !== undefined ? !!is_featured : false,
      },
      { transaction }
    );

    if (variants && variants.length > 0) {
      await db.ProductVariant.bulkCreate(
        variants.map((v, i) => ({
          product_id: product.id,
          sku: (v.sku && String(v.sku).trim()) || `SKU-${product.id}-${i + 1}`,
          size: v.size || "Free Size",
          color: v.color || "Default",
          price: v.price || 0,
          sale_price: v.sale_price !== undefined && v.sale_price !== null && v.sale_price !== "" ? Number(v.sale_price) : null,
          color_hex: v.color_hex || "#888888",
          image_url: v.image_url || null,
          stock_quantity: v.stock_quantity || 0,
          is_active: true,
        })),
        { transaction }
      );
    } else {
      await db.ProductVariant.create(
        {
          product_id: product.id,
          sku: `SKU-${product.id}-${Date.now()}`,
          size: "Free Size",
          color: "Default",
          color_hex: "#888888",
          price: price || 0,
          sale_price: sale_price || null,
          image_url: productData.image_url || null,
          stock_quantity: productData.stock_quantity || 10,
          is_active: true,
        },
        { transaction }
      );
    }

    let finalImages = [];
    if (images && images.length > 0) {
      finalImages.push(...images.map((img) => img.image_url));
    }
    if (variants && variants.length > 0) {
      variants.forEach((v) => {
        if (v.image_url && !finalImages.includes(v.image_url)) {
          finalImages.push(v.image_url);
        }
      });
    }

    if (finalImages.length > 0) {
      const primaryInputImage = images ? images.find((img) => img.is_primary) : null;
      const primaryUrl = primaryInputImage ? primaryInputImage.image_url : null;
      const activePrimaryUrl = finalImages.includes(primaryUrl) ? primaryUrl : finalImages[0];

      await db.ProductImage.bulkCreate(
        finalImages.map((imgUrl, i) => ({
          product_id: product.id,
          image_url: imgUrl,
          alt_text: product.name,
          sort_order: i,
          is_primary: imgUrl === activePrimaryUrl,
        })),
        { transaction }
      );
    } else {
      await db.ProductImage.create(
        {
          product_id: product.id,
          image_url: "https://images.unsplash.com/photo-1591047139829-d91aecb6caea?q=80&w=400",
          alt_text: product.name,
          sort_order: 0,
          is_primary: true,
        },
        { transaction }
      );
    }

    await transaction.commit();

    // Đồng bộ vector sản phẩm mới sang Vector Microservice (nếu đang chạy mode microservice)
    vectorSearchService.upsertProductVector(product.id).catch(() => {});

    try {
      const shop = await db.Shop.findByPk(shopId);
      await notificationService.createNotificationForRole(
        "admin",
        "Sản phẩm mới chờ phê duyệt",
        `Sản phẩm "${name}" của Shop "${shop?.shop_name || "Cửa hàng"}" đang chờ kiểm duyệt trước khi đăng bán.`,
        "PRODUCT_STATUS"
      );
    } catch (notifErr) {
      console.error("Failed to create manager product notification:", notifErr);
    }

    return product;
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
};

const updateShopProduct = async (shopId, productId, productData) => {
  const transaction = await db.sequelize.transaction();
  try {
    const product = await db.Product.findOne({
      where: { id: productId, shop_id: shopId },
      transaction,
    });
    if (!product) throw new Error("Product not found or not owned by shop");
    const {
      name,
      category_id,
      description,
      highlights,
      price,
      sale_price,
      gender,
      material,
      variants,
      images,
      approval_status,
      is_new,
      is_featured,
    } = productData;

    const effectiveCategoryId = category_id !== undefined ? category_id : product.category_id;
    if (!effectiveCategoryId) {
      throw new Error("Vui lòng chọn danh mục cụ thể cho sản phẩm");
    }
    if (category_id !== undefined) {
      const targetCategory = await db.Category.findOne({
        where: { id: Number(category_id), is_active: true },
        transaction,
      });
      if (!targetCategory) {
        throw new Error("Danh mục sản phẩm không tồn tại hoặc đã bị ẩn");
      }
      const shopRecord = await db.Shop.findByPk(shopId, {
        attributes: ["id", "primary_industry_id", "secondary_industry_ids"],
        transaction,
      });
      const shopAllowedRoots = [
        shopRecord?.primary_industry_id ? Number(shopRecord.primary_industry_id) : null,
        ...parseSecondaryIndustryIds(shopRecord?.secondary_industry_ids),
      ].filter(Boolean);

      if (shopAllowedRoots.length > 0) {
        const allowedCategoryIds = await getDescendantCategoryIds(shopAllowedRoots, transaction);
        if (!allowedCategoryIds.has(Number(category_id))) {
          throw new Error("Danh mục sản phẩm phải thuộc ngành hàng chính hoặc ngành hàng kinh doanh đã đăng ký của gian hàng");
        }
      }
    }

    let finalPrice = price !== undefined ? price : product.price;
    let finalSalePrice = sale_price !== undefined ? sale_price : product.sale_price;

    if (variants && variants.length > 0) {
      let lowestVariant = variants[0];
      let lowestEffPrice = Number(
        lowestVariant.sale_price !== undefined && lowestVariant.sale_price !== null && lowestVariant.sale_price !== ""
          ? lowestVariant.sale_price
          : lowestVariant.price
      );

      variants.forEach((v) => {
        const hasSale = v.sale_price !== undefined && v.sale_price !== null && v.sale_price !== "";
        const effPrice = Number(hasSale ? v.sale_price : v.price);
        if (effPrice < lowestEffPrice) {
          lowestEffPrice = effPrice;
          lowestVariant = v;
        }
      });

      finalPrice = Number(lowestVariant.price);
      finalSalePrice =
        lowestVariant.sale_price !== undefined && lowestVariant.sale_price !== null && lowestVariant.sale_price !== ""
          ? Number(lowestVariant.sale_price)
          : null;
    }

    let finalApprovalStatus = product.approval_status;
    if (product.approval_status === "APPROVED" || product.approval_status === "REJECTED") {
      finalApprovalStatus = "PENDING";
    }
    if (approval_status) {
      finalApprovalStatus = approval_status;
    }

    await product.update(
      {
        name: name || product.name,
        category_id: category_id || product.category_id,
        description: description !== undefined ? description : product.description,
        highlights: highlights !== undefined ? highlights : product.highlights,
        price: finalPrice,
        sale_price: finalSalePrice,
        gender: gender || product.gender,
        material: material !== undefined ? material : product.material,
        approval_status: finalApprovalStatus,
        is_new: is_new !== undefined ? !!is_new : product.is_new,
        is_featured: is_featured !== undefined ? !!is_featured : product.is_featured,
      },
      { transaction }
    );

    if (variants) {
      const existingVariants = await db.ProductVariant.findAll({
        where: { product_id: product.id },
        order: [["id", "ASC"]],
        transaction,
      });
      await db.ProductVariant.destroy({
        where: { product_id: product.id },
        transaction,
        force: true,
      });
      await db.ProductVariant.bulkCreate(
        variants.map((v, i) => {
          const incomingSku = typeof v.sku === "string" ? v.sku.trim() : "";
          const preservedSku = existingVariants[i]?.sku || "";
          return {
            product_id: product.id,
            sku: incomingSku || preservedSku || `SKU-${product.id}-${i + 1}`,
            size: v.size || "Free Size",
            color: v.color || "Default",
            price: v.price || 0,
            sale_price: v.sale_price !== undefined && v.sale_price !== null && v.sale_price !== "" ? Number(v.sale_price) : null,
            color_hex: v.color_hex || "#888888",
            image_url: v.image_url || null,
            stock_quantity: v.stock_quantity || 0,
            is_active: true,
          };
        }),
        { transaction }
      );
    }

    if (images) {
      await db.ProductImage.destroy({
        where: { product_id: product.id },
        transaction,
      });

      let finalImages = [];
      finalImages.push(...images.map((img) => img.image_url));

      const currentVariants = variants || (await db.ProductVariant.findAll({ where: { product_id: product.id }, transaction }));
      currentVariants.forEach((v) => {
        if (v.image_url && !finalImages.includes(v.image_url)) {
          finalImages.push(v.image_url);
        }
      });

      const primaryInputImage = images.find((img) => img.is_primary);
      const primaryUrl = primaryInputImage ? primaryInputImage.image_url : null;
      const activePrimaryUrl = finalImages.includes(primaryUrl) ? primaryUrl : finalImages[0];

      await db.ProductImage.bulkCreate(
        finalImages.map((imgUrl, i) => ({
          product_id: product.id,
          image_url: imgUrl,
          alt_text: product.name,
          sort_order: i,
          is_primary: imgUrl === activePrimaryUrl,
        })),
        { transaction }
      );
    }

    await transaction.commit();

    // Đồng bộ lại vector sản phẩm sau khi cập nhật sang Vector Microservice
    vectorSearchService.upsertProductVector(product.id).catch(() => {});

    try {
      if (finalApprovalStatus === "PENDING") {
        const shop = await db.Shop.findByPk(shopId);
        await notificationService.createNotificationForRole(
          "admin",
          "Sản phẩm cập nhật chờ phê duyệt",
          `Sản phẩm "${product.name}" của Shop "${shop?.shop_name || "Cửa hàng"}" vừa cập nhật và đang chờ kiểm duyệt lại.`,
          "PRODUCT_STATUS"
        );
      }
    } catch (notifErr) {
      console.error("Failed to create manager update product notification:", notifErr);
    }

    return product;
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
};

const deleteShopProduct = async (shopId, productId) => {
  const product = await db.Product.findOne({
    where: { id: productId, shop_id: shopId },
  });
  if (!product) throw new Error("Product not found or not owned by shop");
  await db.ProductVariant.destroy({ where: { product_id: product.id } });
  const deleted = await product.destroy();
  vectorSearchService.deleteProductVector(productId).catch(() => {});
  return deleted;
};

const getShopReviews = async (shopId) => {
  return await db.ProductReview.findAll({
    include: [
      {
        model: db.Product,
        as: "product",
        where: { shop_id: shopId },
        attributes: ["id", "name"],
        required: true,
      },
      {
        model: db.User,
        as: "user",
        attributes: ["id", "email"],
        include: [
          {
            model: db.UserProfile,
            as: "profile",
            attributes: ["full_name"],
          },
        ],
      },
    ],
    order: [["created_at", "DESC"]],
  });
};

const replyToReview = async (shopId, reviewId, vendorReply) => {
  const review = await db.ProductReview.findOne({
    where: { id: reviewId },
    include: [
      {
        model: db.Product,
        as: "product",
        where: { shop_id: shopId },
        required: true,
      }
    ]
  });

  if (!review) {
    throw new Error("Không tìm thấy đánh giá hoặc đánh giá không thuộc shop này");
  }

  review.vendor_reply = vendorReply;
  await review.save();
  return review;
};

const requestWithdrawal = async (shopId, withdrawData) => {
  const { amount, bank_name, account_number, account_name, note } = withdrawData;
  const normalizedNote = note ? String(note).trim() || null : null;
  const amt = Number.parseFloat(amount);
  if (Number.isNaN(amt) || amt <= 0) throw new Error("Số tiền rút không hợp lệ");
  if (amt < 100000) throw new Error("Số tiền rút tối thiểu là 100.000 VNĐ");
  if (!bank_name || !account_number || !account_name) throw new Error("Thiếu thông tin ngân hàng");

  const pendingPayout = await db.ShopPayout.findOne({
    where: {
      shop_id: shopId,
      status: { [Op.in]: ["PENDING", "PENDING_APPROVAL", "PROCESSING"] }
    }
  });
  if (pendingPayout) {
    throw new Error("Bạn đang có một yêu cầu rút tiền khác đang chờ xử lý. Vui lòng đợi hoàn tất yêu cầu trước đó.");
  }

  const [wallet] = await db.ShopWallet.findOrCreate({
    where: { shop_id: shopId },
    defaults: { balance: 0, pending_balance: 0, total_earned: 0 }
  });

  const availableBalance = Number.parseFloat(wallet.balance || 0);
  if (amt > availableBalance) {
    throw new Error("Số dư khả dụng không đủ để thực hiện giao dịch này");
  }

  const shop = await db.Shop.findByPk(shopId);
  if (!shop) throw new Error("Không tìm thấy Shop");

  let payout;
  const isAutoApprove = amt < 50000000;

  const transaction = await db.sequelize.transaction();
  try {
    // Luôn trừ số dư ví của shop khi tạo yêu cầu rút tiền
    await wallet.decrement('balance', { by: amt, transaction });

    if (isAutoApprove) {
      payout = await db.ShopPayout.create({
        shop_id: shopId,
        amount: amt,
        bank_name,
        bank_account: account_number,
        bank_account_name: account_name,
        note: normalizedNote,
        status: "COMPLETED"
      }, { transaction });
    } else {
      payout = await db.ShopPayout.create({
        shop_id: shopId,
        amount: amt,
        bank_name,
        bank_account: account_number,
        bank_account_name: account_name,
        note: normalizedNote,
        status: "PENDING_APPROVAL"
      }, { transaction });
    }

    await transaction.commit();

    try {
      if (shop.vendor_id) {
        await notificationService.createNotification(
          shop.vendor_id,
          isAutoApprove ? "Rút tiền thành công" : "Yêu cầu rút tiền đang chờ duyệt",
          isAutoApprove
            ? `Bạn đã rút thành công ${amt.toLocaleString()}₫ về tài khoản ngân hàng ${bank_name}.`
            : `Yêu cầu rút tiền trị giá ${amt.toLocaleString()}₫ về tài khoản ngân hàng ${bank_name} đã được tạo và đang chờ Admin phê duyệt.`,
          "PAYOUT_STATUS"
        );
      }
    } catch (notifErr) {
      console.error("Failed to create vendor notification:", notifErr);
    }

    try {
      await notificationService.createNotificationForRole(
        "admin",
        isAutoApprove ? "Yêu cầu rút tiền tự động thành công" : "Yêu cầu rút tiền mới cần phê duyệt",
        isAutoApprove
          ? `Gian hàng "${shop.shop_name}" vừa rút thành công số tiền ${amt.toLocaleString()}₫ về tài khoản ${bank_name}. Giao dịch đã được xử lý tự động.`
          : `Gian hàng "${shop.shop_name}" gửi yêu cầu rút số tiền lớn ${amt.toLocaleString()}₫. Vui lòng kiểm tra và phê duyệt.`,
        "PAYOUT_STATUS"
      );
      if (isAutoApprove) {
        await notificationService.createNotificationForRole(
          "admin",
          "Yêu cầu rút tiền tự động thành công",
          `Gian hàng "${shop.shop_name}" vừa rút thành công số tiền ${amt.toLocaleString()}₫ về tài khoản ${bank_name}. Giao dịch đã được xử lý tự động.`,
          "PAYOUT_STATUS"
        );
      }
    } catch (notifErr) {
      console.error("Failed to create admin/manager notification:", notifErr);
    }

    return payout;
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
};

const getShopProducts = async (shopId, options = {}) => {
  const { page = 1, limit = 5 } = options;
  const offset = (page - 1) * limit;

  const { count, rows } = await db.Product.findAndCountAll({
    where: { shop_id: shopId },
    include: [
      {
        model: db.ProductImage,
        as: "images",
        required: false,
      },
      {
        model: db.ProductVariant,
        as: "variants",
        required: false,
      },
    ],
    order: [["created_at", "DESC"]],
    limit: Number.parseInt(limit),
    offset: Number.parseInt(offset),
    distinct: true,
  });

  return {
    total: count,
    totalPages: Math.ceil(count / limit),
    currentPage: Number.parseInt(page),
    products: rows,
  };
};

const getWithdrawals = async (shopId) => {
  return await db.ShopPayout.findAll({
    where: { shop_id: shopId },
    order: [["created_at", "DESC"]]
  });
};

const getAllShops = async (search = "", page = 1, limit = 10) => {
  await ensureShopFollowersTable();
  const offset = (page - 1) * limit;
  const where = { status: "APPROVED" };

  if (search) {
    where.shop_name = {
      [db.Sequelize.Op.like]: `%${search}%`,
    };
  }

  const { count, rows } = await db.Shop.findAndCountAll({
    where,
    attributes: [
      "id",
      "shop_name",
      ["shop_logo", "avatar_url"],
      "rating",
    ],
    order: [
      ["rating", "DESC"],
    ],
    limit: Number.parseInt(limit),
    offset: Number.parseInt(offset),
  });

  const shopIds = rows.map((s) => s.id);
  let followerMap = new Map();
  if (shopIds.length > 0) {
    const followerRows = await db.ShopFollower.findAll({
      where: { shop_id: shopIds },
      attributes: [
        "shop_id",
        [db.sequelize.fn("COUNT", db.sequelize.col("id")), "followers_count"],
      ],
      group: ["shop_id"],
      raw: true,
    });
    followerMap = new Map(
      followerRows.map((r) => [Number(r.shop_id), Number(r.followers_count || 0)])
    );
  }

  const shopsWithFollowers = rows.map((s) => {
    const plain = s.toJSON();
    return {
      ...plain,
      followers_count: followerMap.get(Number(plain.id)) || 0,
    };
  });

  return {
    total: count,
    totalPages: Math.ceil(count / limit),
    currentPage: Number.parseInt(page),
    shops: shopsWithFollowers,
  };
};

const getMostFavoritedProducts = async (shopId, limit = 6) => {
  const counts = await db.Wishlist.findAll({
    attributes: [
      "product_id",
      [db.sequelize.fn("COUNT", db.sequelize.col("Wishlist.id")), "wishlist_count"],
    ],
    include: [
      {
        model: db.Product,
        as: "product",
        where: { shop_id: shopId },
        attributes: [],
      },
    ],
    group: ["Wishlist.product_id"],
    order: [[db.sequelize.literal("wishlist_count"), "DESC"]],
    limit,
    raw: true,
  });

  if (!counts.length) return [];

  const countMap = new Map(
    counts.map((row) => [Number(row.product_id), Number(row.wishlist_count || 0)])
  );
  const productIds = counts.map((row) => row.product_id);

  const products = await db.Product.findAll({
    where: { id: productIds },
    attributes: ["id", "name", "slug", "price", "sale_price", "category_id", "sold_count"],
    include: [
      {
        model: db.ProductImage,
        as: "images",
        attributes: ["image_url", "is_primary"],
        required: false,
      },
    ],
  });

  const productById = new Map(products.map((p) => [Number(p.id), p.toJSON()]));

  return productIds
    .map((id) => {
      const prod = productById.get(Number(id));
      if (!prod) return null;
      return {
        ...prod,
        wishlist_count: countMap.get(Number(id)) || 0,
      };
    })
    .filter(Boolean);
};

export default {
  registerShop,
  getShopProfile,
  toggleFollowShop,
  getShopByUserId,
  updateShop,
  getShopStatistics,
  getShopOrders,
  createShopProduct,
  updateShopProduct,
  deleteShopProduct,
  getShopProducts,
  getShopReviews,
  replyToReview,
  getMostFavoritedProducts,
  requestWithdrawal,
  getWithdrawals,
  getTopShops,
  getAllShops,
};