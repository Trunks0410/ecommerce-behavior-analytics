import db from "../../../database/models/index.js";

let tableEnsured = false;

export const normalizeSearchQuery = (raw = "") =>
  String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

/**
 * Xác định danh mục đại diện từ kết quả tìm kiếm (tận dụng trực tiếp output của Vector Search,
 * không cần từ điển đồng nghĩa). Lấy danh mục xuất hiện nhiều nhất trong Top-5 kết quả (hòa thì ưu tiên Top-1).
 */
export const resolveDominantCategoryId = (products = []) => {
  if (!Array.isArray(products) || products.length === 0) return null;
  const topSlice = products.slice(0, 5);
  const counts = new Map();
  let firstCatId = null;

  for (const p of topSlice) {
    const cid = Number(p?.category_id || p?.category?.id || 0);
    if (!Number.isFinite(cid) || cid <= 0) continue;
    if (firstCatId === null) firstCatId = cid;
    counts.set(cid, (counts.get(cid) || 0) + 1);
  }

  if (counts.size === 0) return null;
  let bestCatId = firstCatId;
  let bestCount = counts.get(firstCatId) || 0;
  for (const [cid, cnt] of counts.entries()) {
    if (cnt > bestCount) {
      bestCount = cnt;
      bestCatId = cid;
    }
  }
  return bestCatId;
};

export const ensureSearchLogsTable = async () => {
  if (tableEnsured) return;
  try {
    await db.sequelize.query(`
      CREATE TABLE IF NOT EXISTS \`search_logs\` (
        \`id\`                  BIGINT       NOT NULL AUTO_INCREMENT,
        \`user_id\`             BIGINT       DEFAULT NULL,
        \`query\`               VARCHAR(255) NOT NULL,
        \`normalized_query\`    VARCHAR(255) NOT NULL,
        \`matched_category_id\` BIGINT       DEFAULT NULL,
        \`result_count\`        INT          NOT NULL DEFAULT 0,
        \`searched_at\`         DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`idx_search_logs_searched_at\` (\`searched_at\`),
        KEY \`idx_search_logs_category\` (\`matched_category_id\`, \`searched_at\`),
        KEY \`idx_search_logs_norm_query\` (\`normalized_query\`, \`searched_at\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    tableEnsured = true;
  } catch (err) {
    console.warn("⚠️ [SearchLog] Không thể khởi tạo bảng search_logs:", err.message);
  }
};

export const recordSearchLog = async ({ userId = null, query = "", products = [], totalCount = null }) => {
  const normalized = normalizeSearchQuery(query);
  if (!normalized || normalized.length < 2) return null;

  try {
    await ensureSearchLogsTable();
    const matchedCategoryId = resolveDominantCategoryId(products);
    const resultCount = totalCount !== null && totalCount !== undefined ? Number(totalCount) || 0 : products.length;

    return await db.SearchLog.create({
      user_id: userId && Number(userId) > 0 ? Number(userId) : null,
      query: String(query).trim().slice(0, 255),
      normalized_query: normalized.slice(0, 255),
      matched_category_id: matchedCategoryId,
      result_count: Math.max(0, resultCount),
      searched_at: new Date(),
    });
  } catch (err) {
    console.warn("⚠️ [SearchLog] Lỗi ghi nhận lượt tìm kiếm:", err.message);
    return null;
  }
};

/**
 * Tổng hợp nhu cầu tìm kiếm từ bảng search_logs:
 * - Danh mục tìm kiếm đang tăng (gom theo matched_category_id do Vector Search trả về)
 * - Từ khóa không có kết quả (result_count === 0)
 */
export const buildSearchDemandInsights = ({ curLogs = [], prevLogs = [], categoryNameMap = new Map() }) => {
  const curCatAgg = new Map();
  const prevCatCounts = new Map();
  const zeroQueryAgg = new Map();

  let totalSearches = 0;
  let zeroResultCount = 0;

  for (const log of curLogs) {
    totalSearches += 1;
    const resultCount = Number(log.result_count) || 0;
    const catId = Number(log.matched_category_id) || 0;
    const rawQuery = String(log.query || "").trim();
    const normQuery = String(log.normalized_query || normalizeSearchQuery(rawQuery));

    if (resultCount === 0) {
      zeroResultCount += 1;
      if (normQuery) {
        const z = zeroQueryAgg.get(normQuery) || {
          keyword: rawQuery || normQuery,
          count: 0,
          lastSearchedAt: log.searched_at || null,
        };
        z.count += 1;
        if (log.searched_at && (!z.lastSearchedAt || new Date(log.searched_at) > new Date(z.lastSearchedAt))) {
          z.lastSearchedAt = log.searched_at;
          z.keyword = rawQuery || normQuery;
        }
        zeroQueryAgg.set(normQuery, z);
      }
      continue;
    }

    if (catId > 0) {
      const entry = curCatAgg.get(catId) || {
        categoryId: catId,
        categoryName: categoryNameMap.get(catId) || `Danh mục #${catId}`,
        count: 0,
        keywordCounts: new Map(),
      };
      entry.count += 1;
      if (normQuery) {
        const kw = entry.keywordCounts.get(normQuery) || { label: rawQuery || normQuery, count: 0 };
        kw.count += 1;
        entry.keywordCounts.set(normQuery, kw);
      }
      curCatAgg.set(catId, entry);
    }
  }

  for (const log of prevLogs) {
    const resultCount = Number(log.result_count) || 0;
    const catId = Number(log.matched_category_id) || 0;
    if (resultCount > 0 && catId > 0) {
      prevCatCounts.set(catId, (prevCatCounts.get(catId) || 0) + 1);
    }
  }

  const trendingCategories = Array.from(curCatAgg.values())
    .map((entry) => {
      const prevCount = prevCatCounts.get(entry.categoryId) || 0;
      const growthPct =
        prevCount === 0
          ? entry.count > 0
            ? 100
            : 0
          : Number((((entry.count - prevCount) / prevCount) * 100).toFixed(1));
      const sampleKeywords = Array.from(entry.keywordCounts.values())
        .sort((a, b) => b.count - a.count)
        .slice(0, 3)
        .map((k) => k.label);

      return {
        categoryId: entry.categoryId,
        categoryName: entry.categoryName,
        count: entry.count,
        prevCount,
        growthPct,
        isNew: prevCount === 0,
        sampleKeywords,
      };
    })
    .sort((a, b) => (b.count - b.prevCount) - (a.count - a.prevCount) || b.count - a.count)
    .slice(0, 10);

  const zeroResultKeywords = Array.from(zeroQueryAgg.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const prevTotalSearches = prevLogs.length;
  const searchesDeltaPct =
    prevTotalSearches === 0
      ? totalSearches > 0
        ? 100
        : 0
      : Number((((totalSearches - prevTotalSearches) / prevTotalSearches) * 100).toFixed(1));

  return {
    summary: {
      totalSearches,
      prevTotalSearches,
      searchesDeltaPct,
      matchedCategoriesCount: curCatAgg.size,
      zeroResultCount,
      zeroResultRate: totalSearches > 0 ? Number(((zeroResultCount / totalSearches) * 100).toFixed(1)) : 0,
    },
    trendingCategories,
    zeroResultKeywords,
  };
};
