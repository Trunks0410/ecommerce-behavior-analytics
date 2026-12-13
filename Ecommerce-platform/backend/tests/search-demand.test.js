import test from "node:test";
import assert from "node:assert/strict";
import {
  resolveDominantCategoryId,
  buildSearchDemandInsights,
} from "../src/modules/analytics/services/searchDemand.service.js";

test("SearchDemand: gom các từ khóa đồng nghĩa theo danh mục đầu ra của Vector Search không cần từ điển", () => {
  const dominantCat = resolveDominantCategoryId([
    { id: 1, category_id: 10 },
    { id: 2, category_id: 20 },
    { id: 3, category_id: 10 },
    { id: 4, category_id: 10 },
  ]);
  assert.equal(dominantCat, 10);
  assert.equal(resolveDominantCategoryId([]), null);

  const categoryNameMap = new Map([[10, "Áo khoác mùa đông"]]);
  const insights = buildSearchDemandInsights({
    prevLogs: [
      { query: "áo phao", normalized_query: "áo phao", matched_category_id: 10, result_count: 8 },
    ],
    curLogs: [
      { query: "áo phao", normalized_query: "áo phao", matched_category_id: 10, result_count: 10 },
      { query: "áo trần bông", normalized_query: "áo trần bông", matched_category_id: 10, result_count: 7 },
      { query: "áo mùa đông", normalized_query: "áo mùa đông", matched_category_id: 10, result_count: 12 },
      { query: "máy lọc không khí mini", normalized_query: "máy lọc không khí mini", matched_category_id: null, result_count: 0 },
    ],
    categoryNameMap,
  });

  assert.equal(insights.summary.totalSearches, 4);
  assert.equal(insights.summary.matchedCategoriesCount, 1);
  assert.equal(insights.summary.zeroResultCount, 1);
  assert.equal(insights.summary.zeroResultRate, 25);

  assert.equal(insights.trendingCategories.length, 1);
  assert.equal(insights.trendingCategories[0].categoryName, "Áo khoác mùa đông");
  assert.equal(insights.trendingCategories[0].count, 3);
  assert.equal(insights.trendingCategories[0].prevCount, 1);
  assert.equal(insights.trendingCategories[0].growthPct, 200);
  assert.equal(insights.trendingCategories[0].sampleKeywords.length, 3);

  assert.equal(insights.zeroResultKeywords.length, 1);
  assert.equal(insights.zeroResultKeywords[0].keyword, "máy lọc không khí mini");
});
