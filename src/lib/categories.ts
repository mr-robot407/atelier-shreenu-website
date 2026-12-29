export const CATEGORIES = [
  { label: "All", value: "" },
  { label: "Design", value: "design" },
  { label: "Lifestyle", value: "lifestyle" },
  { label: "Insights", value: "insights" },
];
// The "farmhouses" slug stays mapped to the "Farmhouses" label in
// CATEGORY_LABELS (post page, PostCard, feed) so any post that gets
// tagged farmhouses still shows a correct label on its card. It just
// doesn't get its own filter chip on /blog/ while the category is empty.
