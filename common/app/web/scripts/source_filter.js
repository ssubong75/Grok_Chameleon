// Shared source list filtering
function postMatchesSearchQuery(post, query) {
  if (!query) return true;
  const itemText = (post.items || []).flatMap((item) => [
    item.title,
    ...detailPromptValues(item),
    item.file,
    item.url,
    item.model,
    item.role,
    item.created_at,
  ]);
  const haystack = [
    post.title,
    ...detailPromptValues(post),
    post.model,
    post.area,
    post.source,
    post.created_at,
    post.folder_path,
    ...itemText,
  ].filter(Boolean).join("\n").normalize("NFC").toLowerCase();
  return haystack.includes(query.normalize("NFC"));
}

function filterPostsBySearch(posts) {
  const query = String(library_state.searchQuery || "").trim().toLowerCase();
  return query ? posts.filter((post) => postMatchesSearchQuery(post, query)) : posts;
}
